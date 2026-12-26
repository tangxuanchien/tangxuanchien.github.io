// 3D pile in the home page frame: every app icon is a glossy block; the mouse pushes them, a click opens the app.
// Without WebGL (or if anything fails) the flat icon list under the canvas stays.
start().catch((e) => console.warn('hero3d off:', e));

async function start() {
  const stage = document.querySelector('.lu-stage'), canvas = stage.querySelector('canvas');
  const data = JSON.parse(document.getElementById('lu-data').textContent);
  const small = matchMedia('(max-width:800px)').matches, calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  // The library is large: fetch it only after the page itself has loaded.
  if (document.readyState !== 'complete') await new Promise((ok) => addEventListener('load', ok, { once: true }));
  const THREE = await import('../vendor/three.module.min.js');
  const load = (src) => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = src; });
  const images = await Promise.all(data.map((a) => load(a.img)));

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, .1, 200);

  // studio-like reflections, made here so no extra file is needed
  const room = new THREE.Scene();
  room.background = new THREE.Color(0x0a0d1c);
  for (const [color, k, x, y, z, w, h] of [[0xffffff, 6, 0, 8, 2, 8, 3], [0x3d6bff, 5, -9, 0, 3, 3, 9], [0x9b5cff, 5, 9, -1, 2, 3, 9], [0xffffff, 2, 3, 2, 9, 4, 2]]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m);
  }
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(room, .04).texture;
  const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(-3, 5, 6); scene.add(key);
  const rim = new THREE.DirectionalLight(0x7a9bff, 2.4); rim.position.set(5, -2, 2); scene.add(rim);

  function rounded(size, radius) {
    const h = size / 2, s = new THREE.Shape();
    s.moveTo(-h + radius, -h); s.lineTo(h - radius, -h); s.quadraticCurveTo(h, -h, h, -h + radius);
    s.lineTo(h, h - radius); s.quadraticCurveTo(h, h, h - radius, h);
    s.lineTo(-h + radius, h); s.quadraticCurveTo(-h, h, -h, h - radius);
    s.lineTo(-h, -h + radius); s.quadraticCurveTo(-h, -h, -h + radius, -h);
    return s;
  }
  function block(size, depth) {
    const g = new THREE.ExtrudeGeometry(rounded(size - .16, size * .24), { depth: depth - .16, bevelEnabled: true, bevelSize: .08, bevelThickness: .08, bevelSegments: 6, curveSegments: 16 });
    g.translate(0, 0, -(depth - .16) / 2); return g;
  }
  function face(im) {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d'); g.beginPath(); g.roundRect(0, 0, 256, 256, 62); g.clip(); g.drawImage(im, 0, 0, 256, 256);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  }
  function edge(im) {
    const c = document.createElement('canvas'); c.width = c.height = 1;
    const g = c.getContext('2d'); g.drawImage(im, 0, 0, 1, 1);
    const [r, gr, b] = g.getImageData(0, 0, 1, 1).data; return new THREE.Color(`rgb(${r},${gr},${b})`);
  }
  const gloss = (color) => new THREE.MeshPhysicalMaterial({ color, roughness: .22, metalness: .1, clearcoat: 1, clearcoatRoughness: .12 });

  const bodies = [];
  function add(mesh, r, app) {
    const a = Math.random() * Math.PI * 2, d = 5 + Math.random() * 6;
    const b = { mesh, r, app, v: new THREE.Vector3(), spin: new THREE.Vector3((Math.random() - .5), (Math.random() - .5), (Math.random() - .5)), phase: Math.random() * 9 };
    mesh.position.set(Math.cos(a) * d, Math.sin(a) * d * .6, (Math.random() - .5) * 4);
    mesh.userData.body = b; scene.add(mesh); bodies.push(b);
  }
  // app blocks
  const appGeo = block(1.7, .62), plane = new THREE.PlaneGeometry(1.62, 1.62);
  data.forEach((app, i) => {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(appGeo, gloss(edge(images[i]))));
    const mat = new THREE.MeshBasicMaterial({ map: face(images[i]), transparent: true, toneMapped: false });
    const front = new THREE.Mesh(plane, mat); front.position.z = .32; group.add(front);
    const back = new THREE.Mesh(plane, mat); back.position.z = -.32; back.rotation.y = Math.PI; group.add(back);
    add(group, .98, app);
  });
  // plain blocks in the site colours fill the pile
  const colors = [0x3d6bff, 0x7b55e8, 0xeef1fa, 0x141a2c];
  for (let i = 0; i < (small ? 8 : 22); i++) {
    const s = .7 + Math.random() * .8;
    add(new THREE.Mesh(block(s, s * .8), gloss(colors[i % 4])), s * .6, null);
  }

  let tall = false;
  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; tall = w < h * 1.1;
    camera.position.set(0, 0, tall ? 22 / Math.max(.7, camera.aspect + .15) : 13.5); camera.updateProjectionMatrix();
  }
  resize(); new ResizeObserver(resize).observe(stage);

  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), mouse = new THREE.Vector3(), flat = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  let inside = false, down = null, hover = null;
  function point(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
    ray.setFromCamera(ndc, camera); ray.ray.intersectPlane(flat, mouse); inside = true;
  }
  const pick = () => { const hit = ray.intersectObjects(bodies.filter((b) => b.app).map((b) => b.mesh), true)[0]; let o = hit && hit.object; while (o && !o.userData.body) o = o.parent; return o && o.userData.body; };
  const tip = stage.querySelector('.lu-tip'), tipText = tip.innerHTML;
  canvas.addEventListener('pointermove', (e) => {
    point(e); hover = pick(); canvas.style.cursor = hover ? 'pointer' : 'default';
    if (hover) tip.textContent = hover.app.name; else tip.innerHTML = tipText;
  });
  canvas.addEventListener('pointerleave', () => { inside = false; hover = null; tip.innerHTML = tipText; });
  canvas.addEventListener('pointerdown', (e) => { point(e); down = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down) return; const moved = Math.hypot(e.clientX - down[0], e.clientY - down[1]); down = null;
    if (moved > 8) return; point(e); const b = pick();
    if (b) location.href = b.app.url;
    else for (const o of bodies) { const d = o.mesh.position.clone().sub(mouse); o.v.add(d.setLength(14 / (1 + d.length()))); }
    if (e.pointerType === 'touch') inside = false;
  });

  const diff = new THREE.Vector3(), rest = new THREE.Quaternion(), turn = new THREE.Quaternion(), eu = new THREE.Euler();
  let time = 0;
  function step(dt) {
    time += dt;
    for (const b of bodies) {
      const p = b.mesh.position;
      diff.set(-p.x * (tall ? 1.5 : .5), -p.y * (tall ? .8 : 1.6), -p.z * 2.2);
      b.v.addScaledVector(diff, dt * 1.6);
      if (inside) { diff.copy(p).sub(mouse); diff.z *= .3; const d = diff.length(), reach = 2.6; if (d < reach) b.v.addScaledVector(diff.normalize(), (reach - d) * 34 * dt); }
      b.v.multiplyScalar(Math.pow(.18, dt));
      p.addScaledVector(b.v, dt);
    }
    for (let n = 0; n < 2; n++) for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i], b = bodies[j]; diff.copy(b.mesh.position).sub(a.mesh.position);
      const d = diff.length() || .001, over = a.r + b.r - d; if (over <= 0) continue;
      diff.multiplyScalar(over / d / 2); a.mesh.position.sub(diff); b.mesh.position.add(diff);
      a.v.addScaledVector(diff, -4); b.v.addScaledVector(diff, 4);
    }
    for (const b of bodies) {
      const q = b.mesh.quaternion, push = Math.min(b.v.length() * .25, 2);
      if (b.app) { // app blocks keep facing the visitor, so the icon stays readable
        eu.set(Math.sin(time * .5 + b.phase) * .28 - b.v.y * .08, Math.cos(time * .4 + b.phase) * .38 + b.v.x * .08, Math.sin(time * .3 + b.phase) * .18);
        if (b === hover) eu.set(0, 0, 0);
        q.slerp(rest.setFromEuler(eu), Math.min(1, dt * 4));
        const s = b === hover ? 1.18 : 1; b.mesh.scale.lerp(diff.set(s, s, s), Math.min(1, dt * 8));
      } else {
        turn.setFromEuler(eu.set(b.spin.x * dt * (.3 + push), b.spin.y * dt * (.3 + push), b.spin.z * dt * (.3 + push))); q.premultiply(turn);
      }
    }
  }
  for (let i = 0; i < 260; i++) step(.016);
  const draw = () => renderer.render(scene, camera);
  let last = 0, visible = true;
  const loop = (now) => { const dt = Math.min((now - last) / 1000 || .016, .033); last = now; step(dt); draw(); };
  if (calm) draw(); else renderer.setAnimationLoop(loop);
  new IntersectionObserver(([e]) => { if (calm) return; renderer.setAnimationLoop(e.isIntersecting ? loop : null); }).observe(stage);
  stage.classList.add('on');
  // For checks and screenshots when the tab is in the background.
  window.__lu = { bodies, run(n) { for (let i = 0; i < n; i++) step(.016); draw(); } };
}
