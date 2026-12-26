// Stands in for Node's modules where server/src runs on the phone
// (vite.config.js). What a phone can't do (files, its own network connections)
// fails like a missing file or a missing connection; those requests go to the
// computer anyway (needsComputer in ../link.js).
const templates = import.meta.glob('../../../../../server/src/data/templates/*.json', { eager: true, query: '?raw', import: 'default' });
const files = Object.fromEntries(Object.entries(templates).map(([path, text]) => [path.split('/').pop(), text]));

const missing = () => {
  throw Object.assign(new Error('not on the phone'), { code: 'ENOENT' });
};
const nothing = () => {};

export const existsSync = () => false;
export const mkdirSync = nothing;
export const readdirSync = (dir) => (String(dir).includes('templates') ? Object.keys(files) : missing());
export const readFileSync = (path) => files[String(path).split('/').pop()] ?? missing();
export const writeFileSync = missing;
export const renameSync = missing;
export const rmSync = nothing;
export const statSync = missing;
export const createReadStream = missing;
export const mkdtempSync = missing;

export const join = (...parts) => parts.join('/').replace(/\/+/g, '/');
export const resolve = join;
export const dirname = (p) => String(p).split('/').slice(0, -1).join('/');
export const basename = (p) => String(p).split('/').pop();
export const extname = (p) => /\.[^./]*$/.exec(String(p))?.[0] ?? '';
export const relative = (from, to) => to;
export const sep = '/';
// The templates ask for their own folder.
export const fileURLToPath = () => '/templates/index.js';

export const tmpdir = () => '/tmp';
export const hostname = () => 'phone';

export const randomUUID = () => crypto.randomUUID();
export const randomBytes = (n) => ({ toString: () => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('') });
export const createHash = missing;
export const gzipSync = missing;

export class AsyncLocalStorage {
  run(store, fn, ...args) {
    return fn(...args);
  }
  getStore() {
    return undefined;
  }
}
export class Agent {}
export const request = missing;

export default {
  existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, renameSync, rmSync, statSync, createReadStream, mkdtempSync,
  join, resolve, dirname, basename, extname, relative, sep, tmpdir, hostname, randomUUID, randomBytes, createHash, gzipSync, Agent, request,
};
