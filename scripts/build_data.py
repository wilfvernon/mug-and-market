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
import json
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SHEETS = ROOT / "sheets"
OUT = ROOT / "data" / "items.json"
LAYOUT = ROOT / "data" / "layout.json"

RARITIES = ["Common", "Uncommon", "Rare", "Very Rare", "Legendary", "Artifact"]


def read_csv(name):
    with open(SHEETS / name, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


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
        cleaned = [h.strip() for h in header]
        missing = [c for c in REQUIRED.get(name, []) if c not in cleaned]
        if missing:
            sys.exit(f"{src['tab']}: missing column(s) {missing}. Is the sheet still shared by link, and were columns renamed?")
        (SHEETS / name).write_text(text, encoding="utf-8")
        print(f"Downloaded {src['tab']} -> sheets/{name}")


def main():
    if "--fetch" in sys.argv:
        fetch()
    # Material colours: raw materials from the Resources tab, crafted parts (Mace, Vial,
    # Potion of ... Resistance) from the item's own Rarity column.
    inventory = read_csv("inventory.csv")
    lookup = {}  # match key -> (display name, rarity)
    for row in inventory:
        if row.get("Item") and (row.get("Rarity") or "").strip() in RARITIES:
            lookup.setdefault(key(row["Item"]), (row["Item"].strip(), row["Rarity"].strip()))
    for row in read_csv("resources.csv"):
        if row.get("Resource") and (row.get("Rarity") or "").strip() in RARITIES:
            lookup[key(row["Resource"])] = (row["Resource"].strip(), row["Rarity"].strip())
    for row in read_csv("other-materials.csv"):  # magic items and base gear used as ingredients
        if row.get("Material") and (row.get("Rarity") or "").strip() in RARITIES:
            lookup.setdefault(key(row["Material"]), (row["Material"].strip(), row["Rarity"].strip()))

    def find(name):
        for v in variants(key(name)):
            if v in lookup:
                return lookup[v]
        return None

    items, missing = [], set()
    for row in inventory:
        name = (row.get("Item") or "").strip()
        if not name or row.get("In store page", "").upper() != "TRUE":
            continue
        materials = []
        for line in re.split(r"[\r\n]+|,\s*(?=\d)", row.get("Ingredients ") or row.get("Ingredients") or ""):
            m = re.match(r"\s*(\d+)\s*x\s*(.+?)\s*$", line, re.I)
            if not m:
                continue
            qty, raw = int(m.group(1)), m.group(2)
            hit = find(raw)
            if not hit:
                missing.add(raw)
            display = KEEP_NAME.get(key(raw)) or (hit[0] if hit else raw.strip().title())
            materials.append({"name": display, "qty": qty, "rarity": hit[1] if hit else "Common"})
        items.append({
            "id": slug(name),
            "name": name,
            "shop": (row.get("Shop") or "").strip(),
            "rarity": (row.get("Rarity") or "Common").strip(),
            "type": (row.get("Type of Item") or "").strip(),
            "crafter": (row.get("Who can Craft it") or "").strip(),
            "attuned": (row.get("Attunement") or "").upper() == "TRUE",
            "note": (row.get("Pre-Requisite") or "").strip(),
            "inStock": (row.get("In stock") or "").upper() == "TRUE",
            "description": (row.get("Description") or "").replace("\r\n", "\n").strip(),
            "materials": materials,
            "section": (row.get("Section") or "").strip(),
            "group": (row.get("Group") or "").strip(),
            "groupLabel": (row.get("Group label") or "").strip(),
            "groupStat": (row.get("Group stat") or "").strip(),
            "quote": (row.get("Quote") or "").strip(),
        })

    # Store layout: grouped sets and the order of each shop's sections (subtabs)
    groups = []
    for row in read_csv("store-groups.csv"):
        if not (row.get("Group") or "").strip():
            continue
        groups.append({
            "title": row["Group"].strip(),
            "id": slug(row["Group"]),
            "shop": (row.get("Shop") or "").strip(),
            "layout": (row.get("Layout") or "list").strip().lower(),
            "statLabel": (row.get("Stat label") or "").strip(),
            "attuned": (row.get("Attuned") or "").upper() == "TRUE",
            "intro": [p.strip() for p in (row.get("Intro") or "").replace("\r", "").split("\n") if p.strip()],
            "quote": {"who": row["Quote by"].strip(), "text": row["Quote"].strip()} if (row.get("Quote") or "").strip() else None,
            "disclaimer": (row.get("Disclaimer") or "").strip(),
            "aside": {"title": row["Aside title"].strip(), "text": (row.get("Aside text") or "").strip(),
                      "link": slug(row["Aside link"]) if (row.get("Aside link") or "").strip() else ""}
                     if (row.get("Aside title") or "").strip() else None,
        })
    sections = {}
    for row in sorted(read_csv("store-sections.csv"), key=lambda r: float(r.get("Order") or 0)):
        if (row.get("Shop") or "").strip() and (row.get("Section") or "").strip():
            sections.setdefault(row["Shop"].strip(), []).append(row["Section"].strip())
    LAYOUT.write_text(json.dumps({"groups": groups, "sections": sections}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(items, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {len(items)} items to {OUT.relative_to(ROOT)}")
    if missing:
        print("No rarity found for these materials (shown as Common):", file=sys.stderr)
        for m in sorted(missing):
            print("  -", m, file=sys.stderr)
        print("Add them to the Other materials tab (or fix the spelling in the recipe).", file=sys.stderr)


if __name__ == "__main__":
    main()
