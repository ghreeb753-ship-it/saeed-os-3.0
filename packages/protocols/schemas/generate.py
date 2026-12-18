"""Generate structural JSON schemas; runtime validators also enforce cross-field constraints."""
import json,re
from pathlib import Path
root=Path(__file__).parent
uuid={'type':'string','pattern':'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$'}
def s(n=500):return {'type':'string','minLength':1,'maxLength':n}
def i(lo=0,hi=9007199254740991):return {'type':'integer','minimum':lo,'maximum':hi}
def a(x,n,minimum=0):return {'type':'array','items':x,'minItems':minimum,'maxItems':n}
def o(p,optional=()):return {'type':'object','properties':p,'required':[k for k in p if k not in optional],'additionalProperties':False}
def base(name):return {'format':{'const':name},'version':{'const':1}}
def save(name,schema): (root/(name+'.schema.json')).write_text(json.dumps({'$schema':'https://json-schema.org/draft/2020-12/schema',**schema},indent=2)+'\n')
page=s(128); path={'type':'string','maxLength':240,'pattern':'^assets/[A-Za-z0-9_./-]+$'}; sha={'type':'string','pattern':'^[a-fA-F0-9]{64}$'}
lesson=o({**base('saeed.html'),'contentId':uuid,'revision':i(1),'title':s(),'pages':{**a(page,100000,1),'uniqueItems':True},'language':s(35)},('language',));save('html',lesson)
q=o({'id':page,'type':{'enum':['single','multiple','boolean','text','math','code','image']},'prompt':s(10000),'points':i(1,10000),'grading':{'enum':['manual','exact']},'options':a(o({'id':page,'text':s(10000)}),100),'correct':a(s(10000),100),'explanation':s(10000)},('options','correct','explanation'))
exam=o({**base('saeed.exam'),'contentId':uuid,'revision':i(1),'title':s(),'questions':a(q,5000,1),'durationSeconds':i(1,86400)},('durationSeconds',));save('exam',exam)
source=(root/'../../contracts/src/index.ts').read_text();kinds=re.search(r'export const kinds = \[(.*?)\]',source).group(1).replace("'",'"'); kinds=json.loads('['+kinds+']')
item=o({'id':uuid,'kind':{'enum':kinds},'operation':{'enum':['create','update','attach','postpone','cancel','replace-content','add-questions']},'parentId':{'anyOf':[uuid,{'type':'null'}]},'title':s(),'data':{'type':'object'},'assets':a(path,2000),'expectedVersion':i(1)},('expectedVersion',))
asset=o({'path':path,'sha256':sha,'size':i(0,256*1024**2),'mediaType':s(128)})
save('package',o({**base('saeed.package'),'packageId':uuid,'title':s(),'items':a(item,5000,1),'assets':a(asset,2000)}))
clock=o({'deviceId':uuid,'sequence':i()});event=o({'eventId':uuid,'deviceId':uuid,'entityId':uuid,'sequence':i(1),'logicalClock':i(1),'occurredAt':{'type':'string','format':'date-time'},'recordedAt':{'type':'string','format':'date-time'},'operation':s(128),'payload':{},'dependencies':a(uuid,1000)})
body={'inventory':o({'clocks':a(clock,10000)}),'ack':o({'clocks':a(clock,10000)}),'events':o({'events':a(event,1000)}),'blob-request':o({'sha256':sha,'offset':i(),'length':i(1,4*1024**2)})}
save('sync',{'oneOf':[o({**base('saeed.sync'),'senderId':uuid,'sessionId':uuid,'type':{'const':t},'body':b}) for t,b in body.items()]})
