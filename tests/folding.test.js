const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
function planner(saved) {
  const ctx = vm.createContext({localStorage:{getItem:()=>saved,setItem(){}}});
  ctx.window = ctx;
  for (const file of ['catalog.js','geometry.js','lighting-grid.js','folding.js','state.js'])
    vm.runInContext(fs.readFileSync(file,'utf8'),ctx);
  return ctx;
}
for (const id of ['speediance-gm3','treadmill-generic']) {
  test(id + ' folds, persists, unfolds and supports undo', () => {
    const store = planner(null).GR_Store;
    const item = store.addItem(id,{x:2500,y:1500,rot:90});
    const before = [item.x,item.y,item.width,item.depth,item.height];
    assert.equal(store.toggleFold(item.id),true);
    assert.equal(item.folded,true);
    const restored = planner(store.exportJSON()).GR_Store;
    const copy = restored.getItem(item.id);
    assert.equal(copy.folded,true);
    restored.toggleFold(copy.id);
    assert.deepEqual([copy.x,copy.y,copy.width,copy.depth,copy.height],before);
    store.undo();
    assert.equal(!!store.getItem(item.id).folded,false);
  });
}
test('legacy folded Speediance becomes the merged model', () => {
  const initial = JSON.parse(planner(null).GR_Store.exportJSON());
  initial.items = [{id:'legacy',catalogId:'speediance-gm3-folded',x:2500,y:1500,
    rot:0,width:690,depth:370,height:1850,label:'GM3 Fold'}];
  const store = planner(JSON.stringify(initial)).GR_Store;
  const item = store.getItem('legacy');
  assert.equal(item.catalogId,'speediance-gm3');
  assert.equal(item.folded,true);
  store.toggleFold(item.id);
  assert.equal(item.depth,1220);
});
