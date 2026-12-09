#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
npx --yes --package wabt wat2wasm game.wat -o game.wasm
# No --version: wasmcart-pack 0.39.0 or later takes it from the git tags
# (the tag at a clean v<semver> tag, else <last tag>-dev.g<commit>).
# CART_VERSION sets it by hand. art/ is the launcher art (art-src/ makes it).
npx --yes wasmcart pack --wasm game.wasm --name "Columns WAT" \
  --title "Columns WAT" \
  --description "A falling-jewel puzzle game written by hand in WebAssembly text: line up three or more alike across, down or diagonally, set off chains, and listen to its own three-voice soundtrack, all in about 5 KB of wasm at 1280x720." \
  --author "Luis Montes" \
  --art art/ \
  ${CART_VERSION:+--version "$CART_VERSION"} \
  --width 1280 --height 720 --controls dpad,a,b,x,y,start \
  -o columns-wat.wasc
echo "Built columns-wat.wasc"
