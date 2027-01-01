const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const output = fs.mkdtempSync(
  path.join(os.tmpdir(), 'kagohc-site-map-')
);

try {
  const compiler = require.resolve('typescript/bin/tsc');

  const source = path.resolve(
    __dirname,
    '../src/shared/utils/timeSiteCoordinates.ts'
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
      '--outDir', output,
    ],
    { stdio: 'inherit' }
  );

  assert.equal(compiled.status, 0);

  const {
    parseSiteCoordinates,
    siteCoordinatePair,
    parseSiteRadius,
  } = require(
    path.join(output, 'timeSiteCoordinates.js')
  );

  let passed = 0;

  function test(name, verify) {
    verify();
    passed++;
    console.log('PASS: ' + name);
  }

  test('Valid location accepted', () => {
    assert.deepEqual(
      parseSiteCoordinates('-25.75', '28.19'),
      { lat: -25.75, lng: 28.19 }
    );
  });

  test('Blank location rejected', () => {
    assert.equal(
      parseSiteCoordinates('', ''),
      null
    );
  });

  test('Incomplete location rejected', () => {
    assert.equal(
      parseSiteCoordinates('-25', ''),
      null
    );
  });

  test('Zero coordinates accepted', () => {
    assert.deepEqual(
      parseSiteCoordinates('0', '0'),
      { lat: 0, lng: 0 }
    );
  });

  test('Invalid latitude rejected', () => {
    assert.equal(
      parseSiteCoordinates('91', '28'),
      null
    );
  });

  test('Invalid longitude rejected', () => {
    assert.equal(
      parseSiteCoordinates('-25', '181'),
      null
    );
  });

  test('Nonnumeric coordinates rejected', () => {
    assert.equal(
      parseSiteCoordinates('invalid', '28'),
      null
    );
  });

  test('GeoJSON uses longitude first', () => {
    assert.deepEqual(
      siteCoordinatePair({ lat: -25, lng: 28 }),
      [28, -25]
    );
  });

  test('Default radius accepted', () => {
    assert.equal(parseSiteRadius('150'), 150);
  });

  test('Minimum and maximum radius accepted', () => {
    assert.equal(parseSiteRadius('50'), 50);
    assert.equal(parseSiteRadius('1000'), 1000);
  });

  test('Out-of-range radius rejected', () => {
    assert.equal(parseSiteRadius('49'), null);
    assert.equal(parseSiteRadius('1001'), null);
  });

  test('Invalid and empty radius rejected', () => {
    assert.equal(parseSiteRadius('invalid'), null);
    assert.equal(parseSiteRadius(''), null);
  });

  console.log('\n=== SITE LOCATION TEST SUMMARY ===');
  console.log('Passed: ' + passed);
  console.log('Failed: 0');
} finally {
  fs.rmSync(output, {
    recursive: true,
    force: true
  });
}
