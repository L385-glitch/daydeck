// This open Daydeck (one page load), sent along with every request so the
// server can tell its own changes from those made on other devices.
export const CLIENT_ID = Math.random().toString(36).slice(2, 12);
export const CLIENT_HEADER = { 'X-Daydeck-Client': CLIENT_ID };
