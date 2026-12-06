"""Per-file random streams. Nothing here reads the clock, hash() or the order of a set."""

import hashlib
import random


def rng(seed: int, company: str, file_id: str) -> random.Random:
    digest = hashlib.sha256(f"{seed}:{company}:{file_id}".encode()).digest()
    return random.Random(int.from_bytes(digest, "big"))
