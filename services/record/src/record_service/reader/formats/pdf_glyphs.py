"""What a PDF font can tell about a piece of text: how wide it is, and what a glyph is drawn as.

Two jobs for pdf.py, both for text that Chrome writes (its PDF library draws a font as "Type 3":
each letter is a small drawing, and the text in the file is only a table that says which
drawing is which letter).

- Width. A letter that is not in the main font is drawn from a second font, as its own text
  object. pypdf then loses the width of the letter before it and puts a space between the two
  ("yaptı ğ ı her i ş"). With the width, the reader can see that the pieces touch.
- Shape. A glyph the font cannot name as a letter (the table says a private-use sign) can still
  be seen to be a flat bar. A flat bar between two digits is a dash ("1–2").

Everything here is read-only and fails safe: when a font cannot be understood the answer is
"unknown" and the reader leaves the text as pypdf gave it.
"""

import re
from typing import Any

_PdfFont: Any
try:  # pypdf keeps its font reader out of the public names
    from pypdf.generic._font import Font as _PdfFont
except ImportError:  # pragma: no cover  # a later pypdf: the two fixes then switch off
    _PdfFont = None

_RIGHT_TO_LEFT = re.compile("[\u0590-\u08ff\ufb50-\ufdff\ufe70-\ufeff]")
_PATH_WORDS = re.compile(rb"[-+]?\d*\.?\d+|[A-Za-z][A-Za-z0-9]*\*?")
_BAR_RATIO = 3.0
_MAX_PROC = 4096


class FontFacts:
    """Widths and glyph shapes of one font. Built once per font and page."""

    def __init__(self, font: Any) -> None:
        self.type3 = False
        self._font: Any = None
        self._reader: Any = None  # the pypdf font, built when a string has to be read (any type)
        self._reader_tried = False
        self._code_of: dict[str, Any] = {}
        self._scale = 0.001
        self._resource = font
        try:
            self.type3 = str(font.get("/Subtype")) == "/Type3"
            if self.type3 and _PdfFont is not None:  # only Type 3 text is ever mended
                self._font = _PdfFont.from_font_resource(font)
                for code, char in self._font.character_map.items():
                    self._code_of.setdefault(char, code)
            if self.type3:
                matrix = font.get("/FontMatrix")
                self._scale = abs(float(matrix[0])) if matrix else 0.001
        except Exception:  # a broken font is not worth losing the page for
            self._font = None

    def decode(self, operand: Any) -> str | None:
        """The text pypdf makes of one string shown with this font, or None when unsure.

        It follows pypdf's own steps: a text string is taken as it is, a byte string goes
        through the font's encoding and then its table. A right-to-left letter gives None,
        because pypdf may reorder those.
        """
        if isinstance(operand, str):
            return str(operand)
        if not isinstance(operand, (bytes, bytearray)):
            return None
        font = self._font
        if font is None and not self._reader_tried and _PdfFont is not None:
            self._reader_tried = True
            try:
                self._reader = _PdfFont.from_font_resource(self._resource)
            except Exception:  # a broken font is not worth losing the page for
                self._reader = None
        font = font or self._reader
        if font is None:
            return None
        try:
            data = bytes(operand)
            if isinstance(font.encoding, str):
                try:
                    text = data.decode(font.encoding, "surrogatepass")
                except UnicodeDecodeError:
                    text = data.decode(font.encoding, "replace")
            else:
                text = "".join(font.encoding.get(byte, chr(byte)) for byte in data)
            text = "".join(font.character_map.get(char, char) for char in text)
        except Exception:
            return None
        return None if _RIGHT_TO_LEFT.search(text) else text

    def advance(self, text: str) -> float | None:
        """The width of drawn text in letter heights, from this font, or None when unknown."""
        if self.type3:
            return self.width(text)
        font = self._reader
        if font is None:
            return None
        try:
            widths = font.character_widths
            default = widths.get("default")
            total = 0.0
            for char in text:
                value = widths.get(char, default)
                if value is None:
                    return None
                total += float(value)
            return total / 1000
        except Exception:
            return None

    def blank(self) -> float | None:
        """The width of a space in letter heights, from this font, or None when unknown."""
        if self.type3:
            width = self.width(" ")
            if width:
                return width
        font = self._font or self._reader
        try:
            value = float(font.space_width) if font is not None else 0.0
        except (TypeError, ValueError, AttributeError):
            return None
        scale = self._scale if self.type3 else 0.001
        return value * scale if value > 0 else None

    def char_of(self, code: int) -> str | None:
        """The letter the font's table gives for a code of the file, or None."""
        if self._font is None:
            return None
        char = self._font.character_map.get(chr(code))
        return char if isinstance(char, str) else None

    def width(self, text: str) -> float | None:
        """The width of the text in letter heights (ems), or None when a letter has no width."""
        if self._font is None or not self._scale:
            return None
        widths = self._font.character_widths
        total = 0.0
        for char in text:
            value = widths.get(self._code_of.get(char, char))
            if value is None:
                return None
            total += float(value)
        return total * self._scale

    def is_bar(self, char: str) -> bool:
        """Is this glyph drawn as one flat bar, much wider than it is high (a hyphen or a dash)?"""
        if not self.type3 or self._font is None:
            return False
        try:
            code = self._code_of.get(char)
            if code is None:
                return False
            number = ord(code) if isinstance(code, str) else int(code)
            differences = self._resource["/Encoding"].get_object()["/Differences"]
            name, at = None, 0
            for item in differences:
                item = item.get_object()
                if isinstance(item, int):
                    at = item
                else:
                    if at == number:
                        name = item
                        break
                    at += 1
            if name is None:
                return False
            data = self._resource["/CharProcs"].get_object()[name].get_object().get_data()
            return _is_bar(data[:_MAX_PROC])
        except Exception:
            return False


def _is_bar(proc: bytes) -> bool:
    """A glyph drawing that is one filled four-sided shape, wide and flat."""
    stack: list[float] = []
    points: list[tuple[float, float]] = []
    moves = 0
    for word in _PATH_WORDS.findall(proc):
        if word[:1].isalpha():
            op = word.decode("ascii")
            if op == "m":
                moves += 1
                points.append((stack[-2], stack[-1]))
            elif op == "l":
                points.append((stack[-2], stack[-1]))
            elif op == "re":
                x, y, w, h = stack[-4:]
                moves += 1
                points.extend([(x, y), (x + w, y), (x + w, y + h), (x, y + h)])
            elif op not in ("h", "f", "F", "f*", "d0", "d1", "n"):
                return False
            stack.clear()
        else:
            stack.append(float(word))
    if moves != 1 or len(points) < 4:
        return False
    xs = [x for x, _ in points]
    ys = [y for _, y in points]
    width, height = max(xs) - min(xs), max(ys) - min(ys)
    return height > 0 and width >= _BAR_RATIO * height
