/** Internal Stage 01 architecture probe; not the released SAEED content protocol. */
export const contractVersion = 1 as const;
export const navigation = ['today','study','calendar','works','more'] as const;
export type Navigation = typeof navigation[number];
export type Platform = 'android' | 'windows';
export type EntityId = string & {readonly __entityId: unique symbol};
export type Sha256 = string & {readonly __sha256: unique symbol};
export function entityId(value: unknown): EntityId {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) throw new Error('invalid entity id');
  return value.toLowerCase() as EntityId;
}
export function sha256(value: unknown): Sha256 {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/i.test(value)) throw new Error('invalid sha256');
  return value.toLowerCase() as Sha256;
}
export const kinds = ['subject','section','chapter','lesson','folder','html','point','reference','note','exam','question-bank','lecture-series','lecture','attendance','assignment','submission','project','task','habit','habit-log','goal','event','reminder','attachment','study-plan','study-session','bookmark','exam-attempt'] as const;
export type EntityKind = typeof kinds[number];
export type ImportContext = {readonly mode:'study'; readonly containerId:EntityId} | {readonly mode:'general'};
export type Scope = 'trusted-shell' | 'lesson-reader' | 'exam-reader';
/** For the native host boundary. Scope and contentId must be host-issued, never accepted from a web message. */
export type ReaderContext = {readonly scope:'lesson-reader'|'exam-reader'; readonly contentId:EntityId};
export type ReaderEvent = {readonly v:1; readonly kind:'page.open'|'page.complete'; readonly pageId:string} | {readonly v:1; readonly kind:'exam.answer'; readonly questionId:string; readonly answer: readonly string[]} | {readonly v:1; readonly kind:'exam.finish'};
function record(x:unknown): Record<string,unknown> {
  if(typeof x !== 'object' || x === null || Array.isArray(x)) throw new Error('expected object');
  return x as Record<string,unknown>;
}
function exact(o:Record<string,unknown>, keys:readonly string[]) {
  if(Object.keys(o).length!==keys.length || !keys.every(k=>Object.hasOwn(o,k))) throw new Error('unknown or missing fields');
}
function bounded(x:unknown):string {
  if(typeof x!=='string' || x.length<1 || x.length>128) throw new Error('invalid identifier');
  return x;
}
export function parseReaderEvent(raw:unknown, context:ReaderContext):ReaderEvent {
  const o=record(raw);
  if(o.v!==contractVersion) throw new Error('unsupported version');
  if(context.scope==='lesson-reader' && (o.kind==='page.open'||o.kind==='page.complete')) {
    exact(o,['v','kind','pageId']); return {v:1,kind:o.kind,pageId:bounded(o.pageId)};
  }
  if(context.scope==='exam-reader' && o.kind==='exam.answer') {
    exact(o,['v','kind','questionId','answer']);
    if(!Array.isArray(o.answer)||o.answer.length>100||!o.answer.every(x=>typeof x==='string'&&x.length<=10000)) throw new Error('invalid answer');
    return {v:1,kind:'exam.answer',questionId:bounded(o.questionId),answer:[...o.answer]};
  }
  if(context.scope==='exam-reader' && o.kind==='exam.finish') {exact(o,['v','kind']);return {v:1,kind:'exam.finish'};}
  throw new Error('operation not permitted for reader');
}
export type StoredBlob = {readonly hash:Sha256;readonly size:number;readonly mediaType:string};
export type ChangeHeader = {readonly eventId:EntityId;readonly deviceId:EntityId;readonly entityId:EntityId;readonly sequence:number;readonly occurredAt:string;readonly recordedAt:string;readonly contractVersion:1};
export type PlatformCapabilities = {readonly platform:Platform;readonly nativeFilePicker:boolean;readonly protectedKeyStorage:boolean;readonly localNetwork:boolean;readonly readerFullscreen:boolean};
/** Port definitions only: adapters are NOT implemented at this stage. */
export interface PlatformPort {
  capabilities(): Promise<PlatformCapabilities>;
  pickImportFiles():Promise<readonly {readonly token:string;readonly name:string}[]>;
  setReaderFullscreen(enabled:boolean):Promise<void>;
}
export type AddTarget = {readonly currentContainerId:EntityId;readonly requestedContainerId?:EntityId};
/** Fail closed if a package tries to override the explicit study context. */
export function resolveStudyTarget(target:AddTarget):EntityId {
  if(target.requestedContainerId!==undefined && target.requestedContainerId!==target.currentContainerId) throw new Error('import target conflict');
  return target.currentContainerId;
}
