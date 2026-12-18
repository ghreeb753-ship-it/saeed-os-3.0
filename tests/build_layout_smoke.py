"""Reference package layout smoke using the local Node and Python, not Windows UI."""
from pathlib import Path
import tempfile, shutil, subprocess, os, json
root=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix='saeed20-layout-') as d:
    out=Path(d)/'saeed-app';out.mkdir()
    for rel in ('apps/desktop-ui/src','apps/windows/runtime','packages/database/migrations','packages/protocols/adapters','dist'):
        shutil.copytree(root/rel,out/rel)
    shutil.copy2(root/'package.json',out/'package.json')
    db=Path(d)/'smoke.sqlite';env=dict(os.environ,SAEED_PYTHON=shutil.which('python3'))
    cmd=[shutil.which('node'),str(out/'apps/windows/runtime/cli.mjs'),str(db)]
    def run(args=(),body=None):
        r=subprocess.run(cmd+list(args),input=json.dumps(body) if body is not None else None,env=env,capture_output=True,text=True,check=True);return json.loads(r.stdout)
    first=run();assert first['progress']['requiredPages']==0
    request={'path':str(root/'packages/protocols/examples/stage12-mixed.saeed'),'context':{'mode':'general'},'confirmUpdates':False}
    result=run(['package-import'],request);assert result['count']==10 and not result['duplicate']
    again=run(['package-import'],request);assert again['duplicate']
    data=run(['integration'],{'action':'statistics'}); print('Packaged layout statistics:',data)
    assert data['storage']['objects']==1 and data['study']['requiredPages']==2
    assert any(r['kind']=='lecture' and r['n']==7 for r in data['active'])
    print('PASS: isolated Linux package-layout smoke: SQLite, actual ZIP import, repeat, statistics.')
