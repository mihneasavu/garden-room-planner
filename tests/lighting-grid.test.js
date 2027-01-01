const test = require('node:test');
const assert = require('node:assert/strict');
const { positions } = require('../lighting-grid.js');
const room = { extWidth:5000, extDepth:3000, wallThickness:150 };
test('four lights form a centred two by two grid', () => {
  const p = positions(4,room);
  assert.equal(new Set(p.map(v => v.x)).size,2);
  assert.equal(new Set(p.map(v => v.y)).size,2);
  assert.equal(p[0].x+p[1].x,room.extWidth);
  assert.equal(p[0].y+p[2].y,room.extDepth);
});
test('any count stays inside the ceiling and rows are balanced', () => {
  for (let n=1;n<=30;n++) {
    const p = positions(n,room), rows = new Map();
    assert.equal(p.length,n);
    for (const v of p) {
      assert.ok(v.x > 150 && v.x < 4850 && v.y > 150 && v.y < 2850);
      rows.set(v.y,(rows.get(v.y)||0)+1);
    }
    const counts = Array.from(rows.values());
    assert.ok(Math.max(...counts)-Math.min(...counts) <= 1);
  }
});
