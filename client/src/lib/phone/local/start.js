// Starts the phone's own Daydeck (worker.js). Only the phone app has it: in the
// normal app vite.config.js puts nothing in the place of this file.
export const startWorker = () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module', name: 'daydeck' });
