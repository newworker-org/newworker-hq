"""Reading a long document in page ranges (docs/contracts/intake.md, "A long document")."""

PAGE_RANGE_PAGES = 50
"""The most pages one page-range task reads (`PAGE_RANGE_PAGES` in packages/contracts). A
longer PDF is cut into ranges of this many pages: 1-50, 51-100, and so on."""
