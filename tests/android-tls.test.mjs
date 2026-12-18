import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';
import {once} from 'node:events';
import {randomUUID,X509Certificate,createHash} from 'node:crypto';
import {openDatabase} from '../apps/windows/runtime/today.mjs';
import {studyCommand} from '../apps/windows/runtime/study.mjs';
import {makeSyncServer,newPairingSecret} from '../apps/windows/runtime/sync-transport.mjs';
import {NodeBlobStorage} from '../apps/windows/runtime/blob-storage.mjs';
import {localId,trustPeer,inventory,exportEvents} from '../apps/windows/runtime/sync-events.mjs';
import {pairingDescriptor,privateSyncHost} from '../apps/windows/runtime/sync-pairing.mjs';
const exec=promisify(execFile);
let root,classes,compiled=false;
before(()=>{
 root=mkdtempSync(join(tmpdir(),'saeed-java-tls-'));classes=join(root,'classes');
 const paths=['-d',classes,'apps/android/app/src/main/java/org/saeedos/host/SyncTlsTransport.java','tests/java-sync/SyncTlsSmoke.java'];
 try{execFileSync('javac',paths,{stdio:'pipe'});compiled=true;}catch(e){
  if(e.code!=='ENOENT')throw e;
  try{execFileSync('java',['-m','jdk.compiler/com.sun.tools.javac.Main',...paths],{stdio:'pipe'});compiled=true;}catch(err){if(process.env.SAEED_REQUIRE_JAVA_SYNC==='1'||err.code!=='ENOENT'&&!String(err.stderr).includes('Module jdk.compiler not found'))throw err;}
 }
});
after(()=>{if(root)rmSync(root,{recursive:true,force:true});});
async function fixture(t){
 const dir=mkdtempSync(join(root,'pair-')),a=openDatabase(join(dir,'a','db.sqlite')),b=openDatabase(join(dir,'b','db.sqlite'));
 const aId=localId(a),bId=localId(b);trustPeer(a,bId);trustPeer(b,aId);
 const secret=newPairingSecret(),key=join(dir,'key.pem'),cert=join(dir,'cert.pem');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=saeed-local','-keyout',key,'-out',cert],{stdio:'ignore'});
 const server=makeSyncServer({db:a,storage:new NodeBlobStorage(join(dir,'a','vault')),key:readFileSync(key),cert:readFileSync(cert),peerId:bId,secret});server.listen(0,'127.0.0.1');await once(server,'listening');
 const descriptor=pairingDescriptor({host:'127.0.0.1',port:server.address().port,serverId:aId,clientId:bId,secret,certificate:readFileSync(cert)});
 const der=join(dir,'peer.der');writeFileSync(der,Buffer.from(descriptor.certificateDer,'base64'));
 t.after(()=>{server.closeAllConnections();server.close();a.close();b.close();rmSync(dir,{recursive:true,force:true});});
 const call=async(body,overrides={})=>{const path=join(dir,randomUUID()+'.json');writeFileSync(path,JSON.stringify(body));
  const d={...descriptor,...overrides};
  const {stdout}=await exec('java',['-cp',classes,'org.saeedos.host.SyncTlsSmoke',d.host,String(d.port),d.clientId,d.secret,overrides.der??der,d.certificatePin,path],{timeout:30000,maxBuffer:5*1024*1024});
  const r=JSON.parse(stdout);assert.equal(r.ok,true);assert.equal(r.senderId,aId);return r.result;
 };
 return {a,b,descriptor,call};
}
test('pairing descriptor refuses public hosts, malformed IPv4, and invalid port/identity',()=>{
 for(const bad of ['example.org','8.8.8.8','192.168.01.1','172.32.0.1','10.0.0.256','192.168.1.1:99','::1'])assert.throws(()=>privateSyncHost(bad));
 assert.equal(privateSyncHost('192.168.43.1'),'192.168.43.1');
 const id=randomUUID();assert.throws(()=>pairingDescriptor({host:'10.0.0.1',port:0,serverId:id,clientId:id}),/port/);assert.throws(()=>pairingDescriptor({host:'10.0.0.1',port:443,serverId:id,clientId:id}),/pair self/);
});
test('Android Java TLS transport exchanges actual reference server inventory, pull and push',async t=>{
 if(!compiled){t.skip('JDK compiler unavailable');return;}
 const f=await fixture(t);studyCommand(f.a,{action:'add',parentId:null,kind:'folder',title:'Desktop'});studyCommand(f.b,{action:'add',parentId:null,kind:'folder',title:'Mobile'});
 const clocks=(await f.call({action:'inventory'})).clocks;assert.equal(clocks[0].sequence,1);
 const inbound=await f.call({action:'pull',clocks:inventory(f.b),limit:20});assert.equal(inbound.body.events[0].payload.entries[0].title,'Desktop');
 const outbound=exportEvents(f.b,clocks,20,{localOnly:true});const result=await f.call({action:'push',envelope:outbound});assert.equal(result.results[0].state,'applied');assert.equal(f.a.prepare("SELECT title FROM entities WHERE title='Mobile'").get().title,'Mobile');
});
test('Android Java TLS transport rejects wrong pin, wrong bearer and untrusted peer',async t=>{
 if(!compiled){t.skip('JDK compiler unavailable');return;}
 const f=await fixture(t);
 await assert.rejects(f.call({action:'inventory'},{certificatePin:'0'.repeat(64)}));
 const key=join(root,'wrong-key.pem'),pem=join(root,'wrong-cert.pem'),der=join(root,'wrong.der');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=wrong','-keyout',key,'-out',pem],{stdio:'ignore'});
 const raw=new X509Certificate(readFileSync(pem)).raw;writeFileSync(der,raw);
 await assert.rejects(f.call({action:'inventory'},{der,certificatePin:createHash('sha256').update(raw).digest('hex')}));
 await assert.rejects(f.call({action:'inventory'},{secret:'0'.repeat(64)}));
 await assert.rejects(f.call({action:'inventory'},{clientId:randomUUID()}));
});
