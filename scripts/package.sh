#!/bin/sh
# Builds the .ipk from the app files only (not the tests, lint config or
# GitHub files). Needs LG's ares-package on the PATH.
#   sh scripts/package.sh                 -> a public build, trailerPage blank
#   TRAILER_PAGE=https://... sh scripts/package.sh   -> your own TV, address built in
set -e
cd "$(dirname "$0")/.."
out=$(mktemp -d); src="$out/src"; mkdir -p "$src"
cp -r appinfo.json config.js index.html styles.css icon.png largeIcon.png splash.png LICENSE README.md CHANGELOG.md js docs "$src"/
if [ -n "$TRAILER_PAGE" ]; then
  sed -i "s|trailerPage: \"\"|trailerPage: \"$TRAILER_PAGE\"|" "$src/config.js"
fi
ares-package "$src" -o "$out"
ls "$out"/*.ipk
