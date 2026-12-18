// Trusted replay for standalone notes, habits and goals. All writes run in the sync event transaction.
import {entityId} from '../../../dist/db/contracts/src/index.js';
import {habitPeriod} from './personal.mjs';
const ops=new Set(['habit.create','habit.log','habit.freeze','goal.create','goal.log','note.create','note.edit','item.archive']);
// Project/assignment notes share the historic operation name but have a different scope/payload.
export const personalEvent=e=>ops.has(e.operation)&&!(e.operation==='note.create'&&(Object.hasOwn(e.payload??{},'ownerId')||Object.hasOwn(e.payload??{},'parentId')));
const req=(v,m)=>{if(!v)throw Error(m);};
const fields=(p,keys)=>req(p&&Object.getPrototypeOf(p)===Object.prototype&&Object.keys(p).length===keys.length&&keys.every(k=>Object.hasOwn(p,k)),'invalid personal payload');
const text=(x,max=500,empty=false)=>{req(typeof x==='string'&&x.length<=max&&x===x.trim()&&(empty||x.length>0)&&!x.includes('\0'),'invalid personal text');return x;};
const num=(n,min=0)=>{req(typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=1e9,'invalid personal value');return n;};
const utc=x=>{req(typeof x==='string'&&x.length===24&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x,'invalid personal time');return x;};
const zone=x=>{text(x,100);new Intl.DateTimeFormat('en',{timeZone:x});return x;};
const freq=x=>{req(['daily','weekly','monthly'].includes(x),'invalid frequency');return x;};
const bool=x=>{req(typeof x==='boolean','invalid personal flag');return x;};
const run=(d,s,...p)=>d.prepare(s).run(...p);
const get=(d,s,...p)=>d.prepare(s).get(...p);
function add(d,e,id,kind,title,parent=null,data={}){run(d,'INSERT INTO entities(id,kind,parent_id,title,data_json,version,created_at,updated_at,last_event_id) VALUES(?,?,?,?,?,1,?,?,?)',entityId(id),kind,parent,title,JSON.stringify(data),e.recordedAt,e.recordedAt,e.eventId);}
function current(d,e,id,kind,archived=false){
 let x=get(d,'SELECT * FROM entities WHERE id=?',entityId(id));
 req(x&&x.kind===kind&&!x.deleted_at&&(archived||!x.archived_at)&&x.parent_id===null,'missing or archived personal item');
 req(e.dependencies.includes(x.last_event_id),'concurrent/stale personal item');return x;
}
function touch(d,e,id){run(d,'UPDATE entities SET version=version+1,updated_at=?,last_event_id=? WHERE id=?',e.recordedAt,e.eventId,id);}
function habit(d,e,id){const base=current(d,e,id,'habit'),h=get(d,'SELECT * FROM habits WHERE id=?',id);req(h,'missing habit metadata');return {...base,...h,frequency:freq(JSON.parse(h.schedule_json).frequency)};}
function periodLimit(e,h,key){req(typeof key==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(key)&&Number.isFinite(Date.parse(key))&&new Date(key).toISOString().slice(0,10)===key,'invalid habit period');req((h.frequency!=='weekly'||new Date(key).getUTCDay()===1)&&(h.frequency!=='monthly'||key.endsWith('-01'))&&key>=habitPeriod(h.created_at,h.timezone,h.frequency)&&key<=habitPeriod(e.recordedAt,h.timezone,h.frequency),'invalid habit period');}
const activity=(e,at)=>{utc(at);req(at<=e.recordedAt,'future personal activity');return at;};
export function applyPersonalEvent(d,e){
 const p=e.payload,id=e.entityId;
 switch(e.operation){
 case 'habit.create':{
  fields(p,['title','metric','frequency','timezone','target']);const title=text(p.title),frequency=freq(p.frequency),timezone=zone(p.timezone),target=num(p.target,.000001);req(['completion','duration','count','abstinence'].includes(p.metric)&&(!['completion','abstinence'].includes(p.metric)||target===1),'invalid habit metric');
  add(d,e,id,'habit',title);run(d,'INSERT INTO habits(id,metric,target,schedule_json,timezone) VALUES(?,?,?,?,?)',id,p.metric,target,JSON.stringify({frequency}),timezone);break;
 }
 case 'habit.log':{
  fields(p,['habitId','key','source','value','at']);const h=habit(d,e,p.habitId),at=activity(e,p.at),source=text(p.source,128),value=num(p.value);
  periodLimit(e,h,p.key);req(p.key===habitPeriod(at,h.timezone,h.frequency)&&(!['completion','abstinence'].includes(h.metric)||[0,1].includes(value))&&(h.metric!=='count'||Number.isInteger(value)),'invalid habit log');
  req(!get(d,'SELECT 1 FROM habit_freezes WHERE habit_id=? AND period_key=?',h.id,p.key),'frozen habit period');
  req(!get(d,'SELECT 1 FROM habit_logs WHERE habit_id=? AND period_key=? AND source_key=?',h.id,p.key,source),'habit source conflict');
  add(d,e,id,'habit-log',h.title,h.id);run(d,'INSERT INTO habit_logs(id,habit_id,period_key,source_key,value,occurred_at,event_id) VALUES(?,?,?,?,?,?,?)',id,h.id,p.key,source,value,at,e.eventId);break;
 }
 case 'habit.freeze':{
  fields(p,['key','frozen']);const h=habit(d,e,id);periodLimit(e,h,p.key);if(bool(p.frozen))run(d,'INSERT OR IGNORE INTO habit_freezes VALUES(?,?,?)',id,p.key,e.eventId);
  else run(d,'DELETE FROM habit_freezes WHERE habit_id=? AND period_key=?',id,p.key);touch(d,e,id);break;
 }
 case 'goal.create':{
  fields(p,['title','unit','target','dueAt']);const title=text(p.title),unit=text(p.unit,64),target=num(p.target,.000001),due=p.dueAt===null?null:utc(p.dueAt);
  add(d,e,id,'goal',title);run(d,'INSERT INTO goals(id,target,unit,due_at) VALUES(?,?,?,?)',id,target,unit,due);break;
 }
 case 'goal.log':{
  fields(p,['id','value','source','at']);const g=current(d,e,id,'goal'),cid=entityId(p.id),value=num(p.value,.000001),source=text(p.source,128),at=activity(e,p.at);
  req(!get(d,'SELECT 1 FROM goal_contributions WHERE goal_id=? AND source_key=?',id,source),'goal source conflict');
  run(d,'INSERT INTO goal_contributions VALUES(?,?,?,?,?,?)',cid,g.id,source,value,at,e.eventId);touch(d,e,id);break;
 }
 case 'note.create':fields(p,['title','body']);add(d,e,id,'note',text(p.title),null,{body:text(p.body,50000,true)});break;
 case 'note.edit':fields(p,['title','body']);current(d,e,id,'note');run(d,'UPDATE entities SET title=?,data_json=? WHERE id=?',text(p.title),JSON.stringify({body:text(p.body,50000,true)}),id);touch(d,e,id);break;
 case 'item.archive':{
  fields(p,['archived']);const a=get(d,'SELECT kind FROM entities WHERE id=?',id);req(a&&['habit','goal','note','exam'].includes(a.kind),'invalid personal archive target');
  current(d,e,id,a.kind,true);run(d,'UPDATE entities SET archived_at=? WHERE id=?',bool(p.archived)?e.recordedAt:null,id);touch(d,e,id);break;
 }
 default:throw Error('unsupported personal operation');
 }
}
