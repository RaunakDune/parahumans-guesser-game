// Anonymous, cookieless counts through GoatCounter (https://www.goatcounter.com).
//
// Page visits are counted by GoatCounter's own script in index.html. This module adds
// game events for daily and archive files (not practice), each sent once per
// player per file:
//
//   lineup-12-finished          solved or revealed
//   lineup-12-solved            identified the subject
//   lineup-12-solved-in-5       ...in exactly 5 guesses (readable in the dashboard)
//   lineup-12-within-8          ...in 8 guesses or fewer
//   lineup-12-sum-1, -sum-4     the guess count split into powers of two (5 = 4 + 1),
//                               so the site can add up exactly how many guesses solvers used
//   lineup-12-revealed          gave up with the Reveal answer button
//   lineup-12-revealed-after-9
//   power-12-finished / -solved / -solved-in-3 / -failed
//   lineup-12-shared, power-12-shared
//
// GoatCounter's public counter endpoint (enable "Allow adding visitor counts on your
// website" in the GoatCounter settings) lets the page read these totals back to show
// players how everyone else did. Its numbers are cached for a few hours.

const SITE = "https://ronindune.goatcounter.com";
const SUM_BITS = 7;            // guess counts up to 127 add up exactly

// GoatCounter accepts at most 4 events a second from one visitor and silently drops the rest, and
// a solved Lineup sends up to 11. So events wait in a line and leave one at a time. The line is
// saved, so events still waiting when the page closes go out on the next visit.
const SEND_EVERY = 400;        // ms
const GIVE_UP_AFTER = 25;      // turns without GoatCounter's script (ad blockers): drop the line
const QUEUE_KEY = "wormdle:events";
const QUEUE_MAX = 100;

let unsaved = [];              // used only where storage is blocked
let timer = null;
let waited = 0;

function readQueue() {
  try {
    const list = JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
    return Array.isArray(list) ? list.filter((x) => typeof x === "string") : [];
  } catch { return unsaved; }
}
function writeQueue(list) {
  unsaved = list;
  try {
    if (list.length) localStorage.setItem(QUEUE_KEY, JSON.stringify(list));
    else localStorage.removeItem(QUEUE_KEY);
  } catch { /* storage blocked: the line lives in memory */ }
}

function send(path) {
  writeQueue([...readQueue(), path].slice(-QUEUE_MAX));
  start();
}

function start() { if (!timer) timer = setInterval(sendNext, SEND_EVERY); }
function stop() { clearInterval(timer); timer = null; waited = 0; }

function sendNext() {
  const queue = readQueue();
  if (!queue.length) { stop(); return; }
  const gc = window.goatcounter;
  if (!gc || typeof gc.count !== "function") {
    if (++waited > GIVE_UP_AFTER) { writeQueue([]); stop(); }
    return;
  }
  const path = queue.shift();
  writeQueue(queue);           // taken off first, so it can never be sent twice
  try { gc.count({ path, title: path, event: true }); } catch { /* never let counting break the game */ }
}

/** Call once at startup: sends anything left over from the last visit. */
export function resumeEvents() { if (readQueue().length) start(); }

function prefix(mode, number, edition) {
  // Schedule edition 2 is the one that was live when tracking started; later re-draws
  // reuse puzzle numbers, so they get their own names.
  return `${edition > 2 ? `e${edition}-` : ""}${mode}-${number}`;
}

/** Call when a daily file ends. Sends its events once; remembers that in progress.t. */
export function trackFinish(puzzle, edition) {
  const { mode, number, progress, kind } = puzzle;
  if (kind === "practice" || progress.t) return;   // daily and archive files, once per player per file
  progress.t = 1;
  const p = prefix(mode, number, edition);
  const n = progress.g.length;
  send(`${p}-finished`);
  if (progress.won) {
    send(`${p}-solved`);
    send(`${p}-solved-in-${n}`);
    if (mode === "lineup") {
      if (n <= 8) send(`${p}-within-8`);
      for (let b = 0; b < SUM_BITS; b++) if (Math.min(n, 2 ** SUM_BITS - 1) & (1 << b)) send(`${p}-sum-${1 << b}`);
    }
  } else if (progress.revealed) {
    send(`${p}-revealed`);
    send(`${p}-revealed-after-${n}`);
  } else {
    send(`${p}-failed`);
  }
}

/** Call when the player presses Share on a daily file. Counted once per file. */
export function trackShare(puzzle, edition) {
  const { mode, number, progress, kind } = puzzle;
  if (kind === "practice" || progress.s) return;
  progress.s = 1;
  send(`${prefix(mode, number, edition)}-shared`);
}

// ---------------------------------------------------------------- reading totals back

const cache = new Map();

async function readCount(path) {
  const res = await fetch(`${SITE}/counter/${encodeURIComponent(path)}.json`);
  if (res.status === 404) return 0;                 // nobody has sent this event yet
  if (!res.ok) throw new Error(`counter ${res.status}`);
  const body = await res.json();
  return Number(String(body.count ?? "0").replace(/\D/g, "")) || 0;   // "1,234" -> 1234
}

// Up to this file, events were sent all at once and GoatCounter dropped the later ones, so the
// "sum" events are far too low. Those files are worked out from "solved-in-N" instead, which was
// sent early enough to survive. (No solver of those files needed more than about 25 guesses.)
const LAST_FILE_WITHOUT_SUMS = 66;
const MAX_LISTED = 30;

async function fromSums(p) {
  const bits = Array.from({ length: SUM_BITS }, (_, b) => 1 << b);
  const [solved, within8, ...sums] = await Promise.all(
    [`${p}-solved`, `${p}-within-8`, ...bits.map((v) => `${p}-sum-${v}`)].map(readCount));
  return { within8, average: solved ? sums.reduce((acc, c, i) => acc + c * bits[i], 0) / solved : null };
}

async function fromGuessCounts(p) {
  const counts = await Promise.all(Array.from({ length: MAX_LISTED }, (_, i) => readCount(`${p}-solved-in-${i + 1}`)));
  const solved = counts.reduce((a, c) => a + c, 0);
  return {
    within8: counts.slice(0, 8).reduce((a, c) => a + c, 0),
    average: solved ? counts.reduce((a, c, i) => a + c * (i + 1), 0) / solved : null,
  };
}

/** How every agent did on a Lineup file: { finished, within8, average }. Resolves to null if the
 *  numbers can't be read or fewer than minPlayers have finished. */
export function lineupRecord(number, edition, minPlayers) {
  const key = `${number}:${edition}`;
  if (!cache.has(key)) {
    const p = prefix("lineup", number, edition);
    cache.set(key, readCount(`${p}-finished`).then(async (finished) => {
      if (finished < minPlayers) return null;
      return { finished, ...await (number <= LAST_FILE_WITHOUT_SUMS ? fromGuessCounts(p) : fromSums(p)) };
    }).catch(() => null));
  }
  return cache.get(key);
}
