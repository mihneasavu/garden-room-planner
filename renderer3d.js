/* ==========================================================================
   Garden Room Planner — 3D WebGL Viewer (renderer3d.js)
   --------------------------------------------------------------------------
   Zero-dependency local WebGL renderer (works 100% offline via file://).
   Reads the exact same mm room & item model as the 2D plan view so every
   wall opening, socket height, French door swing and window sill matches.

   Coordinate mapping (mm -> WebGL metres, Y-up):
     X = (x_mm - extW/2) / 1000   (West -> East)
     Y =  z_mm / 1000             (Floor = 0, Up = +Y)
     Z = (y_mm - extD/2) / 1000   (North = -Z, South/Front = +Z)
   ========================================================================== */

(function () {
  'use strict';

  // -------------------------------------------------------------------------
  // Minimal 4x4 matrix math (column-major for WebGL)
  // -------------------------------------------------------------------------
  function mat4Identity() {
    return new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
  }
  function mat4Mul(a, b) {
    const out = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        out[c * 4 + r] =
          a[0 * 4 + r] * b[c * 4 + 0] +
          a[1 * 4 + r] * b[c * 4 + 1] +
          a[2 * 4 + r] * b[c * 4 + 2] +
          a[3 * 4 + r] * b[c * 4 + 3];
      }
    }
    return out;
  }
  function mat4Perspective(fovRad, aspect, near, far) {
    const f = 1 / Math.tan(fovRad / 2);
    const nf = 1 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0,
    ]);
  }
  function normalize3(v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  }
  function cross3(a, b) {
    return [a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0]];
  }
  function dot3(a, b) {
    return a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
  }
  function mat4LookAt(eye, target, up) {
    const z = normalize3([eye[0]-target[0], eye[1]-target[1], eye[2]-target[2]]);
    const x = normalize3(cross3(up, z));
    const y = cross3(z, x);
    return new Float32Array([
      x[0], y[0], z[0], 0,
      x[1], y[1], z[1], 0,
      x[2], y[2], z[2], 0,
      -dot3(x, eye), -dot3(y, eye), -dot3(z, eye), 1,
    ]);
  }
  function projectPoint(vp, p, w, h) {
    const x = vp[0]*p[0] + vp[4]*p[1] + vp[8]*p[2]  + vp[12];
    const y = vp[1]*p[0] + vp[5]*p[1] + vp[9]*p[2]  + vp[13];
    const cw = vp[3]*p[0] + vp[7]*p[1] + vp[11]*p[2] + vp[15];
    if (cw <= 0.01) return null;
    const ndcX = x / cw;
    const ndcY = y / cw;
    if (Math.abs(ndcX) > 1.2 || Math.abs(ndcY) > 1.2) return null;
    return { x: (ndcX * 0.5 + 0.5) * w, y: (1 - (ndcY * 0.5 + 0.5)) * h, w: cw };
  }

  function hexToRgb(hex) {
    const s = hex.replace('#', '');
    const n = parseInt(s, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  // -------------------------------------------------------------------------
  // Geometry batch builder (solid tris, transparent tris, edge lines)
  // -------------------------------------------------------------------------
  function GeoBatch() {
    this.opaque = [];    // pos(3), norm(3), col(4)
    this.transp = [];    // pos(3), norm(3), col(4)
    this.lines = [];     // pos(3), col(4)
    this.labels = [];    // { pos: [x,y,z], text, color }
  }

  GeoBatch.prototype._pushQuad = function (arr, p0, p1, p2, p3, n, rgb, a) {
    const c0 = rgb[0], c1 = rgb[1], c2 = rgb[2];
    const nx = n[0], ny = n[1], nz = n[2];
    arr.push(
      p0[0], p0[1], p0[2], nx, ny, nz, c0, c1, c2, a,
      p1[0], p1[1], p1[2], nx, ny, nz, c0, c1, c2, a,
      p2[0], p2[1], p2[2], nx, ny, nz, c0, c1, c2, a,
      p0[0], p0[1], p0[2], nx, ny, nz, c0, c1, c2, a,
      p2[0], p2[1], p2[2], nx, ny, nz, c0, c1, c2, a,
      p3[0], p3[1], p3[2], nx, ny, nz, c0, c1, c2, a
    );
  };

  GeoBatch.prototype.addLine = function (p0, p1, rgb, a) {
    const alpha = typeof a === 'number' ? a : 1;
    this.lines.push(
      p0[0], p0[1], p0[2], rgb[0], rgb[1], rgb[2], alpha,
      p1[0], p1[1], p1[2], rgb[0], rgb[1], rgb[2], alpha
    );
  };

  /**
   * Adds an oriented box centered at (cx, cy, cz) with full sizes (sx, sy, sz)
   * rotated around the Y axis by `yawRad`.
   * faceColors optionally overrides [top, bottom, +Z, -Z, +X, -X].
   */
  GeoBatch.prototype.addBox = function (cx, cy, cz, sx, sy, sz, hexOrRgb, opts) {
    const o = opts || {};
    const rgb = Array.isArray(hexOrRgb) ? hexOrRgb : hexToRgb(hexOrRgb);
    const alpha = typeof o.alpha === 'number' ? o.alpha : 1;
    const yaw = o.yaw || 0;
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const cos = Math.cos(yaw), sin = Math.sin(yaw);

    function xf(lx, ly, lz) {
      return [cx + lx * cos + lz * sin, cy + ly, cz - lx * sin + lz * cos];
    }
    function nxf(nx, ny, nz) {
      return [nx * cos + nz * sin, ny, -nx * sin + nz * cos];
    }

    // 8 corners
    const v000 = xf(-hx, -hy, -hz);
    const v100 = xf( hx, -hy, -hz);
    const v110 = xf( hx,  hy, -hz);
    const v010 = xf(-hx,  hy, -hz);
    const v001 = xf(-hx, -hy,  hz);
    const v101 = xf( hx, -hy,  hz);
    const v111 = xf( hx,  hy,  hz);
    const v011 = xf(-hx,  hy,  hz);

    const arr = alpha < 0.99 ? this.transp : this.opaque;
    const fc = o.faceColors || {};

    this._pushQuad(arr, v011, v111, v110, v010, nxf( 0,  1,  0), fc.top || rgb, alpha);
    this._pushQuad(arr, v000, v100, v101, v001, nxf( 0, -1,  0), fc.bottom || rgb, alpha);
    this._pushQuad(arr, v001, v101, v111, v011, nxf( 0,  0,  1), fc.front || rgb, alpha);
    this._pushQuad(arr, v100, v000, v010, v110, nxf( 0,  0, -1), fc.back || rgb, alpha);
    this._pushQuad(arr, v101, v100, v110, v111, nxf( 1,  0,  0), fc.right || rgb, alpha);
    this._pushQuad(arr, v000, v001, v011, v010, nxf(-1,  0,  0), fc.left || rgb, alpha);

    if (o.edges !== false) {
      const ec = o.edgeColor || [0.16, 0.2, 0.26];
      const ea = typeof o.edgeAlpha === 'number' ? o.edgeAlpha : (alpha < 0.99 ? 0.35 : 0.28);
      const pairs = [
        [v000,v100],[v100,v101],[v101,v001],[v001,v000],
        [v010,v110],[v110,v111],[v111,v011],[v011,v010],
        [v000,v010],[v100,v110],[v101,v111],[v001,v011],
      ];
      for (let i = 0; i < pairs.length; i++) {
        this.addLine(pairs[i][0], pairs[i][1], ec, ea);
      }
    }
  };

  // -------------------------------------------------------------------------
  // WebGL Renderer Class
  // -------------------------------------------------------------------------
  function Renderer3D(glCanvas, overlayCanvas, store) {
    this.canvas = glCanvas;
    this.overlay = overlayCanvas;
    this.octx = overlayCanvas.getContext('2d');
    this.store = store;

    // Orbit camera (spherical around target)
    this.yaw = 0.66;      // radians (front-right 3/4 view showing French door, east window & interior)
    this.pitch = 0.62;    // radians above horizon
    this.distance = 8.4;  // metres
    this.target = [0, 1.05, 0];

    this.width = 800;
    this.height = 600;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.dragging = false;
    this.panning = false;
    this.lastPt = { x: 0, y: 0 };
    this.active = false;
    this.rafPending = false;
    this.labels = [];
    this.sceneDirty = true;
    this.sceneViewKey = '';
    store.subscribe(() => { this.sceneDirty = true; });

    this._initGL();
    this._bindEvents();
    this.resize();
  }

  Renderer3D.prototype._initGL = function () {
    const gl = this.canvas.getContext('webgl', { antialias: true, alpha: false, preserveDrawingBuffer: true }) ||
               this.canvas.getContext('experimental-webgl', { antialias: true, preserveDrawingBuffer: true });
    this.gl = gl;
    if (!gl) return;

    function compile(type, src) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    }

    // Lit triangle shader (directional sun + sky/ground hemisphere ambient)
    const triVS = [
      'attribute vec3 aPos;',
      'attribute vec3 aNorm;',
      'attribute vec4 aCol;',
      'uniform mat4 uMVP;',
      'varying vec3 vNorm;',
      'varying vec4 vCol;',
      'void main() {',
      '  vNorm = aNorm;',
      '  vCol = aCol;',
      '  gl_Position = uMVP * vec4(aPos, 1.0);',
      '}',
    ].join('\n');

    const triFS = [
      'precision mediump float;',
      'varying vec3 vNorm;',
      'varying vec4 vCol;',
      'uniform vec3 uSunDir;',
      'void main() {',
      '  vec3 n = normalize(vNorm);',
      '  float ndl = max(dot(n, normalize(uSunDir)), 0.0);',
      '  float fill = max(dot(n, normalize(vec3(-0.6, 0.45, -0.5))), 0.0) * 0.22;',
      '  float hemi = n.y * 0.14 + 0.86;',
      '  float light = clamp(0.46 * hemi + ndl * 0.50 + fill, 0.36, 1.12);',
      '  gl_FragColor = vec4(vCol.rgb * light, vCol.a);',
      '}',
    ].join('\n');

    const lineVS = [
      'attribute vec3 aPos;',
      'attribute vec4 aCol;',
      'uniform mat4 uMVP;',
      'varying vec4 vCol;',
      'void main() {',
      '  vCol = aCol;',
      '  gl_Position = uMVP * vec4(aPos, 1.0);',
      '}',
    ].join('\n');

    const lineFS = [
      'precision mediump float;',
      'varying vec4 vCol;',
      'void main() {',
      '  gl_FragColor = vCol;',
      '}',
    ].join('\n');

    this.triProg = gl.createProgram();
    gl.attachShader(this.triProg, compile(gl.VERTEX_SHADER, triVS));
    gl.attachShader(this.triProg, compile(gl.FRAGMENT_SHADER, triFS));
    gl.linkProgram(this.triProg);

    this.lineProg = gl.createProgram();
    gl.attachShader(this.lineProg, compile(gl.VERTEX_SHADER, lineVS));
    gl.attachShader(this.lineProg, compile(gl.FRAGMENT_SHADER, lineFS));
    gl.linkProgram(this.lineProg);

    this.triLoc = {
      pos: gl.getAttribLocation(this.triProg, 'aPos'),
      norm: gl.getAttribLocation(this.triProg, 'aNorm'),
      col: gl.getAttribLocation(this.triProg, 'aCol'),
      mvp: gl.getUniformLocation(this.triProg, 'uMVP'),
      sun: gl.getUniformLocation(this.triProg, 'uSunDir'),
    };
    this.lineLoc = {
      pos: gl.getAttribLocation(this.lineProg, 'aPos'),
      col: gl.getAttribLocation(this.lineProg, 'aCol'),
      mvp: gl.getUniformLocation(this.lineProg, 'uMVP'),
    };

    this.bufOpaque = gl.createBuffer();
    this.bufTransp = gl.createBuffer();
    this.bufLines = gl.createBuffer();

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  };

  Renderer3D.prototype.resize = function () {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    this.width = rect.width;
    this.height = rect.height;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.canvas.style.width = this.width + 'px';
    this.canvas.style.height = this.height + 'px';

    this.overlay.width = Math.round(this.width * this.dpr);
    this.overlay.height = Math.round(this.height * this.dpr);
    this.overlay.style.width = this.width + 'px';
    this.overlay.style.height = this.height + 'px';

    if (this.gl) this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    if (this.active) this.render();
  };

  Renderer3D.prototype.setPreset = function (preset) {
    const d = window.GR_Geo.getRoomDims(this.store.state.room);
    const maxSpan = Math.max(d.extW, d.extD) / 1000;
    this.target = [0, 1.0, 0];
    if (preset === 'iso') {
      this.yaw = 0.62; this.pitch = 0.56; this.distance = maxSpan * 1.68;
    } else if (preset === 'front') {
      this.yaw = 0; this.pitch = 0.22; this.distance = maxSpan * 1.5;
    } else if (preset === 'back') {
      this.yaw = Math.PI; this.pitch = 0.25; this.distance = maxSpan * 1.5;
    } else if (preset === 'left') {
      this.yaw = -Math.PI / 2; this.pitch = 0.25; this.distance = maxSpan * 1.65;
    } else if (preset === 'right') {
      this.yaw = Math.PI / 2; this.pitch = 0.25; this.distance = maxSpan * 1.65;
    } else if (preset === 'top') {
      this.yaw = 0; this.pitch = 1.48; this.distance = maxSpan * 1.8;
    } else if (preset === 'inside') {
      // Looking from front-west corner inside toward east window & north wall
      this.target = [0.6, 1.15, -0.4];
      this.yaw = -0.82; this.pitch = 0.14; this.distance = Math.max(2.4, maxSpan * 0.62);
    }
    this.render();
  };

  Renderer3D.prototype._bindEvents = function () {
    const self = this;
    const el = this.overlay; // sits on top of WebGL canvas
    function pan(dx,dy) {
      const scale = self.distance * 0.0014;
      const co = Math.cos(self.yaw), si = Math.sin(self.yaw);
      self.target[0] -= dx * co * scale;
      self.target[2] += dx * si * scale;
      self.target[1] += dy * scale;
    }
    window.GR_bindTouch(el, {
      tap: function (p) { self._handleClick(p.x,p.y); },
      move: function (a,b) {
        self.yaw -= (b.x-a.x)*0.0075;
        self.pitch = Math.max(0.05,Math.min(1.53,self.pitch+(b.y-a.y)*0.0068));
        self.requestRender();
      },
      pinch: function (a,b,ratio) {
        pan(b.x-a.x,b.y-a.y);
        self.distance = Math.max(1.2,Math.min(28,self.distance/ratio));
        self.requestRender();
      }
    });

    el.addEventListener('pointerdown', function (e) {
      self.clickStart = {x:e.clientX,y:e.clientY,primary:e.button === 0 && !e.shiftKey};
      self.dragging = true;
      self.panning = (e.button === 1 || e.button === 2 || e.shiftKey);
      self.lastPt = { x: e.clientX, y: e.clientY };
      el.setPointerCapture(e.pointerId);
      el.style.cursor = 'grabbing';
      e.preventDefault();
    });

    el.addEventListener('pointermove', function (e) {
      if (!self.dragging) return;
      const dx = e.clientX - self.lastPt.x;
      const dy = e.clientY - self.lastPt.y;
      self.lastPt = { x: e.clientX, y: e.clientY };

      if (self.panning) {
        pan(dx,dy);
      } else {
        self.yaw -= dx * 0.0075;
        self.pitch = Math.max(0.05, Math.min(1.53, self.pitch + dy * 0.0068));
      }
      self.render();
    });

    function end(e) {
      if (self.dragging) {
        if (e.type === 'pointerup' && self.clickStart?.primary &&
          Math.hypot(e.clientX-self.clickStart.x,e.clientY-self.clickStart.y) < 5)
          self._handleClick(e.clientX,e.clientY);
        self.dragging = false;
        try { el.releasePointerCapture(e.pointerId); } catch (_) {}
        el.style.cursor = 'grab';
      }
    }
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    el.addEventListener('wheel', function (e) {
      e.preventDefault();
      const factor = e.deltaY > 0 ? 1.1 : 0.91;
      self.distance = Math.max(1.2, Math.min(28, self.distance * factor));
      self.render();
    }, { passive: false });
  };

  Renderer3D.prototype._handleClick = function (clientX, clientY) {
    const s = this.store.state;
    if (!this.active) return;
    if (!this.pickVP || s.settings.showFraming || !s.settings.showFurniture) {
      this.store.select(null);
      return;
    }
    const rect = this.overlay.getBoundingClientRect();
    const x = clientX-rect.left, y = clientY-rect.top;
    const d = window.GR_Geo.getRoomDims(s.room);
    let hit = null, nearest = Infinity;
    for (const it of s.items) {
      const def = window.GR_getCatalogItem(it.catalogId);
      if (!def?.defaults?.foldedSize) continue;
      const c = mmTo3(it.x,it.y,0,d), a = -(it.rot || 0)*Math.PI/180;
      const co = Math.cos(a), si = Math.sin(a), points = [];
      for (const lx of [-it.width/2000,it.width/2000])
        for (const lz of [-it.depth/2000,it.depth/2000])
          for (const ly of [0,it.height/1000]) {
            const p = projectPoint(this.pickVP,[c[0]+lx*co+lz*si,ly,c[2]-lx*si+lz*co],this.width,this.height);
            if (p) points.push(p);
          }
      if (!points.length) continue;
      const xs = points.map(p=>p.x), ys = points.map(p=>p.y);
      if (x < Math.min(...xs)-4 || x > Math.max(...xs)+4 ||
          y < Math.min(...ys)-4 || y > Math.max(...ys)+4) continue;
      const distance = Math.min(...points.map(p=>p.w));
      if (distance < nearest) { nearest = distance; hit = it; }
    }
    if (hit) this.store.toggleFold(hit.id);
    else this.store.select(null);
  };

  Renderer3D.prototype._getEye = function () {
    const cosP = Math.cos(this.pitch);
    return [
      this.target[0] + this.distance * Math.sin(this.yaw) * cosP,
      this.target[1] + this.distance * Math.sin(this.pitch),
      this.target[2] + this.distance * Math.cos(this.yaw) * cosP,
    ];
  };

  // Convert room mm (x, y, z) -> WebGL metres (X, Y, Z)
  function mmTo3(x, y, z, d) {
    return [(x - d.extW / 2) / 1000, z / 1000, (y - d.extD / 2) / 1000];
  }

  // -------------------------------------------------------------------------
  // Build full 3D scene geometry from live state
  // -------------------------------------------------------------------------
  Renderer3D.prototype._buildScene = function (eye) {
    const state = this.store.state;
    const room = state.room;
    const s = state.settings;
    const d = window.GR_Geo.getRoomDims(room);
    const b = new GeoBatch();

    const extWm = d.extW / 1000;
    const extDm = d.extD / 1000;
    const intWm = d.intW / 1000;
    const intDm = d.intD / 1000;
    const tm = d.t / 1000;
    const hm = d.ceilH / 1000;

    // 1. Subtle ground plane + true 1m / 0.5m square grid
    if (s.show3DGrid) {
      const extent = Math.ceil(Math.max(extWm, extDm) / 2) + 3;
      const gY = s.showFraming ? -0.4 : -0.095;
      // Soft lawn/patio backdrop tile
      b.addBox(0, gY - 0.02, 0, extent * 2 + 2, 0.04, extent * 2 + 2, '#dde5dc', { edges: false });
      for (let i = -extent; i <= extent; i++) {
        const isMajor = true;
        const col = i === 0 ? [0.23, 0.51, 0.96] : (isMajor ? [0.45, 0.53, 0.62] : [0.65, 0.72, 0.78]);
        const alpha = i === 0 ? 0.55 : 0.36;
        b.addLine([i, gY + 0.002, -extent], [i, gY + 0.002, extent], col, alpha);
        b.addLine([-extent, gY + 0.002, i], [extent, gY + 0.002, i], col, alpha);
        // 0.5m minor subdivisions
        if (i < extent) {
          b.addLine([i + 0.5, gY + 0.001, -extent], [i + 0.5, gY + 0.001, extent], [0.6, 0.67, 0.72], 0.18);
          b.addLine([-extent, gY + 0.001, i + 0.5], [extent, gY + 0.001, i + 0.5], [0.6, 0.67, 0.72], 0.18);
        }
      }
    }

    // 2. Foundation slab + finished interior timber floor
    if (!s.showFraming) {
    b.addBox(0, -0.055, 0, extWm + 0.18, 0.08, extDm + 0.18, '#94a3b8', { edgeAlpha: 0.3 });
    b.addBox(0, -0.01, 0, intWm + 0.02, 0.02, intDm + 0.02, '#dfd0b8', { edges: false });
    // Subtle oak plank lines on interior floor
    for (let x = -intWm / 2 + 0.25; x < intWm / 2; x += 0.25) {
      b.addLine([x, 0.002, -intDm / 2], [x, 0.002, intDm / 2], [0.65, 0.53, 0.38], 0.25);
    }
    }

    // 3. Determine cutaway walls (if wallMode === 'cutaway', fade walls facing camera)
    const wallCut = {};
    const toEyeX = eye[0];
    const toEyeZ = eye[2];
    if (s.wallMode === 'cutaway') {
      wallCut.south = toEyeZ > extDm * 0.42;
      wallCut.north = toEyeZ < -extDm * 0.42;
      wallCut.east  = toEyeX > extWm * 0.42;
      wallCut.west  = toEyeX < -extWm * 0.42;
    }

    // Colors for realistic modern cedar/larch garden room exterior + crisp plasterboard interior
    const colClad = hexToRgb('#a67c52');
    const colPlaster = hexToRgb('#f1efe9');
    const colCutTop = hexToRgb('#64748b');
    const colTrim = '#27303f';
    const colGlass = '#7dd3fc';

    // 4. Walls with REAL cutout openings
    const walls = window.GR_Geo.WALLS;
    for (let wi = 0; !s.showFraming && wi < walls.length; wi++) {
      const wall = walls[wi];
      const includeCorners = (wall === 'north' || wall === 'south');
      const isGhost = !!wallCut[wall];
      const wallH = isGhost ? 260 : d.ceilH; // low curb cutaway so room layout stays super clear!
      const patches = window.GR_Geo.getWallSolidPatches(wall, room, state.items, wallH, includeCorners);

      for (let i = 0; i < patches.length; i++) {
        const p = patches[i];
        const lenMm = p.u1 - p.u0;
        const hMm = p.z1 - p.z0;
        const uMid = (p.u0 + p.u1) / 2;
        const zMid = (p.z0 + p.z1) / 2;
        const tMm = d.t;
        const alpha = 1;

        let cxMm, cyMm, sxMm, szMm, fc;
        if (wall === 'north') {
          cxMm = d.intLeft + uMid; cyMm = tMm / 2; sxMm = lenMm; szMm = tMm;
          fc = { back: colClad, front: colPlaster, top: colCutTop, left: colClad, right: colClad };
        } else if (wall === 'south') {
          cxMm = d.intLeft + uMid; cyMm = d.extD - tMm / 2; sxMm = lenMm; szMm = tMm;
          fc = { front: colClad, back: colPlaster, top: colCutTop, left: colClad, right: colClad };
        } else if (wall === 'west') {
          cxMm = tMm / 2; cyMm = d.intTop + uMid; sxMm = tMm; szMm = lenMm;
          fc = { left: colClad, right: colPlaster, top: colCutTop, front: colPlaster, back: colPlaster };
        } else {
          cxMm = d.extW - tMm / 2; cyMm = d.intTop + uMid; sxMm = tMm; szMm = lenMm;
          fc = { right: colClad, left: colPlaster, top: colCutTop, front: colPlaster, back: colPlaster };
        }

        const c3 = mmTo3(cxMm, cyMm, zMid, d);
        b.addBox(c3[0], c3[1], c3[2], sxMm / 1000, hMm / 1000, szMm / 1000, colPlaster, {
          faceColors: fc,
          alpha: alpha,
          edgeAlpha: 0.22,
        });
      }

      // Subtle vertical timber cladding groove lines on outer face (when not cutaway)
      if (!isGhost && d.ceilH > 600) {
        const spanU = includeCorners ? (window.GR_Geo.getWallSpan(wall, room) + d.t) : window.GR_Geo.getWallSpan(wall, room);
        const startU = includeCorners ? -d.t : 0;
        const ops = window.GR_Geo.getWallOpenings(wall, state.items);
        for (let u = startU + 200; u < spanU; u += 200) {
          // Draw grooves skipping window/door cutouts roughly
          const p0 = wall === 'north' ? [d.intLeft + u, -3, 0] :
                     wall === 'south' ? [d.intLeft + u, d.extD + 3, 0] :
                     wall === 'west'  ? [-3, d.intTop + u, 0] :
                                        [d.extW + 3, d.intTop + u, 0];
          const isBlocked = ops.some(function (op) { return u > op.start + 10 && u < op.end - 10 && op.z0 < 100; });
          if (isBlocked) continue;
          const a3 = mmTo3(p0[0], p0[1], 0, d);
          const b3 = mmTo3(p0[0], p0[1], d.ceilH, d);
          b.addLine(a3, b3, [0.42, 0.29, 0.17], 0.22);
        }
      }
    }

    if (s.showFraming) {
      const openings = {};
      for (const wall of walls) openings[wall] = window.GR_Geo.getWallOpenings(wall,state.items);
      const members = window.GR_Framing.build(room,s.frameSpacing === 600 ? 600 : 400,openings);
      const colors = { stud:'#c79a62', plate:'#ae804b', lintel:'#b68b56',
        joist:'#c1955c', blocking:'#d4aa71' };
      for (const m of members) {
        const c = mmTo3(m.x,m.y,m.z,d);
        b.addBox(c[0],c[1],c[2],m.sx/1000,m.sz/1000,m.sy/1000,colors[m.kind],
          { edgeAlpha:0.3 });
      }
      // A translucent deck shows the platform between walls and joists.
      b.addBox(0,-0.009,0,extWm,0.018,extDm,'#d9bb8c',{alpha:0.14,edges:false});
    }
    // 5. Roof (Open / Glass / Solid modern flat roof with overhang & dark fascia)
    if (!s.showFraming && s.roofMode !== 'open') {
      const ovSide = 0.18;
      const ovFront = 0.38;
      const roofT = 0.22;
      const rW = extWm + ovSide * 2;
      const rD = extDm + ovSide + ovFront;
      const rZ = (ovFront - ovSide) / 2;
      if (s.roofMode === 'glass') {
        b.addBox(0, hm + 0.04, rZ, rW, 0.06, rD, '#93c5fd', { alpha: 0.22, edgeAlpha: 0.35 });
      } else {
        b.addBox(0, hm + roofT / 2, rZ, rW, roofT, rD, '#334155', {
          faceColors: {
            top: hexToRgb('#475569'),
            bottom: hexToRgb('#eceae4'),
            front: hexToRgb('#1f2937'),
            back: hexToRgb('#1f2937'),
            left: hexToRgb('#1f2937'),
            right: hexToRgb('#1f2937'),
          },
          edgeAlpha: 0.4,
        });
      }
    }

    // 6. Render all items (openings, switches, sockets, heaters, lights, furniture)
    const doorOpenPct = (typeof s.doorOpenPct === 'number' ? s.doorOpenPct : 35) / 100;
    const selId = this.store.selectedId;

    for (let i = 0; i < state.items.length; i++) {
      const it = state.items[i];
      const def = window.GR_getCatalogItem(it.catalogId);
      if (!def) continue;
      if (s.showFraming && def.mount !== 'ceiling') continue;
      if (def.mount === 'floor' && !s.showFurniture) continue;
      if (def.mount === 'ceiling' && !s.showCeiling) continue;

      const isSel = (it.id === selId);

      // Hide wall fixtures on cut-away walls so they don't float awkwardly in mid-air
      if (def.mount.startsWith('wall') && wallCut[it.wall]) {
        if (def.mount === 'wall-opening') {
          // Show subtle floor threshold outline for French doors/windows on cutaway wall
          const fr = window.GR_Geo.getWallItemFrame(it, room);
          const yaw = this._wallYaw(it.wall);
          const c3 = mmTo3(fr.cx, fr.cy, 20, d);
          b.addBox(c3[0], c3[1], c3[2], it.width / 1000, 0.04, d.t / 1000, isSel ? '#3b82f6' : colTrim, {
            yaw: yaw, alpha: 0.55,
          });
        }
        continue;
      }

      if (def.mount === 'wall-opening') {
        this._addOpening3D(b, it, def, room, d, colTrim, colGlass, doorOpenPct, isSel);
      } else if (def.mount === 'wall-interior' || def.mount === 'wall-exterior') {
        this._addWallFixture3D(b, it, def, room, d, isSel);
      } else if (def.mount === 'ceiling') {
        this._addCeilingLight3D(b, it, def, d, s.roofMode, isSel);
      } else if (def.mount === 'floor') {
        this._addFloorItem3D(b, it, def, d, isSel);
      }
    }

    // Store labels to project onto the 2D overlay canvas
    this.labels = b.labels;

    // Upload buffers to WebGL
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufOpaque);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(b.opaque), gl.DYNAMIC_DRAW);
    this.opaqueCount = b.opaque.length / 10;

    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufTransp);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(b.transp), gl.DYNAMIC_DRAW);
    this.transpCount = b.transp.length / 10;

    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufLines);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(b.lines), gl.DYNAMIC_DRAW);
    this.lineCount = b.lines.length / 7;
  };

  Renderer3D.prototype._wallYaw = function (wall) {
    // Returns yaw around Y such that local +X runs along the wall tangent
    // and local +Z points OUTWARD (or inward symmetrically).
    switch (wall) {
      case 'north': return Math.PI;         // +Z outward = -Z
      case 'south': return 0;               // +Z outward = +Z
      case 'west':  return -Math.PI / 2;    // +Z outward = -X
      case 'east':  return Math.PI / 2;     // +Z outward = +X
      default:      return 0;
    }
  };

  Renderer3D.prototype._addOpening3D = function (b, it, def, room, d, colTrim, colGlass, doorOpenPct, isSel) {
    const fr = window.GR_Geo.getWallItemFrame(it, room);
    const w = it.width / 1000;
    const h = it.height / 1000;
    const t = d.t / 1000;
    const zMid = it.elevation + it.height / 2;
    const c3 = mmTo3(fr.cx, fr.cy, zMid, d);
    const yaw = this._wallYaw(it.wall);
    const frameCol = isSel ? '#2563eb' : colTrim;
    const fw = 0.055; // frame width

    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    function localToWorld(lx, ly, lz) {
      return [c3[0] + lx * cos + lz * sin, c3[1] + ly, c3[2] - lx * sin + lz * cos];
    }

    // Outer frame members (left, right, top, bottom)
    if (def.symbol === 'wall-vent') {
      // 150 mm through-wall AC exhaust duct sleeve & exterior cowl
      b.addBox(c3[0], c3[1], c3[2], w, h, t * 1.12, '#334155', { yaw });
      const bore = localToWorld(0, 0, 0);
      b.addBox(bore[0], bore[1], bore[2], w * 0.78, h * 0.78, t * 1.16, '#0f172a', { yaw, edges: false });
      // Exterior weather hood cowl
      const cowl = localToWorld(0, 0.01, t * 0.56);
      b.addBox(cowl[0], cowl[1], cowl[2], w + 0.04, h + 0.04, 0.06, '#475569', { yaw });
      if (this.store.state.settings.show3DLabels) {
        const ny = Math.cos(yaw), nx = Math.sin(yaw);
        b.labels.push({
          pos: localToWorld(0, h / 2 + 0.14, t * 0.65),
          normal: [nx, 0, ny],
          text: it.label || 'VENT 150',
          color: isSel ? '#1d4ed8' : '#0f766e',
        });
      }
      return;
    }

    const lf = localToWorld(-w / 2 + fw / 2, 0, 0);
    const rf = localToWorld( w / 2 - fw / 2, 0, 0);
    const tf = localToWorld(0, h / 2 - fw / 2, 0);
    const bf = localToWorld(0, -h / 2 + fw / 2, 0);
    b.addBox(lf[0], lf[1], lf[2], fw, h, t * 0.92, frameCol, { yaw });
    b.addBox(rf[0], rf[1], rf[2], fw, h, t * 0.92, frameCol, { yaw });
    b.addBox(tf[0], tf[1], tf[2], w, fw, t * 0.92, frameCol, { yaw });
    b.addBox(bf[0], bf[1], bf[2], w, def.symbol === 'window' ? fw : 0.032, t * (def.symbol === 'window' ? 1.15 : 0.92), frameCol, { yaw });

    if (def.symbol === 'window') {
      // Projecting exterior sill
      const sill = localToWorld(0, -h / 2 + 0.015, t * 0.52);
      b.addBox(sill[0], sill[1], sill[2], w + 0.06, 0.035, 0.07, frameCol, { yaw });
      // Mullions
      const innerW = w - fw * 2;
      const innerH = h - fw * 2;
      const panes = Math.max(1, it.panes || 2);
      for (let p = 1; p < panes; p++) {
        const mx = -innerW / 2 + (innerW * p) / panes;
        const mp = localToWorld(mx, 0, 0);
        b.addBox(mp[0], mp[1], mp[2], 0.045, innerH, 0.06, frameCol, { yaw });
      }
      // Translucent glass pane
      b.addBox(c3[0], c3[1], c3[2], innerW, innerH, 0.022, colGlass, { yaw, alpha: 0.32, edgeAlpha: 0.25 });
    } else if (def.symbol === 'french-door') {
      const innerW = w - fw * 2;
      const innerH = h - fw - 0.035;
      const leafW = innerW / 2 - 0.008;
      const swingSign = it.swing === 'in' ? -1 : 1; // local +Z is outward
      const maxAng = 1.48; // ~85 deg
      const ang = maxAng * doorOpenPct;
      const railZ = swingSign * (t * 0.32);

      // Left leaf hinged at x = -innerW/2
      const addLeaf = function (hingeX, dirX) {
        const leafYaw = yaw + (-dirX * swingSign * ang);
        const lcos = Math.cos(leafYaw), lsin = Math.sin(leafYaw);
        const hPos = localToWorld(hingeX, -h / 2 + 0.035 + innerH / 2, railZ);
        const lxMid = dirX * (leafW / 2);
        const cx = hPos[0] + lxMid * lcos;
        const cy = hPos[1];
        const cz = hPos[2] - lxMid * lsin;

        // Stiles & rails around glazed center
        const stileW = 0.075;
        const botRail = 0.14;
        const topRail = 0.085;
        const placeLocal = function (ox, oy, oz, sx, sy, sz, col, alpha) {
          b.addBox(cx + ox * lcos + oz * lsin, cy + oy, cz - ox * lsin + oz * lcos, sx, sy, sz, col, {
            yaw: leafYaw, alpha: alpha,
          });
        };
        placeLocal(-leafW / 2 + stileW / 2, 0, 0, stileW, innerH, 0.048, frameCol, 1);
        placeLocal( leafW / 2 - stileW / 2, 0, 0, stileW, innerH, 0.048, frameCol, 1);
        placeLocal(0,  innerH / 2 - topRail / 2, 0, leafW, topRail, 0.048, frameCol, 1);
        placeLocal(0, -innerH / 2 + botRail / 2, 0, leafW, botRail, 0.048, frameCol, 1);
        // Glass pane
        placeLocal(0, (botRail - topRail) / 2, 0, leafW - stileW * 2, innerH - topRail - botRail, 0.018, colGlass, 0.34);
        // Brass/steel handle
        placeLocal(-dirX * (leafW / 2 - 0.035), -0.05, swingSign * 0.038, 0.025, 0.13, 0.035, '#cbd5e1', 1);
      };
      addLeaf(-innerW / 2, 1);
      addLeaf( innerW / 2, -1);
    } else {
      // Single door
      const innerW = w - fw * 2;
      const innerH = h - fw - 0.035;
      const swingSign = it.swing === 'in' ? -1 : 1;
      const dirX = it.hinge === 'right' ? -1 : 1;
      const ang = 1.35 * doorOpenPct;
      const leafYaw = yaw + (-dirX * swingSign * ang);
      const lcos = Math.cos(leafYaw), lsin = Math.sin(leafYaw);
      const hPos = localToWorld(-dirX * innerW / 2, -h / 2 + 0.035 + innerH / 2, swingSign * t * 0.3);
      const lxMid = dirX * (innerW / 2);
      const cx = hPos[0] + lxMid * lcos;
      const cz = hPos[2] - lxMid * lsin;
      b.addBox(cx, hPos[1], cz, innerW, innerH, 0.046, isSel ? '#3b82f6' : '#334155', { yaw: leafYaw });
    }

    if (this.store.state.settings.show3DLabels) {
      b.labels.push({
        pos: localToWorld(0, h / 2 + 0.14, 0),
        text: it.label || def.shortLabel,
        color: isSel ? '#1d4ed8' : '#0f172a',
      });
    }
  };

  // Place the shared bike mesh in world coordinates.
  function addBikeMesh(b, center, base, yaw, it, isSel, faces) {
    const co = Math.cos(yaw), si = Math.sin(yaw);
    function transform(p) {
      const x = p[0] * it.width / 1690, y = p[1] * it.height / 980, z = p[2] * it.depth / 440;
      return [center[0] + x*co + z*si, base+y, center[2] - x*si + z*co];
    }
    for (const face of faces || window.GR_Bike.getMesh()) {
      const p = face.p.map(transform);
      const u = p[1].map((n,i) => n-p[0][i]), v = p[2].map((n,i) => n-p[0][i]);
      const n = normalize3(cross3(u,v));
      const col = hexToRgb(isSel ? '#60a5fa' : face.color);
      for (const point of p) b.opaque.push(...point, ...n, ...col, 1);
    }
  }

  Renderer3D.prototype._addWallFixture3D = function (b, it, def, room, d, isSel) {
    const fr = window.GR_Geo.getWallItemFrame(it, room);
    if (['socket-double','socket-single','socket-outdoor'].includes(def.symbol)) {
      const c = mmTo3(fr.cx,fr.cy,it.elevation+it.height/2,d);
      // Local +Z faces the room for interior sockets and outdoors for exterior ones.
      const yaw = this._wallYaw(it.wall) + (def.mount === 'wall-exterior' ? 0 : Math.PI);
      const co = Math.cos(yaw), si = Math.sin(yaw);
      const w = it.width/1000, h = it.height/1000, dep = it.depth/1000;
      function part(x,y,z,sx,sy,sz,col,edges) {
        b.addBox(c[0]+x*co+z*si,c[1]+y,c[2]-x*si+z*co,
          sx,sy,sz,col,{yaw,edges:edges !== false});
      }
      const outdoor = def.symbol === 'socket-outdoor';
      const plate = isSel ? '#93c5fd' : outdoor ? '#64748b' : '#f4f3ee';
      part(0,0,0,w,h,dep,plate,false);
      const sx = w/(def.symbol === 'socket-single' ? 0.086 : outdoor ? 0.155 : 0.146);
      const sy = h/(outdoor ? 0.115 : 0.086);
      const face = dep/2+0.0006;
      const groups = def.symbol === 'socket-single' ? [0] : [-w*0.235,w*0.235];
      const normal = [si,0,co], ink = hexToRgb('#242a30');
      function slot(x,y,width,height) {
        function p(lx,ly) {
          return [c[0]+lx*co+face*si,c[1]+ly,c[2]-lx*si+face*co];
        }
        b._pushQuad(b.opaque,p(x-width/2,y-height/2),p(x+width/2,y-height/2),
          p(x+width/2,y+height/2),p(x-width/2,y+height/2),normal,ink,1);
      }
      for (const x of groups) {
        slot(x,0.006*sy,0.0045*sx,0.009*sy);
        slot(x-0.009*sx,-0.007*sy,0.0072*sx,0.0042*sy);
        slot(x+0.009*sx,-0.007*sy,0.0072*sx,0.0042*sy);
      }
      if (this.store.state.settings.show3DLabels) {
        b.labels.push({pos:[c[0]+si*0.06,c[1]+h/2+0.08,c[2]+co*0.06],
          normal:[si,0,co],text:(it.label || def.shortLabel)+' · '+it.elevation,
          color:isSel ? '#1d4ed8' : def.color});
      }
      return;
    }
    if (def.symbol === 'wall-shelf') {
      const c = mmTo3(fr.cx,fr.cy,0,d);
      const yaw = this._wallYaw(it.wall);
      const w = it.width/1000, dep = it.depth/1000, h = it.height/1000;
      const base = it.elevation/1000, board = Math.min(0.028,h*0.3);
      b.addBox(c[0],base+h-board/2,c[2],w,board,dep,isSel ? '#60a5fa' : '#c49a67',{yaw});
      // L brackets sit against the wall and under the shelf.
      for (const side of [-1,1]) {
        const along = side*w*0.35;
        const bx = c[0]+along*Math.cos(yaw), bz = c[2]-along*Math.sin(yaw);
        const backX = bx-fr.nx*(dep/2-0.015), backZ = bz-fr.ny*(dep/2-0.015);
        b.addBox(backX,base+(h-board)/2,backZ,0.025,h-board,0.025,'#475569',{yaw});
        const armX = bx-fr.nx*dep*0.07, armZ = bz-fr.ny*dep*0.07;
        b.addBox(armX,base+h-board-0.012,armZ,0.025,0.024,dep*0.82,'#475569',{yaw});
      }
      if (this.store.state.settings.show3DLabels) {
        b.labels.push({pos:[c[0],base+h+0.1,c[2]],text:it.label || def.shortLabel,
          color:isSel ? '#1d4ed8' : def.color});
      }
      return;
    }
    if (def.symbol === 'road-bike') {
      const center = mmTo3(fr.cx, fr.cy, 0, d);
      const yaw = (it.wall === 'east' || it.wall === 'west') ? Math.PI/2 : 0;
      const count = def.mesh === 'road-bike-stack' ? 2 : 1;
      const bikeHeight = count === 2 ? it.height * 980 / 2060 : it.height;
      for (let level = 0; level < count; level++) {
        const base = it.elevation + level * (it.height - bikeHeight);
        addBikeMesh(b, center, base/1000, yaw,
          { width:it.width, height:bikeHeight, depth:it.depth }, isSel);
        // Each bicycle has its own pair of rack arms.
        for (const side of [-1,1]) {
          const x = center[0] + side*it.width/1000*0.19*Math.cos(yaw) - fr.nx*it.depth/2000;
          const z = center[2] - side*it.width/1000*0.19*Math.sin(yaw) - fr.ny*it.depth/2000;
          b.addBox(x, (base+bikeHeight*0.58)/1000, z,
            0.06, 0.05, 0.12, '#475569', { yaw: yaw });
        }
      }
      return;
    }
    const zMid = it.elevation + it.height / 2;
    const c3 = mmTo3(fr.cx, fr.cy, zMid, d);
    const yaw = this._wallYaw(it.wall);
    const sx = Math.max(it.width / 1000, 0.09);
    const sy = Math.max(it.height / 1000, 0.09);
    const sz = Math.max(it.depth / 1000, 0.032);
    const col = isSel ? '#2563eb' : (
      def.symbol === 'heater' ? '#f8fafc' :
      def.symbol === 'consumer-unit' ? '#e2e8f0' :
      def.symbol === 'socket-outdoor' ? '#334155' :
      def.symbol === 'wall-light' ? '#1e293b' :
      def.symbol.startsWith('switch') ? '#ede9fe' : '#ffffff'
    );

    b.addBox(c3[0], c3[1], c3[2], sx, sy, sz, col, { yaw, edgeColor: hexToRgb(def.color), edgeAlpha: 0.9 });

    // Colored indicator trim strip so sockets/switches pop clearly from across the room in 3D!
    const trimSign = def.mount === 'wall-exterior' ? 1 : -1;
    const nx = Math.sin(yaw) * trimSign;
    const nz = Math.cos(yaw) * trimSign;
    const push = sz / 2 + 0.005;
    b.addBox(c3[0] + nx * push, c3[1], c3[2] + nz * push, sx * 0.62, sy * 0.28, 0.008, def.color, {
      yaw, edges: false,
    });

    if (this.store.state.settings.show3DLabels) {
      b.labels.push({
        pos: [c3[0] + nx * 0.08, c3[1] + sy / 2 + 0.12, c3[2] + nz * 0.08],
        normal: [nx, 0, nz],
        text: (it.label || def.shortLabel) + ' · ' + it.elevation,
        color: isSel ? '#1d4ed8' : def.color,
      });
    }
  };

  Renderer3D.prototype._addCeilingLight3D = function (b, it, def, d, roofMode, isSel) {
    const c = mmTo3(it.x,it.y,d.ceilH-12,d);
    const r = Math.max(0.025,it.width/2000);
    const col = hexToRgb(isSel ? '#60a5fa' : '#fef3a3');
    const rim = hexToRgb('#b8963b');
    function p(rad,a,y) { return [c[0]+rad*Math.cos(a),y,c[2]+rad*Math.sin(a)]; }
    for (let i=0;i<20;i++) {
      const a = i*Math.PI/10, next = (i+1)*Math.PI/10;
      // Two faces keep the recessed light visible from above and below.
      for (const sign of [-1,1]) {
        const y = c[1]+sign*0.003, n = [0,sign,0];
        for (const v of [[c[0],y,c[2]],p(r*0.82,a,y),p(r*0.82,next,y)])
          b.opaque.push(...v,...n,...col,1);
        b._pushQuad(b.opaque,p(r*0.82,a,y),p(r,a,y),p(r,next,y),p(r*0.82,next,y),n,rim,1);
      }
    }
  };

  Renderer3D.prototype._addFloorItem3D = function (b, it, def, d, isSel) {
    if (it.folded && def.symbol === 'speediance') def = Object.assign({},def,{symbol:'speediance-folded'});
    const w = it.width / 1000;
    const h = it.height / 1000;
    const dp = it.depth / 1000;
    const yaw = -((it.rot || 0) * Math.PI / 180);
    const c3 = mmTo3(it.x, it.y, 0, d);
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    function put(lx, ly, lz, sx, sy, sz, col, opts) {
      const o = Object.assign({ yaw: yaw }, opts || {});
      b.addBox(c3[0] + lx * cos + lz * sin, ly, c3[2] - lx * sin + lz * cos, sx, sy, sz, isSel ? '#60a5fa' : col, o);
    }
    function putSpeedianceFrame() {
      const rear = -dp/2;
      const frameDepth = Math.min(0.13,dp*0.4);
      const railZ = rear+frameDepth/2+0.025;
      const railW = w*0.13;
      const railX = w/2-railW/2;
      // Open welded frame with two uprights and a top cross member.
      for (const side of [-1,1]) {
        put(side*railX,h/2,railZ,railW,h,frameDepth,'#273344');
        put(side*railX,h*0.51,railZ+frameDepth/2+0.005,
          railW*0.32,h*0.82,0.012,'#94a3b8',{edges:false});
        put(side*railX,h*0.51,railZ+frameDepth/2+0.025,
          railW*0.9,0.13,0.055,'#475569');
      }
      put(0,h-0.045,railZ,w-railW*2,0.09,frameDepth,'#273344');
      const screenW = Math.min(0.56,w*0.82), screenH = screenW*0.60;
      const screenZ = railZ+frameDepth/2+0.055;
      put(0,h*0.79,railZ,w-railW*2,0.035,frameDepth*0.55,'#273344');
      put(0,h*0.79,screenZ-0.035,0.10,0.15,0.08,'#475569');
      put(0,h*0.79,screenZ,screenW,screenH,0.035,'#0f172a');
      put(0,h*0.79,screenZ+0.021,screenW*0.93,screenH*0.88,0.008,'#38bdf8',{edges:false});
    }

    if (def.symbol === 'mat') {
      const edgeCol = def.id === 'wahoo-floormat' ? [0.01, 0.52, 0.78] : [0.22, 0.28, 0.36];
      put(0, Math.max(h / 2, 0.004), 0, w, Math.max(h, 0.008), dp, '#334155', {
        edgeColor: edgeCol, edgeAlpha: 0.9,
      });
    } else if (def.symbol === 'road-bike') {
      addBikeMesh(b, c3, 0, yaw, it, isSel);
    } else if (def.symbol === 'kickr-setup') {
      put(0, 0.004, 0, w, 0.008, dp, '#27303f', { edgeColor: [0.01, 0.52, 0.78], edgeAlpha: 0.95 });
      const xs = w / 1.981, ys = h / 0.98, zs = dp / 0.914;
      const axle = -w / 2 + 0.39 * xs;
      function along(x) { return [c3[0] + x*cos, 0, c3[2] - x*sin]; }
      const scale = { width: 1690*xs, height: 980*ys, depth: 440*zs };
      addBikeMesh(b, along(axle), 0, yaw, scale, isSel, window.GR_Bike.getTrainerMesh());
      put(axle + 1.02*xs, 0.0215*ys, 0, 0.255*xs, 0.035*ys, 0.14*zs, '#475569');
      addBikeMesh(b, along(axle + 0.51*xs), 0.035*ys, yaw, scale, isSel, window.GR_Bike.getMesh(true));
    } else if (def.symbol === 'speediance') {
      putSpeedianceFrame();
      const baseDepth = Math.min(0.37,dp*0.45);
      const deckDepth = dp-baseDepth;
      put(0,0.05,-dp/2+baseDepth/2,w,0.10,baseDepth,'#273344');
      put(0,0.032,baseDepth/2,w,0.064,deckDepth,'#334155');
      put(0,0.067,baseDepth/2,w*0.9,0.006,deckDepth*0.93,'#475569',{edges:false});
    } else if (def.symbol === 'speediance-folded') {
      putSpeedianceFrame();
      put(0,0.05,0,w,0.10,dp,'#273344');
      // Folded platform sits at the front, leaving the upper frame open.
      put(0,h*0.27,dp/2-0.035,w*0.96,h*0.49,0.07,'#334155');
    } else if (def.symbol === 'treadmill') {
      if (it.folded) {
        put(0,0.07,0,w,0.14,dp,'#334155');
        put(w*0.36,h*0.47,0,0.075,h*0.90,dp*0.80,'#475569');
        put(-w*0.12,h*0.39,0,w*0.13,h*0.70,dp*0.78,'#1e293b');
        for (const side of [-1,1]) {
          put(-w*0.12,h*0.39,side*dp*0.41,w*0.16,h*0.70,dp*0.08,'#64748b');
          put(w*0.24,h*0.76,side*dp*0.40,w*0.28,0.055,0.055,'#1e293b');
        }
        put(w*0.36,h*0.94,0,w*0.17,h*0.08,dp*0.92,'#1e293b');
        put(w*0.36,h*0.985,0,w*0.11,0.012,dp*0.47,'#38bdf8',{edges:false});
      } else {
      put(0,0.07,0,w,0.14,dp,'#334155');
      put(-w*0.08,0.145,0,w*0.76,0.025,dp*0.74,'#1e293b');
      for (const side of [-1,1]) {
        put(-w*0.08,0.15,side*dp*0.43,w*0.82,0.035,dp*0.10,'#64748b');
        put(w*0.36,h*0.47,side*dp*0.40,0.075,h*0.90,0.075,'#475569');
        put(w*0.25,h*0.76,side*dp*0.40,w*0.25,0.055,0.055,'#1e293b');
      }
      put(w*0.36,h*0.94,0,w*0.17,h*0.08,dp*0.92,'#1e293b');
      put(w*0.36,h*0.985,0,w*0.11,0.012,dp*0.47,'#38bdf8',{edges:false});
      }
    } else if (def.symbol === 'bench') {
      put(0, 0.04, -dp / 2 + 0.12, w + 0.08, 0.06, 0.06, '#1e293b');
      put(0, 0.04,  dp / 2 - 0.12, w + 0.08, 0.06, 0.06, '#1e293b');
      put(0, 0.21, 0, 0.07, 0.32, dp - 0.22, '#334155');
      put(0, h - 0.03, 0, w, 0.06, dp, '#475569');
    } else if (def.symbol === 'meaco-ac') {
      put(0, 0.03, 0, w * 0.92, 0.06, dp * 0.92, '#334155');
      put(0, 0.06 + (h - 0.06) / 2, 0, w, h - 0.06, dp, '#f1f5f9', { edgeColor: [0.01, 0.52, 0.78], edgeAlpha: 0.7 });
      put(0, h - 0.025, 0.02, w * 0.86, 0.055, dp * 0.78, '#0f172a');
      put(0, h * 0.82, dp / 2 + 0.008, w * 0.72, 0.12, 0.018, '#334155', { edges: false });
      put(0, h * 0.68, dp / 2 + 0.008, 0.09, 0.06, 0.012, '#0284c7', { edges: false });

      // Dynamic 150 mm corrugated exhaust duct extending from rear straight into the wall!
      const duct = window.GR_Geo.getRearDuctSegment(it, this.store.state.room, (def.defaults && def.defaults.ductMaxLen) || 1800);
      if (duct.len > 10) {
        const s3 = mmTo3(duct.startX, duct.startY, 400, d);
        const e3 = mmTo3(duct.endX, duct.endY, 400, d);
        const dx = e3[0] - s3[0];
        const dz = e3[2] - s3[2];
        const dLen = Math.hypot(dx, dz);
        const dYaw = -Math.atan2(dz, dx);
        const hCol = duct.withinMax ? '#cbd5e1' : '#fcd34d';
        const dEdge = duct.withinMax ? [0.01, 0.52, 0.78] : [0.85, 0.47, 0.02];
        b.addBox((s3[0] + e3[0]) / 2, 0.40, (s3[2] + e3[2]) / 2, dLen, 0.15, 0.15, hCol, {
          yaw: dYaw, edgeColor: dEdge, edgeAlpha: 0.75,
        });
        b.addBox(e3[0], 0.40, e3[2], 0.04, 0.21, 0.21, '#0f766e', { yaw: dYaw });
      }
    } else if (def.symbol === 'desk') {
      // Desk top + 4 legs
      put(0, h - 0.02, 0, w, 0.04, dp, '#c29b6a');
      const lx = w / 2 - 0.06;
      const lz = dp / 2 - 0.06;
      const legH = h - 0.04;
      put(-lx, legH / 2, -lz, 0.055, legH, 0.055, '#334155');
      put( lx, legH / 2, -lz, 0.055, legH, 0.055, '#334155');
      put(-lx, legH / 2,  lz, 0.055, legH, 0.055, '#334155');
      put( lx, legH / 2,  lz, 0.055, legH, 0.055, '#334155');
    } else if (def.symbol === 'sofa') {
      // Base, back cushion, two arms
      put(0, 0.21, 0.05, w - 0.28, 0.42, dp - 0.14, '#5b7c8d');
      put(0, h / 2, -dp / 2 + 0.12, w, h, 0.24, '#4c6a7a');
      put(-w / 2 + 0.09, 0.34, 0, 0.18, 0.68, dp, '#4c6a7a');
      put( w / 2 - 0.09, 0.34, 0, 0.18, 0.68, dp, '#4c6a7a');
    } else {
      put(0, h / 2, 0, w, h, dp, def.color);
    }

    if (this.store.state.settings.show3DLabels && !def.isMat) {
      const labelY = def.symbol === 'speediance' || def.symbol === 'speediance-folded' ? (h + 0.14) : (h + 0.16);
      b.labels.push({
        pos: [c3[0], labelY, c3[2]],
        text: it.label || def.shortLabel,
        color: isSel ? '#1d4ed8' : (def.symbol === 'meaco-ac' ? '#0369a1' : '#334155'),
      });
    }
  };

  // -------------------------------------------------------------------------
  // Render frame
  // -------------------------------------------------------------------------
  Renderer3D.prototype.requestRender = function () {
    if (this.rafPending) return;
    this.rafPending = true;
    requestAnimationFrame(() => {
      this.rafPending = false;
      if (this.active) this.render();
    });
  };
  Renderer3D.prototype.render = function () {
    if (!this.gl) {
      this._renderFallback();
      return;
    }
    const gl = this.gl;
    const eye = this._getEye();
    const state = this.store.state;
    const cut = state.settings.wallMode === 'cutaway';
    const key = cut ? [
      eye[0] > state.room.extWidth*0.00042,
      eye[0] < -state.room.extWidth*0.00042,
      eye[2] > state.room.extDepth*0.00042,
      eye[2] < -state.room.extDepth*0.00042
    ].join(',') : 'full';
    if (this.sceneDirty || key !== this.sceneViewKey) {
      this._buildScene(eye);
      this.sceneDirty = false;
      this.sceneViewKey = key;
    }

    const aspect = Math.max(0.1, this.width / Math.max(1, this.height));
    const proj = mat4Perspective(42 * Math.PI / 180, aspect, 0.1, 80);
    const view = mat4LookAt(eye, this.target, [0, 1, 0]);
    const mvp = mat4Mul(proj, view);
    this.pickVP = mvp;

    // Crisp sky-tinted background
    gl.clearColor(0.91, 0.94, 0.97, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 1. Opaque triangles
    gl.useProgram(this.triProg);
    gl.uniformMatrix4fv(this.triLoc.mvp, false, mvp);
    gl.uniform3f(this.triLoc.sun, 0.62, 0.85, 0.55);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufOpaque);
    gl.enableVertexAttribArray(this.triLoc.pos);
    gl.enableVertexAttribArray(this.triLoc.norm);
    gl.enableVertexAttribArray(this.triLoc.col);
    gl.vertexAttribPointer(this.triLoc.pos, 3, gl.FLOAT, false, 40, 0);
    gl.vertexAttribPointer(this.triLoc.norm, 3, gl.FLOAT, false, 40, 12);
    gl.vertexAttribPointer(this.triLoc.col, 4, gl.FLOAT, false, 40, 24);
    gl.depthMask(true);
    gl.drawArrays(gl.TRIANGLES, 0, this.opaqueCount);

    // 2. Lines (grid & architectural edges)
    gl.useProgram(this.lineProg);
    gl.uniformMatrix4fv(this.lineLoc.mvp, false, mvp);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufLines);
    gl.disableVertexAttribArray(this.triLoc.norm);
    gl.enableVertexAttribArray(this.lineLoc.pos);
    gl.enableVertexAttribArray(this.lineLoc.col);
    gl.vertexAttribPointer(this.lineLoc.pos, 3, gl.FLOAT, false, 28, 0);
    gl.vertexAttribPointer(this.lineLoc.col, 4, gl.FLOAT, false, 28, 12);
    gl.drawArrays(gl.LINES, 0, this.lineCount);

    // 3. Transparent triangles (glass panes, glass roof)
    gl.useProgram(this.triProg);
    gl.uniformMatrix4fv(this.triLoc.mvp, false, mvp);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufTransp);
    gl.enableVertexAttribArray(this.triLoc.pos);
    gl.enableVertexAttribArray(this.triLoc.norm);
    gl.enableVertexAttribArray(this.triLoc.col);
    gl.vertexAttribPointer(this.triLoc.pos, 3, gl.FLOAT, false, 40, 0);
    gl.vertexAttribPointer(this.triLoc.norm, 3, gl.FLOAT, false, 40, 12);
    gl.vertexAttribPointer(this.triLoc.col, 4, gl.FLOAT, false, 40, 24);
    gl.depthMask(false);
    gl.drawArrays(gl.TRIANGLES, 0, this.transpCount);
    gl.depthMask(true);

    // 4. 2D overlay labels + cardinal orientation + scale badge
    this._renderOverlay(mvp, eye);
  };

  Renderer3D.prototype._renderOverlay = function (mvp, eye) {
    const ctx = this.octx;
    const W = this.width;
    const H = this.height;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // Floating labels (cull wall-mounted labels whose mounting face points away from the camera!)
    if (this.store.state.settings.show3DLabels) {
      ctx.font = '600 11px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < this.labels.length; i++) {
        const l = this.labels[i];
        if (l.normal && eye) {
          const vx = eye[0] - l.pos[0];
          const vy = eye[1] - l.pos[1];
          const vz = eye[2] - l.pos[2];
          const vl = Math.hypot(vx, vy, vz) || 1;
          const facing = (vx * l.normal[0] + vy * l.normal[1] + vz * l.normal[2]) / vl;
          if (facing < 0.05) continue;
        }
        const pt = projectPoint(mvp, l.pos, W, H);
        if (!pt || pt.w > 18) continue;
        const tw = ctx.measureText(l.text).width;
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.strokeStyle = 'rgba(15,23,42,0.16)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(pt.x - tw / 2 - 5, pt.y - 8.5, tw + 10, 17, 4) : ctx.rect(pt.x - tw / 2 - 5, pt.y - 8.5, tw + 10, 17);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = l.color || '#0f172a';
        ctx.fillText(l.text, pt.x, pt.y + 0.5);
      }
    }

    // Subtle ground compass markers outside the front/side walls
    const d = window.GR_Geo.getRoomDims(this.store.state.room);
    const pad = 0.85;
    const card = [
      { pos: [0, 0.05,  (d.extD / 2000 + pad)], label: 'SOUTH · FRONT' },
      { pos: [-(d.extW / 2000 + pad), 0.05, 0], label: 'WEST' },
      { pos: [ (d.extW / 2000 + pad), 0.05, 0], label: 'EAST' },
    ];
    ctx.font = '700 10px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const c of card) {
      const pt = projectPoint(mvp, c.pos, W, H);
      if (!pt) continue;
      ctx.fillStyle = 'rgba(51, 65, 85, 0.72)';
      ctx.fillText(c.label, pt.x, pt.y);
    }

    // Bottom-left 3D scale note
    ctx.fillStyle = 'rgba(255,255,255,0.86)';
    ctx.strokeStyle = 'rgba(148,163,184,0.5)';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(14, H - 40, 265, 26, 6) : ctx.rect(14, H - 40, 265, 26);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#334155';
    ctx.font = '500 11px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('3D Grid: 1.0 m major · 0.5 m minor · Drag to orbit', 24, H - 27);

    ctx.restore();
  };

  Renderer3D.prototype._renderFallback = function () {
    const ctx = this.octx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(0, 0, this.width, this.height);
    ctx.fillStyle = '#334155';
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('WebGL is unavailable in this browser.', this.width / 2, this.height / 2);
    ctx.restore();
  };

  window.GR_Renderer3D = Renderer3D;
})();
