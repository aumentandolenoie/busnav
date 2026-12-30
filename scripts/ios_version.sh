#!/usr/bin/env bash
# Version of this iOS build, 1.0.<run>: it grows at every build, so AltStore sees the new one.
#   scripts/ios_version.sh "$GITHUB_RUN_NUMBER"   (before xcodegen)
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$1" =~ ^[0-9]+$ ]]
python3 - "$1" <<'PY'
import pathlib, sys
p = pathlib.Path('ios/Sources/Info.plist'); s = p.read_text(); n = sys.argv[1]
for old, new in (('<key>CFBundleShortVersionString</key><string>0.1.0</string>', f'<key>CFBundleShortVersionString</key><string>1.0.{n}</string>'),
                 ('<key>CFBundleVersion</key><string>1</string>', f'<key>CFBundleVersion</key><string>{n}</string>')):
    assert s.count(old) == 1, old
    s = s.replace(old, new)
p.write_text(s)
print('iOS version 1.0.' + n)
PY
