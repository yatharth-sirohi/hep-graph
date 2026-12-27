#!/usr/bin/env python3
"""Turn short, checked specs into canonical HEP Atlas records.

A researcher writes what a source says; this script fetches the source, refuses
anything it cannot find there, and writes the full record in the ontology's shape
(docs/HEP_ATLAS_ONTOLOGY.md).  It never fills a value from memory: a quote that is
not in the fetched text, a number that is not in its quote, or an institution it
cannot match is reported and *not* written.

    python scripts/atlas_import.py fetch URL|arXiv-id [--grep REGEX]
        Fetch through the shared, throttled cache and print the text (or matches).

    python scripts/atlas_import.py results SPEC.json [--dry-run]
        A list of results.  See RESULT_SPEC below.

    python scripts/atlas_import.py affiliations arXiv-id|URL
        Candidate affiliation lines of a paper, one per line, ready for a roster spec.

    python scripts/atlas_import.py openalex DOI --collaboration ID [--out SPEC.json]
        A roster spec drafted from a paper's OpenAlex record (CC0): every affiliation printed on
        the paper.  Each line is matched to an institution twice, by the names in the line
        (this script) and by OpenAlex; where the two disagree the line is left for a person,
        with both candidates under "check".

    python scripts/atlas_import.py roster SPEC.json [--dry-run]
        One collaboration's member institutions.  See ROSTER_SPEC below.

RESULT_SPEC (one object per result; * = required)
    slug*, experiment_ids*, result_type*, plain*, technical*, why_it_matters*, topic_ids*
    arxiv | doi* (either)      the publication; both when both exist
    quote_url                  a page holding the claim quote when arXiv/Crossref do not
    claim*                     {"quote": verbatim words from the title/abstract, "locator": "..."}
    key_value                  {"value", "unit", "dimension", "display", "quote", "locator", "note"?, "approx"?}
    key_value_text             {"value", "quote", "locator", "note"?}
    significance               {"value", "quote", "locator"}
    date                       only to override the date read from arXiv / Crossref:
                               {"value", "quote"?, "locator", "note"?, "kind"}
    collaboration_ids, facility_ids, detector_ids, notes, aliases, tier   (defaults: from the experiment)

ROSTER_SPEC
    collaboration_id*, evidence_class*, locator*, note
    source*                    {"arxiv": id}, {"openalex_doi": doi} or {"url", "title", "publisher", "source_type"}
    evidence_date              YYYY-MM of the paper (read from arXiv when omitted)
    members*                   [{"quote": the line as printed, "ror"?: id, "institution_id"?: id,
                                 "country"?: "US", "skip"?: reason}] or plain strings
"""
from __future__ import annotations

import argparse
import datetime as _dt
import fcntl
import html
import json
import os
import re
import sys
import time
import unicodedata
import urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))

import atlas_quote_check as qc  # noqa: E402
from hepgraph.atlas import schema  # noqa: E402
from hepgraph.atlas.load import dump_json  # noqa: E402

ATLAS = ROOT / "data" / "atlas"
CACHE = Path(os.environ.get("HEP_ATLAS_CACHE", ROOT / "work" / "atlas-cache"))
ROR_DUMP = os.environ.get("HEP_ATLAS_ROR")  # a ROR data-dump JSON (https://zenodo.org/communities/ror-data, CC0)
TODAY = os.environ.get("HEP_ATLAS_TODAY") or _dt.date.today().isoformat()
MAX_QUOTE, MAX_PLAIN_WORDS = 300, 60
HOST_GAP = {"arxiv.org": 2.0, "export.arxiv.org": 3.0, "api.crossref.org": 0.5, "api.openalex.org": 0.2}


class Rejected(Exception):
    """A spec that the source does not support."""


# ------------------------------------------------------------------- fetching

class SharedFetcher(qc.Fetcher):
    """The quote checker's cached fetcher, throttled across processes as well as threads:
    several imports can run at once without hammering one host."""

    def _download(self, url, raw_p):
        host = urllib.parse.urlsplit(url).netloc.lower()
        gate = self.cache / f"host-{re.sub(r'[^a-z0-9.-]', '_', host)}.lock"
        with open(gate, "a+") as handle:
            fcntl.flock(handle, fcntl.LOCK_EX)
            handle.seek(0)
            last = float(handle.read() or 0)
            pause = last + HOST_GAP.get(host, 1.0) - time.time()
            if pause > 0:
                time.sleep(min(pause, 10))
            try:
                return super()._download(url, raw_p)
            finally:
                handle.seek(0)
                handle.truncate()
                handle.write(str(time.time()))


FETCH = None


def fetcher() -> SharedFetcher:
    global FETCH
    if FETCH is None:
        FETCH = SharedFetcher(CACHE, retry_429=True)
    return FETCH


def page(url: str) -> str:
    text, meta = fetcher().get_text(url)
    if text is None:
        raise Rejected(f"cannot read {url}: {meta.get('error')}")
    return text


def raw(url: str) -> str:
    page(url)
    return fetcher()._paths(url)[0].read_bytes().decode("utf-8", "replace")


def arxiv_id(value: str) -> str | None:
    match = re.search(r"(?:arxiv[:./]|abs/|pdf/|^)((?:\d{4}\.\d{4,5})|(?:[a-z-]+(?:\.[A-Z]{2})?/\d{7}))(?:v\d+)?", value or "", re.I)
    return match.group(1) if match else None


def arxiv_meta(aid: str) -> dict:
    """Title, first submission date and its wording, journal reference and DOI from the listing page."""
    url = f"https://arxiv.org/abs/{aid}"
    text, source = page(url), raw(url)

    def tag(name):
        found = re.search(rf'<meta name="{name}" content="([^"]*)"', source)
        return html.unescape(found.group(1)).strip() if found else None

    submitted = re.search(r"Submitted on (\d{1,2} [A-Z][a-z]{2} \d{4})(?: \(v1\))?", re.sub(r"\s+", " ", text))
    if not submitted:
        raise Rejected(f"no submission date on {url}")
    jref = re.search(r'<td class="tablecell jref">([^<]+)</td>', source)
    return {
        "title": re.sub(r"\s+", " ", tag("citation_title") or ""),
        "date": _dt.datetime.strptime(submitted.group(1), "%d %b %Y").date().isoformat(),
        "date_quote": submitted.group(0),
        "doi": tag("citation_doi"),
        "journal": re.sub(r"\s+", " ", html.unescape(jref.group(1))).strip() if jref else None,
        "url": url,
    }


def crossref_meta(doi: str) -> dict:
    record = json.loads(raw(f"https://api.crossref.org/works/{urllib.parse.quote(doi, safe='/')}"))["message"]
    parts = next((record[k]["date-parts"][0] for k in ("published-print", "published", "published-online", "issued")
                  if record.get(k, {}).get("date-parts", [[None]])[0][0]), None)
    if not parts:
        raise Rejected(f"Crossref gives no date for {doi}")
    journal = (record.get("container-title") or [""])[0]
    where = " ".join(x for x in (journal, record.get("volume"), record.get("page") or record.get("article-number")) if x)
    return {
        "title": html.unescape(re.sub(r"<[^>]+>|\s+", " ", (record.get("title") or [""])[0])).strip(),
        "date": "-".join(f"{p:02d}" if i else str(p) for i, p in enumerate(parts)),
        "journal": f"{where} ({parts[0]})" if where else None,
        "abstract": re.sub(r"<[^>]+>", " ", html.unescape(record.get("abstract") or "")),
        "url": f"https://doi.org/{doi}",
    }


# ------------------------------------------------------------------ the store

def openalex_url(doi: str) -> str:
    return f"https://api.openalex.org/works/doi:{doi.lower()}?select=id,doi,title,publication_date,primary_location,authorships"


# An author's address printed after the institution is no part of the institution's name.
EMAIL = re.compile(r"\s*[;.,:]?\s*(?:e-?mail:?\s*)?[\w.+-]+@[\w-]+(?:\.[\w-]+)+.*$", re.I | re.S)


def openalex_meta(doi: str) -> dict:
    """The paper as OpenAlex holds it: title, date, journal, and each printed affiliation with the ROR ids OpenAlex gives it."""
    work = json.loads(raw(openalex_url(doi)))
    lines: dict[str, dict] = {}
    placed = 0
    for author in work["authorships"]:
        rors = {i["id"]: i.get("ror") for i in author["institutions"]}
        placed += bool(author.get("affiliations"))
        for one in author.get("affiliations") or []:
            line = EMAIL.sub("", re.sub(r"\s+", " ", html.unescape(one["raw_affiliation_string"]))).strip(" ;,.")
            row = lines.setdefault(line, {"authors": 0, "ror": []})
            row["authors"] += 1
            row["ror"] += [rors[i] for i in one["institution_ids"] if rors.get(i) and rors[i] not in row["ror"]]
    journal = ((work.get("primary_location") or {}).get("source") or {}).get("display_name")
    return {"title": html.unescape(re.sub(r"<[^>]+>", "", work["title"] or "")), "date": work["publication_date"], "doi": doi.lower(), "journal": journal,
            "url": openalex_url(doi), "authors": len(work["authorships"]), "placed": placed, "lines": lines}


def slugify(name: str) -> str:
    ascii_name = unicodedata.normalize("NFKD", name.replace("ß", "ss").replace("ø", "o").replace("ł", "l").replace("Ł", "L").replace("đ", "d").replace("ı", "i")).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", ascii_name.lower().replace("'", "")).strip("-")


def load_dir(name: str) -> dict[str, dict]:
    return {r["id"]: r for r in (json.loads(p.read_text()) for p in (ATLAS / name).glob("*.json"))}


def write(kind: str, record: dict, dry: bool) -> None:
    path = ATLAS / kind / f"{record['id'].split(':', 1)[1]}.json"
    if dry:
        return
    temporary = path.with_suffix(f".{os.getpid()}.tmp")
    temporary.write_text(dump_json(record))
    temporary.replace(path)


def ident(value) -> str:
    return value if isinstance(value, str) else (value or {}).get("id") or (value or {}).get("value")


def find_source(sources: dict, aid: str | None, doi: str | None, url: str | None) -> dict | None:
    """An existing record of the same paper or page, so one paper is one source."""
    want = (url or "").rstrip("/").lower()
    for record in sources.values():
        ref = record.get("reference") or {}
        have = arxiv_id(str(ref.get("arxiv") or "")) or (arxiv_id(record.get("url") or "") if "arxiv.org" in (record.get("url") or "") else None)
        if aid and have and have.lower() == aid.lower():
            return record
        if doi and str(ref.get("doi") or "").lower() == doi.lower():
            return record
        have_url = (record.get("url") or "").rstrip("/").lower()
        if have_url and (have_url == want or (doi and have_url.endswith(f"doi.org/{doi.lower()}"))):
            return record
    return None


def source_record(slug: str, *, title, url, publisher, source_type, date, reference, excerpt="", retrieval="full_text") -> dict:
    return {
        "accessed": TODAY, "date": date, "excerpt": excerpt[:MAX_QUOTE], "id": f"src:{slug}",
        "link_check": {"http_status": None, "last_checked": None, "redirect": None},
        "publisher": publisher, "reference": {k: v for k, v in reference.items() if v},
        "retrieval": retrieval, "schema": schema.SCHEMA_TAG, "source_type": source_type,
        "title": title, "type": "src", "url": url,
    }


# --------------------------------------------------------------------- results

def supported(texts: dict[str, qc.SourceText], quote: str, what: str) -> str:
    """The first text that carries `quote` word for word, or a Rejected with the nearest wording."""
    if not quote or not quote.strip():
        raise Rejected(f"{what}: empty quote")
    if len(quote) > MAX_QUOTE:
        raise Rejected(f"{what}: quote is {len(quote)} characters (limit {MAX_QUOTE})")
    nearest = ""
    for name, text in texts.items():
        verdict = text.classify(quote)
        if verdict["class"] in ("verbatim", "segments"):
            return name
        nearest = verdict.get("window") or nearest
    raise Rejected(f"{what}: quote not found in {', '.join(texts)}; nearest wording: {nearest[:260]!r}")


def import_result(spec: dict, stores: dict, dry: bool) -> str:
    slug = spec["slug"]
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]*", slug):
        raise Rejected("bad slug")
    experiments = [stores["experiments"].get(ident(e)) for e in spec["experiment_ids"]]
    if None in experiments:
        raise Rejected(f"unknown experiment in {spec['experiment_ids']}")
    words = len(spec["plain"].split())
    if words > MAX_PLAIN_WORDS:
        raise Rejected(f"plain summary is {words} words (limit {MAX_PLAIN_WORDS})")
    for topic in spec["topic_ids"]:
        if topic not in stores["topics"]:
            raise Rejected(f"unknown topic {topic}")
    if spec["result_type"] not in schema.RESULT_TYPES:
        raise Rejected(f"unknown result_type {spec['result_type']}")

    aid, doi = arxiv_id(spec.get("arxiv") or ""), spec.get("doi")
    if not aid and not doi:
        raise Rejected("a result needs an arXiv id or a DOI")
    texts: dict[str, qc.SourceText] = {}
    paper = arxiv_meta(aid) if aid else crossref_meta(doi)
    if aid:
        texts["arXiv abstract page"] = qc.SourceText(page(paper["url"]))
        try:
            texts["arXiv PDF"] = qc.SourceText(page(f"https://arxiv.org/pdf/{aid}"))
        except Rejected:
            pass  # withdrawn or source-only papers: the abstract page still stands
        doi = doi or paper["doi"]
    else:
        texts["Crossref record"] = qc.SourceText(f"{paper['title']}\n{paper['abstract']}")
    journal = spec.get("journal") or paper["journal"]
    if spec.get("quote_url"):
        texts[spec["quote_url"]] = qc.SourceText(page(spec["quote_url"]))

    collaborations = spec.get("collaboration_ids")
    if collaborations is None:
        collaborations = sorted({ident(c) for e in experiments for c in e.get("collaboration_ids") or []})
    facilities = spec.get("facility_ids")
    if facilities is None:
        facilities = sorted({r["facility_id"] for e in experiments for r in e.get("facility_roles") or [] if r.get("facility_id")})
    names = {e["id"] for e in experiments}
    detectors = spec.get("detector_ids")
    if detectors is None:
        detectors = sorted(d["id"] for d in stores["detectors"].values() if d.get("experiment_id") in names
                           or names & {ident(x) for x in d.get("experiment_ids") or []})

    main = find_source(stores["sources"], aid, doi, paper["url"])
    publisher = spec.get("publisher") or " / ".join(
        [stores["collaborations"][c]["name"] for c in collaborations[:1] if c in stores["collaborations"]] + ([journal] if journal else [])) or experiments[0]["name"]
    if main is None:
        main = source_record(slug, title=paper["title"], url=paper["url"], publisher=publisher,
                             source_type="journal_article" if journal or not aid else "arxiv",
                             date=paper["date"][:7], reference={"arxiv": aid, "doi": doi, "journal": journal},
                             excerpt=spec["claim"]["quote"])
        if main["id"] in stores["sources"]:
            raise Rejected(f"{main['id']} exists for another paper")
        new_sources = [main]
    else:
        new_sources = []
    cited = [main["id"]]
    quote_source = main["id"]
    if spec.get("quote_url"):
        other = find_source(stores["sources"], None, None, spec["quote_url"])
        if other is None:
            other = source_record(f"{slug}-quote", title=spec.get("quote_title") or paper["title"], url=spec["quote_url"],
                                  publisher=spec.get("quote_publisher") or publisher,
                                  source_type=spec.get("quote_source_type") or "journal_article",
                                  date=paper["date"][:7], reference={}, excerpt=spec["claim"]["quote"])
            new_sources.append(other)
        quote_source = other["id"]
        cited.append(other["id"])

    def evidence(row: dict, what: str) -> dict:
        found = supported(texts, row.get("quote"), what)
        return {"confidence": "verified", "locator": row.get("locator") or found, "note": row.get("note", ""),
                "quote": row["quote"], "sources": [quote_source if found == spec.get("quote_url") else main["id"]],
                "verified_at": TODAY}

    claim = evidence(spec["claim"], "claim")
    keyword = schema.RESULT_CLAIM_KEYWORDS.get(spec["result_type"])
    if keyword and keyword not in (claim["quote"] + " " + paper["title"]).lower():
        raise Rejected(f"result_type {spec['result_type']} needs {keyword!r} in the claim quote or the title")
    if spec["result_type"] == "discovery" and not spec.get("significance"):
        raise Rejected("a discovery needs its significance as published")

    if spec.get("date"):
        given = spec["date"]
        date_kind = given.get("kind") or "publication"
        date = {"confidence": given.get("confidence", "verified"), "locator": given.get("locator", ""), "note": given.get("note", ""),
                "sources": [quote_source], "value": given["value"], "verified_at": TODAY}
        if given.get("quote"):
            date.update(evidence(given, "date"))
            date["value"] = given["value"]
    elif aid:
        date_kind = "preprint"
        date = {"confidence": "verified", "locator": f"arXiv:{aid}, submission history",
                "note": "arXiv v1 submission date." + (f" Published as {journal}." if journal else ""),
                "quote": paper["date_quote"], "sources": [main["id"]], "value": paper["date"], "verified_at": TODAY}
    else:
        date_kind = "publication"
        date = {"confidence": "verified", "locator": f"Crossref record of doi:{doi}, publication date",
                "note": "Publication date.", "sources": [main["id"]], "value": paper["date"], "verified_at": TODAY}

    key_value = None
    if spec.get("key_value"):
        given = spec["key_value"]
        key_value = {**evidence(given, "key_value"), "approx": bool(given.get("approx")), "dimension": given["dimension"],
                     "display": given["display"], "unit": given["unit"], "value": given["value"]}
        if given["unit"] not in schema.UNITS.get(given["dimension"], ()):
            raise Rejected(f"key_value: unit {given['unit']!r} is not one of {schema.UNITS.get(given['dimension'])}")
        if not qc.number_in_quote(float(given["value"]), given["quote"]):
            raise Rejected(f"key_value: {given['value']} is not in its quote {given['quote']!r}")
    key_text = None
    if spec.get("key_value_text"):
        key_text = {**evidence(spec["key_value_text"], "key_value_text"), "value": spec["key_value_text"]["value"]}
    significance = None
    if spec.get("significance"):
        significance = {**evidence(spec["significance"], "significance"), "value": spec["significance"]["value"]}

    def link(url):
        return {"confidence": "verified", "note": "", "sources": [main["id"]], "value": url, "verified_at": TODAY}

    publication = {"url": paper["url"]}
    if aid:
        publication["arxiv"] = aid
    if doi:
        publication["doi"] = doi
    record = {
        "aliases": spec.get("aliases") or [], "announced": None,
        "claim": {"locator": claim["locator"], "quote": claim["quote"], "sources": claim["sources"]},
        "collaboration_ids": collaborations,
        "coverage": {"researched": "full", "tier": spec.get("tier") or (experiments[0].get("coverage") or {}).get("tier") or "C"},
        "date": date, "date_kind": date_kind, "detector_ids": detectors,
        "experiment_ids": [e["id"] for e in experiments], "facility_ids": facilities, "hepdata": None,
        "id": f"result:{slug}", "key_value": key_value, "key_value_text": key_text, "links": {"website": link(paper["url"])},
        "name": paper["title"], "notes": spec.get("notes") or [], "official_url": link(paper["url"]),
        "publication": publication, "publication_source_id": main["id"],
        "published": None, "result_type": spec["result_type"], "schema": schema.SCHEMA_TAG,
        "significance": significance, "sources": cited,
        "summary": {"plain": spec["plain"], "technical": spec["technical"]},
        "title": paper["title"], "topic_ids": spec["topic_ids"], "type": "result", "why_it_matters": spec["why_it_matters"],
    }
    for source in new_sources:
        write("sources", source, dry)
        stores["sources"][source["id"]] = source
    write("results", record, dry)
    return f"{record['id']}  {date['value']}  {spec['result_type']}  {paper['title'][:80]}"


def cmd_results(args) -> int:
    stores = {k: load_dir(k) for k in ("experiments", "sources", "collaborations", "detectors")}
    topics = json.loads((ATLAS / "topics" / "topics.json").read_text()) if (ATLAS / "topics" / "topics.json").exists() else []
    stores["topics"] = {t["id"] for t in topics} | {
        t["id"] for p in (ATLAS / "topics").glob("*.json") for t in ([json.loads(p.read_text())] if isinstance(json.loads(p.read_text()), dict) else json.loads(p.read_text())) if "id" in t}
    failed = 0
    for spec in json.loads(Path(args.spec).read_text()):
        try:
            print("OK      ", import_result(spec, stores, args.dry_run))
        except (Rejected, KeyError) as exc:
            failed += 1
            print("REJECTED", spec.get("slug"), "-", f"missing field {exc}" if isinstance(exc, KeyError) else exc)
    return 1 if failed else 0


# --------------------------------------------------------------------- rosters

COUNTRY_NAMES = {
    "united states": "US", "united states of america": "US", "usa": "US", "u.s.a": "US", "united kingdom": "GB", "uk": "GB",
    "u.k": "GB", "england": "GB", "scotland": "GB", "wales": "GB", "northern ireland": "GB", "germany": "DE", "france": "FR",
    "italy": "IT", "italia": "IT", "spain": "ES", "switzerland": "CH", "japan": "JP", "china": "CN", "p. r. china": "CN",
    "people's republic of china": "CN", "pr china": "CN", "p.r. china": "CN", "russia": "RU", "russian federation": "RU",
    "poland": "PL", "portugal": "PT", "netherlands": "NL", "the netherlands": "NL", "belgium": "BE", "sweden": "SE",
    "norway": "NO", "denmark": "DK", "finland": "FI", "austria": "AT", "czech republic": "CZ", "czechia": "CZ", "slovakia": "SK",
    "slovenia": "SI", "slovak republic": "SK", "croatia": "HR", "hungary": "HU", "romania": "RO", "bulgaria": "BG", "greece": "GR",
    "cyprus": "CY", "turkey": "TR", "türkiye": "TR", "turkiye": "TR", "israel": "IL", "india": "IN", "south korea": "KR", "korea": "KR", "republic of korea": "KR",
    "taiwan": "TW", "australia": "AU", "new zealand": "NZ", "canada": "CA", "mexico": "MX", "méxico": "MX", "brazil": "BR", "brasil": "BR", "argentina": "AR",
    "chile": "CL", "colombia": "CO", "peru": "PE", "ecuador": "EC", "south africa": "ZA", "morocco": "MA", "egypt": "EG",
    "armenia": "AM", "georgia": "GE", "ukraine": "UA", "belarus": "BY", "kazakhstan": "KZ", "uzbekistan": "UZ", "azerbaijan": "AZ", "serbia": "RS",
    "montenegro": "ME", "estonia": "EE", "latvia": "LV", "lithuania": "LT", "ireland": "IE", "iran": "IR", "pakistan": "PK",
    "malaysia": "MY", "thailand": "TH", "vietnam": "VN", "viet nam": "VN", "philippines": "PH", "indonesia": "ID", "singapore": "SG",
    "saudi arabia": "SA", "united arab emirates": "AE", "qatar": "QA", "bangladesh": "BD", "sri lanka": "LK", "cuba": "CU",
    "costa rica": "CR", "bolivia": "BO", "paraguay": "PY", "uruguay": "UY", "venezuela": "VE", "namibia": "NA", "madagascar": "MG",
    "luxembourg": "LU", "iceland": "IS", "malta": "MT", "vatican city state": "VA", "vatican city": "VA", "bosnia and herzegovina": "BA", "north macedonia": "MK", "albania": "AL", "tunisia": "TN", "algeria": "DZ", "lebanon": "LB", "jordan": "JO", "kenya": "KE", "nigeria": "NG", "ghana": "GH", "nepal": "NP", "jpn": "JP", "deutschland": "DE", "españa": "ES", "schweiz": "CH", "suisse": "CH", "the people's republic of china": "CN", "usa.": "US", "monaco": "MC", "hong kong": "HK", "macau": "MO", "mongolia": "MN", "palestine": "PS",
}
US_STATES = set("AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC".split())
US_STATE_NAMES = {"alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware", "florida", "hawaii", "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine", "maryland", "massachusetts", "michigan", "minnesota", "mississippi", "missouri", "montana", "nebraska", "nevada", "new hampshire", "new jersey", "new mexico", "new york", "north carolina", "north dakota", "ohio", "oklahoma", "oregon", "pennsylvania", "rhode island", "south carolina", "south dakota", "tennessee", "texas", "utah", "vermont", "virginia", "washington", "west virginia", "wisconsin", "wyoming"}


def country_in(line: str) -> str | None:
    """The country an affiliation line ends in, when it says so."""
    parts = [p.strip(" .;").lower() for p in re.split(r"[,;()]", line) if p.strip(" .;")]
    for part in reversed(parts[-3:]):
        clean = re.sub(r"[\d-]+", "", part).strip()
        if clean == "georgia" and parts[-1].strip() in ("usa", "u.s.a", "united states"):
            return "US"
        if clean in COUNTRY_NAMES:
            return COUNTRY_NAMES[clean]
        if clean in US_STATE_NAMES:
            return "US"
    tail = parts[-1].upper() if parts else ""
    if re.match(r"^[A-Z]{2} \d{5}", tail) or tail in US_STATES:
        return "US"
    return None


UNIVERSITY_WORDS = r"universita(?:t|s|ts|a)?|universite|universidade?|universitat|uniwersytet|univerzita|univerza|univerzitet|universiteit|universitet|universitetet|universite|univ"


def fold(name: str) -> str:
    """A name reduced to what identifies it: accents, articles, punctuation and the word for "university" in other languages removed."""
    text = unicodedata.normalize("NFKD", name.replace("ß", "ss").replace("ø", "o").replace("ł", "l").replace("ı", "i").replace("’", "'").replace("&", " and ")).encode("ascii", "ignore").decode().lower()
    text = re.sub(r"\b[dl]'", " ", text)
    text = re.sub(r"\b(the|of|de|di|du|des|degli|della|dell|del|la|le|for|in|and|e|et|und|fur|fuer|der|die|da|do|dos|at|studi|stfc|im|am|a)\b|[^a-z0-9]+", " ", text)
    text = re.sub(rf"\b(?:{UNIVERSITY_WORDS})\b", "university", text)
    text = re.sub(r"\binst\b", "institute", re.sub(r"\blab\b", "laboratory", text))
    return re.sub(r"\s+", " ", text).strip()


class Ror:
    """Names of every organisation in the ROR dump, for exact matching inside an affiliation line."""

    def __init__(self, path: str | None):
        self.by_id, self.names, self.acronyms = {}, {}, {}
        if not path:
            return
        for org in json.loads(Path(path).read_text()):
            if org.get("status") != "active":
                continue
            self.by_id[org["id"]] = org
            for name in org["names"]:
                key = fold(name["value"])
                if name["types"] == ["acronym"]:
                    if len(key) > 3:
                        self.acronyms.setdefault(key, set()).add(org["id"])
                elif len(key) > 3:
                    self.names.setdefault(key, set()).add(org["id"])

    @staticmethod
    def display(org: dict) -> str:
        """The English label where there is one: the Atlas names institutions in English."""
        for want in (lambda n: "ror_display" in n["types"] and n.get("lang") in ("en", None),
                     lambda n: "label" in n["types"] and n.get("lang") == "en", lambda n: "ror_display" in n["types"]):
            for name in org["names"]:
                if want(name):
                    return name["value"]
        return org["names"][0]["value"]

    @staticmethod
    def country(org: dict) -> str:
        return org["locations"][0]["geonames_details"]["country_code"]


def segments(line: str) -> list[str]:
    """Pieces of an affiliation line that may be an institution's name: comma-parts, neighbours, and the
    first naming part with a later place ("University of Maryland, Department of Physics, College Park")."""
    parts = [p.strip() for p in re.split(r"[,;()/]| - | – ", line) if p.strip()]
    joined = [f"{a} {b}" for a, b in zip(parts, parts[1:])] + [f"{a} {b} {c}" for a, b, c in zip(parts, parts[1:], parts[2:])]
    places = [re.sub(r"\b[A-Z]{2}\b|[\d-]{4,}", "", p).strip() for p in parts]
    named = [f"{p} {q}" for p in parts if fold(p).startswith("university") for q in places if q and q != p and "epartment" not in q]
    return parts + joined + named


def infn_section(piece: str, institutions: dict, ror: Ror) -> str | None:
    """The INFN section or laboratory a phrase such as "INFN-Bologna" or "INFN Sezione di Pisa" names."""
    text = fold(piece)
    if not re.search(r"\binfn\b|istituto nazionale fisica nucleare", text):
        return None
    if not hasattr(ror, "infn"):
        ror.infn = [(org["id"], " | ".join(fold(n["value"]) for n in org["names"])) for org in ror.by_id.values()
                    if any("fisica nucleare" in fold(n["value"]) or "national institute nuclear physics" in fold(n["value"]) for n in org["names"]) and Ror.country(org) == "IT"]
    hits = []
    for rid, names in ror.infn:
        place = fold(ror.by_id[rid]["locations"][0]["geonames_details"]["name"])
        tail = re.findall(r"(?:sezione|section|gruppo collegato|division|sede|laboratori nazionali|laboratory) ([a-z ]+?)(?: \||$)", names)
        keys = {k.strip() for k in tail if k.strip() and k.strip() != "nazionali"} | ({place} if tail else set())
        best = max((len(k) for k in keys if re.search(rf"\b{re.escape(k)}\b", text)), default=0)
        if best:
            hits.append((best, rid))
    hits.sort(reverse=True)
    return hits[0][1] if hits and (len(hits) == 1 or hits[0][0] > hits[1][0]) else None


GENERIC = re.compile(r"^(?:(?:applied|experimental|theoretical|high|energy|nuclear|particle|modern|natural|physical|basic)? ?(?:department|school|faculty|institute|division|college|center|laboratory|centre|sciences?|physics|astronomy|engineering|technology|mathematics|chemistry|university|energy) ?)+$")
#: Funding or umbrella bodies that stand beside the laboratory that is the member.
UMBRELLA = re.compile(r"^(?:chinese academy sciences|academy sciences|russian academy sciences|polish academy sciences|centre national recherche scientifique|cnrs|cnrs in2p3|in2p3|"
                      r"institut national physique nucleaire physique particules|helmholtz association|max planck society|national research center|ministry .*|kurchatov institute national research center)$")


def match_one(line: str, whole: str, country: str | None, institutions: dict, by_ror: dict, known: dict, ror: Ror) -> tuple[str | None, str]:
    """The institution (an Atlas id or a ROR id) one stretch of an affiliation line names, or (None, why not)."""
    found: dict[str, tuple[int, int]] = {}

    def add(target: str, key: str, tier: int):
        found[target] = max(found.get(target, (0, 0)), (tier, len(key)))

    for piece in segments(line):
        key = fold(piece)
        if GENERIC.match(key) or key in COUNTRY_NAMES:
            continue
        if UMBRELLA.match(key):
            for iid in known.get(key, ()):
                add(iid, key, -1)
            continue
        for iid in known.get(key, ()):
            if country in (None, institutions[iid].get("country")):
                add(iid, key, 3)
        for index, tier in ((ror.names, 1), (ror.acronyms, 0)):
            hits = {rid for rid in index.get(key, ()) if country in (None, Ror.country(ror.by_id[rid]))}
            if tier == 0 or " " not in key:  # an acronym or a one-word name says little: its town must be in the line too
                hits = {rid for rid in hits if country and fold(ror.by_id[rid]["locations"][0]["geonames_details"]["name"]) in fold(whole).split()}
                if len(hits) != 1:
                    continue
            for rid in hits:
                add(by_ror.get(rid) or rid, key, 3 if rid in by_ror else 2 if "education" in ror.by_id[rid]["types"] else tier)
    if not found:
        return None, "no match"
    best = max(found.values())
    top = [k for k, v in found.items() if v == best]
    if len(top) > 1:
        def city(k):
            return (institutions[k].get("place") or {}).get("city") or "" if k in institutions else ror.by_id[k]["locations"][0]["geonames_details"]["name"]
        here = [k for k in top if city(k) and fold(city(k)) in fold(whole)]
        if len(here) != 1:
            return None, "ambiguous: " + ", ".join(top[:4])
        top = here
    if country is None and top[0] not in institutions:
        return None, f"no country in the line; candidate {top[0]} ({Ror.display(ror.by_id[top[0]])})"
    return top[0], "name"


def match_institutions(line: str, member: dict, institutions: dict, known: dict, ror: Ror) -> tuple[list[tuple[str | None, dict | None]], str]:
    """Every institution an affiliation line names, as (existing id, None) or (None, ROR organisation), and why."""
    by_ror = {(i.get("external") or {}).get("ror"): i["id"] for i in institutions.values() if (i.get("external") or {}).get("ror")}

    def resolved(target: str):
        return (target, None) if target in institutions else (by_ror[target], None) if target in by_ror else (None, ror.by_id[target])

    asked = member.get("institution_id") or member.get("ror")
    if asked:
        out = []
        for one in asked if isinstance(asked, list) else [asked]:
            target = one if one.startswith(("institution:", "http")) else f"https://ror.org/{one}"
            if target not in institutions and target not in by_ror and target not in ror.by_id:
                return [], f"no such institution {one}"
            out.append(resolved(target))
        return out, "given"
    country = member.get("country") or country_in(line)
    targets, why = [], "no match"
    chunks = [c for c in re.split(r"\band\b(?! (?:Astro|Tech|Engin|Chem|Math|Space|Cosm|Appl|Material|Particle|Nuclear|Planet|Comp|Info|Phys|Space|Science|Ion|Experimental))|;| & ", line) if len(c.strip()) > 5]
    section = next((s for s in (infn_section(c, institutions, ror) for c in ([line] if len(chunks) < 2 else chunks)) if s), None)
    for chunk in chunks if len(chunks) > 1 else [line]:
        if section and re.search(r"\bINFN\b|Istituto Nazionale di Fisica", chunk) and not re.search(r"Universit|Politecnico|University", chunk):
            continue
        hit, why_not = match_one(chunk, line, country, institutions, by_ror, known, ror)
        if hit and hit not in targets:
            targets.append(hit)
        elif not hit:
            why = why_not
    if not targets and not section:
        hit, why = match_one(line, line, country, institutions, by_ror, known, ror)
        targets = [hit] if hit else []
    if section:
        section = by_ror.get(section) or section
        if section not in targets:
            targets.append(section)
    return [resolved(t) for t in targets], "name" if targets else why


KIND_WORDS = {"university": "university", "research_institute": "research institute", "national_laboratory": "national laboratory",
              "company": "company", "agency": "agency", "international_organization": "international organization"}


def institution_from_ror(org: dict, institutions: dict) -> tuple[dict, dict]:
    """(institution record, its ROR source record) in the shape of the existing ones."""
    name, place = Ror.display(org), org["locations"][0]["geonames_details"]
    rid, code = org["id"], org["id"].rsplit("/", 1)[1]
    kind = ("university" if "education" in org["types"] else "company" if "company" in org["types"]
            else "national_laboratory" if re.search(r"national lab", name, re.I) else "research_institute")
    slug = slugify(name)
    if f"institution:{slug}" in institutions:
        slug = f"{slug}-{slugify(place['name'])}"
    source = f"src:ror-{code}"
    website = next((l["value"] for l in org.get("links") or [] if l["type"] == "website"), None)
    word = KIND_WORDS[kind]
    # A20: no alias repeats the name or another alias, and none is another institution's name.
    names = {schema.normalise_name(i["name"]): i for i in institutions.values()}
    aliases, seen = [], {schema.normalise_name(name), ""}
    for alias in sorted({n["value"] for n in org["names"]}):
        key = schema.normalise_name(alias)
        if key not in seen and key not in names:
            aliases.append(alias)
            seen.add(key)
    record = {
        "aliases": aliases,
        "coordinates": {"confidence": "verified", "kind": "campus", "lat": round(place["lat"], 5), "lon": round(place["lng"], 5),
                        "locator": f"ROR organization record {rid}, locations[0]", "note": "", "precision_m": 500,
                        "sources": [source], "verified_at": TODAY},
        "countries": [place["country_code"]], "country": place["country_code"], "coverage": {"researched": "partial", "tier": "C"},
        "external": {"ror": rid}, "facility_id": None, "id": f"institution:{slug}", "kind": kind,
        "links": {"website": {"confidence": "verified", "note": "", "sources": [source], "value": website, "verified_at": TODAY} if website else None},
        "name": name, "notes": [], "parent_institution_id": None,
        "place": {"city": place["name"], "country": place["country_code"], "region": place.get("country_subdivision_name")},
        "schema": schema.SCHEMA_TAG, "sources": [source],
        "summary": {"plain": f"A{'n' if word[0] in 'aei' else ''} {word} in {place['name']}, {place['country_name']}.",
                    "technical": f"{kind} (ROR {rid})" + (f"; established {org['established']}." if org.get("established") else ".")},
        "type": "institution",
    }
    src = source_record(f"ror-{code}", title=f"ROR record: {name}", url=rid, publisher="Research Organization Registry (ROR)",
                        source_type="geocoder", date=None, reference={})
    return record, src


def cmd_roster(args) -> int:
    ror = Ror(ROR_DUMP)
    if not ror.by_id:
        print("warning: HEP_ATLAS_ROR is not set; only institutions already in the Atlas can be matched")
    specs = json.loads(Path(args.spec).read_text())
    status = 0
    for spec in specs if isinstance(specs, list) else [specs]:
        try:
            status |= import_roster(spec, ror, args.dry_run)
        except (Rejected, KeyError) as exc:
            print("REJECTED", spec.get("collaboration_id"), "-", exc)
            status = 1
    return status


def import_roster(spec: dict, ror: Ror, dry: bool) -> int:
    # Read fresh each time and under a lock: several imports may add institutions at once.
    CACHE.mkdir(parents=True, exist_ok=True)
    given, aid = spec["source"], arxiv_id(spec["source"].get("arxiv") or "")
    openalex = given.get("openalex_doi")
    collaboration_id = spec["collaboration_id"]
    slug = collaboration_id.split(":", 1)[1]
    evidence_class = spec["evidence_class"]
    if evidence_class == "publication_affiliation_current" and load_dir("collaborations").get(collaboration_id, {}).get("status") in schema.TERMINAL_STATUSES:
        evidence_class = "publication_affiliation_historical"  # a finished collaboration has no current members
    if evidence_class not in ("official_roster", "official_institution_list", "publication_affiliation_current", "publication_affiliation_historical"):
        raise Rejected(f"evidence_class {evidence_class}")
    if aid:
        paper = arxiv_meta(aid)
        text = qc.SourceText(page(f"https://arxiv.org/pdf/{aid}") if not given.get("text_url") else page(given["text_url"]))
        evidence_date = spec.get("evidence_date") or paper["date"][:7]
    elif openalex:
        paper, text = openalex_meta(openalex), qc.SourceText(page(openalex_url(openalex)))
        evidence_date = spec.get("evidence_date") or paper["date"][:7]
        given = {**given, "doi": openalex, "source_type": "openalex_record", "publisher": f"OpenAlex (CC0), record of the paper in {paper['journal'] or 'its journal'}"}
    else:
        paper, text = {"title": given["title"], "url": given["url"], "date": spec.get("evidence_date") or TODAY[:7], "doi": given.get("doi"), "journal": None}, qc.SourceText(page(given.get("text_url") or given["url"]))
        evidence_date = spec.get("evidence_date") or TODAY[:7]
    publication = evidence_class.startswith("publication_")
    if publication:
        age = (_dt.date.fromisoformat(TODAY) - _dt.date.fromisoformat(f"{evidence_date[:7]}-01")).days / 365.25
        if evidence_class.endswith("current") and age > 3:
            raise Rejected(f"the paper is {age:.1f} years old: use publication_affiliation_historical")
    with open(CACHE / "roster.lock", "w") as gate:
        fcntl.flock(gate, fcntl.LOCK_EX)
        collaborations, institutions, sources = load_dir("collaborations"), load_dir("institutions"), load_dir("sources")
        if collaboration_id not in collaborations:
            raise Rejected(f"unknown collaboration {collaboration_id}")
        known = known_names(institutions)
        # An OpenAlex record is its own source, beside the paper's, which it names by DOI.
        source = find_source(sources, aid, None if openalex else given.get("doi"), paper["url"])
        new_source = source is None
        if new_source:
            source = source_record(f"{slug}-roster-{evidence_date}", title=f"Author affiliations of “{paper['title']}”" if openalex else paper["title"], url=paper["url"],
                                   publisher=given.get("publisher") or collaborations[collaboration_id]["name"],
                                   source_type=given.get("source_type") or ("arxiv" if aid else "official_experiment_site"),
                                   date=paper["date"][:7], reference={"arxiv": aid, "doi": paper.get("doi") or given.get("doi"), "journal": paper.get("journal")},
                                   excerpt=f"Author affiliation list of the {collaborations[collaboration_id]['name']} paper." if publication else "")
        rows, problems, created, touched = {}, [], [], {}
        default_note = ("Join date not published; the row rests on the affiliation list of a collaboration paper." if publication
                        else "Join date not published; the row reflects the list as read on the date given.")
        takes = [(spec["members"], text, source, spec["locator"], spec.get("note") or default_note)]
        # Lines the journal's record lacks, read from the same paper's arXiv copy: a second source for those rows only.
        also, second = spec.get("also") or {}, None
        if also.get("members"):
            also_id = arxiv_id(also["arxiv"])
            also_paper = arxiv_meta(also_id)
            second = find_source(sources, also_id, None, also_paper["url"])
            new_second = second is None
            if new_second:
                second = source_record(f"{slug}-roster-{evidence_date}-arxiv", title=also_paper["title"], url=also_paper["url"],
                                       publisher=collaborations[collaboration_id]["name"], source_type="arxiv", date=also_paper["date"][:7],
                                       reference={"arxiv": also_id}, excerpt=f"Author affiliation list of the {collaborations[collaboration_id]['name']} paper, arXiv copy.")
            takes.append((also["members"], qc.SourceText(page(f"https://arxiv.org/pdf/{also_id}")), second, "author affiliation list of the paper's arXiv copy",
                          "Join date not published; the line is printed on the arXiv copy of the collaboration paper and is missing from the record the rest of this list was read from."))
        for member, text, source, locator, note in ((m, *take[1:]) for take in takes for m in take[0]):
            member = {"quote": member} if isinstance(member, str) else member
            line = re.sub(r"\s+", " ", member["quote"]).strip()
            if member.get("skip"):
                if isinstance(member["skip"], str):
                    problems.append(("LEFT OUT", line, member["skip"]))
                continue
            if member.get("check") and not (member.get("ror") or member.get("institution_id")):
                problems.append(("TO CHECK", line, str(member["check"])[:200]))
                continue
            verdict = text.classify(line)
            if verdict["class"] not in ("verbatim", "segments"):
                problems.append(("NOT IN SOURCE", line, (verdict.get("window") or "")[:160]))
                continue
            matches, why = match_institutions(line, member, institutions, known, ror)
            if not matches:
                problems.append(("UNMATCHED", line, why))
                continue
            for iid, org in matches:
                if iid is None:
                    record, src = institution_from_ror(org, institutions)
                    held = next((s for s in sources.values() if s["url"].rstrip("/") == src["url"]), None)
                    if held:  # the registry's record is already a source here, under another name
                        record = json.loads(json.dumps(record).replace(f'"{src["id"]}"', f'"{held["id"]}"'))
                        src = held
                    key = schema.normalise_name(record["name"])
                    twins = [i for i in institutions.values() if key in {schema.normalise_name(n) for n in [i["name"], *(i.get("aliases") or [])]}]
                    same = next((i for i in twins if schema.normalise_name(i["name"]) == key and i.get("country") == record["country"]
                                 and not (i.get("external") or {}).get("ror")), None)
                    # Two registry entries, one name: two institutions, and both records say so.
                    for twin in [] if same else twins:
                        record.setdefault("distinct_from", []).append(twin["id"])
                        twin["distinct_from"] = sorted({*(twin.get("distinct_from") or []), record["id"]})
                        touched[twin["id"]] = twin
                    iid = same["id"] if same else record["id"]
                if iid not in institutions:
                    institutions[iid] = record
                    created.append((record, src if src["id"] not in sources else None))
                    sources.setdefault(src["id"], src)
                    for name in [record["name"], *record["aliases"]]:
                        if len(fold(name)) > 3:
                            known.setdefault(fold(name), set()).add(iid)
                if iid in rows:
                    continue  # several departments of one institution are one member
                row = {"confidence": "verified", "end": None, "evidence_class": evidence_class, "institution_id": iid,
                       "known_since": evidence_date, "known_until": evidence_date, "locator": locator, "note": note,
                       "quote": line[:MAX_QUOTE], "sources": [source["id"]], "start": None, "verified_at": TODAY}
                if publication:
                    row["evidence_date"] = evidence_date
                rows[iid] = row
                print(f"  {line[:88]:88} -> {institutions[iid]['name']} ({institutions[iid].get('country')}) [{why}{', new' if org else ''}]")
        for kind, line, detail in problems:
            print(f"  {kind}: {line[:120]}  | {detail}")
        print(f"{'DRY ' if dry else ''}{collaboration_id}: {len(rows)} institutions, {len(created)} new, {len(problems)} not imported")
        if not rows:
            return 1
        source = takes[0][2]
        cited = [source["id"]] + ([second["id"]] if second and any(second["id"] in row["sources"] for row in rows.values()) else [])
        payload = {"as_of": evidence_date if publication else TODAY[:7],
                   "collaboration_id": collaboration_id, "members": [rows[k] for k in sorted(rows)],
                   "membership_history": "unknown",
                   "roster_snapshots": [{"as_of": evidence_date, "sources": cited,
                                         **({"note": f"{len(problems)} listed affiliations are not rows here: " + "; ".join(p[1] for p in problems)[:900]} if problems else {})}],
                   "roster_sources": cited, "schema": schema.SCHEMA_TAG}
        if dry:
            return 1 if problems else 0
        if new_source:
            write("sources", source, dry)
        if len(cited) > 1 and new_second:
            write("sources", second, dry)
        for record, src in created:
            if src:
                write("sources", src, dry)
            write("institutions", record, dry)
        for record in touched.values():
            write("institutions", record, dry)
        target = ATLAS / "memberships" / f"{slug}.json"
        target.write_text(dump_json(payload))
    return 1 if problems else 0


# Named beside the institute meant ("LPNHE, CNRS/IN2P3"), these add nothing.
UMBRELLAS = {"Kurchatov Institute", "French National Centre for Scientific Research", "Institut National de Physique Nucléaire et de Physique des Particules",
             "National Institute for Nuclear Physics", "University of Hawaii System", "Chinese Academy of Sciences", "Russian Academy of Sciences"}


def draft_members(work: dict, institutions: dict, known: dict, ror: Ror) -> list[dict]:
    """A roster row per printed affiliation, matched by its words here and by OpenAlex; "check" where they disagree."""
    by_ror = {(i.get("external") or {}).get("ror"): i["id"] for i in institutions.values() if (i.get("external") or {}).get("ror")}
    label = lambda t: f"{institutions[t]['name']} [{t}]" if t in institutions else f"{Ror.display(ror.by_id[t])}, {Ror.country(ror.by_id[t])} [{t}]"  # noqa: E731
    out = []
    for line, row in work["lines"].items():
        if len(line) > MAX_QUOTE:
            out.append({"quote": line, "authors": row["authors"], "check": f"longer than {MAX_QUOTE} characters: quote the part that names the institution"})
            continue
        matches, why = match_institutions(line, {}, institutions, known, ror)
        ours = [iid or org["id"] for iid, org in matches]
        theirs = [by_ror.get(r) or r for r in row["ror"] if r in by_ror or r in ror.by_id]
        same_name = {t: o for o in ours if o in institutions for t in theirs if t in ror.by_id
                     and fold(institutions[o]["name"]) in {fold(n["value"]) for n in ror.by_id[t]["names"]}}
        theirs = [same_name.get(t, t) for t in theirs]
        member = {"quote": line, "authors": row["authors"]}
        agreed = [t for t in ours if t in theirs]
        infn = [t for t in ours if re.search(r"\bINFN\b|Istituto Nazionale di Fisica Nucleare", line) and "INFN" in label(t) + "INFN" * ("Fisica Nucleare" in label(t))]
        named = [t for t in theirs if t in ror.by_id or t in institutions]
        named = [t for t in named if any(len(k) > 5 and k in fold(line) for k in
                 ([fold(n["value"]) for n in ror.by_id[t]["names"]] if t in ror.by_id else [fold(n) for n in [institutions[t]["name"], *institutions[t]["aliases"]]]))]
        # A funding body or a university system is seldom the affiliation meant, only a name inside it.
        broad = [t for t in agreed + ours + named if t in ror.by_id and (
            re.search(r"\bSystem$", Ror.display(ror.by_id[t])) or ("funder" in ror.by_id[t]["types"] and set(ror.by_id[t]["types"]) <= {"funder", "government", "nonprofit", "other"}))]
        agreed, named = [t for t in agreed if t not in broad], [t for t in named if t not in broad]
        chosen = list(dict.fromkeys(agreed + infn)) or ([t for t in ours if t not in broad] if ours and not theirs else []) or (named if not ours else [])
        named_here = lambda t: institutions[t]["name"] if t in institutions else Ror.display(ror.by_id[t])  # noqa: E731
        chosen = [t for t in chosen if named_here(t) not in UMBRELLAS] or chosen
        if chosen:
            member["institution_id"] = chosen
            member["by"] = "both" if agreed else "INFN section" if infn else "name" if ours else "OpenAlex, named in the line"
        else:
            member["check"] = {"here": [label(t) for t in ours] or why, "openalex": [label(t) for t in theirs]}
        out.append(member)
    return out


def known_names(institutions: dict) -> dict[str, set]:
    known: dict[str, set] = {}
    for record in institutions.values():
        for name in [record["name"], *(record.get("aliases") or [])]:
            if len(fold(name)) > 3:
                known.setdefault(fold(name), set()).add(record["id"])
    return known


def draft_openalex(doi: str, collaboration_id: str, institutions: dict, known: dict, ror: Ror) -> dict:
    work = openalex_meta(doi)
    old = (_dt.date.fromisoformat(TODAY) - _dt.date.fromisoformat(work["date"][:7] + "-01")).days / 365.25 > 3
    return {"collaboration_id": collaboration_id, "evidence_class": f"publication_affiliation_{'historical' if old else 'current'}",
            "locator": f"authorships[].affiliations[].raw_affiliation_string of the OpenAlex record of doi:{doi.lower()}",
            "source": {"openalex_doi": doi.lower()}, "paper": {"title": work["title"], "date": work["date"], "journal": work["journal"],
                                                                "authors": work["authors"], "authors_with_affiliation": work["placed"]},
            "members": draft_members(work, institutions, known, ror)}


def cmd_openalex(args) -> int:
    institutions = load_dir("institutions")
    spec = draft_openalex(args.doi, args.collaboration, institutions, known_names(institutions), Ror(ROR_DUMP))
    text = json.dumps(spec, ensure_ascii=False, indent=1)
    if args.out:
        Path(args.out).write_text(text + "\n")
    else:
        print(text)
    checks = sum("check" in m for m in spec["members"])
    print(f"{len(spec['members'])} printed affiliations, {checks} to check by hand", file=sys.stderr)
    return 0


# ---------------------------------------------------------------- affiliations

INSTITUTION_WORDS = re.compile(
    r"Univ|Instit|Istitut|Laborat|Colleg|School|Departmen|Dipartiment|INFN|CERN|Centr|CNRS|CEA|Academy|Observ|Politecn|Polytech|"
    r"Technisch|Hochschul|Facult|IRFU|SLAC|TRIUMF|KEK|RIKEN|DESY|Fermi|Joint|Nikhef|SNOLAB|Max.Planck|JINR|CIEMAT|IFAE|LIP|ETH|EPFL", re.I)
TEX_ACCENTS = {"'": "\u0301", "`": "\u0300", "^": "\u0302", '"': "\u0308", "~": "\u0303", "=": "\u0304", ".": "\u0307",
               "c": "\u0327", "v": "\u030c", "u": "\u0306", "H": "\u030b", "k": "\u0328", "r": "\u030a"}
TEX_LETTERS = {"ss": "ß", "o": "ø", "O": "Ø", "l": "ł", "L": "Ł", "aa": "å", "AA": "Å", "ae": "æ", "AE": "Æ", "i": "ı", "dh": "ð", "dj": "đ"}


def tex_sources(aid: str) -> str:
    """Every .tex file of a paper's arXiv source, joined; '' when the source is a PDF only."""
    import gzip
    import io
    import tarfile
    try:
        page(f"https://export.arxiv.org/e-print/{aid}")
    except Rejected:
        pass  # a tarball has no readable text; only the bytes matter
    path = fetcher()._paths(f"https://export.arxiv.org/e-print/{aid}")[0]
    if not path.exists():
        return ""
    body = path.read_bytes()
    if body[:2] == b"\x1f\x8b":
        body = gzip.decompress(body)
    try:
        with tarfile.open(fileobj=io.BytesIO(body)) as tar:
            parts = [tar.extractfile(m).read() for m in tar.getmembers() if m.isfile() and m.name.lower().endswith((".tex", ".inc", ".txt"))]
    except tarfile.TarError:
        parts = [] if body[:5] == b"%PDF-" else [body]
    text = "\n".join(p.decode("utf-8", "replace") if b"\xef\xbf\xbd" not in p else p.decode("latin-1") for p in parts)
    return re.sub(r"(?<!\\\\)%[^\n]*", "", text)


def braced(text: str, at: int) -> tuple[str, int]:
    """The contents of the brace group opening at `at`, and the index after it."""
    depth = 0
    for i in range(at, min(len(text), at + 60000)):
        if text[i] == "{" and text[i - 1] != "\\":
            depth += 1
        elif text[i] == "}" and text[i - 1] != "\\":
            depth -= 1
            if depth == 0:
                return text[at + 1: i], i + 1
    return "", at + 1


def untex(line: str) -> str:
    line = re.sub(r"\\(?:thanks|footnote|email|ead|orcid\w*|label|textsuperscript|inst)\s*\{[^{}]*\}", " ", line)
    line = re.sub(r"\$\s*\^\s*\{?[^$]*?\}?\s*\$", " ", line)
    line = re.sub(r"\\(['`^\"~=.])\s*\{?\\?([A-Za-zı])\}?", lambda m: unicodedata.normalize("NFC", ("i" if m[2] == "ı" else m[2]) + TEX_ACCENTS[m[1]]), line)
    line = re.sub(r"\\([cvuHkr])(?:\s*\{\\?([A-Za-z])\}|\s+([A-Za-z]))", lambda m: unicodedata.normalize("NFC", (m[2] or m[3]) + TEX_ACCENTS[m[1]]), line)
    line = re.sub(r"\\(ss|aa|AA|ae|AE|dh|dj|[oOlLi])(?![A-Za-z])\s?(?:\{\})?", lambda m: TEX_LETTERS[m[1]], line)
    line = re.sub(r"\\(?:\\|newline|linebreak|quad|qquad|,|;|:|!| )", " ", line).replace("~", " ").replace("\\&", "&").replace("\\'", "'")
    line = re.sub(r"\\[A-Za-z]+\*?(?:\[[^\]]*\])?", " ", line)
    line = line.replace("{", "").replace("}", "").replace("$", "").replace("\\", "").replace("``", '"').replace("''", '"').replace("---", "-").replace("--", "-")
    return re.sub(r"\s+([,.;])", r"\1", re.sub(r"\s+", " ", line)).strip(" ,;.")


def tex_affiliations(tex: str) -> list[str]:
    macros = {}
    for found in re.finditer(r"\\(?:re)?newcommand\*?\s*\{?\\([A-Za-z@]+)\}?\s*\{|\\def\s*\\([A-Za-z@]+)\s*\{", tex):
        macros[found.group(1) or found.group(2)] = braced(tex, found.end() - 1)[0]

    def expand(body: str) -> str:
        for _ in range(3):
            body = re.sub(r"\\([A-Za-z@]+)(?:\{\})?", lambda m: macros[m[1]] if m[1] in macros and INSTITUTION_WORDS.search(macros[m[1]]) else m[0], body)
        return body

    rows = []
    for found in re.finditer(r"\\(affiliation|affil|altaffiltext|address|institute|institution|aff|icmlaffiliation|affiliations)\s*(?:\[[^\]]*\])?\s*(?:\{[^{}]{0,12}\}\s*)?\{", tex):
        body = expand(braced(tex, found.end() - 1)[0])
        rows += re.split(r"\\and\b|\\sep\b|\\nextinstitute", body) if found.group(1) == "institute" else [body]
    if len(rows) < 3:  # "$^{12}$ Institute, City, Country \\\\" lists (LHCb, ALICE, Belle II, JUNO)
        for found in re.finditer(r"(?:\$\s*\^\s*\{?\s*\w{1,3}\s*\}?\s*\$|\\textsuperscript\s*\{\s*\w{1,3}\s*\}|\\item(?:\[[^\]]*\])?)\s*([^\n$]{12,400}?)\s*(?=\\\\|\n\s*\n|\n\s*\$|\n\s*\\|$)", tex):
            rows.append(expand(found.group(1)))
    return rows


def numbered_affiliations(text: str) -> list[str]:
    """Split "1 Institute A 2 Institute B 3 ..." in a paper's text on its own running numbers."""
    flat = re.sub(r"\s+", " ", text.replace("\u00ad", ""))
    best: list[str] = []
    for start in [m.start() for m in re.finditer(r"(?<![\w.])\(?1\)? ?(?=[A-Z])", flat)][:40]:
        rows, at, number = [], start, 1
        while True:
            here = re.compile(rf"(?<![\w.,-])\(?{number}\)? ?(?=[A-Z\u00c0-\u017d“\"(])").search(flat, at, at + 700)
            if not here:
                break
            if rows:
                rows[-1] = flat[rows[-1]: here.start()]
            rows.append(here.end())
            at, number = here.end(), number + 1
        if rows:
            rows[-1] = re.split(r"(?<=[A-Za-z]{3})\. (?=[A-Z])|\((?:Dated|Received)", flat[rows[-1]: rows[-1] + 300])[0]
        rows = [r for r in rows if isinstance(r, str)]
        if sum(bool(INSTITUTION_WORDS.search(r)) for r in rows) > sum(bool(INSTITUTION_WORDS.search(r)) for r in best):
            best = rows
    return best


def affiliation_lines(text: str, tex: str = "") -> list[str]:
    """The affiliation list of a paper: from its LaTeX when that marks it, else from the printed numbers."""
    printed = qc.SourceText(text)
    options = []
    for rows in (map(untex, tex_affiliations(tex)) if tex else (), numbered_affiliations(text)):
        seen, out = set(), []
        for row in rows:
            row = re.sub(r"\s+", " ", row).strip(" ,;.")
            if 6 < len(row) <= MAX_QUOTE and INSTITUTION_WORDS.search(row) and row not in seen and printed.classify(row)["class"] == "verbatim":
                seen.add(row)
                out.append(row)
        options.append(out)
    return max(options, key=len)


def cmd_affiliations(args) -> int:
    aid = arxiv_id(args.target) if "://" not in args.target or "arxiv.org" in args.target else None
    text = page(f"https://arxiv.org/pdf/{aid}" if aid else args.target)
    lines = affiliation_lines(text, tex_sources(aid) if aid else "")
    print(json.dumps(lines, ensure_ascii=False, indent=0))
    print(f"{len(lines)} candidate lines", file=sys.stderr)
    return 0


def cmd_fetch(args) -> int:
    aid = arxiv_id(args.target) if "://" not in args.target else None
    text = page(f"https://arxiv.org/{'pdf' if args.pdf else 'abs'}/{aid}" if aid else args.target)
    if args.grep:
        flat = re.sub(r"[ \t]+", " ", text)
        for match in list(re.finditer(args.grep, flat, re.I))[:args.limit]:
            print("…", re.sub(r"\s+", " ", flat[max(0, match.start() - 200): match.end() + 300]), "…\n")
    else:
        print(text[args.offset: args.offset + args.chars])
    return 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0], formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    fetch = commands.add_parser("fetch")
    fetch.add_argument("target")
    fetch.add_argument("--pdf", action="store_true", help="for an arXiv id: the paper, not the abstract page")
    fetch.add_argument("--grep")
    fetch.add_argument("--limit", type=int, default=8)
    fetch.add_argument("--offset", type=int, default=0)
    fetch.add_argument("--chars", type=int, default=4000)
    fetch.set_defaults(run=cmd_fetch)
    for name, run in (("results", cmd_results), ("roster", cmd_roster)):
        command = commands.add_parser(name)
        command.add_argument("spec")
        command.add_argument("--dry-run", action="store_true")
        command.set_defaults(run=run)
    openalex = commands.add_parser("openalex")
    openalex.add_argument("doi")
    openalex.add_argument("--collaboration", required=True)
    openalex.add_argument("--out")
    openalex.set_defaults(run=cmd_openalex)
    affiliations = commands.add_parser("affiliations")
    affiliations.add_argument("target")
    affiliations.set_defaults(run=cmd_affiliations)
    args = parser.parse_args(argv)
    try:
        return args.run(args)
    except Rejected as exc:
        print("error:", exc, file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
