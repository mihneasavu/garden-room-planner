const test = require('node:test');
const assert = require('node:assert/strict');
const { optimize, estimate } = require('../dimension-optimizer.js');
const room = { extWidth:5000, extDepth:3000, ceilingHeight:2400, wallThickness:150 };
const options = { length:2440, width:1220, stock:4800, tolerance:150, adjustHeight:true };

test('proposal stays within the requested limits', () => {
  const { best, before } = optimize(room,options);
  assert.ok(Math.abs(best.width-room.extWidth) <= 150);
  assert.ok(Math.abs(best.depth-room.extDepth) <= 150);
  assert.ok(Math.abs(best.height-room.ceilingHeight) <= 150);
  assert.ok(best.estimate.waste/best.estimate.area <= before.waste/before.area);
});
test('height can be fixed and zero tolerance leaves dimensions unchanged', () => {
  const { best } = optimize(room,{ ...options, adjustHeight:false, tolerance:0 });
  assert.equal(best.width,room.extWidth);
  assert.equal(best.depth,room.extDepth);
  assert.equal(best.height,room.ceilingHeight);
});
test('estimates are non-negative and invalid stock is rejected', () => {
  const e = estimate(5000,3000,2400,2440,1220,4800);
  assert.ok(e.waste >= 0 && e.timberWaste >= 0);
  assert.throws(() => optimize(room,{ ...options, stock:0 }));
});
