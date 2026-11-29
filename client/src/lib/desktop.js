// The desktop app's bridge (desktop/preload.cjs), or null in a browser.
export const desktop = (typeof window !== 'undefined' && window.daydeckDesktop) || null;
