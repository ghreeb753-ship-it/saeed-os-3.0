// Trusted mobile data layer. Not a network listener or public WebView bridge.
// The host initializes sync schema and supplies the existing fixed-ID transaction adapter.
import {assertTrusted,localId,trustPeer,revokePeer,inventory,exportEvents,receiveWithTransactions,pendingEvents} from './sync-events.js';
export function mobileSync(adapter){
 const transaction=fn=>adapter.run(db=>fn({...db,syncSchemaReady:true}));
 const status=()=>transaction(db=>({deviceId:localId(db),clocks:inventory(db),pending:pendingEvents(db)}));
 const outbound=(peerId,clocks,limit=20)=>transaction(db=>{assertTrusted(db,peerId);return exportEvents(db,clocks,limit,{localOnly:true});});
 const inbound=(peerId,envelope)=>receiveWithTransactions(transaction,peerId,envelope);
 const exchange=async(peerId,call,{maxRounds=20}={})=>{
  if(typeof call!=='function'||!Number.isSafeInteger(maxRounds)||maxRounds<1||maxRounds>100)throw Error('invalid exchange settings');
  // No SQLite transaction survives an await; network transport remains host-owned.
  transaction(db=>assertTrusted(db,peerId));let received=0,sent=0;const statuses=[];
  for(let i=0;i<maxRounds;i++){
   const before=JSON.stringify(status().clocks),remote=await call({action:'inventory'}),packet=outbound(peerId,remote.clocks);
   let pushed=null;if(packet.body.events.length){
    pushed=await call({action:'push',envelope:packet});
    if(!Array.isArray(pushed?.results)||pushed.results.length!==packet.body.events.length||pushed.results.some((r,j)=>r.eventId!==packet.body.events[j].eventId||!['applied','duplicate','pending','conflict','unsupported'].includes(r.state)))throw Error('invalid sync acknowledgement');
    sent+=pushed.results.filter(r=>r.state==='applied').length;statuses.push(...pushed.results);
   }
   const incoming=await call({action:'pull',clocks:status().clocks,limit:20}),applied=inbound(peerId,incoming);
   received+=applied.results.filter(r=>r.state==='applied').length;statuses.push(...applied.results);
   const localMoved=before!==JSON.stringify(status().clocks),remoteMoved=pushed&&JSON.stringify(remote.clocks)!==JSON.stringify(pushed.clocks);
   if(!localMoved&&!remoteMoved)return {received,sent,statuses,stalled:packet.body.events.length>0||incoming.body.events.length>0};
  }
  return {received,sent,statuses,stalled:true};
 };
 return Object.freeze({
  status,
  // Called only after explicit native pairing confirmation; no HTML lesson receives this service.
  trust:peerId=>transaction(db=>trustPeer(db,peerId)),
  revoke:peerId=>transaction(db=>revokePeer(db,peerId)),
  outbound,inbound,exchange
 });
}
