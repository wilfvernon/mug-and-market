# Mug & Market editor (Google Apps Script)

A small app for adding, editing and deleting store items without touching the sheet's
columns directly. It lives inside the Mug&Market_Inventory sheet and writes straight into
the **Craftable items** tab, so the store picks changes up at its next update.

**Who can use it:** anyone the sheet is shared with as **Editor**. People with Viewer access
can browse but not save; everyone else is refused. Manage access from the sheet's Share
button. (The sheet's "Anyone with the link" setting must be Viewer, not Editor.)

## Install (once, on a computer)

1. Open the Mug&Market_Inventory sheet.
2. **Extensions → Apps Script.** A code editor opens in a new tab.
3. Name the project at the top left: `Mug & Market editor`.
4. In `Code.gs`, delete everything and paste in the contents of [`Code.gs`](Code.gs). Save (Ctrl/Cmd + S).
5. Click **+** next to *Files* → **HTML**, name it `Index` (no `.html`), delete what's there,
   paste in the contents of [`Index.html`](Index.html). Save.
6. **Deploy → New deployment.** Click the gear next to *Select type* → **Web app**.
   - Description: `Editor`
   - Execute as: **User accessing the web app**
   - Who has access: **Anyone with Google account**
   - Click **Deploy**.
7. Click **Authorize access** and choose your Google account. Google warns that the app
   isn't verified (it's your own script, so that's expected): **Advanced → Go to Mug & Market
   editor (unsafe) → Allow**.
8. Copy the **Web app URL**. That's the editor's address: bookmark it and send it to the
   other editors. Each person sees the same Google permission screen the first time.

## Updating the editor later

Paste the new code into the same files, then **Deploy → Manage deployments → ✏️ (edit) →
Version: New version → Deploy**. The URL stays the same.

## What it does

- Lists every item, with search, a shop filter and an "only hidden" filter.
- Edits all the store's columns with dropdowns for Shop, Rarity and Type, suggestions for
  Section, Group and materials, and a row-per-material ingredients editor.
- Checks before saving: name present, a shop chosen if the item is shown, whole-number
  quantities, and no duplicate names. It warns about materials it doesn't recognise.
- Delete asks for confirmation and suggests hiding instead.
- If someone re-sorts the sheet while the editor is open, it finds the item by name rather
  than overwriting the wrong row.
