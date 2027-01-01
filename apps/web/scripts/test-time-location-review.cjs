const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const cp = require('node:child_process');

const root = path.resolve(__dirname,'..');

const temp = fs.mkdtempSync(
  path.join(os.tmpdir(),'kagohc-map-test-')
);

let passed = 0;

function test(name,fn) {
  fn();
  passed++;
  console.log('PASS: ' + name);
}

try {

  cp.execFileSync(process.execPath,[
    require.resolve('typescript/bin/tsc',{paths:[root]}),
    'src/shared/utils/timeLocationReview.ts',
    '--target','ES2020',
    '--module','commonjs',
    '--strict',
    '--skipLibCheck',
    '--outDir',temp
  ],{
    cwd:root,
    stdio:'inherit'
  });

  const {
    parseLocationReview:parse,
    locationMarkerColour:colour,
    locationStatusLabel:label,
    reviewEmployees
  } = require(path.join(temp,'timeLocationReview.js'));

  const ownerId = 'a'.repeat(24);
  const actorId = 'b'.repeat(24);
  const employeeId = 'c'.repeat(24);
  const scope = ownerId+':'+actorId;
  const date = '2027-01-01';

  const row = {
    punchId:'d'.repeat(24),
    employeeId,
    employeeName:'Synthetic Employee',
    effectiveTime:date+'T06:00:00Z',
    type:'in',
    geofence:'inside',
    locationStatus:'available',
    workMode:'remote',
    workModeStatus:'accepted',
    exceptionCodes:[],
    evidence:{
      location:{
        lat:-25.8,
        lng:28.2,
        accuracyM:10
      },
      address:'Synthetic Test Address',
      addressStatus:'resolved'
    }
  };

  function response(extra = {}, records = [row]) {
    return {
      success:true,
      data:{
        ownerId,
        actorId,
        date,
        page:1,
        pageSize:50,
        hasMore:false,
        rows:records,
        ...extra
      }
    };
  }

  test('Verified location response accepted',()=>{
    assert.equal(
      parse(response(),scope,date,1).rows.length,1
    );
  });

  test('Cross-tenant response rejected',()=>{
    assert.throws(()=>parse(
      response({ownerId:'e'.repeat(24)}),
      scope,date,1
    ));
  });

  test('Changed actor response rejected',()=>{
    assert.throws(()=>parse(
      response({actorId:'e'.repeat(24)}),
      scope,date,1
    ));
  });

  test('Wrong date response rejected',()=>{
    assert.throws(()=>parse(
      response({date:'2027-01-02'}),
      scope,date,1
    ));
  });

  test('Wrong page response rejected',()=>{
    assert.throws(()=>parse(
      response({page:2}),scope,date,1
    ));
  });

  test('Excessive response rows rejected',()=>{
    assert.throws(()=>parse(
      response({},Array(51).fill(row)),
      scope,date,1
    ));
  });

  test('Invalid GPS coordinates rejected',()=>{

    const invalid = {
      ...row,
      evidence:{
        ...row.evidence,
        location:{lat:100,lng:28.2,accuracyM:10}
      }
    };

    assert.throws(()=>parse(
      response({},[invalid]),scope,date,1
    ));
  });

  test('Missing location record retained',()=>{
    assert.equal(
      parse(response({},[
        {...row,evidence:null}
      ]),scope,date,1).rows[0].evidence,
      null
    );
  });

  test('Inside geofence marker is green',()=>{
    assert.equal(colour(row),'#15803d');
  });

  test('Outside geofence marker is red',()=>{
    assert.equal(
      colour({...row,geofence:'outside'}),'#dc2626'
    );
  });

  test('Uncertain location marker is amber',()=>{
    assert.equal(
      colour({...row,geofence:'uncertain'}),'#d97706'
    );
  });

  test('Unapproved working mode marker is red',()=>{
    assert.equal(colour({
      ...row,
      workModeStatus:'unapproved'
    }),'#dc2626');
  });

  test('Missing evidence clearly labelled',()=>{
    assert.equal(label({
      ...row,evidence:null
    }),'No location evidence');
  });

  test('Employee options deduplicated',()=>{
    assert.equal(reviewEmployees([
      {id:employeeId,name:'Test'}
    ],[row]).length,1);
  });

  test('Invalid employee option ignored',()=>{
    assert.equal(reviewEmployees([
      {id:'invalid',name:'Test'}
    ]).length,0);
  });

  console.log('\n=== LOCATION REVIEW FRONTEND TEST SUMMARY ===');
  console.log('Passed: '+passed);
  console.log('Failed: 0');

} finally {

  fs.rmSync(temp,{recursive:true,force:true});
}
