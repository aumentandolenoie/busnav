#!/usr/bin/env bash
# Publishes the shared part of this checkout as a code update of a channel: signed, in the branch
# "aggiornamenti", from where the installed apps take it at the next opening.
#   CODE_SIGNING_KEY=... scripts/publish_code.sh beta
# The key is in the repository secret CODE_SIGNING_KEY, never in the code; the apps hold only
# the public one (update-key.txt).
set -euo pipefail
cd "$(dirname "$0")/.."
CHANNEL="$1"
OUT=$(mktemp -d); DIR=$(mktemp -d); KEY="$OUT/key.pem"
trap 'rm -rf "$OUT"; git worktree remove --force "$DIR" 2>/dev/null || true' EXIT
SECRET=$(printf '%s' "${CODE_SIGNING_KEY:-}" | tr -d '[:space:]')
PUBLIC=$(tr -d '[:space:]' < update-key.txt)
[ -n "$PUBLIC" ] || { echo '::error::update-key.txt vuoto: manca la chiave pubblica.'; exit 1; }
[ -n "$SECRET" ] || { echo '::error::Segreto CODE_SIGNING_KEY assente.'; exit 1; }
(umask 077; printf '%s' "$SECRET" | base64 --decode 2>/dev/null | openssl pkey -inform DER -out "$KEY" 2>/dev/null) || { echo '::error::CODE_SIGNING_KEY incompleto: incolla di nuovo tutto il testo.'; exit 1; }
[ "$(openssl pkey -in "$KEY" -pubout -outform DER | base64 | tr -d '\n')" = "$PUBLIC" ] || { echo '::error::CODE_SIGNING_KEY non è la chiave di questo progetto.'; exit 1; }
node scripts/build_sw.cjs --check
python3 scripts/app_files.py pack "$OUT/new" "$CHANNEL"
openssl dgst -sha256 -sign "$KEY" -out "$OUT/signature" "$OUT/new/$CHANNEL/manifest.json"
python3 scripts/app_files.py seal "$OUT/new" "$CHANNEL" "$OUT/signature"
git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
for attempt in 1 2 3; do
  git worktree remove --force "$DIR" 2>/dev/null || true
  if git fetch -q --depth=1 origin aggiornamenti 2>/dev/null; then git worktree add -q --force --detach "$DIR" FETCH_HEAD
  else git worktree add -q --force --detach "$DIR" HEAD; git -C "$DIR" checkout -q --orphan aggiornamenti; git -C "$DIR" rm -rq --cached .; find "$DIR" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +; fi
  # (the files of the version before stay: a phone may be downloading it)
  mkdir -p "$DIR/$CHANNEL/files"; cp "$OUT/new/$CHANNEL/files/"* "$DIR/$CHANNEL/files/"; cp "$OUT/new/$CHANNEL/update.json" "$DIR/$CHANNEL/"
  printf '# Aggiornamenti automatici\n\nFile scritti da `scripts/publish_code.sh`: non modificarli a mano, le app li rifiuterebbero.\n' > "$DIR/README.md"
  git -C "$DIR" add -A
  git -C "$DIR" commit -q -m "Aggiornamento $CHANNEL da $(git rev-parse --short HEAD) [skip ci]"
  git -C "$DIR" push -q origin HEAD:refs/heads/aggiornamenti && { echo "Pubblicato: le app $CHANNEL lo prendono alla prossima apertura"; exit 0; }
  sleep $((attempt * 5))
done
echo '::error::Aggiornamento non pubblicato'; exit 1
