// Escalating daily reminders (Martin, 2026-12-11).
//
// For BOTH players, on any day that isn't one of their rest days, while
// they have fewer than 50 reps logged today (all exercises count, same
// as the app's totals):
//   11 AM – 5 PM Toronto: one reminder every hour (11, 12, 1, 2, 3, 4)
//   5 PM – 9 PM Toronto:  one reminder every half hour (5:00 … 9:00)
//   Nothing after 9 PM. Reaching 50 stops it for the day.
// Each message says how many reps are left and gets more urgent as the
// evening goes on. This replaces the old 6 PM "no reps yet" reminder.
//
// WHY A PUBLIC ENDPOINT: Vercel Hobby only allows 2 once-daily crons, so
// something outside Vercel (Muse polls it every few minutes) calls
// /api/remind. It needs no secret because it is safe to call any number
// of times: each player gets at most ONE push per schedule slot (the
// last slot sent is stored in Firestore under reminderSlots), and it
// never sends outside the schedule. ?dryRun=1 reports without sending.

import { motivationPicFor, pushIconFor } from './motivation-pics.js';

const FIREBASE_API_KEY = 'AIzaSyDHDC1i4szCTjII6s6WS2ejt1kCr9hoH_Y';
const PROJECT_ID = 'couples-reps-arena';
const DOC_PATH = 'challenges/martin_karine_arena';
const ONESIGNAL_APP_ID = '59358996-6bd7-4ac5-b9b3-4edf22d8f85e';
const SITE_URL = 'https://couples-workout-challenge2.vercel.app/';
export const DAILY_TARGET = 50;
const docUrl = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/${DOC_PATH}`;

// Schedule slots as minutes after midnight, Toronto time.
const SLOTS = [];
for (let h = 11; h < 17; h++) SLOTS.push(h * 60);          // hourly 11–4
for (let m = 17 * 60; m <= 21 * 60; m += 30) SLOTS.push(m); // half-hourly 5–9
// A slot can still fire this long after its start (covers a late poll).
const GRACE_MIN = 25;

export function torontoNow(d = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  });
  const p = Object.fromEntries(fmt.formatToParts(d).map(x => [x.type, x.value]));
  const hour = Number(p.hour) % 24;
  return { date: `${p.year}-${p.month}-${p.day}`, hour, minute: Number(p.minute), mins: hour * 60 + Number(p.minute) };
}

// The slot that is due right now, or null between slots / outside hours.
export function currentSlot(mins) {
  let due = null;
  for (const s of SLOTS) if (s <= mins && mins - s < GRACE_MIN) due = s;
  return due;
}

const pad = n => String(n).padStart(2, '0');
const slotLabel = s => `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;

function messageFor(p, left, done, slotMins, opp, oppToday) {
  const zero = done === 0;
  const what = zero ? `no reps yet today` : `${done} done, ${left} to go`;
  const oppBit = oppToday >= DAILY_TARGET ? ` ${opp} already did ${oppToday} today.` : '';
  if (slotMins < 14 * 60) {
    return { title: zero ? '💪 Time to get your reps in' : `💪 ${left} reps to go today`,
      body: `Hey ${p}, ${what}. Knock out a set when you can.${oppBit}` };
  }
  if (slotMins < 17 * 60) {
    return { title: zero ? '⏰ Still no reps today' : `⏰ ${left} reps left`,
      body: `${p}, ${what}. Don't leave it all for tonight.${oppBit}` };
  }
  if (slotMins < 19 * 60) {
    return { title: zero ? '⚠️ Zero reps — evening already' : `⚠️ ${left} reps left — evening already`,
      body: `${p}, ${what}. One set now and you're most of the way there.${oppBit}` };
  }
  if (slotMins < 21 * 60) {
    return { title: zero ? '🚨 Zero reps — running out of time' : `🚨 ${left} reps — running out of time`,
      body: `${p}, ${what}. Get down and do them now. Reminders every 30 min until 9 PM.${oppBit}` };
  }
  return { title: zero ? '🚨 LAST CALL — zero reps' : `🚨 LAST CALL — ${left} reps`,
    body: `${p}, last reminder tonight: ${what}. Ten minutes. Go!${oppBit}` };
}

async function sendPush(externalId, title, body) {
  const pic = motivationPicFor(externalId);
  const url = `${SITE_URL}?notif=reminder&title=${encodeURIComponent(title)}&msg=${encodeURIComponent(body)}`;
  const r = await fetch('https://api.onesignal.com/notifications', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Basic ${process.env.ONESIGNAL_REST_API_KEY}` },
    body: JSON.stringify({
      app_id: ONESIGNAL_APP_ID, include_external_user_ids: [externalId],
      headings: { en: title }, contents: { en: body }, url,
      data: { notif: 'reminder', title, msg: body },
      chrome_web_image: pic, big_picture: pic,
      chrome_web_icon: pushIconFor(externalId), large_icon: pushIconFor(externalId),
    }),
  });
  return r.ok;
}

// Backup snapshot (2026-12-14, after the doc was found wiped to just
// that day's entries): every tick copies history/scores/weeklyWins/
// restDays to challenges/martin_karine_arena_backup — but ONLY when
// the live history is at least as long as the backup's, so a wipe can
// never overwrite the last good copy. Restore is manual from that doc.
const BACKUP_URL = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/challenges/martin_karine_arena_backup`;
async function backupSnapshot(fields, date) {
  try {
    const count = (fields.history?.arrayValue?.values || []).length;
    if (!count) return;
    const cur = await fetch(`${BACKUP_URL}?key=${FIREBASE_API_KEY}`);
    if (cur.ok) {
      const bf = (await cur.json()).fields || {};
      const backupCount = Number(bf.backupCount?.integerValue || 0);
      if (count < backupCount) return; // live doc shrank — keep backup
    }
    const keep = {};
    for (const k of ['history', 'scores', 'weeklyWins', 'restDays']) {
      if (fields[k]) keep[k] = fields[k];
    }
    keep.backupDate = { stringValue: date };
    keep.backupCount = { integerValue: String(count) };
    const mask = Object.keys(keep).map(k => `updateMask.fieldPaths=${k}`).join('&');
    await fetch(`${BACKUP_URL}?key=${FIREBASE_API_KEY}&${mask}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: keep }),
    });
  } catch { /* backup must never break reminders */ }
}

// Reads the challenge doc, works out who needs a reminder for the due
// slot, sends (unless dryRun) and records the slot per player.
export async function runReminderTick({ dryRun = false, now = new Date() } = {}) {
  const t = torontoNow(now);
  const slot = currentSlot(t.mins);
  const docRes = await fetch(`${docUrl}?key=${FIREBASE_API_KEY}`);
  if (!docRes.ok) return { error: 'Could not read challenge data', status: 502 };
  const fields = (await docRes.json()).fields || {};
  if (!dryRun) await backupSnapshot(fields, t.date);

  const todayReps = { Martin: 0, Karine: 0 };
  (fields.history?.arrayValue?.values || []).forEach(v => {
    const f = v.mapValue?.fields || {};
    const who = f.person?.stringValue;
    if ((who === 'Martin' || who === 'Karine') && f.date?.stringValue === t.date) {
      todayReps[who] += Number(f.reps?.integerValue || f.reps?.doubleValue || 0);
    }
  });
  const restFields = fields.restDays?.mapValue?.fields || {};
  const resting = p => (restFields[p]?.arrayValue?.values || []).some(v => v.stringValue === t.date);
  const sentFields = fields.reminderSlots?.mapValue?.fields || {};
  const slotKey = slot === null ? null : `${t.date}T${slotLabel(slot)}`;

  const plan = ['Martin', 'Karine'].map(p => {
    const opp = p === 'Martin' ? 'Karine' : 'Martin';
    const done = todayReps[p];
    const left = Math.max(0, DAILY_TARGET - done);
    let skip = null;
    if (slot === null) skip = 'not a reminder time';
    else if (resting(p)) skip = 'rest day';
    else if (left === 0) skip = `hit ${DAILY_TARGET}`;
    else if ((sentFields[p]?.stringValue || '') >= slotKey) skip = 'already sent this slot';
    const msg = skip ? null : messageFor(p, left, done, slot, opp, todayReps[opp]);
    return { person: p, done, left, skip, ...(msg || {}) };
  });

  const result = { date: t.date, time: `${pad(t.hour)}:${pad(t.minute)}`, slot: slotKey, todayReps, plan };
  // Clip drops were cancelled by Martin on 2026-12-14, the same day
  // they launched, after he never saw a notification. This reminder
  // tick intentionally no longer triggers api/clipdrop.js.
  if (dryRun || slot === null) return result;
  const toSend = plan.filter(x => !x.skip);
  if (!toSend.length) return result;
  if (!process.env.ONESIGNAL_REST_API_KEY) return { ...result, error: 'Push not configured on server', status: 500 };

  // Record the slot FIRST so overlapping calls can't double-send.
  const newFields = {};
  for (const p of ['Martin', 'Karine']) {
    newFields[p] = { stringValue: toSend.some(x => x.person === p) ? slotKey : (sentFields[p]?.stringValue || '') };
  }
  await fetch(`${docUrl}?key=${FIREBASE_API_KEY}&updateMask.fieldPaths=reminderSlots`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { reminderSlots: { mapValue: { fields: newFields } } } }),
  }).catch(() => {});
  result.sent = [];
  for (const x of toSend) result.sent.push({ person: x.person, ok: await sendPush(x.person.toLowerCase(), x.title, x.body) });
  return result;
}

export default async function handler(req, res) {
  const out = await runReminderTick({ dryRun: req.query.dryRun === '1' });
  res.setHeader('Cache-Control', 'no-store');
  return res.status(out.status || 200).json(out);
}
