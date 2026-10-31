import { mount } from 'svelte';
import App from './App.svelte';
import './index.css';

// iOS Safari: block pinch-to-zoom gestures (viewport meta alone is not enough)
document.addEventListener('gesturestart', (e) => e.preventDefault());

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
