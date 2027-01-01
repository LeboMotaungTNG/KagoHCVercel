const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ts = require('typescript');

const temporary = fs.mkdtempSync(
  path.join(os.tmpdir(), 'kagohc-map-style-')
);

let passed = 0;

function test(name, fn) {
  fn();
  passed++;
  console.log('PASS: ' + name);
}

try {

  const source = fs.readFileSync(
    path.join(
      __dirname,
      '../src/shared/utils/timeMapStyle.ts'
    ),
    'utf8'
  );

  const result = ts.transpileModule(
    source,
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.CommonJS
      }
    }
  );

  const target = path.join(
    temporary,
    'map-style.cjs'
  );

  fs.writeFileSync(
    target,
    result.outputText,
    'utf8'
  );

  const {
    resolveTimeMapStyle
  } = require(target);

  test('Production has no implicit map provider', () => {

    assert.equal(
      resolveTimeMapStyle(
        undefined,
        false,
        'kagohc.example.test'
      ),
      ''
    );
  });

  test('Configured HTTPS map provider accepted', () => {

    const url =
      'https://maps.example.test/style.json';

    assert.equal(
      resolveTimeMapStyle(
        url,
        false,
        'kagohc.example.test'
      ),
      url
    );
  });

  test('Production HTTP provider rejected', () => {

    assert.equal(
      resolveTimeMapStyle(
        'http://maps.example.test/style.json',
        false,
        'kagohc.example.test'
      ),
      ''
    );
  });

  test('Invalid provider URL rejected', () => {

    assert.equal(
      resolveTimeMapStyle(
        'invalid-url',
        false,
        'kagohc.example.test'
      ),
      ''
    );
  });

  test('Embedded credentials rejected', () => {

    assert.equal(
      resolveTimeMapStyle(
        'https://example:password@maps.example.test/style.json',
        false,
        'kagohc.example.test'
      ),
      ''
    );
  });

  test('Local demonstration retains default map', () => {

    assert.equal(
      resolveTimeMapStyle(
        undefined,
        true,
        'localhost'
      ),
      'https://tiles.openfreemap.org/styles/liberty'
    );
  });

  test('Local demonstration supports isolated map provider', () => {

    const url =
      'http://127.0.0.1:8090/style.json';

    assert.equal(
      resolveTimeMapStyle(
        url,
        true,
        '127.0.0.1'
      ),
      url
    );
  });

  test('Production rejects local map provider', () => {

    assert.equal(
      resolveTimeMapStyle(
        'https://localhost/style.json',
        false,
        'kagohc.example.test'
      ),
      ''
    );
  });

  test('Nonlocal development has no implicit fallback', () => {

    assert.equal(
      resolveTimeMapStyle(
        undefined,
        true,
        'development.example.test'
      ),
      ''
    );
  });

  test('Invalid explicit provider does not silently fallback', () => {

    assert.equal(
      resolveTimeMapStyle(
        'invalid',
        true,
        'localhost'
      ),
      ''
    );
  });

  console.log(
    '\n=== MAP CONFIGURATION TEST SUMMARY ==='
  );

  console.log('Passed: ' + passed);
  console.log('Failed: 0');

} finally {

  fs.rmSync(
    temporary,
    {
      recursive: true,
      force: true
    }
  );
}
