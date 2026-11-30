// Quests (ROADMAP.md, Phase 4): goals that group tasks, with a timer, a week
// plan, a time log and a weekly review. Optional and opt-in: an update never
// switches it on; the user picks it in Settings or on the first-launch screen.
export default {
  id: 'quests',
  core: false,
  optIn: true,
  routes: [() => import('./routes.js')],
};
