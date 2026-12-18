import {preparePackage,applyPackage} from './package-service.js';
let pending=null;
// The pending destination is captured before opening SAF. Context changes abort without writes.
export function pickPackage({context,engine,active,done,fail,confirmUpdates=false}){
 if(pending)throw Error('package picker busy');const token=crypto.randomUUID();pending={token,context,engine,active,done,fail,confirmUpdates};try{if(!window.SaeedStudyHost?.choosePackage)throw Error('native picker missing');window.SaeedStudyHost.choosePackage(token);}catch(e){pending=null;throw e;}}
export async function selectedPackage(reply){const p=pending;if(!p||reply?.context!==p.token)return;pending=null;if(reply.cancelled){p.done(null);return;}try{if(!reply.ok||!p.active())throw Error('package cancelled or destination changed');const prepared=await preparePackage(reply.manifest,p.context);const engine=await p.engine();if(!p.active())throw Error('destination changed');const result=engine.run(db=>applyPackage(db,prepared,p.confirmUpdates));p.done(result);}catch(e){p.fail(e);}}
