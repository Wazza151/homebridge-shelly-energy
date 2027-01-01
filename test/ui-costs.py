# python3 -I test/ui-costs.py <port> [screenshot-dir] - the cost cards, tips, alerts and recordings in headless Chrome against a
# freshly started test/ui-serve.js, on made-up history. Takes about a minute.
import os, sys, tempfile, time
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
    def text(sel): return pg.inner_text(sel)
    def wait(sel, words, t=20000): pg.wait_for_function('([s, w]) => document.querySelector(s)?.textContent.includes(w)', arg=[sel, words], timeout=t)
    def answer(): pg.wait_for_selector('.ask button.btn-primary, [data-ask] button.btn-primary, .askbox button.btn-primary', timeout=5000).click()
    pg.wait_for_selector('#gauge .gval', timeout=15000)
    pg.evaluate("document.querySelector('#sec-set').open = true; document.querySelector('#sec-today').open = true"); time.sleep(1)
    check('costs are off on a new install', not pg.is_visible('#card-trial') and not pg.is_visible('#lastMonth'))
    for h in pg.query_selector_all('#sec-set [data-foldwrap].folded > .foldh'):
        if h.is_visible(): h.click()
    pg.set_input_files('#impFile', os.path.join(files, 'long.json')); time.sleep(.5)
    pg.evaluate("[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Import').click()")
    wait('#sum-appl', '', 20000); time.sleep(3)
    if not pg.is_checked('#fCosts'): pg.click('#fCosts'); time.sleep(1)
    if not pg.is_checked('#fAlerts'): pg.click('#fAlerts'); time.sleep(1)
    for h in pg.query_selector_all('#sec-set [data-foldwrap].folded > .foldh'):
        if h.is_visible(): h.click()

    # what it cost against the period before
    pg.click('#summary [data-days="7"]'); wait('#summary', 'Last 7 days')
    wait('#summary', "at today's prices"); shot('#summary', 'costs-energy.png')
    check('the last 7 days: what it cost more or less than the 7 before', 'less' in text('#summary') or 'more' in text('#summary'))
    # last month
    wait('#lastMonth', 'Last month'); shot('#lastMonth', 'costs-month.png')
    check('last month in short', 'Best tip now' in text('#lastMonth') and 'At today' in text('#lastMonth'))

    # tips
    wait('#tips', 'run together'); pg.evaluate("document.querySelector('[data-tipsmore]')?.click()"); time.sleep(.5)
    shot('#tips', 'costs-tips.png')
    check('a tip about the dryer and oven', 'The Dryer and Oven often run together' in text('#tips'))
    pg.click('#tips [data-tipdone^="shift:"]'); wait('#outcomes', 'Too soon to say')
    check('"I\'ve done this": watched, and not suggested again meanwhile', 'Run the Dryer in cheaper hours' not in text('#tips') and '0 of 14 days' in text('#outcomes'))
    shot('#outcomes', 'costs-outcome.png')
    pg.click('#outcomes [data-tipundone]'); wait('#tips', 'cheaper hours')

    # another plan
    pg.fill('#qName', 'Other Power'); pg.select_option('#qMode', 'single'); time.sleep(.3)
    pg.fill('#qRate', '0.2'); pg.fill('#qFixed', '1.5'); pg.click('#tryPlan'); wait('#trialOut', 'Last 30 days')
    shot('#card-trial', 'costs-plan.png')
    check('another plan beside the home\'s own', 'Other Power' in text('#trialOut') and ('more' in text('#trialOut') or 'less' in text('#trialOut')))
    check('the home\'s own plan is as it was', pg.input_value('#pMode') == 'tou' and pg.input_value('#pRate') == '0.3')
    pg.select_option('#qMode', 'tou'); time.sleep(.3); pg.click('#trial [data-addper]'); time.sleep(.3)
    check('another rate can be added to it, and taken away', len(pg.query_selector_all('#trial tr[data-per]')) == 1 and pg.input_value('#qName') == 'Other Power')
    pg.click('#trial [data-delper]'); time.sleep(.3)
    check('only on the plan being tried', len(pg.query_selector_all('#trial tr[data-per]')) == 0 and len(pg.query_selector_all('#plan tr[data-per]')) == 1)

    # the power company's own figures
    pg.set_input_files('#useFile', os.path.join(files, 'usage.csv')); wait('#usePreview', 'whole days')
    check('a standard file needs no questions', '21 whole days' in text('#usePreview') and not pg.query_selector('#ucDate'))
    pg.click('#useSave'); wait('#useResult', 'compared'); shot('#card-bill', 'costs-usage.png')
    check('day by day, and when they disagree', '21 days compared' in text('#useResult') and 'between 17:00 and 20:00' in text('#useResult'))
    pg.set_input_files('#useFile', os.path.join(files, 'other.csv')); wait('#usePreview', 'whole days')
    check('another CSV: what was guessed is shown to check', pg.input_value('#ucKwh') == '2' and 'PERSON' not in text('#usePreview')); shot('#usePreview', 'costs-columns.png')
    pg.select_option('#ucKwh', '1'); time.sleep(1); check('and can be corrected', '2,7' in text('#usePreview') or '270' in text('#usePreview') or 'MWh' in text('#usePreview'))
    pg.click('#useCancel'); time.sleep(.3); check('cancelled', text('#usePreview').strip() == '')

    # alerts
    row = '#notify [data-kind="leftMin"]'
    pg.fill(row, '45'); pg.press(row, 'Tab'); wait('#notifyNote', '1 on'); shot('#card-notify', 'costs-alerts.png')
    check('left on: a time for an appliance', pg.input_value(row) == '45')

    # a week's recording
    if not pg.is_checked('#fAdvanced'): pg.click('#fAdvanced'); time.sleep(1)
    pg.click('[data-rec="168"]'); wait('#data', 'Recording since'); check('a week can be recorded', True)
    pg.click('#recStop'); wait('#data', 'Record 7 days')

    # a phone's width: nothing runs off the side
    page.set_viewport_size({'width': 390, 'height': 800}); time.sleep(1)
    wide = pg.evaluate("[...document.querySelectorAll('.card2, #lastMonth, #tips, #summary')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 2).map(e => e.id)")
    check(f'fits a phone {wide}', not wide)
    if shots:
        for s in ['#card-trial', '#card-bill', '#card-notify', '#lastMonth']: shot(s, f'phone-{s[1:]}.png')
    check(f'no errors on the page {errors}', not errors)
    bad = pg.evaluate("window.__toasts.filter(t => t[0] === 'error')")
    check(f'no error messages {bad}', not bad)
    print(f'{n} checks passed'); b.close()
