#!/usr/bin/env python3
"""Files of the shared part of the app, from one list (sw.js for the code, datastore.js for the data).

  app_files.py copy DEST                              code and data inside an app
  app_files.py identity DEST ios|android CHANNEL SHA  build.js, code-bundle.json, update-key.txt
  app_files.py pack OUT CHANNEL [--version N]         code update to publish (then signed)

The code update is a list of files with their SHA-256: each file is published once under its own
SHA-256, so a phone downloads only those that changed.
"""
import base64
import hashlib
import json
import pathlib
import re
import shutil
import sys
import time

ROOT = pathlib.Path(__file__).resolve().parent.parent
# Version of the messages between page and app: +1 when the page needs something new from the
# installed app (ios/Sources/CodeUpdate.swift and android CodeUpdate.java: BRIDGE).
BRIDGE = 1
# What the installed build says of itself: never replaced by a code update.
OWN = {'build.js'}
SAFE = re.compile(r'^[a-z0-9][a-zA-Z0-9_-]*(/[a-zA-Z0-9][a-zA-Z0-9_-]*)*(\.[a-z0-9-]+)+$')


def names(file, constant):
    text = (ROOT / file).read_text()
    found = re.search(r'const ' + constant + r'=(\[[^\]]*\])', text)
    return [f.removeprefix('./') for f in json.loads(found[1].replace("'", '"')) if f != './']


def code():
    return names('sw.js', 'CORE') + ['sw.js']


def data():
    return names('datastore.js', 'DATASETS')


def sha256(content):
    return hashlib.sha256(content).hexdigest()


def updatable():
    files = [f for f in code() if f not in OWN and f != 'sw.js']
    for f in files:
        assert SAFE.match(f), f
    return files


def check_catalog():
    """The catalog matches the counts and digest written by scripts/import_mappe.py."""
    original = (ROOT / 'official-routes.json').read_bytes()
    evidence = json.loads((ROOT / 'academy-evidence.json').read_text())
    routes = json.loads(original) + json.loads((ROOT / 'academy-supplemental-routes.json').read_text())
    catalog = evidence['catalog']
    assert len(routes) == len({r['id'] for r in routes}) == len(evidence['routes']) == catalog['total']
    assert {c: sum(r['category'] == c for r in routes) for c in catalog['categories']} == catalog['categories']
    assert sha256(original) == evidence['originalCatalogSHA256']
    print('Catalogo GPX:', catalog['total'], 'percorsi', catalog['categories'])


def copy(dest):
    check_catalog()
    for f in code() + data():
        (dest / f).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / f, dest / f)
    print(f'{dest}: {len(code())} file di codice, {len(data())} di dati')


def identity(dest, platform, channel, sha):
    assert platform in ('ios', 'android') and channel in ('preview', 'beta')
    lines = [f'window.LINEAPILOT_BRIDGE={BRIDGE};']
    if sha:
        lines.append(f"window.LINEAPILOT_BUILD_TAG='{platform}-{channel}-{sha[:12]}';")
    (dest / 'build.js').write_text('\n'.join(lines) + '\n')
    (dest / 'code-bundle.json').write_text(json.dumps({
        'channel': channel, 'version': int(time.time()), 'bridge': BRIDGE,
        'files': {f: sha256((dest / f).read_bytes()) for f in updatable()}}, separators=(',', ':')) + '\n')
    shutil.copyfile(ROOT / 'update-key.txt', dest / 'update-key.txt')


def pack(out, channel, version=None):
    """OUT/<channel>/manifest.json (to sign) and OUT/<channel>/files/<sha256>."""
    assert channel in ('preview', 'beta')
    folder = out / channel / 'files'
    folder.mkdir(parents=True, exist_ok=True)
    files = {}
    for f in updatable():
        content = (ROOT / f).read_bytes()
        files[f] = {'sha256': sha256(content), 'size': len(content)}
        (folder / files[f]['sha256']).write_bytes(content)
    manifest = {'app': 'lineapilot', 'format': 1, 'channel': channel, 'version': version or int(time.time()),
                'bridge': BRIDGE, 'files': files}
    (out / channel / 'manifest.json').write_text(json.dumps(manifest, separators=(',', ':'), sort_keys=True))
    print(f"{channel}: versione {manifest['version']}, {len(files)} file, {sum(f['size'] for f in files.values()) // 1024} KB")


def seal(out, channel, signature):
    """manifest and signature in one file: they can never be read from two different versions."""
    folder = out / channel
    manifest = folder / 'manifest.json'
    (folder / 'update.json').write_text(json.dumps({
        'manifest': base64.b64encode(manifest.read_bytes()).decode(),
        'signature': base64.b64encode(signature.read_bytes()).decode()}) + '\n')
    manifest.unlink()


if __name__ == '__main__':
    command, where, *rest = sys.argv[1:]
    path = pathlib.Path(where)
    if command == 'copy':
        copy(path)
    elif command == 'identity':
        identity(path, *rest)
    elif command == 'pack':
        pack(path, rest[0], int(rest[2]) if '--version' in rest else None)
    elif command == 'seal':
        seal(path, rest[0], pathlib.Path(rest[1]))
    else:
        sys.exit(__doc__)
