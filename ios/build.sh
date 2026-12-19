#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
node mobile/build.mjs --ios
root="$PWD/ios/build"
mkdir -p "$root"
args=(-project ios/Cashbook.xcodeproj -scheme Cashbook -derivedDataPath "$root/Derived" -quiet)
device="$root/Derived/Build/Products/Release-iphoneos/Cashbook.app"
xcodebuild "${args[@]}" -configuration Release -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO build
test -s "$device/Web/index.html"
test -s "$device/Assets.car"
test -s "$device/Web/shortcut.js"
test -s "$device/Metadata.appintents/extract.actionsdata"
grep -aq 'BookScreenshotIntent' "$device/Metadata.appintents/extract.actionsdata"
echo "Found BookScreenshotIntent metadata in the device build"
xcrun lipo "$device/Cashbook" -verify_arch arm64
bundle=$(mktemp -d "$root/stage.XXXXXXXX")
mkdir -p "$bundle/Payload"
ditto "$device" "$bundle/Payload/Cashbook.app"
version=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$device/Info.plist")
archive="Cashbook-iOS-$version-unsigned.ipa"
(cd "$bundle"; ditto -c -k --keepParent Payload "$archive")
unzip -tq "$bundle/$archive"
cp "$bundle/$archive" "$root/$archive"
shasum -a 256 "$root/$archive"
if [[ "${1:-}" == "--test" ]]; then
  xcodebuild "${args[@]}" -configuration Debug -destination 'generic/platform=iOS Simulator' build
  bash ios/simulator.sh "$root/Derived/Build/Products/Debug-iphonesimulator/Cashbook.app"
fi
