"""Fail closed for the final release; never produce a release by itself."""
import json,sys
from pathlib import Path
root=Path(__file__).resolve().parents[1]
s=json.loads((root/'docs/STATUS.json').read_text())
a=json.loads((root/'docs/REQUIREMENTS-AUDIT.json').read_text())
b=json.loads((root/'requirements/requirements.json').read_text())
ids={r['id'] for x in b['sections'] for r in x['requirements']}
g=a['groups']; assert len(g)==len(ids)==269 and {r['id'] for r in g}==ids
blocked=[r['id'] for r in g if r['product_accepted'] is not True or r['android_acceptance']!='verified' or r['windows_acceptance']!='verified']
reasons=[]
if blocked: reasons.append(f'{len(blocked)}/{len(g)} requirement groups lack final acceptance evidence')
if s.get('platform_tests')!='passed': reasons.append('native Android and Windows acceptance not verified')
if s.get('stage_17',{}).get('hotspot_wifi_verified') is not True: reasons.append('real local network acceptance not verified')
if s.get('stage_18',{}).get('actual_s16_s17_schema_verified') is not True: reasons.append('legacy compatibility not verified')
if reasons:
 print('RELEASE BLOCKED'); print('\n'.join(reasons));sys.exit(1)
print('Evidence flags are recorded as verified; independent artifact/signature review is still required.')
