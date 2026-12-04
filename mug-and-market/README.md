# Mug & Market store page

A static site: plain HTML, CSS and JavaScript, no build step and no database.

```
index.html          page shell
css/tokens.css      every colour, font and size (from the Canva deck)
css/site.css        layout and components, built only from the tokens
js/app.js           reads the data and draws the home and shop pages
data/shops.json     the shops: names, partner, category, colour, logo, portrait
data/items.json     the items, generated from the sheets (don't edit by hand)
data/layout.json    groups and section order, generated from the sheets
assets/img/         web-sized images (originals live outside the repo)
scripts/build_data.py   turns the sheet exports into data/items.json
scripts/make_portraits.py  crops partner portraits to one uniform frame
sheets/             the CSV exports the script reads
```

## Automatic updates

`.github/workflows/update-data.yml` downloads the sheet's tabs from Google every 30 minutes
(or straight away from Actions > Update store data > Run workflow), rebuilds the data and
commits it if anything changed; GitHub Pages then republishes. It needs the sheet to be
viewable by anyone with the link. Everything comes from Mug&Market_Inventory; nothing is read
from the Crafting sheet.

## Safety checks

Every build (automatic or by hand) checks the sheet and lists anything odd on the GitHub run
page ("Sheet check"): unknown shops or rarities, unreadable ingredient lines, materials with no
rarity, groups that aren't set up, and duplicate items. Typing slips are forgiven where it's
safe: "very rare" reads as Very Rare, "Bolvards anvil" as Bolvard's Anvil, "Ink x5" as 5x Ink,
and "yes" counts as TRUE. If the store would suddenly lose more than a third of its items
(say a tab was cleared), the build stops and publishes nothing; run it with `--force` if the
drop is intended.

## Updating items by hand

1. Download these tabs as CSV (File > Download > Comma-separated values):
   - Mug&Market_Inventory, "Craftable items" → `sheets/inventory.csv`
   - Mug&Market_Inventory, "Store groups" → `sheets/store-groups.csv`
   - Mug&Market_Inventory, "Store sections" → `sheets/store-sections.csv`
   - Mug&Market_Inventory, "Resources" → `sheets/resources.csv`
   - Mug&Market_Inventory, "Other materials" → `sheets/other-materials.csv`
2. Run `python3 scripts/build_data.py`
3. Commit and push.

An item shows up when its **In store page** column is TRUE, in the shop named in its **Shop** column.
Its name colour comes from **Rarity**. Each material's colour comes from the Resources tab,
the material's own row in Craftable items, or the Other materials tab.
If the script can't find a material's rarity, it lists it so you can fix the spelling
or add an entry to `ALIASES` in the script.

## Sections (subtabs), groups and quotes: all in the sheet

In Mug&Market_Inventory:

- **Craftable items** tab
  - **Section**: which subtab the item sits under in its shop (e.g. Potions, Maces).
  - **Group**: items with the same Group show as one block (e.g. Potions of Resistance).
  - **Group label**: the item's name inside the block (e.g. "Acid", "Rare").
  - **Group stat**: a value shown on tier cards (e.g. a Barrier Tattoo's Armour Class).
  - **Quote**: a line the shop's partner says on the item's page.
- **Store groups** tab: one row per group. Layout is `damage` (coloured damage tiles),
  `tiers` (rarity cards with the Group stat) or `list` (plain rows). Intro text, quote,
  disclaimer and a side note ("Need a Vial?") also go here. Use **double asterisks** for bold
  and a new line in the cell for a new paragraph.
- **Store sections** tab: the order of each shop's subtabs. A shop with one section
  shows no subtabs. A section used in the items tab but not listed here goes last.

## Portraits

Run `python3 scripts/make_portraits.py <folder of original PNGs>` to recrop the partner
portraits. Each portrait's head position is set at the top of the script; nudge the numbers
if one sits too high or too low.

## Adding a shop

Add an entry to `data/shops.json` (the `name` must match the sheet's Shop column) and put its
logo and portrait in `assets/img/`.

## Links

Each shop has its own address (`#bolvards-anvil`) and so does each item
(`#bolvards-anvil--flame-tongue-mace`); click an item's name to get its link.

## Hosting on GitHub Pages

This folder lives inside the cogsta.coffee repo and is served at https://cogsta.coffee/mug-and-market/.
Pages is set to Deploy from branch > main / root, with cogsta.coffee as the custom domain.
To try it locally: `python3 -m http.server` in this folder, then open http://localhost:8000.
