// Random clip-drop pushes (Martin only, approved 2026-12-11).
// CANCELLED by Martin on 2026-12-14, the same day they launched,
// after he never saw a notification. CLIP_DROPS_ENABLED is false and
// api/remind.js no longer calls this tick. Do not restart unless
// Martin asks. The pool and full-screen clip view remain in place.
//
// Three drops a day at random Toronto times between 9:00 AM and
// 9:00 PM, at least ~2 hours apart, picked fresh each day. The day's
// slots and which ones already fired live in the Firestore challenge
// doc under `clipDrop` ({ date, slots, sent } — slots/sent are CSVs of
// minutes after midnight), so calling this any number of times is safe:
// each slot sends at most one push, to Martin only, never Karine.
//
// Former trigger: api/remind.js used to run this tick from the
// workout-reminder-tick hook. That call was removed on cancellation,
// and the standalone endpoint is gated off above, so neither route
// can send a drop while CLIP_DROPS_ENABLED is false.
//
// ?test=1 sends exactly ONE test push, ever: a Firestore marker
// (clipDropTest) is written before sending, so the public endpoint
// can't be used to spam Martin afterwards.

import { motivationPicFor, pushIconFor } from './motivation-pics.js';

const FIREBASE_API_KEY = 'AIzaSyDHDC1i4szCTjII6s6WS2ejt1kCr9hoH_Y';
const PROJECT_ID = 'couples-reps-arena';
const DOC_PATH = 'challenges/martin_karine_arena';
const ONESIGNAL_APP_ID = '59358996-6bd7-4ac5-b9b3-4edf22d8f85e';
const SITE_URL = 'https://couples-workout-challenge2.vercel.app';
const docUrl = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/${DOC_PATH}`;

const CLIP_DROPS_ENABLED = false;
const DAY_START = 9 * 60;   // 9:00 AM Toronto
const DAY_END = 21 * 60;    // 9:00 PM Toronto
const MIN_GAP = 120;        // at least ~2 hours between drops
const DROPS_PER_DAY = 3;
// A slot can still fire this long after its time (covers a late poll);
// after that it's marked skipped so drops never bunch up late.
const GRACE_MIN = 45;

// Fallback copy of public/clipdrop/pool.json (fetched live below, this
// only covers a fetch failure). Keep the two in sync. Diana waking is
// Martin's top clip (rated 9) and carries double weight.
const FALLBACK_POOL = [
  { src: '/welcome/alley-snake-wave.mp4', weight: 1 },
  { src: '/welcome/alley-snake-wave2.mp4', weight: 1 },
  { src: '/welcome/alley-snake-urgent2.mp4', weight: 1 },
  { src: '/welcome/alley-snake-clap2.mp4', weight: 1 },
  { src: '/welcome/alley-blonde-wave.mp4', weight: 1 },
  { src: '/welcome/alley-brunette-wave.mp4', weight: 1 },
  { src: '/welcome/alley-brunette-clap.mp4', weight: 1 },
  { src: '/welcome/alley-brunette-urgent.mp4', weight: 1 },
  { src: '/welcome/alley-brunette-sad.mp4', weight: 1 },
  { src: '/clipdrop/diana-waking.mp4', weight: 2 },
  { src: '/clipdrop/diana-idle.mp4', weight: 1 },
  { src: '/clipdrop/diana-talking.mp4', weight: 1 },
];

const LINES = [
  'A little clip drop for you, Sir 😏 Tap to watch.',
  'Psst… one of your girls has something for you 🎬',
  'Clip drop! Tap, watch, tap again to shuffle 💋',
  'Just for you, Sir — a quick clip break 😘',
  'She missed you. Tap to say hi back 🎬',
  'Random clip, zero reps required. Tap in, Sir 😏',
  'Your afternoon treat is ready 🎬 Tap to open.',
  'One clip, coming right up. Tap me, Sir 💋',
];

// Same Toronto clock as api/remind.js (duplicated to avoid a circular
// import — remind.js calls runClipDropTick from here).
function torontoNow(d = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  });
  const p = Object.fromEntries(fmt.formatToParts(d).map(x => [x.type, x.value]));
  const hour = Number(p.hour) % 24;
  return { date: `${p.year}-${p.month}-${p.day}`, hour, minute: Number(p.minute), mins: hour * 60 + Number(p.minute) };
}

const pad = n => String(n).padStart(2, '0');
const label = s => `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;

// Pick today's drop times: random in [earliest, DAY_END], sorted, at
// least MIN_GAP apart. If the day is already partly gone when the plan
// is first made, earliest moves up and fewer drops fit (the plan is
// normally made on the first tick of the morning, so all 3 fit).
export function pickSlots(earliest) {
  if (earliest > DAY_END) return [];
  const count = Math.min(DROPS_PER_DAY, Math.floor((DAY_END - earliest) / MIN_GAP) + 1);
  for (let attempt = 0; attempt < 2000; attempt++) {
    const slots = Array.from({ length: count },
      () => earliest + Math.floor(Math.random() * (DAY_END - earliest + 1))).sort((a, b) => a - b);
    if (slots.every((s, i) => i === 0 || s - slots[i - 1] >= MIN_GAP)) return slots;
  }
  // Practically unreachable; even spacing as a safe fallback.
  return Array.from({ length: count }, (_, i) => earliest + i * MIN_GAP);
}

function pickClip(clips) {
  const total = clips.reduce((a, c) => a + (c.weight || 1), 0);
  let r = Math.random() * total;
  for (const c of clips) {
    r -= c.weight || 1;
    if (r <= 0) return c.src;
  }
  return clips[clips.length - 1].src;
}

async function loadPool() {
  try {
    const r = await fetch(`${SITE_URL}/clipdrop/pool.json`, { cache: 'no-store' });
    if (r.ok) {
      const pool = await r.json();
      if (Array.isArray(pool.clips) && pool.clips.length) return pool.clips;
    }
  } catch { /* fall through to the built-in copy */ }
  return FALLBACK_POOL;
}

async function patchFields(fields) {
  const mask = Object.keys(fields).map(k => `updateMask.fieldPaths=${k}`).join('&');
  const r = await fetch(`${docUrl}?key=${FIREBASE_API_KEY}&${mask}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  return r.ok;
}

const stateFields = (date, slots, sent) => ({
  clipDrop: {
    mapValue: {
      fields: {
        date: { stringValue: date },
        slots: { stringValue: slots.join(',') },
        sent: { stringValue: sent.join(',') },
      },
    },
  },
});

async function sendClipPush() {
  const clip = pickClip(await loadPool());
  const body = LINES[Math.floor(Math.random() * LINES.length)];
  const title = '🎬 Clip drop';
  const url = `${SITE_URL}/?clip=${encodeURIComponent(clip)}`;
  const r = await fetch('https://api.onesignal.com/notifications', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Basic ${process.env.ONESIGNAL_REST_API_KEY}` },
    body: JSON.stringify({
      app_id: ONESIGNAL_APP_ID, include_external_user_ids: ['martin'],
      headings: { en: title }, contents: { en: body }, url,
      data: { notif: 'clipdrop', title, msg: body, clip },
      chrome_web_image: motivationPicFor('martin'), big_picture: motivationPicFor('martin'),
      chrome_web_icon: pushIconFor('martin'), large_icon: pushIconFor('martin'),
    }),
  });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, clip, recipients: data.recipients, id: data.id, errors: data.errors };
}

// One tick. `fields` may carry the already-read challenge doc fields
// (api/remind.js passes them to save a second Firestore read).
export async function runClipDropTick({ dryRun = false, test = false, now = new Date(), fields = null } = {}) {
  const t = torontoNow(now);
  const base = { date: t.date, time: label(t.mins) };
  if (!CLIP_DROPS_ENABLED) {
    return { ...base, disabled: true, skipped: 'clip drops cancelled by Martin 2026-12-14' };
  }
  // Outside the drop window (with a little room to make the day's plan
  // just before 9 AM), do nothing and don't even read Firestore — the
  // reminder hook calls in around the clock.
  if (!dryRun && !test && (t.mins < DAY_START - 5 || t.mins > DAY_END + GRACE_MIN)) {
    return { ...base, skipped: 'outside clip-drop hours' };
  }
  if (!fields) {
    const docRes = await fetch(`${docUrl}?key=${FIREBASE_API_KEY}`);
    if (!docRes.ok) return { ...base, error: 'Could not read challenge data', status: 502 };
    fields = (await docRes.json()).fields || {};
  }

  if (test) {
    if (dryRun) return { ...base, test: 'would send one test push to Martin' };
    if (fields.clipDropTest?.stringValue) {
      return { ...base, test: 'already sent', sentOn: fields.clipDropTest.stringValue };
    }
    if (!process.env.ONESIGNAL_REST_API_KEY) return { ...base, error: 'Push not configured on server', status: 500 };
    // Marker first, so the one test can never become two.
    await patchFields({ clipDropTest: { stringValue: t.date } });
    const push = await sendClipPush();
    await patchFields({
      clipDropLastPush: {
        stringValue: JSON.stringify({ at: `${t.date} ${label(t.mins)}`, slot: 'test', ...push }),
      },
    });
    return { ...base, test: 'sent', push };
  }

  const saved = fields.clipDrop?.mapValue?.fields || {};
  let slots, sent;
  if (saved.date?.stringValue === t.date && saved.slots?.stringValue !== undefined) {
    slots = saved.slots.stringValue.split(',').filter(Boolean).map(Number);
    sent = (saved.sent?.stringValue || '').split(',').filter(Boolean).map(Number);
  } else {
    slots = pickSlots(Math.max(DAY_START, t.mins + 5));
    sent = [];
    if (!dryRun) await patchFields(stateFields(t.date, slots, sent));
  }

  const due = slots.filter(s => s <= t.mins && t.mins - s <= GRACE_MIN && !sent.includes(s));
  const expired = slots.filter(s => t.mins - s > GRACE_MIN && !sent.includes(s));
  const result = {
    ...base, slots: slots.map(label), sent: sent.map(label),
    due: due.map(label), expired: expired.map(label),
  };
  if (dryRun) return result;
  if (!due.length && !expired.length) return result;
  if (due.length && !process.env.ONESIGNAL_REST_API_KEY) {
    return { ...result, error: 'Push not configured on server', status: 500 };
  }
  // Record fired + expired slots BEFORE sending, so overlapping ticks
  // can't double-send (same pattern as reminderSlots).
  const newSent = [...sent, ...expired, ...(due.length ? [due[0]] : [])].sort((a, b) => a - b);
  await patchFields(stateFields(t.date, slots, newSent));
  result.sent = newSent.map(label);
  if (due.length) {
    result.push = await sendClipPush();
    // Record what OneSignal said (2026-12-14: Martin didn't see the
    // first drop and there was no delivery evidence to check).
    await patchFields({
      clipDropLastPush: {
        stringValue: JSON.stringify({ at: `${t.date} ${label(t.mins)}`, slot: label(due[0]), ...result.push }),
      },
    });
  }
  return result;
}

export default async function handler(req, res) {
  const out = await runClipDropTick({
    dryRun: req.query.dryRun === '1',
    test: req.query.test === '1',
  });
  res.setHeader('Cache-Control', 'no-store');
  return res.status(out.status || 200).json(out);
}
