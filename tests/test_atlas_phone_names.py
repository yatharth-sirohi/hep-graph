"""Backlog 1.18: the phone layout calls the front door by the name it shows."""
from __future__ import annotations

import re
from pathlib import Path

ATLAS = Path(__file__).resolve().parents[1] / "static" / "atlas"


def test_the_phone_name_of_the_front_door_is_its_title() -> None:
    title = re.search(r'<h2 id="start-title"[^>]*>([^<]+)</h2>', (ATLAS / "index.html").read_text()).group(1)
    phone = (ATLAS / "js" / "phone.js").read_text()
    label = re.search(r"getElementById\('start-card'\),\s*dialogLabel: \(\) => '([^']+)'", phone).group(1)
    assert label == title
