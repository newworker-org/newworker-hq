#!/usr/bin/env bash
# pnpm meaning:fetch: downloads BGE-M3 once (2.3 GB) into $HQ_MEANING_DIR (default ~/.cache/hq-meaning/bge-m3).
# Source: https://huggingface.co/BAAI/bge-m3, folder onnx/, licence MIT (the model card). The revision is pinned
# and every file is checked against its sha256 (the values Hugging Face lists for these files). A file that does
# not match is deleted and the script stops. Run it again to go on after a cut connection.
set -euo pipefail
REV=5617a9f61b028005a4858fdac845db406aefb181
BASE="https://huggingface.co/BAAI/bge-m3/resolve/$REV/onnx"
DIR="${HQ_MEANING_DIR:-$HOME/.cache/hq-meaning}/bge-m3"
mkdir -p "$DIR"
fetch() { # name sha256
  if [ -f "$DIR/$1" ] && [ "$(sha256sum "$DIR/$1" | cut -d' ' -f1)" = "$2" ]; then echo "have $1"; return; fi
  echo "downloading $1"
  curl -fL --retry 3 -o "$DIR/$1.part" "$BASE/$1"
  if [ "$(sha256sum "$DIR/$1.part" | cut -d' ' -f1)" != "$2" ]; then
    rm -f "$DIR/$1.part"; echo "$1 does not match its sha256. Deleted." >&2; exit 1
  fi
  mv "$DIR/$1.part" "$DIR/$1"
}
fetch model.onnx f84251230831afb359ab26d9fd37d5936d4d9bb5d1d5410e66442f630f24435b
fetch model.onnx_data 1eebfb28493f67bba03ce0ef64bfdc7fc5a3bd9d7493f818bb1d78cd798416b4
fetch tokenizer.json 6710678b12670bc442b99edc952c4d996ae309a7020c1fa0096dd245c2faf790
echo "ready in $DIR"
