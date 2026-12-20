import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

// src/activity.ts has no DOM imports (types only): bundle it and import the result.
const out = await build({ entryPoints: ['src/activity.ts'], bundle: true, write: false, format: 'esm', platform: 'node' });
const { sortByActivity, trimActivity, statusStamps, ACTIVITY_CAP } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));

const P = (...ids) => ids.map((i) => ({ path: '/code/session_' + i }));
const ids = (a) => a.map((x) => x.path.replace('/code/session_', ''));

test('sortByActivity: newest first, then the ones without a record in the given order', () => {
  const act = { '/code/session_B': 20, '/code/session_D': 50, '/code/session_A': 10 };
  assert.deepEqual(ids(sortByActivity(P('X', 'A', 'B', 'Y', 'D'), act)), ['D', 'B', 'A', 'X', 'Y']);
});

test('sortByActivity: equal stamps keep the given order; empty record keeps everything; input is not mutated', () => {
  const items = P('C', 'A', 'B');
  const act = { '/code/session_A': 5, '/code/session_B': 5 };
  assert.deepEqual(ids(sortByActivity(items, act)), ['A', 'B', 'C']);
  assert.deepEqual(ids(sortByActivity(items, {})), ['C', 'A', 'B']);
  assert.deepEqual(ids(items), ['C', 'A', 'B']);
});

test('trimActivity keeps the newest entries only', () => {
  const act = {};
  for (let i = 1; i <= ACTIVITY_CAP + 20; i++) act['/code/session_' + i] = i;
  const t = trimActivity(act);
  assert.equal(Object.keys(t).length, ACTIVITY_CAP);
  assert.ok(!('/code/session_1' in t) && '/code/session_' + (ACTIVITY_CAP + 20) in t);
  assert.deepEqual(trimActivity({ a: 1, b: 2, c: 3 }, 2), { b: 2, c: 3 });
});

test('statusStamps: first sight counts only live statuses; later only changes to a non-empty status', () => {
  const seen = new Map();
  const L = (...x) => x.map(([id, status]) => ({ path: '/code/session_' + id, status }));
  assert.deepEqual(statusStamps(seen, L(["A", ""], ["B", "running"], ["C", "error"], ["D", "unread"], ["E", "waiting"])).map((p) => p.replace("/code/session_", "")).sort(), ['B', 'D', 'E']);
  assert.deepEqual(statusStamps(seen, L(['A', ''], ['B', 'running'], ['C', 'error'])), []);
  assert.deepEqual(statusStamps(seen, L(['A', 'unread'], ['B', 'waiting'], ['C', ''])).map((p) => p.replace('/code/session_', '')), ['A', 'B']);
  assert.deepEqual(statusStamps(seen, L(['A', ''], ['B', ''])), []);
});
