/* ==========================================================================
   Garden Room Planner — Geometry & Coordinate Engine (geometry.js)
   --------------------------------------------------------------------------
   Coordinate system (all in mm):
     Origin (0, 0) = Top-left (North-West) EXTERIOR corner of the shed.
     +X = East (right)
     +Y = South (down / front of shed)
     +Z = Up (height above finished internal floor)

   Wall orientation & offset convention:
     north / south : offset = mm from WEST inner corner (x = t) along +X
     west  / east  : offset = mm from NORTH inner corner (y = t) along +Y
   ========================================================================== */

(function () {
  'use strict';

  const WALLS = ['north', 'south', 'west', 'east'];

  function getRoomDims(room) {
    const t = room.wallThickness;
    const extW = room.extWidth;
    const extD = room.extDepth;
    const intW = Math.max(0, extW - 2 * t);
    const intD = Math.max(0, extD - 2 * t);
    const ceilH = room.ceilingHeight;
    return {
      extW, extD, t, intW, intD, ceilH,
      intLeft: t,
      intRight: extW - t,
      intTop: t,
      intBottom: extD - t,
      extAreaM2: (extW * extD) / 1e6,
      intAreaM2: (intW * intD) / 1e6,
    };
  }

  function getWallSpan(wall, room) {
    const d = getRoomDims(room);
    return (wall === 'north' || wall === 'south') ? d.intW : d.intD;
  }

  function getWallLabel(wall) {
    switch (wall) {
      case 'north': return 'Back (N)';
      case 'south': return 'Front (S)';
      case 'west':  return 'Left (W)';
      case 'east':  return 'Right (E)';
      default:      return wall || '';
    }
  }

  function snap(val, step) {
    if (!step || step <= 0) return val;
    return Math.round(val / step) * step;
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  /**
   * Returns world-space 2D center (x, y), inward normal (nx, ny),
   * tangent along wall (tx, ty), rotation angle (radians, where local +X runs along wall
   * and local +Y points INTO the room), and 2D bounding box corners.
   */
  function getWallItemFrame(item, room) {
    const d = getRoomDims(room);
    const def = window.GR_getCatalogItem(item.catalogId);
    const mount = def ? def.mount : 'wall-interior';
    const halfDepth = (mount === 'wall-opening' ? d.t : item.depth) / 2;

    let cx, cy, tx, ty, nx, ny, angle;
    const off = item.offset;

    switch (item.wall) {
      case 'north':
        tx = 1; ty = 0; nx = 0; ny = 1;
        angle = 0;
        cx = d.intLeft + off;
        if (mount === 'wall-opening') cy = d.t / 2;
        else if (mount === 'wall-interior') cy = d.intTop + halfDepth;
        else cy = -halfDepth;
        break;
      case 'south':
        tx = 1; ty = 0; nx = 0; ny = -1;
        angle = Math.PI;
        cx = d.intLeft + off;
        if (mount === 'wall-opening') cy = d.extD - d.t / 2;
        else if (mount === 'wall-interior') cy = d.intBottom - halfDepth;
        else cy = d.extD + halfDepth;
        break;
      case 'west':
        tx = 0; ty = 1; nx = 1; ny = 0;
        angle = -Math.PI / 2;
        cy = d.intTop + off;
        if (mount === 'wall-opening') cx = d.t / 2;
        else if (mount === 'wall-interior') cx = d.intLeft + halfDepth;
        else cx = -halfDepth;
        break;
      case 'east':
      default:
        tx = 0; ty = 1; nx = -1; ny = 0;
        angle = Math.PI / 2;
        cy = d.intTop + off;
        if (mount === 'wall-opening') cx = d.extW - d.t / 2;
        else if (mount === 'wall-interior') cx = d.intRight - halfDepth;
        else cx = d.extW + halfDepth;
        break;
    }

    return { cx, cy, tx, ty, nx, ny, angle, mount };
  }

  /**
   * Returns 2D oriented rectangle info { cx, cy, w, h, rotRad, corners }
   * for ANY item (wall, floor, ceiling).
   */
  function getItem2DRect(item, room) {
    const def = window.GR_getCatalogItem(item.catalogId);
    const d = getRoomDims(room);
    if (def && def.mount.startsWith('wall')) {
      const fr = getWallItemFrame(item, room);
      const w = item.width;
      const h = (def.mount === 'wall-opening') ? d.t : item.depth;
      const isHoriz = (item.wall === 'north' || item.wall === 'south');
      const bw = isHoriz ? w : h;
      const bh = isHoriz ? h : w;
      return {
        cx: fr.cx,
        cy: fr.cy,
        w: w,
        h: h,
        rotRad: isHoriz ? 0 : Math.PI / 2,
        aabb: {
          x0: fr.cx - bw / 2,
          y0: fr.cy - bh / 2,
          x1: fr.cx + bw / 2,
          y1: fr.cy + bh / 2,
        },
        frame: fr,
      };
    }
    const rotRad = (item.rot || 0) * Math.PI / 180;
    const hw = item.width / 2;
    const hh = item.depth / 2;
    const cos = Math.cos(rotRad);
    const sin = Math.sin(rotRad);
    const corners = [
      { x: item.x + (-hw * cos - -hh * sin), y: item.y + (-hw * sin + -hh * cos) },
      { x: item.x + ( hw * cos - -hh * sin), y: item.y + ( hw * sin + -hh * cos) },
      { x: item.x + ( hw * cos -  hh * sin), y: item.y + ( hw * sin +  hh * cos) },
      { x: item.x + (-hw * cos -  hh * sin), y: item.y + (-hw * sin +  hh * cos) },
    ];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const c of corners) {
      if (c.x < x0) x0 = c.x;
      if (c.y < y0) y0 = c.y;
      if (c.x > x1) x1 = c.x;
      if (c.y > y1) y1 = c.y;
    }
    return { cx: item.x, cy: item.y, w: item.width, h: item.depth, rotRad, corners, aabb: { x0, y0, x1, y1 } };
  }

  function clampItem(item, room) {
    const def = window.GR_getCatalogItem(item.catalogId);
    if (!def) return;
    const d = getRoomDims(room);
    if (def.mount.startsWith('wall')) {
      if (!WALLS.includes(item.wall)) item.wall = 'south';
      const span = getWallSpan(item.wall, room);
      const minW = Math.min(item.width, span);
      item.width = Math.max(50, Math.min(span, Math.round(item.width)));
      const half = minW / 2;
      item.offset = clamp(item.offset, half, span - half);
      // Elevation bounds
      if (def.mount === 'wall-opening') {
        const minOpH = def.symbol === 'wall-vent' ? 100 : 200;
        item.elevation = clamp(item.elevation, 0, Math.max(0, d.ceilH - minOpH));
        item.height = clamp(item.height, minOpH, Math.max(minOpH, d.ceilH - item.elevation));
      } else {
        item.elevation = clamp(item.elevation, 0, Math.max(0, d.ceilH - item.height));
      }
    } else if (def.mount === 'ceiling') {
      const r = Math.max(item.width, item.depth) / 2;
      item.x = clamp(item.x, d.intLeft + r, d.intRight - r);
      item.y = clamp(item.y, d.intTop + r, d.intBottom - r);
      item.elevation = d.ceilH;
    } else {
      // Floor item — allow slight clamping inside inner walls
      const rect = getItem2DRect(item, room);
      const halfX = (rect.aabb.x1 - rect.aabb.x0) / 2;
      const halfY = (rect.aabb.y1 - rect.aabb.y0) / 2;
      if (halfX * 2 <= d.intW) {
        item.x = clamp(item.x, d.intLeft + halfX, d.intRight - halfX);
      } else {
        item.x = d.extW / 2;
      }
      if (halfY * 2 <= d.intD) {
        item.y = clamp(item.y, d.intTop + halfY, d.intBottom - halfY);
      } else {
        item.y = d.extD / 2;
      }
      item.elevation = 0;
    }
  }

  /**
   * Projects a 2D world point (wx, wy) onto the nearest wall.
   * Returns { wall, offset, dist }.
   */
  function projectToNearestWall(wx, wy, room) {
    const d = getRoomDims(room);
    const candidates = [
      { wall: 'north', dist: Math.abs(wy - d.t / 2),          offset: wx - d.intLeft },
      { wall: 'south', dist: Math.abs(wy - (d.extD - d.t/2)), offset: wx - d.intLeft },
      { wall: 'west',  dist: Math.abs(wx - d.t / 2),          offset: wy - d.intTop  },
      { wall: 'east',  dist: Math.abs(wx - (d.extW - d.t/2)), offset: wy - d.intTop  },
    ];
    let best = candidates[0];
    for (let i = 1; i < candidates.length; i++) {
      if (candidates[i].dist < best.dist) best = candidates[i];
    }
    return best;
  }

  /**
   * Given a wall, returns sorted wall-opening items along that wall's inner span.
   */
  function getWallOpenings(wall, items) {
    const ops = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const def = window.GR_getCatalogItem(it.catalogId);
      if (def && def.mount === 'wall-opening' && it.wall === wall) {
        ops.push({
          item: it,
          start: it.offset - it.width / 2,
          end: it.offset + it.width / 2,
          z0: it.elevation,
          z1: it.elevation + it.height,
        });
      }
    }
    ops.sort(function (a, b) { return a.start - b.start; });
    return ops;
  }

  /**
   * Computes solid wall plan segments (1D intervals along inner span)
   * where the wall is NOT fully cut by a floor-to-head door/window.
   * Optionally filters only openings that intersect a slice height zSlice (e.g. 1200mm plan cut).
   */
  function getWallPlanSegments(wall, room, items, zSlice) {
    const span = getWallSpan(wall, room);
    const ops = getWallOpenings(wall, items).filter(function (op) {
      if (typeof zSlice === 'number') {
        return op.z0 <= zSlice && op.z1 >= zSlice;
      }
      return true;
    });
    const segs = [];
    let cursor = 0;
    for (let i = 0; i < ops.length; i++) {
      const s = Math.max(cursor, ops[i].start);
      const e = Math.min(span, ops[i].end);
      if (s > cursor) segs.push({ start: cursor, end: s, type: 'solid' });
      if (e > s) segs.push({ start: s, end: e, type: 'opening', op: ops[i] });
      cursor = Math.max(cursor, e);
    }
    if (cursor < span) segs.push({ start: cursor, end: span, type: 'solid' });
    return segs;
  }

  /**
   * Splits a wall face into exact solid rectangular patches around all openings
   * (used by the 3D WebGL renderer so doors and windows have real crisp holes!).
   * Returns array of { u0, u1, z0, z1 } where u is along the wall (in inner-span coords)
   * and z is height above internal floor.
   * Also merges corner caps when requested via uMin / uMax.
   */
  function getWallSolidPatches(wall, room, items, maxH, includeCorners) {
    const d = getRoomDims(room);
    const span = getWallSpan(wall, room);
    const uMin = includeCorners ? -d.t : 0;
    const uMax = includeCorners ? span + d.t : span;
    const ops = getWallOpenings(wall, items);

    // Collect unique X/U and Z split lines
    const uSet = new Set([uMin, uMax]);
    const zSet = new Set([0, maxH]);
    for (let i = 0; i < ops.length; i++) {
      const op = ops[i];
      uSet.add(clamp(op.start, uMin, uMax));
      uSet.add(clamp(op.end, uMin, uMax));
      zSet.add(clamp(op.z0, 0, maxH));
      zSet.add(clamp(op.z1, 0, maxH));
    }
    const us = Array.from(uSet).sort(function (a, b) { return a - b; });
    const zs = Array.from(zSet).sort(function (a, b) { return a - b; });

    const patches = [];
    for (let ui = 0; ui < us.length - 1; ui++) {
      const u0 = us[ui], u1 = us[ui + 1];
      if (u1 - u0 < 0.5) continue;
      const uMid = (u0 + u1) / 2;
      for (let zi = 0; zi < zs.length - 1; zi++) {
        const z0 = zs[zi], z1 = zs[zi + 1];
        if (z1 - z0 < 0.5) continue;
        const zMid = (z0 + z1) / 2;
        let cut = false;
        for (let k = 0; k < ops.length; k++) {
          const op = ops[k];
          if (uMid > op.start && uMid < op.end && zMid > op.z0 && zMid < op.z1) {
            cut = true;
            break;
          }
        }
        if (!cut) patches.push({ u0, u1, z0, z1 });
      }
    }
    return patches;
  }

  /**
   * Hit-test a 2D world point against all items (topmost / smallest items checked first
   * so clicking a switch/socket next to a wall or door is always easy).
   */
  function hitTest2D(wx, wy, room, items, settings, hitPaddingMm) {
    const pad = hitPaddingMm || 40;
    let best = null;
    let bestScore = Infinity;

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const def = window.GR_getCatalogItem(it.catalogId);
      if (!def) continue;
      if (def.mount === 'floor' && !settings.showFurniture) continue;
      if (def.mount === 'ceiling' && !settings.showCeiling) continue;

      const rect = getItem2DRect(it, room);
      let hit = false;
      let area = rect.w * rect.h;

      if (def.mount === 'floor') {
        // Inverse-rotate into local coords
        const dx = wx - rect.cx;
        const dy = wy - rect.cy;
        const cos = Math.cos(-rect.rotRad);
        const sin = Math.sin(-rect.rotRad);
        const lx = dx * cos - dy * sin;
        const ly = dx * sin + dy * cos;
        hit = Math.abs(lx) <= rect.w / 2 + pad * 0.5 && Math.abs(ly) <= rect.h / 2 + pad * 0.5;
      } else if (def.mount === 'ceiling') {
        const dist = Math.hypot(wx - rect.cx, wy - rect.cy);
        hit = dist <= Math.max(rect.w / 2, 95) + pad * 0.6;
        area = 5000; // prioritize easy selection
      } else {
        // Wall items: give generous touch padding so small sockets are effortless to grab
        const extra = (def.mount === 'wall-opening') ? 10 : pad;
        const aabb = rect.aabb;
        hit = wx >= aabb.x0 - extra && wx <= aabb.x1 + extra &&
              wy >= aabb.y0 - extra && wy <= aabb.y1 + extra;
        // Favor smaller items (sockets/switches over walls/doors)
        if (def.mount !== 'wall-opening') area = area * 0.25;
      }

      if (hit) {
        const dist = Math.hypot(wx - rect.cx, wy - rect.cy);
        // Push flat floor mats behind bikes/trainers/equipment so selecting items ON a mat is effortless
        const matPenalty = def.isMat ? 1e7 : 0;
        const score = matPenalty + area * 0.001 + dist;
        if (score < bestScore) {
          bestScore = score;
          best = it;
        }
      }
    }
    return best;
  }

  /**
   * Returns a human-readable check of overlapping openings on the same wall.
   */
  function findOpeningConflicts(room, items) {
    const conflicts = new Set();
    for (let wi = 0; wi < WALLS.length; wi++) {
      const ops = getWallOpenings(WALLS[wi], items);
      for (let i = 0; i < ops.length; i++) {
        for (let j = i + 1; j < ops.length; j++) {
          const a = ops[i], b = ops[j];
          const overlapU = a.start < b.end && b.start < a.end;
          const overlapZ = a.z0 < b.z1 && b.z0 < a.z1;
          if (overlapU && overlapZ) {
            conflicts.add(a.item.id);
            conflicts.add(b.item.id);
          }
        }
      }
    }
    return conflicts;
  }

  /**
   * Computes where the rear exhaust duct of a Meaco portable AC exits toward
   * the room's inner wall. Assumes local -Y in 2D (rot=0) is the BACK of the AC.
   * Returns { startX, startY, endX, endY, len, wall, withinMax }.
   */
  function getRearDuctSegment(item, room, maxLen) {
    const d = getRoomDims(room);
    const rotRad = (item.rot || 0) * Math.PI / 180;
    // Local back vector is (0, -1) -> rotated by rotRad:
    const bx = Math.sin(rotRad);
    const by = -Math.cos(rotRad);
    const startX = item.x + bx * (item.depth / 2);
    const startY = item.y + by * (item.depth / 2);
    const eps = 1e-4;
    let bestT = Infinity;
    let hitWall = 'north';

    if (bx > eps) {
      const t = (d.intRight - startX) / bx;
      if (t >= 0 && t < bestT) { bestT = t; hitWall = 'east'; }
    } else if (bx < -eps) {
      const t = (d.intLeft - startX) / bx;
      if (t >= 0 && t < bestT) { bestT = t; hitWall = 'west'; }
    }
    if (by > eps) {
      const t = (d.intBottom - startY) / by;
      if (t >= 0 && t < bestT) { bestT = t; hitWall = 'south'; }
    } else if (by < -eps) {
      const t = (d.intTop - startY) / by;
      if (t >= 0 && t < bestT) { bestT = t; hitWall = 'north'; }
    }

    const lim = maxLen || 1800;
    const withinMax = bestT <= lim;
    const useT = Math.min(bestT === Infinity ? 220 : bestT, 2400);
    return {
      startX,
      startY,
      endX: startX + bx * useT,
      endY: startY + by * useT,
      wallX: startX + bx * (bestT === Infinity ? 220 : bestT),
      wallY: startY + by * (bestT === Infinity ? 220 : bestT),
      bx,
      by,
      len: Math.round(bestT === Infinity ? 0 : bestT),
      wall: hitWall,
      withinMax,
    };
  }

  function formatMM(mm, preferMeters) {
    const v = Math.round(mm);
    if (preferMeters) {
      return (v / 1000).toFixed(v % 100 === 0 ? 1 : 2) + ' m';
    }
    return v + ' mm';
  }

  window.GR_Geo = {
    WALLS,
    getRoomDims,
    getWallSpan,
    getWallLabel,
    snap,
    clamp,
    getWallItemFrame,
    getItem2DRect,
    clampItem,
    projectToNearestWall,
    getWallOpenings,
    getWallPlanSegments,
    getWallSolidPatches,
    hitTest2D,
    findOpeningConflicts,
    getRearDuctSegment,
    formatMM,
  };
})();
