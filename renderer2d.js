/* ==========================================================================
   Garden Room Planner — 2D Precision Drafting Renderer (renderer2d.js)
   --------------------------------------------------------------------------
   Renders a crisp, true-scale architectural plan on HTML5 Canvas with:
     - Multi-level square grid (100 mm / 500 mm / 1000 mm)
     - Rulers aligned to room exterior origin (0, 0)
     - Graphic scale bar
     - Hatched structural walls with real openings for doors & windows
     - Electrical, lighting, heating & furniture symbols with height tags
     - Running corner-to-item tape-measure dimensions when selecting/dragging
   ========================================================================== */

(function () {
  'use strict';

  const RULER_SIZE = 28; // px

  function Renderer2D(canvas, store, callbacks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.store = store;
    this.cb = callbacks || {};

    // Camera: screen = (world - cam) * zoom + canvasCenter
    this.zoom = 0.14; // px per mm
    this.camX = 2500;
    this.camY = 1500;

    // Interaction state
    this.mode = 'idle'; // 'idle' | 'pan' | 'drag'
    this.dragItemId = null;
    this.dragStartScreen = { x: 0, y: 0 };
    this.dragStartCam = { x: 0, y: 0 };
    this.dragOffset = { x: 0, y: 0 };
    this.dragHistoryRecorded = false;
    this.hoverItemId = null;
    this.cursorWorld = null;
    this.spaceDown = false;
    this.width = 800;
    this.height = 600;
    this.dpr = window.devicePixelRatio || 1;
    this.dirty = true;
    this.hatchPattern = null;

    this._createPatterns();
    this._bindEvents();
    this.resize();
    this.fitToRoom();
  }

  Renderer2D.prototype._createPatterns = function () {
    const p = document.createElement('canvas');
    p.width = 12;
    p.height = 12;
    const pc = p.getContext('2d');
    pc.fillStyle = '#e5e9ee';
    pc.fillRect(0, 0, 12, 12);
    pc.strokeStyle = '#cbd5e1';
    pc.lineWidth = 1;
    pc.beginPath();
    pc.moveTo(-2, 12);
    pc.lineTo(12, -2);
    pc.moveTo(4, 14);
    pc.lineTo(14, 4);
    pc.stroke();
    this.hatchPattern = this.ctx.createPattern(p, 'repeat');
  };

  Renderer2D.prototype.resize = function () {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    this.width = rect.width;
    this.height = rect.height;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.canvas.style.width = this.width + 'px';
    this.canvas.style.height = this.height + 'px';
    this.dirty = true;
  };

  Renderer2D.prototype.worldToScreen = function (wx, wy) {
    const viewX = this.store.state.settings.showRulers ? RULER_SIZE : 0;
    const viewY = this.store.state.settings.showRulers ? RULER_SIZE : 0;
    const cx = viewX + (this.width - viewX) / 2;
    const cy = viewY + (this.height - viewY) / 2;
    return {
      x: cx + (wx - this.camX) * this.zoom,
      y: cy + (wy - this.camY) * this.zoom,
    };
  };

  Renderer2D.prototype.screenToWorld = function (sx, sy) {
    const viewX = this.store.state.settings.showRulers ? RULER_SIZE : 0;
    const viewY = this.store.state.settings.showRulers ? RULER_SIZE : 0;
    const cx = viewX + (this.width - viewX) / 2;
    const cy = viewY + (this.height - viewY) / 2;
    return {
      x: this.camX + (sx - cx) / this.zoom,
      y: this.camY + (sy - cy) / this.zoom,
    };
  };

  Renderer2D.prototype.fitToRoom = function () {
    const r = this.store.state.room;
    const padMm = 1400; // generous room for dimensions & French door swings
    const viewX = this.store.state.settings.showRulers ? RULER_SIZE : 0;
    const viewY = this.store.state.settings.showRulers ? RULER_SIZE : 0;
    const availW = Math.max(120, this.width - viewX - 40);
    const availH = Math.max(120, this.height - viewY - 40);
    const zx = availW / (r.extWidth + padMm * 2);
    const zy = availH / (r.extDepth + padMm * 2);
    this.zoom = Math.max(0.03, Math.min(0.6, Math.min(zx, zy)));
    // Initial fit
    this.camX = r.extWidth / 2;
    this.camY = r.extDepth / 2;
    this.dirty = true;
    if (this.cb.onZoomChange) this.cb.onZoomChange(this.zoom);
    this.render();
  };

  Renderer2D.prototype.zoomBy = function (factor, anchorSX, anchorSY) {
    const viewX = this.store.state.settings.showRulers ? RULER_SIZE : 0;
    const viewY = this.store.state.settings.showRulers ? RULER_SIZE : 0;
    const ax = typeof anchorSX === 'number' ? anchorSX : (viewX + (this.width - viewX) / 2);
    const ay = typeof anchorSY === 'number' ? anchorSY : (viewY + (this.height - viewY) / 2);
    const before = this.screenToWorld(ax, ay);
    this.zoom = Math.max(0.025, Math.min(1.5, this.zoom * factor));
    const after = this.screenToWorld(ax, ay);
    this.camX += before.x - after.x;
    this.camY += before.y - after.y;
    if (this.cb.onZoomChange) this.cb.onZoomChange(this.zoom);
    this.render();
  };

  Renderer2D.prototype.getCanvasPoint = function (evt) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: evt.clientX - rect.left, y: evt.clientY - rect.top };
  };

  Renderer2D.prototype._bindEvents = function () {
    const self = this;
    let touchItem = null, touchOffset = null, touchHistory = false;
    function touchWorld(p) {
      const sp = self.getCanvasPoint({ clientX:p.x, clientY:p.y });
      return self.screenToWorld(sp.x,sp.y);
    }
    function touchHit(p) {
      const wp = touchWorld(p);
      return window.GR_Geo.hitTest2D(wp.x,wp.y,self.store.state.room,
        self.store.state.items,self.store.state.settings,Math.max(30,20/self.zoom));
    }
    window.GR_bindTouch(this.canvas, {
      start: function (p) {
        touchItem = self.touchMoveItems ? touchHit(p) : null;
        touchHistory = false;
        if (touchItem) {
          const wp = touchWorld(p);
          touchOffset = { x:wp.x-touchItem.x, y:wp.y-touchItem.y };
          self.store.select(touchItem.id);
        }
      },
      move: function (a,b) {
        if (touchItem) {
          const item = self.store.getItem(touchItem.id);
          if (!item) return;
          const def = window.GR_getCatalogItem(item.catalogId);
          const wp = touchWorld(b), s = self.store.state.settings;
          const step = s.snapEnabled ? s.snapStep : 1;
          if (!touchHistory) { self.store.snapshot(); touchHistory = true; }
          if (def.mount.startsWith('wall')) {
            const proj = window.GR_Geo.projectToNearestWall(wp.x,wp.y,self.store.state.room);
            self.store.updateItem(item.id,{wall:proj.wall,offset:window.GR_Geo.snap(proj.offset,step)},false);
          } else {
            self.store.updateItem(item.id,{
              x:window.GR_Geo.snap(wp.x-touchOffset.x,step),
              y:window.GR_Geo.snap(wp.y-touchOffset.y,step)
            },false);
          }
        } else {
          self.camX -= (b.x-a.x)/self.zoom;
          self.camY -= (b.y-a.y)/self.zoom;
          self.render();
        }
      },
      pinch: function (a,b,ratio) {
        const sp = self.getCanvasPoint({clientX:a.x,clientY:a.y});
        self.zoomBy(ratio,sp.x,sp.y);
        self.camX -= (b.x-a.x)/self.zoom;
        self.camY -= (b.y-a.y)/self.zoom;
        self.render();
      },
      tap: function (p) { const hit = touchHit(p); self.store.select(hit ? hit.id : null); self.render(); },
      cancel: function () { touchItem = null; },
      end: function () { touchItem = null; }
    });

    this.canvas.addEventListener('pointerdown', function (e) {
      if (e.button === 1 || e.button === 2 || self.spaceDown) {
        self.mode = 'pan';
        self.dragStartScreen = self.getCanvasPoint(e);
        self.dragStartCam = { x: self.camX, y: self.camY };
        self.canvas.setPointerCapture(e.pointerId);
        self.canvas.style.cursor = 'grabbing';
        e.preventDefault();
        return;
      }
      if (e.button !== 0) return;

      const sp = self.getCanvasPoint(e);
      const wp = self.screenToWorld(sp.x, sp.y);
      const padMm = Math.max(30, 14 / self.zoom);
      const hit = window.GR_Geo.hitTest2D(
        wp.x, wp.y,
        self.store.state.room,
        self.store.state.items,
        self.store.state.settings,
        padMm
      );

      if (hit) {
        self.store.select(hit.id);
        self.mode = 'drag';
        self.dragItemId = hit.id;
        self.dragHistoryRecorded = false;
        self.dragOffset = { x: wp.x - hit.x, y: wp.y - hit.y };
        self.canvas.setPointerCapture(e.pointerId);
        self.canvas.style.cursor = 'move';
        self.render();
      } else {
        if (self.store.selectedId) self.store.select(null);
        // Dragging empty canvas pans smoothly
        self.mode = 'pan';
        self.dragStartScreen = sp;
        self.dragStartCam = { x: self.camX, y: self.camY };
        self.canvas.setPointerCapture(e.pointerId);
        self.canvas.style.cursor = 'grabbing';
        self.render();
      }
    });

    this.canvas.addEventListener('pointermove', function (e) {
      const sp = self.getCanvasPoint(e);
      const wp = self.screenToWorld(sp.x, sp.y);
      self.cursorWorld = wp;
      if (self.cb.onCursorMove) self.cb.onCursorMove(wp);

      if (self.mode === 'pan') {
        const dx = sp.x - self.dragStartScreen.x;
        const dy = sp.y - self.dragStartScreen.y;
        self.camX = self.dragStartCam.x - dx / self.zoom;
        self.camY = self.dragStartCam.y - dy / self.zoom;
        self.render();
        return;
      }

      if (self.mode === 'drag' && self.dragItemId) {
        const item = self.store.getItem(self.dragItemId);
        if (!item) return;
        const def = window.GR_getCatalogItem(item.catalogId);
        if (!def) return;
        const s = self.store.state.settings;
        const useSnap = s.snapEnabled && !e.altKey;
        const step = useSnap ? s.snapStep : 1;

        if (!self.dragHistoryRecorded) {
          self.store.snapshot();
          self.dragHistoryRecorded = true;
        }

        if (def.mount.startsWith('wall')) {
          const proj = window.GR_Geo.projectToNearestWall(wp.x, wp.y, self.store.state.room);
          let off = window.GR_Geo.snap(proj.offset, step);
          self.store.updateItem(item.id, { wall: proj.wall, offset: off }, false);
        } else {
          const nx = window.GR_Geo.snap(wp.x - self.dragOffset.x, step);
          const ny = window.GR_Geo.snap(wp.y - self.dragOffset.y, step);
          self.store.updateItem(item.id, { x: nx, y: ny }, false);
        }
        return;
      }

      // Hover feedback
      const padMm = Math.max(30, 14 / self.zoom);
      const hit = window.GR_Geo.hitTest2D(
        wp.x, wp.y,
        self.store.state.room,
        self.store.state.items,
        self.store.state.settings,
        padMm
      );
      const newHover = hit ? hit.id : null;
      if (newHover !== self.hoverItemId) {
        self.hoverItemId = newHover;
        self.canvas.style.cursor = self.spaceDown ? 'grab' : (newHover ? 'move' : 'crosshair');
        self.render();
      }
    });

    function endDrag(e) {
      if (self.mode !== 'idle') {
        try { self.canvas.releasePointerCapture(e.pointerId); } catch (_) {}
      }
      self.mode = 'idle';
      self.dragItemId = null;
      self.canvas.style.cursor = self.spaceDown ? 'grab' : (self.hoverItemId ? 'move' : 'crosshair');
    }
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);

    this.canvas.addEventListener('pointerleave', function () {
      self.cursorWorld = null;
      if (self.cb.onCursorMove) self.cb.onCursorMove(null);
    });

    this.canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    this.canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      const sp = self.getCanvasPoint(e);
      const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
      self.zoomBy(factor, sp.x, sp.y);
    }, { passive: false });

    // Drag-and-drop directly from catalog sidebar
    this.canvas.addEventListener('dragover', function (e) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });
    this.canvas.addEventListener('drop', function (e) {
      e.preventDefault();
      const catalogId = e.dataTransfer.getData('text/gr-catalog-id');
      if (!catalogId) return;
      const sp = self.getCanvasPoint(e);
      const wp = self.screenToWorld(sp.x, sp.y);
      const def = window.GR_getCatalogItem(catalogId);
      if (!def) return;
      const s = self.store.state.settings;
      const step = s.snapEnabled ? s.snapStep : 1;
      if (def.mount.startsWith('wall')) {
        const proj = window.GR_Geo.projectToNearestWall(wp.x, wp.y, self.store.state.room);
        self.store.addItem(catalogId, {
          wall: proj.wall,
          offset: window.GR_Geo.snap(proj.offset, step),
        });
      } else {
        self.store.addItem(catalogId, {
          x: window.GR_Geo.snap(wp.x, step),
          y: window.GR_Geo.snap(wp.y, step),
        });
      }
      self.render();
    });

    window.addEventListener('keydown', function (e) {
      if (e.code === 'Space' && !isTypingTarget(e.target)) {
        self.spaceDown = true;
        if (self.mode === 'idle') self.canvas.style.cursor = 'grab';
      }
    });
    window.addEventListener('keyup', function (e) {
      if (e.code === 'Space') {
        self.spaceDown = false;
        if (self.mode === 'idle') self.canvas.style.cursor = 'crosshair';
      }
    });
  };

  function isTypingTarget(el) {
    if (!el) return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
  }

  // -------------------------------------------------------------------------
  // MAIN RENDER PASS
  // -------------------------------------------------------------------------
  Renderer2D.prototype.render = function () {
    const ctx = this.ctx;
    const state = this.store.state;
    const room = state.room;
    const s = state.settings;
    const d = window.GR_Geo.getRoomDims(room);
    const W = this.width;
    const H = this.height;
    const rulerOff = s.showRulers ? RULER_SIZE : 0;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Drafting paper background
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, W, H);

    // Clip main viewport area (inside rulers)
    ctx.save();
    ctx.beginPath();
    ctx.rect(rulerOff, rulerOff, W - rulerOff, H - rulerOff);
    ctx.clip();

    // 1. True-scale square grid
    if (s.showGrid) {
      this._drawGrid(ctx, W, H, rulerOff, s);
    }

    // 2. Origin axis guides (0,0 top-left exterior corner)
    this._drawOriginGuides(ctx, d);

    // 3. Transform into mm world coordinates for crisp geometry
    const topLeft = this.worldToScreen(0, 0);
    ctx.save();
    ctx.translate(topLeft.x, topLeft.y);
    ctx.scale(this.zoom, this.zoom);

    const conflicts = window.GR_Geo.findOpeningConflicts(room, state.items);

    // 4. Room floor slab fill (warm timber-like subtle tint)
    ctx.fillStyle = '#fdfbf6';
    ctx.fillRect(d.intLeft, d.intTop, d.intW, d.intD);

    // Re-draw subtle interior grid on top of floor fill so scale is verifiable INSIDE the shed too!
    if (s.showGrid) {
      this._drawFloorGrid(ctx, d, s);
    }

    // 5. Floor items (mats FIRST so bikes/trainers/equipment sit cleanly on top!)
    if (s.showFurniture) {
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < state.items.length; i++) {
          const it = state.items[i];
          const def = window.GR_getCatalogItem(it.catalogId);
          if (!def || def.mount !== 'floor') continue;
          if ((pass === 0) !== !!def.isMat) continue;
          this._drawFloorItem(ctx, it, def, it.id === this.store.selectedId, it.id === this.hoverItemId, s, room);
        }
      }
    }

    // 6. Structural walls (with real cut openings)
    this._drawWalls(ctx, room, d, state.items);

    // 7. Wall openings (French doors, single doors, windows)
    for (let i = 0; i < state.items.length; i++) {
      const it = state.items[i];
      const def = window.GR_getCatalogItem(it.catalogId);
      if (def && def.mount === 'wall-opening') {
        this._drawOpening(ctx, it, def, room, d, it.id === this.store.selectedId, it.id === this.hoverItemId, conflicts.has(it.id), s);
      }
    }

    // 8. Ceiling downlights (dashed circle + warm center + crosshair)
    if (s.showCeiling) {
      for (let i = 0; i < state.items.length; i++) {
        const it = state.items[i];
        const def = window.GR_getCatalogItem(it.catalogId);
        if (def && def.mount === 'ceiling') {
          this._drawCeilingItem(ctx, it, def, it.id === this.store.selectedId, it.id === this.hoverItemId, s);
        }
      }
    }

    // 9. Wall-mounted electrical / switches / heater / exterior items
    for (let i = 0; i < state.items.length; i++) {
      const it = state.items[i];
      const def = window.GR_getCatalogItem(it.catalogId);
      if (def && (def.mount === 'wall-interior' || def.mount === 'wall-exterior')) {
        this._drawWallFixture(ctx, it, def, room, d, it.id === this.store.selectedId, it.id === this.hoverItemId, s);
      }
    }

    // 10. Dimensions (overall exterior, internal, wall thickness)
    if (s.showDims) {
      this._drawRoomDimensions(ctx, d);
    }

    // 11. Live running dimensions for currently selected item
    const sel = this.store.getSelected();
    if (sel) {
      this._drawSelectedDimensions(ctx, sel, room, d);
    }

    // 12. Wall cardinal labels (Back N / Front S / Left W / Right E)
    this._drawWallTags(ctx, d);

    ctx.restore(); // end world transform

    // 13. Scale bar & grid legend (screen-space, bottom-left)
    this._drawScaleBar(ctx, rulerOff, H, s);

    ctx.restore(); // end viewport clip

    // 14. Precision rulers along top and left
    if (s.showRulers) {
      this._drawRulers(ctx, W, H, s);
    }

    ctx.restore();
  };

  Renderer2D.prototype._drawGrid = function (ctx, W, H, rulerOff, s) {
    const w0 = this.screenToWorld(rulerOff, rulerOff);
    const w1 = this.screenToWorld(W, H);
    const minor = s.gridMinor || 100;
    const mid = minor * 5; // 500 mm
    const major = s.gridMajor || 1000;

    // Minor grid (100 mm squares) — show clearly whenever >= 6 px apart
    const minorPx = minor * this.zoom;
    if (minorPx >= 5) {
      const alpha = Math.min(1, (minorPx - 5) / 10);
      ctx.strokeStyle = 'rgba(148, 163, 184, ' + (0.28 * alpha).toFixed(3) + ')';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const startX = Math.floor(w0.x / minor) * minor;
      const startY = Math.floor(w0.y / minor) * minor;
      for (let x = startX; x <= w1.x; x += minor) {
        if (x % major === 0 || x % mid === 0) continue;
        const sx = Math.round(this.worldToScreen(x, 0).x) + 0.5;
        ctx.moveTo(sx, rulerOff);
        ctx.lineTo(sx, H);
      }
      for (let y = startY; y <= w1.y; y += minor) {
        if (y % major === 0 || y % mid === 0) continue;
        const sy = Math.round(this.worldToScreen(0, y).y) + 0.5;
        ctx.moveTo(rulerOff, sy);
        ctx.lineTo(W, sy);
      }
      ctx.stroke();
    }

    // Mid grid (500 mm squares)
    const midPx = mid * this.zoom;
    if (midPx >= 8) {
      ctx.strokeStyle = 'rgba(100, 116, 139, 0.28)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const startX = Math.floor(w0.x / mid) * mid;
      const startY = Math.floor(w0.y / mid) * mid;
      for (let x = startX; x <= w1.x; x += mid) {
        if (x % major === 0) continue;
        const sx = Math.round(this.worldToScreen(x, 0).x) + 0.5;
        ctx.moveTo(sx, rulerOff);
        ctx.lineTo(sx, H);
      }
      for (let y = startY; y <= w1.y; y += mid) {
        if (y % major === 0) continue;
        const sy = Math.round(this.worldToScreen(0, y).y) + 0.5;
        ctx.moveTo(rulerOff, sy);
        ctx.lineTo(W, sy);
      }
      ctx.stroke();
    }

    // Major grid (1000 mm / 1 metre squares)
    ctx.strokeStyle = 'rgba(59, 130, 246, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const startX = Math.floor(w0.x / major) * major;
    const startY = Math.floor(w0.y / major) * major;
    for (let x = startX; x <= w1.x; x += major) {
      const sx = Math.round(this.worldToScreen(x, 0).x) + 0.5;
      ctx.moveTo(sx, rulerOff);
      ctx.lineTo(sx, H);
    }
    for (let y = startY; y <= w1.y; y += major) {
      const sy = Math.round(this.worldToScreen(0, y).y) + 0.5;
      ctx.moveTo(rulerOff, sy);
      ctx.lineTo(W, sy);
    }
    ctx.stroke();
  };

  Renderer2D.prototype._drawFloorGrid = function (ctx, d, s) {
    const minor = s.gridMinor || 100;
    const mid = minor * 5;
    const major = s.gridMajor || 1000;
    ctx.save();
    ctx.beginPath();
    ctx.rect(d.intLeft, d.intTop, d.intW, d.intD);
    ctx.clip();

    if (minor * this.zoom >= 7) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
      ctx.lineWidth = 1 / this.zoom;
      ctx.beginPath();
      for (let x = Math.ceil(d.intLeft / minor) * minor; x < d.intRight; x += minor) {
        if (x % major === 0 || x % mid === 0) continue;
        ctx.moveTo(x, d.intTop);
        ctx.lineTo(x, d.intBottom);
      }
      for (let y = Math.ceil(d.intTop / minor) * minor; y < d.intBottom; y += minor) {
        if (y % major === 0 || y % mid === 0) continue;
        ctx.moveTo(d.intLeft, y);
        ctx.lineTo(d.intRight, y);
      }
      ctx.stroke();
    }

    if (mid * this.zoom >= 10) {
      ctx.strokeStyle = 'rgba(100, 116, 139, 0.26)';
      ctx.lineWidth = 1 / this.zoom;
      ctx.beginPath();
      for (let x = Math.ceil(d.intLeft / mid) * mid; x < d.intRight; x += mid) {
        if (x % major === 0) continue;
        ctx.moveTo(x, d.intTop);
        ctx.lineTo(x, d.intBottom);
      }
      for (let y = Math.ceil(d.intTop / mid) * mid; y < d.intBottom; y += mid) {
        if (y % major === 0) continue;
        ctx.moveTo(d.intLeft, y);
        ctx.lineTo(d.intRight, y);
      }
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(59, 130, 246, 0.25)';
    ctx.lineWidth = 1.2 / this.zoom;
    ctx.beginPath();
    for (let x = Math.ceil(d.intLeft / major) * major; x < d.intRight; x += major) {
      ctx.moveTo(x, d.intTop);
      ctx.lineTo(x, d.intBottom);
    }
    for (let y = Math.ceil(d.intTop / major) * major; y < d.intBottom; y += major) {
      ctx.moveTo(d.intLeft, y);
      ctx.lineTo(d.intRight, y);
    }
    ctx.stroke();
    ctx.restore();
  };

  Renderer2D.prototype._drawOriginGuides = function (ctx, d) {
    const o = this.worldToScreen(0, 0);
    ctx.save();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(o.x, o.y, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#475569';
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Consolas, monospace';
    ctx.fillText('(0,0)', o.x - 32, o.y - 6);
    ctx.restore();
  };

  Renderer2D.prototype._drawWalls = function (ctx, room, d, items) {
    const lw = Math.max(1.5 / this.zoom, 10);
    const fill = '#334155';

    // Draw the 4 corner blocks solidly first
    ctx.fillStyle = this.hatchPattern || fill;
    // NW, NE, SW, SE corner squares
    const corners = [
      [0, 0, d.t, d.t],
      [d.intRight, 0, d.t, d.t],
      [0, d.intBottom, d.t, d.t],
      [d.intRight, d.intBottom, d.t, d.t],
    ];
    for (const c of corners) {
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(c[0], c[1], c[2], c[3]);
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = lw;
      ctx.strokeRect(c[0], c[1], c[2], c[3]);
    }

    // For each wall, draw solid segments between openings (ignoring elevation so ALL windows show clearly in plan)
    const walls = window.GR_Geo.WALLS;
    for (let wi = 0; wi < walls.length; wi++) {
      const wall = walls[wi];
      const segs = window.GR_Geo.getWallPlanSegments(wall, room, items);
      for (let i = 0; i < segs.length; i++) {
        const seg = segs[i];
        if (seg.type !== 'solid') continue;
        let rx, ry, rw, rh;
        if (wall === 'north') {
          rx = d.intLeft + seg.start; ry = 0; rw = seg.end - seg.start; rh = d.t;
        } else if (wall === 'south') {
          rx = d.intLeft + seg.start; ry = d.intBottom; rw = seg.end - seg.start; rh = d.t;
        } else if (wall === 'west') {
          rx = 0; ry = d.intTop + seg.start; rw = d.t; rh = seg.end - seg.start;
        } else {
          rx = d.intRight; ry = d.intTop + seg.start; rw = d.t; rh = seg.end - seg.start;
        }
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(rx, ry, rw, rh);
        // Subtle architectural diagonal lines inside wall thickness
        ctx.save();
        ctx.beginPath();
        ctx.rect(rx, ry, rw, rh);
        ctx.clip();
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = Math.max(0.8 / this.zoom, 4);
        const step = 120;
        const maxDim = Math.max(rw, rh) + Math.min(rw, rh);
        ctx.beginPath();
        for (let k = -maxDim; k < maxDim * 2; k += step) {
          ctx.moveTo(rx + k, ry);
          ctx.lineTo(rx + k - rh, ry + rh);
        }
        ctx.stroke();
        ctx.restore();

        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = lw;
        ctx.strokeRect(rx, ry, rw, rh);
      }
    }
  };

  Renderer2D.prototype._drawOpening = function (ctx, it, def, room, d, isSel, isHover, isConflict, s) {
    const fr = window.GR_Geo.getWallItemFrame(it, room);
    const w = it.width;
    const t = d.t;
    const hw = w / 2;
    const ht = t / 2;
    const lw = Math.max(1.2 / this.zoom, 8);

    ctx.save();
    ctx.translate(fr.cx, fr.cy);
    // Rotate so local +X runs along wall, local +Y points INTO room (inward normal)
    ctx.rotate(fr.angle);

    // Clear opening background (slightly tinted)
    ctx.fillStyle = isConflict ? 'rgba(239,68,68,0.22)' : '#ffffff';
    ctx.fillRect(-hw, -ht, w, t);

    // Selection/hover highlight
    if (isSel || isHover || isConflict) {
      ctx.strokeStyle = isConflict ? '#dc2626' : (isSel ? '#2563eb' : '#60a5fa');
      ctx.lineWidth = lw * 2.1;
      ctx.strokeRect(-hw - 12, -ht - 12, w + 24, t + 24);
    }

    // Jamb end caps
    ctx.fillStyle = '#334155';
    ctx.fillRect(-hw, -ht, 42, t);
    ctx.fillRect(hw - 42, -ht, 42, t);

    const innerW = Math.max(40, w - 84);

    if (def.symbol === 'french-door') {
      const leaf = innerW / 2;
      const swingDir = it.swing === 'in' ? 1 : -1; // +Y is inside, -Y is outside
      const hingeY = swingDir * (ht - 18);

      // Threshold lines
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = lw * 0.7;
      ctx.beginPath();
      ctx.moveTo(-hw, -ht); ctx.lineTo(hw, -ht);
      ctx.moveTo(-hw, ht);  ctx.lineTo(hw, ht);
      ctx.stroke();

      // Double swing arcs
      if (s.showSwings) {
        ctx.save();
        ctx.strokeStyle = 'rgba(37, 99, 235, 0.55)';
        ctx.lineWidth = lw * 0.8;
        ctx.setLineDash([45, 35]);
        // Left leaf arc
        ctx.beginPath();
        if (swingDir > 0) ctx.arc(-hw + 42, hingeY, leaf, 0, Math.PI / 2, false);
        else ctx.arc(-hw + 42, hingeY, leaf, -Math.PI / 2, 0, false);
        ctx.stroke();
        // Right leaf arc
        ctx.beginPath();
        if (swingDir > 0) ctx.arc(hw - 42, hingeY, leaf, Math.PI / 2, Math.PI, false);
        else ctx.arc(hw - 42, hingeY, leaf, Math.PI, Math.PI * 1.5, false);
        ctx.stroke();
        ctx.restore();

        // Drawn door leaves open at preview angle (e.g. 85° crisp architectural look)
        const ang = Math.PI * 0.42 * swingDir;
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = Math.max(lw * 1.4, 22);
        ctx.beginPath();
        // Left leaf
        ctx.moveTo(-hw + 42, hingeY);
        ctx.lineTo(-hw + 42 + Math.cos(ang) * leaf, hingeY + Math.sin(ang) * leaf);
        // Right leaf
        ctx.moveTo(hw - 42, hingeY);
        ctx.lineTo(hw - 42 - Math.cos(ang) * leaf, hingeY + Math.sin(ang) * leaf);
        ctx.stroke();
      } else {
        // Closed double leaves
        ctx.fillStyle = '#bae6fd';
        ctx.fillRect(-hw + 42, -16, innerW, 32);
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = lw;
        ctx.strokeRect(-hw + 42, -16, innerW, 32);
      }

    } else if (def.symbol === 'single-door') {
      const leaf = innerW;
      const swingDir = it.swing === 'in' ? 1 : -1;
      const isLeft = it.hinge !== 'right';
      const hingeX = isLeft ? (-hw + 42) : (hw - 42);
      const hingeY = swingDir * (ht - 18);

      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = lw * 0.7;
      ctx.beginPath();
      ctx.moveTo(-hw, -ht); ctx.lineTo(hw, -ht);
      ctx.moveTo(-hw, ht);  ctx.lineTo(hw, ht);
      ctx.stroke();

      if (s.showSwings) {
        ctx.save();
        ctx.strokeStyle = 'rgba(37, 99, 235, 0.55)';
        ctx.lineWidth = lw * 0.8;
        ctx.setLineDash([45, 35]);
        ctx.beginPath();
        if (isLeft && swingDir > 0) ctx.arc(hingeX, hingeY, leaf, 0, Math.PI / 2, false);
        else if (isLeft && swingDir < 0) ctx.arc(hingeX, hingeY, leaf, -Math.PI / 2, 0, false);
        else if (!isLeft && swingDir > 0) ctx.arc(hingeX, hingeY, leaf, Math.PI / 2, Math.PI, false);
        else ctx.arc(hingeX, hingeY, leaf, Math.PI, Math.PI * 1.5, false);
        ctx.stroke();
        ctx.restore();

        const dirX = isLeft ? 1 : -1;
        const ang = Math.PI * 0.44 * swingDir;
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = Math.max(lw * 1.5, 24);
        ctx.beginPath();
        ctx.moveTo(hingeX, hingeY);
        ctx.lineTo(hingeX + dirX * Math.cos(ang) * leaf, hingeY + Math.sin(ang) * leaf);
        ctx.stroke();
      }

    } else if (def.symbol === 'wall-vent') {
      // 150 mm through-wall exhaust duct sleeve + exterior cowl louver
      ctx.fillStyle = '#e0f2fe';
      ctx.strokeStyle = '#0f766e';
      ctx.lineWidth = lw;
      ctx.fillRect(-hw + 12, -ht, w - 24, t);
      ctx.strokeRect(-hw + 12, -ht, w - 24, t);
      // Duct centerline
      ctx.strokeStyle = '#0284c7';
      ctx.setLineDash([28, 22]);
      ctx.beginPath();
      ctx.moveTo(0, -ht - 30);
      ctx.lineTo(0, ht + 20);
      ctx.stroke();
      ctx.setLineDash([]);
      // Exterior cowl hood
      ctx.fillStyle = '#334155';
      ctx.fillRect(-hw - 10, -ht - 34, w + 20, 34);
    } else {
      // Window: exterior projecting sill + twin glazing panes + mullions
      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(-hw + 42, -ht * 0.35, innerW, t * 0.7);
      // Outer sill line
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = lw * 0.8;
      ctx.beginPath();
      ctx.moveTo(-hw - 20, -ht - 24);
      ctx.lineTo(hw + 20, -ht - 24);
      ctx.stroke();
      // Wall edge continuity
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(-hw, -ht); ctx.lineTo(hw, -ht);
      ctx.moveTo(-hw, ht);  ctx.lineTo(hw, ht);
      ctx.stroke();
      // Double glazing lines
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = Math.max(lw * 1.1, 10);
      ctx.beginPath();
      ctx.moveTo(-hw + 42, -16); ctx.lineTo(hw - 42, -16);
      ctx.moveTo(-hw + 42,  16); ctx.lineTo(hw - 42,  16);
      ctx.stroke();
      // Mullions
      const panes = Math.max(1, it.panes || 2);
      if (panes > 1) {
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = Math.max(lw * 1.3, 18);
        for (let p = 1; p < panes; p++) {
          const mx = -hw + 42 + (innerW * p) / panes;
          ctx.beginPath();
          ctx.moveTo(mx, -ht + 8);
          ctx.lineTo(mx, ht - 8);
          ctx.stroke();
        }
      }
    }

    ctx.restore();

    // Upright label: windows go outside so they never collide with interior heaters/dimensions;
    // doors go slightly inside so they never collide with outward swing arcs!
    if (s.showLabels) {
      const tagText = (it.label || def.shortLabel) + (s.showHeights && def.symbol === 'window' ? ' · sill ' + it.elevation : '');
      const offDist = d.t / 2 + 145;
      const side = (def.symbol === 'window' || def.symbol === 'wall-vent') ? -1 : 1;
      const lx = fr.cx + fr.nx * offDist * side;
      const ly = fr.cy + fr.ny * offDist * side;
      const verticalWall = (it.wall === 'west' || it.wall === 'east');
      this._drawPillLabel(ctx, lx, ly, tagText, isSel ? '#1d4ed8' : (def.symbol === 'wall-vent' ? '#0f766e' : '#334155'), '#ffffff', verticalWall && def.symbol === 'window' ? (it.wall === 'west' ? -Math.PI / 2 : Math.PI / 2) : 0);
    }
  };

  Renderer2D.prototype._drawWallFixture = function (ctx, it, def, room, d, isSel, isHover, s) {
    const fr = window.GR_Geo.getWallItemFrame(it, room);
    const lw = Math.max(1.2 / this.zoom, 6);
    const sym = def.symbol;

    ctx.save();
    ctx.translate(fr.cx, fr.cy);
    ctx.rotate(fr.angle);

    // Draw a readable architectural fixture symbol that stays visible even zoomed out
    const drawW = Math.max(it.width, (sym === 'heater' || sym === 'consumer-unit') ? it.width : 120);
    const drawD = Math.max(it.depth, 62);
    const hw = drawW / 2;
    const hd = drawD / 2;

    if (isSel || isHover) {
      ctx.fillStyle = isSel ? 'rgba(37, 99, 235, 0.16)' : 'rgba(96, 165, 250, 0.12)';
      ctx.strokeStyle = isSel ? '#2563eb' : '#60a5fa';
      ctx.lineWidth = lw * 1.8;
      ctx.fillRect(-hw - 26, -hd - 26, drawW + 52, drawD + 52);
      ctx.strokeRect(-hw - 26, -hd - 26, drawW + 52, drawD + 52);
    }

    if (sym === 'wall-shelf') {
      ctx.fillStyle = '#d9b98c';
      ctx.strokeStyle = isSel ? '#2563eb' : '#8b633d';
      ctx.lineWidth = lw;
      ctx.fillRect(-hw,-hd,drawW,drawD);
      ctx.strokeRect(-hw,-hd,drawW,drawD);
      ctx.fillStyle = '#80664b';
      ctx.fillRect(-hw+drawW*0.18,-hd,16,drawD);
      ctx.fillRect(hw-drawW*0.18-16,-hd,16,drawD);
    } else if (sym === 'road-bike') {
      ctx.fillStyle = 'rgba(225,29,72,0.08)';
      ctx.strokeStyle = isSel ? '#2563eb' : '#e11d48';
      ctx.lineWidth = lw;
      ctx.fillRect(-hw, -hd, drawW, drawD);
      ctx.strokeRect(-hw, -hd, drawW, drawD);
      ctx.fillStyle = '#18202b';
      ctx.fillRect(-hw, -16, drawW*0.40, 32);
      ctx.fillRect(hw-drawW*0.40, -16, drawW*0.40, 32);
      ctx.fillRect(-drawW*0.28, -65, 230, 130);
      ctx.fillRect(drawW*0.26, -hd, 35, drawD);
    } else if (sym === 'heater') {
      ctx.fillStyle = '#fee2e2';
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = lw * 1.2;
      ctx.fillRect(-hw, -hd, drawW, drawD);
      ctx.strokeRect(-hw, -hd, drawW, drawD);
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = lw * 0.7;
      ctx.beginPath();
      for (let x = -hw + 70; x < hw - 30; x += 70) {
        ctx.moveTo(x, -hd + 10);
        ctx.lineTo(x, hd - 10);
      }
      ctx.stroke();
    } else if (sym === 'consumer-unit') {
      ctx.fillStyle = '#e2e8f0';
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = lw * 1.3;
      ctx.fillRect(-hw, -hd, drawW, drawD);
      ctx.strokeRect(-hw, -hd, drawW, drawD);
      // Diagonal split (standard CU symbol)
      ctx.beginPath();
      ctx.moveTo(-hw, -hd); ctx.lineTo(hw, hd);
      ctx.moveTo(-hw, hd);  ctx.lineTo(hw, -hd);
      ctx.stroke();
    } else if (sym === 'switch-1g' || sym === 'switch-2g') {
      // Crisp switch symbol: circle with diagonal rocker arm(s)
      ctx.fillStyle = '#ede9fe';
      ctx.strokeStyle = '#6d28d9';
      ctx.lineWidth = lw * 1.3;
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(hd * 0.9, 44), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(52, 58);
      if (sym === 'switch-2g') {
        ctx.moveTo(0, -10);
        ctx.lineTo(-52, 58);
      }
      ctx.stroke();
    } else if (sym === 'wall-light') {
      ctx.fillStyle = '#fef3c7';
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = lw * 1.3;
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(hd * 0.85, 42), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-28, -28); ctx.lineTo(28, 28);
      ctx.moveTo(28, -28);  ctx.lineTo(-28, 28);
      ctx.stroke();
    } else {
      // Sockets & Data points: architectural semi-circle / bar faceplate
      ctx.fillStyle = sym === 'data' ? '#e0f2fe' : (sym === 'socket-outdoor' ? '#ccfbf1' : '#fef3c7');
      ctx.strokeStyle = def.color;
      ctx.lineWidth = lw * 1.3;
      ctx.fillRect(-hw, -hd, drawW, drawD);
      ctx.strokeRect(-hw, -hd, drawW, drawD);

      // Pin/prong indicator ticks
      ctx.fillStyle = def.color;
      if (sym === 'socket-double' || sym === 'socket-outdoor') {
        ctx.beginPath();
        ctx.arc(-drawW * 0.24, 0, 12, 0, Math.PI * 2);
        ctx.arc( drawW * 0.24, 0, 12, 0, Math.PI * 2);
        ctx.fill();
      } else if (sym === 'data') {
        ctx.fillRect(-18, -14, 36, 28);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, 13, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // Label + height tag offset into the room (or outside for exterior fixtures)
    if (s.showLabels) {
      const sign = def.mount === 'wall-exterior' ? -1 : 1;
      const dist = (def.mount === 'wall-exterior' ? (it.depth + 95) : (it.depth + 115));
      const lx = fr.cx + fr.nx * sign * dist;
      const ly = fr.cy + fr.ny * sign * dist;
      const label = (it.label || def.shortLabel) + (s.showHeights ? ' · ' + it.elevation : '');
      this._drawPillLabel(ctx, lx, ly, label, isSel ? '#1d4ed8' : def.color, 'rgba(255,255,255,0.92)');
    }
  };

  Renderer2D.prototype._drawCeilingItem = function (ctx, it, def, isSel, isHover, s) {
    const r = Math.max(it.width / 2, 72);
    const lw = Math.max(1.2 / this.zoom, 6);
    ctx.save();
    ctx.translate(it.x, it.y);

    if (isSel || isHover) {
      ctx.strokeStyle = isSel ? '#2563eb' : '#60a5fa';
      ctx.lineWidth = lw * 2;
      ctx.beginPath();
      ctx.arc(0, 0, r + 32, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(254, 240, 138, 0.35)';
    ctx.strokeStyle = '#ca8a04';
    ctx.lineWidth = lw;
    ctx.setLineDash([28, 22]);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);

    // Crosshair center
    ctx.beginPath();
    ctx.moveTo(-r * 0.55, 0); ctx.lineTo(r * 0.55, 0);
    ctx.moveTo(0, -r * 0.55); ctx.lineTo(0, r * 0.55);
    ctx.stroke();
    ctx.restore();

    if (s.showLabels) {
      this._drawPillLabel(ctx, it.x, it.y + r + 78, it.label || def.shortLabel, '#a16207', 'rgba(254,252,232,0.92)');
    }
  };

  Renderer2D.prototype._drawFloorItem = function (ctx, it, def, isSel, isHover, s, room) {
    if (it.folded && def.symbol === 'speediance') def = Object.assign({},def,{symbol:'speediance-folded'});
    const hw = it.width / 2;
    const hh = it.depth / 2;
    const lw = Math.max(1.2 / this.zoom, 7);

    // Draw dynamic Meaco AC rear exhaust hose in world coordinates BEFORE rotating into unit frame
    if (def.symbol === 'meaco-ac' && room) {
      const duct = window.GR_Geo.getRearDuctSegment(it, room, (def.defaults && def.defaults.ductMaxLen) || 1800);
      if (duct.len > 10) {
        const col = duct.withinMax ? '#0284c7' : '#d97706';
        ctx.save();
        ctx.lineCap = 'butt';
        // Outer hose casing (exact 150 mm Ø)
        ctx.strokeStyle = duct.withinMax ? 'rgba(226, 232, 240, 0.95)' : 'rgba(254, 243, 199, 0.95)';
        ctx.lineWidth = 150;
        ctx.beginPath();
        ctx.moveTo(duct.startX, duct.startY);
        ctx.lineTo(duct.endX, duct.endY);
        ctx.stroke();
        // Corrugated ribs along the 150 mm flexible hose
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(lw * 0.9, 10);
        ctx.beginPath();
        const segLen = Math.hypot(duct.endX - duct.startX, duct.endY - duct.startY);
        const px = -duct.by * 75;
        const py = duct.bx * 75;
        ctx.moveTo(duct.startX + px, duct.startY + py);
        ctx.lineTo(duct.endX + px, duct.endY + py);
        ctx.moveTo(duct.startX - px, duct.startY - py);
        ctx.lineTo(duct.endX - px, duct.endY - py);
        for (let t = 45; t < segLen - 10; t += 60) {
          const rx = duct.startX + duct.bx * t;
          const ry = duct.startY + duct.by * t;
          ctx.moveTo(rx + px, ry + py);
          ctx.lineTo(rx - px, ry - py);
        }
        ctx.stroke();
        // Wall collar dot
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(duct.endX, duct.endY, 36, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    ctx.save();
    ctx.translate(it.x, it.y);
    ctx.rotate((it.rot || 0) * Math.PI / 180);

    if (def.symbol === 'speediance' || def.symbol === 'speediance-folded') {
      // Speediance specifies at least 100 mm behind the machine.
      ctx.save();
      ctx.fillStyle = 'rgba(14,165,233,0.18)';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = lw;
      ctx.fillRect(-hw,-hh-100,it.width,100);
      ctx.strokeRect(-hw,-hh-100,it.width,100);
      if (isSel && s.showLabels) {
        ctx.font = '600 ' + Math.max(11/this.zoom,35) + 'px system-ui, sans-serif';
        ctx.fillStyle = '#0369a1';
        ctx.textAlign = 'left';
        ctx.fillText('Rear gap ≥ 100 mm',hw+70,-hh-40);
      }
      ctx.restore();
    }

    // Subtle soft drop shadow (skip for thin floor mats)
    if (!def.isMat) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.08)';
      ctx.fillRect(-hw + 20, -hh + 20, it.width, it.depth);
    }

    if (def.symbol === 'mat') {
      ctx.fillStyle = '#334155';
      ctx.globalAlpha = 0.2;
      ctx.fillRect(-hw, -hh, it.width, it.depth);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = def.id === 'wahoo-floormat' ? '#0284c7' : '#475569';
      ctx.lineWidth = lw * 1.1;
      ctx.setLineDash([60, 40]);
      ctx.strokeRect(-hw, -hh, it.width, it.depth);
      ctx.setLineDash([]);
    } else if (def.symbol === 'road-bike') {
      // Top-down generic size M road bike (1690 mm L × 440 mm bar W)
      // Rear tire (-X) & Front tire (+X), 700c wheel outer Ø ≈ 680 mm
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-hw, -16, 680, 32);           // rear wheel top-down profile
      ctx.fillRect(hw - 680, -16, 680, 32);      // front wheel top-down profile
      // Frame top tube & seatstays
      ctx.strokeStyle = '#e11d48';
      ctx.lineWidth = Math.max(lw * 2.2, 26);
      ctx.beginPath();
      ctx.moveTo(-hw + 340, 0);
      ctx.lineTo(hw - 360, 0);
      ctx.stroke();
      // Saddle
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(-hw + 360, -72, 265, 144, 48) : ctx.rect(-hw + 360, -72, 265, 144);
      ctx.fill();
      // Drop handlebars (440 mm outer-to-outer) + brake hoods
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = Math.max(lw * 2.0, 28);
      ctx.beginPath();
      ctx.moveTo(hw - 330, -hh + 18);
      ctx.lineTo(hw - 330,  hh - 18);
      ctx.stroke();
      ctx.fillStyle = '#334155';
      ctx.fillRect(hw - 330, -hh + 8, 95, 32);
      ctx.fillRect(hw - 330,  hh - 40, 95, 32);
    } else if (def.symbol === 'kickr-setup') {
      // Official Wahoo KICKR Trainer Floormat (1981 × 914 × 6 mm)
      ctx.fillStyle = 'rgba(30, 41, 59, 0.16)';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = lw * 1.3;
      ctx.fillRect(-hw, -hh, it.width, it.depth);
      ctx.strokeRect(-hw, -hh, it.width, it.depth);
      // Inner subtle blue mat stripe
      ctx.strokeStyle = 'rgba(2, 132, 199, 0.35)';
      ctx.lineWidth = lw * 0.7;
      ctx.strokeRect(-hw + 38, -hh + 38, it.width - 76, it.depth - 76);

      // Wahoo KICKR v6 trainer legs (711 mm wide × 508 mm long at rear -X side)
      const kx = -hw + 390;
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = lw;
      // Wide outrigger legs
      ctx.fillRect(kx - 220, -355, 80, 711);
      ctx.fillRect(kx - 220, -60, 440, 120);
      // Main flywheel disc casing
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(kx - 140, -145, 290, 290);
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(kx - 30, -148, 60, 296);

      // Mounted size M road bike extending forward (~1700 mm overall)
      const fx = -hw + 1690;
      // Front wheel riser block + front 700c wheel
      ctx.fillStyle = 'rgba(71, 85, 105, 0.55)';
      ctx.fillRect(fx - 460, -70, 255, 140);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(fx - 680, -16, 680, 32);
      // Frame top tube
      ctx.strokeStyle = '#e11d48';
      ctx.lineWidth = Math.max(lw * 2.1, 26);
      ctx.beginPath();
      ctx.moveTo(kx, 0);
      ctx.lineTo(fx - 340, 0);
      ctx.stroke();
      // Saddle
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(kx + 220, -72, 260, 144, 48) : ctx.rect(kx + 220, -72, 260, 144);
      ctx.fill();
      // Drop handlebars (440 mm)
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = Math.max(lw * 2.0, 28);
      ctx.beginPath();
      ctx.moveTo(fx - 320, -220);
      ctx.lineTo(fx - 320,  220);
      ctx.stroke();
      ctx.fillStyle = '#334155';
      ctx.fillRect(fx - 320, -228, 95, 30);
      ctx.fillRect(fx - 320,  198, 95, 30);
    } else if (def.symbol === 'speediance') {
      // Optional dashed exercise clearance zone (when selected or swings/guides enabled)
      if (isSel || s.showSwings) {
        ctx.save();
        ctx.strokeStyle = isSel ? '#b45309' : 'rgba(180,83,9,0.55)';
        ctx.lineWidth = lw * 0.8;
        ctx.setLineDash([48, 36]);
        ctx.strokeRect(-hw - 610, -hh, it.width + 1220, it.depth + 915);
        if (isSel && s.showLabels) {
          ctx.font = '600 ' + Math.max(11/this.zoom,35) + 'px system-ui, sans-serif';
          ctx.fillStyle = '#92400e';
          ctx.textAlign = 'center';
          ctx.fillText('Optional exercise area',0,hh+915+Math.max(14/this.zoom,45));
        }
        ctx.restore();
      }
      // Flip-down standing platform (full 690 × 1220 mm footprint)
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = lw;
      ctx.fillRect(-hw, -hh, it.width, it.depth);
      ctx.strokeRect(-hw, -hh, it.width, it.depth);
      // Anti-slip textured deck area
      ctx.fillStyle = '#475569';
      ctx.fillRect(-hw + 38, -hh + 370, it.width - 76, it.depth - 410);
      // Subtle grip stripes
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.32)';
      ctx.lineWidth = lw * 0.6;
      for (let y = -hh + 450; y < hh - 60; y += 110) {
        ctx.beginPath();
        ctx.moveTo(-hw + 70, y);
        ctx.lineTo(hw - 70, y);
        ctx.stroke();
      }
      // Upright tower housing at back (-Y, 690 × 370 mm)
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-hw, -hh, it.width, 370);
      ctx.strokeRect(-hw, -hh, it.width, 370);
      // 23.8" rotating screen bar
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(-260, -hh + 315, 520, 32);
    } else if (def.symbol === 'speediance-folded') {
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = lw;
      ctx.fillRect(-hw, -hh, it.width, it.depth);
      ctx.strokeRect(-hw, -hh, it.width, it.depth);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(-260, hh - 55, 520, 28);
    } else if (def.symbol === 'treadmill') {
      if (it.folded) {
        ctx.fillStyle = '#334155';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = lw;
        ctx.fillRect(-hw,-hh,it.width,it.depth);
        ctx.strokeRect(-hw,-hh,it.width,it.depth);
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(-it.width*0.18,-it.depth*0.39,it.width*0.13,it.depth*0.78);
        ctx.fillStyle = '#64748b';
        ctx.fillRect(hw-it.width*0.2,-hh,it.width*0.2,it.depth);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(hw-it.width*0.13,-it.depth*0.23,it.width*0.07,it.depth*0.46);
      } else {
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = lw;
      ctx.fillRect(-hw,-hh,it.width,it.depth);
      ctx.strokeRect(-hw,-hh,it.width,it.depth);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-hw+it.width*0.06,-hh+it.depth*0.13,it.width*0.72,it.depth*0.74);
      ctx.fillStyle = '#64748b';
      ctx.fillRect(hw-it.width*0.18,-hh,it.width*0.18,it.depth);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(hw-it.width*0.25,-hh*0.85,it.width*0.08,it.depth*0.85);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(hw-it.width*0.235,-hh*0.5,it.width*0.045,it.depth*0.5);
      }
    } else if (def.symbol === 'bench') {
      // Foot frame bars
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-hw - 35, -hh + 80, it.width + 70, 50);
      ctx.fillRect(-hw - 35,  hh - 130, it.width + 70, 50);
      // Padded bench top
      ctx.fillStyle = '#475569';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = lw;
      ctx.fillRect(-hw, -hh, it.width, it.depth);
      ctx.strokeRect(-hw, -hh, it.width, it.depth);
      // Seat / backrest split
      ctx.beginPath();
      ctx.moveTo(-hw, hh - 380);
      ctx.lineTo(hw, hh - 380);
      ctx.stroke();
    } else if (def.symbol === 'meaco-ac') {
      // Official 500 mm airflow clearance halo
      if (isSel || s.showSwings) {
        ctx.save();
        ctx.strokeStyle = isSel ? 'rgba(2, 132, 199, 0.55)' : 'rgba(2, 132, 199, 0.25)';
        ctx.lineWidth = lw * 0.7;
        ctx.setLineDash([42, 32]);
        ctx.strokeRect(-hw - 500, -hh - 200, it.width + 1000, it.depth + 700);
        ctx.restore();
      }
      // Body (white/cool grey chassis)
      ctx.fillStyle = '#f1f5f9';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = lw * 1.25;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(-hw, -hh, it.width, it.depth, 38) : ctx.rect(-hw, -hh, it.width, it.depth);
      ctx.fill();
      ctx.stroke();
      // Front cool-air louver grille (+Y front)
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = lw * 0.7;
      for (let x = -hw + 48; x <= hw - 48; x += 36) {
        ctx.beginPath();
        ctx.moveTo(x, hh - 95);
        ctx.lineTo(x, hh - 26);
        ctx.stroke();
      }
      // Rear 150 mm exhaust spigot indicator (-Y back)
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(-75, -hh - 14, 150, 28);
      // Display dot
      ctx.beginPath();
      ctx.arc(0, 0, 32, 0, Math.PI * 2);
      ctx.fillStyle = '#0f172a';
      ctx.fill();
    } else if (def.symbol === 'sofa') {
      // Base
      ctx.fillStyle = '#dce6ec';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = lw;
      ctx.fillRect(-hw, -hh, it.width, it.depth);
      ctx.strokeRect(-hw, -hh, it.width, it.depth);
      // Backrest & arms
      ctx.fillStyle = '#b9cbd5';
      ctx.fillRect(-hw, -hh, it.width, it.depth * 0.24);
      ctx.fillRect(-hw, -hh, 140, it.depth);
      ctx.fillRect(hw - 140, -hh, 140, it.depth);
      ctx.strokeRect(-hw, -hh, it.width, it.depth * 0.24);
      ctx.strokeRect(-hw, -hh, 140, it.depth);
      ctx.strokeRect(hw - 140, -hh, 140, it.depth);
      // Cushion split
      ctx.beginPath();
      ctx.moveTo(0, -hh + it.depth * 0.24);
      ctx.lineTo(0, hh);
      ctx.stroke();
    } else if (def.symbol === 'desk') {
      ctx.fillStyle = '#f2e4cf';
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = lw;
      ctx.fillRect(-hw, -hh, it.width, it.depth);
      ctx.strokeRect(-hw, -hh, it.width, it.depth);
      // Front edge accent
      ctx.strokeStyle = '#b45309';
      ctx.beginPath();
      ctx.moveTo(-hw + 30, hh - 40);
      ctx.lineTo(hw - 30, hh - 40);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#e5ece7';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = lw;
      ctx.fillRect(-hw, -hh, it.width, it.depth);
      ctx.strokeRect(-hw, -hh, it.width, it.depth);
    }

    if (isSel || isHover) {
      ctx.strokeStyle = isSel ? '#2563eb' : '#60a5fa';
      ctx.lineWidth = lw * 2.2;
      ctx.strokeRect(-hw - 18, -hh - 18, it.width + 36, it.depth + 36);
    }

    ctx.restore();

    if (s.showLabels) {
      let label = (it.label || def.shortLabel) + ' (' + it.width + '×' + it.depth + ')';
      let lblRot = 0;
      if (def.symbol === 'meaco-ac' && room) {
        const duct = window.GR_Geo.getRearDuctSegment(it, room, (def.defaults && def.defaults.ductMaxLen) || 1800);
        label = (it.label || def.shortLabel) + ' · ' + duct.len + 'mm';
      } else if (def.symbol === 'road-bike') {
        const rNorm = ((it.rot || 0) % 180 + 180) % 180;
        if (Math.abs(rNorm - 90) < 20) lblRot = -Math.PI / 2;
      }
      const ly = def.isMat ? (it.y + hh - 80) : (def.symbol === 'meaco-ac' ? it.y + hh + 95 : it.y);
      this._drawPillLabel(ctx, it.x, ly, label, isSel ? '#1d4ed8' : (def.symbol === 'meaco-ac' ? '#0369a1' : '#334155'), 'rgba(255,255,255,0.92)', lblRot);
    }
  };

  Renderer2D.prototype._drawPillLabel = function (ctx, wx, wy, text, fg, bg, rotRad) {
    const fontSize = Math.max(10 / this.zoom, 42);
    if (fontSize * this.zoom < 8) return;
    ctx.save();
    ctx.translate(wx, wy);
    if (rotRad) ctx.rotate(rotRad);
    ctx.font = '600 ' + fontSize + 'px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(text).width;
    const padX = fontSize * 0.48;
    const padY = fontSize * 0.28;
    ctx.fillStyle = bg;
    const rx = -tw / 2 - padX;
    const ry = -fontSize / 2 - padY;
    const rw = tw + padX * 2;
    const rh = fontSize + padY * 2;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(rx, ry, rw, rh, fontSize * 0.3) : ctx.rect(rx, ry, rw, rh);
    ctx.fill();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.14)';
    ctx.lineWidth = Math.max(0.8 / this.zoom, 3);
    ctx.stroke();
    ctx.fillStyle = fg;
    ctx.fillText(text, 0, fontSize * 0.04);
    ctx.restore();
  };

  // -------------------------------------------------------------------------
  // DIMENSIONS (Overall External, Internal, Wall Thickness)
  // -------------------------------------------------------------------------
  Renderer2D.prototype._drawDimLine = function (ctx, x1, y1, x2, y2, text, color, offsetSide, labelT) {
    const lw = Math.max(1 / this.zoom, 5);
    const tick = Math.max(7 / this.zoom, 38);
    const fontSize = Math.max(11 / this.zoom, 60);
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 10) return;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = lw;

    // Main line
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // Architectural 45° tick marks
    const ux = dx / len, uy = dy / len;
    const nx = -uy, ny = ux;
    ctx.lineWidth = lw * 1.6;
    ctx.beginPath();
    ctx.moveTo(x1 - (ux + nx) * tick * 0.55, y1 - (uy + ny) * tick * 0.55);
    ctx.lineTo(x1 + (ux + nx) * tick * 0.55, y1 + (uy + ny) * tick * 0.55);
    ctx.moveTo(x2 - (ux + nx) * tick * 0.55, y2 - (uy + ny) * tick * 0.55);
    ctx.lineTo(x2 + (ux + nx) * tick * 0.55, y2 + (uy + ny) * tick * 0.55);
    ctx.stroke();

    // Label positioned along line (default midpoint 0.5) with white halo background
    const tPos = typeof labelT === 'number' ? labelT : 0.5;
    const isVertical = Math.abs(dy) > Math.abs(dx) * 1.5;
    const mx = x1 + dx * tPos + (offsetSide ? nx * offsetSide : 0);
    const my = y1 + dy * tPos + (offsetSide ? ny * offsetSide : 0);
    ctx.save();
    ctx.translate(mx, my);
    if (isVertical) ctx.rotate(-Math.PI / 2);
    ctx.font = '700 ' + fontSize + 'px ui-monospace, SFMono-Regular, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(text).width;
    const px = fontSize * 0.35;
    ctx.fillStyle = 'rgba(248, 250, 252, 0.94)';
    ctx.fillRect(-tw / 2 - px, -fontSize * 0.6, tw + px * 2, fontSize * 1.2);
    ctx.fillStyle = color;
    ctx.fillText(text, 0, 0);
    ctx.restore();
    ctx.restore();
  };

  Renderer2D.prototype._drawRoomDimensions = function (ctx, d) {
    const extOff = 360;
    const intOff = 380;
    const lw = Math.max(0.8 / this.zoom, 4);

    // Extension lines helper
    ctx.save();
    ctx.strokeStyle = 'rgba(71, 85, 105, 0.45)';
    ctx.lineWidth = lw;
    ctx.setLineDash([28, 20]);
    ctx.beginPath();
    // Top external width
    ctx.moveTo(0, 0); ctx.lineTo(0, -extOff - 40);
    ctx.moveTo(d.extW, 0); ctx.lineTo(d.extW, -extOff - 40);
    // Left external depth
    ctx.moveTo(0, 0); ctx.lineTo(-extOff - 40, 0);
    ctx.moveTo(0, d.extD); ctx.lineTo(-extOff - 40, d.extD);
    ctx.stroke();
    ctx.restore();

    // External overall dimensions
    this._drawDimLine(ctx, 0, -extOff, d.extW, -extOff, 'EXT ' + d.extW + ' mm', '#0f172a', 0);
    this._drawDimLine(ctx, -extOff, 0, -extOff, d.extD, 'EXT ' + d.extD + ' mm', '#0f172a', 0);

    // Internal dimensions along bottom & right (cleanly inside perimeter, clear of wall fixtures)
    this._drawDimLine(ctx, d.intLeft, d.intBottom - intOff, d.intRight, d.intBottom - intOff, 'INT ' + d.intW + ' mm', '#0369a1', 0, 0.5);
    this._drawDimLine(ctx, d.intRight - 340, d.intTop, d.intRight - 340, d.intBottom, 'INT ' + d.intD + ' mm', '#0369a1', 0, 0.8);

    // Wall thickness badge tucked cleanly at bottom-left exterior corner edge
    this._drawPillLabel(ctx, d.t / 2, d.extD + 165, 'Wall ' + d.t + ' mm', '#475569', 'rgba(255,255,255,0.92)');
  };

  Renderer2D.prototype._drawSelectedDimensions = function (ctx, it, room, d) {
    const def = window.GR_getCatalogItem(it.catalogId);
    if (!def) return;
    const col = '#2563eb';
    const lw = Math.max(1 / this.zoom, 5);

    if (def.mount.startsWith('wall')) {
      const span = window.GR_Geo.getWallSpan(it.wall, room);
      const startGap = Math.round(it.offset - it.width / 2);
      const endGap = Math.round(span - (it.offset + it.width / 2));
      const dimOff = def.mount === 'wall-exterior' ? -260 : 280;

      ctx.save();
      ctx.strokeStyle = 'rgba(37, 99, 235, 0.45)';
      ctx.lineWidth = lw;
      ctx.setLineDash([24, 18]);
      ctx.beginPath();
      if (it.wall === 'north' || it.wall === 'south') {
        const yWall = it.wall === 'north' ? d.intTop : d.intBottom;
        const yLine = it.wall === 'north' ? (yWall + dimOff) : (yWall - dimOff);
        const cx = d.intLeft + it.offset;
        ctx.moveTo(cx, yWall); ctx.lineTo(cx, yLine);
        ctx.stroke();
        ctx.restore();
        this._drawDimLine(ctx, d.intLeft, yLine, cx, yLine, 'C: ' + Math.round(it.offset) + ' mm (edge ' + startGap + ')', col, 0);
        this._drawDimLine(ctx, cx, yLine, d.intRight, yLine, 'edge ' + endGap + ' mm', '#475569', 0);
      } else {
        const xWall = it.wall === 'west' ? d.intLeft : d.intRight;
        const xLine = it.wall === 'west' ? (xWall + dimOff) : (xWall - dimOff);
        const cy = d.intTop + it.offset;
        ctx.moveTo(xWall, cy); ctx.lineTo(xLine, cy);
        ctx.stroke();
        ctx.restore();
        this._drawDimLine(ctx, xLine, d.intTop, xLine, cy, 'C: ' + Math.round(it.offset) + ' mm (edge ' + startGap + ')', col, 0);
        this._drawDimLine(ctx, xLine, cy, xLine, d.intBottom, 'edge ' + endGap + ' mm', '#475569', 0);
      }
    } else {
      // Floor or ceiling item: show distance to inner West & North walls
      const rect = window.GR_Geo.getItem2DRect(it, room);
      const fromWest = Math.round(rect.aabb.x0 - d.intLeft);
      const fromNorth = Math.round(rect.aabb.y0 - d.intTop);
      const fromEast = Math.round(d.intRight - rect.aabb.x1);
      const fromSouth = Math.round(d.intBottom - rect.aabb.y1);
      this._drawDimLine(ctx, d.intLeft, it.y, rect.aabb.x0, it.y, fromWest + ' mm', col, 0);
      this._drawDimLine(ctx, rect.aabb.x1, it.y, d.intRight, it.y, fromEast + ' mm', '#64748b', 0);
      this._drawDimLine(ctx, it.x, d.intTop, it.x, rect.aabb.y0, fromNorth + ' mm', col, 0);
      this._drawDimLine(ctx, it.x, rect.aabb.y1, it.x, d.intBottom, fromSouth + ' mm', '#64748b', 0);
    }
  };

  Renderer2D.prototype._drawWallTags = function (ctx, d) {
    const fontSize = Math.max(10 / this.zoom, 54);
    ctx.save();
    ctx.font = '700 ' + fontSize + 'px system-ui, sans-serif';
    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('NORTH · BACK WALL', d.extW / 2, -680);
    ctx.fillText('SOUTH · FRONT WALL', d.extW / 2, d.extD + 1020);
    ctx.save();
    ctx.translate(-640, d.extD / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('WEST · LEFT', 0, 0);
    ctx.restore();
    ctx.save();
    ctx.translate(d.extW + 470, d.extD / 2);
    ctx.rotate(Math.PI / 2);
    ctx.fillText('EAST · RIGHT', 0, 0);
    ctx.restore();
    ctx.restore();
  };

  // -------------------------------------------------------------------------
  // PRECISION RULERS (top & left, mm / m aligned to shed origin 0,0)
  // -------------------------------------------------------------------------
  Renderer2D.prototype._drawRulers = function (ctx, W, H, s) {
    ctx.save();
    // Backgrounds
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(0, 0, W, RULER_SIZE);
    ctx.fillRect(0, 0, RULER_SIZE, H);

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, RULER_SIZE + 0.5); ctx.lineTo(W, RULER_SIZE + 0.5);
    ctx.moveTo(RULER_SIZE + 0.5, 0); ctx.lineTo(RULER_SIZE + 0.5, H);
    ctx.stroke();

    // Adaptive label step so numbers never collide
    let majorStep = 1000;
    if (1000 * this.zoom < 46) majorStep = 2000;
    if (1000 * this.zoom > 240) majorStep = 500;
    const minorStep = majorStep / 5;

    const w0 = this.screenToWorld(RULER_SIZE, RULER_SIZE);
    const w1 = this.screenToWorld(W, H);

    ctx.font = '600 10px ui-monospace, SFMono-Regular, Consolas, monospace';
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1;

    // Top ruler (X)
    ctx.save();
    ctx.beginPath();
    ctx.rect(RULER_SIZE, 0, W - RULER_SIZE, RULER_SIZE);
    ctx.clip();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let x = Math.floor(w0.x / minorStep) * minorStep; x <= w1.x; x += minorStep) {
      const sx = Math.round(this.worldToScreen(x, 0).x) + 0.5;
      const isMajor = Math.abs(x % majorStep) < 1;
      ctx.beginPath();
      ctx.moveTo(sx, RULER_SIZE);
      ctx.lineTo(sx, isMajor ? RULER_SIZE - 11 : RULER_SIZE - 5);
      ctx.stroke();
      if (isMajor) {
        const lbl = Math.abs(x) >= 1000 ? (x / 1000) + 'm' : x + '';
        ctx.fillText(lbl, sx, 4);
      }
    }
    ctx.restore();

    // Left ruler (Y)
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, RULER_SIZE, RULER_SIZE, H - RULER_SIZE);
    ctx.clip();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let y = Math.floor(w0.y / minorStep) * minorStep; y <= w1.y; y += minorStep) {
      const sy = Math.round(this.worldToScreen(0, y).y) + 0.5;
      const isMajor = Math.abs(y % majorStep) < 1;
      ctx.beginPath();
      ctx.moveTo(RULER_SIZE, sy);
      ctx.lineTo(isMajor ? RULER_SIZE - 11 : RULER_SIZE - 5, sy);
      ctx.stroke();
      if (isMajor) {
        ctx.save();
        ctx.translate(10, sy);
        ctx.rotate(-Math.PI / 2);
        const lbl = Math.abs(y) >= 1000 ? (y / 1000) + 'm' : y + '';
        ctx.fillText(lbl, 0, 0);
        ctx.restore();
      }
    }
    ctx.restore();

    // Corner unit badge
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, 0, RULER_SIZE, RULER_SIZE);
    ctx.fillStyle = '#475569';
    ctx.font = '700 9px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('mm', RULER_SIZE / 2, RULER_SIZE / 2);

    ctx.restore();
  };

  Renderer2D.prototype._drawScaleBar = function (ctx, rulerOff, H, s) {
    const x = rulerOff + 16;
    const y = H - 24;
    // Choose a clean bar length between 70px and 220px
    const candidates = [500, 1000, 2000, 5000];
    let barMm = 1000;
    for (let i = 0; i < candidates.length; i++) {
      const px = candidates[i] * this.zoom;
      if (px >= 70 && px <= 220) { barMm = candidates[i]; break; }
      if (px > 220 && i > 0) { barMm = candidates[i - 1]; break; }
      barMm = candidates[i];
    }
    const barPx = barMm * this.zoom;
    const halfPx = barPx / 2;

    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.6)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x - 10, y - 34, Math.max(barPx + 24, 195), 48, 7) : ctx.rect(x - 10, y - 34, Math.max(barPx + 24, 195), 48);
    ctx.fill();
    ctx.stroke();

    // Alternating scale blocks
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(x, y - 10, halfPx, 6);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x + halfPx, y - 10, halfPx, 6);
    ctx.strokeStyle = '#0f172a';
    ctx.strokeRect(x, y - 10, barPx, 6);

    ctx.font = '600 10px ui-monospace, SFMono-Regular, Consolas, monospace';
    ctx.fillStyle = '#334155';
    ctx.textAlign = 'left';
    ctx.fillText('0', x, y + 8);
    ctx.textAlign = 'center';
    ctx.fillText((barMm / 2) + ' mm', x + halfPx, y + 8);
    ctx.textAlign = 'right';
    ctx.fillText((barMm / 1000) + ' m', x + barPx, y + 8);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748b';
    ctx.font = '500 10px system-ui, sans-serif';
    ctx.fillText('Grid: ' + s.gridMinor + ' mm minor · ' + (s.gridMajor / 1000) + ' m major', x, y - 20);
    ctx.restore();
  };

  window.GR_Renderer2D = Renderer2D;

  // Render a complete, clean plan independently of the live camera and selection.
  Renderer2D.prototype.exportPlanCanvas = function () {
    const canvas = document.createElement('canvas');
    canvas.width = 1800;
    canvas.height = 1200;
    const state = this.store.state;
    const view = Object.create(Renderer2D.prototype);
    view.canvas = canvas;
    view.ctx = canvas.getContext('2d');
    view.width = canvas.width;
    view.height = canvas.height;
    view.dpr = 1;
    view.cb = {};
    view.store = {
      state: Object.assign({},state,{ settings:Object.assign({},state.settings,{
        showGrid:false, showRulers:false, showDims:true, showLabels:true,
        showFurniture:true, showCeiling:true, showHeights:true
      }) }),
      selectedId:null,
      getSelected:() => null
    };
    view.camX = state.room.extWidth/2;
    view.camY = state.room.extDepth/2;
    view.zoom = Math.min((canvas.width-360)/state.room.extWidth,
      (canvas.height-280)/state.room.extDepth);
    view._createPatterns();
    view.render();
    return canvas;
  };
})();
