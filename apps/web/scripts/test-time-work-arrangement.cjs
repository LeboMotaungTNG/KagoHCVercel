const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const output = fs.mkdtempSync(
  path.join(os.tmpdir(), 'kagohc-work-arrangement-')
);

try {
  const compiler = require.resolve('typescript/bin/tsc');

  const source = path.resolve(
    __dirname,
    '../src/shared/utils/timeWorkArrangement.ts'
  );

  const compiled = spawnSync(
    process.execPath,
    [
      compiler,
      source,
      '--target', 'ES2020',
      '--module', 'commonjs',
      '--strict',
      '--skipLibCheck',
      '--outDir', output
    ],
    { stdio: 'inherit' }
  );

  assert.equal(compiled.status, 0);

  const {
    arrangementIssue,
    siteKindLabel
  } = require(
    path.join(output, 'timeWorkArrangement.js')
  );

  const sites = [
    { id: 'office', kind: 'office', active: true },
    { id: 'home', kind: 'remote', active: true },
    { id: 'mall', kind: 'remote', active: true },
    { id: 'field', kind: 'field', active: true },
    { id: 'old', active: true },
    { id: 'inactive', kind: 'remote', active: false }
  ];

  let passed = 0;

  function test(name, fn) {
    fn();
    passed++;
    console.log('PASS: ' + name);
  }

  test('Legacy office assignment remains valid', () => {
    assert.equal(
      arrangementIssue('', ['old'], sites, true),
      null
    );
  });

  test('Office assignment valid', () => {
    assert.equal(
      arrangementIssue('office', ['office'], sites, true),
      null
    );
  });

  test('Multiple remote locations valid', () => {
    assert.equal(
      arrangementIssue('remote', ['home', 'mall'], sites, true),
      null
    );
  });

  test('Hybrid office and remote sites valid', () => {
    assert.equal(
      arrangementIssue('hybrid', ['office', 'home'], sites, true),
      null
    );
  });

  test('Incomplete hybrid configuration flagged', () => {
    assert(
      arrangementIssue('hybrid', ['office'], sites, true)
    );
  });

  test('Multi-site arrangement valid', () => {
    assert.equal(
      arrangementIssue('multi_site', ['office', 'field'], sites, true),
      null
    );
  });

  test('Single multi-site location flagged', () => {
    assert(
      arrangementIssue('multi_site', ['office'], sites, true)
    );
  });

  test('Field arrangement valid', () => {
    assert.equal(
      arrangementIssue('field', ['field'], sites, true),
      null
    );
  });

  test('Incompatible location flagged', () => {
    assert(
      arrangementIssue('remote', ['office'], sites, true)
    );
  });

  test('Inactive location flagged', () => {
    assert(
      arrangementIssue('remote', ['inactive'], sites, true)
    );
  });

  test('Unavailable location flagged', () => {
    assert(
      arrangementIssue('remote', ['missing'], sites, true)
    );
  });

  test('Duplicate location flagged', () => {
    assert(
      arrangementIssue('remote', ['home', 'home'], sites, true)
    );
  });

  test('Disabled capture permits empty assignments', () => {
    assert.equal(
      arrangementIssue('remote', [], sites, false),
      null
    );
  });

  test('Legacy site classification label preserved', () => {
    assert.equal(siteKindLabel(undefined), 'Office');
  });

  console.log('\n=== FRONTEND WORK ARRANGEMENT TEST SUMMARY ===');
  console.log('Passed: ' + passed);
  console.log('Failed: 0');

} finally {
  fs.rmSync(output, {
    recursive: true,
    force: true
  });
}
