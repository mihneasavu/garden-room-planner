/* Illustrative platform-frame geometry in mm. Not a structural design or cut list. */
(function (root) {
  'use strict';
  function build(room, spacing, openings) {
    const w = room.extWidth, d = room.extDepth, h = room.ceilingHeight;
    const t = room.wallThickness, stud = 38, depth = Math.min(89,t);
    const joist = 47, joistDepth = 145, deck = 18;
    const members = [];
    function box(x,y,z,sx,sy,sz,kind) {
      if (sx > 0 && sy > 0 && sz > 0) members.push({x,y,z,sx,sy,sz,kind});
    }
    const m = (t-depth)/2, x0 = m, x1 = w-m, y0 = m, y1 = d-m;
    // On alternate plate layers the perpendicular walls run through the corners.
    function wall(axis, fixed, lo, hi, z, height, kind) {
      if (axis === 'x') box((lo+hi)/2,fixed,z+height/2,hi-lo,depth,height,kind);
      else box(fixed,(lo+hi)/2,z+height/2,depth,hi-lo,height,kind);
    }
    const walls = [
      {name:'north',axis:'x',fixed:y0+depth/2,lo:x0,hi:x1,origin:t},
      {name:'south',axis:'x',fixed:y1-depth/2,lo:x0,hi:x1,origin:t},
      {name:'west',axis:'y',fixed:x0+depth/2,lo:y0+depth,hi:y1-depth,origin:t},
      {name:'east',axis:'y',fixed:x1-depth/2,lo:y0+depth,hi:y1-depth,origin:t}
    ];
    for (const a of walls) {
      const ops = (openings[a.name] || []).map(o => ({
        lo:Math.max(a.lo,a.origin+o.start), hi:Math.min(a.hi,a.origin+o.end),
        bottom:Math.max(0,o.z0), top:Math.min(h,o.z1)
      })).filter(o => o.hi > o.lo && o.top > o.bottom);
      const draw = (lo,hi,z,ht,kind) => wall(a.axis,a.fixed,lo,hi,z,ht,kind);
      // Sole plate is interrupted at door openings.
      let cursor = a.lo;
      for (const o of ops.filter(o => o.bottom < 1).sort((p,q) => p.lo-q.lo)) {
        if (o.lo > cursor) draw(cursor,o.lo,0,stud,'plate');
        cursor = Math.max(cursor,o.hi);
      }
      if (cursor < a.hi) draw(cursor,a.hi,0,stud,'plate');
      draw(a.lo,a.hi,h-2*stud,stud,'plate');
      const isLong = a.axis === 'x';
      const capLo = isLong ? x0+depth : y0;
      const capHi = isLong ? x1-depth : y1;
      draw(capLo,capHi,h-stud,stud,'plate');
      const bottom = stud, top = h-2*stud;
      const positions = [a.lo,a.hi-stud];
      // Extra backing at the ends of the through walls supports corner linings.
      if (isLong) positions.push(a.lo+stud,a.hi-2*stud);
      for (let p = a.lo+spacing-stud/2; p+stud < a.hi; p += spacing)
        positions.push(p);
      const used = [];
      for (const p of positions) {
        if (p < a.lo || p+stud > a.hi || used.some(q => Math.abs(p-q) < stud-0.01)) continue;
        if (ops.some(o => p < o.hi+2*stud && p+stud > o.lo-2*stud)) continue;
        draw(p,p+stud,bottom,top-bottom,'stud');
        used.push(p);
      }
      for (const o of ops) {
        // Paired jambs and a schematic lintel over each opening.
        for (const side of [-1,1]) {
          const edge = side < 0 ? o.lo : o.hi;
          const king = side < 0 ? edge-2*stud : edge+stud;
          const jack = side < 0 ? edge-stud : edge;
          if (king >= a.lo && king+stud <= a.hi) draw(king,king+stud,bottom,top-bottom,'stud');
          if (jack >= a.lo && jack+stud <= a.hi) draw(jack,jack+stud,bottom,o.top-bottom,'stud');
        }
        const lintelTop = Math.min(top,o.top+140);
        draw(Math.max(a.lo,o.lo-stud),Math.min(a.hi,o.hi+stud),o.top,lintelTop-o.top,'lintel');
        if (o.bottom > bottom+stud) {
          draw(o.lo,o.hi,o.bottom-stud,stud,'plate');
          const n = Math.ceil((o.hi-o.lo)/spacing);
          for (let i = 1; i < n; i++) {
            const p = o.lo+(o.hi-o.lo)*i/n-stud/2;
            draw(p,p+stud,bottom,o.bottom-stud-bottom,'stud');
          }
        }
        const n = Math.ceil((o.hi-o.lo)/spacing);
        for (let i = 1; i < n; i++) {
          const p = o.lo+(o.hi-o.lo)*i/n-stud/2;
          draw(p,p+stud,lintelTop,top-lintelTop,'stud');
        }
      }
    }
    // Floor joists run across the shorter span, bounded by rim members.
    const alongX = w <= d;
    const run = alongX ? w : d, across = alongX ? d : w;
    function floor(u,v,su,sv,kind) {
      const z = -deck-joistDepth/2;
      if (alongX) box(u,v,z,su,sv,joistDepth,kind);
      else box(v,u,z,sv,su,joistDepth,kind);
    }
    floor(joist/2,across/2,joist,across,'joist');
    floor(run-joist/2,across/2,joist,across,'joist');
    floor(run/2,joist/2,run-2*joist,joist,'joist');
    floor(run/2,across-joist/2,run-2*joist,joist,'joist');
    const centers = [joist/2];
    for (let v = spacing+joist/2; v+joist/2 < across-joist; v += spacing) centers.push(v);
    centers.push(across-joist/2);
    const count = centers.length-1;
    for (let i = 1; i < count; i++)
      floor(run/2,centers[i],run-2*joist,joist,'joist');
    for (let i = 0; i < count; i++) {
      const gap = centers[i+1]-centers[i]-joist;
      if (gap > 0) floor(run/2,(centers[i]+centers[i+1])/2,joist,gap,'blocking');
    }
    return members;
  }
  const api = { build };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GR_Framing = api;
})(typeof window !== 'undefined' ? window : globalThis);
