#!/usr/bin/env python3
"""AltStore Classic source of one channel (altstore.json stable, altstore-beta.json Beta).

  scripts/altstore_source.py ios-preview <tag> <download url> <file.ipa> <altstore.json> [ISO date]

Version, build, identifier and permissions are read from the IPA itself: AltStore refuses an
app whose permissions differ from those listed, and offers an update when the first version
of the list is not the one installed. The newest published build always comes first.
"""
import datetime
import json
import pathlib
import plistlib
import sys
import zipfile

RAW = 'https://raw.githubusercontent.com/aumentandolenoie/busnav/main/'
CHANNELS = {
    'ios-preview': {'file': 'altstore.json', 'id': 'app.lineapilot.native', 'name': 'LineaPilot', 'icon': 'icons/icon-512.png',
                    'text': 'Navigazione per autisti: percorsi ufficiali, fermate, turni e deviazioni.'},
    'ios-beta': {'file': 'altstore-beta.json', 'id': 'app.lineapilot.native.beta', 'name': 'LineaPilot Beta', 'icon': 'icons/icon-512-beta.png',
                 'text': 'Versione di prova di LineaPilot: si installa accanto a quella stabile.'},
}
KEEP = 5


def ipa_info(path):
    with zipfile.ZipFile(path) as z:
        plist = [n for n in z.namelist() if n.startswith('Payload/') and n.count('/') == 2 and n.endswith('.app/Info.plist')]
        assert len(plist) == 1, plist
        return plistlib.loads(z.read(plist[0]))


def update(channel, tag, url, ipa, data, date):
    c, info = CHANNELS[channel], ipa_info(ipa)
    assert info['CFBundleIdentifier'] == c['id'], (info['CFBundleIdentifier'], c['id'])
    version = {'version': info['CFBundleShortVersionString'], 'buildVersion': info['CFBundleVersion'], 'date': date,
               'localizedDescription': 'Versione ' + tag.rsplit('-', 1)[-1], 'downloadURL': url,
               'size': pathlib.Path(ipa).stat().st_size, 'minOSVersion': info.get('MinimumOSVersion', '16.0')}
    key = lambda v: (v['version'], v['buildVersion'])
    old = data['apps'][0]['versions'] if data.get('apps') else []
    old = [v for v in old if key(v) != key(version) and v['downloadURL'] != url]
    return {
        'name': c['name'], 'iconURL': RAW + c['icon'], 'tintColor': '#0B63F6',
        'apps': [{
            'name': c['name'], 'bundleIdentifier': c['id'], 'developerName': 'LineaPilot', 'subtitle': 'Navigazione per autisti',
            'localizedDescription': c['text'], 'iconURL': RAW + c['icon'], 'tintColor': '#0B63F6', 'category': 'utilities',
            'versions': [version, *old][:KEEP],
            # Built without signature: no entitlements. Privacy texts are those of the IPA.
            'appPermissions': {'entitlements': [], 'privacy': {k: v for k, v in sorted(info.items()) if k.startswith('NS') and k.endswith('UsageDescription')}},
        }],
        'news': [],
    }


if __name__ == '__main__':
    channel, tag, url, ipa, out = sys.argv[1:6]
    date = sys.argv[6] if len(sys.argv) > 6 else datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    path = pathlib.Path(out)
    data = json.loads(path.read_text()) if path.exists() else {}
    path.write_text(json.dumps(update(channel, tag, url, ipa, data, date), indent=1, ensure_ascii=False) + '\n')
