"""Extract only validated asset bytes into a fresh private directory using numeric names."""
import json, sys, zipfile, shutil
from pathlib import Path
from check_archive import verify
p, out = Path(sys.argv[1]), Path(sys.argv[2])
m = verify(p)
with zipfile.ZipFile(p) as z:
    for i, a in enumerate(m['assets']):
        with z.open(a['path']) as src, (out / str(i)).open('xb') as dest:
            shutil.copyfileobj(src, dest, 65536)
print(json.dumps(m, ensure_ascii=True, allow_nan=False))
