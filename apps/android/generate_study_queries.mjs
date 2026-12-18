// Execute the actual shared mobile service against real SQLite to enumerate fixed read/write SQL IDs.
import {exerciseIntegration} from './exercise_integration.mjs';
import {exerciseDomains} from './exercise_domains.mjs';
import {openDatabase} from '../windows/runtime/today.mjs';
import {writeFileSync,readFileSync} from 'node:fs';
import {SYNC_SCHEMA} from '../windows/runtime/sync-events.mjs';import {join} from 'node:path';import {pathToFileURL} from 'node:url';import {randomUUID,createHash} from 'node:crypto';
const out=process.argv[2],m=await import(pathToFileURL(join(out,'ui/study-service.js'))),d=openDatabase(':memory:'),queries=new Map();
const capture={exec(sql){if(!['BEGIN IMMEDIATE','COMMIT','ROLLBACK'].includes(sql))throw Error('unexpected transaction');},prepare(sql){const s=d.prepare(sql);function call(mode,args,fn){const q={sql,mode,argc:args.length};if(queries.has(sql)&&JSON.stringify(queries.get(sql))!==JSON.stringify(q))throw Error('ambiguous SQL');queries.set(sql,q);return fn(...args);}return {all(...a){return call('read',a,s.all.bind(s));},get(...a){return call('read',a,s.get.bind(s));},run(...a){return call('write',a,s.run.bind(s));}};}};
function batch(fn){d.exec('BEGIN IMMEDIATE');try{const r=fn(capture);d.exec('COMMIT');return r;}catch(e){d.exec('ROLLBACK');throw e;}}
const cmd=(action,parentId,extra={})=>batch(db=>m.studyCommand(db,{action,parentId,...extra}));const pick=x=>({id:x.id,version:x.version});
let a=cmd('add',null,{kind:'folder',title:'A'}).items[0],b=cmd('add',null,{kind:'folder',title:'B'}).items.find(x=>x.title==='B');let p=cmd('add',a.id,{kind:'point',title:'P'}).items[0];p=cmd('point',a.id,{items:[pick(p)],checked:true}).items[0];p=cmd('rename',a.id,{items:[pick(p)],title:'P2'}).items[0];cmd('delete',a.id,{items:[pick(p)]});let trash=cmd('trash',null);cmd('restore',null,{items:[pick(trash[0])]});p=cmd('read',a.id).items[0];cmd('move',b.id,{source:a.id,items:[pick(p)]});
const text='<script type="application/json" id="saeed-metadata">'+JSON.stringify({format:'saeed.html',version:1,contentId:randomUUID(),revision:1,title:'Lesson',pages:['1','2']})+'</script>';const desc={hash:createHash('sha256').update(text).digest('hex'),sizeBytes:Buffer.byteLength(text),filename:'lesson.html',mediaType:'text/html',text};batch(db=>m.importVerified(db,a.id,desc));batch(db=>m.importVerified(db,a.id,desc));batch(db=>m.importVerified(db,a.id,{hash:'a'.repeat(64),sizeBytes:5,filename:'file.pdf',mediaType:'application/pdf'}));const l=cmd('read',a.id).items.find(x=>x.kind==='html');const info=batch(db=>m.readerInfo(db,l.id));batch(db=>m.saveReaderEvent(db,info.session,{v:1,kind:'page.open',pageId:'1'}));batch(db=>m.saveReaderEvent(db,info.session,{v:1,kind:'page.complete',pageId:'2'}));cmd('copy',b.id,{source:null,items:[pick(a)]});cmd('reorder',b.id,{items:cmd('read',b.id).items.reverse().map(pick)});cmd('add',null,{kind:'subject',title:'Subject'});cmd('read',null);await exerciseDomains(out,batch);await exerciseIntegration(out,batch);
for(const sql of SYNC_SCHEMA)d.exec(sql);
for(const q of JSON.parse(readFileSync(join(out,'sync-queries.json'),'utf8'))){
 if(queries.has(q.sql)&&JSON.stringify(queries.get(q.sql))!==JSON.stringify(q))throw Error('ambiguous sync query');
 // SQLite compiles each fixed statement against the actual schema; no dynamic runtime registration.
 d.prepare(q.sql);queries.set(q.sql,q);
}
writeFileSync(join(out,'sync-schema.json'),JSON.stringify(SYNC_SCHEMA));d.close();
const result=[...queries.values()].map((q,i)=>({...q,id:`s${i}`}));for(const q of result){if(q.sql.includes(';')||q.argc!==q.sql.split('?').length-1||!(/^(SELECT|WITH RECURSIVE) /i.test(q.sql)&&q.mode==='read'||/^(INSERT|UPDATE|DELETE) /i.test(q.sql)&&q.mode==='write'))throw Error('invalid fixed query '+q.sql);}
writeFileSync(join(out,'study-queries.json'),JSON.stringify(result,null,2));

