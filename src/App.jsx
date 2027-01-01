import React, { useState, useEffect, useRef } from 'react';
import { initializeApp } from 'firebase/app';
import { getFirestore, doc, onSnapshot, setDoc, updateDoc, arrayUnion, arrayRemove, increment } from 'firebase/firestore';
import Metrics from './Metrics';
import ForfeitVault from './ForfeitVault.jsx';
import SpinWheel from './SpinWheel.jsx';
import Stars from './Stars.jsx';
import { initOneSignal, enableNotifications, setActivePlayer, notifyOpponent, isOneSignalConfigured } from './onesignal.js';

// ⬇️ MAKE SURE YOUR CONFIG VALUES ARE HERE ⬇️
const firebaseConfig = {
  apiKey: "AIzaSyDHDC1i4szCTjII6s6WS2ejt1kCr9hoH_Y",
  authDomain: "couples-reps-arena.firebaseapp.com",
  projectId: "couples-reps-arena",
  storageBucket: "couples-reps-arena.firebasestorage.app",
  messagingSenderId: "1032825924020",
  appId: "1:1032825924020:web:bf5c95b3f4967a4ec86ae1"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const challengeDocRef = doc(db, 'challenges', 'martin_karine_arena');

const TROPHIES = [
  { id: 'first', title: 'First Rep', desc: 'Logged your very first repetition', icon: '🎯', check: (m, k, h) => h.length >= 1 },
  { id: 'beast_session', title: 'Beast Session', desc: 'Logged 50+ reps in a single entry', icon: '🦍', check: (m, k, h) => h.some(i => i.reps >= 50) },
  { id: 'total_500', title: '500 Rep Club', desc: 'Hit 500 total reps combined', icon: '🥉', check: (m, k, h) => m + k >= 500 },
  { id: 'total_1000', title: '1,000 Rep Titan', desc: 'Hit 1,000 total reps combined', icon: '🥈', check: (m, k, h) => m + k >= 1000 },
  { id: 'total_5000', title: '5,000 Rep Legend', desc: 'Hit 5,000 total reps combined', icon: '🥇', check: (m, k, h) => m + k >= 5000 },
  { id: 'power_couple', title: 'Synchronized Sweat', desc: 'Both logged reps on the exact same day', icon: '👑', check: (m, k, h) => {
    const dates = {};
    h.forEach(i => { dates[i.date] = dates[i.date] || new Set(); dates[i.date].add(i.person); });
    return Object.values(dates).some(set => set.size >= 2);
  }},
  { id: 'ten_workouts', title: 'Consistency Champ', desc: 'Completed 10 separate logging sessions', icon: '📅', check: (m, k, h) => h.length >= 10 },
  { id: 'streak_3', title: 'On Fire', desc: 'Reached a 3-day logging streak', icon: '🔥', check: (m, k, h, s) => (s?.Martin.best >= 3 || s?.Karine.best >= 3) },
  { id: 'streak_7', title: 'Week Warrior', desc: 'Reached a 7-day logging streak', icon: '🌋', check: (m, k, h, s) => (s?.Martin.best >= 7 || s?.Karine.best >= 7) },
  { id: 'streak_30', title: 'Unstoppable', desc: 'Reached a 30-day logging streak', icon: '💎', check: (m, k, h, s) => (s?.Martin.best >= 30 || s?.Karine.best >= 30) },
  { id: 'weekly_champ', title: 'Weekly Champion', desc: 'Won a Weekly Showdown', icon: '🏆', check: (m, k, h, s, w) => (w || []).some(x => x.winner === 'Martin' || x.winner === 'Karine') },
  { id: 'perfect_week', title: 'Perfect Week', desc: 'Logged reps (or rested) every day Monday to Sunday in a week', icon: '🌟', check: (m, k, h, s) => {
    const daysByPerson = {};
    h.forEach(i => {
      daysByPerson[i.person] = daysByPerson[i.person] || new Set();
      daysByPerson[i.person].add(i.date);
    });
    for (const who of ['Martin', 'Karine']) {
      (s?.[who]?.restDates || []).forEach(ds => {
        daysByPerson[who] = daysByPerson[who] || new Set();
        daysByPerson[who].add(ds);
      });
    }
    return Object.values(daysByPerson).some(days => {
      const weeks = {};
      days.forEach(ds => {
        const monday = getMondayStr(ds);
        weeks[monday] = (weeks[monday] || 0) + 1;
      });
      return Object.values(weeks).some(count => count >= 7);
    });
  } },
  { id: 'century_club', title: 'Century Club', desc: 'Logged 100 reps in a single entry', icon: '💯', check: (m, k, h) => h.some(i => i.reps >= 100) },
  { id: 'early_bird', title: 'Early Bird', desc: 'Logged reps before 7 AM', icon: '🌅', check: (m, k, h) => h.some(i => i.hour < 7) },
  { id: 'night_owl', title: 'Night Owl', desc: 'Logged reps after 10 PM', icon: '🦉', check: (m, k, h) => h.some(i => i.hour >= 22) },
  { id: 'photo_finish', title: 'Photo Finish', desc: 'Won a Weekly Showdown by 10 reps or fewer', icon: '📸', check: (m, k, h, s, w) => (w || []).some(x => x.winner !== 'Tie' && Math.abs(x.martin - x.karine) <= 10) },
  { id: 'comeback', title: 'Comeback Kid', desc: 'Won a Weekly Showdown the week after losing one', icon: '🔄', check: (m, k, h, s, w) => {
    const wins = (w || []).filter(x => x.winner !== 'Tie').sort((a, b) => a.weekStart.localeCompare(b.weekStart));
    for (let i = 1; i < wins.length; i++) {
      if (addDaysStr(wins[i - 1].weekStart, 7) !== wins[i].weekStart) continue;
      if (wins[i].winner !== wins[i - 1].winner) return true;
    }
    return false;
  } },
  { id: 'tag_team', title: 'Tag Team', desc: 'Both logged reps within 5 minutes of each other', icon: '🤝', check: (m, k, h) => {
    const sorted = [...h].sort((a, b) => a.id - b.id);
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].person !== sorted[i - 1].person && sorted[i].id - sorted[i - 1].id <= 5 * 60 * 1000) return true;
    }
    return false;
  } },
  { id: 'hat_trick', title: 'Hat Trick', desc: 'Won 3 Weekly Showdowns', icon: '🎩', check: (m, k, h, s, w) => (w || []).filter(x => x.winner === 'Martin').length >= 3 || (w || []).filter(x => x.winner === 'Karine').length >= 3 },
  { id: 'total_10000', title: '10,000 Rep Legend', desc: 'Hit 10,000 total reps combined', icon: '💠', check: (m, k, h) => m + k >= 10000 },
  { id: 'freeze_saver', title: 'Ice Cold', desc: 'Saved a streak with a freeze', icon: '🧊', check: (m, k, h, s) => (s?.Martin.freezeSaved || s?.Karine.freezeSaved) },
  { id: 'forfeit_paid', title: 'Debt Settled', desc: 'Paid off a weekly forfeit', icon: '💸', check: (m, k, h, s, w) => (w || []).some(x => x.forfeitPaid) },
];


// Alley's motivational lines for the full-screen pop-up (Martin only)
const MOTIVATION_LINES = [
  "You've got this, Martin. One more set and you're ahead of Karine.",
  "Karine isn't going to beat herself. Get moving.",
  'Fifty reps a day keeps the couch away. Go!',
  "Your streak is alive. Don't let it die today.",
  "Every rep you log is a rep Karine didn't.",
  'The A7s sound even better after a workout. Probably science.',
  'No excuses — ten minutes is a full set. Go earn it.',
  "You're one good session from taking the lead. Take it.",
  'Remember the forfeit. Somebody owes somebody. Make it her.',
  "Stronger every day. That's the whole deal. Now go.",
  'Push-ups. Squats. Glute bridges. Pick one and start.',
  "The week won't win itself. Log something.",
];

// Motivational lines for Karine's full-screen pop-up (Martin's pictures)
const KARINE_MOTIVATION_LINES = [
  "You've got this, Karine. One more set and you're ahead of Martin.",
  "Martin isn't going to beat himself. Get moving.",
  'Fifty reps a day keeps the couch away. Go!',
  "Your streak is alive. Don't let it die today.",
  "Every rep you log is a rep Martin didn't.",
  "Martin's watching. Show him who's boss this week.",
  'No excuses — ten minutes is a full set. Go earn it.',
  "You're one good session from taking the lead. Take it.",
  'Remember the forfeit. Somebody owes somebody. Make it him.',
  "Stronger every day. That's the whole deal. Now go.",
  'Push-ups. Squats. Glute bridges. Pick one and start.',
  "The week won't win itself. Log something.",
];

// Celeste only on Martin's side (Martin's word, 2026-12-18: she is the
// entire reps workout girl for him) — her approved stills.
const GIRL_PICS = [
  '/girl-sync/celeste-gym-wave-2-20261231.webp',
  '/girl-sync/celeste-sad-20261218.webp',
  '/girl-sync/celeste-urgent-20261218.webp',
  '/girl-sync/celeste-gym-thumbs-up-20261231.webp',
  '/girl-sync/celeste-gym-motivation-bar-20261231.webp',
  '/girl-sync/celeste-gym-motivation-smile-20261231.webp',
  '/girl-sync/celeste-gym-boohoo-1-20261231.webp',
  '/girl-sync/celeste-gym-boohoo-2-20261231.webp',
  '/girl-sync/celeste-gym-excited-2-20261231.webp',
  '/girl-sync/celeste-gym-urgent-2-20261231.webp',
  '/girl-sync/celeste-gym-clap-1-20270101.webp',
  '/girl-sync/celeste-gym-clap-2-20270101.webp',
  '/girl-sync/celeste-gym-clap-3-20270101.webp',
  '/girl-sync/celeste-gym-clap-4-20270101.webp',
];
const GIRL_THUMBS = [
  '/girl-sync/celeste-gym-thumbs-up-20261231.webp',
];

// Martin's pictures for Karine's motivation pop-up (Karine asked for Martin instead of Johnny Depp, 2026-11-23)
const MARTIN_PICS = [
  '/martin-pics/martin-01.webp',
  '/martin-pics/martin-02.webp',
  '/martin-pics/martin-03.webp',
  '/martin-pics/martin-04.webp',
  '/martin-pics/martin-05.webp',
  '/martin-pics/martin-06.webp',
  '/martin-pics/martin-07.webp',
  '/martin-pics/martin-08.webp',
];

function getRank(reps) {
  if (reps >= 2500) return { title: 'Titan Legend', color: '#fbbf24' };
  if (reps >= 1000) return { title: 'Iron Contender', color: '#38bdf8' };
  if (reps >= 400) return { title: 'Rivalry Warrior', color: '#a855f7' };
  if (reps >= 100) return { title: 'Active Challenger', color: '#4ade80' };
  return { title: 'Rookie', color: '#94a3b8' };
}

// Streaks are computed from history dates (same YYYY-MM-DD convention the
// app already stamps entries with). A streak stays alive through today if
// the player logged yesterday but not yet today.
// Dates are Toronto-local: the app stamps entries with the date on the
// user's wall clock, not UTC. toISOString() is UTC, so after 7 PM EST
// (8 PM EDT) it returns tomorrow's date — reps logged Thursday evening
// were stamped Friday (found 2026-11-20). Every date string in this file
// must come from localDateStr.
function localDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function dateStrNDaysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return localDateStr(d);
}

// Streak freeze: each player gets 1 freeze per week (Monday–Sunday). A
// missed day is forgiven automatically if that week's freeze is still
// unused — so one slip doesn't kill the streak. All of this is computed
// from the history log, no extra stored state.
// Rest days (up to 2 per week, picked by each player) bridge a streak:
// they don't add to the count, but they don't break it either.
const MAX_REST_DAYS_PER_WEEK = 2;
function computeStreaks(history, restDays = {}) {
  const result = {};
  for (const who of ['Martin', 'Karine']) {
    const days = new Set(history.filter(h => h.person === who).map(h => h.date));
    const rest = new Set(restDays[who] || []);
    const todayStr = dateStrNDaysAgo(0);
    const currentWeek = getMondayStr(todayStr);

    // Walk back from a start day, counting logged days; a missed day is
    // forgiven once per week (that week's freeze). Returns the run length,
    // whether a freeze was used, and which weeks' freezes were consumed.
    const walkBack = (startDs, allowFreeze) => {
      let count = 0;
      let freezeUsed = false;
      const usedWeeks = new Set();
      let d = new Date(startDs + 'T12:00:00');
      for (;;) {
        const ds = localDateStr(d);
        if (days.has(ds)) {
          count++;
          d.setDate(d.getDate() - 1);
          continue;
        }
        if (rest.has(ds)) {
          d.setDate(d.getDate() - 1);
          continue;
        }
        if (allowFreeze) {
          const wk = getMondayStr(ds);
          if (!usedWeeks.has(wk)) {
            usedWeeks.add(wk);
            freezeUsed = true;
            d.setDate(d.getDate() - 1);
            continue;
          }
        }
        break;
      }
      return { count, freezeUsed, usedWeeks };
    };

    const startDs = (days.has(todayStr) || rest.has(todayStr)) ? todayStr : addDaysStr(todayStr, -1);
    const cur = walkBack(startDs, true);
    const bestWithFreeze = Math.max(0, ...[...days].map(ds => walkBack(ds, true).count));
    const bestWithoutFreeze = Math.max(0, ...[...days].map(ds => walkBack(ds, false).count));

    result[who] = {
      current: cur.count,
      best: bestWithFreeze,
      loggedToday: days.has(todayStr),
      restingToday: rest.has(todayStr) && !days.has(todayStr),
      restDates: [...rest],
      restUsedThisWeek: [...rest].filter(ds => getMondayStr(ds) === currentWeek).length,
      freezeUsed: cur.freezeUsed,
      freezeSaved: bestWithFreeze > bestWithoutFreeze,
      freezeAvailableThisWeek: !cur.usedWeeks.has(currentWeek),
    };
  }
  return result;
}

// Weekly Showdown: weeks run Monday–Sunday. The winner of a week is
// crowned automatically the first time the app opens after that week ends.
function addDaysStr(ds, n) {
  const d = new Date(ds + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return localDateStr(d);
}

function getMondayStr(ds) {
  const d = new Date(ds + 'T12:00:00');
  const idx = (d.getDay() + 6) % 7; // Mon=0 .. Sun=6
  return addDaysStr(ds, -idx);
}

// One-line weekly score summary for push notifications, so every push
// carries the real numbers (Martin asked 2026-11-23).
function weekLine(history) {
  const t = computeWeekTotals(history, getMondayStr(localDateStr(new Date())));
  const lead = t.martin === t.karine ? 'Tied' : (t.martin > t.karine ? `Martin leads by ${t.martin - t.karine}` : `Karine leads by ${t.karine - t.martin}`);
  return `This week: Martin ${t.martin} – Karine ${t.karine} (${lead}).`;
}

function computeWeekTotals(history, weekStart) {
  const weekEnd = addDaysStr(weekStart, 6);
  let martin = 0, karine = 0;
  for (const e of history) {
    if (e.date >= weekStart && e.date <= weekEnd) {
      if (e.person === 'Martin') martin += e.reps;
      else if (e.person === 'Karine') karine += e.reps;
    }
  }
  return { martin, karine };
}

function fmtShortDate(ds) {
  return new Date(ds + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export default function App() {
  const [tab, setTab] = useState('arena');
  const [goalsView, setGoalsView] = useState('challenges');
  // Secret forfeit library: unlocked per session for one player only
  const [vaultUnlockedFor, setVaultUnlockedFor] = useState(null);
  const [vaultItems, setVaultItems] = useState([]);
  // The OTHER player's library, loaded only for weeks where the winner
  // chose to draw from that stash (winner's choice, Martin 2026-12-20).
  // Items feed the wheel only — numbered slices keep them secret; the
  // list itself is never displayed.
  const [stashPools, setStashPools] = useState({});
  // Active Logger — remembered on each phone, so Karine's phone opens
  // as Karine and Martin's as Martin (and the welcome character matches).
  const [person, setPerson] = useState(() => {
    try { return localStorage.getItem('activeLogger') || 'Martin'; } catch { return 'Martin'; }
  });
  const setActiveLogger = (p) => {
    // Switching player always re-locks the secret forfeit library
    if (p !== person) { setVaultUnlockedFor(null); setVaultItems([]); }
    try { localStorage.setItem('activeLogger', p); } catch {}
    setPerson(p);
  };
  const [syncStatus, setSyncStatus] = useState('Connecting...');
  // True once the first cloud snapshot has arrived. The celebration
  // effect must wait for this — before it, trophies/ranks are computed
  // from empty state, so every already-earned trophy looked "new" and
  // the toast reappeared on every app open (found 2026-11-20).
  const [syncReady, setSyncReady] = useState(false);
  const [notifState, setNotifState] = useState('off');
  // Banner shown when the app opens from a tapped notification — the
  // message that was in the notification, so it isn't lost when the
  // notification itself is dismissed.
  const [notifBanner, setNotifBanner] = useState(null);

  const [scores, setScores] = useState({ Martin: 0, Karine: 0 });
  const [history, setHistory] = useState([]);
  const [weeklyWins, setWeeklyWins] = useState([]);
  const [restDays, setRestDays] = useState({ Martin: [], Karine: [] });

  const [repInput, setRepInput] = useState('');
  const [tauntInput, setTauntInput] = useState('');
  const [tauntSending, setTauntSending] = useState(false);
  const [tauntSent, setTauntSent] = useState(false);
  const [dailyTaunt, setDailyTaunt] = useState('');
  const [animateScore, setAnimateScore] = useState(null);

  const [calDate, setCalDate] = useState(new Date());
  const [selectedDay, setSelectedDay] = useState(localDateStr(new Date()));
  const [celebration, setCelebration] = useState(null);
  const [heartsKey, setHeartsKey] = useState(0);
  const [heartsWho, setHeartsWho] = useState(null);
  const [motivation, setMotivation] = useState(null);
  const [motivationPic, setMotivationPic] = useState(GIRL_PICS[0]);

  // Real-time cloud sync with a 3-second connection timeout fallback
  useEffect(() => {
    let isConnected = false;
    const timeout = setTimeout(() => {
      if (!isConnected) {
        setSyncStatus('⚠️ Local Mode (Cloud Timeout)');
      }
    }, 3000);

    const unsubscribe = onSnapshot(
      challengeDocRef,
      async (snapshot) => {
        isConnected = true;
        setSyncReady(true);
        clearTimeout(timeout);
        if (snapshot.exists()) {
          const data = snapshot.data();
          if (data.scores) setScores(data.scores);
          // Newest first: atomic adds land at the end of the stored array.
          if (data.history) setHistory([...data.history].sort((a, b) => (b.id || 0) - (a.id || 0)));
          if (data.weeklyWins) setWeeklyWins(data.weeklyWins);
          if (data.restDays) setRestDays({ Martin: data.restDays.Martin || [], Karine: data.restDays.Karine || [] });
        }
        // Never auto-create a zeroed doc (2026-12-14 wipe): if the doc
        // is missing, show empty locally and write nothing — a stray
        // zero write would cement the loss instead of letting the
        // backup snapshot restore it.
        setSyncStatus('🟢 Live Sync');
      },
      (error) => {
        isConnected = true;
        clearTimeout(timeout);
        console.error('Sync error:', error);
        setSyncStatus('🔴 Offline Mode');
      }
    );

    return () => {
      clearTimeout(timeout);
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const hr = new Date().getHours();
    if (hr === 12) setDailyTaunt('🕛 Noon Check-in: Half the day is gone! Time to log some reps and pull the rope.');
    else if (hr === 18) setDailyTaunt('🕕 6:00 PM Showdown: Prime workout window is open!');
  }, []);

  // Push notifications (OneSignal) — no-op until the App ID is configured
  // in src/onesignal.js. Each phone is tagged by its Active Logger so a
  // push goes to the other player, not to yourself.
  useEffect(() => {
    initOneSignal(setNotifState);
  }, []);

  // Notification banner: pushes carry the message in their launch URL
  // (?notif=&title=&msg=), and the OneSignal click listener in
  // src/onesignal.js fires 'onesignal-notif-click' when the app is
  // already open. Either way the message shows as a banner at the top.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('notif')) {
      const title = params.get('title') || '';
      const msg = params.get('msg') || '';
      if (title || msg) setNotifBanner({ title, msg });
      window.history.replaceState({}, '', window.location.pathname);
    }
    const onClick = (e) => {
      const { title, msg } = e.detail || {};
      if (title || msg) setNotifBanner({ title, msg });
    };
    window.addEventListener('onesignal-notif-click', onClick);
    return () => window.removeEventListener('onesignal-notif-click', onClick);
  }, []);

  useEffect(() => {
    if (notifState === 'on') setActivePlayer(person);
  }, [person, notifState]);

  // Welcome splash: the Active Logger's character (Belle/Alley/Jade pictures for Martin,
  // Martin clips for Karine) appears full screen when the app opens, with
  // an expression that matches the reps. Twice a day at most — first open
  // of the day, and first open after 6 PM. The mood waits for the cloud
  // data: before sync, scores are 0/0 and everyone would look "at zero".
  // Moods: sad = nothing logged today, and only after 3 PM (in the
  // morning zero is normal, nobody has logged yet); urgent = behind on
  // totals; clap = ahead on totals; wave = tied. Martin's moods hold the three approved girl pictures
  // (pictures only for now; animations throttled later) and the app
  // picks one at random. Karine's moods keep Martin's clips.
  const WELCOME_CLIPS = {
    Martin: {
      wave: ['/girl-sync/celeste-gym-wave-2-20261231.webp'],
      sad: ['/girl-sync/celeste-gym-sad-20261231.webp'],
      urgent: ['/girl-sync/celeste-gym-urgent-20261231.webp', '/girl-sync/celeste-gym-urgent-2-20261231.webp'],
      excited: ['/girl-sync/celeste-gym-excited-20261231.webp', '/girl-sync/celeste-gym-excited-2-20261231.webp'],
      clap: ['/girl-sync/celeste-gym-clap-1-20270101.webp', '/girl-sync/celeste-gym-clap-2-20270101.webp', '/girl-sync/celeste-gym-clap-3-20270101.webp', '/girl-sync/celeste-gym-clap-4-20270101.webp'],
      // Standing boo-hoo (approved 2026-12-19, rated 8): kept as its own
      // mood entry; the mood logic above still only picks wave/sad/
      // urgent/clap, and the picture also rotates in GIRL_PICS.
      boohoo: ['/girl-sync/celeste-gym-boohoo-1-20261231.webp', '/girl-sync/celeste-gym-boohoo-2-20261231.webp']
    },
    Karine: {
      wave: ['/welcome/martin-wave.mp4'],
      sad: ['/welcome/martin-sad.mp4'],
      urgent: ['/welcome/martin-urgent.mp4'],
      clap: ['/welcome/martin-clap.mp4']
    }
  };
  const WELCOME_LINES = {
    Martin: {
      wave: ["Let's get after it — today's reps are waiting.", 'Morning, champ. One set at a time.'],
      sad: ["Nothing logged yet today — don't leave it at zero.", "Come on, champ. The day's getting away from you."],
      urgent: ["Karine's pulling away — time to close the gap!", "You're behind. Bring it back!"],
      clap: ["You're in front — keep the crown!", "Big winner energy. Don't let up!"],
      excited: ["You're winning — look at that lead!", "Winner energy, champ. Stay on top!"]
    },
    Karine: {
      wave: ["Let's get after it — today's reps are waiting.", 'Morning, champ. One set at a time.'],
      sad: ["Nothing logged yet today — don't leave it at zero.", "Come on, champ. The day's getting away from you."],
      urgent: ["Martin's pulling away — time to close the gap!", "You're behind. Bring it back!"],
      clap: ["You're in front — keep the crown!", "Big winner energy. Don't let up!"]
    }
  };
  // Welcome pool: the app fetches public/welcome/manifest.json at
  // startup so the rotation can change without a code change. The
  // built-in map above is the fallback if the fetch fails. Entries may
  // be pictures (.webp) or clips (.mp4); the splash renders either.
  const [clipPool, setClipPool] = useState(WELCOME_CLIPS);
  useEffect(() => {
    fetch('/welcome/manifest.json', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(m => { if (m && m.Martin && m.Karine) setClipPool(m); })
      .catch(() => {});
  }, []);
  const [welcome, setWelcome] = useState(null);
  const welcomeShownRef = useRef(null);
  useEffect(() => {
    if (!syncReady) return;
    const now = new Date();
    const today = localDateStr(now);
    const slot = now.getHours() < 18 ? 'day' : 'evening';
    const marker = `welcomeShown-${today}-${slot}`;
    if (welcomeShownRef.current === marker) return;
    welcomeShownRef.current = marker;
    // Martin's word Dec 31, 2026: a picture appears EVERY time the app
    // opens — the old twice-a-day localStorage gate is gone. The ref
    // guard only stops the manifest fetch re-triggering it mid-session.
    const wk = computeWeekTotals(history, getMondayStr(today));
    const mine = person === 'Martin' ? wk.martin : wk.karine;
    const theirs = person === 'Martin' ? wk.karine : wk.martin;
    const todayReps = history
      .filter(h => h.date === today && h.person === person)
      .reduce((a, h) => a + (h.reps || 0), 0);
    let mood = 'wave';
    const resting = (restDays[person] || []).includes(today);
    if (todayReps === 0 && now.getHours() >= 15 && !resting) mood = 'sad';
    else if (mine < theirs) mood = 'urgent';
    else if (mine > theirs) mood = person === 'Martin' ? 'excited' : 'clap';
    const clips = (clipPool[person] || clipPool.Martin)[mood] || [];
    let media = clips.length > 0
      ? clips[Math.floor(Math.random() * clips.length)]
      : (clipPool[person] || clipPool.Martin).wave[0];
    const lines = (WELCOME_LINES[person] || WELCOME_LINES.Martin)[mood] || [];
    let line = lines[Math.floor(Math.random() * lines.length)];
    // Variety rotation (Martin's word, Dec 31, 2026): the mood pic alone
    // meant wave / thumbs-up / boohoo / motivation pics almost never
    // showed (wave needs a tie, motivation needs the pop-up). Every
    // second open now cycles through those pools instead; the mood pic
    // still gets the other opens. Martin's side only — Karine's welcome
    // clips are unchanged.
    if (person === 'Martin') {
      const pool = clipPool.Martin;
      const variety = [
        { pics: pool.wave || [], lines: WELCOME_LINES.Martin.wave },
        { pics: GIRL_THUMBS, lines: ["Thumbs up, champ — let's have a big day!"] },
        { pics: pool.boohoo || [], lines: ["Don't keep a girl waiting, champ."] },
        { pics: pool.clap || [], lines: WELCOME_LINES.Martin.clap },
        { pics: GIRL_PICS.filter(u => u.includes('motivation')), lines: MOTIVATION_LINES }
      ].filter(v => v.pics.length > 0);
      const count = (parseInt(localStorage.getItem('welcomeOpenCount') || '0', 10) || 0) + 1;
      localStorage.setItem('welcomeOpenCount', String(count));
      if (count % 2 === 0 && variety.length > 0) {
        const v = variety[Math.floor(count / 2) % variety.length];
        media = v.pics[Math.floor(Math.random() * v.pics.length)];
        line = v.lines[Math.floor(Math.random() * v.lines.length)];
      }
    }
    setWelcome({ media, line });
  }, [syncReady, clipPool]);

  // Crown last week's showdown winner the first time the app opens after
  // the week ends (weeks run Monday–Sunday). The result is saved to the
  // cloud and the other player gets a push about it.
  const crownedRef = useRef({});
  useEffect(() => {
    const thisWeek = getMondayStr(todayDateStr);
    const lastWeek = addDaysStr(thisWeek, -7);
    if (crownedRef.current[lastWeek]) return;
    if (weeklyWins.some(w => w.weekStart === lastWeek)) return;
    const totals = computeWeekTotals(history, lastWeek);
    if (totals.martin === 0 && totals.karine === 0) return;
    const winner = totals.martin > totals.karine ? 'Martin' : totals.karine > totals.martin ? 'Karine' : 'Tie';
    crownedRef.current[lastWeek] = true;
    const entry = { weekStart: lastWeek, winner, martin: totals.martin, karine: totals.karine, forfeit: null, forfeitPaid: false };
    const updatedWins = [...weeklyWins, entry];
    saveWeeklyWins(updatedWins);
    const opponent = person === 'Martin' ? 'Karine' : 'Martin';
    const msg = winner === 'Tie'
      ? `Weekly Showdown ended in a tie, ${totals.martin}–${totals.karine}!`
      : `${winner} won the Weekly Showdown, ${totals.martin}–${totals.karine}! ${winner === 'Martin' ? 'Karine' : 'Martin'} owes a forfeit 😈 New week starts now, 0–0.`;
    notifyOpponent(opponent, '🏆 Weekly Showdown result', msg, undefined, 'crown');
  }, [history, weeklyWins]);

  // Weekly results only: never rewrite the rep history alongside them.
  const saveWeeklyWins = async (newWeeklyWins) => {
    setWeeklyWins(newWeeklyWins);
    try {
      await setDoc(challengeDocRef, { weeklyWins: newWeeklyWins }, { merge: true });
    } catch (err) {
      console.error('Failed to save weekly results:', err);
    }
  };

  // saveToCloud (whole-history rewrite) removed 2026-12-14: it was dead
  // code, but any future call would overwrite the other player's newest
  // sets. All writes are atomic/merge-only now.

  const nowObj = new Date();
  const dayOfWeek = nowObj.getDay();
  const todayDateStr = localDateStr(nowObj);

  const triggerAnimation = (who) => {
    setAnimateScore(who);
    setTimeout(() => setAnimateScore(null), 600);
  };

  // Burst push: when a player logs more than 50 real reps (old Rep Steal
  // entries don't count) within a rolling hour, the other player gets an
  // automatic taunt-style push with the count. At most one per player per
  // hour, so a big session doesn't spam. Entry ids are Date.now()
  // timestamps, so the last hour is entries with id > now - 3600000.
  const checkBurstPush = (who, hist) => {
    const nowMs = Date.now();
    const lastHour = hist.filter(e => e.person === who && !e.isSteal && e.id > nowMs - 3600000);
    const total = lastHour.reduce((s, e) => s + e.reps, 0);
    if (total <= 50) return;
    const key = `burstPushLastSent-${who}`;
    const lastSent = Number(localStorage.getItem(key) || 0);
    if (nowMs - lastSent < 3600000) return;
    localStorage.setItem(key, String(nowMs));
    const opponent = who === 'Martin' ? 'Karine' : 'Martin';
    notifyOpponent(opponent, `🔥 ${who} is on fire!`, `${who} just logged ${total} reps in the last hour! ${weekLine(hist)} Your move. 😏`, undefined, 'burst');
  };

  const logReps = (who, count, label) => {
    const num = Number(count);
    if (!num || num <= 0) return;

    const updatedScores = { ...scores, [who]: scores[who] + num };
    triggerAnimation(who);

    const now = new Date();
    const entry = {
      id: Date.now(),
      person: who,
      reps: num,
      label: label || 'Workout Reps',
      date: localDateStr(now),
      time: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      hour: now.getHours()
    };
    const updatedHistory = [entry, ...history];

    // Taking the lead with a log is a win moment — floating hearts.
    const opponent = who === 'Martin' ? 'Karine' : 'Martin';
    const wkStart = getMondayStr(entry.date);
    const before = computeWeekTotals(history, wkStart), after = computeWeekTotals(updatedHistory, wkStart);
    const k = p => p.toLowerCase();
    // Every rep entry: mini thumbs-up (Belle/Alley/Jade for Martin, Martin for Karine).
    triggerHearts(who);

    // Atomic add (2026-12-03): rewriting the whole history let one phone's
    // stale copy wipe the other player's newest set. Add only this entry
    // and bump only this player's total, so simultaneous saves can't clash.
    setScores(updatedScores);
    setHistory(updatedHistory);
    updateDoc(challengeDocRef, {
      history: arrayUnion(entry),
      [`scores.${who}`]: increment(num)
    }).catch(err => console.error('Failed to save rep entry:', err));
    checkBurstPush(who, updatedHistory);
    setRepInput('');
  };

  // Manual taunt: sends a push to the other player with a personal
  // message plus this week's scores; the picture is the recipient's side
  // (Alley for Martin, Martin for Karine). 10s cooldown after sending to stop double-taps.
  const sendTaunt = async () => {
    const msg = tauntInput.trim();
    if (!msg || tauntSending) return;
    const opponent = person === 'Martin' ? 'Karine' : 'Martin';
    setTauntSending(true);
    await notifyOpponent(opponent, `😏 ${person} taunts you!`, `“${msg}” ${weekLine(history)}`, undefined, 'taunt');
    setTauntInput('');
    setTauntSent(true);
    setTimeout(() => setTauntSent(false), 4000);
    setTimeout(() => setTauntSending(false), 10000);
  };

  const undoLast = () => {
    if (history.length === 0) return;
    const [last, ...rest] = history;
    const updatedScores = {
      ...scores,
      [last.person]: Math.max(0, scores[last.person] - last.reps)
    };
    setScores(updatedScores);
    setHistory(rest);
    updateDoc(challengeDocRef, {
      history: arrayRemove(last),
      [`scores.${last.person}`]: increment(-last.reps)
    }).catch(err => console.error('Failed to undo entry:', err));
  };

  // Scores at the top reset every Monday: they're this week's totals from
  // the log. The stored scores keep running all-time (Metrics tab, ranks,
  // trophies, Race to 5,000).
  const martinAll = scores.Martin;
  const karineAll = scores.Karine;
  const weekNow = computeWeekTotals(history, getMondayStr(todayDateStr));
  const martinReps = weekNow.martin;
  const karineReps = weekNow.karine;
  const totalReps = martinReps + karineReps;
  const martinPct = totalReps === 0 ? 50 : Math.round((martinReps / totalReps) * 100);

  const martinRank = getRank(martinAll);
  const karineRank = getRank(karineAll);
  const streaks = computeStreaks(history, restDays);

  // Toggle today as a rest day for the active player (max 2 per Mon–Sun week).
  const toggleRestToday = async () => {
    const today = localDateStr(new Date());
    const mine = restDays[person] || [];
    let next;
    if (mine.includes(today)) {
      next = mine.filter(ds => ds !== today);
    } else {
      const wk = getMondayStr(today);
      if (mine.filter(ds => getMondayStr(ds) === wk).length >= MAX_REST_DAYS_PER_WEEK) return;
      next = [...mine, today];
    }
    const updated = { ...restDays, [person]: next };
    setRestDays(updated);
    try {
      await setDoc(challengeDocRef, { restDays: updated }, { merge: true });
    } catch (err) {
      console.error('Failed to save rest day:', err);
    }
  };
  const unlockedTrophies = TROPHIES.filter(t => t.check(martinAll, karineAll, history, streaks, weeklyWins));

  // Weekly Showdown (Monday–Sunday)
  const thisWeekStart = getMondayStr(todayDateStr);
  const thisWeekEnd = addDaysStr(thisWeekStart, 6);
  const weekTotals = computeWeekTotals(history, thisWeekStart);
  const weekLeader = weekTotals.martin > weekTotals.karine ? 'Martin' : weekTotals.karine > weekTotals.martin ? 'Karine' : null;
  const daysLeftInWeek = 6 - ((dayOfWeek + 6) % 7);
  const martinWeekWins = weeklyWins.filter(w => w.winner === 'Martin').length;
  const karineWeekWins = weeklyWins.filter(w => w.winner === 'Karine').length;
  const latestWin = weeklyWins.length > 0 ? [...weeklyWins].sort((a, b) => b.weekStart.localeCompare(a.weekStart))[0] : null;
  // Every unpaid forfeit stays on the home screen until it's marked Paid,
  // oldest first. If nothing is owed, show the latest week's settled line.
  const unpaidWeeks = [...weeklyWins].filter(w => w.winner !== 'Tie' && !w.forfeitPaid).sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  const forfeitWeeks = unpaidWeeks.length > 0 ? unpaidWeeks : (latestWin && latestWin.winner !== 'Tie' ? [latestWin] : []);

  // Daily totals for the current week, for the bar chart
  const weekDaily = Array.from({ length: 7 }, (_, i) => {
    const ds = addDaysStr(thisWeekStart, i);
    const dayLogs = history.filter(h => h.date === ds);
    return {
      dateStr: ds,
      label: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i],
      martin: dayLogs.filter(l => l.person === 'Martin').reduce((a, b) => a + b.reps, 0),
      karine: dayLogs.filter(l => l.person === 'Karine').reduce((a, b) => a + b.reps, 0),
    };
  });
  const weekMax = Math.max(1, ...weekDaily.flatMap(d => [d.martin, d.karine]));

  // Challenge data — all computed live from the history log
  const todayLogs = history.filter(h => h.date === todayDateStr);
  const todayTotals = {
    Martin: todayLogs.filter(l => l.person === 'Martin').reduce((a, b) => a + b.reps, 0),
    Karine: todayLogs.filter(l => l.person === 'Karine').reduce((a, b) => a + b.reps, 0),
  };
  const weekDaysLogged = Object.fromEntries(['Martin', 'Karine'].map(who => [who, new Set([
    ...history.filter(h => h.person === who).map(h => h.date),
    ...(restDays[who] || []),
  ].filter(ds => ds >= thisWeekStart && ds <= thisWeekEnd)).size]));
  // Who first reached `target` reps in the given entries (chronological)
  const firstToReach = (entries, target) => {
    const totals = { Martin: 0, Karine: 0 };
    for (const e of [...entries].sort((a, b) => a.id - b.id)) {
      totals[e.person] += e.reps;
      if (totals[e.person] >= target) return e.person;
    }
    return null;
  };
  const dashWinner = firstToReach(todayLogs, 50);
  const week500Winner = firstToReach(history.filter(h => h.date >= thisWeekStart && h.date <= thisWeekEnd), 500);
  const weekLogs = history.filter(h => h.date >= thisWeekStart && h.date <= thisWeekEnd);
  const sprint100Winner = firstToReach(todayLogs, 100);
  const week1000Winner = firstToReach(weekLogs, 1000);
  const earlyCount = {
    Martin: weekLogs.filter(l => l.person === 'Martin' && new Date(l.id).getHours() < 9).length,
    Karine: weekLogs.filter(l => l.person === 'Karine' && new Date(l.id).getHours() < 9).length,
  };
  const nightCount = {
    Martin: weekLogs.filter(l => l.person === 'Martin' && new Date(l.id).getHours() >= 22).length,
    Karine: weekLogs.filter(l => l.person === 'Karine' && new Date(l.id).getHours() >= 22).length,
  };
  const biggestSession = {
    Martin: Math.max(0, ...weekLogs.filter(l => l.person === 'Martin').map(l => l.reps)),
    Karine: Math.max(0, ...weekLogs.filter(l => l.person === 'Karine').map(l => l.reps)),
  };
  const satStr = addDaysStr(thisWeekStart, 5);
  const sunStr = addDaysStr(thisWeekStart, 6);
  const weekendTotals = {
    Martin: weekLogs.filter(l => l.person === 'Martin' && (l.date === satStr || l.date === sunStr)).reduce((a, b) => a + b.reps, 0),
    Karine: weekLogs.filter(l => l.person === 'Karine' && (l.date === satStr || l.date === sunStr)).reduce((a, b) => a + b.reps, 0),
  };
  const lastWeekStart = addDaysStr(thisWeekStart, -7);
  const lastWeekEnd = addDaysStr(thisWeekStart, -1);
  const lastWeekTotals = {
    Martin: history.filter(h => h.person === 'Martin' && h.date >= lastWeekStart && h.date <= lastWeekEnd).reduce((a, b) => a + b.reps, 0),
    Karine: history.filter(h => h.person === 'Karine' && h.date >= lastWeekStart && h.date <= lastWeekEnd).reduce((a, b) => a + b.reps, 0),
  };
  const martinWeekDaySet = new Set(weekLogs.filter(l => l.person === 'Martin').map(l => l.date));
  const karineWeekDaySet = new Set(weekLogs.filter(l => l.person === 'Karine').map(l => l.date));
  const tagTeamDays = [...martinWeekDaySet].filter(d => karineWeekDaySet.has(d)).length;

  // One progress row inside a challenge card
  const progressRow = (color, label, value, target) => (
    <div style={{ marginBottom: '6px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', fontWeight: 700, marginBottom: '3px' }}>
        <span style={{ color }}>{label}</span>
        <span style={{ color: '#cbd5e1' }}>{value} / {target}</span>
      </div>
      <div style={{ height: '8px', background: '#1e293b', borderRadius: '99px', overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${Math.min(100, (value / target) * 100)}%`, background: color, borderRadius: '99px', transition: 'width 0.5s ease-in-out' }} />
      </div>
    </div>
  );

  // Update one weekly result (set forfeit / mark forfeit paid) and save it
  const updateWeeklyWin = (weekStart, patch) => {
    const updated = weeklyWins.map(w => w.weekStart === weekStart ? { ...w, ...patch } : w);
    saveWeeklyWins(updated);
  };

  // Forfeit wheel pool: set-aside (already spun) forfeits stay out until
  // every forfeit in the library has had a turn. When all are used, the
  // cycle resets — the whole library is back in play, and the reset is
  // written to the vault when the next spin lands.
  const wheelPool = (pool) => {
    const unused = pool.filter(i => !i.used);
    return {
      items: unused.length > 0 ? unused : pool,
      cycleReset: pool.length > 0 && unused.length === 0,
    };
  };
  const { items: wheelItems, cycleReset: wheelCycleReset } = wheelPool(vaultItems);

  // When the winner picks the OTHER player's stash for a week, subscribe
  // to that vault doc so the wheel can draw from it. Only weeks with a
  // saved choice and no forfeit yet need the pool.
  useEffect(() => {
    const owners = new Set();
    weeklyWins.forEach(w => {
      if (!w.forfeit && w.forfeitStash && w.forfeitStash !== person) owners.add(w.forfeitStash.toLowerCase());
    });
    const unsubs = [...owners].map(o => onSnapshot(doc(db, 'forfeitVaults', o),
      snap => setStashPools(prev => ({ ...prev, [o]: snap.exists() ? (snap.data().items || []) : [] })),
      () => {}));
    return () => unsubs.forEach(u => u());
  }, [weeklyWins, person]);

  // A spin landed: save the forfeit (with its star rating) on the week,
  // and mark that library item used in the stash it came from so it's
  // set aside until the cycle is exhausted. Both writes happen together,
  // at the same point the forfeit has always been saved (after the 3.5s
  // reveal). Defaults keep the original own-library behaviour.
  const handleForfeitResult = (weekStart, item, stashOwner = person, pool = vaultItems, cycleReset = wheelCycleReset) => {
    updateWeeklyWin(weekStart, { forfeit: item.text, forfeitStars: item.stars || 0 });
    const base = cycleReset
      ? pool.map(i => { const { used, usedAt, ...rest } = i; return rest; })
      : pool;
    const next = base.map(i => i.id === item.id ? { ...i, used: true, usedAt: Date.now() } : i);
    if (stashOwner === person) setVaultItems(next);
    setDoc(doc(db, 'forfeitVaults', stashOwner.toLowerCase()), { items: next }, { merge: true }).catch(() => {});
  };

  // Milestone celebration: when a new trophy is unlocked or a player ranks
  // up, a picture pops up for a few seconds — Alley for Martin, Johnny
  // Depp for Karine. Fires for milestones earned on this phone or synced
  // in from the other player's phone.
  const prevUnlockedIdsRef = useRef(null);
  const prevRanksRef = useRef(null);
  const celebrateTimerRef = useRef(null);
  const heartsTimerRef = useRef(null);
  // Random picture for a celebration: Alley for Martin, Martin for Karine
  const celebrationPic = (who) => {
    const pics = who === 'Martin' ? GIRL_PICS : MARTIN_PICS;
    return pics[Math.floor(Math.random() * pics.length)];
  };
  const showCelebration = (c) => {
    setCelebration(c);
    if (celebrateTimerRef.current) clearTimeout(celebrateTimerRef.current);
    celebrateTimerRef.current = setTimeout(() => setCelebration(null), 5000);
  };
  // A celebration shows at most once per day per message (same trophy
  // or same rank-up): the date is stamped in localStorage, so even if
  // the effect fires again — reload, re-sync, the other phone's save —
  // the same toast never repeats within a day.
  const showCelebrationOncePerDay = (key, c) => {
    const today = localDateStr(new Date());
    const marker = `celebrationShown-${key}`;
    if (localStorage.getItem(marker) === today) return;
    localStorage.setItem(marker, today);
    showCelebration(c);
  };
  // Floating hearts burst for win moments (taking the lead)
  // On Karine's logs, mini Martin gives a thumbs-up instead of hearts.
  const triggerHearts = (who) => {
    setHeartsWho(who || null);
    setHeartsKey(k => k + 1);
    if (heartsTimerRef.current) clearTimeout(heartsTimerRef.current);
    heartsTimerRef.current = setTimeout(() => setHeartsKey(0), 2500);
  };

  // True when the player is behind by more than 50% on total reps
  // (their total is less than half of the opponent's).
  const isBehindByHalf = (mine, theirs) => theirs > 0 && mine < theirs / 2;

  // A girl pops up for Martin; Martin pops up for Karine
  const showMotivation = () => {
    setMotivation(MOTIVATION_LINES[Math.floor(Math.random() * MOTIVATION_LINES.length)]);
    setMotivationPic(GIRL_PICS[Math.floor(Math.random() * GIRL_PICS.length)]);
  };
  const showKarineMotivation = () => {
    setMotivation(KARINE_MOTIVATION_LINES[Math.floor(Math.random() * KARINE_MOTIVATION_LINES.length)]);
    setMotivationPic(MARTIN_PICS[Math.floor(Math.random() * MARTIN_PICS.length)]);
  };

  // Motivation pop-up: checked at noon and at 6 PM (local time). When the
  // player is behind by more than 50% on total reps, the pop-up shows —
  // at most once per window per day. The timer also catches the moment
  // when the app is already open as noon / 6 PM arrives.
  const checkMotivation = () => {
    const now = new Date();
    const hour = now.getHours();
    const slot = hour === 12 ? 'noon' : hour === 18 ? '18' : null;
    if (!slot) return;
    const wk = computeWeekTotals(history, getMondayStr(localDateStr(now)));
    const mine = person === 'Martin' ? wk.martin : wk.karine;
    const theirs = person === 'Martin' ? wk.karine : wk.martin;
    if (!isBehindByHalf(mine, theirs)) return;
    const key = person === 'Martin' ? 'alleyMotivationLastShown' : 'johnnyMotivationLastShown';
    const today = localDateStr(now);
    if (localStorage.getItem(key) === `${today}-${slot}`) return;
    localStorage.setItem(key, `${today}-${slot}`);
    if (person === 'Martin') showMotivation();
    else showKarineMotivation();
  };
  useEffect(() => {
    checkMotivation();
    const timer = setInterval(checkMotivation, 60000);
    return () => clearInterval(timer);
  }, [scores, person]);
  useEffect(() => {
    if (!syncReady) return;
    const ids = unlockedTrophies.map(t => t.id);
    if (prevUnlockedIdsRef.current === null) {
      prevUnlockedIdsRef.current = ids;
      prevRanksRef.current = { Martin: martinRank.title, Karine: karineRank.title };
      return;
    }
    const newOnes = unlockedTrophies.filter(t => !prevUnlockedIdsRef.current.includes(t.id));
    prevUnlockedIdsRef.current = ids;
    if (newOnes.length > 0) {
      const t = newOnes[0];
      showCelebrationOncePerDay(`trophy-${t.id}`, { pic: celebrationPic(person), title: `🎉 New trophy: ${t.title}!`, subtitle: t.desc });
      return;
    }
    const prevRanks = prevRanksRef.current || {};
    prevRanksRef.current = { Martin: martinRank.title, Karine: karineRank.title };
    if (prevRanks.Martin && prevRanks.Martin !== martinRank.title) {
      showCelebrationOncePerDay(`rankup-Martin-${martinRank.title}`, { pic: celebrationPic('Martin'), title: '🎉 Martin ranked up!', subtitle: `Now ${martinRank.title}` });
    } else if (prevRanks.Karine && prevRanks.Karine !== karineRank.title) {
      showCelebrationOncePerDay(`rankup-Karine-${karineRank.title}`, { pic: celebrationPic('Karine'), title: '🎉 Karine ranked up!', subtitle: `Now ${karineRank.title}` });
    }
  }, [syncReady, unlockedTrophies, martinRank.title, karineRank.title]);

  const yr = calDate.getFullYear();
  const mo = calDate.getMonth();
  const firstDay = new Date(yr, mo, 1).getDay();
  const numDays = new Date(yr, mo + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < firstDay; i++) cells.push(null);
  for (let d = 1; d <= numDays; d++) {
    cells.push({ day: d, dateStr: `${yr}-${String(mo + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}` });
  }

  const selectedDayLogs = history.filter(h => h.date === selectedDay);

  return (
    <div style={s.page}>
      {welcome && (
        <div onClick={() => setWelcome(null)} style={{ position: 'fixed', inset: 0, zIndex: 9999, background: '#000', cursor: 'pointer' }}>
          {welcome.media.endsWith('.mp4') ? (
            <video src={welcome.media} autoPlay muted loop playsInline style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
          ) : (
            <img src={welcome.media} alt="Welcome" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
          )}
          <div style={{ position: 'absolute', left: 0, right: 0, bottom: '9%', textAlign: 'center', padding: '0 24px', textShadow: '0 2px 12px #000, 0 0 4px #000' }}>
            <div style={{ fontSize: '1.35rem', fontWeight: 800, lineHeight: 1.3 }}>{welcome.line}</div>
            <div style={{ marginTop: '12px', fontSize: '0.9rem', color: '#94a3b8' }}>Tap anywhere to continue</div>
          </div>
        </div>
      )}
      {notifBanner && (
        <div style={{ marginBottom: '12px', padding: '12px 14px', background: 'rgba(251,191,36,0.1)', border: '1px solid #f59e0b', borderRadius: '12px', display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
          <div style={{ flex: 1 }}>
            {notifBanner.title && <div style={{ fontWeight: 800, fontSize: '0.95rem', marginBottom: '2px' }}>{notifBanner.title}</div>}
            <div style={{ fontSize: '0.9rem', lineHeight: 1.4 }}>{notifBanner.msg}</div>
          </div>
          <button onClick={() => setNotifBanner(null)} style={{ background: 'none', border: 'none', color: '#94a3b8', fontSize: '1.1rem', cursor: 'pointer', padding: '0 2px' }}>✕</button>
        </div>
      )}
      <style>{`
        * { box-sizing: border-box; }
        /* Narrow screens (Fold cover display): the app sizes everything in
           rem but never sets a base size, so it inherits the browser's —
           Chrome's default renders it smaller than Samsung Internet did.
           Bump the base size on narrow screens only; desktop/tablet and
           the wide inner screen keep the original size. */
        @media (max-width: 600px) {
          html { font-size: 22px; }
          .nav-btn { font-size: 0.64rem !important; padding: 8px 2px !important; letter-spacing: -0.02em; }
        }
        /* Same narrow physical screen, but the browser reports a wide
           viewport (e.g. Chrome "Desktop site" on the Fold cover screen):
           the tall, skinny aspect ratio gives it away — scale up harder. */
        @media (min-width: 601px) and (max-aspect-ratio: 1/2) {
          html { font-size: 28px; }
        }
        @keyframes pulseScore {
          0% { transform: scale(1); }
          50% { transform: scale(1.06); filter: brightness(1.2); }
          100% { transform: scale(1); }
        }
        @keyframes flagSlide {
          0% { transform: translate(-50%, -50%) scale(0.9); }
          50% { transform: translate(-50%, -50%) scale(1.2) rotate(10deg); }
          100% { transform: translate(-50%, -50%) scale(1); }
        }
        @keyframes danceMove {
          0%, 100% { transform: translateY(0) rotate(-10deg); }
          25% { transform: translateY(-16px) rotate(10deg) scale(1.08); }
          50% { transform: translateY(0) rotate(-10deg); }
          75% { transform: translateY(-16px) rotate(10deg) scale(1.08); }
        }
        @keyframes floatHeart {
          0% { transform: translateY(0) scale(0.8); opacity: 0; }
          20% { opacity: 1; }
          100% { transform: translateY(-60px) scale(1.2); opacity: 0; }
        }
        @keyframes thumbsPop {
          0% { transform: translateY(40px) scale(0.4); opacity: 0; }
          18% { transform: translateY(-10px) scale(1.12); opacity: 1; }
          30% { transform: translateY(0) scale(0.96); }
          42% { transform: translateY(-6px) scale(1.04) rotate(-4deg); }
          54% { transform: translateY(0) scale(1) rotate(3deg); }
          66% { transform: translateY(-4px) rotate(-2deg); }
          80% { transform: translateY(0) rotate(0deg); opacity: 1; }
          100% { transform: translateY(-20px) scale(0.9); opacity: 0; }
        }
        @keyframes popIn {
          0% { transform: scale(0.6); opacity: 0; }
          60% { transform: scale(1.08); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
        @keyframes flameFlicker {
          0%, 100% { transform: scale(1) rotate(-2deg); filter: brightness(1); }
          25% { transform: scale(1.15) rotate(2deg); filter: brightness(1.25); }
          50% { transform: scale(0.95) rotate(-3deg); filter: brightness(0.95); }
          75% { transform: scale(1.12) rotate(3deg); filter: brightness(1.2); }
        }
        .pulse-martin { animation: pulseScore 0.5s ease-in-out; }
        .pulse-karine { animation: pulseScore 0.5s ease-in-out; }
        .flag-anim { animation: flagSlide 0.5s ease-in-out; }
      `}</style>

      <div style={s.container}>
        <header style={s.header}>
          <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={s.badge}>COUPLES REPS ARENA</span>
            <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {isOneSignalConfigured() && notifState !== 'unsupported' && (
                <button
                  onClick={async () => {
                    if (notifState !== 'on') {
                      const ok = await enableNotifications(person);
                      setNotifState(ok ? 'on' : 'denied');
                    }
                  }}
                  disabled={notifState === 'on'}
                  style={{ background: notifState === 'on' ? 'rgba(74,222,128,0.15)' : notifState === 'denied' ? 'rgba(248,113,113,0.12)' : 'rgba(56,189,248,0.12)', color: notifState === 'on' ? '#4ade80' : notifState === 'denied' ? '#f87171' : '#38bdf8', border: '1px solid #1e293b', borderRadius: '99px', padding: '3px 8px', fontSize: '0.68rem', fontWeight: 700, cursor: notifState === 'on' ? 'default' : 'pointer' }}
                >
                  {notifState === 'on' ? '🔔 Notifications on' : notifState === 'denied' ? '🔕 Notifications blocked' : '🔔 Enable notifications'}
                </button>
              )}
              <span style={{ fontSize: '0.72rem', fontWeight: 700, color: syncStatus.includes('Live') ? '#4ade80' : '#fbbf24' }}>{syncStatus}</span>
            </span>
          </div>
          <div>
            <h1 style={s.title}>Martin vs. Karine</h1>
            <p style={s.subtitle}>Pure Repetition Counter &amp; Showdown</p>
          </div>
          <div style={s.scoreCardsRow}>
            <div style={{ ...s.playerCard, borderColor: martinReps >= karineReps ? '#38bdf8' : '#1e293b' }} className={animateScore === 'Martin' ? 'pulse-martin' : ''}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
                <span style={{ color: '#38bdf8', fontWeight: 700, fontSize: '0.9rem' }}>Martin {martinReps > karineReps && '👑'}</span>
                <span style={{ fontSize: '0.62rem', fontWeight: 800, color: martinRank.color, background: 'rgba(255,255,255,0.05)', padding: '2px 5px', borderRadius: '4px' }}>{martinRank.title}</span>
              </div>
              <div style={s.scoreNum}>{martinReps.toLocaleString()} <span style={s.unit}>reps this week</span></div>
              <div style={{ fontSize: '0.85rem', fontWeight: 800, marginTop: '6px', padding: '5px 8px', borderRadius: '8px', background: streaks.Martin.current > 0 ? 'rgba(251,146,60,0.15)' : 'rgba(100,116,139,0.12)', border: `1px solid ${streaks.Martin.current > 0 ? 'rgba(251,146,60,0.45)' : '#1e293b'}`, color: streaks.Martin.current > 0 ? '#fdba74' : '#94a3b8' }}>
                {streaks.Martin.current > 0 ? (<><span style={{ display: 'inline-block', animation: 'flameFlicker 1.2s ease-in-out infinite' }}>🔥</span> {streaks.Martin.current}-day streak</>) : 'No streak yet — log today!'}
                {streaks.Martin.best > 0 && <span style={{ color: '#64748b', fontWeight: 600 }}> · best {streaks.Martin.best}</span>}
                {streaks.Martin.current > 0 && !streaks.Martin.loggedToday && !streaks.Martin.restingToday && <span style={{ color: '#fbbf24' }}> · log today to keep it alive!</span>}
                {streaks.Martin.restingToday && <span style={{ color: '#a78bfa' }}> · 😴 rest day</span>}
                {streaks.Martin.loggedToday && <span style={{ color: '#4ade80' }}> · ✓ today</span>}
                {streaks.Martin.current > 0 && <span style={{ color: '#7dd3fc' }}> · {streaks.Martin.freezeAvailableThisWeek ? '❄️ Freeze ready' : '❄️ Freeze used'}</span>}
              </div>
            </div>
            <div style={{ ...s.playerCard, borderColor: karineReps > martinReps ? '#f472b6' : '#1e293b' }} className={animateScore === 'Karine' ? 'pulse-karine' : ''}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
                <span style={{ color: '#f472b6', fontWeight: 700, fontSize: '0.9rem' }}>Karine {karineReps > martinReps && '👑'}</span>
                <span style={{ fontSize: '0.62rem', fontWeight: 800, color: karineRank.color, background: 'rgba(255,255,255,0.05)', padding: '2px 5px', borderRadius: '4px' }}>{karineRank.title}</span>
              </div>
              <div style={s.scoreNum}>{karineReps.toLocaleString()} <span style={s.unit}>reps this week</span></div>
              <div style={{ fontSize: '0.85rem', fontWeight: 800, marginTop: '6px', padding: '5px 8px', borderRadius: '8px', background: streaks.Karine.current > 0 ? 'rgba(251,146,60,0.15)' : 'rgba(100,116,139,0.12)', border: `1px solid ${streaks.Karine.current > 0 ? 'rgba(251,146,60,0.45)' : '#1e293b'}`, color: streaks.Karine.current > 0 ? '#fdba74' : '#94a3b8' }}>
                {streaks.Karine.current > 0 ? (<><span style={{ display: 'inline-block', animation: 'flameFlicker 1.2s ease-in-out infinite' }}>🔥</span> {streaks.Karine.current}-day streak</>) : 'No streak yet — log today!'}
                {streaks.Karine.best > 0 && <span style={{ color: '#64748b', fontWeight: 600 }}> · best {streaks.Karine.best}</span>}
                {streaks.Karine.current > 0 && !streaks.Karine.loggedToday && !streaks.Karine.restingToday && <span style={{ color: '#fbbf24' }}> · log today to keep it alive!</span>}
                {streaks.Karine.restingToday && <span style={{ color: '#a78bfa' }}> · 😴 rest day</span>}
                {streaks.Karine.loggedToday && <span style={{ color: '#4ade80' }}> · ✓ today</span>}
                {streaks.Karine.current > 0 && <span style={{ color: '#7dd3fc' }}> · {streaks.Karine.freezeAvailableThisWeek ? '❄️ Freeze ready' : '❄️ Freeze used'}</span>}
              </div>
            </div>
          </div>
        </header>

        {dailyTaunt && (
          <div style={s.tauntBanner}>
            <span style={{ fontSize: '1.1rem' }}>📣</span> <div>{dailyTaunt}</div>
          </div>
        )}

        <div style={s.panel}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '4px' }}>
            <span style={{ fontWeight: 600, fontSize: '0.82rem', color: '#94a3b8' }}>🪢 Live Tug-of-War Bar</span>
            <span style={{ fontWeight: 600, fontSize: '0.82rem', color: '#f8fafc' }}>
              {martinReps === karineReps ? 'Tie game!' : martinReps > karineReps ? `Martin leads (+${(martinReps - karineReps).toLocaleString()})` : `Karine leads (+${(karineReps - martinReps).toLocaleString()})`}
            </span>
          </div>
          <div style={s.tugOuter}>
            <div style={{ ...s.tugM, width: `${martinPct}%`, transition: 'width 0.5s ease-in-out' }}>{martinPct > 15 && `M: ${martinPct}%`}</div>
            <div style={s.tugFlag} className="flag-anim">🚩</div>
            <div style={{ ...s.tugK, width: `${100 - martinPct}%`, transition: 'width 0.5s ease-in-out' }}>{100 - martinPct > 15 && `K: ${100 - martinPct}%`}</div>
          </div>
        </div>

        <div style={s.panel}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px', flexWrap: 'wrap', gap: '4px' }}>
            <span style={{ fontWeight: 700, fontSize: '0.95rem' }}>🏆 Weekly Showdown</span>
            <span style={{ fontSize: '0.75rem', color: '#94a3b8', fontWeight: 600 }}>Week of {fmtShortDate(thisWeekStart)} – {fmtShortDate(thisWeekEnd)} · winner crowned Monday</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem', fontWeight: 800, marginBottom: '6px' }}>
            <span style={{ color: '#38bdf8' }}>Martin: {weekTotals.martin.toLocaleString()}</span>
            <span style={{ color: '#f472b6' }}>Karine: {weekTotals.karine.toLocaleString()}</span>
          </div>
          <div style={s.tugOuter}>
            <div style={{ ...s.tugM, width: `${weekTotals.martin + weekTotals.karine === 0 ? 50 : Math.round((weekTotals.martin / (weekTotals.martin + weekTotals.karine)) * 100)}%`, transition: 'width 0.5s ease-in-out' }} />
            <div style={{ ...s.tugK, width: `${weekTotals.martin + weekTotals.karine === 0 ? 50 : 100 - Math.round((weekTotals.martin / (weekTotals.martin + weekTotals.karine)) * 100)}%`, transition: 'width 0.5s ease-in-out' }} />
          </div>
          <div style={{ fontSize: '0.8rem', color: '#cbd5e1', marginTop: '8px' }}>
            {weekLeader ? `${weekLeader} leads this week` : 'Tied this week'} · {daysLeftInWeek === 0 ? 'last day — ends tonight!' : `${daysLeftInWeek} day${daysLeftInWeek === 1 ? '' : 's'} left`}
          </div>
          <div style={{ fontSize: '0.75rem', color: '#94a3b8', marginTop: '4px' }}>This week's loser owes the winner a forfeit 😈</div>
          {weeklyWins.length > 0 && (
            <div style={{ marginTop: '10px', borderTop: '1px solid #1e293b', paddingTop: '8px' }}>
              <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#fbbf24', marginBottom: '4px' }}>👑 Hall of Champions — Martin {martinWeekWins} · Karine {karineWeekWins}</div>
              {[...weeklyWins].sort((a, b) => b.weekStart.localeCompare(a.weekStart)).slice(0, 5).map(w => (
                <div key={w.weekStart} style={{ fontSize: '0.78rem', color: '#cbd5e1', padding: '2px 0' }}>
                  Week of {fmtShortDate(w.weekStart)}: <strong style={{ color: w.winner === 'Martin' ? '#38bdf8' : w.winner === 'Karine' ? '#f472b6' : '#94a3b8' }}>{w.winner === 'Tie' ? 'Tie' : `${w.winner} won`}</strong> ({w.martin}–{w.karine})
                </div>
              ))}
            </div>
          )}
          {forfeitWeeks.map(latestWin => {
            const loser = latestWin.winner === 'Martin' ? 'Karine' : 'Martin';
            const stashOwner = latestWin.forfeitStash || null;
            const otherPool = stashOwner && stashOwner !== person ? stashPools[stashOwner.toLowerCase()] : undefined;
            const otherWheel = otherPool ? wheelPool(otherPool) : null;
            const changeStashBtn = (
              <button onClick={() => updateWeeklyWin(latestWin.weekStart, { forfeitStash: null })} style={{ background: 'none', border: 'none', color: '#64748b', fontSize: '0.75rem', cursor: 'pointer', alignSelf: 'center' }}>← Choose a different stash</button>
            );
            return (
            <div key={latestWin.weekStart} style={{ marginTop: '10px', borderTop: '1px solid #1e293b', paddingTop: '8px' }}>
              <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#f472b6', marginBottom: '6px' }}>💸 Forfeit — week of {fmtShortDate(latestWin.weekStart)}</div>
              {!latestWin.forfeit ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {person !== latestWin.winner ? (
                    <div style={{ fontSize: '0.82rem', color: '#cbd5e1' }}>😈 Waiting for {latestWin.winner} to spin the forfeit wheel…</div>
                  ) : !stashOwner ? (
                    <>
                      <div style={{ fontSize: '0.82rem', color: '#cbd5e1' }}>🏆 You won the week, {latestWin.winner}! The wheel draws at random from ONE secret library — winner picks whose:</div>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        {['Martin', 'Karine'].map(owner => (
                          <button key={owner} onClick={() => updateWeeklyWin(latestWin.weekStart, { forfeitStash: owner })} style={{ ...s.primaryBtn, background: owner === 'Martin' ? '#0284c7' : '#db2777', fontSize: '0.85rem', padding: '8px 12px', flex: 1 }}>
                            🎡 {owner}'s forfeits{owner === latestWin.winner ? ' (your stash)' : ''}
                          </button>
                        ))}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>Winner's choice — {loser} doesn't get a say 😈</div>
                    </>
                  ) : stashOwner === person ? (
                    vaultUnlockedFor !== person ? (
                      <>
                        <button onClick={() => setTab('vault')} style={{ ...s.primaryBtn, background: '#db2777', fontSize: '0.85rem', padding: '8px 12px' }}>🔒 Unlock your secret library to spin the wheel</button>
                        {changeStashBtn}
                      </>
                    ) : vaultItems.length === 0 ? (
                      <>
                        <button onClick={() => setTab('vault')} style={{ ...s.primaryBtn, background: '#db2777', fontSize: '0.85rem', padding: '8px 12px' }}>Add forfeits to your secret library first</button>
                        {changeStashBtn}
                      </>
                    ) : (
                      <>
                        <div style={{ fontSize: '0.78rem', color: '#94a3b8' }}>Spin to pick {loser}'s forfeit from your secret library. One spin, no do-overs. {wheelCycleReset ? 'Every forfeit has had a turn — the whole library is back in play.' : `${wheelItems.length} of ${vaultItems.length} still in play; spun ones are set aside until all have had a turn.`}</div>
                        <SpinWheel items={wheelItems} onResult={(item) => handleForfeitResult(latestWin.weekStart, item)} />
                        {changeStashBtn}
                      </>
                    )
                  ) : otherPool === undefined ? (
                    <div style={{ fontSize: '0.82rem', color: '#cbd5e1' }}>Loading {stashOwner}'s secret library…</div>
                  ) : otherPool.length === 0 ? (
                    <>
                      <div style={{ fontSize: '0.82rem', color: '#cbd5e1' }}>{stashOwner}'s secret library is empty — nothing to draw from it.</div>
                      {changeStashBtn}
                    </>
                  ) : (
                    <>
                      <div style={{ fontSize: '0.78rem', color: '#94a3b8' }}>Spin to pick {loser}'s forfeit from {stashOwner}'s secret library. One spin, no do-overs. {otherWheel.cycleReset ? 'Every forfeit has had a turn — the whole library is back in play.' : `${otherWheel.items.length} of ${otherPool.length} still in play; spun ones are set aside until all have had a turn.`}</div>
                      <SpinWheel items={otherWheel.items} onResult={(item) => handleForfeitResult(latestWin.weekStart, item, stashOwner, otherPool, otherWheel.cycleReset)} />
                      {changeStashBtn}
                    </>
                  )}
                </div>
              ) : !latestWin.forfeitPaid ? (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '0.82rem', color: '#cbd5e1' }}>{latestWin.winner === 'Martin' ? 'Karine' : 'Martin'} owes: <strong style={{ color: '#f8fafc' }}>{latestWin.forfeit}</strong>{latestWin.forfeitStars > 0 && <> <Stars value={latestWin.forfeitStars} size={16} /></>}</span>
                  <button onClick={() => updateWeeklyWin(latestWin.weekStart, { forfeitPaid: true })} style={{ ...s.smallBtn, color: '#4ade80', borderColor: '#4ade80' }}>✓ Paid</button>
                </div>
              ) : (
                <div style={{ fontSize: '0.82rem', color: '#4ade80', fontWeight: 700 }}>✓ Forfeit settled: {latestWin.forfeit}{latestWin.forfeitStars > 0 && <> <Stars value={latestWin.forfeitStars} size={16} /></>}</div>
              )}
            </div>
            );
          })}
        </div>

        <div style={s.panel}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '4px' }}>
            <span style={{ fontWeight: 700, fontSize: '0.95rem' }}>📊 This Week</span>
            <span style={{ fontSize: '0.75rem', color: '#94a3b8', fontWeight: 600 }}>
              <span style={{ color: '#38bdf8' }}>■ Martin</span> · <span style={{ color: '#f472b6' }}>■ Karine</span>
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'stretch', gap: '4px', height: '118px' }}>
            {weekDaily.map(d => (
              <div key={d.dateStr} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', background: d.dateStr === todayDateStr ? 'rgba(56,189,248,0.08)' : 'transparent', borderRadius: '8px', padding: '4px 0' }}>
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: '3px', height: '88px' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
                    {d.martin > 0 && <span style={{ fontSize: '0.62rem', fontWeight: 800, color: '#38bdf8' }}>{d.martin}</span>}
                    <div style={{ width: '12px', height: `${Math.max(3, (d.martin / weekMax) * 72)}px`, background: d.martin > 0 ? '#0284c7' : '#1e293b', borderRadius: '3px 3px 0 0' }} />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
                    {d.karine > 0 && <span style={{ fontSize: '0.62rem', fontWeight: 800, color: '#f472b6' }}>{d.karine}</span>}
                    <div style={{ width: '12px', height: `${Math.max(3, (d.karine / weekMax) * 72)}px`, background: d.karine > 0 ? '#db2777' : '#1e293b', borderRadius: '3px 3px 0 0' }} />
                  </div>
                </div>
                <span style={{ fontSize: '0.68rem', fontWeight: d.dateStr === todayDateStr ? 800 : 600, color: d.dateStr === todayDateStr ? '#f8fafc' : '#94a3b8', marginTop: '4px' }}>{d.label}</span>
              </div>
            ))}
          </div>
        </div>

        <div style={s.nav}>
          <div style={{ display: 'flex', gap: '3px', width: '100%', justifyContent: 'space-between' }}>
            <button onClick={() => setTab('arena')} className="nav-btn" style={{ ...s.navBtn, background: tab === 'arena' ? '#1e293b' : 'transparent', color: tab === 'arena' ? '#38bdf8' : '#94a3b8', flex: 1 }}>💪 Logger</button>
            <button onClick={() => setTab('cal')} className="nav-btn" style={{ ...s.navBtn, background: tab === 'cal' ? '#1e293b' : 'transparent', color: tab === 'cal' ? '#38bdf8' : '#94a3b8', flex: 1 }}>🗓️ Calendar</button>
            <button onClick={() => setTab('goals')} className="nav-btn" style={{ ...s.navBtn, background: tab === 'goals' ? '#1e293b' : 'transparent', color: tab === 'goals' ? '#38bdf8' : '#94a3b8', flex: 1 }}>🏆 Goals</button>
            <button onClick={() => setTab('vault')} className="nav-btn" style={{ ...s.navBtn, background: tab === 'vault' ? '#1e293b' : 'transparent', color: tab === 'vault' ? '#38bdf8' : '#94a3b8', flex: 1 }}>🔒 Forfeits</button>
            <button onClick={() => setTab('metrics')} className="nav-btn" style={{ ...s.navBtn, background: tab === 'metrics' ? '#1e293b' : 'transparent', color: tab === 'metrics' ? '#38bdf8' : '#94a3b8', flex: 1 }}>📊 Metrics</button>
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', width: '100%', justifyContent: 'space-between', borderTop: '1px solid #1e293b', paddingTop: '10px' }}>
            <span style={{ fontSize: '0.82rem', color: '#94a3b8', fontWeight: 600 }}>Active Logger:</span>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button onClick={() => setActiveLogger('Martin')} style={{ ...s.toggleBtn, background: person === 'Martin' ? '#0284c7' : '#1e293b' }}>Martin</button>
              <button onClick={() => setActiveLogger('Karine')} style={{ ...s.toggleBtn, background: person === 'Karine' ? '#db2777' : '#1e293b' }}>Karine</button>
            </div>
          </div>
        </div>

        {tab === 'arena' && (
          <div style={s.grid2}>
            <div style={s.panel}>
              <h3 style={{ marginTop: 0, marginBottom: '6px', fontSize: '1.1rem' }}>Log Reps for <span style={{ color: person === 'Martin' ? '#38bdf8' : '#f472b6' }}>{person}</span></h3>
              <p style={{ color: '#94a3b8', fontSize: '0.82rem', marginBottom: '14px' }}>Tap a quick add button or enter custom reps:</p>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px', marginBottom: '14px' }}>
                <button onClick={() => logReps(person, 10, 'Quick Set')} style={s.quickBtn}>⚡ +10 Reps</button>
                <button onClick={() => logReps(person, 20, 'Power Set')} style={s.quickBtn}>🔥 +20 Reps</button>
                <button onClick={() => logReps(person, 50, 'Beast Set')} style={s.quickBtn}>🦍 +50 Reps</button>
                <button onClick={() => logReps(person, 100, 'Century Set')} style={s.quickBtn}>👑 +100 Reps</button>
              </div>

              {(() => {
                const st = streaks[person];
                const used = st.restUsedThisWeek;
                const isRest = (restDays[person] || []).includes(todayDateStr);
                const full = !isRest && used >= MAX_REST_DAYS_PER_WEEK;
                return (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '14px', padding: '8px 10px', border: '1px solid #1e293b', borderRadius: '10px' }}>
                    <span style={{ fontSize: '0.8rem', color: '#a78bfa', fontWeight: 700 }}>😴 Rest days: {used} of {MAX_REST_DAYS_PER_WEEK} this week</span>
                    <button
                      onClick={toggleRestToday}
                      disabled={full || (!isRest && st.loggedToday)}
                      style={{ ...s.smallBtn, color: isRest ? '#f8fafc' : '#a78bfa', borderColor: '#a78bfa', background: isRest ? '#6d28d9' : '#1e293b', opacity: (full || (!isRest && st.loggedToday)) ? 0.4 : 1 }}
                    >
                      {isRest ? 'Resting today ✓ (undo)' : st.loggedToday ? 'Already logged today' : full ? 'No rest days left' : 'Rest today'}
                    </button>
                  </div>
                );
              })()}

              <div style={{ display: 'flex', gap: '8px', marginBottom: '14px' }}>
                <input
                  type="text"
                  placeholder={`Taunt ${person === 'Martin' ? 'Karine' : 'Martin'}…`}
                  value={tauntInput}
                  maxLength={140}
                  onChange={e => setTauntInput(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') sendTaunt(); }}
                  style={{ ...s.input, flex: 1 }}
                />
                <button
                  onClick={sendTaunt}
                  disabled={tauntSending || !tauntInput.trim()}
                  style={{ ...s.primaryBtn, background: person === 'Martin' ? '#0284c7' : '#db2777', opacity: tauntSending || !tauntInput.trim() ? 0.5 : 1 }}
                >
                  😏 Taunt
                </button>
              </div>
              {tauntSent && <p style={{ color: '#4ade80', fontSize: '0.82rem', margin: '0 0 14px' }}>✓ Taunt sent!</p>}

              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="number"
                  placeholder="Custom count"
                  value={repInput}
                  onChange={e => setRepInput(e.target.value)}
                  style={{ ...s.input, flex: 1 }}
                />
                <button
                  onClick={() => logReps(person, repInput, 'General Reps')}
                  style={{ ...s.primaryBtn, background: person === 'Martin' ? '#0284c7' : '#db2777' }}
                >
                  Add
                </button>
              </div>
            </div>

            <div style={s.panel}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <h3 style={{ margin: 0, fontSize: '1.1rem' }}>📋 Rep Feed</h3>
                <div style={{ display: 'flex', gap: '6px' }}>
                  {history.length > 0 && <button onClick={undoLast} style={s.smallBtn}>Undo</button>}
                </div>
              </div>

              {history.length === 0 ? <p style={{ color: '#64748b', fontSize: '0.85rem' }}>No reps logged yet.</p> : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '280px', overflowY: 'auto' }}>
                  {history.slice(0, 10).map(i => (
                    <div key={i.id} style={s.feedItem}>
                      <div>
                        <strong style={{ color: i.person === 'Martin' ? '#38bdf8' : '#f472b6' }}>{i.person}</strong> — {i.reps} reps <span style={{ color: '#94a3b8', fontSize: '0.8rem' }}>({i.label})</span>
                      </div>
                      <span style={{ color: '#64748b', fontSize: '0.75rem' }}>{i.time}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'cal' && (
          <div style={s.grid2}>
            <div style={s.panel}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                <button onClick={() => setCalDate(new Date(yr, mo - 1, 1))} style={s.smallBtn}>◀ Prev</button>
                <h3 style={{ margin: 0, fontSize: '1.05rem' }}>{calDate.toLocaleString('default', { month: 'short', year: 'numeric' })}</h3>
                <button onClick={() => setCalDate(new Date(yr, mo + 1, 1))} style={s.smallBtn}>Next ▶</button>
              </div>

              <div style={s.calGrid}>
                {['Su','Mo','Tu','We','Th','Fr','Sa'].map(d => <div key={d} style={{ textAlign: 'center', fontSize: '0.72rem', fontWeight: 700, color: '#64748b', paddingBottom: '4px' }}>{d}</div>)}
                {cells.map((c, idx) => {
                  if (!c) return <div key={idx} style={{ height: '72px' }} />;
                  const dayLogs = history.filter(h => h.date === c.dateStr);
                  const mReps = dayLogs.filter(l => l.person === 'Martin').reduce((a, b) => a + b.reps, 0);
                  const kReps = dayLogs.filter(l => l.person === 'Karine').reduce((a, b) => a + b.reps, 0);
                  const isSel = selectedDay === c.dateStr;

                  return (
                    <button
                      key={c.dateStr}
                      onClick={() => setSelectedDay(c.dateStr)}
                      style={{
                        height: '72px',
                        borderRadius: '10px',
                        border: `2px solid ${isSel ? '#fbbf24' : (mReps > 0 || kReps > 0) ? '#334155' : '#1e293b'}`,
                        background: isSel ? '#1e293b' : '#000000',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'flex-start',
                        paddingTop: '6px',
                        cursor: 'pointer',
                        color: '#fff'
                      }}
                    >
                      <span style={{ fontWeight: 700, fontSize: '0.82rem', marginBottom: '4px' }}>{c.day}</span>
                      <div style={{ display: 'flex', flexDirection: 'column', fontSize: '0.62rem', gap: '2px', width: '100%', padding: '0 2px' }}>
                        {mReps > 0 && <div style={{ background: 'rgba(2, 132, 199, 0.3)', color: '#38bdf8', borderRadius: '3px', fontWeight: 800, padding: '1px 0' }}>M:{mReps}</div>}
                        {kReps > 0 && <div style={{ background: 'rgba(219, 39, 119, 0.3)', color: '#f472b6', borderRadius: '3px', fontWeight: 800, padding: '1px 0' }}>K:{kReps}</div>}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={s.panel}>
              <h3 style={{ marginTop: 0, marginBottom: '10px', fontSize: '1.05rem' }}>Breakdown for {selectedDay}</h3>
              {selectedDayLogs.length === 0 ? <p style={{ color: '#64748b', fontSize: '0.85rem' }}>No rep sessions recorded on this date.</p> : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {selectedDayLogs.map(item => (
                    <div key={item.id} style={s.feedItem}>
                      <div>
                        <strong style={{ color: item.person === 'Martin' ? '#38bdf8' : '#f472b6' }}>{item.person}</strong> — {item.reps} reps ({item.label})
                      </div>
                      <span style={{ color: '#64748b', fontSize: '0.75rem' }}>{item.time}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'goals' && (
          <div style={{ display: 'flex', gap: '6px', marginBottom: '14px' }}>
            <button onClick={() => setGoalsView('challenges')} className="nav-btn" style={{ ...s.navBtn, flex: 1, background: goalsView === 'challenges' ? '#1e293b' : 'transparent', color: goalsView === 'challenges' ? '#fbbf24' : '#94a3b8', border: '1px solid #1e293b' }}>🎯 Challenges</button>
            <button onClick={() => setGoalsView('trophies')} className="nav-btn" style={{ ...s.navBtn, flex: 1, background: goalsView === 'trophies' ? '#1e293b' : 'transparent', color: goalsView === 'trophies' ? '#fbbf24' : '#94a3b8', border: '1px solid #1e293b' }}>🏆 Trophies</button>
          </div>
        )}

        {tab === 'metrics' && (
          <Metrics history={history} scores={scores} weeklyWins={weeklyWins} restDays={restDays} streaks={streaks} todayStr={todayDateStr} s={s} />
        )}

        {tab === 'vault' && (
          <>
            <ForfeitVault db={db} person={person} unlockedFor={vaultUnlockedFor} setUnlockedFor={setVaultUnlockedFor} items={vaultItems} setItems={setVaultItems} s={s} />
            <div style={s.panel}>
              <h3 style={{ marginTop: 0, marginBottom: '4px', fontSize: '1.1rem' }}>📜 Forfeit History</h3>
              <p style={{ color: '#94a3b8', fontSize: '0.82rem', marginBottom: '12px' }}>Every week's result and forfeit. Unpaid ones stay on the home screen until they're marked Paid.</p>
              {weeklyWins.length === 0 ? (
                <div style={{ fontSize: '0.82rem', color: '#94a3b8' }}>No weekly results yet.</div>
              ) : [...weeklyWins].sort((a, b) => b.weekStart.localeCompare(a.weekStart)).map(w => {
                const loser = w.winner === 'Martin' ? 'Karine' : 'Martin';
                const status = w.winner === 'Tie' ? 'tie' : w.forfeitPaid ? 'paid' : w.forfeit ? 'owed' : 'spin';
                const colour = { tie: '#94a3b8', paid: '#4ade80', owed: '#f87171', spin: '#fbbf24' }[status];
                const label = { tie: 'Tie, no forfeit', paid: '✓ Paid', owed: 'Owed', spin: 'Not spun yet' }[status];
                return (
                  <div key={w.weekStart} style={{ borderTop: '1px solid #1e293b', padding: '8px 0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '0.8rem', color: '#cbd5e1' }}>
                        Week of {fmtShortDate(w.weekStart)} · <strong style={{ color: w.winner === 'Martin' ? '#38bdf8' : w.winner === 'Karine' ? '#f472b6' : '#94a3b8' }}>{w.winner === 'Tie' ? 'Tie' : `${w.winner} won`}</strong> ({w.martin}–{w.karine})
                      </div>
                      {w.winner !== 'Tie' && (
                        <div style={{ fontSize: '0.85rem', color: '#f8fafc', marginTop: '2px', overflowWrap: 'anywhere' }}>
                          {loser} {w.forfeitPaid ? 'paid' : 'owes'}: {w.forfeit || '—'}{w.forfeitStars > 0 && <> <Stars value={w.forfeitStars} size={15} /></>}{w.forfeit && w.forfeitStash && <span style={{ fontSize: '0.72rem', color: '#94a3b8' }}> (drawn from {w.forfeitStash}'s stash)</span>}
                        </div>
                      )}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px', flexShrink: 0 }}>
                      <span style={{ fontSize: '0.75rem', fontWeight: 800, color: colour }}>{label}</span>
                      {status === 'owed' && (
                        <button onClick={() => updateWeeklyWin(w.weekStart, { forfeitPaid: true })} style={{ ...s.smallBtn, color: '#4ade80', borderColor: '#4ade80' }}>✓ Paid</button>
                      )}
                      {status === 'paid' && (
                        <button onClick={() => updateWeeklyWin(w.weekStart, { forfeitPaid: false })} style={{ ...s.smallBtn, color: '#f87171', borderColor: '#f87171' }}>Not paid</button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {tab === 'goals' && goalsView === 'trophies' && (
          <div style={s.panel}>
            <h3 style={{ marginTop: 0, marginBottom: '4px', fontSize: '1.1rem' }}>🏆 Trophy Room</h3>
            <p style={{ color: '#94a3b8', fontSize: '0.82rem', marginBottom: '16px' }}>Unlock achievements together as your reps climb!</p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px' }}>
              {TROPHIES.map(t => {
                const unlocked = t.check(martinAll, karineAll, history, streaks, weeklyWins);
                return (
                  <div key={t.id} style={{ background: '#000000', border: `2px solid ${unlocked ? '#fbbf24' : '#1e293b'}`, borderRadius: '12px', padding: '12px', textAlign: 'center', opacity: unlocked ? 1 : 0.4 }}>
                    <span style={{ fontSize: '2rem', display: 'block', marginBottom: '6px' }}>{t.icon}</span>
                    <h4 style={{ margin: '0 0 2px 0', fontSize: '0.9rem' }}>{t.title}</h4>
                    <p style={{ fontSize: '0.72rem', color: '#94a3b8', margin: 0 }}>{t.desc}</p>
                    <div style={{ marginTop: '8px', fontSize: '0.68rem', fontWeight: 800, color: unlocked ? '#fbbf24' : '#64748b' }}>
                      {unlocked ? '✓ UNLOCKED' : '🔒 LOCKED'}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'goals' && goalsView === 'challenges' && (
          <div style={s.panel}>
            <h3 style={{ marginTop: 0, marginBottom: '4px', fontSize: '1.1rem' }}>🎯 Challenges</h3>
            <p style={{ color: '#94a3b8', fontSize: '0.82rem', marginBottom: '16px' }}>Live races and goals — progress updates as you log. Daily challenges reset at midnight, weekly ones on Monday.</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ background: '#000000', border: '1px solid #1e293b', borderRadius: '12px', padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontWeight: 800, fontSize: '0.95rem' }}>⚡ Daily Dash</span>
                  <span style={{ fontSize: '0.75rem', fontWeight: 800, color: dashWinner ? '#fbbf24' : '#94a3b8' }}>{dashWinner ? `🏆 ${dashWinner} won!` : 'In progress'}</span>
                </div>
                <p style={{ fontSize: '0.8rem', color: '#94a3b8', margin: '0 0 10px 0' }}>First to 50 reps today takes the day.</p>
                {progressRow('#38bdf8', 'Martin', todayTotals.Martin, 50)}
                {progressRow('#f472b6', 'Karine', todayTotals.Karine, 50)}
              </div>

              <div style={{ background: '#000000', border: '1px solid #1e293b', borderRadius: '12px', padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontWeight: 800, fontSize: '0.95rem' }}>💯 Century Day</span>
                  <span style={{ fontSize: '0.75rem', fontWeight: 800, color: (todayTotals.Martin >= 100 || todayTotals.Karine >= 100) ? '#fbbf24' : '#94a3b8' }}>
                    {todayTotals.Martin >= 100 && todayTotals.Karine >= 100 ? '✅ Both did it!' : todayTotals.Martin >= 100 ? '✅ Done by Martin' : todayTotals.Karine >= 100 ? '✅ Done by Karine' : 'In progress'}
                  </span>
                </div>
                <p style={{ fontSize: '0.8rem', color: '#94a3b8', margin: '0 0 10px 0' }}>Hit 100 reps in a single day.</p>
                {progressRow('#38bdf8', 'Martin', todayTotals.Martin, 100)}
                {progressRow('#f472b6', 'Karine', todayTotals.Karine, 100)}
              </div>

              <div style={{ background: '#000000', border: '1px solid #1e293b', borderRadius: '12px', padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontWeight: 800, fontSize: '0.95rem' }}>🌟 Perfect Week</span>
                  <span style={{ fontSize: '0.75rem', fontWeight: 800, color: (weekDaysLogged.Martin >= 7 || weekDaysLogged.Karine >= 7) ? '#fbbf24' : '#94a3b8' }}>
                    {weekDaysLogged.Martin >= 7 && weekDaysLogged.Karine >= 7 ? '✅ Both did it!' : weekDaysLogged.Martin >= 7 ? '✅ Done by Martin' : weekDaysLogged.Karine >= 7 ? '✅ Done by Karine' : 'In progress'}
                  </span>
                </div>
                <p style={{ fontSize: '0.8rem', color: '#94a3b8', margin: '0 0 10px 0' }}>Log reps every day this week, Monday to Sunday.</p>
                {progressRow('#38bdf8', 'Martin', weekDaysLogged.Martin, 7)}
                {progressRow('#f472b6', 'Karine', weekDaysLogged.Karine, 7)}
              </div>

              <div style={{ background: '#000000', border: '1px solid #1e293b', borderRadius: '12px', padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontWeight: 800, fontSize: '0.95rem' }}>🚀 Weekly 500</span>
                  <span style={{ fontSize: '0.75rem', fontWeight: 800, color: week500Winner ? '#fbbf24' : '#94a3b8' }}>{week500Winner ? `🏆 ${week500Winner} won!` : 'In progress'}</span>
                </div>
                <p style={{ fontSize: '0.8rem', color: '#94a3b8', margin: '0 0 10px 0' }}>First to 500 reps this week.</p>
                {progressRow('#38bdf8', 'Martin', weekTotals.martin, 500)}
                {progressRow('#f472b6', 'Karine', weekTotals.karine, 500)}
              </div>

              <div style={{ background: '#000000', border: '1px solid #1e293b', borderRadius: '12px', padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontWeight: 800, fontSize: '0.95rem' }}>💨 Sprint 100</span>
                  <span style={{ fontSize: '0.75rem', fontWeight: 800, color: sprint100Winner ? '#fbbf24' : '#94a3b8' }}>{sprint100Winner ? `🏆 ${sprint100Winner} won!` : 'In progress'}</span>
                </div>
                <p style={{ fontSize: '0.8rem', color: '#94a3b8', margin: '0 0 10px 0' }}>First to 100 reps today.</p>
                {progressRow('#38bdf8', 'Martin', todayTotals.Martin, 100)}
                {progressRow('#f472b6', 'Karine', todayTotals.Karine, 100)}
              </div>

              <div style={{ background: '#000000', border: '1px solid #1e293b', borderRadius: '12px', padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontWeight: 800, fontSize: '0.95rem' }}>🏁 Weekly 1,000</span>
                  <span style={{ fontSize: '0.75rem', fontWeight: 800, color: week1000Winner ? '#fbbf24' : '#94a3b8' }}>{week1000Winner ? `🏆 ${week1000Winner} won!` : 'In progress'}</span>
                </div>
                <p style={{ fontSize: '0.8rem', color: '#94a3b8', margin: '0 0 10px 0' }}>First to 1,000 reps this week.</p>
                {progressRow('#38bdf8', 'Martin', weekTotals.martin, 1000)}
                {progressRow('#f472b6', 'Karine', weekTotals.karine, 1000)}
              </div>

              <div style={{ background: '#000000', border: '1px solid #1e293b', borderRadius: '12px', padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontWeight: 800, fontSize: '0.95rem' }}>🏆 Race to 5,000</span>
                  <span style={{ fontSize: '0.75rem', fontWeight: 800, color: (martinAll >= 5000 || karineAll >= 5000) ? '#fbbf24' : '#94a3b8' }}>
                    {martinAll >= 5000 && karineAll >= 5000 ? (martinAll === karineAll ? 'Tied' : `🏆 ${martinAll > karineAll ? 'Martin' : 'Karine'} won!`) : martinAll >= 5000 ? '🏆 Martin won!' : karineAll >= 5000 ? '🏆 Karine won!' : martinAll === karineAll ? 'Tied' : martinAll > karineAll ? 'Martin leads' : 'Karine leads'}
                  </span>
                </div>
                <p style={{ fontSize: '0.8rem', color: '#94a3b8', margin: '0 0 10px 0' }}>First to 5,000 total reps, all time. The long game.</p>
                {progressRow('#38bdf8', 'Martin', martinAll, 5000)}
                {progressRow('#f472b6', 'Karine', karineAll, 5000)}
              </div>

              <div style={{ background: '#000000', border: '1px solid #1e293b', borderRadius: '12px', padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontWeight: 800, fontSize: '0.95rem' }}>🔥 Streak Starter</span>
                  <span style={{ fontSize: '0.75rem', fontWeight: 800, color: (streaks.Martin.current >= 3 || streaks.Karine.current >= 3) ? '#fbbf24' : '#94a3b8' }}>
                    {streaks.Martin.current >= 3 && streaks.Karine.current >= 3 ? '✅ Both did it!' : streaks.Martin.current >= 3 ? '✅ Done by Martin' : streaks.Karine.current >= 3 ? '✅ Done by Karine' : 'In progress'}
                  </span>
                </div>
                <p style={{ fontSize: '0.8rem', color: '#94a3b8', margin: '0 0 10px 0' }}>Build a 3-day logging streak (your weekly freeze can save one missed day).</p>
                {progressRow('#38bdf8', 'Martin', Math.min(streaks.Martin.current, 3), 3)}
                {progressRow('#f472b6', 'Karine', Math.min(streaks.Karine.current, 3), 3)}
              </div>

              <div style={{ background: '#000000', border: '1px solid #1e293b', borderRadius: '12px', padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontWeight: 800, fontSize: '0.95rem' }}>🌅 Sunrise Club</span>
                  <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#fbbf24' }}>
                    {earlyCount.Martin === 0 && earlyCount.Karine === 0 ? 'In progress' : earlyCount.Martin === earlyCount.Karine ? 'Tied' : earlyCount.Martin > earlyCount.Karine ? '☀️ Martin leads' : '☀️ Karine leads'}
                  </span>
                </div>
                <p style={{ fontSize: '0.8rem', color: '#94a3b8', margin: '0 0 10px 0' }}>Most sessions logged before 9 AM this week.</p>
                {progressRow('#38bdf8', 'Martin', earlyCount.Martin, 3)}
                {progressRow('#f472b6', 'Karine', earlyCount.Karine, 3)}
              </div>

              <div style={{ background: '#000000', border: '1px solid #1e293b', borderRadius: '12px', padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontWeight: 800, fontSize: '0.95rem' }}>🦉 Night Owl</span>
                  <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#fbbf24' }}>
                    {nightCount.Martin === 0 && nightCount.Karine === 0 ? 'In progress' : nightCount.Martin === nightCount.Karine ? 'Tied' : nightCount.Martin > nightCount.Karine ? '🌙 Martin leads' : '🌙 Karine leads'}
                  </span>
                </div>
                <p style={{ fontSize: '0.8rem', color: '#94a3b8', margin: '0 0 10px 0' }}>Most sessions logged after 10 PM this week.</p>
                {progressRow('#38bdf8', 'Martin', nightCount.Martin, 3)}
                {progressRow('#f472b6', 'Karine', nightCount.Karine, 3)}
              </div>

              <div style={{ background: '#000000', border: '1px solid #1e293b', borderRadius: '12px', padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontWeight: 800, fontSize: '0.95rem' }}>💪 Biggest Session</span>
                  <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#fbbf24' }}>
                    {biggestSession.Martin === 0 && biggestSession.Karine === 0 ? 'In progress' : biggestSession.Martin === biggestSession.Karine ? 'Tied' : biggestSession.Martin > biggestSession.Karine ? '💪 Martin leads' : '💪 Karine leads'}
                  </span>
                </div>
                <p style={{ fontSize: '0.8rem', color: '#94a3b8', margin: '0 0 10px 0' }}>Biggest single log this week — one session, most reps.</p>
                {progressRow('#38bdf8', 'Martin', biggestSession.Martin, 50)}
                {progressRow('#f472b6', 'Karine', biggestSession.Karine, 50)}
              </div>

              <div style={{ background: '#000000', border: '1px solid #1e293b', borderRadius: '12px', padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontWeight: 800, fontSize: '0.95rem' }}>🎉 Weekend Warrior</span>
                  <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#fbbf24' }}>
                    {weekendTotals.Martin === 0 && weekendTotals.Karine === 0 ? 'In progress' : weekendTotals.Martin === weekendTotals.Karine ? 'Tied' : weekendTotals.Martin > weekendTotals.Karine ? '🎉 Martin leads' : '🎉 Karine leads'}
                  </span>
                </div>
                <p style={{ fontSize: '0.8rem', color: '#94a3b8', margin: '0 0 10px 0' }}>Most reps logged Saturday + Sunday this weekend.</p>
                {progressRow('#38bdf8', 'Martin', weekendTotals.Martin, 150)}
                {progressRow('#f472b6', 'Karine', weekendTotals.Karine, 150)}
              </div>

              <div style={{ background: '#000000', border: '1px solid #1e293b', borderRadius: '12px', padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontWeight: 800, fontSize: '0.95rem' }}>📈 Beat Last Week</span>
                  <span style={{ fontSize: '0.75rem', fontWeight: 800, color: (weekTotals.martin >= Math.max(lastWeekTotals.Martin, 50) || weekTotals.karine >= Math.max(lastWeekTotals.Karine, 50)) ? '#fbbf24' : '#94a3b8' }}>
                    {weekTotals.martin >= Math.max(lastWeekTotals.Martin, 50) && weekTotals.karine >= Math.max(lastWeekTotals.Karine, 50) ? '✅ Both did it!' : weekTotals.martin >= Math.max(lastWeekTotals.Martin, 50) ? '✅ Done by Martin' : weekTotals.karine >= Math.max(lastWeekTotals.Karine, 50) ? '✅ Done by Karine' : 'In progress'}
                  </span>
                </div>
                <p style={{ fontSize: '0.8rem', color: '#94a3b8', margin: '0 0 10px 0' }}>Top your own total from last week (last week: Martin {lastWeekTotals.Martin}, Karine {lastWeekTotals.Karine}).</p>
                {progressRow('#38bdf8', 'Martin', weekTotals.martin, Math.max(lastWeekTotals.Martin, 50))}
                {progressRow('#f472b6', 'Karine', weekTotals.karine, Math.max(lastWeekTotals.Karine, 50))}
              </div>

              <div style={{ background: '#000000', border: '1px solid #1e293b', borderRadius: '12px', padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontWeight: 800, fontSize: '0.95rem' }}>🤝 Tag Team</span>
                  <span style={{ fontSize: '0.75rem', fontWeight: 800, color: tagTeamDays >= 7 ? '#fbbf24' : '#94a3b8' }}>{tagTeamDays >= 7 ? '✅ Perfect team week!' : `${tagTeamDays}/7 days together`}</span>
                </div>
                <p style={{ fontSize: '0.8rem', color: '#94a3b8', margin: '0 0 10px 0' }}>Team challenge: log on the same day. Every shared day counts for both of you.</p>
                {progressRow('#22c55e', 'Together', tagTeamDays, 7)}
              </div>

              <div style={{ background: '#000000', border: '1px solid #1e293b', borderRadius: '12px', padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontWeight: 800, fontSize: '0.95rem' }}>🎯 Combined 1,000</span>
                  <span style={{ fontSize: '0.75rem', fontWeight: 800, color: (weekTotals.martin + weekTotals.karine) >= 1000 ? '#fbbf24' : '#94a3b8' }}>{(weekTotals.martin + weekTotals.karine) >= 1000 ? '✅ 1,000 reached!' : 'In progress'}</span>
                </div>
                <p style={{ fontSize: '0.8rem', color: '#94a3b8', margin: '0 0 10px 0' }}>Team challenge: together, reach 1,000 reps this week — or you both lose to the couch.</p>
                {progressRow('linear-gradient(90deg,#0284c7,#db2777)', 'Together', weekTotals.martin + weekTotals.karine, 1000)}
              </div>
            </div>
          </div>
        )}

        {celebration && (
          <div style={{ position: 'fixed', bottom: '20px', left: '50%', transform: 'translateX(-50%)', zIndex: 50, pointerEvents: 'none', textAlign: 'center' }}>
            <div style={{ position: 'relative', display: 'inline-block' }}>
              <span style={{ position: 'absolute', left: '-18px', top: '8px', fontSize: '1.3rem', animation: 'floatHeart 2s ease-out infinite' }}>❤️</span>
              <span style={{ position: 'absolute', right: '-18px', top: '0px', fontSize: '1.3rem', animation: 'floatHeart 2s ease-out 0.6s infinite' }}>✨</span>
              <span style={{ position: 'absolute', right: '-28px', top: '18px', fontSize: '1.1rem', animation: 'floatHeart 2s ease-out 1.1s infinite' }}>❤️</span>
              {celebration.pic ? (
                <img src={celebration.pic} alt="Celebration" style={{ width: '128px', height: '128px', objectFit: 'cover', borderRadius: '50%', border: '3px solid #fbbf24', boxShadow: '0 0 24px rgba(251,191,36,0.4)', display: 'inline-block', animation: 'popIn 0.4s ease-out' }} />
              ) : (
                <span style={{ fontSize: '4rem', display: 'inline-block', animation: 'danceMove 0.9s ease-in-out infinite' }}>{celebration.emoji}</span>
              )}
            </div>
            <div style={{ background: 'rgba(0,0,0,0.95)', border: '2px solid #fbbf24', borderRadius: '18px', padding: '16px 24px', boxShadow: '0 8px 24px rgba(0,0,0,0.5)', animation: 'popIn 0.4s ease-out', maxWidth: '92vw' }}>
              <div style={{ fontWeight: 800, fontSize: '1.25rem', color: '#fbbf24' }}>{celebration.title}</div>
              <div style={{ fontSize: '1rem', color: '#cbd5e1' }}>{celebration.subtitle}</div>
            </div>
          </div>
        )}

        {heartsKey > 0 && heartsWho === 'Karine' && (
          <div key={heartsKey} style={{ position: 'fixed', bottom: '90px', left: '50%', transform: 'translateX(-50%)', zIndex: 49, pointerEvents: 'none' }}>
            <img src="/thumbs-up/martin-thumbs-up.webp" alt="Martin thumbs up" style={{ width: '110px', height: '110px', objectFit: 'cover', borderRadius: '50%', border: '3px solid #db2777', boxShadow: '0 0 20px rgba(219,39,119,0.45)', display: 'block', animation: 'thumbsPop 2.4s ease-out forwards' }} />
          </div>
        )}

        {heartsKey > 0 && heartsWho === 'Martin' && (
          <div key={heartsKey} style={{ position: 'fixed', bottom: '90px', left: '50%', transform: 'translateX(-50%)', zIndex: 49, pointerEvents: 'none' }}>
            <img src={GIRL_THUMBS[heartsKey % GIRL_THUMBS.length]} alt="Thumbs up" style={{ width: '170px', height: '220px', objectFit: 'cover', objectPosition: 'top', borderRadius: '18px', border: '3px solid #0284c7', boxShadow: '0 0 24px rgba(2,132,199,0.45)', display: 'block', animation: 'thumbsPop 4s ease-out forwards' }} />
          </div>
        )}

        {heartsKey > 0 && heartsWho !== 'Karine' && heartsWho !== 'Martin' && (
          <div key={heartsKey} style={{ position: 'fixed', bottom: '90px', left: '50%', transform: 'translateX(-50%)', zIndex: 49, pointerEvents: 'none' }}>
            {['❤️', '💕', '❤️', '💖', '❤️'].map((h, i) => (
              <span key={i} style={{ display: 'inline-block', fontSize: i % 2 ? '1.2rem' : '1.6rem', margin: '0 4px', animation: `floatHeart 2s ease-out ${i * 0.15}s forwards` }}>{h}</span>
            ))}
          </div>
        )}

        {motivation && (
          <div onClick={() => setMotivation(null)} style={{ position: 'fixed', inset: 0, zIndex: 100, background: 'linear-gradient(180deg, rgba(9,13,22,0.97), rgba(30,27,75,0.97))', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '24px', textAlign: 'center', cursor: 'pointer' }}>
            <img src={motivationPic} alt="Motivation" style={{ width: 'min(72vw, 320px)', height: 'min(72vw, 320px)', objectFit: 'cover', borderRadius: '50%', border: '4px solid #fbbf24', boxShadow: '0 0 60px rgba(251,191,36,0.35)', marginBottom: '20px', animation: 'popIn 0.4s ease-out' }} />
            <div style={{ fontSize: '0.85rem', fontWeight: 800, letterSpacing: '2px', color: '#fbbf24', textTransform: 'uppercase', marginBottom: '8px' }}>For you</div>
            <div style={{ fontSize: '1.4rem', fontWeight: 800, lineHeight: 1.4, maxWidth: '420px', marginBottom: '24px' }}>{motivation}</div>
            <button onClick={() => setMotivation(null)} style={{ background: '#0284c7', color: '#fff', border: 'none', borderRadius: '99px', padding: '12px 28px', fontSize: '1rem', fontWeight: 800, cursor: 'pointer' }}>Let's go! 💪</button>
            <div style={{ marginTop: '14px', fontSize: '0.75rem', color: '#94a3b8' }}>Tap anywhere to close</div>
          </div>
        )}
      </div>
    </div>
  );
}

const s = {
  page: { minHeight: '100vh', background: '#000000', color: '#f8fafc', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif', padding: '12px 10px', boxSizing: 'border-box' },
  container: { maxWidth: '1000px', margin: '0 auto' },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px', marginBottom: '14px', borderBottom: '1px solid #1e293b', paddingBottom: '12px' },
  badge: { fontSize: '0.65rem', fontWeight: 700, color: '#38bdf8', background: 'rgba(56,189,248,0.12)', padding: '3px 8px', borderRadius: '99px', letterSpacing: '0.05em' },
  title: { fontSize: '1.4rem', fontWeight: 800, margin: '4px 0 2px 0', letterSpacing: '-0.02em' },
  subtitle: { fontSize: '0.82rem', color: '#94a3b8', margin: 0 },
  scoreCardsRow: { display: 'flex', gap: '8px', width: '100%', justifyContent: 'space-between' },
  playerCard: { background: '#000000', border: '2px solid', borderRadius: '12px', padding: '10px 12px', flex: 1, boxShadow: '0 4px 12px rgba(0,0,0,0.3)' },
  scoreNum: { fontSize: '1.25rem', fontWeight: 800 },
  unit: { fontSize: '0.7rem', color: '#64748b', fontWeight: 600 },
  tauntBanner: { display: 'flex', alignItems: 'center', gap: '8px', background: 'rgba(251,191,36,0.12)', border: '1px solid rgba(251,191,36,0.35)', color: '#fde047', padding: '10px 12px', borderRadius: '12px', marginBottom: '12px', fontSize: '0.85rem', fontWeight: 500 },
  panel: { background: '#000000', border: '1px solid #1e293b', borderRadius: '14px', padding: '14px', marginBottom: '14px', boxShadow: '0 6px 16px rgba(0,0,0,0.4)' },
  tugOuter: { display: 'flex', height: '28px', background: '#1e293b', borderRadius: '99px', position: 'relative', overflow: 'hidden', border: '1px solid #334155' },
  tugM: { background: '#0284c7', height: '100%', display: 'flex', alignItems: 'center', paddingLeft: '10px', fontSize: '0.7rem', fontWeight: 800, color: '#fff', whiteSpace: 'nowrap' },
  tugK: { background: '#db2777', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', paddingRight: '10px', fontSize: '0.7rem', fontWeight: 800, color: '#fff', whiteSpace: 'nowrap' },
  tugFlag: { position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', zIndex: 2, fontSize: '1rem' },
  nav: { display: 'flex', flexDirection: 'column', gap: '10px', background: '#000000', padding: '10px 12px', borderRadius: '12px', border: '1px solid #1e293b', marginBottom: '14px', boxShadow: '0 4px 10px rgba(0,0,0,0.2)' },
  navBtn: { border: 'none', padding: '8px 4px', borderRadius: '8px', fontWeight: 700, cursor: 'pointer', fontSize: '0.76rem', whiteSpace: 'nowrap' },
  toggleBtn: { border: 'none', padding: '6px 14px', borderRadius: '8px', fontWeight: 700, color: '#fff', cursor: 'pointer', fontSize: '0.82rem', boxShadow: '0 2px 4px rgba(0,0,0,0.2)' },
  grid2: { display: 'grid', gridTemplateColumns: '1fr', gap: '14px' },
  quickBtn: { background: '#000000', border: '1px solid #334155', color: '#f8fafc', padding: '10px 8px', borderRadius: '10px', fontWeight: 700, cursor: 'pointer', fontSize: '0.85rem', textAlign: 'center' },
  input: { padding: '10px 12px', borderRadius: '8px', border: '1px solid #334155', background: '#000000', color: '#fff', fontSize: '0.9rem', outline: 'none', width: '100%' },
  primaryBtn: { padding: '10px 16px', borderRadius: '8px', border: 'none', color: '#fff', fontWeight: 700, cursor: 'pointer', fontSize: '0.9rem', boxShadow: '0 3px 10px rgba(0,0,0,0.3)' },
  feedItem: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#000000', padding: '10px 12px', borderRadius: '8px', fontSize: '0.85rem', border: '1px solid #1e293b' },
  calGrid: { display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '4px' },
  smallBtn: { background: '#1e293b', border: '1px solid #334155', color: '#fff', padding: '6px 10px', borderRadius: '6px', cursor: 'pointer', fontSize: '0.78rem', fontWeight: 600 }
};
