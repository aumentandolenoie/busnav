#!/usr/bin/env bash
# One signature for every Android build, so that an update installs over the version already on
# the phone. The key is in the repository secret ANDROID_SIGNING ("password.keystore in base64"),
# never in the code; here there is only the public fingerprint (android/signing-certificate.sha256).
#   scripts/android_signing.sh prepare        writes the keystore and the Gradle variables
#   scripts/android_signing.sh check FILE.apk stops when the APK has another signature
set -euo pipefail
cd "$(dirname "$0")/.."
EXPECTED=$(tr -d '[:space:]' < android/signing-certificate.sha256)
case "$1" in
prepare)
  SECRET=$(printf '%s' "${ANDROID_SIGNING:-}" | tr -d '[:space:]')
  if [ -z "$SECRET" ]; then
    echo '::warning::Segreto ANDROID_SIGNING assente: APK con firma temporanea, per aggiornare bisogna disinstallare la versione precedente.'
    exit 0
  fi
  PASSWORD=${SECRET%%.*}
  STORE="${RUNNER_TEMP:-/tmp}/lineapilot-signing.p12"
  echo "::add-mask::$PASSWORD"
  (umask 077; printf '%s' "${SECRET#*.}" | base64 --decode > "$STORE") || { echo '::error::ANDROID_SIGNING incompleto: incolla di nuovo tutto il testo del file.'; exit 1; }
  FOUND=$(keytool -exportcert -alias lineapilot -keystore "$STORE" -storepass "$PASSWORD" 2>/dev/null | sha256sum | cut -d' ' -f1)
  [ "$FOUND" = "$EXPECTED" ] || { echo '::error::ANDROID_SIGNING non è la chiave di LineaPilot: incolla di nuovo tutto il testo del file.'; exit 1; }
  { echo "ANDROID_SIGNING_STORE_FILE=$STORE"; echo "ANDROID_SIGNING_STORE_PASSWORD=$PASSWORD"
    echo "ANDROID_SIGNING_KEY_ALIAS=lineapilot"; echo "ANDROID_SIGNING_KEY_PASSWORD=$PASSWORD"; } >> "$GITHUB_ENV"
  echo 'Firma fissa di LineaPilot pronta'
  ;;
check)
  [ -n "${ANDROID_SIGNING_STORE_FILE:-}" ] || { echo 'Firma temporanea: nessun controllo'; exit 0; }
  SIGNER=$(ls "$ANDROID_HOME"/build-tools/*/apksigner | sort -V | tail -1)
  "$SIGNER" verify --print-certs "$2" | grep -qi "SHA-256 digest: $EXPECTED" || { echo '::error::APK con una firma diversa da quella di LineaPilot'; exit 1; }
  echo 'APK con la firma fissa di LineaPilot'
  ;;
esac
