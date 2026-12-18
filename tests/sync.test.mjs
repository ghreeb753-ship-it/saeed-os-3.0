import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash,randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {openDatabase} from '../apps/windows/runtime/today.mjs';
import {studyCommand} from '../apps/windows/runtime/study.mjs';
import {calendarCommand,readCalendar} from '../apps/windows/runtime/calendar.mjs';
import {worksCommand,readWorks,detail as workDetail,workFile} from '../apps/windows/runtime/works.mjs';
import {personalCommand,readPersonal} from '../apps/windows/runtime/personal.mjs';
import {NodeBlobStorage} from '../apps/windows/runtime/blob-storage.mjs';
import * as c from '../dist/db/core/src/index.js';
import {atomicChange} from '../dist/db/database/src/index.js';
import {localId,trustPeer,revokePeer,inventory,exportEvents,receiveEvents,pendingEvents} from '../apps/windows/runtime/sync-events.mjs';
import {newPairingSecret,makeSyncServer,syncClient,exchange,fetchBlob} from '../apps/windows/runtime/sync-transport.mjs';
const ev=()=>{const at=new Date().toISOString();return {eventId:randomUUID(),occurredAt:at,recordedAt:at};};
const ctx=currentContainerId=>({currentContainerId});
function fixture(t){const dir=mkdtempSync(join(tmpdir(),'saeed-sync-'));const a=openDatabase(join(dir,'a','db.sqlite')),b=openDatabase(join(dir,'b','db.sqlite'));t.after(()=>{a.close();b.close();rmSync(dir,{recursive:true,force:true});});trustPeer(a,localId(b));trustPeer(b,localId(a));return {dir,a,b,sa:new NodeBlobStorage(join(dir,'a','vault')),sb:new NodeBlobStorage(join(dir,'b','vault'))};}
const deliver=(a,b)=>receiveEvents(b,localId(a),exportEvents(a,inventory(b)));
const makeFolder=a=>{const id=randomUUID();c.addStudyItems(a,ev(),ctx(null),[{id,kind:'folder',title:'Study'}]);return id;};
async function lesson(f,bytes=Buffer.from('<html>درس</html>')){const hash=createHash('sha256').update(bytes).digest('hex'),doc=randomUUID(),link=randomUUID(),parent=makeFolder(f.a);await f.sa.put((async function*(){yield bytes;})(),{expectedHash:hash,expectedSize:bytes.length,maxBytes:bytes.length});const e=ev();atomicChange(f.a,{...e,entityId:doc,operation:'vault.blob.register',payload:{hash,sizeBytes:bytes.length,mediaType:'text/html'}},()=>f.a.prepare('INSERT INTO blobs VALUES(?,?,?,?)').run(hash,bytes.length,'text/html',e.recordedAt));c.registerDocument(f.a,ev(),{documentId:doc,hash,pageIds:['a','b','c'],protocol:'1'});c.linkDocument(f.a,ev(),ctx(parent),{id:link,documentId:doc,title:'HTML',tracked:true});return {doc,link,parent,hash,bytes};}
const page=(db,link,p)=>c.recordPage(db,ev(),c.readerSession(db,link),{v:1,kind:'page.complete',pageId:p});
async function network(t,f){const key=join(f.dir,'key.pem'),cert=join(f.dir,'cert.pem');execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost,IP:127.0.0.1','-keyout',key,'-out',cert],{stdio:'ignore'});const certificate=readFileSync(cert),secret=newPairingSecret();const s=makeSyncServer({db:f.a,storage:f.sa,key:readFileSync(key),cert:certificate,peerId:localId(f.b),secret});s.listen(0,'127.0.0.1');await once(s,'listening');t.after(()=>{s.closeAllConnections();s.close();});const options={host:'127.0.0.1',port:s.address().port,certificate,peerId:localId(f.a),localDeviceId:localId(f.b),secret};return {call:syncClient(options),options};}
test('sync: real study metadata, original identity, and tombstone roundtrip',t=>{const f=fixture(t),id=makeFolder(f.a);assert.equal(deliver(f.a,f.b).results[0].state,'applied');assert.equal(f.b.prepare('SELECT title FROM entities WHERE id=?').get(id).title,'Study');c.renameStudyItem(f.b,ev(),id,1,'Updated');assert.equal(deliver(f.b,f.a).results[0].state,'applied');c.deleteStudyItems(f.a,ev(),[{id,version:2}],true);assert.equal(deliver(f.a,f.b).results[0].state,'applied');assert.ok(f.b.prepare('SELECT deleted_at FROM entities WHERE id=?').get(id).deleted_at);c.deleteStudyItems(f.b,ev(),[{id,version:3}],false);assert.equal(deliver(f.b,f.a).results[0].state,'applied');assert.equal(f.a.prepare('SELECT deleted_at FROM entities WHERE id=?').get(id).deleted_at,null);});
test('sync: duplicate event retry does not duplicate rows',t=>{const f=fixture(t);makeFolder(f.a);const packet=exportEvents(f.a,[]);receiveEvents(f.b,localId(f.a),packet);assert.equal(receiveEvents(f.b,localId(f.a),packet).results[0].state,'duplicate');assert.equal(f.b.prepare('SELECT count(*) n FROM entities').get().n,1);});
test('sync: independent page completions merge and preserve per-device position',async t=>{const f=fixture(t),d=await lesson(f);assert.deepEqual(deliver(f.a,f.b).results.map(x=>x.state),Array(4).fill('applied'));page(f.a,d.link,'a');page(f.b,d.link,'b');deliver(f.a,f.b);deliver(f.b,f.a);assert.equal(c.progress(f.a).completedPages,2);assert.equal(c.progress(f.b).completedPages,2);assert.equal(f.a.prepare('SELECT count(*) n FROM reading_positions').get().n,2);});
test('sync: old epoch completion cannot undo explicit reset',async t=>{const f=fixture(t),d=await lesson(f);deliver(f.a,f.b);page(f.b,d.link,'b');c.resetProgress(f.a,ev(),d.doc,c.readerSession(f.a,d.link).epochId);deliver(f.b,f.a);deliver(f.a,f.b);assert.equal(c.progress(f.a).completedPages,0);assert.equal(c.progress(f.b).completedPages,0);assert.equal(f.a.prepare('SELECT count(*) n FROM completed_pages').get().n,1);});
test('sync: concurrent resets remain visible as conflicts without overwriting',async t=>{const f=fixture(t),d=await lesson(f);deliver(f.a,f.b);c.resetProgress(f.a,ev(),d.doc,c.readerSession(f.a,d.link).epochId);c.resetProgress(f.b,ev(),d.doc,c.readerSession(f.b,d.link).epochId);assert.equal(deliver(f.a,f.b).results[0].state,'conflict');assert.equal(deliver(f.b,f.a).results[0].state,'conflict');assert.equal(pendingEvents(f.a).length,1);});
test('sync: concurrent title edits preserve local changes and incoming payload',t=>{const f=fixture(t),id=makeFolder(f.a);deliver(f.a,f.b);c.renameStudyItem(f.a,ev(),id,1,'A');c.renameStudyItem(f.b,ev(),id,1,'B');assert.equal(deliver(f.a,f.b).results[0].state,'conflict');assert.equal(f.b.prepare('SELECT title FROM entities WHERE id=?').get(id).title,'B');assert.equal(JSON.parse(f.b.prepare('SELECT envelope_json FROM sync_inbox_v1').all().at(-1).envelope_json).payload.title,'A');});
test('sync: unsupported event retained but not acknowledged',t=>{const f=fixture(t);atomicChange(f.a,{...ev(),entityId:randomUUID(),operation:'unsupported.example',payload:{}},()=>{});assert.equal(deliver(f.a,f.b).results[0].state,'unsupported');assert.equal(inventory(f.b).length,0);assert.equal(pendingEvents(f.b)[0].state,'unsupported');});
test('sync: sequence gap not acknowledged and retry succeeds after predecessor',t=>{const f=fixture(t);makeFolder(f.a);makeFolder(f.a);const packet=exportEvents(f.a,[]);assert.equal(receiveEvents(f.b,localId(f.a),{...packet,body:{events:[packet.body.events[1]]}}).results[0].state,'pending');assert.equal(inventory(f.b).length,0);assert.deepEqual(receiveEvents(f.b,localId(f.a),packet).results.map(x=>x.state),['applied','applied']);});
test('sync: altered duplicate rejected',t=>{const f=fixture(t);makeFolder(f.a);const p=exportEvents(f.a,[]);receiveEvents(f.b,localId(f.a),p);p.body.events[0].payload.entries[0].title='Changed';assert.throws(()=>receiveEvents(f.b,localId(f.a),p),/collision/);});
test('sync: peer revocation blocks ingestion',t=>{const f=fixture(t);makeFolder(f.a);revokePeer(f.b,localId(f.a));assert.throws(()=>deliver(f.a,f.b),/untrusted/);});
test('sync: TLS roundtrip with independent databases, resumable actual file and verified hash',async t=>{const f=fixture(t),d=await lesson(f,randomBytes(600000)),{call}=await network(t,f);const r=await exchange(f.b,localId(f.a),call);assert.equal(r.received,4);assert.equal(r.stalled,false);page(f.b,d.link,'b');page(f.a,d.link,'a');const rr=await exchange(f.b,localId(f.a),call);assert.equal(rr.sent,1);assert.equal(rr.received,1);assert.equal(c.progress(f.a).completedPages,2);assert.deepEqual(await fetchBlob(f.b,f.sb,call,d.hash,{maxChunks:1}),{complete:false,offset:262144});assert.equal(f.b.prepare('SELECT state FROM local_blobs').get().state,'partial');assert.deepEqual(await fetchBlob(f.b,f.sb,call,d.hash),{complete:true,offset:600000});assert.deepEqual(readFileSync(f.sb.objectPath(d.hash)),d.bytes);assert.equal(f.b.prepare('SELECT state FROM local_blobs').get().state,'available');});
test('sync: TLS rejects wrong secret and revoked peer',async t=>{const f=fixture(t),{call,options}=await network(t,f);await assert.rejects(syncClient({...options,secret:newPairingSecret()})({action:'inventory'}));revokePeer(f.a,localId(f.b));await assert.rejects(call({action:'inventory'}));});
test('sync: corrupt chunk rejected, no available object',async t=>{const f=fixture(t),d=await lesson(f);deliver(f.a,f.b);const fake=async()=>({hash:d.hash,size:d.bytes.length,offset:0,bytes:d.bytes.toString('base64'),chunkHash:'0'.repeat(64)});await assert.rejects(fetchBlob(f.b,f.sb,fake,d.hash),/chunk mismatch/);assert.equal(await f.sb.inspect({hash:d.hash,sizeBytes:d.bytes.length}),'missing');});
test('sync: full-object hash verified even if chunk checksum valid',async t=>{const f=fixture(t),d=await lesson(f);deliver(f.a,f.b);const raw=Buffer.alloc(d.bytes.length,7);const fake=async()=>({hash:d.hash,size:d.bytes.length,offset:0,bytes:raw.toString('base64'),chunkHash:createHash('sha256').update(raw).digest('hex')});await assert.rejects(fetchBlob(f.b,f.sb,fake,d.hash),/hash mismatch/);assert.equal(await f.sb.inspect({hash:d.hash,sizeBytes:d.bytes.length}),'missing');});
test('sync: inbox conflict survives database reopen',t=>{const f=fixture(t),id=makeFolder(f.a);deliver(f.a,f.b);c.renameStudyItem(f.a,ev(),id,1,'One');c.renameStudyItem(f.b,ev(),id,1,'Two');deliver(f.a,f.b);const reopened=openDatabase(join(f.dir,'b','db.sqlite'));try{assert.equal(pendingEvents(reopened)[0].state,'conflict');assert.equal(reopened.prepare('SELECT title FROM entities WHERE id=?').get(id).title,'Two');}finally{reopened.close();}});
test('sync: TLS rejects a different certificate',async t=>{const f=fixture(t),{options}=await network(t,f);const key=join(f.dir,'other.key'),cert=join(f.dir,'other.crt');execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=other','-keyout',key,'-out',cert],{stdio:'ignore'});await assert.rejects(syncClient({...options,certificate:readFileSync(cert)})({action:'inventory'}));});
test('sync audit: export selects only missing events with bounded ordered batches',t=>{const f=fixture(t);for(let i=0;i<130;i++)makeFolder(f.a);const origin=localId(f.a);const first=exportEvents(f.a,[{deviceId:origin,sequence:119}],5);assert.deepEqual(first.body.events.map(x=>x.sequence),[120,121,122,123,124]);assert.deepEqual(exportEvents(f.a,[{deviceId:origin,sequence:124}],100).body.events.map(x=>x.sequence),[125,126,127,128,129,130]);assert.equal(exportEvents(f.a,[{deviceId:origin,sequence:130}],5).body.events.length,0);assert.throws(()=>exportEvents(f.a,[],101));});
test('sync audit: multiple origin cursors remain independently filtered and ordered',t=>{const f=fixture(t);const id=makeFolder(f.a);deliver(f.a,f.b);c.renameStudyItem(f.b,ev(),id,1,'B');deliver(f.b,f.a);makeFolder(f.a);const a=localId(f.a),b=localId(f.b);const p=exportEvents(f.a,[{deviceId:a,sequence:1},{deviceId:b,sequence:0}],100);assert.deepEqual(p.body.events.map(x=>[x.deviceId,x.sequence]),[[b,1],[a,2]]);assert.deepEqual(exportEvents(f.a,[{deviceId:a,sequence:2}],1).body.events.map(x=>x.deviceId),[b]);});

// Reordering is a full, versioned sibling-list operation; conflicts must preserve the local tree.
const ordering=(db,p)=>c.studyChildren(db,p).map(r=>({id:r.id,version:r.version}));
const reorder=(db,p,items)=>studyCommand(db,{action:'reorder',parentId:p,items});
test('sync: reorder preserves explicit sibling order and versions across devices',t=>{
 const f=fixture(t),p=makeFolder(f.a);const ids=[randomUUID(),randomUUID(),randomUUID()];
 c.addStudyItems(f.a,ev(),ctx(p),ids.map((id,sortKey)=>({id,kind:'folder',title:id,sortKey})));
 deliver(f.a,f.b);reorder(f.a,p,ordering(f.a,p).reverse());
 const r=deliver(f.a,f.b);assert.equal(r.results[0].state,'applied');
 assert.deepEqual(ordering(f.a,p),ordering(f.b,p));assert.deepEqual(ordering(f.b,p).map(r=>r.id),[...ids].reverse());
 reorder(f.b,p,ordering(f.b,p).reverse());assert.equal(deliver(f.b,f.a).results[0].state,'applied');
 assert.deepEqual(ordering(f.a,p).map(r=>r.id),ids);
});
test('sync: reorder conflicts with concurrent sibling addition without losing local order',t=>{
 const f=fixture(t),p=makeFolder(f.a);c.addStudyItems(f.a,ev(),ctx(p),[1,2].map(sortKey=>({id:randomUUID(),kind:'folder',title:String(sortKey),sortKey})));deliver(f.a,f.b);
 reorder(f.a,p,ordering(f.a,p).reverse());c.addStudyItems(f.b,ev(),ctx(p),[{id:randomUUID(),kind:'folder',title:'Third',sortKey:3}]);
 const original=ordering(f.b,p);const r=deliver(f.a,f.b);assert.equal(r.results[0].state,'conflict');assert.match(r.results[0].reason,/sibling/);assert.deepEqual(ordering(f.b,p),original);assert.equal(pendingEvents(f.b)[0].state,'conflict');
});
test('sync: malformed partial reorder cannot mutate siblings',t=>{
 const f=fixture(t),p=makeFolder(f.a);c.addStudyItems(f.a,ev(),ctx(p),[1,2].map(sortKey=>({id:randomUUID(),kind:'folder',title:String(sortKey),sortKey})));deliver(f.a,f.b);
 reorder(f.a,p,ordering(f.a,p).reverse());const packet=exportEvents(f.a,inventory(f.b));const original=ordering(f.b,p);packet.body.events[0].payload.items.splice(1);
 assert.equal(receiveEvents(f.b,localId(f.a),packet).results[0].state,'conflict');assert.deepEqual(ordering(f.b,p),original);
});
function otherPeer(t,f,label){const db=openDatabase(join(f.dir,label,'db.sqlite'));t.after(()=>db.close());return db;}
function pair(a,b){trustPeer(a,localId(b));trustPeer(b,localId(a));}
test('sync: direct TLS exchange does not forward events from third-party origins on pull or push',async t=>{
 const f=fixture(t),cdb=otherPeer(t,f,'c'),ddb=otherPeer(t,f,'d');pair(f.a,cdb);pair(f.b,ddb);
 const cId=makeFolder(cdb),dId=makeFolder(ddb);assert.equal(deliver(cdb,f.a).results[0].state,'applied');assert.equal(deliver(ddb,f.b).results[0].state,'applied');
 const aId=makeFolder(f.a),bId=makeFolder(f.b);const {call}=await network(t,f);const result=await exchange(f.b,localId(f.a),call);
 assert.equal(result.received,1);assert.equal(result.sent,1);assert.equal(result.stalled,false);
 const has=(db,id)=>Boolean(db.prepare('SELECT 1 FROM entities WHERE id=?').get(id));
 assert.ok(has(f.a,bId));assert.ok(has(f.b,aId));assert.ok(has(f.a,cId));assert.ok(has(f.b,dId));assert.equal(has(f.b,cId),false);assert.equal(has(f.a,dId),false);
 // The general developer export remains available for inspection; the transport never relays it.
 assert.ok(exportEvents(f.a,[]).body.events.some(e=>e.deviceId===localId(cdb)));assert.ok(exportEvents(f.a,[],100,{localOnly:true}).body.events.every(e=>e.deviceId===localId(f.a)));
});

test('sync: root reorder normalizes the command to ids and versions',t=>{
 const f=fixture(t),first=makeFolder(f.a),second=makeFolder(f.a);deliver(f.a,f.b);
 const requested=[{id:second,version:1,title:'ignored'},{id:first,version:1,extra:true}];reorder(f.a,null,requested);
 const packet=exportEvents(f.a,inventory(f.b));assert.deepEqual(packet.body.events[0].payload.items,[{id:second,version:1},{id:first,version:1}]);
 assert.equal(receiveEvents(f.b,localId(f.a),packet).results[0].state,'applied');assert.deepEqual(ordering(f.b,null).map(x=>x.id),[second,first]);
});
test('sync: malformed duplicate reorder cannot mutate siblings',t=>{
 const f=fixture(t);makeFolder(f.a);makeFolder(f.a);deliver(f.a,f.b);reorder(f.a,null,ordering(f.a,null).reverse());
 const packet=exportEvents(f.a,inventory(f.b));packet.body.events[0].payload.items[1]={...packet.body.events[0].payload.items[0]};
 const original=ordering(f.b,null);assert.equal(receiveEvents(f.b,localId(f.a),packet).results[0].state,'conflict');assert.deepEqual(ordering(f.b,null),original);
});

const calendarOpts={title:'برمجة',date:'2026-12-06',until:'2026-12-20',start:'08:00',end:'09:00',timezone:'Asia/Aden',doctor:'د. أحمد',room:'12',lectureType:'نظري',notes:'مراجعة',reminderMinutes:15};
const calendarSeries=(db,extra={})=>calendarCommand(db,{action:'series.create',...calendarOpts,...extra});
const calendarRead=db=>readCalendar(db,{date:'2026-12-06',view:'month',timezone:'Asia/Aden'},'2027-01-01T00:00:00.000Z');
const lectureData=(db,id)=>calendarRead(db).events.find(x=>x.id===id);
test('sync calendar: original weekly series, subject, exceptional lecture and reminders replay over TLS',async t=>{
 const f=fixture(t),subject=randomUUID();c.addStudyItems(f.a,ev(),ctx(null),[{id:subject,kind:'subject',title:'برمجة'}]);
 const series=calendarSeries(f.a,{subjectId:subject});const exception=calendarCommand(f.a,{action:'lecture.exception',...calendarOpts,date:'2026-12-08',subjectId:subject,reminderMinutes:null});
 const personal=calendarCommand(f.a,{action:'event.create',title:'مراجعة',date:'2026-12-09',start:'10:00',end:'11:00',timezone:'Asia/Aden',notes:'كتاب'});
 const {call}=await network(t,f);const r=await exchange(f.b,localId(f.a),call);assert.equal(r.received,4);assert.equal(r.stalled,false);
 assert.equal(f.b.prepare('SELECT COUNT(*) n FROM lecture_series').get().n,1);
 assert.equal(f.b.prepare('SELECT COUNT(*) n FROM lecture_sessions').get().n,4);
 assert.equal(f.b.prepare('SELECT COUNT(*) n FROM reminders').get().n,3);
 for(const id of [...series.sessionIds,exception.id,personal.id]){
  const a=lectureData(f.a,id),b=lectureData(f.b,id);assert.deepEqual(b,a);
 }
 assert.deepEqual(f.b.prepare('SELECT * FROM reminders ORDER BY id').all(),f.a.prepare('SELECT * FROM reminders ORDER BY id').all());
});
test('sync calendar: postpone then attendance and cancellation in both directions',t=>{
 const f=fixture(t),series=calendarSeries(f.a),id=series.sessionIds[0],second=series.sessionIds[1];assert.equal(deliver(f.a,f.b).results[0].state,'applied');
 calendarCommand(f.b,{action:'lecture.postpone',id,version:1,date:'2026-12-07',start:'10:00',end:'11:00',reason:'تأجيل'});
 assert.equal(deliver(f.b,f.a).results[0].state,'applied');assert.equal(lectureData(f.a,id).original_start,'2026-12-06T05:00:00.000Z');assert.equal(lectureData(f.a,id).start,'2026-12-07T07:00:00.000Z');
 assert.equal(f.a.prepare('SELECT due_at FROM reminders WHERE target_id=?').get(id).due_at,'2026-12-07T06:45:00.000Z');
 const a=calendarCommand(f.a,{action:'attendance.mark',id,version:2,state:'present',notes:'حضر'});
 assert.equal(deliver(f.a,f.b).results[0].state,'applied');assert.equal(lectureData(f.b,id).attendance,'present');
 calendarCommand(f.b,{action:'attendance.mark',id,version:2,attendanceVersion:1,state:'late',notes:'تأخر'});
 assert.equal(deliver(f.b,f.a).results[0].state,'applied');assert.equal(lectureData(f.a,id).attendance,'late');assert.equal(f.a.prepare('SELECT id FROM attendance WHERE lecture_id=?').get(id).id,a.id);
 calendarCommand(f.a,{action:'lecture.cancel',id:second,version:1,reason:'إلغاء'});
 assert.equal(deliver(f.a,f.b).results[0].state,'applied');assert.equal(lectureData(f.b,second).status,'cancelled');
 assert.equal(f.b.prepare('SELECT state FROM reminders WHERE target_id=?').get(second).state,'cancelled');
});
test('sync calendar: concurrent attendance preserves both records as a durable conflict',t=>{
 const f=fixture(t),id=calendarSeries(f.a).sessionIds[0];deliver(f.a,f.b);
 calendarCommand(f.a,{action:'attendance.mark',id,version:1,state:'present',notes:'A'});
 calendarCommand(f.b,{action:'attendance.mark',id,version:1,state:'absent',notes:'B'});
 assert.equal(deliver(f.a,f.b).results[0].state,'conflict');assert.equal(lectureData(f.b,id).attendance,'absent');
 assert.equal(deliver(f.b,f.a).results[0].state,'conflict');assert.equal(lectureData(f.a,id).attendance,'present');
 assert.equal(JSON.parse(f.b.prepare("SELECT envelope_json FROM sync_inbox_v1 WHERE state='conflict'").get().envelope_json).payload.state,'present');
});
test('sync calendar: malformed recurrence is rolled back without any partial lecture or reminder',t=>{
 const f=fixture(t);calendarSeries(f.a);const packet=exportEvents(f.a,[]);packet.body.events[0].payload.slots[1].startsAt='2026-12-13T06:00:00.000Z';
 assert.equal(receiveEvents(f.b,localId(f.a),packet).results[0].state,'conflict');
 for(const table of ['entities','lecture_sessions','lecture_series','reminders','change_events'])assert.equal(f.b.prepare('SELECT COUNT(*) n FROM '+table).get().n,0);
 assert.equal(pendingEvents(f.b).length,1);
});
test('sync calendar: DST weekly recurrence preserves explicit UTC instants',t=>{
 const f=fixture(t);calendarSeries(f.a,{date:'2026-03-01',until:'2026-03-15',timezone:'America/New_York'});assert.equal(deliver(f.a,f.b).results[0].state,'applied');
 assert.deepEqual(f.b.prepare('SELECT starts_at FROM lecture_sessions ORDER BY starts_at').all().map(x=>x.starts_at),['2026-03-01T13:00:00.000Z','2026-03-08T12:00:00.000Z','2026-03-15T12:00:00.000Z']);
});
test('sync calendar: concurrent postponement is kept rather than overwritten',t=>{
 const f=fixture(t),id=calendarSeries(f.a).sessionIds[0];deliver(f.a,f.b);
 calendarCommand(f.a,{action:'lecture.postpone',id,version:1,date:'2026-12-07',start:'10:00',end:'11:00'});
 calendarCommand(f.b,{action:'lecture.postpone',id,version:1,date:'2026-12-08',start:'10:00',end:'11:00'});
 assert.equal(deliver(f.a,f.b).results[0].state,'conflict');assert.equal(lectureData(f.b,id).start,'2026-12-08T07:00:00.000Z');assert.equal(f.b.prepare('SELECT due_at FROM reminders WHERE target_id=?').get(id).due_at,'2026-12-08T06:45:00.000Z');
});

test('sync calendar: mid-transaction write failure rolls back series, children, reminders and log',t=>{
 const f=fixture(t);calendarSeries(f.a);
 f.b.exec("CREATE TRIGGER reject_sync_lecture BEFORE INSERT ON lecture_sessions WHEN NEW.starts_at LIKE '2026-12-13%' BEGIN SELECT RAISE(ABORT,'simulated mid-series failure'); END;");
 const result=deliver(f.a,f.b);assert.equal(result.results[0].state,'conflict');
 for(const table of ['entities','lecture_sessions','lecture_series','reminders','change_events'])assert.equal(f.b.prepare('SELECT COUNT(*) n FROM '+table).get().n,0);
 assert.equal(inventory(f.b).length,0);assert.equal(pendingEvents(f.b).length,1);
});
test('sync calendar: personal event with mismatched local dates rejected',t=>{
 const f=fixture(t);calendarCommand(f.a,{action:'event.create',title:'مراجعة',date:'2026-12-09',start:'10:00',end:'11:00',timezone:'Asia/Aden'});
 const packet=exportEvents(f.a,[]);packet.body.events[0].payload.endsAt='2026-12-10T09:00:00.000Z';assert.equal(receiveEvents(f.b,localId(f.a),packet).results[0].state,'conflict');
 assert.equal(f.b.prepare("SELECT COUNT(*) n FROM entities WHERE kind='event'").get().n,0);
});

test('sync personal: habit logs from paired devices merge distinct sources and preserve identities',t=>{
 const f=fixture(t),h=personalCommand(f.a,{action:'habit.create',title:'مذاكرة',metric:'duration',frequency:'daily',timezone:'Asia/Aden',target:30}).id;
 assert.equal(deliver(f.a,f.b).results[0].state,'applied');
 const at=new Date().toISOString();const a=personalCommand(f.a,{action:'habit.log',id:h,sourceKey:'morning',at,value:20}),b=personalCommand(f.b,{action:'habit.log',id:h,sourceKey:'evening',at,value:15});
 assert.equal(deliver(f.a,f.b).results[0].state,'applied');assert.equal(deliver(f.b,f.a).results[0].state,'applied');
 for(const d of [f.a,f.b]){assert.equal(readPersonal(d).habits[0].stats.history[0].value,35);assert.deepEqual(d.prepare('SELECT id FROM habit_logs ORDER BY id').all().map(x=>x.id),[a.id,b.id].sort());}
 personalCommand(f.a,{action:'habit.freeze',id:h,version:1,at,frozen:true});assert.equal(deliver(f.a,f.b).results[0].state,'applied');assert.equal(readPersonal(f.b).habits[0].stats.history[0].state,'frozen');
 personalCommand(f.b,{action:'habit.freeze',id:h,version:2,at,frozen:false});assert.equal(deliver(f.b,f.a).results[0].state,'applied');assert.equal(readPersonal(f.a).habits[0].stats.history[0].state,'done');
});
test('sync personal: standalone note create/edit/archive/unarchive roundtrip',t=>{
 const f=fixture(t),id=personalCommand(f.a,{action:'note.create',title:'ملاحظات',body:'أول درس'}).id;
 assert.equal(deliver(f.a,f.b).results[0].state,'applied');
 personalCommand(f.b,{action:'note.edit',id,version:1,title:'ملاحظات جديدة',body:'مراجعة الفصل'});assert.equal(deliver(f.b,f.a).results[0].state,'applied');assert.equal(JSON.parse(readPersonal(f.a).notes[0].data_json).body,'مراجعة الفصل');
 personalCommand(f.a,{action:'item.archive',id,kind:'note',version:2,archived:true});assert.equal(deliver(f.a,f.b).results[0].state,'applied');assert.ok(readPersonal(f.b).notes[0].archived_at);
 personalCommand(f.b,{action:'item.archive',id,kind:'note',version:3,archived:false});assert.equal(deliver(f.b,f.a).results[0].state,'applied');assert.equal(readPersonal(f.a).notes[0].archived_at,null);
});
test('sync personal: concurrent note changes remain durable without overwriting the receiver',t=>{
 const f=fixture(t),id=personalCommand(f.a,{action:'note.create',title:'ملاحظات'}).id;deliver(f.a,f.b);
 personalCommand(f.a,{action:'note.edit',id,version:1,title:'A',body:'one'});personalCommand(f.b,{action:'note.edit',id,version:1,title:'B',body:'two'});
 assert.equal(deliver(f.a,f.b).results[0].state,'conflict');assert.equal(readPersonal(f.b).notes[0].title,'B');assert.equal(pendingEvents(f.b).length,1);
 assert.equal(deliver(f.b,f.a).results[0].state,'conflict');assert.equal(readPersonal(f.a).notes[0].title,'A');
});
test('sync personal: goal contributions remain append-only and totals roundtrip over TLS',async t=>{
 const f=fixture(t),id=personalCommand(f.a,{action:'goal.create',title:'التقدم',unit:'صفحة',target:100}).id;
 const {call}=await network(t,f);assert.equal((await exchange(f.b,localId(f.a),call)).received,1);
 personalCommand(f.b,{action:'goal.log',id,value:12.5,sourceKey:'one'});assert.equal((await exchange(f.b,localId(f.a),call)).sent,1);
 personalCommand(f.a,{action:'goal.log',id,value:7.5,sourceKey:'two'});assert.equal((await exchange(f.b,localId(f.a),call)).received,1);
 for(const d of [f.a,f.b]){assert.equal(readPersonal(d).goals[0].value,20);assert.equal(d.prepare('SELECT COUNT(*) n FROM goal_contributions').get().n,2);assert.throws(()=>d.exec('DELETE FROM goal_contributions'),/immutable/);}
});
test('sync personal: conflicting goal entries are retained instead of inflating totals',t=>{
 const f=fixture(t),id=personalCommand(f.a,{action:'goal.create',title:'هدف',unit:'صفحة',target:100}).id;deliver(f.a,f.b);
 personalCommand(f.a,{action:'goal.log',id,value:10,sourceKey:'same'});personalCommand(f.b,{action:'goal.log',id,value:20,sourceKey:'same'});
 assert.equal(deliver(f.a,f.b).results[0].state,'conflict');assert.equal(readPersonal(f.b).goals[0].value,20);assert.equal(pendingEvents(f.b).length,1);
});
test('sync personal: forged habit period rejected without inserting activity',t=>{
 const f=fixture(t),id=personalCommand(f.a,{action:'habit.create',title:'مذاكرة',metric:'count',frequency:'daily',timezone:'Asia/Aden',target:2}).id;deliver(f.a,f.b);
 personalCommand(f.a,{action:'habit.log',id,sourceKey:'source',value:1});const packet=exportEvents(f.a,inventory(f.b));packet.body.events[0].payload.key='1900-01-01';
 assert.equal(receiveEvents(f.b,localId(f.a),packet).results[0].state,'conflict');assert.equal(f.b.prepare('SELECT COUNT(*) n FROM habit_logs').get().n,0);
});
test('sync work: forged scoped note remains a conflict instead of becoming standalone',t=>{
 const f=fixture(t);atomicChange(f.a,{...ev(),entityId:randomUUID(),operation:'note.create',payload:{ownerId:randomUUID(),parentId:randomUUID(),title:'work note',body:'data'}},()=>{});
 assert.equal(deliver(f.a,f.b).results[0].state,'conflict');assert.equal(readPersonal(f.b).notes.length,0);assert.equal(pendingEvents(f.b).length,1);
});

const work=(f,d,r)=>worksCommand(d,join(f.dir,d===f.a?'a':'b','db.sqlite'),r);
const file=(f,d,r)=>workFile(d,join(f.dir,d===f.a?'a':'b','db.sqlite'),r);
const applied=(a,b,n)=>assert.deepEqual(deliver(a,b).results.map(x=>x.state),Array(n).fill('applied'));
const version=(d,id)=>d.prepare('SELECT version FROM entities WHERE id=?').get(id).version;
const sampleExam=(contentId=randomUUID(),revision=1)=>({format:'saeed.exam',version:1,contentId,revision,title:'اختبار',durationSeconds:600,questions:[{id:'q1',type:'single',prompt:'one',points:2,grading:'exact',options:[{id:'a',text:'A'},{id:'b',text:'B'}],correct:['a']},{id:'q2',type:'text',prompt:'explain',points:3,grading:'manual'}]});
test('sync work: project, assignment, milestone, scoped folders/notes and opposite-device states',async t=>{
 const f=fixture(t),sub=randomUUID();c.addStudyItems(f.a,ev(),ctx(null),[{id:sub,kind:'subject',title:'Math'}]);
 const a=(await work(f,f.a,{action:'assignment.create',title:'واجب',subjectId:sub,dueAt:'2027-01-01T00:00:00.000Z'})).id;
 const p=(await work(f,f.a,{action:'project.create',title:'مشروع'})).id;
 const task=(await work(f,f.a,{action:'task.create',title:'مهمة',projectId:p,milestone:true})).id;
 const root=readWorks(f.a).projects[0].folder_id,folder=(await work(f,f.a,{action:'folder.create',ownerId:p,parentId:root,title:'ملفات'})).id;
 const note=(await work(f,f.a,{action:'note.create',ownerId:p,parentId:folder,title:'ملاحظات',body:'عمل'})).id;
 applied(f.a,f.b,6);assert.deepEqual(readWorks(f.b),readWorks(f.a));assert.deepEqual(workDetail(f.b,p),workDetail(f.a,p));assert.equal(workDetail(f.b,p).nodes.find(x=>x.id===note).parent_id,folder);
 await work(f,f.b,{action:'item.state',id:task,version:1,state:'done'});await work(f,f.b,{action:'item.edit',id:a,version:1,title:'واجب معدل'});await work(f,f.b,{action:'item.state',id:a,version:2,state:'done'});applied(f.b,f.a,3);assert.equal(readWorks(f.a).projects[0].done,1);assert.deepEqual(readWorks(f.a),readWorks(f.b));
 await work(f,f.a,{action:'item.state',id:p,version:1,state:'archived'});applied(f.a,f.b,1);assert.ok(readWorks(f.b).projects[0].archived_at);
});
test('sync work: concurrent edits and cross-owner note are retained, never overwrite',async t=>{
 const f=fixture(t),a=(await work(f,f.a,{action:'project.create',title:'A'})).id,b=(await work(f,f.a,{action:'project.create',title:'B'})).id;applied(f.a,f.b,2);
 await work(f,f.a,{action:'item.edit',id:a,version:1,title:'A local'});await work(f,f.b,{action:'item.edit',id:a,version:1,title:'A remote'});
 assert.equal(deliver(f.a,f.b).results[0].state,'conflict');assert.equal(readWorks(f.b).projects.find(x=>x.id===a).title,'A remote');
 const f2=fixture(t),a2=(await work(f2,f2.a,{action:'project.create',title:'A'})).id,b2=(await work(f2,f2.a,{action:'project.create',title:'B'})).id;applied(f2.a,f2.b,2);
 await work(f2,f2.a,{action:'note.create',ownerId:a2,parentId:a2,title:'note',body:'data'});const packet=exportEvents(f2.a,inventory(f2.b));packet.body.events[0].payload.ownerId=b2;
 assert.equal(receiveEvents(f2.b,localId(f2.a),packet).results[0].state,'conflict');assert.equal(readPersonal(f2.b).notes.length,0);
});
test('sync work: file versions, sealed submission, real TLS and verified missing bytes',async t=>{
 const f=fixture(t),id=(await work(f,f.a,{action:'assignment.create',title:'تسليم'})).id,src=join(f.dir,'answer.txt');
 writeFileSync(src,'first');const v1=await file(f,f.a,{action:'add',ownerId:id,parentId:id,path:src});writeFileSync(src,'second');const v2=await file(f,f.a,{action:'revise',ownerId:id,id:v1.ownerId,version:1,path:src});
 const s=(await work(f,f.a,{action:'submission.record',ownerId:id,version:1,submittedAt:new Date().toISOString(),method:'upload',files:[{versionId:v1.id,role:'submitted'},{versionId:v2.id,role:'evidence'}]})).id;
 const {call}=await network(t,f);const result=await exchange(f.b,localId(f.a),call);assert.equal(result.received,4);assert.equal(result.stalled,false);
 assert.equal(workDetail(f.b,id).submissions[0].id,s);assert.deepEqual(workDetail(f.b,id),workDetail(f.a,id));assert.throws(()=>f.b.exec('DELETE FROM submissions'),/immutable/);
 for(const v of [v1,v2]){assert.equal(await f.sb.inspect(v),'missing');assert.equal((await fetchBlob(f.b,f.sb,call,v.hash)).complete,true);assert.equal(await f.sb.inspect(v),'available');}
 await work(f,f.b,{action:'file.trash',ownerId:id,id:v1.ownerId,version:2});assert.equal((await exchange(f.b,localId(f.a),call)).sent,1);assert.ok(workDetail(f.a,id).files[0].deleted_at);
 assert.equal(workDetail(f.a,id).submissions[0].files.length,2);await work(f,f.a,{action:'file.restore',ownerId:id,id:v1.ownerId,version:3});assert.equal((await exchange(f.b,localId(f.a),call)).received,1);assert.equal(workDetail(f.b,id).files[0].deleted_at,null);
});
test('sync work: tampered submission rolls back every row and no cursor advance',async t=>{
 const f=fixture(t),a=(await work(f,f.a,{action:'assignment.create',title:'A'})).id,b=(await work(f,f.a,{action:'assignment.create',title:'B'})).id;applied(f.a,f.b,2);
 const src=join(f.dir,'answer.txt');writeFileSync(src,'first');const v=await file(f,f.a,{action:'add',ownerId:a,parentId:a,path:src});applied(f.a,f.b,1);
 await work(f,f.a,{action:'submission.record',ownerId:a,version:1,submittedAt:new Date().toISOString(),method:'upload',files:[{versionId:v.id,role:'submitted'}]});
 const p=exportEvents(f.a,inventory(f.b));p.body.events[0].payload.files.push({versionId:randomUUID(),role:'submitted'});assert.equal(receiveEvents(f.b,localId(f.a),p).results[0].state,'conflict');assert.equal(workDetail(f.b,a).submissions.length,0);assert.equal(version(f.b,a),1);
});
test('sync exam: timed native import, start, answer, finish, manual grade, retry and abandon',async t=>{
 const f=fixture(t),exam=sampleExam(),id=exam.contentId;
 personalCommand(f.a,{action:'exam.import',exam});const {call}=await network(t,f);assert.equal((await exchange(f.b,localId(f.a),call)).received,1);
 const attempt=personalCommand(f.b,{action:'exam.start',id,mode:'timed'}).id;assert.equal((await exchange(f.b,localId(f.a),call)).sent,1);
 personalCommand(f.a,{action:'exam.answer',id:attempt,version:1,questionId:'q1',answer:['a']});personalCommand(f.a,{action:'exam.answer',id:attempt,version:2,questionId:'q2',answer:['explanation']});personalCommand(f.a,{action:'exam.finish',id:attempt,version:3});
 assert.equal((await exchange(f.b,localId(f.a),call)).received,3);assert.equal(personalCommand(f.b,{action:'exam.read',id:attempt}).result.pending,3);
 personalCommand(f.b,{action:'exam.grade',id:attempt,version:4,questionId:'q2',score:1});assert.equal((await exchange(f.b,localId(f.a),call)).sent,1);
 assert.equal(personalCommand(f.a,{action:'exam.read',id:attempt}).result.earned,3);assert.deepEqual(personalCommand(f.a,{action:'exam.read',id:attempt}),personalCommand(f.b,{action:'exam.read',id:attempt}));
 const retry=personalCommand(f.a,{action:'exam.start',id,retryId:attempt,mode:'practice'}).id;personalCommand(f.a,{action:'exam.abandon',id:retry,version:1});assert.equal((await exchange(f.b,localId(f.a),call)).received,2);const r=personalCommand(f.b,{action:'exam.read',id:retry});assert.equal(r.state,'abandoned');assert.deepEqual(r.questions.map(q=>q.id),['q2']);
});
test('sync exam: revisions preserve in-progress pinned questions and reject concurrent import',t=>{
 const f=fixture(t),exam=sampleExam();personalCommand(f.a,{action:'exam.import',exam});applied(f.a,f.b,1);const id=personalCommand(f.a,{action:'exam.start',id:exam.contentId}).id;applied(f.a,f.b,1);
 const v2={...exam,revision:2,title:'v2'};personalCommand(f.b,{action:'exam.import',exam:v2});applied(f.b,f.a,1);assert.equal(personalCommand(f.a,{action:'exam.read',id}).revision,1);
 personalCommand(f.a,{action:'exam.import',exam:{...v2,revision:3,title:'A'}});personalCommand(f.b,{action:'exam.import',exam:{...v2,revision:3,title:'B'}});assert.equal(deliver(f.a,f.b).results[0].state,'conflict');assert.equal(readPersonal(f.b).exams[0].title,'B');
});
test('sync exam: invalid forged answers rejected without partial state',t=>{
 const f=fixture(t),exam=sampleExam();personalCommand(f.a,{action:'exam.import',exam});const id=personalCommand(f.a,{action:'exam.start',id:exam.contentId}).id;applied(f.a,f.b,2);
 personalCommand(f.a,{action:'exam.answer',id,version:1,questionId:'q1',answer:['a']});const packet=exportEvents(f.a,inventory(f.b));packet.body.events[0].payload.answer=['invalid option'];assert.equal(receiveEvents(f.b,localId(f.a),packet).results[0].state,'conflict');assert.equal(version(f.b,id),1);assert.equal(f.b.prepare('SELECT count(*) n FROM exam_answers').get().n,0);
});
test('sync exam: simultaneous answers conflict without erasing receiving answer',t=>{
 const f=fixture(t),exam=sampleExam();personalCommand(f.a,{action:'exam.import',exam});const id=personalCommand(f.a,{action:'exam.start',id:exam.contentId}).id;applied(f.a,f.b,2);
 personalCommand(f.a,{action:'exam.answer',id,version:1,questionId:'q1',answer:['a']});personalCommand(f.b,{action:'exam.answer',id,version:1,questionId:'q1',answer:['b']});assert.equal(deliver(f.a,f.b).results[0].state,'conflict');assert.deepEqual(personalCommand(f.b,{action:'exam.read',id}).answers.q1,['b']);
});
test('sync exam: out-of-range manual score is rejected, pending result preserved',t=>{
 const f=fixture(t),exam=sampleExam();personalCommand(f.a,{action:'exam.import',exam});const id=personalCommand(f.a,{action:'exam.start',id:exam.contentId}).id;personalCommand(f.a,{action:'exam.finish',id,version:1});applied(f.a,f.b,3);
 personalCommand(f.a,{action:'exam.grade',id,version:2,questionId:'q2',score:2});const packet=exportEvents(f.a,inventory(f.b));packet.body.events[0].payload.score=4;
 assert.equal(receiveEvents(f.b,localId(f.a),packet).results[0].state,'conflict');assert.equal(personalCommand(f.b,{action:'exam.read',id}).result.pending,3);assert.equal(version(f.b,id),2);
});
test('sync work: malicious file name cannot register partial metadata',async t=>{
 const f=fixture(t),src=join(f.dir,'answer.txt');writeFileSync(src,'hi');const id=(await work(f,f.a,{action:'assignment.create',title:'A'})).id;applied(f.a,f.b,1);
 const v=await file(f,f.a,{action:'add',ownerId:id,parentId:id,path:src});const packet=exportEvents(f.a,inventory(f.b));packet.body.events[0].payload.filename='../outside.txt';assert.equal(receiveEvents(f.b,localId(f.a),packet).results[0].state,'conflict');assert.equal(workDetail(f.b,id).files.length,0);assert.equal(f.b.prepare('SELECT count(*) n FROM blobs').get().n,0);
});
test('sync acceptance: phone imports tracked HTML, sends bytes and progress to PC, PC studies and sends new lesson back',async t=>{
 const f=fixture(t),{importHtml,openReader,readerEvent}=await import('../apps/windows/runtime/reader.mjs'),{sendBlob}=await import('../apps/windows/runtime/sync-upload.mjs');
 const make=(title,id)=>Buffer.from('<!doctype html><script type="application/json" id="saeed-metadata">'+JSON.stringify({format:'saeed.html',version:1,contentId:id,revision:1,title,pages:['p1','p2','p3']})+'</script><article>Original programming lesson</article><!--'+'x'.repeat(2*1024*1024)+'-->');
 const a=join(f.dir,'a','db.sqlite'),b=join(f.dir,'b','db.sqlite'),subject=randomUUID(),doc=randomUUID(),first=join(f.dir,'programming.html');writeFileSync(first,make('البرمجة',doc));
 c.addStudyItems(f.b,ev(),ctx(null),[{id:subject,kind:'subject',title:'البرمجة'}]);const result=await importHtml(f.b,b,{parentId:subject,path:first}),link=result.items.find(x=>x.kind==='html').id;
 readerEvent(f.b,{session:c.readerSession(f.b,link),message:{v:1,kind:'page.complete',pageId:'p1'}});
 const net=await network(t,f),r=await exchange(f.b,localId(f.a),net.call);assert.equal(r.stalled,false);assert.equal(c.progress(f.a,subject).completedPages,1);
 const blob=f.b.prepare('SELECT hash,size_bytes AS sizeBytes FROM blobs').get();assert.equal(await f.sa.inspect(blob),'missing');assert.equal((await sendBlob(f.sb,net.call,blob)).complete,true);
 const opened=await openReader(f.a,a,{linkId:link});assert.equal(opened.lastPage,'p1');assert.deepEqual(Buffer.from(opened.htmlBase64,'base64'),readFileSync(first));
 readerEvent(f.a,{session:opened.session,message:{v:1,kind:'page.complete',pageId:'p2'}});
 const second=join(f.dir,'more.html');writeFileSync(second,make('درس إضافي',randomUUID()));const more=await importHtml(f.a,a,{parentId:subject,path:second});const newLink=more.items.find(x=>x.id!==link).id;
 assert.equal((await exchange(f.b,localId(f.a),net.call)).stalled,false);const nextBlob=f.a.prepare('SELECT hash,size_bytes AS sizeBytes FROM blobs WHERE hash<>?').get(blob.hash);assert.equal((await fetchBlob(f.b,f.sb,net.call,nextBlob.hash)).complete,true);
 const phone=await openReader(f.b,b,{linkId:link});assert.equal(phone.lastPage,'p2');assert.equal(c.progress(f.b,subject).completedPages,2);assert.equal(c.progress(f.b,subject).requiredPages,6);assert.deepEqual(c.progress(f.a,subject),c.progress(f.b,subject));
 assert.deepEqual(Buffer.from((await openReader(f.b,b,{linkId:newLink})).htmlBase64,'base64'),readFileSync(second));
});
test('sync upload: resumable verified file, wrong hash and unknown metadata refused',async t=>{
 const f=fixture(t),bytes=randomBytes(600000),d=await lesson({a:f.b,sa:f.sb},bytes),net=await network(t,f);await exchange(f.b,localId(f.a),net.call);
 const {sendBlob}=await import('../apps/windows/runtime/sync-upload.mjs');const b={hash:d.hash,sizeBytes:bytes.length},raw=bytes.subarray(0,262144);
 await assert.rejects(net.call({action:'blob-put',hash:'0'.repeat(64),size:bytes.length,offset:0,bytes:raw.toString('base64'),chunkHash:createHash('sha256').update(raw).digest('hex')}));
 await assert.rejects(net.call({action:'blob-put',hash:d.hash,size:bytes.length,offset:0,bytes:raw.toString('base64'),chunkHash:'0'.repeat(64)}));
 assert.equal((await net.call({action:'blob-status',hash:d.hash})).offset,0);
 assert.deepEqual(await net.call({action:'blob-put',hash:d.hash,size:bytes.length,offset:0,bytes:raw.toString('base64'),chunkHash:createHash('sha256').update(raw).digest('hex')}),{complete:false,offset:262144});
 assert.equal(await f.sa.inspect(b),'missing');assert.equal((await sendBlob(f.sb,net.call,b)).complete,true);assert.equal(await f.sa.inspect(b),'available');assert.deepEqual(readFileSync(f.sa.objectPath(d.hash)),bytes);
});
test('sync: move and copy tracked lesson preserve identities, shared progress, and tree across peers',async t=>{
 const f=fixture(t),d=await lesson(f),target=makeFolder(f.a);page(f.a,d.link,'a');deliver(f.a,f.b);
 const get=(db,id)=>db.prepare('SELECT version FROM entities WHERE id=?').get(id).version;
 studyCommand(f.b,{action:'move',parentId:target,source:d.parent,items:[{id:d.link,version:get(f.b,d.link)}]});assert.equal(deliver(f.b,f.a).results[0].state,'applied');
 const cloned=studyCommand(f.a,{action:'copy',parentId:d.parent,source:target,items:[{id:d.link,version:get(f.a,d.link)}]}).items[0];
 assert.equal(deliver(f.a,f.b).results[0].state,'applied');assert.equal(c.progress(f.b,cloned.id).completedPages,1);assert.equal(f.b.prepare('SELECT document_id FROM document_links WHERE entity_id=?').get(cloned.id).document_id,d.doc);
});
