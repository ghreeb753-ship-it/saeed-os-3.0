from pathlib import Path
import json
root = Path(__file__).resolve().parents[1]
sections = []
for line in (root/'requirements/baseline.txt').read_text(encoding='utf-8').splitlines():
    number, title, phases, *items = line.split('|')
    sections.append({'id': int(number), 'title': title, 'stages': [int(i) for i in phases.split(',')], 'requirements': [{'id':f'R{number}.{i:02}', 'text':item, 'status':'not_implemented', 'evidence':[], 'android':'not_verified', 'windows':'not_verified'} for i,item in enumerate(items,1)]})
assert [s['id'] for s in sections] == list(range(1,52))
ids = [r['id'] for s in sections for r in s['requirements']]
assert len(set(ids)) == len(ids)
(root/'requirements/requirements.json').write_text(json.dumps({'baseline':'3.0-stage01-v1','source':'المحادثة والوثيقة ذات 51 قسما؛ تلخيص تنفيذي لا يلغي النص الأصلي','sections':sections},ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(f'{len(sections)} sections; {len(ids)} tracked requirement groups; all implementation status pending')
