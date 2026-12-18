import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {randomUUID} from 'node:crypto';
import {migrate,initializeDevice} from '../../../dist/db/database/src/index.js';
import {todayProjection} from '../../../dist/db/core/src/index.js';
export function openDatabase(path){
 if(path!==':memory:')mkdirSync(dirname(path),{recursive:true});
 const db=new DatabaseSync(path);
 try{
 migrate(db,['001-foundation.sql','002-domains.sql','003-personal.sql'].map((n,i)=>({version:i+1,sql:readFileSync(new URL(`../../../packages/database/migrations/${n}`,import.meta.url),'utf8')})));
 const existing=db.prepare('SELECT device_id FROM local_identity').get();
 initializeDevice(db,existing?.device_id??randomUUID(),'Windows',new Date().toISOString());
 return db;
 }catch(e){db.close();throw e;}
}
export function readToday(db,at=new Date().toISOString()){
 const base=todayProjection(db,at);
 const list=(sql,...args)=>db.prepare(sql).all(...args);
 const live=`e.deleted_at IS NULL`;
 const lastReading=db.prepare(`WITH RECURSIVE live_tree(id) AS (SELECT id FROM entities WHERE parent_id IS NULL AND deleted_at IS NULL UNION ALL SELECT e.id FROM entities e JOIN live_tree t ON e.parent_id=t.id WHERE e.deleted_at IS NULL) SELECT l.entity_id AS id,e.title,p.page_id FROM reading_positions p JOIN progress_heads h USING(document_id,epoch_id) JOIN document_heads d USING(document_id) JOIN revision_pages rp ON rp.document_id=d.document_id AND rp.revision=d.revision AND rp.page_id=p.page_id JOIN change_events ce ON ce.event_id=p.event_id JOIN document_links l ON l.document_id=p.document_id JOIN entities e ON e.id=l.entity_id JOIN live_tree lt ON lt.id=e.id WHERE json_extract(e.data_json,'$.tracked')=1 ORDER BY ce.logical_clock DESC,ce.device_id DESC,ce.sequence DESC,l.entity_id LIMIT 1`).get()??null;
 return { ...base,at,lastReading,
 projects:list(`SELECT p.id,e.title FROM projects p JOIN entities e ON p.id=e.id WHERE ${live} AND e.archived_at IS NULL AND p.status<>'archived' ORDER BY e.updated_at DESC LIMIT 20`),
 tasks:list(`SELECT t.id,e.title,t.due_at,t.state FROM tasks t JOIN entities e ON e.id=t.id WHERE ${live} AND t.state IN ('todo','doing') AND NOT EXISTS(SELECT 1 FROM projects p WHERE p.id=t.project_id AND p.status='archived') ORDER BY t.due_at IS NULL,t.due_at LIMIT 20`),
 habits:list(`SELECT h.id,e.title,h.metric,h.target FROM habits h JOIN entities e ON e.id=h.id WHERE ${live} AND e.archived_at IS NULL ORDER BY e.title LIMIT 20`),
 goals:list(`SELECT g.id,e.title,g.due_at,g.target,g.unit,(SELECT coalesce(sum(value),0) FROM goal_contributions c WHERE c.goal_id=g.id) value FROM goals g JOIN entities e ON e.id=g.id WHERE ${live} AND e.archived_at IS NULL ORDER BY e.title LIMIT 20`),
 exams:list(`SELECT x.id,e.title FROM exams x JOIN entities e ON e.id=x.id WHERE ${live} AND e.archived_at IS NULL ORDER BY e.updated_at DESC LIMIT 20`),
 reminders:list(`SELECT r.id,e.title,r.due_at FROM reminders r JOIN entities e ON e.id=r.id WHERE ${live} AND r.state='pending' ORDER BY r.due_at LIMIT 20`),
 changes:list(`SELECT s.id,e.title,s.starts_at,s.status FROM lecture_sessions s JOIN entities e ON e.id=s.id WHERE ${live} AND s.status IN ('postponed','cancelled') ORDER BY e.updated_at DESC LIMIT 20`),
 };
}
