/* Buck Book: a deer and turkey hunt log for one hunter on an iPhone.
   No build step: plain JavaScript that runs straight in Safari. Everything is saved on the phone
   (IndexedDB). The only thing that ever leaves the phone is a weather lookup: the land's rough spot
   (rounded to about 10 km) and the hunt's date go to Open-Meteo, a free weather service.
   Tabs: Map (home), Hunt (the log for one sit), History, Season (the season's tallies).
   PRIVACY: this file is published on a public website. It must never contain the real property,
   stand names or coordinates; those reach the phone by import or are typed in on the phone. */
(async () => {
"use strict";
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ---------- on-phone storage (IndexedDB) ----------
   Like a small workbook inside the app: a "hunts" sheet (one row per sit), a "stands" sheet and a
   "kv" sheet of single settings (the hunt in progress, last stand). The name "buckbook" keeps it
   apart from Bite Book, which lives on the same website. */
let DB, MEM = null;
try {
  DB = await new Promise((res, rej) => {
    // Version 2 (2026-12-03) added "targets", the Hit list (bucks with their trail cam pictures); version 3 (2026-12-09)
    // added "trophies", the Trophy room (framed trophy pictures). An upgrade only
    // adds what's missing, so hunts saved under version 1 are never touched.
    const r = indexedDB.open("buckbook", 3);
    r.onupgradeneeded = () => {
      const d = r.result, add = (n, o) => { if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, o); };
      add("hunts", { keyPath: "id" }); add("stands", { keyPath: "id" }); add("kv"); add("targets", { keyPath: "id" }); add("trophies", { keyPath: "id" });
    };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    // "blocked": an older copy of the app still holds version 1 open. It lets go on its own (onversionchange below),
    // so wait a little before giving up and running from memory.
    r.onblocked = () => setTimeout(() => rej(new Error("storage blocked")), 8000);
  });
  // If a newer version of the app (or a reset) needs the storage, let go of it instead of blocking it forever.
  DB.onversionchange = () => { DB.close(); toast("Buck Book was updated. Close and reopen it."); };
} catch (e) {
  // Some browsers (private tabs, embedded viewers) refuse storage. Run from memory instead of stopping:
  // everything works, but nothing survives closing the page, and the app says so (see renderStatus).
  console.warn("no on-phone storage, running from memory:", e);
  MEM = { hunts: new Map(), stands: new Map(), kv: new Map(), targets: new Map(), trophies: new Map() };
}
// structuredClone copies pictures (Blobs) too; the JSON fallback is only for very old browsers
const clone = v => v === undefined ? undefined : typeof structuredClone === "function" ? structuredClone(v) : JSON.parse(JSON.stringify(v));
function memStore(name) {
  const m = MEM[name], key = (v, k) => name === "kv" ? k : v.id;
  return { get: k => ({ result: clone(m.get(k)) }), getAll: () => ({ result: [...m.values()].map(clone) }),
    put: (v, k) => (m.set(key(v, k), clone(v)), { result: undefined }), delete: k => (m.delete(k), { result: undefined }) };
}
function req(store, mode, fn) { if (MEM) { try { return Promise.resolve(fn(memStore(store)).result); } catch (e) { return Promise.reject(e); } } return new Promise((res, rej) => { const t = DB.transaction(store, mode), r = fn(t.objectStore(store)); t.oncomplete = () => res(r.result); t.onerror = t.onabort = () => rej(t.error || new Error("storage failed")); }); }
const dbAll = store => req(store, "readonly", s => s.getAll());
const kvGet = k => req("kv", "readonly", s => s.get(k));
const kvSet = (k, v) => req("kv", "readwrite", s => s.put(v, k)).catch(storageError);
const kvDel = k => req("kv", "readwrite", s => s.delete(k)).catch(storageError);
async function put(store, rec) { try { await req(store, "readwrite", s => s.put(rec)); askPersist(); return true; } catch (e) { storageError(e); return false; } }
async function del(store, id) { try { await req(store, "readwrite", s => s.delete(id)); return true; } catch (e) { storageError(e); return false; } }
function storageError(e) { console.error(e); toast("Couldn't save to the phone. Is storage full?"); }
// iPhones can clear website storage after a few weeks unused unless the app asks to keep it
let persistAsked = false;
async function askPersist() { if (persistAsked || !navigator.storage || !navigator.storage.persist) return; persistAsked = true; try { await navigator.storage.persist(); } catch (_) {} }
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10));

/* ---------- the pick lists ----------
   The "k" values are what gets saved, so never rename one: add a new option instead. The words
   on the buttons ("t") can change freely. */
const ANIMALS = [
  { k: "buck", t: "Buck", one: "buck", many: "bucks" },
  { k: "doe", t: "Doe", one: "doe", many: "does" },
  { k: "coyote", t: "Coyote", one: "coyote", many: "coyotes" },
  { k: "turkey", t: "Turkey", one: "turkey", many: "turkeys" }
];
const SKY = [
  { k: "bluebird", t: "Bluebird" }, { k: "partly", t: "Partly cloudy" }, { k: "cloudy", t: "Cloudy" },
  { k: "gray", t: "Gray" }, { k: "fog", t: "Foggy" }
];
const WIND = [
  { k: "calm", t: "Calm" }, { k: "light", t: "Light breeze" }, { k: "breezy", t: "Breezy" },
  { k: "windy", t: "Windy" }, { k: "gusty", t: "Gusty" }
];
const PRECIP = [
  { k: "dry", t: "Dry" }, { k: "drizzle", t: "Drizzle" }, { k: "rain", t: "Rain" },
  { k: "snow", t: "Snow" }, { k: "sleet", t: "Sleet" }
];
const BEHAVIOR = [
  { k: "coming-out", t: "Coming out to feed" }, { k: "feeding", t: "Feeding" }, { k: "traveling", t: "Traveling" },
  { k: "milling", t: "Milling around" }, { k: "chasing", t: "Chasing" }, { k: "bedded", t: "Bedded" },
  { k: "alert", t: "Alert / nervous" }, { k: "spooked", t: "Spooked" }
];
const DIRS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
const ON_FOOT = { id: "on-foot", name: "On foot" }; // built in: for walking/turkey hunts away from a stand
const label = (list, k) => (list.find(o => o.k === k) || {}).t || "";

/* small sky pictures for the Sky buttons */
const SKY_ART = {
  bluebird: '<circle cx="10" cy="10" r="5" fill="#F4B63A" stroke="#C98A12" stroke-width="1.2"/>',
  partly: '<circle cx="8" cy="8" r="4" fill="#F4B63A" stroke="#C98A12" stroke-width="1.2"/><path d="M6 16h9a3.2 3.2 0 0 0 0-6.4 4.4 4.4 0 0 0-8.4 1.3A2.6 2.6 0 0 0 6 16z" fill="#fff" stroke="#8A97A6" stroke-width="1.2"/>',
  cloudy: '<path d="M4 16h11a3.6 3.6 0 0 0 0-7.2 5 5 0 0 0-9.6 1.5A2.9 2.9 0 0 0 4 16z" fill="#E4E9EE" stroke="#8A97A6" stroke-width="1.2"/>',
  gray: '<path d="M4 15h11a3.6 3.6 0 0 0 0-7.2 5 5 0 0 0-9.6 1.5A2.9 2.9 0 0 0 4 15z" fill="#9AA4AE" stroke="#5E6873" stroke-width="1.2"/><path d="M5 18h10" stroke="#5E6873" stroke-width="1.4" stroke-linecap="round"/>',
  fog: '<path d="M3 6h14M5 10h12M3 14h14M6 18h9" stroke="#8A97A6" stroke-width="1.8" stroke-linecap="round"/>'
};
const skyIcon = k => `<svg viewBox="0 0 20 20" aria-hidden="true">${SKY_ART[k] || ""}</svg>`;

/* the look (2026-12-09): Modern natural is the default, Cartoon is the switch (Look, in the map's ... menu).
   index.html reads localStorage "buckbook-theme" and sets <html data-theme> before anything draws; switching
   saves the choice and reloads, so every screen redraws in the new look. Nothing in the hunt log changes. */
const THEME = document.documentElement.getAttribute("data-theme") === "cartoon" ? "cartoon" : "natural";
function setTheme(t) { try { localStorage.setItem("buckbook-theme", t); } catch (_) { toast("This browser won't save the look"); return; } location.reload(); }

/* Devin's animal pictures (2026-12-09): a head and a whole-body picture of each animal, cut from his two
   generated sheets by Animal Art\make-animal-png.ps1. Both looks (Modern natural and Cartoon) use them.
   Heads go on the counters, pin buttons, History and Season; the whole bodies fill the empty screens. */
const animalIcon = k => `<img class="ani" src="animals/${k}-head.png" alt="" draggable="false">`;
const animalBody = (k, cls = "") => `<img class="anibody${cls ? " " + cls : ""}" src="animals/${k}-body.png" alt="" draggable="false">`;
// small round heads for each animal seen on a sit, in the counters' order (used beside "2 bucks · 1 doe")
const sawHeads = counts => { const a = ANIMALS.filter(x => (counts?.[x.k] || 0) > 0); return a.length ? `<span class="heads" aria-hidden="true">${a.map(x => `<img src="animals/${x.k}-head.png" alt="">`).join("")}</span>` : ""; };

/* ---------- small helpers ---------- */
const pad = n => String(n).padStart(2, "0");
const toInput = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fromInput = s => { const t = new Date(s).getTime(); return isNaN(t) ? null : t; };
const fmtWhen = ms => new Date(ms).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
function sitPart(ms) { const h = new Date(ms).getHours(); return h < 11 ? "Morning sit" : h < 14 ? "Midday sit" : "Evening sit"; }
function sawLine(counts) {
  const parts = ANIMALS.filter(a => (counts[a.k] || 0) > 0).map(a => `${counts[a.k]} ${counts[a.k] === 1 ? a.one : a.many}`);
  return parts.join(" · ");
}
const dirName = deg => DIRS[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16];
const DIRS8 = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const dirName8 = deg => DIRS8[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
const localDay = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const fmtDay = ms => new Date(ms).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
const fmtTime = ms => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/* A hunting season runs 1 August to 31 July, so a deer season that crosses New Year (and the spring turkey
   season after it) counts as one season, named like "2026–27". The key is the year it starts. */
const seasonKey = ms => { const d = new Date(ms); return d.getMonth() >= 7 ? d.getFullYear() : d.getFullYear() - 1; };
const seasonName = y => `${y}–${String((y + 1) % 100).padStart(2, "0")}`;

/* harvests: one record per animal taken on a sit */
function harvestLine(hv) {
  const a = ANIMALS.find(x => x.k === hv.a) || ANIMALS[0];
  const what = hv.a === "buck" && hv.points ? `${hv.points}-point buck` : a.one;
  return [what[0].toUpperCase() + what.slice(1), hv.weight ? hv.weight + " lb" : "", hv.at ? fmtTime(hv.at) : ""].filter(Boolean).join(" · ");
}
const harvestsLine = list => (list || []).map(harvestLine).join("; ");

/* weather: the hand-set temperature wins; the downloaded one fills in when none was set */
const huntTemp = h => h.tempF != null ? h.tempF : h.wx && h.wx.tempF != null ? h.wx.tempF : null;
const TREND = { rising: "rising", falling: "falling", steady: "steady" };
function wxShort(wx) {
  if (!wx) return "";
  return [wx.pressureIn != null ? `${wx.pressureIn.toFixed(2)} inHg${wx.trend ? " " + wx.trend : ""}` : "", wx.windMph != null ? `${wx.windMph} mph wind` : ""].filter(Boolean).join(" · ");
}

/* Moon phase, worked out on the phone with no signal: days since a known new moon
   (6 Jan 2000, 18:14 UTC) divided by the 29.53-day lunar cycle. Good to about half a day. */
function moonOf(ms) {
  const syn = 29.530588853, age = (((ms - Date.UTC(2000, 0, 6, 18, 14)) / 864e5) % syn + syn) % syn;
  const lit = Math.round((1 - Math.cos(2 * Math.PI * age / syn)) / 2 * 100);
  const names = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent", "New moon"];
  return { age: Math.round(age * 10) / 10, lit, name: names[Math.floor((age / syn) * 8 + 0.5)] };
}

/* ---------- load saved data ---------- */
let hunts = await dbAll("hunts").catch(() => []);
let stands = (await dbAll("stands").catch(() => [])).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
let targets = await dbAll("targets").catch(() => []); // the Hit list (see its section near the end)
let trophies = await dbAll("trophies").catch(() => []); // the Trophy room (see its section near the end)
const standName = id => id === ON_FOOT.id ? ON_FOOT.name : (stands.find(s => s.id === id) || {}).name;

/* ---------- the hunt being logged ("draft") ----------
   Kept on the phone after every tap, so closing the app halfway through a sit loses nothing.
   "Save hunt" turns it into a saved hunt and starts a fresh one. */
const blank = () => ({ id: null, standId: lastStand, startedAt: null, counts: { buck: 0, doe: 0, coyote: 0, turkey: 0 }, windDir: null, tempF: null, sky: null, wind: null, precip: null, behavior: [], notes: "", pins: [], harvests: [] });
let lastStand = (await kvGet("lastStand").catch(() => null)) || null;
let draft = (await kvGet("draft").catch(() => null)) || blank();
if (!Array.isArray(draft.pins)) draft.pins = []; // drafts saved before pins existed
if (!Array.isArray(draft.harvests)) draft.harvests = []; // ...or before harvests existed
let stash = (await kvGet("draftStash").catch(() => null)) || null; // the unsaved hunt, set aside while a saved one is edited
const hasData = d => !!(d && (Object.values(d.counts || {}).some(n => n > 0) || d.windDir != null || d.tempF != null || d.sky || d.wind || d.precip || (d.behavior || []).length || (d.notes || "").trim() || (d.pins || []).length || (d.harvests || []).length));
let lastBackup = (await kvGet("lastBackup").catch(() => null)) || null; // when a backup file was last saved
// Google Sheet sync (see the sync section further down). The link arrives in the land file, or is pasted in.
// Only a Google Apps Script web app link is accepted, so a tampered file can't send hunts anywhere else.
const SYNC_RE = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}\/exec$/;
let syncUrl = (await kvGet("syncUrl").catch(() => null)) || null; if (syncUrl && !SYNC_RE.test(syncUrl)) syncUrl = null;
let syncMap = (await kvGet("syncMap").catch(() => null)) || {};        // hunt id -> the version last sent (see syncSig)
let syncDeleted = (await kvGet("syncDeleted").catch(() => null)) || []; // ids deleted here, still to be moved off the Sheet
let syncStands = !!(await kvGet("syncStands").catch(() => null));       // the stand list changed since the last sync
let syncTargets = !!(await kvGet("syncTargets").catch(() => null));     // the hit list changed since the last sync
let syncInfo = (await kvGet("syncInfo").catch(() => null)) || {};       // { okAt, failAt, error }
let draftT;
function changed() {
  if (!draft.startedAt) draft.startedAt = Date.now(); // the sit "starts" at the first tap, not when the screen opened
  clearTimeout(draftT); draftT = setTimeout(() => kvSet("draft", draft), 250);
  renderStatus();
}
document.addEventListener("visibilitychange", () => { if (document.hidden) { clearTimeout(draftT); kvSet("draft", draft); } });

/* ---------- Hunt screen ---------- */
function renderStands() {
  const row = $("#standRow");
  const all = [...stands, ON_FOOT];
  row.innerHTML = all.map(s => `<button type="button" class="chip stand" data-id="${esc(s.id)}" aria-pressed="${draft.standId === s.id}">${esc(s.name)}</button>`).join("")
    + `<button type="button" class="chip add" id="standAdd">+ Add stand</button>`;

  const on = row.querySelector('[aria-pressed="true"]'); if (on) row.scrollLeft = on.offsetLeft - row.clientWidth / 2 + on.offsetWidth / 2;
}
$("#standRow").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.id === "standAdd") return openStandSheet(true);
  draft.standId = b.dataset.id; lastStand = draft.standId; kvSet("lastStand", lastStand);
  $("#standRow").querySelectorAll(".stand").forEach(x => x.setAttribute("aria-pressed", x === b));
  changed();
});

function renderWhen() {
  const ms = draft.startedAt || Date.now();
  const inp = $("#whenInput"); if (document.activeElement !== inp) inp.value = toInput(ms);
  $("#sitPart").textContent = sitPart(ms);
}
$("#whenInput").addEventListener("change", e => { const t = fromInput(e.target.value); if (t) { draft.startedAt = t; changed(); renderWhen(); renderWx(); } });
setInterval(() => { if (!draft.startedAt) renderWhen(); }, 30000); // until the first tap, "sit started" follows the clock

function renderCounters() {
  $("#counters").innerHTML = ANIMALS.map(a => {
    const n = draft.counts[a.k] || 0;
    return `<div class="ctr${n ? " on" : ""}" data-k="${a.k}">${animalIcon(a.k)}<span class="nm">${a.t}</span><b class="num" aria-live="polite">${n}</b>
      <div class="pm"><button type="button" class="tbtn minus" data-d="-1" aria-label="One less ${a.one}"${n ? "" : " disabled"}>&minus;</button><button type="button" class="tbtn plus" data-d="1" aria-label="One more ${a.one}">+</button></div></div>`;
  }).join("");
  renderSaw();
}
function renderSaw() { const s = sawLine(draft.counts); $("#sawLine").textContent = s || "nothing yet"; }
$("#counters").addEventListener("click", e => {
  const b = e.target.closest(".tbtn"); if (!b) return;
  const box = b.closest(".ctr"), k = box.dataset.k;
  const n = Math.max(0, (draft.counts[k] || 0) + Number(b.dataset.d));
  draft.counts[k] = n;
  const num = box.querySelector(".num"); num.textContent = n; num.classList.remove("bump"); void num.offsetWidth; num.classList.add("bump");
  box.classList.toggle("on", n > 0); box.querySelector(".minus").disabled = !n;
  if (navigator.vibrate) navigator.vibrate(8);
  renderSaw(); changed();
});

/* chip rows: one pick (tap again to clear) or several picks */
function chipRow(el, list, field, multi, icon) {
  const sel = draft[field];
  el.innerHTML = list.map(o => `<button type="button" class="chip" data-k="${o.k}" aria-pressed="${multi ? sel.includes(o.k) : sel === o.k}">${icon ? icon(o.k) : ""}${esc(o.t)}</button>`).join("");
}
function wireRow(el, field, multi) {
  el.addEventListener("click", e => {
    const b = e.target.closest(".chip"); if (!b) return; const k = b.dataset.k;
    if (multi) { const s = new Set(draft[field]); s.has(k) ? s.delete(k) : s.add(k); draft[field] = BEHAVIOR.filter(o => s.has(o.k)).map(o => o.k); }
    else draft[field] = draft[field] === k ? null : k;
    el.querySelectorAll(".chip").forEach(c => c.setAttribute("aria-pressed", multi ? draft[field].includes(c.dataset.k) : draft[field] === c.dataset.k));
    changed();
  });
}
wireRow($("#skyRow"), "sky", false); wireRow($("#windRow"), "wind", false); wireRow($("#precipRow"), "precip", false); wireRow($("#behRow"), "behavior", true);

function renderWx() {
  const m = moonOf(draft.startedAt || Date.now()), saved = draft.id ? hunts.find(h => h.id === draft.id) : null;
  const wx = saved && saved.wx && saved.startedAt === draft.startedAt ? saved.wx : null;
  const auto = wx ? `<span><b>Weather on file:</b> ${wx.tempF != null ? wx.tempF + "°F · " : ""}${esc(wxShort(wx))}${wx.humidity != null ? ` · ${wx.humidity}% humidity` : ""}</span>`
    : `<span><b>Weather:</b> temperature, pressure, humidity and wind speed fill in on their own after you save, ${LAND ? "once the phone has signal" : "once the land map is loaded and the phone has signal"}.</span>`;
  $("#wxAuto").innerHTML = auto + `<span><b>Moon:</b> ${m.name}, ${m.lit}% lit (worked out on the phone)</span>`;
}

/* Harvests: the "I got one" button was removed 2026-12-03 (Devin: a once-a-season event that got in the way).
   Hunts saved with harvests keep them: they still show in History, on the map card, in backups and the Sheet. */
$("#notes").addEventListener("input", e => { draft.notes = e.target.value; changed(); });

/* ---------- wind compass tape ----------
   A strip of compass points three laps long (N…N…N…N). It scrolls sideways under a fixed needle, and
   snaps to the 16 points. After each swipe it quietly jumps back to the middle lap, so it never runs out. */
const PPD = 3, LAP = 360 * PPD; // pixels per degree; one lap of the compass in pixels
const tape = $("#tape"), strip = $("#tapeStrip");
(function buildTape() {
  let h = "";
  for (let d = 0; d <= 1080; d += 7.5) {
    const x = d * PPD, m = d % 360, i = m / 22.5;
    if (Number.isInteger(i)) {
      const cls = i % 4 === 0 ? "cd" : i % 2 === 0 ? "mid" : "";
      h += `<i class="tk ${cls}" style="left:${x}px"></i><span class="lb ${i % 4 === 0 ? "cd" : ""}${i === 0 ? " n" : ""}" style="left:${x}px">${DIRS[i]}</span>`;
    } else h += `<i class="tk" style="left:${x}px"></i>`;
  }
  strip.innerHTML = h; strip.style.width = 1080 * PPD + "px";
})();
let userTape = false, tapeIdle;
const tapeDeg = () => { if (!tape.clientWidth) return draft.windDir ?? 0; const c = (tape.scrollLeft + tape.clientWidth / 2) / PPD; return (Math.round(c / 22.5) * 22.5) % 360; };
function setTape(deg, smooth) {
  if (!tape.clientWidth) return;
  const left = (360 + deg) * PPD - tape.clientWidth / 2;
  if (smooth && tape.scrollTo) tape.scrollTo({ left, behavior: "smooth" }); else tape.scrollLeft = left;
  readTape();
}
function readTape() {
  const deg = (draft.windDir != null && !userTape) ? draft.windDir : tapeDeg();
  $("#windFrom").textContent = dirName(deg);
  $("#windTo").textContent = "blowing toward the " + dirName(deg + 180);
  tape.setAttribute("aria-valuenow", deg); tape.setAttribute("aria-valuetext", "Wind from " + dirName(deg));
  const tag = $("#windTag"), set = draft.windDir != null;
  tag.textContent = set ? "set" : "not set"; tag.classList.toggle("set", set);
}
function takeTape() { const d = tapeDeg(); if (draft.windDir !== d) { draft.windDir = d; changed(); } readTape(); }
tape.addEventListener("scroll", () => {
  if (userTape) takeTape(); else readTape();
  clearTimeout(tapeIdle);
  tapeIdle = setTimeout(() => { // settle: hop back to the middle lap
    if (dragging) return;
    const c = (tape.scrollLeft + tape.clientWidth / 2) / PPD;
    if (c < 360 - 11.25) tape.scrollLeft += LAP; else if (c >= 720 - 11.25) tape.scrollLeft -= LAP;
  }, 180);
}, { passive: true });
["touchstart", "wheel"].forEach(ev => tape.addEventListener(ev, () => { userTape = true; }, { passive: true }));
// a mouse can't swipe, so dragging with it scrolls the strip too (handy when testing on a computer)
let dragging = false, dragX = 0, dragLeft = 0, dragMoved = false;
tape.addEventListener("pointerdown", e => {
  userTape = true; dragMoved = false;
  if (e.pointerType !== "mouse") return;
  dragging = true; dragX = e.clientX; dragLeft = tape.scrollLeft; tape.style.scrollSnapType = "none"; tape.setPointerCapture(e.pointerId);
});
tape.addEventListener("pointermove", e => { if (!dragging) return; const dx = e.clientX - dragX; if (Math.abs(dx) > 3) dragMoved = true; tape.scrollLeft = dragLeft - dx; });
const endDrag = () => { if (!dragging) return; dragging = false; tape.style.scrollSnapType = ""; setTape(tapeDeg(), true); };
tape.addEventListener("pointerup", endDrag); tape.addEventListener("pointercancel", endDrag);
tape.addEventListener("click", () => { if (!dragMoved) { userTape = true; takeTape(); } }); // a plain tap confirms the direction showing (e.g. a real north wind)
tape.addEventListener("keydown", e => {
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  e.preventDefault(); userTape = true; setTape(tapeDeg() + (e.key === "ArrowRight" ? 22.5 : -22.5), true);
});
window.addEventListener("resize", () => { if (!$("#viewHunt").hidden) { setTape(draft.windDir ?? tapeDeg()); setTemp(draft.tempF ?? TSTART); } });

/* ---------- temperature tape ----------
   Typed in by hand until weather fills in on its own. Works like the wind compass: a strip of degrees slides
   under the needle and snaps to whole degrees. It starts on 60 and reads "not set" until it's swiped or tapped.
   Unlike the compass it has ends (-20 to 110 F), with blank space past them so either end can reach the needle. */
const TMIN = -20, TMAX = 110, TSTART = 60, PPF = 14, TPAD = 400; // PPF: pixels per degree; TPAD: blank space at each end
const ttape = $("#ttape"), tstrip = $("#ttapeStrip");
(function buildTemp() {
  let h = "";
  for (let t = TMIN; t <= TMAX; t++) {
    const x = TPAD + (t - TMIN) * PPF, big = t % 10 === 0, mid = t % 5 === 0;
    h += `<i class="tk ${big ? "cd" : mid ? "mid" : ""}" style="left:${x}px"></i><span class="sn" style="left:${x}px"></span>`;
    if (mid) h += `<span class="lb${big ? " cd" : ""}${t === TSTART ? " n" : ""}" style="left:${x}px">${t}°</span>`;
  }
  tstrip.innerHTML = h; tstrip.style.width = TPAD * 2 + (TMAX - TMIN) * PPF + "px";
})();
let userTemp = false, tDragging = false, tDragX = 0, tDragLeft = 0, tMoved = false;
const tapeTemp = () => { if (!ttape.clientWidth) return draft.tempF ?? TSTART; const c = (ttape.scrollLeft + ttape.clientWidth / 2 - TPAD) / PPF + TMIN; return Math.max(TMIN, Math.min(TMAX, Math.round(c))); };
function setTemp(t, smooth) {
  if (!ttape.clientWidth) return;
  const left = TPAD + (t - TMIN) * PPF - ttape.clientWidth / 2;
  if (smooth && ttape.scrollTo) ttape.scrollTo({ left, behavior: "smooth" }); else ttape.scrollLeft = left;
  readTemp();
}
function readTemp() {
  const t = (draft.tempF != null && !userTemp) ? draft.tempF : tapeTemp();
  $("#tempRead").textContent = t + "°";
  ttape.setAttribute("aria-valuenow", t); ttape.setAttribute("aria-valuetext", t + " degrees");
  const tag = $("#tempTag"), set = draft.tempF != null;
  tag.textContent = set ? "set" : "not set"; tag.classList.toggle("set", set);
}
function takeTemp() { const t = tapeTemp(); if (draft.tempF !== t) { draft.tempF = t; changed(); } readTemp(); }
ttape.addEventListener("scroll", () => { if (userTemp) takeTemp(); else readTemp(); }, { passive: true });
["touchstart", "wheel"].forEach(ev => ttape.addEventListener(ev, () => { userTemp = true; }, { passive: true }));
ttape.addEventListener("pointerdown", e => {
  userTemp = true; tMoved = false;
  if (e.pointerType !== "mouse") return;
  tDragging = true; tDragX = e.clientX; tDragLeft = ttape.scrollLeft; ttape.style.scrollSnapType = "none"; ttape.setPointerCapture(e.pointerId);
});
ttape.addEventListener("pointermove", e => { if (!tDragging) return; const dx = e.clientX - tDragX; if (Math.abs(dx) > 3) tMoved = true; ttape.scrollLeft = tDragLeft - dx; });
const endTDrag = () => { if (!tDragging) return; tDragging = false; ttape.style.scrollSnapType = ""; setTemp(tapeTemp(), true); };
ttape.addEventListener("pointerup", endTDrag); ttape.addEventListener("pointercancel", endTDrag);
ttape.addEventListener("click", () => { if (!tMoved) { userTemp = true; takeTemp(); } }); // a plain tap keeps the number showing
ttape.addEventListener("keydown", e => {
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  e.preventDefault(); userTemp = true; setTemp(tapeTemp() + (e.key === "ArrowRight" ? 1 : -1), true);
});

/* ---------- status line, saving ---------- */
function renderStatus() {
  const y = seasonKey(Date.now()), inYear = hunts.filter(h => seasonKey(h.startedAt) === y);
  const bucks = inYear.reduce((n, h) => n + (h.counts?.buck || 0), 0);
  $("#seasonLine").textContent = `${seasonName(y)} · ${inYear.length} ${inYear.length === 1 ? "hunt" : "hunts"} · ${bucks} ${bucks === 1 ? "buck" : "bucks"} seen`;
  const pill = $("#savedPill"), d = hasData(draft);
  pill.classList.toggle("draft", d);
  $("#savedText").textContent = draft.id ? "Editing" : d ? "In progress" : MEM ? "Not saving" : "Saved on phone";
  pill.classList.toggle("draft", d || !!MEM);
  $("#editBar").hidden = !draft.id;
  $("#saveBtn").textContent = draft.id ? "Save changes" : "Save hunt";
  if (LAND && !$("#viewMap").hidden) renderMapTop();
}
function renderForm() {
  renderStands(); renderWhen(); renderCounters();
  chipRow($("#skyRow"), SKY, "sky", false, skyIcon); chipRow($("#windRow"), WIND, "wind", false); chipRow($("#precipRow"), PRECIP, "precip", false);
  chipRow($("#behRow"), BEHAVIOR, "behavior", true);
  $("#notes").value = draft.notes || "";
  userTape = false; setTape(draft.windDir ?? 0); readTape();
  userTemp = false; setTemp(draft.tempF ?? TSTART); readTemp();
  renderWx(); renderPinLine(); renderStatus();
}

const HUNT_FIELDS = ["id", "standId", "standName", "startedAt", "counts", "windDir", "tempF", "sky", "wind", "precip", "behavior", "notes", "pins", "harvests", "moon", "wx", "createdAt", "updatedAt", "v"];
$("#saveBtn").addEventListener("click", async () => {
  if (!draft.standId || !standName(draft.standId)) {
    toast(stands.length ? "Pick the stand you're in first" : "Add your stand first (or pick On foot)");
    $("#viewHunt").scrollTo({ top: 0, behavior: "smooth" }); return;
  }
  const now = Date.now(), old = draft.id ? hunts.find(h => h.id === draft.id) : null;
  const h = { ...draft, id: draft.id || newId(), standName: standName(draft.standId), startedAt: draft.startedAt || now,
    counts: { ...draft.counts }, behavior: [...draft.behavior], notes: (draft.notes || "").trim(), pins: (draft.pins || []).map(p => ({ ...p })),
    harvests: (draft.harvests || []).map(x => ({ ...x })), createdAt: old ? old.createdAt : now, updatedAt: now, v: 1 };
  h.moon = moonOf(h.startedAt);
  delete h.wx; if (old && old.wx && old.startedAt === h.startedAt) h.wx = old.wx; // weather is for the sit's hour: a new time means a fresh lookup
  const rec = {}; HUNT_FIELDS.forEach(f => { if (h[f] !== undefined) rec[f] = h[f]; });
  if (!(await put("hunts", rec))) return;
  hunts = hunts.filter(x => x.id !== rec.id); hunts.push(rec);
  const s = sawLine(rec.counts);
  toast(old ? "Changes saved" : `Hunt saved${s ? " · " + s : ""}`);
  if (old && stash) { draft = stash; stash = null; kvDel("draftStash"); } else draft = blank();
  kvSet("draft", draft);
  renderForm(); renderList(); $("#viewHunt").scrollTo({ top: 0 });
  if (LAND) showTab("map");
  refreshAuto();
});
$("#clearBtn").addEventListener("click", async () => {
  if (draft.id) return cancelEdit();
  if (hasData(draft) && !(await ask("Clear this hunt? The counts, pins and picks you've made will be erased.", "Clear", true))) return;
  draft = blank(); kvSet("draft", draft); renderForm();
});
function cancelEdit() { draft = stash || blank(); stash = null; kvDel("draftStash"); kvSet("draft", draft); renderForm(); }
$("#editCancel").addEventListener("click", cancelEdit);

/* ---------- History ---------- */
function huntLine2(h) {
  const t = huntTemp(h);
  return [t != null ? t + "°F" : "", h.windDir != null ? "Wind " + dirName(h.windDir) : "", label(WIND, h.wind), label(SKY, h.sky), h.precip && h.precip !== "dry" ? label(PRECIP, h.precip) : "",
    h.wx && h.wx.pressureIn != null ? `${h.wx.pressureIn.toFixed(2)} inHg${h.wx.trend ? " " + h.wx.trend : ""}` : "",
    (h.behavior || []).map(k => label(BEHAVIOR, k)).join(", ")].filter(Boolean).join(" · ");
}
// show the backup reminder when hunts exist and there's never been a backup, or the last one is 2+ weeks old and out of date
// With the Google Sheet on, the reminder only shows if changes haven't reached it for a week (no signal, or a broken link).
const backupDue = () => hunts.length > 0 && (syncUrl
  ? syncWaiting() > 0 && Date.now() - (syncInfo.okAt || 0) > 7 * 864e5
  : !lastBackup || (Date.now() - lastBackup > 14 * 864e5 && hunts.some(h => (h.updatedAt || 0) > lastBackup)));
function renderList() {
  const v = $("#viewList"), list = [...hunts].sort((a, b) => b.startedAt - a.startedAt);
  const top = `<div class="listtop"><b>History</b>${list.length ? `<small>${list.length} ${list.length === 1 ? "hunt" : "hunts"}</small>` : ""}<button type="button" class="linkbtn" data-a="backup">Backup</button></div>`
    + (syncUrl ? `<button type="button" class="syncline" id="syncLine" data-a="backup">${esc(syncStatus())}</button>` : "");
  const due = !backupDue() ? "" : syncUrl
    ? `<div class="backupnag"><span><b>Not reaching the Google Sheet</b>${syncInfo.okAt ? "Nothing has reached it since " + esc(fmtDay(syncInfo.okAt)) : "Nothing has reached it yet"}. Open Buck Book somewhere with signal. If that doesn't fix it, tell Devin.</span><button type="button" class="btn btn-save mini" data-a="backup">Check</button></div>`
    : `<div class="backupnag"><span><b>${lastBackup ? "Time for a fresh backup" : "Back up your hunts"}</b>They're saved only on this phone. A backup file in Files keeps them safe if the phone is lost or cleared.</span><button type="button" class="btn btn-save mini" data-a="backup">Back up now</button></div>`;
  if (!list.length) { v.innerHTML = top + `<div class="listempty">${animalBody("doe")}No hunts saved yet. Log your first sit on the Hunt tab.</div>`; return; }
  v.innerHTML = top + due + list.map(h => {
    const s = sawLine(h.counts || {}), hv = (h.harvests || []).length ? `<span class="htag">Harvest: ${esc(harvestsLine(h.harvests))}</span>` : "";
    return `<button type="button" class="hitem" data-id="${esc(h.id)}"><span class="r1"><b>${esc(standName(h.standId) || h.standName)}</b><time>${esc(fmtWhen(h.startedAt))}</time></span>
      <span class="saw${s ? "" : " none"}">${sawHeads(h.counts)}<span>${esc(s || "Nothing seen")}</span></span>${hv}${huntLine2(h) ? `<span class="l2">${esc(huntLine2(h))}</span>` : ""}</button>`;
  }).join("");
}
$("#viewList").addEventListener("click", e => {
  if (e.target.closest('[data-a="backup"]')) return openBackup();
  const b = e.target.closest(".hitem"); if (!b) return; if (LAND) showHuntOnMap(b.dataset.id); else openHunt(b.dataset.id);
});

function wxRows(h, row) {
  const w = h.wx; if (!w) return "";
  return row("Pressure", w.pressureIn != null ? `${w.pressureIn.toFixed(2)} inHg${w.trend ? ", " + w.trend : ""}` : "") + row("Humidity", w.humidity != null ? w.humidity + "%" : "")
    + row("Wind speed", w.windMph != null ? `${w.windMph} mph${w.gustMph ? `, gusts ${w.gustMph}` : ""}${w.windDir != null ? " from the " + dirName(w.windDir) : ""}` : "")
    + row("Cloud cover", w.cloud != null ? w.cloud + "%" : "") + row("Rain/snow", w.precipIn > 0 ? w.precipIn + " in that hour" : "");
}
function openHunt(id) {
  const h = hunts.find(x => x.id === id); if (!h) return;
  const row = (k, v) => v ? `<dt>${k}</dt><dd>${esc(v)}</dd>` : "";
  const t = huntTemp(h), tNote = h.tempF != null ? (h.wx && h.wx.tempF != null && h.wx.tempF !== h.tempF ? ` (set by hand; weather service said ${h.wx.tempF}°F)` : "") : " (weather service)";
  const sh = sheet(`<div class="sheet-head"><div class="grab"></div><h3>${esc(standName(h.standId) || h.standName)}</h3><div class="sub">${esc(fmtWhen(h.startedAt))} · ${esc(sitPart(h.startedAt))}</div></div>
    <div class="sheet-body"><dl class="kv">${row("Saw", sawLine(h.counts || {}) || "Nothing")}${row("Harvest", harvestsLine(h.harvests))}${row("Temperature", t != null ? t + "°F" + tNote : "")}${row("Wind from", h.windDir != null ? dirName(h.windDir) : "")}${row("Wind", label(WIND, h.wind))}
      ${row("Sky", label(SKY, h.sky))}${row("Precip", label(PRECIP, h.precip))}${wxRows(h, row)}${row("Behavior", (h.behavior || []).map(k => label(BEHAVIOR, k)).join(", "))}
      ${row("Moon", h.moon ? `${h.moon.name}, ${h.moon.lit}% lit` : "")}${row("Notes", h.notes)}</dl>
      ${h.wx ? `<p class="muted">Pressure, humidity, wind speed and cloud cover come from Open-Meteo for the hour nearest the start of the sit, for the area around the land (about 10 km).</p>` : LAND ? `<p class="muted">Weather for this hunt fills in the next time the phone has signal.</p>` : ""}</div>
    <div class="sheet-foot three"><button type="button" class="btn del" data-a="del">Delete</button><button type="button" class="btn btn-ghost" data-a="close">Close</button><button type="button" class="btn btn-save" data-a="edit">Edit</button></div>`);
  sh.addEventListener("click", async e => {
    const a = e.target.closest("[data-a]")?.dataset.a; if (!a) return;
    if (a === "close") return closeSheet();
    if (a === "del") { if (await deleteHunt(h)) closeSheet(); return; }
    if (a === "edit") { closeSheet(); editHunt(h); }
  });
}
async function deleteHunt(h) {
  if (!(await ask("Delete this hunt? This can't be undone.", "Delete", true))) return false;
  if (!(await del("hunts", h.id))) return false;
  hunts = hunts.filter(x => x.id !== h.id);
  if (syncUrl) { syncDeleted = [...new Set([...syncDeleted, h.id])]; kvSet("syncDeleted", syncDeleted); delete syncMap[h.id]; kvSet("syncMap", syncMap); }
  renderList(); renderStatus(); toast("Hunt deleted");
  if (draft.id === h.id) cancelEdit();
  syncNow();
  return true;
}
function editHunt(h) {
  if (!draft.id) { stash = hasData(draft) ? draft : null; if (stash) kvSet("draftStash", stash); }
  draft = { id: h.id, standId: h.standId, startedAt: h.startedAt, counts: { buck: 0, doe: 0, coyote: 0, turkey: 0, ...h.counts }, windDir: h.windDir ?? null, tempF: h.tempF ?? null,
    sky: h.sky || null, wind: h.wind || null, precip: h.precip || null, behavior: [...(h.behavior || [])], notes: h.notes || "", pins: (h.pins || []).map(p => ({ ...p })), harvests: (h.harvests || []).map(x => ({ ...x })) };
  kvSet("draft", draft); showTab("hunt"); renderForm(); $("#viewHunt").scrollTo({ top: 0 });
}

/* ---------- stands (typed in on the phone for now; the land-map import will add their map spots later) ---------- */
function openStandSheet(focusNew) {
  const rows = () => stands.map(s => `<div class="standed" data-id="${esc(s.id)}"><input type="text" value="${esc(s.name)}" maxlength="40" aria-label="Stand name"><button type="button" class="x" data-a="rm">Remove</button></div>`).join("");
  const sh = sheet(`<div class="sheet-head"><div class="grab"></div><h3>Your stands</h3><div class="sub">Rename by typing. Saved hunts keep their history either way.</div></div>
    <div class="sheet-body"><div id="standList" style="display:grid;gap:8px">${rows()}</div>
      <div class="standed"><input type="text" id="newStand" placeholder="New stand name" maxlength="40"><button type="button" class="chip add" data-a="add">Add</button></div>
      <p class="err" id="standErr" hidden></p></div>
    <div class="sheet-foot"><span></span><button type="button" class="btn btn-save" data-a="done">Done</button></div>`);
  if (focusNew) setTimeout(() => sh.querySelector("#newStand").focus(), 300);
  const err = m => { const p = sh.querySelector("#standErr"); p.textContent = m || ""; p.hidden = !m; };
  async function add() {
    const inp = sh.querySelector("#newStand"), name = inp.value.trim(); err("");
    if (!name) return err("Type a name first.");
    if ([...stands, ON_FOOT].some(s => s.name.toLowerCase() === name.toLowerCase())) return err("There's already a stand with that name.");
    const s = { id: newId(), name, order: stands.length ? Math.max(...stands.map(x => x.order ?? 0)) + 1 : 0, createdAt: Date.now() };
    stands.push(s); inp.value = ""; // claim the name straight away, so a quick second Add can't reuse the box's text
    if (!(await put("stands", s))) { stands = stands.filter(x => x !== s); inp.value = name; return; }
    sh.querySelector("#standList").innerHTML = rows();
    if (!draft.standId) { draft.standId = s.id; lastStand = s.id; kvSet("lastStand", s.id); }
    renderStands(); markStands(); syncNow();
  }
  sh.querySelector("#newStand").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); add(); } });
  sh.addEventListener("change", async e => {
    const row = e.target.closest(".standed[data-id]"); if (!row) return;
    const s = stands.find(x => x.id === row.dataset.id), name = e.target.value.trim(); err("");
    if (!name || [...stands, ON_FOOT].some(x => x !== s && x.name.toLowerCase() === name.toLowerCase())) { e.target.value = s.name; return err(name ? "That name is taken." : "A stand needs a name."); }
    s.name = name; await put("stands", s); renderStands(); renderList(); markStands(); syncNow();
  });
  sh.addEventListener("click", async e => {
    const a = e.target.closest("[data-a]")?.dataset.a; if (!a) return;
    if (a === "add") return add();
    if (a === "done") { const n = sh.querySelector("#newStand").value.trim(); if (n) await add(); return closeSheet(); }
    if (a === "rm") {
      const row = e.target.closest(".standed"), s = stands.find(x => x.id === row.dataset.id);
      if (!(await ask(`Remove "${s.name}"? Hunts already logged from it keep its name.`, "Remove", true))) return;
      if (!(await del("stands", s.id))) return;
      stands = stands.filter(x => x !== s); row.remove();
      if (draft.standId === s.id) { draft.standId = null; kvSet("draft", draft); renderStatus(); }
      if (lastStand === s.id) { lastStand = null; kvDel("lastStand"); }
      renderStands(); markStands(); syncNow();
    }
  });
}
$("#standManage").addEventListener("click", () => openStandSheet(false));

/* ---------- the land map (the home screen) ----------
   The land arrives as one file, made on Devin's PC and loaded once on the phone ("Load land map").
   It holds the cartoon drawing (one SVG in the frame's pixels), the stands and the numbers
   that turn a map pixel into latitude/longitude. It's stored on the phone only (kv "land") and never
   sent anywhere. Tap a stand to log a hunt there; drop pins where deer were; open an old hunt to see
   its pins again. */
const svg = $("#map");
let LAND = (await kvGet("land").catch(() => null)) || null;
let mapStyle = (await kvGet("mapStyle").catch(() => null)) === "aerial" ? "aerial" : "cartoon"; // the Cartoon | Photo switch, remembered
let VB = { w: 1320, h: 1795 }, view = { x: 0, y: 0, w: 1320, h: 1795 };
const ZMAX = 8;
let pinMode = false, pinAnimal = "buck", viewing = null; // viewing = the saved hunt shown on the map
const PIN_STYLE = { buck: { c: "#7A5230", t: "B" }, doe: { c: "#C68A55", t: "D" }, coyote: { c: "#7E7466", t: "C" }, turkey: { c: "#2F2520", t: "T" } };
const viewingHunt = () => hunts.find(h => h.id === viewing);

// The land file is ours, but nothing from a file ever gets to run: keep drawing tags and in-file links only.
function cleanSvg(s) {
  const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${s}</svg>`, "image/svg+xml");
  if (doc.querySelector("parsererror")) throw new Error("!The land map's drawing is damaged");
  doc.querySelectorAll("script,foreignObject,iframe,image,a,style,animate,set").forEach(n => n.remove());
  doc.querySelectorAll("*").forEach(n => [...n.attributes].forEach(a => {
    const nm = a.name.toLowerCase();
    if (nm.startsWith("on") || ((nm === "href" || nm === "xlink:href") && !a.value.startsWith("#"))) n.removeAttribute(a.name);
  }));
  const ser = new XMLSerializer();
  return [...doc.documentElement.childNodes].map(n => ser.serializeToString(n)).join("");
}
// map pixel -> latitude/longitude (Web Mercator, the same projection as the aerial photo). Stays on the phone.
function toLatLon(x, y) {
  const g = LAND && LAND.georef; if (!g || g.kind !== "mercator") return null;
  const R = 6378137, mx = g.x0 + x * g.k, my = g.y0 - y * g.k;
  return [+(((2 * Math.atan(Math.exp(my / R)) - Math.PI / 2) * 180 / Math.PI).toFixed(6)), +((mx / R * 180 / Math.PI).toFixed(6))];
}
function pinCountLine(pins) {
  pins = pins || []; if (!pins.length) return "no pins yet";
  const by = ANIMALS.map(a => [a, pins.filter(p => p.a === a.k).length]).filter(([, n]) => n);
  return `${pins.length} ${pins.length === 1 ? "pin" : "pins"}: ` + by.map(([a, n]) => `${n} ${n === 1 ? a.one : a.many}`).join(", ");
}

// stand and pin markers are drawn in screen pixels and counter-scaled (.psc), so they stay the same size at any zoom
const STAND_ICON = `<g transform="scale(.62) translate(0 -10)"><ellipse cx="2" cy="10" rx="20" ry="5" fill="#000" opacity=".28"/>
  <line x1="-12" y1="10" x2="-8" y2="-14" stroke="#1E2A3A" stroke-width="4.5" stroke-linecap="round"/><line x1="12" y1="10" x2="8" y2="-14" stroke="#1E2A3A" stroke-width="4.5" stroke-linecap="round"/>
  <line x1="-11" y1="4" x2="11" y2="4" stroke="#1E2A3A" stroke-width="2.5"/><line x1="-10" y1="-3" x2="10" y2="-3" stroke="#1E2A3A" stroke-width="2.5"/><line x1="-9" y1="-10" x2="9" y2="-10" stroke="#1E2A3A" stroke-width="2.5"/>
  <rect x="-17" y="-34" width="34" height="20" rx="3" fill="#F26B1D" stroke="#1E2A3A" stroke-width="3"/><rect x="-11" y="-29" width="22" height="7" rx="1.5" fill="#1E2A3A" opacity=".55"/>
  <polygon points="-21,-34 0,-47 21,-34" fill="#D9541A" stroke="#1E2A3A" stroke-width="3" stroke-linejoin="round"/></g>`;
function standsSvg() {
  const hv = viewing ? viewingHunt() : null;
  return stands.filter(s => s.x != null && s.y != null).map(s => {
    const on = hv ? hv.standId === s.id : draft.standId === s.id, dim = !!hv && !on;
    const w = Math.round(s.name.length * 7.2 + 20);
    return `<g class="mstand${on ? " on" : ""}${dim ? " dim" : ""}" data-sid="${esc(s.id)}" data-x="${+s.x}" data-y="${+s.y}" data-w="${w}" transform="translate(${+s.x} ${+s.y})"><g class="psc">
      <rect x="${-Math.max(w / 2, 24)}" y="-36" width="${Math.max(w, 48)}" height="62" fill="transparent"/>${on ? '<circle class="ring" cx="0" cy="-12" r="20"/>' : ""}${STAND_ICON}
      <g class="snm"><rect class="sname-bg" x="${-w / 2}" y="4" width="${w}" height="19" rx="9.5"/><text class="sname" y="14" text-anchor="middle" dominant-baseline="central">${esc(s.name)}</text></g></g></g>`;
  }).join("");
}
/* Stand names stay the same size on screen, so stands that sit close together would pile their names on top of
   each other when zoomed out. After every zoom or redraw, each name tries below its stand, then above, right,
   left, then further down or up, and takes the first spot that covers no other name or stand icon. Worked out in
   screen pixels; the highlighted stand picks first. */
const NAME_SPOTS = w => [[0, 0], [0, -61], [w / 2 + 16, -27.5], [-(w / 2 + 16), -27.5], [0, 21], [0, -82]];
function layoutNames() {
  const ss = screenScale(), host = $("#mStands"); if (!ss || !host) return;
  const R = svg.getBoundingClientRect(), ox = (R.width - view.w * ss) / 2, oy = (R.height - view.h * ss) / 2; // screen px, origin at the map box corner
  const els = [...host.querySelectorAll(".mstand")].map(el => ({ el, x: ox + (+el.dataset.x - view.x) * ss, y: oy + (+el.dataset.y - view.y) * ss, w: +el.dataset.w }));
  const offScreen = r => (r[2] - r[0]) * (r[3] - r[1]) - hit(r, [6, 6, R.width - 6, R.height - 6]); // part of a name the screen would cut off
  els.sort((a, b) => (b.el.classList.contains("on") - a.el.classList.contains("on")) || a.y - b.y);
  const taken = els.map(s => [s.x - 13, s.y - 34, s.x + 13, s.y + 3]); // stand icons
  for (const id of ["#mapCtl", "#scaleBar", "#styleSwitch"]) { // buttons floating over the map
    const c = $(id).getBoundingClientRect(); if (c.width) taken.push([c.left - R.left - 4, c.top - R.top - 4, c.right - R.left + 4, c.bottom - R.top + 4]);
  }
  const hit = (r, q) => Math.max(0, Math.min(r[2], q[2]) - Math.max(r[0], q[0])) * Math.max(0, Math.min(r[3], q[3]) - Math.max(r[1], q[1]));
  for (const s of els) {
    let best = null, bestHit = Infinity;
    for (const [dx, dy] of NAME_SPOTS(s.w)) {
      const r = [s.x + dx - s.w / 2 - 2, s.y + dy + 3, s.x + dx + s.w / 2 + 2, s.y + dy + 24];
      const h = taken.reduce((n, q) => n + hit(r, q), 0) + offScreen(r) * 2;
      if (h < bestHit) { best = [dx, dy, r]; bestHit = h; if (!h) break; }
    }
    taken.push(best[2]);
    s.el.querySelector(".snm").setAttribute("transform", best[0] || best[1] ? `translate(${best[0].toFixed(1)} ${best[1].toFixed(1)})` : "");
  }
}
function pinSvg(p) {
  const st = PIN_STYLE[p.a] || PIN_STYLE.buck;
  return `<g class="mpin" data-pid="${esc(p.id)}" transform="translate(${+p.x} ${+p.y})"><g class="psc"><ellipse rx="5" ry="2" fill="#000" opacity=".3"/>
    <path d="M0 0C-7 -9 -10 -13 -10 -19A10 10 0 1 1 10 -19C10 -13 7 -9 0 0Z" fill="${st.c}" stroke="#fff" stroke-width="2"/><text class="ptxt" y="-19" text-anchor="middle" dominant-baseline="central">${st.t}</text></g></g>`;
}

function renderMap() {
  const has = !!LAND;
  $("#mapEmpty").hidden = has; $("#mapCtl").hidden = !has; $("#scaleBar").hidden = !has; svg.style.visibility = has ? "" : "hidden";
  if (!has) { svg.innerHTML = ""; renderMapTop(); return; }
  VB = { w: LAND.frame.w, h: LAND.frame.h };
  let art = ""; try { art = cleanSvg(LAND.svg); } catch (e) { console.error(e); toast("The land map's drawing is damaged. Load the file again."); }
  const photo = LAND.aerial ? `<image id="mAerial" href="${LAND.aerial.data}" x="0" y="0" width="${VB.w}" height="${VB.h}" preserveAspectRatio="none"/>` : "";
  svg.innerHTML = `<rect width="${VB.w}" height="${VB.h}" fill="#3E7B4B"/>${photo}<g id="mArt">${art}</g><g id="mPins"></g><g id="mStands"></g>`;
  renderStyle();
  view = clampView(view); renderMarkers(); applyView(); renderMapTop();
}
// Cartoon | Photo: both layers are in the SVG; a class on the map shows one. Stands and pins sit on top of either.
function renderStyle() {
  const has = !!(LAND && LAND.aerial), photo = has && mapStyle === "aerial";
  svg.classList.toggle("aerial", photo);
  const sw = $("#styleSwitch"); sw.hidden = !has;
  sw.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.s === (photo ? "aerial" : "cartoon"))));
}
$("#styleSwitch").addEventListener("click", e => {
  const b = e.target.closest("button[data-s]"); if (!b || b.dataset.s === mapStyle) return;
  mapStyle = b.dataset.s; kvSet("mapStyle", mapStyle); renderStyle();
});
function renderMarkers() {
  if (!LAND || !$("#mStands")) return;
  $("#mStands").innerHTML = standsSvg();
  layoutNames();
  const pins = viewing ? ((viewingHunt() || {}).pins || []) : (draft.pins || []);
  $("#mPins").innerHTML = pins.map(pinSvg).join("");
}
function renderMapTop() {
  const top = $("#mapTop");
  if (!LAND || viewing) { top.innerHTML = ""; return; }
  if (pinMode) {
    top.innerHTML = `<div class="pinbar"><div class="pb-r1"><b>Tap where you saw them</b><button type="button" class="btn btn-save mini" data-a="done">Done</button></div>
      <div class="pb-chips">${ANIMALS.map(a => `<button type="button" class="chip pchip" data-k="${a.k}" aria-pressed="${pinAnimal === a.k}"><i style="border-color:${PIN_STYLE[a.k].c}"><img src="animals/${a.k}-head.png" alt=""></i>${a.t}</button>`).join("")}</div>
      <small>${esc(pinCountLine(draft.pins))} · tap a pin again to remove it</small></div>`;
    return;
  }
  if (hasData(draft) || draft.id) {
    const bits = [standName(draft.standId), sawLine(draft.counts)].filter(Boolean).join(" · ");
    top.innerHTML = `<button type="button" class="inprog" data-a="continue"><span><b>${draft.id ? "Editing a saved hunt" : "Hunt in progress"}</b>${esc(bits)}</span><em>Continue</em></button>`;
    return;
  }
  top.innerHTML = `<div class="maphint">Tap your stand to start a hunt</div>`;
}
$("#mapTop").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.a === "done") return exitPinMode();
  if (b.dataset.a === "continue") return showTab("hunt");
  if (b.dataset.k) { pinAnimal = b.dataset.k; renderMapTop(); }
});

async function openStand(sid) {
  const name = standName(sid);
  if (draft.standId && draft.standId !== sid && hasData(draft) && !draft.id &&
      !(await ask(`Your hunt at ${standName(draft.standId) || "another stand"} isn't saved yet. Move it to ${name}?\n\nCancel to go back and save it first.`, "Move it"))) { showTab("hunt"); return; }
  draft.standId = sid; lastStand = sid; kvSet("lastStand", sid); changed();
  renderStands(); showTab("hunt"); $("#viewHunt").scrollTo({ top: 0 });
}
function enterPinMode() { if (!LAND) return; pinMode = true; closeHuntCard(true); showTab("map"); }
function exitPinMode() { pinMode = false; showTab("hunt"); }

/* an old hunt, shown on the map with its pins */
function showHuntOnMap(id) {
  const h = hunts.find(x => x.id === id); if (!h) return;
  pinMode = false; viewing = id; showTab("map");
  const s = sawLine(h.counts || {}), l2 = huntLine2(h), card = $("#mapCard");
  card.innerHTML = `<button type="button" class="x" data-a="close" aria-label="Close">&times;</button>
    <b class="mc-t">${esc(standName(h.standId) || h.standName)}</b><span class="mc-when">${esc(fmtWhen(h.startedAt))} · ${esc(sitPart(h.startedAt))}</span>
    <span class="mc-saw${s ? "" : " none"}">${sawHeads(h.counts)}<span>${esc(s || "Nothing seen")}</span></span>${(h.harvests || []).length ? `<span class="htag">Harvest: ${esc(harvestsLine(h.harvests))}</span>` : ""}${l2 ? `<span class="mc-l2">${esc(l2)}</span>` : ""}
    ${h.notes ? `<span class="mc-notes">${esc(h.notes)}</span>` : ""}<span class="mc-pins">${esc((h.pins || []).length ? pinCountLine(h.pins) : "No pins dropped on this hunt")}</span>
    <div class="mc-btns"><button type="button" class="btn del mini" data-a="del">Delete</button><button type="button" class="btn btn-save mini" data-a="edit">Edit</button></div>`;
  card.hidden = false;
  renderMarkers(); renderMapTop(); focusOn(h);
}
function closeHuntCard(quiet) { viewing = null; $("#mapCard").hidden = true; if (!quiet) { renderMarkers(); renderMapTop(); } }
$("#mapCard").addEventListener("click", async e => {
  const a = e.target.closest("[data-a]")?.dataset.a, h = viewingHunt(); if (!a) return;
  if (a === "close" || !h) return closeHuntCard();
  if (a === "del") { if (await deleteHunt(h)) closeHuntCard(); return; }
  if (a === "edit") { closeHuntCard(true); editHunt(h); }
});
// zoom so the hunt's stand and pins all fit, a little above the card at the bottom
function focusOn(h) {
  const st = stands.find(s => s.id === h.standId && s.x != null);
  const pts = [...(h.pins || []).map(p => [p.x, p.y]), ...(st ? [[st.x, st.y]] : [])];
  if (!pts.length) { fitView(); return; }
  // the screen box the points must land in: below the top edge, left of the zoom buttons, above the card
  const r = svg.getBoundingClientRect(), card = $("#mapCard"), cr = card.hidden ? null : card.getBoundingClientRect();
  const top = r.top + 16, bot = (cr ? cr.top : r.bottom) - 12, left = r.left + 12, right = r.right - 64;
  const mark = 46; // pins and stands are a fixed size on screen, so keep that much room around each point
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const bw = Math.max(Math.max(...xs) - Math.min(...xs), 1), bh = Math.max(Math.max(...ys) - Math.min(...ys), 1);
  const s = Math.min((right - left - mark * 2) / bw, (bot - top - mark * 2) / bh); // screen px per map px
  const w = Math.max(Math.min(r.width, r.height * VB.w / VB.h) / s, VB.w / 3); // never closer than 3x, even for one point
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  view = viewAnchored(cx, cy, (left + right) / 2, (top + bot) / 2, w); applyView();
}

/* ---------- zoom & pan (same approach as Bite Book) ----------
   Zooming just shows a smaller window of the drawing (the SVG viewBox). Stand and pin markers are
   counter-scaled with CSS variables so they stay readable. */
const zoomLevel = () => VB.w / view.w;
function clampView(v) { const w = Math.min(VB.w, Math.max(VB.w / ZMAX, v.w)), h = w * VB.h / VB.w; return { x: Math.min(VB.w - w, Math.max(0, v.x)), y: Math.min(VB.h - h, Math.max(0, v.y)), w, h }; }
function svgPointXY(cx, cy) { const pt = svg.createSVGPoint(); pt.x = cx; pt.y = cy; return pt.matrixTransform(svg.getScreenCTM().inverse()); }
function screenScale() { const r = svg.getBoundingClientRect(); return Math.min(r.width / view.w, r.height / view.h); }
function viewAnchored(ax, ay, mx, my, w) {
  const r = svg.getBoundingClientRect(); w = Math.min(VB.w, Math.max(VB.w / ZMAX, w));
  const h = w * VB.h / VB.w, s = Math.min(r.width / w, r.height / h), ox = (r.width - w * s) / 2, oy = (r.height - h * s) / 2;
  return clampView({ x: ax - (mx - r.left - ox) / s, y: ay - (my - r.top - oy) / s, w, h });
}
function applyView() {
  if (!LAND) return;
  svg.setAttribute("viewBox", `${view.x.toFixed(2)} ${view.y.toFixed(2)} ${view.w.toFixed(2)} ${view.h.toFixed(2)}`);
  const ss = screenScale(); if (!ss) return; // map tab hidden: sizes get set when it shows
  svg.style.setProperty("--ps", (1 / ss).toFixed(4));
  const z = zoomLevel(); $("#zIn").disabled = z >= ZMAX - 0.01; $("#zOut").disabled = z <= 1.01; $("#zFit").disabled = z <= 1.01;
  // scale bar in yards: a round distance that draws at most 90 px long
  const ydPerPx = LAND.frame.metersPerPx / ss / 0.9144;
  const pick = [10, 25, 50, 100, 200, 300].filter(y => y / ydPerPx <= 90).pop() || 10;
  $("#scaleLine").style.width = (pick / ydPerPx).toFixed(1) + "px"; $("#scaleTxt").textContent = pick + " yd";
  layoutNames();
}
function zoomBy(f, mx, my) {
  const r = svg.getBoundingClientRect();
  if (mx === undefined) { mx = r.left + r.width / 2; my = r.top + r.height / 2; }
  const a = svgPointXY(mx, my); view = viewAnchored(a.x, a.y, mx, my, view.w / f); applyView();
}
function fitView() { view = { x: 0, y: 0, w: VB.w, h: VB.h }; applyView(); }
$("#zIn").addEventListener("click", () => zoomBy(2));
$("#zOut").addEventListener("click", () => zoomBy(.5));
$("#zFit").addEventListener("click", fitView);
window.addEventListener("resize", applyView);

/* One finger drags the map, two fingers pinch-zoom, and a short touch that doesn't move is a tap. */
const ptrs = new Map(); let gesture = null;
function tapAt(cx, cy, target) {
  const p = svgPointXY(cx, cy);
  const pinEl = target && target.closest ? target.closest(".mpin") : null, standEl = target && target.closest ? target.closest(".mstand") : null;
  if (pinMode) {
    if (pinEl) { draft.pins = draft.pins.filter(x => x.id !== pinEl.dataset.pid); changed(); renderMarkers(); renderMapTop(); return; }
    if (p.x < 0 || p.y < 0 || p.x > VB.w || p.y > VB.h) return;
    const pin = { id: newId(), a: pinAnimal, x: Math.round(p.x), y: Math.round(p.y) };
    const ll = toLatLon(pin.x, pin.y); if (ll) pin.ll = ll;
    draft.pins.push(pin);
    const n = draft.pins.filter(x => x.a === pinAnimal).length;
    if ((draft.counts[pinAnimal] || 0) < n) draft.counts[pinAnimal] = n; // a pinned deer is a deer you saw
    if (navigator.vibrate) navigator.vibrate(8);
    changed(); renderMarkers(); renderMapTop(); return;
  }
  if (standEl) return openStand(standEl.dataset.sid);
  if (viewing) return closeHuntCard();
}
svg.addEventListener("pointerdown", e => {
  try { svg.setPointerCapture(e.pointerId); } catch (_) {}
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ptrs.size === 1) gesture = { type: "one", sx: e.clientX, sy: e.clientY, lx: e.clientX, ly: e.clientY, moved: false, target: e.target };
  else if (ptrs.size === 2) { const [a, b] = [...ptrs.values()], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, an = svgPointXY(mx, my); gesture = { type: "pinch", d: Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1), w: view.w, ax: an.x, ay: an.y }; }
});
svg.addEventListener("pointermove", e => {
  if (!ptrs.has(e.pointerId) || !gesture) return;
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (gesture.type === "pinch") { if (ptrs.size < 2) return; const [a, b] = [...ptrs.values()], d = Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1); view = viewAnchored(gesture.ax, gesture.ay, (a.x + b.x) / 2, (a.y + b.y) / 2, gesture.w * gesture.d / d); applyView(); return; }
  if (!gesture.moved) { if (Math.hypot(e.clientX - gesture.sx, e.clientY - gesture.sy) <= 6) return; gesture.moved = true; }
  const dx = e.clientX - gesture.lx, dy = e.clientY - gesture.ly; gesture.lx = e.clientX; gesture.ly = e.clientY;
  const s = screenScale() || 1; view = clampView({ x: view.x - dx / s, y: view.y - dy / s, w: view.w, h: view.h }); applyView();
});
function endPtr(e) {
  if (!ptrs.has(e.pointerId)) return; ptrs.delete(e.pointerId);
  const g = gesture;
  if (ptrs.size === 0) { gesture = null; if (g && g.type === "one" && !g.moved && e.type === "pointerup") tapAt(e.clientX, e.clientY, g.target); }
  else if (g && g.type === "pinch") { const [p] = [...ptrs.values()]; gesture = { type: "one", sx: p.x, sy: p.y, lx: p.x, ly: p.y, moved: true, target: null }; } // lifting one finger of a pinch keeps dragging, never taps
}
svg.addEventListener("pointerup", endPtr); svg.addEventListener("pointercancel", endPtr);
svg.addEventListener("wheel", e => { if (!e.ctrlKey) return; e.preventDefault(); zoomBy(Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY); }, { passive: false });

/* pins section on the Hunt screen */
function renderPinLine() {
  $("#pinLine").textContent = pinCountLine(draft.pins);
  $("#pinBtn").disabled = !LAND;
  $("#pinBtnText").textContent = !LAND ? "Load the land map to drop pins" : (draft.pins || []).length ? "Add or remove pins on the map" : "Drop pins on the map";
}
$("#pinBtn").addEventListener("click", enterPinMode);

/* loading the land file */
$("#landLoad").addEventListener("click", () => $("#landFile").click());
$("#landRestore").addEventListener("click", () => $("#backupFile").click()); // a new or reset phone: one backup file brings back the map and every hunt
$("#landFile").addEventListener("change", async e => {
  const f = e.target.files && e.target.files[0]; e.target.value = ""; if (!f) return;
  try { await importLand(JSON.parse(await f.text())); }
  catch (err) { console.error(err); toast(String(err.message || "").startsWith("!") ? err.message.slice(1) : "That file isn't a Buck Book land map"); }
});
// The aerial photo must be a plain JPEG/PNG/WebP picture packed into the file. Anything else (an SVG "image", a web
// address that would make the phone fetch from somewhere) is dropped, and the map just has no Photo option.
function cleanAerial(a) {
  if (!a || typeof a.data !== "string" || a.data.length > 8e6) return null;
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(a.data)) return null;
  return { data: a.data, src: String(a.src || "").slice(0, 60) };
}
async function importLand(o) {
  if (!o || o.format !== "buck-book-land") throw new Error("!That file isn't a Buck Book land map");
  if (o.v !== 1) throw new Error("!This land map needs a newer Buck Book. Open the app twice to update it, then try again.");
  if (!o.frame || !(o.frame.w > 0) || !(o.frame.h > 0) || typeof o.svg !== "string" || !Array.isArray(o.stands)) throw new Error("!The land map file is damaged");
  cleanSvg(o.svg); // stops here if the drawing won't read
  const now = Date.now(), keys = new Set();
  for (const ls of o.stands) {
    const key = String(ls.key), name = String(ls.name || "").trim().slice(0, 40) || "Stand " + key;
    if (!(isFinite(ls.x) && isFinite(ls.y))) continue;
    keys.add(key);
    // match a stand already on the phone: same land key first, then a typed-in stand with the same name (keeps its hunts linked)
    let s = stands.find(x => x.landKey === key) || stands.find(x => !x.landKey && x.name.toLowerCase() === name.toLowerCase());
    if (!s) { s = { id: newId(), order: stands.length ? Math.max(...stands.map(x => x.order ?? 0)) + 1 : 0, createdAt: now }; stands.push(s); }
    Object.assign(s, { name, landKey: key, x: +ls.x, y: +ls.y });
    if (!(await put("stands", s))) return;
  }
  for (const s of stands) if (s.landKey && !keys.has(s.landKey)) { delete s.landKey; delete s.x; delete s.y; await put("stands", s); } // stands gone from the new map stay in the list, off the map
  LAND = { format: o.format, v: o.v, name: String(o.name || "Land").slice(0, 40), builtAt: String(o.builtAt || ""), frame: { w: +o.frame.w, h: +o.frame.h, metersPerPx: +o.frame.metersPerPx || 0.3 },
    georef: o.georef && o.georef.kind === "mercator" ? { kind: "mercator", x0: +o.georef.x0, y0: +o.georef.y0, k: +o.georef.k } : null,
    svg: o.svg, aerial: cleanAerial(o.aerial), loadedAt: now };
  await kvSet("land", LAND);
  view = { x: 0, y: 0, w: LAND.frame.w, h: LAND.frame.h };
  // the land file can carry the Google Sheet link (land\08 on Devin's PC): loading it switches the Sheet on
  const link = o.sync && typeof o.sync.url === "string" && SYNC_RE.test(o.sync.url) ? o.sync.url : null;
  if (link) await connectSync(link, true); else markStands();
  renderMap(); showTab("map"); renderStands(); renderPinLine(); renderWx(); renderList();
  toast(`Land map loaded · ${keys.size} ${keys.size === 1 ? "stand" : "stands"}${link ? " · Google Sheet on" : ""}`);
  refreshAuto();
}
$("#mapMenu").addEventListener("click", () => {
  const n = stands.filter(s => s.x != null).length;
  const sh = sheet(`<div class="sheet-head"><div class="grab"></div><h3>Land map</h3><div class="sub">${esc(LAND.name)} · ${n} ${n === 1 ? "stand" : "stands"} on the map${LAND.builtAt ? " · made " + esc(LAND.builtAt) : ""}</div></div>
    <div class="sheet-body"><div class="lookrow"><span>Look</span><div class="chips nopad" role="group" aria-label="Look">${[["natural", "Modern"], ["cartoon", "Cartoon"]].map(([k, t]) => `<button type="button" class="chip" data-look="${k}" aria-pressed="${THEME === k}">${t}</button>`).join("")}</div></div>${LAND.aerial ? `<p class="muted">Photo view: ${esc(LAND.aerial.src || "aerial photo")} imagery, packed into the map file.</p>` : ""}<p class="muted">The map is stored on this phone only. A rough spot (rounded to about 10 km) is sent to look up each hunt's weather${syncUrl ? ", and your hunts are copied to Devin's Google Sheet" : ""}. When you're sent an updated map (new or moved stands), load it here. Your saved hunts aren't touched.</p><p class="muted">App version ${esc(document.documentElement.dataset.version || "test copy")}</p></div>
    <div class="sheet-foot"><button type="button" class="btn btn-ghost" data-a="close">Close</button><button type="button" class="btn btn-save" data-a="replace">Load a new land map</button></div>`);
  sh.addEventListener("click", e => { const lk = e.target.closest("[data-look]")?.dataset.look; if (lk && lk !== THEME) return setTheme(lk);
    const a = e.target.closest("[data-a]")?.dataset.a; if (a === "close") closeSheet(); if (a === "replace") { closeSheet(); $("#landFile").click(); } });
});

/* ---------- automatic weather (Open-Meteo) ----------
   After a hunt is saved, and whenever the phone gets signal, each hunt without weather gets the hour nearest
   the start of the sit: temperature, pressure (and whether it was rising or falling over the 3 hours before),
   humidity, wind speed and gusts, cloud cover and rain/snow. Open-Meteo is free and needs no account.
   What's sent: the middle of the land map rounded to 0.1 degree (about 10 km) and the date. Nothing else.
   Hunts from the last ~80 days use the forecast service (which keeps about 3 months of past hours);
   older ones use the archive service. Tested against both on 2026-12-02. */
const WX_VARS = "temperature_2m,relative_humidity_2m,pressure_msl,wind_speed_10m,wind_gusts_10m,wind_direction_10m,cloud_cover,precipitation";
function wxSpot() {
  if (!LAND) return null;
  const ll = toLatLon(LAND.frame.w / 2, LAND.frame.h / 2); if (!ll) return null;
  return [Math.round(ll[0] * 10) / 10, Math.round(ll[1] * 10) / 10];
}
const utcDay = ms => new Date(ms).toISOString().slice(0, 10);
async function fetchWx(h) {
  const spot = wxSpot(), t = h.startedAt; if (!spot || !(t > 0)) return null;
  const recent = Date.now() - t < 80 * 864e5;
  const host = recent ? "https://api.open-meteo.com/v1/forecast" : "https://archive-api.open-meteo.com/v1/archive";
  const url = `${host}?latitude=${spot[0]}&longitude=${spot[1]}&hourly=${WX_VARS}&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch`
    + `&timeformat=unixtime&timezone=UTC&start_date=${utcDay(t - 4 * 3600e3)}&end_date=${utcDay(t)}`; // from 4 hours before, for the pressure trend
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) { const e = new Error("weather " + r.status); e.soft = r.status === 400; throw e; } // 400: a date the service can't answer
  const H = (await r.json()).hourly; if (!H || !Array.isArray(H.time) || !H.time.length) return null;
  let i = 0; H.time.forEach((s, j) => { if (Math.abs(s * 1000 - t) < Math.abs(H.time[i] * 1000 - t)) i = j; });
  if (Math.abs(H.time[i] * 1000 - t) > 90 * 60e3) return null;
  const v = k => Array.isArray(H[k]) && typeof H[k][i] === "number" ? H[k][i] : null;
  if (v("temperature_2m") == null) return null; // the archive runs a few days behind
  const p = v("pressure_msl"), p3 = i >= 3 && Array.isArray(H.pressure_msl) && typeof H.pressure_msl[i - 3] === "number" ? H.pressure_msl[i - 3] : null;
  const wx = { tempF: Math.round(v("temperature_2m")), humidity: v("relative_humidity_2m") != null ? Math.round(v("relative_humidity_2m")) : null,
    pressureIn: p != null ? Math.round(p * 0.02953 * 100) / 100 : null, // hectopascals to inches of mercury, the unit hunters use
    trend: p != null && p3 != null ? (p - p3 >= 1 ? "rising" : p3 - p >= 1 ? "falling" : "steady") : null, // 1 hPa (0.03 inHg) over 3 hours
    windMph: v("wind_speed_10m") != null ? Math.round(v("wind_speed_10m")) : null, gustMph: v("wind_gusts_10m") != null ? Math.round(v("wind_gusts_10m")) : null,
    windDir: v("wind_direction_10m"), cloud: v("cloud_cover") != null ? Math.round(v("cloud_cover")) : null,
    precipIn: v("precipitation") != null ? Math.round(v("precipitation") * 100) / 100 : null,
    hour: H.time[i] * 1000, src: recent ? "forecast" : "archive", fetchedAt: Date.now() };
  return wx;
}
let wxBusy = false; const wxSkip = new Set(); // hunts the service had no answer for, left alone until the app is next opened
async function fillWeather() {
  if (wxBusy || !wxSpot() || navigator.onLine === false) return;
  const todo = hunts.filter(h => !h.wx && !wxSkip.has(h.id + ":" + h.startedAt) && h.startedAt <= Date.now() + 1800e3).sort((a, b) => b.startedAt - a.startedAt).slice(0, 25);
  if (!todo.length) return;
  wxBusy = true; let n = 0;
  try {
    for (const h of todo) {
      let wx;
      try { wx = await fetchWx(h); }
      catch (e) { if (e.soft) { wxSkip.add(h.id + ":" + h.startedAt); continue; } console.warn("weather lookup stopped:", e); break; } // no signal (or blocked): try again later
      if (!wx) { wxSkip.add(h.id + ":" + h.startedAt); continue; }
      const cur = hunts.find(x => x.id === h.id); if (!cur || cur.startedAt !== h.startedAt) continue; // edited meanwhile
      const rec = { ...cur, wx };
      if (!(await put("hunts", rec))) break;
      hunts = hunts.map(x => x.id === rec.id ? rec : x); n++;
    }
  } finally { wxBusy = false; }
  if (!n) return;
  renderList(); if (!$("#viewSeason").hidden) renderSeason();
  if (viewing && hunts.find(h => h.id === viewing && h.wx)) showHuntOnMap(viewing);
  if (draft.id) renderWx();
  syncNow(); // the rows on the Sheet get their weather too
}

/* ---------- backup, restore and spreadsheet export ----------
   Hunts live only on the phone, and an iPhone can clear a website's storage. A backup is one file holding every
   hunt, the stands and the land map; saved to Files (or sent anywhere), it brings everything back on any phone.
   Restoring adds and updates, never deletes: where the same hunt is in both, the more recently edited one wins.
   The spreadsheet (CSV) is for reading in Numbers or Excel; it can't be restored from. */
async function shareFile(file, title) {
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return true; } catch (e) { if (e.name === "AbortError") return false; console.warn(e); }
  }
  try { const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); return true; }
  catch (e) { console.error(e); toast("This browser won't save files"); return false; }
}
function openBackup() {
  const gs = syncUrl
    ? `<div class="gsheet on"><b>Google Sheet: on</b><span>Every hunt is copied to the Google Sheet on its own whenever the phone has signal. Nothing to do.</span><span class="gsstat" id="sheetStatus">${esc(syncStatus())}</span>
        <div class="gsbtns"><button type="button" class="btn btn-save mini" data-a="sync">Sync now</button><button type="button" class="btn btn-ghost mini" data-a="sheetrestore">Restore from the Sheet</button></div>
        <button type="button" class="gslink" data-a="disconnect">Disconnect</button></div>`
    : `<div class="gsheet"><b>Google Sheet: off</b><span>Loading a land map file that carries the Google Sheet link turns this on. Or paste the link here:</span>
        <div class="gsbtns"><input type="url" id="sheetUrl" placeholder="https://script.google.com/…/exec" autocomplete="off" autocapitalize="off" spellcheck="false"><button type="button" class="btn btn-save mini" data-a="connect">Connect</button></div>
        <p class="err" id="sheetErr" hidden></p></div>`;
  const sh = sheet(`<div class="sheet-head"><div class="grab"></div><h3>Backup</h3><div class="sub">${hunts.length} ${hunts.length === 1 ? "hunt" : "hunts"} on this phone · last backup file: ${lastBackup ? esc(fmtDay(lastBackup)) : "never"}</div></div>
    <div class="sheet-body">${gs}
      <button type="button" class="bkopt" data-a="json"><b>Save a backup file</b><span>Every hunt, the stands, the land map and the hit list (names, notes and sightings, not the pictures) in one file. Pick <b>Save to Files</b>, or send it to yourself. It shows where the stands are, so keep it private.</span></button>
      <button type="button" class="bkopt" data-a="csv"><b>Spreadsheet (CSV)</b><span>One row per hunt, to open in Numbers or Excel. For reading only: it can't be restored from.</span></button>
      <button type="button" class="bkopt" data-a="restore"><b>Restore from a backup</b><span>Brings back hunts from a backup file. Nothing on this phone is deleted.</span></button>
    </div>
    <div class="sheet-foot"><span></span><button type="button" class="btn btn-ghost" data-a="close">Close</button></div>`);
  sh.addEventListener("click", async e => {
    const a = e.target.closest("[data-a]")?.dataset.a; if (!a) return;
    if (a === "close") return closeSheet();
    if (a === "json") return backupJSON();
    if (a === "csv") return exportCSV();
    if (a === "restore") { closeSheet(); $("#backupFile").click(); }
    if (a === "sync") return syncNow(true);
    if (a === "sheetrestore") { closeSheet(); return restoreFromSheet(); }
    if (a === "disconnect") {
      if (!(await ask("Stop copying hunts to the Google Sheet? Nothing is deleted from the phone or the Sheet.", "Disconnect", true))) return;
      syncUrl = null; kvDel("syncUrl"); closeSheet(); renderList(); toast("Google Sheet disconnected"); return;
    }
    if (a === "connect") {
      const url = sh.querySelector("#sheetUrl").value.trim(), err = sh.querySelector("#sheetErr");
      if (!SYNC_RE.test(url)) { err.textContent = "That isn't a Google Sheet link from the setup steps. It starts with https://script.google.com and ends with /exec."; err.hidden = false; return; }
      closeSheet(); connectSync(url, false);
    }
  });
}
// built straight from what's already in memory: an iPhone only opens the share sheet if nothing is awaited first
async function backupJSON() {
  if (!hunts.length && !LAND && !targets.length) return toast("Nothing to back up yet");
  // "targets" (the hit list, without its pictures) was added 2026-12-03; older apps simply ignore it, so v stays 1
  const o = { format: "buck-book-backup", v: 1, exportedAt: new Date().toISOString(), app: document.documentElement.dataset.version || "", hunts, stands, targets: targetsOut(), land: LAND, settings: { mapStyle } };
  const file = new File([JSON.stringify(o)], `buck-book-backup-${localDay(Date.now())}.json`, { type: "application/json" });
  if (!(await shareFile(file, "Buck Book backup"))) return;
  lastBackup = Date.now(); kvSet("lastBackup", lastBackup); closeSheet(); renderList(); toast("Backup made");
}
function csvCell(v) { v = v == null ? "" : String(v); return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }
// The spreadsheet columns, shared by the CSV file and the Google Sheet so the two always match.
// Changing them makes the Sheet start a fresh Hunts tab (it keeps the old one) and take every hunt again.
const CSV_HEAD = ["Date", "Start", "Sit", "Stand", "Bucks", "Does", "Coyotes", "Turkeys", "Harvest", "Temp F", "Temp source", "Wind from", "Wind", "Sky", "Precip", "Pressure inHg", "Pressure trend", "Humidity %", "Wind mph", "Gusts mph", "Cloud %", "Deer behavior", "Moon", "Pins", "Notes"];
function huntRow(h) {
  const c = h.counts || {}, w = h.wx || {}, t = huntTemp(h);
  return [localDay(h.startedAt), fmtTime(h.startedAt), sitPart(h.startedAt).replace(" sit", ""), standName(h.standId) || h.standName || "", c.buck || 0, c.doe || 0, c.coyote || 0, c.turkey || 0, harvestsLine(h.harvests),
    t ?? "", h.tempF != null ? "by hand" : t != null ? "weather service" : "", h.windDir != null ? dirName(h.windDir) : "", label(WIND, h.wind), label(SKY, h.sky), label(PRECIP, h.precip),
    w.pressureIn ?? "", w.trend || "", w.humidity ?? "", w.windMph ?? "", w.gustMph ?? "", w.cloud ?? "", (h.behavior || []).map(k => label(BEHAVIOR, k)).join(", "),
    h.moon ? `${h.moon.name} (${h.moon.lit}%)` : "", (h.pins || []).length, h.notes || ""];
}
async function exportCSV() {
  if (!hunts.length) return toast("No hunts to export yet");
  const out = [CSV_HEAD, ...[...hunts].sort((a, b) => a.startedAt - b.startedAt).map(huntRow)];
  const csv = "﻿" + out.map(r => r.map(csvCell).join(",")).join("\r\n"); // the mark at the start tells Excel it's UTF-8
  await shareFile(new File([csv], `buck-book-hunts-${localDay(Date.now())}.csv`, { type: "text/csv" }), "Buck Book hunts");
}

// A backup file is checked field by field before anything from it is kept: unknown fields are dropped and text is
// only ever shown escaped, so a damaged or tampered file can't break the app.
const num = (v, lo, hi) => typeof v === "number" && isFinite(v) && v >= lo && v <= hi ? v : null;
const str = (v, max) => typeof v === "string" ? v.slice(0, max) : "";
const pick = (list, k) => list.some(o => o.k === k) ? k : null;
function cleanHunt(h) {
  if (!h || typeof h.id !== "string" || !h.id || num(h.startedAt, 0, 1e14) == null) return null;
  const counts = {}; ANIMALS.forEach(a => counts[a.k] = Math.round(num(h.counts && h.counts[a.k], 0, 999) || 0));
  const pins = (Array.isArray(h.pins) ? h.pins : []).filter(p => p && num(p.x, -1e5, 1e5) != null && num(p.y, -1e5, 1e5) != null).slice(0, 500)
    .map(p => { const o = { id: str(p.id, 60) || newId(), a: pick(ANIMALS, p.a) || "buck", x: p.x, y: p.y }; if (Array.isArray(p.ll) && num(p.ll[0], -90, 90) != null && num(p.ll[1], -180, 180) != null) o.ll = [p.ll[0], p.ll[1]]; return o; });
  const harvests = (Array.isArray(h.harvests) ? h.harvests : []).filter(x => x && pick(ANIMALS, x.a)).slice(0, 50).map(x => {
    const o = { id: str(x.id, 60) || newId(), a: x.a, at: num(x.at, 0, 1e14) || h.startedAt };
    if (x.a === "buck" && num(x.points, 1, 40)) o.points = Math.round(x.points);
    if (num(x.weight, 0.5, 500)) o.weight = x.weight;
    if (str(x.note, 200)) o.note = str(x.note, 200);
    return o;
  });
  const rec = { id: h.id.slice(0, 60), standId: str(h.standId, 60) || null, standName: str(h.standName, 40), startedAt: h.startedAt, counts,
    windDir: num(h.windDir, 0, 359.9), tempF: num(h.tempF, -60, 130), sky: pick(SKY, h.sky), wind: pick(WIND, h.wind), precip: pick(PRECIP, h.precip),
    behavior: (Array.isArray(h.behavior) ? h.behavior : []).filter(k => pick(BEHAVIOR, k)), notes: str(h.notes, 4000), pins, harvests, moon: moonOf(h.startedAt),
    createdAt: num(h.createdAt, 0, 1e14) || h.startedAt, updatedAt: num(h.updatedAt, 0, 1e14) || h.startedAt, v: 1 };
  const w = h.wx;
  if (w && typeof w === "object" && num(w.tempF, -80, 140) != null) rec.wx = { tempF: w.tempF, humidity: num(w.humidity, 0, 100), pressureIn: num(w.pressureIn, 25, 33), trend: TREND[w.trend] || null,
    windMph: num(w.windMph, 0, 200), gustMph: num(w.gustMph, 0, 250), windDir: num(w.windDir, 0, 360), cloud: num(w.cloud, 0, 100), precipIn: num(w.precipIn, 0, 20),
    hour: num(w.hour, 0, 1e14), src: w.src === "archive" ? "archive" : "forecast", fetchedAt: num(w.fetchedAt, 0, 1e14) };
  return rec;
}
function cleanStand(s) {
  if (!s || typeof s.id !== "string" || !s.id || !str(s.name, 40).trim()) return null;
  const o = { id: s.id.slice(0, 60), name: str(s.name, 40).trim(), order: num(s.order, -1e6, 1e6) ?? 0, createdAt: num(s.createdAt, 0, 1e14) || Date.now() };
  if (typeof s.landKey === "string" && num(s.x, -1e5, 1e5) != null && num(s.y, -1e5, 1e5) != null) Object.assign(o, { landKey: s.landKey.slice(0, 40), x: s.x, y: s.y });
  return o;
}
function cleanLand(l) {
  if (!l || l.format !== "buck-book-land" || !l.frame || !(l.frame.w > 0) || !(l.frame.h > 0) || typeof l.svg !== "string") return null;
  try { cleanSvg(l.svg); } catch (_) { return null; }
  const g = l.georef;
  return { format: l.format, v: 1, name: str(l.name, 40) || "Land", builtAt: str(l.builtAt, 40), frame: { w: +l.frame.w, h: +l.frame.h, metersPerPx: num(l.frame.metersPerPx, 0.001, 100) || 0.3 },
    georef: g && g.kind === "mercator" && [g.x0, g.y0, g.k].every(x => typeof x === "number" && isFinite(x)) ? { kind: "mercator", x0: g.x0, y0: g.y0, k: g.k } : null,
    svg: l.svg, aerial: cleanAerial(l.aerial), loadedAt: Date.now() };
}
$("#backupFile").addEventListener("change", async e => {
  const f = e.target.files && e.target.files[0]; e.target.value = ""; if (!f) return;
  try { await restoreBackup(JSON.parse(await f.text())); }
  catch (err) { console.error(err); toast(String(err.message || "").startsWith("!") ? err.message.slice(1) : "That file isn't a Buck Book backup"); }
});
async function restoreBackup(o, from) {
  if (o && o.format === "buck-book-land") throw new Error("!That's a land map file. Load it from the map's ⋯ button.");
  if (!o || o.format !== "buck-book-backup") throw new Error("!That file isn't a Buck Book backup");
  if (o.v !== 1) throw new Error("!This backup needs a newer Buck Book. Open the app twice to update it, then try again.");
  if (!Array.isArray(o.hunts) || !Array.isArray(o.stands)) throw new Error("!The backup file is damaged");
  const inH = o.hunts.map(cleanHunt).filter(Boolean), inS = o.stands.map(cleanStand).filter(Boolean), land = !LAND && o.land ? cleanLand(o.land) : null;
  const inT = (Array.isArray(o.targets) ? o.targets : []).map(cleanTarget).filter(Boolean);
  const when = num(Date.parse(o.exportedAt), 0, 1e14);
  if (!(await ask(`${from ? "Restore from " + from : "Restore this backup" + (when ? " from " + fmtDay(when) : "")}? It holds ${inH.length} ${inH.length === 1 ? "hunt" : "hunts"} and ${inS.length} ${inS.length === 1 ? "stand" : "stands"}${inT.length ? `, ${plural(inT.length, "hit-list buck", "hit-list bucks")} (names, notes and sightings; add their pictures again from Photos)` : ""}${land ? ", plus the land map" : ""}.\n\nNothing on this phone is deleted. Where a hunt is in both, the more recently edited one is kept.`, "Restore"))) return;
  // stands: the same stand may already be here under another id (say, the land map was loaded fresh), so match by id, then land key, then name
  const idMap = {}; let order = stands.length ? Math.max(...stands.map(x => x.order ?? 0)) + 1 : 0;
  for (const s of inS) {
    const same = stands.find(x => x.id === s.id) || (s.landKey && stands.find(x => x.landKey === s.landKey)) || stands.find(x => x.name.toLowerCase() === s.name.toLowerCase());
    if (same) { idMap[s.id] = same.id; continue; }
    if (LAND && !land) { delete s.landKey; delete s.x; delete s.y; } // this phone's map wins: a stand it doesn't have goes in the list, off the map
    s.order = order++; if (!(await put("stands", s))) return; stands.push(s); idMap[s.id] = s.id;
  }
  let added = 0, updated = 0;
  for (const h of inH) {
    if (h.standId && idMap[h.standId]) h.standId = idMap[h.standId];
    const cur = hunts.find(x => x.id === h.id);
    if (cur && (cur.updatedAt || 0) >= h.updatedAt) continue;
    if (!(await put("hunts", h))) return;
    hunts = hunts.filter(x => x.id !== h.id); hunts.push(h); cur ? updated++ : added++;
  }
  // hit list: the newer edit wins for name, notes and sightings; pictures already on this phone are always kept
  let tAdded = 0;
  for (const t of inT) {
    const cur = targets.find(x => x.id === t.id);
    if (cur && (cur.updatedAt || 0) >= t.updatedAt) continue;
    const rec = cur ? { ...cur, name: t.name, note: t.note, seen: t.seen, updatedAt: t.updatedAt } : { ...t, photos: [] };
    if (!(await put("targets", rec))) return;
    targets = targets.filter(x => x.id !== t.id); targets.push(rec); if (!cur) tAdded++;
  }
  if (inT.length) markTargets();
  if (land) {
    LAND = land; await kvSet("land", LAND); view = { x: 0, y: 0, w: LAND.frame.w, h: LAND.frame.h };
    if (o.settings && (o.settings.mapStyle === "aerial" || o.settings.mapStyle === "cartoon")) { mapStyle = o.settings.mapStyle; kvSet("mapStyle", mapStyle); }
  }
  renderMap(); renderForm(); renderList(); showTab("list");
  markStands();
  toast(`Restored · ${added} ${added === 1 ? "hunt" : "hunts"} added${updated ? `, ${updated} updated` : ""}${tAdded ? ` · ${plural(tAdded, "hit-list buck", "hit-list bucks")}` : ""}${land ? " · land map loaded" : ""}`);
  refreshAuto();
}

/* ---------- Google Sheet sync ----------
   Once connected, every new, edited or deleted hunt goes to Devin's Google Sheet whenever the phone has signal, with
   nothing for the hunter to do. The Sheet's own script (Buck Book\sheet\buck-book-sheet.gs) writes one row per hunt,
   with the whole record in a hidden column, so a new phone can be restored from the Sheet.
   How it knows what to send: syncMap remembers, per hunt, the version last sent (its edit time plus when its weather
   arrived). Any hunt whose version differs is sent again. Deleted hunts wait in syncDeleted until the Sheet confirms.
   The request is sent as plain text: that skips the browser's pre-check, which Apps Script can't answer. */
const syncSig = h => `${h.updatedAt || 0}|${h.wx ? h.wx.fetchedAt || 1 : 0}`;
const syncPending = () => hunts.filter(h => syncMap[h.id] !== syncSig(h));
const syncWaiting = () => syncPending().length + syncDeleted.length + (syncTargets ? 1 : 0);
function markStands() { if (!syncUrl) return; syncStands = true; kvSet("syncStands", true); }
// The hit list (names, notes, sightings; never pictures) goes along with every sync, like the stands. A change
// marks it so a sync runs; tMarks catches a change made while a sync is already on its way.
let tMarks = 0;
function markTargets() { tMarks++; if (!syncUrl) return; syncTargets = true; kvSet("syncTargets", true); }
let syncBusy = false, syncAgain = false;
async function syncNow(manual) {
  if (!syncUrl) return false;
  if (syncBusy) { syncAgain = true; return false; }
  if (navigator.onLine === false) { if (manual) toast("No signal right now. It'll sync when there is."); return false; }
  const todo = syncPending(), dels = [...syncDeleted], marks = tMarks;
  if (!todo.length && !dels.length && !syncStands && !syncTargets && !manual) return true;
  syncBusy = true; renderSyncBits();
  try {
    for (let i = 0; i < Math.max(todo.length, 1); i += 40) { // 40 hunts per request keeps each one small
      const batch = todo.slice(i, i + 40), first = i === 0;
      const body = { format: "buck-book-sync", v: 1, app: document.documentElement.dataset.version || "", head: CSV_HEAD,
        hunts: batch.map(h => ({ id: h.id, row: huntRow(h), data: h })), deleted: first ? dels : [],
        stands: first ? stands.map(s => ({ id: s.id, name: s.name, onMap: s.x != null, data: s })) : undefined,
        targets: first ? targetsOut() : undefined };
      const r = await fetch(syncUrl, { method: "POST", body: JSON.stringify(body), cache: "no-store" });
      const j = await r.json().catch(() => null);
      if (!j || !j.ok) throw new Error((j && j.error) || "the Sheet didn't answer");
      batch.forEach(h => { syncMap[h.id] = syncSig(h); });
      if (first) { syncDeleted = syncDeleted.filter(id => !dels.includes(id)); syncStands = false; kvSet("syncDeleted", syncDeleted); kvSet("syncStands", false); }
      if (first && marks === tMarks) { syncTargets = false; kvSet("syncTargets", false); }
      if (j.resend) { syncMap = {}; syncAgain = true; } // the Sheet started a fresh tab (new columns): send everything again
      kvSet("syncMap", syncMap);
      if (j.resend) break;
    }
    syncInfo = { okAt: Date.now() }; kvSet("syncInfo", syncInfo);
    if (manual) toast("Google Sheet is up to date");
    return true;
  } catch (e) {
    console.warn("Google Sheet sync:", e);
    syncInfo = { ...syncInfo, failAt: Date.now(), error: String(e.message || e).slice(0, 120) }; kvSet("syncInfo", syncInfo);
    if (manual) toast("Couldn't reach the Google Sheet. It'll try again later.");
    return false;
  } finally {
    syncBusy = false; renderSyncBits();
    if (syncAgain) { syncAgain = false; setTimeout(() => syncNow(), 400); }
  }
}
// after anything that changes hunts: look up missing weather first (so the row goes out complete), then sync
async function refreshAuto() { await fillWeather(); syncNow(); }
window.addEventListener("online", refreshAuto);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshAuto(); });

function syncStatus() {
  if (!syncUrl) return "";
  if (syncBusy) return "Sending to the Google Sheet…";
  const n = syncWaiting();
  if (!n) return syncInfo.okAt ? `Google Sheet up to date · ${fmtWhen(syncInfo.okAt)}` : "Google Sheet connected";
  return `${n} ${n === 1 ? "change" : "changes"} waiting for signal to reach the Google Sheet`;
}
function renderSyncBits() {
  const el = $("#syncLine"); if (el) el.textContent = syncStatus();
  const sl = $("#sheetStatus"); if (sl) sl.textContent = syncStatus();
}
async function connectSync(url, fromLand) {
  if (!SYNC_RE.test(url)) return false;
  if (url !== syncUrl) { syncMap = {}; kvSet("syncMap", syncMap); syncDeleted = []; kvSet("syncDeleted", []); } // a different Sheet gets every hunt
  syncUrl = url; await kvSet("syncUrl", url); syncInfo = {}; kvSet("syncInfo", syncInfo);
  syncStands = true; kvSet("syncStands", true); syncTargets = true; kvSet("syncTargets", true);
  if (!fromLand) toast("Connected to the Google Sheet");
  renderList(); syncNow();
  return true;
}
async function restoreFromSheet() {
  if (!syncUrl) return;
  if (navigator.onLine === false) return toast("Restoring needs signal");
  let j;
  try { const r = await fetch(syncUrl + "?action=all", { cache: "no-store" }); j = await r.json(); if (!j || !j.ok) throw new Error(j && j.error); }
  catch (e) { console.error(e); return toast("Couldn't reach the Google Sheet"); }
  const jt = Array.isArray(j.targets) ? j.targets : [];
  if ((!Array.isArray(j.hunts) || !j.hunts.length) && !jt.length) return toast("The Google Sheet has no hunts yet");
  try { await restoreBackup({ format: "buck-book-backup", v: 1, hunts: Array.isArray(j.hunts) ? j.hunts : [], stands: Array.isArray(j.stands) ? j.stands : [], targets: jt, land: null }, "the Google Sheet"); }
  catch (err) { console.error(err); toast(String(err.message || "").startsWith("!") ? err.message.slice(1) : "The Google Sheet's data couldn't be read"); }
}

/* ---------- Season tab ----------
   The season's scoreboard, worked out from the saved hunts: totals, harvests, and where and when deer showed up.
   "Deer" here means bucks plus does. Each group shows deer seen per sit, so a stand sat ten times and one sat
   twice can be compared fairly. */
let seasonPick = null;
function barList(title, rows, note) {
  rows = rows.filter(r => r.sits > 0); if (!rows.length) return "";
  const max = Math.max(...rows.map(r => r.deer / r.sits), 0.01);
  return `<section class="card ssn"><div class="clabel">${title}<small>deer per sit</small></div><div class="bars">${rows.map(r => {
    const per = r.deer / r.sits;
    return `<div class="bar"><span class="bn">${esc(r.name)}</span><span class="bv"><b>${per.toFixed(1)}</b> · ${r.sits} ${r.sits === 1 ? "sit" : "sits"}${r.bucks ? ` · ${r.bucks} ${r.bucks === 1 ? "buck" : "bucks"}` : ""}</span><i style="width:${Math.max(per / max * 100, per ? 2 : 0).toFixed(1)}%"></i></div>`;
  }).join("")}</div>${note ? `<p class="hintline">${note}</p>` : ""}</section>`;
}
function groupBy(hs, keyOf, names) {
  const m = new Map();
  for (const h of hs) { const k = keyOf(h); if (k == null) continue; const g = m.get(k) || { key: k, name: names ? names(k, h) : k, sits: 0, deer: 0, bucks: 0 }; g.sits++; g.deer += (h.counts?.buck || 0) + (h.counts?.doe || 0); g.bucks += h.counts?.buck || 0; m.set(k, g); }
  return [...m.values()];
}
function renderSeason() {
  const v = $("#viewSeason"), cur = seasonKey(Date.now());
  const keys = [...new Set([cur, ...hunts.map(h => seasonKey(h.startedAt))])].sort((a, b) => b - a);
  if (seasonPick == null || !keys.includes(seasonPick)) seasonPick = cur;
  const hs = hunts.filter(h => seasonKey(h.startedAt) === seasonPick);
  const sum = k => hs.reduce((n, h) => n + (h.counts?.[k] || 0), 0), harv = hs.flatMap(h => (h.harvests || []).map(x => ({ ...x, h }))).sort((a, b) => a.at - b.at);
  const picker = keys.length > 1 ? `<div class="scroller ssnpick">${keys.map(k => `<button type="button" class="chip" data-season="${k}" aria-pressed="${k === seasonPick}">${seasonName(k)}</button>`).join("")}</div>` : "";
  const tile = (n, t, k) => `<div class="tile${k ? " ani-tile" : ""}">${k ? animalIcon(k) : ""}<b>${n}</b><span>${t}</span></div>`;
  let html = `<div class="listtop"><b>${seasonName(seasonPick)} season</b><small>1 Aug – 31 Jul</small></div>${picker}
    <section class="card ssn"><div class="tiles">${tile(hs.length, hs.length === 1 ? "sit" : "sits")}${tile(sum("buck"), "bucks seen", "buck")}${tile(sum("doe"), "does seen", "doe")}${tile(sum("coyote"), "coyotes seen", "coyote")}${tile(sum("turkey"), "turkeys seen", "turkey")}${tile(hs.length ? ((sum("buck") + sum("doe")) / hs.length).toFixed(1) : "–", "deer per sit")}</div></section>`;
  if (!hs.length) { v.innerHTML = html + `<div class="listempty">${animalBody("buck")}No hunts logged in the ${seasonName(seasonPick)} season yet. Every sit you save shows up here.</div>`; return; }
  // harvests can no longer be added (button removed 2026-12-03); ones saved before still show here
  if (harv.length) html += `<section class="card ssn"><div class="clabel">Harvests</div><div class="harvs">${harv.map(x => `<button type="button" class="harv" data-id="${esc(x.h.id)}"><b>${esc(harvestLine(x))}</b><span>${esc(fmtDay(x.h.startedAt))} · ${esc(standName(x.h.standId) || x.h.standName)}</span>${x.note ? `<span>${esc(x.note)}</span>` : ""}</button>`).join("")}</div></section>`;
  const best = [...hs].sort((a, b) => ((b.counts?.buck || 0) + (b.counts?.doe || 0)) - ((a.counts?.buck || 0) + (a.counts?.doe || 0)) || b.startedAt - a.startedAt)[0], bd = (best.counts?.buck || 0) + (best.counts?.doe || 0);
  if (bd) html += `<button type="button" class="hitem bestsit" data-id="${esc(best.id)}"><span class="r1"><b>Best sit: ${bd} deer</b><time>${esc(fmtDay(best.startedAt))}</time></span><span class="l2">${esc(standName(best.standId) || best.standName)} · ${esc(sitPart(best.startedAt))} · ${esc(sawLine(best.counts))}</span></button>`;
  html += barList("By stand", groupBy(hs, h => h.standId || h.standName, (k, h) => standName(h.standId) || h.standName || "Unknown").sort((a, b) => b.deer / b.sits - a.deer / a.sits));
  const PARTS = ["Morning sit", "Midday sit", "Evening sit"];
  html += barList("By time of day", groupBy(hs, h => sitPart(h.startedAt)).sort((a, b) => PARTS.indexOf(a.key) - PARTS.indexOf(b.key)));
  html += barList("By wind direction", groupBy(hs, h => h.windDir != null ? dirName8(h.windDir) : null).sort((a, b) => DIRS8.indexOf(a.key) - DIRS8.indexOf(b.key)).map(g => ({ ...g, name: g.key + " wind" })), "Where the wind came from, in 8 directions. Only sits with the wind set are counted.");
  const BANDS = [[-99, 20, "Below 20°"], [20, 40, "20° to 39°"], [40, 60, "40° to 59°"], [60, 999, "60° and up"]];
  html += barList("By temperature", groupBy(hs, h => { const t = huntTemp(h); if (t == null) return null; const b = BANDS.findIndex(([lo, hi]) => t >= lo && t < hi); return b < 0 ? null : b; }, k => BANDS[k][2]).sort((a, b) => a.key - b.key));
  const press = groupBy(hs, h => h.wx && h.wx.trend ? h.wx.trend : null, k => "Pressure " + k);
  html += barList("By pressure", press.sort((a, b) => ["falling", "steady", "rising"].indexOf(a.key) - ["falling", "steady", "rising"].indexOf(b.key)), "From the automatic weather: how pressure moved in the 3 hours before the sit.");
  html += `<p class="hintline ssnfoot">Deer means bucks plus does. A group with only a sit or two says more about luck than a pattern.</p>`;
  v.innerHTML = html;
}
$("#viewSeason").addEventListener("click", e => {
  const c = e.target.closest("[data-season]"); if (c) { seasonPick = +c.dataset.season; renderSeason(); return; }
  const b = e.target.closest("[data-id]"); if (!b) return; if (LAND) showHuntOnMap(b.dataset.id); else openHunt(b.dataset.id);
});

/* ---------- Hit list tab (Devin's design, 2026-12-03) ----------
   The bucks the hunter is after. "Add target" picks trail cam pictures from the phone and names the buck; more
   pictures can be added to him over time, and a counter keeps in-person sightings (each + keeps its date).
   It stays separate from the Hunt screen's buck counter on purpose (Devin's call).
   Storage: one "targets" record per buck, pictures inside it as Blobs, shrunk to 1600 px (about 0.3 MB each).
   Backups and the Google Sheet get the names, notes and sightings only; the pictures stay on the phone (the
   originals are in the phone's Photos too). Saved fields: id, name, note, cover, photos [{id, blob, taken, added}],
   seen [times], createdAt, updatedAt, v. */
const hitUrls = new Map(); // picture id -> a blob: address for <img>, made once
const picSrc = p => { if (!hitUrls.has(p.id)) hitUrls.set(p.id, URL.createObjectURL(p.blob)); return hitUrls.get(p.id); };
const hlDay = ms => new Date(ms).toLocaleDateString([], { month: "short", day: "numeric" });
const hlWhen = ms => hlDay(ms) + " · " + fmtTime(ms);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const byTaken = t => [...t.photos].sort((a, b) => b.taken - a.taken);
const coverOf = t => t.photos.find(p => p.id === t.cover) || byTaken(t)[0];
const lastPic = t => t.photos.reduce((m, p) => Math.max(m, p.taken || 0), 0);
const lastSeen = t => t.seen.length ? Math.max(...t.seen) : 0;
const ICON_CAM = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4"><rect x="3" y="6.5" width="18" height="13" rx="3"/><circle cx="12" cy="13" r="3.5"/><path d="M8.5 6.5 10 4h4l1.5 2.5"/></svg>';
const ICON_ADD = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
const ICON_BACK = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>';

// When the picture was taken: the camera's own date stamp (EXIF DateTimeOriginal) if it has one, else the file date
async function exifDate(file) {
  try {
    const b = new DataView(await file.slice(0, 196608).arrayBuffer());
    if (b.getUint16(0) !== 0xFFD8) return null;
    let o = 2;
    while (o < b.byteLength - 10) {
      const m = b.getUint16(o), len = b.getUint16(o + 2);
      if (m === 0xFFE1 && b.getUint32(o + 4) === 0x45786966) {
        const t = o + 10, le = b.getUint16(t) === 0x4949, g16 = p => b.getUint16(t + p, le), g32 = p => b.getUint32(t + p, le);
        const tag = (ifd, id) => { const n = g16(ifd); for (let i = 0; i < n; i++) { const e = ifd + 2 + i * 12; if (g16(e) === id) return e; } return -1; };
        const txt = e => { const c = g32(e + 4), off = g32(e + 8); let s = ""; for (let i = 0; i < c - 1; i++) s += String.fromCharCode(b.getUint8(t + off + i)); return s; };
        const ifd0 = g32(4); let dt = null; const ex = tag(ifd0, 0x8769);
        if (ex >= 0) { const d = tag(g32(ex + 8), 0x9003); if (d >= 0) dt = txt(d); }
        if (!dt) { const d = tag(ifd0, 0x0132); if (d >= 0) dt = txt(d); }
        const x = dt && dt.match(/(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d)/);
        const ms = x ? new Date(+x[1], x[2] - 1, +x[3], +x[4], +x[5]).getTime() : NaN;
        return ms > 0 && ms < Date.now() + 864e5 ? ms : null; // a trail cam with its clock unset can stamp nonsense
      }
      if ((m & 0xFF00) !== 0xFF00) break;
      o += 2 + len;
    }
  } catch (_) {}
  return null;
}
async function shrinkPic(file) {
  const u = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = u; });
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(r, "image/jpeg", .82));
  } finally { URL.revokeObjectURL(u); }
}
async function readPics(files) {
  const out = [];
  for (const f of files) {
    try { const taken = (await exifDate(f)) || f.lastModified || Date.now(); const blob = await shrinkPic(f); if (blob) out.push({ id: newId(), blob, taken, added: Date.now() }); }
    catch (e) { console.warn("couldn't read a picture", e); }
  }
  return out;
}
async function saveTarget(t) {
  t.updatedAt = Date.now();
  if (!(await put("targets", t))) return false;
  markTargets(); syncNow();
  return true;
}

let hitOpen = null, hitSlide = 0, hitScroll = 0, hitPickFor = null;
function renderHit() {
  const v = $("#viewHit"), t = hitOpen && targets.find(x => x.id === hitOpen);
  if (!t) { hitOpen = null; return renderHitList(v); }
  const ph = byTaken(t), c = coverOf(t), seen = [...t.seen].sort((a, b) => b - a);
  hitSlide = Math.min(hitSlide, Math.max(0, ph.length - 1));
  v.innerHTML = `<div class="tpage"><button class="back" type="button" data-hl="back">${ICON_BACK}Hit list</button>
    <section class="card"><div class="clabel"><span id="hlTitle"></span><small>${plural(ph.length, "picture", "pictures")}</small></div>
      ${ph.length ? `<div class="gal"><div class="hstrip" id="hlStrip">${ph.map((p, i) => `<figure class="slide" data-i="${i}"><img src="${picSrc(p)}" alt="Trail cam picture ${i + 1}">${c && p.id === c.id && ph.length > 1 ? `<span class="main">Main picture</span>` : ""}</figure>`).join("")}</div>
        ${ph.length > 1 ? `<button class="gnav p" type="button" data-hl="nav" data-d="-1" aria-label="Previous picture">‹</button><button class="gnav n" type="button" data-hl="nav" data-d="1" aria-label="Next picture">›</button>` : ""}</div>
        <div class="galrow"><span id="hlCap"></span><span class="acts">${ph.length > 1 ? `<button class="linkbtn" type="button" data-hl="cover">Make main</button>` : ""}<button class="linkbtn" type="button" data-hl="rmpic">Remove</button></span></div>`
      : `<p class="muted">No pictures of him yet.</p>`}
      <button class="btn btn-save mini" type="button" data-hl="addpics">Add pictures</button></section>
    <section class="card"><div class="clabel">Seen in person<small>${seen.length ? "last " + hlDay(seen[0]) : "not yet"}</small></div>
      <div class="bigseen"><div class="stp"><button class="tbtn minus" type="button" data-hl="minus" aria-label="One less sighting" ${seen.length ? "" : "disabled"}>−</button><b class="num">${seen.length}</b><button class="tbtn plus" type="button" data-hl="plus" aria-label="Saw him in person">+</button></div>
      <p class="muted">Tap + each time you lay eyes on him. Each tap keeps the date.</p></div>
      ${seen.length ? `<div class="dates">${seen.map(s => `<span>${esc(hlDay(s))}</span>`).join("")}</div>` : ""}</section>
    <section class="card"><label class="hlf">Name<input type="text" id="hlName" maxlength="40" autocomplete="off"></label>
      <label class="hlf">Notes<textarea id="hlNote" maxlength="400" placeholder="Rack, body, where he travels…"></textarea></label></section>
    <button class="btn del" type="button" data-hl="del" style="width:100%;margin-bottom:12px">Delete this target</button></div>`;
  $("#hlTitle").textContent = t.name; $("#hlName").value = t.name; $("#hlNote").value = t.note || "";
  const strip = $("#hlStrip");
  if (strip) {
    const cap = () => { if (!strip.isConnected) return; hitSlide =Math.max(0, Math.min(ph.length - 1, Math.round(strip.scrollLeft / (strip.clientWidth || 1)))); $("#hlCap").textContent = `${hitSlide + 1} of ${ph.length} · ${hlWhen(ph[hitSlide].taken)}`; };
    strip.scrollLeft = hitSlide * strip.clientWidth; cap();
    strip.addEventListener("scroll", () => requestAnimationFrame(cap), { passive: true });
  }
  let tm; const later = () => { clearTimeout(tm); tm = setTimeout(() => saveTarget(t), 600); };
  $("#hlName").addEventListener("input", e => { t.name = e.target.value.trim().slice(0, 40) || "Unnamed buck"; $("#hlTitle").textContent = t.name; later(); });
  $("#hlNote").addEventListener("input", e => { t.note = e.target.value.slice(0, 400); later(); });
}
function renderHitList(v) {
  const list = [...targets].sort((a, b) => Math.max(lastPic(b), lastSeen(b), b.createdAt || 0) - Math.max(lastPic(a), lastSeen(a), a.createdAt || 0));
  const seenAll = targets.reduce((n, t) => n + t.seen.length, 0);
  v.innerHTML = `<div class="listtop"><b>Hit list</b><small>${plural(targets.length, "buck", "bucks")} · ${plural(seenAll, "sighting", "sightings")}</small></div>
    <button class="btn btn-save addbtn" type="button" data-hl="add">${ICON_ADD}Add target</button>
    ${list.length ? list.map(t => {
      const c = coverOf(t), ls = lastSeen(t), lp = lastPic(t);
      return `<article class="tcard" data-tid="${esc(t.id)}">
        <button class="tphoto" type="button" data-hl="open">${c ? `<img src="${picSrc(c)}" alt="">` : `<span class="nopic">${animalBody("buck", "ghost")}No pictures yet</span>`}<span class="pcount">${ICON_CAM}${t.photos.length}</span></button>
        <div class="tbody"><button class="tname" type="button" data-hl="open"><b>${esc(t.name)}</b><small>${lp ? "Last pic " + esc(hlDay(lp)) : "No pictures yet"}${ls ? " · seen " + esc(hlDay(ls)) : ""}</small></button>
        <div class="seen"><span class="sl">Seen in person</span><div class="stp"><button class="tbtn minus" type="button" data-hl="minus" aria-label="One less sighting of ${esc(t.name)}" ${t.seen.length ? "" : "disabled"}>−</button><b class="num">${t.seen.length}</b><button class="tbtn plus" type="button" data-hl="plus" aria-label="Saw ${esc(t.name)} in person">+</button></div></div></div>
      </article>`;
    }).join("") : `<div class="listempty">${animalBody("buck")}<b>No targets yet.</b><br>Tap Add target and pick a trail cam picture of a buck you're after.</div>`}`;
}
$("#viewHit").addEventListener("click", async e => {
  const b = e.target.closest("[data-hl], figure.slide"); if (!b) return;
  const card = b.closest(".tcard"), t = targets.find(x => x.id === (card ? card.dataset.tid : hitOpen)), a = b.dataset.hl, v = $("#viewHit");
  if (a === "add" || a === "addpics") { hitPickFor = a === "add" ? "new" : t.id; $("#hitPick").value = ""; $("#hitPick").click(); return; }
  if (!t) return;
  if (a === "open") { hitScroll = v.scrollTop; hitOpen = t.id; hitSlide = 0; renderHit(); v.scrollTop = 0; }
  else if (a === "back") { hitOpen = null; renderHit(); v.scrollTop = hitScroll; }
  else if (a === "plus" || a === "minus") {
    if (a === "plus") t.seen.push(Date.now()); else if (t.seen.length) { t.seen.sort((x, y) => x - y); t.seen.pop(); } else return;
    if (!(await saveTarget(t))) return;
    const top = v.scrollTop; renderHit(); v.scrollTop = top;
    if (a === "plus") { const n = card ? v.querySelector(`[data-tid="${CSS.escape(t.id)}"] .num`) : v.querySelector(".bigseen .num"); n && n.classList.add("bump"); toast(`Seen ${t.name}: ${t.seen.length}`); }
  }
  else if (a === "nav") { const s = $("#hlStrip"); s.scrollTo({ left: s.scrollLeft + Number(b.dataset.d) * s.clientWidth, behavior: "smooth" }); }
  else if (b.matches("figure.slide")) hitViewer(t, Number(b.dataset.i));
  else if (a === "cover") { t.cover = byTaken(t)[hitSlide].id; await saveTarget(t); renderHit(); toast("Main picture set"); }
  else if (a === "rmpic") {
    const p = byTaken(t)[hitSlide]; if (!p) return;
    if (!(await ask(t.photos.length === 1 ? "Remove his only picture? He stays on the hit list." : "Remove this picture?", "Remove", true))) return;
    t.photos = t.photos.filter(x => x.id !== p.id); if (t.cover === p.id) delete t.cover;
    if (await saveTarget(t)) { if (hitUrls.has(p.id)) { URL.revokeObjectURL(hitUrls.get(p.id)); hitUrls.delete(p.id); } renderHit(); }
  }
  else if (a === "del") {
    if (!(await ask(`Delete ${t.name} and ${t.photos.length === 1 ? "his picture" : `all ${t.photos.length} pictures`}? This can't be undone.`, "Delete", true))) return;
    if (!(await del("targets", t.id))) return;
    targets = targets.filter(x => x.id !== t.id); t.photos.forEach(p => { if (hitUrls.has(p.id)) { URL.revokeObjectURL(hitUrls.get(p.id)); hitUrls.delete(p.id); } });
    markTargets(); syncNow(); hitOpen = null; renderHit(); toast(`${t.name} deleted`);
  }
});
$("#hitPick").addEventListener("change", async e => {
  const files = [...(e.target.files || [])]; e.target.value = ""; if (!files.length) return;
  toast(files.length === 1 ? "Reading the picture…" : `Reading ${files.length} pictures…`);
  const ph = await readPics(files);
  if (!ph.length) return toast("That didn't look like a picture");
  if (hitPickFor === "new") return newTargetSheet(ph);
  const t = targets.find(x => x.id === hitPickFor); if (!t) return;
  t.photos.push(...ph);
  if (await saveTarget(t)) { hitSlide = 0; renderHit(); toast(`${plural(ph.length, "picture", "pictures")} added to ${t.name}`); }
  else t.photos = t.photos.filter(p => !ph.includes(p)); // storage full: don't show pictures that weren't kept
});
function newTargetSheet(ph) {
  const n = targets.filter(t => /^Buck \d+$/.test(t.name)).length + 1;
  const sh = sheet(`<div class="sheet-head"><div class="grab"></div><h3>New target</h3><div class="sub">${plural(ph.length, "picture", "pictures")} · taken ${esc(hlDay(Math.max(...ph.map(p => p.taken))))}</div></div>
    <div class="sheet-body"><div class="thumbs">${ph.map(p => `<img src="${picSrc(p)}" alt="">`).join("")}</div>
      <label class="hlf">Name him<input type="text" id="ntName" maxlength="40" autocomplete="off" value="Buck ${n}"></label>
      <label class="hlf">Notes (optional)<textarea id="ntNote" maxlength="400" placeholder="Rack, body, where he travels…"></textarea></label></div>
    <div class="sheet-foot"><button type="button" class="btn btn-ghost" data-a="close">Cancel</button><button type="button" class="btn btn-save" data-a="save">Add to hit list</button></div>`);
  sh.addEventListener("click", async e => {
    const act = e.target.closest("[data-a]")?.dataset.a; if (!act) return;
    if (act === "close") return closeSheet();
    const now = Date.now(), t = { id: newId(), name: sh.querySelector("#ntName").value.trim().slice(0, 40) || `Buck ${n}`, note: sh.querySelector("#ntNote").value.trim().slice(0, 400), photos: ph, seen: [], createdAt: now, updatedAt: now, v: 1 };
    if (!(await saveTarget(t))) return;
    targets.push(t); closeSheet(); hitOpen = null; renderHit(); $("#viewHit").scrollTop = 0; toast(`${t.name} is on the hit list`);
  });
}
function hitViewer(t, i) {
  const ph = byTaken(t), v = document.createElement("div"); v.className = "viewer"; v.setAttribute("role", "dialog");
  const draw = () => { v.innerHTML = `<div class="vtop"><span></span><button type="button" data-v="x" aria-label="Close">✕</button></div><img src="${picSrc(ph[i])}" alt=""><div class="vbot"><button type="button" data-v="-1" ${i ? "" : "disabled"}>‹ Prev</button><span>${esc(hlWhen(ph[i].taken))}</span><button type="button" data-v="1" ${i < ph.length - 1 ? "" : "disabled"}>Next ›</button></div>`; v.querySelector(".vtop span").textContent = `${t.name} · ${i + 1} of ${ph.length}`; };
  v.addEventListener("click", e => { const b = e.target.closest("[data-v]"); if (!b) return; if (b.dataset.v === "x") { v.remove(); hitSlide = i; renderHit(); return; } i = Math.max(0, Math.min(ph.length - 1, i + Number(b.dataset.v))); draw(); });
  draw(); $("#screen").appendChild(v);
}
// for backups and the Google Sheet: everything but the pictures
const targetsOut = () => targets.map(t => ({ id: t.id, name: t.name, note: t.note || "", seen: [...t.seen], createdAt: t.createdAt, updatedAt: t.updatedAt, photoCount: t.photos.length }));
function cleanTarget(t) {
  if (!t || typeof t.id !== "string" || !t.id || !str(t.name, 40).trim()) return null;
  return { id: t.id.slice(0, 60), name: str(t.name, 40).trim(), note: str(t.note, 400), seen: (Array.isArray(t.seen) ? t.seen : []).filter(x => num(x, 0, 1e14) != null).slice(0, 2000),
    createdAt: num(t.createdAt, 0, 1e14) || Date.now(), updatedAt: num(t.updatedAt, 0, 1e14) || 0, v: 1 };
}

/* ---------- Trophy room tab (Devin's idea, 2026-12-09) ----------
   A wall of framed trophy pictures on oak paneling. Each frame has a brass plaque engraved with a nickname and the
   season. Tap a frame to see the picture full screen; Edit there changes the nickname, the season or the picture.
   Storage: one "trophies" record per picture: id, name (the nickname, up to 30 letters), season (the year the season
   starts, as seasonKey gives it), photo {id, blob, taken, added} (shrunk to 1600 px like the Hit list's pictures),
   createdAt, updatedAt, v. The pictures stay on this phone only: trophies aren't in backups or the Google Sheet
   (the originals are still in the phone's Photos). */
let trophyPickFor = null, trophyKeep = null; // which trophy a picked picture is for ("new" or an id); typed edits kept across a picture change
const trophySort = () => [...trophies].sort((a, b) => b.season - a.season || b.createdAt - a.createdAt);
const dropUrl = p => { if (p && hitUrls.has(p.id)) { URL.revokeObjectURL(hitUrls.get(p.id)); hitUrls.delete(p.id); } };
// the plaque: nickname in engraved script, season underneath. Long nicknames get smaller letters to stay on the brass.
const plaque = (name, season) => `<span class="plaque"><span class="pl-name${name.length > 20 ? " long" : name.length > 13 ? " mid" : ""}">${esc(name)}</span><span class="pl-season">${esc(seasonName(season))} season</span></span>`;
function renderTrophy() {
  const v = $("#viewTrophy"), list = trophySort();
  v.innerHTML = `<div class="trtop"><b>Trophy room</b>${list.length ? `<small>${plural(list.length, "trophy", "trophies")}</small>` : ""}</div>
    <button type="button" class="tr-add" data-tr="add">${ICON_ADD}Add a trophy</button>
    ${list.length ? list.map(t => `<figure class="trwall"><button type="button" class="tframe" data-tr="open" data-id="${esc(t.id)}" aria-label="${esc(t.name)}, ${esc(seasonName(t.season))} season. Open the picture."><span class="tmat"><img src="${picSrc(t.photo)}" alt=""></span><span class="trail">${plaque(t.name, t.season)}</span></button></figure>`).join("")
    : `<figure class="trwall"><div class="tframe empty" aria-hidden="true"><span class="tmat">${animalBody("buck", "ghost")}</span><span class="trail">${plaque("Your first one", seasonKey(Date.now()))}</span></div><figcaption>Tap Add a trophy and pick a picture. It gets a frame and a brass plaque with its nickname and season.</figcaption></figure>`}`;
}
$("#viewTrophy").addEventListener("click", e => {
  const b = e.target.closest("[data-tr]"); if (!b) return;
  if (b.dataset.tr === "add") { trophyPickFor = "new"; trophyKeep = null; $("#trophyPick").value = ""; $("#trophyPick").click(); return; }
  const t = trophies.find(x => x.id === b.dataset.id); if (t) trophyViewer(t);
});
$("#trophyPick").addEventListener("change", async e => {
  const f = (e.target.files || [])[0]; e.target.value = ""; if (!f) return;
  toast("Reading the picture…");
  const [p] = await readPics([f]);
  if (!p) return toast("That didn't look like a picture");
  if (trophyPickFor === "new") return trophySheet(null, p);
  const t = trophies.find(x => x.id === trophyPickFor); if (t) trophySheet(t, p);
});
function seasonOptions(sel) { let o = ""; for (let y = seasonKey(Date.now()); y >= 1950; y--) o += `<option value="${y}"${y === sel ? " selected" : ""}>${seasonName(y)}</option>`; return o; }
// add (t = null) or edit a trophy; photo = a newly picked picture, if any
function trophySheet(t, photo) {
  const isNew = !t, ph = photo || t.photo, keep = !isNew && trophyKeep && trophyKeep.id === t.id ? trophyKeep : null; trophyKeep = null;
  const name = keep ? keep.name : t ? t.name : "", season = keep ? keep.season : t ? t.season : seasonKey(ph.taken);
  const sh = sheet(`<div class="sheet-head"><div class="grab"></div><h3>${isNew ? "New trophy" : "Edit trophy"}</h3><div class="sub">Picture taken ${esc(fmtDay(ph.taken))}${photo && !isNew ? " · new picture, not saved yet" : ""}</div></div>
    <div class="sheet-body"><div class="trthumb"><img src="${picSrc(ph)}" alt=""></div>
      ${isNew ? "" : `<button type="button" class="linkbtn trpic" data-a="photo">Change the picture</button>`}
      <label class="hlf">Nickname for the plaque<input type="text" id="trName" maxlength="30" autocomplete="off" placeholder="The Swamp Buck" value="${esc(name)}"></label>
      <label class="hlf">Season<select id="trSeason">${seasonOptions(season)}</select></label>
      ${isNew ? "" : `<button type="button" class="btn del" data-a="del">Take it off the wall</button>`}</div>
    <div class="sheet-foot"><button type="button" class="btn btn-ghost" data-a="close">Cancel</button><button type="button" class="btn btn-save" data-a="save">${isNew ? "Hang it" : "Save"}</button></div>`);
  sh.addEventListener("click", async e => {
    const a = e.target.closest("[data-a]")?.dataset.a; if (!a) return;
    const nameNow = () => sh.querySelector("#trName").value.trim().slice(0, 30), seasonNow = () => Number(sh.querySelector("#trSeason").value);
    if (a === "close") { if (photo && photo !== t?.photo) dropUrl(photo); return closeSheet(); }
    if (a === "photo") { trophyKeep = { id: t.id, name: nameNow(), season: seasonNow() }; trophyPickFor = t.id; $("#trophyPick").value = ""; $("#trophyPick").click(); return; }
    if (a === "del") {
      if (!(await ask(`Take "${t.name}" off the wall? Its picture is deleted from Buck Book. The original stays in your Photos.`, "Delete", true))) return;
      if (!(await del("trophies", t.id))) return;
      trophies = trophies.filter(x => x.id !== t.id); dropUrl(t.photo); closeSheet(); renderTrophy(); toast("Trophy taken down"); return;
    }
    const nm = nameNow(); if (!nm) { sh.querySelector("#trName").focus(); return toast("Give it a nickname for the plaque"); }
    const now = Date.now(), rec = { ...(t || { id: newId(), createdAt: now, v: 1 }), name: nm, season: seasonNow(), photo: ph, updatedAt: now };
    if (!(await put("trophies", rec))) return;
    if (t && t.photo.id !== ph.id) dropUrl(t.photo);
    trophies = trophies.filter(x => x.id !== rec.id); trophies.push(rec); closeSheet(); renderTrophy();
    toast(isNew ? `${nm} is on the wall` : "Trophy saved");
    const el = $(`#viewTrophy [data-id="${CSS.escape(rec.id)}"]`); if (el) el.scrollIntoView({ block: "center" });
  });
}
function trophyViewer(t) {
  const v = document.createElement("div"); v.className = "viewer trviewer"; v.setAttribute("role", "dialog");
  v.innerHTML = `<div class="vtop"><button type="button" data-v="edit">Edit</button><button type="button" data-v="x" aria-label="Close">✕</button></div><img src="${picSrc(t.photo)}" alt=""><div class="vbot">${plaque(t.name, t.season)}</div>`;
  v.addEventListener("click", e => { const b = e.target.closest("[data-v]"); if (!b) return; v.remove(); if (b.dataset.v === "edit") trophySheet(t, null); });
  $("#screen").appendChild(v);
}

/* ---------- sheets, toast, tabs ---------- */
function sheet(html) {
  closeSheet();
  const scrim = document.createElement("div"); scrim.className = "scrim"; scrim.addEventListener("click", closeSheet);
  const sh = document.createElement("div"); sh.className = "sheet"; sh.setAttribute("role", "dialog"); sh.innerHTML = html;
  $("#screen").append(scrim, sh); return sh;
}
function closeSheet() { document.querySelectorAll("#screen .scrim, #screen .sheet").forEach(n => n.remove()); }
// Yes/no question drawn by the app, not the browser's confirm(): confirm() is blocked inside some viewers (and
// looks out of place on a Home Screen app). Sits on its own layer, so a sheet underneath stays open.
function ask(msg, ok = "OK", danger = false) {
  return new Promise(res => {
    document.querySelectorAll("#screen .askwrap").forEach(n => n.remove());
    const w = document.createElement("div"); w.className = "askwrap";
    w.innerHTML = `<div class="askbox" role="alertdialog" aria-modal="true"><p></p><div class="askbtns"><button type="button" class="btn btn-ghost" data-v="0">Cancel</button><button type="button" class="btn ${danger ? "del" : "btn-save"}" data-v="1"></button></div></div>`;
    w.querySelector("p").textContent = msg; w.querySelector('[data-v="1"]').textContent = ok;
    w.addEventListener("click", e => {
      const b = e.target.closest("[data-v]"); if (!b && e.target !== w) return; // taps inside the box that miss a button do nothing
      e.stopPropagation(); w.remove(); res(!!b && b.dataset.v === "1");
    });
    $("#screen").appendChild(w); w.querySelector('[data-v="1"]').focus();
  });
}
let toastT;
function toast(msg) { let t = $("#screen .toast"); if (t) t.remove(); t = document.createElement("div"); t.className = "toast"; t.textContent = msg; $("#screen").appendChild(t); clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 2400); }
function showTab(t) {
  if (t !== "map") pinMode = false; // leaving the map ends pin dropping
  $("#viewMap").hidden = t !== "map"; $("#viewHunt").hidden = t !== "hunt"; $("#viewList").hidden = t !== "list"; $("#viewSeason").hidden = t !== "season"; $("#viewHit").hidden = t !== "hit"; $("#viewTrophy").hidden = t !== "trophy";
  $("#tabMap").setAttribute("aria-selected", t === "map"); $("#tabHunt").setAttribute("aria-selected", t === "hunt"); $("#tabList").setAttribute("aria-selected", t === "list"); $("#tabSeason").setAttribute("aria-selected", t === "season"); $("#tabHit").setAttribute("aria-selected", t === "hit"); $("#tabTrophy").setAttribute("aria-selected", t === "trophy");
  if (t === "map") { renderMarkers(); renderMapTop(); applyView(); }
  if (t === "hunt") { const u = userTape, ut = userTemp; setTape(draft.windDir ?? 0); setTemp(draft.tempF ?? TSTART); userTape = u; userTemp = ut; renderCounters(); renderPinLine(); renderStands(); }
  if (t === "list") renderList();
  if (t === "season") { renderSeason(); $("#viewSeason").scrollTo({ top: 0 }); }
  if (t === "hit") { if (!hitOpen) hitScroll = 0; renderHit(); }
  if (t === "trophy") renderTrophy();
}
$("#tabMap").addEventListener("click", () => showTab("map"));
$("#tabHunt").addEventListener("click", () => showTab("hunt"));
$("#tabList").addEventListener("click", () => showTab("list"));
$("#tabSeason").addEventListener("click", () => showTab("season"));
$("#tabHit").addEventListener("click", () => { if (!$("#viewHit").hidden) hitOpen = null; showTab("hit"); });
$("#tabTrophy").addEventListener("click", () => { if (!$("#viewTrophy").hidden) $("#viewTrophy").scrollTo({ top: 0, behavior: "smooth" }); showTab("trophy"); });

/* ---------- start ---------- */
renderMap(); renderForm(); renderList();
showTab("map");
$("#boot").remove();
requestAnimationFrame(() => { applyView(); });
if (draft.startedAt && hasData(draft) && !draft.id && Date.now() - draft.startedAt > 12 * 3600e3)
  toast("You have an unsaved hunt from " + fmtWhen(draft.startedAt));
if (MEM) toast("This browser won't let Buck Book save. Hunts last until you close it.");
// A test copy of the app can name a land file to load on first open (window.BUCKBOOK_LAND_URL). The public app
// never sets it: there, the land only ever arrives by the hunter importing a file.
if (!LAND && typeof window.BUCKBOOK_LAND_URL === "string") {
  try { const r = await fetch(window.BUCKBOOK_LAND_URL); if (!r.ok) throw new Error(r.status); await importLand(await r.json()); }
  catch (e) { console.error(e); toast("Couldn't load the land map. Use Load land map instead."); }
}
refreshAuto();
})();
