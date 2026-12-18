// Sync uses the same fixed-ID native bridge as study, but individual events
// require real rollback while the inbox remains durable outside that transaction.
export function syncAdapter(manifest,send){
 const map=new Map(manifest.map(q=>[q.sql,q]));let token=null;
 const ask=(action,payload)=>{const r=JSON.parse(send(action,JSON.stringify(payload)));if(r.ok!==true)throw Error('native sync SQL refused');return r;};
 function begin(){if(token!==null)throw Error('nested sync transaction');const t=ask('begin',{}).token;if(typeof t!=='string')throw Error('missing token');token=t;}
 function end(action){if(token===null)throw Error('no sync transaction');const t=token;token=null;ask(action,{token:t});}
 function rollback(){if(token!==null)try{end('rollback');}catch{/* Native bridge already aborted failed statement. */}}
 function execute(sql,mode,args){
  const q=map.get(sql);if(!q||q.mode!==mode||q.argc!==args.length||args.some(x=>x!==null&&!(typeof x==='string'&&x.length<=2_000_000)&&!(typeof x==='number'&&Number.isFinite(x)&&Math.abs(x)<=Number.MAX_SAFE_INTEGER)))throw Error('unregistered sync SQL or invalid arguments');
  const standalone=token===null;if(standalone)begin();
  try{const r=ask(mode,{token,id:q.id,args});if(standalone)end('commit');return r;}
  catch(e){if(standalone)rollback();throw e;}
 }
 return {exec(sql){if(sql==='BEGIN IMMEDIATE')begin();else if(sql==='COMMIT')end('commit');else if(sql==='ROLLBACK')rollback();else throw Error('sync transaction control refused');},prepare(sql){return {get(...a){return execute(sql,'read',a).rows[0];},all(...a){return execute(sql,'read',a).rows;},run(...a){return {changes:execute(sql,'write',a).changes};}};},close(){rollback();}};
}
