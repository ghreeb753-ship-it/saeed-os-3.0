"""Read-only ZIP verification; no extraction, execution, or database writes."""
import hashlib, json, re, stat, sys, zipfile
from pathlib import Path
from html.parser import HTMLParser
MAX_FILE=256*1024**2; MAX_TOTAL=1024**3; MAX_MANIFEST=4*1024**2

def strict_object(pairs):
    out={}
    for k,v in pairs:
        if k in out: raise ValueError('duplicate JSON key')
        out[k]=v
    return out

def safe_path(p):
    if not isinstance(p,str) or len(p)>240 or not re.fullmatch(r'assets/[A-Za-z0-9_./-]+',p): raise ValueError('unsafe asset path')
    if any(not x or x in ('.','..') or x.endswith('.') or re.match(r'^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)',x,re.I) for x in p.split('/')): raise ValueError('unsafe asset path')
    return p

class MetadataParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=False); self.active=False; self.blocks=[]; self.pages=[]
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag=='script' and a.get('id')=='saeed-metadata':
            if a.get('type')!='application/json' or self.active: raise ValueError('invalid metadata element')
            self.active=True; self.blocks.append('')
        if 'data-page' in a: self.pages.append(a['data-page'])
    def handle_endtag(self,tag):
        if tag=='script' and self.active: self.active=False
    def handle_data(self,data):
        if self.active: self.blocks[-1]+=data

def inspect_html(raw):
    p=MetadataParser();p.feed(raw.decode('utf-8'));p.close()
    if p.active or len(p.blocks)!=1: raise ValueError('missing or ambiguous HTML metadata')
    m=json.loads(p.blocks[0],object_pairs_hook=strict_object,parse_constant=lambda _: (_ for _ in ()).throw(ValueError('nonfinite JSON')))
    if m.get('format')=='saeed.html' and p.pages!=m.get('pages'): raise ValueError('HTML page declarations mismatch')
    return m

def verify(path):
    if not (str(path).lower().endswith('.saeed') or str(path).lower().endswith('.saeed.zip')): raise ValueError('unsupported extension')
    if Path(path).stat().st_size>MAX_TOTAL+MAX_MANIFEST: raise ValueError('archive too large')
    with zipfile.ZipFile(path) as z:
        entries=z.infolist(); names={}; seen=set(); total=0
        if len(entries)>2001: raise ValueError('too many entries')
        for e in entries:
            n=e.filename
            if n!=e.orig_filename or n.lower() in seen: raise ValueError('duplicate or truncated archive name')
            seen.add(n.lower()); names[n]=e
            if n!='manifest.json': safe_path(n)
            mode=stat.S_IFMT(e.external_attr>>16)
            if e.is_dir() or mode not in (0,stat.S_IFREG) or e.flag_bits&1 or e.compress_type not in (zipfile.ZIP_STORED,zipfile.ZIP_DEFLATED): raise ValueError('unsupported archive member')
            if e.file_size>(MAX_MANIFEST if n=='manifest.json' else MAX_FILE): raise ValueError('member too large')
            total+=e.file_size
            if total>MAX_TOTAL+MAX_MANIFEST: raise ValueError('expanded size limit')
            if e.file_size>1024*1024 and e.file_size>max(1,e.compress_size)*200: raise ValueError('compression ratio limit')
        if 'manifest.json' not in names: raise ValueError('missing manifest')
        with z.open(names['manifest.json']) as f: raw=f.read(MAX_MANIFEST+1)
        if len(raw)>MAX_MANIFEST: raise ValueError('manifest size limit')
        m=json.loads(raw.decode('utf-8'),object_pairs_hook=strict_object,parse_constant=lambda _: (_ for _ in ()).throw(ValueError('nonfinite JSON')))
        assets=m['assets']; declared={}
        if not isinstance(assets,list) or len(assets)>2000: raise ValueError('invalid assets')
        for a in assets:
            p=safe_path(a['path']); size=a['size']; h=a['sha256']
            if p in declared or type(size)!=int or size<0 or size>MAX_FILE or not isinstance(h,str) or not re.fullmatch('[0-9a-fA-F]{64}',h): raise ValueError('invalid asset declaration')
            declared[p]=(size,h.lower())
        if set(names)!={'manifest.json',*declared}: raise ValueError('archive declaration mismatch')
        for p,(size,h) in declared.items():
            e=names[p]
            if e.file_size!=size: raise ValueError('asset size mismatch')
            digest=hashlib.sha256(); count=0
            with z.open(e) as f:
                while chunk:=f.read(65536):
                    count+=len(chunk)
                    if count>size: raise ValueError('asset exceeds declared size')
                    digest.update(chunk)
            if count!=size or digest.hexdigest()!=h: raise ValueError('asset hash mismatch')
        for item in m['items']:
            if item['kind'] not in ('html','exam') or item['operation'] not in ('create','replace-content'): continue
            files=[p for p in item['assets'] if p.lower().endswith(('.html','.htm'))]
            if item['kind']=='html' and len(files)!=1: raise ValueError('expected one primary HTML asset')
            if len(files)>1: raise ValueError('ambiguous primary HTML asset')
            if files:
                e=names[files[0]]
                if e.file_size>16*1024**2: raise ValueError('HTML metadata inspection size limit')
                with z.open(e) as f: metadata=inspect_html(f.read(16*1024**2+1))
                if metadata!=item['data']['metadata']: raise ValueError('manifest and embedded metadata mismatch')
        return m
if __name__=='__main__':
    try: print(json.dumps(verify(sys.argv[1]),ensure_ascii=True,allow_nan=False))
    except Exception as e: print(f'archive rejected: {e}',file=sys.stderr); sys.exit(1)
