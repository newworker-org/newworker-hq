"""A small PNG, a photo of a whiteboard: grey shapes on a light ground. zlib and struct only."""

import random
import struct
import zlib


def _chunk(kind: bytes, data: bytes) -> bytes:
    body = kind + data
    return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)


def make_png(rng: random.Random, width: int = 640, height: int = 480) -> bytes:
    shapes = [
        (rng.randint(20, width - 200), rng.randint(20, height - 120), rng.randint(60, 180),
         rng.randint(20, 90), rng.randint(60, 140))
        for _ in range(7)
    ]  # fmt: skip
    rows: list[bytes] = []
    noise = rng.randbytes(width * 8)
    for y in range(height):
        row = bytearray(bytes(228 + (b >> 5) for b in noise[(y % 8) * width : (y % 8 + 1) * width]))
        for x0, y0, w, h, grey in shapes:
            if y0 <= y < y0 + h:
                bar = y in (y0, y0 + h - 1)
                for x in range(x0, min(x0 + w, width)):
                    if bar or x in (x0, x0 + w - 1):
                        row[x] = grey
        rows.append(b"\x00" + bytes(row))
    header = struct.pack(">IIBBBBB", width, height, 8, 0, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _chunk(b"IHDR", header)
        + _chunk(b"IDAT", zlib.compress(b"".join(rows), 6))
        + _chunk(b"IEND", b"")
    )
