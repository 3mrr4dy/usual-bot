#!/bin/sh
# Runs with Command Line Tools alone. Xcode builds and links the full native app in ci.sh.
set -eu
cd "$(dirname "$0")"
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
swiftc -swift-version 6 App/ServerAddress.swift Tests/main.swift -o "$out/rules"
"$out/rules" ../shared/rules.tsv

project=UsualBotMobile.xcodeproj/project.pbxproj
plutil -lint -s Info.plist App/PrivacyInfo.xcprivacy "$project"
plutil -convert json -o "$out/project.json" "$project"
python3 - "$out/project.json" <<'PY'
import json, sys
from pathlib import Path
project = json.loads(Path(sys.argv[1]).read_text())
objects = project["objects"]
root = objects[project["rootObject"]]
app = next(objects[t] for t in root["targets"] if objects[t]["name"] == "UsualBotMobile")
products = set(app["packageProductDependencies"])
linked = {objects[f]["productRef"] for b in app["buildPhases"]
          if objects[b]["isa"] == "PBXFrameworksBuildPhase" for f in objects[b]["files"] if "productRef" in objects[f]}
if not products <= linked or not {"HermesKit", "UsualUI"} <= {objects[p]["productName"] for p in products}:
    raise SystemExit("Missing native package link")
for product in products:
    ref = objects[product]["package"]
    package = objects[ref]
    if ref not in root["packageReferences"] or package["isa"] != "XCLocalSwiftPackageReference":
        raise SystemExit("Expected a local package reference")
    path = Path(package["relativePath"])
    if path.name != objects[product]["productName"] or not (path / "Package.swift").is_file():
        raise SystemExit(f"Missing Swift package {path}")
for build in objects[app["buildConfigurationList"]]["buildConfigurations"]:
    if objects[build]["buildSettings"]["IPHONEOS_DEPLOYMENT_TARGET"] != "26.0":
        raise SystemExit("The client must target the same iOS baseline as its packages")
print("Verified HermesKit and UsualUI local product links and iOS 26 target.")
PY

# Parse every iOS-only branch without resolving UIKit or the Swift packages.
"$(xcrun --find swiftc)" -frontend -parse -swift-version 6 -target arm64-apple-ios26.0 App/*.swift
# The macOS SDK includes Catalyst UIKit, but it cannot stand in for iOS-only
# HermesKit/UsualUI APIs. Check the independent address and setup UI here.
sdk=$(xcrun --sdk macosx --show-sdk-path)
swiftc -typecheck -swift-version 6 -warnings-as-errors -target "$(uname -m)-apple-ios26.0-macabi" -sdk "$sdk" \
    -Fsystem "$sdk/System/iOSSupport/System/Library/Frameworks" \
    -I "$sdk/System/iOSSupport/usr/lib/swift" App/ServerAddress.swift App/SetupController.swift
echo "Parsed the iOS sources and type-checked the standalone UIKit setup."
