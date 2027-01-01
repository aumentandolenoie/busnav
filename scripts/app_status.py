#!/usr/bin/env python3
"""app-status.json: open, closing or closed app, and the minimum version (read by status.js).

  python3 scripts/app_status.py attiva tutte
  python3 scripts/app_status.py in-chiusura tutte --data 2027-06-30 [--messaggio "..."]
  python3 scripts/app_status.py chiusa tutte --conferma CHIUDI [--messaggio "..."]
  python3 scripts/app_status.py versione-minima colleghi --data 2027-01-20 [--messaggio "..."]
  python3 scripts/app_status.py togli-versione-minima colleghi
  python3 scripts/app_status.py togli-avviso-turni tutte   (or metti-avviso-turni)

"versione-minima" is the newest build published now (app-versions.json): the older ones show
"Aggiorna entro il ..." and stop on that day. The web app updates by itself and has none.
"""
import argparse
import datetime
import json
import pathlib
import subprocess

ROOT = pathlib.Path(__file__).resolve().parent.parent
FILE = ROOT / 'app-status.json'
CHANNELS = ('web', 'ios-preview', 'android-preview', 'ios-beta', 'android-beta')
WHERE = {'tutte': CHANNELS, 'colleghi': CHANNELS[:3], 'beta': CHANNELS[3:], 'web': ('web',),
         'iphone': ('ios-preview',), 'android': ('android-preview',)}


def commit_time(tag):
    """Time of the code of a build: that build was packaged after it, the older ones before."""
    out = subprocess.run(['git', 'show', '-s', '--format=%cI', tag.rsplit('-', 1)[1]], cwd=ROOT, check=True, capture_output=True, text=True)
    return datetime.datetime.fromisoformat(out.stdout.strip()).astimezone(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def change(status, action, where, date=None, message='', confirm='', versions=None, today=None, time_of=commit_time):
    today = today or datetime.date.today()
    message = (message or '').strip()
    if len(message) > 600:
        raise SystemExit('Messaggio troppo lungo (massimo 600 caratteri)')
    if action in ('in-chiusura', 'versione-minima'):
        try:
            day = datetime.date.fromisoformat(date or '')
        except ValueError:
            raise SystemExit('Serve la data, scritta come 2027-01-31')
        if day < today:
            raise SystemExit('La data è già passata')
    if action == 'chiusa' and confirm != 'CHIUDI':
        raise SystemExit('Per chiudere l\'app scrivi CHIUDI nel campo di conferma')
    for name in WHERE[where]:
        c = status['channels'][name]
        if action in ('attiva', 'in-chiusura', 'chiusa'):
            c.update(state={'attiva': 'active', 'in-chiusura': 'closing', 'chiusa': 'closed'}[action], message=message)
            c.pop('closesOn', None)
            if action == 'in-chiusura':
                c['closesOn'] = date
        elif action == 'togli-versione-minima':
            c.pop('minimum', None)
        elif action in ('metti-avviso-turni', 'togli-avviso-turni'):
            c['shiftsWarning'] = action == 'metti-avviso-turni'
        elif name != 'web':
            tag = versions[name]['tag']
            c['minimum'] = {'tag': tag, 'builtAfter': time_of(tag), 'from': date, 'message': message}
    status['updatedAt'] = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    return status


def main():
    p = argparse.ArgumentParser()
    p.add_argument('azione', choices=['attiva', 'in-chiusura', 'chiusa', 'versione-minima', 'togli-versione-minima', 'metti-avviso-turni', 'togli-avviso-turni'])
    p.add_argument('dove', choices=list(WHERE))
    p.add_argument('--data')
    p.add_argument('--messaggio', default='')
    p.add_argument('--conferma', default='')
    a = p.parse_args()
    status = change(json.loads(FILE.read_text()), a.azione, a.dove, a.data, a.messaggio, a.conferma,
                    json.loads((ROOT / 'app-versions.json').read_text()))
    FILE.write_text(json.dumps(status, ensure_ascii=False, indent=1) + '\n')
    print(FILE.read_text())


if __name__ == '__main__':
    main()
