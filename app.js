/* Buck Book: a deer and turkey hunt log for one hunter on an iPhone.
   No build step: plain JavaScript that runs straight in Safari. Everything is saved on the phone
   (IndexedDB), never sent anywhere. This first version is the Hunt screen (pick a stand, count what
   you saw, log the wind, sky, weather and deer behavior) plus a History list.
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
    const r = indexedDB.open("buckbook", 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore("hunts", { keyPath: "id" }); d.createObjectStore("stands", { keyPath: "id" }); d.createObjectStore("kv"); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error("storage blocked"));
  });
  // If a newer version of the app (or a reset) needs the storage, let go of it instead of blocking it forever.
  DB.onversionchange = () => { DB.close(); toast("Buck Book was updated. Close and reopen it."); };
} catch (e) {
  // Some browsers (private tabs, embedded viewers) refuse storage. Run from memory instead of stopping:
  // everything works, but nothing survives closing the page, and the app says so (see renderStatus).
  console.warn("no on-phone storage, running from memory:", e);
  MEM = { hunts: new Map(), stands: new Map(), kv: new Map() };
}
const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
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

/* cartoon animal heads for the counters (52 x 44) */
const DEER_HEAD = (fur, dy) => `<g transform="translate(0 ${dy})">
  <ellipse cx="13" cy="13" rx="7.5" ry="4" transform="rotate(-28 13 13)" fill="${fur}" class="a-ink"/>
  <ellipse cx="39" cy="13" rx="7.5" ry="4" transform="rotate(28 39 13)" fill="${fur}" class="a-ink"/>
  <ellipse cx="13.5" cy="13" rx="4.5" ry="1.8" transform="rotate(-28 13.5 13)" fill="#F2D4B0"/>
  <ellipse cx="38.5" cy="13" rx="4.5" ry="1.8" transform="rotate(28 38.5 13)" fill="#F2D4B0"/>
  <path d="M26 7C35 7 37.5 16 35 24C33 30 30.5 35 26 35C21.5 35 19 30 17 24C14.5 16 17 7 26 7Z" fill="${fur}" class="a-ink"/>
  <ellipse cx="26" cy="31" rx="5.2" ry="4.4" fill="#F4E6D2"/>
  <ellipse cx="26" cy="32.4" rx="3" ry="2.1" fill="#1E2A3A"/>
  <circle cx="21.2" cy="19" r="1.9" fill="#1E2A3A"/><circle cx="30.8" cy="19" r="1.9" fill="#1E2A3A"/>
</g>`;
const ANIMAL_ART = {
  buck: `<g fill="none" stroke="#7A5230" stroke-width="2.6" stroke-linecap="round">
    <path d="M21 12C18 7 15 4 9 3M15 6.5C14 3.5 15 1.5 16 1M11.5 3.6C10.5 2 10.6 1 11 .5"/>
    <path d="M31 12C34 7 37 4 43 3M37 6.5C38 3.5 37 1.5 36 1M40.5 3.6C41.5 2 41.4 1 41 .5"/></g>${DEER_HEAD("#A86B3A", 8)}`,
  doe: DEER_HEAD("#C68A55", 4),
  coyote: `<path d="M14 21L11.5 4L23 13Z" fill="#8E7F6A" class="a-ink"/><path d="M38 21L40.5 4L29 13Z" fill="#8E7F6A" class="a-ink"/>
    <path d="M15 17L13.5 8.5L19.5 13Z" fill="#E6D7C0"/><path d="M37 17L38.5 8.5L32.5 13Z" fill="#E6D7C0"/>
    <path d="M26 10C35 10 40 16 39 22C38 28 31 32 28.5 40L23.5 40C21 32 14 28 13 22C12 16 17 10 26 10Z" fill="#A8977E" class="a-ink"/>
    <path d="M26 25C30 25 31.5 31 28.5 40L23.5 40C20.5 31 22 25 26 25Z" fill="#EFE6D7"/>
    <circle cx="26" cy="39" r="2.4" fill="#1E2A3A"/>
    <ellipse cx="20.5" cy="20.5" rx="2.1" ry="1.3" transform="rotate(18 20.5 20.5)" fill="#1E2A3A"/><ellipse cx="31.5" cy="20.5" rx="2.1" ry="1.3" transform="rotate(-18 31.5 20.5)" fill="#1E2A3A"/>`,
  turkey: `<path d="M5 37A21 21 0 0 1 47 37Z" fill="#6B4226" class="a-ink"/><path d="M9.5 37A16.5 16.5 0 0 1 42.5 37Z" fill="#D9A15A"/>
    <path d="M13 37A13 13 0 0 1 39 37Z" fill="#6B4226"/>
    <path d="M18 37a8 8 0 0 1 16 0Z" fill="#3B2A22" class="a-ink"/><ellipse cx="26" cy="33" rx="8.5" ry="8.5" fill="#3B2A22" class="a-ink"/>
    <path d="M24.5 27C23.5 23 24 18 25.5 14.5L29 15.5C29 19 28 22.5 28 27Z" fill="#8FB0D9" class="a-ink"/>
    <circle cx="27.5" cy="13.5" r="3.6" fill="#8FB0D9" class="a-ink"/>
    <path d="M30.6 12.6L34 13.8L30.6 15Z" fill="#E3A72F"/><circle cx="28.2" cy="12.6" r=".95" fill="#1E2A3A"/>
    <path d="M28.6 16C28.5 19.5 26.8 21.5 27.4 24C29.4 22.5 30 19.5 29.8 16.5Z" fill="#D9473A"/>
    <path d="M26 34.5L24.6 41" stroke="#1E2A3A" stroke-width="1.6" stroke-linecap="round"/>`
};
const animalIcon = k => `<svg class="ani" viewBox="0 0 52 44" aria-hidden="true">${ANIMAL_ART[k]}</svg>`;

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
const standName = id => id === ON_FOOT.id ? ON_FOOT.name : (stands.find(s => s.id === id) || {}).name;

/* ---------- the hunt being logged ("draft") ----------
   Kept on the phone after every tap, so closing the app halfway through a sit loses nothing.
   "Save hunt" turns it into a saved hunt and starts a fresh one. */
const blank = () => ({ id: null, standId: lastStand, startedAt: null, counts: { buck: 0, doe: 0, coyote: 0, turkey: 0 }, windDir: null, tempF: null, sky: null, wind: null, precip: null, behavior: [], notes: "", pins: [] });
let lastStand = (await kvGet("lastStand").catch(() => null)) || null;
let draft = (await kvGet("draft").catch(() => null)) || blank();
if (!Array.isArray(draft.pins)) draft.pins = []; // drafts saved before pins existed
let stash = (await kvGet("draftStash").catch(() => null)) || null; // the unsaved hunt, set aside while a saved one is edited
const hasData = d => !!(d && (Object.values(d.counts || {}).some(n => n > 0) || d.windDir != null || d.tempF != null || d.sky || d.wind || d.precip || (d.behavior || []).length || (d.notes || "").trim() || (d.pins || []).length));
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
  const m = moonOf(draft.startedAt || Date.now());
  $("#wxAuto").innerHTML = `<span><b>Moon:</b> ${m.name}, ${m.lit}% lit (worked out on the phone)</span>`;
}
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
function seasonYear() { return new Date().getFullYear(); }
function renderStatus() {
  const y = seasonYear(), inYear = hunts.filter(h => new Date(h.startedAt).getFullYear() === y);
  const bucks = inYear.reduce((n, h) => n + (h.counts?.buck || 0), 0);
  $("#seasonLine").textContent = `${y} · ${inYear.length} ${inYear.length === 1 ? "hunt" : "hunts"} · ${bucks} ${bucks === 1 ? "buck" : "bucks"} seen`;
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

const HUNT_FIELDS = ["id", "standId", "standName", "startedAt", "counts", "windDir", "tempF", "sky", "wind", "precip", "behavior", "notes", "pins", "moon", "createdAt", "updatedAt", "v"];
$("#saveBtn").addEventListener("click", async () => {
  if (!draft.standId || !standName(draft.standId)) {
    toast(stands.length ? "Pick the stand you're in first" : "Add your stand first (or pick On foot)");
    $("#viewHunt").scrollTo({ top: 0, behavior: "smooth" }); return;
  }
  const now = Date.now(), old = draft.id ? hunts.find(h => h.id === draft.id) : null;
  const h = { ...draft, id: draft.id || newId(), standName: standName(draft.standId), startedAt: draft.startedAt || now,
    counts: { ...draft.counts }, behavior: [...draft.behavior], notes: (draft.notes || "").trim(), pins: (draft.pins || []).map(p => ({ ...p })),
    createdAt: old ? old.createdAt : now, updatedAt: now, v: 1 };
  h.moon = moonOf(h.startedAt);
  const rec = {}; HUNT_FIELDS.forEach(f => { if (h[f] !== undefined) rec[f] = h[f]; });
  if (!(await put("hunts", rec))) return;
  hunts = hunts.filter(x => x.id !== rec.id); hunts.push(rec);
  const s = sawLine(rec.counts);
  toast(old ? "Changes saved" : `Hunt saved${s ? " · " + s : ""}`);
  if (old && stash) { draft = stash; stash = null; kvDel("draftStash"); } else draft = blank();
  kvSet("draft", draft);
  renderForm(); renderList(); $("#viewHunt").scrollTo({ top: 0 });
  if (LAND) showTab("map");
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
  return [h.tempF != null ? h.tempF + "°F" : "", h.windDir != null ? "Wind " + dirName(h.windDir) : "", label(WIND, h.wind), label(SKY, h.sky), h.precip && h.precip !== "dry" ? label(PRECIP, h.precip) : "",
    (h.behavior || []).map(k => label(BEHAVIOR, k)).join(", ")].filter(Boolean).join(" · ");
}
function renderList() {
  const v = $("#viewList"), list = [...hunts].sort((a, b) => b.startedAt - a.startedAt);
  if (!list.length) { v.innerHTML = `<div class="listtop"><b>History</b></div><div class="listempty">No hunts saved yet. Log your first sit on the Hunt tab.</div>`; return; }
  v.innerHTML = `<div class="listtop"><b>History</b><small>${list.length} ${list.length === 1 ? "hunt" : "hunts"}</small></div>` + list.map(h => {
    const s = sawLine(h.counts || {});
    return `<button type="button" class="hitem" data-id="${esc(h.id)}"><span class="r1"><b>${esc(standName(h.standId) || h.standName)}</b><time>${esc(fmtWhen(h.startedAt))}</time></span>
      <span class="saw${s ? "" : " none"}">${esc(s || "Nothing seen")}</span>${huntLine2(h) ? `<span class="l2">${esc(huntLine2(h))}</span>` : ""}</button>`;
  }).join("");
}
$("#viewList").addEventListener("click", e => { const b = e.target.closest(".hitem"); if (!b) return; if (LAND) showHuntOnMap(b.dataset.id); else openHunt(b.dataset.id); });

function openHunt(id) {
  const h = hunts.find(x => x.id === id); if (!h) return;
  const row = (k, v) => v ? `<dt>${k}</dt><dd>${esc(v)}</dd>` : "";
  const sh = sheet(`<div class="sheet-head"><div class="grab"></div><h3>${esc(standName(h.standId) || h.standName)}</h3><div class="sub">${esc(fmtWhen(h.startedAt))} · ${esc(sitPart(h.startedAt))}</div></div>
    <div class="sheet-body"><dl class="kv">${row("Saw", sawLine(h.counts || {}) || "Nothing")}${row("Temperature", h.tempF != null ? h.tempF + "°F" : "")}${row("Wind from", h.windDir != null ? dirName(h.windDir) : "")}${row("Wind", label(WIND, h.wind))}
      ${row("Sky", label(SKY, h.sky))}${row("Precip", label(PRECIP, h.precip))}${row("Behavior", (h.behavior || []).map(k => label(BEHAVIOR, k)).join(", "))}
      ${row("Moon", h.moon ? `${h.moon.name}, ${h.moon.lit}% lit` : "")}${row("Notes", h.notes)}</dl></div>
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
  hunts = hunts.filter(x => x.id !== h.id); renderList(); renderStatus(); toast("Hunt deleted");
  if (draft.id === h.id) cancelEdit();
  return true;
}
function editHunt(h) {
  if (!draft.id) { stash = hasData(draft) ? draft : null; if (stash) kvSet("draftStash", stash); }
  draft = { id: h.id, standId: h.standId, startedAt: h.startedAt, counts: { buck: 0, doe: 0, coyote: 0, turkey: 0, ...h.counts }, windDir: h.windDir ?? null, tempF: h.tempF ?? null,
    sky: h.sky || null, wind: h.wind || null, precip: h.precip || null, behavior: [...(h.behavior || [])], notes: h.notes || "", pins: (h.pins || []).map(p => ({ ...p })) };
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
    renderStands();
  }
  sh.querySelector("#newStand").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); add(); } });
  sh.addEventListener("change", async e => {
    const row = e.target.closest(".standed[data-id]"); if (!row) return;
    const s = stands.find(x => x.id === row.dataset.id), name = e.target.value.trim(); err("");
    if (!name || [...stands, ON_FOOT].some(x => x !== s && x.name.toLowerCase() === name.toLowerCase())) { e.target.value = s.name; return err(name ? "That name is taken." : "A stand needs a name."); }
    s.name = name; await put("stands", s); renderStands(); renderList();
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
      renderStands();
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
      <div class="pb-chips">${ANIMALS.map(a => `<button type="button" class="chip pchip" data-k="${a.k}" aria-pressed="${pinAnimal === a.k}"><i style="background:${PIN_STYLE[a.k].c}">${PIN_STYLE[a.k].t}</i>${a.t}</button>`).join("")}</div>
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
    <span class="mc-saw${s ? "" : " none"}">${esc(s || "Nothing seen")}</span>${l2 ? `<span class="mc-l2">${esc(l2)}</span>` : ""}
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
  renderMap(); showTab("map"); renderStands(); renderPinLine(); renderList();
  toast(`Land map loaded · ${keys.size} ${keys.size === 1 ? "stand" : "stands"}`);
}
$("#mapMenu").addEventListener("click", () => {
  const n = stands.filter(s => s.x != null).length;
  const sh = sheet(`<div class="sheet-head"><div class="grab"></div><h3>Land map</h3><div class="sub">${esc(LAND.name)} · ${n} ${n === 1 ? "stand" : "stands"} on the map${LAND.builtAt ? " · made " + esc(LAND.builtAt) : ""}</div></div>
    <div class="sheet-body">${LAND.aerial ? `<p class="muted">Photo view: ${esc(LAND.aerial.src || "aerial photo")} imagery, packed into the map file.</p>` : ""}<p class="muted">The map is stored on this phone only; nothing about the land is sent anywhere. When you're sent an updated map (new or moved stands), load it here. Your saved hunts aren't touched.</p></div>
    <div class="sheet-foot"><button type="button" class="btn btn-ghost" data-a="close">Close</button><button type="button" class="btn btn-save" data-a="replace">Load a new land map</button></div>`);
  sh.addEventListener("click", e => { const a = e.target.closest("[data-a]")?.dataset.a; if (a === "close") closeSheet(); if (a === "replace") { closeSheet(); $("#landFile").click(); } });
});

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
  $("#viewMap").hidden = t !== "map"; $("#viewHunt").hidden = t !== "hunt"; $("#viewList").hidden = t !== "list";
  $("#tabMap").setAttribute("aria-selected", t === "map"); $("#tabHunt").setAttribute("aria-selected", t === "hunt"); $("#tabList").setAttribute("aria-selected", t === "list");
  if (t === "map") { renderMarkers(); renderMapTop(); applyView(); }
  if (t === "hunt") { const u = userTape, ut = userTemp; setTape(draft.windDir ?? 0); setTemp(draft.tempF ?? TSTART); userTape = u; userTemp = ut; renderCounters(); renderPinLine(); renderStands(); }
  if (t === "list") renderList();
}
$("#tabMap").addEventListener("click", () => showTab("map"));
$("#tabHunt").addEventListener("click", () => showTab("hunt"));
$("#tabList").addEventListener("click", () => showTab("list"));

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
})();
