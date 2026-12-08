from playwright.sync_api import sync_playwright
import re, json
import os
B=os.environ.get('BASE','http://localhost:3000')
errors=[]
def wire(page,name):
    page.on('pageerror',lambda e:errors.append((name,'pageerror',str(e))))
    page.on('console',lambda m: errors.append((name,'console',m.text)) if m.type=='error' and 'tile.openstreetmap' not in m.text and 'cdnjs' not in m.text and 'ERR_' not in m.text and 'Failed to load resource' not in m.text else None)
def ok(c,msg):
    print(('PASS ' if c else 'FAIL ')+msg)
    if not c: errors.append(('assert','',msg))

with sync_playwright() as p:
    br=p.chromium.launch()
    # ---------- Phone A (admin creates a trip) ----------
    A=br.new_context(viewport={'width':1280,'height':900}); a=A.new_page(); wire(a,'A')
    a.goto(B); a.wait_for_selector('.stats-grid')
    ok('Rajasthan' in a.inner_text('#sideTripName'),'demo loads for a first-time visitor')
    a.click('#tripPicker'); a.click('[data-action=create-trip]')
    a.fill('#createTripForm [name=name]','Goa Test'); a.fill('#createTripForm [name=origin]','Pune'); a.fill('#createTripForm [name=destination]','Goa')
    a.fill('#createTripForm [name=startDate]','2026-12-07'); a.fill('#createTripForm [name=endDate]','2026-12-12'); a.fill('#createTripForm [name=creator]','Asha')
    a.click('#createTripForm button.btn-primary'); a.wait_for_function("document.querySelector('#sideTripName').textContent==='Goa Test'")
    ok(True,'trip created from UI')
    a.click('#inviteButton'); a.wait_for_selector('#inviteLinkField')
    link=a.input_value('#inviteLinkField'); code=a.inner_text('.invite-code').strip()
    ok('?join='+code in link,f'shareable link generated ({link})')
    a.keyboard.press('Escape')
    # add middle stop (any member may edit route)
    a.click('.nav-item[data-tab=route]'); a.click('[data-action=add-stop]'); a.fill('#stopForm [name=name]','Hampi'); a.select_option('#stopForm [name=mode]','train')
    a.fill('#stopForm [name=arrival]','2026-12-09'); a.fill('#stopForm [name=departure]','2026-12-09'); a.click('#stopForm button.btn-primary')
    a.wait_for_selector('#view-route >> text=Hampi'); ok(True,'stop added between origin and destination')
    # mode change persisted
    a.select_option('select[data-mode]:first-of-type','flight') if False else None
    sel=a.locator('select[data-mode]').first; sel.select_option('bus'); a.wait_for_timeout(500)
    ok(a.locator('select[data-mode]').first.input_value()=='bus','travel mode changed and kept')

    # ---------- Phone B (fresh device opens the invite link) ----------
    Bc=br.new_context(viewport={'width':1280,'height':900}); b=Bc.new_page(); wire(b,'B')
    b.goto(link); b.wait_for_selector('#joinForm')
    ok('Goa Test' in b.inner_text('#modalContent'),'invite link shows trip preview to the joiner')
    ok(b.input_value('#joinForm [name=code]')==code,'code prefilled from link')
    b.fill('#joinForm [name=name]','Ravi'); b.fill('#joinForm [name=joinedAt]','2026-12-09'); b.click('#joinForm button.btn-primary')
    b.wait_for_function("document.querySelector('#sideTripName').textContent==='Goa Test'")
    ok('Ravi' in b.inner_text('#profileName'),'B joined and is signed in as Ravi')
    b.click('.nav-item[data-tab=route]'); b.wait_for_selector('#view-route >> text=Hampi'); ok(True,'B sees the stop A added')

    # real-time: A adds expense, B should see it without refresh
    a.click('.nav-item[data-tab=expenses]'); a.click('#view-expenses [data-action=add-expense]'); a.wait_for_selector('#expenseForm')
    a.fill('#expenseForm [name=title]','Beach shack lunch'); a.fill('#expenseForm [name=amount]','1000'); a.fill('#expenseForm [name=date]','2026-12-08')
    a.wait_for_timeout(300)
    boxes=a.locator('#splitPeopleGrid input[type=checkbox]')
    ok(boxes.count()==2,'two people listed in split grid')
    ravi_cb=a.locator('#splitPeopleGrid label',has_text='Ravi').locator('input')
    ok(not ravi_cb.is_checked(),'late joiner Ravi NOT preselected for a Day-2 expense')
    a.click('#expenseForm button.btn-primary'); a.wait_for_selector('#view-expenses >> text=Beach shack lunch')
    b.click('.nav-item[data-tab=expenses]')
    try:
        b.wait_for_selector('#view-expenses >> text=Beach shack lunch',timeout=4000); ok(True,'B received A\'s expense live (SSE, no refresh)')
    except Exception: ok(False,'B received A\'s expense live (SSE, no refresh)')

    # B (member) cannot override-include: Ravi's own view of a pre-join date
    b.click('#view-expenses [data-action=add-expense]'); b.wait_for_selector('#expenseForm')
    b.fill('#expenseForm [name=date]','2026-12-08'); b.wait_for_timeout(300)
    me_cb=b.locator('#splitPeopleGrid label',has_text='Ravi').locator('input')
    ok(me_cb.is_disabled(),'member cannot tick themselves into an earlier-dated expense (admin-only)')
    b.keyboard.press('Escape')
    # A admin can override
    a.click('#view-expenses [data-action=add-expense]'); a.wait_for_selector('#expenseForm'); a.fill('#expenseForm [name=date]','2026-12-08'); a.wait_for_timeout(300)
    ok(a.locator('#splitPeopleGrid label',has_text='Ravi').locator('input').is_enabled(),'admin CAN include late joiner via override')
    a.keyboard.press('Escape')

    a.click('#view-expenses [data-action=add-expense]'); a.wait_for_selector('#expenseForm')
    a.fill('#expenseForm [name=title]','Hampi guide'); a.fill('#expenseForm [name=amount]','1001'); a.fill('#expenseForm [name=date]','2026-12-10'); a.wait_for_timeout(300)
    a.click('#expenseForm button.btn-primary'); a.wait_for_selector('#view-expenses >> text=Hampi guide')
    # settlement view + chart presence, close trip, mark paid after close
    a.click('.nav-item[data-tab=settlement]'); a.wait_for_selector('.transfer-row')
    ok(a.locator('.category-chart').count()==1 and a.locator('.day-chart').count()==1,'category + day charts render')
    a.click('[data-action=toggle-close]'); a.wait_for_selector('#view-settlement .closed-banner')
    ok(a.locator('[data-settle-from]').count()>=1,'Mark paid still available after trip is closed')
    a.locator('[data-settle-from]').first.click(); a.wait_for_selector('#view-settlement .settled-item'); ok(True,'payment recorded after close')

    # spoofing: forge admin via API from B with no/incorrect token
    st=b.evaluate("""async()=>{const t=JSON.parse(localStorage.getItem('tripsplit-auth'));const id=Object.keys(t)[0];
      const r=await fetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json','X-Member-Id':t[id].memberId,'X-Member-Token':'forged'},body:JSON.stringify({tripId:id,type:'close-trip',payload:{closed:false}})});return r.status}""")
    ok(st==401,f'forged token rejected ({st})')

    # private trip not visible to a stranger's device list
    C=br.new_context(); c=C.new_page(); wire(c,'C'); c.goto(B); c.wait_for_selector('.stats-grid'); c.click('#tripPicker')
    ok('Goa Test' not in c.inner_text('#modalContent'),'stranger cannot see private trip in trip list')
    # demo perspective switch still works
    c.keyboard.press('Escape'); c.click('#profileButton'); c.click('[data-switch-user=neha]'); c.wait_for_timeout(300)
    ok('Neha' in c.inner_text('#profileName'),'demo perspective switcher works')
    # route map degrades gracefully offline
    c.click('.nav-item[data-tab=route]'); c.click('[data-show-map]'); c.wait_for_timeout(2500)
    ok(c.locator('#routeMapNote').inner_text().strip()!='','map panel responds (graceful when offline)')
    # mobile layout sanity
    M=br.new_context(viewport={'width':390,'height':800}); m=M.new_page(); wire(m,'M'); m.goto(B); m.wait_for_selector('.stats-grid')
    for tab in ['overview','route','expenses','settlement']:
        m.evaluate("document.querySelector('#mobileMenu').click()"); m.click(f'.nav-item[data-tab={tab}]'); m.wait_for_timeout(200)
        sw=m.evaluate('document.documentElement.scrollWidth'); ok(sw<=392,f'phone 390px: no horizontal overflow on {tab} (scrollWidth={sw})')
    m.screenshot(path='/tmp/e2e/phone_settlement.png')
    a.screenshot(path='/tmp/e2e/a_settlement.png',full_page=False)
    b.screenshot(path='/tmp/e2e/b.png')
    br.close()
print('ERRORS:',[e for e in errors if e[0]!='assert'])
print('FAILED:',[e for e in errors if e[0]=='assert'])
