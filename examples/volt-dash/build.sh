#!/usr/bin/env bash
# Build Volt Dash end to end: web bundle -> single offline index.html -> Play release bundle + test APKs.
#
# Outputs (version comes from android/AndroidManifest.xml):
#   out/release/volt-dash-<ver>.aab       Google Play upload. Release web build (URL debug params ignored, no test
#                                         hooks, no console output), signed with the UPLOAD key.
#   out/release/volt-dash-<ver>-test.apk  Universal APK made from that .aab, debug-signed, for sideload testing.
#   out/debug/volt-dash-<ver>-debug.apk   Test build (?seed/?stage/?god/?debug + window.__volt* hooks), package
#                                         com.kk.voltdash.debug, so it installs next to the Play version.
#
# Needs node/npm, a JDK (11+), curl, zip/unzip and the Android tools aapt2, dalvik-exchange (dx), zipalign,
# apksigner, jarsigner, keytool. The framework jars are fetched from Maven Central and checked by SHA-256.
#
# Upload key: release-keys/upload-keystore.jks (git-ignored, never commit it). Its password is read from
# $VD_UPLOAD_KS_PASS, else from release-keys/KEEP-SECRET.txt (also git-ignored).
# Optional: BUNDLETOOL_JAR=/path/to/bundletool-all.jar also runs `bundletool validate` + `dump manifest`.
set -euo pipefail
cd "$(dirname "$0")"

# ---------- pinned build inputs (not shipped; see ASSETS.md > Build tools) ----------
MAVEN=https://repo1.maven.org/maven2/org/robolectric/android-all
# Android 16 / API 36 framework classes: javac compiles MainActivity against these.
JAR36_V=16-robolectric-13921718-2
JAR36_SHA=ead18e465e8a4c2b93a59d7d7a68c1830f3cd8f1b6bcdfd96f45d658ba979ce3
# Android 14 / API 34 framework resource table for aapt2 link: the aapt2 build used here (AOSP 14) cannot read
# the API 35+ resources.arsc encoding. The manifest uses no attribute newer than API 33, and targetSdkVersion
# is a plain number, so linking against the API 34 table is exact.
JAR34_V=14-robolectric-10818077
JAR34_SHA=6be2218c6a53fe3c57bc22ebdc723edcb7270a8a6f187545708aa5c0ed813977
AAPT2_WANT="2.19-debian" # Ubuntu 24.04 package `aapt` 1:14~beta1 (AOSP 14 source)
BUNDLE_FORMAT=1.18.3     # BundleConfig.pb version: the bundletool release whose config.proto this layout follows

TOOLS=.tools
BUILD=build
OUT=out
KEYSTORE=android/debug.keystore
KS_PASS=android # debug-only key, safe to commit
UPLOAD_KS=release-keys/upload-keystore.jks
UPLOAD_ALIAS=upload

step() { printf '\n==> %s\n' "$*"; }
die() { echo "ERROR: $*" >&2; exit 1; }

# fetch <url> <sha256> <dest>: download once, verify every time.
fetch() {
  if [ ! -f "$3" ]; then
    mkdir -p "$(dirname "$3")"
    curl -fsSL -o "$3.part" "$1"
    mv "$3.part" "$3"
  fi
  echo "$2  $3" | sha256sum -c --quiet - || die "checksum mismatch for $3 (from $1)"
}

VERSION=$(sed -n 's/.*android:versionName="\([^"]*\)".*/\1/p' android/AndroidManifest.xml)
[ -n "$VERSION" ] || die "no versionName in android/AndroidManifest.xml"
AAB="$OUT/release/volt-dash-$VERSION.aab"
TEST_APK="$OUT/release/volt-dash-$VERSION-test.apk"
DEBUG_APK="$OUT/debug/volt-dash-$VERSION-debug.apk"

step "toolchain"
aapt2 version 2>&1 | grep -F "$AAPT2_WANT" || echo "warning: aapt2 is not $AAPT2_WANT (untested)" >&2
JAR36="$TOOLS/android-all-$JAR36_V.jar"
JAR34="$TOOLS/android-all-$JAR34_V.jar"
fetch "$MAVEN/$JAR36_V/android-all-$JAR36_V.jar" "$JAR36_SHA" "$JAR36"
fetch "$MAVEN/$JAR34_V/android-all-$JAR34_V.jar" "$JAR34_SHA" "$JAR34"

step "npm install (local, pinned)"
npm install --no-audit --no-fund --loglevel=error

# The crew models are authored in Blender from code (art/build_models.py). The .glb is
# committed; rebuild it only when asked (REBUILD_MODELS=1) or when it is missing.
if [ "${REBUILD_MODELS:-0}" = 1 ] || [ ! -f src/models/crew.glb ]; then
  step "blender: model, rig and skin the crew -> src/models/crew.glb"
  command -v blender >/dev/null || { echo "blender is required to rebuild src/models/crew.glb" >&2; exit 1; }
  blender -b --factory-startup -P art/build_models.py -- src/models/crew.glb | grep -E 'verts|wrote'
fi

rm -rf "$BUILD"
mkdir -p "$BUILD/classes" "$BUILD/release/assets" "$OUT/release" "$OUT/debug" android/assets

# bundle <VD_DEV true|false> <out.js> [esbuild args...]
bundle() {
  ./node_modules/.bin/esbuild src/main.js --bundle --format=iife --minify --target=es2020 \
    --loader:.glb=base64 --loader:.txt=text --define:VD_DEV="$1" --outfile="$2" --log-level=warning "${@:3}"
}

step "esbuild: test build (debug hooks) -> android/assets/index.html"
bundle true "$BUILD/game-dev.js"
node scripts/inline.mjs src/index.html "$BUILD/game-dev.js" android/assets/index.html

step "esbuild: release build (no URL params, no test hooks, no console) -> $BUILD/release/assets/index.html"
bundle false "$BUILD/game-release.js" --drop:console
node scripts/inline.mjs src/index.html "$BUILD/game-release.js" "$BUILD/release/assets/index.html"
for s in __voltState __voltDebug __voltSave __voltPortrait location.search 'console.'; do
  if grep -qF "$s" "$BUILD/game-release.js"; then die "release bundle still contains $s"; fi
done

step "self-check (track rules, set pieces, Clank attacks, feel/input, economy, weekly + Route Pass, v6 abilities / pickups / ziplines / deliveries / combos, save migration v1-v5 -> v6, quality tiers, assets)"
node scripts/selfcheck.mjs

step "balance sim (casual / average / good, 30 days)"
node scripts/sim.mjs 30

if [ ! -f android/res/mipmap-xxxhdpi/ic_launcher.png ]; then
  step "render launcher icons"
  node scripts/make-icon.mjs
fi

step "javac against the API 36 framework (Java 8 bytecode for dx)"
javac --release 8 -Xlint:-options -encoding UTF-8 -cp "$JAR36" \
  -d "$BUILD/classes" android/src/com/kk/voltdash/MainActivity.java

step "dx"
dalvik-exchange --dex --min-sdk-version=24 --output="$BUILD/classes.dex" "$BUILD/classes"

step "aapt2 compile"
aapt2 compile --dir android/res -o "$BUILD/res.zip"
LINK=(aapt2 link -I "$JAR34" --compile-sdk-version-code 36 --compile-sdk-version-name 16 "$BUILD/res.zip")

# sign_apk <unaligned.apk> <out.apk>: zipalign + v1/v2/v3 with the debug key.
sign_apk() {
  zipalign -p -f 4 "$1" "$1.aligned"
  if [ ! -f "$KEYSTORE" ]; then
    keytool -genkeypair -noprompt -keystore "$KEYSTORE" -storetype PKCS12 -storepass "$KS_PASS" -keypass "$KS_PASS" \
      -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Volt Dash Debug,O=Debug,C=US"
  fi
  apksigner sign --ks "$KEYSTORE" --ks-pass "pass:$KS_PASS" --key-pass "pass:$KS_PASS" --ks-key-alias androiddebugkey \
    --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true --out "$2" "$1.aligned"
  rm -f "$2.idsig"
  zipalign -c -p 4 "$2"
  # (no grep -q / head here: closing the pipe early trips pipefail via SIGPIPE)
  unzip -v "$2" resources.arsc | grep ' Stored ' >/dev/null || die "$2: resources.arsc must be stored uncompressed"
  apksigner verify --min-sdk-version 24 "$2"
  aapt2 dump badging "$2" | sed -n '1,3p'
}

step "debug APK (test build, com.kk.voltdash.debug) -> $DEBUG_APK"
sed 's/android:label="Volt Dash"/android:label="Volt Dash Test"/' android/AndroidManifest.xml > "$BUILD/AndroidManifest.debug.xml"
"${LINK[@]}" --manifest "$BUILD/AndroidManifest.debug.xml" --rename-manifest-package com.kk.voltdash.debug \
  -A android/assets -o "$BUILD/debug.apk"
(cd "$BUILD" && zip -q debug.apk classes.dex)
sign_apk "$BUILD/debug.apk" "$DEBUG_APK"

step "release base module (aapt2 --proto-format) -> app bundle"
"${LINK[@]}" --manifest android/AndroidManifest.xml --proto-format -A "$BUILD/release/assets" -o "$BUILD/release/base-proto.zip"
aapt2 dump badging "$BUILD/release/base-proto.zip" | sed -n '1,3p'
# Bundle layout (developer.android.com/guide/app-bundle/app-bundle-format):
#   BundleConfig.pb, base/manifest/AndroidManifest.xml, base/resources.pb, base/res/, base/assets/, base/dex/
AABDIR="$BUILD/aab"
mkdir -p "$AABDIR/base/manifest" "$AABDIR/base/dex"
(cd "$AABDIR/base" && unzip -q ../../release/base-proto.zip && mv AndroidManifest.xml manifest/)
cp "$BUILD/classes.dex" "$AABDIR/base/dex/classes.dex"
# BundleConfig { bundletool { version = "$BUNDLE_FORMAT" } } as protobuf bytes.
node -e 'const v=Buffer.from(process.argv[1]);const b=Buffer.concat([Buffer.from([0x12,v.length]),v]);process.stdout.write(Buffer.concat([Buffer.from([0x0a,b.length]),b]))' \
  "$BUNDLE_FORMAT" > "$AABDIR/BundleConfig.pb"
rm -f "$BUILD/unsigned.aab"
(cd "$AABDIR" && zip -q -X -D -r ../unsigned.aab BundleConfig.pb base) # -D: bundletool rejects directory entries

step "sign the bundle with the upload key -> $AAB"
[ -f "$UPLOAD_KS" ] || die "missing $UPLOAD_KS (the git-ignored upload keystore). Restore it from your backup; never make a new one for an app already on Play."
if [ -z "${VD_UPLOAD_KS_PASS:-}" ]; then
  [ -f release-keys/KEEP-SECRET.txt ] || die "set VD_UPLOAD_KS_PASS or create release-keys/KEEP-SECRET.txt"
  VD_UPLOAD_KS_PASS=$(head -n 1 release-keys/KEEP-SECRET.txt)
fi
export VD_UPLOAD_KS_PASS
jarsigner -keystore "$UPLOAD_KS" -storepass:env VD_UPLOAD_KS_PASS -sigalg SHA256withRSA -digestalg SHA-256 \
  -signedjar "$AAB" "$BUILD/unsigned.aab" "$UPLOAD_ALIAS" >/dev/null
jarsigner -verify "$AAB" | grep -F "jar verified." # (-strict would reject the self-signed upload cert, which is normal)
keytool -printcert -jarfile "$AAB" | grep -E 'Owner:|SHA256:'
keytool -printcert -jarfile "$AAB" | grep 'Owner: CN=KK' >/dev/null || die "$AAB is not signed with the upload key"

step "bundle structure check (bundletool's zip / file / mandatory-file rules)"
node scripts/check-aab.mjs "$AAB"

if [ -n "${BUNDLETOOL_JAR:-}" ]; then
  step "bundletool validate + dump manifest"
  java -jar "$BUNDLETOOL_JAR" validate --bundle="$AAB"
  java -jar "$BUNDLETOOL_JAR" dump manifest --bundle="$AAB"
fi

step "universal test APK from the bundle (proto -> binary, debug-signed) -> $TEST_APK"
UNI="$BUILD/universal"
mkdir -p "$UNI"
(cd "$UNI" && unzip -q "../../$AAB" 'base/*' && cd base && mv manifest/AndroidManifest.xml . \
  && zip -q -X -D -r ../proto.zip AndroidManifest.xml resources.pb res assets)
aapt2 convert --output-format binary -o "$UNI/universal.apk" "$UNI/proto.zip"
(cd "$UNI/base/dex" && zip -q ../../universal.apk classes.dex)
sign_apk "$UNI/universal.apk" "$TEST_APK"

step "done"
ls -l "$AAB" "$TEST_APK" "$DEBUG_APK"
sha256sum "$AAB" "$TEST_APK" "$DEBUG_APK"
