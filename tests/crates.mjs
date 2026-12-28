/* Compiles and runs every example of the Libraries section with the real crates.
   Usage: npm run check:crates                 compare with data/libraries.json
          npm run check:crates -- --update     store the outputs after editing an example
   The first run downloads and builds the crates. Set CRATES_TARGET to reuse a build folder. */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2), update = args.includes('--update'), chain = args.filter(a => a.startsWith('+'));
const file = fileURLToPath(new URL('../data/libraries.json', import.meta.url)), libs = JSON.parse(readFileSync(file, 'utf8'));
const dir = mkdtempSync(join(tmpdir(), 'crateyard-crates-')), target = process.env.CRATES_TARGET || join(tmpdir(), 'crateyard-crates-target');
cpSync(fileURLToPath(new URL('./crates', import.meta.url)), dir, { recursive: true });
mkdirSync(join(dir, 'examples'));
const exec = (cmd, a) => new Promise(done => execFile(cmd, a, { cwd: dir, timeout: 900000, maxBuffer: 1e8, env: { ...process.env, CARGO_TARGET_DIR: target } }, (e, out, err) => done({ code: e ? e.code ?? -1 : 0, out, err })));

const jobs = libs.flatMap(l => l.blocks.filter(b => b.k === 'code').map((b, i) => ({ b, name: `${l.slug}_${i + 1}` })));
const write = j => writeFileSync(join(dir, 'examples', j.name + '.rs'), j.b.src);
const problems = [];
const good = jobs.filter(j => j.b.mode !== 'fail'), bad = jobs.filter(j => j.b.mode === 'fail');
good.forEach(write);
const build = await exec('cargo', [...chain, 'build', '--locked', '--examples', '--keep-going', '-j', '6']);
const broken = new Set([...build.err.matchAll(/could not compile `crates-check` \(example "(\w+)"\)/g)].map(m => m[1]));
if (build.code) problems.push(build.err.split('\n\n').filter(p => /(^|\n)error/.test(p)).join('\n\n') || build.err.slice(-2000));

await Promise.all(good.filter(j => j.b.mode === 'ext' && !broken.has(j.name)).map(async j => {
  const r = await exec(join(target, 'debug', 'examples', j.name), []);
  if (r.code) problems.push(`${j.name}: exit code ${r.code}\n${r.err}`);
  else if (update) j.b.out = r.out;
  else if (r.out !== j.b.out) problems.push(`${j.name}: printed ${JSON.stringify(r.out)}, expected ${JSON.stringify(j.b.out)}`);
}));
for (const j of bad) {
  write(j);
  const r = await exec('cargo', [...chain, 'check', '--locked', '--example', j.name]);
  const text = r.err.slice(Math.max(0, r.err.search(/^error/m))).split(/\n(?:error: could not|error: aborting|For more|warning: build)/)[0].trimEnd()
    .replaceAll(/\S*\/registry\/src\/[^/]+\//g, '').replaceAll(`examples/${j.name}.rs`, 'src/main.rs'); // no paths of this computer on the site
  if (!r.code) problems.push(`${j.name}: compiles, but should not`);
  else if (update) j.b.err = text;
  else if (/^error.*/.exec(text)[0] !== /^error.*/.exec(j.b.err)[0]) problems.push(`${j.name}: another error: ${text.split('\n')[0]}`);
}
rmSync(dir, { recursive: true, force: true });
if (update) writeFileSync(file, '[\n' + libs.map(x => JSON.stringify(x)).join(',\n') + '\n]\n');
problems.forEach(p => console.log(p + '\n'));
console.log(`${jobs.length} examples, ${problems.length} problems`);
process.exit(problems.length ? 1 : 0);
