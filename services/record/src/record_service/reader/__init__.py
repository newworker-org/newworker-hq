"""The reader: one kept file in, text with page numbers and passages out. No database."""

from .core import count_pages, read_file
from .result import Limits, Page, PageCount, Passage, ReadResult

__all__ = ["Limits", "Page", "PageCount", "Passage", "ReadResult", "count_pages", "read_file"]
