<script>
  // The first visit to Quests: "What are you working towards?", then its first
  // steps. That makes a quest with up to three tasks; then Home opens, ready to
  // focus on it. Upcoming exams from Study are
  // offered as answers. Nothing is saved before the end.
  import { tr } from '../../i18n/index.js';
  import { api } from '../../lib/api.js';
  import { parseQuickTask } from '../../lib/quickDate.js';
  import { addTyped } from '../../lib/routines.js';
  import { quests, loadQuests, QUEST_COLORS } from '../../lib/quests.svelte.js';
  import { examSuggestions, loadExamSuggestions, visibleExams } from '../../lib/examSuggestions.svelte.js';

  if (!examSuggestions.loaded) loadExamSuggestions();

  let step = $state(1);
  let title = $state('');
  let endsOn = $state('');
  let exam = $state(null); // a picked exam: the quest keeps its course
  let steps = $state(['', '', '']);
  let saving = $state(false);
  let error = $state('');

  const examTitle = (e) => (e.course_name ? tr('{course_name} exam', { course_name: e.course_name }) : e.title);
  const ideas = $derived([
    ...visibleExams().slice(0, 3).map((e) => ({ label: examTitle(e), exam: e })),
    ...[tr('Pass an exam'), tr('Finish my thesis'), tr('Get fit'), tr('Learn a language')].map((label) => ({ label })),
  ].slice(0, 4));

  function pick(i) {
    title = i.label;
    exam = i.exam || null;
    endsOn = i.exam?.due ? i.exam.due.slice(0, 10) : '';
  }
  const focus = (el) => {
    // Not on touch screens: the keyboard would cover half the page.
    if (window.matchMedia('(pointer: fine)').matches) el.focus();
  };

  async function finish(e) {
    e.preventDefault();
    if (saving) return;
    saving = true;
    error = '';
    try {
      const todo = steps.map((s) => s.trim()).filter(Boolean);
      let quest;
      if (exam) {
        quest = (await api.post(`/api/quests/from-exam/${exam.id}`, { title: title.trim(), learn_task: !todo.length }))?.quest;
        if (quest && (quest.ends_on || '') !== endsOn) await api.patch(`/api/quests/${quest.id}`, { ends_on: endsOn || null });
      } else quest = await api.post('/api/quests', { title: title.trim(), ends_on: endsOn || null, color: QUEST_COLORS[0] });
      if (!quest?.id) throw new Error(tr('Daydeck can’t reach the server right now. Try again when you’re online.'));
      for (const t of todo) await addTyped(parseQuickTask(t), { quest_id: quest.id }, false);
      window.location.hash = '#/quests/home';
      await loadQuests(); // now there is a quest: the page switches to its tabs
    } catch (err) {
      error = err.message;
    } finally {
      saving = false;
    }
  }
</script>

<div class="mx-auto mt-[5vh] max-w-xl">
  {#if step === 1}
    <h2 class="text-[1.75rem] font-semibold leading-tight tracking-tight text-zinc-50 sm:text-4xl">{tr('What are you working towards?')}</h2>
    <p class="mt-2.5 text-[15px] text-zinc-400">{tr('Something for the next few weeks. Daydeck calls it a quest.')}</p>
    <form class="mt-6 flex flex-col gap-4" onsubmit={(e) => (e.preventDefault(), title.trim() && (step = 2))}>
      <input class="input w-full !py-3 !text-[17px]" placeholder={tr('e.g. Pass Linear Algebra')} aria-label={tr('Your quest')} bind:value={title} maxlength="120" autocomplete="off" use:focus />
      <div class="flex flex-wrap gap-2">
        {#each ideas as i (i.label)}
          <button type="button" class="btn btn-line !py-1.5 text-[13px]" aria-pressed={title === i.label} onclick={() => pick(i)}>{i.label}</button>
        {/each}
      </div>
      <label class="max-w-56 text-[13px] text-zinc-400">{tr('Done by (optional)')}
        <input class="input mt-1.5 w-full" type="date" bind:value={endsOn} />
      </label>
      <div><button type="submit" class="btn btn-primary !px-6 !py-2.5" disabled={!title.trim()}>{tr('Next')}</button></div>
    </form>
  {:else}
    <h2 class="text-[1.75rem] font-semibold leading-tight tracking-tight text-zinc-50 sm:text-4xl">{tr('What are the first steps?')}</h2>
    <p class="mt-2.5 text-[15px] text-zinc-400">{tr('For “{trim}”. Small enough to do this week. One is enough.', { trim: title.trim() })}</p>
    <form class="mt-6 flex flex-col gap-2.5" onsubmit={finish}>
      {#each steps as _, i (i)}
        {#if i === 0}<input class="input w-full !py-2.5 !text-[15px]" placeholder={tr('e.g. Exercise sheet 7')} aria-label={tr('First step')} bind:value={steps[0]} autocomplete="off" use:focus />
        {:else}<input class="input w-full !py-2.5 !text-[15px]" placeholder={tr('Another step (optional)')} aria-label={i === 1 ? tr('Second step') : tr('Third step')} bind:value={steps[i]} autocomplete="off" />{/if}
      {/each}
      {#if error}<p class="text-sm text-rose-400" role="alert">{error}</p>{/if}
      <div class="mt-3 flex gap-2.5">
        <button type="submit" class="btn btn-primary !px-6 !py-2.5" disabled={saving}>{saving ? tr('Saving…') : tr('Done')}</button>
        <button type="button" class="btn btn-ghost !py-2.5 text-zinc-400" onclick={() => (step = 1)}>{tr('Back')}</button>
      </div>
    </form>
  {/if}
</div>
