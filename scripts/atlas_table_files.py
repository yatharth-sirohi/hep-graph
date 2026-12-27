"""Curves that collaborations publish in files which are not rows of text: a JSON file of
named lists (KATRIN's data release) and the graphs of a ROOT file, alone or as the one
ROOT file of a zip (MINOS+, NOvA).  Standard library only.  `named_columns` gives each
list a column name, so the measurement tool copies a chosen pair as it does from a text
table; nothing is interpolated or moved.

    JSON   "<group>/<key>"
    ROOT   "<directory>/<graph>:x" and ":y"  (TGraph, zlib, LZ4 or LZMA)
"""
from __future__ import annotations

import io
import json
import lzma
import struct
import zipfile
import zlib


def named_columns(body: bytes) -> dict[str, list] | None:
    """Column name to values, or None when this is not a file of one of these kinds."""
    if body[:4] == b"PK\x03\x04":
        with zipfile.ZipFile(io.BytesIO(body)) as archive:
            members = [n for n in archive.namelist() if n.endswith(".root")]
            if len(members) != 1:
                raise ValueError(f"a zip must hold exactly one .root file, not {len(members)}")
            body = archive.read(members[0])
    if body[:4] == b"root":
        return root_graphs(body)
    if body.lstrip()[:1] == b"{":
        data = json.loads(body.decode("utf-8-sig"))
        if "headers" in data:          # HEPData's own shape, read by the tool itself
            return None
        return {f"{group}/{key}": values for group, inside in data.items() if isinstance(inside, dict)
                for key, values in inside.items() if isinstance(values, list)} or None
    return None


def root_graphs(data: bytes) -> dict[str, list]:
    keys = {}
    at, end = struct.unpack(">ii", data[8:16])
    while at < end:
        size = struct.unpack(">i", data[at:at + 4])[0]
        if size <= 0:                  # a freed gap
            at += -size or 4
            continue
        version, length, _, header = struct.unpack(">hiIh", data[at + 4:at + 16])
        width = 8 if version > 1000 else 4
        here = at + 18
        parent = int.from_bytes(data[here + width:here + 2 * width], "big")
        here += 2 * width
        strings = []
        for _ in range(3):             # class, name, title
            count, here = data[here], here + 1
            if count == 255:
                count, here = int.from_bytes(data[here:here + 4], "big"), here + 4
            strings.append(data[here:here + count].decode("latin-1"))
            here += count
        keys[at] = (strings[0], strings[1], parent, length, data[at + header:at + size])
        at += size

    columns: dict[str, list] = {}
    for cls, name, parent, length, packed in keys.values():
        if cls != "TGraph":
            continue
        path, seen = [name], set()
        while parent in keys and keys[parent][0].startswith("TDirectory") and parent not in seen:
            seen.add(parent)
            path.insert(0, keys[parent][1])
            parent = keys[parent][2]
        x, y = graph_points(unpacked(packed, length))
        columns["/".join(path) + ":x"], columns["/".join(path) + ":y"] = x, y
    return columns


def unpacked(packed: bytes, length: int) -> bytes:
    if len(packed) >= length:
        return packed[:length]
    out, at = b"", 0
    while len(out) < length:
        method = packed[at:at + 2]
        size = int.from_bytes(packed[at + 3:at + 6], "little")
        full = int.from_bytes(packed[at + 6:at + 9], "little")
        block, at = packed[at + 9:at + 9 + size], at + 9 + size
        if method == b"ZL":
            out += zlib.decompress(block)
        elif method == b"XZ":
            out += lzma.decompress(block)
        elif method == b"L4":
            out += lz4(block[8:], full)     # the first eight bytes are a checksum
        else:
            raise ValueError(f"a compression this reader does not know: {method!r}")
    return out


def lz4(block: bytes, full: int) -> bytes:
    out, at = bytearray(), 0

    def longer(count):
        nonlocal at
        if count == 15:
            while True:
                extra, at = block[at], at + 1
                count += extra
                if extra != 255:
                    break
        return count

    while at < len(block):
        token, at = block[at], at + 1
        count = longer(token >> 4)
        out += block[at:at + count]
        at += count
        if at >= len(block):
            break
        back, at = block[at] | block[at + 1] << 8, at + 2
        for _ in range(longer(token & 15) + 4):
            out.append(out[-back])
    if len(out) != full:
        raise ValueError("a damaged LZ4 block")
    return bytes(out)


def graph_points(data: bytes) -> tuple[list[float], list[float]]:
    """The points of a streamed TGraph: after the four base classes, the number of points
    and then each array behind one marker byte."""
    at = 6                             # the object's own byte count and version
    for _ in range(4):                 # TNamed, TAttLine, TAttFill, TAttMarker
        count = struct.unpack(">I", data[at:at + 4])[0]
        if not count & 0x40000000:
            raise ValueError("not a TGraph this reader understands")
        at += 4 + (count & 0x3FFFFFFF)
    number = struct.unpack(">i", data[at:at + 4])[0]
    at += 4
    arrays = []
    for _ in range(2):
        at += 1
        arrays.append(list(struct.unpack(f">{number}d", data[at:at + 8 * number])))
        at += 8 * number
    return arrays[0], arrays[1]
