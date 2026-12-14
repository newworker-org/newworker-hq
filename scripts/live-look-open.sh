#!/usr/bin/env bash
# Opens a sealed live look (scripts/live-look-seal.sh) with the private key, which is never in this repository.
# Usage: bash scripts/live-look-open.sh <folder with look.tar.enc, look.tar.mac, look.key.enc> <private key> <out folder>
# Stops, writing nothing, when the MAC does not match: the files were changed or are not a pair.
set -euo pipefail

in="${1:?usage: live-look-open.sh <sealed folder> <private key> <out folder>}"
priv="${2:?private key}"
out="${3:?out folder}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
openssl pkeyutl -decrypt -inkey "$priv" -pkeyopt rsa_padding_mode:oaep -pkeyopt rsa_oaep_md:sha256 \
  -in "$in/look.key.enc" -out "$work/look.key"
{ read -r key; read -r iv; read -r mac_key; } < "$work/look.key"
mac="$({ printf '%s' "$iv"; cat "$in/look.tar.enc"; } \
  | openssl dgst -sha256 -mac HMAC -macopt "hexkey:$mac_key" -r | cut -d' ' -f1)"
[ "$mac" = "$(cat "$in/look.tar.mac")" ] || { echo "The MAC does not match: not opened." >&2; exit 3; }
openssl enc -d -aes-256-cbc -K "$key" -iv "$iv" -in "$in/look.tar.enc" -out "$work/look.tar"
mkdir -p "$out"
tar -xf "$work/look.tar" -C "$out"
echo "opened into $out"
