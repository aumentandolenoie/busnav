#!/usr/bin/env python3
"""Data channel (datastore.js): a data file published on GitHub after the app was built
reaches the app without a new installation, is checked against its git SHA-1, is kept on
the device for the next opening, and a corrupted download is never used.

  python3 tests/datastore-browser.py [chromium|webkit] [--chrome]
"""
import hashlib
import importlib.util
import json
import pathlib
import sys

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('sv', ROOT / 'tests' / 'safari-voice-browser.py')
sv = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sv)
engine = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith('--') else 'chromium'
channel = 'chrome' if '--chrome' in sys.argv else None


def git_sha(data):
    return hashlib.sha1(b'blob %d\0' % len(data) + data).hexdigest()


def main():
    server = sv.serve()
    base = f'http://127.0.0.1:{server.server_address[1]}'
    local = json.loads((ROOT / 'turni-variazioni.json').read_text())
    published = dict(local, updatedAt='2099-01-01T00:00:00+00:00', note='pubblicata dopo la build')
    good = json.dumps(published).encode()
    state = {'raw': good, 'calls': 0}

    def tree():
        entries = [{'path': p, 'type': 'blob', 'sha': git_sha((ROOT / p).read_bytes()), 'size': (ROOT / p).stat().st_size}
                   for p in ('turni.json', 'deviazioni.json', 'stop-fixes.json', 'comuni.json')]
        entries.append({'path': 'turni-variazioni.json', 'type': 'blob', 'sha': git_sha(good), 'size': len(good)})
        return json.dumps({'tree': entries})

    with sync_playwright() as p:
        browser = getattr(p, engine).launch(**({'channel': channel} if channel and engine == 'chromium' else {}))
        # no service worker: its fetches would bypass the stand-in routes on WebKit
        context = browser.new_context(viewport={'width': 390, 'height': 844}, service_workers='block')

        def route(request):
            url = request.request.url
            if url.startswith(base + '/__data/api/main'):
                state['calls'] += 1
                return request.fulfill(status=200, content_type='application/json', body=tree(),
                                       headers={'Access-Control-Allow-Origin': '*'})
            if url.startswith(base + '/__data/raw/turni-variazioni.json'):
                return request.fulfill(status=200, content_type='text/plain', body=state['raw'],
                                       headers={'Access-Control-Allow-Origin': '*'})
            if url.startswith(base):
                return request.continue_()
            if 'leaflet' in url and url.endswith('.js'):
                return request.fulfill(status=200, content_type='application/javascript', body=sv.LEAFLET_STUB)
            return request.abort()
        context.route('**/*', route)
        page = context.new_page()
        errors, logs = [], []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: logs.append(m.text))
        # GitHub stand-in on the test server (WebKit does not intercept every cross-origin fetch)
        page.add_init_script(f"window.LINEAPILOT_DEBUG_DATA=true;window.LINEAPILOT_DATA_RAW='{base}/__data/raw/';window.LINEAPILOT_DATA_API='{base}/__data/api/'")

        # 1. A corrupted download (content not matching the SHA-1) is refused.
        state['raw'] = good[:-2] + b'  '
        page.goto(base + '/index.html')
        sv.all_views(page)
        page.wait_for_function('academy.length>0', timeout=30000)
        assert page.evaluate("DataStore.refresh(true)") == []
        assert page.evaluate("variazioniData&&variazioniData.note") is None

        # 2. The good one is used at once and announced.
        state['raw'] = good
        got = page.evaluate("DataStore.refresh(true)")
        assert got == ['turni-variazioni.json'], (engine, got, [l for l in logs if l.startswith('[data]') or 'Dati' in l])
        page.wait_for_function("variazioniData&&variazioniData.note==='pubblicata dopo la build'", timeout=5000)
        assert page.evaluate("DataStore.refresh(true)") == []          # nothing new the second time

        # 3. Kept on the device: used at the next opening even without network.
        context.unroute('**/*')
        context.route('**/*', lambda r: r.continue_() if r.request.url.startswith(base) else (
            r.fulfill(status=200, content_type='application/javascript', body=sv.LEAFLET_STUB)
            if 'leaflet' in r.request.url and r.request.url.endswith('.js') else r.abort()))
        page.reload()
        sv.all_views(page)
        page.wait_for_function("variazioniData&&variazioniData.note==='pubblicata dopo la build'", timeout=15000)
        status = page.evaluate("DataStore.status()")
        assert any(s['path'] == 'turni-variazioni.json' and s['updated'] for s in status), status
        assert not errors, errors
        browser.close()
    server.shutdown()
    print('Data channel checks passed on', engine)


if __name__ == '__main__':
    main()
