/* Local, Y-up road bike mesh. Coordinates are metres. */
(function () {
  'use strict';
  let mesh = [];
  function tri(a, b, c, color) { mesh.push({ p: [a, b, c], color: color }); }
  function tube(a, b, radius, color, sides) {
    const v = b.map((n, i) => n - a[i]);
    const len = Math.hypot(...v);
    if (!len) return;
    const d = v.map(n => n / len);
    const ref = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const cross = (u, v) => [u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]];
    let u = cross(d, ref);
    const ul = Math.hypot(...u);
    u = u.map(n => n / ul);
    const w = cross(d, u);
    function ring(p, i) {
      const t = i * Math.PI * 2 / sides;
      return p.map((n, j) => n + radius * (u[j]*Math.cos(t) + w[j]*Math.sin(t)));
    }
    for (let i = 0; i < sides; i++) {
      const p = ring(a, i), q = ring(a, i+1), r = ring(b, i+1), s = ring(b, i);
      tri(p, q, r, color);
      tri(p, r, s, color);
      tri(a, q, p, color);
      tri(b, s, r, color);
    }
  }
  function hoop(x, y, z, radius, thickness, color, segments) {
    const sides = 6;
    function point(i, j) {
      const a = 2*Math.PI*i/segments, b = 2*Math.PI*j/sides;
      const r = radius + thickness*Math.cos(b);
      return [x+r*Math.cos(a), y+r*Math.sin(a), z+thickness*Math.sin(b)];
    }
    for (let i = 0; i < segments; i++) for (let j = 0; j < sides; j++) {
      const a = point(i,j), b = point(i+1,j), c = point(i+1,j+1), d = point(i,j+1);
      tri(a,b,c,color);
      tri(a,c,d,color);
    }
  }
  function standard(trainer) {
    mesh = [];
    const rubber = '#18202b', rim = '#94a3b8', metal = '#64748b', frame = '#e11d48', carbon = '#273344';
    const rear = -0.51, front = 0.51, y = 0.34;
    for (const x of [rear, front]) {
      if (trainer && x === rear) continue;
      hoop(x,y,0,0.325,0.015,rubber,48);
      hoop(x,y,0,0.307,0.009,rim,48);
      tube([x,y,-0.045],[x,y,0.045],0.026,metal,10);
      for (let i = 0; i < 24; i++) {
        const a = i * Math.PI / 12, side = i % 2 ? 1 : -1;
        const hub = a + side * 0.32;
        tube([x+0.025*Math.cos(hub),y+0.025*Math.sin(hub),side*0.025],
          [x+0.30*Math.cos(a),y+0.30*Math.sin(a),0],0.0022,rim,4);
      }
      hoop(x,y,0.037,0.068,0.006,metal,24);
    }
    const bb = [-0.10,0.29,0], seat = [-0.24,0.76,0], head = [0.32,0.78,0], low = [0.36,0.64,0];
    tube(bb,seat,0.022,frame,10);
    tube(seat,head,0.021,frame,10);
    tube(bb,low,0.028,frame,10);
    tube(low,head,0.025,frame,10);
    for (const side of [-1,1]) {
      tube([rear,y,side*0.035],[-0.10,0.29,side*0.025],0.012,frame,8);
      tube([rear,y,side*0.035],[-0.24,0.73,side*0.012],0.012,frame,8);
      tube([front,y,side*0.035],[0.36,0.64,side*0.018],0.016,carbon,8);
    }
    tube(seat,[-0.28,0.91,0],0.016,carbon,8);
    tube([-0.36,0.92,0],[-0.19,0.92,0],0.028,rubber,10);
    tube(head,[0.30,0.88,0],0.015,carbon,8);
    tube([0.30,0.88,0],[0.44,0.91,0],0.015,carbon,8);
    tube([0.44,0.91,-0.17],[0.44,0.91,0.17],0.016,carbon,8);
    for (const side of [-1,1]) {
      const z = side*0.204;
      const pts = [[0.44,0.91,side*0.17],[0.48,0.94,z],[0.51,0.90,z],[0.49,0.84,z],[0.43,0.83,z]];
      for (let i = 1; i < pts.length; i++) tube(pts[i-1],pts[i],0.015,rubber,8);
    }
    hoop(-0.10,0.29,0.047,0.09,0.009,metal,28);
    tube([-0.10,0.29,-0.07],[-0.10,0.29,0.07],0.023,metal,8);
    for (const side of [-1,1]) {
      const px = -0.10+side*0.12, py = 0.29+side*0.08;
      tube([-0.10,0.29,side*0.06],[px,py,side*0.08],0.012,metal,8);
      tube([px,py,side*0.08],[px,py,side*0.15],0.018,rubber,8);
    }
    tube([rear,0.39,0.05],[-0.10,0.38,0.05],0.005,metal,5);
    tube([rear,0.28,0.05],[-0.10,0.20,0.05],0.005,metal,5);
  }
  standard(false);
  const floorMesh = mesh;
  standard(true);
  const trainerMesh = mesh;
  mesh = [];
  // Direct-drive trainer, centred on the rear axle in X.
  const dark = '#273344', steel = '#64748b', silver = '#94a3b8';
  tube([0,0.375,-0.07],[0,0.375,0.07],0.028,silver,12);
  tube([0,0.29,-0.10],[0,0.29,0.10],0.155,dark,32);
  tube([0,0.29,0.10],[0,0.29,0.115],0.13,steel,32);
  tube([0,0.29,0.115],[0,0.29,0.12],0.055,'#0284c7',20);
  hoop(0,0.29,0.116,0.115,0.006,silver,32);
  for (const side of [-1,1]) {
    tube([0,0.34,side*0.055],[-0.17,0.055,side*0.31],0.029,dark,10);
    tube([-0.17,0.055,side*0.31],[0.23,0.055,side*0.22],0.022,dark,10);
    tube([0.23,0.055,side*0.22],[0.23,0.055,side*0.29],0.033,'#18202b',10);
    tube([-0.17,0.055,side*0.31],[-0.17,0.055,side*0.35],0.035,'#18202b',10);
  }
  const hardwareMesh = mesh;
  window.GR_Bike = {
    getMesh: (trainer) => trainer ? trainerMesh : floorMesh,
    getTrainerMesh: () => hardwareMesh
  };
})();
