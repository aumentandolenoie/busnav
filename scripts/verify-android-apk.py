#!/usr/bin/env python3
"""Check actual APK resources, all GPX, voice coverage and native map runtime."""
import hashlib,json,pathlib,sys,zipfile
path=pathlib.Path(sys.argv[1] if len(sys.argv)>1 else 'android/app/build/outputs/apk/debug/app-debug.apk')
with zipfile.ZipFile(path) as z:
    assert z.testzip() is None
    original=open('official-routes.json','rb').read();extra=open('academy-supplemental-routes.json','rb').read()
    index=json.loads(z.read('assets/catalog-index.json'));total=index['total']
    assert len(json.loads(original))+len(json.loads(extra))==total
    assert index['source']==json.loads(z.read('assets/catalog-geometry.json'))['source']==hashlib.sha256(original+b'\0'+extra).hexdigest()
    coverage=json.loads(z.read('assets/road-guidance/coverage.json'))
    assert len(coverage['routes'])==total
    assert coverage['gpxSHA256']==hashlib.sha256(original+b'\0'+extra).hexdigest()
    for route in coverage['routes']:
        if route['status'] in ('validated','partial'):assert z.getinfo('assets/road-guidance/'+str(route['id'])+'.json').file_size>0
    assert any(n.startswith('lib/arm64-v8a/') and n.endswith('.so') and ('maplibre' in n or 'mbgl' in n) for n in z.namelist()),'Native map runtime missing'
    for name in ['leaflet.js','leaflet.css','leaflet-rotate.js','jszip.js']:assert z.getinfo('assets/vendor/'+name).file_size>0
    html=z.read('assets/index.html').decode();assert 'https://unpkg.com/' not in html and 'https://cdnjs.cloudflare.com/' not in html
    assert z.getinfo('assets/apple-touch-icon.png').file_size>0
print('APK:',total,'GPX, identical validated voice coverage, native map runtime, offline UI and icons verified')
