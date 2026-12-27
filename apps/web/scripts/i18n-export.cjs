/* eslint-disable */
/**
 * Builds the translation review spreadsheet.
 *
 *   node scripts/i18n-export.cjs            → translations.csv (in apps/web)
 *
 * One row per piece of English text found in the app (labels, buttons, messages…),
 * with a column per language holding the current translation (blank = not yet
 * translated, so English shows). Re-run after adding screens: new text is added,
 * existing translations are kept. Translators fill in / correct the language
 * columns, set "reviewed" to yes, then run i18n-import.cjs.
 */
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const WEB = path.resolve(__dirname, '..');
const SRC = path.join(WEB, 'src');
const LOCALES = path.join(SRC, 'shared', 'i18n', 'locales');
const LANGS = ['af', 'zu', 'nso', 'tn', 'st', 'ts', 'xh'];
const OUT = path.join(WEB, 'translations.csv');

const UI_PROPS = new Set(['placeholder', 'title', 'label', 'aria-label', 'alt', 'helperText', 'description', 'emptyText', 'message', 'subtitle', 'text', 'tooltip', 'header', 'heading', 'hint', 'caption', 'confirmText', 'cancelText', 'okText', 'buttonText', 'actionLabel', 'emptyMessage', 'sub', 'eyebrow', 'note', 'approveLabel', 'blurb']);
const UI_CALLS = new Set(['showAlert', 'setError', 'setSuccess', 'setMessage', 'alert', 'confirm', 'showToast', 'toast', 'setAlert', 'setFormError', 'setNotice', 'notify', 'setStatusMsg', 'setInfo', 'setSaveMsg']);
const found = new Map(); // text -> first file

const texty = (s) => s.length >= 2 && /[A-Za-z]{2}/.test(s) && !/^[a-z0-9_.\-\/:#]+$/.test(s) && !/^(https?:|\/|#|\.|[a-z]+[A-Z])/.test(s) && !/^[A-Z0-9_]+$/.test(s) && !/[{};<>=]|\$\{/.test(s);
const add = (raw, file) => { const s = raw.replace(/\s+/g, ' ').trim(); if (texty(s) && !found.has(s)) found.set(s, file); };

function scan(file) {
  const rel = path.relative(SRC, file).split(path.sep).join('/');
  const sf = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, /x$/.test(file) ? ts.ScriptKind.TSX : (/\.js$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS));
  const visit = (n) => {
    if (ts.isJsxText(n)) add(n.getText(), rel);
    else if (ts.isJsxAttribute(n) && n.initializer && UI_PROPS.has(n.name.getText())) {
      const i = n.initializer;
      if (ts.isStringLiteral(i)) add(i.text, rel);
      else if (ts.isJsxExpression(i) && i.expression && (ts.isStringLiteral(i.expression) || ts.isNoSubstitutionTemplateLiteral(i.expression))) add(i.expression.text, rel);
    } else if (ts.isPropertyAssignment(n) && (ts.isStringLiteral(n.initializer) || ts.isNoSubstitutionTemplateLiteral(n.initializer))) {
      const k = n.name.getText().replace(/['"]/g, '');
      if (UI_PROPS.has(k) || (/label|title|text|message|name$/i.test(k) && !/className|key|id|url|path|icon|color/i.test(k))) add(n.initializer.text, rel);
    } else if (ts.isCallExpression(n) && UI_CALLS.has(n.expression.getText().split('.').pop())) {
      for (const a of n.arguments) if (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a)) add(a.text, rel);
    } else if (ts.isJsxExpression(n) && n.expression && ts.isConditionalExpression(n.expression)) {
      for (const b of [n.expression.whenTrue, n.expression.whenFalse]) if (ts.isStringLiteral(b)) add(b.text, rel);
    } else if (ts.isTemplateExpression(n)) {
      // Text with values in it becomes a pattern: `${n} days left` → "{0} days left".
      let s = n.head.text;
      n.templateSpans.forEach((sp, i) => { s += `{${i}}` + sp.literal.text; });
      const plain = s.replace(/\{\d+\}/g, '');
      let shown = false;
      for (let p = n.parent; p; p = p.parent) {
        if (ts.isJsxExpression(p) || ts.isJsxAttribute(p)) { shown = true; break; }
        if (ts.isCallExpression(p)) { shown = UI_CALLS.has(p.expression.getText().split('.').pop()); break; }
        if (ts.isVariableDeclaration(p) || ts.isPropertyAssignment(p) || ts.isReturnStatement(p)) break;
      }
      if (shown && /[A-Za-z]{3}/.test(plain) && !/[{};<>=]|https?:|\/api|className|px|rem|#|var\(|\$\{|^[\w-]+-$/.test(plain)) add(s, rel);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}

function walk(dir) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) { if (!/node_modules|__tests__|locales/.test(f)) walk(p); }
    else if (/\.(tsx?|jsx?)$/.test(f) && !/\.(test|spec|d)\.(tsx?|jsx?)$/.test(f)) scan(p);
  }
}
walk(SRC);

const dicts = Object.fromEntries(LANGS.map((l) => {
  const p = path.join(LOCALES, `${l}.json`);
  return [l, fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : {}];
}));
// Keep translated entries even if the text isn't found by the scan (patterns, renamed screens).
for (const l of LANGS) for (const k of Object.keys(dicts[l])) if (!found.has(k)) found.set(k, '(kept from dictionary)');

// Previous review marks, if a spreadsheet already exists.
const reviewed = new Map();
if (fs.existsSync(OUT)) for (const row of parseCsv(fs.readFileSync(OUT, 'utf8')).slice(1)) reviewed.set(row[0], row.slice(1 + LANGS.length));

const esc = (v) => (/[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const header = ['english', ...LANGS, ...LANGS.map((l) => `${l}_reviewed`), 'where'];
const rows = [...found.entries()].sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0])).map(([en, file]) => {
  const marks = reviewed.get(en) || [];
  return [en, ...LANGS.map((l) => dicts[l][en] || ''), ...LANGS.map((l, i) => marks[i] || (l === 'af' && dicts[l][en] ? 'draft' : dicts[l][en] ? 'draft' : '')), file];
});
fs.writeFileSync(OUT, '\uFEFF' + [header, ...rows].map((r) => r.map(esc).join(',')).join('\r\n'));
const filled = Object.fromEntries(LANGS.map((l) => [l, rows.filter((r) => r[1 + LANGS.indexOf(l)]).length]));
console.log(`translations.csv: ${rows.length} rows`, filled);

function parseCsv(text) {
  const out = []; let row = []; let cell = ''; let q = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); out.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out;
}
module.exports = { parseCsv };
