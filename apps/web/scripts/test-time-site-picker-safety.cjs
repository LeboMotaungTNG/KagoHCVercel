const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

const source = fs.readFileSync(
  'apps/web/src/shared/utils/timeSiteLocationQuality.ts',
  'utf8'
);

const compiled = ts.transpileModule(source, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.CommonJS
  }
}).outputText;

const exportsObject = {};

new Function('exports', compiled)(exportsObject);

const {
  assessSiteDeviceAccuracy,
  preferEnglishMapLabel,
  describeSiteLookupFailure
} = exportsObject;

let passed = 0;

function test(name, run) {
  run();
  console.log('PASS: ' + name);
  passed++;
}

test('Accurate GPS accepted', () => {
  assert.equal(
    assessSiteDeviceAccuracy(10, 150).accepted,
    true
  );
});

test('GPS accuracy matching radius accepted', () => {
  assert.equal(
    assessSiteDeviceAccuracy(150, 150).accepted,
    true
  );
});

test('GPS accuracy outside radius rejected', () => {
  assert.equal(
    assessSiteDeviceAccuracy(151, 150).accepted,
    false
  );
});

test('200 kilometre GPS estimate rejected', () => {
  assert.equal(
    assessSiteDeviceAccuracy(200000, 150).accepted,
    false
  );
});

test('Invalid accuracy rejected', () => {
  for (const value of [
    NaN, Infinity, -1, null, undefined, '10'
  ]) {
    assert.equal(
      assessSiteDeviceAccuracy(value, 150).accepted,
      false
    );
  }
});

test('Large site radius does not weaken accuracy limit', () => {
  assert.equal(
    assessSiteDeviceAccuracy(201, 1000).accepted,
    false
  );
});

test('Missing radius uses safe default', () => {
  assert.equal(
    assessSiteDeviceAccuracy(151, null).accepted,
    false
  );
});

test('English map names preferred', () => {

  const result = preferEnglishMapLabel(['get', 'name']);

  assert.deepEqual(
    result[1],
    ['get', 'name:en']
  );

  assert.deepEqual(
    result[2],
    ['get', 'name_en']
  );
});

test('Local name fallback preserved', () => {

  const result = preferEnglishMapLabel('{name}');

  assert.deepEqual(
    result[result.length - 1],
    ['get', 'name']
  );
});

test('Road reference labels unchanged', () => {
  assert.deepEqual(
    preferEnglishMapLabel(['get', 'ref']),
    ['get', 'ref']
  );
});

test('Literal expressions preserved', () => {
  const literal = ['literal', ['get', 'name']];

  assert.deepEqual(
    preferEnglishMapLabel(literal),
    literal
  );
});

test('Timeout error is explained', () => {
  assert.match(
    describeSiteLookupFailure({
      name: 'AbortError'
    }),
    /timed out/
  );
});

test('Permission error is explained', () => {
  assert.match(
    describeSiteLookupFailure({
      status: 403
    }),
    /session/
  );
});

test('Rate limit error is explained', () => {
  assert.match(
    describeSiteLookupFailure({
      status: 429
    }),
    /Too many/
  );
});

test('Private error details are not exposed', () => {

  const message = describeSiteLookupFailure({
    message: 'SECRET_PROVIDER_TOKEN'
  });

  assert(!message.includes('SECRET_PROVIDER_TOKEN'));
});

test('Geocoding API path remains correct', () => {

  const panel = fs.readFileSync(
    'apps/web/src/shared/components/TimeLocationManagementPanel.tsx',
    'utf8'
  );

  assert(panel.includes("'/sites/geocode'"));

  assert(!panel.includes("'/time/sites/geocode'"));
});

console.log('\n=== SITE PICKER SAFETY TEST SUMMARY ===');
console.log('Passed: ' + passed);
console.log('Failed: 0');
