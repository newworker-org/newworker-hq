"""Task T8-1: one file's text as the engine reads it, for `pnpm links:measure --set hand`.

    uv run --project services/record python eval/links/pages.py <file> <name> <out.txt>

It uses the record service's own reader (read_file), so the link step is measured on the same text the Reader gets.
It writes <out.txt>, the pages split by form feeds, and <out>.passages.json, the reader's passages with their page and
their heading path ("context"), as the Reader is given them.
The output is a real company's paper: write it outside this repository.
"""

import json
import sys
from pathlib import Path

from record_service.reader.core import read_file


def main(src: str, name: str, out: str) -> None:
    result = read_file(Path(src), name=name)
    if result.state == "skipped":
        raise SystemExit(f"{name}: not read ({result.reason})")
    pages = [page.text for page in result.pages]
    target = Path(out)
    target.write_text("\f".join(pages) if pages else result.text, encoding="utf-8")
    passages = [{"page": p.page, "context": p.context, "body": p.body} for p in result.passages]
    target.with_suffix(".passages.json").write_text(json.dumps(passages, ensure_ascii=False), encoding="utf-8")
    print(f"{name}: {len(pages)} pages, {len(passages)} passages, {len(result.text.split())} words -> {out}")


if __name__ == "__main__":
    main(*sys.argv[1:4])
