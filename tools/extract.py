#!/usr/bin/env python3
"""Extract the reference tanker's loading-manual tables into data/*.json.

Input : raw/booklet.pdf (git-ignored; never committed)
Output: data/*.json and tools/extract-report.md

The booklet is the single source of truth. Values are copied as printed;
nothing is re-derived here except frame positions for tank and weight
extents, which are looked up in the booklet's own frame table.

Usage: .venv/bin/python tools/extract.py [--pdf raw/booklet.pdf]
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import pymupdf

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"

NUM = re.compile(r"^[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$")


def num(token: str) -> float:
    return float(token.replace(",", ""))


def is_num(token: str) -> bool:
    return bool(NUM.match(token.strip()))


class Booklet:
    def __init__(self, path: Path):
        self.doc = pymupdf.open(path)

    def text(self, page: int) -> str:
        """1-based PDF page number."""
        return self.doc[page - 1].get_text()

    def lines(self, page: int) -> list[str]:
        return [line.strip() for line in self.text(page).splitlines() if line.strip()]

    def tokens(self, page: int) -> list[str]:
        return self.lines(page)


# ── Frame table ────────────────────────────────────────────────────────────
def frames(book: Booklet) -> dict:
    rows = []
    for page in (284, 285):
        nums = [t for t in book.tokens(page) if is_num(t)]
        # Rows are (frame, spacing mm, from AP, from MID) in two interleaved columns.
        # Walk in groups of four and keep the ones that look like a frame row.
        i = 0
        while i + 3 < len(nums):
            fr, sp, ap, mid = (num(x) for x in nums[i:i + 4])
            if sp in (850, 4800, 800) and abs((ap - 132.0) - mid) < 1e-6:
                rows.append({"frame": fr, "spacing": sp / 1000, "fromAP": ap, "x": mid})
                i += 4
            else:
                i += 1
    rows = sorted({r["frame"]: r for r in rows}.values(), key=lambda r: r["frame"])
    return {"source": "booklet 5.1 frame distance table", "frames": rows}


def frame_x(table: list[dict], frame: float) -> float:
    """x from midship (m, aft negative) of a frame number, fractional frames allowed."""
    by = {r["frame"]: r for r in table}
    lo = min(by)
    hi = max(by)
    if frame < lo:  # extrapolate aft at the aft spacing
        return by[lo]["x"] - (lo - frame) * by[lo]["spacing"]
    if frame > hi:
        return by[hi]["x"] + (frame - hi) * by[hi]["spacing"]
    base = int(frame // 1)
    frac = frame - base
    if frac == 0:
        return by[base]["x"]
    # spacing between frame n and n+1 is the spacing printed against frame n+1
    return by[base]["x"] + frac * (by[base + 1]["x"] - by[base]["x"])


# ── Permissible still-water bending moment and shear force ─────────────────
def limits(book: Booklet) -> dict:
    t = book.tokens(18)
    bm, sf = [], []
    i = 0
    section = bm
    seen = set()
    while i < len(t):
        m = re.match(r"^Fr\.\s*([\d.]+)$", t[i])
        if m:
            fr = float(m.group(1))
            vals = [num(x) for x in t[i + 1:i + 5]]
            if section is bm and fr in seen:
                section = sf
                seen = set()
            seen.add(fr)
            section.append((fr, vals))
            i += 5
            continue
        if t[i] == "Positive":
            section = sf
            seen = set()
        i += 1
    return {
        "source": "booklet 2.7 permissible still water bending moment & shear force",
        "units": {"bm": "t·m", "sf": "t"},
        "sign": "bending moment: hogging positive; shear force: positive/negative as printed",
        "bm": [{"frame": fr, "seaHog": v[0], "seaSag": v[1], "portHog": v[2], "portSag": v[3]} for fr, v in bm],
        "sf": [{"frame": fr, "seaPos": v[0], "seaNeg": v[1], "portPos": v[2], "portNeg": v[3]} for fr, v in sf],
    }


# ── Hydrostatic table ──────────────────────────────────────────────────────
HYDRO_ROWS = [
    ("DRAFT (MLD.)", "draft"),
    ("DRAFT (EXT.)", "draftExt"),
    ("DISP. (S.W)", "disp"),
    ("VOLUME (MLD.)", "volume"),
    ("V.C.B from B.L", "vcb"),
    ("L.C.B from MID.", "lcb"),
    ("I.T", "it"),
    ("K.M.T", "kmt"),
    ("M.T.C", "mtc"),
    ("T.P.C", "tpc"),
    ("WATER PLAN AREA", "wpa"),
    ("L.C.F from MID.", "lcf"),
    ("WETTED SURF. AREA", "wsa"),
    ("BLOCK COFF.(Cb)", "cb"),
    ("PRISM. COFF.(Cp)", "cp"),
    ("W.P.A COFF.(Cw)", "cw"),
    ("MID. COFF.(Cm)", "cm"),
]
TRIMMED = [("TRIMMED DISP.", "disp"), ("TRIMMED L.C.B FROM MID.", "lcb"), ("TRIMMED K.M.T", "kmt")]


def hydrostatics(book: Booklet, first=353, last=407) -> dict:
    cols = {key: [] for _, key in HYDRO_ROWS}
    trims: list[float] | None = None
    trimmed = {key: [] for _, key in TRIMMED}
    for page in range(first, last + 1):
        t = book.tokens(page)
        joined = [re.sub(r"\s+", " ", x) for x in t]

        def find(label):
            for k, x in enumerate(joined):
                if x.startswith(label):
                    return k
            raise ValueError(f"page {page}: {label!r} not found")

        k0 = find("DRAFT (MLD.)")
        width = None
        for label, key in HYDRO_ROWS:
            k = find(label)
            vals = []
            j = k + 1
            while j < len(t) and (is_num(t[j]) or t[j] in ("M", "T", "M3", "M4", "T-M", "T/CM", "M2")):
                if is_num(t[j]):
                    vals.append(num(t[j]))
                j += 1
            if width is None:
                width = len(vals)
            if len(vals) != width:
                raise ValueError(f"page {page}: {label} has {len(vals)} values, expected {width}")
            cols[key].extend(vals)
        page_trims = []
        for label, key in TRIMMED:
            k = find(label)
            j = k + 1
            block = []
            while j < len(t) and is_num(t[j]):
                row = [num(x) for x in t[j:j + width + 1]]
                if len(row) < width + 1 or not all(is_num(x) for x in t[j:j + width + 1]):
                    break
                block.append(row)
                j += width + 1
            if key == "disp":
                page_trims = [r[0] for r in block]
            elif [r[0] for r in block] != page_trims:
                raise ValueError(f"page {page}: trim columns differ in {label}")
            # store per draft: list over trims
            per_draft = list(zip(*[r[1:] for r in block]))
            trimmed[key].extend([list(v) for v in per_draft])
        if trims is None:
            trims = page_trims
        elif trims != page_trims:
            raise ValueError(f"page {page}: trims changed {page_trims}")
    n = len(cols["draft"])
    for key, values in list(cols.items()) + list(trimmed.items()):
        if len(values) != n:
            raise ValueError(f"hydrostatics: {key} has {len(values)} rows, drafts {n}")
    return {
        "source": "booklet 6.1 hydrostatic table (sea water 1.025 t/m3)",
        "keelThickness": round(cols["draftExt"][0] - cols["draft"][0], 4),
        "units": {"draft": "m (moulded, at midship)", "disp": "t", "volume": "m3", "vcb": "m", "lcb": "m from midship, aft negative",
                  "it": "m4", "kmt": "m", "mtc": "t·m/cm", "tpc": "t/cm", "wpa": "m2", "lcf": "m from midship, aft negative", "wsa": "m2"},
        "columns": cols,
        "trimmed": {"trims": trims, "note": "trim in m, negative by the stern; values[draftIndex][trimIndex]", **trimmed},
    }


# ── Cross curves (KN) ──────────────────────────────────────────────────────
def kn(book: Booklet, first=409, last=418) -> dict:
    tables = []
    angles = None
    for page in range(first, last + 1):
        text = book.text(page)
        m = re.search(r"TRIM\s*=\s*([-\d.]+)\s*m", text)
        trim = float(m.group(1))
        head = re.search(r"Draft\(m\)\s+([\d.\s]+?)\n", text)
        page_angles = [float(x) for x in head.group(1).split()]
        if angles is None:
            angles = page_angles
        elif angles != page_angles:
            raise ValueError(f"KN page {page}: angles differ")
        drafts, rows = [], []
        for line in text.splitlines():
            parts = line.split()
            if len(parts) == len(angles) + 1 and all(is_num(p) for p in parts):
                drafts.append(float(parts[0]))
                rows.append([float(p) for p in parts[1:]])
        tables.append({"trim": trim, "drafts": drafts, "kn": rows})
    tables.sort(key=lambda t: t["trim"])
    return {"source": "booklet 6.2 cross (KN) table; KN above base line, fixed initial trim",
            "angles": angles, "tables": tables}


# ── Downflooding angles ────────────────────────────────────────────────────
def downflooding(book: Booklet, first=420, last=429) -> dict:
    tables = []
    for page in range(first, last + 1):
        text = book.text(page)
        trim = float(re.search(r"TRIM\s*=\s*([-\d.]+)\s*m", text).group(1))
        t = [x for x in book.tokens(page)]
        rows = []
        i = 0
        while i < len(t):
            if is_num(t[i]) and i + 3 < len(t) and is_num(t[i + 1]) and "." in t[i] and len(t[i].split(".")[1]) == 3:
                draft = num(t[i])
                disp = num(t[i + 1])
                fan = None if t[i + 2].startswith("*") else num(t[i + 2])
                deck = None if t[i + 3].startswith("*") else num(t[i + 3])
                rows.append({"draft": draft, "disp": disp, "fan": fan, "deckEdge": deck})
                i += 4
            else:
                i += 1
        tables.append({"trim": trim, "rows": rows})
    tables.sort(key=lambda t: t["trim"])
    return {
        "source": "booklet 6.3 down-flooding angle table; null = point not immersed within the calculated range",
        "points": [
            {"id": "fan", "name": "Pump room fan (downflooding opening)", "frame": 52.0, "fromCL": 7.49, "aboveBL": 28.96},
            {"id": "deckEdge", "name": "Upper deck edge amidships (information only)", "frame": 71.55, "fromCL": 24.0, "aboveBL": 23.70},
        ],
        "tables": tables,
    }


# ── Bonjean ────────────────────────────────────────────────────────────────
def bonjean(book: Booklet, first=431, last=443) -> dict:
    stations = []
    for page in range(first, last + 1):
        text = book.text(page)
        parts = re.split(r"STATION NO\s*\.?\s*([\d.]+)\s+DIST FROM AP=\s*([\d.]+)", text)
        # parts: [pre, st, dist, body, st, dist, body ...]
        for k in range(1, len(parts) - 2, 3):
            st, dist, body = float(parts[k]), float(parts[k + 1]), parts[k + 2]
            nums = [num(x) for x in body.split() if is_num(x)]
            # keep numbers until the page footer (which starts with 156000 / 156,000)
            clean = []
            for v in nums:
                if v in (156000.0, 156000):
                    break
                clean.append(v)
            if len(clean) % 3:
                raise ValueError(f"bonjean station {st}: {len(clean)} numbers")
            triples = sorted({round(clean[i], 3): (clean[i], clean[i + 1], clean[i + 2]) for i in range(0, len(clean), 3)}.values())
            stations.append({"station": st, "fromAP": dist, "h": [r[0] for r in triples],
                             "area": [r[1] for r in triples], "momentBL": [r[2] for r in triples]})
    stations.sort(key=lambda s: s["fromAP"])
    return {"source": "booklet 6.4 bonjean table (section area m2 and its moment about base line m3, moulded, both sides)",
            "stations": stations}


# ── Minimum GoM / maximum KG ───────────────────────────────────────────────
def gm_limits(book: Booklet, first=444, last=453) -> dict:
    tables = []
    for page in range(first, last + 1):
        text = book.text(page)
        trim = float(re.search(r"TRIM=\s*([-\d.]+)\s*m", text).group(1))
        t = book.tokens(page)
        start = next(i for i, x in enumerate(t) if x == "KG") + 1
        nums = []
        for x in t[start:]:
            if not is_num(x):
                break
            nums.append(num(x))
        if len(nums) % 8:
            raise ValueError(f"GM page {page}: {len(nums)} numbers")
        rows = [nums[i:i + 8] for i in range(0, len(nums), 8)]
        tables.append({"trim": trim, "drafts": [r[0] for r in rows], "minGM": [r[1] for r in rows],
                       "maxKG": [r[2] for r in rows], "gmByCriterion": [r[3:] for r in rows]})
    tables.sort(key=lambda t: t["trim"])
    return {
        "source": "booklet 6.5 minimum GoM and maximum KG tables (intact stability only); values as printed",
        "criteria": ["area 0-30 deg >= 0.055 m·rad", "area 0-40 deg >= 0.090 m·rad", "area 30-40 deg >= 0.030 m·rad",
                     "GZ at 30 deg >= 0.20 m", "max GZ at >= 25 deg"],
        "tables": tables,
    }


# ── Tanks ──────────────────────────────────────────────────────────────────
GROUP_BY_HEADER = {
    "Liquid cargo": "cargo", "Water Ballast": "ballast", "Fresh Water": "freshWater", "Heavy Fuel Oil": "fuel",
    "Diesel Oil": "diesel", "Lubricating Oil": "lube", "Miscellaneous": "misc",
}


def tank_summary(book: Booklet, first=290, last=292) -> list[dict]:
    out = []
    group, sg, pct = None, None, None
    row = re.compile(r"^(.+?)\s+(\S+)\s+([\d.]+)\s+(?:([\d.]+)\s+)?([\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(\d+)$")
    weight_fill = 1.0
    for page in range(first, last + 1):
        for line in book.text(page).splitlines():
            s = line.strip()
            m = re.match(r"^([A-Za-z ]+?),\s*S\.G\.\s*:\s*([\d.]+)", s)
            if m:
                group = next((v for k, v in GROUP_BY_HEADER.items() if m.group(1).strip().lower().startswith(k.lower())), m.group(1).strip())
                sg = float(m.group(2))
                continue
            if s.startswith("100%"):
                # second header line: percentage under the WEIGHT column (98% for cargo and oils)
                pcts = re.findall(r"(\d+)%", s)
                weight_fill = int(pcts[-1]) / 100
                continue
            r = row.match(s)
            if r and group and not s.startswith("SUBTOTAL") and not s.startswith("TOTAL"):
                name = re.sub(r"\s+", " ", r.group(1)).strip()
                out.append({"name": name, "group": group, "sg": sg, "location": r.group(2), "volume": float(r.group(3)),
                            "printedWeight": float(r.group(5)), "printedWeightFill": weight_fill,
                            "lcg": float(r.group(6)), "vcg": float(r.group(7)),
                            "tcg": float(r.group(8)), "maxInertia": float(r.group(9))})
    return out


def key(name: str) -> str:
    return re.sub(r"\s+", "", name).upper()


def tank_tables(book: Booklet, first=294, last=349) -> dict[str, list]:
    tables: dict[str, list] = {}
    row = re.compile(r"^\s*(-?[\d.]+)\s+(-?[\d.]+)\s+([\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(\d+)\s*$")
    for page in range(first, last + 1):
        text = book.text(page)
        m = re.search(r"COMPARTMENT\s*:\s*(.+)", text)
        name = re.sub(r"\s+", " ", m.group(1)).strip()
        rows = tables.setdefault(name, [])
        for line in text.splitlines():
            r = row.match(line)
            if r:
                level, depth, vol, lcg, tcg, vcg, inertia = r.groups()
                rows.append({"level": float(level), "volume": float(vol), "lcg": float(lcg), "tcg": float(tcg),
                             "vcg": float(vcg), "inertia": float(inertia)})
    for name, rows in tables.items():
        rows.sort(key=lambda r: r["volume"])
        dedup = []
        for r in rows:
            if not dedup or r["volume"] > dedup[-1]["volume"] or r["level"] > dedup[-1]["level"]:
                dedup.append(r)
        tables[name] = dedup
    return tables


# ── Light weight distribution ──────────────────────────────────────────────
def lightship(book: Booklet, frame_rows) -> dict:
    t = [x for x in book.tokens(350)]
    nums = [x for x in t if is_num(x)]
    items = []
    i = 0
    expected = 1
    while i + 7 < len(nums) and expected <= 40:
        if num(nums[i]) == expected:
            no, fa, dxa, ff, dxf, length, weight, lcg = (num(x) for x in nums[i:i + 8])
            xa = frame_x(frame_rows, fa) + dxa
            xf = frame_x(frame_rows, ff) + dxf
            items.append({"item": int(no), "fromFrame": fa, "fromDx": dxa, "toFrame": ff, "toDx": dxf, "xAft": round(xa, 4),
                          "xFwd": round(xf, 4), "printedLength": length, "weight": weight, "lcg": lcg})
            expected += 1
            i += 8
        else:
            i += 1
    text = book.text(350)
    total = float(re.search(r"LIGHT WEIGHT\s*\|?\s*([\d,]+\.\d+)\s*TON", text.replace("\n", "|")).group(1).replace(",", ""))
    lcg = float(re.search(r"LCG\(FROM MID\.\)\s*\|?\s*(-?[\d.]+)", text.replace("\n", "|")).group(1))
    vcg = float(re.search(r"VCG \(A/B\)\s*\|?\s*(-?[\d.]+)", text.replace("\n", "|")).group(1))
    return {"source": "booklet 5.4 light weight distribution", "weight": total, "lcg": lcg, "vcg": vcg, "tcg": 0.0,
            "items": items}


# ── Loading conditions ─────────────────────────────────────────────────────
CONSTANT_NAMES = {"CREW & EFFECTS", "PROVISIONS", "STORES", "SWIMMING POOL", "SPARE ANCHOR & PROPELLER", "PORTABLE TANKS"}


def parse_location(tokens: list[str]) -> tuple[float | None, float | None, str]:
    raw = " ".join(tokens)
    s = raw.replace(" ", "")
    m = re.match(r"^(-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)$", s)
    if m:
        return float(m.group(1)), float(m.group(2)), raw
    return None, None, raw


def condition_items(lines: list[str]) -> tuple[list, dict]:
    start = max(i for i, x in enumerate(lines[:60]) if x.startswith("(T-M)")) + 1
    tokens = lines[start:]
    rows: list[tuple[str, list[str]]] = []
    for tok in tokens:
        if tok.startswith("156000 DWT"):
            break
        has_letters = bool(re.search(r"[A-Za-z]", tok))
        if has_letters:
            rows.append((re.sub(r"\s+", " ", tok).strip(), []))
        elif rows:
            rows[-1][1].append(tok)
    items, totals = [], {}
    pending_totals = []
    for name, toks in rows:
        if name in ("TOTAL DEADWEIGHT", "LIGHTWEIGHT", "TOTAL DISPLACEMENT"):
            pending_totals.append(name)
            if toks:
                nums = [num(x) for x in toks if is_num(x)]
                for k, label in enumerate(pending_totals):
                    v = dict(zip(["weight", "lcg", "lmom", "vcg", "vmom", "fsm"], nums[k * 6:(k + 1) * 6]))
                    if label != "TOTAL DISPLACEMENT":  # printed with a different column layout; see result.disp
                        totals[label] = {k2: v[k2] for k2 in ("weight", "lcg", "vcg", "fsm") if k2 in v}
                pending_totals = []
            continue
        if name.startswith("TOTAL"):
            nums = [num(x) for x in toks if is_num(x)]
            v = dict(zip(["weight", "lcg", "lmom", "vcg", "vmom", "fsm"], nums[-6:]))
            totals[name] = {k2: v[k2] for k2 in ("weight", "lcg", "vcg", "fsm")}
            continue
        n = 7 if name in CONSTANT_NAMES else 8
        if len(toks) < n:
            raise ValueError(f"condition row {name}: {toks}")
        vals = [num(x) for x in toks[-n:]]
        fa, ff, loc = parse_location(toks[:-n])
        if n == 8:
            fill, sg, w, lcg, lmom, vcg, vmom, fsm = vals
        else:
            fill = None
            sg, w, lcg, lmom, vcg, vmom, fsm = vals
        items.append({"name": name, "kind": "constant" if n == 7 else "tank", "fromFrame": fa, "toFrame": ff, "location": loc,
                      "fill": fill, "sg": sg, "weight": w, "lcg": lcg, "vcg": vcg, "fsm": fsm})
    return items, totals


def condition_profile(lines: list[str]) -> dict:
    k = next(i for i, x in enumerate(lines) if x == "%")
    nums = []
    j = k + 1
    while len(nums) < 17:
        if is_num(lines[j]):
            nums.append(num(lines[j]))
        j += 1
    keys = ["disp", "draftF", "draftA", "draftM", "trim", "lcg", "lcb", "lcf", "kmt", "kg", "gm", "ggo", "gom", "kgo", "tpc", "mtc", "propImmersion"]
    res = dict(zip(keys, nums))
    k = next(i for i, x in enumerate(lines) if x == "GZ")
    j = k + 1
    vals = []
    while j < len(lines) and not lines[j].startswith("0") or (j < len(lines) and len(vals) < 40):
        if is_num(lines[j]):
            vals.append(num(lines[j]))
        j += 1
        if len(vals) >= 40:
            break
    gz = [{"angle": vals[i], "kn": vals[i + 1], "kgoSin": vals[i + 2], "gz": vals[i + 3]} for i in range(0, 40, 4)]
    k = next(i for i, x in enumerate(lines) if x == "ACTUAL")
    crit = [num(x) for x in lines[k + 1:k + 8]]
    res["gz"] = gz
    res["criteria"] = dict(zip(["gom", "area30", "area40", "area3040", "maxGz", "maxGzAngle", "floodAngle"], crit))
    return res


def condition_strength(lines: list[str]) -> dict:
    nums = [num(x) for x in lines if is_num(x)]
    # locate the 15 bulkhead frame numbers
    for i in range(len(nums) - 15):
        if nums[i] == 30.5 and nums[i + 1] == 48.0 and nums[i + 14] == 96.0:
            break
    else:
        raise ValueError("strength: frame row not found")
    blocks = [nums[i + 15 * k:i + 15 * (k + 1)] for k in range(10)]
    rest = nums[i + 150:]
    names = ["frame", "fromAP", "sf", "sfPct", "bm", "bmPct", "allowSfPos", "allowSfNeg", "allowBmHog", "allowBmSag"]
    pts = [dict(zip(names, col)) for col in zip(*blocks)]
    maxima = {"sfPos": rest[0], "sfNeg": rest[1], "bmHog": rest[2], "bmSag": rest[3],
              "pct": rest[4:8], "fromAP": rest[8:12], "frame": rest[12:16]}
    return {"points": pts, "max": maxima}


def conditions(book: Booklet, first: int, last: int, series: str) -> list[dict]:
    out = []
    page = first
    while page + 2 <= last:
        a, b, c = book.lines(page), book.lines(page + 1), book.lines(page + 2)
        if a[0] != "156K COT" or b[0] != "PROFILE":
            page += 1
            continue
        title = re.sub(r"\s+", " ", a[1]).strip()
        label = re.sub(r"^(UR\s*S11|US11|S11)\s+", "UR S11 ", title) if series == "ur-s11" else title
        items, totals = condition_items(a)
        profile = condition_profile(b)
        strength = condition_strength(c)
        out.append({"id": f"{series}-{len(out) + 1:02d}", "series": series, "title": label, "page": page, "items": items, "totals": totals,
                    "result": profile, "strength": strength})
        page += 3
    return out


# ── Propeller immersion constants ──────────────────────────────────────────
def propeller(book: Booklet) -> dict:
    nums = [num(x) for x in book.tokens(455) if is_num(x)]
    dp, la, h = [v for v in nums if v not in (156000.0,)][-3:]
    return {"source": "booklet 6.7 propeller immersion: I/D = (Da - trimStern*La/LBP - (H - Dp/2)) / Dp * 100",
            "diameter": dp, "tipFromAP": la, "shaftAboveBL": h}


# ── Main ───────────────────────────────────────────────────────────────────
def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--pdf", default=str(ROOT / "raw" / "booklet.pdf"))
    args = ap.parse_args()
    book = Booklet(Path(args.pdf))
    DATA.mkdir(exist_ok=True)

    fr = frames(book)
    rows = fr["frames"]
    summary = tank_summary(book)
    tables = tank_tables(book)
    tables = {key(k): v for k, v in tables.items()}
    tanks = []
    for t in summary:
        loc = t["location"]
        m = re.match(r"^(A\.E|-?\d+(?:\.\d+)?)-(F\.E|-?\d+(?:\.\d+)?)$", loc)
        fa = None if not m else (None if m.group(1) == "A.E" else float(m.group(1)))
        ff = None if not m else (None if m.group(2) == "F.E" else float(m.group(2)))
        entry = dict(t)
        entry["fromFrame"], entry["toFrame"] = fa, ff
        entry["table"] = tables.get(key(t["name"]))
        tanks.append(entry)
    unmatched = sorted(set(tables) - {key(t["name"]) for t in summary})

    ship = {
        "name": "156k DWT reference tanker",
        "type": "crude oil tanker",
        "loa": 274.5, "lbp": 264.0, "breadth": 48.0, "depth": 23.7,
        "designDraft": 16.0, "scantlingDraft": 17.0, "summerDraftExt": 17.019,
        "seaWater": 1.025,
        "midship": {"fromAP": 132.0},
        "signs": {"x": "from midship, aft negative", "trim": "negative by the stern", "tcg": "port negative", "bm": "hogging positive"},
        "heavyWeatherMinForeDraft": 5.356,
        "strengthSplitFrames": [54],
        "maxCargoDensity": 1.025,
        "propeller": propeller(book),
    }

    out = {
        "ship.json": ship,
        "frames.json": fr,
        "limits.json": limits(book),
        "hydrostatics.json": hydrostatics(book),
        "kn.json": kn(book),
        "downflooding.json": downflooding(book),
        "bonjean.json": bonjean(book),
        "gm-limits.json": gm_limits(book),
        "tanks.json": {"source": "booklet 5.3 tank summary and tank volume tables", "tanks": tanks,
                       "tablesWithoutSummary": unmatched},
        "lightship.json": lightship(book, rows),
        "conditions.json": {"source": "booklet 4 typical loading conditions and IACS UR S11 conditions",
                            "conditions": conditions(book, 39, 155, "typical") + conditions(book, 157, 282, "ur-s11")},
    }
    for name, payload in out.items():
        if name == "conditions.json":
            body = "{\"source\":" + json.dumps(payload["source"]) + ",\"conditions\":[\n" + ",\n".join(
                json.dumps(c, ensure_ascii=False, separators=(",", ":")) for c in payload["conditions"]) + "\n]}"
        else:
            body = json.dumps(payload, indent=1, ensure_ascii=False)
        (DATA / name).write_text(body + "\n")
        print(f"wrote data/{name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
