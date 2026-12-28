/* Checks that every lesson, challenge, game and recipe is complete and agrees with the runner. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';

const root = new URL('../', import.meta.url);
const read = f => readFileSync(new URL(f, root), 'utf8');
const data = f => JSON.parse(read(`data/${f}.json`));
const Runner = createRequire(import.meta.url)('../js/runner.js');
const lessons = data('lessons'), practice = data('practice'), games = data('games'), cookbook = data('cookbook'), reference = data('reference'), libraries = data('libraries');
const unique = (xs, what) => assert.equal(new Set(xs).size, xs.length, `duplicate ${what}`);

test('lessons: 14 per level, three valid questions each', () => {
  unique(lessons.map(l => l.slug), 'lesson');
  for (const level of [1, 2, 3, 4]) assert.equal(lessons.filter(l => l.level === level).length, 14);
  for (const l of lessons) {
    assert.equal(l.quiz.length, 3, l.slug);
    for (const q of l.quiz) assert.ok(q.o[q.a] !== undefined && q.e, `${l.slug}: ${q.q}`);
  }
});

test('lessons: labs exist and editable examples print what the page shows', () => {
  const viz = read('js/viz.js');
  for (const l of lessons) for (const b of l.blocks) {
    if (b.k === 'lab') assert.match(viz, new RegExp(`\\n  ${b.id}\\(el\\)`), `${l.slug}: lab ${b.id}`);
    if (b.k === 'code' && b.live && b.mode === 'run') { const r = Runner.run(b.src); assert.equal(r.err, null, l.slug); assert.equal(r.out, b.out, l.slug); }
  }
});

test('challenges: the solution passes and the starter does not', () => {
  unique(practice.map(c => c.id), 'challenge');
  for (const c of practice) {
    assert.ok(c.hint && c.prompt && c.tests.length >= 2, c.id);
    const good = Runner.test(c.solution, c.tests);
    assert.equal(good.err, null, c.id);
    good.results.forEach((r, i) => assert.ok(r.ok, `${c.id} test ${i + 1}: ${JSON.stringify(r)}`));
    const start = Runner.test(c.starter, c.tests);
    assert.ok(start.err || start.results.some(r => !r.ok), `${c.id}: starter already passes`);
  }
});

test('games: Dead reckoning has four different answers per program', () => {
  for (const level of [1, 2, 3]) assert.equal(games.output.filter(q => q.level === level).length, 8);
  for (const q of games.output) { assert.equal(new Set([q.answer, ...q.wrong]).size, 4, q.src); assert.ok(q.why); }
});

test('games: Load order puzzles can be solved', () => {
  for (const o of games.order) { const r = Runner.run(o.lines.join('\n')); assert.equal(r.err, null, o.title); assert.equal(r.out, o.out, o.title); }
});

test('cookbook: editable recipes run in the page', () => {
  unique(cookbook.map(r => r.id), 'recipe');
  for (const r of cookbook.filter(r => r.live)) assert.equal(Runner.run(r.src).out, r.out, r.id);
});

test('libraries: guides are complete and link to real lessons', () => {
  unique(libraries.map(l => l.slug), 'library');
  for (const l of libraries) {
    for (const k of ['group', 'one', 'use', 'not', 'add', 'ver']) assert.ok(l[k], `${l.slug}: ${k}`);
    for (const s of l.learn) assert.ok(lessons.some(x => x.slug === s), `${l.slug}: lesson ${s}`);
    assert.ok(l.traps.length >= 2, l.slug);
    assert.equal(l.quiz.length, 3, l.slug);
    for (const q of l.quiz) assert.ok(q.o.length === 3 && q.o[q.a] && q.e, `${l.slug}: ${q.q}`);
    const code = l.blocks.filter(b => b.k === 'code');
    assert.ok(code.length >= 2, l.slug);
    for (const b of code) assert.ok(b.mode === 'check' || (b.mode === 'fail' ? b.err : b.out !== undefined), `${l.slug}: an example has no recorded output`);
  }
});

test('no file path of a private computer ends up in the content', () => { for (const f of ['lessons', 'practice', 'games', 'cookbook', 'reference', 'libraries']) assert.doesNotMatch(read(`data/${f}.json`), /\/home\/|\/Users\//, f); });

test('reference entries are complete', () => { for (const r of reference) assert.ok(r.c && r.n && r.d, r.n); });

test('every file the page or the service worker needs is in the repository', () => {
  const html = read('index.html'), css = read('styles.css'), sw = read('sw.js');
  const files = [...html.matchAll(/(?:src|href)="(?!https?:|#)([^"]+)"/g), ...css.matchAll(/url\((vendor[^)]+)\)/g), ...sw.match(/FILES = \[([\s\S]*?)\]/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
  assert.ok(files.length > 20);
  for (const f of files) assert.ok(existsSync(new URL(f, root)), f);
  assert.doesNotMatch(html, /<(?:script|link)[^>]+(?:src|href)="https?:/, 'the page must not load code or styles from another server');
});
