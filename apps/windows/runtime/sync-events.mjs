// Trusted local sync runtime, not exposed to imported HTML. Limited replay allowlist.
import { randomUUID } from 'node:crypto';
import { entityId, sha256 } from '../../../dist/db/contracts/src/index.js';
import { syncEnvelope } from '../../../dist/db/protocols/src/index.js';
import { calendarOperations, applyCalendarEvent } from './sync-calendar.mjs';
import { personalEvent, applyPersonalEvent } from './sync-personal.mjs';
import { workEvent, applyWorkEvent } from './sync-work.mjs';
import { examOperations, applyExamEvent } from './sync-exam.mjs';
const now=()=>new Date().toISOString();
const eq=(a,b)=>canon(a)===canon(b);
function canon(x){if(x===null||typeof x!=='object')return JSON.stringify(x);if(Array.isArray(x))return '['+x.map(canon).join(',')+']';return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canon(x[k])).join(',')+'}';}
const fail=s=>{throw Error(s)};
const req=(v,s)=>{if(!v)fail(s);};
const text=(x,max=500)=>{req(typeof x==='string'&&x.trim()&&x.length<=max&&!x.includes('\0'),'invalid text');return x;};
const num=(x,min=0)=>{req(Number.isSafeInteger(x)&&x>=min,'invalid integer');return x;};
const bool=x=>{req(typeof x==='boolean','invalid boolean');return x;};
const nullable=x=>x===null?null:entityId(x);
const fields=(o,keys)=>req(o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k)),'invalid payload');
const get=(db,s,...p)=>db.prepare(s).get(...p);
const run=(db,s,...p)=>db.prepare(s).run(...p);
const all=(db,s,...p)=>db.prepare(s).all(...p);
function tx(db,fn){db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}
export function localId(db){return get(db,'SELECT device_id FROM local_identity')?.device_id??fail('missing local identity');}
// Additive sync-owned tables; no change to the shared schema-v3 migration sequence.
export const SYNC_SCHEMA=[
 "CREATE TABLE IF NOT EXISTS sync_inbox_v1(event_id TEXT PRIMARY KEY, origin_id TEXT NOT NULL, sequence INTEGER NOT NULL, envelope_json TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('pending','applied','conflict','unsupported')), reason TEXT NOT NULL, received_at TEXT NOT NULL, UNIQUE(origin_id,sequence))",
 "CREATE TABLE IF NOT EXISTS sync_trust_v1(peer_id TEXT PRIMARY KEY, paired_at TEXT NOT NULL, revoked_at TEXT)"
];
export function initSync(db){if(db.syncSchemaReady===true)return;for(const sql of SYNC_SCHEMA)db.exec(sql);}
export function trustPeer(db,peerId){initSync(db);const p=entityId(peerId);req(p!==localId(db),'cannot pair self');run(db,'INSERT INTO sync_trust_v1 VALUES(?,?,NULL) ON CONFLICT(peer_id) DO UPDATE SET paired_at=excluded.paired_at,revoked_at=NULL',p,now());}
export function revokePeer(db,peerId){initSync(db);run(db,'UPDATE sync_trust_v1 SET revoked_at=? WHERE peer_id=?',now(),entityId(peerId));}
export function assertTrusted(db,peer){initSync(db);req(get(db,'SELECT 1 FROM sync_trust_v1 WHERE peer_id=? AND revoked_at IS NULL',entityId(peer)),'untrusted or revoked peer');}
export function inventory(db){return all(db,'SELECT device_id AS deviceId,COUNT(*) AS n,MAX(sequence) AS max FROM change_events GROUP BY device_id').map(r=>{req(r.n===r.max,'noncontiguous local log');return {deviceId:r.deviceId,sequence:r.max};});}
function wire(db,r){return {eventId:r.event_id,deviceId:r.device_id,entityId:r.entity_id,sequence:r.sequence,logicalClock:r.logical_clock,occurredAt:r.occurred_at,recordedAt:r.recorded_at,operation:r.operation,payload:JSON.parse(r.payload_json),dependencies:all(db,'SELECT depends_on FROM event_dependencies WHERE event_id=? ORDER BY depends_on',r.event_id).map(x=>x.depends_on)};}
const envelope=(sender,type,body)=>({format:'saeed.sync',version:1,senderId:sender,sessionId:randomUUID(),type,body});
export function exportEvents(db,clocks,limit=100,{localOnly=false}={}){
 const c=syncEnvelope(envelope(localId(db),'inventory',{clocks})).body.clocks;
 num(limit,1);req(limit<=100,'batch too large');bool(localOnly);
 const origin=localOnly?localId(db):null;
 // Filter acknowledged rows in SQLite before materializing a bounded batch.
 // A peer with no entry for an origin starts at sequence zero.
 const rows=all(db,`WITH RECURSIVE peer AS (SELECT json_extract(value,'$.deviceId') AS device_id,json_extract(value,'$.sequence') AS sequence FROM json_each(?))
 SELECT e.* FROM change_events e LEFT JOIN peer p ON e.device_id=p.device_id
 WHERE e.sequence>COALESCE(p.sequence,0) AND (? IS NULL OR e.device_id=?)
 ORDER BY e.logical_clock,e.device_id,e.sequence LIMIT ?`,JSON.stringify(c),origin,origin,limit);
 return envelope(localId(db),'events',{events:rows.map(r=>wire(db,r))});
}
const containers=new Set(['subject','section','chapter','lesson','folder']);
const kinds=new Set([...containers,'html','point','reference','note','exam','question-bank','attachment','bookmark']);
function chain(db,id){const arr=[];while(id!==null){req(arr.length<256&&!arr.some(x=>x.id===id),'invalid tree');const r=get(db,'SELECT * FROM entities WHERE id=?',entityId(id));req(r&&kinds.has(r.kind),'missing or unsupported study item');arr.push(r);id=r.parent_id;}return arr;}
function parent(db,p){p=nullable(p);if(p!==null){const a=chain(db,p);req(containers.has(a[0].kind)&&a.every(x=>x.deleted_at===null),'invalid study destination');}return p;}
function expected(db,e,key,v,deleted=false){const a=chain(db,key),r=a[0];req(r&&r.version===num(v,1)&&e.dependencies.includes(r.last_event_id),'concurrent/stale entity');req(a.slice(1).every(x=>x.deleted_at===null)&&(deleted?r.deleted_at!==null:r.deleted_at===null),'deleted or hidden entity');return r;}
function add(db,e,id,kind,p,title,sort=0,data={}){run(db,'INSERT INTO entities(id,kind,parent_id,title,sort_key,data_json,version,created_at,updated_at,last_event_id) VALUES(?,?,?,?,?,?,1,?,?,?)',entityId(id),kind,p,text(title),num(sort),JSON.stringify(data),e.recordedAt,e.recordedAt,e.eventId);}
function touch(db,e,id){run(db,'UPDATE entities SET version=version+1,updated_at=?,last_event_id=? WHERE id=?',e.recordedAt,e.eventId,id);}
function revision(db,e,rev,p){const doc=e.entityId;req(Array.isArray(p.pageIds)&&p.pageIds.length<=100000&&new Set(p.pageIds).size===p.pageIds.length,'invalid pages');const hash=sha256(p.hash);req(get(db,'SELECT 1 FROM blobs WHERE hash=?',hash),'missing blob metadata');const protocol=p.protocol===null?null:text(p.protocol,128);run(db,'INSERT INTO document_revisions VALUES(?,?,?,?,?,?)',doc,rev,hash,protocol,e.recordedAt,e.eventId);for(const [i,page] of p.pageIds.entries()){text(page,128);run(db,'INSERT OR IGNORE INTO document_pages VALUES(?,?)',doc,page);run(db,'INSERT INTO revision_pages VALUES(?,?,?,?)',doc,rev,page,i+1);}run(db,'INSERT INTO document_heads VALUES(?,?) ON CONFLICT(document_id) DO UPDATE SET revision=excluded.revision',doc,rev);}
const supported=new Set([...calendarOperations,...examOperations,'study.add','study.rename','study.delete','study.restore','study.reorder','study.move','study.copy','study.point','vault.blob.register','document.register','document.revise','document.link','page.open','page.complete','progress.reset']);
function apply(db,e){if(calendarOperations.has(e.operation))return applyCalendarEvent(db,e);if(workEvent(e))return applyWorkEvent(db,e);if(examOperations.has(e.operation))return applyExamEvent(db,e);if(personalEvent(e))return applyPersonalEvent(db,e);const p=e.payload,d=e.entityId,ev=e.eventId;switch(e.operation){
case 'study.add':{fields(p,['parent','entries']);const par=parent(db,p.parent);req(Array.isArray(p.entries)&&p.entries.length>0&&p.entries.length<=500,'invalid entries');req(d===(par??p.entries[0].id),'target mismatch');for(const x of p.entries){fields(x,['id','kind','title','sortKey','independentPoint']);req(kinds.has(x.kind)&&x.kind!=='html','invalid study kind');add(db,e,x.id,x.kind,par,x.title,x.sortKey,x.kind==='point'?{independentPoint:bool(x.independentPoint)}:{});}break;}
case 'study.rename':fields(p,['version','title']);expected(db,e,d,p.version);run(db,'UPDATE entities SET title=? WHERE id=?',text(p.title),d);touch(db,e,d);break;
case 'study.delete':case 'study.restore':{fields(p,['items']);req(Array.isArray(p.items)&&p.items.length>0&&p.items.length<=500&&p.items[0].id===d,'invalid selection');const ids=new Set(p.items.map(x=>entityId(x.id)));req(ids.size===p.items.length,'duplicate selection');const restore=e.operation==='study.restore';for(const x of p.items){fields(x,['id','version']);expected(db,e,x.id,x.version,restore);req(!chain(db,x.id).slice(1).some(a=>ids.has(a.id)),'overlapping selection');}for(const x of p.items){run(db,'UPDATE entities SET deleted_at=? WHERE id=?',restore?null:e.recordedAt,x.id);touch(db,e,x.id);}break;}
case 'study.move':{
 fields(p,['parent','items']);const par=parent(db,p.parent);req(Array.isArray(p.items)&&p.items.length>0&&p.items.length<=500&&p.items[0].id===d,'invalid move selection');
 const ids=new Set(p.items.map(x=>entityId(x.id)));req(ids.size===p.items.length,'duplicate move selection');if(par!==null)req(e.dependencies.includes(chain(db,par)[0].last_event_id)&&!chain(db,par).some(r=>ids.has(r.id)),'stale destination or cycle');
 for(const x of p.items){fields(x,['id','version']);expected(db,e,x.id,x.version);req(!chain(db,x.id).slice(1).some(r=>ids.has(r.id)),'overlapping move');}
 let sort=get(db,'SELECT COALESCE(MAX(sort_key),0) AS n FROM entities WHERE parent_id IS ?',par).n;for(const x of p.items){run(db,'UPDATE entities SET parent_id=?,sort_key=? WHERE id=?',par,num(++sort),x.id);touch(db,e,x.id);}break;
}
case 'study.copy':{
 fields(p,['parent','source','items']);const par=parent(db,p.parent),source=parent(db,p.source);req(Array.isArray(p.items)&&p.items.length>0&&p.items.length<=1000&&p.items[0].id===d,'invalid copy plan');
 const plan=new Map(),newIds=new Set(),copyKinds=new Set([...containers,'html','point','attachment','reference']);if(par!==null)req(e.dependencies.includes(chain(db,par)[0].last_event_id),'stale copy destination');
 for(const x of p.items){fields(x,['sourceId','sourceVersion','id','parentId','sortKey','versions']);const key=entityId(x.sourceId),id=entityId(x.id),r=expected(db,e,key,x.sourceVersion);req(copyKinds.has(r.kind)&&!plan.has(key)&&!newIds.has(id)&&key!==id,'invalid copy identity');plan.set(key,{x,r});newIds.add(id);}
 req(par===null||!chain(db,par).some(r=>plan.has(r.id)),'copy into own subtree');
 const emitted=new Set();for(const x of p.items){const {r}=plan.get(x.sourceId);const root=r.parent_id===source;const previous=plan.get(r.parent_id);req(root?x.parentId===par:previous&&emitted.has(r.parent_id)&&previous.x.id===x.parentId&&containers.has(previous.r.kind),'invalid copy hierarchy');
  if(containers.has(r.kind)){const children=all(db,'SELECT id,kind FROM entities WHERE parent_id=? AND deleted_at IS NULL',r.id).filter(a=>kinds.has(a.kind));req(children.every(a=>plan.has(a.id)),'concurrent subtree change');}
  const doc=r.kind==='html'?get(db,'SELECT document_id FROM document_links WHERE entity_id=?',r.id):null;req(r.kind!=='html'||doc,'missing document link');
  if(doc)req(!get(db,'SELECT 1 FROM document_links l JOIN entities e ON l.entity_id=e.id WHERE e.parent_id IS ? AND e.deleted_at IS NULL AND l.document_id=? AND e.data_json=?',x.parentId,doc.document_id,r.data_json),'duplicate document link');
  run(db,'INSERT INTO entities(id,kind,parent_id,title,sort_key,data_json,version,created_at,updated_at,last_event_id) VALUES(?,?,?,?,?,?,1,?,?,?)',x.id,r.kind,x.parentId,r.title,num(x.sortKey),r.data_json,e.recordedAt,e.recordedAt,e.eventId);
  if(doc)run(db,'INSERT INTO document_links(entity_id,document_id) VALUES(?,?)',x.id,doc.document_id);
  const versions=all(db,'SELECT * FROM file_versions WHERE owner_id=? ORDER BY revision',r.id);req(Array.isArray(x.versions)&&x.versions.length===versions.length,'invalid copied versions');
  for(const [i,v] of versions.entries()){const item=x.versions[i];fields(item,['sourceId','id']);req(item.sourceId===v.id&&e.dependencies.includes(v.event_id),'missing source file revision');run(db,'INSERT INTO file_versions VALUES(?,?,?,?,?,?,?)',entityId(item.id),x.id,v.hash,v.filename,v.revision,e.recordedAt,e.eventId);}
  emitted.add(r.id);
 }break;
}
case 'study.reorder':{
 fields(p,['parent','items']);const par=parent(db,p.parent);
 req(Array.isArray(p.items)&&p.items.length>0&&p.items.length<=500,'invalid reorder');
 req(d===(par??p.items[0]?.id),'target mismatch');
 const ids=new Set();for(const x of p.items){fields(x,['id','version']);const r=expected(db,e,entityId(x.id),x.version);req(r.parent_id===par&&!ids.has(x.id),'invalid reorder selection');ids.add(x.id);}
 // A reorder describes the entire visible sibling set. Never discard peer additions or silently change a partial order.
 const actual=all(db,'SELECT id,kind FROM entities WHERE parent_id IS ? AND deleted_at IS NULL',par).filter(r=>kinds.has(r.kind));
 req(actual.length===ids.size&&actual.every(r=>ids.has(r.id)),'concurrent sibling change');
 for(const [i,x] of p.items.entries()){run(db,'UPDATE entities SET sort_key=? WHERE id=?',i,x.id);touch(db,e,x.id);}break;
}
case 'study.point':fields(p,['version','checked']);req(expected(db,e,d,p.version).kind==='point','not point');run(db,'INSERT INTO point_state(entity_id,checked,event_id) VALUES(?,?,?) ON CONFLICT(entity_id) DO UPDATE SET checked=excluded.checked,event_id=excluded.event_id',d,bool(p.checked)?1:0,ev);touch(db,e,d);break;
case 'vault.blob.register':{fields(p,['hash','sizeBytes','mediaType']);const h=sha256(p.hash),n=num(p.sizeBytes),m=text(p.mediaType,128),old=get(db,'SELECT * FROM blobs WHERE hash=?',h);if(old)req(old.size_bytes===n,'blob collision');else run(db,'INSERT INTO blobs VALUES(?,?,?,?)',h,n,m,e.recordedAt);break;}
case 'document.register':fields(p,['hash','pageIds','protocol']);run(db,'INSERT INTO documents VALUES(?,?,?)',d,e.recordedAt,ev);revision(db,e,1,p);run(db,'INSERT INTO progress_epochs VALUES(?,?,?)',d,ev,ev);run(db,'INSERT INTO progress_heads VALUES(?,?)',d,ev);break;
case 'document.revise':{fields(p,['hash','pageIds','protocol','expectedRevision']);const h=get(db,'SELECT h.revision,r.event_id FROM document_heads h JOIN document_revisions r USING(document_id,revision) WHERE h.document_id=?',d);req(h&&h.revision===num(p.expectedRevision,1)&&e.dependencies.includes(h.event_id),'concurrent revision');revision(db,e,h.revision+1,p);break;}
case 'document.link':{fields(p,['parent','doc','title','tracked']);const par=parent(db,p.parent),doc=entityId(p.doc),tracked=bool(p.tracked);req(!get(db,'SELECT 1 FROM document_links l JOIN entities a ON a.id=l.entity_id WHERE a.parent_id IS ? AND a.deleted_at IS NULL AND l.document_id=? AND a.data_json=?',par,doc,JSON.stringify({tracked})),'duplicate document link');add(db,e,d,'html',par,p.title,0,{tracked});run(db,'INSERT INTO document_links(entity_id,document_id) VALUES(?,?)',d,doc);break;}
case 'page.open':case 'page.complete':{fields(p,['linkId','revision','epochId','pageId']);const link=get(db,'SELECT l.document_id,a.data_json FROM document_links l JOIN entities a ON a.id=l.entity_id WHERE l.entity_id=?',entityId(p.linkId));req(link&&link.document_id===d&&JSON.parse(link.data_json).tracked===true,'untracked document');const epoch=entityId(p.epochId),pg=text(p.pageId,128),r=get(db,'SELECT event_id FROM document_revisions WHERE document_id=? AND revision=?',d,num(p.revision,1)),ep=get(db,'SELECT reset_event_id FROM progress_epochs WHERE document_id=? AND epoch_id=?',d,epoch);req(r&&ep&&e.dependencies.includes(r.event_id)&&e.dependencies.includes(ep.reset_event_id)&&get(db,'SELECT 1 FROM revision_pages WHERE document_id=? AND revision=? AND page_id=?',d,p.revision,pg),'unknown or unrelated page');if(e.operation==='page.complete')run(db,'INSERT OR IGNORE INTO completed_pages VALUES(?,?,?,?)',d,epoch,pg,ev);run(db,'INSERT INTO reading_positions VALUES(?,?,?,?,?) ON CONFLICT(document_id,epoch_id,device_id) DO UPDATE SET page_id=excluded.page_id,event_id=excluded.event_id',d,epoch,e.deviceId,pg,ev);break;}
case 'progress.reset':{fields(p,['expectedEpoch']);const ep=entityId(p.expectedEpoch),h=get(db,'SELECT epoch_id FROM progress_heads WHERE document_id=?',d);req(h&&h.epoch_id===ep&&e.dependencies.includes(ep),'concurrent progress reset');run(db,'INSERT INTO progress_epochs VALUES(?,?,?)',d,ev,ev);run(db,'UPDATE progress_heads SET epoch_id=? WHERE document_id=?',ev,d);break;}
default:fail('unsupported operation');}}
function remember(db,e,state,reason){run(db,'INSERT INTO sync_inbox_v1 VALUES(?,?,?,?,?,?,?) ON CONFLICT(event_id) DO UPDATE SET state=excluded.state,reason=excluded.reason',e.eventId,e.deviceId,e.sequence,canon(e),state,reason,now());}
// Platform supplies synchronous atomic transactions. Pending inbox writes and replay are
// separate: a failed event rolls back completely before the durable conflict is committed.
export function receiveWithTransactions(transaction,peerId,raw){
 const env=syncEnvelope(raw);req(env.type==='events'&&env.senderId===peerId,'wrong sync sender');
 transaction(db=>assertTrusted(db,peerId));
 const results=[];
 for(const e of env.body.events){
  const duplicate=transaction(db=>{
   assertTrusted(db,peerId);
   const existing=get(db,'SELECT * FROM change_events WHERE event_id=?',e.eventId);
   if(existing){req(eq(wire(db,existing),{...e,dependencies:[...e.dependencies].sort()}),'event identity collision');return true;}
   req(e.deviceId!==localId(db),'cannot write local origin');req(e.deviceId===peerId,'forwarded origin not supported');
   const prior=get(db,'SELECT * FROM sync_inbox_v1 WHERE event_id=? OR (origin_id=? AND sequence=?)',e.eventId,e.deviceId,e.sequence);
   req(!prior||prior.event_id===e.eventId&&prior.envelope_json===canon(e),'inbox identity collision');
   remember(db,e,'pending','awaiting application');return false;
  });
  if(duplicate){results.push({eventId:e.eventId,state:'duplicate'});continue;}
  let state='applied',reason='';
  try{
   if(!supported.has(e.operation)&&!personalEvent(e)&&!workEvent(e)){state='unsupported';fail('unsupported operation');}
   transaction(db=>{
    assertTrusted(db,peerId);
    const existing=get(db,'SELECT * FROM change_events WHERE event_id=?',e.eventId);
    if(existing){req(eq(wire(db,existing),{...e,dependencies:[...e.dependencies].sort()}),'event identity collision');state='duplicate';return;}
    const seq=get(db,'SELECT COALESCE(MAX(sequence),0) n FROM change_events WHERE device_id=?',e.deviceId).n;req(e.sequence===seq+1,'sequence gap');
    if(seq){const prev=get(db,'SELECT event_id FROM change_events WHERE device_id=? AND sequence=?',e.deviceId,seq);req(e.dependencies.includes(prev.event_id),'missing predecessor');}
    for(const dep of e.dependencies){const r=get(db,'SELECT logical_clock FROM change_events WHERE event_id=?',dep);req(r&&r.logical_clock<e.logicalClock,'missing or invalid dependency');}
    run(db,'INSERT OR IGNORE INTO devices(id,label,created_at) VALUES(?,?,?)',e.deviceId,'Paired device',e.recordedAt);
    req(!get(db,'SELECT revoked_at FROM devices WHERE id=?',e.deviceId).revoked_at,'revoked device');
    run(db,'INSERT INTO change_events VALUES(?,?,?,?,?,?,?,?,1,?)',e.eventId,e.deviceId,e.sequence,e.logicalClock,e.entityId,e.operation,e.occurredAt,e.recordedAt,canon(e.payload));
    for(const dep of e.dependencies)run(db,'INSERT INTO event_dependencies VALUES(?,?)',e.eventId,dep);
    apply(db,e);remember(db,e,'applied','');
   });
  }catch(err){
   reason=String(err.message).slice(0,300);if(state!=='unsupported')state=/sequence gap|missing or invalid dependency/.test(reason)?'pending':'conflict';
   transaction(db=>{
    // Do not downgrade a record that another transaction has already applied.
    const existing=get(db,'SELECT * FROM change_events WHERE event_id=?',e.eventId);
    if(existing){req(eq(wire(db,existing),{...e,dependencies:[...e.dependencies].sort()}),'event identity collision');state='duplicate';reason='';return;}
    remember(db,e,state,reason);
   });
  }
  results.push({eventId:e.eventId,state,reason});
 }
 return {results,clocks:transaction(db=>inventory(db))};
}
export function receiveEvents(db,peerId,raw){initSync(db);return receiveWithTransactions(fn=>tx(db,()=>fn(db)),peerId,raw);}
export function pendingEvents(db){initSync(db);return all(db,"SELECT event_id,origin_id,sequence,state,reason FROM sync_inbox_v1 WHERE state<>'applied' ORDER BY origin_id,sequence");}
