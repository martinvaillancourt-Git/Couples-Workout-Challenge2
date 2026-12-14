import React, { useEffect, useRef, useState } from 'react';

// Full-screen clip view for the random clip-drop pushes (Martin only).
// Opened as /?clip=<pool src> (or ?clip=random): plays the clip full
// screen on black, loops, tap anywhere for another random pool clip,
// small ✕ back to the app. Pool lives in public/clipdrop/pool.json;
// entries carry a weight (Diana waking, rated 9, counts double).

function pickClip(clips, exclude) {
  const usable = clips.filter(c => c.src !== exclude);
  const list = usable.length ? usable : clips;
  const total = list.reduce((a, c) => a + (c.weight || 1), 0);
  let r = Math.random() * total;
  for (const c of list) {
    r -= c.weight || 1;
    if (r <= 0) return c.src;
  }
  return list[list.length - 1].src;
}

export default function ClipDrop() {
  const [clips, setClips] = useState([]);
  const [current, setCurrent] = useState(null);
  const videoRef = useRef(null);

  useEffect(() => {
    fetch('/clipdrop/pool.json', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(pool => {
        const list = (pool && pool.clips) || [];
        if (!list.length) return;
        setClips(list);
        const wanted = new URLSearchParams(window.location.search).get('clip');
        setCurrent(list.some(c => c.src === wanted) ? wanted : pickClip(list, null));
      })
      .catch(() => {});
  }, []);

  const shuffle = () => {
    if (clips.length) setCurrent(pickClip(clips, current));
  };

  return (
    <div
      onClick={shuffle}
      style={{
        position: 'fixed', inset: 0, background: '#000', overflow: 'hidden',
        cursor: 'pointer', WebkitTapHighlightColor: 'transparent',
      }}
    >
      {current && (
        <video
          key={current}
          ref={videoRef}
          src={current}
          autoPlay
          muted
          loop
          playsInline
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
      )}
      <button
        aria-label="Close clip"
        onClick={e => { e.stopPropagation(); window.location.href = '/'; }}
        style={{
          position: 'absolute', top: '14px', right: '14px', width: '38px', height: '38px',
          borderRadius: '50%', border: '1px solid rgba(255,255,255,0.35)',
          background: 'rgba(0,0,0,0.45)', color: '#fff', fontSize: '17px',
          lineHeight: 1, cursor: 'pointer', zIndex: 2,
        }}
      >
        ✕
      </button>
      <div
        style={{
          position: 'absolute', left: 0, right: 0, bottom: '18px', textAlign: 'center',
          color: 'rgba(255,255,255,0.75)', fontSize: '0.85rem', fontWeight: 600,
          textShadow: '0 1px 6px rgba(0,0,0,0.8)', pointerEvents: 'none',
        }}
      >
        Tap for another clip
      </div>
    </div>
  );
}
