#!/bin/bash
set -euo pipefail
app=$1
bundle=io.github.alanthu123.cashbook
device=$(xcrun simctl list devices available -j | python3 -c '
import json, sys
devices = [(runtime, d) for runtime, group in json.load(sys.stdin)["devices"].items()
           if ".iOS-" in runtime for d in group if d.get("isAvailable") and d["name"].startswith("iPhone")]
assert devices, "No installed iPhone simulator"
devices.sort(key=lambda pair: (pair[0], "Pro" in pair[1]["name"], "Max" not in pair[1]["name"]), reverse=True)
print(devices[0][1]["udid"])')
xcrun simctl boot "$device" || xcrun simctl list devices | grep "$device.*Booted"
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
data=$(xcrun simctl get_app_container "$device" "$bundle" data)
mkdir -p ios/build/screens
for mode in fixture reopen; do
  if [[ -f "$data/Documents/smoke.txt" ]]; then
    mv "$data/Documents/smoke.txt" "ios/build/screens/first.txt"
  fi
  xcrun simctl launch --terminate-running-process "$device" "$bundle" "--cashbook-$mode"
  for n in {1..60}; do
    if [[ -s "$data/Documents/smoke.txt" ]]; then break; fi
    sleep 1
  done
  xcrun simctl io "$device" screenshot "ios/build/screens/$mode.png"
  if [[ ! -s "$data/Documents/smoke.txt" ]]; then
    echo "No result from app process"
    exit 1
  fi
  result=$(cat "$data/Documents/smoke.txt")
  echo "$mode: $result"
  [[ "$result" == "PASS" ]]
done
