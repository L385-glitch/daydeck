// What full sync (engine.js) keeps the same on every device, and what stays
// where it is. server/test/sync.test.mjs fails when a table or a setting is in
// neither list, so a new one can't be forgotten.
//
//   key    what identifies a row on every device (default: its id)
//   auto   columns Daydeck fills in by itself: they sync, but don't count as an
//          edit, so re-sorting a list doesn't bring a deleted task back
//   skip   columns that never leave this computer
//   text   a long text: written on two devices at once, the earlier version is
//          kept as a second row instead of being replaced
export const TABLES = {
  settings: { key: ['key'], auto: ['value'] },
  quest_areas: { auto: ['sort_order', 'updated_at'] },
  quest_goals: { auto: ['sort_order', 'updated_at'] },
  courses: {},
  quests: { auto: ['sort_order', 'updated_at'] },
  tasks: { auto: ['sort_order', 'moved_count'] },
  routines: { auto: ['sort'] },
  routine_logs: { key: ['routine_id', 'date'], skip: ['id'] },
  notes: { auto: ['updated_at'], text: 'body' },
  study_items: {},
  study_plan_slots: { key: ['semester', 'slot'] },
  projects: { auto: ['updated_at'] },
  time_entries: {},
  quest_plans: { auto: ['sort_order'] },
  quest_reviews: { key: ['week'], auto: ['updated_at'] },
  work_blocks: {},
  work_adjustments: { key: ['month'] },
  work_week_nets: { key: ['week'] },
  work_week_targets: { key: ['week'] },
  work_target_history: { key: ['from_week'] },
  // The computer fetches calendars; private links, sync tokens and when it last
  // looked stay there.
  calendars: { auto: ['event_count'], skip: ['url', 'sync_token', 'last_synced_at', 'last_error'] },
};

/**
 * Calendar events come from the computer only, a whole calendar at a time
 * (events.js): a feed is written anew every few minutes, mostly unchanged.
 */
export const MIRRORED_TABLES = ['events'];

export const LOCAL_TABLES = ['notifications', 'caldav_items', 'caldav_deletes', 'reminders', 'feedback_messages', 'moved_tasks'];

/**
 * The meaning of the data. Raise DATA only when a release changes what existing
 * data means (not for additions: older apps cope with those), and NEEDS to the
 * oldest DATA it can still sync with. The older side then stops syncing, keeps
 * its changes and asks for the update.
 */
export const DATA = 1;
export const NEEDS = 1;

/** Settings that are the same on every device. */
export const SYNCED_SETTINGS = [
  'enabled_modules',
  'setup_done',
  'language',
  'today_layout_desktop',
  'today_layout_phone',
  'weather_lat',
  'weather_lon',
  'weather_place',
  'study_calendar',
  'study_calendar_id',
  'study_program',
  'study_setup',
  'study_deleted_courses',
  'work_days_per_week',
  'work_hours_per_day',
  'work_weekly_target',
  'work_ledger_start',
  'quests_review_opened',
  'quests_review_ignored',
  'pomodoro',
];

/** Settings of one device: accounts and keys, what it did already, its own state. */
export const LOCAL_SETTINGS = [
  'caldav_url',
  'caldav_user',
  'caldav_token',
  'caldav_insecure',
  'caldav_moved',
  'caldav_reminders_discovered',
  'calendar_url',
  'calendar_count',
  'calendar_synced_at',
  'calendar_last_error',
  'calendar_version',
  'courses_calendar_backfilled',
  'feedback_install_id',
  'feedback_owner',
  'feedback_name',
  'feedback_intro',
  'feedback_checked_at',
  'notify_from',
  'ntfy_url',
  'ntfy_topic',
  'ntfy_enabled',
  'ntfy_last_sent',
  'ntfy_last_error',
  'user_tz',
  'quests_exam_goal_backfill',
  'quests_goals_to_areas',
  'quests_review_nudge_since',
  'study_items_moved',
  'study_plan_autoplaced',
  'study_plan_slots_per_semester',
  'today_layout_default_applied',
];
