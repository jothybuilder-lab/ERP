import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

// Register PWA Service Worker ONLY in production builds.
// In Vite dev mode, caching /src/* and /node_modules/.vite/* causes stale chunk errors
// and blank screens on client-side route navigation — unregister any stale local SW.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    if (import.meta.env.PROD) {
      navigator.serviceWorker
        .register('/sw.js')
        .then((reg) => {
          console.log('Jothy Builder PWA Service Worker registered:', reg.scope);
        })
        .catch((err) => {
          console.warn('Jothy Builder PWA Service Worker registration failed:', err);
        });
    } else {
      navigator.serviceWorker.getRegistrations().then((registrations) => {
        registrations.forEach((reg) => reg.unregister());
      });
      if ('caches' in window) {
        caches.keys().then((keys) => {
          keys
            .filter((k) => k.startsWith('jothy-builder-pwa-'))
            .forEach((k) => caches.delete(k));
        });
      }
    }
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
