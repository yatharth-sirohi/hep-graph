#!/usr/bin/env python3
"""Pack the CMS Open Data dimuon table for "Find a particle in real collision data".

Source: CERN Open Data record 545, file Dimuon_DoubleMu.csv (CC0), fetched through the
project's cached fetcher.  Its size and Adler-32 must equal what data/atlas/models/
find-particle.json quotes from the record; then static/atlas/events/<name>.bin.gz is written
and the file's `events` block (bytes, sha256) is brought up to date.

Layout of the packed file, after gunzip, for N events:
  nine columns of little-endian int32, each stored byte-shuffled (all the lowest bytes first,
  then the next, ...): run, event, px1, py1, pz1, px2, py2, pz2, M  (momenta and M: GeV * 1e4)
  then N bytes of flags: bit 0 muon 1 is global, bit 1 muon 2 is global, bit 2 muon 1 is +1.
  (The two charges are always opposite in this table.)
The columns E, pt, eta and phi of the table are not stored: they follow from px, py, pz and
the muon mass.

  python scripts/atlas_dimuon.py            write the file
  python scripts/atlas_dimuon.py --check    say whether it is up to date
"""
from __future__ import annotations

import array
import csv
import gzip
import hashlib
import io
import json
import math
import sys
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / 'scripts'))

DATA = ROOT / 'data' / 'atlas' / 'models' / 'find-particle.json'
SCALE = 10000
COLUMNS = ('Run', 'Event', 'px1', 'py1', 'pz1', 'px2', 'py2', 'pz2', 'M')
INTEGERS = ('Run', 'Event')


def shuffled(values: array.array) -> bytes:
    if sys.byteorder != 'little':
        values.byteswap()
    raw = values.tobytes()
    return b''.join(raw[k::4] for k in range(4))


def pack(text: str) -> bytes:
    """The CSV's rows as the packed (not yet gzipped) bytes. Every stored number must give
    back the table's own text, or this raises."""
    rows = list(csv.DictReader(io.StringIO(text)))
    out = []
    for name in COLUMNS:
        values = array.array('i')
        for row in rows:
            said = row[name].strip()
            if name in INTEGERS:
                number = int(said)
            else:
                number = round(float(said) * SCALE)
                if abs(number / SCALE - float(said)) > 1e-9:
                    raise ValueError(f'{name} = {said} does not fit 4 decimals')
            values.append(number)
        out.append(shuffled(values))
    flags = bytearray()
    for row in rows:
        if {row['Q1'], row['Q2']} != {'1', '-1'} or {row['type1'], row['type2']} - {'G', 'T'}:
            raise ValueError(f'unexpected charge or muon type in event {row["Event"]}')
        flags.append((row['type1'] == 'G') | (row['type2'] == 'G') << 1 | (row['Q1'] == '1') << 2)
    return b''.join(out) + bytes(flags)


def main(argv: list[str]) -> int:
    import atlas_import
    from hepgraph.atlas.load import dump_json

    record = json.loads(DATA.read_text(encoding='utf-8'))
    events = record['events']
    atlas_import.page(events['url'])
    raw = atlas_import.fetcher()._paths(events['url'])[0].read_bytes()
    if len(raw) != events['source_size'] or f'adler32:{zlib.adler32(raw):08x}' != events['source_checksum']:
        print(f'the fetched file is not the record\'s: {len(raw)} bytes, adler32:{zlib.adler32(raw):08x}')
        return 1
    packed = pack(raw.decode('ascii'))
    count = len(packed) // (4 * len(COLUMNS) + 1)
    body = gzip.compress(packed, 9, mtime=0)
    target = ROOT / 'static' / 'atlas' / events['path']
    said = {'count': count, 'bytes': len(body), 'sha256': hashlib.sha256(body).hexdigest()}
    if '--check' in argv:
        ok = target.is_file() and target.read_bytes() == body and all(events[k] == v for k, v in said.items())
        print('up to date' if ok else 'out of date')
        return 0 if ok else 1
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(body)
    events.update(said)
    DATA.write_text(dump_json(record), encoding='utf-8')
    print(f'{target.relative_to(ROOT)}: {count} events, {len(body)} bytes')
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv[1:]))
