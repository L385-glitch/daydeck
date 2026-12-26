import { mount } from 'svelte';
import App from './App.svelte';
import PairPhone from './components/phone/PairPhone.svelte';
import PhoneRoot from './components/phone/PhoneRoot.svelte';
import { anyModalOpen } from './lib/dialog.svelte.js';
import { PHONE, send } from './lib/net.js';
import { loadQueue, queueMutation } from './lib/offline.js';
import { pairing, startPhone, takeUnfinished } from './lib/phone/link.js';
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
// The Android app has all its files with it and doesn't need this.
const inApp = !!window.Capacitor?.isNativePlatform?.();
if ('serviceWorker' in navigator && window.isSecureContext && !inApp) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

// The phone app: first it needs a computer to connect to.
const code = PHONE && window.location.hash.startsWith('#k=');
const paired = !PHONE || (!!pairing() && !code);
if (PHONE) window.addEventListener('hashchange', () => window.location.hash.startsWith('#k=') && window.location.reload()); // another code, same tab
if (PHONE && paired) {
  for (const w of takeUnfinished()) if (!loadQueue().some((q) => q.rid === w.rid)) queueMutation(w.method, w.url, w.body && JSON.parse(w.body), w.ts, w.rid);
  startPhone();
}

// For phone-relay/e2e.mjs: ask the phone's own Daydeck. Nothing a page couldn't do anyway.
if (PHONE) window.daydeckTest = { send };

// Android's back button (phone-app/, MainActivity): true when it closed a window.
if (PHONE) {
  window.daydeckBack = () => {
    if (!anyModalOpen()) return false;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    return true;
  };
}

export default mount(!PHONE ? App : paired ? PhoneRoot : PairPhone, {
  target: document.getElementById('app'),
});
