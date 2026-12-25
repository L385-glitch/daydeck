<script>
  import { loc, tr } from '../i18n/index.js';
  import { confirmDialog, promptDialog } from '../lib/dialog.svelte.js';
  import Icon from '../components/Icon.svelte';
  import { api } from '../lib/api.js';
  import { modalLayer } from '../lib/modalLayer.js';
  import { EVENT_COLORS } from '../lib/calLayout.js';

  // Event create/edit dialog. mode 'create' requires calendar selection;
  // recurring CalDAV events ask whether a change applies to this occurrence or
  // the whole series; non-CalDAV rows open read-only.
  let { open = $bindable(false), event = null, calendars = [], defaultDate = null, defaultTime = null, onsaved = () => {} } = $props();

  let form = $state({});
  let saving = $state(false);
  let error = $state('');
  let scope = $state('this');

  // Repeat presets (what Apple and Google offer first) ↔ RRULE --------------------
  const REPEATS = [
    { id: 'none', label: tr('Never') },
    { id: 'daily', label: tr('Every day'), rule: { freq: 'daily' } },
    { id: 'weekdays', label: tr('Every weekday (Mon–Fri)'), rule: { freq: 'weekly', byday: ['MO', 'TU', 'WE', 'TH', 'FR'] } },
    { id: 'weekly', label: tr('Every week'), rule: { freq: 'weekly' } },
    { id: 'biweekly', label: tr('Every 2 weeks'), rule: { freq: 'weekly', interval: 2 } },
    { id: 'monthly', label: tr('Every month'), rule: { freq: 'monthly' } },
    { id: 'yearly', label: tr('Every year'), rule: { freq: 'yearly' } },
  ];
  const UNITS = [
    { freq: 'daily', every: tr('Every day'), one: tr('day'), many: tr('days') },
    { freq: 'weekly', every: tr('Every week'), one: tr('week'), many: tr('weeks') },
    { freq: 'monthly', every: tr('Every month'), one: tr('month'), many: tr('months') },
    { freq: 'yearly', every: tr('Every year'), one: tr('year'), many: tr('years') },
  ];
  const dayNames = () => DAYS.filter(([c]) => form.cDays.includes(c)).map(([, l]) => l).join(', ');
  const DAYS = [['MO', tr('Mon')], ['TU', tr('Tue')], ['WE', tr('Wed')], ['TH', tr('Thu')], ['FR', tr('Fri')], ['SA', tr('Sat')], ['SU', tr('Sun')]];
  const dayCode = (iso) => DAYS[(new Date(`${iso}T12:00`).getDay() + 6) % 7][0];

  function toggleDay(code) {
    const set = new Set(form.cDays);
    if (set.has(code)) set.delete(code);
    else set.add(code);
    if (!set.size) set.add(dayCode(form.date)); // a weekly rule needs at least one day
    form.cDays = DAYS.map(([c]) => c).filter((c) => set.has(c));
  }
  function pickRepeat(id) {
    form.repeat = id;
    if (id === 'custom' && !form.cDays.length) form.cDays = [dayCode(form.date)];
  }
  const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
  const repeatText = $derived(lower(form.repeat === 'custom' ? customSummary : REPEATS.find((r) => r.id === form.repeat)?.label || tr('on a custom schedule')));
  const customSummary = $derived.by(() => {
    if (form.repeat !== 'custom') return '';
    const u = UNITS.find((x) => x.freq === form.cFreq);
    const n = Math.max(1, Number(form.cInterval) || 1);
    let t = n === 1 ? u.every : tr('Every {n} {many}', { n, many: u.many });
    if (form.cFreq === 'weekly') t += ` ${tr('on {dayNames}', { dayNames: dayNames() })}`;
    if (form.cFreq === 'monthly' && form.date) t += ` ${tr('on day {replace}', { replace: form.date.slice(8, 10).replace(/^0/, '') })}`;
    if (form.cFreq === 'yearly' && form.date) t += ` ${tr('on {date}', { date: new Date(`${form.date}T12:00`).toLocaleDateString(loc, { day: 'numeric', month: 'long' }) })}`;
    return t;
  });

  function parseRrule(str, startIso) {
    const custom = { cFreq: 'weekly', cInterval: 1, cDays: startIso ? [dayCode(startIso)] : [] };
    const empty = { repeat: 'none', repeatEnd: 'never', repeatUntil: '', repeatCount: 10, ...custom };
    if (!str) return empty;
    const p = Object.fromEntries(str.split(';').map((kv) => kv.split('=')));
    const interval = Number(p.INTERVAL || 1);
    const byday = p.BYDAY || '';
    // 'other' = a rule this dialog can't express (e.g. "2nd Tuesday"): kept as it is.
    const simple = !p.BYMONTH && !p.BYMONTHDAY && !p.BYSETPOS && !p.BYYEARDAY && !p.BYWEEKNO && !/\d/.test(byday);
    let repeat = simple && ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(p.FREQ) && (p.FREQ === 'WEEKLY' || !byday) ? 'custom' : 'other';
    if (simple) {
      if (p.FREQ === 'DAILY' && interval === 1) repeat = 'daily';
      else if (p.FREQ === 'WEEKLY' && byday === 'MO,TU,WE,TH,FR' && interval === 1) repeat = 'weekdays';
      else if (p.FREQ === 'WEEKLY' && !byday.includes(',') && interval <= 2) repeat = interval === 1 ? 'weekly' : 'biweekly';
      else if (p.FREQ === 'MONTHLY' && !byday && interval === 1) repeat = 'monthly';
      else if (p.FREQ === 'YEARLY' && !byday && interval === 1) repeat = 'yearly';
    }
    const until = p.UNTIL ? `${p.UNTIL.slice(0, 4)}-${p.UNTIL.slice(4, 6)}-${p.UNTIL.slice(6, 8)}` : '';
    if (repeat === 'custom') {
      custom.cFreq = p.FREQ.toLowerCase();
      custom.cInterval = interval;
      if (byday) custom.cDays = byday.split(',');
    }
    return { repeat, repeatEnd: p.COUNT ? 'after' : until ? 'on' : 'never', repeatUntil: until, repeatCount: Number(p.COUNT || 10), ...custom };
  }

  const repeatKey = (f) =>
    JSON.stringify([
      f.repeat,
      f.repeat === 'none' ? '' : f.repeatEnd,
      f.repeatEnd === 'on' ? f.repeatUntil : '',
      f.repeatEnd === 'after' ? f.repeatCount : '',
      f.repeat === 'custom' ? [f.cFreq, Number(f.cInterval), f.cFreq === 'weekly' ? f.cDays.join() : ''] : '',
    ]);
  let initialRepeat = '';
  let initialColor = '';

  function repeatBody() {
    if (form.repeat === 'none') return null;
    const preset =
      form.repeat === 'custom'
        ? { rule: { freq: form.cFreq, interval: Math.max(1, Number(form.cInterval) || 1), byday: form.cFreq === 'weekly' ? form.cDays : [] } }
        : REPEATS.find((r) => r.id === form.repeat);
    if (!preset) return undefined; // a rule from another app this dialog can't express: left as it is
    return {
      ...preset.rule,
      ...(form.repeatEnd === 'on' && form.repeatUntil ? { until: form.repeatUntil } : {}),
      ...(form.repeatEnd === 'after' ? { count: Math.max(1, Number(form.repeatCount) || 1) } : {}),
    };
  }

  // Location → Google Maps. The place goes to Google only when asked for: the
  // link, or the map after "Show map" (many locations are just a room).
  const place = $derived((editable ? form.location || '' : event?.location || '').trim());
  let mapFor = $state(''); // the place whose map is shown
  const mapsLink = (q) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
  const mapsEmbed = (q) => `https://maps.google.com/maps?q=${encodeURIComponent(q)}&z=15&output=embed`;

  // Local helpers -------------------------------------------------------------
  function toLocalParts(iso) {
    const d = new Date(iso);
    const p = (n) => String(n).padStart(2, '0');
    return {
      date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
      time: `${p(d.getHours())}:${p(d.getMinutes())}`,
    };
  }
  // All-day events are stored as UTC midnight … 23:59:59 UTC of the last day:
  // read their dates in UTC so they don't shift by the local offset.
  function utcDate(iso) {
    return new Date(iso).toISOString().slice(0, 10);
  }
  function plusHour(hhmm) {
    const [h, m] = hhmm.split(':').map(Number);
    return `${String(Math.min(23, h + 1)).padStart(2, '0')}:${String(h >= 23 ? 59 : m).padStart(2, '0')}`;
  }
  function localToday() {
    return toLocalParts(new Date().toISOString()).date;
  }
  function fromLocalParts(dateStr, timeStr) {
    // "YYYY-MM-DD" + "HH:MM" (local wall time) → UTC ISO the server understands.
    const d = new Date(`${dateStr}T${timeStr || '00:00'}:00`);
    return d.toISOString();
  }

  $effect(() => {
    if (!open) return;
    error = '';
    scope = 'this';
    mapFor = '';
    const ev = event;
    let f;
    if (ev && !ev.__new) {
      const allDay = !!ev.all_day;
      const s = toLocalParts(ev.start);
      const e = ev.end ? toLocalParts(ev.end) : s;
      f = {
        title: ev.title || '',
        date: allDay ? utcDate(ev.start) : s.date,
        time: allDay ? '09:00' : s.time,
        enddate: allDay ? utcDate(ev.end || ev.start) : e.date,
        endtime: allDay ? '10:00' : e.time,
        all_day: allDay,
        location: ev.location || '',
        description: ev.description || '',
        calendar_id: ev.calendar_id,
        color: ev.color || '',
        ...parseRrule(ev.rrule, allDay ? utcDate(ev.start) : s.date),
      };
    } else {
      const selectable = calendars.filter((c) => c.kind === 'caldav' && c.enabled !== 0 && !c.todos_only);
      f = {
        title: '',
        date: defaultDate || localToday(),
        time: defaultTime || '09:00',
        enddate: defaultDate || localToday(),
        endtime: plusHour(defaultTime || '09:00'),
        all_day: false,
        location: '',
        description: '',
        calendar_id: selectable.length ? selectable[0].id : null,
        color: '',
        ...parseRrule(null, defaultDate || localToday()),
      };
    }
    // Read the plain object, not `form`: reading form here would re-run this effect on every edit.
    initialRepeat = repeatKey(f);
    initialColor = f.color;
    form = f;
  });

  const isCreate = $derived(!event || event.__new);
  const editable = $derived(
    isCreate
      ? calendars.some((c) => c.kind === 'caldav' && c.enabled !== 0 && !c.todos_only)
      : event.calendar_kind === 'caldav' && !event.readonly
  );
  const isRecurring = $derived(!isCreate && !!event.recurring);
  const calOptions = $derived(calendars.filter((c) => c.kind === 'caldav' && c.enabled !== 0 && !c.todos_only));
  // A single occurrence can't change the series' rule: that's "All events".
  const repeatEditable = $derived(isCreate || !isRecurring || scope === 'all');

  async function save() {
    saving = true;
    error = '';
    try {
      const body = {
        title: form.title.trim() || tr('(no title)'),
        all_day: !!form.all_day,
        description: form.description,
        location: form.location,
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
      };
      if (form.color !== initialColor) body.color = form.color || null;
      if (repeatEditable && repeatKey(form) !== initialRepeat) {
        const r = repeatBody();
        if (r !== undefined) body.repeat = r;
      }
      if (form.all_day) {
        body.start = form.date;
        body.end = form.enddate;
      } else {
        body.start = fromLocalParts(form.date, form.time);
        body.end = fromLocalParts(form.enddate || form.date, form.endtime || form.time);
      }
      if (isCreate) {
        body.calendar_id = form.calendar_id;
        await api.post('/api/events', body);
      } else {
        if (isRecurring) body.scope = scope;
        await api.patch(`/api/events/${event.id}`, body);
      }
      open = false;
      await onsaved();
    } catch (e) {
      error = e.message;
    } finally {
      saving = false;
    }
  }

  async function deleteEvent() {
    if (!event || isCreate) return;
    // It's gone from the calendar on every device, so ask first.
    const ask = !isRecurring
      ? { title: tr('Delete this event?'), message: tr('“{title}” is deleted from your calendar, on your other devices too.', { title: event.title }), confirmLabel: tr('Delete') }
      : scope === 'all'
        ? { title: tr('Delete the whole series?'), message: tr('Every occurrence of “{title}” is deleted.', { title: event.title }), confirmLabel: tr('Delete all') }
        : { title: tr('Delete this one?'), message: tr('Only this “{title}” is deleted, the others of the series stay.', { title: event.title }), confirmLabel: tr('Delete') };
    if (!(await confirmDialog({ ...ask, danger: true }))) return;
    saving = true;
    error = '';
    try {
      await api.del(`/api/events/${event.id}${isRecurring ? `?scope=${scope}` : ''}`);
      open = false;
      await onsaved();
    } catch (e) {
      error = e.message;
    } finally {
      saving = false;
    }
  }

  // Moving the start keeps the event's length, like Apple Calendar.
  function minutesOf(hhmm) {
    const [h, m] = String(hhmm || '00:00').split(':').map(Number);
    return h * 60 + m;
  }
  function shiftStartDate(next) {
    const prev = form.date;
    form.date = next;
    if (!prev || !next || !form.enddate) return;
    const delta = Math.round((Date.parse(`${next}T12:00Z`) - Date.parse(`${prev}T12:00Z`)) / 864e5);
    const end = new Date(`${form.enddate}T12:00Z`);
    end.setUTCDate(end.getUTCDate() + delta);
    form.enddate = end.toISOString().slice(0, 10);
  }
  function shiftStartTime(next) {
    const prev = form.time;
    form.time = next;
    if (!prev || !next || !form.endtime || form.enddate !== form.date) return;
    const end = Math.min(23 * 60 + 59, minutesOf(form.endtime) + minutesOf(next) - minutesOf(prev));
    if (end <= minutesOf(next)) return;
    form.endtime = `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
  }

  const selectedCal = $derived(calendars.find((c) => c.id === (isCreate ? form.calendar_id : event?.calendar_id)));
  const readonlyWhen = $derived.by(() => {
    if (!event || isCreate) return '';
    const day = (iso, utc) => new Date(iso).toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long', ...(utc ? { timeZone: 'UTC' } : {}) });
    const time = (iso) => new Date(iso).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
    if (event.all_day) {
      const a = day(event.start, true);
      const b = day(event.end || event.start, true);
      return a === b ? tr('{a}, all day', { a }) : `${a} – ${b}`;
    }
    return `${day(event.start)}, ${time(event.start)} – ${time(event.end)}`;
  });

</script>

{#snippet mapPreview(q)}
  {#if mapFor !== q}
    <div class="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-zinc-800 px-3 py-2 text-xs first:border-t-0">
      <button type="button" class="tap font-medium text-indigo-300 hover:text-indigo-200" onclick={() => (mapFor = q)}>{tr('Show map')}</button>
      <a href={mapsLink(q)} target="_blank" rel="noopener noreferrer" class="tap text-zinc-400 hover:text-zinc-200">{tr('Open in Google Maps')}</a>
    </div>
  {:else}
  <div class="relative border-t border-zinc-800">
    <iframe
      title={tr('Map of {q}', { q })}
      src={mapsEmbed(q)}
      class="block h-36 w-full border-0 bg-zinc-800"
      loading="lazy"
      referrerpolicy="no-referrer-when-downgrade"
    ></iframe>
    <a
      href={mapsLink(q)}
      target="_blank"
      rel="noopener noreferrer"
      class="absolute bottom-2 right-2 rounded-md bg-zinc-900/90 px-2 py-1 text-xs font-medium text-zinc-100 shadow ring-1 ring-zinc-700 hover:bg-zinc-800"
    >{tr('Open in Google Maps')}</a>
  </div>
  {/if}
{/snippet}

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events (Escape: modalLayer) -->
  <div
    class="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-4"
    role="dialog"
    aria-modal="true"
    aria-label={isCreate ? tr('New event') : event?.title || tr('Event')}
    onclick={(e) => e.target === e.currentTarget && (open = false)}
    tabindex="-1"
    use:modalLayer={{ onclose: () => (open = false) }}
  >
    <div class="max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-zinc-900 shadow-2xl ring-1 ring-zinc-800 sm:max-w-[440px] sm:rounded-2xl">
      <div class="flex items-start gap-3 px-5 pt-4">
        <span class="ev-dot mt-2.5 h-3 w-3 shrink-0 rounded-full" style="--ev: {(editable && form.color) || (!editable && event?.color) || selectedCal?.color || '#818cf8'}"></span>
        {#if editable}
          <!-- svelte-ignore a11y_autofocus -->
          <input
            class="min-w-0 flex-1 bg-transparent py-1 text-lg font-semibold text-zinc-100 placeholder-zinc-600 outline-none"
            placeholder={isCreate ? tr('New event') : tr('Title')}
            bind:value={form.title}
            autofocus
            onkeydown={(e) => e.key === 'Enter' && form.title?.trim() && save()}
          />
        {:else}
          <h2 class="min-w-0 flex-1 py-1 text-lg font-semibold text-zinc-100">{event?.title}</h2>
        {/if}
        <button class="btn btn-ghost -mr-2 !p-1.5" onclick={() => (open = false)} aria-label={tr('Close')}><Icon name="x" cls="w-4 h-4" /></button>
      </div>

      <div class="space-y-4 px-5 pb-5 pt-2">
        {#if !editable}
          {#if isCreate}
            <p class="rounded-lg bg-amber-500/10 px-3 py-2 text-[13px] text-amber-300 ring-1 ring-amber-500/20">
              {tr('Connect a CalDAV calendar to create events here: Calendar accounts, below the calendar.')}
            </p>
          {:else}
            <div class="space-y-1.5 text-[13px]">
              <p class="text-zinc-300">{readonlyWhen}</p>
              {#if event?.location}<p class="text-zinc-400">{event.location}</p>{/if}
              {#if event?.calendar_name}<p class="text-zinc-500">{event.calendar_name}</p>{/if}
              {#if event?.description}<p class="whitespace-pre-line pt-1 text-zinc-400">{event.description}</p>{/if}
            </div>
            {#if event?.location}
              <div class="overflow-hidden rounded-xl ring-1 ring-zinc-800">{@render mapPreview(place)}</div>
            {/if}
            <p class="text-xs text-zinc-500">{tr('This calendar is a read-only feed, so this event can only be changed where it comes from.')}</p>
          {/if}
        {:else}
          <div class="divide-y divide-zinc-800 overflow-hidden rounded-xl bg-zinc-800/40 ring-1 ring-zinc-800">
            <label class="flex items-center justify-between px-3 py-2.5 text-[13px] text-zinc-300">
              {tr('All-day')}
              <input type="checkbox" class="peer sr-only" bind:checked={form.all_day} />
              <span class="relative h-5 w-9 rounded-full bg-zinc-700 transition-colors peer-checked:bg-emerald-500 peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-500 after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-4"></span>
            </label>
            <div class="flex items-center gap-2 px-3 py-2">
              <span class="w-[4.75rem] shrink-0 text-[13px] text-zinc-400">{tr('Starts')}</span>
              <input class="input ml-auto !py-1.5 !px-2 w-[9rem]" type="date" value={form.date} onchange={(e) => shiftStartDate(e.currentTarget.value)} />
              {#if !form.all_day}
                <input class="input !py-1.5 !px-2 w-[7.75rem]" type="time" value={form.time} onchange={(e) => shiftStartTime(e.currentTarget.value)} />
              {/if}
            </div>
            <div class="flex items-center gap-2 px-3 py-2">
              <span class="w-[4.75rem] shrink-0 text-[13px] text-zinc-400">{tr('Ends')}</span>
              <input class="input ml-auto !py-1.5 !px-2 w-[9rem]" type="date" bind:value={form.enddate} />
              {#if !form.all_day}
                <input class="input !py-1.5 !px-2 w-[7.75rem]" type="time" bind:value={form.endtime} />
              {/if}
            </div>
            {#if repeatEditable}
              <label class="flex items-center gap-2 px-3 py-2">
                <span class="w-[4.75rem] shrink-0 text-[13px] text-zinc-400">{tr('Repeat')}</span>
                <select class="input ml-auto !py-1.5 !px-2 w-auto min-w-[9.5rem]" value={form.repeat} onchange={(e) => pickRepeat(e.currentTarget.value)}>
                  {#each REPEATS as r (r.id)}<option value={r.id}>{r.label}</option>{/each}
                  <option value="custom">{tr('Custom…')}</option>
                  {#if form.repeat === 'other'}<option value="other">{tr('Set in another app (kept)')}</option>{/if}
                </select>
              </label>
              {#if form.repeat === 'custom'}
                <div class="space-y-2 px-3 py-2">
                  <div class="flex items-center gap-2">
                    <span class="w-[4.75rem] shrink-0 text-[13px] text-zinc-400">{tr('Every')}</span>
                    <input class="input ml-auto !py-1.5 !px-2 w-16 text-right" type="number" min="1" max="99" bind:value={form.cInterval} aria-label={tr('Repeat interval')} />
                    <select class="input !py-1.5 !px-2 w-auto" bind:value={form.cFreq} aria-label={tr('Repeat unit')}>
                      {#each UNITS as u (u.freq)}<option value={u.freq}>{Number(form.cInterval) === 1 ? u.one : u.many}</option>{/each}
                    </select>
                  </div>
                  {#if form.cFreq === 'weekly'}
                    <div class="flex justify-end gap-1" role="group" aria-label={tr('Repeat on')}>
                      {#each DAYS as [code, label] (code)}
                        <button
                          type="button"
                          aria-pressed={form.cDays.includes(code)}
                          class="h-8 w-9 rounded-md text-xs font-medium ring-1 {form.cDays.includes(code) ? 'bg-indigo-500 text-white ring-indigo-500' : 'text-zinc-400 ring-zinc-700 hover:text-zinc-200'}"
                          onclick={() => toggleDay(code)}
                        >{label.slice(0, 2)}</button>
                      {/each}
                    </div>
                  {/if}
                  <p class="text-right text-xs text-zinc-500">{customSummary}</p>
                </div>
              {/if}
              {#if form.repeat !== 'none' && form.repeat !== 'other'}
                <div class="flex items-center gap-2 px-3 py-2">
                  <span class="w-[4.75rem] shrink-0 text-[13px] text-zinc-400">{tr('End repeat')}</span>
                  <select class="input ml-auto !py-1.5 !px-2 w-auto" bind:value={form.repeatEnd} aria-label={tr('End repeat')}>
                    <option value="never">{tr('Never')}</option>
                    <option value="on">{tr('On date')}</option>
                    <option value="after">{tr('After')}</option>
                  </select>
                  {#if form.repeatEnd === 'on'}
                    <input class="input !py-1.5 !px-2 w-[9rem]" type="date" min={form.date} bind:value={form.repeatUntil} aria-label={tr('Last day')} />
                  {:else if form.repeatEnd === 'after'}
                    <span class="flex items-center gap-1.5 text-[13px] text-zinc-400">
                      <input class="input !py-1.5 !px-2 w-16 text-right" type="number" min="1" max="999" bind:value={form.repeatCount} aria-label={tr('Number of times')} />
                      {tr('times')}
                    </span>
                  {/if}
                </div>
              {/if}
            {/if}
            <div class="flex items-center gap-2 px-3 py-2">
              <span class="w-[4.75rem] shrink-0 text-[13px] text-zinc-400">{tr('Colour')}</span>
              <div class="ml-auto flex flex-wrap justify-end gap-1.5" role="radiogroup" aria-label={tr('Event colour')}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={!form.color}
                  title={tr('Calendar colour')}
                  aria-label={tr('Calendar colour')}
                  class="grid h-5 w-5 place-items-center rounded-full ring-2 ring-offset-2 ring-offset-zinc-900 {!form.color ? 'ring-zinc-200' : 'ring-transparent'}"
                  style="background: {selectedCal?.color || '#818cf8'}"
                  onclick={() => (form.color = '')}
                ><svg viewBox="0 0 12 12" class="h-2.5 w-2.5 text-white/90" aria-hidden="true"><path d="M3 9 9 3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" /></svg></button>
                {#each EVENT_COLORS as c (c)}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={form.color === c}
                    aria-label={c}
                    title={c}
                    class="h-5 w-5 rounded-full ring-2 ring-offset-2 ring-offset-zinc-900 {form.color === c ? 'ring-zinc-200' : 'ring-transparent hover:ring-zinc-600'}"
                    style="background: {c}"
                    onclick={() => (form.color = c)}
                  ></button>
                {/each}
              </div>
            </div>
            {#if isCreate && calOptions.length > 1}
              <label class="flex items-center gap-2 px-3 py-2">
                <span class="w-[4.75rem] shrink-0 text-[13px] text-zinc-400">{tr('Calendar')}</span>
                <select class="input ml-auto !py-1.5 !px-2 w-auto min-w-[9.5rem]" bind:value={form.calendar_id}>
                  {#each calOptions as c (c.id)}
                    <option value={c.id}>{c.name}</option>
                  {/each}
                </select>
              </label>
            {/if}
          </div>

          <div class="overflow-hidden rounded-xl bg-zinc-800/40 ring-1 ring-zinc-800">
            <div class="flex items-center gap-2 px-3">
              <svg viewBox="0 0 24 24" class="h-4 w-4 shrink-0 text-zinc-500" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z" /><circle cx="12" cy="10" r="2.3" /></svg>
              <input class="min-w-0 flex-1 bg-transparent py-2.5 text-[13px] text-zinc-200 placeholder-zinc-500 outline-none" placeholder={tr('Location or address')} bind:value={form.location} />
            </div>
            {#if place}{@render mapPreview(place)}{/if}
            <textarea class="block min-h-20 w-full resize-y border-t border-zinc-800 bg-transparent px-3 py-2.5 text-[13px] text-zinc-200 placeholder-zinc-500 outline-none" placeholder={tr('Notes')} bind:value={form.description}></textarea>
          </div>

          {#if isRecurring && !repeatEditable && form.repeat !== 'none'}
            <p class="-mb-2 text-xs text-zinc-500">{tr('Repeats {repeatText}. To change the repeat, choose All events.', { repeatText })}</p>
          {/if}
          {#if isRecurring}
            <div class="flex items-center gap-2">
              <span class="text-[13px] text-zinc-400">{tr('Apply changes to')}</span>
              <div class="ml-auto flex rounded-lg bg-zinc-800/70 p-0.5" role="radiogroup" aria-label={tr('Apply to')}>
                {#each [['this', tr('This event')], ['all', tr('All events')]] as [val, label] (val)}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={scope === val}
                    class="seg rounded-md px-2.5 py-1 text-xs font-medium {scope === val ? 'seg-on' : 'text-zinc-400 hover:text-zinc-200'}"
                    onclick={() => (scope = val)}
                  >{label}</button>
                {/each}
              </div>
            </div>
          {/if}
        {/if}

        {#if error}
          <p class="rounded-lg bg-red-500/10 px-3 py-2 text-[13px] text-red-400 ring-1 ring-red-500/20">{error}</p>
        {/if}

        {#if editable}
          <div class="flex items-center gap-2">
            {#if !isCreate}
              <button class="btn btn-ghost -ml-2 !px-2 text-[13px] !text-red-400 hover:!text-red-300" onclick={deleteEvent} disabled={saving}>
                {isRecurring && scope === 'all' ? tr('Delete all events') : tr('Delete event')}
              </button>
            {/if}
            <button class="btn btn-ghost ml-auto text-[13px]" onclick={() => (open = false)}>{tr('Cancel')}</button>
            <button class="btn btn-primary text-[13px]" onclick={save} disabled={saving || !form.title?.trim()}>
              {saving ? tr('Saving…') : isCreate ? tr('Add event') : tr('Save')}
            </button>
          </div>
        {/if}
      </div>
    </div>
  </div>
{/if}
