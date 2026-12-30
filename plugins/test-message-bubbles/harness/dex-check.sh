#!/usr/bin/env bash
# Checks the jar that ships in the package: every class under the new package, the entry class the
# manifest names, the native ids under the new plugin id, and no trace of the plugin this was copied
# from.
#
#   harness/dex-check.sh ../../pkg/plugin.jar
set -uo pipefail
JAR=${1:-pkg/plugin.jar}
ENTRY=${2:-com/z3em99/testmessagebubbles/TestMessageBubbles}
ID=${3:-com.z3em99.test-message-bubbles}
OLD_PACKAGE=${4:-com.z3em99.messagebubbles}
OLD_ID=${5:-com.z3em99.message-bubbles}
DEXDUMP=${DEXDUMP:-$HOME/sdk/build-tools/36.0.0/dexdump}
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
unzip -qo "$JAR" classes.dex -d "$WORK" || { echo "FAIL the jar has no classes.dex"; exit 1; }
DESCRIPTORS=$("$DEXDUMP" -f "$WORK/classes.dex" | grep "Class descriptor" | sed 's/.*: //')
fail=0
check() { if [ "$2" = "$3" ]; then echo "ok   $1 ($2)"; else echo "FAIL $1: got $2, wanted $3"; fail=1; fi }

PACKAGE_DIR=${ENTRY%/*}
stray=$(printf '%s\n' "$DESCRIPTORS" | grep -v "L${PACKAGE_DIR}/" | grep -v "com/android/tools/r8" | grep -c . || true)
check "classes outside the new package" "${stray:-0}" "0"

entry=$(printf '%s\n' "$DESCRIPTORS" | grep -c "L${ENTRY};" || true)
check "the entry class the manifest names" "$([ "${entry:-0}" -ge 1 ] && echo present || echo missing)" "present"

ids=$(strings "$WORK/classes.dex" | grep -o "${ID}\.[a-zA-Z]*" | sort -u || true)
check "native ids under the new id" "$(printf '%s\n' "$ids" | grep -c . || true)" "5"
check "old package in the dex" "$(strings "$WORK/classes.dex" | grep -c "$OLD_PACKAGE" || true)" "0"
check "old id in the dex" "$(strings "$WORK/classes.dex" | grep -c "$OLD_ID" || true)" "0"
# The old plugin's names were messageBubbles / MessageBubbles; every one of ours is prefixed with
# test / Test, so a bare occurrence is a leftover.
check "old class name outside TestMessageBubbles" \
	"$(strings "$WORK/classes.dex" | grep -oP "(?<![A-Za-z])[Mm]essageBubbles" | grep -c . || true)" "0"

if [ "$fail" = "0" ]; then echo "dex ok"; else echo "dex FAILED"; exit 1; fi
