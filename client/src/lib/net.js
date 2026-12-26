// Where requests to Daydeck go. Normally that's the server this page came from
// (plain fetch). In the phone app (`npm run build:phone`) there is no such
// server: they go encrypted through the relay to the person's own computer.
import { needsComputer, phoneFetch } from './phone/link.js';

/** Is this the phone app? Decided when it's built (vite.config.js), so the normal app contains none of it. */
export const PHONE = typeof __PHONE__ !== 'undefined' && __PHONE__;

/** Like fetch('/api/…'): throws when Daydeck can't be reached. */
export const send = PHONE ? phoneFetch : (path, init) => fetch(path, init);

/** Does the phone answer this itself? Then it never has to wait for a connection. */
export const isLocal = (path, method) => PHONE && !needsComputer(path, method);

/**
 * Is it worth keeping the answer for later (offline.js)? Not when the phone has
 * the data itself. The list of sections is needed before anything can answer.
 */
export const keepAnswer = (path) => !PHONE || path === '/api/modules' || needsComputer(path);

/** Marks a write, so the computer carries it out once even if it arrives twice (server/src/phone/link.js). */
export const requestId = () => (PHONE ? crypto.randomUUID() : undefined);
export const requestHeader = (id) => (id ? { 'X-Daydeck-Request': id } : {});
