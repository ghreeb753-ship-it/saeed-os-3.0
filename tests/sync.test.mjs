import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash,randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {openDatabase} from '../apps/windows/runtime/today.mjs';
import {studyCommand} from '../apps/windows/runtime/study.mjs';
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
