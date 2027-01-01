const test = require('node:test');
const assert = require('node:assert/strict');
const { build } = require('../framing.js');
const room = { extWidth:5000, extDepth:3000, wallThickness:150, ceilingHeight:2400 };
const openings = { north:[{start:1000,end:2200,z0:900,z1:1800}],
  south:[{start:1500,end:3300,z0:0,z1:2100}] };
function overlaps(a,b) {
  return ['x','y','z'].every((k,i) => {
    const size = ['sx','sy','sz'][i];
    return Math.abs(a[k]-b[k]) < (a[size]+b[size])/2-0.01;
  });
}
test('frame members have positive dimensions and do not overlap at corners', () => {
  const members = build(room,400,{});
  assert.ok(members.length > 0);
  for (let i = 0; i < members.length; i++) {
    assert.ok(members[i].sx > 0 && members[i].sy > 0 && members[i].sz > 0);
    for (let j = i+1; j < members.length; j++)
      assert.equal(overlaps(members[i],members[j]),false, 'Overlapping members '+i+' and '+j);
  }
});
test('window and door openings remain clear', () => {
  const members = build(room,600,openings);
  const voids = [
    {x:150+1600,y:75,z:1350,sx:1200,sy:89,sz:900},
    {x:150+2400,y:2925,z:1050,sx:1800,sy:89,sz:2100}
  ];
  for (const v of voids) for (const m of members) assert.equal(overlaps(v,m),false);
});
