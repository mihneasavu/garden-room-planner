/* ==========================================================================
   Garden Room Planner — Application Wiring (app.js)
   Connects DOM controls, catalog drag/click, live inspector, keyboard
   shortcuts, JSON import/export, 2D plan canvas, and 3D WebGL viewer.
   ========================================================================== */

(function () {
  'use strict';

  const Store = window.GR_Store;
  const Geo = window.GR_Geo;

  let currentView = '2d'; // '2d' | '3d'

  // DOM references
  const $ = function (id) { return document.getElementById(id); };
  const btnView2D = $('btnView2D');
  const btnView3D = $('btnView3D');
  const layer2D = $('layer2D');
  const layer3D = $('layer3D');
  const tools2D = $('tools2D');
  const tools3D = $('tools3D');
  const btnUndo = $('btnUndo');
  const btnRedo = $('btnRedo');
  const snapSelect = $('snapSelect');
  const doorSlider = $('doorSlider');
  const doorPctLabel = $('doorPctLabel');
  const inpExtW = $('inpExtW');
  const inpExtD = $('inpExtD');
  const inpWallT = $('inpWallT');
  const inpCeilH = $('inpCeilH');
  const roomComputed = $('roomComputed');
  const inspectorBody = $('inspectorBody');
  const selMountTag = $('selMountTag');
  const summaryBody = $('summaryBody');
  const statusCursor = $('statusCursor');
  const statusZoom = $('statusZoom');
  const statusSel = $('statusSel');
  const catalogList = $('catalogList');
  const catalogSearch = $('catalogSearch');
  const catalogCount = $('catalogCount');
  const bar2D = $('bar2D');

  // Instantiate renderers
  let r2d = null;
  let r3d = null;

  r2d = new window.GR_Renderer2D($('canvas2d'), Store, {
    onZoomChange: function () {
      if (r2d) updateStatus();
    },
    onCursorMove: function (wp) {
      if (!wp) {
        statusCursor.textContent = 'x: — · y: —';
        return;
      }
      const d = Geo.getRoomDims(Store.state.room);
      const inside = wp.x >= d.intLeft && wp.x <= d.intRight && wp.y >= d.intTop && wp.y <= d.intBottom;
      const base = 'ext (' + Math.round(wp.x) + ', ' + Math.round(wp.y) + ') mm';
      if (inside) {
        statusCursor.textContent = base + ' · int (' + Math.round(wp.x - d.intLeft) + ', ' + Math.round(wp.y - d.intTop) + ')';
      } else {
        statusCursor.textContent = base;
      }
    },
  });

  r3d = new window.GR_Renderer3D($('canvas3d'), $('overlay3d'), Store);

  const app = document.querySelector('.app');
  const compact = window.matchMedia('(max-width: 800px)');
  function resizeView() {
    requestAnimationFrame(function () {
      r2d.resize();
      r3d.resize();
      if (currentView === '2d') r2d.render();
      else r3d.render();
    });
  }
  function panel(side, open) {
    app.classList.toggle(side + '-open',open);
    const button = $(side === 'left' ? 'toggleLibrary' : 'toggleInspector');
    button.setAttribute('aria-expanded',String(open));
    if (open && compact.matches) panel(side === 'left' ? 'right' : 'left',false);
  }
  function setPanelsForScreen() {
    panel('left',!compact.matches);
    panel('right',!compact.matches);
    resizeView();
  }
  $('toggleLibrary').addEventListener('click',function () {
    panel('left',!app.classList.contains('left-open'));
    resizeView();
  });
  $('toggleInspector').addEventListener('click',function () {
    panel('right',!app.classList.contains('right-open'));
    resizeView();
  });
  $('touchMoveItems').addEventListener('click',function () {
    r2d.touchMoveItems = !r2d.touchMoveItems;
    this.setAttribute('aria-pressed',String(r2d.touchMoveItems));
    this.classList.toggle('active-toggle',r2d.touchMoveItems);
  });
  compact.addEventListener('change',setPanelsForScreen);
  setPanelsForScreen();

  // -------------------------------------------------------------------------
  // Catalog Rendering
  // -------------------------------------------------------------------------
  function renderCatalog(filterText) {
    const q = (filterText || '').trim().toLowerCase();
    catalogList.innerHTML = '';
    let shown = 0;

    for (const cat of window.GR_CATEGORIES) {
      const items = window.GR_CATALOG.filter(function (it) {
        if (it.category !== cat.id) return false;
        if (!q) return true;
        return it.name.toLowerCase().includes(q) ||
               it.shortLabel.toLowerCase().includes(q) ||
               (it.description || '').toLowerCase().includes(q);
      });
      if (!items.length) continue;

      const group = document.createElement('div');
      group.className = 'cat-group';
      const label = document.createElement('div');
      label.className = 'cat-label';
      label.textContent = cat.label;
      group.appendChild(label);

      const list = document.createElement('div');
      list.className = 'cat-list';

      for (const it of items) {
        shown++;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cat-item';
        btn.draggable = true;
        btn.title = (it.description || it.name) + ' — Click to add or drag onto 2D plan';

        const badge = it.mount === 'wall-opening' ? 'Open' :
                      it.mount === 'wall-interior' ? 'In' :
                      it.mount === 'wall-exterior' ? 'Out' :
                      it.mount === 'ceiling' ? 'Ceil' : 'Floor';

        const dimText = it.mount === 'wall-opening'
          ? (it.width + '×' + it.height + ' mm')
          : it.mount === 'ceiling'
            ? ('Ø ' + it.width + ' mm')
            : (it.width + '×' + it.depth + (it.elevation ? ' @ ' + it.elevation : ''));

        btn.innerHTML =
          '<span class="cat-swatch" style="background:' + it.color + ';"></span>' +
          '<span class="cat-info">' +
            '<div class="cat-name">' + escapeHtml(it.name) + '</div>' +
            '<div class="cat-meta">' + escapeHtml(dimText) + '</div>' +
          '</span>' +
          '<span class="cat-badge">' + badge + '</span>';

        btn.addEventListener('dragstart', function (e) {
          e.dataTransfer.setData('text/gr-catalog-id', it.id);
          e.dataTransfer.effectAllowed = 'copy';
        });

        btn.addEventListener('click', function () {
          const d = Geo.getRoomDims(Store.state.room);
          let overrides = {};
          if (it.mount.startsWith('wall')) {
            // Pick a sensible wall spot (slightly staggered so repeated clicks don't stack identically)
            const countSame = Store.state.items.filter(function (x) { return x.catalogId === it.id; }).length;
            const wall = it.mount === 'wall-opening' ? 'south' : (it.mount === 'wall-exterior' ? 'south' : 'north');
            const span = Geo.getWallSpan(wall, Store.state.room);
            const off = Geo.clamp(Geo.snap(span / 2 + (countSame % 4 - 1.5) * 300, 50), it.width / 2, span - it.width / 2);
            overrides = { wall: wall, offset: off };
          } else {
            const countSame = Store.state.items.filter(function (x) { return x.catalogId === it.id; }).length;
            overrides = {
              x: Geo.snap(d.extW / 2 + (countSame % 3 - 1) * 300, 50),
              y: Geo.snap(d.extD / 2 + (countSame % 2) * 200, 50),
            };
          }
          Store.addItem(it.id, overrides);
          if (currentView !== '2d') setView('2d');
          if (compact.matches) { panel('left',false); resizeView(); }
        });

        list.appendChild(btn);
      }

      group.appendChild(list);
      catalogList.appendChild(group);
    }

    catalogCount.textContent = shown + ' items';
  }

  // -------------------------------------------------------------------------
  // View Switching
  // -------------------------------------------------------------------------
  function setView(mode) {
    currentView = mode;
    const is2D = mode === '2d';
    btnView2D.classList.toggle('active', is2D);
    btnView3D.classList.toggle('active', !is2D);
    layer2D.classList.toggle('active', is2D);
    layer3D.classList.toggle('active', !is2D);
    tools2D.classList.toggle('hidden', !is2D);
    tools3D.classList.toggle('hidden', is2D);
    r3d.active = !is2D;

    if (is2D) {
      r2d.resize();
      r2d.render();
    } else {
      r3d.resize();
      r3d.render();
    }
    updateStatus();
  }

  // -------------------------------------------------------------------------
  // UI Sync (Room Inputs, Settings Toggles, Inspector, Summary, Status)
  // -------------------------------------------------------------------------
  function syncRoomUI() {
    const r = Store.state.room;
    if (document.activeElement !== inpExtW) inpExtW.value = r.extWidth;
    if (document.activeElement !== inpExtD) inpExtD.value = r.extDepth;
    if (document.activeElement !== inpWallT) inpWallT.value = r.wallThickness;
    if (document.activeElement !== inpCeilH) inpCeilH.value = r.ceilingHeight;

    const d = Geo.getRoomDims(r);
    roomComputed.innerHTML =
      'Internal: <strong>' + d.intW + ' × ' + d.intD + ' mm</strong> (' + d.intAreaM2.toFixed(2) + ' m²)<br/>' +
      'External footprint: <strong>' + d.extAreaM2.toFixed(2) + ' m²</strong> · Vol: ' + (d.intAreaM2 * d.ceilH / 1000).toFixed(1) + ' m³';
  }

  function syncSettingsUI() {
    const s = Store.state.settings;
    document.querySelectorAll('[data-toggle]').forEach(function (btn) {
      const key = btn.getAttribute('data-toggle');
      btn.classList.toggle('active-toggle', !!s[key]);
    });
    document.querySelectorAll('[data-roof]').forEach(function (btn) {
      btn.classList.toggle('active-toggle', btn.getAttribute('data-roof') === s.roofMode);
    });
    document.querySelectorAll('[data-wallmode]').forEach(function (btn) {
      btn.classList.toggle('active-toggle', btn.getAttribute('data-wallmode') === s.wallMode);
    });
    snapSelect.value = s.snapEnabled ? String(s.snapStep) : '0';
    doorSlider.value = String(s.doorOpenPct);
    doorPctLabel.textContent = s.doorOpenPct + '%';
    $('frameSpacing').value = String(s.frameSpacing || 400);
    $('framingNote').classList.toggle('hidden',!s.showFraming);
    const lightsHidden = !s.showCeiling && Store.state.items.some(it =>
      window.GR_getCatalogItem(it.catalogId)?.mount === 'ceiling');
    $('showLights2D').classList.toggle('hidden',!lightsHidden);
    $('showLights3D').classList.toggle('hidden',!lightsHidden);
    bar2D.classList.toggle('offset-ruler', !!s.showRulers);
  }

  function renderInspector() {
    const it = Store.getSelected();
    if (!it) {
      selMountTag.classList.add('hidden');
      inspectorBody.innerHTML =
        '<div class="empty-state">Select any door, window, socket, switch, light, or fixture on the 2D plan to edit its exact position, height, and dimensions.</div>';
      return;
    }

    const def = window.GR_getCatalogItem(it.catalogId);
    const room = Store.state.room;
    const d = Geo.getRoomDims(room);
    const conflicts = Geo.findOpeningConflicts(room, Store.state.items);
    const isWall = def.mount.startsWith('wall');
    const isOpen = def.mount === 'wall-opening';
    const isFloor = def.mount === 'floor';
    const isCeil = def.mount === 'ceiling';

    selMountTag.classList.remove('hidden');
    selMountTag.textContent = isOpen ? 'Opening' : (isWall ? (def.mount === 'wall-exterior' ? 'Ext Wall' : 'Int Wall') : (isCeil ? 'Ceiling' : 'Floor'));

    let html = '<div style="font-weight:700;font-size:13px;margin-bottom:8px;">' + escapeHtml(def.name) + '</div>';
    html += '<div class="grid-2">';

    if (isWall) {
      const span = Geo.getWallSpan(it.wall, room);
      const startGap = Math.round(it.offset - it.width / 2);
      const endGap = Math.round(span - (it.offset + it.width / 2));

      html +=
        '<div class="field full">' +
          '<label>Wall</label>' +
          '<select id="insWall">' +
            '<option value="north"' + (it.wall === 'north' ? ' selected' : '') + '>Back (North)</option>' +
            '<option value="south"' + (it.wall === 'south' ? ' selected' : '') + '>Front (South)</option>' +
            '<option value="west"'  + (it.wall === 'west'  ? ' selected' : '') + '>Left (West)</option>' +
            '<option value="east"'  + (it.wall === 'east'  ? ' selected' : '') + '>Right (East)</option>' +
          '</select>' +
        '</div>' +
        '<div class="field">' +
          '<label>Center Offset (mm)</label>' +
          '<input id="insOffset" type="number" step="10" value="' + Math.round(it.offset) + '" />' +
        '</div>' +
        '<div class="field">' +
          '<label>' + (isOpen ? 'Sill / Base Ht (mm)' : 'Height fm Floor') + '</label>' +
          '<input id="insElev" type="number" step="10" value="' + Math.round(it.elevation) + '" />' +
        '</div>' +
        '<div class="field">' +
          '<label>From Left/Top Edge</label>' +
          '<input id="insStartGap" type="number" step="10" value="' + startGap + '" />' +
        '</div>' +
        '<div class="field">' +
          '<label>From Right/Bot Edge</label>' +
          '<input id="insEndGap" type="number" step="10" value="' + endGap + '" />' +
        '</div>';
    } else {
      const intX = Math.round(it.x - d.intLeft);
      const intY = Math.round(it.y - d.intTop);
      html +=
        '<div class="field">' +
          '<label>Int X (mm from W)</label>' +
          '<input id="insIntX" type="number" step="10" value="' + intX + '" />' +
        '</div>' +
        '<div class="field">' +
          '<label>Int Y (mm from N)</label>' +
          '<input id="insIntY" type="number" step="10" value="' + intY + '" />' +
        '</div>';
      if (isFloor) {
        html +=
          '<div class="field full">' +
            '<label>Rotation (deg)</label>' +
            '<input id="insRot" type="number" step="15" value="' + Math.round(it.rot || 0) + '" />' +
          '</div>';
      }
    }

    // Dimensions
    html +=
      '<div class="field">' +
        '<label>' + (isCeil ? 'Diameter (mm)' : 'Width (mm)') + '</label>' +
        '<input id="insW" type="number" step="10" value="' + Math.round(it.width) + '" />' +
      '</div>';

    if (!isCeil) {
      html +=
        '<div class="field">' +
          '<label>Height (mm)</label>' +
          '<input id="insH" type="number" step="10" value="' + Math.round(it.height) + '" />' +
        '</div>';
    }
    if (!isOpen && !isCeil) {
      html +=
        '<div class="field">' +
          '<label>Depth (mm)</label>' +
          '<input id="insD" type="number" step="5" value="' + Math.round(it.depth) + '" />' +
        '</div>';
    }

    // Door / window specific fields
    if (def.symbol === 'french-door' || def.symbol === 'single-door') {
      html +=
        '<div class="field">' +
          '<label>Swing</label>' +
          '<select id="insSwing">' +
            '<option value="out"' + (it.swing === 'out' ? ' selected' : '') + '>Outward</option>' +
            '<option value="in"'  + (it.swing === 'in'  ? ' selected' : '') + '>Inward</option>' +
          '</select>' +
        '</div>';
    }
    if (def.symbol === 'single-door') {
      html +=
        '<div class="field">' +
          '<label>Hinge Side</label>' +
          '<select id="insHinge">' +
            '<option value="left"'  + (it.hinge !== 'right' ? ' selected' : '') + '>Left</option>' +
            '<option value="right"' + (it.hinge === 'right' ? ' selected' : '') + '>Right</option>' +
          '</select>' +
        '</div>';
    }
    if (def.symbol === 'window') {
      html +=
        '<div class="field">' +
          '<label>Panes</label>' +
          '<select id="insPanes">' +
            [1, 2, 3, 4].map(function (n) {
              return '<option value="' + n + '"' + (it.panes === n ? ' selected' : '') + '>' + n + '</option>';
            }).join('') +
          '</select>' +
        '</div>';
    }

    // Label & Circuit
    html +=
      '<div class="field">' +
        '<label>Label</label>' +
        '<input id="insLabel" type="text" value="' + escapeAttr(it.label || '') + '" />' +
      '</div>' +
      '<div class="field">' +
        '<label>Circuit</label>' +
        '<input id="insCircuit" type="text" value="' + escapeAttr(it.circuit || '') + '" placeholder="e.g. Ring 1" />' +
      '</div>' +
      '<div class="field full">' +
        '<label>Notes</label>' +
        '<input id="insNotes" type="text" value="' + escapeAttr(it.notes || '') + '" placeholder="Optional build note" />' +
      '</div>';

    html += '</div>'; // end grid-2

    if (conflicts.has(it.id)) {
      html += '<div class="conflict-banner">⚠ Overlaps another opening on this wall</div>';
    }

    // Quick action buttons
    html += '<div class="sel-actions">';
    if (isWall) {
      html += '<button id="btnInsCenter" class="btn btn-sm" type="button">Center on Wall</button>';
    }
    if (isFloor) {
      html += '<button id="btnInsRotate" class="btn btn-sm" type="button">Rotate 90°</button>';
    }
    if (def.defaults?.foldedSize) {
      html += '<button id="btnInsFold" class="btn btn-sm" type="button">' + (it.folded ? 'Unfold' : 'Fold') + '</button>';
    }
    html +=
      '<button id="btnInsDup" class="btn btn-sm" type="button">Duplicate</button>' +
      '<button id="btnInsDel" class="btn btn-sm btn-danger" type="button">Delete</button>' +
    '</div>';

    inspectorBody.innerHTML = html;

    // Bind inspector handlers
    function bindNum(id, fn) {
      const el = $(id);
      if (!el) return;
      el.addEventListener('change', function () {
        const val = parseFloat(el.value);
        if (!isNaN(val)) fn(val);
      });
    }

    const insWall = $('insWall');
    if (insWall) insWall.addEventListener('change', function () {
      Store.updateItem(it.id, { wall: insWall.value }, true);
    });
    bindNum('insOffset', function (v) { Store.updateItem(it.id, { offset: v }, true); });
    bindNum('insElev', function (v) { Store.updateItem(it.id, { elevation: v }, true); });
    bindNum('insStartGap', function (v) { Store.updateItem(it.id, { offset: v + it.width / 2 }, true); });
    bindNum('insEndGap', function (v) {
      const span = Geo.getWallSpan(it.wall, Store.state.room);
      Store.updateItem(it.id, { offset: span - v - it.width / 2 }, true);
    });
    bindNum('insIntX', function (v) { Store.updateItem(it.id, { x: d.intLeft + v }, true); });
    bindNum('insIntY', function (v) { Store.updateItem(it.id, { y: d.intTop + v }, true); });
    bindNum('insRot', function (v) { Store.updateItem(it.id, { rot: ((v % 360) + 360) % 360 }, true); });
    bindNum('insW', function (v) {
      const patch = { width: Math.max(40, v) };
      if (isCeil) patch.depth = Math.max(40, v);
      Store.updateItem(it.id, patch, true);
    });
    bindNum('insH', function (v) { Store.updateItem(it.id, { height: Math.max(40, v) }, true); });
    bindNum('insD', function (v) { Store.updateItem(it.id, { depth: Math.max(10, v) }, true); });

    const insSwing = $('insSwing');
    if (insSwing) insSwing.addEventListener('change', function () {
      Store.updateItem(it.id, { swing: insSwing.value }, true);
    });
    const insHinge = $('insHinge');
    if (insHinge) insHinge.addEventListener('change', function () {
      Store.updateItem(it.id, { hinge: insHinge.value }, true);
    });
    const insPanes = $('insPanes');
    if (insPanes) insPanes.addEventListener('change', function () {
      Store.updateItem(it.id, { panes: parseInt(insPanes.value, 10) }, true);
    });

    $('insLabel').addEventListener('input', function (e) { Store.updateItem(it.id, { label: e.target.value }, false); });
    $('insCircuit').addEventListener('input', function (e) { Store.updateItem(it.id, { circuit: e.target.value }, false); });
    $('insNotes').addEventListener('input', function (e) { Store.updateItem(it.id, { notes: e.target.value }, false); });

    const btnCenter = $('btnInsCenter');
    if (btnCenter) btnCenter.addEventListener('click', function () {
      const span = Geo.getWallSpan(it.wall, Store.state.room);
      Store.updateItem(it.id, { offset: span / 2 }, true);
    });
    const btnRotate = $('btnInsRotate');
    const btnFold = $('btnInsFold');
    if (btnFold) btnFold.addEventListener('click', function () { Store.toggleFold(it.id); });
    if (btnRotate) btnRotate.addEventListener('click', function () {
      Store.updateItem(it.id, { rot: ((it.rot || 0) + 90) % 360 }, true);
    });
    $('btnInsDup').addEventListener('click', function () { Store.duplicateItem(it.id); });
    $('btnInsDel').addEventListener('click', function () { Store.deleteItem(it.id); });
  }

  function renderSummary() {
    const counts = {};
    for (const it of Store.state.items) {
      counts[it.catalogId] = (counts[it.catalogId] || 0) + 1;
    }
    const entries = Object.keys(counts);
    if (!entries.length) {
      summaryBody.innerHTML = '<div style="grid-column:1/-1;color:#64748b;">No items placed yet.</div>';
      return;
    }
    let html = '';
    for (const id of entries) {
      const def = window.GR_getCatalogItem(id);
      if (!def) continue;
      html += '<div>' + escapeHtml(def.name) + '</div><div class="cnt">' + counts[id] + '</div>';
    }
    summaryBody.innerHTML = html;
  }

  function updateStatus() {
    btnUndo.disabled = Store.history.length === 0;
    btnRedo.disabled = Store.future.length === 0;

    if (currentView === '2d') {
      const pxPerM = Math.round(r2d.zoom * 1000);
      statusZoom.textContent = pxPerM + ' px/m (1 minor sq = ' + Store.state.settings.gridMinor + ' mm)';
    } else {
      statusZoom.textContent = '3D Orbit · Right-drag or Shift+drag to pan';
    }

    const sel = Store.getSelected();
    if (sel) {
      const def = window.GR_getCatalogItem(sel.catalogId);
      statusSel.textContent = 'Selected: ' + def.name + (sel.wall ? ' on ' + Geo.getWallLabel(sel.wall) : '');
    } else {
      statusSel.textContent = Store.state.items.length + ' items';
    }
  }

  function refreshAll() {
    syncRoomUI();
    syncSettingsUI();
    renderInspector();
    renderSummary();
    updateStatus();
    if (currentView === '2d') r2d.render();
    else r3d.render();
  }

  Store.subscribe(function (state, reason) {
    refreshAll();
    if (reason === 'room' && currentView === '2d') {
      r2d.render();
    }
  });

  // -------------------------------------------------------------------------
  // Toolbar & Control Events
  // -------------------------------------------------------------------------
  btnView2D.addEventListener('click', function () { setView('2d'); });
  btnView3D.addEventListener('click', function () { setView('3d'); });

  btnUndo.addEventListener('click', function () { Store.undo(); });
  btnRedo.addEventListener('click', function () { Store.redo(); });

  $('btnFit').addEventListener('click', function () { r2d.fitToRoom(); updateStatus(); });
  $('btnZoomIn').addEventListener('click', function () { r2d.zoomBy(1.22); updateStatus(); });
  $('btnZoomOut').addEventListener('click', function () { r2d.zoomBy(1 / 1.22); updateStatus(); });

  document.querySelectorAll('[data-preset]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      r3d.setPreset(btn.getAttribute('data-preset'));
    });
  });

  document.querySelectorAll('[data-toggle]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const key = btn.getAttribute('data-toggle');
      const patch = {};
      patch[key] = !Store.state.settings[key];
      Store.updateSettings(patch);
    });
  });

  document.querySelectorAll('[data-roof]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      Store.updateSettings({ roofMode: btn.getAttribute('data-roof') });
    });
  });

  document.querySelectorAll('[data-wallmode]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      Store.updateSettings({ wallMode: btn.getAttribute('data-wallmode') });
    });
  });

  snapSelect.addEventListener('change', function () {
    const val = parseInt(snapSelect.value, 10);
    if (val === 0) Store.updateSettings({ snapEnabled: false });
    else Store.updateSettings({ snapEnabled: true, snapStep: val });
  });

  doorSlider.addEventListener('input', function () {
    const val = parseInt(doorSlider.value, 10);
    doorPctLabel.textContent = val + '%';
    Store.updateSettings({ doorOpenPct: val });
  });
  ['showLights2D','showLights3D'].forEach(id => {
    $(id).addEventListener('click',() => Store.updateSettings({showCeiling:true}));
  });
  $('gridDownlights').addEventListener('click',() => Store.gridDownlights());
  $('frameSpacing').addEventListener('change',function () {
    Store.updateSettings({ frameSpacing:Number(this.value) });
  });

  // Room dimension inputs
  function bindRoomInput(el, field) {
    el.addEventListener('change', function () {
      const v = parseFloat(el.value);
      if (isNaN(v)) return;
      const patch = {};
      patch[field] = v;
      Store.updateRoom(patch, true);
    });
  }
  bindRoomInput(inpExtW, 'extWidth');
  bindRoomInput(inpExtD, 'extDepth');
  bindRoomInput(inpWallT, 'wallThickness');
  bindRoomInput(inpCeilH, 'ceilingHeight');

  const optDialog = $('optimizeDialog');
  let optProposal = null;
  function updateOptimization() {
    const options = {
      length: Number($('sheetLength').value),
      width: Number($('sheetWidth').value),
      stock: Number($('stockLength').value),
      tolerance: Number($('optTolerance').value),
      adjustHeight: $('optHeight').checked
    };
    optProposal = null;
    $('applyOptimize').disabled = true;
    const result = $('optResult');
    if (options.length < 100 || options.length > 10000 || options.width < 100 ||
        options.width > 10000 || options.stock < 100 || options.stock > 12000) {
      result.textContent = 'Enter valid sheet and timber dimensions.';
      return;
    }
    const proposal = window.GR_Optimizer.optimize(Store.state.room,options);
    if (!proposal) { result.textContent = 'No valid dimensions found.'; return; }
    const room = Store.state.room, best = proposal.best;
    const change = (a,b) => b === a ? String(a) : a + ' → ' + b + ' (' + (b>a ? '+' : '') + (b-a) + ')';
    const waste = e => (e.waste/e.area*100).toFixed(1) + '%';
    const timber = e => (e.timberWaste/1000).toFixed(2) + ' m';
    const rows = [
      ['Width (mm)',change(room.extWidth,best.width)],
      ['Depth (mm)',change(room.extDepth,best.depth)],
      ['Height (mm)',change(room.ceilingHeight,best.height)],
      ['Sheets',proposal.before.sheets + ' → ' + best.estimate.sheets],
      ['Sheet surplus / area',waste(proposal.before) + ' → ' + waste(best.estimate)],
      ['Timber lengths',proposal.before.lengths + ' → ' + best.estimate.lengths],
      ['Timber surplus',timber(proposal.before) + ' → ' + timber(best.estimate)]
    ];
    result.innerHTML = '<table><thead><tr><th>Measure</th><th>Current → proposed</th></tr></thead><tbody>' +
      rows.map(row => '<tr><td>' + row[0] + '</td><td>' + row[1] + '</td></tr>').join('') + '</tbody></table>';
    optProposal = best;
    $('applyOptimize').disabled = best.width === room.extWidth && best.depth === room.extDepth &&
      best.height === room.ceilingHeight;
  }
  $('btnOptimize').addEventListener('click',function () {
    updateOptimization();
    optDialog.showModal();
  });
  $('sheetPreset').addEventListener('change',function () {
    if (this.value !== 'custom') {
      const sizes = this.value.split(',');
      $('sheetLength').value = sizes[0];
      $('sheetWidth').value = sizes[1];
    }
    updateOptimization();
  });
  ['sheetLength','sheetWidth','stockLength','optTolerance','optHeight'].forEach(function (id) {
    $(id).addEventListener('input',function () {
      if (id === 'sheetLength' || id === 'sheetWidth') $('sheetPreset').value = 'custom';
      updateOptimization();
    });
  });
  $('closeOptimize').addEventListener('click',() => optDialog.close());
  $('cancelOptimize').addEventListener('click',() => optDialog.close());
  $('applyOptimize').addEventListener('click',function () {
    if (!optProposal) return;
    Store.updateRoom({extWidth:optProposal.width,extDepth:optProposal.depth,
      ceilingHeight:optProposal.height},true);
    optDialog.close();
    r2d.fitToRoom();
  });

  // Save / Load JSON / Sample / Clear
  const planDialog = $('planExportDialog');
  $('btnPlanExport').addEventListener('click',function () {
    $('exportMessage').textContent = '';
    planDialog.showModal();
  });
  $('closePlanExport').addEventListener('click',() => planDialog.close());
  function planData() {
    return window.GR_PlanExport.report(Store.state,window.GR_getCatalogItem);
  }
  $('exportPdf').addEventListener('click',function () {
    const win = window.open('','_blank');
    if (!win) {
      $('exportMessage').textContent = 'Allow pop-ups to open the print report.';
      return;
    }
    try {
      window.GR_PlanExport.printReport(r2d.exportPlanCanvas(),planData(),$('exportSchedule').checked,win);
      planDialog.close();
    } catch (err) {
      win.close();
      $('exportMessage').textContent = 'Could not prepare report: ' + err.message;
    }
  });
  $('exportPng').addEventListener('click',function () {
    try {
      const data = planData();
      const canvas = window.GR_PlanExport.imageReport(r2d.exportPlanCanvas(),data,$('exportSchedule').checked);
      window.GR_PlanExport.downloadPNG(canvas);
      $('exportMessage').textContent = $('exportSchedule').checked && data.rows.length > 100
        ? 'PNG includes the first 100 items. Use PDF for the complete schedule.'
        : 'PNG download prepared.';
    } catch (err) {
      $('exportMessage').textContent = 'Could not prepare image: ' + err.message;
    }
  });
  $('btnExport').addEventListener('click', function () {
    const blob = new Blob([Store.exportJSON()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'garden-room-layout.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  });

  $('btnImport').addEventListener('click', function () { $('fileImport').click(); });
  $('fileImport').addEventListener('change', function (e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      try {
        Store.importJSON(String(reader.result));
        r2d.fitToRoom();
      } catch (err) {
        alert('Could not load layout file: ' + err.message);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  $('btnReset').addEventListener('click', function () {
    if (confirm('Replace the current layout with the starter garden room sample? (You can Undo this.)')) {
      Store.resetToDefault();
      r2d.fitToRoom();
    }
  });

  $('btnClear').addEventListener('click', function () {
    if (Store.state.items.length === 0) return;
    if (confirm('Remove all placed items from the room? (You can Undo this.)')) {
      Store.clearItems();
    }
  });

  catalogSearch.addEventListener('input', function () {
    renderCatalog(catalogSearch.value);
  });

  // -------------------------------------------------------------------------
  // Keyboard Shortcuts
  // -------------------------------------------------------------------------
  window.addEventListener('keydown', function (e) {
    const tag = e.target && e.target.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      if (typing) return;
      e.preventDefault();
      if (e.shiftKey) Store.redo();
      else Store.undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      if (typing) return;
      e.preventDefault();
      Store.redo();
      return;
    }
    if (typing) return;

    if (e.key === '2') { setView('2d'); return; }
    if (e.key === '3') { setView('3d'); return; }
    if (e.key.toLowerCase() === 'f') {
      if (currentView === '2d') r2d.fitToRoom();
      else r3d.setPreset('iso');
      return;
    }
    if (e.key === 'Escape') {
      Store.select(null);
      return;
    }

    const sel = Store.getSelected();
    if (!sel) return;

    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      Store.deleteItem(sel.id);
      return;
    }
    if (e.key.toLowerCase() === 'r') {
      const def = window.GR_getCatalogItem(sel.catalogId);
      if (def && def.mount === 'floor') {
        Store.updateItem(sel.id, { rot: ((sel.rot || 0) + 90) % 360 }, true);
      } else if (def && (def.symbol === 'french-door' || def.symbol === 'single-door')) {
        Store.updateItem(sel.id, { swing: sel.swing === 'out' ? 'in' : 'out' }, true);
      }
      return;
    }
    // Arrow key nudging (10 mm, or 100 mm with Shift)
    const step = e.shiftKey ? 100 : 10;
    const def = window.GR_getCatalogItem(sel.catalogId);
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault();
      if (def.mount.startsWith('wall')) {
        const horiz = (sel.wall === 'north' || sel.wall === 'south');
        let delta = 0;
        if (horiz && e.key === 'ArrowLeft') delta = -step;
        if (horiz && e.key === 'ArrowRight') delta = step;
        if (!horiz && e.key === 'ArrowUp') delta = -step;
        if (!horiz && e.key === 'ArrowDown') delta = step;
        if (delta !== 0) Store.updateItem(sel.id, { offset: sel.offset + delta }, true);
      } else {
        const dx = e.key === 'ArrowLeft' ? -step : (e.key === 'ArrowRight' ? step : 0);
        const dy = e.key === 'ArrowUp' ? -step : (e.key === 'ArrowDown' ? step : 0);
        Store.updateItem(sel.id, { x: sel.x + dx, y: sel.y + dy }, true);
      }
    }
  });

  // Resize observer keeps both canvases crisp
  window.addEventListener('resize', function () {
    r2d.resize();
    r3d.resize();
    if (currentView === '2d') r2d.render();
    else r3d.render();
  });

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }
  function escapeAttr(str) {
    return escapeHtml(str).replace(/"/g, '&quot;');
  }

  // Initial boot
  renderCatalog('');
  refreshAll();
  r2d.fitToRoom();
  if (window.location.hash === '#3d') {
    setView('3d');
  }
})();
