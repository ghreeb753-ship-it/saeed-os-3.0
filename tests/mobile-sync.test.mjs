import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {openDatabase} from '../apps/windows/runtime/today.mjs';
import {NodeBlobStorage} from '../apps/windows/runtime/blob-storage.mjs';
import {makeSyncServer,syncClient,newPairingSecret} from '../apps/windows/runtime/sync-transport.mjs';
import * as desktop from '../apps/windows/runtime/sync-events.mjs';
import {worksCommand} from '../apps/windows/runtime/works.mjs';
import {calendarCommand} from '../apps/windows/runtime/calendar.mjs';
import * as c from '../dist/db/core/src/index.js';
let dir,assets,events,engine,exchange,study,studyAdapter,manifest,studyManifest,schema;
before(async()=>{
 dir=mkdtempSync(join(tmpdir(),'saeed-mobile-sync-'));assets=join(dir,'assets');
 execFileSync('python3',['apps/android/prepare_assets.py',assets],{stdio:'pipe'});
 const get=p=>import(pathToFileURL(join(assets,'ui',p)));
 events=await get('sync-events-shared.js');engine=(await get('sync-adapter.js')).syncAdapter;exchange=(await get('sync-exchange-shared.js')).exchange;
 study=await get('study-service.js');studyAdapter=(await get('study-adapter.js')).studyAdapter;
 manifest=JSON.parse(readFileSync(join(assets,'sync-queries.json'),'utf8'));studyManifest=JSON.parse(readFileSync(join(assets,'study-queries.json'),'utf8'));schema=JSON.parse(readFileSync(join(assets,'sync-schema.json'),'utf8'));
});after(()=>{if(dir)rmSync(dir,{recursive:true,force:true});});
function bridge(db,manifest){
 let token=null;return (action,raw)=>{try{const p=JSON.parse(raw);
 if(action==='begin'){assert.equal(token,null);db.exec('BEGIN IMMEDIATE');token=randomUUID();return JSON.stringify({ok:true,token});}
 assert.equal(p.token,token);if(['commit','rollback'].includes(action)){assert.ok(token);db.exec(action.toUpperCase());token=null;return '{"ok":true}';}
 const q=manifest.find(q=>q.id===p.id);assert.ok(q);assert.equal(q.mode,action);assert.equal(q.argc,p.args.length);const s=db.prepare(q.sql);
 return JSON.stringify(action==='read'?{ok:true,rows:s.all(...p.args)}:{ok:true,changes:s.run(...p.args).changes});
 }catch(e){if(token){db.exec('ROLLBACK');token=null;}return '{"ok":false}';}};
}
const ev=()=>{const at=new Date().toISOString();return {eventId:randomUUID(),occurredAt:at,recordedAt:at}};
const folder=(d,title)=>{const id=randomUUID();c.addStudyItems(d,ev(),{currentContainerId:null},[{id,kind:'folder',title}]);return id;};
function fixture(t){
 const a=openDatabase(':memory:'),b=openDatabase(':memory:');t.after(()=>{a.close();b.close();});for(const sql of schema)b.exec(sql);
 const db=engine(manifest,bridge(b,manifest)),mobile=studyAdapter(studyManifest,bridge(b,studyManifest));
 desktop.trustPeer(a,desktop.localId(b));events.trustPeer(db,desktop.localId(a));t.after(()=>db.close());
 return {a,b,db,mobile,peer:desktop.localId(a),id:desktop.localId(b)};
}
async function network(t,f){
 const p=mkdtempSync(join(dir,'tls-'));const key=join(p,'key.pem'),cert=join(p,'cert.pem');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert],{stdio:'ignore'});
 const certificate=readFileSync(cert),secret=newPairingSecret();
 const s=makeSyncServer({db:f.a,storage:new NodeBlobStorage(join(p,'vault')),key:readFileSync(key),cert:certificate,peerId:f.id,secret});s.listen(0,'127.0.0.1');await once(s,'listening');t.after(()=>{s.closeAllConnections();s.close();});
 return syncClient({host:'127.0.0.1',port:s.address().port,certificate,peerId:f.peer,localDeviceId:f.id,secret});
}
test('mobile sync: generated fixed SQL and schema exactly cover portable services',()=>{
 assert.ok(manifest.length>=70);assert.equal(new Set(manifest.map(q=>q.id)).size,manifest.length);for(const q of manifest){assert.equal(q.argc,q.sql.split('?').length-1);assert.ok(!q.sql.includes(';'));assert.match(q.sql,q.mode==='read'?/^(SELECT|WITH RECURSIVE|WITH peer AS) /:/^(INSERT|UPDATE|DELETE) /);}
 const f=openDatabase(':memory:');try{for(const sql of schema)f.exec(sql);for(const q of manifest)f.prepare(q.sql);}finally{f.close();}
});
test('mobile sync: actual Android study command exchanges data in both directions with desktop TLS',async t=>{
 const f=fixture(t);const a=folder(f.a,'Windows');const r=f.mobile.run(db=>study.studyCommand(db,{action:'add',parentId:null,kind:'folder',title:'Android'}));const id=r.items[0].id;
 const call=await network(t,f);const result=await exchange(f.db,f.peer,call);assert.deepEqual([result.sent,result.received,result.stalled],[1,1,false]);
 assert.equal(f.b.prepare('SELECT title FROM entities WHERE id=?').get(a).title,'Windows');assert.equal(f.a.prepare('SELECT title FROM entities WHERE id=?').get(id).title,'Android');
 assert.deepEqual(events.inventory(f.db).sort((a,b)=>a.deviceId.localeCompare(b.deviceId)),desktop.inventory(f.a).sort((a,b)=>a.deviceId.localeCompare(b.deviceId)));
 assert.deepEqual(await exchange(f.db,f.peer,call),{received:0,sent:0,statuses:[],stalled:false});
});
test('mobile sync: work/calendar shared replay and reverse study update, preserved identity',async t=>{
 const f=fixture(t);const a=await worksCommand(f.a,':memory:',{action:'assignment.create',title:'Assignment'});const p=await worksCommand(f.a,':memory:',{action:'project.create',title:'Project'});
 const task=await worksCommand(f.a,':memory:',{action:'task.create',title:'Task',projectId:p.id});await worksCommand(f.a,':memory:',{action:'item.state',id:task.id,version:1,state:'done'});
 const lesson=calendarCommand(f.a,{action:'lecture.exception',title:'Lecture',date:'2026-12-20',start:'08:00',end:'09:00',timezone:'Asia/Aden',doctor:'',room:'',lectureType:'نظري',notes:'',reminderMinutes:15});
 const id=folder(f.a,'Original');const call=await network(t,f);let r=await exchange(f.db,f.peer,call);assert.equal(r.received,6);assert.equal(r.stalled,false);
 assert.equal(f.b.prepare('SELECT title FROM entities WHERE id=?').get(a.id).title,'Assignment');assert.equal(f.b.prepare('SELECT state FROM tasks WHERE id=?').get(task.id).state,'done');
 assert.equal(f.b.prepare('SELECT title FROM entities WHERE id=?').get(lesson.id).title,'Lecture');
 f.mobile.run(db=>study.studyCommand(db,{action:'rename',parentId:null,items:[{id,version:1}],title:'Android rename'}));
 r=await exchange(f.db,f.peer,call);assert.equal(r.sent,1);assert.equal(f.a.prepare('SELECT title FROM entities WHERE id=?').get(id).title,'Android rename');
});
test('mobile sync: conflicting event rolls back and remains visible without advancing cursor',async t=>{
 const f=fixture(t);const id=folder(f.a,'Original'),call=await network(t,f);await exchange(f.db,f.peer,call);
 c.renameStudyItem(f.a,ev(),id,1,'Desktop');f.mobile.run(db=>study.studyCommand(db,{action:'rename',parentId:null,items:[{id,version:1}],title:'Android'}));
 const r=await exchange(f.db,f.peer,call);assert.equal(r.stalled,true);assert.equal(r.received,0);assert.equal(r.sent,0);
 assert.equal(f.b.prepare('SELECT title FROM entities WHERE id=?').get(id).title,'Android');assert.equal(events.pendingEvents(f.db)[0].state,'conflict');assert.equal(events.inventory(f.db).find(x=>x.deviceId===f.peer).sequence,1);
});
test('mobile sync: invalid replay does not leave partial rows, native abort allows durable conflict',t=>{
 const f=fixture(t);const ids=[randomUUID(),randomUUID()];c.addStudyItems(f.a,ev(),{currentContainerId:null},ids.map(id=>({id,kind:'folder',title:'Valid'})));
 const packet=desktop.exportEvents(f.a,[]);packet.body.events[0].payload.entries[1].title='';
 const result=events.receiveEvents(f.db,f.peer,packet);assert.equal(result.results[0].state,'conflict');
 assert.equal(f.b.prepare('SELECT count(*) n FROM entities').get().n,0);assert.equal(f.b.prepare('SELECT count(*) n FROM change_events').get().n,0);assert.equal(events.pendingEvents(f.db).length,1);
 assert.throws(()=>f.db.prepare('DELETE FROM devices').run());assert.throws(()=>f.db.exec('DROP TABLE entities'));
});
test('mobile sync: native boundary source guards, no credentials on trusted UI or reader',()=>{
 const base='apps/android/app/src/main/java/org/saeedos/host/',native=readFileSync(base+'LocalSyncTransport.java','utf8'),screen=readFileSync(base+'SyncScreen.java','utf8'),reader=readFileSync(base+'StudyScreen.java','utf8'),ui=readFileSync('apps/mobile-ui/src/sync-ui.js','utf8');
 assert.match(native,/TLSv1\.3/);assert.match(native,/MessageDigest\.isEqual/);assert.match(native,/Proxy\.NO_PROXY/);assert.match(native,/setInstanceFollowRedirects\(false\)/);assert.match(screen,/FLAG_SECURE/);assert.doesNotMatch(reader,/SaeedSyncHost|SaeedSyncSql/);assert.match(reader,/setBlockNetworkLoads\(true\)/);assert.doesNotMatch(ui,/certificatePem|privateKey|\.secret/);
});
test('mobile sync: SQL constraint error rolls back event and conflict remains writable',t=>{
 const f=fixture(t);const ids=[randomUUID(),randomUUID()];c.addStudyItems(f.a,ev(),{currentContainerId:null},ids.map(id=>({id,kind:'folder',title:'Valid'})));
 const packet=desktop.exportEvents(f.a,[]);packet.body.events[0].payload.entries[1].id=ids[0];
 const r=events.receiveEvents(f.db,f.peer,packet);assert.equal(r.results[0].state,'conflict');assert.equal(f.b.prepare('SELECT count(*) n FROM entities').get().n,0);
 assert.equal(events.pendingEvents(f.db).length,1);assert.equal(events.inventory(f.db).length,0);
});
