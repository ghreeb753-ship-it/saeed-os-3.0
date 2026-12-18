// Explicit out-of-band pairing descriptor; never log or commit a real offer.
// A descriptor is a bearer credential, not an authenticated discovery handshake.
import {X509Certificate,createHash} from 'node:crypto';
import {entityId} from '../../../dist/db/contracts/src/index.js';
export function privateSyncHost(value){
 if(typeof value!=='string'||! /^(?:0|[1-9][0-9]{0,2})(?:\.(?:0|[1-9][0-9]{0,2})){3}$/.test(value))throw Error('private IPv4 literal required');
 const [a,b,c,d]=value.split('.').map(Number);if([a,b,c,d].some(x=>x>255)||!(a===10||a===172&&b>=16&&b<=31||a===192&&b===168||value==='127.0.0.1'))throw Error('private IPv4 literal required');
 return value;
}
export function pairingDescriptor({host,port,serverId,clientId,certificate,secret}){
 host=privateSyncHost(host);if(!Number.isInteger(port)||port<1||port>65535)throw Error('invalid port');
 serverId=entityId(serverId);clientId=entityId(clientId);if(serverId===clientId)throw Error('cannot pair self');
 if(typeof secret!=='string'||! /^[a-f0-9]{64}$/.test(secret))throw Error('invalid pairing secret');
 const cert=new X509Certificate(certificate),raw=cert.raw;if(raw.length>16384||Date.now()<Date.parse(cert.validFrom)||Date.now()>Date.parse(cert.validTo))throw Error('invalid pairing certificate');
 return {format:'saeed.pairing',version:1,host,port,serverId,clientId,certificateDer:raw.toString('base64'),certificatePin:createHash('sha256').update(raw).digest('hex'),secret};
}
