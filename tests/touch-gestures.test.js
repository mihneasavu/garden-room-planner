const test = require('node:test');
const assert = require('node:assert/strict');
global.window = global;
require('../touch-gestures.js');

function surface() {
  const listeners = {};
  return {
    addEventListener(type,fn) { listeners[type] = fn; },
    setPointerCapture() {},
    send(type,id,x,y,pointerType = 'touch') {
      let consumed = false;
      listeners[type]({ type, pointerId:id, clientX:x, clientY:y, pointerType,
        preventDefault() {}, stopImmediatePropagation() { consumed = true; } });
      return consumed;
    }
  };
}

test('tap selects and dragging pans without generating a tap', () => {
  const el = surface(), events = [];
  GR_bindTouch(el, { tap:p => events.push(['tap',p]), move:(a,b) => events.push(['move',a,b]) });
  el.send('pointerdown',1,10,10);
  el.send('pointerup',1,10,10);
  el.send('pointerdown',2,10,10);
  el.send('pointermove',2,30,10);
  el.send('pointerup',2,30,10);
  assert.deepEqual(events.map(e => e[0]),['tap','move']);
});

test('pinch cancels single-finger drag and supplies zoom ratio', () => {
  const el = surface(), events = [];
  GR_bindTouch(el, { cancel:() => events.push('cancel'), pinch:(a,b,r) => events.push(r),
    tap:() => events.push('tap'), end:() => events.push('end') });
  el.send('pointerdown',1,0,0);
  el.send('pointerdown',2,10,0);
  el.send('pointermove',2,20,0);
  el.send('pointerup',2,20,0);
  el.send('pointerup',1,0,0);
  assert.deepEqual(events,['cancel',2,'end']);
});

test('mouse events pass through and cancelled touches end cleanly', () => {
  const el = surface(), events = [];
  GR_bindTouch(el, { tap:() => events.push('tap'), end:() => events.push('end') });
  assert.equal(el.send('pointerdown',1,0,0,'mouse'),false);
  el.send('pointerdown',2,0,0);
  el.send('pointercancel',2,0,0);
  assert.deepEqual(events,['end']);
});
