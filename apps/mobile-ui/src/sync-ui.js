import {syncAdapter} from './sync-adapter.js';
import {localId,trustPeer,revokePeer,assertTrusted} from './sync-events-shared.js';
import {exchange} from './sync-exchange-shared.js';
let active=null,changed=()=>{};
export function openLocalSync(onChange){if(!window.SaeedSyncHost||!window.SaeedSyncSql)throw Error('local sync host unavailable');changed=onChange;window.SaeedSyncHost.open();}
function request(session,body){
 if(session.cancelled||active!==session||session.pending)throw Error('inactive session');
 const requestId=crypto.randomUUID();
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{session.pending=null;reject(Error('sync request timed out'));},25000);
  session.pending={requestId,resolve,reject,timer};
  try{window.SaeedSyncHost.request(session.id,requestId,JSON.stringify(body));}catch(e){clearTimeout(timer);session.pending=null;reject(e);}
 });
}
window.saeedSyncReply=reply=>{
 const s=active,p=s?.pending;if(!s||!p||s.id!==reply.sessionId||p.requestId!==reply.requestId)return;
 clearTimeout(p.timer);s.pending=null;if(reply.ok===true)p.resolve(reply.result);else p.reject(Error('native sync request refused'));
};
window.saeedSyncCancelled=reply=>{
 const s=active;if(!s||s.id!==reply.sessionId)return;s.cancelled=true;if(s.pending){clearTimeout(s.pending.timer);s.pending.reject(Error('cancelled'));s.pending=null;}
};
window.saeedSyncStart=async({sessionId,serverId})=>{
 if(active){window.SaeedSyncHost.finish(sessionId,JSON.stringify({ok:false}));return;}
 const s={id:sessionId,cancelled:false,pending:null};active=s;let db=null,temporary=false,report={ok:false};
 try{
  const r=await fetch('/sync-queries.json',{cache:'no-store'});if(!r.ok||s.cancelled)throw Error('manifest unavailable');
  db=syncAdapter(await r.json(),(a,b)=>window.SaeedSyncSql.call(a,b));
  if(s.cancelled||localId(db)===serverId)throw Error('invalid peer');
  try{assertTrusted(db,serverId);}catch{trustPeer(db,serverId);temporary=true;}
  // The native HTTPS relay owns credentials. The shared exchange logic performs
  // bounded event replay; no network wait occurs within a SQLite transaction.
  const result=await exchange(db,serverId,body=>request(s,body));
  if(s.cancelled)throw Error('cancelled');report={ok:true,sent:result.sent,received:result.received,stalled:result.stalled};
 }catch{/* Generic status, no credentials or remote payloads logged. */}
 finally{
  if(db){if(temporary)try{revokePeer(db,serverId);}catch{report={ok:false};}db.close();}
  if(s.pending){clearTimeout(s.pending.timer);s.pending.reject(Error('session ended'));s.pending=null;}
  if(active===s)active=null;try{changed();}catch{}
  if(!s.cancelled)window.SaeedSyncHost.finish(sessionId,JSON.stringify(report));
 }
};
