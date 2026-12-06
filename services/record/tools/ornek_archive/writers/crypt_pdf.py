"""A PDF that asks for a user password, made with pypdf (already in the lock).

pypdf stamps its own random file identifier, so this file is not the same bytes twice. The
manifest says so (`deterministic: false`) and the tests compare the decrypted text instead.
"""

import io

from pypdf import PdfReader, PdfWriter


def encrypt_pdf(plain: bytes, password: str) -> bytes:
    writer = PdfWriter(clone_from=PdfReader(io.BytesIO(plain)))
    writer.encrypt(user_password=password, owner_password=password + "-owner", algorithm="AES-128")
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()
