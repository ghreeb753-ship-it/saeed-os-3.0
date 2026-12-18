import {basename,dirname,extname,join,isAbsolute} from 'node:path';
import {randomUUID} from 'node:crypto';
import {Vault} from '../../../dist/db/vault/src/index.js';
import {NodeBlobStorage,fileSource} from './blob-storage.mjs';
import {readLibrary} from './study.mjs';
const mime={'.pdf':'application/pdf','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.txt':'text/plain','.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','.pptx':'application/vnd.openxmlformats-officedocument.presentationml.presentation'};
// Only callable by the native host after its own file picker. Never accept paths from WebView messages.
export async function importSelectedFile(db,dbPath,{parentId,path}){if(typeof path!=='string'||!isAbsolute(path)||dbPath===':memory:')throw Error('invalid native selection');const current=readLibrary(db,parentId);const ext=extname(path).toLowerCase();if(['.html','.htm','.saeed','.zip'].includes(ext))throw Error('use dedicated reader or package importer in subsequent phase');const at=new Date().toISOString();const v=new Vault(db,new NodeBlobStorage(join(dirname(dbPath),'vault')));await v.createFile({eventId:randomUUID(),occurredAt:at,recordedAt:at},{id:randomUUID(),versionId:randomUUID(),parentId:current.parentId,requestedContainerId:current.parentId,scope:'study',filename:basename(path),mediaType:mime[ext]??'application/octet-stream'},fileSource(path));return readLibrary(db,parentId);}
