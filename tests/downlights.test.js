const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
function planner(saved) {
  const ctx = vm.createContext({ localStorage:{getItem:() => saved, setItem() {}} });
  ctx.window = ctx;
  for (const file of ['catalog.js','geometry.js','lighting-grid.js','state.js'])
    vm.runInContext(fs.readFileSync(file,'utf8'),ctx);
  return ctx;
}
test('saved hidden lights become visible and selectable', () => {
  const initial = planner(null).GR_Store.state;
  initial.settings.showCeiling = false;
  const ctx = planner(JSON.stringify(initial)), store = ctx.GR_Store;
  assert.equal(store.state.settings.showCeiling,true);
  const light = store.state.items.find(it => it.catalogId === 'downlight');
  const hit = ctx.GR_Geo.hitTest2D(light.x,light.y,store.state.room,[light],store.state.settings,30);
  assert.equal(hit.id,light.id);
});
test('adding and importing lights restores visibility', () => {
  const store = planner(null).GR_Store;
  store.updateSettings({showCeiling:false});
  store.addItem('downlight',{x:1000,y:1000});
  assert.equal(store.state.settings.showCeiling,true);
  const saved = JSON.parse(store.exportJSON());
  saved.settings.showCeiling = false;
  store.importJSON(JSON.stringify(saved));
  assert.equal(store.state.settings.showCeiling,true);
});
test('adding, deleting and resizing re-grid lights in one undo step', () => {
  const store = planner(null).GR_Store;
  const before = Array.from(store.state.items.filter(it => it.catalogId === 'downlight'),it => [it.x,it.y]);
  store.addItem('downlight');
  assert.equal(store.state.items.filter(it => it.catalogId === 'downlight').length,5);
  store.undo();
  assert.deepEqual(Array.from(store.state.items.filter(it => it.catalogId === 'downlight'),it => [it.x,it.y]),before);
  const extra = store.addItem('downlight');
  store.deleteItem(extra.id);
  store.updateRoom({extWidth:6000},true);
  const lights = store.state.items.filter(it => it.catalogId === 'downlight');
  assert.ok(lights.every(it => it.x > 150 && it.x < 5850));
});
