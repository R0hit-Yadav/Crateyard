/* Compiles the Rust on this site with a real compiler and compares the output.
   Usage: npm run check:rust            uses the default toolchain
          npm run check:rust -- +1.98.1 uses that toolchain */
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';

const chain = process.argv.slice(2).filter(a => a.startsWith('+'));
const data = f => JSON.parse(readFileSync(new URL(`../data/${f}.json`, import.meta.url), 'utf8'));
const dir = mkdtempSync(join(tmpdir(), 'crateyard-'));
const exec = (cmd, args) => new Promise(done => execFile(cmd, args, { cwd: dir, timeout: 60000 }, (e, out, err) => done({ code: e ? e.code ?? -1 : 0, out, err })));
const inMain = s => `fn main() {\n${s}\n}`;

const jobs = [];
for (const l of data('lessons')) l.blocks.forEach((b, i) => {
  if (b.k !== 'code' || !['run', 'fail', 'panic', 'check'].includes(b.mode)) return;
  jobs.push({ name: `lesson ${l.slug} #${i}`, src: b.src, fails: b.mode === 'fail', panics: b.mode === 'panic', out: b.mode === 'run' ? b.out : undefined });
});
for (const c of data('practice')) jobs.push({ name: `challenge ${c.id}`, src: `${c.solution}\n${inMain(c.tests.map(t => `{ ${t.setup || ''} println!("{:?}", ${t.call}); }`).join('\n'))}`, out: c.tests.map(t => t.want + '\n').join('') });
for (const r of data('cookbook')) jobs.push({ name: `recipe ${r.id}`, src: r.src, out: r.out });
const games = data('games');
games.output.forEach((q, i) => jobs.push({ name: `output ${i}`, src: inMain(q.src), trim: true, out: q.answer }));
games.inspector.forEach((q, i) => jobs.push({ name: `inspector ${i}`, src: inMain(q.src), fails: !q.ok, code: q.code }));
games.order.forEach(o => jobs.push({ name: `order ${o.title}`, src: o.lines.join('\n'), out: o.out }));

const problems = [];
async function check(job, n) {
  const file = join(dir, `p${n}.rs`), bin = join(dir, `p${n}`), run = job.out !== undefined || job.panics;
  writeFileSync(file, job.src);
  const c = await exec('rustc', [...chain, '--edition', '2024', '--crate-name', `p${n}`, '--cap-lints', 'allow', ...(/fn main\(/.test(job.src) ? [] : ['--crate-type', 'lib']), '-C', 'debuginfo=0', ...(run ? ['-o', bin] : ['--emit=metadata', '-o', bin + '.rmeta']), file]);
  if (job.fails) { if (!c.code) return 'compiles, but should not'; return job.code && !c.err.includes(job.code) ? `expected ${job.code}, got ${/E\d{4}/.exec(c.err)?.[0]}` : null; }
  if (c.code) return c.err.split('\n').slice(0, 6).join('\n    ');
  if (!run) return null;
  const r = await exec(bin, []);
  if (job.panics) return r.code === 101 ? null : 'should panic';
  const got = job.trim ? r.out.trimEnd() : r.out;
  return got === job.out ? null : `printed ${JSON.stringify(got)}, expected ${JSON.stringify(job.out)}`;
}
const queue = jobs.entries();
await Promise.all(Array.from({ length: Math.max(2, availableParallelism() - 3) }, async () => { for (const [n, job] of queue) { const p = await check(job, n); if (p) problems.push(`${job.name}: ${p}`); } }));
console.log((await exec('rustc', [...chain, '--version'])).out.trim());
rmSync(dir, { recursive: true, force: true });
problems.forEach(p => console.log('  ' + p));
console.log(`${jobs.length - problems.length} of ${jobs.length} programs behave as the site says`);
process.exit(problems.length ? 1 : 0);
