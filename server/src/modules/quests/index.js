// Quests (ROADMAP.md, Phase 4): things you work towards, holding tasks, with a
// timer, a time log and a weekly review. Optional and opt-in: an update never
// switches it on; the user picks it in Settings or on the first-launch screen.
import { isModuleEnabled } from '../index.js';
import { timerReminders, autoStopForgotten } from './timer.js';
import { reviewNudgeNotifications } from './review.js';
import { arm as pomodoroJob } from './pomodoro.js';

const CHECK_MS = 5 * 60 * 1000;

/** Ends timers that ran for 12 h (someone forgot to stop them). */
function forgottenTimerJob() {
  const tick = () => {
    if (!isModuleEnabled('quests')) return;
    try {
      autoStopForgotten();
    } catch (e) {
      console.error(`[quests] auto-stop failed: ${e.message}`);
    }
  };
  tick();
  const t = setInterval(tick, CHECK_MS);
  if (typeof t.unref === 'function') t.unref();
}

export default {
  id: 'quests',
  // Core since 2026-12-09: always on, like Study (was an opt-in section).
  core: true,
  routes: [() => import('./routes.js'), () => import('./timer.js'), () => import('./pomodoro.js'), () => import('./review.js'), () => import('./exams.js'), () => import('./plans.js'), () => import('./areas.js'), () => import('./next.js')],
  jobs: [forgottenTimerJob, pomodoroJob],
  // Sunday 16:00: "How did your week go?" (review.js, reviewNudgeNotifications).
  // The old "write your weekly review" reminder (reviewReminder) stays unused.
  notifications: (ctx) => [...timerReminders(ctx), ...reviewNudgeNotifications(ctx)],
};
