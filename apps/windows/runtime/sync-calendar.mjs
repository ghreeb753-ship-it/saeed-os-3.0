// Trusted calendar replay. Invoked only inside sync event transaction after envelope/dependency checks.
import {entityId} from '../../../dist/db/contracts/src/index.js';
import {localInstant} from './calendar.mjs';
const DAY=86400000;
export const calendarOperations=new Set(['calendar.series.create','calendar.exception.create','calendar.personal.create','lecture.postpone','lecture.cancel','calendar.attendance.mark']);
const require=(v,msg)=>{if(!v)throw Error(msg);};
const fields=(o,keys)=>require(o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k)),'invalid calendar payload');
const text=(s,max=500,empty=false)=>{require(typeof s==='string'&&s.length<=max&&(empty||s.trim().length>0)&&!s.includes('\0')&&s===s.trim(),'invalid calendar text');return s;};
const int=(n,min=0,max=Number.MAX_SAFE_INTEGER)=>{require(Number.isSafeInteger(n)&&n>=min&&n<=max,'invalid calendar number');return n;};
const iso=s=>{require(typeof s==='string'&&s.length===24&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s,'invalid calendar timestamp');return s;};
const day=s=>{require(typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s&&s>='1900-01-01'&&s<='2100-12-31','invalid calendar date');return s;};
const dayAdd=(s,n)=>new Date(Date.parse(s)+n*DAY).toISOString().slice(0,10);
function zone(tz){text(tz,128);return new Intl.DateTimeFormat('en-GB',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});}
function wall(fmt,at){const p=Object.fromEntries(fmt.formatToParts(Date.parse(at)).map(x=>[x.type,x.value]));return {date:day(p.year+'-'+p.month+'-'+p.day),time:p.hour+':'+p.minute,second:p.second};}
function timeRange(a,b,tz){iso(a);iso(b);require(a<b,'invalid calendar range');const fmt=zone(tz),x=wall(fmt,a),y=wall(fmt,b);require(x.date===y.date&&x.second==='00'&&y.second==='00'&&localInstant(x.date,x.time,tz)===a&&localInstant(y.date,y.time,tz)===b,'invalid local calendar range');}
const get=(db,s,...p)=>db.prepare(s).get(...p);
const all=(db,s,...p)=>db.prepare(s).all(...p);
const run=(db,s,...p)=>db.prepare(s).run(...p);
function add(db,e,id,kind,title,parent=null,data={}){run(db,'INSERT INTO entities(id,kind,parent_id,title,sort_key,data_json,version,created_at,updated_at,last_event_id) VALUES(?,?,?,?,0,?,1,?,?,?)',entityId(id),kind,parent,title,JSON.stringify(data),e.recordedAt,e.recordedAt,e.eventId);}
function expected(db,e,id,kind,version){const r=get(db,'SELECT * FROM entities WHERE id=? AND kind=? AND deleted_at IS NULL',entityId(id),kind);require(r&&r.version===int(version,1)&&e.dependencies.includes(r.last_event_id),'concurrent/stale calendar entity');return r;}
function touch(db,e,id,data){if(data===undefined)run(db,'UPDATE entities SET version=version+1,updated_at=?,last_event_id=? WHERE id=?',e.recordedAt,e.eventId,id);else run(db,'UPDATE entities SET data_json=?,version=version+1,updated_at=?,last_event_id=? WHERE id=?',JSON.stringify(data),e.recordedAt,e.eventId,id);}
function createSeries(db,e,p){
 fields(p,['title','timezone','subjectId','meta','seriesId','recurrence','slots']);
 const title=text(p.title),tz=p.timezone;zone(tz);
 const weekly=e.operation==='calendar.series.create';
 const sid=weekly?entityId(p.seriesId):null;
 require(weekly?e.entityId===sid:p.seriesId===null,'invalid calendar series target');
 const subject=p.subjectId===null?null:entityId(p.subjectId);
 if(subject){const sub=get(db,"SELECT last_event_id FROM entities WHERE id=? AND kind='subject' AND deleted_at IS NULL",subject);require(sub&&e.dependencies.includes(sub.last_event_id),'missing or changed calendar subject');}
 fields(p.meta,['doctor','room','lectureType','notes']);
 const meta={doctor:text(p.meta.doctor,200,true),room:text(p.meta.room,200,true),lectureType:text(p.meta.lectureType,100,true),notes:text(p.meta.notes,2000,true)};
 const r=p.recurrence;fields(r,['first','until','weekday','start','end','reminderMinutes']);
 const first=day(r.first),last=day(r.until),offset=r.reminderMinutes===null?null:int(r.reminderMinutes,0,10080);
 require(last>=first&&Date.parse(last)-Date.parse(first)<=366*DAY&&(weekly||last===first)&&r.weekday===new Date(first).getUTCDay(),'invalid calendar recurrence');
 const dates=[];for(let d=first;d<=last;d=dayAdd(d,7))dates.push(d);
 require(Array.isArray(p.slots)&&p.slots.length===dates.length&&dates.length<=54,'invalid calendar slots');
 const ids=new Set(sid?[sid]:[]);
 for(const [i,s] of p.slots.entries()){
  fields(s,['id','startsAt','endsAt','reminderId']);const id=entityId(s.id);
  require(!ids.has(id),'duplicate calendar ID');ids.add(id);
  if(!weekly)require(e.entityId===id,'wrong exception target');
  const start=localInstant(dates[i],r.start,tz),end=localInstant(dates[i],r.end,tz);
  require(start<end&&s.startsAt===start&&s.endsAt===end,'calendar recurrence time mismatch');
  if(offset===null)require(s.reminderId===null,'unexpected reminder');else{const rid=entityId(s.reminderId);require(!ids.has(rid),'duplicate calendar ID');ids.add(rid);}
 }
 if(weekly){add(db,e,sid,'lecture-series',title,null,meta);run(db,'INSERT INTO lecture_series(id,subject_id,timezone,recurrence_json) VALUES(?,?,?,?)',sid,subject,tz,JSON.stringify({first,until:last,weekday:r.weekday,start:r.start,end:r.end,reminderMinutes:offset}));}
 for(const s of p.slots){
  add(db,e,s.id,'lecture',title,null,{...meta,subjectId:subject});
  run(db,'INSERT INTO lecture_sessions(id,series_id,original_start,original_end,starts_at,ends_at,timezone,status,exceptional) VALUES(?,?,?,?,?,?,?,?,?)',s.id,sid,s.startsAt,s.endsAt,s.startsAt,s.endsAt,tz,'scheduled',weekly?0:1);
  if(s.reminderId){add(db,e,s.reminderId,'reminder',title,s.id,{minutesBefore:offset});run(db,'INSERT INTO reminders(id,target_id,due_at,timezone,state) VALUES(?,?,?,?,?)',s.reminderId,s.id,new Date(Date.parse(s.startsAt)-offset*60000).toISOString(),tz,'pending');}
 }
}
function modify(db,e,p){
 fields(p,['version','reason','times']);const id=e.entityId,current=expected(db,e,id,'lecture',p.version),old=get(db,'SELECT * FROM lecture_sessions WHERE id=?',id),post=e.operation==='lecture.postpone',reason=text(p.reason,1000,true);
 require(old&&old.status!=='cancelled','cancelled or missing lecture');
 if(post){require(Array.isArray(p.times)&&p.times.length===2,'invalid postponement');timeRange(...p.times,old.timezone);require(p.times[0]>old.starts_at,'postponement must be later');require(!get(db,"SELECT 1 FROM attendance WHERE lecture_id=? AND state<>'unrecorded'",id),'recorded attendance conflict');}
 else require(p.times===null,'invalid cancellation');
 const reminders=all(db,"SELECT r.*,e.last_event_id FROM reminders r JOIN entities e USING(id) WHERE target_id=? AND state='pending' AND e.deleted_at IS NULL",id);
 for(const r of reminders)require(e.dependencies.includes(r.last_event_id),'concurrent reminder change');
 if(post)run(db,"UPDATE lecture_sessions SET starts_at=?,ends_at=?,status='postponed' WHERE id=?",...p.times,id);
 else run(db,"UPDATE lecture_sessions SET status='cancelled' WHERE id=?",id);
 for(const r of reminders){
  if(post)run(db,'UPDATE reminders SET due_at=? WHERE id=?',new Date(Date.parse(r.due_at)+Date.parse(p.times[0])-Date.parse(old.starts_at)).toISOString(),r.id);
  else run(db,"UPDATE reminders SET state='cancelled' WHERE id=?",r.id);
  touch(db,e,r.id);
 }
 touch(db,e,id,{...JSON.parse(current.data_json),lastChangeReason:reason});
}
function attendance(db,e,p){
 fields(p,['version','attendanceId','attendanceVersion','state','notes']);const id=e.entityId,aid=entityId(p.attendanceId);
 expected(db,e,id,'lecture',p.version);const lecture=get(db,'SELECT status FROM lecture_sessions WHERE id=?',id);
 require(lecture&&['scheduled','postponed'].includes(lecture.status),'cancelled or missing lecture');
 require(['present','absent','late','excused','unrecorded'].includes(p.state),'invalid attendance state');const notes=text(p.notes,2000,true),old=get(db,'SELECT id FROM attendance WHERE lecture_id=?',id);
 if(old){require(old.id===aid,'concurrent attendance identity');expected(db,e,aid,'attendance',p.attendanceVersion);run(db,'UPDATE attendance SET state=?,recorded_at=?,event_id=? WHERE id=?',p.state,e.recordedAt,e.eventId,aid);touch(db,e,aid,{notes});}
 else{require(p.attendanceVersion===null,'stale attendance');add(db,e,aid,'attendance','Attendance',id,{notes});run(db,'INSERT INTO attendance(id,lecture_id,state,recorded_at,event_id) VALUES(?,?,?,?,?)',aid,id,p.state,e.recordedAt,e.eventId);}
}
export function applyCalendarEvent(db,e){
 const p=e.payload;
 switch(e.operation){
  case 'calendar.series.create':case 'calendar.exception.create':return createSeries(db,e,p);
  case 'calendar.personal.create':fields(p,['title','startsAt','endsAt','timezone','notes']);timeRange(p.startsAt,p.endsAt,p.timezone);return add(db,e,e.entityId,'event',text(p.title),null,{startsAt:p.startsAt,endsAt:p.endsAt,timezone:p.timezone,notes:text(p.notes,2000,true)});
  case 'lecture.postpone':case 'lecture.cancel':return modify(db,e,p);
  case 'calendar.attendance.mark':return attendance(db,e,p);
  default:throw Error('unsupported calendar operation');
 }
}
