/* Evenly spaced ceiling-light rows in the room's internal footprint. */
(function (root) {
  'use strict';
  function positions(count,room) {
    if (count <= 0) return [];
    const w = room.extWidth-2*room.wallThickness;
    const d = room.extDepth-2*room.wallThickness;
    if (w <= 0 || d <= 0) return [];
    let best = null;
    for (let cols=1;cols<=count;cols++) {
      const rows = Math.ceil(count/cols);
      if (cols !== Math.ceil(count/rows)) continue;
      const shape = Math.abs(Math.log((cols/rows)/(w/d)));
      const unused = (cols*rows-count)/count;
      const score = shape+0.6*unused;
      if (!best || score < best.score) best = {cols,rows,score};
    }
    const {cols,rows} = best;
    const base = Math.floor(count/rows), extra = count%rows;
    // Put additional lights in the middle rows first.
    const order = Array.from({length:rows},(_,i) => i)
      .sort((a,b) => Math.abs(a-(rows-1)/2)-Math.abs(b-(rows-1)/2));
    const counts = Array(rows).fill(base);
    for (let i=0;i<extra;i++) counts[order[i]]++;
    const out = [], pitchX = w/cols, pitchY = d/rows;
    for (let row=0;row<rows;row++) {
      const n = counts[row];
      for (let col=0;col<n;col++) out.push({
        x:Math.round(room.extWidth/2+(col-(n-1)/2)*pitchX),
        y:Math.round(room.wallThickness+(row+0.5)*pitchY)
      });
    }
    return out;
  }
  const api = { positions };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GR_LightingGrid = api;
})(typeof window !== 'undefined' ? window : globalThis);
