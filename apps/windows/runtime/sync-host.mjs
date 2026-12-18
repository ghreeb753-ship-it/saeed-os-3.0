// Native WPF session. Credentials enter through redirected stdin, never argv/logs.
import {createInterface} from 'node:readline';
import {dirname,join,resolve} from 'node:path';
import {once} from 'node:events';
import {openDatabase} from './today.mjs';
import {NodeBlobStorage} from './blob-storage.mjs';
import {localId,trustPeer} from './sync-events.mjs';
import {makeSyncServer} from './sync-transport.mjs';
import {privateSyncHost,pairingDescriptor} from './sync-pairing.mjs';
let db=null,server=null;
const input=createInterface({input:process.stdin,crlfDelay:Infinity});
const close=()=>{if(server){server.closeAllConnections();server.close();}else input.close();};
try{
 const iterator=input[Symbol.asyncIterator](),first=await iterator.next();if(first.done||first.value.length>64000)throw Error('invalid configuration');
 const c=JSON.parse(first.value);db=openDatabase(resolve(process.argv[2]));const host=privateSyncHost(c.host),id=localId(db);
 pairingDescriptor({host,port:c.port,serverId:id,clientId:c.peerId,certificate:c.cert,secret:c.secret});
 trustPeer(db,c.peerId);server=makeSyncServer({db,storage:new NodeBlobStorage(join(dirname(resolve(process.argv[2])),'vault')),key:c.key,cert:c.cert,peerId:c.peerId,secret:c.secret});
 server.listen(c.port,host);await once(server,'listening');console.log(JSON.stringify({ready:true,deviceId:id,port:server.address().port}));
 const closed=once(server,'close');input.on('close',close);process.once('SIGINT',close);process.once('SIGTERM',close);
 // Parent closes the private pipe at the end of the authorized session.
 await closed;
}catch{console.error('Local sync session failed');process.exitCode=1;}finally{input.close();if(server?.listening){server.closeAllConnections();server.close();}db?.close();}
