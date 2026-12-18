// Build-time only: exercise every branch in the root Today projection to enumerate read SQL.
import {readToday} from '../windows/runtime/today.mjs';
import {writeFileSync} from 'node:fs';
const queries=new Map();
const id='12345678-1234-4234-8234-123456789abc';
const db={prepare(sql){return {all(...args){queries.set(sql,args.length);return sql.startsWith('WITH RECURSIVE s(')?[{id,kind:'html',data_json:'{"tracked":true}'},{id,kind:'point',data_json:'{"independentPoint":true}'}]:[];},get(...args){queries.set(sql,args.length);if(sql.includes('SELECT document_id FROM document_links'))return {document_id:id};if(sql.includes('SELECT checked FROM point_state'))return {checked:1};if(sql.includes('COUNT(*) AS total'))return {total:2,done:1};return undefined;}};}};
const p=readToday(db,'2026-01-01T00:00:00.000Z');if(p.progress.percent!==2/3*100 && Math.abs(p.progress.percent-200/3)>1e-9)throw Error('branch probe failed');
const result=[...queries].map(([sql,argc],i)=>({id:`q${i}`,sql,argc}));
if(result.some(x=>!/^\s*(SELECT|WITH RECURSIVE)\s/i.test(x.sql)||x.sql.includes(';')||x.argc>1))throw Error('unexpected query');
writeFileSync(process.argv[2],JSON.stringify(result,null,2));
