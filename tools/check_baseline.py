from pathlib import Path
import json
root=Path(__file__).resolve().parents[1]
r=json.loads((root/'requirements/requirements.json').read_text(encoding='utf8'))
s=r['sections']; assert [x['id'] for x in s]==list(range(1,52))
rs=[x for y in s for x in y['requirements']]; assert len(rs)==len(set(x['id'] for x in rs))
assert all(x['requirements'] and all(1<=p<=20 for p in x['stages']) for x in s)
assert set(p for x in s for p in x['stages'])==set(range(1,21))
assert all(x['status']=='not_implemented' and not x['evidence'] for x in rs)
print(f'Baseline: {len(s)} sections, {len(rs)} unique requirement groups, stages 1–20 mapped; no unsupported completion claims.')
