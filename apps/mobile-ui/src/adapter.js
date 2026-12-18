// Read-only adapter; SQL text never crosses the native boundary.
export function readAdapter(list,send){
 if(!Array.isArray(list))throw Error('missing query manifest');const map=new Map(list.map(q=>[q.sql,q]));
 return {exec(){throw Error('read only');},prepare(sql){const q=map.get(sql);if(!q)throw Error('query not allowed');const read=args=>{if(args.length!==q.argc||args.some(x=>typeof x!=='string'||x.length>128))throw Error('invalid parameters');const response=JSON.parse(send(q.id,JSON.stringify(args)));if(response.ok!==true||!Array.isArray(response.rows))throw Error('native read failed');return response.rows;};return {all(...args){return read(args);},get(...args){return read(args)[0];},run(){throw Error('read only');}};}};
}
