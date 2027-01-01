/* Shared touch handling for the two canvas viewers. Mouse and pen events pass through. */
(function () {
  'use strict';
  window.GR_bindTouch = function (el, handlers) {
    const fingers = new Map();
    let moved = false, multi = false, start = null;
    function point(e) { return { x: e.clientX, y: e.clientY }; }
    function pair() {
      const [a,b] = Array.from(fingers.values());
      return { x:(a.x+b.x)/2, y:(a.y+b.y)/2, distance:Math.hypot(a.x-b.x,a.y-b.y) };
    }
    function consume(e) { e.preventDefault(); e.stopImmediatePropagation(); }
    el.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'touch') return;
      consume(e);
      const p = point(e);
      fingers.set(e.pointerId,p);
      el.setPointerCapture(e.pointerId);
      if (fingers.size === 1) {
        moved = false; multi = false; start = p;
        if (handlers.start) handlers.start(p);
      } else {
        if (!multi && handlers.cancel) handlers.cancel();
        multi = true;
      }
    }, true);
    el.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'touch' || !fingers.has(e.pointerId)) return;
      consume(e);
      const previousPair = fingers.size >= 2 ? pair() : null;
      const prev = fingers.get(e.pointerId), p = point(e);
      fingers.set(e.pointerId,p);
      if (previousPair) {
        const next = pair();
        if (handlers.pinch) handlers.pinch(previousPair,next,
          previousPair.distance > 1 && next.distance > 1 ? next.distance/previousPair.distance : 1);
      } else if (!multi) {
        if (!moved && Math.hypot(p.x-start.x,p.y-start.y) < 5) return;
        const from = moved ? prev : start;
        moved = true;
        if (handlers.move) handlers.move(from,p);
      }
    }, true);
    function finish(e) {
      if (e.pointerType !== 'touch' || !fingers.has(e.pointerId)) return;
      consume(e);
      fingers.delete(e.pointerId);
      if (fingers.size === 1 && multi) {
        multi = false;
        moved = true;
        start = Array.from(fingers.values())[0];
      }
      if (!fingers.size) {
        if (!moved && !multi && e.type === 'pointerup' && handlers.tap) handlers.tap(point(e));
        if (handlers.end) handlers.end();
      }
    }
    el.addEventListener('pointerup',finish,true);
    el.addEventListener('pointercancel',finish,true);
    el.addEventListener('lostpointercapture',finish,true);
  };
})();
