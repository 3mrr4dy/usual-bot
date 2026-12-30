#!/bin/bash
# Build the native client with both local Swift packages, without an Apple identity.
set -euo pipefail
cd "$(dirname "$0")/../.."
case "${1:-}" in
  device) sdk=iphoneos; config=Release; destination="generic/platform=iOS" ;;
  simulator) sdk=iphonesimulator; config=Debug; destination="generic/platform=iOS Simulator" ;;
  *) echo "Expected device or simulator" >&2; exit 2 ;;
esac
out="$PWD/build/ios-$1"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$out"
xcodebuild -quiet -project Mobile/ios/UsualBotMobile.xcodeproj -scheme UsualBotMobile \
  -sdk "$sdk" -configuration "$config" -destination "$destination" -derivedDataPath "$work/derived" \
  ARCHS=arm64 ONLY_ACTIVE_ARCH=NO CODE_SIGNING_ALLOWED=NO CURRENT_PROJECT_VERSION="$((100 + ${GITHUB_RUN_NUMBER:-1}))" build
app="$work/derived/Build/Products/$config-$sdk/UsualBotMobile.app"
bundle=$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")
test "$bundle" = dev.usualbot.local.UsualBotMobile
test "$(plutil -extract CFBundleSupportedPlatforms.0 raw "$app/Info.plist")" = "$([ "$sdk" = iphoneos ] && echo iPhoneOS || echo iPhoneSimulator)"
test -f "$app/PrivacyInfo.xcprivacy"
test -f "$app/Assets.car"
test "$(plutil -extract MinimumOSVersion raw "$app/Info.plist")" = 26.0
# The UI package's processed assets must travel with the app in both archives.
for resource in ServiceMarks.json hermes-mark.png live-call.html live-wire.js; do
  if [[ -z "$(find "$app" -path "*.bundle/$resource" -type f -size +0 -print -quit)" ]]; then
    echo "Missing UsualUI resource: $resource" >&2
    exit 1
  fi
done
xcrun lipo "$app/UsualBotMobile" -verify_arch arm64
if [ "$sdk" = iphoneos ]; then
  mkdir "$work/Payload"
  ditto "$app" "$work/Payload/UsualBotMobile.app"
  ditto -c -k --norsrc --keepParent "$work/Payload" "$out/UsualBot-unsigned.ipa"
  cd "$out"
  unzip -tq UsualBot-unsigned.ipa
  shasum -a 256 UsualBot-unsigned.ipa > SHA256SUMS
  exit 0
fi

# Pick an available iPhone from the installed runtimes, without relying on a device name.
udid=$(xcrun simctl list devices available -j | python3 -c '
import json,sys
rows=[(tuple(map(int,runtime.split("iOS-")[1].split("-"))), device["udid"],device["name"])
      for runtime,devices in json.load(sys.stdin)["devices"].items() if ".iOS-" in runtime
      for device in devices if device["name"].startswith("iPhone") and device.get("isAvailable")
      and int(runtime.split("iOS-")[1].split("-")[0]) >= 26]
if not rows: raise SystemExit("No iPhone Simulator with iOS 26 or later installed")
version,udid,name=max(rows)
print(name,version,file=sys.stderr)
print(udid)')
codesign --force --sign - "$app"
xcrun simctl bootstatus "$udid" -b
xcrun simctl install "$udid" "$app"
launched=$(xcrun simctl launch "$udid" "$bundle")
echo "$launched"
pid=${launched##* }
[[ "$pid" =~ ^[0-9]+$ ]]
sleep 4
kill -0 "$pid"
xcrun simctl io "$udid" screenshot "$out/First-launch.png"
test -s "$out/First-launch.png"
for screen in Bots NewSession Model Conversation Assistant; do
  xcrun simctl terminate "$udid" "$bundle"
  case "$screen" in
    Model|Assistant) xcrun simctl ui "$udid" appearance dark ;;
    *) xcrun simctl ui "$udid" appearance light ;;
  esac
  launched=$(SIMCTL_CHILD_USUALBOT_DEMO="$screen" xcrun simctl launch "$udid" "$bundle")
  sleep 4
  kill -0 "${launched##* }"
  xcrun simctl io "$udid" screenshot "$out/$screen.png"
  test -s "$out/$screen.png"
done
ditto -c -k --keepParent "$app" "$out/UsualBot-Simulator.zip"
xcrun simctl shutdown "$udid"
