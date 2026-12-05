#!/usr/bin/env python3
"""Build data/items.json from CSV exports of the two Google Sheets.

How to refresh the store data:
  1. In Mug&Market_Inventory, open the "Craftable items" tab and choose
     File > Download > Comma-separated values. Save it as sheets/inventory.csv
     Also download its "Store groups" tab (sheets/store-groups.csv) and its
     "Store sections" tab (sheets/store-sections.csv).
     And its "Resources" tab (sheets/resources.csv) and "Other materials" tab
     (sheets/other-materials.csv), which give each material's rarity.
  3. Run:  python3 scripts/build_data.py
     It prints any material it could not find a rarity for.

Or let it download the tabs itself (the sheets must be viewable by anyone with the link):
     python3 scripts/build_data.py --fetch
  The tabs it downloads are listed in sheets/sources.json. The GitHub Action in
  .github/workflows/update-data.yml runs this on a schedule.

Only standard-library Python is used, so there is nothing to install.
"""
import csv
import datetime
import difflib
import hashlib
import json
import os
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SHEETS = ROOT / "sheets"
OUT = ROOT / "data" / "items.json"
LAYOUT = ROOT / "data" / "layout.json"
FIRST_SEEN = SHEETS / "first-seen.json"   # when each item first appeared, for the "New" tag
NEW_DAYS = 30                             # how long an item counts as new
FEATURED_MAX = 5                          # the home page shows this many featured items

RARITIES = ["Common", "Uncommon", "Rare", "Very Rare", "Legendary", "Artifact"]


def read_csv(name):
    """Read a CSV export; header names are matched loosely (case and spacing don't matter)."""
    with open(SHEETS / name, newline="", encoding="utf-8") as f:
        rows = list(csv.reader(f))
    if not rows:
        return []
    headers = [key(h) for h in rows[0]]
    return [{h: v for h, v in zip(headers, r)} for r in rows[1:]]


SHEET_ERRORS = re.compile(r"^#(ERROR!|NAME\?|VALUE!|REF!|N/A|DIV/0!|NUM!|NULL!)$")
SHEET_ERROR_CELLS = []


def cell(row, header):
    v = (row.get(key(header)) or "").strip()
    if SHEET_ERRORS.match(v):
        # e.g. a cell starting with "+" or "=" that Sheets read as a formula
        SHEET_ERROR_CELLS.append((row.get(key("Item")) or row.get(key("Group")) or "?", header, v))
        return ""
    return v


def key(name):
    """Loose match key: lower case, straight apostrophes, single spaces."""
    k = name.strip().lower().replace("’", "'")
    return re.sub(r"\s+", " ", k)


# Recipe spellings that need a nudge to match a material name. Add to this as needed.
ALIASES = {
    "great sword": "greatsword",
    "breast plate": "breastplate",
    "axe": "greataxe",           # Steven's axes come as a Handaxe or Greataxe
    "axe +1": "greataxe, +1",
    "air elemental": "air elemental essence",
    "fire elemental": "fire elemental essence",
    "water elemental": "water elemental essence",
    "earth elemental": "earth elemental essence",
}


# Names to show as written in the sheet even though they match another item
KEEP_NAME = {"axe": "Axe", "axe +1": "Axe, +1"}


def variants(k):
    """Spellings to try when a material name doesn't match exactly."""
    yield k
    if k in ALIASES:
        yield ALIASES[k]
    yield re.sub(r"s ", "'s ", k, count=1)
    yield re.sub(r" \+(\d)", r", +\1", k)
    yield k.replace("'s ", "s ").replace("'", "")
    yield k.replace("giants ", "giant ").replace("giant's ", "giant ")
    words = k.split(" ")
    last = words[-1]
    for single in (last[:-3] + "y" if last.endswith("ies") else None,
                   last[:-2] if last.endswith("es") else None,
                   last[:-1] if last.endswith("s") else None):
        if single:
            yield " ".join(words[:-1] + [single])
    yield k.replace(" (vial)", "")
    yield k + "s"


def slug(name):
    s = key(name).replace("'", "").replace("+", "plus")
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


# Columns each download must have, so a broken or renamed tab stops the build
# instead of publishing an empty store.
REQUIRED = {
    "inventory.csv": ["Item", "Ingredients", "Description", "In store page", "Rarity", "Shop", "Section", "Group"],
    "store-groups.csv": ["Group", "Shop", "Layout"],
    "store-sections.csv": ["Shop", "Section", "Order"],
    "resources.csv": ["Resource", "Rarity"],
    "other-materials.csv": ["Material", "Rarity"],
    "crafters.csv": ["Character", "Dead"],
}


def fetch():
    sources = json.loads((SHEETS / "sources.json").read_text(encoding="utf-8"))
    for name, src in sources.items():
        if name.startswith("_") or src.get("fetch") is False:
            continue
        url = f"https://docs.google.com/spreadsheets/d/{src['sheet']}/export?format=csv&gid={src['gid']}"
        with urllib.request.urlopen(url, timeout=60) as r:
            text = r.read().decode("utf-8")
        header = next(csv.reader([text.splitlines()[0]])) if text.strip() else []
        cleaned = [key(h) for h in header]
        missing = [c for c in REQUIRED.get(name, []) if key(c) not in cleaned]
        if missing:
            sys.exit(f"{src['tab']}: missing column(s) {missing}. Is the sheet still shared by link, and were columns renamed?")
        (SHEETS / name).write_text(text, encoding="utf-8")
        print(f"Downloaded {src['tab']} -> sheets/{name}")


# ---- tolerant reading of hand-typed values ----

TRUTHY = {"true", "yes", "y", "1", "✓", "✔", "x"}
TYPES = ["Magical Item", "Weapon", "Armour", "Potion", "Component", "Adventuring kit"]
LAYOUTS = ["damage", "tiers", "list", "yinyang", "stat", "quad", "tide"]
DAMAGE_TYPES = ["Acid", "Cold", "Fire", "Force", "Lightning", "Necrotic", "Poison", "Psychic", "Radiant", "Thunder"]


def flag(value):
    return value.strip().lower() in TRUTHY


def squash(text):
    """For comparing names typed slightly differently: case, spaces, apostrophes, dots."""
    return re.sub(r"[^a-z0-9]", "", text.lower().replace("&", "and"))


def pick(value, options, close=0.0):
    """Match a typed value to one of the allowed options, ignoring case and punctuation,
    and (if close > 0) allowing small typos. Returns the option, or None."""
    if not value:
        return None
    sq = squash(value)
    for o in options:
        if squash(o) == sq:
            return o
    if close:
        hit = difflib.get_close_matches(sq, [squash(o) for o in options], n=1, cutoff=close)
        if hit:
            return next(o for o in options if squash(o) == hit[0])
    return None


INGREDIENT_PATTERNS = [
    re.compile(r"^(\d+)\s*[x×*]?\s+(.+)$", re.I),     # 5x Ink, 5 x Ink, 5 Ink
    re.compile(r"^(\d+)\s*[x×*]\s*(.+)$", re.I),       # 5xInk
    re.compile(r"^[x×*]\s*(\d+)\s+(.+)$", re.I),       # x5 Ink
    re.compile(r"^(.+?)\s*[x×*]\s*(\d+)$", re.I),      # Ink x5
    re.compile(r"^(.+?)\s*\(\s*(\d+)\s*\)$", re.I),    # Ink (5)
]


def parse_ingredient(line):
    line = line.strip().strip("•-–").strip()
    for i, pat in enumerate(INGREDIENT_PATTERNS):
        m = pat.match(line)
        if m:
            qty, name = (m.group(2), m.group(1)) if i >= 3 else (m.group(1), m.group(2))
            if qty.isdigit() and int(qty) > 0 and name.strip():
                return int(qty), name.strip()
    return None


class Report:
    """Collects problems found in the sheet; shown in the GitHub run summary."""
    def __init__(self):
        self.lines = {}

    def add(self, kind, text):
        self.lines.setdefault(kind, []).append(text)

    def write(self):
        if not self.lines:
            out = "No problems found in the sheet."
        else:
            out = "\n".join(f"### {kind}\n" + "\n".join(f"- {t}" for t in texts) for kind, texts in self.lines.items())
        print(out)
        summary = os.environ.get("GITHUB_STEP_SUMMARY")
        if summary:
            with open(summary, "a", encoding="utf-8") as f:
                f.write("## Sheet check\n\n" + out + "\n")


def main():
    if "--fetch" in sys.argv:
        fetch()
    report = Report()
    shop_names = [s["name"] for s in json.loads((ROOT / "data" / "shops.json").read_text(encoding="utf-8"))]

    def rarity_of(value, where):
        r = pick(value, RARITIES)
        if value and not r:
            report.add("Unrecognised rarities (shown as Common)", f'{where}: "{value}"')
        return r

    # Material colours: raw materials from the Resources tab, crafted parts (Mace, Vial,
    # Potion of ... Resistance) from the item's own Rarity column, the rest from Other materials.
    inventory = read_csv("inventory.csv")
    lookup = {}  # match key -> (display name, rarity)
    for row in inventory:
        r = pick(cell(row, "Rarity"), RARITIES)
        if cell(row, "Item") and r:
            lookup.setdefault(key(cell(row, "Item")), (cell(row, "Item"), r))
    for row in read_csv("resources.csv"):
        r = rarity_of(cell(row, "Rarity"), f'Resources, {cell(row, "Resource")}') if cell(row, "Resource") else None
        if r:
            lookup[key(cell(row, "Resource"))] = (cell(row, "Resource"), r)
    for row in read_csv("other-materials.csv"):
        r = rarity_of(cell(row, "Rarity"), f'Other materials, {cell(row, "Material")}') if cell(row, "Material") else None
        if r:
            lookup.setdefault(key(cell(row, "Material")), (cell(row, "Material"), r))

    def find(name):
        for v in variants(key(name)):
            if v in lookup:
                return lookup[v]
        return None

    # Store layout: grouped sets and the order of each shop's sections (subtabs)
    groups = []
    for row in read_csv("store-groups.csv"):
        title = re.sub(r"\s+", " ", cell(row, "Group"))
        if not title:
            continue
        layout = pick(cell(row, "Layout"), LAYOUTS, close=0.6)
        if not layout:
            report.add("Store groups", f'"{title}": layout "{cell(row, "Layout")}" isn\'t damage, tiers, list, yinyang, stat, quad or tide, so it shows as a plain list.')
            layout = "list"
        shop = pick(cell(row, "Shop"), shop_names, close=0.75) or cell(row, "Shop")
        groups.append({
            "title": title, "id": slug(title), "shop": shop, "layout": layout,
            "statLabel": cell(row, "Stat label"),
            "attuned": flag(cell(row, "Attuned")),
            "intro": [p.strip() for p in cell(row, "Intro").replace("\r", "").split("\n") if p.strip()],
            "quote": {"who": cell(row, "Quote by"), "text": cell(row, "Quote")} if cell(row, "Quote") else None,
            "disclaimer": cell(row, "Disclaimer"),
            "aside": {"title": cell(row, "Aside title"), "text": cell(row, "Aside text"),
                      "link": slug(cell(row, "Aside link")) if cell(row, "Aside link") else ""}
                     if cell(row, "Aside title") else None,
        })
    group_titles = [g["title"] for g in groups]

    sections = {}
    def order(r):
        try:
            return float(cell(r, "Order") or 0)
        except ValueError:
            return 999
    for row in sorted(read_csv("store-sections.csv"), key=order):
        shop = pick(cell(row, "Shop"), shop_names, close=0.75)
        sec = re.sub(r"\s+", " ", cell(row, "Section"))
        if shop and sec and sec.lower() not in [x.lower() for x in sections.get(shop, [])]:
            sections.setdefault(shop, []).append(sec)

    items, missing, seen = [], {}, set()
    for n, row in enumerate(inventory, start=2):
        name = re.sub(r"\s+", " ", cell(row, "Item"))
        if not name or not flag(cell(row, "In store page")):
            continue
        where = f"Row {n} ({name})"

        shop_raw = cell(row, "Shop")
        shop = pick(shop_raw, shop_names, close=0.75)
        if not shop:
            report.add("Items left off the store (no shop)", f'{where}: shop "{shop_raw}" doesn\'t match any shop.' if shop_raw else f"{where}: Shop is blank.")
            continue
        if squash(shop) != squash(shop_raw):
            report.add("Shop names corrected", f'{where}: "{shop_raw}" read as "{shop}".')

        if (shop, key(name)) in seen:
            report.add("Duplicate items (second copy left off)", f"{where}: already listed in {shop}.")
            continue
        seen.add((shop, key(name)))

        rarity = rarity_of(cell(row, "Rarity"), where) or "Common"
        typ = pick(cell(row, "Type of Item"), TYPES) or cell(row, "Type of Item")

        # Section: reuse the spelling from Store sections when it's the same word
        sec = re.sub(r"\s+", " ", cell(row, "Section"))
        sec = next((x for x in sections.get(shop, []) if x.lower() == sec.lower()), sec)

        group = re.sub(r"\s+", " ", cell(row, "Group"))
        label = cell(row, "Group label")
        if group:
            g = pick(group, group_titles)
            if not g:
                report.add("Groups not set up in Store groups (shown as normal items)", f'{where}: "{group}".')
                group = ""
            else:
                group = g
                gl = next(x for x in groups if x["title"] == g)
                if gl["layout"] == "damage":
                    dt = pick(label, DAMAGE_TYPES)
                    if not dt:
                        report.add("Damage tiles without a damage type", f'{where}: group label "{label}" isn\'t a damage type, so its tile has no colour.')
                    label = dt or label

        materials = []
        for line in re.split(r"[\r\n;]+|,\s*(?=\d)", cell(row, "Ingredients")):
            if not line.strip():
                continue
            parsed = parse_ingredient(line)
            if not parsed:
                report.add("Ingredient lines that couldn't be read (left out)", f'{where}: "{line.strip()}". Write it like "5x Ink".')
                continue
            qty, raw = parsed
            hit = find(raw)
            if not hit:
                missing.setdefault(raw, where)
            display = KEEP_NAME.get(key(raw)) or (hit[0] if hit else raw.title())
            materials.append({"name": display, "qty": qty, "rarity": hit[1] if hit else "Common"})

        elements = []
        for part in re.split(r"[,;/&+]|\band\b|\bor\b", cell(row, "Element"), flags=re.I):
            if not part.strip():
                continue
            e = pick(part, DAMAGE_TYPES)
            if not e:
                report.add("Elements that aren't damage types (left out)", f'{where}: "{part.strip()}".')
            elif e.lower() not in elements:
                elements.append(e.lower())

        items.append({
            "id": slug(name), "name": name, "shop": shop, "rarity": rarity, "type": typ,
            "crafter": cell(row, "Who can Craft it"),
            "attuned": flag(cell(row, "Attunement")),
            "note": cell(row, "Pre-Requisite"),
            "inStock": flag(cell(row, "In stock")),
            "description": cell(row, "Description").replace("\r\n", "\n"),
            "materials": materials, "section": sec, "group": group, "groupLabel": label,
            "groupStat": cell(row, "Group stat"), "quote": cell(row, "Quote"), "elements": elements,
            "perk": cell(row, "Perk"),
            "featured": flag(cell(row, "Featured")),
        })
    for name, header, v in dict.fromkeys(SHEET_ERROR_CELLS):
        report.add("Cells showing a sheet error (left blank; start the text with ' if it begins with + or =)", f'{name}, {header}: {v}')
    for raw, where in sorted(missing.items()):
        if not re.fullmatch(r"gold pieces?", raw, re.I):
            report.add("Materials with no rarity (shown as Common; add them to Other materials)", f'"{raw}" (first used in {where})')

    # Deaths (the "Crafters" tab). Death is temporary here, so nothing in the sheet is changed:
    #   - an item no living character can craft is struck through ("unavailable")
    #   - a shop whose owner is dead closes; recipes it holds for other living crafters
    #     move to that crafter's own shop until the owner is back
    crafters = []
    if (SHEETS / "crafters.csv").exists():
        for row in read_csv("crafters.csv"):
            name = cell(row, "Character")
            if name:
                crafters.append({"name": name, "shop": pick(cell(row, "Owns shop"), shop_names, close=0.75) or "",
                                 "dead": flag(cell(row, "Dead"))})
    char_names = [c["name"] for c in crafters]
    by_name = {c["name"]: c for c in crafters}

    def characters(text):
        """'Karl / Bolvard' -> ['Bolvard']; several crafters can be split by , ; & or 'and'."""
        out = []
        for part in re.split(r"[,;&]|\band\b", text):
            if not part.strip():
                continue
            who = part.split("/")[-1].strip()
            hit = pick(who, char_names, close=0.8) if char_names else None
            if hit:
                out.append(hit)
            elif char_names:
                report.add("Crafters not on the Crafters tab (treated as alive)", f'"{who}" (in "{text}")')
        return out

    closed = {c["shop"]: c["name"] for c in crafters if c["dead"] and c["shop"]}
    open_shop_of = {c["name"]: c["shop"] for c in crafters if c["shop"] and c["shop"] not in closed}
    for it in items:
        chars = characters(it["crafter"])
        dead = [c for c in chars if by_name[c]["dead"]]
        alive = [c for c in chars if not by_name[c]["dead"]]
        if chars and not alive:
            it["unavailable"] = {"why": "dead", "who": dead}
        elif it["shop"] in closed:
            home = next((open_shop_of[c] for c in alive if c in open_shop_of), None)
            if home and home != it["shop"]:
                it["movedFrom"] = it["shop"]
                it["shop"] = home
            else:
                it["unavailable"] = {"why": "closed", "who": [closed[it["shop"]]]}

    # New: an item is new for NEW_DAYS after it first appears in the store.
    # The first run records everything already in the store as old, so only later additions count.
    today = datetime.date.today()
    seen = json.loads(FIRST_SEEN.read_text(encoding="utf-8")) if FIRST_SEEN.exists() else None
    if seen is None:
        seen = {it["id"]: "2000-01-01" for it in items}
    for it in items:
        it["firstSeen"] = seen.setdefault(it["id"], today.isoformat())
        it["isNew"] = (today - datetime.date.fromisoformat(it["firstSeen"])).days < NEW_DAYS
    FIRST_SEEN.write_text(json.dumps(dict(sorted(seen.items())), indent=0, ensure_ascii=False) + "\n", encoding="utf-8")

    # Featured (home page, at most FEATURED_MAX), filled in this order:
    #   1. rows ticked "Featured" in the sheet, in sheet order
    #   2. new items, newest first
    #   3. a weekly pick of Rare-or-better items, so the slot is never empty
    ticked = [it for it in items if it["featured"] and not it.get("unavailable")]
    for it in ticked[FEATURED_MAX:]:
        report.add(f"Featured items over the limit of {FEATURED_MAX} (not shown)", f'{it["name"]}: untick another, or this one.')
    newest = sorted((it for it in items if it["isNew"] and not it.get("unavailable")), key=lambda it: it["firstSeen"], reverse=True)
    week = today.isocalendar()
    pool = sorted((it for it in items if it["rarity"] in ("Rare", "Very Rare", "Legendary", "Artifact") and not it.get("unavailable")),
                  key=lambda it: hashlib.md5(f'{week[0]}-{week[1]}-{it["id"]}'.encode()).hexdigest())  # same order all week
    chosen = []
    for it in ticked + newest + pool:
        if it not in chosen and len(chosen) < FEATURED_MAX:
            chosen.append(it)
    for it in items:
        it["featured"] = it in chosen
        it["featuredRank"] = chosen.index(it) if it in chosen else None
        it.pop("firstSeen")

    # Safety floor: refuse to publish if the store suddenly shrinks (e.g. a tab was cleared)
    previous = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else []
    if len(previous) >= 10 and len(items) < len(previous) * 2 / 3 and "--force" not in sys.argv:
        report.add("Stopped", f"The store would drop from {len(previous)} to {len(items)} items, so nothing was published. "
                   "If that's intended, run the build with --force.")
        report.write()
        sys.exit(1)

    OUT.parent.mkdir(exist_ok=True)
    LAYOUT.write_text(json.dumps({"groups": groups, "sections": sections, "closed": closed}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    OUT.write_text(json.dumps(items, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {len(items)} items to {OUT.relative_to(ROOT)}")
    report.write()


if __name__ == "__main__":
    main()
