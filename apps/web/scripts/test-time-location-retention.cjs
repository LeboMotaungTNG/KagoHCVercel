const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ts = require('typescript');

const temporary = fs.mkdtempSync(
  path.join(os.tmpdir(), 'time-retention-test-')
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
      '../src/shared/utils/timeLocationRetention.ts'
    ),
    'utf8'
  );

  const compiled = ts.transpileModule(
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
    'retention.cjs'
  );

  fs.writeFileSync(
    target,
    compiled.outputText,
    'utf8'
  );

  const {
    validRetentionScope,
    parseRetentionMonthsInput,
    parseLocationRetentionSettings
  } = require(target);

  const ownerId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  const actorId = 'bbbbbbbbbbbbbbbbbbbbbbbb';

  const scope = ownerId + ':' + actorId;

  const policy = {
    ownerId,
    actorId,
    retentionMonths: 12,
    revision: null,
    configured: false,
    processingAvailable: true
  };

  test('Valid management scope accepted', () => {
    assert(validRetentionScope(scope));
  });

  test('Invalid management scope rejected', () => {
    assert(!validRetentionScope('invalid'));
  });

  test('Default retention response accepted', () => {
    assert.equal(
      parseLocationRetentionSettings(
        policy,
        scope
      ).retentionMonths,
      12
    );
  });

  test('Wrapped backend response accepted', () => {
    assert.equal(
      parseLocationRetentionSettings(
        {
          success: true,
          data: policy
        },
        scope
      ).retentionMonths,
      12
    );
  });

  test('Cross-tenant response rejected', () => {
    assert.throws(() =>
      parseLocationRetentionSettings(
        {
          ...policy,
          ownerId: actorId
        },
        scope
      )
    );
  });

  test('Changed actor response rejected', () => {
    assert.throws(() =>
      parseLocationRetentionSettings(
        {
          ...policy,
          actorId: ownerId
        },
        scope
      )
    );
  });

  test('Custom configuration accepted', () => {
    const configured = {
      ...policy,
      configured: true,
      retentionMonths: 6,
      revision:
        '12345678-1234-1234-1234-123456789abc'
    };

    assert.equal(
      parseLocationRetentionSettings(
        configured,
        scope
      ).retentionMonths,
      6
    );
  });

  test('Missing revision rejected', () => {
    assert.throws(() =>
      parseLocationRetentionSettings(
        {
          ...policy,
          configured: true
        },
        scope
      )
    );
  });

  test('Invalid retention period rejected', () => {
    assert.throws(() =>
      parseLocationRetentionSettings(
        {
          ...policy,
          retentionMonths: -1
        },
        scope
      )
    );
  });

  test('Invalid processing status rejected', () => {
    assert.throws(() =>
      parseLocationRetentionSettings(
        {
          ...policy,
          processingAvailable: 'true'
        },
        scope
      )
    );
  });

  test('Backend failure response rejected', () => {
    assert.throws(() =>
      parseLocationRetentionSettings(
        {
          success: false,
          data: policy
        },
        scope
      )
    );
  });

  test('Whole retention months accepted', () => {
    assert.equal(
      parseRetentionMonthsInput('12'),
      12
    );

    assert.equal(
      parseRetentionMonthsInput('6'),
      6
    );
  });

  test('Invalid numeric form values rejected', () => {
    for (const value of [
      '',
      '0',
      '-1',
      '1.5',
      '1e3',
      'abc',
      '999999999999999999999999'
    ]) {
      assert.equal(
        parseRetentionMonthsInput(value),
        null
      );
    }
  });

  console.log(
    '\n=== FRONTEND RETENTION TEST SUMMARY ==='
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
