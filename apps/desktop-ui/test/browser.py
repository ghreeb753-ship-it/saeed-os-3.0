from playwright.sync_api import sync_playwright
from pathlib import Path
import subprocess, os, sys, urllib.request, urllib.error
here=Path(__file__).resolve().parent
server=subprocess.Popen(['node',str(here/'server.mjs')],stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
passed=[]
def check(name,cond):
    assert cond,name
    passed.append(name);print('PASS',name,flush=True)
try:
    port=int(server.stdout.readline()); backend=f'http://127.0.0.1:{port}'; base=backend
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
        ctx=browser.new_context(viewport={'width':1440,'height':900});page=ctx.new_page();errors=[];external=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('request',lambda r:external.append(r.url) if not r.url.startswith(base) else None)
        page.goto(base);page.locator('[data-card=progress] .metric').wait_for()
        check('RTL and five navigation items',page.locator('html').get_attribute('dir')=='rtl' and page.locator('#nav button').count()==5)
        check('real SQLite Core projection is 50%',page.locator('[data-card=progress] .metric').inner_text()=='50%')
        check('lecture assignment project records shown',all(x in page.locator('#view').inner_text() for x in ['البرمجة 2','تكليف البرمجة','مشروع الجامعة']))
        check('unavailable progress not invented for other cards',page.locator('[data-card=habits]').inner_text().endswith('لا توجد سجلات حتى الآن'))
        check('desktop multi-column layout',page.locator('.grid').evaluate('(e)=>getComputedStyle(e).gridTemplateColumns.split(" ").length')>=3)
        if len(sys.argv)>1:page.screenshot(path=sys.argv[1],full_page=True)
        page.locator('[data-card=upcomingLectures] .subtle').click()
        check('expand card and escape malicious title',page.locator('[data-card=upcomingLectures] li').count()==4 and page.locator('[data-card=upcomingLectures] img').count()==0 and '<img src=x onerror=alert(1)>' in page.locator('[data-card=upcomingLectures]').inner_text())
        page.locator('[data-card=upcomingLectures] .subtle').click();check('collapse card',page.locator('[data-card=upcomingLectures] li').count()==3)
        page.locator('#collapse').click();check('collapse increases workspace',page.locator('#sidebar').bounding_box()['width']<100)
        page.reload();page.locator('[data-card=progress]').wait_for();check('sidebar setting persists',page.locator('#shell').evaluate('(e)=>e.classList.contains("collapsed")'))
        page.locator('#collapse').click()
        for route in ['study','calendar','works','more']:
            page.locator(f'[data-page={route}]').click();check('navigation '+route,page.locator(f'[data-page={route}]').get_attribute('aria-current')=='page' and page.locator('.library' if route=='study' else '.pending').count()==1)
        page.keyboard.press('Alt+1');check('keyboard shortcut returns to Today',page.locator('[data-page=today]').get_attribute('aria-current')=='page')
        page.locator('#settings').click()
        colors=set()
        for theme in ['red','gold','blue','emerald','amoled','white']:
            page.locator(f'dialog [data-theme={theme}]').click();colors.add(page.locator('body').evaluate('(e)=>getComputedStyle(e).backgroundColor'))
        check('six themes have distinct rendered palettes',len(colors)==6)
        page.get_by_role('button',name='إلغاء',exact=True).click();check('cancel reverts theme preview',page.locator('html').get_attribute('data-theme')=='red')
        page.locator('#settings').click();page.locator('dialog [data-theme=white]').click();page.locator('[data-setting=lang]').select_option('en');page.locator('[data-setting=font]').select_option('large');page.locator('[data-setting=density]').select_option('compact');page.locator('[data-setting=reduce]').check();page.locator('[data-card-toggle=projects]').uncheck();page.get_by_role('button',name='Assignments Up').click();page.get_by_role('button',name='Apply',exact=True).click()
        check('English LTR localization',page.locator('html').get_attribute('dir')=='ltr' and page.locator('#page-title').inner_text()=='Today')
        check('font density reduced motion applied',page.locator('html').get_attribute('data-font')=='large' and page.locator('html').get_attribute('data-density')=='compact' and page.locator('html').get_attribute('data-motion')=='reduce')
        check('card hide and reorder',page.locator('[data-card=projects]').count()==0 and page.locator('.grid > article').nth(1).get_attribute('data-card')=='assignments')
        page.reload();page.locator('[data-card=progress]').wait_for();check('preferences persist across reload',page.locator('html').get_attribute('data-theme')=='white' and page.locator('html').get_attribute('lang')=='en' and page.locator('[data-card=projects]').count()==0)
        page.locator('#settings').click();page.locator('[data-setting=hideEmpty]').check();page.get_by_role('button',name='Apply',exact=True).click();check('hide empty cards',page.locator('[data-card=habits]').count()==0)
        urllib.request.urlopen(backend+'/test/add').close();page.locator('#refresh').click();page.get_by_text('تكليف جديد من قاعدة البيانات').wait_for();check('refresh reads new database record',page.get_by_text('تكليف جديد من قاعدة البيانات').count()==1)
        urllib.request.urlopen(backend+'/test/fail').close();page.locator('#refresh').click();page.locator('#status.error').wait_for();check('failed read does not show stale data',page.locator('.grid').count()==0)
        urllib.request.urlopen(backend+'/test/fail').close();page.locator('#refresh').click();page.locator('[data-card=progress]').wait_for();check('recovery after read error',page.locator('#status.error').count()==0)
        page.locator('#settings').click();page.get_by_role('button',name='Restore defaults').click();page.get_by_role('button',name='اعتماد',exact=True).click();check('reset restores Arabic and all cards',page.locator('html').get_attribute('dir')=='rtl' and page.locator('html').get_attribute('data-theme')=='red' and page.locator('.grid article').count()==10)
        for w,h in [(1920,1080),(1280,720),(1024,768),(720,500),(360,640)]:
            page.set_viewport_size({'width':w,'height':h});check(f'layout has no horizontal overflow at {w}x{h}',page.evaluate('document.documentElement.scrollWidth <= innerWidth'))
        page.set_viewport_size({'width':1440,'height':900})
        page.locator('[data-page=study]').click()
        page.get_by_text('نقطة دراسية',exact=True).wait_for()
        page.get_by_role('button',name='إضافة',exact=True).click()
        page.locator('.library-editor select').select_option('folder')
        page.locator('.library-editor input').fill('مجلد للاختبار')
        page.locator('.library-editor').get_by_role('button',name='حفظ').click()
        page.get_by_text('مجلد للاختبار',exact=True).wait_for()
        check('study folder created through UI',page.get_by_text('مجلد للاختبار',exact=True).count()==1)
        page.get_by_role('button',name='مجلد للاختبار',exact=True).click()
        page.locator('.library-crumb').get_by_role('button',name='مجلد للاختبار',exact=True).wait_for()
        page.get_by_role('button',name='إضافة',exact=True).click()
        page.locator('.library-editor select').select_option('point')
        page.locator('.library-editor input').fill('نقطة داخل المجلد')
        page.locator('.library-editor').get_by_role('button',name='حفظ').click()
        page.get_by_text('نقطة داخل المجلد',exact=True).wait_for()
        page.get_by_role('checkbox',name='نقطة مستقلة نقطة داخل المجلد').check()
        page.locator('.library-row progress').wait_for()
        check('point checked and progress visible',page.locator('.library-row progress').get_attribute('value')=='100')
        check('no browser errors or external network requests',not errors and not external)
        browser.close()
finally:
    server.terminate();server.wait(timeout=5)
print(f'Browser checks: {len(passed)} passed')
