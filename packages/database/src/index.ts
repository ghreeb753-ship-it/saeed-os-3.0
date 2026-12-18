import { entityId, kinds, type EntityKind } from '../../contracts/src/index.js';
export type Value=string|number|null;
export interface Statement {run(...args:Value[]):{changes:number|bigint}; get(...args:Value[]):Record<string,unknown>|undefined; all(...args:Value[]):Record<string,unknown>[]}
export interface Database {exec(sql:string):void; prepare(sql:string):Statement}
export type Migration={version:number;sql:string};
function tx<T>(db:Database,work:()=>T):T {db.exec('BEGIN IMMEDIATE');try{const result=work();db.exec('COMMIT');return result;}catch(e){try{db.exec('ROLLBACK');}catch{}throw e;}}
export function migrate(db:Database,migrations:readonly Migration[]):number {
  if(!migrations.length||migrations.some((m,i)=>m.version!==i+1))throw new Error('invalid migration sequence');
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000');
  if(db.prepare('PRAGMA foreign_keys').get()?.foreign_keys!==1)throw new Error('foreign keys disabled');
  return tx(db,()=>{
    let version=Number(db.prepare('PRAGMA user_version').get()?.user_version);
    if(!Number.isSafeInteger(version)||version<0||version>migrations.length)throw new Error('unsupported database version');
    for(const m of migrations.slice(version)){db.exec(m.sql);db.exec(`PRAGMA user_version=${m.version}`);version=m.version;}
    if(db.prepare('PRAGMA foreign_key_check').all().length)throw new Error('foreign key violation');
    return version;
  });
}
function timestamp(s:string):string {if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString()!==s)throw new Error('expected canonical UTC');return s;}
function positive(n:number):number {if(!Number.isSafeInteger(n)||n<1)throw new Error('invalid positive integer');return n;}
function text(s:string,max=500):string {if(typeof s!=='string'||!s.trim()||s.length>max)throw new Error('invalid text');return s;}
type Json=null|boolean|number|string|Json[]|{[k:string]:Json};
function canonical(x:Json):string {if(x===null||typeof x==='string'||typeof x==='boolean')return JSON.stringify(x);if(typeof x==='number'){if(!Number.isFinite(x))throw new Error('invalid number');return JSON.stringify(x);}if(Array.isArray(x))return '['+x.map(canonical).join(',')+']';if(typeof x!=='object'||Object.getPrototypeOf(x)!==Object.prototype)throw new Error('invalid JSON');return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k]!)).join(',')+'}';}
export function initializeDevice(db:Database,id:string,label:string,now:string):void {id=entityId(id);label=text(label);timestamp(now);tx(db,()=>{const local=db.prepare('SELECT device_id FROM local_identity').get();if(local){if(local.device_id!==id)throw new Error('different local identity');return;}db.prepare('INSERT INTO devices(id,label,created_at) VALUES(?,?,?)').run(id,label,now);db.prepare('INSERT INTO local_identity VALUES(1,?)').run(id);});}
export type Change={eventId:string;entityId:string;operation:string;occurredAt:string;recordedAt:string;payload:Json};
export type Receipt={eventId:string;sequence:number;logicalClock:number;duplicate:boolean};
/** Trusted repository only. Never expose SQL/callbacks to imported HTML or UI bridges.
 * A later sync adapter must validate remote events and apply them transactionally.
 */
export function atomicChange(db:Database,c:Change,apply:(eventId:string)=>void):Receipt {
  const eventId=entityId(c.eventId), target=entityId(c.entityId), operation=text(c.operation,128), occurred=timestamp(c.occurredAt), recorded=timestamp(c.recordedAt), payload=canonical(c.payload);
  return tx(db,()=>{
    const device=db.prepare('SELECT d.id,d.next_sequence FROM devices d JOIN local_identity l ON l.device_id=d.id WHERE d.revoked_at IS NULL').get();if(!device||typeof device.id!=='string')throw new Error('missing active local identity');
    const previous=db.prepare('SELECT * FROM change_events WHERE event_id=?').get(eventId);
    if(previous){if(previous.device_id!==device.id||previous.entity_id!==target||previous.operation!==operation||previous.occurred_at!==occurred||previous.recorded_at!==recorded||previous.payload_json!==payload)throw new Error('event identity collision');return {eventId,sequence:Number(previous.sequence),logicalClock:Number(previous.logical_clock),duplicate:true};}
    const sequence=positive(Number(device.next_sequence));const logicalClock=positive(Number(db.prepare('SELECT COALESCE(MAX(logical_clock),0) AS n FROM change_events').get()?.n)+1);
    positive(sequence+1);
    db.prepare('INSERT INTO change_events VALUES(?,?,?,?,?,?,?,?,1,?)').run(eventId,device.id,sequence,logicalClock,target,operation,occurred,recorded,payload);
    const prev=db.prepare('SELECT event_id FROM change_events WHERE device_id=? AND sequence=?').get(device.id,sequence-1);
    if(prev&&typeof prev.event_id==='string')db.prepare('INSERT INTO event_dependencies VALUES(?,?)').run(eventId,prev.event_id);
    apply(eventId);
    db.prepare('UPDATE devices SET next_sequence=? WHERE id=?').run(sequence+1,device.id);
    return {eventId,sequence,logicalClock,duplicate:false};
  });
}
export type EventInput={eventId:string;occurredAt:string;recordedAt:string};
export type NewEntity={id:string;kind:EntityKind;parentId:string|null;title:string;sortKey?:number;data?:{[k:string]:Json}};
function sortKey(n:number):number{if(!Number.isSafeInteger(n))throw new Error('invalid sort key');return n;}
export function createEntity(db:Database,event:EventInput,e:NewEntity):Receipt {
  const id=entityId(e.id),parent=e.parentId===null?null:entityId(e.parentId),title=text(e.title),sort=sortKey(e.sortKey??0),data=e.data??{};
  if(!kinds.includes(e.kind))throw new Error('invalid entity kind');
  return atomicChange(db,{...event,entityId:id,operation:'entity.create',payload:{kind:e.kind,parentId:parent,title,sortKey:sort,data}},ev=>{
    db.prepare('INSERT INTO entities(id,kind,parent_id,title,sort_key,data_json,version,created_at,updated_at,last_event_id) VALUES(?,?,?,?,?,?,1,?,?,?)').run(id,e.kind,parent,title,sort,canonical(data),event.recordedAt,event.recordedAt,ev);
  });
}
function update(db:Database,event:EventInput,id:string,expected:number,operation:string,payload:{[k:string]:Json},set:string,values:Value[]):Receipt {
  id=entityId(id);positive(expected);positive(expected+1);
  return atomicChange(db,{...event,entityId:id,operation,payload:{...payload,expectedVersion:expected}},ev=>{
    const current=db.prepare('SELECT last_event_id FROM entities WHERE id=? AND version=?').get(id,expected);
    if(!current||typeof current.last_event_id!=='string')throw new Error('stale or missing entity');
    db.prepare('INSERT OR IGNORE INTO event_dependencies VALUES(?,?)').run(ev,current.last_event_id);
    const result=db.prepare(`UPDATE entities SET ${set}, version=version+1, updated_at=?,last_event_id=? WHERE id=? AND version=?`).run(...values,event.recordedAt,ev,id,expected);
    if(Number(result.changes)!==1)throw new Error('stale or missing entity');
  });
}
export function moveEntity(db:Database,event:EventInput,id:string,expected:number,parentId:string|null,sort:number):Receipt {const parent=parentId===null?null:entityId(parentId);sortKey(sort);return update(db,event,id,expected,'entity.move',{parentId:parent,sortKey:sort},'parent_id=?,sort_key=?',[parent,sort]);}
export function renameEntity(db:Database,event:EventInput,id:string,expected:number,title:string):Receipt {text(title);return update(db,event,id,expected,'entity.rename',{title},'title=?',[title]);}
export function setDeleted(db:Database,event:EventInput,id:string,expected:number,deleted:boolean):Receipt {return update(db,event,id,expected,deleted?'entity.delete':'entity.restore',{deleted},'deleted_at=?',[deleted?event.recordedAt:null]);}
export function listChildren(db:Database,parentId:string|null,includeDeleted=false):Record<string,unknown>[] {const parent=parentId===null?null:entityId(parentId);return db.prepare('SELECT * FROM entities WHERE parent_id IS ? AND (?=1 OR deleted_at IS NULL) ORDER BY sort_key,id').all(parent,includeDeleted?1:0);}
