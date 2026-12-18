// Port the shared, tested replay engine; only literal SQL is permitted at the
// native boundary. A new dynamic SQL expression fails the asset build.
import ts from 'typescript';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
const out=process.argv[2],queries=new Map(),names=['sync-events','sync-domain-events','sync-library-events'];
let schema;
for(const name of names){
 const source=readFileSync(new URL('../windows/runtime/'+name+'.mjs',import.meta.url),'utf8');
 const file=ts.createSourceFile(name,source,ts.ScriptTarget.ESNext,true);
 function visit(n){
  if(ts.isCallExpression(n)&&ts.isIdentifier(n.expression)&&['get','run','all'].includes(n.expression.text)&&n.arguments[0]?.getText(file)==='db'){
   const arg=n.arguments[1];if(!ts.isStringLiteral(arg)&&!ts.isNoSubstitutionTemplateLiteral(arg))throw Error('nonliteral sync SQL: '+arg.getText(file));
   const sql=arg.text,mode=n.expression.text==='run'?'write':'read',argc=sql.split('?').length-1;
   if(sql.includes(';')||!(mode==='read'?/^(SELECT|WITH RECURSIVE|WITH peer AS) /.test(sql):/^(INSERT|UPDATE|DELETE) /.test(sql)))throw Error('invalid sync SQL: '+sql);
   if(queries.has(sql)&&queries.get(sql).mode!==mode)throw Error('ambiguous sync SQL');queries.set(sql,{sql,mode,argc});
  }
  ts.forEachChild(n,visit);
 }
 visit(file);
 let portable=source.replace("import { randomUUID } from 'node:crypto';","const randomUUID=()=>crypto.randomUUID();").replaceAll('../../../dist/db/','../core/').replaceAll('./calendar.mjs','./calendar-shared.js');
 for(const other of names)portable=portable.replaceAll('./'+other+'.mjs','./'+other+'-shared.js');
 if(name==='sync-events'){
  const match=portable.match(/export function initSync\(db\)\{db\.exec\(`([^\x60]+)`\);\}/);
  if(!match)throw Error('sync schema changed; review native initialization');
  schema=match[1].split(';').map(s=>s.trim()).filter(Boolean);
  if(schema.length!==2||schema.some(s=>!/^CREATE TABLE IF NOT EXISTS sync_(inbox|trust)_v1\(/.test(s)))throw Error('invalid sync schema');
  portable=portable.replace(match[0],'export function initSync(db){/* native startup creates shared sync tables */}');
 }
 writeFileSync(join(out,'ui',name+'-shared.js'),portable);
}
const transport=readFileSync(new URL('../windows/runtime/sync-transport.mjs',import.meta.url),'utf8');
const start=transport.indexOf('export async function exchange('),end=transport.indexOf('// Download only',start);if(start<0||end<0)throw Error('exchange source changed');
writeFileSync(join(out,'ui','sync-exchange-shared.js'),"import {assertTrusted,inventory,exportEvents,receiveEvents} from './sync-events-shared.js';\nconst integer=(x,min,max)=>{if(!Number.isSafeInteger(x)||x<min||x>max)throw Error('invalid integer');return x;};\n"+transport.slice(start,end));
writeFileSync(join(out,'sync-schema.json'),JSON.stringify(schema));
writeFileSync(join(out,'sync-queries.json'),JSON.stringify([...queries.values()].map((q,i)=>({...q,id:'s'+i})),null,2));
