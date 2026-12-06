"""What every writer shares: the text of a block and where its values landed."""

from collections.abc import Sequence
from typing import IO, Protocol, cast

from ..model import Block, Placement


def row_text(block: Block, excel: bool) -> str:
    return " | ".join(cell.shown(excel) for cell in block.cells)


def block_text(block: Block, excel: bool = False) -> str:
    return row_text(block, excel) if block.kind == "row" else block.text


def place(block: Block, where: dict[str, int | str], excel: bool = False) -> list[Placement]:
    """One placement for each value of the block. `where` may name a column's cell later."""
    out: list[Placement] = []
    text = block_text(block, excel)
    for ref in block.refs:
        written = ref.written
        if block.kind == "row" and 0 <= ref.col < len(block.cells):
            written = block.cells[ref.col].shown(excel)
        out.append(Placement(ref.kind, ref.id, dict(where), written, text))
    return out


def column_letter(index: int) -> str:
    name = ""
    while index >= 0:
        name = chr(65 + index % 26) + name
        index = index // 26 - 1
    return name


def chunks(items: Sequence[str], size: int = 2000) -> list[str]:
    return ["".join(items[i : i + size]) for i in range(0, len(items), size)]


class Out(Protocol):
    def write(self, data: bytes, /) -> int: ...
    def tell(self) -> int: ...
    def flush(self) -> None: ...


def as_io(out: Out) -> IO[bytes]:
    """A sink passed where `zipfile` wants a file. It has no seek, on purpose."""
    return cast(IO[bytes], out)
