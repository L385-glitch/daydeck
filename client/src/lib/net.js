// Where requests to Daydeck go. Normally that's the server this page came from
// (plain fetch). In the phone app (`npm run build:phone`) there is no such
// server: they go encrypted through the relay to the person's own computer.
import { phoneFetch } from './phone/link.js';

/** Is this the phone app? Decided when it's built (vite.config.js), so the normal app contains none of it. */
export const PHONE = typeof __PHONE__ !== 'undefined' && __PHONE__;

/** Like fetch('/api/…'): throws when Daydeck can't be reached. */
export const send = PHONE ? phoneFetch : (path, init) => fetch(path, init);

/** Marks a write, so the computer carries it out once even if it arrives twice (server/src/phone/link.js). */
export const requestId = () => (PHONE ? crypto.randomUUID() : undefined);
export const requestHeader = (id) => (id ? { 'X-Daydeck-Request': id } : {});
