// Shared by api/notify.js, api/motivation.js and api/remind.js: a random
// motivation picture per player, to show in push notifications. The
// approved Belle/Alley/Jade girl-sync pictures (2026-12-13, all 8+) for
// Martin, Martin's pictures for Karine. Full URLs so OneSignal / the
// phone can fetch the image.
const SITE_URL = 'https://couples-workout-challenge2.vercel.app';

const GIRL_PICS = [
  '/girl-sync/belle-wave-20261213.webp',
  '/girl-sync/belle-sad-20261213.webp',
  '/girl-sync/belle-urgent-20261213.webp',
  '/girl-sync/belle-clap-20261213.webp',
  '/girl-sync/belle-thumbs-up-20261213.webp',
  '/girl-sync/belle-icon-20261213.webp',
  '/girl-sync/alley-wave-20261213.webp',
  '/girl-sync/alley-sad-20261213.webp',
  '/girl-sync/alley-urgent-20261213.webp',
  '/girl-sync/alley-clap-20261213.webp',
  '/girl-sync/alley-thumbs-up-20261213.webp',
  '/girl-sync/alley-icon-20261213.webp',
  '/girl-sync/jade-wave-20261213.webp',
  '/girl-sync/jade-sad-20261213.webp',
  '/girl-sync/jade-urgent-20261213.webp',
  '/girl-sync/jade-clap-20261213.webp',
  '/girl-sync/jade-thumbs-up-20261213.webp',
  '/girl-sync/jade-icon-20261213.webp',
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
// recipient's side (Belle, Alley or Jade for Martin, Martin for Karine).
const GIRL_ICONS = ['belle-20261213', 'alley-20261213', 'jade-20261213'];
export function pushIconFor(id) {
  if (String(id).toLowerCase() === 'karine') return `${SITE_URL}/push-icons/martin.png`;
  return `${SITE_URL}/push-icons/${GIRL_ICONS[Math.floor(Math.random() * GIRL_ICONS.length)]}.png`;
}
