{
  // Mug & Market store page (phone first).
  // Data: data/shops.json (shops, grouped sets, quotes) and data/items.json
  // (built from the Google Sheets by scripts/build_data.py).
  // Addresses: #home, #<shop id>, #<shop id>--<item id>

  const RARITY_ORDER = ["Common", "Uncommon", "Rare", "Very Rare", "Legendary", "Artifact"];
  const RARITY_VAR = { "Common": "--r-common", "Uncommon": "--r-uncommon", "Rare": "--r-rare", "Very Rare": "--r-very-rare", "Legendary": "--r-legendary", "Artifact": "--r-artifact" };
  const DAMAGE = ["acid", "cold", "fire", "force", "lightning", "necrotic", "poison", "psychic", "radiant", "thunder", "bludgeoning", "piercing", "slashing"];
  const PHYSICAL = ["bludgeoning", "piercing", "slashing"];
  const LIGHT_TILES = ["acid", "cold", "radiant"]; // these tiles take dark text, as in the deck
  const CONDITIONS = ["blinded", "charmed", "deafened", "exhaustion", "frightened", "grappled", "incapacitated", "invisible", "paralyzed", "petrified", "poisoned", "prone", "restrained", "stunned", "unconscious"];
  const COND_VARS = new Set(["blinded", "charmed", "deafened", "exhaustion", "frightened", "grappled", "invisible", "paralyzed", "poisoned", "restrained", "stunned"]);
  const STAT_LABELS = /^(damage type|damage|ac|category|mastery|properties|str\.? req|stealth)\s*:\s*(.*)$/i;
  const NB = `<p class="nb">N.B. Mug &amp; Market does not charge Crafting Fees - Tips Welcome at Customer Discretion</p>`;

  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  const wideQuery = matchMedia("(min-width: 1024px)");
  const wide = () => wideQuery.matches;
  const app = document.getElementById("app");
  const tabs = document.getElementById("tabs");
  let shops = [], items = [];
  const scrollMemory = {};
  let lastView = "";
  let cameFromIndex = false;

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const rich = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>"); // **bold** in shops.json text
  const rarityVar = (r) => `var(${RARITY_VAR[r] || "--r-common"})`;
  const byRarity = (a, b) => RARITY_ORDER.indexOf(a.rarity) - RARITY_ORDER.indexOf(b.rarity) || a.name.localeCompare(b.name);
  const two = (pair, tag = "h1", cls = "two") => `<${tag} class="${cls}"><span>${esc(pair[0])}</span>${pair[1] ? `<span>${esc(pair[1])}</span>` : ""}</${tag}>`;
  const meta = (it) => `<span class="rar">${esc(it.rarity)}</span>${it.attuned ? " · (Attuned)" : ""}`;
  // Item name with a small "New" tag when the item is new
  const nameOf = (it, label) => it.unavailable ? `<s>${esc(label || it.name)}</s> <span class="off-tag">Unavailable</span>` : `${esc(label || it.name)}${it.isNew ? ` <span class="new-tag">New</span>` : ""}`;
  // Rows for items nobody can make right now (crafter dead, or the shop is closed) are struck through and faded
  const off = (it) => it.unavailable ? " data-off" : "";
  const listNames = (a) => a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`;
  const offWhy = (it) => !it.unavailable ? "" : it.unavailable.why === "dead"
    ? `${listNames(it.unavailable.who)} ${it.unavailable.who.length > 1 ? "are" : "is"} dead, so no one can make this right now.`
    : `${esc(it.shop)} is closed while ${listNames(it.unavailable.who)} is dead.`;
  // Second and third lines of a list row: "(Attuned)" then the short perk. Rarity is carried by the name's colour.
  const rowSub = (it, hideAtt) => `${it.attuned && !hideAtt ? `<span class="att">(Attuned)</span>` : ""}${it.perk ? `<span class="perk">${esc(it.perk)}</span>` : ""}`;
  const itemHref = (shop, it) => `#${shop.id}--${it.id}`;

  // ---- description formatting ----
  function keywords(html) {
    const dmg = new RegExp(`(\\b\\d+d\\d+(?:\\s*[+-]\\s*\\d+)?\\s+)?\\b(${DAMAGE.join("|")})\\b(\\s+damage)?`, "gi");
    html = html.replace(dmg, (all, dice, type, word) => {
      if (!dice && !word) return all;
      const t = type.toLowerCase();
      return `<span class="kw" style="--k:var(${PHYSICAL.includes(t) ? "--dmg-physical" : "--dmg-" + t})">${dice || ""}${type}</span>${word || ""}`;
    });
    const cond = new RegExp(`\\b(${CONDITIONS.join("|")})\\b(\\s+condition)?`, "gi");
    return html.replace(cond, (all, name, word, offset, str) => {
      if (name[0] !== name[0].toUpperCase() && !word) return all;
      if (str.slice(Math.max(0, offset - 30), offset).includes("--k:")) return all;
      const t = name.toLowerCase();
      return `<span class="kw" style="--k:var(${COND_VARS.has(t) ? "--cond-" + t : "--cond-other"})">${name}</span>${word || ""}`;
    });
  }
  const featureLabel = (html) => html.replace(/^((?:[A-Z][\w'’-]*)(?: (?:of|the|and|a|[A-Z][\w'’-]*)){0,4})([.:])(\s)/, "<b>$1$2</b>$3");

  function description(text) {
    const stats = [], body = [];
    let damage = null;
    for (const line of text.split("\n")) {
      const m = line.trim().match(STAT_LABELS);
      if (!m) { body.push(line); continue; }
      const label = m[1].toLowerCase();
      if (label === "damage type") { if (damage) damage.value = `${damage.value.trim()} ${m[2].trim()}`; else stats.push(damage = { label: "Damage", value: m[2] }); continue; }
      for (const [i, part] of m[2].split("|").entries()) {
        const p = part.trim();
        if (!p) continue;
        if (i === 0) { const s = { label: m[1].replace(/^./, (c) => c.toUpperCase()), value: p }; stats.push(s); if (label === "damage") damage = s; continue; }
        const inner = p.match(/^([^:]{1,20}):\s*(.*)$/);
        stats.push(inner ? { label: inner[1], value: inner[2] } : { label: "", value: p });
      }
    }
    const paras = body.join("\n").trim().split(/\n\s*\n+/).filter((p) => p.trim());
    let html = paras.map((p) => `<p>${featureLabel(keywords(esc(p.trim()).replace(/\n/g, "<br>")))}</p>`).join("");
    if (stats.length) html += `<p class="stat">${stats.map((s) => (s.label ? `<b>${esc(s.label)}:</b> ` : "") + keywords(esc(s.value.trim()))).join(" &nbsp;|&nbsp; ")}</p>`;
    return html;
  }

  function matColour(m) {
    const gold = /^gold pieces?$/i.test(m.name);
    return { name: gold ? (m.qty === 1 ? "Gold Piece" : "Gold Pieces") : m.name, c: gold ? "var(--gold-pieces)" : rarityVar(m.rarity) };
  }
  // ---- crafting links: materials that are themselves store items, and what an item is used to make ----
  const normName = (s) => s.toLowerCase().replace(/[’`]/g, "'").replace(/,\s*\+/, " +").replace(/\s+/g, " ").trim();
  let byName = null;
  function storeItemsNamed(name) {
    if (!byName) {
      byName = new Map();
      for (const it of items) if (shops.some((s) => s.name === it.shop)) byName.set(normName(it.name), it);
    }
    const k = normName(name);
    // "Axe" in Steven's recipes means either axe
    if (k === "axe") return ["handaxe", "greataxe"].map((n) => byName.get(n)).filter(Boolean);
    const hit = byName.get(k);
    return hit ? [hit] : [];
  }
  const shopOf = (it) => shops.find((s) => s.name === it.shop);
  const linkTo = (it) => `<a href="${itemHref(shopOf(it), it)}">${esc(it.name)}</a>`;
  function usedIn(it) {
    const out = [];
    for (const o of items) {
      if (o === it || !shopOf(o)) continue;
      const m = o.materials.find((m) => storeItemsNamed(m.name).includes(it));
      if (m) out.push({ it: o, qty: m.qty });
    }
    return out.sort((a, b) => byRarity(a.it, b.it) || a.it.name.localeCompare(b.it.name));
  }
  // ---- elements: from the sheet's "Element" column (e.g. "Cold, Fire"), in the order written ----
  const ELEMENTS = ["acid", "cold", "fire", "force", "lightning", "necrotic", "poison", "psychic", "radiant", "thunder"];
  const elementsOf = (it) => (it.elements || []).filter((e) => ELEMENTS.includes(e));
  // Stacked blocks: equal solid bands, top to bottom (or left to right for the item-page rule)
  const elStrip = (els, dir = "180deg") => `linear-gradient(${dir}, ${els.map((e, i) => `var(--tile-${e}) ${(i * 100 / els.length).toFixed(2)}% ${((i + 1) * 100 / els.length).toFixed(2)}%`).join(", ")})`;
  const elAttr = (it) => { const e = elementsOf(it); return e.length ? ` data-el style="--strip:${elStrip(e)};` : ` style="`; };
  const cap = (w) => w[0].toUpperCase() + w.slice(1);
  function elHead(it) {
    const els = elementsOf(it);
    if (!els.length) return "";
    return `<div class="el-chips">${els.map((e) => `<a class="el-chip${LIGHT_TILES.includes(e) ? " lt" : ""}" href="#index" data-el-filter="${e}" style="background:var(--tile-${e})">${cap(e)}</a>`).join("")}</div>
      <div class="el-rule" style="background:${elStrip(els, "90deg")}"></div>`;
  }
  const matSpans = (list) => list.map((m) => { const x = matColour(m); return `<span style="color:${x.c}">${esc(x.name)}:</span><span style="color:${x.c}">${m.qty}</span>`; }).join("");

  // ---- sections (subtabs) and groups: both come from the sheet ----
  // Each item's "Section" column picks its subtab; the "Store sections" tab orders them.
  // Items sharing a "Group" are shown as one block, set up in the "Store groups" tab.
  let layout = { groups: [], sections: {} };
  const sectionOf = (shop, it) => it.movedFrom ? `From ${it.movedFrom}` : it.section || "Other";
  const secId = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  function sectionsOf(shop) {
    const used = [...new Set(items.filter((i) => i.shop === shop.name).map((i) => sectionOf(shop, i)))];
    const order = layout.sections[shop.name] || [];
    const moved = used.filter((n) => items.some((i) => i.shop === shop.name && i.movedFrom && sectionOf(shop, i) === n));
    const own = used.filter((n) => !moved.includes(n));
    return [...order.filter((n) => own.includes(n)), ...own.filter((n) => !order.includes(n)).sort(), ...moved];
  }
  const tabHref = (shop, sec) => `#${shop.id}--tab-${secId(sec)}`;

  function entries(shop, section) {
    const own = items.filter((i) => i.shop === shop.name && (!section || sectionOf(shop, i) === section));
    const singles = [], blocks = new Map();
    for (const it of own) {
      const g = it.group && layout.groups.find((x) => x.title === it.group && (!x.shop || x.shop === (it.movedFrom || shop.name)));
      if (!g) { singles.push(it); continue; }
      if (!blocks.has(g)) blocks.set(g, []);
      blocks.get(g).push({ ...it, label: it.groupLabel || it.name });
    }
    const groupEntries = [...blocks].map(([group, members]) => ({ group, members, rarity: members.slice().sort(byRarity)[0].rarity, name: group.title }));
    // Rarity order, but two groups that tie keep the order of the "Store groups" tab
    const gi = (e) => e.group ? layout.groups.indexOf(e.group) : -1;
    return [...singles, ...groupEntries].sort((a, b) =>
      (a.group && b.group && RARITY_ORDER.indexOf(a.rarity) === RARITY_ORDER.indexOf(b.rarity)) ? gi(a) - gi(b) : byRarity(a, b));
  }

  // Stat values: "18", "14 + Dex", "1d6+1", "2d6 +2d6 Fire". Extra elemental dice are split off and coloured.
  function splitStat(v) {
    const extra = [];
    const main = String(v || "").replace(new RegExp(`\\s*\\+\\s*(\\d+d\\d+)\\s+(${ELEMENTS.join("|")})\\b`, "gi"), (_, dice, el) => { extra.push({ dice: dice.toLowerCase(), el: el.toLowerCase() }); return ""; }).trim();
    return { main, extra };
  }
  // Dice stack without a label: "1d10" over "+1", extra elemental dice below in their colour.
  // Plain numbers (AC) keep the small label above.
  function statHtml(st, label) {
    // Armour that adds Dex: "14+ Dex Modifier (Max 2)", "15+Dex (max 2)", "13 + Dex" all read as 14 / +Dex / max 2
    const dex = st.main.match(/^(\d+)\s*\+\s*dex(?:terity)?(?:\s*mod(?:ifier)?)?\s*(?:\(\s*max\.?\s*\+?\s*(\d+)\s*\))?$/i);
    if (dex) return `<span class="stat ac-dex"><small>${esc(label || "")}</small>${esc(dex[1])}<span class="plus">+Dex</span>${dex[2] ? `<span class="dex-max">max ${esc(dex[2])}</span>` : ""}</span>`;
    const d = st.main.match(/^(\d+d\d+(?:\s*\/\s*\d+d\d+)?)\s*(\+\s*\d+)?$/i); // "1d6/1d12" for Handaxe-or-Greataxe
    if (!d) return `<span class="stat"><small>${esc(label || "")}</small>${esc(st.main)}${st.extra.map((x) => `<span class="plus" style="color:var(--dmg-${x.el})">+${esc(x.dice)} ${esc(cap(x.el))}</span>`).join("")}</span>`;
    return `<span class="stat dice" title="${esc(label || "")}">${esc(d[1].toLowerCase().replace(/\s+/g, ""))}${d[2] ? `<span class="plus">${esc(d[2].replace(/\s+/g, ""))}</span>` : ""}${st.extra.map((x) => `<span class="plus" style="color:var(--dmg-${x.el})">+${esc(x.dice)}</span>`).join("")}</span>`;
  }
  // Sort key: average damage including any extra elemental dice (1d6 +2d6 Fire → 10.5), otherwise the leading number
  function statValue(v) {
    const { main, extra } = splitStat(v);
    const avg = (dice) => { const d = dice.match(/(\d+)d(\d+)\s*(?:\+\s*(\d+))?/i); return d ? d[1] * (+d[2] + 1) / 2 + (+d[3] || 0) : null; };
    const base = avg(main);
    if (base === null) return parseFloat(main) || 0;
    return base + extra.reduce((t, x) => t + avg(x.dice), 0);
  }
  // Quad layout: which corner each label takes, and a small symbol for each
  // Elements in the classical diagram: fire and air above, water and earth below
  const QUAD_ORDER = ["air", "fire", "water", "earth"];
  const tri = (down, bar) => `<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="${down ? "M3 5h18L12 21z" : "M12 3l9 16H3z"}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>${bar ? `<path d="M${down ? "6 11h12" : "6 13h12"}" stroke="currentColor" stroke-width="1.6"/>` : ""}</svg>`;
  const QUAD_GLYPH = {
    fire: tri(false, false), air: tri(false, true), water: tri(true, false), earth: tri(true, true),
  };
  function groupBlock(shop, b) {
    const g = b.group;
    const intro = (g.intro || []).map((p) => `<p>${rich(p)}</p>`).join("");
    const quote = g.quote ? `<div class="quote"><b>${esc(g.quote.who)} says:</b>“${esc(g.quote.text)}”</div>` : "";
    const disc = g.disclaimer ? `<p class="disclaimer">Legal Disclaimer: ${esc(g.disclaimer)}</p>` : "";
    let body = "";
    if (g.layout === "damage") {
      const tiles = b.members.slice().sort((a, c) => a.label.localeCompare(c.label)).map((it) => {
        const t = it.label.toLowerCase();
        const ink = LIGHT_TILES.includes(t) ? "--tile-ink:#202020;" : "";
        return `<a class="tile" href="${itemHref(shop, it)}"${off(it)} style="--tile:var(--tile-${esc(t)});${ink}">
          <span class="dt">${esc(it.label)}</span><span class="tm">${matSpans(it.materials)}</span></a>`;
      }).join("");
      body = `<div class="tiles">${tiles}</div>`;
    } else if (g.layout === "stat") {
      const same = new Set(b.members.map((m) => m.groupStat)).size === 1; // e.g. every shield is +2: say it once in the note instead
      // Compact rows: name and a short perk (Group label) on the left, the stat (Group stat) in a badge on the right
      body = `<div class="list">${b.members.slice().sort((a, c) => statValue(a.groupStat) - statValue(c.groupStat) || byRarity(a, c)).map((it) => {
        const st = splitStat(it.groupStat);
        return `<a class="li stat-row" href="${itemHref(shop, it)}"${off(it)}${elAttr(it)}--rc:${rarityVar(it.rarity)}"><span><span class="n">${nameOf(it)}</span>${rowSub(it, g.attuned)}</span>
          ${same ? "" : statHtml(st, g.statLabel)}</a>`; }).join("")}</div>`;
    } else if (g.layout === "tide") {
      // Under the sea: lightest armour near the surface, heaviest sunk to the bottom. Each row is a slice of the
      // same sea, so the water darkens from row to row. Medium or heavy is read from the stat (adds Dex = medium).
      const list = b.members.slice().sort((a, c) => statValue(a.groupStat) - statValue(c.groupStat) || byRarity(a, c));
      const sea = (t) => { const top = [31, 122, 138], deep = [6, 33, 46]; return `rgb(${top.map((v, k) => Math.round(v + (deep[k] - v) * t)).join(",")})`; };
      body = `<div class="list tide">${list.map((it, i) => {
        const medium = /dex/i.test(it.groupStat || "");
        return `<a class="li tide-row" href="${itemHref(shop, it)}"${off(it)} style="--rc:${rarityVar(it.rarity)};--sea-a:${sea(i / list.length)};--sea-b:${sea((i + 1) / list.length)}"><span><span class="n">${nameOf(it, it.label)}</span><span class="wt">${medium ? "Medium" : "Heavy"}</span></span>${statHtml(splitStat(it.groupStat), g.statLabel)}</a>`;
      }).join("")}</div>`;
    } else if (g.layout === "quad") {
      // Four of a kind (the classical elements): a 2×2 of coloured tiles split by a thin gold cross
      const order = (it) => { const i = QUAD_ORDER.indexOf((it.label || "").toLowerCase()); return i < 0 ? 99 : i; };
      const tiles = b.members.slice().sort((a, c) => order(a) - order(c) || a.label.localeCompare(c.label));
      body = `<div class="quad${tiles.length === 4 ? " full" : ""}">${tiles.map((it) => { const k = (it.label || "").toLowerCase();
        return `<a class="quad-tile q-${esc(k)}" href="${itemHref(shop, it)}"${off(it)}>${QUAD_GLYPH[k] || ""}<span class="dt">${esc(it.label)}</span><span class="tm">${matSpans(it.materials)}</span></a>`; }).join("")}${tiles.length === 4 ? `<span class="quad-ring" aria-hidden="true"></span>` : ""}</div>`;
    } else if (g.layout === "yinyang" && b.members.length === 2) {
      // A matched pair: first member on a black tile, second on a white one
      const [dark, light] = b.members.slice().sort((a, c) => a.label.localeCompare(c.label));
      const half = (it, tone) => `<a class="yy-half ${tone}" href="${itemHref(shop, it)}"${off(it)}>
          <span class="dt">${esc(it.label)}</span><span class="tm">${matSpans(it.materials)}</span></a>`;
      body = `<div class="yy">${half(dark, "dark")}${half(light, "light")}</div>`;
    } else if (g.layout !== "tiers") { // "list", or anything unrecognised
      body = `<div class="list">${b.members.slice().sort(byRarity).map((it) => `<a class="li" href="${itemHref(shop, it)}"${off(it)}${elAttr(it)}--rc:${rarityVar(it.rarity)}"><span><span class="n">${nameOf(it, it.label)}</span>${rowSub(it, g.attuned)}</span></a>`).join("")}</div>`;
    } else if (g.layout === "tiers") {
      body = b.members.slice().sort(byRarity).map((it) => `<a class="tier" href="${itemHref(shop, it)}"${off(it)}${elAttr(it)}--rc:${rarityVar(it.rarity)}">
          <span class="n">${esc(it.label)}</span>
          <span class="ac"><small>${esc(g.statLabel || "")}</small>${esc(it.groupStat || "")}</span>
          <span class="tm">${matSpans(it.materials)}</span></a>`).join("");
    }
    const aside = g.aside ? `<div class="bracket"><h3>${esc(g.aside.title)}</h3><p>${rich(g.aside.text)}</p>${g.aside.link ? `<p><a href="#${shop.id}--${esc(g.aside.link)}">See the ${esc(g.aside.title.replace(/^Need an? |\?$/g, ""))}</a></p>` : ""}</div>` : "";
    return `<section class="group" id="${esc(shop.id)}-${esc(g.id)}">
      ${b.members.every((m) => sectionOf(shop, m) === g.title) ? "" : `<h2 class="group-title">${esc(g.title)}${g.attuned ? "<small>(Attuned)</small>" : ""}</h2>`}
      ${g.layout === "stat" ? (intro ? `<div class="group-note">${intro}</div>` : "") : g.layout === "tide" ? (intro ? `<div class="group-note">${intro}</div>` : "") + (quote || disc ? `<div class="bracket">${quote}${disc}</div>` : "") : `<div class="bracket">${intro}${quote}${disc}</div>`}
      ${body}${aside}</section>`;
  }

  // ---- views ----
  function renderHome() {
    document.title = "Mug & Market";
    const cards = shops.map((s) => {
      const n = items.filter((i) => i.shop === s.name).length;
      const nameLines = s.partner || s.category;
      const pic = s.portrait
        ? `<div class="card-pic"><img src="assets/img/${esc(s.portrait)}" alt="" loading="lazy"></div>`
        : `<div class="card-pic logo-only"><img src="assets/img/${esc(s.logo)}" alt="" loading="lazy"></div>`;
      const foot = s.portrait
        ? `<div class="card-foot"><img class="card-logo" src="assets/img/${esc(s.logo)}" alt="${esc(s.name)}" loading="lazy"><div class="cat"><span>${esc(s.category[0])}</span><span>${esc(s.category[1])}</span></div></div>`
        : `<div class="card-foot"><div class="cat"><span>${esc(s.name)}</span></div></div>`;
      return `<a class="card${isClosed(s) ? " is-closed" : ""}" href="#${esc(s.id)}" style="--shop:${esc(s.colour)}" aria-label="${esc(s.name)}: ${isClosed(s) ? "closed" : `${n} items`}">${isClosed(s) ? `<span class="card-closed">Closed</span>` : ""}
        <span class="card-count">${n}</span>
        <div class="card-name"><span>${esc(nameLines[0])}</span>${nameLines[1] ? `<span>${esc(nameLines[1])}</span>` : ""}</div>
        ${pic}${foot}</a>`;
    }).join("");
    app.innerHTML = `<div class="panel enter">
      <div class="hero"><div class="hero-title"><img src="assets/img/logo-cogsta-gold.webp" alt="Cogsta Coffee">${two(["Mug &", "Market"])}</div></div>
      <div class="showcase">
        <a class="art-link" href="#index"><img class="art" src="assets/img/cafe-painting.webp" alt="The Cogsta Coffee café"><span>Browse every item ›</span></a>
        ${featuredStrip()}
      </div>
      ${two(["Our", "Partners"], "h2", "two h2")}
      <div class="cards">${cards}</div>${NB}</div>`;
    watchFeatured();
  }

  // Featured: chosen by the build (ticked rows, then new items, then a weekly pick), shown on the home page
  function featuredStrip() {
    const list = items.filter((it) => it.featured && shopOf(it)).sort((a, b) => (a.featuredRank ?? 9) - (b.featuredRank ?? 9));
    if (!list.length) return "";
    const dots = list.length > 1 ? `<div class="feat-dots" aria-hidden="true">${list.map((_, i) => `<span${i ? "" : ' class="on"'}></span>`).join("")}</div>` : "";
    return `<div class="feat-wrap"><p class="feat-label">Featured</p><div class="featured" tabindex="0" aria-label="Featured items, scroll sideways">${list.map((it) => { const shop = shopOf(it), els = elementsOf(it);
      return `<a class="feat bracket" href="${itemHref(shop, it)}" style="--rc:${rarityVar(it.rarity)};--shop:${esc(shop.colour)}">${els.length ? `<span class="feat-strip" style="background:${elStrip(els)}"></span>` : ""}
        <span class="feat-shop">${esc(shop.partner ? shop.name : shop.category.join(" "))}</span>
        <span class="n">${nameOf(it)}</span>${rowSub(it)}</a>`; }).join("")}</div>${dots}</div>`;
  }
  // Carousel dots follow the swipe (phones only; desktop shows all three side by side)
  // Auto-advance: every 6 seconds while the carousel is on screen. Stops for good once someone touches,
  // scrolls, clicks or tabs into it, and never runs for people who ask their device to reduce motion.
  let featTimer = null;
  function watchFeatured() {
    clearInterval(featTimer); featTimer = null;
    const row = app.querySelector(".featured"), dots = app.querySelectorAll(".feat-dots span");
    if (!row || !dots.length) return;
    const cards = [...row.children];
    const current = () => cards.reduce((best, c, j) => Math.abs(c.offsetLeft - cards[0].offsetLeft - row.scrollLeft) < Math.abs(cards[best].offsetLeft - cards[0].offsetLeft - row.scrollLeft) ? j : best, 0);
    row.addEventListener("scroll", () => { const i = current(); dots.forEach((d, j) => d.classList.toggle("on", j === i)); }, { passive: true });

    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let visible = false, stopped = false;
    const stop = () => { stopped = true; clearInterval(featTimer); featTimer = null; };
    for (const ev of ["pointerdown", "touchstart", "wheel", "keydown", "focusin"]) row.addEventListener(ev, stop, { passive: true });
    new IntersectionObserver(([e]) => { visible = e.isIntersecting; }, { threshold: 0.6 }).observe(row);
    featTimer = setInterval(() => {
      if (stopped || !visible || document.hidden || !row.isConnected || row.scrollWidth <= row.clientWidth + 4) return;
      const next = (current() + 1) % cards.length;
      row.scrollTo({ left: cards[next].offsetLeft - cards[0].offsetLeft, behavior: "smooth" });
    }, 6000);
  }

  // A closed shop (its owner is dead) gets a hanging sign over its header. Still browsable.
  function closedSign(shop) {
    const who = (layout.closed || {})[shop.name];
    if (!who) return "";
    const away = [...new Set(items.filter((i) => i.movedFrom === shop.name).map((i) => i.shop))].map((n) => shops.find((s) => s.name === n)).filter(Boolean);
    return `<div class="closed-sign" role="status">
      <p class="cs-note">Nothing here can be bought or made until ${esc(who)} returns.${away.map((o) => ` Some pieces are on sale at <a href="${tabHref(o, `From ${shop.name}`)}">${esc(o.name)}</a> for now.`).join("")}</p></div>`;
  }
  const isClosed = (shop) => !!(layout.closed || {})[shop.name];
  // The logo, with the Closed board hung over its middle when the owner is dead
  const shopLogo = (shop) => `<span class="logo-wrap"><img class="logo" src="assets/img/${esc(shop.logo)}" alt="${esc(shop.name)}">${isClosed(shop)
    ? `<span class="cs-board" aria-hidden="true"><b>Closed</b><span>${esc(layout.closed[shop.name])} is dead. Back soon.</span></span>` : ""}</span>`;
  function shopHead(shop) {
    return `<div class="${isClosed(shop) ? "is-closed" : ""}">${shopHeadInner(shop)}${closedSign(shop)}</div>`;
  }
  function shopHeadInner(shop) {
    if (!shop.partner) return `<div class="shop-head no-partner">${two(shop.category)}${shopLogo(shop)}</div>`;
    return `<div class="shop-head">${two(shop.partner)}${shopLogo(shop)}
      <p class="cat"><span>${esc(shop.category[0])}</span> <span>${esc(shop.category[1])}</span></p></div>`;
  }

  function subtabs(shop, active) {
    const secs = sectionsOf(shop);
    if (secs.length < 2) return "";
    return `<nav class="subtabs" aria-label="${esc(shop.name)} sections">${secs.map((sec) => {
      const n = items.filter((i) => i.shop === shop.name && sectionOf(shop, i) === sec).length;
      return `<a href="${tabHref(shop, sec)}"${sec === active ? ' aria-current="page"' : ""}>${esc(sec)} <small>${n}</small></a>`;
    }).join("")}</nav>`;
  }
  const firstSection = (shop) => sectionsOf(shop)[0] || null;

  function renderShop(shop, section, selected) {
    document.title = selected ? `${selected.name} · ${shop.name}` : `${shop.name} · Mug & Market`;
    section = sectionsOf(shop).find((n) => secId(n) === section) || firstSection(shop);
    const tabsHtml = shop.layout === "menu" ? "" : subtabs(shop, section);
    let body;
    if (shop.layout === "menu") {
      // One block per section (Drinks, Food…). Only drinks carry the "Legal Disclaimer" joke.
      const secs = sectionsOf(shop);
      body = `<div class="menu-layout"><div>` + secs.map((sec) => {
        const cards = items.filter((i) => i.shop === shop.name && sectionOf(shop, i) === sec).map((it) => `<div class="bracket drink"${off(it)}>
          <a href="${itemHref(shop, it)}"><h3>${nameOf(it)}</h3></a>
          <p class="contains">Contains:</p><ul>${it.materials.map((m) => `<li>${m.qty} ${esc(m.name)}</li>`).join("")}</ul>
          ${/^drinks?$/i.test(sec) ? `<p class="disclaimer">Legal Disclaimer: ${esc(it.description)}</p>` : `<p class="disclaimer plain">${esc(it.description)}</p>`}</div>`).join("");
        return (secs.length > 1 ? `<h2 class="group-title menu-sec">${esc(sec)}</h2>` : "") + cards;
      }).join("") + `</div>`;
      const x = shop.extra;
      if (x) body += `<section class="plush"><h2>${esc(x.title)}</h2><p class="lead">${esc(x.lead)}</p>
          <div class="pics">${x.plushies.map((p) => `<figure><img src="assets/img/${esc(p.image)}" alt="${esc(p.name)} plushie in a Cogsta cup" loading="lazy"><figcaption>${esc(p.name)}${p.note ? "*" : ""}</figcaption></figure>`).join("")}</div>
          ${x.plushies.filter((p) => p.note).map((p) => `<p class="pnote">* ${esc(p.note)}</p>`).join("")}
          <p class="foot">${esc(x.footer)}</p></section>`;
      body += `</div>`;
    } else {
      const list = entries(shop, section);
      const from = items.find((i) => i.shop === shop.name && i.movedFrom && sectionOf(shop, i) === section);
      let html = from ? `<div class="bracket moved-note"><p><b>${esc(from.movedFrom)}</b> is closed while ${esc(layout.closed[from.movedFrom])} is dead, so these are on sale here until it reopens.</p></div>` : "", run = [];
      const flush = () => { if (run.length) { html += `<div class="list">${run.join("")}</div>`; run = []; } };
      for (const e of list) {
        if (e.group) { flush(); html += groupBlock(shop, e); continue; }
        run.push(`<a class="li" href="${itemHref(shop, e)}"${off(e)}${elAttr(e)}--rc:${rarityVar(e.rarity)}"><span><span class="n">${nameOf(e)}</span>${rowSub(e)}</span></a>`);
      }
      flush();
      body = html || "<p>No items in this shop yet.</p>";
    }
    if (wide() && shop.layout !== "menu") {
      const pane = selected ? itemDetail(shop, selected) : `<div class="pane-empty" style="--shop:${esc(shop.colour)}">
          ${shop.portrait ? `<img src="assets/img/${esc(shop.portrait)}" alt="">` : `<img class="logo-only" src="assets/img/${esc(shop.logo)}" alt="">`}
          <p>Pick an item to see its details and materials.</p></div>`;
      app.innerHTML = `<div class="panel">${shopHead(shop)}${tabsHtml}<div class="split"><div class="split-list">${body}</div>
        <aside class="split-pane" aria-label="Item details"><div class="pane-in${selected ? " enter" : ""}">${pane}</div>${NB}</aside></div></div>`;
      if (selected) for (const a of app.querySelectorAll(`.split-list a[href="${itemHref(shop, selected)}"]`)) a.setAttribute("aria-current", "true");
      return;
    }
    app.innerHTML = `<div class="panel enter">${shopHead(shop)}${tabsHtml}${body}${NB}</div>`;
  }

  // The item's details, used as its own page on phones and as the right-hand pane on desktop.
  function itemDetail(shop, it, back) {
    const section = sectionOf(shop, it);
    const list = entries(shop, section).flatMap((e) => e.group ? e.members.slice().sort((a, b) => e.group.layout === "damage" ? a.label.localeCompare(b.label) : byRarity(a, b)) : [e]);
    const i = list.findIndex((x) => x.id === it.id);
    const prev = list[i - 1], next = list[i + 1];
    const q = it.quote ? { who: shop.partner ? shop.partner[0] : shop.name, text: it.quote } : null;
    const says = q ? `<div class="bracket says" style="--shop:${esc(shop.colour)}"><img class="${shop.portrait ? "" : "logo"}" src="assets/img/${esc(shop.portrait || shop.logo)}" alt=""><div class="quote" style="margin:0"><b>${esc(q.who)} says:</b>“${esc(q.text)}”</div></div>` : "";
    return `<div style="--rc:${rarityVar(it.rarity)}">${back || ""}
      <div class="item-head"><h1>${nameOf(it)}</h1><div class="meta">${meta(it)}${it.type ? ` · <span class="type">${esc(it.type)}</span>` : ""}</div>${it.perk ? `<p class="lede">${esc(it.perk)}</p>` : ""}${it.note ? `<div class="note">${esc(it.note)}</div>` : ""}${it.unavailable ? `<div class="off-note"><b>Unavailable.</b> ${offWhy(it)}</div>` : ""}${it.movedFrom ? `<div class="note">Usually sold at ${esc(it.movedFrom)}, which is closed for now.</div>` : ""}${elHead(it)}</div>
      ${says}
      <div class="desc">${description(it.description)}</div>
      <section class="mats"><h2>Materials</h2><div class="rows">${it.materials.map((m) => {
        const x = matColour(m), links = storeItemsNamed(m.name).filter((o) => o !== it);
        const label = links.length ? links.map(linkTo).join(" or ") : esc(x.name);
        return `<div class="m" style="--mc:${x.c}">${label}${links.length ? "" : ":"}</div><div class="q" style="--mc:${x.c}">${m.qty}</div>`; }).join("")}</div></section>
      ${(() => { const u = usedIn(it); return u.length ? `<section class="mats used"><h2>Used to make</h2><div class="rows">${u.map(({ it: o, qty }) =>
        `<div class="m" style="--mc:${rarityVar(o.rarity)}">${linkTo(o)}${o.shop !== it.shop ? ` <small>${esc(shopOf(o).name)}</small>` : ""}</div><div class="q" style="--mc:${rarityVar(o.rarity)}">${qty}</div>`).join("")}</div></section>` : ""; })()}
      <nav class="pager" aria-label="More from ${esc(shop.name)}">
        ${prev ? `<a href="${itemHref(shop, prev)}" rel="prev"><span>‹ ${esc(prev.name)}</span></a>` : "<span></span>"}
        ${next ? `<a href="${itemHref(shop, next)}" rel="next"><span>${esc(next.name)} ›</span></a>` : ""}
      </nav></div>`;
  }

  function renderItem(shop, it, fromIndex) {
    document.title = `${it.name} · ${shop.name}`;
    const section = sectionOf(shop, it);
    const back = fromIndex ? `<a class="back" href="#index">‹ Index</a>` : sectionsOf(shop).length > 1 ? `<a class="back" href="${tabHref(shop, section)}">‹ ${esc(shop.name)}: ${esc(section)}</a>` : `<a class="back" href="#${esc(shop.id)}">‹ ${esc(shop.name)}</a>`;
    app.innerHTML = `<div class="panel enter">${itemDetail(shop, it, back)}${NB}</div>`;
  }

  // ---- Index: A–Z list with search and filters ----
  const ixState = { q: "", letter: "", f: { type: new Set(), rarity: new Set(), shop: new Set(), element: new Set(), attuned: new Set(), flags: new Set(), avail: new Set() } };
  function renderIndex() {
    document.title = "Index · Mug & Market";
    const shopLabel = (s) => s.partner ? s.name : s.category.join(" ");
    const all = items.map((it) => ({ it, shop: shops.find((s) => s.name === it.shop) })).filter((x) => x.shop)
      .sort((a, b) => a.it.name.localeCompare(b.it.name));
    const facetValue = {
      type: (x) => x.it.type || "Other",
      rarity: (x) => x.it.rarity,
      shop: (x) => shopLabel(x.shop),
      attuned: (x) => x.it.attuned ? "Needs attunement" : "No attunement",
      element: (x) => elementsOf(x.it).map(cap),
      flags: (x) => [x.it.isNew && "New", x.it.featured && "Featured"].filter(Boolean),
      avail: (x) => x.it.unavailable ? "Unavailable" : "Available now",
    };
    const facets = [
      ["type", "Type", [...new Set(all.map(facetValue.type))].sort()],
      ["rarity", "Rarity", RARITY_ORDER.filter((r) => all.some((x) => x.it.rarity === r))],
      ["shop", "Shop", shops.map(shopLabel)],
      ["element", "Element", ELEMENTS.filter((e) => all.some((x) => elementsOf(x.it).includes(e))).map(cap)],
      ["attuned", "Attunement", ["Needs attunement", "No attunement"]],
      ...(all.some((x) => x.it.unavailable) ? [["avail", "Availability", ["Available now", "Unavailable"]]] : []),
      ...(all.some((x) => x.it.isNew || x.it.featured) ? [["flags", "Highlights", ["New", "Featured"].filter((v) => all.some((x) => facetValue.flags(x).includes(v)))]] : []),
    ];
    const chip = (key, v) => {
      const style = key === "rarity" ? ` style="--rc:${rarityVar(v)}"` : key === "element" ? ` style="--tab:var(--tile-${v.toLowerCase()})"` : "";
      return `<button type="button" class="chip${key === "rarity" ? " rar" : key === "element" ? " el" : ""}" data-k="${key}" data-v="${esc(v)}" aria-pressed="${ixState.f[key].has(v)}"${style}>${esc(v)}</button>`;
    };
    app.innerHTML = `<div class="panel enter">
      ${two(["Item", "Index"])}
      <div class="ix-layout"><div class="ix-side">
      <label class="find">Find an item, shop or material
        <input id="find" type="search" autocomplete="off" placeholder="e.g. Fire, Mithral, Tattoo" value="${esc(ixState.q)}"></label>
      <details class="filters" id="filters"${wide() || [...Object.values(ixState.f)].some((x) => x.size) ? " open" : ""}>
        <summary>Filters <span id="fcount"></span></summary>
        ${facets.map(([k, title, vals]) => `<fieldset><legend>${title}</legend><div class="chips">${vals.map((v) => chip(k, v)).join("")}</div></fieldset>`).join("")}
        <button type="button" class="clear" id="clear">Clear filters</button>
      </details></div><div>
      <p class="count" id="count" aria-live="polite"></p>
      <div class="letters" id="letters" role="group" aria-label="First letter"></div>
      <div id="ix"></div></div></div>${NB}</div>`;
    const box = document.getElementById("ix");
    const draw = () => {
      const q = ixState.q.trim().toLowerCase();
      const base = all.filter((x) => {
        for (const k of Object.keys(ixState.f)) if (ixState.f[k].size && ![].concat(facetValue[k](x)).some((v) => ixState.f[k].has(v))) return false;
        return !q || [x.it.name, x.shop.name, x.it.rarity, x.it.type, ...x.it.materials.map((m) => m.name)].some((t) => (t || "").toLowerCase().includes(q));
      });
      const first = (x) => x.it.name[0].toUpperCase();
      const available = new Set(base.map(first));
      if (ixState.letter && !available.has(ixState.letter)) ixState.letter = "";
      const hits = ixState.letter ? base.filter((x) => first(x) === ixState.letter) : base;
      let html = "", cur = "";
      for (const { it, shop } of hits) {
        const l = it.name[0].toUpperCase();
        if (l !== cur) { cur = l; html += `<h2 class="letter">${esc(l)}</h2>`; }
        // Weapons and armour carry the same damage or AC stack as their row in the shop
        const g = it.group && it.groupStat && layout.groups.find((x) => x.title === it.group && (!x.shop || x.shop === (it.movedFrom || shop.name)) && x.layout === "stat");
        html += `<a class="ix${g ? " has-stat" : ""}" href="${itemHref(shop, it)}"${off(it)}${elAttr(it)}--rc:${rarityVar(it.rarity)}"><span class="n">${nameOf(it)}</span><span class="shop">${esc(shopLabel(shop))}</span><span class="sub">${rowSub(it)}</span>${g ? statHtml(splitStat(it.groupStat), g.statLabel) : ""}</a>`;
      }
      box.innerHTML = html || `<p class="empty">Nothing matches. Try fewer filters.</p>`;
      document.getElementById("letters").innerHTML = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((l) =>
        `<button type="button" data-l="${l}" aria-pressed="${ixState.letter === l}"${available.has(l) ? "" : " disabled"}>${l}</button>`).join("");
      const n = Object.values(ixState.f).reduce((a, x) => a + x.size, 0) + (ixState.letter ? 1 : 0);
      document.getElementById("fcount").textContent = n ? `(${n})` : "";
      document.getElementById("clear").hidden = !n;
      document.getElementById("count").textContent = `${hits.length} of ${all.length} items`;
    };
    document.getElementById("find").addEventListener("input", (e) => { ixState.q = e.target.value; draw(); });
    document.getElementById("filters").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.id === "clear") {
        for (const x of Object.values(ixState.f)) x.clear();
        ixState.letter = "";
        for (const c of app.querySelectorAll(".chip")) c.setAttribute("aria-pressed", "false");
      } else {
        const set = ixState.f[b.dataset.k];
        set.has(b.dataset.v) ? set.delete(b.dataset.v) : set.add(b.dataset.v);
        b.setAttribute("aria-pressed", set.has(b.dataset.v));
      }
      draw();
    });
    document.getElementById("letters").addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b || b.disabled) return;
      ixState.letter = ixState.letter === b.dataset.l ? "" : b.dataset.l; // tap again to clear
      draw();
    });
    draw();
  }

  // Element chips on item pages open the Index filtered to that element
  document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-el-filter]");
    if (!a) return;
    for (const x of Object.values(ixState.f)) x.clear();
    ixState.letter = ""; ixState.q = "";
    ixState.f.element.add(cap(a.dataset.elFilter));
  });

  // Show the cog on each picture until it has loaded, then fade it in.
  function watchImages() {
    for (const img of app.querySelectorAll("img")) {
      if (img.complete && img.naturalWidth) continue;
      img.classList.add("pending");
      const done = () => { img.classList.remove("pending"); img.classList.add("shown"); };
      img.addEventListener("load", done, { once: true });
      img.addEventListener("error", () => img.classList.remove("pending"), { once: true });
    }
  }

  // Hide the splash once the first screen's pictures are ready (or after 3 seconds at most).
  function lift() {
    const splash = document.getElementById("splash");
    if (!splash) return;
    const visible = [...app.querySelectorAll("img")].filter((i) => i.getBoundingClientRect().top < innerHeight);
    const ready = Promise.all(visible.map((i) => i.complete ? null : new Promise((r) => { i.addEventListener("load", r, { once: true }); i.addEventListener("error", r, { once: true }); })));
    Promise.race([ready, new Promise((r) => setTimeout(r, 3000))]).then(() => {
      splash.classList.add("gone");
      setTimeout(() => splash.remove(), 500);
    });
  }

  // Fetch every shop picture in the background so later pages open without waiting.
  function preload() {
    const files = new Set(["cafe-painting.webp", "logo-cogsta-gold.webp"]);
    for (const s of shops) { files.add(s.logo); if (s.portrait) files.add(s.portrait); for (const p of (s.extra?.plushies || [])) files.add(p.image); }
    const conn = navigator.connection || {};
    if (conn.saveData || /2g/.test(conn.effectiveType || "")) return; // don't spend a phone's data saver or a slow link
    let i = 0;
    const list = [...files];
    const next = () => { if (i < list.length) { const im = new Image(); im.onload = im.onerror = next; im.src = "assets/img/" + list[i++]; } };
    (window.requestIdleCallback || ((f) => setTimeout(f, 1200)))(() => { next(); next(); });
  }

  // On phones, slide the top bar away while scrolling down and bring it back on the way up.
  function autoHideBar() {
    const small = matchMedia("(max-width: 700px)");
    let lastY = window.scrollY, ticking = false;
    window.addEventListener("scroll", () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const y = window.scrollY, dy = y - lastY;
        if (!small.matches || y < 80 || dy < -6) document.body.classList.remove("bar-hidden");
        else if (dy > 6) document.body.classList.add("bar-hidden");
        if (Math.abs(dy) > 6) lastY = y;
        ticking = false;
      });
    }, { passive: true });
  }

  function route() {
    const hash = decodeURIComponent(location.hash.slice(1));
    const shop = shops.find((s) => hash === s.id || hash.startsWith(s.id + "--"));
    const rest = shop && hash.startsWith(shop.id + "--") ? hash.slice(shop.id.length + 2) : "";
    const section = rest.startsWith("tab-") ? rest.slice(4) : null;
    const it = rest && !section && items.find((x) => x.shop === shop.name && x.id === rest);
    if (rest && !section && !it) { // an item that has moved shop (its shop is closed): follow it
      const moved = items.find((x) => x.id === rest && x.movedFrom === shop.name);
      if (moved) { location.replace(itemHref(shopOf(moved), moved)); return; }
    }
    if (lastView) scrollMemory[lastView] = window.scrollY;
    for (const a of tabs.querySelectorAll("a")) {
      const on = shop ? a.dataset.id === shop.id : a.dataset.id === (hash === "index" ? "index" : "home");
      if (on) { a.setAttribute("aria-current", "page"); a.scrollIntoView({ block: "nearest", inline: "nearest" }); } else a.removeAttribute("aria-current");
    }
    let view;
    cameFromIndex = !!it && (lastView === "index" || (lastView.startsWith("item:") && cameFromIndex));
    const keepScroll = it && wide() && !cameFromIndex && lastView.startsWith(`shop:${shop.id}:`) || (it && wide() && !cameFromIndex && lastView.startsWith("item:" + shop.id + "--"));
    if (it && wide() && !cameFromIndex) { const y = window.scrollY; renderShop(shop, secId(sectionOf(shop, it)), it); view = "item:" + hash; if (keepScroll) { lastView = view; window.scrollTo(0, y); watchImages(); return; } }
    else if (it) { renderItem(shop, it, cameFromIndex); view = "item:" + hash; }
    else if (shop) { const sec = section || secId(firstSection(shop) || ""); renderShop(shop, sec); view = `shop:${shop.id}:${sec}`; }
    else if (hash === "index") { renderIndex(); view = "index"; }
    else { renderHome(); view = "home"; }
    // Back to a list: return to where you were. Switching subtab: keep the tabs in view.
    // Anything else starts at the top.
    const switchedTab = shop && !it && lastView.startsWith(`shop:${shop.id}:`) && lastView !== view;
    const head = app.querySelector(".shop-head");
    if (switchedTab && head && scrollMemory[view] == null) {
      const below = head.getBoundingClientRect().bottom + window.scrollY - 61;
      window.scrollTo(0, Math.min(scrollMemory[lastView] || 0, below));
    } else window.scrollTo(0, it ? 0 : scrollMemory[view] || 0);
    if (!it && !scrollMemory[view] && !switchedTab) app.focus({ preventScroll: true });
    lastView = view;
    const active = app.querySelector(".subtabs [aria-current]");
    if (active) active.parentElement.scrollLeft = active.offsetLeft - (active.parentElement.clientWidth - active.clientWidth) / 2;
    watchImages();
  }

  async function start() {
    try {
      [shops, items, layout] = await Promise.all(["shops", "items", "layout"].map((f) => fetch(`data/${f}.json`).then((r) => r.json())));
    } catch (e) {
      app.innerHTML = `<div class="panel"><p>The shop list didn't load. Refresh the page to try again.</p></div>`;
      document.getElementById("splash")?.remove();
      return;
    }
    tabs.innerHTML = `<a href="#home" data-id="home">All shops</a><a href="#index" data-id="index">Index</a>` + shops.map((s) => `<a href="#${esc(s.id)}" data-id="${esc(s.id)}"${isClosed(s) ? ' class="is-closed" title="Closed"' : ""}>${esc(s.partner ? s.name : s.category.join(" "))}</a>`).join("");
    window.addEventListener("hashchange", route);
    route();
    lift();
    preload();
    autoHideBar();
    wideQuery.addEventListener("change", route);
  }

  start();
}
