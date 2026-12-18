// Replay of library/file events inside receiveEvents' enclosing SQLite transaction.
// New append-like events carry the sender's explicit sort position. Older events
// are only inferred when the receiver's entire applied history is causal.
import {entityId,sha256} from '../../../dist/db/contracts/src/index.js';
import {filename} from '../../../dist/db/vault/src/index.js';
const req=(v,m)=>{if(!v)throw Error(m);};
const fields=(o,keys)=>req(o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k)),'invalid library payload');
const integer=(n,min=0)=>{req(Number.isSafeInteger(n)&&n>=min,'invalid integer');return n;};
const nullable=x=>x===null?null:entityId(x);
const get=(db,s,...a)=>db.prepare(s).get(...a);
const all=(db,s,...a)=>db.prepare(s).all(...a);
const run=(db,s,...a)=>db.prepare(s).run(...a);
const containers=new Set(['subject','section','chapter','lesson','folder']);
const kinds=new Set([...containers,'html','point','reference','note','exam','question-bank','attachment','bookmark']);
const copyKinds=new Set([...containers,'html','point','attachment','reference']);
const fileContainers=new Set([...containers,'assignment','project','task','note','exam']);
const fileStudyKinds=new Set([...containers,'attachment','reference','note','exam']);
function chain(db,id){const result=[];while(id!==null){req(result.length<256&&!result.some(r=>r.id===id),'invalid hierarchy');const r=get(db,'SELECT * FROM entities WHERE id=?',entityId(id));req(r,'missing entity');result.push(r);id=r.parent_id;}return result;}
function studyChain(db,id){const a=chain(db,id);req(a.every(r=>kinds.has(r.kind)&&r.deleted_at===null),'outside live study library');return a;}
function studyParent(db,id){const p=nullable(id);if(p!==null)req(containers.has(studyChain(db,p)[0].kind),'invalid study container');return p;}
function dep(e,r){req(e.dependencies.includes(r.last_event_id),'concurrent or missing entity dependency');}
function expected(db,e,id,v,deleted=false,studyOnly=false){const a=chain(db,id),r=a[0];req(r&&r.version===integer(v,1),'stale entity version');req(a.slice(1).every(x=>x.deleted_at===null)&&(deleted?r.deleted_at!==null:r.deleted_at===null),'deleted or hidden entity');if(studyOnly)req(a.every(x=>kinds.has(x.kind)),'outside study library');dep(e,r);return r;}
function touch(db,e,id){run(db,'UPDATE entities SET version=version+1,updated_at=?,last_event_id=? WHERE id=?',e.recordedAt,e.eventId,id);}
function legacySort(db,e,parent){
 // Do not infer from a database containing unrelated/concurrent events, even if
 // they appear harmless: previous v1 payloads have no evidence of original order.
 const extra=get(db,`WITH RECURSIVE causal(id) AS (SELECT ? UNION SELECT d.depends_on FROM event_dependencies d JOIN causal c ON d.event_id=c.id)
 SELECT 1 AS extra FROM change_events x WHERE NOT EXISTS(SELECT 1 FROM causal c WHERE c.id=x.event_id) LIMIT 1`,e.eventId);
 req(!extra,'legacy placement cannot be proven with concurrent history');
 return integer(get(db,'SELECT COALESCE(MAX(sort_key),0)+1 AS n FROM entities WHERE parent_id IS ?',parent).n);
}
function blob(db,e,p){
 const h=sha256(p.hash),n=integer(p.sizeBytes),m=p.mediaType;
 req(typeof m==='string'&&m.length<=128&&/^[-+a-z0-9.]+\/[-+a-z0-9.]+$/.test(m),'invalid media type');
 const previous=get(db,'SELECT size_bytes FROM blobs WHERE hash=?',h);if(previous)req(previous.size_bytes===n,'blob size collision');else run(db,'INSERT INTO blobs VALUES(?,?,?,?)',h,n,m,e.recordedAt);
 // A metadata replay must never mark an object available. fetchBlob verifies bytes.
 return h;
}
function insertEntity(db,e,id,kind,parent,title,sort,data){
 run(db,'INSERT INTO entities(id,kind,parent_id,title,sort_key,data_json,version,created_at,updated_at,last_event_id) VALUES(?,?,?,?,?,?,1,?,?,?)',entityId(id),kind,parent,title,integer(sort),data,e.recordedAt,e.recordedAt,e.eventId);
}
const childRows=(db,id)=>all(db,'SELECT id,kind,sort_key FROM entities WHERE parent_id IS ? AND deleted_at IS NULL ORDER BY sort_key,id',id).filter(r=>kinds.has(r.kind));
export const libraryOperations=new Set(['study.move','study.copy','vault.file.create','vault.file.revise','vault.file.delete','vault.file.restore']);
export function applyLibraryEvent(db,e){
 const p=e.payload,d=e.entityId,ev=e.eventId;
 switch(e.operation){
 case 'study.move':{
  const explicit=Object.hasOwn(p,'startSortKey');fields(p,['parent','items',...(explicit?['startSortKey']:[])]);
  const to=studyParent(db,p.parent);req(Array.isArray(p.items)&&p.items.length>0&&p.items.length<=500&&p.items[0].id===d,'invalid move selection');
  const ids=new Set(p.items.map(x=>entityId(x.id)));req(ids.size===p.items.length,'duplicate move selection');
  if(to!==null){const a=studyChain(db,to);dep(e,a[0]);req(!a.some(x=>ids.has(x.id)),'parent cycle');}
  for(const x of p.items){fields(x,['id','version']);expected(db,e,x.id,x.version,false,true);req(!studyChain(db,x.id).slice(1).some(a=>ids.has(a.id)),'overlapping move selection');}
  const start=explicit?integer(p.startSortKey):legacySort(db,e,to);integer(start+p.items.length-1);
  for(const [i,x] of p.items.entries()){run(db,'UPDATE entities SET parent_id=?,sort_key=? WHERE id=?',to,start+i,x.id);touch(db,e,x.id);}
  return;
 }
 case 'study.copy':{
  fields(p,['parent','source','items']);const to=studyParent(db,p.parent),from=studyParent(db,p.source);
  req(Array.isArray(p.items)&&p.items.length>0&&p.items.length<=1000&&p.items[0].id===d,'invalid copy plan');
  if(to!==null)dep(e,studyChain(db,to)[0]);
  const seenSource=new Map(),seenIds=new Set(),seenVersionIds=new Set(),planned=[];
  let rootSort=null;
  for(const x of p.items){
   fields(x,['sourceId','sourceVersion','id','parentId','sortKey','versions']);const source=entityId(x.sourceId),id=entityId(x.id),dest=nullable(x.parentId),sort=integer(x.sortKey);
   req(!seenSource.has(source)&&!seenIds.has(id)&&!get(db,'SELECT 1 FROM entities WHERE id=?',id),'duplicate copy identity');
   const r=expected(db,e,source,x.sourceVersion,false,true);req(copyKinds.has(r.kind),'unsupported copied kind');
   if(dest===to){req(r.parent_id===from,'copied root outside source');req(to===null||!studyChain(db,to).some(a=>a.id===source),'cannot copy into source subtree');
    if(rootSort!==null)req(sort===rootSort+1,'invalid root copy order');rootSort=sort;
   }else{const mapped=seenSource.get(r.parent_id);req(mapped&&mapped.id===dest&&containers.has(mapped.r.kind)&&sort===r.sort_key,'invalid copy ancestry or order');}
   const versions=all(db,'SELECT * FROM file_versions WHERE owner_id=? ORDER BY revision',source);
   req(Array.isArray(x.versions)&&x.versions.length===versions.length,'incomplete copied versions');
   const versionPlan=x.versions.map((v,i)=>{fields(v,['sourceId','id']);const old=versions[i],newId=entityId(v.id);
    req(old.id===entityId(v.sourceId)&&!seenVersionIds.has(newId)&&!get(db,'SELECT 1 FROM file_versions WHERE id=?',newId)&&e.dependencies.includes(old.event_id),'stale copied version');seenVersionIds.add(newId);return {old,newId};});
   const doc=r.kind==='html'?get(db,'SELECT document_id FROM document_links WHERE entity_id=?',source):null;
   if(r.kind==='html')req(doc,'missing copied document');
   const plan={r,id,dest,sort,doc,versionPlan};planned.push(plan);seenSource.set(source,plan);seenIds.add(id);
  }
  for(const x of planned)if(containers.has(x.r.kind)){const children=childRows(db,x.r.id);req(children.every(r=>seenSource.get(r.id)?.dest===x.id),'incomplete/concurrent copied subtree');}
  for(const x of planned){
   if(x.doc)req(!get(db,'SELECT 1 FROM document_links l JOIN entities e ON l.entity_id=e.id WHERE e.parent_id IS ? AND e.deleted_at IS NULL AND l.document_id=? AND e.data_json=?',x.dest,x.doc.document_id,x.r.data_json),'document already linked here');
   insertEntity(db,e,x.id,x.r.kind,x.dest,x.r.title,x.sort,x.r.data_json);
   if(x.doc)run(db,'INSERT INTO document_links(entity_id,document_id) VALUES(?,?)',x.id,x.doc.document_id);
   for(const v of x.versionPlan)run(db,'INSERT INTO file_versions VALUES(?,?,?,?,?,?,?)',v.newId,x.id,v.old.hash,v.old.filename,v.old.revision,e.recordedAt,ev);
  }
  return;
 }
 case 'vault.file.create':{
  const explicit=Object.hasOwn(p,'sortKey');fields(p,['id','versionId','parentId','scope','filename','mediaType','hash','sizeBytes',...(explicit?['sortKey']:[])]);
  req(entityId(p.id)===d&&['study','work'].includes(p.scope),'invalid file scope or identity');const par=nullable(p.parentId),version=entityId(p.versionId),name=filename(p.filename);
  if(par===null)req(p.scope==='study','work file requires owner');
  else{const a=chain(db,par);req(a.every(r=>r.deleted_at===null)&&fileContainers.has(a[0].kind),'invalid file container');dep(e,a[0]);
   if(p.scope==='study')req(containers.has(a[0].kind)&&a.every(r=>fileStudyKinds.has(r.kind)),'outside study library');
   else req(a.some(r=>r.kind==='assignment'||r.kind==='project'),'outside work area');}
  const sort=explicit?integer(p.sortKey):legacySort(db,e,par),hash=blob(db,e,p);
  insertEntity(db,e,d,'attachment',par,name,sort,'{}');run(db,'INSERT INTO file_versions VALUES(?,?,?,?,?,?,?)',version,d,hash,name,1,e.recordedAt,ev);return;
 }
 case 'vault.file.revise':{
  fields(p,['versionId','ownerVersion','filename','mediaType','hash','sizeBytes']);const r=expected(db,e,d,p.ownerVersion),name=filename(p.filename),version=entityId(p.versionId);
  req(['attachment','reference','assignment','project'].includes(r.kind),'invalid file owner');
  const old=get(db,'SELECT revision,event_id FROM file_versions WHERE owner_id=? ORDER BY revision DESC LIMIT 1',d);
  if(old)req(e.dependencies.includes(old.event_id),'concurrent file version');
  const rev=integer((old?.revision??0)+1,1),hash=blob(db,e,p);
  run(db,'INSERT INTO file_versions VALUES(?,?,?,?,?,?,?)',version,d,hash,name,rev,e.recordedAt,ev);touch(db,e,d);return;
 }
 case 'vault.file.delete':case 'vault.file.restore':{
  fields(p,['ownerVersion']);const restore=e.operation==='vault.file.restore',r=expected(db,e,d,p.ownerVersion,restore);
  req(['attachment','reference'].includes(r.kind)&&get(db,'SELECT 1 FROM file_versions WHERE owner_id=?',d),'not a versioned file');
  run(db,'UPDATE entities SET deleted_at=? WHERE id=?',restore?null:e.recordedAt,d);touch(db,e,d);return;
 }
 default:throw Error('unsupported library operation');
 }
}
