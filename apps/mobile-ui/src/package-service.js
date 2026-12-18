import {manifest,planImport} from '../core/protocols/src/index.js';
import {atomicChange} from '../core/database/src/index.js';
import {applyItem,get,canonical,ev} from './integration-shared.js';
import {readLibrary} from './study-shared.js';
const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
async function derived(id,scope){const h=await sha(id+'|'+scope);return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;}
// Only metadata-only packages currently supported. ZIP bytes are validated by the native picker.
export async function preparePackage(raw,context={mode:'general'}){
 if(typeof raw!=='string'||raw.length>2_000_000)throw Error('manifest limit');
 const m=manifest(JSON.parse(raw));if(m.assets.length||m.items.some(i=>i.assets.length||['html','attachment'].includes(i.kind)))throw Error('package contains unsupported assets');
 if(!['general','study'].includes(context.mode))throw Error('invalid context');
 const c=context.mode==='study'?{mode:'study',currentContainerId:context.currentContainerId}:{mode:'general'};
 const digest=await sha(canonical({m,context:c})),ids=new Map();
 for(const i of m.items){if(i.operation!=='create')continue;if(i.kind==='project')ids.set(i.id+'|project-folder',await derived(i.id,'project-folder'));if(i.kind==='lecture-series'){const start=Date.parse(i.data.first),end=Date.parse(i.data.until);if(!Number.isFinite(start)||!Number.isFinite(end)||end<start||end-start>366*86400000)throw Error('invalid recurrence');for(let x=start;x<=end;x+=7*86400000){const day=new Date(x).toISOString().slice(0,10);ids.set(i.id+'|'+day,await derived(i.id,day));}}}
 return {m,c,digest,ids};
}
// Must be called inside studyAdapter.run (single native transaction). No external I/O inside transaction.
export function applyPackage(db,prepared,confirmUpdates=false){const {m,c,digest,ids}=prepared;if(typeof confirmUpdates!=='boolean')throw Error('invalid confirmation');const old=db.prepare("SELECT payload_json FROM change_events WHERE entity_id=? AND operation='package.import.receipt'").get(m.packageId);if(old){if(JSON.parse(old.payload_json).digest!==digest)throw Error('package identity conflict');return {duplicate:true,packageId:m.packageId,count:m.items.length};}
 if(c.mode==='study')readLibrary(db,c.currentContainerId);
 const p=planImport(m,c,id=>{const x=get(db,id);return x&&!x.deleted_at&&!x.archived_at?x:undefined;});if(p.items.some(x=>x.action==='conflict')||p.requiresConfirmation&&!confirmUpdates)throw Error('import conflict or confirmation required');
 const todo=m.items.slice(),pending=new Set(todo.map(x=>x.id)),parents=new Map(p.items.map(x=>[x.id,x.parentId]));while(todo.length){const n=todo.findIndex(i=>!pending.has(parents.get(i.id))&&!pending.has(i.data.subjectId));if(n<0)throw Error('dependency cycle');const [i]=todo.splice(n,1);applyItem(db,i,parents.get(i.id),(id,scope)=>{const x=ids.get(id+'|'+scope);if(!x)throw Error('missing derived identifier');return x;});pending.delete(i.id);}
 atomicChange(db,{...ev(),entityId:m.packageId,operation:'package.import.receipt',payload:{digest,count:m.items.length}},()=>{});return {duplicate:false,packageId:m.packageId,count:m.items.length};}
