"""The meaning server: BGE-M3 on this machine, over plain HTTP on 127.0.0.1 only.

POST /embed  {"texts": ["...", ...]}  ->  {"model": "bge-m3", "dim": 1024, "tokens": N, "vectors": [[...], ...]}
GET  /health ->  {"ok": true}

It makes numbers from texts and nothing else: it cannot follow an instruction in a text, and it never writes
a file or calls another address. Started by `pnpm meaning:serve` (infra/meaning/serve.sh). Not a service of
ours: it is a model provider, like the one at the Claude API, and the access service calls it through
services/access/src/model/meaning.ts. The weights come from `pnpm meaning:fetch`.
"""

from __future__ import annotations

import json
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

MAX_TEXTS = 16
MAX_BODY = 1_000_000
MAX_TOKENS = 512
DIM = 1024

BUILD = (Path(__file__).parent / "BUILD.txt").read_text(encoding="utf-8").strip()
folder = Path(os.environ.get("HQ_MEANING_DIR", Path.home() / ".cache" / "hq-meaning")) / "bge-m3"
tokenizer = Tokenizer.from_file(str(folder / "tokenizer.json"))
tokenizer.enable_padding(pad_id=1, pad_token="<pad>")
tokenizer.enable_truncation(max_length=MAX_TOKENS)
options = ort.SessionOptions()
options.intra_op_num_threads = int(os.environ.get("HQ_MEANING_THREADS", os.cpu_count() or 4))
session = ort.InferenceSession(str(folder / "model.onnx"), options, providers=["CPUExecutionProvider"])
lock = threading.Lock()  # one batch at a time: the model uses every core


def embed(texts: list[str]) -> tuple[list[list[float]], int]:
    encoded = tokenizer.encode_batch(texts)
    ids = np.array([e.ids for e in encoded], dtype=np.int64)
    mask = np.array([e.attention_mask for e in encoded], dtype=np.int64)
    with lock:
        out = session.run(["sentence_embedding"], {"input_ids": ids, "attention_mask": mask})[0]
    return out.astype(float).tolist(), int(mask.sum())


class Handler(BaseHTTPRequestHandler):
    def reply(self, status: int, body: dict[str, object]) -> None:
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:  # noqa: N802
        if self.path == "/health":
            self.reply(200, {"ok": True, "build": BUILD})
        else:
            self.reply(404, {"error": "not found"})

    def do_POST(self) -> None:  # noqa: N802
        if self.path != "/embed":
            return self.reply(404, {"error": "not found"})
        size = int(self.headers.get("content-length") or 0)
        if size <= 0 or size > MAX_BODY:
            return self.reply(413, {"error": "body size"})
        try:
            texts = json.loads(self.rfile.read(size))["texts"]
            ok = isinstance(texts, list) and 1 <= len(texts) <= MAX_TEXTS
            if not ok or not all(isinstance(t, str) and t.strip() for t in texts):
                raise ValueError("texts")
        except (ValueError, KeyError, TypeError):
            return self.reply(400, {"error": f"send {{texts: [1 to {MAX_TEXTS} non-empty strings]}}"})
        vectors, tokens = embed(texts)
        self.reply(200, {"model": "bge-m3", "dim": DIM, "tokens": tokens, "vectors": vectors})

    def log_message(self, format: str, *args: object) -> None:  # noqa: A002
        sys.stderr.write("meaning: " + (format % args) + "\n")  # never the text


if __name__ == "__main__":
    port = int(os.environ.get("HQ_MEANING_PORT", "8790"))
    print(f"meaning server on http://127.0.0.1:{port} (weights in {folder})", flush=True)
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
