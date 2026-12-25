#!/bin/bash
# Installs Node.js for this user only, from nodejs.org. No password needed. Mac (and Linux). Usage: bash kit/install-node.sh
set -euo pipefail
BASE="${NODE_BASE:-https://nodejs.org/dist/latest-v26.x}"
DIR="$HOME/.local/node"
if [ ! -x "$DIR/bin/node" ]; then
  case "$(uname -s)" in Darwin) OS=darwin ;; Linux) OS=linux ;; *) echo "STOP  This script is for a Mac. On Windows: winget install --id OpenJS.NodeJS.LTS -e"; exit 1 ;; esac
  case "$(uname -m)" in arm64|aarch64) CPU=arm64 ;; *) CPU=x64 ;; esac
  TMP="$(mktemp -d)"
  trap 'rm -rf "$TMP"' EXIT
  LINE="$(curl -fsSL "$BASE/SHASUMS256.txt" | grep -E " node-v[0-9.]+-$OS-$CPU\.tar\.gz$")"
  FILE="${LINE##* }"
  curl -fsSL "$BASE/$FILE" -o "$TMP/$FILE"
  # Only go on if the download is exactly what nodejs.org published.
  (cd "$TMP" && echo "$LINE" | shasum -a 256 -c - >/dev/null) || { echo "STOP  The download is damaged. Run this again."; exit 1; }
  mkdir "$TMP/node"
  tar -xzf "$TMP/$FILE" -C "$TMP/node" --strip-components 1
  mkdir -p "$HOME/.local"
  [ -e "$DIR" ] && { echo "STOP  $DIR already exists but has no Node.js in it. Look at what it is first."; exit 1; }
  mv "$TMP/node" "$DIR"
fi
ADD='export PATH="$HOME/.local/node/bin:$PATH"'
RC="$HOME/.zshrc"; [ "$(basename "${SHELL:-zsh}")" = bash ] && RC="$HOME/.bash_profile"
grep -qsF "$ADD" "$RC" || printf '\n# Node.js for the Instagram DM app\n%s\n' "$ADD" >> "$RC"
echo "OK    Node.js $("$DIR/bin/node" -v) is in $DIR"
echo "NEXT  Start every command in this session with: $ADD;"
