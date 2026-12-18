// Trusted transactional replay of work items, immutable file versions and submission metadata.
import {entityId,sha256} from '../../../dist/db/contracts/src/index.js';
import {filename} from '../../../dist/db/vault/src/index.js';
const ops=new Set(['assignment.create','project.create','task.create','works.edit','works.state','folder.create','vault.file.create','vault.file.revise','vault.file.delete','vault.file.restore','submission.record']);
export const workEvent=e=>ops.has(e.operation)||(e.operation==='note.create'&&Object.hasOwn(e.payload??{},'ownerId')&&Object.hasOwn(e.payload??{},'parentId'));
const req=(v,m)=>{if(!v)throw Error(m);};
const fields=(p,keys)=>req(p&&Object.getPrototypeOf(p)===Object.prototype&&Object.keys(p).length===keys.length&&keys.every(k=>Object.hasOwn(p,k)),'invalid work payload');
const text=(x,max=500,empty=false)=>{req(typeof x==='string'&&x.length<=max&&x===x.trim()&&(empty||x.length>0)&&!x.includes('\0'),'invalid work text');return x;};
const utc=x=>{req(typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x,'invalid work time');return x;};
const nullable=x=>x===null?null:entityId(x);
const date=x=>x===null?null:utc(x);
const run=(d,s,...p)=>d.prepare(s).run(...p);
const get=(d,s,...p)=>d.prepare(s).get(...p);
const all=(d,s,...p)=>d.prepare(s).all(...p);
const states={assignment:['pending','in-progress','done','archived'],project:['active','paused','completed','archived'],task:['todo','doing','done','cancelled']};
const table={assignment:'assignments',project:'projects',task:'tasks'};
const studyContainers=new Set(['subject','section','chapter','lesson','folder']);
const studyKinds=new Set([...studyContainers,'attachment','reference','note','exam']);
const fileContainers=new Set([...studyContainers,'assignment','project','task','note','exam']);
const fileKinds=new Set(['attachment','reference','assignment','project']);
function ancestry(d,id,allowSelfDeleted=false){const a=[];while(id!==null){req(a.length<256&&!a.some(x=>x.id===id),'invalid work tree');const r=get(d,'SELECT * FROM entities WHERE id=?',entityId(id));req(r&&(!r.deleted_at||(a.length===0&&allowSelfDeleted)),'missing or deleted work entity');a.push(r);id=r.parent_id;}return a;}
function dep(e,r){req(e.dependencies.includes(r.last_event_id),'concurrent/stale work dependency');}
function expected(d,e,id,version,allowDeleted=false){const r=ancestry(d,id,allowDeleted)[0];req(Number.isSafeInteger(version)&&r.version===version,'concurrent/stale work version');dep(e,r);return r;}
function owner(d,id){const r=ancestry(d,id)[0];req(['assignment','project'].includes(r.kind)&&r.parent_id===null&&!r.archived_at,'invalid or archived work owner');return r;}
function scoped(d,id,root){const a=ancestry(d,id);req(a.some(x=>x.id===root),'outside work owner');return a[0];}
function add(d,e,id,kind,parent,title,data={},sort=0){run(d,'INSERT INTO entities(id,kind,parent_id,title,sort_key,data_json,version,created_at,updated_at,last_event_id) VALUES(?,?,?,?,?,?,1,?,?,?)',entityId(id),kind,parent,title,sort,JSON.stringify(data),e.recordedAt,e.recordedAt,e.eventId);}
function touch(d,e,id){run(d,'UPDATE entities SET version=version+1,updated_at=?,last_event_id=? WHERE id=?',e.recordedAt,e.eventId,id);}
function blob(d,e,p){const hash=sha256(p.hash);req(Number.isSafeInteger(p.sizeBytes)&&p.sizeBytes>=0&&p.sizeBytes<=2*1024*1024*1024,'invalid blob size');req(typeof p.mediaType==='string'&&p.mediaType.length<=128&&/^[-+a-z0-9.]+\/[-+a-z0-9.]+$/.test(p.mediaType),'invalid media type');run(d,'INSERT OR IGNORE INTO blobs VALUES(?,?,?,?)',hash,p.sizeBytes,p.mediaType,e.recordedAt);req(get(d,'SELECT size_bytes FROM blobs WHERE hash=?',hash).size_bytes===p.sizeBytes,'blob collision');return hash;}
function fileVersion(d,e,id,p,rev){const v=entityId(p.versionId),name=filename(p.filename),hash=blob(d,e,p);run(d,'INSERT INTO file_versions VALUES(?,?,?,?,?,?,?)',v,id,hash,name,rev,e.recordedAt,e.eventId);}
export function applyWorkEvent(d,e){const p=e.payload,id=e.entityId;
 switch(e.operation){
 case 'assignment.create':{
  fields(p,['title','subjectId','assignedAt','dueAt']);const title=text(p.title),subject=nullable(p.subjectId),assigned=date(p.assignedAt),due=date(p.dueAt);req(!assigned||!due||due>=assigned,'due before assigned');
  if(subject){const a=ancestry(d,subject);req(a[0].kind==='subject'&&a.every(r=>studyKinds.has(r.kind)),'invalid subject');dep(e,a[0]);}
  add(d,e,id,'assignment',null,title);run(d,'INSERT INTO assignments(id,subject_id,assigned_at,due_at,status) VALUES(?,?,?,?,?)',id,subject,assigned,due,'pending');break;
 }
 case 'project.create':{
  fields(p,['folderId','title']);const folder=entityId(p.folderId),title=text(p.title);req(folder!==id,'same project and folder identity');add(d,e,id,'project',null,title);add(d,e,folder,'folder',id,title);run(d,'INSERT INTO projects(id,folder_id,status) VALUES(?,?,?)',id,folder,'active');break;
 }
 case 'task.create':{
  fields(p,['title','projectId','dueAt','milestone']);const par=nullable(p.projectId),due=date(p.dueAt),title=text(p.title);req(typeof p.milestone==='boolean','invalid milestone');if(par){const r=owner(d,par);req(r.kind==='project','not project');dep(e,r);}
  add(d,e,id,'task',par,title,{milestone:p.milestone});run(d,'INSERT INTO tasks(id,project_id,due_at,state) VALUES(?,?,?,?)',id,par,due,'todo');break;
 }
 case 'works.edit':case 'works.state':{
  const edit=e.operation==='works.edit';fields(p,[edit?'title':'state','version']);const r=expected(d,e,id,p.version);req(Object.hasOwn(table,r.kind),'invalid work kind');if(r.kind==='task'&&r.parent_id)owner(d,r.parent_id);
  if(edit){req(!r.archived_at,'archived work item');run(d,'UPDATE entities SET title=? WHERE id=?',text(p.title),id);}
  else{req(states[r.kind].includes(p.state),'invalid work state');if(r.kind==='task')run(d,'UPDATE tasks SET state=? WHERE id=?',p.state,id);else if(r.kind==='assignment')run(d,'UPDATE assignments SET status=? WHERE id=?',p.state,id);else run(d,'UPDATE projects SET status=? WHERE id=?',p.state,id);run(d,'UPDATE entities SET archived_at=? WHERE id=?',p.state==='archived'?e.recordedAt:null,id);}
  touch(d,e,id);break;
 }
 case 'folder.create':case 'note.create':{
  fields(p,['ownerId','parentId','title','body']);const root=owner(d,p.ownerId),par=entityId(p.parentId),r=scoped(d,par,root.id),kind=e.operation==='folder.create'?'folder':'note';req(r.kind==='folder'||r.id===root.id,'not work container');dep(e,r);const body=text(p.body,10000,true);req(kind==='note'||body==='','invalid folder body');add(d,e,id,kind,par,text(p.title),kind==='note'?{body}:{});break;
 }
 case 'vault.file.create':{
  fields(p,['id','versionId','parentId','scope','filename','mediaType','hash','sizeBytes']);req(p.id===id&&['study','work'].includes(p.scope),'invalid file target');const par=nullable(p.parentId),name=filename(p.filename);req(par!==null||p.scope==='study','work file needs owner');
  if(par){const a=ancestry(d,par);req(fileContainers.has(a[0].kind),'invalid file container');if(p.scope==='study')req(studyContainers.has(a[0].kind)&&a.every(r=>studyKinds.has(r.kind)),'outside study library');else req(a.some(r=>['assignment','project'].includes(r.kind)&&!r.archived_at),'outside active work area');dep(e,a[0]);}
  const sort=get(d,'SELECT COALESCE(MAX(sort_key),0)+1 n FROM entities WHERE parent_id IS ?',par).n;req(Number.isSafeInteger(sort)&&sort>=1,'invalid sort key');add(d,e,id,'attachment',par,name,{},sort);fileVersion(d,e,id,p,1);break;
 }
 case 'vault.file.revise':{
  fields(p,['versionId','ownerVersion','filename','mediaType','hash','sizeBytes']);const r=expected(d,e,id,p.ownerVersion);req(fileKinds.has(r.kind),'invalid file owner');
  const prev=get(d,'SELECT revision,event_id FROM file_versions WHERE owner_id=? ORDER BY revision DESC LIMIT 1',id);if(prev)req(e.dependencies.includes(prev.event_id),'missing prior file revision');fileVersion(d,e,id,p,(prev?.revision??0)+1);touch(d,e,id);break;
 }
 case 'vault.file.delete':case 'vault.file.restore':{
  fields(p,['ownerVersion']);const deleted=e.operation==='vault.file.delete',r=expected(d,e,id,p.ownerVersion,!deleted);req(['attachment','reference'].includes(r.kind)&&get(d,'SELECT 1 FROM file_versions WHERE owner_id=?',id)&&Boolean(r.deleted_at)!==deleted,'invalid file deletion state');run(d,'UPDATE entities SET deleted_at=? WHERE id=?',deleted?e.recordedAt:null,id);touch(d,e,id);break;
 }
 case 'submission.record':{
  fields(p,['id','ownerVersion','ownerKind','submittedAt','method','notes','files']);const root=expected(d,e,id,p.ownerVersion),sid=entityId(p.id),at=utc(p.submittedAt);req(root.kind===p.ownerKind&&['assignment','project'].includes(root.kind)&&!root.archived_at&&at<=e.recordedAt,'invalid submission owner/time');const method=text(p.method,128),notes=text(p.notes,10000,true);req(Array.isArray(p.files)&&p.files.length<=500,'invalid submission files');const seen=new Set();
  for(const f of p.files){fields(f,['versionId','role']);req(['submitted','evidence'].includes(f.role),'invalid role');const v=get(d,'SELECT owner_id,event_id FROM file_versions WHERE id=?',entityId(f.versionId)),key=f.versionId+':'+f.role;req(v&&!seen.has(key)&&e.dependencies.includes(v.event_id),'missing or duplicate submission revision');seen.add(key);scoped(d,v.owner_id,id);}
  // Metadata is sealed independently of local bytes; the Vault reports missing until hash-verified transfer.
  add(d,e,sid,'submission',id,'Submission');run(d,'INSERT INTO submissions(id,assignment_id,project_id,submitted_at,recorded_at,method,notes,event_id) VALUES(?,?,?,?,?,?,?,?)',sid,root.kind==='assignment'?id:null,root.kind==='project'?id:null,at,e.recordedAt,method,notes,e.eventId);for(const f of p.files)run(d,'INSERT INTO submission_files VALUES(?,?,?)',sid,f.versionId,f.role);run(d,'INSERT INTO sealed_submissions VALUES(?,?)',sid,e.eventId);touch(d,e,id);break;
 }
 default:throw Error('unsupported work operation');
 }}
