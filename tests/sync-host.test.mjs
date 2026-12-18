import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes, X509Certificate} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync,spawn} from 'node:child_process';
import {createServer,connect} from 'node:net';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {openDatabase} from '../apps/windows/runtime/today.mjs';
import {NodeBlobStorage} from '../apps/windows/runtime/blob-storage.mjs';
import {addStudyItems} from '../dist/db/core/src/index.js';
import {localId,trustPeer,assertTrusted} from '../apps/windows/runtime/sync-events.mjs';
import {syncClient,exchange} from '../apps/windows/runtime/sync-transport.mjs';
import {openHostSession,validateHostConfig,isLocalIPv4} from '../apps/windows/runtime/sync-host.mjs';
const script=fileURLToPath(new URL('../apps/windows/runtime/sync-host.mjs',import.meta.url));
const fixture=t=>{
 const dir=mkdtempSync(join(tmpdir(),'saeed-native-sync-'));
 const aPath=join(dir,'a','db.sqlite'),a=openDatabase(aPath),b=openDatabase(join(dir,'b','db.sqlite'));
 t.after(()=>{a.close();b.close();rmSync(dir,{recursive:true,force:true});});
 const key=join(dir,'key.pem'),cert=join(dir,'cert.pem');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert],{stdio:'ignore'});
 const config={host:'127.0.0.1',port:29433,peerId:localId(b),secret:randomBytes(32).toString('hex'),privateKeyPem:readFileSync(key,'utf8'),certificatePem:readFileSync(cert,'utf8'),expiresAt:new Date(Date.now()+600000).toISOString()};
 return {dir,aPath,a,b,storage:new NodeBlobStorage(join(dir,'a','vault')),config};
};
async function port(){const s=createServer();s.listen(0,'127.0.0.1');await once(s,'listening');const p=s.address().port;await new Promise(ok=>s.close(ok));return p;}
const folder=(db,title)=>{const id=randomUUID(),at=new Date().toISOString();addStudyItems(db,{eventId:randomUUID(),occurredAt:at,recordedAt:at},{currentContainerId:null},[{id,kind:'folder',title}]);return id;};
const callFor=f=>syncClient({host:f.config.host,port:f.config.port,certificate:f.config.certificatePem,peerId:localId(f.a),localDeviceId:localId(f.b),secret:f.config.secret});
test('native sync host: strictly validate private assigned IP, credential pair, expiry and config shape',t=>{
 const f=fixture(t),c=f.config;
 assert.equal(validateHostConfig(c).certificateSha256,new X509Certificate(c.certificatePem).fingerprint256.replaceAll(':','').toLowerCase());
 for(const host of ['0.0.0.0','8.8.8.8','::1','172.32.1.1','192.167.1.1'])assert.equal(isLocalIPv4(host),false);
 for(const host of ['127.0.0.1','10.0.0.1','172.16.0.1','192.168.1.1'])assert.equal(isLocalIPv4(host),true);
 for(const patch of [{host:'0.0.0.0'},{host:'192.168.255.254'},{port:80},{secret:'123'},{privateKeyPem:c.certificatePem},{expiresAt:new Date(Date.now()-1).toISOString()},{expiresAt:new Date(Date.now()+3600000).toISOString()},{extra:1}])assert.throws(()=>validateHostConfig({...c,...patch}));
});
test('native sync host: child worker real pinned TLS bidirectional data, no secret in output, stdin closes listener',async t=>{
 const f=fixture(t);f.config.port=await port();const idA=folder(f.a,'Windows'),idB=folder(f.b,'Peer');trustPeer(f.b,localId(f.a));
 const identity=execFileSync(process.execPath,[script,'identity',f.aPath],{encoding:'utf8'});assert.equal(JSON.parse(identity).deviceId,localId(f.a));
 const p=spawn(process.execPath,[script,'serve',f.aPath],{stdio:['pipe','pipe','pipe']});const exited=once(p,'exit');let logs='';p.stderr.on('data',d=>logs+=d);const lines=createInterface({input:p.stdout});t.after(()=>{lines.close();if(p.exitCode===null)p.kill();});
 const ready=Promise.race([once(lines,'line').then(([s])=>s),exited.then(()=>{throw Error('worker exited before readiness');})]);
 p.stdin.write(JSON.stringify(f.config)+'\n');const line=await ready;const r=JSON.parse(line);
 assert.equal(r.ready,true);assert.equal(r.deviceId,localId(f.a));assert.equal(r.certificateSha256,validateHostConfig(f.config).certificateSha256);
 assert.ok(!line.includes(f.config.secret)&&!line.includes('PRIVATE KEY'));assertTrusted(f.a,localId(f.b));
 const call=callFor(f);const result=await exchange(f.b,localId(f.a),call);assert.deepEqual([result.sent,result.received,result.stalled],[1,1,false]);
 assert.equal(f.b.prepare('SELECT title FROM entities WHERE id=?').get(idA).title,'Windows');assert.equal(f.a.prepare('SELECT title FROM entities WHERE id=?').get(idB).title,'Peer');
 p.stdin.end();assert.deepEqual(await exited,[0,null]);assert.ok(!logs.includes(f.config.secret));assert.throws(()=>assertTrusted(f.a,localId(f.b)));await assert.rejects(call({action:'inventory'}));
});
test('native sync host: deadline destroys incomplete TLS sockets and revokes temporary trust',async t=>{
 const f=fixture(t);f.config.port=await port();f.config.expiresAt=new Date(Date.now()+800).toISOString();
 const session=await openHostSession(f.a,f.storage,f.config);t.after(()=>session.close());assertTrusted(f.a,localId(f.b));
 const socket=connect(f.config.port,'127.0.0.1');const socketClosed=once(socket,'close');await once(socket,'connect');t.after(()=>socket.destroy());
 await session.closed;await session.close();await socketClosed;assert.throws(()=>assertTrusted(f.a,localId(f.b)));
});
test('native sync host: existing trust preserved, listen failure rolls back temporary trust',async t=>{
 const f=fixture(t);f.config.port=await port();trustPeer(f.a,localId(f.b));
 const session=await openHostSession(f.a,f.storage,f.config);await session.close();assertTrusted(f.a,localId(f.b));
 const s=createServer();s.listen(0,'127.0.0.1');await once(s,'listening');t.after(()=>s.close());
 const peerId=randomUUID();await assert.rejects(openHostSession(f.a,f.storage,{...f.config,peerId,port:s.address().port}),/EADDRINUSE/);assert.throws(()=>assertTrusted(f.a,peerId));
});
