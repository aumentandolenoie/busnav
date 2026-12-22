#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build/ios
xcodebuild -project ios/LineaPilot.xcodeproj \
  -scheme LineaPilot -configuration Release \
  -destination 'generic/platform=iOS' -sdk iphoneos \
  -derivedDataPath "$PWD/build/ios/DerivedData" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" \
  build > build/ios/xcodebuild.log 2>&1 || {
    tail -n 160 build/ios/xcodebuild.log
    exit 1
  }
APP="$PWD/build/ios/DerivedData/Build/Products/Release-iphoneos/LineaPilot.app"
test -f "$APP/Info.plist"
test -s "$APP/Web/catalog-geometry.json"
test -s "$APP/Web/route-stops.js"
test -s "$APP/Web/route-arrows.js"
test -s "$APP/Web/tickets.js"
test -s "$APP/Web/corsie.js"
test -s "$APP/Web/turni.js"
test -s "$APP/Web/turni.json"
test -s "$APP/Web/fares/polimetriche-padova.json"
rm -rf build/ios/Payload build/ios/LineaPilot-unsigned.ipa
mkdir -p build/ios/Payload
cp -R "$APP" build/ios/Payload/
(cd build/ios && /usr/bin/zip -q -r LineaPilot-unsigned.ipa Payload)
test -s build/ios/LineaPilot-unsigned.ipa
echo "Unsigned device IPA built: build/ios/LineaPilot-unsigned.ipa"


python3 - <<'PYIPA'
import zipfile,plistlib,json,hashlib
p='build/ios/LineaPilot-unsigned.ipa'
with zipfile.ZipFile(p) as z:
    assert z.testzip() is None
    info=plistlib.loads(z.read('Payload/LineaPilot.app/Info.plist'))
    assert info['CFBundleExecutable']=='LineaPilot'
    assert {'UIInterfaceOrientationLandscapeLeft', 'UIInterfaceOrientationLandscapeRight'}.issubset(
        info['UISupportedInterfaceOrientations']
    )
    assert z.getinfo('Payload/LineaPilot.app/LineaPilot').file_size>0
    assert z.getinfo('Payload/LineaPilot.app/Web/catalog-geometry.json').file_size>1000000
    primary=info['CFBundleIcons']['CFBundlePrimaryIcon']
    assert primary['CFBundleIconName']=='AppIcon'
    assert primary['CFBundleIconFiles']
    for name in primary['CFBundleIconFiles']:
        assert any(n.startswith('Payload/LineaPilot.app/'+name) and n.endswith('.png') for n in z.namelist()), name
    assert z.getinfo('Payload/LineaPilot.app/Assets.car').file_size>0
    prefix='Payload/LineaPilot.app/Web/'
    assert z.getinfo(prefix+'apple-touch-icon.png').file_size>0
    assert z.getinfo(prefix+'icons/icon-192.png').file_size>0
    assert z.getinfo(prefix+'icons/icon-512.png').file_size>0
    original=open('official-routes.json','rb').read()
    extra=open('academy-supplemental-routes.json','rb').read()
    index=json.loads(z.read(prefix+'catalog-index.json'))
    total=index['total']
    assert len(json.loads(original))+len(json.loads(extra))==total
    # the points are compared one by one with the source by scripts/build_catalog.py --check
    assert index['source']==json.loads(z.read(prefix+'catalog-geometry.json'))['source']==hashlib.sha256(original+b'\0'+extra).hexdigest()
    coverage=json.loads(z.read(prefix+'road-guidance/coverage.json'))
    assert len(coverage['routes'])==total
    assert coverage['gpxSHA256']==hashlib.sha256(original+b'\0'+extra).hexdigest()
    for route in coverage['routes']:
        if route['status'] in ('validated','partial'):
            assert z.getinfo(prefix+'road-guidance/'+str(route['id'])+'.json').file_size>0
print('IPA payload, executable, plist and bundled official GPX validated')
PYIPA
