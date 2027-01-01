/* Foldable equipment keeps its hinge end fixed while its footprint changes. */
(function (root) {
  'use strict';
  function toggle(it, def) {
    const spec = def.defaults;
    if (!spec || !spec.foldedSize) return false;
    const from = {width:it.width,depth:it.depth,height:it.height};
    let to;
    if (it.folded) {
      to = it.unfoldedSize || {width:def.width,depth:def.depth,height:def.height};
    } else {
      it.unfoldedSize = from;
      to = {
        width:Math.round(from.width*spec.foldedSize.width/def.width),
        depth:Math.round(from.depth*spec.foldedSize.depth/def.depth),
        height:Math.round(from.height*spec.foldedSize.height/def.height)
      };
    }
    // Treadmill folds towards its +X console. GM3 folds towards its -Y rear.
    const dx = spec.hingeAxis === 'x' ? (from.width-to.width)/2 : 0;
    const dy = spec.hingeAxis === 'rear-y' ? (to.depth-from.depth)/2 : 0;
    const a = (it.rot || 0)*Math.PI/180;
    it.x += dx*Math.cos(a)-dy*Math.sin(a);
    it.y += dx*Math.sin(a)+dy*Math.cos(a);
    Object.assign(it,to);
    it.folded = !it.folded;
    if (!it.folded) delete it.unfoldedSize;
    return true;
  }
  const api = { toggle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GR_Folding = api;
})(typeof window !== 'undefined' ? window : globalThis);
