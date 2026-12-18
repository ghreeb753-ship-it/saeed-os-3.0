// Trusted mobile data layer. Not a network listener or public WebView bridge.
// The host initializes sync schema and supplies the existing fixed-ID transaction adapter.
import {assertTrusted,localId,trustPeer,revokePeer,inventory,exportEvents,receiveWithTransactions,pendingEvents} from './sync-events.js';
export function mobileSync(adapter){
 const transaction=fn=>adapter.run(db=>fn({...db,syncSchemaReady:true}));
 return Object.freeze({
  status:()=>transaction(db=>({deviceId:localId(db),clocks:inventory(db),pending:pendingEvents(db)})),
  // Called only after explicit native pairing confirmation; no HTML lesson receives this service.
  trust:peerId=>transaction(db=>trustPeer(db,peerId)),
  revoke:peerId=>transaction(db=>revokePeer(db,peerId)),
  outbound:(peerId,clocks,limit=20)=>transaction(db=>{assertTrusted(db,peerId);return exportEvents(db,clocks,limit,{localOnly:true});}),
  inbound:(peerId,envelope)=>receiveWithTransactions(transaction,peerId,envelope)
 });
}
