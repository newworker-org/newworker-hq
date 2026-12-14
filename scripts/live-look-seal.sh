#!/usr/bin/env bash
# Seals the live look's folder so only its owner can open it (docs/deploy.md, "The robot"):
#   - tars the folder, encrypts the tar with a random 32-byte key (AES-256-CBC, PBKDF2),
#   - encrypts that key with the RSA public key config/live-look.pub.pem (OAEP),
#   - deletes every plain file, keeping look.tar.enc and look.key.enc.
# Usage: bash scripts/live-look-seal.sh <folder> [public key]
# Decrypt: see the head of .github/workflows/live-look.yml.
set -euo pipefail

folder="${1:?usage: live-look-seal.sh <folder> [public key]}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
pub="${2:-$here/config/live-look.pub.pem}"
[ -d "$folder" ] || { echo "No such folder." >&2; exit 2; }
[ -f "$pub" ] || { echo "No public key." >&2; exit 2; }

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
openssl rand -out "$work/key" 32
tar -C "$folder" -cf "$work/look.tar" .
openssl enc -aes-256-cbc -pbkdf2 -salt -pass "file:$work/key" -in "$work/look.tar" -out "$work/look.tar.enc"
openssl pkeyutl -encrypt -pubin -inkey "$pub" -pkeyopt rsa_padding_mode:oaep -in "$work/key" -out "$work/look.key.enc"

# Only the two sealed files stay in the folder.
find "$folder" -mindepth 1 -delete
cp "$work/look.tar.enc" "$work/look.key.enc" "$folder/"
echo "sealed: look.tar.enc and look.key.enc"
