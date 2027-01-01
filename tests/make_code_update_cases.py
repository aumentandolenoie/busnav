#!/usr/bin/env python3
"""tests/fixtures/code-update-cases.json: the same story of code updates played by the iPhone and
Android tests (CodeUpdateTests.swift, CodeUpdateTest.java). Keys made here, only for the tests.

  python3 tests/make_code_update_cases.py
"""
import base64
import hashlib
import json
import pathlib
import subprocess
import tempfile

OUT = pathlib.Path(__file__).parent / 'fixtures' / 'code-update-cases.json'


def run(*args, data=None):
    return subprocess.run(args, input=data, capture_output=True, check=True).stdout


def sha(text):
    return hashlib.sha256(text.encode()).hexdigest()


def main():
    with tempfile.TemporaryDirectory() as tmp:
        keys = {}
        for name in ('ours', 'other'):
            keys[name] = f'{tmp}/{name}.pem'
            run('openssl', 'genpkey', '-algorithm', 'EC', '-pkeyopt', 'ec_paramgen_curve:P-256', '-out', keys[name])
        public = base64.b64encode(run('openssl', 'pkey', '-in', keys['ours'], '-pubout', '-outform', 'DER')).decode()
        base = {'index.html': 'pagina 100', 'app.js': 'codice 100', 'style.css': 'stile 100'}
        served = {}

        def update(name, version, files, key='ours', broken=None, **more):
            manifest = {'app': 'lineapilot', 'format': 1, 'channel': 'beta', 'version': version, 'bridge': 1,
                        'files': {p: {'sha256': sha(t), 'size': len(t.encode())} for p, t in files.items()}, **more}
            content = json.dumps(manifest).encode()
            signature = run('openssl', 'dgst', '-sha256', '-sign', keys[key], data=content)
            if broken == 'content':
                content = content.replace(b'"version": ', b'"version":  ')
            served[name] = {'update': json.dumps({'manifest': base64.b64encode(content).decode(), 'signature': base64.b64encode(signature).decode()}),
                            'files': {sha(t): t + ('!' if broken == 'file' else '') for t in files.values()}}

        update('v200', 200, {**base, 'app.js': 'codice 200'})
        update('v300', 300, {**base, 'app.js': 'codice 300', 'nuovo/pezzo.js': 'nuovo 300'})
        update('v400', 400, {**base, 'app.js': 'codice 400'})
        update('v500', 500, {**base, 'app.js': 'codice 200'})
        update('vecchia', 50, {**base, 'app.js': 'codice 50'})
        update('altra-chiave', 900, {**base, 'app.js': 'x'}, key='other')
        update('ritoccata', 900, {**base, 'app.js': 'x'}, broken='content')
        update('file-diverso', 900, {**base, 'app.js': 'x'}, broken='file')
        update('altro-canale', 900, {**base, 'app.js': 'x'}, channel='preview')
        update('app-troppo-vecchia', 900, {**base, 'app.js': 'x'}, bridge=99)
        update('percorso', 900, {**base, '../app.js': 'x'})
        update('identita', 900, {**base, 'build.js': 'x'})

        def state(current, good, nxt, app=None, extra=None):
            step = {'current': current, 'good': good, 'next': nxt}
            if app is not None:
                step['files'] = {'app.js': app, 'style.css': None, 'nuovo/pezzo.js': extra}
            return step

        steps = [
            {'do': 'begin', 'then': state(0, 0, 0, '')},
            # nothing that is not ours, newer and for this app is accepted
            *[{'serve': s, 'do': 'check', 'ready': False, 'then': state(0, 0, 0)} for s in
              ('vecchia', 'altra-chiave', 'ritoccata', 'file-diverso', 'altro-canale', 'app-troppo-vecchia', 'percorso', 'identita', 'assente')],
            # never during a trip
            {'serve': 'v200', 'do': 'check', 'busy': True, 'ready': False, 'then': state(0, 0, 0)},
            # downloaded, used from the next loading, confirmed by the page
            {'serve': 'v200', 'do': 'check', 'ready': True, 'then': state(0, 0, 200, '')},
            {'do': 'check', 'ready': False, 'then': state(0, 0, 200)},
            {'do': 'begin', 'then': state(200, 0, 0, 'codice 200')},
            {'do': 'started', 'then': state(200, 200, 0, 'codice 200')},
            {'do': 'reopen', 'then': state(200, 200, 0, 'codice 200')},
            # a version that does not start: back to the one before, never tried again
            {'serve': 'v300', 'do': 'check', 'ready': True, 'then': state(200, 200, 300)},
            {'do': 'begin', 'then': state(300, 200, 0, 'codice 300', 'nuovo 300')},
            {'do': 'failed', 'then': state(200, 200, 0, 'codice 200')},
            {'do': 'check', 'ready': False, 'then': state(200, 200, 0)},
            # closed twice by the phone before saying it had started
            {'serve': 'v400', 'do': 'check', 'ready': True, 'then': state(200, 200, 400)},
            {'do': 'reopen', 'then': state(400, 200, 0, 'codice 400')},
            {'do': 'reopen', 'then': state(400, 200, 0, 'codice 400')},
            {'do': 'reopen', 'then': state(200, 200, 0, 'codice 200')},
            # an earlier code published again with a new number
            {'serve': 'v500', 'do': 'check', 'ready': True, 'then': state(200, 200, 500)},
            {'do': 'begin', 'then': state(500, 200, 0, 'codice 200')},
            {'do': 'started', 'then': state(500, 500, 0, 'codice 200')},
            # a damaged copy on the phone is not used
            {'do': 'damage', 'then': state(0, 0, 0, '')},
            {'do': 'check', 'ready': True, 'then': state(0, 0, 500)},
            {'do': 'begin', 'then': state(500, 0, 0, 'codice 200')},
            {'do': 'started', 'then': state(500, 500, 0, 'codice 200')},
            # "Torna alla versione installata"
            {'do': 'reset', 'then': state(0, 0, 0, '')},
            {'do': 'check', 'ready': False, 'then': state(0, 0, 0)},
        ]
        OUT.write_text(json.dumps({'key': public, 'bundle': {'channel': 'beta', 'version': 100, 'bridge': 1, 'files': {p: sha(t) for p, t in base.items()}},
                                   'served': served, 'steps': steps}, indent=1, ensure_ascii=False) + '\n')
        print(OUT, len(steps), 'passi')


if __name__ == '__main__':
    main()
