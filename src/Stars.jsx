import React from 'react';

// 1–5 star interest rating. With onChange it's a tap-to-rate picker
// (tapping the current rating again clears it to unrated); without,
// it's a read-only display. Unrated = 0 = all empty stars.
export default function Stars({ value = 0, size = 18, onChange }) {
  const v = Math.max(0, Math.min(5, value || 0));
  return (
    <span style={{ display: 'inline-flex', gap: '1px', lineHeight: 1 }} aria-label={v ? `${v} of 5 stars` : 'Unrated'}>
      {[1, 2, 3, 4, 5].map(n => {
        const filled = n <= v;
        const star = (
          <span style={{ fontSize: size, color: filled ? '#fbbf24' : '#475569', textShadow: filled ? '0 0 6px rgba(251,191,36,0.55)' : 'none' }}>
            {filled ? '★' : '☆'}
          </span>
        );
        return onChange ? (
          <button key={n} type="button" aria-label={`Rate ${n} star${n > 1 ? 's' : ''}`}
            onClick={() => onChange(v === n ? 0 : n)}
            style={{ background: 'none', border: 'none', padding: '2px 1px', cursor: 'pointer', lineHeight: 1 }}>
            {star}
          </button>
        ) : <span key={n}>{star}</span>;
      })}
    </span>
  );
}
