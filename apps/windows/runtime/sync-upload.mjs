// Authenticated content-addressed uploads: metadata must already exist, no caller paths.
import {createHash} from 'node:crypto';
import {open,lstat,mkdir,realpath,unlink,readdir} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileSource} from './blob-storage.mjs';
export const CHUNK=256*1024,MAX_OBJECT=256*1024*1024;
const MAX_STAGING=512*1024*1024;
const digest=b=>createHash('sha256').update(b).digest('hex');
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const check=(x,m)=>{if(!x)throw Error(m);};
export function createUploadReceiver(db,storage){
 const active=new Set();let sessionBytes=0;
 const meta=h=>{check(typeof h==='string'&&/^[a-f0-9]{64}$/.test(h),'invalid hash');return db.prepare('SELECT hash,size_bytes AS sizeBytes FROM blobs WHERE hash=?').get(h);};
 async function stage(b){
  await storage.init();const dir=join(storage.pending,'sync-upload-v1');await mkdir(dir,{recursive:true,mode:0o700});check(same(await realpath(dir),resolve(dir)),'unsafe upload directory');
  const path=join(dir,b.hash);let offset=0;try{const s=await lstat(path);check(s.isFile()&&!s.isSymbolicLink()&&s.size<=b.sizeBytes,'unsafe upload partial');offset=s.size;}catch(e){if(e.code!=='ENOENT')throw e;}
  return {dir,path,offset};
 }
 async function status(h){const b=meta(h);if(!b)return {known:false};const state=await storage.inspect(b);if(state==='available')return {known:true,available:true,size:b.sizeBytes,offset:b.sizeBytes};if(state==='corrupt')return {known:true,available:false,corrupt:true,size:b.sizeBytes,offset:0};if(b.sizeBytes>MAX_OBJECT)return {known:true,available:false,tooLarge:true,size:b.sizeBytes,offset:0};const s=await stage(b);return {known:true,available:false,size:b.sizeBytes,offset:s.offset};}
 async function accept(x){
  const b=meta(x.hash);check(b&&b.sizeBytes<=MAX_OBJECT&&x.size===b.sizeBytes,'unknown or oversized blob');
  check(!active.has(b.hash)&&active.size===0,'another upload active');active.add(b.hash);
  try{
   if(await storage.inspect(b)==='available')return {complete:true,offset:b.sizeBytes};
   check(await storage.inspect(b)!=='corrupt','corrupt object requires repair');
   const raw=Buffer.from(typeof x.bytes==='string'?x.bytes:'','base64');
   check(typeof x.bytes==='string'&&raw.toString('base64')===x.bytes&&typeof x.chunkHash==='string'&&digest(raw)===x.chunkHash,'bad upload checksum');
   const s=await stage(b);check(Number.isSafeInteger(x.offset)&&x.offset===s.offset&&raw.length===Math.min(CHUNK,b.sizeBytes-s.offset),'wrong upload offset/length');
   let total=0;for(const name of await readdir(s.dir)){check(/^[a-f0-9]{64}$/.test(name),'unexpected upload staging entry');const st=await lstat(join(s.dir,name));check(st.isFile()&&!st.isSymbolicLink(),'unsafe upload staging');total+=st.size;}
   check(total+raw.length<=MAX_STAGING&&sessionBytes+raw.length<=MAX_STAGING,'upload quota exceeded');sessionBytes+=raw.length;
   const f=await open(s.path,constants.O_CREAT|constants.O_WRONLY|constants.O_APPEND|(constants.O_NOFOLLOW??0),0o600);
   try{check((await f.stat()).isFile()&&(await f.stat()).size===s.offset,'partial changed');for(let i=0;i<raw.length;){const r=await f.write(raw,i,raw.length-i,null);check(r.bytesWritten>0,'short write');i+=r.bytesWritten;}await f.sync();}finally{await f.close();}
   const offset=s.offset+raw.length;if(offset<b.sizeBytes)return {complete:false,offset};
   try{await storage.put(fileSource(s.path),{maxBytes:b.sizeBytes,expectedHash:b.hash,expectedSize:b.sizeBytes});}catch(e){await unlink(s.path);throw e;}
   await unlink(s.path);db.prepare("INSERT INTO local_blobs VALUES(?,'available',?) ON CONFLICT(hash) DO UPDATE SET state='available',verified_at=excluded.verified_at").run(b.hash,new Date().toISOString());
   return {complete:true,offset};
  }finally{active.delete(b.hash);}
 }
 return {status,accept};
}
export async function sendBlob(storage,call,b){
 if(await storage.inspect(b)!=='available')throw Error('local bytes unavailable');
 const status=await call({action:'blob-status',hash:b.hash});check(status.known&&!status.corrupt&&!status.tooLarge&&status.size===b.sizeBytes&&Number.isSafeInteger(status.offset)&&status.offset>=0&&status.offset<=b.sizeBytes,'remote metadata missing or invalid');if(status.available)return {complete:true,offset:b.sizeBytes};
 const f=await open(storage.objectPath(b.hash),constants.O_RDONLY|(constants.O_NOFOLLOW??0));let offset=status.offset;
 try{do{const raw=Buffer.alloc(Math.min(CHUNK,b.sizeBytes-offset));const r=await f.read(raw,0,raw.length,offset);check(r.bytesRead===raw.length,'short source read');const ack=await call({action:'blob-put',hash:b.hash,size:b.sizeBytes,offset,bytes:raw.toString('base64'),chunkHash:digest(raw)});check(ack.offset===offset+raw.length&&ack.complete===(ack.offset===b.sizeBytes),'bad upload acknowledgement');offset=ack.offset;}while(offset<b.sizeBytes);}finally{await f.close();}
 return {complete:true,offset};
}
