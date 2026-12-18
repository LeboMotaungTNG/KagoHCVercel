/* eslint-disable */
/**
 * Turns the reviewed spreadsheet back into the app's dictionaries.
 *
 *   node scripts/i18n-import.cjs                 → reads translations.csv
 *   node scripts/i18n-import.cjs my-file.csv
 *
 * Every non-empty cell in a language column becomes that language's translation
 * (src/shared/i18n/locales/<code>.json). Blank cells mean "show English". Text
 * containing {0}, {1}… must keep the same markers — those are the changing parts
 * (numbers, names, dates); rows where they don't match are skipped and listed.
 * Save from Excel as "CSV UTF-8" so accented letters survive.
 */
const fs = require('fs');
const path = require('path');
const { parseCsv } = (() => {
  // Same CSV reader as the export script, without running the export.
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
  return { parseCsv };
})();

const WEB = path.resolve(__dirname, '..');
const LOCALES = path.join(WEB, 'src', 'shared', 'i18n', 'locales');
const file = path.resolve(process.argv[2] || path.join(WEB, 'translations.csv'));
const rows = parseCsv(fs.readFileSync(file, 'utf8')).filter((r) => r.some((c) => c.trim()));
const header = rows.shift().map((h) => h.trim());
const enCol = header.indexOf('english');
if (enCol < 0) throw new Error('The CSV needs an "english" column.');
const langs = header.filter((h) => /^[a-z]{2,3}$/.test(h));

const markers = (s) => (s.match(/\{[a-zA-Z0-9_]+\}/g) || []).sort().join(',');
const problems = [];
for (const lang of langs) {
  const col = header.indexOf(lang);
  const dict = {};
  for (const r of rows) {
    const en = (r[enCol] || '').trim();
    const tr = (r[col] || '').trim();
    if (!en || !tr) continue;
    if (markers(en) !== markers(tr)) { problems.push(`${lang}: "${en}" → "${tr}" (the {0}/{1} markers must match)`); continue; }
    dict[en] = tr;
  }
  const sorted = Object.fromEntries(Object.keys(dict).sort().map((k) => [k, dict[k]]));
  fs.writeFileSync(path.join(LOCALES, `${lang}.json`), JSON.stringify(sorted, null, 0).replace(/","/g, '",\n"') + '\n');
  console.log(`${lang}: ${Object.keys(dict).length} translations`);
}
if (problems.length) { console.log(`\nSkipped ${problems.length} row(s):`); problems.slice(0, 50).forEach((p) => console.log('  ' + p)); }
