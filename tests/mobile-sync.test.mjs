// Android generated portable assets + exact fixed-ID transaction adapter against real SQLite.
// Not a native WebView, Android network or device test.
import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,cpSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {makeSyncServer,syncClient,newPairingSecret} from '../apps/windows/runtime/sync-transport.mjs';
import {NodeBlobStorage} from '../apps/windows/runtime/blob-storage.mjs';
import {execFileSync} from 'node:child_process';
import {openDatabase} from '../apps/windows/runtime/today.mjs';
import {studyCommand} from '../apps/windows/runtime/study.mjs';
import {calendarCommand,readCalendar} from '../apps/windows/runtime/calendar.mjs';
import {personalCommand,readPersonal} from '../apps/windows/runtime/personal.mjs';
import {worksCommand,readWorks,workFile} from '../apps/windows/runtime/works.mjs';
import {initSync,localId,trustPeer,inventory,exportEvents,receiveEvents} from '../apps/windows/runtime/sync-events.mjs';
import {studyAdapter} from '../apps/mobile-ui/src/study-adapter.js';
let dir,manifest,mobileSync;
before(async()=>{
 dir=mkdtempSync(join(tmpdir(),'saeed-mobile-sync-'));
 execFileSync('python3',['apps/android/prepare_sync_assets.py',dir]);
 cpSync('dist/db',join(dir,'core'),{recursive:true});writeFileSync(join(dir,'package.json'),'{"type":"module"}');
 for(const name of ['calendar','personal']){
  const source=readFileSync('apps/windows/runtime/'+name+'.mjs','utf8').replace("import {randomUUID} from 'node:crypto';","const randomUUID=()=>crypto.randomUUID();").replaceAll('../../../dist/db/','../core/');
  writeFileSync(join(dir,'ui',name+'-shared.js'),source);
 }
 manifest=JSON.parse(readFileSync(join(dir,'sync-queries.json'),'utf8')).map((q,i)=>({...q,id:'s'+i}));
 ({mobileSync}=await import(pathToFileURL(join(dir,'ui','sync-service.js'))));
});
after(()=>{if(dir)rmSync(dir,{recursive:true,force:true});});
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'saeed-ms-')),a=openDatabase(join(root,'desktop','db.sqlite')),b=openDatabase(join(root,'mobile','db.sqlite'));
 initSync(a);initSync(b);let token=null;
 const map=new Map(manifest.map(q=>[q.id,q]));for(const q of manifest)b.prepare(q.sql);
 const adapter=studyAdapter(manifest,(action,raw)=>{try{
  const p=JSON.parse(raw);
  if(action==='begin'){assert.equal(token,null);b.exec('BEGIN IMMEDIATE');token=randomUUID();return JSON.stringify({ok:true,token});}
  assert.equal(p.token,token);
  if(action==='commit'||action==='rollback'){b.exec(action.toUpperCase());token=null;return '{"ok":true}';}
  const q=map.get(p.id);assert.ok(q);assert.equal(q.mode,action);assert.equal(q.argc,p.args.length);const s=b.prepare(q.sql);
  return JSON.stringify(action==='read'?{ok:true,rows:s.all(...p.args)}:{ok:true,changes:s.run(...p.args).changes});
 }catch(e){if(token){b.exec('ROLLBACK');token=null;}return JSON.stringify({ok:false,error:String(e.message)});}});
 const mobile=mobileSync(adapter),peer=localId(a),device=localId(b);trustPeer(a,device);mobile.trust(peer);
 t.after(()=>{a.close();b.close();rmSync(root,{recursive:true,force:true});});
 const pull=()=>mobile.inbound(peer,exportEvents(a,mobile.status().clocks,100,{localOnly:true}));
 const push=()=>receiveEvents(a,device,mobile.outbound(peer,inventory(a),100));
 return {root,a,b,mobile,peer,device,pull,push,adapter};
}
const applied=(result,count)=>assert.deepEqual(result.results.map(x=>x.state),Array(count).fill('applied'));
test('mobile sync: generated source compiles fixed SQL against shared schema, no runtime SQL or Node modules',t=>{
 const f=fixture(t);assert.ok(manifest.length>=80);assert.equal(new Set(manifest.map(q=>q.sql)).size,manifest.length);
 for(const q of manifest){assert.ok(!q.sql.includes(';'));assert.equal(q.argc,q.sql.split('?').length-1);assert.ok(q.mode==='read'?/^(SELECT|WITH RECURSIVE) /.test(q.sql):/^(INSERT|UPDATE|DELETE) /.test(q.sql));}
 assert.throws(()=>f.adapter.run(db=>db.prepare('DROP TABLE entities').run()),/unregistered/);
 assert.equal(f.mobile.status().deviceId,f.device);
});
test('mobile sync: bidirectional portable study, calendar, work, habit, goal and native exam data',async t=>{
 const f=fixture(t),{a,b}=f;
 const sub=studyCommand(a,{action:'add',parentId:null,kind:'subject',title:'Course'}).items[0].id;
 const series=calendarCommand(a,{action:'series.create',title:'Lecture',subjectId:sub,date:'2026-12-01',until:'2026-12-08',start:'10:00',end:'11:00',timezone:'Asia/Aden',reminderMinutes:15});
 const project=(await worksCommand(a,':memory:',{action:'project.create',title:'Project'})).id;
 await worksCommand(a,':memory:',{action:'task.create',projectId:project,title:'Task',milestone:true});
 const habit=personalCommand(a,{action:'habit.create',title:'Study',metric:'duration',target:30,frequency:'daily',timezone:'Asia/Aden'}).id;
 const goal=personalCommand(a,{action:'goal.create',title:'Read',unit:'page',target:10}).id;
 const exam={format:'saeed.exam',version:1,contentId:randomUUID(),revision:1,title:'Exam',questions:[{id:'q',type:'single',prompt:'one',points:2,grading:'exact',options:[{id:'a',text:'A'},{id:'b',text:'B'}],correct:['a']}]};
 personalCommand(a,{action:'exam.import',exam});applied(f.pull(),7);
 assert.deepEqual(readWorks(b),readWorks(a));assert.deepEqual(readCalendar(b,{date:'2026-12-01',view:'month',timezone:'Asia/Aden'}),readCalendar(a,{date:'2026-12-01',view:'month',timezone:'Asia/Aden'}));
 // Mobile-originated operations use the same business logic and SQLite identity.
 personalCommand(b,{action:'habit.log',id:habit,sourceKey:'mobile',value:20});personalCommand(b,{action:'goal.log',id:goal,sourceKey:'mobile',value:5});
 const attempt=personalCommand(b,{action:'exam.start',id:exam.contentId}).id;personalCommand(b,{action:'exam.answer',id:attempt,version:1,questionId:'q',answer:['a']});personalCommand(b,{action:'exam.finish',id:attempt,version:2});
 applied(f.push(),5);assert.equal(readPersonal(a).goals[0].value,5);assert.equal(personalCommand(a,{action:'exam.read',id:attempt}).result.earned,2);
 const second=personalCommand(a,{action:'exam.start',id:exam.contentId}).id;personalCommand(a,{action:'exam.answer',id:second,version:1,questionId:'q',answer:['b']});personalCommand(a,{action:'exam.finish',id:second,version:2});applied(f.pull(),3);assert.equal(personalCommand(b,{action:'exam.read',id:second}).result.earned,0);
});
test('mobile sync: failed apply rolls back native-shaped transaction before preserving conflict and retry',t=>{
 const f=fixture(t),id=personalCommand(f.a,{action:'note.create',title:'Note'}).id;applied(f.pull(),1);
 personalCommand(f.a,{action:'note.edit',id,version:1,title:'Desktop',body:'A'});
 personalCommand(f.b,{action:'note.edit',id,version:1,title:'Mobile',body:'B'});
 const r=f.pull();assert.equal(r.results[0].state,'conflict');assert.equal(readPersonal(f.b).notes[0].title,'Mobile');assert.equal(f.mobile.status().pending.length,1);
 assert.equal(f.pull().results[0].state,'conflict');assert.equal(f.mobile.status().clocks.find(x=>x.deviceId===f.peer).sequence,1);
 // Revoked or nonpaired peer is blocked for both directions.
 f.mobile.revoke(f.peer);assert.throws(()=>f.pull(),/untrusted/);assert.throws(()=>f.mobile.outbound(f.peer,[]),/untrusted/);
});
test('mobile sync: metadata for submitted file remains sealed without claiming local bytes',async t=>{
 const f=fixture(t),path=join(f.root,'submission.txt');writeFileSync(path,'actual file');
 const id=(await worksCommand(f.a,join(f.root,'desktop','db.sqlite'),{action:'assignment.create',title:'Assignment'})).id;
 const v=await workFile(f.a,join(f.root,'desktop','db.sqlite'),{action:'add',ownerId:id,parentId:id,path});
 await worksCommand(f.a,join(f.root,'desktop','db.sqlite'),{action:'submission.record',ownerId:id,version:1,submittedAt:new Date().toISOString(),method:'local',files:[{versionId:v.id,role:'submitted'}]});
 applied(f.pull(),3);assert.equal(f.b.prepare('SELECT count(*) n FROM sealed_submissions').get().n,1);assert.equal(f.b.prepare('SELECT COUNT(*) n FROM local_blobs WHERE hash=?').get(v.hash).n,0);
 assert.throws(()=>f.b.exec('DELETE FROM submissions'),/immutable/);
});

test('mobile sync: portable orchestrator exchanges paired-device data over real TLS with no transaction across network waits',async t=>{
 const f=fixture(t),key=join(f.root,'key.pem'),cert=join(f.root,'cert.pem'),secret=newPairingSecret();
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-keyout',key,'-out',cert],{stdio:'ignore'});
 const certificate=readFileSync(cert),server=makeSyncServer({db:f.a,storage:new NodeBlobStorage(join(f.root,'desktop','vault')),key:readFileSync(key),cert:certificate,peerId:f.device,secret});
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();});
 const call=syncClient({host:'127.0.0.1',port:server.address().port,certificate,peerId:f.peer,localDeviceId:f.device,secret});
 personalCommand(f.a,{action:'note.create',title:'Desktop'});personalCommand(f.b,{action:'note.create',title:'Mobile'});
 const r=await f.mobile.exchange(f.peer,async request=>{f.b.exec('BEGIN IMMEDIATE');f.b.exec('ROLLBACK');return call(request);});
 assert.equal(r.stalled,false);assert.equal(r.sent,1);assert.equal(r.received,1);assert.deepEqual(readPersonal(f.a).notes,readPersonal(f.b).notes);
});
