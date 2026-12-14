import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import ClipDrop from './ClipDrop.jsx'

// Register the service worker so the app is installable (PWA "Add to Home
// Screen"). The same worker file also serves OneSignal push notifications.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/OneSignalSDKWorker.js').catch((err) => {
      console.error('Service worker registration failed:', err);
    });
  });
}

// Clip-drop pushes open /?clip=<pool src> — a full-screen clip view
// instead of the app (Martin only; see src/ClipDrop.jsx).
const isClipView = new URLSearchParams(window.location.search).has('clip');

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {isClipView ? <ClipDrop /> : <App />}
  </React.StrictMode>,
)
