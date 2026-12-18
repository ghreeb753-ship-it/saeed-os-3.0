// Native-owned Windows session worker. Credentials arrive on an anonymous stdin
// pipe and are not read from a configuration file, arguments, HTML or logs.
import {createInterface} from 'node:readline';
import {isIP} from 'node:net';
import {networkInterfaces} from 'node:os';
import {X509Certificate,createPrivateKey} from 'node:crypto';
import {dirname,resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openDatabase} from './today.mjs';
import {NodeBlobStorage} from './blob-storage.mjs';
import {entityId} from '../../../dist/db/contracts/src/index.js';
import {localId,trustPeer,revokePeer,initSync} from './sync-events.mjs';
import {makeSyncServer} from './sync-transport.mjs';

const fail=(v,m)=>{if(!v)throw Error(m);};
export function isLocalIPv4(host){
 if(typeof host!=='string'||isIP(host)!==4)return false;
 const [a,b]=host.split('.').map(Number);
 return a===127||a===10||a===192&&b===168||a===172&&b>=16&&b<=31||a===169&&b===254;
}
// Loopback is only for same-device diagnostics; LAN addresses must be enumerated.
function assigned(host){if(host==='127.0.0.1')return true;try{return Object.values(networkInterfaces()).flat().some(x=>x?.family==='IPv4'&&x.address===host);}catch{return false;}}
export function validateHostConfig(raw,now=Date.now()){
 const names=['host','port','peerId','secret','certificatePem','privateKeyPem','expiresAt'];
 fail(raw&&Object.getPrototypeOf(raw)===Object.prototype&&Object.keys(raw).length===names.length&&names.every(k=>Object.hasOwn(raw,k)),'invalid host config');
 fail(isLocalIPv4(raw.host)&&assigned(raw.host),'host must be assigned private IPv4');
 fail(Number.isSafeInteger(raw.port)&&raw.port>=1024&&raw.port<=65535,'invalid port');
 const peerId=entityId(raw.peerId);
 fail(typeof raw.secret==='string'&&/^[a-f0-9]{64}$/.test(raw.secret),'invalid secret');
 fail(typeof raw.certificatePem==='string'&&raw.certificatePem.length<=16384&&typeof raw.privateKeyPem==='string'&&raw.privateKeyPem.length<=16384,'invalid credentials');
 const expires=Date.parse(raw.expiresAt);
 fail(typeof raw.expiresAt==='string'&&Number.isFinite(expires)&&new Date(expires).toISOString()===raw.expiresAt&&expires>now&&expires-now<=15*60*1000,'invalid session expiry');
 const cert=new X509Certificate(raw.certificatePem),key=createPrivateKey(raw.privateKeyPem);
 fail(cert.checkPrivateKey(key)&&cert.checkIP(raw.host)===raw.host&&Date.parse(cert.validFrom)<=now&&Date.parse(cert.validTo)>=expires,'invalid session certificate');
 return {...raw,peerId,expires,certificateSha256:cert.fingerprint256.replaceAll(':','').toLowerCase()};
}
export async function openHostSession(db,storage,raw){
 const c=validateHostConfig(raw);const id=localId(db);fail(c.peerId!==id,'cannot pair self');
 initSync(db);
 const existing=db.prepare('SELECT revoked_at FROM sync_trust_v1 WHERE peer_id=?').get(c.peerId),wasTrusted=!!existing&&existing.revoked_at===null;
 if(!wasTrusted)trustPeer(db,c.peerId);
 let server,timer,closing;const sockets=new Set();
 const release=()=>{if(!wasTrusted)revokePeer(db,c.peerId);};
 const close=()=>{
  if(closing)return closing;
  clearTimeout(timer);
  closing=new Promise((ok,no)=>{if(!server?.listening){try{release();ok();}catch(e){no(e);}return;}
   server.close(error=>{try{release();if(error)no(error);else ok();}catch(e){no(e);}});
   server.closeAllConnections();
   for(const socket of sockets)socket.destroy();
  });return closing;
 };
 try{
  server=makeSyncServer({db,storage,key:c.privateKeyPem,cert:c.certificatePem,peerId:c.peerId,secret:c.secret});
  server.maxConnections=12;
  server.on('connection',socket=>{sockets.add(socket);socket.once('close',()=>sockets.delete(socket));});
  await new Promise((ok,no)=>{const bad=e=>no(e);server.once('error',bad);server.listen(c.port,c.host,()=>{server.off('error',bad);ok();});});
  const closed=new Promise((ok,no)=>{server.once('close',ok);server.once('error',no);});
  timer=setTimeout(()=>{close().catch(()=>{});},Math.max(1,c.expires-Date.now()));
  return {ready:{ready:true,host:c.host,port:c.port,deviceId:id,certificateSha256:c.certificateSha256,expiresAt:c.expiresAt},close,closed};
 }catch(e){await close();throw e;}
}
async function main(){
 const [mode,rawPath,...extra]=process.argv.slice(2);fail(rawPath&&!extra.length&&['identity','serve'].includes(mode),'invalid host command');
 const dbPath=resolve(rawPath),db=openDatabase(dbPath);
 let session,lines,timeout;let parentEnded=false;
 try{
  if(mode==='identity'){console.log(JSON.stringify({deviceId:localId(db)}));return;}
  // Keep stdin open for the lifetime of the consented session. EOF or "stop"
  // stops the listener, even if the parent is closed or crashes.
  lines=createInterface({input:process.stdin,terminal:false,crlfDelay:Infinity});
  let stop;
  const stopped=new Promise(ok=>{stop=ok;});
  const ended=()=>{parentEnded=true;stop();};
  lines.once('close',ended);process.once('SIGTERM',ended);process.once('SIGINT',ended);
  const raw=await new Promise((ok,no)=>{
   lines.once('line',line=>{clearTimeout(timeout);if(Buffer.byteLength(line)>65536)no(Error('configuration too large'));else ok(line);});
   lines.once('close',()=>no(Error('parent closed before config')));
   timeout=setTimeout(()=>no(Error('configuration timed out')),15000);
  });
  lines.on('line',line=>{if(line==='stop')ended();else ended();});
  fail(!parentEnded,'parent closed');
  session=await openHostSession(db,new NodeBlobStorage(join(dirname(dbPath),'vault')),JSON.parse(raw));
  fail(!parentEnded,'parent closed');
  console.log(JSON.stringify(session.ready));
  await Promise.race([stopped,session.closed]);
 }finally{
  clearTimeout(timeout);
  if(session)await session.close();
  lines?.close();process.stdin.pause();db.close();
 }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(()=>{console.error('Local sync session refused or failed.');process.exitCode=1;});
