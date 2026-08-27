// Cookbook: personal preferences, recipe library (seed + user), likes,
// a deterministic daily suggestion engine, cook logging and shopping-list
// aggregation. Nutrition targets are pulled from KalTrack when configured,
// otherwise computed from the user's body metrics.
import { db, setting, setSetting, delSetting } from '../db.js';
import {
  DEFAULT_PREFS, CATEGORIES, DIETS, ALLERGENS, CUISINES, HEALTH_GOALS, ACTIVITY_LEVELS, PANTRY_SUGGESTIONS,
} from '../data/recipes/index.js';
import { fetchSummary, getCachedSummary } from './health.js';

// ---------------------------------------------------------------- prefs

function getPrefs() {
  const raw = setting('cookbook_prefs');
  if (!raw) return null;
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
  } catch {
    return null;
  }
}

function clampNum(v, lo, hi, fallback) {
  const n = Number(v);
  return Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n) : fallback;
}

function computeTargets(p) {
  const w = Number(p.weight);
  const h = Number(p.height);
  const a = Number(p.age);
  if (!w || !h || !a) return { kcal: null, protein: null, source: 'none' };
  const bmr = p.sex === 'female' ? 10 * w + 6.25 * h - 5 * a - 161 : 10 * w + 6.25 * h - 5 * a + 5;
  const f = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725 }[p.activity] || 1.4;
  const tdee = bmr * f;
  const kcal = Math.round((p.health_goal === 'lose' ? tdee - 400 : p.health_goal === 'gain' ? tdee + 300 : tdee) / 10) * 10;
  const perKg = { lose: 1.8, maintain: 1.6, gain: 2, general: 1.6 }[p.health_goal] ?? 1.6;
  return { kcal, protein: Math.round(w * perKg), source: 'computed' };
}

// KalTrack targets are display-only — never let a slow/offline KalTrack hold
// up the cookbook (the prefs endpoint is on the critical load path).
const KALTRACK_TARGET_TIMEOUT_MS = 2500;

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('KalTrack target lookup timed out')), ms);
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

async function getTargets(prefs) {
  // Fast path: reuse the Health page's warm cache (no network at all).
  const cached = getCachedSummary();
  if (cached && (cached.kcalTarget || cached.proteinTarget)) {
    return { kcal: cached.kcalTarget, protein: cached.proteinTarget, source: 'kaltrack' };
  }
  // Cold path: try KalTrack, but bail out quickly and fall back to targets
  // computed from the user's body metrics.
  try {
    const s = await withTimeout(fetchSummary(), KALTRACK_TARGET_TIMEOUT_MS);
    if (s && (s.kcalTarget || s.proteinTarget)) {
      return { kcal: s.kcalTarget, protein: s.proteinTarget, source: 'kaltrack' };
    }
  } catch {
    /* KalTrack not configured, offline or slow — fall back to computed */
  }
  return computeTargets(prefs);
}

// ---------------------------------------------------------------- recipe helpers

function serializeRecipe(row) {
  const parse = (v, d) => {
    try {
      const x = JSON.parse(v);
      return Array.isArray(x) ? x : d;
    } catch {
      return d;
    }
  };
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    emoji: row.emoji,
    category: row.category,
    diet: parse(row.diet, []),
    ingredients: parse(row.ingredients, []),
    steps: parse(row.steps, []),
    time: row.time,
    servings: row.servings,
    kcal: row.kcal,
    protein: row.protein,
    carbs: row.carbs,
    fat: row.fat,
    tags: parse(row.tags, []),
    season: row.season,
    source: row.source,
  };
}

const ALLERGEN_KEYWORDS = {
  gluten: ['wheat', 'flour', 'pasta', 'spaghetti', 'pappardelle', 'bread', 'toast', 'bun', 'pita', 'flatbread', 'noodle', 'ramen', 'cracker', 'tortilla', 'couscous', 'semolina', 'farro', 'barley', 'sourdough', 'lasagna sheets', 'soy sauce'],
  dairy: ['milk', 'butter', 'cheese', 'cream', 'yogurt', 'burrata', 'mozzarella', 'parmesan', 'feta', 'ricotta', 'ghee'],
  egg: ['egg'],
  nuts: ['almond', 'cashew', 'walnut', 'peanut', 'pecan', 'pistachio', 'hazelnut'],
  fish: ['salmon', 'cod', 'tuna', 'anchov', 'sardine', 'fish'],
  shellfish: ['shrimp', 'prawn', 'crab', 'lobster', 'mussel'],
  soy: ['soy', 'tofu', 'edamame', 'tempeh', 'miso'],
  sesame: ['tahini', 'sesame'],
  mustard: ['mustard'],
};

export function allergensOf(ingredients) {
  const found = new Set();
  for (const ing of ingredients || []) {
    const name = String(ing.name || '').toLowerCase();
    for (const [allergen, words] of Object.entries(ALLERGEN_KEYWORDS)) {
      if (words.some((w) => name.includes(w))) found.add(allergen);
    }
  }
  return [...found];
}

function dietAllows(recipeDiet, prefsDiet) {
  const d = new Set(recipeDiet || []);
  switch (prefsDiet) {
    case 'vegan':
      return d.has('vegan');
    case 'vegetarian':
      return d.has('vegan') || d.has('vegetarian');
    case 'pescatarian':
      return d.has('vegan') || d.has('vegetarian') || d.has('pescatarian');
    case 'keto':
      return d.has('keto');
    default:
      return true; // omnivore, flexitarian
  }
}

function neverExcluded(recipe, never) {
  if (!never?.length) return false;
  const hay = [...(recipe.tags || []), ...(recipe.ingredients || []).map((i) => i.name)].join(' ').toLowerCase();
  return never.some((t) => t && hay.includes(String(t).toLowerCase()));
}

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function currentSeason() {
  const m = new Date().getMonth() + 1;
  if (m >= 3 && m <= 5) return 'spring';
  if (m >= 6 && m <= 8) return 'summer';
  if (m >= 9 && m <= 11) return 'autumn';
  return 'winter';
}

// ---------------------------------------------------------------- suggestion engine

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildSuggestions(prefs, seed) {
  const rng = mulberry32(seed);
  const liked = new Set(db.prepare('SELECT recipe_id FROM recipe_likes').all().map((r) => r.recipe_id));
  const lastCooked = new Map(
    db.prepare('SELECT recipe_id, MAX(date) AS d FROM cook_log GROUP BY recipe_id').all().map((r) => [r.recipe_id, r.d])
  );
  const season = currentSeason();
  const never = prefs.never || [];
  const favs = prefs.favorite_cuisines || [];
  const slots = [
    ...(prefs.meal_types || []).map((slot) => ({ slot, n: 2 })),
    ...(prefs.snacks ? [{ slot: 'snack', n: 2 }] : []),
  ];
  const items = [];
  const usedIds = new Set();
  const usedTags = new Set();
  const now = Date.now();

  for (const { slot, n } of slots) {
    const pool = db
      .prepare('SELECT * FROM recipes WHERE category = ?')
      .all(slot)
      .map(serializeRecipe)
      .filter((r) => dietAllows(r.diet, prefs.diet))
      .filter((r) => !allergensOf(r.ingredients).some((a) => (prefs.allergies || []).includes(a)))
      .filter((r) => !neverExcluded(r, never))
      .filter((r) => !prefs.max_minutes || r.time <= prefs.max_minutes);

    const scored = pool.map((r) => {
      let s = rng() * 20;
      if (liked.has(r.id)) s += 25;
      if (favs.some((f) => r.tags.includes(f))) s += 15;
      if (prefs.seasonal && r.season === season) s += 10;
      if (prefs.diet === 'flexitarian' && (r.diet.includes('vegan') || r.diet.includes('vegetarian'))) s += 5;
      const last = lastCooked.get(r.id);
      if (last) {
        const days = (now - new Date(`${last}T00:00:00`).getTime()) / 86400000;
        if (days < 3) s -= 50;
        else if (days < 7) s -= 30;
        else if (days < 14) s -= 15;
      }
      for (const t of r.tags) if (usedTags.has(t)) s -= 12;
      return { r, s };
    });
    scored.sort((a, b) => b.s - a.s);

    let picked = 0;
    for (const { r } of scored) {
      if (picked >= n) break;
      if (usedIds.has(r.id)) continue;
      usedIds.add(r.id);
      for (const t of r.tags) usedTags.add(t);
      items.push({ slot, recipe: r, liked: liked.has(r.id), last_cooked: lastCooked.get(r.id) || null });
      picked++;
    }
  }
  return items;
}

// ---------------------------------------------------------------- shopping aggregation

const COUNT_UNITS = new Set(['pcs', 'slices', 'can', 'cans', 'bunch', 'bunches', 'stems', 'sprigs', 'cloves', 'clove', 'loaf', 'wedges']);

function roundQty(qty, unit) {
  if (COUNT_UNITS.has(unit)) return Math.max(1, Math.round(qty * 2) / 2);
  if (unit === 'tsp' || unit === 'tbsp') return Math.max(0.5, Math.round(qty * 2) / 2);
  if (unit === 'kg') return Math.round(qty * 100) / 100;
  if (qty < 50) return Math.round(qty);
  if (qty < 200) return Math.round(qty / 5) * 5;
  return Math.round(qty / 25) * 25;
}

function formatItem(qty, unit, name) {
  const q = roundQty(qty, unit);
  if (unit === 'pcs') return `${q} ${name}`;
  return `${q} ${unit} ${name}`;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------------------------------------------------------------- routes

export default async function (app) {
  // ----- preferences
  app.get('/api/cookbook/prefs', async () => {
    const raw = setting('cookbook_prefs');
    const prefs = raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } : { ...DEFAULT_PREFS };
    const targets = await getTargets(prefs);
    return {
      prefs,
      targets,
      meta: {
        categories: CATEGORIES,
        diets: DIETS,
        allergens: ALLERGENS,
        cuisines: CUISINES,
        health_goals: HEALTH_GOALS,
        activity_levels: ACTIVITY_LEVELS,
        pantry_suggestions: PANTRY_SUGGESTIONS,
      },
    };
  });

  app.patch('/api/cookbook/prefs', async (req) => {
    const raw = setting('cookbook_prefs');
    const prefs = raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } : { ...DEFAULT_PREFS };
    const body = req.body || {};
    for (const k of Object.keys(DEFAULT_PREFS)) if (k in body) prefs[k] = body[k];

    prefs.meal_types = (Array.isArray(prefs.meal_types) ? prefs.meal_types : []).filter((m) => CATEGORIES.includes(m));
    if (!prefs.meal_types.length) prefs.meal_types = ['breakfast', 'lunch', 'dinner'];
    if (!DIETS.includes(prefs.diet)) prefs.diet = 'omnivore';
    if (!HEALTH_GOALS.includes(prefs.health_goal)) prefs.health_goal = 'maintain';
    if (!ACTIVITY_LEVELS.includes(prefs.activity)) prefs.activity = 'moderate';
    prefs.age = clampNum(prefs.age, 10, 100, 21);
    prefs.weight = clampNum(prefs.weight, 30, 300, 75);
    prefs.height = clampNum(prefs.height, 120, 230, 180);
    prefs.max_minutes = [0, 20, 45, 90].includes(Number(prefs.max_minutes)) ? Number(prefs.max_minutes) : 45;
    prefs.mealprep_days = clampNum(prefs.mealprep_days, 1, 7, 3);
    prefs.allergies = (Array.isArray(prefs.allergies) ? prefs.allergies : []).filter((a) => ALLERGENS.includes(a));
    prefs.favorite_cuisines = (Array.isArray(prefs.favorite_cuisines) ? prefs.favorite_cuisines : []).filter((c) =>
      CUISINES.some((x) => x.id === c)
    );
    prefs.never = (Array.isArray(prefs.never) ? prefs.never : []).map((s) => String(s).trim()).filter(Boolean).slice(0, 20);
    prefs.pantry = (Array.isArray(prefs.pantry) ? prefs.pantry : []).map((s) => String(s).trim()).filter(Boolean).slice(0, 40);
    prefs.snacks = !!prefs.snacks;
    prefs.mealprep = !!prefs.mealprep;
    prefs.seasonal = !!prefs.seasonal;

    setSetting('cookbook_prefs', JSON.stringify(prefs));
    delSetting('cookbook_batch'); // preferences changed — recompute today's picks
    const targets = await getTargets(prefs);
    return { prefs, targets };
  });

  // ----- recipes
  app.get('/api/cookbook/recipes', (req) => {
    const { category, search, liked, tag } = req.query;
    const where = [];
    const args = [];
    if (category && CATEGORIES.includes(category)) {
      where.push('r.category = ?');
      args.push(category);
    }
    if (tag) {
      where.push("r.tags LIKE ?");
      args.push(`%${tag}%`);
    }
    if (search) {
      where.push('(r.name LIKE ? OR r.description LIKE ?)');
      args.push(`%${search}%`, `%${search}%`);
    }
    if (liked === '1') where.push('l.recipe_id IS NOT NULL');
    const sql = `
      SELECT r.*, l.recipe_id IS NOT NULL AS liked
      FROM recipes r LEFT JOIN recipe_likes l ON l.recipe_id = r.id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY r.name COLLATE NOCASE ASC
    `;
    return db.prepare(sql).all(...args).map(serializeRecipeWithLike);
  });

  app.get('/api/cookbook/recipes/:id', (req, reply) => {
    const row = db.prepare('SELECT * FROM recipes WHERE id = ?').get(Number(req.params.id));
    if (!row) return reply.code(404).send({ error: 'not found' });
    const r = serializeRecipeWithLike(row);
    const last = db.prepare('SELECT MAX(date) AS d FROM cook_log WHERE recipe_id = ?').get(r.id).d;
    r.last_cooked = last || null;
    return r;
  });

  function serializeRecipeWithLike(row) {
    const r = serializeRecipe(row);
    r.liked = !!row.liked;
    return r;
  }

  app.post('/api/cookbook/recipes', (req, reply) => {
    const body = req.body || {};
    const name = String(body.name || '').trim();
    if (!name) return reply.code(400).send({ error: 'name is required' });
    const ingredients = (Array.isArray(body.ingredients) ? body.ingredients : [])
      .map((i) => ({
        name: String(i?.name || '').trim(),
        qty: Number(i?.qty) || 0,
        unit: String(i?.unit || '').trim(),
        optional: !!i?.optional,
      }))
      .filter((i) => i.name && i.qty > 0);
    if (!ingredients.length) return reply.code(400).send({ error: 'at least one ingredient is required' });
    const steps = (Array.isArray(body.steps) ? body.steps : String(body.steps || '').split('\n'))
      .map((s) => String(s).trim())
      .filter(Boolean);
    if (!steps.length) return reply.code(400).send({ error: 'at least one step is required' });
    const category = CATEGORIES.includes(body.category) ? body.category : 'dinner';
    const diet = (Array.isArray(body.diet) ? body.diet : []).filter((d) => d !== 'omnivore' && d !== 'flexitarian');
    const tags = (Array.isArray(body.tags) ? body.tags : []).map((t) => String(t).trim().toLowerCase()).filter(Boolean);
    const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
    const r = db
      .prepare(
        `INSERT INTO recipes (name, description, emoji, category, diet, ingredients, steps, time, servings, kcal, protein, carbs, fat, tags, season, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'user')`
      )
      .run(
        name,
        String(body.description || '').trim(),
        String(body.emoji || '').trim() || '🍽️',
        category,
        JSON.stringify(diet),
        JSON.stringify(ingredients),
        JSON.stringify(steps),
        clampNum(body.time, 1, 600, 30),
        clampNum(body.servings, 1, 12, 2),
        num(body.kcal),
        num(body.protein),
        num(body.carbs),
        num(body.fat),
        JSON.stringify(tags),
        ['all', 'spring', 'summer', 'autumn', 'winter'].includes(body.season) ? body.season : 'all',
      );
    return serializeRecipe(db.prepare('SELECT * FROM recipes WHERE id = ?').get(r.lastInsertRowid));
  });

  app.patch('/api/cookbook/recipes/:id', (req, reply) => {
    const id = Number(req.params.id);
    const cur = db.prepare('SELECT * FROM recipes WHERE id = ?').get(id);
    if (!cur) return reply.code(404).send({ error: 'not found' });
    if (cur.source !== 'user') return reply.code(403).send({ error: 'only your own recipes can be edited' });
    const body = req.body || {};
    const fields = {};
    if ('name' in body) {
      const t = String(body.name || '').trim();
      if (!t) return reply.code(400).send({ error: 'name cannot be empty' });
      fields.name = t;
    }
    if ('description' in body) fields.description = String(body.description || '').trim();
    if ('emoji' in body) fields.emoji = String(body.emoji || '').trim() || '🍽️';
    if ('category' in body && CATEGORIES.includes(body.category)) fields.category = body.category;
    if ('diet' in body && Array.isArray(body.diet)) fields.diet = JSON.stringify(body.diet);
    if ('tags' in body && Array.isArray(body.tags)) fields.tags = JSON.stringify(body.tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean));
    if ('season' in body && ['all', 'spring', 'summer', 'autumn', 'winter'].includes(body.season)) fields.season = body.season;
    if ('time' in body) fields.time = clampNum(body.time, 1, 600, cur.time);
    if ('servings' in body) fields.servings = clampNum(body.servings, 1, 12, cur.servings);
    for (const k of ['kcal', 'protein', 'carbs', 'fat']) {
      if (k in body) fields[k] = Number.isFinite(Number(body[k])) && Number(body[k]) > 0 ? Number(body[k]) : null;
    }
    if ('ingredients' in body && Array.isArray(body.ingredients)) {
      const ing = body.ingredients
        .map((i) => ({ name: String(i?.name || '').trim(), qty: Number(i?.qty) || 0, unit: String(i?.unit || '').trim(), optional: !!i?.optional }))
        .filter((i) => i.name && i.qty > 0);
      if (!ing.length) return reply.code(400).send({ error: 'at least one ingredient is required' });
      fields.ingredients = JSON.stringify(ing);
    }
    if ('steps' in body) {
      const steps = (Array.isArray(body.steps) ? body.steps : String(body.steps || '').split('\n'))
        .map((s) => String(s).trim())
        .filter(Boolean);
      if (!steps.length) return reply.code(400).send({ error: 'at least one step is required' });
      fields.steps = JSON.stringify(steps);
    }
    if (!Object.keys(fields).length) return reply.code(400).send({ error: 'nothing to update' });
    const set = Object.keys(fields).map((k) => `${k} = ?`).join(', ');
    db.prepare(`UPDATE recipes SET ${set} WHERE id = ?`).run(...Object.values(fields), id);
    return serializeRecipe(db.prepare('SELECT * FROM recipes WHERE id = ?').get(id));
  });

  app.delete('/api/cookbook/recipes/:id', (req, reply) => {
    const id = Number(req.params.id);
    const cur = db.prepare('SELECT * FROM recipes WHERE id = ?').get(id);
    if (!cur) return reply.code(404).send({ error: 'not found' });
    if (cur.source !== 'user') return reply.code(403).send({ error: 'seed recipes cannot be deleted' });
    db.prepare('DELETE FROM recipes WHERE id = ?').run(id);
    return { ok: true };
  });

  // ----- likes
  app.post('/api/cookbook/recipes/:id/like', (req, reply) => {
    const id = Number(req.params.id);
    if (!db.prepare('SELECT id FROM recipes WHERE id = ?').get(id)) return reply.code(404).send({ error: 'not found' });
    db.prepare('INSERT OR IGNORE INTO recipe_likes (recipe_id) VALUES (?)').run(id);
    delSetting('cookbook_batch');
    return { liked: true };
  });

  app.delete('/api/cookbook/recipes/:id/like', (req, reply) => {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM recipe_likes WHERE recipe_id = ?').run(id);
    delSetting('cookbook_batch');
    return { liked: false };
  });

  // ----- cook log
  app.post('/api/cookbook/recipes/:id/cooked', (req, reply) => {
    const id = Number(req.params.id);
    if (!db.prepare('SELECT id FROM recipes WHERE id = ?').get(id)) return reply.code(404).send({ error: 'not found' });
    const servings = Math.max(1, Math.min(20, Number(req.body?.servings) || 1));
    db.prepare('INSERT INTO cook_log (recipe_id, date, servings) VALUES (?, ?, ?)').run(id, localToday(), servings);
    delSetting('cookbook_batch');
    return { ok: true, date: localToday(), servings };
  });

  app.get('/api/cookbook/cook-log', (req) => {
    const limit = Math.min(100, Number(req.query.limit) || 30);
    return db
      .prepare(
        `SELECT c.id, c.recipe_id, c.date, c.servings, r.name AS recipe_name, r.emoji AS emoji
         FROM cook_log c JOIN recipes r ON r.id = c.recipe_id
         ORDER BY c.date DESC, c.id DESC LIMIT ?`
      )
      .all(limit);
  });

  // ----- daily suggestions
  app.get('/api/cookbook/suggestions', (req) => {
    const prefs = getPrefs();
    if (!prefs || !prefs.onboarded) return { needs_onboarding: true, items: [] };
    const today = localToday();
    const shuffle = req.query.shuffle === '1';
    let batch = null;
    try {
      batch = JSON.parse(setting('cookbook_batch') || 'null');
    } catch {
      batch = null;
    }
    if (!shuffle && batch && batch.date === today) return { date: today, items: batch.items };
    const seed = shuffle
      ? (batch?.seed || 0) + 1 + Math.floor(Math.random() * 1000)
      : hashSeed(`${today}|${prefs.diet}|${prefs.meal_types.join(',')}`);
    const items = buildSuggestions(prefs, seed);
    setSetting('cookbook_batch', JSON.stringify({ date: today, seed, items }));
    return { date: today, items };
  });

  // ----- shopping list aggregation
  app.post('/api/cookbook/shopping', (req, reply) => {
    const prefs = getPrefs() || { ...DEFAULT_PREFS };
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (!items.length) return reply.code(400).send({ error: 'items is required' });
    const pantry = (prefs.pantry || []).map((p) => String(p).toLowerCase().trim()).filter(Boolean);
    const pantryRe = pantry.map((p) => new RegExp(`\\b${escapeRe(p)}\\b`, 'i'));

    const agg = new Map();
    for (const it of items) {
      const row = db.prepare('SELECT * FROM recipes WHERE id = ?').get(Number(it?.recipe_id));
      if (!row) continue;
      const r = serializeRecipe(row);
      const factor = (Number(it.servings) || r.servings) / r.servings;
      for (const ing of r.ingredients) {
        if (ing.optional) continue;
        if (pantryRe.some((re) => re.test(ing.name))) continue;
        const key = `${String(ing.name).toLowerCase().trim()}|${ing.unit}`;
        const cur = agg.get(key) || { name: ing.name, qty: 0, unit: ing.unit, recipes: new Set() };
        cur.qty += ing.qty * factor;
        cur.recipes.add(r.name);
        agg.set(key, cur);
      }
    }

    const openTitles = new Set(
      db.prepare('SELECT title FROM shopping_items WHERE done = 0').all().map((r) => r.title.toLowerCase())
    );
    const ins = db.prepare('INSERT INTO shopping_items (title, note, source) VALUES (?, ?, ?)');
    let added = 0;
    let skipped = 0;
    const addedItems = [];
    for (const cur of agg.values()) {
      const title = formatItem(cur.qty, cur.unit, cur.name);
      if (openTitles.has(title.toLowerCase())) {
        skipped++;
        continue;
      }
      ins.run(title, `From: ${[...cur.recipes].join(', ')}`, 'cookbook');
      added++;
      addedItems.push(title);
    }
    return { added, skipped, added_items: addedItems };
  });
}
