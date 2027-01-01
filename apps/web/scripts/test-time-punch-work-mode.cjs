const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');

const root = path.resolve(__dirname, '..');
const temporary = fs.mkdtempSync(
  path.join(os.tmpdir(), 'kagohc-mode-tests-')
);

let passed = 0;

function test(name, fn) {
  fn();
  passed++;
  console.log('PASS: ' + name);
}

try {

  const compiler = require.resolve('typescript/bin/tsc', {
    paths: [root]
  });

  cp.execFileSync(process.execPath, [
    compiler,
    'src/shared/utils/timePunchWorkMode.ts',
    'src/shared/utils/timePunchQueue.ts',
    '--target', 'ES2020',
    '--module', 'commonjs',
    '--lib', 'ES2020,DOM',
    '--strict',
    '--skipLibCheck',
    '--outDir', temporary
  ], {
    cwd: root,
    stdio: 'inherit'
  });

  const {
    parseAllowedWorkingModes: parse,
    chooseWorkingMode: choose,
    workingModeFields
  } = require(path.join(
    temporary, 'timePunchWorkMode.js'
  ));

  const {
    buildPunchPayload
  } = require(path.join(
    temporary, 'timePunchQueue.js'
  ));

  const entry = {
    localId: 1,
    scope: 'synthetic-employee',
    clientPunchId: require('node:crypto').randomUUID(),
    type: 'in',
    deviceTime: new Date().toISOString(),
    source: 'web',
    capturedOffline: true,
    attempts: 0,
    state: 'pending'
  };

  test('Legacy policy accepted', () => {
    assert.deepEqual(parse(undefined), []);
  });

  test('Approved working modes accepted', () => {
    assert.deepEqual(
      parse(['office','remote','field']),
      ['office','remote','field']
    );
  });

  test('Duplicate working modes removed', () => {
    assert.deepEqual(parse(['remote','remote']), ['remote']);
  });

  test('Malformed working modes rejected', () => {
    assert.throws(() => parse(['unknown']));
    assert.throws(() => parse('remote'));
  });

  test('Single working mode automatically selected', () => {
    assert.equal(choose(['remote']), 'remote');
  });

  test('Multiple modes require selection', () => {
    assert.equal(choose(['office','remote']), undefined);
  });

  test('Approved selection retained', () => {
    assert.equal(
      choose(['office','remote'],'remote'),
      'remote'
    );
  });

  test('Disallowed selection discarded', () => {
    assert.equal(
      choose(['office','field'],'remote'),
      undefined
    );
  });

  test('No configuration does not block existing capture', () => {
    assert.equal(choose([]), undefined);
  });

  test('Clock-in mode included', () => {
    assert.deepEqual(
      workingModeFields('in','remote'),
      {workMode:'remote'}
    );
  });

  test('Clock-out mode override rejected', () => {
    assert.throws(() => workingModeFields('out','remote'));
  });

  test('Legacy payload has no working mode', () => {
    assert.equal(buildPunchPayload(entry).workMode, undefined);
  });

  test('Offline punch payload preserves selected mode', () => {
    const payload = buildPunchPayload({
      ...entry, workMode:'remote'
    });

    assert.equal(payload.workMode,'remote');
    assert.equal(payload.clientPunchId,entry.clientPunchId);
    assert.equal(payload.offline,true);
  });

  test('Automatic retry preserves original mode', () => {
    const record = {
      ...entry,
      workMode:'field',
      attempts:2
    };

    const first = buildPunchPayload(record);
    const retry = buildPunchPayload(record);

    assert.equal(first.workMode,'field');
    assert.deepEqual(first,retry);
  });

  test('Working mode does not add GPS coordinates', () => {
    const payload = buildPunchPayload({
      ...entry, workMode:'office'
    });

    assert.equal(payload.location,undefined);
  });

  console.log('\n=== WORKING MODE FRONTEND TEST SUMMARY ===');
  console.log('Passed: ' + passed);
  console.log('Failed: 0');
  console.log('No network or database connection used.');

} finally {

  fs.rmSync(temporary, {
    recursive:true,
    force:true
  });

}
