# python3 -I test/ui-new.py <port> [screenshot-dir] - "Was this right?", the circuit in Edit, Check recognition and the Energy card, in
# headless Chrome against test/ui-serve.js. Takes about 8 minutes: it waits for a step to repeat.
import os, sys, time, tempfile
from playwright.sync_api import sync_playwright

port = sys.argv[1] if len(sys.argv) > 1 else '8599'
shots = sys.argv[2] if len(sys.argv) > 2 else None
files = os.path.join(tempfile.gettempdir(), f'he-ui-files-{port}')
errors, n = [], 0
def check(name, cond):
    global n
    if not cond: raise AssertionError(name)
    n += 1; print('ok', name, flush=True)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True)
    page = b.new_page(viewport={'width': 1000, 'height': 900})
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(f'http://127.0.0.1:{port}'); page.wait_for_selector('#ui')
    pg = next(f for f in page.frames if f.url.endswith('/inner'))
    def shot(sel, name):
        if shots: pg.query_selector(sel).screenshot(path=f'{shots}/{name}')
    pg.wait_for_selector('#house [data-h=use]', timeout=15000)
    for d in pg.query_selector_all('details.sec'): d.evaluate('d => d.open = true')
    pg.wait_for_function("document.querySelectorAll('#emChannel option').length >= 4", timeout=20000)
    # recordings are part of Advanced (Settings → Features), and the Settings cards start closed
    pg.click('#fAdvanced'); pg.wait_for_selector('#card-web', state='visible', timeout=10000)
    for h in pg.query_selector_all('#sec-set [data-foldwrap].folded > .foldh'):
        if h.is_visible(): h.click()
    pg.select_option('#emChannel', 'sum'); pg.click('#saveMeter')
    # a plug to be the answer key, and a recording
    pg.fill('#shellyAdd', f'127.0.0.1:{int(port) + 2}'); pg.click('#addShelly')
    pg.click('#recStart')
    pg.wait_for_selector('#pat [data-name]', timeout=200000)
    pg.click('#pat [data-name]'); pg.fill('#pat input.form-control', 'Heater'); pg.click('#pat [data-doname]')
    pg.wait_for_selector('#recentBtn', state='visible', timeout=200000); pg.click('#recentBtn')
    for _ in range(200):  # the newest four show; the rest after "Show all"
        if pg.query_selector('#recent [data-right]'): break
        if pg.query_selector('#recent [data-recentmore]') and 'Show all' in pg.inner_text('#recent [data-recentmore]'): pg.click('#recent [data-recentmore]')
        time.sleep(.5)
    check('Refine its guesses lists a recognised switch', 'Heater' in pg.inner_text('#recent'))
    shot('#recent', 'recent.png')
    before = len(pg.query_selector_all('#recent [data-answered]'))
    pg.click('#recent [data-right]'); pg.wait_for_function(f"document.querySelectorAll('#recent [data-answered]').length > {before}", timeout=10000)
    check('Right: marked answered', True)
    pg.click('#recent [data-right] + [data-wrong]'); pg.wait_for_selector('#recent select[data-answer]')
    time.sleep(6)
    check('the choice stays open through a refresh', pg.query_selector('#recent select[data-answer]') is not None)
    pg.select_option('#recent select[data-answer]', '')
    pg.wait_for_function(f"document.querySelectorAll('#recent [data-answered]').length > {before + 1}", timeout=10000)
    check('Wrong → none of these: saved', True)
    pg.wait_for_timeout(230000)
    pg.click('#appl [data-edit]:not([data-edit="__other__"])'); pg.wait_for_selector('#appl .edit')
    pg.evaluate("document.querySelector('#appl details.recog').open = true")
    pg.wait_for_selector('#appl [data-forgetcircuit]', timeout=10000)
    check('Edit shows the circuit', 'CT clamp 1' in pg.inner_text('#appl .edit'))
    shot('#appl .edit', 'edit.png')
    pg.click('#appl [data-forgetcircuit]'); time.sleep(1)
    pg.click('#appl .edit [data-cancel]')
    pg.click('#recStop'); pg.wait_for_selector('[data-recscore]', timeout=10000)
    pg.click('[data-recscore]'); pg.wait_for_selector('[data-score]:has-text("switches"), [data-score]:has-text("Not enough")', timeout=60000)
    check('Check recognition shows a result', True)
    shot('[data-score]', 'score.png')
    pg.set_input_files('#impFile', f'{files}/month.json'); pg.click('.ask [data-askok]')
    pg.click('#summary button[data-days="365"]'); pg.wait_for_function("document.querySelectorAll('#summary .ebars i').length === 12", timeout=20000)
    check('Year: a bar for each of 12 months', True)
    shot('#summary', 'year.png')
    pg.click('#summary button[data-days="7"]'); pg.click('#summary [data-etab="appl"]'); pg.wait_for_function("document.querySelectorAll('#summary .ebars i').length === 7", timeout=10000)
    check('Week: 7 bars, compared with the week before', 'vs last week' in pg.inner_text('#summary'))
    shot('#summary', 'week.png')
    page.set_viewport_size({'width': 390, 'height': 800}); time.sleep(1)
    check('fits a phone', pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'))
    check('no page errors', not errors)
    b.close()
print(n, 'checks passed')
