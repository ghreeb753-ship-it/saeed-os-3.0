// Windows candidate, derived from tested Linux adapter. Directory durability on Windows is pending native validation.
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, lstat, open, link, unlink, realpath } from 'node:fs/promises';
import { resolve, join, dirname } from 'node:path';
const flags=constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0);
const win=process.platform==='win32';
const same=(a,b)=>win?a.toLowerCase()===b.toLowerCase():a===b;
const isMissing=e=>e?.code==='ENOENT';
function validHash(hash){if(typeof hash!=='string'||! /^[0-9a-f]{64}$/.test(hash))throw Error('invalid hash');return hash;}
async function safeDir(path){await mkdir(path,{recursive:true,mode:0o700});const st=await lstat(path);if(!st.isDirectory()||st.isSymbolicLink()||!same(await realpath(path),path))throw Error('unsafe storage directory');}
async function fsyncDir(path){if(win)return;const f=await open(path,constants.O_RDONLY|constants.O_DIRECTORY);try{await f.sync();}finally{await f.close();}}
export async function* fileSource(path){const st=await lstat(path);if(!st.isFile()||st.isSymbolicLink()||!same(await realpath(path),resolve(path)))throw Error('unsafe source file');const f=await open(path,flags);try{if(!(await f.stat()).isFile())throw Error('not a regular source file');for await(const c of f.createReadStream({autoClose:false,highWaterMark:64*1024}))yield c;}finally{await f.close();}}
async function writeAll(f,chunk){for(let i=0;i<chunk.length;){const {bytesWritten}=await f.write(chunk,i,chunk.length-i,null);if(!bytesWritten)throw Error('short write');i+=bytesWritten;}}
async function digest(source,limit,output){let sizeBytes=0;const h=createHash('sha256');for await(const raw of source){if(!(raw instanceof Uint8Array))throw Error('invalid byte chunk');sizeBytes+=raw.byteLength;if(!Number.isSafeInteger(sizeBytes)||sizeBytes>limit)throw Error('file exceeds size limit');const chunk=Buffer.from(raw);h.update(chunk);if(output)await writeAll(output,chunk);}return {hash:h.digest('hex'),sizeBytes};}
async function staging(dir,work){const temp=join(dir,`.saeed-${randomUUID()}.partial`);const f=await open(temp,'wx',0o600);let closed=false;try{const result=await work(f,temp,async()=>{await f.sync();await f.close();closed=true;});return result;}finally{try{if(!closed)await f.close();}finally{await unlink(temp).catch(e=>{if(!isMissing(e))throw e;});}}}
export class NodeBlobStorage {
 constructor(root){this.root=resolve(root);this.objects=join(this.root,'objects');this.pending=join(this.root,'pending');}
 async init(){await safeDir(this.root);await safeDir(this.objects);await safeDir(this.pending);await fsyncDir(this.root);}
 objectPath(hash){return join(this.objects,validHash(hash).slice(0,2),hash);}
 async put(source,{maxBytes,expectedHash,expectedSize}){await this.init();return staging(this.pending,async(f,temp,finish)=>{const b=await digest(source,maxBytes,f);if(expectedHash!==undefined&&b.hash!==expectedHash)throw Error('hash mismatch');if(expectedSize!==undefined&&b.sizeBytes!==expectedSize)throw Error('size mismatch');await finish();const target=this.objectPath(b.hash);await safeDir(dirname(target));await fsyncDir(this.objects);try{await link(temp,target);await fsyncDir(dirname(target));}catch(e){if(e?.code!=='EEXIST')throw e;if(await this.inspect(b)!=='available')throw Error('existing object corrupt; repair required');}return b;});}
 async inspect(b){const p=this.objectPath(b.hash);try{if(!same(await realpath(dirname(p)),dirname(p)))return 'corrupt';const s=await lstat(p);if(!s.isFile()||s.isSymbolicLink()||s.size!==b.sizeBytes)return 'corrupt';const got=await digest(fileSource(p),b.sizeBytes);return got.hash===b.hash&&got.sizeBytes===b.sizeBytes?'available':'corrupt';}catch(e){if(isMissing(e))return 'missing';if(e?.code==='ELOOP'||e?.message==='file exceeds size limit'||e?.message==='not a regular source file')return 'corrupt';throw e;}}
 async exportVerified(b,destination){const dest=resolve(destination),dir=dirname(dest);if(!same(await realpath(dir),dir))throw Error('unsafe export directory');if(same(dest,this.root)||same(dest.slice(0,this.root.length+1),this.root+(win?'\\':'/')))throw Error('export into private vault refused');return staging(dir,async(f,temp,finish)=>{const got=await digest(fileSource(this.objectPath(b.hash)),b.sizeBytes,f);if(got.hash!==b.hash||got.sizeBytes!==b.sizeBytes)throw Error('export integrity mismatch');await finish();await link(temp,dest);await fsyncDir(dir);});}
}
