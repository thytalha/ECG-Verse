#!/bin/bash
set -e
export ANDROID_SDK_ROOT=$HOME/android-sdk
export ANDROID_HOME=$HOME/android-sdk
export JAVA_HOME=$HOME/jdk17
export PATH=$JAVA_HOME/bin:$ANDROID_SDK_ROOT/build-tools/34.0.0:$ANDROID_SDK_ROOT/platform-tools:$PATH
PROJ=$HOME/workspace/ecgverse-apk
APP=$PROJ/app
BUILD=$PROJ/build
rm -rf "$BUILD"
mkdir -p "$BUILD/gen" "$BUILD/obj" "$BUILD/dex"
echo "== sync web files =="
SRC="$(cd "$(dirname "$0")" && pwd)"
if [ "$SRC" != "$PROJ" ]; then
  cp "$SRC/index.html" "$SRC/style.css" "$SRC/data.js" "$SRC/app.js" "$APP/src/main/assets/"
fi
AAPT2=$ANDROID_SDK_ROOT/build-tools/34.0.0/aapt2
D8=$ANDROID_SDK_ROOT/build-tools/34.0.0/d8
ZIPALIGN=$ANDROID_SDK_ROOT/build-tools/34.0.0/zipalign
APKSIGNER=$ANDROID_SDK_ROOT/build-tools/34.0.0/apksigner
ANDROID_JAR=$ANDROID_SDK_ROOT/platforms/android-34/android.jar
echo "== aapt2 compile =="
$AAPT2 compile --dir "$APP/src/main/res" -o "$BUILD/compiled.zip"
echo "== aapt2 link =="
$AAPT2 link -o "$BUILD/app.unaligned.apk" \
  -I "$ANDROID_JAR" \
  --manifest "$APP/src/main/AndroidManifest.xml" \
  --java "$BUILD/gen" \
  --min-sdk-version 24 --target-sdk-version 34 --version-code 3 --version-name 1.2 \
  -A "$APP/src/main/assets" \
  "$BUILD/compiled.zip"
echo "== javac =="
javac -cp "$ANDROID_JAR" -d "$BUILD/obj" \
  "$BUILD/gen/com/drsafeer/ecgverse/R.java" \
  "$APP/src/main/java/com/drsafeer/ecgverse/MainActivity.java"
echo "== d8 =="
$D8 --lib "$ANDROID_JAR" --min-api 24 --output "$BUILD/dex" "$BUILD/obj/com/drsafeer/ecgverse/"*.class
ls -lh "$BUILD/dex/"
echo "== add dex =="
cd "$BUILD/dex" && zip -q "$BUILD/app.unaligned.apk" classes.dex && cd "$PROJ"
echo "== zipalign =="
$ZIPALIGN -f -p 4 "$BUILD/app.unaligned.apk" "$PROJ/ECGverse.apk"
echo "== keystore =="
if [ ! -f "$PROJ/debug.keystore" ]; then
  keytool -genkeypair -v -keystore "$PROJ/debug.keystore" -storepass android -keypass android -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Dr Safeer, OU=ECGverse, O=Dr Safeer Hussain Pasha, C=PK" 2>&1 | tail -3
fi
echo "== sign =="
$APKSIGNER sign --ks "$PROJ/debug.keystore" --ks-pass pass:android --key-pass pass:android --ks-key-alias androiddebugkey --out "$PROJ/ECGverse-signed.apk" "$PROJ/ECGverse.apk"
mv "$PROJ/ECGverse-signed.apk" "$PROJ/ECGverse.apk"
echo "== verify =="
$APKSIGNER verify --print-certs "$PROJ/ECGverse.apk"
$AAPT2 dump badging "$PROJ/ECGverse.apk" | head -20
ls -lh "$PROJ/ECGverse.apk"
echo "BUILD OK"
