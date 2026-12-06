"""Writes one file from its spec and says where every planted value landed."""

import io
from pathlib import Path

from ..model import FileResult, FileSpec, Placement
from ..seeds import rng
from . import image, text
from .crypt_pdf import encrypt_pdf
from .ooxml import write_docx, write_pptx, write_xlsx
from .pdf import write_scan_pdf, write_text_pdf
from .sink import Sink
from .zips import write_zip


def write_file(spec: FileSpec, dest: Path, tmp: Path, seed: int) -> FileResult:
    """Write `spec` to `dest` (a file path). `tmp` holds the temporary files of ZIP members."""
    random = rng(seed, spec.company, spec.file_id)
    placements: list[Placement] = []
    members: list[FileResult] = []
    pages = 1
    deterministic = True
    with Sink(dest, spec.file_date) as sink:
        kind = spec.kind
        if kind == "pdf_text":
            pages, placements = write_text_pdf(sink, spec, random)
        elif kind in ("pdf_scan", "pdf_mixed"):
            pages = write_scan_pdf(sink, spec, random)
        elif kind in ("pdf_password", "pdf_damaged"):
            buffer = io.BytesIO()
            pages, _ = write_text_pdf(buffer, spec, random)
            data = buffer.getvalue()
            if kind == "pdf_password":
                assert spec.password
                sink.write(encrypt_pdf(data, spec.password))
                deterministic = False
            else:
                sink.write(data[: len(data) // 2])
        elif kind == "docx":
            placements = write_docx(sink, spec)
        elif kind == "pptx":
            placements, pages = write_pptx(sink, spec)
        elif kind == "xlsx":
            placements, pages = write_xlsx(sink, spec)
        elif kind in ("txt", "hidden"):
            data, placements = text.write_txt(spec, random)
            sink.write(data)
        elif kind == "md":
            data, placements = text.write_md(spec, random)
            sink.write(data)
        elif kind == "eml":
            data, placements = text.write_eml(spec, random)
            sink.write(data)
        elif kind in ("html", "html_fragment"):
            data, placements = text.write_html(spec, random, kind == "html_fragment")
            sink.write(data)
        elif kind == "csv":
            data, placements = text.write_csv(spec)
            sink.write(data)
        elif kind == "rtf":
            sink.write(text.write_rtf(spec))
        elif kind == "png":
            sink.write(image.make_png(random))
        elif kind == "zip":
            members = write_zip(
                sink, spec, tmp, lambda member, temp: write_file(member, temp, tmp, seed)
            )
        elif kind == "empty":
            pass
        else:
            raise ValueError(f"unknown kind {kind}")
    return FileResult(
        path=spec.path,
        bytes=sink.size,
        sha256=sink.hexdigest(),
        pages=pages,
        deterministic=deterministic,
        placements=placements,
        members=members,
    )
