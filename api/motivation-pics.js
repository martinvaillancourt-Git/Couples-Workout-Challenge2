// Shared by api/notify.js, api/motivation.js and api/remind.js: a random
// motivation picture per player, to show in push notifications. Celeste
// only for Martin (his word, 2026-12-18: she is the entire reps workout
// girl on his side), Martin's pictures for Karine. Full URLs so OneSignal
// / the phone can fetch the image.
const SITE_URL = 'https://couples-workout-challenge2.vercel.app';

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

// externalId is the OneSignal external user id: 'martin' or 'karine'.
export function motivationPicFor(externalId) {
  const pics = externalId === 'karine' ? MARTIN_PICS : GIRL_PICS;
  return SITE_URL + pics[Math.floor(Math.random() * pics.length)];
}

// Small round icon shown on the collapsed notification: the face of the
// recipient's side (Celeste for Martin, Martin for Karine).
const GIRL_ICONS = ['celeste-gym-20261231'];
export function pushIconFor(id) {
  if (String(id).toLowerCase() === 'karine') return `${SITE_URL}/push-icons/martin.png`;
  return `${SITE_URL}/push-icons/${GIRL_ICONS[Math.floor(Math.random() * GIRL_ICONS.length)]}.png`;
}
