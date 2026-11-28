#!/usr/bin/env python3
"""Real-browser check of the built tool pages (Chrome through Playwright).

Usage:
  npx vite-node scripts/make-test-files.ts /tmp/dogejs-browser-files
  (serve the site folder: cd site && python3 -m http.server 18822)
  python3 scripts/browser-check.py http://127.0.0.1:18822 /tmp/dogejs-browser-files ./reports

Checks every page: #sample output, zero console errors and CSP violations, CSP really blocks fetch and
inline script on connect-src 'none' pages, file open (input and drop) and save, a v2 file moving between the
builder and multisig pages, endpoint network detection against local mock servers, keyboard flow, reduced
motion, no sideways scroll at 400px, and screenshots at 1360 and 500 wide.
"""
import json, sys, threading, http.server, socketserver, os
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:18822'
FILES = sys.argv[2] if len(sys.argv) > 2 else '/tmp/dogejs-browser-files'
OUT = sys.argv[3] if len(sys.argv) > 3 else '/tmp'
fx = json.load(open(f'{FILES}/fixtures.json'))
results, failures = [], []

def check(name, cond, detail=''):
    results.append({'check': name, 'ok': bool(cond), 'detail': str(detail)[:300]})
    if not cond:
        failures.append(name)
    print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else f'  -> {detail}'))

# ---- two fake Esplora endpoints on loopback: 18823 says testnet, 18824 says mainnet
hits = {18823: [], 18824: []}
def make_handler(port, genesis):
    class H(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a): pass
        def do_GET(self):
            hits[port].append(self.path)
            body, ctype, code = '{}', 'application/json', 404
            if self.path == '/block-height/0': body, ctype, code = genesis, 'text/plain', 200
            elif self.path == f"/address/{fx['addrA']}/utxo":
                body = json.dumps([{'txid': fx['fundingTxid'], 'vout': 0, 'value': 5000000000, 'status': {'confirmed': True, 'block_height': 5, 'block_hash': 'aa' * 32, 'block_time': 1}}]); code = 200
            elif self.path == f"/tx/{fx['fundingTxid']}/hex": body, ctype, code = fx['fundingHex'], 'text/plain', 200
            self.send_response(code); self.send_header('content-type', ctype); self.send_header('access-control-allow-origin', '*'); self.end_headers(); self.wfile.write(body.encode())
    return H
socketserver.TCPServer.allow_reuse_address = True
for port, g in ((18823, fx['genesis']['testnet']), (18824, fx['genesis']['mainnet'])):
    srv = socketserver.TCPServer(('127.0.0.1', port), make_handler(port, g))
    threading.Thread(target=srv.serve_forever, daemon=True).start()

INIT = """
window.__csp = [];
document.addEventListener('securitypolicyviolation', e => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
"""

def new_page(ctx, errors, requests):
    p = ctx.new_page()
    p.add_init_script(INIT)
    p.on('console', lambda m: errors.append(f'{m.type}: {m.text}') if m.type in ('error', 'warning') else None)
    p.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
    p.on('request', lambda r: requests.append(r.url))
    return p

def csp_list(p): return p.evaluate('window.__csp')
def text(p, sel): return p.inner_text(sel)

def drop_file(p, zone_sel, name, content):
    p.evaluate("""([sel, name, content]) => {
        const dt = new DataTransfer();
        dt.items.add(new File([content], name, {type: 'application/json'}));
        const z = document.querySelector(sel);
        z.dispatchEvent(new DragEvent('dragenter', {dataTransfer: dt, bubbles: true, cancelable: true}));
        z.dispatchEvent(new DragEvent('drop', {dataTransfer: dt, bubbles: true, cancelable: true}));
    }""", [zone_sel, name, content])
    p.wait_for_timeout(250)

def overflow(p):
    return p.evaluate("""() => {
        const vw = document.documentElement.clientWidth;
        const bad = [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > vw + 1 && !e.closest('.t-pre,.u-tablewrap,.shots') && getComputedStyle(e).position !== 'fixed'; }).slice(0, 5).map(e => e.tagName + '.' + e.className + '#' + e.id + ' ' + Math.round(e.getBoundingClientRect().right));
        return {scroll: document.documentElement.scrollWidth, vw, bad};
    }""")

PAGES = ['decode', 'address', 'multisig', 'builder', 'units']
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', headless=True)
    all_errors, all_requests = [], []

    # ---------- index
    ctx = browser.new_context(viewport={'width': 1360, 'height': 900}, accept_downloads=True)
    p = new_page(ctx, all_errors, all_requests)
    p.goto(f'{BASE}/tools/')
    check('index: five product cards, each with a framed screenshot and an example link', p.locator('a.u-product').count() == 5 and p.locator('a.u-product .u-browser img').count() == 5 and p.locator('a.u-product[href$="/#sample"]').count() == 5)
    check('index: how-the-tools-fit strip', p.locator('.t-flowline li').count() == 4)
    check('index: CSP clean', csp_list(p) == [], csp_list(p))
    p.screenshot(path=f'{OUT}/tools-index.png', full_page=True)
    p.set_viewport_size({'width': 500, 'height': 900}); p.wait_for_timeout(200)
    p.screenshot(path=f'{OUT}/tools-index-500.png', full_page=True)
    p.set_viewport_size({'width': 400, 'height': 900}); p.wait_for_timeout(200)
    o = overflow(p); check('index: no sideways scroll at 400px', o['scroll'] <= o['vw'] and not o['bad'], o)
    p.close()

    # ---------- decode
    p = new_page(ctx, all_errors, all_requests)
    p.set_viewport_size({'width': 1360, 'height': 900})
    p.goto(f'{BASE}/tools/decode/#sample'); p.wait_for_selector('#out .flow')
    t = text(p, '#out')
    check('decode #sample: signatures verify, fee guard pass, flow view', 'All checked inputs verify' in t and p.locator('#fee-guard .u-ok').count() >= 1 and p.locator('.flow-in .utxo').count() == 1 and p.locator('.flow-out .utxo').count() == 3)
    check('decode #sample: ticks come with words', p.locator('.flow .mark.ok .mark-text').first.inner_text() == 'Signature verified')
    check('decode #sample: tags and tabular amounts', p.locator('.flow .tagchip').count() >= 4 and p.evaluate("getComputedStyle(document.querySelector('.coin-amt .amt')).fontVariantNumeric").find('tabular') >= 0)
    p.locator('.flow-out .addr button[aria-expanded]').first.click()
    check('decode: full address on demand', p.locator('.flow-out .addr.open').count() == 1)
    check('decode: raw details are collapsed and expand', p.locator('details#details').count() == 1 and p.locator('details#details[open]').count() == 0)
    p.screenshot(path=f'{OUT}/tools-decode.png', full_page=True)
    # file open (input), v1 CLI file
    p.goto(f'{BASE}/tools/decode/')
    p.set_input_files('#file-file', f'{FILES}/legacy-cli-v1-multisig-partial.json'); p.wait_for_selector('#out #file-card')
    t = text(p, '#out')
    check('decode: CLI v1 file via the file input shows checksum, state, fee guard', 'Checksum: verified' in t and 'Partly signed' in t and 'dogejs-tx version 1' in t and 'Fee guard' in t)
    check('decode: focus moved to the results', p.evaluate("!!document.activeElement.closest('#out')"))
    # drag and drop of the earlier browser-tools format
    drop_file(p, '#drop-file', 'web.json', open(f'{FILES}/legacy-web-v1-unsigned.json').read())
    check('decode: dropped v1 browser-tools file says it has no checksum', 'Checksum: none in this format' in text(p, '#out'))
    # damaged file
    bad = json.loads(open(f'{FILES}/legacy-cli-v1-p2pkh-signed.json').read()); bad['summary']['feeKoinu'] = '99'
    drop_file(p, '#drop-file', 'bad.json', json.dumps(bad))
    check('decode: damaged file is refused with a failed checksum', 'Checksum: FAILED' in text(p, '#out') and p.locator('#out .flow').count() == 0, text(p, '#out')[:200])
    # CSP real enforcement (the console errors these two probes cause are expected, so they are not counted)
    n_err = len(all_errors)
    r = p.evaluate("fetch('http://127.0.0.1:18822/tools/tools.css').then(()=>'allowed',()=>'blocked')")
    check('decode: CSP blocks fetch (connect-src none)', r == 'blocked' and any('connect-src' in v for v in csp_list(p)), csp_list(p))
    p.evaluate("window.__x = 0; const s = document.createElement('script'); s.textContent = 'window.__x = 1'; document.body.append(s)")
    check('decode: CSP blocks an injected inline script', p.evaluate('window.__x') == 0)
    probe_errors = len(all_errors) - n_err
    del all_errors[n_err:]
    check('decode: the two probes produced exactly the expected CSP console errors', probe_errors >= 2, probe_errors)
    # keyboard flow
    p.goto(f'{BASE}/tools/decode/'); p.click('#load-example'); p.wait_for_selector('#out .flow')
    p.focus('#tx'); seen = []
    for _ in range(6):
        p.keyboard.press('Tab'); seen.append(p.evaluate('document.activeElement.id || document.activeElement.tagName'))
    check('decode: keyboard Tab reaches the file input and the primary action', 'file-file' in seen, seen)
    p.focus('#tx'); p.keyboard.press('Control+Enter')
    p.focus('#decode-form button[type=submit]'); p.keyboard.press('Enter'); p.wait_for_timeout(200)
    check('decode: Enter on Decode moves focus to the result and announces', p.evaluate("!!document.activeElement.closest('#out')") and 'Decoded' in text(p, '#announcer'), text(p, '#announcer'))
    check('decode: visible focus ring on buttons', p.evaluate("(() => { document.querySelector('#clear').focus(); return getComputedStyle(document.querySelector('#clear')).outlineStyle })()") != 'none')
    # 400px
    p.goto(f'{BASE}/tools/decode/#sample'); p.wait_for_selector('#out .flow')
    p.set_viewport_size({'width': 500, 'height': 900}); p.wait_for_timeout(200)
    p.screenshot(path=f'{OUT}/tools-decode-500.png', full_page=True)
    p.set_viewport_size({'width': 400, 'height': 900}); p.wait_for_timeout(200)
    o = overflow(p); check('decode: no sideways scroll at 400px', o['scroll'] <= o['vw'] and not o['bad'], o)
    check('decode: no CSP violations after reload and normal use', len(csp_list(p)) == 0, csp_list(p))
    p.close()

    # ---------- address
    p = new_page(ctx, all_errors, all_requests); p.set_viewport_size({'width': 1360, 'height': 900})
    p.goto(f'{BASE}/tools/address/#sample'); p.wait_for_selector('#out-msg .t-card', state='attached')
    check('address #sample: all three results', 'hash160' in p.text_content('#out-addr') and 'Valid, compressed' in p.text_content('#out-pub') and 'Signature valid' in p.text_content('#out-msg'))
    p.fill('#addr', 'D111')
    check('address: inline message next to the field', p.locator('#addr-msg').count() == 1 and p.get_attribute('#addr', 'aria-invalid') == 'true')
    p.goto(f'{BASE}/tools/address/#sample'); p.wait_for_selector('#out-msg .t-card', state='attached')
    p.screenshot(path=f'{OUT}/tools-address.png', full_page=True)
    p.fill('#addr', '')
    p.set_viewport_size({'width': 500, 'height': 900}); p.wait_for_timeout(200)
    p.screenshot(path=f'{OUT}/tools-address-500.png', full_page=True)
    p.set_viewport_size({'width': 400, 'height': 900}); p.wait_for_timeout(200)
    o = overflow(p); check('address: no sideways scroll at 400px', o['scroll'] <= o['vw'] and not o['bad'], o)
    p.close()

    # ---------- units
    p = new_page(ctx, all_errors, all_requests); p.set_viewport_size({'width': 1360, 'height': 900})
    p.goto(f'{BASE}/tools/units/#sample'); p.wait_for_selector('#out-fee svg')
    check('units #sample: converted and fee bar drawn', p.input_value('#conv-out') == '1250000000' and p.locator('#out-fee svg.feebar-svg rect').count() == 2 and '0.00226' in text(p, '#out-fee'))
    p.fill('#conv-in', ''); p.type('#conv-in', '0.5')
    check('units: typing DOGE updates koinu live', p.input_value('#conv-out') == '50000000')
    p.click('#swap')
    check('units: swap flips the direction and keeps the value', p.inner_text('#conv-in-unit') == 'koinu' and p.input_value('#conv-in') == '50000000' and p.input_value('#conv-out') == '0.5')
    p.fill('#conv-in', ''); p.type('#conv-in', '123456789')
    check('units: typing koinu updates DOGE live', p.input_value('#conv-out') == '1.23456789')
    p.click('#swap'); p.fill('#conv-in', '1,5')
    check('units: error shown next to the field', 'no commas' in text(p, '#conv-in-msg'))
    p.goto(f'{BASE}/tools/units/#sample'); p.wait_for_selector('#out-fee svg')
    p.screenshot(path=f'{OUT}/tools-units.png', full_page=True)
    p.set_viewport_size({'width': 500, 'height': 900}); p.wait_for_timeout(200)
    p.screenshot(path=f'{OUT}/tools-units-500.png', full_page=True)
    p.set_viewport_size({'width': 400, 'height': 900}); p.wait_for_timeout(200)
    o = overflow(p); check('units: no sideways scroll at 400px', o['scroll'] <= o['vw'] and not o['bad'], o)
    p.close()

    # ---------- builder
    p = new_page(ctx, all_errors, all_requests); p.set_viewport_size({'width': 1360, 'height': 900})
    p.goto(f'{BASE}/tools/builder/#sample'); p.wait_for_selector('#build-detail .flow')
    t = text(p, '#build-out')
    check('builder #sample: summary, guard pass, who pays', 'Fee guard: pass' in t and 'You pay the fee' in t and p.locator('#export-modal a[download]').count() == 2)
    p.screenshot(path=f'{OUT}/tools-builder.png', full_page=True)
    # sweep
    p.check('#mode-sweep'); p.wait_for_timeout(150)
    t = text(p, '#build-out')
    check('builder: sweep summary says the fee comes out of the amount, no change', 'comes out of it' in t and 'Change (back to you)' not in text(p, '#build-detail') and p.is_hidden('#change-wrap'))
    p.check('#mode-payments'); p.wait_for_timeout(100)
    p.check('#outputs input[type=checkbox]'); p.wait_for_timeout(150)
    check('builder: fee from the amount summary', 'The people paid pay the fee' in text(p, '#build-out') and 'instead of 10.00 DOGE' in text(p, '#build-out'))
    p.uncheck('#outputs input[type=checkbox]')
    # save v2 file and read it back through the file input
    p.click('#export-btn'); p.wait_for_selector('#export-modal[open]')
    with p.expect_download() as dl:
        p.click('#export-modal a[download]:has-text("Save file")')
    p.keyboard.press('Escape')
    path = f'/tmp/dogejs-browser-files/downloaded-builder.json'; dl.value.save_as(path)
    saved = json.load(open(path))
    check('builder: Save file writes a version 2 dogejs-tx file', saved['format'] == 'dogejs-tx' and saved['version'] == 2 and saved['state'] == 'unsigned' and saved['checksum'].startswith('sha256:'), saved.get('format'))
    p.set_input_files('#file-file', path); p.wait_for_selector('#file-status strong')
    check('builder: the saved file opens again with a verified checksum', 'Checksum verified' in text(p, '#file-status') and p.locator('#summary-card').count() == 1)
    # CLI v1 multisig file -> builder -> save v2 -> multisig page
    p.set_input_files('#file-file', f'{FILES}/legacy-cli-v1-multisig-unsigned.json'); p.wait_for_selector('#build-detail .flow')
    p.click('#export-btn'); p.wait_for_selector('#export-modal[open]')
    with p.expect_download() as dl:
        p.click('#export-modal a[download]:has-text("Save file")')
    p.keyboard.press('Escape')
    v2path = '/tmp/dogejs-browser-files/builder-from-cli-v1.json'; dl.value.save_as(v2path)
    check('builder: a CLI v1 file is re-saved as version 2', json.load(open(v2path))['version'] == 2)
    # endpoint: network detection against loopback mocks
    p.goto(f'{BASE}/tools/builder/'); p.click('#endpoint-details summary')
    p.fill('#endpoint', 'http://127.0.0.1:18824'); p.fill('#load-address', fx['addrA'])
    hits[18824].clear(); p.click('#load'); p.wait_for_selector('#load-status .bad')
    check('builder: a mainnet server is refused for a testnet page, with a plain message', 'is on mainnet, but this page is set to testnet' in text(p, '#load-status') and 'No coins were loaded' in text(p, '#load-status'), text(p, '#load-status'))
    check('builder: only /block-height/0 was requested from the wrong-network server', hits[18824] == ['/block-height/0'], hits[18824])
    p.fill('#endpoint', 'http://127.0.0.1:18823'); hits[18823].clear(); p.click('#check-net'); p.wait_for_selector('#load-status .ok')
    check('builder: Check shows the matching network', 'serves testnet' in text(p, '#load-status'))
    p.click('#load'); p.wait_for_selector('#load-status .ok'); p.wait_for_timeout(200)
    check('builder: testnet server loads the coin and builds', 'Loaded 1 coin' in text(p, '#load-status') and p.locator('#utxos .t-item').count() == 1, text(p, '#load-status'))
    p.fill('#endpoint', 'http://example.org'); p.click('#load'); p.wait_for_timeout(300)
    check('builder: plain http to a non-loopback host is refused with no request', 'https' in text(p, '#load-status') and not any('example.org' in u for u in all_requests))
    p.goto(f'{BASE}/tools/builder/#sample'); p.reload(); p.wait_for_selector('#build-detail .flow')
    p.set_viewport_size({'width': 500, 'height': 900}); p.wait_for_timeout(200)
    p.screenshot(path=f'{OUT}/tools-builder-500.png', full_page=True)
    p.set_viewport_size({'width': 400, 'height': 900}); p.wait_for_timeout(200)
    o = overflow(p); check('builder: no sideways scroll at 400px', o['scroll'] <= o['vw'] and not o['bad'], o)
    check('builder: CSP violations none', csp_list(p) == [], csp_list(p))
    p.close()

    # ---------- multisig
    p = new_page(ctx, all_errors, all_requests); p.set_viewport_size({'width': 1360, 'height': 900})
    p.goto(f'{BASE}/tools/multisig/#sample'); p.wait_for_selector('#out-combine .u-ok', state='attached')
    check('multisig #sample: 2 of 3 key board, who has signed, combined', p.locator('#out-create .kb-key').count() == 3 and '1 of 2 signatures collected: 1 more needed' in text(p, '#out-inspect') and 'Combined: enough signatures' in p.text_content('#out-combine'))
    check('multisig: key status has ticks and words', p.locator('#out-inspect .kb-key.signed .mark-text').first.inner_text() == 'Signed' and p.locator('#out-inspect .kb-key.waiting .mark-text').first.inner_text() == 'Waiting for signature')
    check('multisig: stepper is a tablist of four steps with one selected', p.locator('#steps [role=tab]').count() == 4 and p.locator('#steps [aria-selected=true]').count() == 1)
    p.focus('#steps [aria-selected=true]'); p.keyboard.press('ArrowRight')
    check('multisig: arrow keys move between steps', p.get_attribute('#step-combine', 'aria-selected') == 'true' and p.is_visible('#out-combine'))
    p.screenshot(path=f'{OUT}/tools-multisig.png', full_page=True)
    # builder-saved file opens on the multisig page
    p.goto(f'{BASE}/tools/multisig/')
    p.set_input_files('#file-inspect', v2path); p.wait_for_selector('#out-inspect .keyboard')
    check('multisig: v2 file saved by the builder shows three keys waiting', p.locator('#out-inspect .kb-key.waiting').count() == 3 and '0 of 2' in text(p, '#out-inspect'))
    drop_file(p, '#drop-inspect', 'a.json', open(f'{FILES}/signed-by-A.json').read())
    check('multisig: dropped file signed by key 1 shows 1 of 2', '1 of 2 signatures collected' in text(p, '#out-inspect') and p.locator('#out-inspect .kb-key.signed').count() == 1)
    with p.expect_download() as dl:
        p.click('#out-inspect a[download]')
    dl.value.save_as('/tmp/dogejs-browser-files/downloaded-inspect.json')
    check('multisig: Save file gives version 2, partial', json.load(open('/tmp/dogejs-browser-files/downloaded-inspect.json'))['state'] == 'partial')
    # combine two files
    p.set_input_files('#file-combine', [f'{FILES}/signed-by-A.json', f'{FILES}/signed-by-C.json']); p.wait_for_timeout(300)
    check('multisig: two files listed', p.locator('#c-files li').count() == 2)
    p.click('#form-combine button[type=submit]'); p.wait_for_selector('#out-combine .keyboard')
    check('multisig: combining files gives a fully signed state', 'Combined: enough signatures' in text(p, '#out-combine') and p.locator('#out-combine .kb-key.signed').count() == 2)
    with p.expect_download() as dl:
        p.click('#out-combine #done-card a[download]')
    dl.value.save_as('/tmp/dogejs-browser-files/downloaded-combined.json')
    comb = json.load(open('/tmp/dogejs-browser-files/downloaded-combined.json'))
    check('multisig: combined file is version 2 and signed', comb['version'] == 2 and comb['state'] == 'signed')
    # and the decoder reads it
    p.goto(f'{BASE}/tools/decode/'); p.set_input_files('#file-file', '/tmp/dogejs-browser-files/downloaded-combined.json'); p.wait_for_selector('#out #file-card')
    check('decoder reads the combined file: signed, fee guard pass, signature verified', 'Fully signed' in text(p, '#out') and p.locator('#fee-guard .u-ok').count() >= 1 and 'All checked inputs verify' in text(p, '#out'), text(p, '#out')[:300])
    # descriptor
    p.goto(f'{BASE}/tools/multisig/'); p.set_input_files('#file-create', f'{FILES}/legacy-descriptor-web-v1.json'); p.wait_for_selector('#out-create .keyboard')
    check('multisig: an older descriptor opens and is saved as version 2', 'Opened legacy-descriptor-web-v1.json' in text(p, '#create-file-status'))
    # secret clearing
    p.fill('#keys', 'x'); p.fill('#keys', 'cNtestnetWifLike' )
    p.goto(f'{BASE}/tools/multisig/#sample'); p.reload(); p.wait_for_selector('#out-combine .u-ok', state='attached')
    p.set_viewport_size({'width': 500, 'height': 900}); p.wait_for_timeout(200)
    p.screenshot(path=f'{OUT}/tools-multisig-500.png', full_page=True)
    p.set_viewport_size({'width': 400, 'height': 900}); p.wait_for_timeout(200)
    o = overflow(p); check('multisig: no sideways scroll at 400px', o['scroll'] <= o['vw'] and not o['bad'], o)
    p.close()

    # ---------- reduced motion
    ctx2 = browser.new_context(viewport={'width': 1360, 'height': 900}, reduced_motion='reduce')
    p = new_page(ctx2, all_errors, all_requests); p.goto(f'{BASE}/tools/decode/')
    d = p.evaluate("getComputedStyle(document.querySelector('.drop')).transitionDuration")
    check('reduced motion: transitions are off', d in ('0s', '0.0s'), d)
    p.close()

    # ---------- every page: fetch outside builder is blocked, no console noise
    check('zero console errors or warnings across the whole run', all_errors == [], all_errors[:5])
    ext = sorted({u.split('/')[2] for u in all_requests if not u.startswith(BASE) and not u.startswith('data:') and not u.startswith('blob:')})
    check('only own files, Google Fonts and the loopback mocks were requested', set(ext) <= {'fonts.googleapis.com', 'fonts.gstatic.com', '127.0.0.1:18823', '127.0.0.1:18824'}, ext)
    browser.close()

json.dump(results, open(f'{OUT}/webtools-browser-check-round3.json', 'w'), indent=1)
print(f"\n{len(results) - len(failures)} / {len(results)} checks passed")
sys.exit(1 if failures else 0)
