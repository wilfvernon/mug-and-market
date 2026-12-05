/** @OnlyCurrentDoc  Limits the app to this one spreadsheet. */

/**
 * Mug & Market item editor: a small web app inside the Mug&Market_Inventory sheet.
 *
 * Who can use it: deploy it as a web app with
 *   Execute as: "User accessing the web app"
 *   Who has access: "Anyone with Google account"
 * It then reads and writes the sheet as the person using it, so only people the
 * sheet is shared with as Editor can save anything. (Set the sheet's link sharing
 * to Viewer, otherwise "anyone with the link" counts as an editor.)
 *
 * Setup steps are in admin/README.md in the repo.
 */

const ITEMS_TAB = 'Craftable items';
const SHOPS = ["Ink Inc.", "Mortal Coil", "Bolvard's Anvil", "Nimbus Niceties", "Slashin' Stevens", "Cogsta Coffee"];
const RARITIES = ['Common', 'Uncommon', 'Rare', 'Very Rare', 'Legendary', 'Artifact'];
const TYPES = ['Magical Item', 'Weapon', 'Armour', 'Potion', 'Component', 'Adventuring kit'];
const ELEMENTS = ['Acid', 'Cold', 'Fire', 'Force', 'Lightning', 'Necrotic', 'Poison', 'Psychic', 'Radiant', 'Thunder'];

// The columns the editor works with, by header text. Other columns are left untouched.
const FIELDS = {
  name: 'Item', craftable: 'Craftable', inStock: 'In stock', type: 'Type of Item',
  crafter: 'Who can Craft it', ingredients: 'Ingredients', attuned: 'Attunement',
  note: 'Pre-Requisite', description: 'Description', inStore: 'In store page',
  rarity: 'Rarity', shop: 'Shop', section: 'Section', group: 'Group',
  groupLabel: 'Group label', groupStat: 'Group stat', quote: 'Quote', element: 'Element', perk: 'Perk', featured: 'Featured', isNew: 'New'
};
const BOOLEAN_FIELDS = ['craftable', 'inStock', 'attuned', 'inStore', 'featured', 'isNew'];

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Mug & Market editor')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function sheet_(name) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sh) throw new Error('Missing tab: ' + name);
  return sh;
}

// Map each field to its column number (1-based) by reading the header row.
function columns_(sh) {
  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(h => String(h).trim());
  const cols = {};
  for (const [key, header] of Object.entries(FIELDS)) {
    const i = headers.indexOf(header);
    if (i === -1) throw new Error('Missing column "' + header + '" in ' + ITEMS_TAB + '. Was it renamed?');
    cols[key] = i + 1;
  }
  return { cols, width: headers.length };
}

function asBool_(v) { return v === true || String(v).toUpperCase() === 'TRUE'; }

/** Everything the editor needs in one call. */
function getData() {
  const sh = sheet_(ITEMS_TAB);
  const { cols, width } = columns_(sh);
  const last = sh.getLastRow();
  const values = last > 1 ? sh.getRange(2, 1, last - 1, width).getValues() : [];
  const items = [];
  values.forEach((r, i) => {
    const name = String(r[cols.name - 1]).trim();
    if (!name) return;
    const it = { row: i + 2 };
    for (const [key, col] of Object.entries(cols)) {
      it[key] = BOOLEAN_FIELDS.includes(key) ? asBool_(r[col - 1]) : String(r[col - 1]).replace(/\r\n/g, '\n');
    }
    items.push(it);
  });

  // Known materials, for suggestions and spelling checks
  const materials = new Set(items.map(i => i.name));
  for (const [tab, header] of [['Resources', 'Resource'], ['Other materials', 'Material']]) {
    const t = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(tab);
    if (!t || t.getLastRow() < 2) continue;
    const vals = t.getRange(1, 1, t.getLastRow(), t.getLastColumn()).getValues();
    const c = vals[0].map(String).indexOf(header);
    if (c === -1) continue;
    vals.slice(1).forEach(v => { if (String(v[c]).trim()) materials.add(String(v[c]).trim()); });
  }

  const groups = [];
  const g = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Store groups');
  if (g && g.getLastRow() > 1) g.getRange(2, 1, g.getLastRow() - 1, 2).getValues().forEach(r => { if (String(r[0]).trim()) groups.push({ name: String(r[0]).trim(), shop: String(r[1]).trim() }); });

  // Viewers can read but not save. getEditors() only works for people with edit access.
  let canEdit = true;
  try { SpreadsheetApp.getActiveSpreadsheet().getEditors(); } catch (e) { canEdit = false; }

  return {
    user: Session.getActiveUser().getEmail(), canEdit,
    items, shops: SHOPS, rarities: RARITIES, types: TYPES, elements: ELEMENTS,
    materials: [...materials].sort(), groups
  };
}

/** Check an item before saving; returns a list of problems (empty if fine). */
function problems_(it) {
  const p = [];
  if (!String(it.name || '').trim()) p.push('Item name is required.');
  if (!SHOPS.includes(it.shop) && it.inStore) p.push('Pick a shop.');
  if (it.rarity && !RARITIES.includes(it.rarity)) p.push('Rarity must be one of: ' + RARITIES.join(', ') + '.');
  String(it.element || '').split(',').map(e => e.trim()).filter(Boolean).forEach(e => {
    if (!ELEMENTS.includes(e)) p.push('Element "' + e + '" should be one of: ' + ELEMENTS.join(', ') + '.');
  });
  String(it.ingredients || '').split('\n').filter(l => l.trim()).forEach(l => {
    if (!/^\s*\d+\s*x\s*\S/i.test(l)) p.push('Ingredient line "' + l.trim() + '" should look like "5x Ink".');
  });
  return p;
}

/**
 * Add (row = null) or update an item. `expectedName` guards against the sheet
 * having been re-sorted since the editor loaded: the row must still hold that item.
 */
function saveItem(it, row, expectedName) {
  const p = problems_(it);
  if (p.length) throw new Error(p.join('\n'));
  const lock = LockService.getDocumentLock();
  lock.waitLock(20000);
  try {
    const sh = sheet_(ITEMS_TAB);
    const { cols, width } = columns_(sh);
    if (row) {
      row = findRow_(sh, cols, row, expectedName);
      const other = findByName_(sh, cols, it.name);
      if (other && other !== row) throw new Error('Another item is already called "' + it.name + '" (row ' + other + ').');
    } else {
      const dup = findByName_(sh, cols, it.name);
      if (dup) throw new Error('An item called "' + it.name + '" already exists (row ' + dup + ').');
      row = sh.getLastRow() + 1;
    }
    const range = sh.getRange(row, 1, 1, width);
    const current = range.getValues()[0];
    for (const [key, col] of Object.entries(cols)) {
      if (!(key in it)) continue;
      let v = it[key];
      if (BOOLEAN_FIELDS.includes(key)) v = !!v;
      else v = String(v == null ? '' : v).trim();
      current[col - 1] = v;
    }
    range.setValues([current]);
    return { row, name: it.name };
  } finally {
    lock.releaseLock();
  }
}

function deleteItem(row, expectedName) {
  const lock = LockService.getDocumentLock();
  lock.waitLock(20000);
  try {
    const sh = sheet_(ITEMS_TAB);
    const { cols } = columns_(sh);
    sh.deleteRow(findRow_(sh, cols, row, expectedName));
    return true;
  } finally {
    lock.releaseLock();
  }
}

function findByName_(sh, cols, name) {
  const last = sh.getLastRow();
  if (last < 2) return 0;
  const names = sh.getRange(2, cols.name, last - 1, 1).getValues();
  const i = names.findIndex(r => String(r[0]).trim().toLowerCase() === String(name).trim().toLowerCase());
  return i === -1 ? 0 : i + 2;
}

// Confirm the row still holds the item we loaded; if the sheet was re-sorted, find it again.
function findRow_(sh, cols, row, expectedName) {
  if (String(sh.getRange(row, cols.name).getValue()).trim() === String(expectedName).trim()) return row;
  const found = findByName_(sh, cols, expectedName);
  if (!found) throw new Error('"' + expectedName + '" is no longer in the sheet. Reload the editor.');
  return found;
}
