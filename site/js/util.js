// Small helpers shared by the game. No dependencies.

/** Accent-, case- and punctuation-insensitive key, matching scripts/build_data.py */
export function fold(text) {
  return String(text || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/** h("p", {class: "x", onclick: fn}, "text", childNode) */
export function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === false || value == null) continue;
    if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2), value);
    else if (key === "class") node.className = value;
    else if (key === "style") Object.assign(node.style, value);   // an object: the security policy blocks style="" text
    else node.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

// ---------------------------------------------------------------- storage
const KEY = "parahumandle:v1";   // storage key kept from the game's first name so saved progress carries over
let memory = {};

const isObject = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);

function readSaved() {
  let raw = null;
  try {
    raw = window.localStorage.getItem(KEY);
    if (!raw) return {};
    const data = JSON.parse(raw);
    if (isObject(data)) return data;
  } catch { /* unreadable: handled below */ }
  // Damaged data: start clean, but keep a copy so it could still be recovered by hand.
  if (raw) try { window.localStorage.setItem(`${KEY}:damaged`, raw); } catch {}
  return {};
}

// The further along of two saves of the same file: finished beats unfinished, then more guesses.
// On a tie, `a` wins.
function furtherAlong(a, b) {
  if (!isObject(a) || !Array.isArray(a.g)) return b;
  if (!isObject(b) || !Array.isArray(b.g)) return a;
  const rank = (p) => (p.done ? 2e6 : 0) + (p.done && p.onDay ? 1e6 : 0) + p.g.length;
  const best = rank(b) > rank(a) ? b : a;
  for (const flag of ["t", "s", "powerShown"]) if (a[flag] || b[flag]) best[flag] ||= a[flag] || b[flag];
  return best;
}

/** Combine two saves without losing a result from either. Settings come from `main`. */
export function mergeSaves(main, other) {
  const out = { ...other, ...main };
  if ((main.edition || 1) !== (other.edition || 1)) {
    // Results from an older set of answers don't count any more.
    const newer = (main.edition || 1) > (other.edition || 1) ? main : other;
    return { ...out, edition: newer.edition, progress: newer.progress || {} };
  }
  out.progress = {};
  for (const mode of new Set([...Object.keys(other.progress || {}), ...Object.keys(main.progress || {})])) {
    const a = main.progress?.[mode] || {}, b = other.progress?.[mode] || {};
    out.progress[mode] = {};
    for (const n of new Set([...Object.keys(b), ...Object.keys(a)])) out.progress[mode][n] = furtherAlong(a[n], b[n]);
  }
  for (const flag of ["spoilersOk", "betaNoticeSeen"]) if (main[flag] || other[flag]) out[flag] = true;
  out.corrections = [...new Set([...(other.corrections || []), ...(main.corrections || [])])];
  if ((other.newsSeen || "") > (main.newsSeen || "")) out.newsSeen = other.newsSeen;
  return out;
}

export const store = {
  key: KEY,
  load() { memory = readSaved(); return memory; },
  /** Saves, first folding in anything another open tab has saved since. */
  save() { memory = mergeSaves(memory, readSaved()); this.write(); },
  /** Saves exactly what is in memory: for when results are being cleared on purpose. */
  write() {
    try { window.localStorage.setItem(KEY, JSON.stringify(memory)); } catch { /* private mode: keep in memory */ }
  },
  /** Picks up what another tab saved. */
  sync() { memory = mergeSaves(readSaved(), memory); },
  /** Folds a restored backup into the results here. */
  add(backup) { memory = mergeSaves(memory, backup); this.save(); },
  get data() { return memory; },
};

// ---------------------------------------------------------------- backup code
const BACKUP_PREFIX = "WORMDLE1.";

export function backupCode() {
  const { progress, edition, agent, corrections } = memory;
  const bytes = new TextEncoder().encode(JSON.stringify({ progress, edition, agent, corrections }));
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return BACKUP_PREFIX + btoa(binary);
}

/** Reads a backup code, keeping only what a real save can contain. Returns null if it isn't one. */
export function readBackup(text) {
  const code = String(text || "").replace(/\s+/g, "");
  if (!code.startsWith(BACKUP_PREFIX)) return null;
  try {
    const bytes = Uint8Array.from(atob(code.slice(BACKUP_PREFIX.length)), (c) => c.charCodeAt(0));
    const raw = JSON.parse(new TextDecoder().decode(bytes));
    if (!isObject(raw)) return null;
    const out = { edition: Number(raw.edition) || 1, progress: {}, corrections: [] };
    if (Number.isInteger(raw.agent) && raw.agent >= 1000 && raw.agent <= 9999) out.agent = raw.agent;
    if (Array.isArray(raw.corrections)) out.corrections = raw.corrections.filter((x) => typeof x === "string");
    for (const mode of ["lineup", "power"]) {
      out.progress[mode] = {};
      for (const [n, p] of Object.entries(raw.progress?.[mode] || {})) {
        if (!/^[1-9]\d{0,4}$/.test(n) || !isObject(p) || !Array.isArray(p.g)) continue;
        const clean = { g: p.g.filter((id) => typeof id === "string"), done: Boolean(p.done), won: Boolean(p.won), onDay: Boolean(p.onDay) };
        for (const flag of ["revealed", "powerShown"]) if (p[flag]) clean[flag] = true;
        for (const flag of ["t", "s"]) if (p[flag]) clean[flag] = 1;
        out.progress[mode][n] = clean;
      }
    }
    return out;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- schedule
const SCHEDULE_KEY = new TextEncoder().encode("brockton-bay");

export function decodeId(token) {
  try {
    const bytes = Uint8Array.from(atob(token), (c) => c.charCodeAt(0));
    const plain = bytes.map((b, i) => b ^ SCHEDULE_KEY[i % SCHEDULE_KEY.length]);
    return new TextDecoder().decode(plain);
  } catch {
    return "";
  }
}

/** Stable small hash for fallbacks. */
export function hash(text) {
  let x = 2166136261;
  for (let i = 0; i < text.length; i++) {
    x ^= text.charCodeAt(i);
    x = Math.imul(x, 16777619);
  }
  return x >>> 0;
}

// ---------------------------------------------------------------- dates
const DAY = 86400000;

/** Today's game date as a UTC-midnight timestamp. offsetMinutes null = the player's own calendar date,
 *  so the new puzzle arrives at their local midnight; a number = a fixed zone for everyone. */
export function gameDay(offsetMinutes, now = Date.now()) {
  if (offsetMinutes == null) {
    const local = new Date(now);
    return Date.UTC(local.getFullYear(), local.getMonth(), local.getDate());
  }
  const shifted = new Date(now + offsetMinutes * 60000);
  return Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
}

export function puzzleNumberFor(launchIso, offsetMinutes, now = Date.now()) {
  const launch = Date.parse(launchIso + "T00:00:00Z");
  return Math.max(1, Math.floor((gameDay(offsetMinutes, now) - launch) / DAY) + 1);
}

export function dateOfPuzzle(launchIso, number) {
  return new Date(Date.parse(launchIso + "T00:00:00Z") + (number - 1) * DAY);
}

export function shortDate(date) {
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
}

export function msUntilReset(offsetMinutes, now = Date.now()) {
  if (offsetMinutes == null) {
    const local = new Date(now);
    return new Date(local.getFullYear(), local.getMonth(), local.getDate() + 1) - now;   // DST-safe
  }
  return gameDay(offsetMinutes, now) + DAY - (now + offsetMinutes * 60000);
}

export function formatCountdown(ms) {
  const total = Math.max(0, Math.round(ms / 60000));
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return hours ? `${hours}h ${String(minutes).padStart(2, "0")}m` : `${minutes}m`;
}
