// The part of Fastify that Daydeck's routes use, for the phone: routes with
// :parameters in scopes, the hooks, and answers. In the same order as Fastify.
export function makeApp() {
  const routes = [];
  const afterwards = []; // onResponse
  const answers = []; // preSerialization

  function scope(outer) {
    const hooks = [...outer];
    const s = {
      register: async (plugin, options) => plugin(scope(hooks), options || {}),
      addContentTypeParser() {},
      addHook(name, fn) {
        if (name === 'onRequest') hooks.push(fn);
        else if (name === 'onResponse') afterwards.push(fn);
        else if (name === 'preSerialization') answers.push(fn);
        else throw new Error(`hook ${name} isn't supported on the phone`);
      },
    };
    for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
      s[m] = (url, options, handler = options) => {
        const names = [];
        const re = new RegExp(`^${url.replace(/:(\w+)/g, (_, name) => (names.push(name), '([^/]+)'))}$`);
        routes.push({ method: m.toUpperCase(), re, names, handler, hooks: [...hooks] });
      };
    }
    return s;
  }

  /** → { status, body }, body = what the route returned (not a string yet). */
  async function request({ method = 'GET', path, headers = {}, body }) {
    const [pathname, search] = path.split('?');
    const fits = routes.filter((r) => r.method === method && r.re.test(pathname));
    const route = fits.find((r) => !r.names.length) || fits[0]; // /order before /:id
    if (!route) return { status: 404, body: { error: 'not found' } };

    let status = 200;
    let sent;
    let isSent = false;
    const reply = {
      code: (n) => ((status = n), reply),
      send: (x) => ((sent = x), (isSent = true), reply),
      header: () => reply,
      type: () => reply,
      get statusCode() {
        return status;
      },
    };
    const values = pathname.match(route.re).slice(1);
    const req = { method, url: path, headers, params: Object.fromEntries(route.names.map((n, i) => [n, decodeURIComponent(values[i])])), query: Object.fromEntries(new URLSearchParams(search || '')), body: undefined, log: console };
    try {
      if (body !== undefined && body !== null) req.body = JSON.parse(body);
      for (const hook of route.hooks) {
        await hook(req, reply);
        if (isSent) break;
      }
      if (!isSent) {
        const result = await route.handler(req, reply);
        if (!isSent && result !== reply) sent = result;
      }
      for (const hook of answers) sent = await hook(req, reply, sent);
    } catch (e) {
      console.error(e);
      status = e.statusCode || (e instanceof SyntaxError ? 400 : 500);
      sent = { error: e.message || 'Server error' };
    }
    for (const hook of afterwards) hook(req, reply, () => {});
    return { status, body: sent };
  }
  return { app: scope([]), request };
}
