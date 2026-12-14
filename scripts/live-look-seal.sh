#!/usr/bin/env bash
# Seals the live look's folder so only its owner can open it (docs/deploy.md, "The robot"):
#   - tars the folder and encrypts the tar with AES-256-CBC under a random 32-byte key and a random IV, both given to
#     openssl as hex (-K, -iv), so no byte of the key is ever cut short as a password would be,
#   - signs the IV and the ciphertext with HMAC-SHA256 under a second random 32-byte key, so a changed file is found,
#   - writes the three as hex lines (cipher key, IV, MAC key) and encrypts them with the RSA public key
#     config/live-look.pub.pem (OAEP, SHA-256),
#   - deletes every plain file, keeping look.tar.enc, look.tar.mac and look.key.enc.
# Usage: bash scripts/live-look-seal.sh <folder> [public key]
# Open: see the head of .github/workflows/live-look.yml.
set -euo pipefail

folder="${1:?usage: live-look-seal.sh <folder> [public key]}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
pub="${2:-$here/config/live-look.pub.pem}"
[ -d "$folder" ] || { echo "No such folder." >&2; exit 2; }
[ -f "$pub" ] || { echo "No public key." >&2; exit 2; }

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
key="$(openssl rand -hex 32)"
iv="$(openssl rand -hex 16)"
mac_key="$(openssl rand -hex 32)"
tar -C "$folder" -cf "$work/look.tar" .
openssl enc -aes-256-cbc -K "$key" -iv "$iv" -in "$work/look.tar" -out "$work/look.tar.enc"
{ printf '%s' "$iv"; cat "$work/look.tar.enc"; } \
  | openssl dgst -sha256 -mac HMAC -macopt "hexkey:$mac_key" -r | cut -d' ' -f1 > "$work/look.tar.mac"
printf '%s\n%s\n%s\n' "$key" "$iv" "$mac_key" > "$work/look.key"
openssl pkeyutl -encrypt -pubin -inkey "$pub" -pkeyopt rsa_padding_mode:oaep -pkeyopt rsa_oaep_md:sha256 \
  -in "$work/look.key" -out "$work/look.key.enc"

# Only the sealed files stay in the folder.
find "$folder" -mindepth 1 -delete
cp "$work/look.tar.enc" "$work/look.tar.mac" "$work/look.key.enc" "$folder/"
echo "sealed: look.tar.enc, look.tar.mac and look.key.enc"
