#!/bin/sh
# Builds the app in release mode and assembles apps/mac/dist/dipo.app, signed ad hoc. Needs macOS
# with the Swift toolchain (the Command Line Tools are enough).
set -eu
cd "$(dirname "$0")/.." || exit 1
swift build -c release --product DipoApp
bin="$(swift build -c release --show-bin-path)/DipoApp"
app="dist/dipo.app"
rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "$bin" "$app/Contents/MacOS/DipoApp"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>dipo</string>
  <key>CFBundleDisplayName</key><string>dipo</string>
  <key>CFBundleIdentifier</key><string>dev.dipo.app</string>
  <key>CFBundleExecutable</key><string>DipoApp</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>0.0.0</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>15.0</string>
  <key>LSUIElement</key><false/>
  <key>LSApplicationCategoryType</key><string>public.app-category.developer-tools</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSSupportsAutomaticTermination</key><false/>
</dict>
</plist>
PLIST
codesign --force --sign - "$app"
echo "built $(pwd)/$app"
