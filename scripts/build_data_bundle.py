#!/usr/bin/env python3
"""data-bundle.json: git blob SHA-1 of every data file packed inside an app build, and when
it was built. datastore.js uses it to tell whether a copy published later on GitHub is newer.

  python3 scripts/build_data_bundle.py <folder of the bundled web app>
"""
import hashlib
import json
import pathlib
import sys
from datetime import datetime, timezone

DATASETS = ['turni.json', 'turni-variazioni.json', 'deviazioni.json', 'stop-fixes.json', 'official-routes.json',
            'academy-supplemental-routes.json', 'academy-evidence.json', 'comuni.json', 'fares/polimetriche-padova.json']


def git_sha(path):
    data = path.read_bytes()
    return hashlib.sha1(b'blob %d\0' % len(data) + data).hexdigest()


def main():
    dest = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '.')
    files = {p: git_sha(dest / p) for p in DATASETS if (dest / p).exists()}
    guidance = {f.stem: git_sha(f) for f in sorted((dest / 'road-guidance').glob('*.json'))}
    out = {'builtAt': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.000Z'), 'files': files, 'guidance': guidance}
    (dest / 'data-bundle.json').write_text(json.dumps(out, separators=(',', ':')) + '\n')
    print(f'data-bundle.json: {len(files)} file di dati, {len(guidance)} istruzioni stradali')


if __name__ == '__main__':
    main()
