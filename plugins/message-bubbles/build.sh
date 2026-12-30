#!/usr/bin/env bash
# Rebuilds the native toolchain and the Message Bubbles plugin.jar from scratch, no root and no Android Studio.
#
#   bash /workspace/message-bubbles/build.sh
#
# Outputs, in /workspace/message-bubbles:
#   message-bubbles-0.1.0-plugin.jar   our native half (DEX inside)
#   message-logger-1.0.1-plugin.jar    unchanged upstream plugin, built as a pipeline proof
set -euo pipefail

ROOT=${ROOT:-/workspace/message-bubbles}
JDK_DIR=${JDK_DIR:-$HOME/jdk}
SDK_DIR=${SDK_DIR:-$HOME/sdk}
WORK=${WORK:-/tmp/valenced-build}
API_TAG=api@1.0.0
API_AAR=$HOME/.m2/repository/app/valenced/api/1.0.0/api-1.0.0.aar

export JAVA_HOME=$JDK_DIR
export PATH=$JAVA_HOME/bin:$PATH
export ANDROID_HOME=$SDK_DIR
export ANDROID_SDK_ROOT=$SDK_DIR
mkdir -p "$WORK"

echo "== JDK 25 (Temurin)"
if [ ! -x "$JDK_DIR/bin/javac" ]; then
	mkdir -p "$JDK_DIR"
	curl -sSL -o "$WORK/jdk25.tar.gz" \
		"https://api.adoptium.net/v3/binary/latest/25/ga/linux/x64/jdk/hotspot/normal/eclipse"
	tar xzf "$WORK/jdk25.tar.gz" -C "$JDK_DIR" --strip-components=1
fi
"$JDK_DIR/bin/javac" -version

echo "== Android SDK"
if [ ! -x "$SDK_DIR/cmdline-tools/latest/bin/sdkmanager" ]; then
	curl -sSL -o "$WORK/cmdline-tools.zip" \
		"https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip"
	rm -rf "$WORK/ct"
	unzip -q -o "$WORK/cmdline-tools.zip" -d "$WORK/ct"
	mkdir -p "$SDK_DIR/cmdline-tools"
	rm -rf "$SDK_DIR/cmdline-tools/latest"
	mv "$WORK/ct/cmdline-tools" "$SDK_DIR/cmdline-tools/latest"
fi
SDKMANAGER="$SDK_DIR/cmdline-tools/latest/bin/sdkmanager"
yes | "$SDKMANAGER" --sdk_root="$SDK_DIR" --licenses >/dev/null 2>&1 || true
# The community repo compiles against 36; the Valenced API module itself is compileSdk 37.
"$SDKMANAGER" --sdk_root="$SDK_DIR" "platform-tools" "platforms;android-36" "platforms;android-37.0" \
	"build-tools;36.0.0" "build-tools;37.0.0" >/dev/null </dev/null
ls "$SDK_DIR/platforms"

echo "== Valenced plugin API $API_TAG -> ~/.m2"
# app.valenced:api is published to GitHub Packages, which needs credentials we do not have.
# The Valenced source is public, so build the same artifact locally at the tag the community repo pins.
if [ ! -f "$API_AAR" ]; then
	rm -rf "$WORK/valenced"
	git clone --depth 1 https://github.com/Valenced/valenced "$WORK/valenced"
	git -C "$WORK/valenced" fetch --depth 1 origin "refs/tags/$API_TAG:refs/tags/$API_TAG"
	git -C "$WORK/valenced" checkout -q "tags/$API_TAG"
	(cd "$WORK/valenced" && ./gradlew --no-daemon --console=plain \
		:core:publishToMavenLocal :android:api:publishToMavenLocal)
fi
ls -l "$API_AAR"

echo "== community repo + jars"
rm -rf "$WORK/community"
git clone --depth 1 https://github.com/Valenced/valenced-community-plugins "$WORK/community"
python3 - "$WORK/community/settings.gradle.kts" <<'PY'
import sys
path = sys.argv[1]
text = open(path).read()
if "mavenLocal()" not in text:
	start = text.index("        // The Valenced plugin API is published to GitHub Packages.")
	end = text.index("        }\n    }\n}", start) + len("        }\n")
	text = text[:start] + "        // Built locally from Valenced source at tag api@1.0.0\n        mavenLocal()\n" + text[end:]
	open(path, "w").write(text)
PY

mkdir -p "$WORK/community/plugins/message-bubbles"
cp -r "$ROOT/src" "$ROOT/manifest.json" "$WORK/community/plugins/message-bubbles/"
cd "$WORK/community"
./gradlew --no-daemon --console=plain :plugins:message-bubbles:dexJar :plugins:message-logger:dexJar

VERSION=$(python3 -c "import json;print(json.load(open('$ROOT/manifest.json'))['version'])")
cp plugins/message-bubbles/build/outputs/plugin/plugin.jar "$ROOT/message-bubbles-$VERSION-plugin.jar"
cp plugins/message-logger/build/outputs/plugin/plugin.jar "$ROOT/message-logger-1.0.1-plugin.jar"
cd "$ROOT"
sha256sum message-bubbles-"$VERSION"-plugin.jar message-logger-1.0.1-plugin.jar | tee sha256.txt
ls -l *.jar
