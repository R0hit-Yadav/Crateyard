/* A small interpreter for a teaching subset of Rust. It executes programs; it does not
   type-check or borrow-check them fully. Works in the browser and in Node. */
(function (root) {
'use strict';
class RustError extends Error { constructor(kind, msg, line) { super(msg); this.kind = kind; this.line = line; } }
const unsupported = (m, line) => { throw new RustError('unsupported', m, line); };
const compileErr = (m, line) => { throw new RustError('compile', m, line); };
const panic = (m) => { throw new RustError('panic', m, curLine); };
let curLine = 0;

/* ---------- lexer ---------- */
const OPS = ['<<=', '>>=', '...', '..=', '::', '->', '=>', '==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/=', '%=', '^=', '&=', '|=', '<<', '>>', '..'];
function lex(src) {
  const toks = []; let i = 0, line = 1;
  const push = (t, v, x) => toks.push({ t, v, line, ...x });
  const esc = () => {
    const c = src[i++];
    if (c === 'n') return '\n'; if (c === 't') return '\t'; if (c === 'r') return '\r'; if (c === '0') return '\0';
    if (c === 'x') { const h = src.substr(i, 2); i += 2; return String.fromCharCode(parseInt(h, 16)); }
    if (c === 'u') { const e = src.indexOf('}', i); const h = src.slice(i + 1, e).replace(/_/g, ''); i = e + 1; return String.fromCodePoint(parseInt(h, 16)); }
    if (c === '\n') { line++; while (/\s/.test(src[i])) { if (src[i] === '\n') line++; i++; } return ''; }
    return c;
  };
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') { line++; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { let d = 1; i += 2; while (d && i < src.length) { if (src.startsWith('/*', i)) { d++; i += 2; } else if (src.startsWith('*/', i)) { d--; i += 2; } else { if (src[i] === '\n') line++; i++; } } continue; }
    let m;
    if ((m = /^b?r(#*)"/.exec(src.slice(i, i + 12)))) {
      const end = '"' + m[1], s = i + m[0].length, e = src.indexOf(end, s);
      if (e < 0) compileErr('unterminated raw string', line);
      const v = src.slice(s, e); push(c === 'b' ? 'bstr' : 'str', v); line += v.split('\n').length - 1; i = e + end.length; continue;
    }
    if (c === '"' || (c === 'b' && src[i + 1] === '"')) {
      const b = c === 'b'; i += b ? 2 : 1; let s = ''; const l0 = line;
      while (src[i] !== '"') { if (i >= src.length) compileErr('unterminated double quote string', l0); if (src[i] === '\\') { i++; s += esc(); } else { if (src[i] === '\n') line++; s += src[i++]; } }
      i++; push(b ? 'bstr' : 'str', s); continue;
    }
    if (c === 'b' && src[i + 1] === "'") { i += 2; let s; if (src[i] === '\\') { i++; s = esc(); } else s = src[i++]; i++; push('int', s.charCodeAt(0), { suf: 'u8' }); continue; }
    if (c === "'") {
      if (src[i + 1] === '\\') { i += 2; const s = esc(); i++; push('char', s); continue; }
      const cp = String.fromCodePoint(src.codePointAt(i + 1));
      if (src[i + 1 + cp.length] === "'") { push('char', cp); i += 2 + cp.length; continue; }
      m = /^'[A-Za-z_]\w*/.exec(src.slice(i, i + 40)); if (m) { push('life', m[0]); i += m[0].length; continue; }
      compileErr('unterminated character literal', line);
    }
    if (/[0-9]/.test(c)) {
      m = /^(0x[0-9a-fA-F_]+|0b[01_]+|0o[0-7_]+)([iu](?:8|16|32|64|128|size))?/.exec(src.slice(i, i + 80));
      if (m) { push('int', norm(BigInt(m[1].replace(/_/g, ''))), { suf: m[2] }); i += m[0].length; continue; }
      m = /^[0-9][0-9_]*/.exec(src.slice(i, i + 80)); let s = m[0]; i += s.length; let fl = false;
      if (src[i] === '.' && src[i + 1] !== '.' && !/[A-Za-z_]/.test(src[i + 1] || '')) { fl = true; i++; m = /^[0-9_]*/.exec(src.slice(i, i + 60)); s += '.' + m[0]; i += m[0].length; }
      m = /^[eE][+-]?[0-9_]+/.exec(src.slice(i, i + 20)); if (m) { fl = true; s += m[0]; i += m[0].length; }
      m = /^_?([iu](?:8|16|32|64|128|size)|f32|f64)/.exec(src.slice(i, i + 8)); let suf; if (m) { suf = m[1]; i += m[0].length; if (suf[0] === 'f') fl = true; }
      s = s.replace(/_/g, ''); push(fl ? 'float' : 'int', fl ? parseFloat(s) : norm(BigInt(s)), { suf }); continue;
    }
    if (/[A-Za-z_]/.test(c)) { m = /^(r#)?[A-Za-z_]\w*/.exec(src.slice(i, i + 80)); push('id', m[0].replace('r#', '')); i += m[0].length; continue; }
    const op = OPS.find(o => src.startsWith(o, i));
    if (op) { push('op', op); i += op.length; continue; }
    if ('+-*/%^!&|=<>@.,;:#$?()[]{}'.includes(c)) { push('op', c); i++; continue; }
    compileErr(`unknown start of token: ${c}`, line);
  }
  push('eof', '<eof>'); return toks;
}

/* ---------- parser ---------- */
const KW = new Set('as break const continue crate else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while async await dyn'.split(' '));
const BP = { '||': 3, '&&': 4, '==': 5, '!=': 5, '<': 5, '>': 5, '<=': 5, '>=': 5, '|': 6, '^': 7, '&': 8, '<<': 9, '>>': 9, '+': 10, '-': 10, '*': 11, '/': 11, '%': 11 };
const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '%=', '^=', '&=', '|=', '<<=', '>>=']);
class Parser {
  constructor(src) { this.k = lex(src); this.p = 0; }
  get t() { return this.k[this.p]; }
  is(v) { const t = this.t; return t.v === v && (t.t === 'op' || t.t === 'id'); }
  peek(n, v) { const t = this.k[this.p + n]; return t && t.v === v && (t.t === 'op' || t.t === 'id'); }
  eat(v) { if (this.is(v)) { this.p++; return true; } return false; }
  split(first) { const t = this.t; if (t.t === 'op' && t.v.length > first.length && t.v.startsWith(first)) { this.k.splice(this.p, 1, { ...t, v: first }, { ...t, v: t.v.slice(first.length) }); } }
  need(v) { this.split(v); if (!this.eat(v)) compileErr(`expected \`${v}\`, found \`${this.t.v}\``, this.t.line); }
  ident() { const t = this.t; if (t.t !== 'id' || (KW.has(t.v) && !['self', 'Self', 'crate', 'super'].includes(t.v))) compileErr(`expected identifier, found \`${t.v}\``, t.line); this.p++; return t.v; }
  attrs() { const d = []; while (this.is('#')) { this.p++; this.eat('!'); let s = ''; let depth = 0; do { const v = this.t.v; if (v === '[') depth++; if (v === ']') depth--; s += v + ' '; this.p++; } while (depth); d.push(s); } return d; }
  program() { const items = []; while (this.t.t !== 'eof') items.push(this.item()); return items.filter(Boolean); }
  itemStart() { return ['fn', 'struct', 'enum', 'impl', 'trait', 'use', 'mod', 'static', 'type', 'pub', 'macro_rules', 'extern'].some(x => this.is(x)) || (this.is('const') && !this.peek(1, '{')) || this.is('#') || (this.is('async') && this.peek(1, 'fn')) || (this.is('unsafe') && (this.peek(1, 'fn') || this.peek(1, 'impl') || this.peek(1, 'extern'))) || (this.is('union') && this.k[this.p + 1].t === 'id'); }
  item() {
    const at = this.attrs(), line = this.t.line;
    if (this.eat('pub') && this.is('(')) { while (!this.eat(')')) this.p++; }
    if (this.is('async')) unsupported('async code needs a runtime', line);
    if (this.is('unsafe') || this.is('extern') || this.is('union')) unsupported('unsafe code', line);
    if (this.is('macro_rules')) unsupported('macro_rules!', line);
    if (this.is('const') && this.peek(1, 'fn')) this.p++;
    if (at.some(a => /cfg \( test/.test(a))) { this.skipItem(); return null; }
    if (this.is('fn')) return this.fn();
    if (this.eat('struct')) {
      const name = this.ident(); this.generics();
      const s = { k: 'struct', name, derive: at.join(' '), line, fields: null, tuple: null };
      this.where();
      if (this.eat('{')) { s.fields = []; while (!this.eat('}')) { this.attrs(); this.vis(); const n = this.ident(); this.need(':'); s.fields.push([n, this.type()]); if (!this.eat(',')) { this.need('}'); break; } } }
      else if (this.eat('(')) { s.tuple = []; while (!this.eat(')')) { this.attrs(); this.vis(); s.tuple.push(this.type()); if (!this.eat(',')) { this.need(')'); break; } } this.where(); this.need(';'); }
      else this.need(';');
      return s;
    }
    if (this.eat('enum')) {
      const name = this.ident(); this.generics(); this.where(); this.need('{'); const vs = []; let d = 0;
      while (!this.eat('}')) {
        const va = this.attrs(); const v = { n: this.ident(), d: d, def: va.join('').includes('default') };
        if (this.eat('(')) { v.tuple = []; while (!this.eat(')')) { v.tuple.push(this.type()); if (!this.eat(',')) { this.need(')'); break; } } }
        else if (this.eat('{')) { v.fields = []; while (!this.eat('}')) { const n = this.ident(); this.need(':'); v.fields.push([n, this.type()]); if (!this.eat(',')) { this.need('}'); break; } } }
        if (this.eat('=')) { const neg = this.eat('-'); v.d = Number(this.t.v) * (neg ? -1 : 1); this.p++; }
        d = v.d + 1; vs.push(v); if (!this.eat(',')) { this.need('}'); break; }
      }
      return { k: 'enum', name, vs, derive: at.join(' '), line };
    }
    if (this.eat('impl')) {
      const g = this.generics(); let ty = this.type(), tr = null;
      if (this.eat('for')) { tr = ty; ty = this.type(); }
      this.where(); return { k: 'impl', ty, tr, g, items: this.assoc(), line };
    }
    if (this.eat('trait')) { const name = this.ident(); this.generics(); if (this.eat(':')) this.bounds(); this.where(); return { k: 'trait', name, items: this.assoc(), line }; }
    if (this.eat('use')) { const paths = []; this.useTree([], paths); this.need(';'); return { k: 'use', paths }; }
    if (this.eat('mod')) { const name = this.ident(); if (this.eat(';')) unsupported('separate module files', line); this.need('{'); const items = []; while (!this.eat('}')) { const x = this.item(); if (x) items.push(x); } return { k: 'mod', name, items }; }
    if (this.eat('type')) { const name = this.ident(); this.generics(); this.need('='); const ty = this.type(); this.need(';'); return { k: 'alias', name, ty }; }
    if (this.is('const') || this.is('static')) { const st = this.t.v === 'static'; this.p++; if (this.is('mut')) unsupported('static mut', line); const name = this.ident(); this.need(':'); const ty = this.type(); this.need('='); const e = this.expr(); this.need(';'); return { k: 'const', name, ty, e, st }; }
    compileErr(`expected item, found \`${this.t.v}\``, line);
  }
  skipItem() { let d = 0; for (;;) { const v = this.t; this.p++; if (v.t === 'eof') return; if (v.t !== 'op') continue; if (v.v === '{') d++; if (v.v === '}' && --d === 0) return; if (v.v === ';' && !d) return; } }
  vis() { if (this.eat('pub') && this.is('(')) while (!this.eat(')')) this.p++; }
  useTree(pre, out) {
    if (this.eat('{')) { while (!this.eat('}')) { this.useTree(pre, out); if (!this.eat(',')) { this.need('}'); break; } } return; }
    if (this.eat('*')) { out.push([...pre, '*']); return; }
    this.eat('::'); const n = this.ident(); const p = [...pre, n];
    if (this.eat('::')) return this.useTree(p, out);
    const as = this.eat('as') ? this.ident() : n; out.push(Object.assign(p, { as }));
  }
  assoc() { this.need('{'); const items = []; while (!this.eat('}')) { this.attrs(); this.vis(); if (this.is('const') && !this.peek(1, 'fn')) { this.p++; const name = this.ident(); this.need(':'); const ty = this.type(); let e = null; if (this.eat('=')) e = this.expr(); this.need(';'); items.push({ k: 'const', name, ty, e }); } else if (this.eat('type')) { const name = this.ident(); if (this.is('<')) this.generics(); if (this.eat(':')) this.bounds(); let ty = null; if (this.eat('=')) ty = this.type(); this.need(';'); items.push({ k: 'alias', name, ty }); } else { if (this.is('async')) unsupported('async code needs a runtime', this.t.line); if (this.is('unsafe')) unsupported('unsafe code', this.t.line); this.eat('const'); items.push(this.fn()); } } return items; }
  generics() { const g = []; if (this.eat('<')) { while (!this.is('>')) { this.split('>'); if (this.is('>')) break; if (this.t.t === 'life') { g.push(this.t.v); this.p++; if (this.eat(':')) while (this.t.t === 'life') { this.p++; this.eat('+'); } } else if (this.eat('const')) { g.push(this.ident()); this.need(':'); this.type(); } else { g.push(this.ident()); if (this.eat(':')) this.bounds(); if (this.eat('=')) this.type(); } if (!this.eat(',')) break; } this.need('>'); } return g; }
  bounds() { do { if (this.is('{') || this.is(',') || this.is('>') || this.is('=') || this.is(';')) break; if (this.t.t === 'life') this.p++; else { this.eat('?'); if (this.eat('for')) this.generics(); if (this.eat('(')) { this.type(); this.need(')'); } else this.type(); } } while (this.eat('+')); }
  where() { if (this.eat('where')) while (!this.is('{') && !this.is(';')) { if (this.eat('for')) this.generics(); if (this.t.t === 'life') this.p++; else this.type(); this.need(':'); this.bounds(); if (!this.eat(',')) break; } }
  fn() {
    this.need('fn'); const line = this.t.line, name = this.ident(), g = this.generics(); this.need('('); const params = []; let self = null;
    while (!this.eat(')')) {
      this.attrs();
      const s = this.p; let r = false, m = false; this.split('&');
      if (this.eat('&')) { r = true; if (this.t.t === 'life') this.p++; } if (this.eat('mut')) m = true;
      if (this.is('self') && !this.peek(1, '::')) { this.p++; if (this.eat(':')) { const st = this.type(); if (st.n === '&') { r = true; m = st.m; } } self = { r, m }; }
      else { this.p = s; const pat = this.pat(true); this.need(':'); params.push([pat, this.type()]); }
      if (!this.eat(',')) { this.need(')'); break; }
    }
    let ret = null; if (this.eat('->')) ret = this.type(); this.where();
    if (this.eat(';')) return { k: 'fn', name, params, self, ret, body: null, line, g };
    return { k: 'fn', name, params, self, ret, body: this.block(), line, g };
  }
  type() {
    this.split('&'); const t = this.t;
    if (this.eat('&')) { if (this.t.t === 'life') this.p++; const m = this.eat('mut'); return { n: '&', m, a: [this.type()] }; }
    if (this.eat('(')) { const a = []; while (!this.eat(')')) { a.push(this.type()); if (!this.eat(',')) { this.need(')'); if (a.length === 1) return a[0]; break; } } return { n: '(', a }; }
    if (this.eat('[')) { const e = this.type(); let len = null; if (this.eat(';')) len = this.expr(); this.need(']'); return { n: '[', a: [e], len }; }
    if (this.eat('!')) return { n: '!', a: [] }; if (this.eat('_')) return { n: '_', a: [] };
    if (this.is('*')) unsupported('raw pointers', t.line);
    if (this.is('impl') || this.is('dyn')) { this.p++; this.bounds(); return { n: 'impl', a: [] }; }
    if (this.is('fn')) { this.p++; this.need('('); while (!this.eat(')')) { this.type(); this.eat(','); } if (this.eat('->')) this.type(); return { n: 'impl', a: [] }; }
    if (this.eat('<')) { const x = this.type(); if (this.eat('as')) this.type(); this.need('>'); this.need('::'); this.ident(); return { n: '_', a: [], of: x }; }
    this.eat('::'); let n = this.ident(), a = [], path = [n];
    for (;;) {
      this.split('<');
      if (this.is('<') || (this.is('::') && this.peek(1, '<'))) { this.eat('::'); a = this.targs(); }
      else if (this.is('(') && /^Fn(Mut|Once)?$/.test(n)) { this.p++; while (!this.eat(')')) { this.type(); this.eat(','); } if (this.eat('->')) this.type(); return { n: 'impl', a: [] }; }
      if (this.is('::') && this.k[this.p + 1].t === 'id') { this.p++; n = this.ident(); path.push(n); } else break;
    }
    return { n, a, path, line: t.line };
  }
  targs() { this.need('<'); const a = []; for (;;) { this.split('>'); if (this.is('>')) break; if (this.t.t === 'life') this.p++; else if (this.t.t === 'int') { a.push({ n: '#', v: this.t.v, a: [] }); this.p++; } else if (this.t.t === 'id' && this.peek(1, '=')) { this.p += 2; a.push(this.type()); } else a.push(this.type()); if (!this.eat(',')) break; } this.need('>'); return a; }
  pat(noAlt) {
    this.eat('|'); const first = this.pat1(); if (noAlt || !this.is('|')) return first;
    const alts = [first]; while (this.eat('|')) alts.push(this.pat1()); return { k: 'or', alts };
  }
  patLit() { const neg = this.eat('-'); const t = this.t; this.p++; if (t.t === 'int') return new Int(neg ? -t.v : t.v, t.suf || null); if (t.t === 'float') return new Flt(neg ? -t.v : t.v, 'f64'); if (t.t === 'str') return t.v; if (t.t === 'char') return new Ch(t.v); if (t.v === 'true') return true; if (t.v === 'false') return false; compileErr(`expected pattern, found \`${t.v}\``, t.line); }
  pat1() {
    const t = this.t; this.split('&');
    if (this.eat('&')) { this.eat('mut'); return { k: 'ref', p: this.pat1() }; }
    if (this.eat('_')) return { k: 'wild' };
    if (this.eat('..')) return { k: 'rest' };
    if (this.is('..=')) { this.p++; return { k: 'range', lo: null, hi: this.patLit(), inc: true }; }
    if (this.eat('(')) { const a = []; let c = false; while (!this.eat(')')) { a.push(this.pat()); if (this.eat(',')) c = true; else { this.need(')'); break; } } return a.length === 1 && !c && a[0].k !== 'rest' ? a[0] : { k: 'tup', a }; }
    if (this.eat('[')) { const a = []; while (!this.eat(']')) { a.push(this.pat()); if (!this.eat(',')) { this.need(']'); break; } } return { k: 'slice', a }; }
    if (['int', 'float', 'str', 'char'].includes(t.t) || t.v === '-' || ((t.v === 'true' || t.v === 'false') && t.t === 'id')) {
      const lo = this.patLit();
      if (this.eat('..=')) return { k: 'range', lo, hi: this.patLit(), inc: true };
      if (this.is('..')) { this.p++; const e = this.t; const hi = ['int', 'float', 'char'].includes(e.t) || e.v === '-' ? this.patLit() : null; return { k: 'range', lo, hi, inc: false }; }
      return { k: 'lit', v: lo };
    }
    if (this.is('ref') || this.is('mut') || (t.t === 'id' && !this.peek(1, '::') && !this.peek(1, '(') && !this.peek(1, '{') && !this.peek(1, '!') && !/^[A-Z]/.test(t.v))) {
      const r = this.eat('ref'), m = this.eat('mut'), n = this.ident(); let sub = null; if (this.eat('@')) sub = this.pat1(); return { k: 'bind', n, m, r, sub, line: t.line };
    }
    const path = [this.ident()]; while (this.eat('::')) { if (this.is('<')) this.targs(); else path.push(this.ident()); }
    if (this.eat('(')) { const a = []; while (!this.eat(')')) { a.push(this.pat()); if (!this.eat(',')) { this.need(')'); break; } } return { k: 'ctor', path, a, line: t.line }; }
    if (this.is('{')) { this.p++; const f = []; while (!this.eat('}')) { if (this.eat('..')) { this.need('}'); break; } const r = this.eat('ref'), m = this.eat('mut'), nt = this.t.t === 'int'; const n = nt ? String(this.t.v) : this.ident(); if (nt) this.p++; f.push([n, this.eat(':') ? this.pat() : { k: 'bind', n, m, r }]); if (!this.eat(',')) { this.need('}'); break; } } return { k: 'sct', path, f, line: t.line }; }
    if (path.length === 1 && this.eat('@')) return { k: 'bind', n: path[0], sub: this.pat1() };
    if (this.eat('..=')) { return { k: 'range', lo: null, loP: path, hi: this.patLit(), inc: true }; }
    return { k: 'path', path, line: t.line };
  }
  block() {
    const line = this.t.line; this.need('{'); const s = [], items = []; let last = null;
    while (!this.is('}')) {
      if (this.t.t === 'eof') compileErr('this file contains an unclosed delimiter', line);
      if (this.eat(';')) continue;
      if (this.itemStart()) { if (this.is('#')) { const p = this.p; this.attrs(); if (!this.itemStart()) continue; this.p = p; } const it = this.item(); if (it) items.push(it); continue; }
      if (this.eat('let')) {
        const l = this.k[this.p - 1].line, pat = this.pat(); let ty = null, e = null, els = null; if (this.eat(':')) ty = this.type();
        if (this.eat('=')) { e = this.expr(); if (this.eat('else')) els = this.block(); }
        if (!this.is(';')) compileErr(`expected \`;\`, found \`${this.t.v}\``, this.k[this.p - 1].line); this.p++;
        s.push({ k: 'let', pat, ty, e, els, line: l }); continue;
      }
      const e = this.expr(false, true);
      if (this.eat(';')) { s.push({ k: 'semi', e, line: e.line }); }
      else if (this.is('}')) last = e;
      else if (['if', 'iflet', 'match', 'while', 'loop', 'for', 'block'].includes(e.k)) s.push({ k: 'semi', e, line: e.line });
      else compileErr(`expected \`;\`, found \`${this.t.v}\``, this.k[this.p - 1].line);
    }
    this.p++; return { k: 'block', s, last, items, line };
  }
  expr(ns, stmt) { const o = this.ns; this.ns = ns === undefined ? o : ns; const e = this.assign(stmt); this.ns = o; return e; }
  assign(stmt) {
    const line = this.t.line;
    if (this.is('return') || this.is('break') || this.is('continue')) return this.jump();
    if (stmt && ['if', 'match', 'while', 'loop', 'for', '{'].some(x => this.is(x)) || (stmt && this.t.t === 'life')) {
      const e = this.primary(); if (this.is('.') || this.is('?')) return this.finish(this.postfix(e), 0, line); return e;
    }
    const l = this.range(); const o = this.t;
    if (o.t === 'op' && ASSIGN.has(o.v)) { this.p++; const r = this.assign(); return o.v === '=' ? { k: 'set', l, r, line } : { k: 'opset', op: o.v.slice(0, -1), l, r, line }; }
    return l;
  }
  finish(l, bp, line) { return this.binRest(l, bp, line); }
  jump() { const t = this.t; this.p++; const end = () => this.is(';') || this.is('}') || this.is(',') || this.is(')') || this.is(']') || this.is('=>'); let lab = null; if (t.v !== 'return' && this.t.t === 'life') { lab = this.t.v; this.p++; } const e = t.v === 'continue' || end() ? null : this.assign(); return { k: t.v, e, lab, line: t.line }; }
  range() {
    const line = this.t.line;
    if (this.is('..') || this.is('..=')) { const inc = this.t.v === '..='; this.p++; const hi = this.rangeEnd() ? null : this.bin(0); return { k: 'range', lo: null, hi, inc, line }; }
    const l = this.bin(0);
    if (this.is('..') || this.is('..=')) { const inc = this.t.v === '..='; this.p++; const hi = this.rangeEnd() ? null : this.bin(0); return { k: 'range', lo: l, hi, inc, line }; }
    return l;
  }
  rangeEnd() { return [')', ']', '}', ',', ';', '=>'].some(x => this.is(x)) || (this.ns && this.is('{')); }
  bin(min) { const line = this.t.line; return this.binRest(this.unary(), min, line); }
  binRest(l, min, line) {
    for (;;) {
      if (this.is('as')) { if (12 < min) return l; this.p++; const ty = this.type(); l = { k: 'as', e: l, ty, line }; continue; }
      const o = this.t; const bp = o.t === 'op' ? BP[o.v] : 0; if (!bp || bp <= min) return l;
      this.p++; const r = this.bin(bp);
      if (bp === 5 && BP[this.t.v] === 5 && this.t.t === 'op') compileErr('comparison operators cannot be chained', this.t.line);
      l = { k: 'bin', op: o.v, l, r, line: o.line };
    }
  }
  unary() {
    const t = this.t, line = t.line;
    if (t.t === 'op') {
      if (t.v === '&&') this.split('&');
      if (this.eat('&')) { if (this.is('raw') && (this.peek(1, 'const') || this.peek(1, 'mut'))) unsupported('raw pointers', line); const m = this.eat('mut'); return { k: 'ref', m, e: this.unary(), line }; }
      if (this.eat('*')) return { k: 'deref', e: this.unary(), line };
      if (this.eat('!')) return { k: 'not', e: this.unary(), line };
      if (this.eat('-')) { const e = this.unary(); return { k: 'neg', e, line }; }
      if (t.v === '|' || t.v === '||') return this.closure(false);
    }
    if (this.is('move')) { this.p++; return this.closure(true); }
    if (this.is('let')) { this.p++; const pat = this.pat(); this.need('='); const o = this.ns; this.ns = true; const e = this.bin(4); this.ns = o; return { k: 'letc', pat, e, line }; }
    return this.postfix(this.primary());
  }
  closure(mv) {
    const line = this.t.line, params = [];
    if (!this.eat('||')) { this.need('|'); while (!this.eat('|')) { const p = this.pat(true); let ty = null; if (this.eat(':')) ty = this.type(); params.push([p, ty]); if (!this.eat(',')) { this.need('|'); break; } } }
    let ret = null; if (this.eat('->')) ret = this.type(); const o = this.ns; if (this.is('{')) this.ns = false; const body = this.is('{') ? this.block() : this.assign(); this.ns = o; return { k: 'closure', params, ret, body, mv, line };
  }
  args(end) { const a = [], o = this.ns; this.ns = false; while (!this.is(end)) { a.push(this.assign()); if (!this.eat(',')) break; } this.need(end); this.ns = o; return a; }
  postfix(e) {
    for (;;) {
      const line = this.t.line;
      if (this.eat('?')) e = { k: 'try', e, line };
      else if (this.is('.')) {
        this.p++; const t = this.t;
        if (this.is('await')) unsupported('async code needs a runtime', line);
        if (t.t === 'int') { this.p++; e = { k: 'field', e, n: String(t.v), line }; }
        else if (t.t === 'float') { const [a, b] = String(t.v).split('.'); this.p++; e = { k: 'field', e: { k: 'field', e, n: a, line }, n: b || '0', line }; }
        else { const n = this.ident(); let tf = null; if (this.is('::')) { this.p++; tf = this.targs(); } if (this.eat('(')) e = { k: 'method', e, n, tf, a: this.args(')'), line }; else e = { k: 'field', e, n, line }; }
      } else if (this.is('(')) { this.p++; e = { k: 'call', f: e, a: this.args(')'), line }; }
      else if (this.is('[')) { this.p++; const o = this.ns; this.ns = false; const i = this.assign(); this.ns = o; this.need(']'); e = { k: 'index', e, i, line }; }
      else return e;
    }
  }
  cond() { return this.expr(true); }
  primary() {
    const t = this.t, line = t.line;
    if (t.t === 'int') { this.p++; return { k: 'lit', v: t.suf && t.suf[0] === 'f' ? new Flt(Number(t.v), t.suf) : new Int(t.v, t.suf || null), line }; }
    if (t.t === 'float') { this.p++; return { k: 'lit', v: new Flt(t.v, t.suf || null), line }; }
    if (t.t === 'str') { this.p++; return { k: 'lit', v: t.v, line }; }
    if (t.t === 'bstr') { this.p++; return { k: 'bstr', v: t.v, line }; }
    if (t.t === 'char') { this.p++; return { k: 'lit', v: new Ch(t.v), line }; }
    if (t.t === 'life') { this.p++; this.need(':'); const e = this.primary(); e.lab = t.v; return e; }
    if (this.eat('true')) return { k: 'lit', v: true, line }; if (this.eat('false')) return { k: 'lit', v: false, line };
    if (this.is('return') || this.is('break') || this.is('continue')) return this.jump();
    if (this.is('move') || this.is('|') || this.is('||')) { const mv = this.eat('move'); return this.closure(mv); }
    if (this.eat('(')) { const a = [], o = this.ns; this.ns = false; let c = false; while (!this.eat(')')) { a.push(this.assign()); if (this.eat(',')) c = true; else { this.need(')'); break; } } this.ns = o; return a.length === 1 && !c ? { k: 'paren', e: a[0], line } : { k: 'tup', a, line }; }
    if (this.eat('[')) return this.arrLit(']', false, line);
    if (this.is('{')) { const o = this.ns; this.ns = false; const b = this.block(); this.ns = o; return b; }
    if (this.is('unsafe')) unsupported('unsafe code', line); if (this.is('async')) unsupported('async code needs a runtime', line);
    if (this.is('const') && this.peek(1, '{')) { this.p++; return this.block(); }
    const blk = () => { const o = this.ns; this.ns = false; const b = this.block(); this.ns = o; return b; };
    if (this.eat('if')) { const c = this.cond(), a = blk(); let b = null; if (this.eat('else')) b = this.is('if') ? this.primary() : blk(); return { k: 'if', c, a, b, line }; }
    if (this.eat('while')) { const c = this.cond(); return { k: 'while', c, b: blk(), line }; }
    if (this.eat('loop')) return { k: 'loop', b: blk(), line };
    if (this.eat('for')) { const p = this.pat(); this.need('in'); const e = this.cond(); return { k: 'for', p, e, b: blk(), line }; }
    if (this.eat('match')) {
      const e = this.cond(); this.need('{'); const o = this.ns; this.ns = false; const arms = [];
      while (!this.eat('}')) { this.attrs(); const p = this.pat(); let g = null; if (this.eat('if')) g = this.assign(); this.need('=>'); const isB = this.is('{'); let b = this.assign(isB); arms.push({ p, g, b }); if (!this.eat(',') && !(isB) && !this.is('}')) compileErr(`expected \`,\` or \`}\`, found \`${this.t.v}\``, this.t.line); }
      this.ns = o; return { k: 'match', e, arms, line };
    }
    if (this.eat('<')) { const ty = this.type(); if (this.eat('as')) this.type(); this.need('>'); this.need('::'); const n = this.ident(); return { k: 'path', p: [ty.n, n], ty, line }; }
    if (t.t === 'id') {
      const p = [this.ident()]; let tf = null, ptf = null;
      if (this.is('!') && !this.peek(1, '=')) { this.p++; return this.macro(p[0], line); }
      while (this.is('::')) { this.p++; if (this.is('<')) { ptf = tf; tf = this.targs(); if (p.length === 1) ptf = tf; } else p.push(this.ident()); }
      if (this.is('!') && !this.peek(1, '=')) { this.p++; return this.macro(p[p.length - 1], line); }
      if (this.is('{') && !this.ns && /^[A-Z]/.test(p[p.length - 1])) {
        this.p++; const f = []; let base = null;
        while (!this.eat('}')) { if (this.eat('..')) { base = this.assign(); this.need('}'); break; } const nt = this.t, n = nt.t === 'int' ? (this.p++, String(nt.v)) : this.ident(); f.push([n, this.eat(':') ? this.assign() : { k: 'path', p: [n], line: nt.line }]); if (!this.eat(',')) { this.need('}'); break; } }
        return { k: 'struct', p, f, base, line };
      }
      return { k: 'path', p, tf, ptf, line };
    }
    compileErr(`expected expression, found \`${t.v}\``, line);
  }
  arrLit(end, vec, line) { const o = this.ns; this.ns = false; const a = []; if (!this.is(end)) { a.push(this.assign()); if (this.eat(';')) { const n = this.assign(); this.need(end); this.ns = o; return { k: 'rep', e: a[0], n, vec, line }; } while (this.eat(',') && !this.is(end)) a.push(this.assign()); } this.need(end); this.ns = o; return { k: 'arr', a, vec, line }; }
  macro(n, line) {
    const open = this.t.v, end = { '(': ')', '[': ']', '{': '}' }[open]; if (!end) compileErr('expected one of `(`, `[`, or `{`', line); this.p++;
    if (n === 'vec') return this.arrLit(end, true, line);
    if (n === 'matches') { const o = this.ns; this.ns = false; const e = this.assign(); this.need(','); const p = this.pat(); let g = null; if (this.eat('if')) g = this.assign(); this.eat(','); this.need(end); this.ns = o; return { k: 'matches', e, p, g, line }; }
    if (!['println', 'print', 'eprintln', 'eprint', 'format', 'panic', 'write', 'writeln', 'assert', 'assert_eq', 'assert_ne', 'debug_assert', 'debug_assert_eq', 'todo', 'unimplemented', 'unreachable', 'dbg'].includes(n)) unsupported(`the ${n}! macro`, line);
    const o = this.ns; this.ns = false; const a = [], named = {};
    while (!this.is(end)) { if (this.t.t === 'id' && this.peek(1, '=')) { const nm = this.ident(); this.p++; named[nm] = this.assign(); } else a.push(this.assign()); if (!this.eat(',')) break; }
    this.need(end); this.ns = o; return { k: 'macro', n, a, named, line };
  }
}

/* ---------- values ---------- */
class Int { constructor(v, t) { this.v = v; this.t = t; } }
class Flt { constructor(v, t) { this.v = v; this.t = t; } }
class Ch { constructor(c) { this.c = c; } }
class Str { constructor(s) { this.s = s; } }
class Tup { constructor(a) { this.a = a; } }
class Vec { constructor(a, kind) { this.a = a; this.kind = kind || 'Vec'; } }
class Slice { constructor(src, lo, hi) { this.src = src; this.lo = lo; this.hi = hi; } }
class Obj { constructor(name, f, decl) { this.name = name; this.f = f; this.d = decl; } }
class En { constructor(name, v, a, f, decl) { this.name = name; this.v = v; this.a = a; this.f = f; this.d = decl; } }
class Ref { constructor(p, m) { this.p = p; this.m = m; } }
class Bx { constructor(v) { this.v = v; } }
class Rc { constructor(b) { this.b = b; } }
class Cell { constructor(v, k) { this.v = v; this.k = k; } }
class HMap { constructor(sorted, set) { this.m = new Map(); this.sorted = sorted; this.set = set; } }
class Heap { constructor() { this.a = []; } }
class Rng { constructor(lo, hi, inc) { this.lo = lo; this.hi = hi; this.inc = inc; } }
class Fun { constructor(fn, name) { this.call = fn; this.name = name; } }
class Fmt { constructor(sp) { this.s = ''; this.sp = sp; } }
const END = Symbol('end');
class It { constructor(next) { this.next = next; } }
const UNIT = new Tup([]);
const NONE = () => new En('Option', 'None', []), SOME = x => new En('Option', 'Some', [x]), OK = x => new En('Result', 'Ok', [x]), ERR = x => new En('Result', 'Err', [x]);
const ORD = n => new En('Ordering', n < 0 ? 'Less' : n > 0 ? 'Greater' : 'Equal', []);
const US = n => new Int(n, 'usize');
const SAFE = Number.MAX_SAFE_INTEGER;
function norm(b) { return b <= 9007199254740991n && b >= -9007199254740991n ? Number(b) : b; }
const BITS = { i8: 8, u8: 8, i16: 16, u16: 16, i32: 32, u32: 32, i64: 64, u64: 64, i128: 128, u128: 128, isize: 64, usize: 64 };
const RANGE = {}; for (const t in BITS) { const b = BigInt(BITS[t]); RANGE[t] = t[0] === 'u' ? [0, norm((1n << b) - 1n)] : [norm(-(1n << (b - 1n))), norm((1n << (b - 1n)) - 1n)]; }
const inRange = (v, t) => !t || (v >= RANGE[t][0] && v <= RANGE[t][1]);
const wrap = (v, t) => { if (!t || inRange(v, t)) return v; const b = BigInt(v); return norm(t[0] === 'u' ? BigInt.asUintN(BITS[t], b) : BigInt.asIntN(BITS[t], b)); };
function arith(op, a, b) {
  if (op === '/' || op === '%') { if (b == 0) return null; if (typeof a === 'number' && typeof b === 'number') return op === '/' ? Math.trunc(a / b) + 0 : (a % b) + 0; a = BigInt(a); b = BigInt(b); return norm(op === '/' ? a / b : a % b); }
  if (typeof a === 'number' && typeof b === 'number') { const r = op === '+' ? a + b : op === '-' ? a - b : a * b; if (r <= SAFE && r >= -SAFE) return r + 0; }
  a = BigInt(a); b = BigInt(b); return norm(op === '+' ? a + b : op === '-' ? a - b : a * b);
}
function bits(op, a, b, t) {
  t = t || 'i32'; if (op === '<<' || op === '>>') { if (b < 0 || b >= BITS[t]) panic(`attempt to shift ${op === '<<' ? 'left' : 'right'} with overflow`); const r = op === '<<' ? BigInt(a) << BigInt(b) : BigInt(a) >> BigInt(b); return wrap(norm(r), t); }
  const x = BigInt(a), y = BigInt(b); return norm(op === '&' ? x & y : op === '|' ? x | y : x ^ y);
}
const strip = v => { while (v instanceof Ref || v instanceof Bx || v instanceof Rc) v = v instanceof Ref ? v.p.get() : v instanceof Bx ? v.v : v.b.v; return v; };
const isStr = v => typeof v === 'string' || v instanceof Str;
const sv = v => { v = strip(v); return typeof v === 'string' ? v : v instanceof Str ? v.s : unsupported('this string operation', curLine); };
const enc = new TextEncoder(), dec = new TextDecoder();
const blen = s => { let n = 0; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); n += c < 128 ? 1 : c < 2048 ? 2 : c >= 0xd800 && c < 0xdc00 ? (i++, 4) : 3; } return n; };
const bslice = (s, a, b) => { if (blen(s) === s.length) { if (a > b || b > s.length) panic(`byte index ${b} is out of bounds of \`${s}\``); return s.slice(a, b); } const by = enc.encode(s); const bad = i => i < by.length && (by[i] & 0xc0) === 0x80; if (a > b || b > by.length) panic(`byte index ${b} is out of bounds of \`${s}\``); if (bad(a) || bad(b)) panic(`byte index ${bad(a) ? a : b} is not a char boundary`); return dec.decode(by.slice(a, b)); };
const arr = v => { v = strip(v); if (v instanceof Vec) return v.a; if (v instanceof Slice) return v.src.a.slice(v.lo, v.hi); unsupported('this slice operation', curLine); };
const num = v => { v = strip(v); return v instanceof Int ? Number(v.v) : v instanceof Flt ? v.v : unsupported('expected a number', curLine); };

function makeInterp(src, opts) {
  opts = opts || {}; const maxSteps = opts.maxSteps || 6e6;
  const items = new Parser(src).program();
  const G = new Map(), types = new Map(), impls = new Map(), traits = new Map(), aliases = new Map(); let out = '', steps = 0, depth = 0;
  const tick = l => { if (l) curLine = l; if (++steps > maxSteps) throw new RustError('timeout', 'stopped after a few million steps: is there an infinite loop?', curLine); };
  class Scope { constructor(up, self) { this.up = up; this.v = new Map(); this.self = self === undefined && up ? up.self : self; } find(n) { let s = this; while (s) { const c = s.v.get(n); if (c) return c; s = s.up; } return null; } def(n, v, m) { this.v.set(n, { v, m: !!m, moved: false }); } }
  const top = new Scope(null, null);

  const copyable = v => {
    if (v === undefined || typeof v !== 'object') return true;
    if (v instanceof Int || v instanceof Flt || v instanceof Ch || v instanceof Ref || v instanceof Slice || v instanceof Fun) return true;
    if (v instanceof Tup) return v.a.every(copyable); if (v instanceof Vec) return v.kind === 'arr' && v.a.every(copyable);
    if (v instanceof Obj) return !!(v.d && v.d.copy); if (v instanceof En) return v.d ? !!v.d.copy : ['Option', 'Result', 'Ordering'].includes(v.name) && v.a.every(copyable);
    return false;
  };
  const dup = v => { if (v instanceof Tup && v.a.length) return new Tup(v.a.map(dup)); if (v instanceof Vec && v.kind === 'arr') return new Vec(v.a.map(dup), 'arr'); if (v instanceof Obj && v.d && v.d.copy) return new Obj(v.name, mapF(v.f, dup), v.d); if (v instanceof En && (v.a.length || v.f)) return new En(v.name, v.v, v.a.map(dup), v.f && mapF(v.f, dup), v.d); return v; };
  const mapF = (f, g) => { const o = {}; for (const k in f) o[k] = g(f[k]); return o; };
  const clone = v => {
    if (v === undefined || typeof v !== 'object') return v;
    const u = user(v, 'clone'); if (u) return u.call([new Ref({ get: () => v }, false)]);
    if (v instanceof Str) return new Str(v.s); if (v instanceof Tup) return v.a.length ? new Tup(v.a.map(clone)) : v; if (v instanceof Vec) return new Vec(v.a.map(clone), v.kind);
    if (v instanceof Obj) { if (v.d && !v.d.clone) compileErr(`no method named \`clone\` found for struct \`${v.name}\` (add #[derive(Clone)])`, curLine); return new Obj(v.name, mapF(v.f, clone), v.d); }
    if (v instanceof En) { if (v.d && !v.d.clone) compileErr(`no method named \`clone\` found for enum \`${v.name}\` (add #[derive(Clone)])`, curLine); return new En(v.name, v.v, v.a.map(clone), v.f && mapF(v.f, clone), v.d); }
    if (v instanceof Bx) return new Bx(clone(v.v)); if (v instanceof Rc) return v; if (v instanceof Cell) return new Cell(clone(v.v), v.k);
    if (v instanceof HMap) { const h = new HMap(v.sorted, v.set); for (const [k, e] of v.m) h.m.set(k, [clone(e[0]), clone(e[1])]); return h; }
    if (v instanceof Heap) { const h = new Heap(); h.a = v.a.map(clone); return h; }
    if (v instanceof Rng) return new Rng(v.lo, v.hi, v.inc);
    if (v instanceof It) { const a = drain(v); let i = 0, j = 0; v.next = () => i < a.length ? a[i++] : END; return new It(() => j < a.length ? a[j++] : END); }
    return v;
  };
  const tyName = v => {
    if (typeof v === 'string') return 'str'; if (typeof v === 'boolean') return 'bool'; if (v instanceof Int) return v.t || 'i32'; if (v instanceof Flt) return v.t || 'f64'; if (v instanceof Ch) return 'char'; if (v instanceof Str) return 'String';
    if (v instanceof Obj || v instanceof En) return v.name; if (v instanceof Vec) return v.kind === 'arr' ? '[' : v.kind === 'deque' ? 'VecDeque' : 'Vec'; if (v instanceof Slice) return '['; if (v instanceof Tup) return '('; if (v instanceof HMap) return (v.sorted ? 'BTree' : 'Hash') + (v.set ? 'Set' : 'Map'); return '?';
  };
  const user = (v, n) => { if (!impls.size) return null; const t = impls.get(tyName(v)); if (t && t.has(n)) return t.get(n); const b = impls.get('*'); return b && b.has(n) ? b.get(n) : null; };
  const key = v => { v = strip(v); if (v instanceof Int) return 'i' + v.v; if (isStr(v)) return 's' + sv(v); if (v instanceof Ch) return 'c' + v.c; if (typeof v === 'boolean') return 'b' + v; if (v instanceof Tup || v instanceof Vec || v instanceof Slice) return '(' + (v.a || arr(v)).map(key).join('\u0001') + ')'; if (v instanceof En) return v.v + '(' + v.a.map(key).join('\u0001') + ')'; if (v instanceof Obj) return v.name + '{' + Object.values(v.f).map(key).join('\u0001') + '}'; unsupported('this type as a map key', curLine); };
  const cmpS = (a, b) => { const x = enc.encode(a), y = enc.encode(b); for (let i = 0; i < x.length && i < y.length; i++) if (x[i] !== y[i]) return x[i] - y[i]; return x.length - y.length; };
  const cmpA = (a, b) => { for (let i = 0; i < a.length && i < b.length; i++) { const c = cmp(a[i], b[i]); if (c) return c; } return a.length - b.length; };
  function cmp(a, b) {
    a = strip(a); b = strip(b);
    if (a instanceof Int && b instanceof Int) return a.v < b.v ? -1 : a.v > b.v ? 1 : 0; if (a instanceof Flt && b instanceof Flt) return a.v < b.v ? -1 : a.v > b.v ? 1 : a.v === b.v ? 0 : NaN;
    if (isStr(a) && isStr(b)) return cmpS(sv(a), sv(b)); if (a instanceof Ch) return a.c.codePointAt(0) - b.c.codePointAt(0); if (typeof a === 'boolean') return a - b;
    if (a instanceof Tup) return cmpA(a.a, b.a); if (a instanceof Vec || a instanceof Slice) return cmpA(arr(a), arr(b));
    if (a instanceof Obj && a.d === REV) return cmp(b.f[0], a.f[0]);
    if (a instanceof Obj || a instanceof En) {
      const u = user(a, 'cmp') || user(a, 'partial_cmp'); if (u) { let r = u.call([new Ref({ get: () => a }), new Ref({ get: () => b })]); if (r.name === 'Option') { if (r.v === 'None') return NaN; r = r.a[0]; } return { Less: -1, Equal: 0, Greater: 1 }[r.v]; }
      if (a.d && !a.d.ord) compileErr(`binary operation \`<\` cannot be applied to type \`${a.name}\` (E0369): derive PartialOrd`, curLine);
      if (a instanceof En) { const o = a.d ? a.d.vs.map(x => x.n) : { Option: ['None', 'Some'], Result: ['Ok', 'Err'], Ordering: ['Less', 'Equal', 'Greater'] }[a.name]; const c = o.indexOf(a.v) - o.indexOf(b.v); return c || cmpA(a.a.length ? a.a : Object.values(a.f || {}), b.a.length ? b.a : Object.values(b.f || {})); }
      return cmpA(Object.values(a.f), Object.values(b.f));
    }
    if (a instanceof HMap) return cmpA(entries(a).map(e => new Tup(e)), entries(b).map(e => new Tup(e)));
    if (a instanceof Rng) return cmp(a.lo, b.lo) || cmp(a.hi, b.hi);
    compileErr('mismatched types in comparison (E0308)', curLine);
  }
  function eq(a, b) {
    a = strip(a); b = strip(b);
    if (a instanceof Int && b instanceof Int) return a.v == b.v; if (a instanceof Flt && b instanceof Flt) return a.v === b.v; if (isStr(a) && isStr(b)) return sv(a) === sv(b);
    if (a instanceof Ch && b instanceof Ch) return a.c === b.c; if (typeof a === 'boolean' && typeof b === 'boolean') return a === b;
    if (a instanceof Obj || (a instanceof En && a.d)) { const u = user(a, 'eq'); if (u) return u.call([new Ref({ get: () => a }), new Ref({ get: () => b })]); if (a.d && !a.d.eq) compileErr(`binary operation \`==\` cannot be applied to type \`${a.name}\` (E0369): derive PartialEq`, curLine); }
    if (a instanceof En && b instanceof En) return a.v === b.v && eqA(a.a, b.a) && (!a.f || eqA(Object.values(a.f), Object.values(b.f)));
    if (a instanceof Obj && b instanceof Obj) return eqA(Object.values(a.f), Object.values(b.f)); if (a instanceof Tup && b instanceof Tup) return eqA(a.a, b.a);
    if ((a instanceof Vec || a instanceof Slice) && (b instanceof Vec || b instanceof Slice)) return eqA(arr(a), arr(b));
    if (a instanceof HMap && b instanceof HMap) return a.m.size === b.m.size && [...a.m].every(([k, e]) => b.m.has(k) && (a.set || eq(e[1], b.m.get(k)[1])));
    if (a instanceof Cell) return eq(a.v, b.v); if (a instanceof Rng) return eq(a.lo, b.lo) && eq(a.hi, b.hi);
    compileErr(`mismatched types: cannot compare \`${tyName(a)}\` with \`${tyName(b)}\` (E0308)`, curLine);
  }
  const eqA = (a, b) => a.length === b.length && a.every((x, i) => eq(x, b[i]));
  const entries = h => { const e = [...h.m.values()]; return h.sorted ? e.sort((a, b) => cmp(a[0], b[0])) : e; };

  /* ---------- formatting ---------- */
  const fstr = (x, t, dbg, prec) => {
    if (Number.isNaN(x)) return 'NaN'; if (!isFinite(x)) return x < 0 ? '-inf' : 'inf';
    if (prec != null) { const s = roundFix(x, prec); return s; }
    let s; if (t === 'f32') { s = String(x); for (let p = 1; p < 10; p++) { const q = x.toPrecision(p); if (Math.fround(+q) === x) { s = String(+q); break; } } } else s = String(x);
    if (Object.is(x, -0)) s = '-0'; if (/e/.test(s)) { if (dbg && (Math.abs(x) >= 1e16 || Math.abs(x) < 1e-5)) return s.replace('e+', 'e'); s = Math.abs(x) >= 1 ? BigInt(x).toString() : x.toFixed(100).replace(/0+$/, ''); if (/e/.test(String(x)) && Math.abs(x) < 1) { const [m, e] = String(x).split('e-'); const d = m.replace('.', '').replace('-', ''); s = (x < 0 ? '-' : '') + '0.' + '0'.repeat(+e - 1) + d; } }
    if (dbg && !/[.e]/.test(s)) s += '.0'; return s;
  };
  const roundFix = (x, p) => { let s = Math.abs(x) < 1e21 ? x.toFixed(Math.min(p, 100)) : String(x);
    if (Math.abs(x) < 1e15 && p < 15) { const sc = x * 10 ** p; if (Math.abs(sc % 1) === 0.5 && (sc / 10 ** p) === x && Number.isInteger(x * 2 ** 20)) { const f = Math.trunc(sc); const r = f % 2 === 0 ? f : f + Math.sign(sc); s = (r / 10 ** p).toFixed(p); } } return Object.is(x, -0) && s[0] !== '-' ? '-' + s : s; };
  const escS = (s, q) => { let o = ''; for (const c of s) o += c === '\\' ? '\\\\' : c === q ? '\\' + q : c === '\n' ? '\\n' : c === '\t' ? '\\t' : c === '\r' ? '\\r' : c === '\0' ? '\\0' : c; return o; };
  const ind = s => s.replace(/\n/g, '\n    ');
  const list = (o, c, xs, sp, al) => !xs.length ? o + c : al ? o + '\n    ' + xs.map(x => ind(x) + ',').join('\n    ') + '\n' + c : o + xs.join(', ') + c;
  function debug(v, sp) {
    v = strip(v); const al = sp.alt, D = x => debug(x, sp);
    if (v instanceof Int) return intF(v, sp); if (v instanceof Flt) return (sp.plus && v.v >= 0 ? '+' : '') + fstr(v.v, v.t, true, sp.prec); if (typeof v === 'boolean') return String(v); if (isStr(v)) return '"' + escS(sv(v), '"') + '"'; if (v instanceof Ch) return "'" + escS(v.c, "'") + "'";
    if (v instanceof Tup) return v.a.length === 1 ? (al ? list('(', ')', v.a.map(D), sp, al) : '(' + D(v.a[0]) + ',)') : list('(', ')', v.a.map(D), sp, al);
    if (v instanceof Vec || v instanceof Slice) return list('[', ']', arr(v).map(D), sp, al);
    if (v instanceof HMap) return list('{', '}', entries(v).map(e => v.set ? D(e[0]) : D(e[0]) + ': ' + D(e[1])), sp, al);
    if (v instanceof Obj || v instanceof En) {
      const u = userFmt(v, 'Debug'); if (u) { const f = new Fmt(sp); u.call([new Ref({ get: () => v }), new Ref({ get: () => f }, true)]); return f.s; }
      if (v.d && !v.d.debug) compileErr(`\`${v.name}\` doesn't implement \`Debug\` (E0277): add #[derive(Debug)]`, curLine);
      const n = v instanceof En ? v.v : v.name; const fs = v.f && Object.keys(v.f);
      if (v instanceof En && !v.f) return v.a.length ? list(n + '(', ')', v.a.map(D), sp, al) : n;
      if (!fs.length) return n; if (fs[0] === '0') return list(n + '(', ')', fs.map(k => D(v.f[k])), sp, al);
      return al ? list(n + ' {', '}', fs.map(k => k + ': ' + D(v.f[k])), sp, al) : n + ' { ' + fs.map(k => k + ': ' + D(v.f[k])).join(', ') + ' }';
    }
    if (v instanceof Rng) return (v.lo ? D(v.lo) : '') + (v.inc ? '..=' : '..') + (v.hi ? D(v.hi) : ''); if (v instanceof Cell) return al ? unsupported('pretty RefCell', curLine) : `${v.k} { value: ${D(v.v)} }`;
    if (v instanceof Perr) return v.dbg; unsupported('printing this value with {:?}', curLine);
  }
  const userFmt = (v, tr) => { const t = impls.get(tyName(v)); return t && t.get('fmt@' + tr); };
  const intF = (v, sp) => { let s, x = v.v, neg = x < 0; const ty = sp.ty, u = neg && 'xXbo'.includes(ty || '?') ? BigInt.asUintN(BITS[v.t || 'i32'], BigInt(x)) : neg ? -x : x; const n = 'xXbo'.includes(ty || '?') && neg; s = ty === 'x' ? u.toString(16) : ty === 'X' ? u.toString(16).toUpperCase() : ty === 'b' ? u.toString(2) : ty === 'o' ? u.toString(8) : u.toString(); const pre = (neg && !n ? '-' : sp.plus ? '+' : '') + (sp.alt && ty && ty !== '?' ? { x: '0x', X: '0x', b: '0b', o: '0o' }[ty] || '' : ''); if (sp.zero && sp.width) s = s.padStart(sp.width - pre.length, '0'); return pre + s; };
  function display(v, sp) {
    v = strip(v);
    if (typeof v === 'string') return pad(sp.prec != null ? [...v].slice(0, sp.prec).join('') : v, sp, '<'); if (v instanceof Str) return display(v.s, sp);
    if (v instanceof Int) return pad(intF(v, sp), sp, '>'); if (v instanceof Flt) { let s = (sp.plus && v.v >= 0 ? '+' : '') + fstr(v.v, v.t, false, sp.prec); if (sp.ty === 'e') s = v.v.toExponential().replace('e+', 'e'); if (sp.zero && sp.width) { const g = /^[+-]/.exec(s); s = (g ? g[0] : '') + s.slice(g ? 1 : 0).padStart(sp.width - (g ? 1 : 0), '0'); } return pad(s, sp, '>'); }
    if (v instanceof Ch) return pad(v.c, sp, '<'); if (typeof v === 'boolean') return pad(String(v), sp, '<'); if (v instanceof Perr) return v.msg;
    const u = userFmt(v, 'Display'); if (u) { const f = new Fmt(sp); u.call([new Ref({ get: () => v }), new Ref({ get: () => f }, true)]); return f.s; }
    compileErr(`\`${tyName(v) === '(' ? '()' : tyName(v) === '[' ? '[_]' : tyName(v)}\` doesn't implement \`std::fmt::Display\` (E0277)`, curLine);
  }
  const pad = (s, sp, d) => { const n = [...s].length; if (!sp.width || n >= sp.width) return s; const k = sp.width - n, f = sp.fill || ' ', a = sp.align || d; return a === '<' ? s + f.repeat(k) : a === '>' ? f.repeat(k) + s : f.repeat(k >> 1) + s + f.repeat(k - (k >> 1)); };
  const fcache = new Map();
  function parseFmt(s, line) {
    if (fcache.has(s)) return fcache.get(s); const parts = []; let i = 0, lit = '', auto = 0;
    while (i < s.length) {
      if (s.startsWith('{{', i)) { lit += '{'; i += 2; continue; } if (s.startsWith('}}', i)) { lit += '}'; i += 2; continue; }
      if (s[i] === '}') compileErr('invalid format string: unmatched `}` found', line);
      if (s[i] !== '{') { lit += s[i++]; continue; }
      const e = s.indexOf('}', i); if (e < 0) compileErr('invalid format string: expected `}`', line); const [, arg, spec] = /^([^:]*):?(.*)$/s.exec(s.slice(i + 1, e)); i = e + 1; if (lit) { parts.push(lit); lit = ''; }
      const m = /^(?:(.)?([<^>]))?(\+)?(#)?(0)?((?:\w+\$)|\d+)?(?:\.((?:\w+\$)|\d+|\*))?(\?|x\?|x|X|b|o|e)?$/su.exec(spec.trimEnd()); if (!m) compileErr(`invalid format string: \`{:${spec}}\``, line);
      const sp = { fill: m[1], align: m[2], plus: !!m[3], alt: !!m[4], zero: !!m[5], w: m[6], p: m[7], ty: m[8] }; if (sp.p === '*') unsupported('the .* precision', line);
      parts.push({ a: arg.trim() === '' ? auto++ : /^\d+$/.test(arg.trim()) ? +arg : arg.trim(), sp });
    }
    if (lit) parts.push(lit); parts.n = auto; fcache.set(s, parts); return parts;
  }
  function format(a, named, sc, line) {
    if (!a.length) return ''; const f = a[0]; if (f.k !== 'lit' || typeof f.v !== 'string') compileErr('format argument must be a string literal', line);
    const parts = parseFmt(f.v, line), vals = a.slice(1).map(e => peek(e, sc)), nv = {}; for (const k in named) nv[k] = peek(named[k], sc);
    const maxI = Math.max(-1, ...parts.filter(p => typeof p.a === 'number').map(p => p.a)); const usedN = parts.some(p => p.sp && ((p.sp.w || '') + (p.sp.p || '')).includes('$'));
    if (maxI >= vals.length) compileErr(`${maxI + 1} positional argument${maxI ? 's' : ''} in format string, but there ${vals.length === 1 ? 'is' : 'are'} ${vals.length} argument${vals.length === 1 ? '' : 's'}`, line); if (!usedN && vals.length > maxI + 1) compileErr('argument never used in format string', line);
    const get = n => typeof n === 'number' ? vals[n] : n in nv ? nv[n] : peek({ k: 'path', p: [n], line }, sc); const wid = w => w == null ? undefined : w.endsWith('$') ? num(get(/^\d+\$/.test(w) ? +w.slice(0, -1) : w.slice(0, -1))) : +w;
    let o = ''; for (const p of parts) { if (typeof p === 'string') { o += p; continue; } const sp = { ...p.sp, width: wid(p.sp.w), prec: wid(p.sp.p) }; const v = get(p.a); if (sp.ty === '?') { const s = strip(v); o += s instanceof Int || s instanceof Flt || isStr(s) || (s instanceof En && !s.a.length && !s.f && !userFmt(s, 'Debug')) ? pad(debug(v, sp), sp, s instanceof Int || s instanceof Flt ? '>' : '<') : debug(v, sp); } else o += display(v, sp); } return o;
  }
  class Perr { constructor(msg, dbg, ty) { this.msg = msg; this.dbg = dbg; this.name = ty; } }

  /* ---------- types and coercion ---------- */
  const resolveTy = (ty, sc) => { let n = 0; while (ty && n++ < 20) { if (ty.n === 'Self' && sc && sc.self) return { n: sc.self, a: [] }; if (ty.path && ty.path.length > 1 && ty.path[0] === 'Self' && sc && sc.self) { const al = aliases.get(sc.self + '::' + ty.n); if (al) { ty = al; continue; } } const al = aliases.get(ty.n); if (al && !types.has(ty.n)) { ty = al; continue; } break; } return ty; };
  function coerce(v, ty, sc) {
    if (!ty || v === undefined) return v; ty = resolveTy(ty, sc); const n = ty.n;
    if (v instanceof Int) {
      if (BITS[n]) { if (v.t === null) { if (!inRange(v.v, n)) compileErr(`literal out of range for \`${n}\``, curLine); return new Int(v.v, n); } if (v.t !== n) compileErr(`mismatched types: expected \`${n}\`, found \`${v.t}\` (E0308)`, curLine); }
      else if (n === 'f64' || n === 'f32' || n === 'String' || n === 'bool' || n === 'char' || n === '&' || n === 'Option' || n === 'Vec' || types.has(n)) compileErr(`mismatched types: expected \`${tyStr(ty)}\`, found ${v.t ? '`' + v.t + '`' : 'integer'} (E0308)`, curLine); return v;
    }
    if (v instanceof Flt) { if (n === 'f32' || n === 'f64') { if (!v.t) return new Flt(n === 'f32' ? Math.fround(v.v) : v.v, n); if (v.t !== n) compileErr(`mismatched types: expected \`${n}\`, found \`${v.t}\` (E0308)`, curLine); } else if (BITS[n] || n === 'String' || n === 'bool') compileErr(`mismatched types: expected \`${n}\`, found floating-point number (E0308)`, curLine); return v; }
    if (typeof v === 'string') { if (n === 'String' || BITS[n] || n === 'bool' || n === 'char' || n === 'f64') compileErr(`mismatched types: expected \`${n}\`, found \`&str\` (E0308)`, curLine); return v; }
    if (typeof v === 'boolean' || v instanceof Str || v instanceof Ch) { const k = tyName(v); if (n !== k && (BITS[n] || ['String', 'bool', 'char', 'f64', 'f32', 'Vec', 'Option'].includes(n) || (n === '&' && v instanceof Str) || types.has(n))) compileErr(`mismatched types: expected \`${tyStr(ty)}\`, found \`${k}\` (E0308)`, curLine); return v; }
    if (v instanceof Tup) { if (n === '(' && ty.a.length === v.a.length) { if (v.a.length) for (let i = 0; i < v.a.length; i++) v.a[i] = coerce(v.a[i], ty.a[i], sc); } else if (v === UNIT && n !== '_' && n !== '!' && n !== 'impl' && (BITS[n] || ['String', 'bool', 'f64', 'Vec', 'Option', 'Result', 'char'].includes(n) || types.has(n))) compileErr(`mismatched types: expected \`${tyStr(ty)}\`, found \`()\` (E0308)`, curLine); return v; }
    if (v instanceof Vec && v.pend) { if (n === 'Vec' || n === '_' || n === 'impl') delete v.pend; else if (n !== '&') return collect(ofA(v.a), ty, sc); }
    if (v instanceof Vec) { const el = ty.a && ty.a[0]; if (el && (n === 'Vec' || n === '[' || n === 'VecDeque') && v.a.length && untyped(v.a[0])) for (let i = 0; i < v.a.length; i++) v.a[i] = coerce(v.a[i], el, sc); if (el && !v.a.length) v.el = el; return v; }
    if (v instanceof En) { if (v.name === 'Option' && n === 'Option' && v.a.length && ty.a[0]) v.a[0] = coerce(v.a[0], ty.a[0], sc); else if (v.name === 'Result' && n === 'Result' && v.a.length) { const e = ty.a[v.v === 'Ok' ? 0 : 1]; if (e) v.a[0] = coerce(v.a[0], e, sc); } else if (v.name === 'Option' && (BITS[n] || n === 'String' || n === 'Result')) compileErr(`mismatched types: expected \`${tyStr(ty)}\`, found \`Option<_>\` (E0308)`, curLine); return v; }
    if (v instanceof Ref) { if (n === '&' && ty.a[0]) { const x = v.p.get(); if (untyped(x) && v.p.set) v.p.set(coerce(x, ty.a[0], sc)); } else if (BITS[n] || n === 'String') compileErr(`mismatched types: expected \`${n}\`, found a reference (E0308)`, curLine); return v; }
    if (v instanceof Bx && n === 'Box' && ty.a[0]) { v.v = coerce(v.v, ty.a[0], sc); return v; }
    if (v instanceof HMap && ty.a) { v.kt = ty.a[0]; v.vt = ty.a[1]; for (const e of v.m.values()) { e[0] = coerce(e[0], v.kt, sc); if (!v.set) e[1] = coerce(e[1], v.vt, sc); } return v; }
    return v;
  }
  const untyped = v => v instanceof Int || v instanceof Flt ? !v.t : v instanceof Tup || v instanceof Vec || v instanceof En ? v.pend || (v.a || []).some(untyped) : false;
  const tyStr = t => t.n === '&' ? '&' + (t.m ? 'mut ' : '') + tyStr(t.a[0]) : t.n === '(' ? '(' + t.a.map(tyStr).join(', ') + ')' : t.n === '[' ? '[' + tyStr(t.a[0]) + ']' : t.n + (t.a && t.a.length ? '<' + t.a.map(tyStr).join(', ') + '>' : '');
  function dflt(ty, sc) {
    ty = resolveTy(ty, sc); if (!ty) unsupported('Default without a known type', curLine); const n = ty.n; if (BITS[n]) return new Int(0, n); if (n === 'f64' || n === 'f32') return new Flt(0, n); if (n === 'bool') return false; if (n === 'char') return new Ch('\0'); if (n === 'String') return new Str(''); if (n === 'Option') return NONE(); if (n === '(') return ty.a.length ? new Tup(ty.a.map(t => dflt(t, sc))) : UNIT; if (n === '&') return '';
    if (n === '[') return new Vec(Array.from({ length: num(ev(ty.len, top)) }, () => dflt(ty.a[0], sc)), 'arr');
    const u = impls.get(n); if (u && u.has('default')) return u.get('default').call([]); const d = types.get(n);
    if (d && d.k === 'struct') { if (!/Default/.test(d.derive)) compileErr(`the trait bound \`${n}: Default\` is not satisfied (E0277)`, curLine); const f = {}; (d.fields || (d.tuple || []).map((t, i) => [String(i), t])).forEach(([k, t]) => f[k] = dflt(t, sc)); return new Obj(n, f, d); }
    if (d && d.k === 'enum') { const v = d.vs.find(x => x.def); if (v) return new En(n, v.n, [], null, d); }
    const s = statics(n, 'new'); if (s) return s.call([]); unsupported(`Default for ${n}`, curLine);
  }

  /* ---------- places ---------- */
  function place(e, sc) {
    switch (e.k) {
      case 'paren': return place(e.e, sc);
      case 'path': {
        if (e.p.length === 1) { const c = sc.find(e.p[0]); if (c) { if (c.moved) compileErr(`borrow of moved value: \`${e.p[0]}\` (E0382)`, e.line); if (c.un) compileErr(`used binding \`${e.p[0]}\` isn't initialized (E0381)`, e.line); return { get: () => c.v, set: v => { c.v = v; }, cell: c, n: e.p[0], root: c }; } }
        const v = ev(e, sc); return { get: () => v, set: () => { }, root: null };
      }
      case 'field': {
        const b = place(e.e, sc); let o = b.get(), viaRef = null; while (o instanceof Ref || o instanceof Bx || o instanceof Rc) { if (o instanceof Ref) viaRef = o; o = strip1(o); }
        const n = e.n; const root = viaRef ? { ref: viaRef } : b.root;
        if (o instanceof Tup) { if (+n >= o.a.length) compileErr(`no field \`${n}\` on tuple (E0609)`, e.line); return { get: () => o.a[n], set: v => { o.a[n] = v; }, root }; }
        const f = o && o.f; if (!f || !(n in f)) compileErr(`no field \`${n}\` on type \`${tyName(o)}\` (E0609)`, e.line); if (f[n] === MOVED) compileErr(`use of moved value: \`${n}\` (E0382)`, e.line);
        return { get: () => f[n], set: v => { const d = o.d && o.d.fields && o.d.fields.find(x => x[0] === n); f[n] = d ? coerce(v, d[1], sc) : v; }, root, part: [f, n] };
      }
      case 'index': {
        const b = place(e.e, sc); let o = b.get(), viaRef = null; while (o instanceof Ref || o instanceof Bx || o instanceof Rc) { if (o instanceof Ref) viaRef = o; o = strip1(o); } const root = viaRef ? { ref: viaRef } : b.root;
        const i = strip(peek(e.i, sc));
        if (o instanceof Obj) { const u = user(o, 'index_mut') || user(o, 'index'); if (u) { const r = u.call([new Ref({ get: () => o }, true), i]); return { get: () => strip(r), set: v => r.p.set(v), root }; } }
        if (o instanceof HMap) { const k = o.m.get(key(i)); if (!k) panic('key not found in map'); return { get: () => k[1], set: v => { k[1] = v; }, root }; }
        if (i instanceof Rng) { if (isStr(o)) { const s = sv(o), [a, z] = bounds(i, blen(s)); const r = bslice(s, a, z); return { get: () => r, root }; } const s = subslice(o, i); return { get: () => s, root }; }
        if (isStr(o)) compileErr('the type `str` cannot be indexed by an integer (E0277)', e.line);
        if (!(i instanceof Int)) unsupported('this index type', e.line); if (i.t && i.t !== 'usize') compileErr(`the type \`[_]\` cannot be indexed by \`${i.t}\` (E0277): use usize`, e.line);
        const a = o instanceof Slice ? o.src.a : o.a, off = o instanceof Slice ? o.lo : 0, len = o instanceof Slice ? o.hi - o.lo : a.length, x = Number(i.v); if (x < 0 || x >= len) { curLine = e.line; panic(`index out of bounds: the len is ${len} but the index is ${x}`); }
        return { get: () => a[x + off], set: v => { a[x + off] = v; }, root };
      }
      case 'deref': { const v = peek(e.e, sc); if (v instanceof Ref) return { get: v.p.get, set: v.p.set, root: { ref: v } }; if (v instanceof Bx) { const b = place(e.e, sc); return { get: () => v.v, set: x => { v.v = x; }, root: b.root }; } if (v instanceof Rc) return { get: () => v.b.v, root: null }; if (typeof v === 'string') return { get: () => v }; compileErr(`type \`${tyName(v)}\` cannot be dereferenced (E0614)`, e.line); }
      default: { let v = ev(e, sc); return { get: () => v, set: x => { v = x; }, root: null }; }
    }
  }
  const MOVED = Symbol('moved');
  const strip1 = v => v instanceof Ref ? v.p.get() : v instanceof Bx ? v.v : v.b.v;
  const needMut = (p, what, line) => { const r = p.root; if (!r) return; if (r.ref) { if (r.ref.m === false) compileErr(`cannot ${what} as mutable: it is behind a \`&\` reference (E0596)`, line); } else if (!r.m && !(r.v instanceof Ref)) compileErr(`cannot ${what} as mutable, as \`${p.n || nameOf(r)}\` is not declared as mutable (E0596)`, line); };
  const nameOf = c => c.name || 'it';
  const peek = (e, sc) => { switch (e.k) { case 'path': case 'field': case 'index': case 'deref': case 'paren': return place(e, sc).get(); default: return ev(e, sc); } };
  const bounds = (r, len) => { const lo = r.lo ? num(r.lo) : 0, hi = r.hi ? num(r.hi) + (r.inc ? 1 : 0) : len; return [lo, hi]; };
  const subslice = (o, r) => { const len = o instanceof Slice ? o.hi - o.lo : o.a.length, [a, b] = bounds(r, len); if (a > b) panic(`slice index starts at ${a} but ends at ${b}`); if (b > len) panic(`range end index ${b} out of range for slice of length ${len}`); return o instanceof Slice ? new Slice(o.src, o.lo + a, o.lo + b) : new Slice(o, a, b); };

  /* ---------- patterns ---------- */
  function variantOf(path) { const v = path[path.length - 1]; if (path.length === 1) { if (v === 'Some' || v === 'None') return ['Option', v]; if (v === 'Ok' || v === 'Err') return ['Result', v]; const g = G.get(v); if (g && g.variant) return g.variant; return null; } return [path[path.length - 2], v]; }
  function match(p, pl, sc, ref) {
    let v = pl.get();
    switch (p.k) {
      case 'wild': case 'rest': return true;
      case 'bind': {
        if (p.sub && !match(p.sub, pl, sc, ref)) return false; const g = !p.sub && G.get(p.n); if (g && g.konst && !sc.v.has(p.n)) return eq(v, g.get());
        let b = ref || p.r ? (v instanceof Ref && !p.r ? v : new Ref(pl, ref === 'mut' || (p.r && p.m))) : copyable(v) ? dup(v) : v; if (ref && typeof v === 'string') b = v; const c = { v: b, m: p.m, moved: false, name: p.n }; sc.v.set(p.n, c); if (!ref && !p.r && !copyable(v) && pl.part && pl.top) pl.part[0][pl.part[1]] = MOVED; return true;
      }
      case 'ref': { if (!(v instanceof Ref)) { if (typeof v === 'string' || ref) return match(p.p, pl, sc, null); compileErr('mismatched types: expected a value, found `&_` pattern (E0308)', curLine); } return match(p.p, v.p, sc, null); }
      case 'or': return p.alts.some(a => match(a, pl, sc, ref));
      case 'lit': return eq(v, p.v);
      case 'range': { v = strip(v); const lo = p.loP ? ev({ k: 'path', p: p.loP }, sc) : p.lo; if (lo && !(cmp(v, lo) >= 0)) return false; if (p.hi) { const c = cmp(v, p.hi); return p.inc ? c <= 0 : c < 0; } return true; }
    }
    while (v instanceof Ref || v instanceof Bx) { if (v instanceof Ref) { ref = v.m && ref !== 'ref' ? 'mut' : 'ref'; pl = v.p; } else { const b = v; pl = { get: () => b.v, set: x => { b.v = x; } }; } v = pl.get(); }
    const kid = (o, k) => ({ get: () => o[k], set: x => { o[k] = x; }, part: [o, k] });
    switch (p.k) {
      case 'tup': return v instanceof Tup && seq(p.a, v.a, sc, ref, kid);
      case 'slice': { const src = v instanceof Slice ? v.src : v; const off = v instanceof Slice ? v.lo : 0, len = v instanceof Slice ? v.hi - v.lo : v.a.length; const ri = p.a.findIndex(x => x.k === 'rest' || (x.k === 'bind' && x.sub && x.sub.k === 'rest')); if (ri < 0 ? len !== p.a.length : len < p.a.length - 1) return false; for (let i = 0; i < p.a.length; i++) { if (i === ri) { if (p.a[i].k === 'bind') sc.def(p.a[i].n, new Slice(src, off + i, off + len - (p.a.length - 1 - i))); continue; } const x = ri >= 0 && i > ri ? len - (p.a.length - i) : i; if (!match(p.a[i], kid(src.a, off + x), sc, ref || (v instanceof Slice ? 'ref' : null))) return false; } return true; }
      case 'path': { const vr = variantOf(p.path); if (v instanceof En) { if (!vr) { const g = G.get(p.path.at(-1)); if (g && g.konst) return eq(v, g.get()); compileErr(`cannot find unit struct, unit variant or constant \`${p.path[0]}\` in this scope (E0531)`, p.line); } chkVar(v, vr, p); return v.v === vr[1]; } if (v instanceof Obj && v.name === p.path[0]) return true; return eq(v, ev({ k: 'path', p: p.path, line: p.line }, sc)); }
      case 'ctor': { if (v instanceof Obj) return seq(p.a, Object.values(v.f), sc, ref, (o, k) => kid(v.f, k)); const vr = variantOf(p.path); if (!(v instanceof En) || !vr) compileErr('mismatched types in pattern (E0308)', p.line); chkVar(v, vr, p); return v.v === vr[1] && seq(p.a, v.a, sc, ref, kid); }
      case 'sct': { if (v instanceof En) { const vr = variantOf(p.path); if (v.v !== vr[1]) return false; } return p.f.every(([n, q]) => { if (!(n in (v.f || {}))) compileErr(`\`${tyName(v)}\` does not have a field named \`${n}\` (E0026)`, p.line); return match(q, kid(v.f, n), sc, ref); }); }
    }
    unsupported('this pattern', curLine);
  }
  const chkVar = (v, vr, p) => { const ty = vr[0] === 'Self' ? v.name : (aliases.get(vr[0]) || { n: vr[0] }).n; if (ty !== v.name && ty !== 'io') compileErr(`mismatched types: expected \`${v.name}\`, found \`${ty}\` (E0308)`, p.line); if (v.d && !v.d.vs.some(x => x.n === vr[1])) compileErr(`no variant named \`${vr[1]}\` found for enum \`${v.name}\` (E0599)`, p.line); };
  function seq(ps, a, sc, ref, kid) { const ri = ps.findIndex(x => x.k === 'rest'); if (ri < 0 && ps.length !== a.length) compileErr(`this pattern has ${ps.length} fields, but the value has ${a.length} (E0023)`, curLine); for (let i = 0; i < ps.length; i++) { if (i === ri) continue; const x = ri >= 0 && i > ri ? a.length - (ps.length - i) : i; if (!match(ps[i], kid(a, x), sc, ref)) return false; } return true; }

  /* ---------- evaluation ---------- */
  const BRK = {}, RET = { v: null }; let brk = null;
  const take = (e, sc, hint) => { const v = ev(e, sc, hint); return v; };
  function ev(e, sc, hint) {
    tick(e.line);
    switch (e.k) {
      case 'lit': return hint && (e.v instanceof Int || e.v instanceof Flt) && !e.v.t && hint.n !== '&' ? coerce(e.v, hint, sc) : e.v;
      case 'bstr': return new Slice(new Vec([...enc.encode(e.v)].map(b => new Int(b, 'u8')), 'arr'), 0, e.v.length);
      case 'paren': return ev(e.e, sc, hint);
      case 'path': return path(e, sc, hint);
      case 'field': case 'index': { const p = place(e, sc), v = p.get(); if (copyable(v)) return dup(v); if (e.k === 'index') compileErr(`cannot move out of index of \`${tyName(p.root && p.root.v ? strip(p.root.v) : v)}\` (E0507): borrow it with & or clone it`, e.line); if (p.root && p.root.ref) compileErr(`cannot move out of \`${e.n}\` which is behind a reference (E0507)`, e.line); if (p.part) p.part[0][p.part[1]] = MOVED; return v; }
      case 'deref': { const v = place(e, sc).get(); if (copyable(v)) return dup(v); const o = peek(e.e, sc); if (o instanceof Bx) { ev(e.e, sc); return v; } compileErr('cannot move out of a reference (E0507)', e.line); }
      case 'ref': {
        if (e.m) { const p = place(e.e, sc); needMut(p, 'borrow', e.line); const v = p.get(); if (v instanceof Slice) return v; return new Ref(p, true); }
        const p = place(e.e, sc); const v = p.get(); if (typeof v === 'string' && e.e.k === 'index') return v; if (v instanceof Slice) return v; if (hint && hint.n === '&' && untyped(v)) { p.set && p.set(coerce(v, hint.a[0], sc)); } return new Ref(p, false);
      }
      case 'not': { const v = strip(ev(e.e, sc)); if (typeof v === 'boolean') return !v; if (v instanceof Int) { const t = v.t || 'i32'; return new Int(t[0] === 'u' ? arith('-', RANGE[t][1], v.v) : arith('-', arith('-', 0, v.v), 1), v.t); } const u = user(v, 'not'); if (u) return u.call([v]); compileErr(`cannot apply unary operator \`!\` to type \`${tyName(v)}\` (E0600)`, e.line); }
      case 'neg': { const v = strip(ev(e.e, sc, hint)); if (v instanceof Flt) return new Flt(-v.v, v.t); if (v instanceof Int) { if (v.t && v.t[0] === 'u') compileErr(`cannot apply unary operator \`-\` to type \`${v.t}\` (E0600)`, e.line); const r = -v.v; if (!inRange(r, v.t)) panic('attempt to negate with overflow'); return new Int(r === 0 ? 0 : r, v.t); } const u = user(v, 'neg'); if (u) return u.call([v]); compileErr(`cannot apply unary operator \`-\` to type \`${tyName(v)}\` (E0600)`, e.line); }
      case 'bin': return bin(e, sc, hint);
      case 'as': return cast(strip(ev(e.e, sc)), resolveTy(e.ty, sc), e.line);
      case 'tup': return e.a.length ? new Tup(e.a.map((x, i) => ev(x, sc, hint && hint.n === '(' ? hint.a[i] : null))) : UNIT;
      case 'arr': { const h = hint && ['[', 'Vec', '&'].includes(hint.n) ? (hint.n === '&' ? hint.a[0].a[0] : hint.a[0]) : null; const a = e.a.map(x => ev(x, sc, h)); unify(a); return new Vec(a, e.vec ? 'Vec' : 'arr'); }
      case 'rep': { const h = hint && ['[', 'Vec'].includes(hint.n) ? hint.a[0] : null; const v = ev(e.e, sc, h), n = num(ev(e.n, sc)); if (n > 5e6) unsupported('an array this large', e.line); const a = new Array(n); for (let i = 0; i < n; i++) a[i] = i ? clone(v) : v; return new Vec(a, e.vec ? 'Vec' : 'arr'); }
      case 'range': { const h = null; const lo = e.lo && strip(ev(e.lo, sc, h)), hi = e.hi && strip(ev(e.hi, sc, h)); const t = (lo && lo.t) || (hi && hi.t); const f = x => x instanceof Int && !x.t && t ? new Int(x.v, t) : x; if (lo && hi && lo.t && hi.t && lo.t !== hi.t) compileErr(`mismatched types: expected \`${lo.t}\`, found \`${hi.t}\` (E0308)`, e.line); return new Rng(f(lo), f(hi), e.inc); }
      case 'block': { if (e.items.length) load(e.items); const s = new Scope(sc); if (e.lab) { try { return block(e, s, hint); } catch (x) { if (x === BRK && brk.k === 'break' && brk.lab === e.lab) return brk.v; throw x; } } return block(e, s, hint); }
      case 'if': { const s = new Scope(sc); if (cond(e.c, s)) return ev(e.a, s, hint); if (e.b) return ev(e.b, sc, hint); return UNIT; }
      case 'letc': return cond(e, sc);
      case 'matches': { const s = new Scope(sc); return match(e.p, place(e.e, sc), s, null) && (!e.g || cond(e.g, s)); }
      case 'match': { const pl = place(e.e, sc); pl.top = true; for (const a of e.arms) { const s = new Scope(sc); if (match(a.p, pl, s, null) && (!a.g || cond(a.g, s))) return ev(a.b, s, hint); } compileErr('non-exhaustive patterns: this value is not covered (E0004)', e.line); }
      case 'loop': for (;;) { const r = body(e, sc); if (r) return r.v; tick(); }
      case 'while': for (;;) { const s = new Scope(sc); if (!cond(e.c, s)) return UNIT; if (body(e, s)) return UNIT; tick(); }
      case 'for': { const it = iter(ev(e.e, sc)); for (;;) { const x = it.next(); if (x === END) return UNIT; const s = new Scope(sc); if (!match(e.p, { get: () => x }, s, null)) compileErr('refutable pattern in `for` loop binding (E0005)', e.line); if (body(e, s)) return UNIT; tick(); } }
      case 'break': brk = { k: 'break', lab: e.lab, v: e.e ? ev(e.e, sc) : UNIT }; throw BRK;
      case 'continue': brk = { k: 'continue', lab: e.lab }; throw BRK;
      case 'return': { const v = e.e ? ev(e.e, sc, retTy) : UNIT; RET.v = v; throw RET; }
      case 'try': { const v = strip(ev(e.e, sc, hint && { n: 'Result', a: [hint], q: 1 })); if (!(v instanceof En)) compileErr('the `?` operator can only be applied to `Result` or `Option` (E0277)', e.line); if (v.v === 'Some' || v.v === 'Ok') return v.a[0]; if (v.v === 'None') { RET.v = NONE(); throw RET; } let x = v.a[0]; const et = retTy && resolveTy(retTy, sc).a && resolveTy(retTy, sc).a[1]; if (et) x = into(x, et, sc); RET.v = ERR(x); throw RET; }
      case 'closure': return closure(e, sc);
      case 'call': return callE(e, sc, hint);
      case 'method': return method(e, sc, hint);
      case 'struct': return structLit(e, sc);
      case 'macro': return macro(e, sc);
      case 'set': {
        if (e.l.k === 'path' && e.l.p[0] === '_') { ev(e.r, sc); return UNIT; }
        if (e.l.k === 'tup') { const v = ev(e.r, sc); e.l.a.forEach((l, i) => { if (l.k === 'path' && l.p[0] === '_') return; const q = place(l, sc); needMut(q, 'borrow', e.line); q.set(v.a[i]); }); return UNIT; }
        if (e.l.k === 'path' && e.l.p.length === 1) { const c = sc.find(e.l.p[0]); if (!c) compileErr(`cannot find value \`${e.l.p[0]}\` in this scope (E0425)`, e.line); let v = ev(e.r, sc, c.ty); if (c.ty) v = coerce(v, c.ty, sc); else v = like(v, c.v); if (c.un) { c.un = false; c.v = v; return UNIT; } if (!c.m) compileErr(`cannot assign twice to immutable variable \`${e.l.p[0]}\` (E0384)`, e.line); c.v = v; c.moved = false; return UNIT; }
        const v = ev(e.r, sc); const p = place(e.l, sc); if (e.l.k === 'deref' || p.root) { const r = p.root; if (r && r.ref && r.ref.m === false) compileErr('cannot assign: it is behind a `&` reference (E0594)', e.line); if (r && !r.ref && !r.m && !(r.v instanceof Ref)) compileErr(`cannot assign: \`${r.name || 'it'}\` is not declared as mutable (E0594)`, e.line); } p.set(like(v, p.get())); return UNIT;
      }
      case 'opset': {
        const r = ev(e.r, sc), p = place(e.l, sc); let cur = p.get(); if (cur instanceof Ref && !(e.l.k === 'path' && isStr(strip(cur)))) compileErr(`binary assignment operation \`${e.op}=\` cannot be applied to type \`&mut\` (E0368): dereference it with *`, e.line);
        if (p.cell && !p.cell.m && !(cur instanceof Ref)) compileErr(`cannot assign twice to immutable variable \`${p.n}\` (E0384)`, e.line); if (!p.cell) { const rr = p.root; if (rr && rr.ref && rr.ref.m === false) compileErr('cannot assign: it is behind a `&` reference (E0594)', e.line); if (rr && !rr.ref && !rr.m && !(rr.v instanceof Ref)) compileErr(`cannot assign: \`${rr.name || 'it'}\` is not declared as mutable (E0594)`, e.line); }
        if (cur instanceof Str && e.op === '+') { cur.s += sv(r); return UNIT; } const u = user(cur, { '+': 'add_assign', '-': 'sub_assign', '*': 'mul_assign', '/': 'div_assign' }[e.op]); if (u) { u.call([new Ref(p, true), r]); return UNIT; }
        p.set(binop(e.op, cur, r, e.line)); return UNIT;
      }
    }
    unsupported(`this expression (${e.k})`, e.line);
  }
  const like = (v, old) => { if (old instanceof Int && v instanceof Int && old.t) { if (!v.t) return coerce(v, { n: old.t }); if (v.t !== old.t) compileErr(`mismatched types: expected \`${old.t}\`, found \`${v.t}\` (E0308)`, curLine); } if (old instanceof Flt && v instanceof Flt && old.t && !v.t) return new Flt(v.v, old.t); if ((old instanceof Int || old instanceof Flt || typeof old === 'boolean' || old instanceof Str) && v !== undefined && tyKind(old) !== tyKind(v)) compileErr(`mismatched types: expected \`${tyName(old)}\`, found \`${tyName(v)}\` (E0308)`, curLine); return v; };
  const tyKind = v => v instanceof Int ? 'i' : v instanceof Flt ? 'f' : typeof v === 'boolean' ? 'b' : v instanceof Str ? 's' : v instanceof Ref ? 'r' : typeof v === 'string' ? '&' : 'o';
  const unify = a => { if (a.length < 2) return; const f = a.find(x => (x instanceof Int || x instanceof Flt) && x.t); if (f) for (let i = 0; i < a.length; i++) if (!a[i].t) a[i] = coerce(a[i], { n: f.t }); const k = tyKind(a[0]); if (k !== 'r' && k !== 'o' && a.some(x => tyKind(x) !== k)) compileErr(`mismatched types in array: expected \`${tyName(a[0])}\`, found \`${tyName(a.find(x => tyKind(x) !== k))}\` (E0308)`, curLine); };
  const cond = (e, sc) => { if (e.k === 'letc') { const pl = place(e.e, sc); pl.top = true; return match(e.pat, pl, sc, null); } if (e.k === 'bin' && e.op === '&&') return cond(e.l, sc) && cond(e.r, sc); if (e.k === 'paren') return cond(e.e, sc); const v = strip(ev(e, sc)); if (typeof v !== 'boolean') compileErr(`mismatched types: expected \`bool\`, found \`${tyName(v)}\` (E0308)`, e.line || curLine); return v; };
  function body(e, s) { try { ev(e.b, s); } catch (x) { if (x === BRK && (!brk.lab || brk.lab === e.lab)) return brk.k === 'break' ? brk : null; throw x; } return null; }
  function block(b, s, hint) {
    for (const st of b.s) {
      tick(st.line);
      if (st.k === 'semi') { ev(st.e, s); continue; }
      if (!st.e) { s.v.set(st.pat.n, { un: true, m: st.pat.m, ty: st.ty, name: st.pat.n }); continue; }
      let v = ev(st.e, s, st.ty); if (st.ty) v = coerce(v, st.ty, s);
      if (st.pat.k === 'bind' && !st.pat.sub && !st.pat.r) { s.v.set(st.pat.n, { v, m: st.pat.m, moved: false, ty: st.ty, name: st.pat.n }); continue; }
      if (!match(st.pat, { get: () => v }, s, null)) { if (!st.els) compileErr('refutable pattern in local binding (E0005)', st.line); ev(st.els, s); compileErr('`else` clause of `let...else` does not diverge (E0308)', st.line); }
    }
    return b.last ? ev(b.last, s, hint) : UNIT;
  }
  function bin(e, sc, hint) {
    const op = e.op; if (op === '&&') return cond(e.l, sc) && cond(e.r, sc); if (op === '||') return cond(e.l, sc) || cond(e.r, sc);
    const isC = BP[op] === 5; const l = isC ? peek(e.l, sc) : ev(e.l, sc, op === '<<' || op === '>>' ? hint : hint && (BITS[hint.n] || hint.n === 'f64' || hint.n === 'f32') ? hint : null); const r = isC ? peek(e.r, sc) : ev(e.r, sc); curLine = e.line; return binop(op, l, r, e.line);
  }
  const TR = { '+': 'add', '-': 'sub', '*': 'mul', '/': 'div', '%': 'rem', '&': 'bitand', '|': 'bitor', '^': 'bitxor', '<<': 'shl', '>>': 'shr' };
  function binop(op, l, r, line) {
    const a = strip(l), b = strip(r);
    if (BP[op] === 5) { if (a instanceof Int && b instanceof Int) { if (a.t && b.t && a.t !== b.t) compileErr(`mismatched types: expected \`${a.t}\`, found \`${b.t}\` (E0308)`, line); } if (op === '==') return eq(a, b); if (op === '!=') return !eq(a, b); const c = cmp(a, b); return op === '<' ? c < 0 : op === '>' ? c > 0 : op === '<=' ? c <= 0 : c >= 0; }
    if (a instanceof Int && b instanceof Int) {
      if (op === '<<' || op === '>>') return new Int(bits(op, a.v, b.v, a.t), a.t); if (a.t && b.t && a.t !== b.t) compileErr(`mismatched types: expected \`${a.t}\`, found \`${b.t}\` (E0308)`, line); const t = a.t || b.t;
      if (op === '&' || op === '|' || op === '^') return new Int(bits(op, a.v, b.v), t); const x = arith(op, a.v, b.v); if (x === null) panic(op === '/' ? 'attempt to divide by zero' : 'attempt to calculate the remainder with a divisor of zero'); if (!inRange(x, t)) panic(`attempt to ${{ '+': 'add', '-': 'subtract', '*': 'multiply', '/': 'divide' }[op]} with overflow`); return new Int(x, t);
    }
    if (a instanceof Flt && b instanceof Flt) { const t = a.t || b.t; let x = op === '+' ? a.v + b.v : op === '-' ? a.v - b.v : op === '*' ? a.v * b.v : op === '/' ? a.v / b.v : a.v % b.v; if (t === 'f32') x = Math.fround(x); return new Flt(x, t); }
    if (typeof a === 'boolean' && typeof b === 'boolean') return op === '&' ? a && b : op === '|' ? a || b : a !== b;
    if (a instanceof Str && op === '+') { if (l instanceof Ref) compileErr('cannot add to `&String` (E0369): use format! or clone it', line); if (r instanceof Str) compileErr('mismatched types: expected `&str`, found `String` (E0308): borrow it with &', line); return new Str(a.s + sv(b)); }
    if (typeof a === 'string' && op === '+') compileErr('cannot add `&str` to `&str` (E0369): use format! or a String on the left', line);
    if (a instanceof HMap && a.set) { const h = new HMap(a.sorted, true); const A = a.m, B = b.m; for (const [k, v] of A) if (op === '|' || (op === '&' ? B.has(k) : !B.has(k))) h.m.set(k, v); if (op === '|' || op === '^') for (const [k, v] of B) if (!A.has(k)) h.m.set(k, v); return h; }
    const u = user(a, TR[op]); if (u) return u.call([l instanceof Ref ? l : a, r]);
    compileErr(a instanceof Int || a instanceof Flt ? `cannot ${{ '+': 'add', '-': 'subtract', '*': 'multiply', '/': 'divide', '%': 'calculate the remainder of' }[op] || 'combine'} \`${tyName(a)}\` and \`${tyName(b)}\` (E0277)` : `binary operation \`${op}\` cannot be applied to type \`${tyName(a)}\` (E0369)`, line);
  }
  function cast(v, ty, line) {
    const n = ty.n; if (typeof v === 'boolean') return new Int(v ? 1 : 0, n); if (v instanceof Ch) return n === 'char' ? v : new Int(wrap(v.c.codePointAt(0), n), n);
    if (v instanceof En && v.d) return new Int(v.d.vs.find(x => x.n === v.v).d, n);
    if (v instanceof Int) { if (n === 'f64' || n === 'f32') return new Flt(n === 'f32' ? Math.fround(Number(v.v)) : Number(v.v), n); if (n === 'char') { if (v.t && v.t !== 'u8') compileErr('only `u8` can be cast as `char` (E0604)', line); return new Ch(String.fromCodePoint(Number(v.v))); } if (BITS[n]) return new Int(wrap(v.v, n), n); }
    if (v instanceof Flt) { if (n === 'f64' || n === 'f32') return new Flt(n === 'f32' ? Math.fround(v.v) : v.v, n); if (BITS[n]) { if (Number.isNaN(v.v)) return new Int(0, n); const [lo, hi] = RANGE[n]; if (v.v <= Number(lo)) return new Int(lo, n); if (v.v >= Number(hi)) return new Int(hi, n); return new Int(norm(BigInt(Math.trunc(v.v))), n); } }
    compileErr(`non-primitive cast to \`${n}\` (E0605)`, line);
  }
  function path(e, sc, hint) {
    const p = e.p, last = p[p.length - 1];
    if (p.length === 1) {
      const c = sc.find(last);
      if (c) { if (c.un) compileErr(`used binding \`${last}\` isn't initialized (E0381)`, e.line); if (c.moved) compileErr(`use of moved value: \`${last}\` (E0382)`, e.line); const v = c.v; if (copyable(v)) return dup(v); c.moved = true; return v; }
      const g = G.get(last); if (g) return g.get(e, hint, sc); if (last === 'None') return NONE(); if (last === 'Some') return new Fun(a => SOME(a[0])); if (last === 'Ok') return new Fun(a => OK(a[0])); if (last === 'Err') return new Fun(a => ERR(a[0]));
      if (last === 'drop') return new Fun(() => UNIT); const s = std(last, e, hint, sc); if (s) return s; compileErr(`cannot find value \`${last}\` in this scope (E0425)`, e.line);
    }
    let ty = p[p.length - 2]; if (ty === 'Self') ty = sc.self || ty; const al = aliases.get(ty); let targs = e.ptf || e.tf; if (al && !types.has(ty)) { ty = al.n; targs = al.a; }
    if (e.ty) { const rt = resolveTy(e.ty, sc); ty = rt.n; targs = rt.a; }
    const d = types.get(ty); if (d && d.k === 'enum') { const v = d.vs.find(x => x.n === last); if (v) return variant(d, v); }
    const im = impls.get(ty); if (im && im.has(last)) { const f = im.get(last); return f.konst ? f.get() : f; } if (d && last === 'default') return new Fun(() => dflt({ n: ty, a: [] }, sc)); if (d && last === 'from' && !im) compileErr(`no function or associated item named \`from\` found for \`${ty}\` (E0599)`, e.line);
    if (traits.has(ty)) return new Fun((a, h) => callM(a[0], last, a.slice(1), sc, h, e.line));
    if (d) { const b = impls.get('*'); if (b && b.has(last)) return b.get(last); if (['clone', 'cmp', 'eq', 'partial_cmp', 'to_string'].includes(last)) return new Fun((a, h) => callM(a[0], last, a.slice(1), sc, h, e.line)); compileErr(`no function or associated item named \`${last}\` found for \`${ty}\` (E0599)`, e.line); }
    const g = G.get(last); if (g && (mods.has(ty) || ['crate', 'super', 'self'].includes(ty))) return g.get(e, hint, sc);
    const s = statics(ty, last, targs, hint, sc, e); if (s !== undefined) return s;
    if (hint && last === 'default') return new Fun(() => dflt(hint, sc)); if (g) return g.get(e, hint, sc); unsupported(`\`${p.join('::')}\``, e.line);
  }
  const typed = (f, t) => { f.ptys = t; return f; };
  const variant = (d, v) => v.tuple ? typed(new Fun(a => { if (a.length !== v.tuple.length) compileErr(`this enum variant takes ${v.tuple.length} arguments but ${a.length} were supplied (E0061)`, curLine); return new En(d.name, v.n, a.map((x, i) => coerce(x, v.tuple[i])), null, d); }), v.tuple) : new En(d.name, v.n, [], null, d);
  const REV = { copy: false, clone: true, debug: true, eq: true, ord: true };
  function std(n) { return n === 'Reverse' ? new Fun(a => new Obj('Reverse', { 0: a[0] }, REV)) : null; }
  function statics(ty, n, ta, hint, sc, e) {
    const F = f => new Fun(f), el = ta && ta[0];
    if (BITS[ty]) {
      if (n === 'MAX') return new Int(RANGE[ty][1], ty); if (n === 'MIN') return new Int(RANGE[ty][0], ty); if (n === 'BITS') return new Int(BITS[ty], 'u32');
      if (n === 'from') return F(a => { const v = strip(a[0]); if (v instanceof Str || typeof v === 'string') compileErr(`the trait bound \`${ty}: From<&str>\` is not satisfied (E0277)`, curLine); return cast(v, { n: ty }); }); if (n === 'try_from') return F(a => { const v = strip(a[0]); return inRange(v.v, ty) ? OK(new Int(v.v, ty)) : ERR(new Perr('out of range integral type conversion attempted', 'TryFromIntError(())')); });
      if (n === 'from_str_radix') return F(a => { const s = sv(a[0]).toLowerCase(), r = num(a[1]); let x = 0n; if (!s) return ERR(new Perr('cannot parse integer from empty string', 'ParseIntError { kind: Empty }')); for (const c of s) { const k = parseInt(c, r); if (Number.isNaN(k)) return ERR(new Perr('invalid digit found in string', 'ParseIntError { kind: InvalidDigit }')); x = x * BigInt(r) + BigInt(k); } return inRange(norm(x), ty) ? OK(new Int(norm(x), ty)) : ERR(new Perr('number too large to fit in target type', 'ParseIntError { kind: PosOverflow }')); });
      return F((a, h) => callM(coerce(a[0], a[0] instanceof Int ? { n: ty } : null), n, a.slice(1), sc, h, curLine));
    }
    if (ty === 'f64' || ty === 'f32') { const k = { MAX: Number.MAX_VALUE, MIN: -Number.MAX_VALUE, INFINITY: Infinity, NEG_INFINITY: -Infinity, NAN: NaN, EPSILON: Number.EPSILON }[n]; if (k !== undefined) return new Flt(ty === 'f32' ? { MAX: 3.4028234663852886e38, EPSILON: 1.1920928955078125e-7 }[n] || k : k, ty); if (n === 'from') return F(a => cast(strip(a[0]), { n: ty })); return F((a, h) => callM(coerce(a[0], a[0] instanceof Flt ? { n: ty } : null), n, a.slice(1), sc, h, curLine)); }
    if (ty === 'consts') { const k = { PI: Math.PI, E: Math.E, TAU: 2 * Math.PI, SQRT_2: Math.SQRT2 }[n]; if (k !== undefined) return new Flt(k, 'f64'); }
    switch (ty) {
      case 'String': if (n === 'new') return F(() => new Str('')); if (n === 'with_capacity') return F(() => new Str('')); if (n === 'from') return F(a => { const v = strip(a[0]); return new Str(v instanceof Ch ? v.c : sv(v)); }); if (n === 'from_utf8') return F(a => OK(new Str(dec.decode(new Uint8Array(arr(a[0]).map(x => x.v)))))); if (n === 'from_utf8_lossy') return F(a => new Str(dec.decode(new Uint8Array(arr(a[0]).map(x => x.v))))); if (n === 'from_iter') return F(a => collect(iter(a[0]), { n: 'String', a: [] }, sc)); return F((a, h) => callM(a[0], n, a.slice(1), sc, h, curLine));
      case 'str': return F((a, h) => callM(a[0], n, a.slice(1), sc, h, curLine));
      case 'char': if (n === 'from_digit') return F(a => { const d = num(a[0]), r = num(a[1]); return d < r ? SOME(new Ch(d.toString(r))) : NONE(); }); if (n === 'from_u32') return F(a => { const x = num(a[0]); return x > 0x10ffff || (x >= 0xd800 && x < 0xe000) ? NONE() : SOME(new Ch(String.fromCodePoint(x))); }); if (n === 'from') return F(a => { const v = strip(a[0]); return v instanceof Ch ? v : new Ch(String.fromCodePoint(num(v))); }); return F((a, h) => callM(a[0], n, a.slice(1), sc, h, curLine));
      case 'bool': return F((a, h) => callM(a[0], n, a.slice(1), sc, h, curLine));
      case 'Vec': case 'VecDeque': { const k = ty === 'VecDeque' ? 'deque' : 'Vec'; if (n === 'new' || n === 'with_capacity') return F(a => { const v = new Vec([], k); v.el = el; v.cap = n === 'new' ? 0 : num(a[0]); return v; }); if (n === 'from' || n === 'from_iter') return F(a => { const v = strip(a[0]); if (isStr(v)) unsupported('Vec::from(&str)', curLine); return new Vec(v instanceof Vec || v instanceof Slice ? arr(v).map(clone) : drain(iter(v)), k); }); break; }
      case 'HashMap': case 'BTreeMap': case 'HashSet': case 'BTreeSet': { const mk = () => { const h = new HMap(ty[0] === 'B', ty.endsWith('Set')); if (ta) { h.kt = ta[0]; h.vt = ta[1]; } return h; }; if (n === 'new' || n === 'with_capacity') return F(mk); if (n === 'from' || n === 'from_iter') return F(a => fill(mk(), iter(a[0]))); break; }
      case 'BinaryHeap': if (n === 'new') return F(() => new Heap()); if (n === 'from') return F(a => { const h = new Heap(); h.a = arr(a[0]).slice().sort(cmp); return h; }); break;
      case 'Box': if (n === 'new') return F((a, h) => new Bx(a[0])); if (n === 'from') return F(a => new Bx(a[0])); break;
      case 'Rc': case 'Arc': if (n === 'new') return F(a => new Rc({ v: a[0] })); if (n === 'clone') return F(a => strip0(a[0])); if (n === 'ptr_eq') return F(a => strip0(a[0]).b === strip0(a[1]).b); unsupported(`${ty}::${n}`, curLine); break;
      case 'RefCell': case 'Cell': if (n === 'new') return F(a => new Cell(a[0], ty)); break;
      case 'Some': case 'Option': if (n === 'Some') return F(a => SOME(a[0])); if (n === 'None') return NONE(); return F((a, h) => callM(a[0], n, a.slice(1), sc, h, curLine));
      case 'Result': if (n === 'Ok') return F(a => OK(a[0])); if (n === 'Err') return F(a => ERR(a[0])); return F((a, h) => callM(a[0], n, a.slice(1), sc, h, curLine));
      case 'Ordering': if (['Less', 'Equal', 'Greater'].includes(n)) return new En('Ordering', n, []); unsupported('atomics', curLine); break;
      case 'Default': if (n === 'default') return F((a, h) => dflt(h || hint, sc)); break;
      case 'iter': if (n === 'repeat') return F(a => new It(() => clone(a[0]))); if (n === 'once') return F(a => new It(((d) => () => d ? END : (d = true, a[0]))(false))); if (n === 'empty') return F(() => new It(() => END)); if (n === 'from_fn') return F(a => new It(() => opt(a[0].call([])))); if (n === 'successors') return F(a => { let c = a[0]; return new It(() => { if (c.v === 'None') return END; const x = c.a[0]; c = a[1].call([new Ref({ get: () => x }, false)]); return x; }); }); if (n === 'zip') return F(a => zip(iter(a[0]), iter(a[1]))); break;
      case 'mem': { const R = r => r.p; if (n === 'swap') return F(a => { const x = R(a[0]).get(), y = R(a[1]).get(); R(a[0]).set(y); R(a[1]).set(x); return UNIT; }); if (n === 'replace') return F(a => { const x = R(a[0]).get(); R(a[0]).set(a[1]); return x; }); if (n === 'take') return F(a => { const p = R(a[0]), x = p.get(); p.set(emptyLike(x)); return x; }); if (n === 'drop') return F(() => UNIT); break; }
      case 'cmp': if (n === 'max') return F(a => cmp(a[1], a[0]) >= 0 ? a[1] : a[0]); if (n === 'min') return F(a => cmp(a[1], a[0]) < 0 ? a[1] : a[0]); break;
      case 'ToString': case 'Into': case 'From': case 'Iterator': case 'IntoIterator': case 'Clone': case 'AsRef': return F((a, h) => callM(a[0], n, a.slice(1), sc, h, curLine));
    }
    return undefined;
  }
  const strip0 = v => { while (v instanceof Ref) v = v.p.get(); return v; };
  const emptyLike = x => { if (x instanceof Str) return new Str(''); if (x instanceof Vec) return new Vec([], x.kind); if (x instanceof Int) return new Int(0, x.t); if (x instanceof En && x.name === 'Option') return NONE(); if (x instanceof HMap) return new HMap(x.sorted, x.set); if (x instanceof Flt) return new Flt(0, x.t); if (typeof x === 'boolean') return false; if (x instanceof Obj || (x instanceof En && x.d)) return dflt({ n: x.name, a: [] }); unsupported('mem::take on this type', curLine); };
  const free = new WeakMap();
  const names = b => { if (free.has(b)) return free.get(b); const s = new Set(); const w = x => { if (!x || typeof x !== 'object') return; if (Array.isArray(x)) return x.forEach(w); if (x.k === 'path' && x.p && x.p.length === 1) s.add(x.p[0]); if (x.k === 'macro' && x.a[0] && typeof x.a[0].v === 'string') for (const m of x.a[0].v.matchAll(/\{(\w+)/g)) s.add(m[1]); for (const k in x) if (k !== 'line') w(x[k]); }; w(b); free.set(b, s); return s; };
  function closure(e, sc) {
    let env = sc; if (e.mv) { env = new Scope(top, sc.self); for (const n of names(e.body)) { const c = sc.find(n); if (c && !c.un) { if (c.moved) compileErr(`use of moved value: \`${n}\` (E0382)`, e.line); env.v.set(n, { v: dup(c.v), m: c.m, moved: false, name: n }); if (!copyable(c.v)) c.moved = true; } } }
    return new Fun(a => { if (a.length !== e.params.length) compileErr(`closure takes ${e.params.length} arguments but ${a.length} were supplied (E0057)`, curLine); const s = new Scope(env); e.params.forEach(([p, t], i) => { const v = t ? coerce(a[i], t, sc) : a[i]; if (!match(p, { get: () => v }, s, null)) compileErr('refutable pattern in closure argument (E0005)', e.line); }); return run(e.body, s, e.ret); });
  }
  let retTy = null;
  function run(b, s, ret) { const o = retTy; retTy = ret; if (++depth > 1800) { depth = 0; throw new RustError('panic', 'stack overflow: recursion went too deep', curLine); } try { let v = ev(b, s, ret); return ret ? coerce(v, ret, s) : v; } catch (x) { if (x === RET) { const v = RET.v; return ret ? coerce(v, ret, s) : v; } throw x; } finally { depth--; retTy = o; } }
  function mkFn(d, self) {
    const f = new Fun((a, h) => {
      const s = new Scope(top, self); let i = 0; const need = d.params.length + (d.self ? 1 : 0); if (a.length !== need) compileErr(`this function takes ${need} argument${need === 1 ? '' : 's'} but ${a.length} ${a.length === 1 ? 'was' : 'were'} supplied (E0061)`, curLine);
      if (d.self) { let v = a[i++]; if (!d.self.r) { v = v instanceof Ref && !(v.p.get() instanceof Ref) ? v.p.get() : v; } s.v.set('self', { v, m: d.self.m, moved: false, name: 'self' }); }
      for (const [p, t] of d.params) { const v = d.g.includes(t.n) ? a[i++] : coerce(a[i++], t, s); if (p.k === 'bind' && !p.sub) s.v.set(p.n, { v, m: p.m, moved: false, name: p.n, ty: d.g.includes(t.n) ? null : t }); else if (!match(p, { get: () => v }, s, null)) compileErr('refutable pattern in function argument (E0005)', d.line); }
      const r = d.ret && !d.g.includes(d.ret.n) ? d.ret : d.ret ? { n: '_', a: [] } : { n: '(', a: [] }; if (!d.body) unsupported('a method without a body', d.line); return run(d.body, s, r);
    }, d.name); f.decl = d; return f;
  }
  function callE(e, sc, hint) {
    if (e.f.k === 'path' && e.f.p.length === 1 && e.f.p[0] === 'drop' && !G.has('drop')) { ev(e.a[0], sc); return UNIT; }
    const f = strip(e.f.k === 'path' && e.f.p.length === 1 && sc.find(e.f.p[0]) ? place(e.f, sc).get() : e.f.k === 'path' ? path(e.f, sc, hint) : peek(e.f, sc)); if (!(f instanceof Fun)) compileErr(`expected function, found \`${tyName(f)}\` (E0618)`, e.line);
    const d = f.decl, off = d && d.self ? 1 : 0; let h1 = null; if (e.f.k === 'path') { const l = e.f.p.at(-1); if (hint && hint.a && ((l === 'Some' && hint.n === 'Option') || (l === 'Ok' && hint.n === 'Result') || (l === 'new' && hint.n === 'Box'))) h1 = hint.a[0]; else if (l === 'Err' && hint && hint.n === 'Result' && hint.a) h1 = hint.a[1]; }
    const a = e.a.map((x, i) => ev(x, sc, d && d.params[i - off] ? d.params[i - off][1] : f.ptys ? f.ptys[i] : h1)); curLine = e.line; return f.call(a, hint);
  }
  function structLit(e, sc) {
    let n = e.p[e.p.length - 1]; if (n === 'Self') n = sc.self; const al = aliases.get(n); if (al) n = al.n; let d = types.get(n), vr = null, fs;
    if (e.p.length > 1 || !d) { const g = variantOf(e.p); const en = g && types.get(g[0] === 'Self' ? sc.self : g[0]); if (en && en.k === 'enum') { vr = en.vs.find(x => x.n === g[1]); if (!vr) compileErr(`no variant named \`${g[1]}\` found for enum \`${g[0]}\` (E0599)`, e.line); d = en; } }
    if (!d) compileErr(`cannot find struct \`${n}\` in this scope (E0422)`, e.line); fs = vr ? vr.fields : d.fields || (d.tuple || []).map((t, i) => [String(i), t]);
    const f = {}, given = new Map(); for (const [k, x] of e.f) { const t = fs.find(y => y[0] === k); if (!t) compileErr(`struct \`${n}\` has no field named \`${k}\` (E0560)`, e.line); given.set(k, coerce(ev(x, sc, t[1]), t[1], sc)); }
    const b = e.base ? strip(peek(e.base, sc)) : null; const miss = fs.filter(([k]) => !given.has(k)); if (!b && miss.length) compileErr(`missing field${miss.length > 1 ? 's' : ''} ${miss.map(x => '`' + x[0] + '`').join(', ')} in initializer of \`${n}\` (E0063)`, e.line);
    for (const [k] of fs) f[k] = given.has(k) ? given.get(k) : copyable(b.f[k]) ? dup(b.f[k]) : b.f[k]; return vr ? new En(d.name, vr.n, [], f, d) : new Obj(d.name, f, d);
  }
  function macro(e, sc) {
    const F = (a, n) => format(a, n || e.named, sc, e.line); const msg = i => e.a.length > i ? ': ' + F(e.a.slice(i)) : '';
    switch (e.n) {
      case 'println': { const t = F(e.a) + '\n'; out += t; lim(); return UNIT; } case 'print': { const t = F(e.a); out += t; lim(); return UNIT; } case 'eprintln': case 'eprint': if (e.a.length) F(e.a); return UNIT; case 'format': return new Str(F(e.a));
      case 'panic': panic(e.a.length ? F(e.a) : 'explicit panic'); break; case 'todo': panic('not yet implemented' + msg(0)); break; case 'unimplemented': panic('not implemented' + msg(0)); break; case 'unreachable': panic('internal error: entered unreachable code' + msg(0)); break;
      case 'write': case 'writeln': { const t = strip(peek(e.a[0], sc)), s = F(e.a.slice(1)) + (e.n === 'writeln' ? '\n' : ''); if (t instanceof Fmt || t instanceof Str) t.s += s; else unsupported('write! to this target', e.line); return OK(UNIT); }
      case 'assert': case 'debug_assert': { if (!cond(e.a[0], sc)) panic(e.a.length > 1 ? F(e.a.slice(1)) : 'assertion failed'); return UNIT; }
      case 'assert_eq': case 'assert_ne': case 'debug_assert_eq': { const l = peek(e.a[0], sc), r = peek(e.a[1], sc), ne = e.n === 'assert_ne'; curLine = e.line; if (eq(l, r) === ne) panic(`assertion \`left ${ne ? '!=' : '=='} right\` failed${msg(2)}\n  left: ${debug(l, {})}\n right: ${debug(r, {})}`); return UNIT; }
    }
    unsupported(`${e.n}!`, e.line);
  }
  const lim = () => { if (out.length > 2e5) throw new RustError('timeout', 'stopped: too much output', curLine); };

  /* ---------- iterators ---------- */
  const opt = o => { o = strip(o); return o.v === 'None' ? END : o.a[0]; }, toOpt = x => x === END ? NONE() : SOME(x);
  const drain = it => { const a = []; for (;;) { const x = it.next(); if (x === END) return a; a.push(x); if (a.length > 3e6) throw new RustError('timeout', 'stopped: the iterator never ends', curLine); tick(); } };
  const ofA = a => { let i = 0; const it = new It(() => i < a.length ? a[i++] : END); it.back = () => { const r = a.slice(i).reverse(); i = a.length; return r; }; it.len = () => a.length - i; return it; };
  const refs = (src, lo, hi, m) => { let i = lo, j = hi; const mk = k => { const v = src.a[k]; return new Ref({ get: () => src.a[k], set: x => { src.a[k] = x; } }, m); }; const it = new It(() => i < j ? mk(i++) : END); it.back = () => { const r = []; for (let k = j - 1; k >= i; k--) r.push(mk(k)); i = j; return r; }; it.nb = () => i < j ? mk(--j) : END; it.len = () => j - i; return it; };
  const zip = (a, b) => new It(() => { const x = a.next(); if (x === END) return END; const y = b.next(); return y === END ? END : new Tup([x, y]); });
  const seqV = v => v instanceof Slice ? [v.src, v.lo, v.hi] : [v, 0, v.a.length];
  function iter(v) {
    if (v instanceof It) return v;
    if (v instanceof Rng) { if (v.it) return v.it; const lo = v.lo, hi = v.hi; if (lo instanceof Ch) { let c = lo.c.codePointAt(0); const h = hi.c.codePointAt(0) + (v.inc ? 1 : 0); return ofA(Array.from({ length: Math.max(0, h - c) }, (_, i) => new Ch(String.fromCodePoint(c + i)))); } if (!(lo instanceof Int)) compileErr('this range is not an iterator (E0277)', curLine); let i = lo.v, h = hi ? (v.inc ? arith('+', hi.v, 1) : hi.v) : Infinity; const t = lo.t; const big = typeof i === 'bigint' || typeof h === 'bigint'; const it = new It(() => { if (i < h) { const x = new Int(i, t); i = big ? arith('+', i, 1) : i + 1; return x; } return END; }); it.nb = () => { if (i < h) { h = big ? arith('-', h, 1) : h - 1; return new Int(h, t); } return END; }; it.rev = () => new It(it.nb); it.len = () => Math.max(0, Number(h) - Number(i)); return it; }
    if (v instanceof Ref) { const m = v.m, x = strip(v); if (x instanceof Vec || x instanceof Slice) return refs(...seqV(x), m); if (x instanceof HMap) return mapIter(x, m); if (x instanceof It) return x; if (x instanceof Rng) { x.it = iter(x); return x.it; } if (user(x, 'next')) return uit(x); const u = user(x, 'into_iter'); if (u) return iter(u.call([v])); if (x instanceof En && x.name === 'Option') return iter(callM(v, 'iter', [], top)); compileErr(`\`&${tyName(x)}\` is not an iterator (E0277)`, curLine); }
    if (v instanceof Slice) return refs(v.src, v.lo, v.hi, true); if (v instanceof Vec) return ofA(v.a.slice()); if (v instanceof HMap) return ofA(entries(v).map(e => v.set ? e[0] : new Tup(e))); if (v instanceof Heap) return ofA(v.a.slice()); if (v instanceof En && (v.name === 'Option' || v.name === 'Result')) return ofA(v.v === 'Some' || v.v === 'Ok' ? [v.a[0]] : []); if (v instanceof Bx) return iter(v.v);
    if (v instanceof Obj || v instanceof En) { if (user(v, 'next')) return uit(v); const u = user(v, 'into_iter'); if (u) return iter(u.call([v])); } compileErr(`\`${tyName(v)}\` is not an iterator (E0277)`, curLine);
  }
  const uit = x => { const f = user(x, 'next'); return new It(() => opt(f.call([new Ref({ get: () => x }, true)]))); };
  const mapIter = (h, m) => ofA(entries(h).map(e => h.set ? new Ref({ get: () => e[0] }, false) : new Tup([new Ref({ get: () => e[0] }, false), new Ref({ get: () => e[1], set: v => { e[1] = v; } }, m)])));
  const fill = (h, it) => { for (;;) { const x = it.next(); if (x === END) return h; if (h.set) { const k = key(x); if (!h.m.has(k)) h.m.set(k, [h.kt ? coerce(x, h.kt) : x]); } else { const k = key(x.a[0]), o = h.m.get(k); if (o) o[1] = x.a[1]; else h.m.set(k, [h.kt ? coerce(x.a[0], h.kt) : x.a[0], h.vt ? coerce(x.a[1], h.vt) : x.a[1]]); } tick(); } };
  function collect(it, ty, sc) {
    ty = resolveTy(ty, sc); if (!ty || ty.n === '_' || ty.n === 'impl') { const w = new Vec(drain(it)); if (!ty) w.pend = true; return w; }
    switch (ty.n) {
      case 'Vec': case 'VecDeque': { const v = new Vec(drain(it), ty.n === 'Vec' ? 'Vec' : 'deque'); return coerce(v, ty, sc); } case 'String': return new Str(drain(it).map(x => { x = strip(x); return x instanceof Ch ? x.c : sv(x); }).join('')); case 'Box': return ty.a[0].n === '[' ? new Bx(new Vec(drain(it))) : unsupported('this collect target', curLine);
      case 'HashMap': case 'BTreeMap': case 'HashSet': case 'BTreeSet': { const h = new HMap(ty.n[0] === 'B', ty.n.endsWith('Set')); if (ty.a.length) { h.kt = ty.a[0]; h.vt = ty.a[1]; } return fill(h, it); } case 'BinaryHeap': { const h = new Heap(); h.a = drain(it).sort(cmp); return h; }
      case 'Result': case 'Option': { let bad = null; const r = collect(new It(() => { const x = it.next(); if (x === END) return END; const o = strip(x); if (o.v === 'Ok' || o.v === 'Some') return o.a[0]; bad = o; return END; }), ty.a[0], sc); return bad ? (bad.v === 'None' ? NONE() : ERR(ty.a[1] ? into(bad.a[0], ty.a[1], sc) : bad.a[0])) : ty.n === 'Result' ? OK(r) : SOME(r); }
    }
    unsupported(`collecting into ${ty.n}`, curLine);
  }
  function iterM(it, n, a, sc, hint, tf) {
    const f = a[0], C = (...x) => f.call(x), R = x => new Ref({ get: () => x }, false), truth = x => strip(x) === true, N = nx => new It(nx);
    switch (n) {
      case 'iter': case 'into_iter': case 'by_ref': case 'fuse': return it;
      case 'next': return toOpt(it.next()); case 'next_back': if (it.nb) return toOpt(it.nb()); { const r = it.back ? it.back() : drain(it).reverse(); const x = r.length ? r[0] : END; const rest = r.slice(1).reverse(); let i = 0; const z = ofA(rest); it.next = z.next; it.back = z.back; return toOpt(x); }
      case 'map': { const r = N(() => { const x = it.next(); return x === END ? END : C(x); }); if (it.len) r.len = it.len; if (it.nb) r.nb = () => { const x = it.nb(); return x === END ? END : C(x); }; return r; }
      case 'filter': return N(() => { for (;;) { const x = it.next(); if (x === END || truth(C(R(x)))) return x; tick(); } });
      case 'filter_map': return N(() => { for (;;) { const x = it.next(); if (x === END) return END; const y = opt(C(x)); if (y !== END) return y; tick(); } });
      case 'find_map': for (;;) { const x = it.next(); if (x === END) return NONE(); const y = C(x); if (strip(y).v === 'Some') return y; }
      case 'enumerate': { let i = 0; return N(() => { const x = it.next(); return x === END ? END : new Tup([US(i++), x]); }); }
      case 'zip': return zip(it, iter(f)); case 'chain': { const b = iter(f); let d = false; return N(() => { if (!d) { const x = it.next(); if (x !== END) return x; d = true; } return b.next(); }); }
      case 'take': { let k = num(f); return N(() => k > 0 ? (k--, it.next()) : END); } case 'skip': { let k = num(f), d = false; return N(() => { if (!d) { d = true; while (k-- > 0) if (it.next() === END) return END; } return it.next(); }); }
      case 'step_by': { const k = num(f); let first = true; return N(() => { if (first) { first = false; return it.next(); } for (let i = 1; i < k; i++) if (it.next() === END) return END; return it.next(); }); }
      case 'take_while': { let d = false; return N(() => { if (d) return END; const x = it.next(); if (x === END || !truth(C(R(x)))) { d = true; return END; } return x; }); } case 'skip_while': { let d = false; return N(() => { for (;;) { const x = it.next(); if (x === END || d || !truth(C(R(x)))) { d = true; return x; } } }); } case 'map_while': return N(() => { const x = it.next(); return x === END ? END : opt(C(x)); });
      case 'inspect': return N(() => { const x = it.next(); if (x !== END) C(R(x)); return x; }); case 'cloned': case 'copied': { const r = N(() => { const x = it.next(); return x === END ? END : x instanceof Ref ? clone(x.p.get()) : x; }); if (it.nb) r.nb = () => { const x = it.nb(); return x === END ? END : clone(strip(x)); }; return r; }
      case 'rev': if (it.rev) return it.rev(); { let z = null; const r = N(() => { if (!z) z = ofA(it.back ? it.back() : drain(it).reverse()); return z.next(); }); r.nb = () => it.next(); return r; }
      case 'flat_map': case 'flatten': { let c = null; return N(() => { for (;;) { if (c) { const x = c.next(); if (x !== END) return x; } const y = it.next(); if (y === END) return END; c = iter(n === 'flatten' ? y : C(y)); } }); }
      case 'peekable': { let b = []; const r = N(() => b.length ? b.shift() : it.next()); r.peek = () => { if (!b.length) b.push(it.next()); return b[0]; }; return r; } case 'peek': { if (!it.peek) compileErr('no method named `peek` found (E0599): call .peekable() first', curLine); const x = it.peek(); return x === END ? NONE() : SOME(R(x)); } case 'next_if': { const x = it.peek(); return x !== END && truth(C(R(x))) ? SOME(it.next()) : NONE(); } case 'next_if_eq': { const x = it.peek(); return x !== END && eq(x, f) ? SOME(it.next()) : NONE(); }
      case 'cycle': { const s = []; let i = 0, d = false; return N(() => { if (!d) { const x = it.next(); if (x !== END) { s.push(x); return clone(x); } d = true; } return s.length ? clone(s[i++ % s.length]) : END; }); }
      case 'scan': { let st = a[0]; const pl = { get: () => st, set: v => { st = v; } }; return N(() => { const x = it.next(); return x === END ? END : opt(a[1].call([new Ref(pl, true), x])); }); }
      case 'sum': case 'product': { const t = (tf && tf[0]) || hint; let s = null; for (;;) { const x = it.next(); if (x === END) break; const v = strip(x); s = s === null ? v : binop(n === 'sum' ? '+' : '*', s, v, curLine); tick(); } if (s === null) { const z = n === 'sum' ? 0 : 1; return t && (t.n === 'f64' || t.n === 'f32') ? new Flt(z, t.n) : new Int(z, t && BITS[t.n] ? t.n : null); } return t && t.n !== '_' ? coerce(s, t, sc) : s; }
      case 'count': { let c = 0; while (it.next() !== END) { c++; tick(); } return US(c); } case 'last': { let l = END; for (;;) { const x = it.next(); if (x === END) return toOpt(l); l = x; tick(); } } case 'nth': { let k = num(f), x; do x = it.next(); while (k-- > 0 && x !== END); return toOpt(x); } case 'len': return US(it.len ? it.len() : unsupported('len on this iterator', curLine));
      case 'fold': { let s = a[0]; for (;;) { const x = it.next(); if (x === END) return s; s = a[1].call([s, x]); tick(); } } case 'try_fold': { let s = a[0]; for (;;) { const x = it.next(); if (x === END) return hint && hint.n === 'Result' ? OK(s) : SOME(s); const r = a[1].call([s, x]); if (r.v === 'None' || r.v === 'Err') return r; s = r.a[0]; } } case 'reduce': { let s = it.next(); if (s === END) return NONE(); for (;;) { const x = it.next(); if (x === END) return SOME(s); s = C(s, x); } } case 'for_each': for (;;) { const x = it.next(); if (x === END) return UNIT; C(x); tick(); }
      case 'any': for (;;) { const x = it.next(); if (x === END) return false; if (truth(C(x))) return true; tick(); } case 'all': for (;;) { const x = it.next(); if (x === END) return true; if (!truth(C(x))) return false; tick(); } case 'find': for (;;) { const x = it.next(); if (x === END) return NONE(); if (truth(C(R(x)))) return SOME(x); tick(); } case 'position': for (let i = 0; ; i++) { const x = it.next(); if (x === END) return NONE(); if (truth(C(x))) return SOME(US(i)); tick(); }
      case 'max': case 'min': case 'max_by_key': case 'min_by_key': case 'max_by': case 'min_by': { const mx = n.startsWith('max'); let b = END, bk; for (;;) { const x = it.next(); if (x === END) return toOpt(b); const k = n.endsWith('key') ? C(R(x)) : x; if (b === END) { b = x; bk = k; continue; } const c = n.endsWith('_by') ? ({ Less: -1, Equal: 0, Greater: 1 })[C(R(x), R(b)).v] : cmp(k, bk); if (mx ? c >= 0 : c < 0) { b = x; bk = k; } tick(); } }
      case 'collect': return collect(it, (tf && tf[0]) || hint, sc); case 'partition': { const x = new Vec([]), y = new Vec([]); for (;;) { const v = it.next(); if (v === END) return new Tup([x, y]); (truth(C(R(v))) ? x : y).a.push(v); } } case 'unzip': { const x = [], y = []; for (;;) { const v = it.next(); if (v === END) return new Tup([new Vec(x), new Vec(y)]); x.push(v.a[0]); y.push(v.a[1]); } }
      case 'eq': return eqA(drain(it), drain(iter(f))); case 'rposition': { const z = drain(it); for (let i = z.length - 1; i >= 0; i--) if (truth(C(z[i]))) return SOME(US(i)); return NONE(); } case 'array_chunks': unsupported('array_chunks', curLine);
    } return undefined;
  }

  /* ---------- methods ---------- */
  const MUTS = new Set('push push_str pop insert remove clear truncate sort sort_by sort_by_key sort_unstable sort_unstable_by dedup reverse swap extend retain drain append push_front push_back pop_front pop_back iter_mut entry get_mut last_mut first_mut swap_remove resize insert_str take replace as_mut get_or_insert_with fill rotate_left rotate_right split_off next peek make_ascii_uppercase make_ascii_lowercase values_mut split_at_mut'.split(' '));
  const CONSUME = new Set('into_iter unwrap expect into into_bytes unwrap_or unwrap_or_else unwrap_or_default ok err into_boxed_str into_inner into_keys into_values into_sorted_vec ok_or ok_or_else and_then map_err'.split(' '));
  function method(e, sc, hint) {
    const n = e.n, p = place(e.e, sc), raw = p.get(); let v = raw, holder = p;
    if (n === 'clone') { if (raw instanceof Ref && raw.p.get() instanceof Ref) return raw.p.get(); return clone(strip0(raw)); }
    const base = strip(raw); const u = user(base, n); let hs = null;
    if (u && !u.konst) {
      const d = u.decl; if (d && d.self) { const own = raw instanceof Ref || raw instanceof Bx || raw instanceof Rc ? derefPlace(raw) : { get: p.get, set: p.set }; if (d.self.r) { if (d.self.m) { if (raw instanceof Ref) { if (raw.m === false) compileErr('cannot borrow as mutable: it is behind a `&` reference (E0596)', e.line); } else needMut(p, 'borrow', e.line); } hs = new Ref(own, d.self.m); } else { if (!(raw instanceof Ref) && !copyable(base)) { if (p.cell) p.cell.moved = true; } else if (raw instanceof Ref && !copyable(base) && !(base instanceof It)) compileErr('cannot move out of a reference (E0507)', e.line); hs = copyable(base) ? dup(base) : base; } }
      else compileErr(`this is an associated function, not a method (E0599): call it as ${tyName(base)}::${n}(..)`, e.line);
      const a = e.a.map((x, i) => ev(x, sc, d.params[i] && d.params[i][1])); curLine = e.line; return u.call([hs, ...a], hint);
    }
    if (base instanceof Obj && base.f[n] instanceof Fun) compileErr(`no method named \`${n}\` found (E0599): call the field with (${'self'}.${n})(..)`, e.line);
    const mutates = MUTS.has(n) && !(base instanceof Cell) && !((n === 'replace') && isStr(base)) && !((n === 'take') && (base instanceof It || base instanceof Rng)) && !(n === 'peek' && base instanceof Heap) && !(n === 'swap' && base instanceof Cell); if (mutates && !(raw instanceof Slice) && !(base instanceof Rng && !p.cell)) { if (raw instanceof Ref) { if (raw.m === false && !(base instanceof It)) compileErr(`cannot borrow \`${p.n || '*'}\` as mutable, as it is behind a \`&\` reference (E0596)`, e.line); } else needMut(p, 'borrow', e.line); }
    if (CONSUME.has(n) && !(raw instanceof Ref) && p.cell && !copyable(raw) && !(raw instanceof It && n !== 'into_iter')) p.cell.moved = true;
    const h2 = n === 'unwrap' || n === 'expect' || n === 'unwrap_or' || n === 'unwrap_or_default' || n === 'unwrap_or_else' ? null : null; let recv = raw;
    if (hint && ['unwrap', 'expect', 'unwrap_or', 'unwrap_or_else', 'unwrap_or_default', 'ok', 'map_err', 'ok_or', 'ok_or_else'].includes(n) && e.e.k === 'method' && e.e.k !== 'path' && raw instanceof Pend) { const h = n === 'ok' ? (hint.a && hint.a[0]) : n === 'map_err' || n === 'ok_or' || n === 'ok_or_else' ? hint.a && hint.a[0] : hint; recv = raw.go(h); } else if (raw instanceof Pend) recv = raw.go(null, n, e);
    const el = strip(recv); const eh = el instanceof Vec && el.el ? el.el : null; const a = e.a.map(x => ev(x, sc, null)); if (eh && ['push', 'push_back', 'push_front'].includes(n)) a[0] = coerce(a[0], eh, sc); curLine = e.line; const pp = p; return callM(recv, n, a, sc, hint, e.line, e.tf, pp);
  }
  const derefPlace = r => { let pl = null; while (r instanceof Ref || r instanceof Bx || r instanceof Rc) { const c = r; pl = c instanceof Ref ? c.p : c instanceof Bx ? { get: () => c.v, set: x => { c.v = x; } } : { get: () => c.b.v, set: x => { c.b.v = x; } }; r = pl.get(); } return pl; };
  class Pend { constructor(s) { this.s = s; } go(h) { return parse(this.s, h); } }
  function parse(s, ty) {
    const n = ty && ty.n; const PI = k => ERR(new Perr({ Empty: 'cannot parse integer from empty string', InvalidDigit: 'invalid digit found in string', PosOverflow: 'number too large to fit in target type', NegOverflow: 'number too small to fit in target type' }[k], `ParseIntError { kind: ${k} }`, 'ParseIntError'));
    if (!n || BITS[n] || n === '_') { if (s === '') return PI('Empty'); if (!/^[+-]?\d+$/.test(s) || (n && n[0] === 'u' && s[0] === '-')) return PI('InvalidDigit'); const v = norm(BigInt(s.replace(/^\+/, ''))); const t = BITS[n] ? n : null; if (!inRange(v, t || 'i32') && t) return PI(v > 0 ? 'PosOverflow' : 'NegOverflow'); return OK(new Int(v, t)); }
    if (n === 'f64' || n === 'f32') return /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$|^[+-]?(inf|nan|infinity)$/i.test(s) ? OK(new Flt(n === 'f32' ? Math.fround(parseFloat(s)) : /inf/i.test(s) ? (s[0] === '-' ? -Infinity : Infinity) : parseFloat(s), n)) : ERR(new Perr(s === '' ? 'cannot parse float from empty string' : 'invalid float literal', `ParseFloatError { kind: ${s === '' ? 'Empty' : 'Invalid'} }`, 'ParseFloatError'));
    if (n === 'bool') return s === 'true' || s === 'false' ? OK(s === 'true') : ERR(new Perr('provided string was not `true` or `false`', 'ParseBoolError', 'ParseBoolError')); if (n === 'char') return [...s].length === 1 ? OK(new Ch(s)) : ERR(new Perr(s ? 'too many characters in string' : 'cannot parse char from empty string', 'CharTryFromError', 'ParseCharError')); if (n === 'String') return OK(new Str(s));
    const u = impls.get(n); if (u && u.has('from_str')) return u.get('from_str').call([s]); compileErr(`the trait bound \`${n}: FromStr\` is not satisfied (E0277)`, curLine);
  }
  function into(v, ty, sc) {
    ty = resolveTy(ty, sc); const s = strip(v); if (!ty) unsupported('into() without a known target type', curLine); const n = ty.n; if (n === tyName(s) && !(n === 'str')) return v; if (n === 'String') return new Str(s instanceof Ch ? s.c : sv(s)); if (n === 'f64' || n === 'f32' || BITS[n]) return cast(s, ty); if (n === 'Box') return isStr(s) ? new Bx(new Perr(sv(s), JSON.stringify(sv(s)))) : v instanceof Bx ? v : new Bx(s); if (n === 'Option') return SOME(v); if (/^(Hash|BTree)(Map|Set)$|^VecDeque$|^BinaryHeap$/.test(n)) return collect(iter(v), ty, sc); if (n === 'Vec' && s instanceof Vec) return new Vec(s.a, 'Vec'); if (n === '&' || n === '_' || n === 'impl') return v;
    const u = impls.get(n); if (u) { const k = u.get('from@' + (s instanceof Perr ? s.name : tyName(s))) || u.get('from'); if (k) return k.call([v]); } if (types.has(n)) compileErr(`the trait bound \`${n}: From<${tyName(s)}>\` is not satisfied (E0277)`, curLine); return v;
  }
  function callM(recv, n, a, sc, hint, line, tf, pl) {
    const v = strip(recv); if (v instanceof Pend) return callM(v.go(null), n, a, sc, hint, line, tf); const u = user(v, n); if (u && !u.konst) return u.call([u.decl && u.decl.self && !u.decl.self.r ? v : recv instanceof Ref ? recv : new Ref({ get: () => v, set() { } }, true), ...a], hint);
    let r; const no = () => compileErr(`no method named \`${n}\` found for \`${tyName(v) === '(' ? 'tuple' : tyName(v)}\` (E0599), or this browser runner does not know it`, line);
    switch (n) {
      case 'to_string': return new Str(display(v, {})); case 'to_owned': return isStr(v) ? new Str(sv(v)) : v instanceof Slice ? new Vec(arr(v).map(clone)) : clone(v); case 'clone': return clone(v); case 'into': case 'try_into': if (n === 'try_into') { const t = hint && (hint.n === 'Result' ? hint.a[0] : hint); if (v instanceof Int && t && BITS[t.n]) return inRange(v.v, t.n) ? OK(new Int(v.v, t.n)) : ERR(new Perr('out of range integral type conversion attempted', 'TryFromIntError(())')); if (v instanceof Int) return new PendInto(v); unsupported('try_into for this type', line); } return into(recv, hint, sc);
      case 'borrow': case 'as_ref': case 'as_deref': if (!(v instanceof Cell) && !(v instanceof En)) return recv; break; case 'eq': if (!(v instanceof It)) return eq(v, a[0]); break; case 'ne': return !eq(v, a[0]); case 'cmp': return ORD(cmp(v, a[0])); case 'partial_cmp': { const c = cmp(v, a[0]); return Number.isNaN(c) ? NONE() : SOME(ORD(c)); } case 'max': case 'min': if (v instanceof Int || v instanceof Flt || isStr(v) || v instanceof Ch || v instanceof Obj) { const b = like(a[0], v); if (v instanceof Flt) return new Flt(Number.isNaN(v.v) ? b.v : Number.isNaN(b.v) ? v.v : Math[n](v.v, b.v), v.t || b.t); const c = cmp(b, v); const w = v instanceof Int && !v.t && b.t ? new Int(v.v, b.t) : v; return n === 'max' ? (c >= 0 ? b : w) : (c < 0 ? b : w); } break; case 'clamp': return cmp(v, a[0]) < 0 ? like(a[0], v) : cmp(v, a[1]) > 0 ? like(a[1], v) : v;
      case 'fmt': { const f = strip(a[0]); f.s += v instanceof Obj || v instanceof En ? debug(v, f.sp) : display(v, f.sp); return OK(UNIT); }
    }
    if (v instanceof PendInto) { return callM(v.go(hint), n, a, sc, hint, line); }
    if (v instanceof Int) r = intM(v, n, a, line); else if (v instanceof Flt) r = fltM(v, n, a); else if (isStr(v)) r = strM(v, n, a, sc, hint, tf, recv); else if (v instanceof Ch) r = chM(v, n, a);
    else if (typeof v === 'boolean') { if (n === 'then') r = v ? SOME(a[0].call([])) : NONE(); if (n === 'then_some') r = v ? SOME(a[0]) : NONE(); }
    else if (v instanceof En && v.name === 'Option') r = optM(v, n, a, sc, hint, recv, pl); else if (v instanceof En && v.name === 'Result') r = resM(v, n, a, sc, hint, recv);
    else if (v instanceof En && v.name === 'Ordering') { if (n === 'reverse') r = ORD({ Less: 1, Equal: 0, Greater: -1 }[v.v]); if (n === 'then') r = v.v === 'Equal' ? a[0] : v; if (n === 'then_with') r = v.v === 'Equal' ? a[0].call([]) : v; if (/^is_/.test(n)) { const k = v.v; r = { is_lt: k === 'Less', is_gt: k === 'Greater', is_eq: k === 'Equal', is_le: k !== 'Greater', is_ge: k !== 'Less', is_ne: k !== 'Equal' }[n]; } }
    else if (v instanceof Vec || v instanceof Slice) r = vecM(v, n, a, sc, hint, recv, tf); else if (v instanceof HMap) r = mapM(v, n, a, sc, hint, recv); else if (v instanceof It) r = iterM(v, n, a, sc, hint, tf);
    else if (v instanceof Heap) { if (n === 'push') { let i = v.a.length; while (i > 0 && cmp(v.a[i - 1], a[0]) > 0) i--; v.a.splice(i, 0, a[0]); r = UNIT; } if (n === 'pop') r = v.a.length ? SOME(v.a.pop()) : NONE(); if (n === 'peek') r = v.a.length ? SOME(new Ref({ get: () => v.a[v.a.length - 1] }, false)) : NONE(); if (n === 'len') r = US(v.a.length); if (n === 'is_empty') r = !v.a.length; if (n === 'into_sorted_vec') r = new Vec(v.a); }
    else if (v instanceof Rng) { if (n === 'contains') { const x = a[0]; r = (!v.lo || cmp(x, v.lo) >= 0) && (!v.hi || (v.inc ? cmp(x, v.hi) <= 0 : cmp(x, v.hi) < 0)); } else if (n === 'start' || n === 'end') r = new Ref({ get: () => n === 'start' ? v.lo : v.hi }, false); else if (n === 'is_empty') r = !(v.inc ? cmp(v.lo, v.hi) <= 0 : cmp(v.lo, v.hi) < 0); else { if (!v.it) v.it = iter(v); r = iterM(v.it, n, a, sc, hint, tf); if (r === v.it || r instanceof It) delete v.it; } }
    else if (v instanceof Cell) { const pl = { get: () => v.v, set: x => { v.v = x; } }; if (n === 'borrow') r = new Ref(pl, false); if (n === 'borrow_mut' || n === 'get_mut') r = new Ref(pl, true); if (n === 'get') r = dup(v.v); if (n === 'set') { v.v = like(a[0], v.v); r = UNIT; } if (n === 'replace') { r = v.v; v.v = a[0]; } if (n === 'take') { r = v.v; v.v = emptyLike(v.v); } if (n === 'into_inner') r = v.v; }
    else if (v instanceof Fmt) { if (n === 'write_str') { v.s += sv(a[0]); r = OK(UNIT); } if (n === 'write_char') { v.s += a[0].c; r = OK(UNIT); } if (n === 'pad') { v.s += display(sv(a[0]), v.sp); r = OK(UNIT); } if (n === 'alternate') r = !!v.sp.alt; if (n === 'debug_struct' || n === 'debug_list' || n === 'debug_tuple') unsupported('Formatter helpers', line); }
    else if (v instanceof Entry) r = entryM(v, n, a, sc);
    else if ((v instanceof Obj || v instanceof En) && user(v, 'next')) r = iterM(uit(v), n, a, sc, hint, tf);
    if (r === undefined) no(); return r;
  }
  class PendInto { constructor(v) { this.v = v; } go(h) { const t = h && BITS[h.n] ? h.n : null; if (!t) unsupported('try_into without a known type', curLine); return inRange(this.v.v, t) ? OK(new Int(this.v.v, t)) : ERR(new Perr('out of range integral type conversion attempted', 'TryFromIntError(())')); } }
  function powI(b, e) { return norm(BigInt(b) ** BigInt(e)); }
  function intM(v, n, a, line) {
    const t = v.t || (a[0] instanceof Int && a[0].t !== 'u32' && a[0].t) || 'i32', I = x => new Int(x, v.t || t), x = v.v, y = a[0] !== undefined ? strip(a[0]) : null, b = y && y.v; if (y && !v.t && !['pow'].includes(n) && y.t) v = new Int(v.v, y.t);
    let m = /^(checked|wrapping|saturating|overflowing)_(add|sub|mul|div|rem|pow|neg|shl|shr|abs|add_signed)$/.exec(n);
    if (m) { const k = m[1], o = m[2]; let r = o === 'pow' ? powI(x, b) : o === 'neg' ? arith('-', 0, x) : o === 'abs' ? (x < 0 ? arith('-', 0, x) : x) : o === 'shl' ? bits('<<', x, Number(b) % BITS[t], t) : o === 'shr' ? bits('>>', x, Number(b) % BITS[t], t) : arith({ add: '+', add_signed: '+', sub: '-', mul: '*', div: '/', rem: '%' }[o], x, b); if (r === null) { if (k === 'checked') return NONE(); panic('attempt to divide by zero'); } const ok = inRange(r, t); return k === 'checked' ? (ok ? SOME(I(r)) : NONE()) : k === 'wrapping' ? I(wrap(r, t)) : k === 'saturating' ? I(ok ? r : r < 0 ? RANGE[t][0] : RANGE[t][1]) : new Tup([I(wrap(r, t)), !ok]); }
    const big = () => BigInt.asUintN(BITS[t], BigInt(x));
    switch (n) {
      case 'pow': { const r = powI(x, b); if (!inRange(r, t)) panic('attempt to multiply with overflow'); return I(r); } case 'abs': return I(x < 0 ? -x : x); case 'signum': return I(x > 0 ? 1 : x < 0 ? -1 : 0); case 'abs_diff': { const d = arith('-', x, b); return new Int(d < 0 ? -d : d, t.replace('i', 'u').replace('usuze', 'usize')); } case 'unsigned_abs': return new Int(x < 0 ? -x : x, t.replace(/^i/, 'u')); case 'is_positive': return x > 0; case 'is_negative': return x < 0;
      case 'rem_euclid': { if (b == 0) panic('attempt to calculate the remainder with a divisor of zero'); let r = arith('%', x, b); if (r < 0) r = arith('+', r, b < 0 ? -b : b); return I(r); } case 'div_euclid': { const q = arith('/', x, b), r = arith('%', x, b); return I(r < 0 ? arith(b > 0 ? '-' : '+', q, 1) : q); } case 'div_ceil': { const q = arith('/', x, b); return I(arith('%', x, b) > 0 ? arith('+', q, 1) : q); } case 'isqrt': { let r = BigInt(Math.floor(Math.sqrt(Number(x)))); const X = BigInt(x); while (r * r > X) r--; while ((r + 1n) * (r + 1n) <= X) r++; return I(norm(r)); } case 'is_multiple_of': return b == 0 ? x == 0 : arith('%', x, b) == 0;
      case 'count_ones': return new Int(big().toString(2).replace(/0/g, '').length, 'u32'); case 'count_zeros': return new Int(BITS[t] - big().toString(2).replace(/0/g, '').length, 'u32'); case 'leading_zeros': return new Int(x == 0 ? BITS[t] : BITS[t] - big().toString(2).length, 'u32'); case 'trailing_zeros': return new Int(x == 0 ? BITS[t] : /0*$/.exec(big().toString(2))[0].length, 'u32'); case 'is_power_of_two': return x > 0 && big().toString(2).lastIndexOf('1') === 0; case 'next_power_of_two': { let p = 1n; while (p < BigInt(x)) p *= 2n; return I(norm(p)); } case 'ilog2': return new Int(big().toString(2).length - 1, 'u32'); case 'ilog10': return new Int(String(x).length - 1, 'u32'); case 'swap_bytes': case 'to_be_bytes': return undefined; case 'rotate_left': case 'rotate_right': { const w = BITS[t], k = Number(b) % w, B = big(), s = n === 'rotate_left' ? k : (w - k) % w; return I(wrap(norm((B << BigInt(s)) | (B >> BigInt(w - s))), t)); }
    }
    if (t === 'u8' && (/^is_ascii|^to_ascii/.test(n))) { const r = chM(new Ch(String.fromCharCode(x)), n, a); return r instanceof Ch ? I(r.c.charCodeAt(0)) : r; } return undefined;
  }
  function fltM(v, n, a) {
    const F = x => new Flt(v.t === 'f32' ? Math.fround(x) : x, v.t), x = v.v, y = a[0] !== undefined ? strip(a[0]) : null, b = y && Number(y.v);
    if (['sqrt', 'floor', 'ceil', 'trunc', 'sin', 'cos', 'tan', 'abs', 'exp', 'log10', 'log2', 'cbrt', 'asin', 'acos', 'atan', 'tanh', 'sinh', 'cosh'].includes(n)) return F(Math[n](x));
    switch (n) { case 'round': return F(Math.sign(x) * Math.round(Math.abs(x))); case 'powi': case 'powf': return F(x ** b); case 'ln': return F(Math.log(x)); case 'log': return F(Math.log(x) / Math.log(b)); case 'hypot': return F(Math.hypot(x, b)); case 'atan2': return F(Math.atan2(x, b)); case 'fract': return F(x - Math.trunc(x)); case 'signum': return F(Object.is(x, -0) ? -1 : x < 0 ? -1 : 1); case 'mul_add': return F(x * b + strip(a[1]).v); case 'recip': return F(1 / x); case 'to_radians': return F(x * (Math.PI / 180)); case 'to_degrees': return F(x * (180 / Math.PI)); case 'is_nan': return Number.isNaN(x); case 'is_finite': return isFinite(x); case 'is_infinite': return Math.abs(x) === Infinity; case 'is_sign_negative': return x < 0 || Object.is(x, -0); case 'total_cmp': return ORD(x < b ? -1 : x > b ? 1 : 0); case 'rem_euclid': { const r = x % b; return F(r < 0 ? r + Math.abs(b) : r); } }
    return undefined;
  }
  function chM(v, n, a) {
    const c = v.c, k = c.codePointAt(0), as = k < 128;
    switch (n) {
      case 'is_alphabetic': return /\p{Alphabetic}/u.test(c); case 'is_numeric': return /\p{N}/u.test(c); case 'is_alphanumeric': return /[\p{Alphabetic}\p{N}]/u.test(c); case 'is_whitespace': return /\s/.test(c); case 'is_uppercase': return /\p{Uppercase}/u.test(c); case 'is_lowercase': return /\p{Lowercase}/u.test(c); case 'is_control': return /\p{Cc}/u.test(c); case 'is_ascii': return as; case 'is_ascii_digit': return /[0-9]/.test(c); case 'is_ascii_alphabetic': return /[A-Za-z]/.test(c); case 'is_ascii_alphanumeric': return /[A-Za-z0-9]/.test(c); case 'is_ascii_uppercase': return /[A-Z]/.test(c); case 'is_ascii_lowercase': return /[a-z]/.test(c); case 'is_ascii_punctuation': return as && /[!-\/:-@\[-`{-~]/.test(c); case 'is_ascii_whitespace': return /[ \t\n\r\f]/.test(c); case 'is_ascii_hexdigit': return /[0-9a-fA-F]/.test(c);
      case 'to_digit': { const r = num(a[0]); const d = /[0-9a-zA-Z]/.test(c) ? parseInt(c, 36) : 99; return d < r ? SOME(new Int(d, 'u32')) : NONE(); } case 'is_digit': { const d = /[0-9a-zA-Z]/.test(c) ? parseInt(c, 36) : 99; return d < num(a[0]); } case 'to_ascii_uppercase': return as ? new Ch(c.toUpperCase()) : v; case 'to_ascii_lowercase': return as ? new Ch(c.toLowerCase()) : v; case 'eq_ignore_ascii_case': return c.toLowerCase() === strip(a[0]).c.toLowerCase(); case 'to_uppercase': case 'to_lowercase': { const s = n === 'to_uppercase' ? c.toUpperCase() : c.toLowerCase(); const it = ofA([...s].map(x => new Ch(x))); it.str = s; return it; } case 'len_utf8': return US(blen(c));
    } return undefined;
  }
  const matcher = p => { p = strip(p); if (isStr(p)) { const s = sv(p); return { find: (h, f) => { const i = h.indexOf(s, f); return i < 0 ? null : [i, i + s.length]; } }; } const t = p instanceof Ch ? c => c === p.c : p instanceof Fun ? c => strip(p.call([new Ch(c)])) === true : (l => c => l.includes(c))(arr(p).map(x => strip(x).c)); return { t, find: (h, f) => { for (let i = f; i < h.length;) { const c = String.fromCodePoint(h.codePointAt(i)); if (t(c)) return [i, i + c.length]; i += c.length; } return null; } }; };
  const splitS = (s, p, lim) => { const m = matcher(p), o = []; let i = 0, f = 0; while (o.length + 1 < lim) { const r = m.find(s, f); if (!r) break; if (r[1] === r[0]) unsupported('splitting on an empty string', curLine); o.push(s.slice(i, r[0])); i = f = r[1]; } o.push(s.slice(i)); return o; };
  function strM(v, n, a, sc, hint, tf, recv) {
    const s = sv(v), own = v instanceof Str, L = x => ofA(x);
    switch (n) {
      case 'len': return US(blen(s)); case 'is_empty': return s === ''; case 'as_str': case 'as_mut_str': return s; case 'chars': return L([...s].map(c => new Ch(c))); case 'char_indices': { let i = 0; return L([...s].map(c => { const t = new Tup([US(i), new Ch(c)]); i += blen(c); return t; })); } case 'bytes': return L([...enc.encode(s)].map(b => new Int(b, 'u8'))); case 'as_bytes': case 'into_bytes': { const w = new Vec([...enc.encode(s)].map(b => new Int(b, 'u8')), n === 'into_bytes' ? 'Vec' : 'arr'); return n === 'into_bytes' ? w : new Slice(w, 0, w.a.length); }
      case 'split_whitespace': case 'split_ascii_whitespace': return L(s.split(/\s+/).filter(Boolean)); case 'lines': { const l = s.split(/\r?\n/); if (l[l.length - 1] === '') l.pop(); return L(l); } case 'split': return L(splitS(s, a[0], Infinity)); case 'splitn': return L(splitS(s, a[1], num(a[0]))); case 'rsplit': return L(splitS(s, a[0], Infinity).reverse()); case 'split_terminator': { const l = splitS(s, a[0], Infinity); if (l.at(-1) === '') l.pop(); return L(l); } case 'split_once': { const r = matcher(a[0]).find(s, 0); return r ? SOME(new Tup([s.slice(0, r[0]), s.slice(r[1])])) : NONE(); } case 'rsplit_once': { const l = splitS(s, a[0], Infinity); if (l.length < 2) return NONE(); const z = l.at(-1); const m = matcher(a[0]); let r = null, f = 0, q; while ((q = m.find(s, f))) { r = q; f = q[1]; } return SOME(new Tup([s.slice(0, r[0]), z])); }
      case 'split_at': { const k = num(a[0]); return new Tup([bslice(s, 0, k), bslice(s, k, blen(s))]); } case 'trim': return s.trim(); case 'trim_start': return s.trimStart(); case 'trim_end': return s.trimEnd(); case 'trim_matches': case 'trim_start_matches': case 'trim_end_matches': { const m = matcher(a[0]); let x = s; if (!m.t) { const p = sv(a[0]); if (n !== 'trim_end_matches') while (p && x.startsWith(p)) x = x.slice(p.length); if (n === 'trim_end_matches') while (p && x.endsWith(p)) x = x.slice(0, -p.length); return x; } let c = [...s]; if (n !== 'trim_end_matches') while (c.length && m.t(c[0])) c.shift(); if (n !== 'trim_start_matches') while (c.length && m.t(c.at(-1))) c.pop(); return c.join(''); }
      case 'to_uppercase': return new Str(s.toUpperCase()); case 'to_lowercase': return new Str(s.toLowerCase()); case 'to_ascii_uppercase': return new Str(s.replace(/[a-z]/g, c => c.toUpperCase())); case 'to_ascii_lowercase': return new Str(s.replace(/[A-Z]/g, c => c.toLowerCase())); case 'eq_ignore_ascii_case': return s.toLowerCase() === sv(a[0]).toLowerCase(); case 'contains': return !!matcher(a[0]).find(s, 0) || (isStr(strip(a[0])) && sv(a[0]) === ''); case 'starts_with': { const m = matcher(a[0]); return m.t ? s !== '' && m.t([...s][0]) : s.startsWith(sv(a[0])); } case 'ends_with': { const m = matcher(a[0]); return m.t ? s !== '' && m.t([...s].at(-1)) : s.endsWith(sv(a[0])); } case 'strip_prefix': { const p = strip(a[0]), q = p instanceof Ch ? p.c : sv(p); return s.startsWith(q) ? SOME(s.slice(q.length)) : NONE(); } case 'strip_suffix': { const p = strip(a[0]), q = p instanceof Ch ? p.c : sv(p); return s.endsWith(q) ? SOME(s.slice(0, s.length - q.length)) : NONE(); }
      case 'find': { const r = matcher(a[0]).find(s, 0); return r ? SOME(US(blen(s.slice(0, r[0])))) : NONE(); } case 'rfind': { const m = matcher(a[0]); let r = null, f = 0, q; while ((q = m.find(s, f))) { r = q; f = q[0] + 1; } return r ? SOME(US(blen(s.slice(0, r[0])))) : NONE(); } case 'matches': { const m = matcher(a[0]), o = []; let f = 0, q; while ((q = m.find(s, f))) { o.push(s.slice(...q)); f = q[1]; } return L(o); } case 'replace': { const l = splitS(s, a[0], Infinity); return new Str(l.join(sv(a[1]))); } case 'replacen': return new Str(splitS(s, a[0], num(a[2]) + 1).join(sv(a[1]))); case 'repeat': return new Str(s.repeat(num(a[0]))); case 'get': { const i = strip(a[0]); const [x, y] = bounds(i, blen(s)); try { return SOME(bslice(s, x, y)); } catch (e) { return NONE(); } } case 'is_char_boundary': { const i = num(a[0]), b = enc.encode(s); return i === b.length || (i < b.length && (b[i] & 0xc0) !== 0x80); } case 'concat': return new Str(s);
      case 'parse': if (tf) return parse(s, resolveTy(tf[0], sc)); if (hint && hint.n === 'Result') return parse(s, resolveTy(hint.a[0], sc)); return new Pend(s); case 'capacity': unsupported('capacity', curLine); break; case 'is_ascii': return /^[\0-\x7f]*$/.test(s);
    }
    if (own) switch (n) {
      case 'push': { const c = strip(a[0]); if (!(c instanceof Ch)) compileErr(`mismatched types: expected \`char\`, found \`${tyName(c)}\` (E0308)`, curLine); v.s += c.c; return UNIT; } case 'push_str': v.s += sv(a[0]); if (a[0] instanceof Str) compileErr('mismatched types: expected `&str`, found `String` (E0308)', curLine); return UNIT; case 'pop': { const c = [...s]; if (!c.length) return NONE(); const x = c.pop(); v.s = c.join(''); return SOME(new Ch(x)); } case 'clear': v.s = ''; return UNIT; case 'truncate': v.s = bslice(s, 0, Math.min(num(a[0]), blen(s))); return UNIT; case 'insert': { const i = num(a[0]); v.s = bslice(s, 0, i) + a[1].c + bslice(s, i, blen(s)); return UNIT; } case 'insert_str': { const i = num(a[0]); v.s = bslice(s, 0, i) + sv(a[1]) + bslice(s, i, blen(s)); return UNIT; } case 'remove': { const i = num(a[0]), t = bslice(s, i, blen(s)), c = [...t][0]; v.s = bslice(s, 0, i) + t.slice(c.length); return new Ch(c); } case 'retain': v.s = [...s].filter(c => strip(a[0].call([new Ch(c)])) === true).join(''); return UNIT; case 'extend': { for (const x of drain(iter(a[0]))) { const y = strip(x); v.s += y instanceof Ch ? y.c : sv(y); } return UNIT; }
    } return undefined;
  }
  function optM(v, n, a, sc, hint, recv, pl) {
    const s = v.v === 'Some', f = a[0], x = v.a[0], byRef = new Ref({ get: () => v.a[0], set: y => { v.a[0] = y; } }, !(recv instanceof Ref) || recv.m); const setTo = w => { v.v = w.v; v.a = w.a; };
    switch (n) {
      case 'is_some': return s; case 'is_none': return !s; case 'is_some_and': return s && strip(f.call([x])) === true; case 'is_none_or': return !s || strip(f.call([x])) === true; case 'unwrap': if (!s) panic('called `Option::unwrap()` on a `None` value'); return x; case 'expect': if (!s) panic(sv(f)); return x; case 'unwrap_or': return s ? like(x, f) : f; case 'unwrap_or_else': return s ? x : f.call([]); case 'unwrap_or_default': return s ? x : hint ? dflt(hint, sc) : unsupported('unwrap_or_default without a known type', curLine); case 'map': return s ? SOME(f.call([x])) : NONE(); case 'map_or': return s ? a[1].call([x]) : f; case 'map_or_else': return s ? a[1].call([x]) : f.call([]); case 'and_then': return s ? f.call([x]) : NONE(); case 'and': return s ? f : NONE(); case 'or': return s ? v : f; case 'or_else': return s ? v : f.call([]); case 'xor': return s !== (f.v === 'Some') ? (s ? v : f) : NONE(); case 'filter': return s && strip(f.call([byRef])) === true ? v : NONE(); case 'ok_or': return s ? OK(x) : ERR(f); case 'ok_or_else': return s ? OK(x) : ERR(f.call([]));
      case 'as_ref': return s ? SOME(new Ref(byRef.p, false)) : NONE(); case 'as_mut': return s ? SOME(new Ref(byRef.p, true)) : NONE(); case 'as_deref': return s ? SOME(isStr(strip(x)) ? sv(x) : new Ref({ get: () => strip(x) }, false)) : NONE(); case 'as_deref_mut': return s ? SOME(new Ref(derefPlace(byRef), true)) : NONE(); case 'cloned': case 'copied': return s ? SOME(clone(strip(x))) : NONE(); case 'take': { const o = new En('Option', v.v, v.a); setTo(NONE()); return o; } case 'replace': { const o = new En('Option', v.v, v.a); setTo(SOME(f)); return o; } case 'insert': setTo(SOME(f)); return new Ref({ get: () => v.a[0], set: y => { v.a[0] = y; } }, true); case 'get_or_insert_with': if (!s) setTo(SOME(f.call([]))); return new Ref({ get: () => v.a[0], set: y => { v.a[0] = y; } }, true); case 'zip': return s && f.v === 'Some' ? SOME(new Tup([x, f.a[0]])) : NONE(); case 'iter': return ofA(s ? [new Ref(byRef.p, false)] : []); case 'into_iter': return ofA(s ? [x] : []); case 'flatten': return s ? x : NONE(); case 'inspect': if (s) f.call([byRef]); return v;
    } return undefined;
  }
  function resM(v, n, a, sc, hint, recv) {
    const ok = v.v === 'Ok', x = v.a[0], f = a[0], pl = { get: () => v.a[0], set: y => { v.a[0] = y; } };
    switch (n) { case 'is_ok': return ok; case 'is_err': return !ok; case 'is_ok_and': return ok && strip(f.call([x])) === true; case 'unwrap': if (!ok) panic('called `Result::unwrap()` on an `Err` value: ' + debug(x, {})); return x; case 'expect': if (!ok) panic(sv(f) + ': ' + debug(x, {})); return x; case 'unwrap_err': case 'expect_err': if (ok) panic('called `Result::unwrap_err()` on an `Ok` value: ' + debug(x, {})); return x; case 'unwrap_or': return ok ? like(x, f) : f; case 'unwrap_or_else': return ok ? x : f.call([x]); case 'unwrap_or_default': return ok ? x : hint ? dflt(hint, sc) : unsupported('unwrap_or_default without a known type', curLine); case 'map': return ok ? OK(f.call([x])) : v; case 'map_err': return ok ? v : ERR(f.call([x])); case 'map_or': return ok ? a[1].call([x]) : f; case 'map_or_else': return ok ? a[1].call([x]) : f.call([x]); case 'and_then': return ok ? f.call([x]) : v; case 'or_else': return ok ? v : f.call([x]); case 'and': return ok ? f : v; case 'or': return ok ? v : f; case 'ok': return ok ? SOME(x) : NONE(); case 'err': return ok ? NONE() : SOME(x); case 'as_ref': return new En('Result', v.v, [new Ref(pl, false)]); case 'as_mut': return new En('Result', v.v, [new Ref(pl, true)]); case 'iter': case 'into_iter': return ofA(ok ? [x] : []); }
    return undefined;
  }
  function vecM(v, n, a, sc, hint, recv, tf) {
    const [src, lo, hi] = seqV(v), A = src.a, len = hi - lo, S = v instanceof Slice, mut = recv instanceof Ref ? recv.m : true, el = (k, m) => new Ref({ get: () => A[k], set: x => { A[k] = x; } }, m), f = a[0]; const own = v instanceof Vec && v.kind !== 'arr';
    const put = arrNew => { for (let i = 0; i < arrNew.length; i++) A[lo + i] = arrNew[i]; }; const sorter = c => { const s = A.slice(lo, hi); s.sort(c); put(s); return UNIT; }; const R = x => new Ref({ get: () => x }, false); const ordN = o => ({ Less: -1, Equal: 0, Greater: 1 })[strip(o).v]; const sub = (x, y) => new Slice(src, lo + x, lo + y); const adapt = x => { if (A.length && x instanceof Int && A[0] instanceof Int && A[0].t && !x.t) return new Int(x.v, A[0].t); if (A.length && x instanceof Int && x.t && A[0] instanceof Int && !A[0].t) for (let i = 0; i < A.length; i++) A[i] = new Int(A[i].v, x.t); return x; };
    switch (n) {
      case 'len': return US(len); case 'is_empty': return !len; case 'iter': return refs(src, lo, hi, false); case 'iter_mut': return refs(src, lo, hi, true); case 'into_iter': return recv instanceof Ref || S ? iter(recv instanceof Ref ? recv : v) : ofA(A.slice()); case 'as_slice': return sub(0, len); case 'as_mut_slice': return sub(0, len); case 'to_vec': return new Vec(A.slice(lo, hi).map(clone)); case 'into_boxed_slice': return new Bx(v); case 'get': { const i = strip(f); if (i instanceof Rng) { const [x, y] = bounds(i, len); return x <= y && y <= len ? SOME(sub(x, y)) : NONE(); } const k = Number(i.v); return k < len ? SOME(el(lo + k, false)) : NONE(); } case 'get_mut': { const k = num(f); return k < len ? SOME(el(lo + k, true)) : NONE(); } case 'first': case 'front': return len ? SOME(el(lo, false)) : NONE(); case 'last': case 'back': return len ? SOME(el(hi - 1, false)) : NONE(); case 'last_mut': case 'back_mut': return len ? SOME(el(hi - 1, true)) : NONE(); case 'first_mut': case 'front_mut': return len ? SOME(el(lo, true)) : NONE();
      case 'contains': { for (let i = lo; i < hi; i++) if (eq(A[i], f)) return true; return false; } case 'starts_with': { const b = arr(f); return b.length <= len && b.every((x, i) => eq(x, A[lo + i])); } case 'ends_with': { const b = arr(f); return b.length <= len && b.every((x, i) => eq(x, A[hi - b.length + i])); } case 'join': case 'concat': { const p = A.slice(lo, hi).map(strip); if (!len || isStr(p[0])) return new Str(p.map(sv).join(n === 'join' ? sv(f) : '')); if (n === 'concat') return new Vec(p.flatMap(x => arr(x).map(clone))); return undefined; } case 'sort': case 'sort_unstable': return sorter(cmp); case 'sort_by': case 'sort_unstable_by': return sorter((x, y) => ordN(f.call([R(x), R(y)]))); case 'sort_by_key': case 'sort_unstable_by_key': case 'sort_by_cached_key': return sorter((x, y) => cmp(f.call([R(x)]), f.call([R(y)]))); case 'is_sorted': { for (let i = lo + 1; i < hi; i++) if (cmp(A[i - 1], A[i]) > 0) return false; return true; } case 'reverse': put(A.slice(lo, hi).reverse()); return UNIT; case 'swap': { const x = num(f), y = num(a[1]); for (const k of [x, y]) if (k >= len) panic(`index out of bounds: the len is ${len} but the index is ${k}`); const t = A[lo + x]; A[lo + x] = A[lo + y]; A[lo + y] = t; return UNIT; } case 'fill': for (let i = lo; i < hi; i++) A[i] = clone(f); return UNIT; case 'rotate_left': case 'rotate_right': { let k = num(f); if (n === 'rotate_right') k = len - k; const s = A.slice(lo, hi); put([...s.slice(k), ...s.slice(0, k)]); return UNIT; }
      case 'windows': { const k = num(f); let i = 0; return new It(() => i + k <= len ? sub(i, i++ + k) : END); } case 'chunks': { const k = num(f); let i = 0; return new It(() => { if (i >= len) return END; const s = sub(i, Math.min(len, i + k)); i += k; return s; }); } case 'chunks_exact': { const k = num(f); let i = 0; return new It(() => { if (i + k > len) return END; const s = sub(i, i + k); i += k; return s; }); } case 'split_at': case 'split_at_mut': { const k = num(f); if (k > len) panic('mid > len'); return new Tup([sub(0, k), sub(k, len)]); } case 'split_first': return len ? SOME(new Tup([el(lo, false), sub(1, len)])) : NONE(); case 'split_last': return len ? SOME(new Tup([el(hi - 1, false), sub(0, len - 1)])) : NONE(); case 'binary_search': { let x = 0, y = len; while (x < y) { const m = (x + y) >> 1, c = cmp(A[lo + m], f); if (c === 0) return OK(US(m)); if (c < 0) x = m + 1; else y = m; } return ERR(US(x)); } case 'repeat': { const o = []; for (let i = num(f); i > 0; i--) o.push(...A.slice(lo, hi).map(clone)); return new Vec(o); } case 'copy_from_slice': case 'clone_from_slice': put(arr(f).map(clone)); return UNIT; case 'partition_point': { let x = 0; while (x < len && strip(f.call([el(lo + x, false)])) === true) x++; return US(x); } case 'map': if (v.kind === 'arr') return new Vec(A.map(x => f.call([x])), 'arr'); return undefined; case 'split': { const o = []; let s = 0; for (let i = 0; i < len; i++) if (strip(f.call([el(lo + i)])) === true) { o.push(sub(s, i)); s = i + 1; } o.push(sub(s, len)); return ofA(o); } case 'as_ptr': unsupported('raw pointers', curLine);
    }
    if (own) switch (n) {
      case 'push': case 'push_back': A.push(adapt(f)); return UNIT; case 'pop': case 'pop_back': return A.length ? SOME(A.pop()) : NONE(); case 'push_front': A.unshift(adapt(f)); return UNIT; case 'pop_front': return A.length ? SOME(A.shift()) : NONE(); case 'insert': { const k = num(f); if (k > len) panic(`insertion index (is ${k}) should be <= len (is ${len})`); A.splice(k, 0, adapt(a[1])); return UNIT; } case 'remove': { const k = num(f); if (v.kind === 'deque') return k < len ? SOME(A.splice(k, 1)[0]) : NONE(); if (k >= len) panic(`removal index (is ${k}) should be < len (is ${len})`); return A.splice(k, 1)[0]; } case 'swap_remove': { const k = num(f); if (k >= len) panic(`swap_remove index (is ${k}) should be < len (is ${len})`); const x = A[k], y = A.pop(); if (k < A.length) A[k] = y; return x; } case 'clear': A.length = 0; return UNIT; case 'truncate': A.length = Math.min(A.length, num(f)); return UNIT; case 'extend': { for (const x of drain(iter(f))) A.push(x instanceof Ref ? clone(strip(x)) : x); return UNIT; } case 'extend_from_slice': A.push(...arr(f).map(clone)); return UNIT; case 'append': { const o = strip(f); A.push(...o.a); o.a.length = 0; return UNIT; } case 'retain': { const k = A.filter((x, i) => strip(f.call([el(i, false)])) === true); A.length = 0; A.push(...k); return UNIT; } case 'dedup': { const k = A.filter((x, i) => !i || !eq(A[i - 1], x)); A.length = 0; A.push(...k); return UNIT; } case 'dedup_by_key': { const ks = A.map(x => f.call([R(x)])); const k = A.filter((x, i) => !i || !eq(ks[i - 1], ks[i])); A.length = 0; A.push(...k); return UNIT; } case 'drain': { const [x, y] = bounds(strip(f), len); if (y > len) panic(`range end index ${y} out of range for slice of length ${len}`); return ofA(A.splice(x, y - x)); } case 'resize': { const k = num(f); while (A.length < k) A.push(clone(a[1])); A.length = k; return UNIT; } case 'split_off': return new Vec(A.splice(num(f))); case 'capacity': case 'reserve': case 'shrink_to_fit': unsupported('capacity', curLine);
    } return undefined;
  }
  class Entry { constructor(h, k) { this.h = h; this.k = k; } }
  function entryM(e, n, a, sc) { const id = key(e.k), h = e.h; let s = h.m.get(id); const R = () => new Ref({ get: () => s[1], set: x => { s[1] = x; } }, true); const mk = v => { s = [e.k, h.vt ? coerce(v, h.vt, sc) : v]; h.m.set(id, s); }; if (n === 'or_insert') { if (!s) mk(a[0]); return R(); } if (n === 'or_insert_with') { if (!s) mk(a[0].call([])); return R(); } if (n === 'or_default') { if (!s) { mk(h.vt && h.vt.n !== '_' ? dflt(h.vt, sc) : unsupported('or_default without a declared value type: write the map type, such as HashMap<String, Vec<i32>>', curLine)); } return R(); } if (n === 'and_modify') { if (s) a[0].call([R()]); return e; } return undefined; }
  function mapM(h, n, a, sc, hint, recv) {
    const f = a[0], K = f !== undefined && !(f instanceof Fun) && !(strip(f) instanceof HMap) && !(f instanceof It) && !(strip(f) instanceof Vec && n === 'extend') && n !== 'extend' && n !== 'range' ? key(f) : null, e = K !== null ? h.m.get(K) : null; const kr = x => new Ref({ get: () => x[0] }, false), vr = (x, m) => new Ref({ get: () => x[1], set: y => { x[1] = y; } }, m); const mk = p => { const o = new HMap(h.sorted, true); for (const [k, v] of h.m) if (p(k)) o.m.set(k, v); return o; };
    switch (n) {
      case 'len': return US(h.m.size); case 'is_empty': return !h.m.size; case 'clear': h.m.clear(); return UNIT; case 'contains_key': case 'contains': return !!e; case 'iter': case 'iter_mut': return mapIter(h, n === 'iter_mut'); case 'into_iter': return recv instanceof Ref ? mapIter(h, recv.m) : iter(h); case 'extend': fill(h, iter(f)); return UNIT; case 'remove': h.m.delete(K); return h.set ? !!e : e ? SOME(e[1]) : NONE(); case 'retain': for (const [k, x] of [...h.m]) if (strip(h.set ? f.call([kr(x)]) : f.call([kr(x), vr(x, true)])) !== true) h.m.delete(k); return UNIT; case 'drain': { const z = iter(h); h.m = new Map(); return z; }
      case 'first': case 'first_key_value': case 'last': case 'last_key_value': case 'pop_first': case 'pop_last': { const z = entries(h); if (!z.length) return NONE(); const x = n.includes('first') ? z[0] : z.at(-1); if (n.startsWith('pop')) { h.m.delete(key(x[0])); return SOME(h.set ? x[0] : new Tup(x)); } return SOME(h.set ? kr(x) : new Tup([kr(x), vr(x)])); } case 'range': { const r = strip(f); return ofA(entries(h).filter(x => (!r.lo || cmp(x[0], r.lo) >= 0) && (!r.hi || (r.inc ? cmp(x[0], r.hi) <= 0 : cmp(x[0], r.hi) < 0))).map(x => h.set ? kr(x) : new Tup([kr(x), vr(x, false)]))); }
    }
    if (h.set) { const o = f && strip(f); switch (n) { case 'insert': if (e) return false; h.m.set(K, [f]); return true; case 'get': return e ? SOME(kr(e)) : NONE(); case 'union': return ofA([...h.m.values(), ...[...o.m].filter(([k]) => !h.m.has(k)).map(x => x[1])].sort(h.sorted ? (x, y) => cmp(x[0], y[0]) : () => 0).map(kr)); case 'intersection': return mapIter(mk(k => o.m.has(k))); case 'difference': return mapIter(mk(k => !o.m.has(k))); case 'symmetric_difference': return ofA([...mk(k => !o.m.has(k)).m.values(), ...[...o.m].filter(([k]) => !h.m.has(k)).map(x => x[1])].sort(h.sorted ? (x, y) => cmp(x[0], y[0]) : () => 0).map(kr)); case 'is_subset': return [...h.m.keys()].every(k => o.m.has(k)); case 'is_superset': return [...o.m.keys()].every(k => h.m.has(k)); case 'is_disjoint': return ![...h.m.keys()].some(k => o.m.has(k)); case 'take': h.m.delete(K); return e ? SOME(e[0]) : NONE(); } return undefined; }
    switch (n) { case 'insert': { const v = h.vt ? coerce(a[1], h.vt, sc) : a[1]; if (e) { const old = e[1]; e[1] = v; return SOME(old); } h.m.set(K, [h.kt ? coerce(f, h.kt, sc) : f, v]); return NONE(); } case 'get': return e ? SOME(vr(e, false)) : NONE(); case 'get_mut': return e ? SOME(vr(e, true)) : NONE(); case 'get_or_insert_with': return undefined; case 'entry': return new Entry(h, f); case 'keys': return ofA(entries(h).map(kr)); case 'values': return ofA(entries(h).map(x => vr(x, false))); case 'values_mut': return ofA(entries(h).map(x => vr(x, true))); case 'into_keys': return ofA(entries(h).map(x => x[0])); case 'into_values': return ofA(entries(h).map(x => x[1])); case 'get_key_value': return e ? SOME(new Tup([kr(e), vr(e)])) : NONE(); } return undefined;
  }
  const oldDisplay = display; display = function (v, sp) { const s = strip(v); return s instanceof It && s.str !== undefined ? pad(s.str, sp, '<') : oldDisplay(v, sp); };

  /* ---------- items ---------- */
  const mods = new Set();
  function load(list) {
    for (const it of list) {
      if (it.k === 'struct' || it.k === 'enum') { const d = it.derive; it.copy = /\bCopy\b/.test(d); it.clone = /\bClone\b/.test(d); it.debug = /\bDebug\b/.test(d); it.eq = /\bPartialEq\b/.test(d); it.ord = /\bPartialOrd\b/.test(d); types.set(it.name, it); if (it.k === 'struct') { if (it.tuple) { const mk = new Fun(a => { if (a.length !== it.tuple.length) compileErr(`this struct takes ${it.tuple.length} arguments but ${a.length} were supplied (E0061)`, curLine); const f = {}; a.forEach((x, i) => f[i] = coerce(x, it.tuple[i])); return new Obj(it.name, f, it); }); mk.ptys = it.tuple; G.set(it.name, { get: () => mk }); } else if (!it.fields) G.set(it.name, { get: () => new Obj(it.name, {}, it) }); } }
      else if (it.k === 'mod') { mods.add(it.name); load(it.items); } else if (it.k === 'alias') aliases.set(it.name, it.ty);
      else if (it.k === 'fn') { const f = mkFn(it, null); G.set(it.name, { get: () => f }); }
      else if (it.k === 'const') { let v; const c = { konst: true, get: () => { if (v === undefined) v = coerce(ev(it.e, top, it.ty), it.ty, top); return copyable(v) ? dup(v) : v; } }; G.set(it.name, c); }
      else if (it.k === 'trait') traits.set(it.name, it);
    }
    for (const it of list) if (it.k === 'use') for (const p of it.paths) { const l = p[p.length - 1], par = p[p.length - 2]; const d = types.get(par === 'Self' ? '' : par); if (d && d.k === 'enum') for (const v of d.vs) if (l === '*' || l === v.n) G.set(l === '*' ? v.n : p.as, { variant: [d.name, v.n], get: () => variant(d, v) }); if (l !== '*' && p.as !== l) { if (G.has(l)) G.set(p.as, G.get(l)); else aliases.set(p.as, { n: l, a: [] }); } if (['thread', 'mpsc', 'Mutex', 'RwLock', 'env', 'fs', 'io', 'stdin', 'Weak', 'PhantomData', 'time', 'Instant', 'Duration', 'process'].some(x => l === x) && p[0] === 'std') unsupported(`std::${p.slice(1).join('::')}`, 1); if (!['std', 'core', 'crate', 'self', 'super'].includes(p[0]) && !mods.has(p[0]) && !types.has(p[0])) unsupported(`the external crate \`${p[0]}\``, 1); if (['Sum', 'Product', 'Any'].includes(l)) unsupported(l, 1); }
    for (const it of list) if (it.k === 'impl') {
      const ty = resolveTy(it.ty, null); let n = it.g.includes(ty.n) ? '*' : ty.n; if (n === '&') n = ty.a[0].n; if (n === 'impl') unsupported('impl on a trait object', it.line); if (!impls.has(n)) impls.set(n, new Map()); const m = impls.get(n), self = n === '*' ? null : n; const trn = it.tr && it.tr.n;
      if (trn === 'Drop') unsupported('the Drop trait', it.line); if (trn === 'Deref' || trn === 'DerefMut') unsupported('Deref implementations', it.line); if (trn === 'Copy') { const d = types.get(n); if (d) d.copy = true; continue; } if (trn && !traits.has(trn) && ['Clone', 'PartialEq', 'Ord', 'PartialOrd', 'Debug'].includes(trn)) { const d = types.get(n); if (d) d[{ Clone: 'clone', PartialEq: 'eq', Ord: 'ord', PartialOrd: 'ord', Debug: 'debug' }[trn]] = true; }
      const tr = trn && traits.get(trn); const have = new Set();
      const add = (x) => { if (x.k === 'fn') { have.add(x.name); const f = mkFn(x, self); f.tr = trn; if (trn && traits.has(trn) && m.has(x.name) && m.get(x.name).tr && m.get(x.name).tr !== trn) unsupported('two traits with a method of the same name', x.line); if (x.name === 'fmt' && ['Display', 'Debug'].includes(trn)) m.set('fmt@' + trn, f); else { m.set(x.name, f); if (x.name === 'from' && it.tr.a && it.tr.a[0]) { const s = resolveTy(it.tr.a[0], null); m.set('from@' + (s.n === '&' ? s.a[0].n : s.n), f); } } } else if (x.k === 'const' && x.e) { have.add(x.name); let v; m.set(x.name, { konst: true, get: () => v === undefined ? (v = coerce(ev(x.e, new Scope(top, self), x.ty), x.ty, null)) : v }); } else if (x.k === 'alias' && x.ty) aliases.set(self + '::' + x.name, x.ty); };
      it.items.forEach(add); if (tr) { for (const x of tr.items) if (!have.has(x.name)) { if (x.k === 'fn' && !x.body) compileErr(`not all trait items implemented, missing: \`${x.name}\` (E0046)`, it.line); add(x); } for (const x of it.items) if (x.k === 'fn' && !tr.items.some(y => y.name === x.name)) compileErr(`method \`${x.name}\` is not a member of trait \`${trn}\` (E0407)`, it.line); }
    }
  }
  load(items);
  return { call(n) { const g = G.get(n); if (!g) compileErr(`\`${n}\` function not found in crate (E0601)`, 1); depth = 0; const r = strip(g.get().call([])); if (n === 'main' && r instanceof En && r.v === 'Err') throw new RustError('panic', 'Error: ' + debug(r.a[0], {}), curLine); return r; }, out: () => out, reset() { out = ''; steps = 0; } };
}
function wrapErr(e) { if (e instanceof RustError) return { kind: e.kind, msg: e.message, line: e.line }; if (e instanceof RangeError && /stack/i.test(e.message)) return { kind: 'panic', msg: 'stack overflow: recursion went too deep' }; return { kind: 'unsupported', msg: 'something this small runner does not handle yet', detail: String(e && e.stack || e), line: curLine }; }
const API = {
  run(src) { let I; try { I = makeInterp(src); I.call('main'); return { out: I.out(), err: null }; } catch (e) { return { out: I ? I.out() : '', err: wrapErr(e) }; } },
  /* tests: [{call, want}] where want is the {:?} text of the call */
  test(src, tests) {
    const n = src.split('\n').length; let I; const full = src + '\n' + tests.map((t, i) => `fn __t${i}() { ${t.setup || ''} println!("{:?}", ${t.call}); }`).join('\n');
    try { I = makeInterp(full); } catch (e) { const x = wrapErr(e); return { err: x, results: [] }; }
    return { err: null, results: tests.map((t, i) => { I.reset(); try { I.call('__t' + i); const got = I.out().replace(/\n$/, ''); return { ok: got === t.want, got }; } catch (e) { const x = wrapErr(e); if (x.line > n) x.line = null; return { ok: false, err: x }; } }) };
  }
};
if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.RustRun = API;
})(typeof self !== 'undefined' ? self : this);
