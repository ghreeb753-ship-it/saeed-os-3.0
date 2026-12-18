// Native exam replay uses identical metadata, grading and deadline logic as local commands.
import {entityId} from '../../../dist/db/contracts/src/index.js';
import {examMetadata,gradeExam} from '../../../dist/db/protocols/src/index.js';
import {syncGetExam,syncAttempt,syncExamResult,syncExamDeadline,syncSaveExamResult} from './personal.mjs';
export const examOperations=new Set(['exam.import','exam.start','exam.answer','exam.finish','exam.abandon','exam.grade']);
const req=(v,m)=>{if(!v)throw Error(m);};
const fields=(p,k)=>req(p&&Object.getPrototypeOf(p)===Object.prototype&&Object.keys(p).length===k.length&&k.every(x=>Object.hasOwn(p,x)),'invalid exam payload');
const get=(d,s,...p)=>d.prepare(s).get(...p);
const run=(d,s,...p)=>d.prepare(s).run(...p);
const dep=(e,r)=>req(r&&e.dependencies.includes(r.last_event_id),'concurrent/stale exam entity');
function add(d,e,id,kind,title,parent=null,data={}){run(d,'INSERT INTO entities(id,kind,parent_id,title,data_json,version,created_at,updated_at,last_event_id) VALUES(?,?,?,?,?,1,?,?,?)',entityId(id),kind,parent,title,JSON.stringify(data),e.recordedAt,e.recordedAt,e.eventId);}
function touch(d,e,id){run(d,'UPDATE entities SET version=version+1,updated_at=?,last_event_id=? WHERE id=?',e.recordedAt,e.eventId,id);}
function owner(d,id){const r=get(d,'SELECT * FROM entities WHERE id=?',entityId(id));req(r&&r.kind==='exam'&&!r.deleted_at&&!r.archived_at&&r.parent_id===null,'invalid/archived exam');return r;}
const equal=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((x,i)=>x===b[i]);
export function applyExamEvent(d,e){const p=e.payload,id=e.entityId;
 switch(e.operation){
 case 'exam.import':{
  fields(p,['exam']);const exam=examMetadata(p.exam);req(exam.contentId===id,'exam identity mismatch');const old=get(d,'SELECT * FROM entities WHERE id=?',id);
  if(old){dep(e,owner(d,id));req(exam.revision===syncGetExam(d,id).revision+1,'concurrent/nonconsecutive exam revision');run(d,'UPDATE entities SET title=? WHERE id=?',exam.title,id);touch(d,e,id);}
  else{req(exam.revision===1,'initial revision must be one');add(d,e,id,'exam',exam.title);run(d,'INSERT INTO exams(id) VALUES(?)',id);}
  run(d,'INSERT INTO exam_revisions(exam_id,revision,mode,config_json) VALUES(?,?,?,?)',id,exam.revision,'native',JSON.stringify(exam));for(const q of exam.questions)run(d,'INSERT INTO exam_questions VALUES(?,?,?,?,?)',id,exam.revision,q.id,JSON.stringify(q),q.points);break;
 }
 case 'exam.start':{
  fields(p,['examId','revision','ids','mode','retryId']);const o=owner(d,p.examId);dep(e,o);
  req(['practice','timed'].includes(p.mode),'invalid exam mode');let exam=syncGetExam(d,o.id),ids=exam.questions.map(q=>q.id);
  if(p.retryId!==null){const prev=syncAttempt(d,entityId(p.retryId));dep(e,prev.x);req(prev.a.exam_id===o.id&&prev.a.state==='finished','invalid retry');const score=syncExamResult(d,prev);req(score.final,'grading pending');exam=prev.exam;ids=score.results.filter(q=>q.earned<q.possible).map(q=>q.id);}
  req(ids.length&&equal(p.ids,ids)&&p.revision===exam.revision&&(p.mode!=='timed'||exam.durationSeconds),'invalid exam attempt selection');
  add(d,e,id,'exam-attempt',o.title,o.id,{ids,mode:p.mode});run(d,'INSERT INTO exam_attempts(id,exam_id,revision,started_at,state) VALUES(?,?,?,?,?)',id,o.id,exam.revision,e.recordedAt,'in-progress');break;
 }
 case 'exam.answer':case 'exam.finish':case 'exam.abandon':case 'exam.grade':{
  const b=syncAttempt(d,id);dep(e,b.x);req(e.recordedAt>=b.a.started_at,'invalid exam timestamp');
  if(e.operation==='exam.answer'){fields(p,['questionId','answer']);const limit=syncExamDeadline(b);req(b.a.state==='in-progress'&&(!limit||e.recordedAt<limit),'attempt closed or expired');const q=b.exam.questions.find(q=>q.id===p.questionId);req(q&&Array.isArray(p.answer),'unknown question/answer');gradeExam(b.exam,{[q.id]:p.answer});run(d,'INSERT INTO exam_answers VALUES(?,?,?,?,?,?) ON CONFLICT(attempt_id,question_id) DO UPDATE SET answer_json=excluded.answer_json,event_id=excluded.event_id',id,b.a.exam_id,b.a.revision,q.id,JSON.stringify(p.answer),e.eventId);}
  else if(e.operation==='exam.grade'){fields(p,['questionId','score']);const q=b.exam.questions.find(q=>q.id===p.questionId);req(b.a.state==='finished'&&q?.grading==='manual'&&typeof p.score==='number'&&Number.isFinite(p.score)&&p.score>=0&&p.score<=q.points,'invalid manual grade');run(d,'INSERT INTO exam_manual_scores VALUES(?,?,?,?,?,?) ON CONFLICT(attempt_id,question_id) DO UPDATE SET score=excluded.score,event_id=excluded.event_id',id,b.a.exam_id,b.a.revision,q.id,p.score,e.eventId);syncSaveExamResult(d,b,syncExamResult(d,b));}
  else{fields(p,[]);req(b.a.state==='in-progress','attempt closed');const complete=e.operation==='exam.finish',res=complete?syncExamResult(d,b):null;run(d,'UPDATE exam_attempts SET state=?,finished_at=? WHERE id=?',complete?'finished':'abandoned',e.recordedAt,id);if(res)syncSaveExamResult(d,b,res);}
  touch(d,e,id);break;
 }
 default:throw Error('unsupported exam operation');
 }}
