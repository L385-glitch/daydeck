import { mount } from 'svelte';
import App from './App.svelte';
import './index.css';

// iOS zooms in by itself when a field with text under 16px gets the cursor;
// maximum-scale stops that. Pinch zoom still works there (iOS ignores the limit
// for it). Android wouldn't, so it's only set on iOS.
if (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
  const meta = document.querySelector('meta[name=viewport]');
  if (meta) meta.content += ', maximum-scale=1.0';
}

// Offline app-shell fallback (only possible on secure origins: https or localhost).
// Data caching + write queueing live in lib/api.js and work regardless.
if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

export default mount(App, {
  target: document.getElementById('app'),
});
