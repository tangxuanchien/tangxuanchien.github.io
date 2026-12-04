// 3D pile: each app icon is a rounded block that drops to the bottom of the window and reacts to the mouse.
// The canvas covers the whole window, so flying blocks are never cut off, and it lets clicks through.
// Wide screens with a mouse only. Anywhere else the floating icons stay.
const wide = matchMedia('(min-width:1000px) and (hover:hover) and (pointer:fine)').matches;
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const hero = document.querySelector('.hm-hero');
if (wide && !calm && hero) start().catch((e) => console.warn('hero3d off:', e));

async function start() {
  // The library is large: fetch it only after the page itself has loaded.
  if (document.readyState !== 'complete') await new Promise((ok) => addEventListener('load', ok, { once: true }));
  const THREE = await import('../vendor/three.module.min.js');
  const icons = [...document.querySelectorAll('.hm-float img')].map((i) => i.getAttribute('src'));
  const images = await Promise.all(icons.map((src) => new Promise((ok, no) => {
    const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = src;
  })));

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const canvas = renderer.domElement;
  canvas.className = 'hm-3d';
  canvas.setAttribute('aria-hidden', 'true');
  const stage = document.createElement('div');
  stage.className = 'hm-pile';
  stage.appendChild(canvas);
  document.body.appendChild(stage);
  document.body.classList.add('hm-pile-on');

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 10, 6000);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x28305a, 2.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(-0.4, 0.8, 1); scene.add(sun);
  const glow = new THREE.PointLight(0x7a9bff, 3, 700, 0); glow.position.set(0, 0, 220); scene.add(glow);

  // World units are CSS pixels, origin in the middle of the window.
  let W = 0, H = 0;
  function resize() {
    W = stage.clientWidth; H = stage.clientHeight;
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.position.set(0, 0, H / 2 / Math.tan(THREE.MathUtils.degToRad(15)));
    camera.updateProjectionMatrix();
  }
  resize();
  addEventListener('resize', resize);

  function rounded(size, radius) {
    const h = size / 2, s = new THREE.Shape();
    s.moveTo(-h + radius, -h);
    s.lineTo(h - radius, -h); s.quadraticCurveTo(h, -h, h, -h + radius);
    s.lineTo(h, h - radius); s.quadraticCurveTo(h, h, h - radius, h);
    s.lineTo(-h + radius, h); s.quadraticCurveTo(-h, h, -h, h - radius);
    s.lineTo(-h, -h + radius); s.quadraticCurveTo(-h, -h, -h + radius, -h);
    return s;
  }
  function face(im) {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d');
    g.beginPath(); g.roundRect(0, 0, 256, 256, 58); g.clip(); g.drawImage(im, 0, 0, 256, 256);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  }
  function edgeColor(im) {
    const c = document.createElement('canvas'); c.width = c.height = 1;
    const g = c.getContext('2d'); g.drawImage(im, 0, 0, 1, 1);
    const [r, gr, b] = g.getImageData(0, 0, 1, 1).data;
    return new THREE.Color(`rgb(${r},${gr},${b})`);
  }

  const SIZE = Math.max(68, Math.min(84, W / 16));
  const DEPTH = SIZE * 0.34, R = SIZE * 0.54;
  const body = new THREE.ExtrudeGeometry(rounded(SIZE - 8, SIZE * 0.22), {
    depth: DEPTH - 8, bevelEnabled: true, bevelSize: 4, bevelThickness: 4, bevelSegments: 4, curveSegments: 12,
  });
  body.translate(0, 0, -(DEPTH - 8) / 2);
  const plane = new THREE.PlaneGeometry(SIZE - 4, SIZE - 4);

  const blocks = images.map((im, i) => {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(body, new THREE.MeshStandardMaterial({ color: edgeColor(im), roughness: 0.42, metalness: 0.12 })));
    const mat = new THREE.MeshBasicMaterial({ map: face(im), transparent: true, toneMapped: false });
    const front = new THREE.Mesh(plane, mat); front.position.z = DEPTH / 2 + 0.6; group.add(front);
    const back = new THREE.Mesh(plane, mat); back.position.z = -DEPTH / 2 - 0.6; back.rotation.y = Math.PI; group.add(back);
    scene.add(group);
    return {
      group,
      x: ((i + 0.5) / images.length - 0.5) * W * 0.78 + (Math.random() - 0.5) * 60,
      y: H / 2 + SIZE + i * SIZE * 0.55,
      z: (i % 3 - 1) * 26,
      vx: (Math.random() - 0.5) * 160, vy: 0,
      a: (Math.random() - 0.5) * 2, va: (Math.random() - 0.5) * 3,
      tx: 0, ty: 0,
    };
  });

  const mouse = { x: 0, y: 0, vx: 0, vy: 0, in: false };
  addEventListener('pointermove', (e) => {
    const r = stage.getBoundingClientRect(), x = e.clientX - r.left - W / 2, y = H / 2 - (e.clientY - r.top);
    if (mouse.in) { mouse.vx = x - mouse.x; mouse.vy = y - mouse.y; }
    mouse.x = x; mouse.y = y; mouse.in = true;
  });
  document.documentElement.addEventListener('pointerleave', () => { mouse.in = false; });
  addEventListener('pointerdown', (e) => {
    if (e.target.closest('a,button')) return;
    for (const b of blocks) {
      const dx = b.x - mouse.x, dy = b.y - mouse.y, d = Math.hypot(dx, dy) || 1;
      if (d < 420) { const k = (1 - d / 420) * 1300; b.vx += dx / d * k; b.vy += dy / d * k + k * 0.6; b.va += (Math.random() - 0.5) * 12; }
    }
  });

  function step(dt) {
    const floor = -H / 2 + R + 8, wall = W / 2 - R - 8;
    for (const b of blocks) {
      b.vy -= 1500 * dt;
      if (mouse.in) {
        const dx = b.x - mouse.x, dy = b.y - mouse.y, d = Math.hypot(dx, dy) || 1, reach = R + 70;
        if (d < reach) {
          const k = (1 - d / reach);
          b.vx += (dx / d * 2600 * k + mouse.vx * 14 * k) * dt * 3;
          b.vy += (dy / d * 2600 * k + mouse.vy * 14 * k + 1500 * k) * dt * 3;
          b.va -= dx / d * 14 * k * dt;
        }
      }
      b.x += b.vx * dt; b.y += b.vy * dt;
    }
    for (let n = 0; n < 4; n++) {
      for (let i = 0; i < blocks.length; i++) for (let j = i + 1; j < blocks.length; j++) {
        const p = blocks[i], q = blocks[j], dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1, over = R * 2 - d;
        if (over <= 0) continue;
        const ux = dx / d, uy = dy / d;
        p.x -= ux * over / 2; p.y -= uy * over / 2; q.x += ux * over / 2; q.y += uy * over / 2;
        const rel = (q.vx - p.vx) * ux + (q.vy - p.vy) * uy;
        if (rel < 0) { const k = rel * 0.62; p.vx += ux * k; p.vy += uy * k; q.vx -= ux * k; q.vy -= uy * k; p.va -= rel * 0.0015; q.va += rel * 0.0015; }
      }
      for (const b of blocks) {
        if (b.y < floor) { b.y = floor; if (b.vy < 0) b.vy *= -0.28; b.vx *= 0.97; b.va += (b.vx / R * -1 - b.va) * 0.08; }
        if (b.x < -wall) { b.x = -wall; b.vx = Math.abs(b.vx) * 0.5; }
        if (b.x > wall) { b.x = wall; b.vx = -Math.abs(b.vx) * 0.5; }
      }
    }
    for (const b of blocks) {
      b.vx *= 0.995; b.va *= 0.975;
      if (b.y <= floor + 2) b.va -= Math.sin(b.a * 4) * 1.6 * dt; // settle on a flat side
      b.a += b.va * dt;
      const look = mouse.in ? 1 : 0;
      b.ty += (look * Math.max(-0.6, Math.min(0.6, (mouse.x - b.x) / 700)) - b.ty) * 0.08;
      b.tx += (look * Math.max(-0.5, Math.min(0.5, (b.y - mouse.y) / 700)) - b.tx) * 0.08;
      b.group.position.set(b.x, b.y, b.z);
      b.group.rotation.set(b.tx - 0.08, b.ty, b.a);
    }
    mouse.vx *= 0.6; mouse.vy *= 0.6;
    glow.position.set(mouse.in ? mouse.x : 0, mouse.in ? mouse.y : 0, 220);
  }

  let last = 0;
  renderer.setAnimationLoop((now) => {
    const dt = Math.min((now - last) / 1000 || 0.016, 0.033); last = now;
    step(dt); renderer.render(scene, camera);
  });
  // For checks and screenshots when the tab is in the background.
  window.__hero3d = { blocks, run(n) { for (let i = 0; i < n; i++) step(0.016); renderer.render(scene, camera); } };
}
