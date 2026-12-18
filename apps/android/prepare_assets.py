"""Build trusted Android assets from the pinned source, not imported content."""
import json, os, shutil, sqlite3, subprocess, sys
from pathlib import Path
root=Path(__file__).resolve().parents[2]
out=Path(sys.argv[1]).resolve()
if out.exists():
    if not (out/'.saeed-generated').is_file(): raise ValueError(f'Refusing to delete unmarked directory: {out}')
    shutil.rmtree(out)
out.mkdir(parents=True)
(out/'.saeed-generated').touch()
subprocess.run([shutil.which('npm.cmd' if os.name=='nt' else 'npm') or 'npm','run','build'],cwd=root,check=True)
shutil.copytree(root/'apps/mobile-ui/src',out/'ui')
shutil.copytree(root/'dist/db',out/'core',ignore=shutil.ignore_patterns('*.d.ts'))
shared=(root/'apps/windows/runtime/study.mjs').read_text().replace("import {randomUUID} from 'node:crypto';","const randomUUID=()=>crypto.randomUUID();").replace('../../../dist/db/','../core/')
(out/'ui/study-shared.js').write_text(shared,encoding='utf8')
# Share the actual desktop domain services, with a synchronous metadata-only work adapter.
for name in ('calendar','personal','works'):
    source=(root/f'apps/windows/runtime/{name}.mjs').read_text().replace("import {randomUUID} from 'node:crypto';","const randomUUID=()=>crypto.randomUUID();").replace('../../../dist/db/','../core/')
    if name=='works':
        source=source[:source.index('// Only native picker/Save As')]
        source='\n'.join(line for line in source.splitlines() if not line.startswith(('import {basename,','import {Vault}','import {NodeBlobStorage','function vault(')))
        source=source.replace('createAssignment,createProject','createAssignment,createProject,recordSubmission')
        source=source.replace('export async function worksCommand(d,path,r)','export function worksCommand(d,r)')
        source=source.replace("case 'file.trash':case 'file.restore':{const root=owner(d,r.ownerId);scoped(d,r.id,root.id,r.action==='file.restore');return vault(d,path).setDeleted(ev(),r.id,r.version,r.action==='file.trash');}","case 'file.trash':case 'file.restore':throw Error('native work file operation pending');")
        source=source.replace("await vault(d,path).recordVerifiedSubmission(ev(),", "if(files.length)throw Error('native work file verification pending');recordSubmission(d,ev(),")
    (out/f'ui/{name}-shared.js').write_text(source,encoding='utf8')
    panel=(root/f'apps/desktop-ui/src/{name}.js').read_text()
    if name=='works':
        panel=panel.replace('export function createWorks(call)', 'export function createWorks(call,{nativeFiles=false}={})')
        panel=panel.replace("n.append(info,btn(t('export'),()=>act({action:'export',ownerId:d.owner.id,versionId:v.id},true)))", "n.append(info);if(nativeFiles)n.append(btn(t('export'),()=>act({action:'export',ownerId:d.owner.id,versionId:v.id},true)))")
        panel=panel.replace("tools.append(btn(t('file')", "if(nativeFiles)tools.append(btn(t('file')")
        panel=panel.replace("if(!locked){if(!f.deleted_at)", "if(!locked&&nativeFiles){if(!f.deleted_at)")
        panel=panel.replace("for(const f of d.files.filter(x=>!x.deleted_at))for", "if(nativeFiles)for(const f of d.files.filter(x=>!x.deleted_at))for")
    (out/f'ui/{name}-panel.js').write_text(panel,encoding='utf8')
# Reuse the portable metadata-only package commands and system projections.
source=(root/'apps/windows/runtime/integration.mjs').read_text()
head="""import {atomicChange,renameEntity} from '../core/database/src/index.js';
import {addStudyItems,createAssignment,createProject,createLecture,changeLecture,progress} from '../core/core/src/index.js';
import {manifest,planImport,examMetadata} from '../core/protocols/src/index.js';
import {entityId} from '../core/contracts/src/index.js';
import {readLibrary} from './study-shared.js';
import {localInstant} from './calendar-shared.js';
const randomUUID=()=>crypto.randomUUID();
"""
portable=source[source.index('const iso='):source.index('// Native picker supplies')]
portable='\n'.join(line for line in portable.splitlines() if not line.startswith(('const sha=','function derived(','const storage=','function batch('," if(i.kind==='html')"," if(i.kind==='attachment')")))
portable=portable.replace('function applyItem(d,i,parent,assets)','export function applyItem(d,i,parent,derived)')
# No asset ingestion is claimed for this first Android adapter.
portable=portable.replace("if(!['html','attachment'].includes(i.kind)&&i.assets.length)","if(i.assets.length||['html','attachment'].includes(i.kind))")
portable=portable.replace('const get=(d,id)=>','export const get=(d,id)=>').replace('const canonical=x=>','export const canonical=x=>').replace('const ev=()=>','export const ev=()=>')
projection=source[source.index('const tree='):source.index('async function digestFile')]
(out/'ui/integration-shared.js').write_text(head+portable+'\n'+projection,encoding='utf8')

subprocess.run([sys.executable,str(root/'apps/android/prepare_sync_assets.py'),str(out)],cwd=root,check=True)
subprocess.run(['node',str(root/'apps/android/generate_study_queries.mjs'),str(out)],cwd=root,check=True)

shutil.copy2(root/'apps/desktop-ui/src/model.js',out/'ui/model.js')
shutil.copy2(root/'apps/desktop-ui/src/shell.css',out/'ui/shared.css')
subprocess.run(['node',str(root/'apps/android/generate_queries.mjs'),str(out/'queries.json')],cwd=root,check=True)
migrations=[]
for i,p in enumerate(sorted((root/'packages/database/migrations').glob('*.sql')),1):
    assert p.name.startswith(f'{i:03d}-')
    statements=[]; current=''
    for c in p.read_text():
        current+=c
        if c==';' and sqlite3.complete_statement(current):
            statements.append(current.strip()); current=''
    if any(line.strip() and not line.lstrip().startswith('--') for line in current.splitlines()): raise ValueError(f'Incomplete SQL {p}')
    migrations.append({'version':i,'statements':statements})
(out/'migrations.json').write_text(json.dumps(migrations,ensure_ascii=False),encoding='utf8')

