import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {manifest} from '../../../dist/db/protocols/src/index.js';
// Reference adapter. Input must be a private immutable staged copy, not a mutable external path.
export function checkPackage(path){const raw=execFileSync('python3',[fileURLToPath(new URL('./check_archive.py',import.meta.url)),path],{encoding:'utf8',maxBuffer:32*1024*1024,timeout:120000});return manifest(JSON.parse(raw));}
