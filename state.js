/* ==========================================================================
   Garden Room Planner — State Management (state.js)
   --------------------------------------------------------------------------
   Holds the live layout state, default starter build, undo/redo history,
   localStorage auto-save, and JSON import/export helpers.
   ========================================================================== */

(function () {
  'use strict';

  const STORAGE_KEY = 'garden-room-planner-v2';
  const MAX_HISTORY = 60;

  let uidCounter = 1;
  function makeId(prefix) {
    return (prefix || 'it') + '_' + Date.now().toString(36) + '_' + (uidCounter++);
  }

  function normalizeLegacySocket(it) {
    if (it.catalogId === 'speediance-gm3-folded') {
      it.catalogId = 'speediance-gm3';
      it.folded = true;
      it.unfoldedSize = it.unfoldedSize || {width:690,depth:1220,height:1850};
      if (it.label === 'GM3 Fold') it.label = 'GM3';
    }
    if (it.catalogId === 'socket-double-usb') {
      it.catalogId = 'socket-double';
      if (it.label === '2G+U') it.label = '2G';
    }
    return it;
  }

  function arrangeDownlights(state) {
    const lights = state.items.filter(it => window.GR_getCatalogItem(it.catalogId)?.symbol === 'downlight');
    const positions = window.GR_LightingGrid.positions(lights.length,state.room);
    lights.forEach((it,i) => {
      if (!positions[i]) return;
      Object.assign(it,positions[i]);
      window.GR_Geo.clampItem(it,state.room);
    });
    return lights.length;
  }

  function createItem(catalogId, overrides) {
    const def = window.GR_getCatalogItem(catalogId);
    if (!def) throw new Error('Unknown catalog item: ' + catalogId);
    const o = overrides || {};
    return {
      id: o.id || makeId(def.symbol),
      catalogId: catalogId,
      wall: o.wall || (def.mount.startsWith('wall') ? 'south' : null),
      offset: typeof o.offset === 'number' ? o.offset : 1000,
      x: typeof o.x === 'number' ? o.x : 1500,
      y: typeof o.y === 'number' ? o.y : 1500,
      rot: typeof o.rot === 'number' ? o.rot : 0,
      width: typeof o.width === 'number' ? o.width : def.width,
      height: typeof o.height === 'number' ? o.height : def.height,
      depth: typeof o.depth === 'number' ? o.depth : def.depth,
      elevation: typeof o.elevation === 'number' ? o.elevation : def.elevation,
      label: typeof o.label === 'string' ? o.label : def.shortLabel,
      swing: o.swing || (def.defaults && def.defaults.swing) || 'out',
      hinge: o.hinge || (def.defaults && def.defaults.hinge) || 'left',
      panes: typeof o.panes === 'number' ? o.panes : ((def.defaults && def.defaults.panes) || 2),
      openAngle: typeof o.openAngle === 'number' ? o.openAngle : ((def.defaults && def.defaults.openAngle) || 28),
      circuit: typeof o.circuit === 'string' ? o.circuit : ((def.defaults && def.defaults.circuit) || ''),
      notes: typeof o.notes === 'string' ? o.notes : '',
      ...(def.defaults?.foldedSize ? {
        folded: !!o.folded,
        ...(o.unfoldedSize ? {unfoldedSize:clone(o.unfoldedSize)} : {})
      } : {}),
    };
  }

  function getDefaultState() {
    return {
      version: 1,
      room: {
        name: 'My Garden Room',
        extWidth: 5000,       // mm (external X, West→East)
        extDepth: 3000,       // mm (external Y, North→South)
        wallThickness: 150,   // mm (cladding + stud + insulation + plasterboard)
        ceilingHeight: 2400,  // mm (internal finished floor to ceiling)
      },
      settings: {
        gridMinor: 100,       // mm minor square
        gridMajor: 1000,      // mm major square (1 metre)
        snapStep: 50,         // mm snap increment
        snapEnabled: true,
        showGrid: true,
        showDims: true,
        showHeights: true,
        showLabels: true,
        showSwings: true,
        showRulers: true,
        showFurniture: true,
        showCeiling: true,
        // 3D display toggles
        roofMode: 'open',     // 'open' | 'glass' | 'solid'
        wallMode: 'full',     // 'full' | 'cutaway'
        doorOpenPct: 35,      // 0..100
        show3DGrid: true,
        show3DLabels: true,
        showFraming: false,
        frameSpacing: 400,
      },
      items: [
        // Front (South) wall: outward French door + left exterior light + right exterior light
        createItem('french-door-1800', { wall: 'south', offset: 2350, swing: 'out', panes: 2 }),
        createItem('wall-light-ext',   { wall: 'south', offset: 1200, elevation: 1850, label: 'EXL' }),
        createItem('wall-light-ext',   { wall: 'south', offset: 3500, elevation: 1850, label: 'EXL' }),
        createItem('socket-outdoor',   { wall: 'south', offset: 4100, elevation: 450, label: 'IP65' }),

        // Light switch just inside French door (east/latch side)
        createItem('switch-2g',        { wall: 'south', offset: 3450, elevation: 1200, label: 'SW2' }),

        // Windows
        createItem('window-1500',      { wall: 'east',  offset: 1350, elevation: 900, panes: 2 }),
        createItem('window-high-1200', { wall: 'north', offset: 2350, elevation: 1500, panes: 2 }),

        // Power sockets around inner perimeter
        createItem('socket-double',     { wall: 'west',  offset: 650,  elevation: 300, label: '2G' }),
        createItem('socket-double',     { wall: 'west',  offset: 2050, elevation: 300, label: '2G' }),
        createItem('socket-double',     { wall: 'north', offset: 1200, elevation: 1050, label: '2G' }),
        createItem('socket-data',       { wall: 'north', offset: 1500, elevation: 1050, label: 'CAT6' }),
        createItem('socket-double',     { wall: 'north', offset: 3600, elevation: 300, label: '2G' }),
        createItem('socket-double',     { wall: 'south', offset: 750,  elevation: 300, label: '2G' }),

        // Through-wall 150 mm AC exhaust vent behind Meaco portable AC
        createItem('ac-wall-vent',      { wall: 'north', offset: 4230, elevation: 325, label: 'VENT 150' }),

        // Consumer unit (top-left interior corner of north/west wall)
        createItem('consumer-unit',     { wall: 'west',  offset: 280,  elevation: 1800, label: 'CU' }),

        // Panel heater under east window
        createItem('panel-heater',      { wall: 'east',  offset: 1350, elevation: 200, label: 'HTR' }),

        // 4 recessed ceiling downlights on a balanced grid
        createItem('downlight', { x: 1350, y: 900,  label: 'DL1' }),
        createItem('downlight', { x: 3650, y: 900,  label: 'DL2' }),
        createItem('downlight', { x: 1350, y: 2100, label: 'DL3' }),
        createItem('downlight', { x: 3650, y: 2100, label: 'DL4' }),

        // Tailored real-world cycling, gym & AC equipment
        createItem('wahoo-kickr-setup', { x: 1340, y: 660,  rot: 0,  label: 'KICKR+Bike' }),
        createItem('road-bike-m',       { x: 460,  y: 1985, rot: 90, label: 'Road Bike (M)' }),
        createItem('speediance-gm3',    { x: 3500, y: 760,  rot: 0,  label: 'GM3' }),
        createItem('meaco-ac-10k',      { x: 4380, y: 520,  rot: 0,  label: 'Meaco AC' }),
      ],
    };
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function loadInitialState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.room && Array.isArray(parsed.items)) {
          parsed.items.forEach(normalizeLegacySocket);
          // Merge default settings so newly added flags exist
          const def = getDefaultState();
          parsed.settings = Object.assign({}, def.settings, parsed.settings || {});
          // Recover lights hidden by an older saved visibility setting.
          if (parsed.items.some(it => window.GR_getCatalogItem(it.catalogId)?.mount === 'ceiling'))
            parsed.settings.showCeiling = true;
          // Filter out any unknown catalogIds gracefully
          parsed.items = parsed.items.filter(function (it) {
            return !!window.GR_getCatalogItem(it.catalogId);
          });
          return parsed;
        }
      }
    } catch (e) {
      // Ignore storage errors (e.g. private browsing)
    }
    return getDefaultState();
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      // Ignore storage quota/security errors
    }
  }

  const Store = {
    state: loadInitialState(),
    selectedId: null,
    history: [],
    future: [],
    listeners: [],

    subscribe(fn) {
      this.listeners.push(fn);
    },

    emit(reason) {
      saveState(this.state);
      for (let i = 0; i < this.listeners.length; i++) {
        this.listeners[i](this.state, reason || 'update');
      }
    },

    snapshot() {
      this.history.push(clone({ room: this.state.room, items: this.state.items }));
      if (this.history.length > MAX_HISTORY) this.history.shift();
      this.future = [];
    },

    undo() {
      if (!this.history.length) return false;
      this.future.push(clone({ room: this.state.room, items: this.state.items }));
      const prev = this.history.pop();
      this.state.room = prev.room;
      this.state.items = prev.items;
      if (this.selectedId && !this.getItem(this.selectedId)) this.selectedId = null;
      this.emit('undo');
      return true;
    },

    redo() {
      if (!this.future.length) return false;
      this.history.push(clone({ room: this.state.room, items: this.state.items }));
      const next = this.future.pop();
      this.state.room = next.room;
      this.state.items = next.items;
      if (this.selectedId && !this.getItem(this.selectedId)) this.selectedId = null;
      this.emit('redo');
      return true;
    },

    getItem(id) {
      for (let i = 0; i < this.state.items.length; i++) {
        if (this.state.items[i].id === id) return this.state.items[i];
      }
      return null;
    },

    getSelected() {
      return this.selectedId ? this.getItem(this.selectedId) : null;
    },

    select(id, silent) {
      if (this.selectedId === id) return;
      this.selectedId = id || null;
      if (!silent) {
        for (let i = 0; i < this.listeners.length; i++) {
          this.listeners[i](this.state, 'selection');
        }
      }
    },

    addItem(catalogId, overrides) {
      this.snapshot();
      const it = createItem(catalogId, overrides);
      if (window.GR_getCatalogItem(catalogId).mount === 'ceiling') this.state.settings.showCeiling = true;
      window.GR_Geo.clampItem(it, this.state.room);
      this.state.items.push(it);
      if (window.GR_getCatalogItem(catalogId).symbol === 'downlight') arrangeDownlights(this.state);
      this.selectedId = it.id;
      this.emit('add');
      return it;
    },

    updateItem(id, patch, recordHistory) {
      const it = this.getItem(id);
      if (!it) return null;
      if (recordHistory) this.snapshot();
      Object.assign(it, patch);
      window.GR_Geo.clampItem(it, this.state.room);
      this.emit('item');
      return it;
    },

    toggleFold(id) {
      const it = this.getItem(id);
      const def = it && window.GR_getCatalogItem(it.catalogId);
      if (!def?.defaults?.foldedSize) return false;
      this.snapshot();
      window.GR_Folding.toggle(it, def);
      window.GR_Geo.clampItem(it, this.state.room);
      this.selectedId = id;
      this.emit('item');
      return true;
    },

    deleteItem(id) {
      const idx = this.state.items.findIndex(function (it) { return it.id === id; });
      if (idx === -1) return false;
      this.snapshot();
      const removed = this.state.items.splice(idx, 1)[0];
      if (window.GR_getCatalogItem(removed.catalogId)?.symbol === 'downlight') arrangeDownlights(this.state);
      if (this.selectedId === id) this.selectedId = null;
      this.emit('delete');
      return true;
    },

    duplicateItem(id) {
      const src = this.getItem(id);
      if (!src) return null;
      const def = window.GR_getCatalogItem(src.catalogId);
      const copy = clone(src);
      delete copy.id;
      if (def.mount.startsWith('wall')) {
        copy.offset = src.offset + Math.max(src.width + 100, 300);
      } else {
        copy.x = src.x + 250;
        copy.y = src.y + 250;
      }
      return this.addItem(src.catalogId, copy);
    },

    updateRoom(patch, recordHistory) {
      if (recordHistory) this.snapshot();
      const r = this.state.room;
      const oldFootprint = [r.extWidth,r.extDepth,r.wallThickness].join(',');
      Object.assign(r, patch);
      r.extWidth = Math.max(1200, Math.min(20000, Math.round(r.extWidth)));
      r.extDepth = Math.max(1200, Math.min(20000, Math.round(r.extDepth)));
      r.wallThickness = Math.max(40, Math.min(600, Math.round(r.wallThickness)));
      r.ceilingHeight = Math.max(1800, Math.min(5000, Math.round(r.ceilingHeight)));
      // Keep internal size valid
      if (r.wallThickness * 2 >= r.extWidth - 400) {
        r.wallThickness = Math.floor((r.extWidth - 400) / 2);
      }
      if (r.wallThickness * 2 >= r.extDepth - 400) {
        r.wallThickness = Math.floor((r.extDepth - 400) / 2);
      }
      for (let i = 0; i < this.state.items.length; i++) {
        window.GR_Geo.clampItem(this.state.items[i], r);
      }
      if (oldFootprint !== [r.extWidth,r.extDepth,r.wallThickness].join(',')) arrangeDownlights(this.state);
      this.emit('room');
    },

    gridDownlights() {
      if (!this.state.items.some(it => window.GR_getCatalogItem(it.catalogId)?.symbol === 'downlight')) return;
      this.snapshot();
      arrangeDownlights(this.state);
      this.state.settings.showCeiling = true;
      this.emit('item');
    },

    updateSettings(patch) {
      Object.assign(this.state.settings, patch);
      this.emit('settings');
    },

    clearItems() {
      this.snapshot();
      this.state.items = [];
      this.selectedId = null;
      this.emit('clear');
    },

    resetToDefault() {
      this.snapshot();
      const def = getDefaultState();
      this.state.room = def.room;
      this.state.items = def.items;
      this.state.settings = Object.assign({}, this.state.settings, def.settings);
      this.selectedId = null;
      this.emit('reset');
    },

    exportJSON() {
      return JSON.stringify(this.state, null, 2);
    },

    importJSON(raw) {
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.room || !Array.isArray(parsed.items)) {
        throw new Error('Invalid garden room layout file.');
      }
      this.snapshot();
      const def = getDefaultState();
      this.state.room = Object.assign({}, def.room, parsed.room);
      this.state.settings = Object.assign({}, def.settings, parsed.settings || {});
      this.state.items = parsed.items.filter(function (it) {
        return !!window.GR_getCatalogItem(it.catalogId);
      }).map(normalizeLegacySocket);
      if (this.state.items.some(it => window.GR_getCatalogItem(it.catalogId)?.mount === 'ceiling'))
        this.state.settings.showCeiling = true;
      for (let i = 0; i < this.state.items.length; i++) {
        window.GR_Geo.clampItem(this.state.items[i], this.state.room);
      }
      this.selectedId = null;
      this.emit('import');
    },

    createItem,
  };

  window.GR_Store = Store;
})();
