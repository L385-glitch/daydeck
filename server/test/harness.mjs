// Tiny test harness shared by the Quests tests: a Fastify stand-in with
// encapsulated scopes (hooks added in a scope apply to the routes registered
// in it) and `:param` routes, plus a `t()` runner that counts failures.
import assert from 'node:assert/strict';

export function makeApp() {
  const routes = [];
  function makeScope(hooks) {
    const scope = { hooks: [...hooks] };
    for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
      scope[m] = (url, fn) => {
        const keys = [];
        const re = new RegExp(`^${url.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)'))}$`);
        routes.push({ method: m.toUpperCase(), url, re, keys, fn, hooks: scope.hooks });
      };
    }
    scope.addHook = (name, fn) => name === 'onRequest' && scope.hooks.push(fn);
    scope.register = async (plugin) => plugin(makeScope(scope.hooks));
    return scope;
  }
  const root = makeScope([]);

  async function call(method, url, body, headers = {}) {
    const [p, qs] = url.split('?');
    // Static routes win over :param ones (like Fastify).
    const candidates = routes.filter((r) => r.method === method && r.re.test(p));
    const route = candidates.find((r) => !r.keys.length) || candidates[0];
    assert.ok(route, `route ${method} ${p} exists`);
    const m = p.match(route.re);
    const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    let code = 200;
    let sent;
    const reply = { code: (c) => ((code = c), reply), send: (x) => ((sent = x), reply) };
    const req = { body, headers, query: Object.fromEntries(new URLSearchParams(qs || '')), params };
    for (const h of route.hooks) {
      await h(req, reply);
      if (sent !== undefined) return { code, body: sent };
    }
    const out = await route.fn(req, reply);
    return { code, body: sent !== undefined ? sent : out };
  }
  return { app: root, call };
}

let passed = 0;
export async function t(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.log(`  ✗ ${name}\n    ${e.stack.split('\n').slice(0, 10).join('\n    ')}`);
    process.exitCode = 1;
  }
}
export const summary = () => console.log(`\n${passed} passed${process.exitCode ? ', some failed' : ''}`);
