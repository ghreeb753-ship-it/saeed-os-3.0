// GitHub Android build runner (JDK + assigned private IPv4 required). Real Node
// HTTPS server and Android's actual Java transport, not a mock network response.
import {execFileSync,spawn} from 'node:child_process';
import {networkInterfaces,tmpdir} from 'node:os';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomUUID,X509Certificate} from 'node:crypto';
import {once} from 'node:events';
import {openDatabase} from '../apps/windows/runtime/today.mjs';
import {trustPeer} from '../apps/windows/runtime/sync-events.mjs';
import {NodeBlobStorage} from '../apps/windows/runtime/blob-storage.mjs';
import {makeSyncServer} from '../apps/windows/runtime/sync-transport.mjs';
const ip=Object.values(networkInterfaces()).flat().find(a=>a.family==='IPv4'&&!a.internal&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(a.address))?.address;
if(!ip)throw Error('Native cross-language acceptance requires an assigned private IPv4');
const dir=mkdtempSync(join(tmpdir(),'saeed-java-sync-'));let server,db;
try{
 const fixture=name=>{const cert=join(dir,name+'.crt'),key=join(dir,name+'.key');execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=SAEED Test','-addext','subjectAltName=IP:'+ip,'-keyout',key,'-out',cert],{stdio:'ignore'});return {cert,key,pin:new X509Certificate(readFileSync(cert)).fingerprint256.replaceAll(':','').toLowerCase()};};
 const one=fixture('one'),two=fixture('two'),peer=randomUUID();db=openDatabase(':memory:');trustPeer(db,peer);
 execFileSync('javac',['-d',dir,resolve('apps/android/app/src/main/java/org/saeedos/host/LocalSyncTransport.java'),resolve('tests/java/LocalSyncTransportTest.java')],{stdio:'inherit'});
 server=makeSyncServer({db,storage:new NodeBlobStorage(join(dir,'vault')),key:readFileSync(one.key),cert:readFileSync(one.cert),peerId:peer,secret:'1'.repeat(64)});server.listen(0,ip);await once(server,'listening');
 const p=spawn('java',['-cp',dir,'org.saeedos.host.LocalSyncTransportTest',ip,String(server.address().port),peer,one.cert,one.pin,two.cert,two.pin],{stdio:'inherit'});const timer=setTimeout(()=>p.kill('SIGKILL'),60000);
 try{const [code]=await once(p,'exit');if(code!==0)throw Error('Java transport check failed');}finally{clearTimeout(timer);}
}finally{if(server){server.closeAllConnections();await new Promise(ok=>server.close(ok));}db?.close();rmSync(dir,{recursive:true,force:true});}
