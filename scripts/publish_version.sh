#!/usr/bin/env bash
# app-versions.json on main: the newest published build of each channel, read by the apps to
# offer the update (the list of GitHub releases also holds tests and betas).
#   scripts/publish_version.sh ios-preview <tag> LineaPilot-unsigned.ipa [built file.ipa]
# With the built IPA the AltStore source of that channel is updated too.
set -euo pipefail
CHANNEL="$1"; TAG="$2"; ASSET="$3"; IPA="${4:-}"
HERE=$(cd "$(dirname "$0")" && pwd)
SOURCE=altstore.json; [ "$CHANNEL" = ios-beta ] && SOURCE=altstore-beta.json
DIR=$(mktemp -d)
git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
# (only the last commit: the whole history took almost a minute)
git fetch -q --depth=1 origin main
git worktree add -q --detach "$DIR" origin/main
for attempt in 1 2 3 4 5; do
  git fetch -q --depth=1 origin main
  git -C "$DIR" reset -q --hard origin/main
  python3 - "$DIR/app-versions.json" "$CHANNEL" "$TAG" "$ASSET" <<'PY'
import datetime, json, pathlib, sys
path, channel, tag, asset = pathlib.Path(sys.argv[1]), *sys.argv[2:]
data = json.loads(path.read_text()) if path.exists() else {}
data[channel] = {'tag': tag, 'url': f'https://github.com/aumentandolenoie/busnav/releases/download/{tag}/{asset}',
                 'published': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')}
path.write_text(json.dumps(data, indent=1, sort_keys=True) + '\n')
PY
  if [ -n "$IPA" ]; then
    python3 "$HERE/altstore_source.py" "$CHANNEL" "$TAG" "https://github.com/aumentandolenoie/busnav/releases/download/$TAG/$ASSET" "$IPA" "$DIR/$SOURCE"
    git -C "$DIR" add "$SOURCE"
  fi
  git -C "$DIR" add app-versions.json
  git -C "$DIR" diff --cached --quiet && exit 0
  git -C "$DIR" commit -q -m "Versione pubblicata: $TAG [skip ci]"
  git -C "$DIR" push -q origin HEAD:main && exit 0
  sleep $((attempt * 5))
done
echo '::warning::app-versions.json non aggiornato'
