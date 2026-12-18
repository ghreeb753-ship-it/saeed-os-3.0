import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash,randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {openDatabase} from '../apps/windows/runtime/today.mjs';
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

// First integration checkpoint: replay events emitted by the actual application
// command services, not substitute payload-only mocks.
const {worksCommand,readWorks}=await import('../apps/windows/runtime/works.mjs');
const {calendarCommand,readCalendar}=await import('../apps/windows/runtime/calendar.mjs');
const sameDomain=(a,b,sql)=>assert.deepEqual(a.prepare(sql).all(),b.prepare(sql).all());
const allApplied=r=>assert.ok(r.results.length&&r.results.every(x=>x.state==='applied'),JSON.stringify(r.results));
const work=(db,r)=>worksCommand(db,':memory:',r);
test('sync domains: assignment, project and task commands replay with original identity, then edit and change state in reverse',async t=>{
 const f=fixture(t),subject=randomUUID();c.addStudyItems(f.a,ev(),ctx(null),[{id:subject,kind:'subject',title:'برمجة'}]);
 const a=await work(f.a,{action:'assignment.create',title:'تكليف',subjectId:subject,dueAt:'2026-12-25T12:00:00.000Z'});
 const p=await work(f.a,{action:'project.create',title:'مشروع'});
 const task=await work(f.a,{action:'task.create',title:'مهمة',projectId:p.id,milestone:true});
 allApplied(deliver(f.a,f.b));assert.deepEqual(readWorks(f.a),readWorks(f.b));
 await work(f.b,{action:'item.edit',id:task.id,version:1,title:'مهمة معدلة'});
 await work(f.b,{action:'item.state',id:task.id,version:2,state:'done'});
 await work(f.b,{action:'item.state',id:a.id,version:1,state:'archived'});
 allApplied(deliver(f.b,f.a));assert.deepEqual(readWorks(f.a),readWorks(f.b));assert.equal(readWorks(f.a).tasks[0].state,'done');
 assert.equal(pendingEvents(f.a).length,0);assert.equal(pendingEvents(f.b).length,0);
});
test('sync domains: work concurrent version conflict leaves local title intact and inbox retained',async t=>{
 const f=fixture(t),p=await work(f.a,{action:'project.create',title:'مشروع'});allApplied(deliver(f.a,f.b));
 await work(f.a,{action:'item.edit',id:p.id,version:1,title:'A'});await work(f.b,{action:'item.edit',id:p.id,version:1,title:'B'});
 assert.equal(deliver(f.a,f.b).results[0].state,'conflict');assert.equal(readWorks(f.b).projects[0].title,'B');
 assert.equal(pendingEvents(f.b)[0].state,'conflict');
});
test('sync domains: forged invalid task identity/state is refused without inserted entities',async t=>{
 const f=fixture(t),p=await work(f.a,{action:'project.create',title:'مشروع'});allApplied(deliver(f.a,f.b));
 const task=await work(f.a,{action:'task.create',title:'مهمة',projectId:p.id});const packet=exportEvents(f.a,inventory(f.b));
 packet.body.events[0].payload.milestone='yes';
 assert.equal(receiveEvents(f.b,localId(f.a),packet).results[0].state,'conflict');
 assert.equal(f.b.prepare('SELECT count(*) n FROM entities WHERE id=?').get(task.id).n,0);
 assert.equal(readWorks(f.b).tasks.length,0);
});
const slotOpts={title:'برمجة',date:'2026-12-06',until:'2026-12-20',start:'08:00',end:'09:00',timezone:'Asia/Aden',doctor:'أحمد',room:'12',lectureType:'نظري',notes:'مراجعة',reminderMinutes:15};
test('sync domains: weekly, exceptional and personal calendar commands replay reminders and original identities',t=>{
 const f=fixture(t),subject=randomUUID();c.addStudyItems(f.a,ev(),ctx(null),[{id:subject,kind:'subject',title:'برمجة'}]);
 const s=calendarCommand(f.a,{...slotOpts,action:'series.create',subjectId:subject});
 calendarCommand(f.a,{...slotOpts,action:'lecture.exception',date:'2026-12-07',reminderMinutes:null,subjectId:subject});
 calendarCommand(f.a,{...slotOpts,action:'event.create',date:'2026-12-08'});
 allApplied(deliver(f.a,f.b));assert.equal(s.count,3);sameDomain(f.a,f.b,'SELECT * FROM lecture_sessions ORDER BY id');sameDomain(f.a,f.b,'SELECT * FROM reminders ORDER BY id');
 const opts={date:'2026-12-06',timezone:'Asia/Aden',view:'month'};
 const a=readCalendar(f.a,opts,'2027-01-01T00:00:00.000Z'),b=readCalendar(f.b,opts,'2027-01-01T00:00:00.000Z');assert.deepEqual(b,a);
});
test('sync domains: attendance created and modified from real calendar command preserves notes',t=>{
 const f=fixture(t),s=calendarCommand(f.a,{...slotOpts,action:'lecture.exception',reminderMinutes:null});
 allApplied(deliver(f.a,f.b));
 calendarCommand(f.b,{action:'attendance.mark',id:s.id,version:1,state:'present',notes:'حاضر'});
 allApplied(deliver(f.b,f.a));calendarCommand(f.a,{action:'attendance.mark',id:s.id,version:1,attendanceVersion:1,state:'late',notes:'متأخر'});
 allApplied(deliver(f.a,f.b));sameDomain(f.a,f.b,'SELECT * FROM attendance ORDER BY id');
 assert.deepEqual(f.b.prepare("SELECT data_json FROM entities WHERE kind='attendance'").all().map(x=>JSON.parse(x.data_json)),[{notes:'متأخر'}]);
});
test('sync domains: malformed recurring schedule rolls back all lectures and reminders',t=>{
 const f=fixture(t);calendarCommand(f.a,{...slotOpts,action:'series.create'});
 const packet=exportEvents(f.a,[]);packet.body.events[0].payload.slots[1].startsAt='2026-12-13T04:00:00.000Z';
 assert.equal(receiveEvents(f.b,localId(f.a),packet).results[0].state,'conflict');
 for(const table of ['lecture_series','lecture_sessions','reminders','entities','change_events'])assert.equal(f.b.prepare(`SELECT count(*) n FROM ${table}`).get().n,0,table);
});
test('sync domains: valid work event no longer blocks later study event over pinned TLS',async t=>{
 const f=fixture(t);await work(f.a,{action:'assignment.create',title:'تكليف'});const id=makeFolder(f.a);
 const {call}=await network(t,f);const result=await exchange(f.b,localId(f.a),call);
 assert.equal(result.stalled,false);assert.equal(result.received,2);
 assert.equal(f.b.prepare('SELECT title FROM entities WHERE id=?').get(id).title,'Study');
});

test('sync domains: postpone and cancel application lectures also replay reminder adjustments',t=>{
 const f=fixture(t),s=calendarCommand(f.a,{...slotOpts,action:'lecture.exception'});allApplied(deliver(f.a,f.b));
 calendarCommand(f.b,{action:'lecture.postpone',id:s.id,version:1,date:'2026-12-09',start:'10:00',end:'11:00',reason:'تأجيل'});
 allApplied(deliver(f.b,f.a));sameDomain(f.a,f.b,'SELECT * FROM lecture_sessions');sameDomain(f.a,f.b,'SELECT * FROM reminders');
 calendarCommand(f.a,{action:'lecture.cancel',id:s.id,version:2,reason:'إلغاء'});allApplied(deliver(f.a,f.b));
 sameDomain(f.a,f.b,'SELECT * FROM lecture_sessions');sameDomain(f.a,f.b,'SELECT * FROM reminders');
 assert.equal(f.b.prepare('SELECT state FROM reminders').get().state,'cancelled');
});
const {studyCommand,readLibrary}=await import('../apps/windows/runtime/study.mjs');
test('sync domains: real study reorder maintains exact order and versions',t=>{
 const f=fixture(t),a=makeFolder(f.a),b=makeFolder(f.a);allApplied(deliver(f.a,f.b));
 studyCommand(f.a,{action:'reorder',parentId:null,items:[{id:b,version:1},{id:a,version:1}]});
 allApplied(deliver(f.a,f.b));assert.deepEqual(readLibrary(f.a,null),readLibrary(f.b,null));
 assert.deepEqual(readLibrary(f.b,null).items.map(x=>x.id),[b,a]);
});
test('sync domains: reorder with concurrent added row is a conflict, no partial order changes',t=>{
 const f=fixture(t),a=makeFolder(f.a),b=makeFolder(f.a);allApplied(deliver(f.a,f.b));makeFolder(f.b);
 studyCommand(f.a,{action:'reorder',parentId:null,items:[{id:b,version:1},{id:a,version:1}]});
 assert.equal(deliver(f.a,f.b).results[0].state,'conflict');assert.equal(f.b.prepare('SELECT version FROM entities WHERE id=?').get(b).version,1);
});

// Development checkpoint 02: original application commands, deterministic
// positions, independent database replicas, physical Vault transfer.
const {Vault}=await import('../dist/db/vault/src/index.js');
const bytesSource=x=>(async function*(){yield Buffer.from(x);})();
const selected=(...rows)=>rows.map(({id,version})=>({id,version}));
const folder=(db,parentId,title)=>studyCommand(db,{action:'add',parentId,kind:'folder',title}).items.find(x=>x.title===title);
test('sync library: multi-move of HTML and point keeps original identities and progress',async t=>{
 const f=fixture(t),d=await lesson(f),to=folder(f.a,null,'Destination');
 page(f.a,d.link,'a');studyCommand(f.a,{action:'add',parentId:d.parent,kind:'point',title:'Point'});
 allApplied(deliver(f.a,f.b));
 const rows=readLibrary(f.a,d.parent).items;
 studyCommand(f.a,{action:'move',parentId:to.id,source:d.parent,items:selected(...rows)});
 allApplied(deliver(f.a,f.b));
 assert.deepEqual(readLibrary(f.b,to.id),readLibrary(f.a,to.id));assert.equal(readLibrary(f.b,d.parent).items.length,0);
 assert.equal(c.progress(f.b).completedPages,1);assert.equal(readLibrary(f.b,to.id).items.find(x=>x.kind==='html').id,d.link);
});
test('sync library: concurrently appended moves use explicit origin positions and converge',t=>{
 const f=fixture(t),source=folder(f.a,null,'Source'),to=folder(f.a,null,'Destination'),a=folder(f.a,source.id,'A'),b=folder(f.a,source.id,'B');
 allApplied(deliver(f.a,f.b));
 studyCommand(f.a,{action:'move',parentId:to.id,source:source.id,items:selected(a)});
 studyCommand(f.b,{action:'move',parentId:to.id,source:source.id,items:selected(b)});
 allApplied(deliver(f.a,f.b));allApplied(deliver(f.b,f.a));
 assert.deepEqual(readLibrary(f.a,to.id),readLibrary(f.b,to.id));
 assert.deepEqual(readLibrary(f.a,to.id).items.map(x=>x.sort),[1,1]);
});
test('sync library: local move event retry preserves original explicit sort; changed intent rejected',t=>{
 const f=fixture(t),a=folder(f.a,null,'A'),to=folder(f.a,null,'Destination'),e=ev();
 const first=c.moveStudyItems(f.a,e,ctx(to.id),selected(a));assert.equal(first.duplicate,false);
 const duplicate=c.moveStudyItems(f.a,e,ctx(to.id),selected(a));assert.equal(duplicate.duplicate,true);
 assert.throws(()=>c.moveStudyItems(f.a,e,ctx(null),selected(a)),/collision/);
});
test('sync library: old move payload accepted on causal-only replica',t=>{
 const f=fixture(t),a=folder(f.a,null,'A'),to=folder(f.a,null,'Destination');allApplied(deliver(f.a,f.b));
 studyCommand(f.a,{action:'move',parentId:to.id,source:null,items:selected(a)});
 const packet=exportEvents(f.a,inventory(f.b));delete packet.body.events[0].payload.startSortKey;
 allApplied(receiveEvents(f.b,localId(f.a),packet));assert.deepEqual(readLibrary(f.a,to.id),readLibrary(f.b,to.id));
});
test('sync library: old move refusing ambiguous concurrent ordering leaves local rows unchanged',t=>{
 const f=fixture(t),a=folder(f.a,null,'A'),to=folder(f.a,null,'Destination');allApplied(deliver(f.a,f.b));folder(f.b,to.id,'Concurrent');
 studyCommand(f.a,{action:'move',parentId:to.id,source:null,items:selected(a)});
 const packet=exportEvents(f.a,inventory(f.b));delete packet.body.events[0].payload.startSortKey;
 assert.equal(receiveEvents(f.b,localId(f.a),packet).results[0].state,'conflict');
 assert.equal(readLibrary(f.b,to.id).items.length,1);assert.equal(f.b.prepare('SELECT parent_id FROM entities WHERE id=?').get(a.id).parent_id,null);
});
test('sync library: forged parent cycle blocked atomically',t=>{
 const f=fixture(t),a=folder(f.a,null,'Parent'),b=folder(f.a,a.id,'Child'),to=folder(f.a,null,'Destination');allApplied(deliver(f.a,f.b));
 studyCommand(f.a,{action:'move',parentId:to.id,source:null,items:selected(a)});
 const packet=exportEvents(f.a,inventory(f.b));packet.body.events[0].payload.parent=b.id;
 // Include the existing child dependency to exercise the cycle validation, not just the dependency guard.
 packet.body.events[0].dependencies.push(f.b.prepare('SELECT last_event_id FROM entities WHERE id=?').get(b.id).last_event_id);
 packet.body.events[0].dependencies=[...new Set(packet.body.events[0].dependencies)];
 assert.equal(receiveEvents(f.b,localId(f.a),packet).results[0].state,'conflict');assert.equal(f.b.prepare('SELECT parent_id FROM entities WHERE id=?').get(a.id).parent_id,null);
});
test('sync library: recursive copy of tracked lesson preserves progress without counting it twice',async t=>{
 const f=fixture(t),d=await lesson(f),to=folder(f.a,null,'Copy target');page(f.a,d.link,'a');
 allApplied(deliver(f.a,f.b));
 const root=readLibrary(f.a,null).items.find(x=>x.id===d.parent);
 studyCommand(f.a,{action:'copy',parentId:to.id,source:null,items:selected(root)});
 allApplied(deliver(f.a,f.b));const clone=readLibrary(f.b,to.id).items[0],lessonCopy=readLibrary(f.b,clone.id).items[0];
 assert.notEqual(clone.id,d.parent);assert.notEqual(lessonCopy.id,d.link);assert.equal(lessonCopy.progress.completedPages,1);assert.equal(c.progress(f.b).requiredPages,3);
 assert.deepEqual(readLibrary(f.a,clone.id),readLibrary(f.b,clone.id));
});
test('sync library: incomplete copied subtree conflicts without new rows',async t=>{
 const f=fixture(t),d=await lesson(f),to=folder(f.a,null,'Copy target');allApplied(deliver(f.a,f.b));
 const root=readLibrary(f.a,null).items.find(x=>x.id===d.parent);studyCommand(f.a,{action:'copy',parentId:to.id,source:null,items:selected(root)});
 const packet=exportEvents(f.a,inventory(f.b));packet.body.events[0].payload.items.pop();
 assert.equal(receiveEvents(f.b,localId(f.a),packet).results[0].state,'conflict');assert.equal(readLibrary(f.b,to.id).items.length,0);
});
test('sync library: real Vault file metadata and versions sync; bytes remain missing until verified transfer',async t=>{
 const f=fixture(t),a=folder(f.a,null,'Files'),v=new Vault(f.a,f.sa);
 const id=randomUUID(),v1=randomUUID(),v2=randomUUID();
 const one=await v.createFile(ev(),{id,versionId:v1,parentId:a.id,scope:'study',filename:'ملف.txt',mediaType:'text/plain'},bytesSource('version one'));
 const two=await v.appendVersion(ev(),{ownerId:id,ownerVersion:1,versionId:v2,filename:'ملف.txt',mediaType:'text/plain'},bytesSource('version two'));
 const {call}=await network(t,f);assert.equal((await exchange(f.b,localId(f.a),call)).stalled,false);
 const replica=new Vault(f.b,f.sb);assert.deepEqual(replica.versions(id),v.versions(id));
 assert.equal(replica.catalog().every(x=>x.local_state==='missing'),true);
 assert.equal((await fetchBlob(f.b,f.sb,call,one.hash)).complete,true);assert.equal((await fetchBlob(f.b,f.sb,call,two.hash)).complete,true);
 assert.equal(readFileSync(f.sb.objectPath(one.hash),'utf8'),'version one');assert.equal(readFileSync(f.sb.objectPath(two.hash),'utf8'),'version two');
 await v.setDeleted(ev(),id,2,true);allApplied(deliver(f.a,f.b));assert.equal(readLibrary(f.b,a.id).items.length,0);
 await v.setDeleted(ev(),id,3,false);allApplied(deliver(f.a,f.b));assert.equal(readLibrary(f.b,a.id).items[0].versionCount,2);
 assert.equal(replica.catalog().every(x=>x.local_state==='available'),true);
});
test('sync library: copy shares existing file hashes but creates independent file version identities',async t=>{
 const f=fixture(t),a=folder(f.a,null,'Files'),b=folder(f.a,null,'Copies'),v=new Vault(f.a,f.sa);
 const file=await v.createFile(ev(),{id:randomUUID(),versionId:randomUUID(),parentId:a.id,scope:'study',filename:'file.txt',mediaType:'text/plain'},bytesSource('copy me'));allApplied(deliver(f.a,f.b));
 studyCommand(f.a,{action:'copy',parentId:b.id,source:a.id,items:selected(readLibrary(f.a,a.id).items[0])});
 allApplied(deliver(f.a,f.b));const copy=readLibrary(f.b,b.id).items[0],v2=new Vault(f.b,f.sb).versions(copy.id)[0];
 assert.notEqual(v2.id,file.id);assert.equal(v2.hash,file.hash);assert.equal(f.b.prepare('SELECT count(*) n FROM blobs').get().n,1);
});
test('sync library: invalid filename metadata refused without registering blob or entity',async t=>{
 const f=fixture(t),v=new Vault(f.a,f.sa),id=randomUUID();
 await v.createFile(ev(),{id,versionId:randomUUID(),parentId:null,scope:'study',filename:'file.txt',mediaType:'text/plain'},bytesSource('copy me'));
 const packet=exportEvents(f.a,[]);packet.body.events[0].payload.filename='../invalid';
 assert.equal(receiveEvents(f.b,localId(f.a),packet).results[0].state,'conflict');
 assert.equal(f.b.prepare('SELECT count(*) n FROM blobs').get().n,0);assert.equal(f.b.prepare('SELECT count(*) n FROM entities').get().n,0);
});
