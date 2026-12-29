#!/bin/sh
# Needs only the Command Line Tools: runs the address rules, then type-checks the app against the
# Mac Catalyst UIKit in the macOS SDK. Neither replaces an iOS build in Xcode.
set -eu
cd "$(dirname "$0")"
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
swiftc -swift-version 6 App/ServerAddress.swift Tests/main.swift -o "$out/rules"
"$out/rules" ../shared/rules.tsv
plutil -lint -s Info.plist App/PrivacyInfo.xcprivacy UsualBotMobile.xcodeproj/project.pbxproj
sdk=$(xcrun --sdk macosx --show-sdk-path)
swiftc -typecheck -swift-version 6 -warnings-as-errors -target "$(uname -m)-apple-ios17.0-macabi" -sdk "$sdk" \
    -Fsystem "$sdk/System/iOSSupport/System/Library/Frameworks" \
    -I "$sdk/System/iOSSupport/usr/lib/swift" App/*.swift
echo "The iOS sources type-check."
