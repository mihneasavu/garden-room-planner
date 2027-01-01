/* Offline plan reports. PDF output uses the browser's print-to-PDF facility. */
(function (root) {
  'use strict';
  function report(state, lookup) {
    const r = state.room;
    const rows = state.items.map(it => {
      const def = lookup(it.catalogId);
      if (!def) return null;
      const place = def.mount.startsWith('wall')
        ? it.wall + ' · offset ' + Math.round(it.offset) + ' mm'
        : 'X ' + Math.round(it.x) + ', Y ' + Math.round(it.y) + ' mm · ' + Math.round(it.rot || 0) + '°';
      return {
        name:it.label || def.name, type:def.name,
        size:[it.width,it.depth,it.height].map(Math.round).join(' × '),
        place, elevation:Math.round(it.elevation || 0)
      };
    }).filter(Boolean);
    return {
      name:r.name || 'Garden Room',
      date:new Date().toLocaleDateString('en-GB'),
      external:Math.round(r.extWidth) + ' × ' + Math.round(r.extDepth) + ' mm',
      internal:Math.round(r.extWidth-2*r.wallThickness) + ' × ' + Math.round(r.extDepth-2*r.wallThickness) + ' mm',
      height:Math.round(r.ceilingHeight) + ' mm',
      wall:Math.round(r.wallThickness) + ' mm',
      rows
    };
  }
  function escape(s) {
    return String(s).replace(/[&<>"']/g,c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }
  function printReport(plan, data, includeSchedule, win) {
    const image = plan.toDataURL('image/png');
    const rows = data.rows.map(r => '<tr><td>' + escape(r.name) + '<br><small>' + escape(r.type) +
      '</small></td><td>' + escape(r.size) + '</td><td>' + escape(r.place) +
      '</td><td>' + r.elevation + '</td></tr>').join('');
    win.document.open();
    win.document.write('<!doctype html><html lang="en"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1"><title>Garden room plan</title>' +
      '<style>@page{size:A4 landscape;margin:12mm}*{box-sizing:border-box}body{font:14px system-ui,sans-serif;color:#172334;margin:20px}' +
      'h1{font-size:24px;margin:0 0 4px}h2{font-size:18px}p{margin:6px 0}.plan{display:block;width:100%;max-height:130mm;object-fit:contain;margin:8px auto}' +
      '.meta{display:flex;gap:16px;flex-wrap:wrap}.schedule{break-before:page}table{border-collapse:collapse;width:100%;font-size:12px}' +
      'th,td{text-align:left;padding:6px;border-bottom:1px solid #cbd5e1}tr{break-inside:avoid}small{color:#526174}' +
      'button{padding:8px 14px;margin-bottom:12px}@media print{body{margin:0}button{display:none}}</style></head><body>' +
      '<button id="printReport">Print / Save as PDF</button><h1>' + escape(data.name) + '</h1><p>Floor plan · ' + escape(data.date) + '</p>' +
      '<div class="meta"><span>External ' + escape(data.external) + '</span><span>Internal ' + escape(data.internal) +
      '</span><span>Ceiling ' + escape(data.height) + '</span><span>Wall ' + escape(data.wall) + '</span></div>' +
      '<img class="plan" alt="Complete 2D floor plan" src="' + image + '">' +
      '<p>Dimensions in mm. Diagram fitted to page. Do not measure from print.</p>' +
      (includeSchedule ? '<section class="schedule"><h2>Item schedule · ' + data.rows.length + ' items</h2>' +
      '<p>Size is width × depth × height in mm. Elevation is above finished floor. X/Y use the external north-west origin.</p>' +
      '<table><thead><tr><th>Item</th><th>Size (mm)</th><th>Location</th><th>Elevation (mm)</th></tr></thead><tbody>' +
      rows + '</tbody></table></section>' : '') + '</body></html>');
    win.document.close();
    win.document.getElementById('printReport').addEventListener('click',() => win.print());
    const img = win.document.querySelector('.plan');
    const print = () => { if (!win.closed) { win.focus(); win.print(); } };
    if (img.complete) setTimeout(print,250);
    else img.addEventListener('load',() => setTimeout(print,250),{once:true});
  }
  function imageReport(plan, data, includeSchedule) {
    const canvas = document.createElement('canvas');
    const count = includeSchedule ? Math.min(100,data.rows.length) : 0;
    canvas.width = 1800;
    canvas.height = 1440 + (includeSchedule ? 65 + count*48 + (data.rows.length > count ? 45 : 0) : 0);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle = '#172334'; ctx.font = 'bold 38px system-ui, sans-serif';
    ctx.fillText(data.name,40,52,1700);
    ctx.font = '24px system-ui, sans-serif';
    ctx.fillText('Floor plan · ' + data.date + ' · External ' + data.external + ' · Internal ' + data.internal,40,95,1700);
    ctx.fillText('Ceiling ' + data.height + ' · Wall ' + data.wall + ' · ' + data.rows.length + ' items',40,130,1700);
    ctx.drawImage(plan,0,150);
    ctx.fillStyle = '#526174'; ctx.font = '20px system-ui, sans-serif';
    ctx.fillText('Dimensions in mm · fitted diagram',40,1390);
    if (includeSchedule) {
      ctx.fillStyle = '#172334'; ctx.font = 'bold 26px system-ui, sans-serif';
      ctx.fillText('Item schedule · width × depth × height (mm)',40,1430,1700);
      ctx.font = '22px system-ui, sans-serif';
      data.rows.slice(0,count).forEach((r,i) => {
        const y = 1455+i*48;
        ctx.fillStyle = i%2 ? '#f1f5f9' : '#ffffff'; ctx.fillRect(20,y,1760,46);
        ctx.fillStyle = '#172334';
        ctx.fillText(r.name,40,y+31,390);
        ctx.fillText(r.size,450,y+31,310);
        ctx.fillText(r.place,780,y+31,680);
        ctx.fillText('Elev. ' + r.elevation,1490,y+31,270);
      });
      if (data.rows.length > count) {
        ctx.fillStyle = '#526174';
        ctx.fillText('First 100 items shown. Use PDF for the complete schedule.',40,1485+count*48,1700);
      }
    }
    return canvas;
  }
  function downloadPNG(canvas) {
    canvas.toBlob(function (blob) {
      if (!blob) return;
      const url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = 'garden-room-plan.png';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url),30000);
    },'image/png');
  }
  const api = { report, printReport, imageReport, downloadPNG };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GR_PlanExport = api;
})(typeof window !== 'undefined' ? window : globalThis);
