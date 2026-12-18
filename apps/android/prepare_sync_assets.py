"""Package only the portable sync source, not Node transport or secrets."""
import ast, json, re, sys
from pathlib import Path

root=Path(__file__).resolve().parents[2]
runtime=root/'apps/windows/runtime'
names=('sync-events','sync-calendar','sync-personal','sync-work','sync-exam')
# Only trusted source literals are registered. No runtime SQL or downloaded content.
literal=r"""(?:'(?:(?:\\.)|[^'\\])*'|"(?:(?:\\.)|[^"\\])*"|`[^`]*`)"""
call=re.compile(r'\b(?:get|run|all)\((?:db|d),\s*')
literal_re=re.compile(literal)
def fixed_queries():
    out={}
    def put(sql):
        mode='read' if sql.startswith(('SELECT ','WITH RECURSIVE ')) else 'write'
        if ';' in sql or not sql.startswith(('SELECT ','WITH RECURSIVE ','INSERT ','UPDATE ','DELETE ')):
            raise ValueError('bad fixed sync statement: '+sql)
        out[sql]={'sql':sql,'mode':mode,'argc':sql.count('?')}
    def read_literal(m):
        token=m.group()
        if token.startswith('`'):
            if '${' in token or '\\' in token: raise ValueError('dynamic SQL')
            return token[1:-1]
        return ast.literal_eval(token)
    for name in names:
        source=(runtime/(name+'.mjs')).read_text()
        for m in call.finditer(source):
            x=literal_re.match(source,m.end())
            if x is None: raise ValueError('nonliteral sync SQL in '+name+': '+source[m.end():m.end()+60])
            put(read_literal(x))
    # Exam replay calls these exact shared read/grade helpers, not arbitrary personal commands.
    personal=(runtime/'personal.mjs').read_text()
    portion=personal[personal.index('function getExam('):personal.index('function readAttempt(')]
    for m in re.finditer(r'\.prepare\(\s*',portion):
        x=literal_re.match(portion,m.end())
        if x is None: raise ValueError('nonliteral exam SQL')
        put(read_literal(x))
    return list(out.values())

def prepare(out):
    out=Path(out); ui=out/'ui'; ui.mkdir(parents=True,exist_ok=True)
    for name in names:
        source=(runtime/(name+'.mjs')).read_text().replace("import { randomUUID } from 'node:crypto';","const randomUUID=()=>crypto.randomUUID();").replace('../../../dist/db/','../core/')
        for module in names:
            source=source.replace("'./"+module+".mjs'","'./"+module+".js'")
        source=source.replace("'./personal.mjs'","'./personal-shared.js'").replace("'./calendar.mjs'","'./calendar-shared.js'")
        if 'node:' in source or '../../../dist/db/' in source: raise ValueError('nonportable sync import')
        (ui/(name+'.js')).write_text(source,encoding='utf8')
    (out/'sync-queries.json').write_text(json.dumps(fixed_queries(),ensure_ascii=False,indent=2),encoding='utf8')
    (ui/'sync-service.js').write_text((root/'apps/mobile-ui/src/sync-service.js').read_text(),encoding='utf8')
if __name__=='__main__':prepare(sys.argv[1])
