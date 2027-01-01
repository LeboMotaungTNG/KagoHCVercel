const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const output = fs.mkdtempSync(
  path.join(os.tmpdir(), 'kagohc-geocoding-ui-')
);

try {
  const compiler = require.resolve('typescript/bin/tsc');

  const source = path.resolve(
    __dirname,
    '../src/shared/utils/timeSiteGeocoding.ts'
  );

  const result = spawnSync(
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

  assert.equal(result.status, 0);

  const {
    parseSiteGeocodingResponse
  } = require(
    path.join(output, 'timeSiteGeocoding.js')
  );

  const search = {
    action: 'search',
    query: 'Synthetic site',
  };

  const reverse = {
    action: 'reverse',
    lat: -25.75,
    lng: 28.19,
  };

  const place = {
    address: 'Synthetic Site, Pretoria',
    lat: -25.75,
    lng: 28.19,
  };

  let passed = 0;

  function test(name, fn) {
    fn();
    passed++;
    console.log('PASS: ' + name);
  }

  test('Authenticated response envelope accepted', () => {
    assert.deepEqual(
      parseSiteGeocodingResponse({
        success: true,
        data: {
          results: [place],
          estimated: false,
        },
      }, search),
      [place]
    );
  });

  test('Unwrapped response accepted', () => {
    assert.deepEqual(
      parseSiteGeocodingResponse({
        results: [place],
        estimated: false,
      }, search),
      [place]
    );
  });

  test('Failed API response rejected', () => {
    assert.throws(() =>
      parseSiteGeocodingResponse({
        success: false,
      }, search)
    );
  });

  test('Empty search result accepted', () => {
    assert.deepEqual(
      parseSiteGeocodingResponse({
        results: [],
        estimated: false,
      }, search),
      []
    );
  });

  test('Invalid response rejected', () => {
    assert.throws(() =>
      parseSiteGeocodingResponse(null, search)
    );
  });

  test('Excessive result count rejected', () => {
    assert.throws(() =>
      parseSiteGeocodingResponse({
        results: Array(6).fill(place),
        estimated: false,
      }, search)
    );
  });

  test('Invalid coordinates rejected', () => {
    assert.throws(() =>
      parseSiteGeocodingResponse({
        results: [{ ...place, lat: 99 }],
        estimated: false,
      }, search)
    );
  });

  test('String coordinates rejected', () => {
    assert.throws(() =>
      parseSiteGeocodingResponse({
        results: [{ ...place, lat: '-25.75' }],
        estimated: false,
      }, search)
    );
  });

  test('Valid reverse lookup accepted', () => {
    assert.deepEqual(
      parseSiteGeocodingResponse({
        results: [place],
        estimated: true,
      }, reverse),
      [place]
    );
  });

  test('Reverse lookup cannot move selected marker', () => {
    assert.throws(() =>
      parseSiteGeocodingResponse({
        results: [{ ...place, lng: 29 }],
        estimated: true,
      }, reverse)
    );
  });

  test('Invalid estimated status rejected', () => {
    assert.throws(() =>
      parseSiteGeocodingResponse({
        results: [place],
        estimated: false,
      }, reverse)
    );
  });

  test('Empty address rejected', () => {
    assert.throws(() =>
      parseSiteGeocodingResponse({
        results: [{ ...place, address: ' ' }],
        estimated: false,
      }, search)
    );
  });

  console.log('\n=== ADDRESS LOOKUP FRONTEND TEST SUMMARY ===');
  console.log('Passed: ' + passed);
  console.log('Failed: 0');
  console.log('No network connection used.');

} finally {
  fs.rmSync(output, {
    recursive: true,
    force: true,
  });
}
