// Validated replay for application-generated work and calendar events.
// Runs inside sync-events' existing transaction, preserving sender IDs and event metadata.
// No network/UI integration or legacy migration is implied by these handlers.
import { entityId } from '../../../dist/db/contracts/src/index.js';
import { localInstant } from './calendar.mjs';

const req=(v,m)=>{if(!v)throw Error(m);};
const fields=(o,keys)=>req(o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k)),'invalid domain payload');
const text=(s,max=500,empty=false)=>{req(typeof s==='string'&&s.length<=max&&(empty||s.trim())&&!s.includes('\0'),'invalid domain text');return s;};
const utc=s=>{req(typeof s==='string'&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s,'invalid UTC timestamp');return s;};
const nullableUtc=s=>s===null?null:utc(s);
const nullableId=s=>s===null?null:entityId(s);
const get=(db,s,...a)=>db.prepare(s).get(...a);
const all=(db,s,...a)=>db.prepare(s).all(...a);
const run=(db,s,...a)=>db.prepare(s).run(...a);
function required(db,e,id,kind,version){
 const r=get(db,'SELECT * FROM entities WHERE id=?',entityId(id));
 req(r&&r.deleted_at===null&&(!kind||r.kind===kind),'missing or invalid domain entity');
 req(e.dependencies.includes(r.last_event_id),'concurrent domain entity');
 if(version!==undefined)req(Number.isSafeInteger(version)&&version===r.version,'stale domain version');
 return r;
}
function add(db,e,id,kind,parent,title,data={}){
 run(db,'INSERT INTO entities(id,kind,parent_id,title,sort_key,data_json,version,created_at,updated_at,last_event_id) VALUES(?,?,?,?,0,?,1,?,?,?)',entityId(id),kind,parent,text(title),JSON.stringify(data),e.recordedAt,e.recordedAt,e.eventId);
}
function touch(db,e,id){run(db,'UPDATE entities SET version=version+1,updated_at=?,last_event_id=? WHERE id=?',e.recordedAt,e.eventId,id);}
const states={assignment:['pending','in-progress','done','archived'],project:['active','paused','completed','archived'],task:['todo','doing','done','cancelled']};
const tables={assignment:'assignments',project:'projects',task:'tasks'};
function liveProject(db,id){const r=get(db,"SELECT * FROM entities WHERE id=? AND kind='project' AND deleted_at IS NULL AND archived_at IS NULL",entityId(id));req(r,'invalid project owner');return r;}
function range(a,b){utc(a);utc(b);req(a<b,'invalid interval');}
function zone(tz){text(tz,128);new Intl.DateTimeFormat('en',{timeZone:tz});return tz;}
function calendarDate(d){req(typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d&&d>='1900-01-01'&&d<='2100-12-31','invalid calendar date');return d;}
const DAY=86400000;
export const domainOperations=new Set(['assignment.create','project.create','task.create','works.edit','works.state','calendar.personal.create','calendar.series.create','calendar.exception.create','calendar.attendance.mark','lecture.postpone','lecture.cancel']);
export function applyDomainEvent(db,e){
 const p=e.payload,d=e.entityId;
 switch(e.operation){
 case 'assignment.create':{
  fields(p,['title','subjectId','assignedAt','dueAt']);const subject=nullableId(p.subjectId),a=nullableUtc(p.assignedAt),b=nullableUtc(p.dueAt);
  req(!a||!b||a<=b,'invalid assignment interval');
  if(subject!==null)required(db,e,subject,'subject');
  add(db,e,d,'assignment',null,p.title);run(db,"INSERT INTO assignments(id,subject_id,assigned_at,due_at,status) VALUES(?,?,?,?,'pending')",d,subject,a,b);return;
 }
 case 'project.create':{
  fields(p,['folderId','title']);const folder=entityId(p.folderId);req(folder!==d,'same project and folder identity');
  add(db,e,d,'project',null,p.title);add(db,e,folder,'folder',d,p.title);
  run(db,"INSERT INTO projects(id,folder_id,status) VALUES(?,?,'active')",d,folder);return;
 }
 case 'task.create':{
  fields(p,['title','projectId','dueAt','milestone']);const project=nullableId(p.projectId);
  req(typeof p.milestone==='boolean','invalid milestone');
  if(project!==null){required(db,e,project,'project');liveProject(db,project);}
  add(db,e,d,'task',project,p.title,{milestone:p.milestone});run(db,"INSERT INTO tasks(id,project_id,due_at,state) VALUES(?,?,?,'todo')",d,project,nullableUtc(p.dueAt));return;
 }
 case 'works.edit':case 'works.state':{
  const edit=e.operation==='works.edit';fields(p,[edit?'title':'state','version']);
  const r=required(db,e,d,null,p.version);req(Object.hasOwn(tables,r.kind),'invalid work kind');
  if(r.kind==='task'&&r.parent_id!==null)liveProject(db,r.parent_id);
  if(edit){req(r.archived_at===null,'archived item');run(db,'UPDATE entities SET title=? WHERE id=?',text(p.title),d);}
  else {req(states[r.kind].includes(p.state),'invalid work state');
   // Explicit literal queries also allow generation of the native mobile SQL allowlist.
   if(r.kind==='assignment')run(db,'UPDATE assignments SET status=? WHERE id=?',p.state,d);else if(r.kind==='project')run(db,'UPDATE projects SET status=? WHERE id=?',p.state,d);else run(db,'UPDATE tasks SET state=? WHERE id=?',p.state,d);run(db,'UPDATE entities SET archived_at=? WHERE id=?',p.state==='archived'?e.recordedAt:null,d);}
  touch(db,e,d);return;
 }
 case 'calendar.personal.create':{
  fields(p,['title','startsAt','endsAt','timezone','notes']);range(p.startsAt,p.endsAt);zone(p.timezone);text(p.notes,2000,true);
  add(db,e,d,'event',null,p.title,{startsAt:p.startsAt,endsAt:p.endsAt,timezone:p.timezone,notes:p.notes});return;
 }
 case 'calendar.series.create':case 'calendar.exception.create':{
  fields(p,['title','timezone','subjectId','meta','seriesId','recurrence','slots']);
  const weekly=e.operation==='calendar.series.create',subject=nullableId(p.subjectId),series=nullableId(p.seriesId),tz=zone(p.timezone);
  req(weekly?series===d:series===null,'invalid series identity');
  if(subject!==null)required(db,e,subject,'subject');
  const rawMeta=p.meta;fields(rawMeta,['doctor','room','lectureType','notes']);const m={doctor:rawMeta.doctor,room:rawMeta.room,lectureType:rawMeta.lectureType,notes:rawMeta.notes};for(const [key,max] of [['doctor',200],['room',200],['lectureType',100],['notes',2000]])text(m[key],max,true);
  const r=p.recurrence;fields(r,['first','until','weekday','start','end','reminderMinutes']);
  const first=calendarDate(r.first),last=calendarDate(r.until),a=Date.parse(first),b=Date.parse(last),offset=r.reminderMinutes;
  req(b>=a&&b-a<=366*DAY&&(weekly||a===b)&&r.weekday===new Date(a).getUTCDay(),'invalid recurrence');
  req(offset===null||Number.isInteger(offset)&&offset>=0&&offset<=10080,'invalid reminder offset');
  req(Array.isArray(p.slots)&&p.slots.length===Math.floor((b-a)/(7*DAY))+1,'invalid recurrence count');
  const ids=new Set(weekly?[series]:[]);
  for(const [index,s] of p.slots.entries()){
   fields(s,['id','startsAt','endsAt','reminderId']);const day=new Date(a+index*7*DAY).toISOString().slice(0,10);
   range(s.startsAt,s.endsAt);req(s.startsAt===localInstant(day,r.start,tz)&&s.endsAt===localInstant(day,r.end,tz),'invalid recurrence interval');
   const sid=entityId(s.id),rid=nullableId(s.reminderId);req(!ids.has(sid)&&(!weekly&&index===0?sid===d:true),'invalid slot identity');ids.add(sid);
   req(offset===null?rid===null:rid!==null&&!ids.has(rid),'invalid reminder identity');if(rid!==null)ids.add(rid);
  }
  if(weekly){add(db,e,d,'lecture-series',null,p.title,m);run(db,'INSERT INTO lecture_series(id,subject_id,timezone,recurrence_json) VALUES(?,?,?,?)',d,subject,tz,JSON.stringify({first:r.first,until:r.until,weekday:r.weekday,start:r.start,end:r.end,reminderMinutes:r.reminderMinutes}));}
  for(const s of p.slots){add(db,e,s.id,'lecture',null,p.title,{...m,subjectId:subject});
   run(db,"INSERT INTO lecture_sessions(id,series_id,original_start,original_end,starts_at,ends_at,timezone,status,exceptional) VALUES(?,?,?,?,?,?,?,'scheduled',?)",s.id,series,s.startsAt,s.endsAt,s.startsAt,s.endsAt,tz,weekly?0:1);
   if(s.reminderId!==null){add(db,e,s.reminderId,'reminder',s.id,p.title,{minutesBefore:offset});run(db,"INSERT INTO reminders(id,target_id,due_at,timezone,state) VALUES(?,?,?,?,'pending')",s.reminderId,s.id,new Date(Date.parse(s.startsAt)-offset*60000).toISOString(),tz);}
  }
  return;
 }
 case 'lecture.postpone':case 'lecture.cancel':{
  // App calendar payload, deliberately not the different low-level Core shape.
  fields(p,['version','reason','times']);const r=required(db,e,d,'lecture',p.version),post=e.operation==='lecture.postpone';
  text(p.reason,1000,true);const old=get(db,'SELECT * FROM lecture_sessions WHERE id=?',d);req(old&&old.status!=='cancelled','cancelled or missing lecture');
  if(post){req(Array.isArray(p.times)&&p.times.length===2,'invalid postponement');range(...p.times);req(p.times[0]>old.starts_at,'postponement must be later');
   req(!get(db,"SELECT 1 FROM attendance WHERE lecture_id=? AND state<>'unrecorded'",d),'recorded attendance conflicts with postponement');
   run(db,"UPDATE lecture_sessions SET starts_at=?,ends_at=?,status='postponed' WHERE id=?",...p.times,d);
  }else{req(p.times===null,'invalid cancellation times');run(db,"UPDATE lecture_sessions SET status='cancelled' WHERE id=?",d);}
  for(const x of all(db,"SELECT r.*,e.last_event_id FROM reminders r JOIN entities e USING(id) WHERE target_id=? AND state='pending' AND e.deleted_at IS NULL",d)){
   req(e.dependencies.includes(x.last_event_id),'concurrent reminder');if(post)run(db,'UPDATE reminders SET due_at=? WHERE id=?',new Date(Date.parse(x.due_at)+Date.parse(p.times[0])-Date.parse(old.starts_at)).toISOString(),x.id);
   else run(db,"UPDATE reminders SET state='cancelled' WHERE id=?",x.id);touch(db,e,x.id);
  }
  run(db,'UPDATE entities SET data_json=? WHERE id=?',JSON.stringify({...JSON.parse(r.data_json),lastChangeReason:p.reason}),d);touch(db,e,d);return;
 }
 case 'calendar.attendance.mark':{
  fields(p,['version','attendanceId','attendanceVersion','state','notes']);
  required(db,e,d,'lecture',p.version);const session=get(db,'SELECT status FROM lecture_sessions WHERE id=?',d);
  req(session&&session.status!=='cancelled','cancelled or missing lecture');req(['present','absent','late','excused','unrecorded'].includes(p.state),'invalid attendance');
  const id=entityId(p.attendanceId);text(p.notes,2000,true);
  const old=get(db,'SELECT id FROM attendance WHERE lecture_id=?',d);
  if(old){req(old.id===id&&p.attendanceVersion!==null,'attendance identity conflict');required(db,e,id,'attendance',p.attendanceVersion);
   run(db,'UPDATE attendance SET state=?,recorded_at=?,event_id=? WHERE id=?',p.state,e.recordedAt,e.eventId,id);
   run(db,'UPDATE entities SET data_json=? WHERE id=?',JSON.stringify({notes:p.notes}),id);touch(db,e,id);
  }else{req(p.attendanceVersion===null,'missing earlier attendance');add(db,e,id,'attendance',d,'Attendance',{notes:p.notes});
   run(db,'INSERT INTO attendance(id,lecture_id,state,recorded_at,event_id) VALUES(?,?,?,?,?)',id,d,p.state,e.recordedAt,e.eventId);}
  return;
 }
 default:throw Error('unsupported domain operation');
 }
}
