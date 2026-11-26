"""The reader: one kept file in, text with page numbers and passages out. No database."""

from .core import read_file
from .result import Limits, Page, Passage, ReadResult

__all__ = ["Limits", "Page", "Passage", "ReadResult", "read_file"]
