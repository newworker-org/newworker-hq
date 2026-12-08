#!/usr/bin/env python3
"""Upload a folder to a Brain as the HQ screen does. Standard library only. Run: python3 -I upload.py ...

  upload.py <api base> <brain slug> <folder> [--parts <file>] [--hint <text>]

POST batches, POST files/seen, then one POST files per file (multipart: file, batch_id, path,
last_modified). With --parts, one more file goes in parts: POST uploads, PUT uploads/:id/parts/:n
(8 MiB each), GET uploads/:id, POST uploads/:id/finish.
Prints one line a file (status and reason), a count summary, and a last line `BATCH_ID <id>`.
"""
import hashlib
import json
import os
import sys
import urllib.error
import urllib.request
import uuid
from collections import Counter

PART_BYTES = 8 * 1024 * 1024
SEEN_MAX = 1000
HEADERS = {"sec-fetch-site": "same-origin"}


def call(method, url, body=None, headers=None, timeout=300):
    h = dict(HEADERS)
    h.update(headers or {})
    req = urllib.request.Request(url, data=body, method=method, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read()
            return r.status, raw
    except urllib.error.HTTPError as e:
        return e.code, e.read()
    except OSError as e:
        return 0, str(e).encode()


def jcall(method, url, obj=None):
    body = None if obj is None else json.dumps(obj).encode()
    status, raw = call(method, url, body, {"content-type": "application/json"} if obj is not None else {})
    try:
        return status, json.loads(raw) if raw else {}
    except ValueError:
        return status, {"raw": raw[:200].decode("utf-8", "replace")}


def sha256_of(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def multipart(fields, file_name, file_bytes):
    b = uuid.uuid4().hex
    out = bytearray()
    for k, v in fields.items():
        out += f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
    esc = file_name.replace("\\", "\\\\").replace('"', '%22')
    out += (f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="{esc}"\r\n'
            "Content-Type: application/octet-stream\r\n\r\n").encode()
    out += file_bytes + f"\r\n--{b}--\r\n".encode()
    return bytes(out), f"multipart/form-data; boundary={b}"


def walk(folder):
    found = []
    for root, dirs, names in os.walk(folder):
        dirs.sort()
        for n in sorted(names):
            full = os.path.join(root, n)
            if os.path.isfile(full) and not os.path.islink(full):
                rel = os.path.relpath(root, folder)
                found.append((full, "" if rel == "." else rel.replace(os.sep, "/"), n))
    return found


def describe(status, data):
    if not isinstance(data, dict):
        return "?"
    if status in (200, 201) and "skipped" in data:
        return f"skipped: {data['skipped']}"
    if status in (200, 201):
        return f"kept ({data.get('state', 'ok')})"
    return f"{data.get('error', '?')}"


def main(argv):
    args = argv[1:]
    parts_file = None
    hint = None
    for flag in ("--parts", "--hint"):
        if flag in args:
            i = args.index(flag)
            value = args[i + 1]
            del args[i:i + 2]
            if flag == "--parts":
                parts_file = value
            else:
                hint = value
    if len(args) != 3:
        print(__doc__)
        return 2
    base, slug, folder = args[0].rstrip("/"), args[1], args[2]
    brain = f"{base}/brains/{slug}"
    files = walk(folder)
    hashes = {full: sha256_of(full) for full, _, _ in files}
    batch = str(uuid.uuid4())
    body = {"batch_id": batch, "files": len(files), "bytes": sum(os.path.getsize(f) for f, _, _ in files)}
    if hint:
        body["hint"] = hint[:200]
    status, data = jcall("POST", f"{brain}/batches", body)
    if status not in (200, 201):
        print(f"batches: {status} {data}")
        return 1
    have = set()
    uniq = sorted(set(hashes.values()))
    for i in range(0, len(uniq), SEEN_MAX):
        status, data = jcall("POST", f"{brain}/files/seen", {"sha256": uniq[i:i + SEEN_MAX]})
        if status != 200:
            print(f"files/seen: {status} {data}")
            return 1
        have |= {x["sha256"] for x in data["seen"]}
    print(f"preflight: {len(files)} files, {len(have)} already in the Brain")
    tally = Counter()
    for full, rel, name in files:
        shown = f"{rel}/{name}" if rel else name
        with open(full, "rb") as f:
            blob = f.read()
        fields = {"batch_id": batch, "path": rel, "last_modified": int(os.path.getmtime(full) * 1000)}
        body_, ctype = multipart(fields, name, blob)
        status, data = call("POST", f"{brain}/files", body_, {"content-type": ctype})
        try:
            data = json.loads(data)
        except ValueError:
            data = {"error": data[:80].decode("utf-8", "replace")}
        if status in (200, 201) and "skipped" in data:
            key = "seen"
        elif status in (200, 201):
            key = "kept"
        elif status == 400 and data.get("error") == "never_load":
            key = "refused"
        else:
            key = "failed"
        tally[key] += 1
        print(f"{status}  {key:8} {describe(status, data):28} {shown}")
    if parts_file:
        path = parts_file
        size = os.path.getsize(path)
        name = os.path.basename(path)
        status, data = jcall("POST", f"{brain}/uploads", {
            "batch_id": batch, "name": name, "path": "", "bytes": size,
            "last_modified": int(os.path.getmtime(path) * 1000), "sha256": sha256_of(path)})
        if status != 201 or "upload" not in data:
            key = "seen" if isinstance(data, dict) and "skipped" in data else "failed"
            tally[key] += 1
            print(f"{status}  {key:8} parts start: {describe(status, data)}  {name}")
        else:
            up = data["upload"]
            ok = True
            with open(path, "rb") as f:
                n = 0
                while True:
                    chunk = f.read(PART_BYTES)
                    if not chunk:
                        break
                    n += 1
                    st, raw = call("PUT", f"{brain}/uploads/{up['id']}/parts/{n}", chunk,
                                   {"content-type": "application/octet-stream"})
                    print(f"{st}  part {n} ({len(chunk)} bytes)")
                    ok = ok and st == 200
            st, got = jcall("GET", f"{brain}/uploads/{up['id']}")
            print(f"{st}  parts done: {got.get('upload', {}).get('done')}")
            st, fin = jcall("POST", f"{brain}/uploads/{up['id']}/finish")
            key = "kept" if ok and st in (200, 201) and "skipped" not in fin else "failed"
            tally[key] += 1
            print(f"{st}  {key:8} {describe(st, fin):28} {name} (in parts)")
    print("summary: " + ", ".join(f"{k} {v}" for k, v in sorted(tally.items())) + f", total {sum(tally.values())}")
    print(f"BATCH_ID {batch}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
