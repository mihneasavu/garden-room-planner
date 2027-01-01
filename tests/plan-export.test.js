const test = require('node:test');
const assert = require('node:assert/strict');
const { report } = require('../plan-export.js');
test('report includes room dimensions and wall and floor locations', () => {
  const state = { room:{name:'Test',extWidth:5000,extDepth:3000,wallThickness:150,ceilingHeight:2400},
    items:[{catalogId:'wall',label:'Door',width:900,depth:0,height:2100,wall:'north',offset:1200,elevation:0},
      {catalogId:'floor',width:1690,depth:440,height:980,x:500,y:600,rot:90,elevation:0}] };
  const data = report(state,id => ({ name:id, mount:id === 'wall' ? 'wall-opening' : 'floor' }));
  assert.equal(data.internal,'4700 × 2700 mm');
  assert.equal(data.rows[0].size,'900 × 0 × 2100');
  assert.match(data.rows[0].place,/north.*1200/);
  assert.match(data.rows[1].place,/X 500, Y 600.*90/);
});
