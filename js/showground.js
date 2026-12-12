'use strict';
/* Horse Ranch 3D — show day at the ranch: an event ground along the arena built from the event props pack
   (marquee, competition tents, crowd barriers, benches with spectators, judges' table, scoreboard, results board,
   flags, bunting and banners), a bronze statue of a cantering horse by the yard and a few horses grazing in the
   field beyond the fence. The props are vertex-coloured meshes (js/showprops.js) merged into a handful of draws. */
(function (HR) {
  const T = THREE;
  const V = HR.V;

  const bytes = (s) => {
    const bin = atob(s), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8.buffer;
  };
  const cache = new Map();
  /** Decoded prop: per class { pos (m), nor, col (linear), idx }. */
  const prop = (name) => {
    if (cache.has(name)) return cache.get(name);
    const D = HR.SHOWPROPS && HR.SHOWPROPS[name];
    if (!D) return null;
    const pal = D.pal.map(([r, g, b]) => new T.Color(r / 255, g / 255, b / 255).convertSRGBToLinear());
    const out = { size: D.size, cls: {} };
    for (const k in D.cls) {
      const C = D.cls[k];
      const p = new Int16Array(bytes(C.p)), n = new Int8Array(bytes(C.n)), c = new Uint8Array(bytes(C.c));
      const idx = C.big ? new Uint32Array(bytes(C.i)) : new Uint16Array(bytes(C.i));
      const nv = c.length;
      const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3);
      for (let i = 0; i < nv; i++) {
        pos[i * 3] = p[i * 3] / 1000;
        pos[i * 3 + 1] = p[i * 3 + 1] / 1000;
        pos[i * 3 + 2] = p[i * 3 + 2] / 1000;
        const nx = n[i * 3] / 127, ny = n[i * 3 + 1] / 127, nz = n[i * 3 + 2] / 127, l = Math.hypot(nx, ny, nz) || 1;
        nor[i * 3] = nx / l;
        nor[i * 3 + 1] = ny / l;
        nor[i * 3 + 2] = nz / l;
        const q = pal[c[i]];
        col[i * 3] = q.r;
        col[i * 3 + 1] = q.g;
        col[i * 3 + 2] = q.b;
      }
      out.cls[k] = { pos, nor, col, idx };
    }
    cache.set(name, out);
    return out;
  };

  /** Collects placed copies per finish and merges them into one mesh each. */
  class Batch {
    constructor() {
      this.lists = {};
    }
    list(k) {
      return this.lists[k] || (this.lists[k] = { pos: [], nor: [], col: [], idx: [], n: 0 });
    }
    /** A prop from the pack at (x, y, z) turned by yaw; s = uniform scale. */
    add(name, x, y, z, yaw, s) {
      const P = prop(name);
      if (!P) return;
      const c = Math.cos(yaw || 0), sn = Math.sin(yaw || 0), k = s || 1;
      for (const cl in P.cls) {
        const src = P.cls[cl], L = this.list(cl), base = L.n;
        const nv = src.pos.length / 3;
        for (let i = 0; i < nv; i++) {
          const px = src.pos[i * 3] * k, py = src.pos[i * 3 + 1] * k, pz = src.pos[i * 3 + 2] * k;
          L.pos.push(x + px * c + pz * sn, y + py, z - px * sn + pz * c);
          const nx = src.nor[i * 3], ny = src.nor[i * 3 + 1], nz = src.nor[i * 3 + 2];
          L.nor.push(nx * c + nz * sn, ny, -nx * sn + nz * c);
          L.col.push(src.col[i * 3], src.col[i * 3 + 1], src.col[i * 3 + 2]);
        }
        for (let i = 0; i < src.idx.length; i++) L.idx.push(base + src.idx[i]);
        L.n += nv;
      }
    }
    /** Any mesh (already in world space via its matrixWorld) with vertex colours, into the finish k. */
    addMesh(mesh, k) {
      const g = mesh.geometry, L = this.list(k), base = L.n;
      const P = g.attributes.position, N = g.attributes.normal, C = g.attributes.color;
      const m = mesh.matrixWorld, nm = new T.Matrix3().getNormalMatrix(m);
      const v = new T.Vector3();
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(m);
        L.pos.push(v.x, v.y, v.z);
        v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
        L.nor.push(v.x, v.y, v.z);
        if (C) L.col.push(C.getX(i), C.getY(i), C.getZ(i));
        else L.col.push(1, 1, 1);
      }
      if (g.index) for (let i = 0; i < g.index.count; i++) L.idx.push(base + g.index.getX(i));
      else for (let i = 0; i < P.count; i++) L.idx.push(base + i);
      L.n += P.count;
    }
    build(parent, mats) {
      const out = {};
      for (const k in this.lists) {
        const L = this.lists[k];
        if (!L.n || !mats[k]) continue;
        const g = new T.BufferGeometry();
        g.setAttribute('position', new T.Float32BufferAttribute(L.pos, 3));
        g.setAttribute('normal', new T.Float32BufferAttribute(L.nor, 3));
        g.setAttribute('color', new T.Float32BufferAttribute(L.col, 3));
        g.setIndex(L.n > 65535 ? new T.Uint32BufferAttribute(L.idx, 1) : new T.Uint16BufferAttribute(L.idx, 1));
        g.computeBoundingSphere();
        const mesh = new T.Mesh(g, mats[k]);
        mesh.castShadow = k !== 'glow' && k !== 'clear';
        mesh.receiveShadow = k !== 'glow';
        mesh.matrixAutoUpdate = false;
        parent.add(mesh);
        out[k] = mesh;
      }
      this.lists = {};
      return out;
    }
  }
  HR.ShowBatch = Batch;

  // ---------------------------------------------------------------- spectators
  const rng = HR.rng(9177);
  const pick = (a) => a[Math.floor(rng() * a.length)];
  const lookFor = () => ({
    body: rng() < 0.5 ? 'f' : 'm', skin: Math.floor(rng() * 6), hair: Math.floor(rng() * 6), hairColor: Math.floor(rng() * 8),
    jacket: Math.floor(rng() * 10), breeches: Math.floor(rng() * 4), helmet: Math.floor(rng() * 5), boots: Math.floor(rng() * 2), eyes: Math.floor(rng() * 4),
    hat: rng() < 0.35 ? 'cap' : 'none', capHex: pick(['#1f2c52', '#b3322b', '#ece8de', '#357443', '#2b2b2e']),
  });
  /** Sitting: thighs forward, shins down, hands on the knees. */
  const poseSitting = (F) => {
    HR.People.poseWalking(F, 0, 0, 0);
    for (const s of [F.legL, F.legR]) {
      s.hip.rotation.set(-1.45, 0, 0);
      s.kn.rotation.set(1.5, 0, 0);
    }
    F.legL.hip.rotation.z = 0.06;
    F.legR.hip.rotation.z = -0.06;
    for (const a of [F.armL, F.armR]) {
      a.sh.rotation.set(-0.55, 0, 0);
      if (a.el) a.el.rotation.set(-0.7, 0, 0);
    }
  };

  // ================================================================= the show ground
  /** ctx: { root, addCol, terrainH }. */
  HR.dressShowground = function (ctx) {
    if (!HR.SHOWPROPS) return null;
    const { root, addCol, terrainH } = ctx;
    const B = new Batch();
    const E = -Math.PI / 2; // turned to face west (towards the arena from its east side)
    const put = (name, x, z, yaw, col) => {
      B.add(name, x, terrainH(x, z), z, yaw);
      const P = prop(name);
      if (col && P) {
        const w = P.size[0] / 2, d = P.size[2] / 2, c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
        const hx = w * c + d * s, hz = w * s + d * c;
        const k = col === true ? 1 : col;
        addCol(x - hx * k, x + hx * k, z - hz * k, z + hz * k, { low: P.size[1] < 1.2 });
      }
    };
    // east side of the arena: the public area behind crowd barriers
    for (let z = 35; z <= 73; z += 2.05) put('CrowdBarrier_2m', 24.7, z, Math.PI / 2, false);
    addCol(24.45, 24.95, 34, 74, { low: true });
    const benchZ = [40.2, 42.6, 45.0, 63.0, 65.4, 67.8];
    for (const z of benchZ) put('Bench_Spectator', 26.4, z, -E, true);
    // judges' table, results board, speakers
    put('Table_Results', 26.4, 54, E, true);
    put('Chair_Folding_Wood', 27.3, 53.4, -E, false);
    put('Chair_Folding_Wood', 27.3, 54.6, -E, false);
    put('MicStand', 25.9, 53.0, E, false);
    put('PASpeaker', 26.2, 50.2, E, true);
    put('PASpeaker', 26.2, 57.8, E, true);
    put('ResultsBoard', 28.6, 59.6, E, true);
    put('RopeStanchion_Pair', 27.4, 61.0, Math.PI / 2, false);
    put('LitterBin', 27.8, 48.2, 0, true);
    put('LitterBin', 27.8, 70.5, 0, true);
    // marquee, competition tents, open tents
    put('Marquee_6x9_White', 35.2, 54, E, true);
    put('Tent_Competition_Red', 31.6, 37.6, 0, true);
    put('Tent_Competition_Navy', 31.6, 41.2, 0, true);
    put('Tent_Competition_Green', 31.6, 66.8, 0, true);
    put('Tent_Competition_Yellow', 31.6, 70.4, 0, true);
    put('Tent_3x6_Open_Red', 37.6, 38.6, 0, 0.9);
    put('Tent_3x6_Open_Blue', 37.6, 69.4, 0, 0.9);
    for (const [x, z, c] of [[44.2, 47.5, 'Parasol_Red'], [44.2, 54, 'Parasol_Cream'], [44.2, 60.5, 'Parasol_Blue']]) {
      put('Table_Picnic', x, z, 0, true);
      put(c, x, z, 0, false);
    }
    put('Table_Bistro', 41.2, 51.2, 0, true);
    put('Table_Bistro', 41.2, 56.8, 0, true);
    for (const z of [50.6, 51.8, 56.2, 57.4]) put('Chair_Stacking', 41.9, z, (z < 54 ? 1 : -1) * Math.PI * 0.5, false);
    // north end: scoreboard and the show banner facing the arena; flags and bunting along the south side
    put('Scoreboard', 6, 88.4, Math.PI, true);
    put('Banner_Show', -8, 86.6, Math.PI, true);
    ['FlagPole_Red', 'FlagPole_Navy', 'FlagPole_Yellow', 'FlagPole_Green', 'FlagPole_Blue', 'FlagPole_Orange'].forEach((f, i) => put(f, 7.5 + i * 2.4, 21.3, 0, 0.25));
    for (const x of [-18.6, -11.8, 10.4, 17.2]) put('Bunting_6m_Multi', x, 22.9, Math.PI, false);
    put('Banner_Welcome', -13.2, 21.2, 0, true);
    put('Sign_Competition', 4.2, 21.0, 0, true);

    // spectators: on the benches and along the barriers, built from the riders' figures and merged
    const people = new Batch();
    let pm = null;
    const spots = [];
    const fig = (look, x, y, z, yaw, sitting) => {
      spots.push({ x, y, z, yaw, sitting, hip: 0.5 });
      const F = HR.People.build(look, { real: false });
      if (sitting) poseSitting(F);
      else HR.People.poseWalking(F, 0, 0, rng() * 10);
      F.head.rotation.y = (rng() - 0.5) * 0.9;
      F.root.position.set(x, y + (sitting ? 0.5 : F.standY), z);
      F.root.rotation.set(0, yaw, 0);
      F.root.updateMatrixWorld(true);
      F.root.traverse((o) => {
        if (!o.isMesh) return;
        if (!pm) pm = {};
        const k = o.material.uuid;
        pm[k] = o.material;
        people.addMesh(o, k);
        o.geometry.dispose();
      });
    };
    const W = -Math.PI / 2; // figures' front is +z: facing west
    for (const z of benchZ) {
      const n = rng() < 0.3 ? 1 : 2;
      for (let i = 0; i < n; i++) fig(lookFor(), 26.32, terrainH(26.4, z), z + (n === 1 ? (rng() - 0.5) * 0.8 : i ? 0.42 : -0.42), W, true);
    }
    for (const z of [36.3, 37.4, 49.0, 59.2, 70.9, 72.2]) fig(lookFor(), 25.5 + rng() * 0.4, terrainH(25.5, z), z, W + (rng() - 0.5) * 0.5, false);
    for (const [x, z, yaw] of [[39.6, 50.2, Math.PI * 0.6], [40.2, 57.2, -Math.PI * 0.7], [44.9, 49.4, Math.PI], [43.4, 59.6, 0.3]]) fig(lookFor(), x, terrainH(x, z), z, yaw, false);

    const mats = {
      matte: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: T.DoubleSide }),
      metal: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.72 }),
      clear: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, transparent: true, opacity: 0.35, depthWrite: false, side: T.DoubleSide }),
      glow: new T.MeshBasicMaterial({ vertexColors: true, color: new T.Color(2.4, 2.1, 1.6) }),
    };
    const built = B.build(root, mats);
    const crowd = new T.Group();
    root.add(crowd);
    if (pm) people.build(crowd, pm);
    // realistic, motion-captured spectators replace the merged figures once their data is in (humans.js)
    if (HR.Humans) HR.Humans.crowd(spots, crowd, root);

    // ---------------------------------------------------------- a bronze statue by the yard, on a stone plinth
    if (HR.STATUE) {
      const D = HR.STATUE;
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(new Float32Array(bytes(D.p)), 3));
      g.setAttribute('normal', new T.BufferAttribute(new Float32Array(bytes(D.n)), 3));
      g.setIndex(new T.BufferAttribute(D.big ? new Uint32Array(bytes(D.i)) : new Uint16Array(bytes(D.i)), 1));
      const sx = 15.6, sz = 13.2, sy = terrainH(sx, sz), top = 1.02;
      const bronze = new T.MeshStandardMaterial({ color: 0x8a6436, metalness: 0.85, roughness: 0.3 });
      const st = new T.Mesh(g, bronze);
      st.scale.setScalar(1.12);
      st.position.set(sx, sy + top, sz);
      st.rotation.y = D.long === 'x' ? Math.PI / 2 : -Math.PI / 2;
      st.castShadow = st.receiveShadow = true;
      root.add(st);
      const stone = new T.MeshStandardMaterial({ color: 0x9a948a, roughness: 0.9 });
      const base = new T.Mesh(new T.BoxGeometry(1.25, 0.7, 3.0), stone);
      base.position.set(sx, sy + 0.55, sz);
      const step = new T.Mesh(new T.BoxGeometry(1.75, 0.2, 3.5), stone);
      step.position.set(sx, sy + 0.1, sz);
      const cap = new T.Mesh(new T.BoxGeometry(1.4, 0.12, 3.15), stone);
      cap.position.set(sx, sy + top - 0.06, sz);
      for (const m of [base, step, cap]) {
        m.castShadow = m.receiveShadow = true;
        root.add(m);
      }
      addCol(sx - 0.9, sx + 0.9, sz - 1.78, sz + 1.78);
    }

    // ---------------------------------------------------------- horses grazing in the field beyond the fence
    if (HR.SPOTTED) {
      const D = HR.SPOTTED;
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(new Float32Array(bytes(D.p)), 3));
      g.setAttribute('normal', new T.BufferAttribute(new Float32Array(bytes(D.n)), 3));
      g.setAttribute('uv', new T.BufferAttribute(new Float32Array(bytes(D.uv)), 2));
      g.setIndex(new T.BufferAttribute(new Uint16Array(bytes(D.i)), 1));
      const tex = (src, srgb) => {
        const t = new T.TextureLoader().load(src);
        t.flipY = false;
        if (srgb) t.colorSpace = T.SRGBColorSpace;
        t.anisotropy = 4;
        return t;
      };
      const mat = new T.MeshStandardMaterial({ map: tex(D.map, true), normalMap: tex(D.nor, false), roughness: 0.62 });
      const spots = [[71, 21, 1.1], [75.5, 26.5, -2.3], [68.5, 32, 0.35], [79, 36, 2.6]];
      const im = new T.InstancedMesh(g, mat, spots.length);
      const m4 = new T.Matrix4();
      spots.forEach(([x, z, yaw], i) => {
        m4.compose(V(x, terrainH(x, z), z), HR.eulerQ(0, yaw, 0), V(1, 1, 1));
        im.setMatrixAt(i, m4);
      });
      im.castShadow = im.receiveShadow = true;
      root.add(im);
    }
    // the crowd only near the arena (and not on the lowest graphics level)
    const C0 = new T.Vector3(30, 1, 54);
    return {
      meshes: built,
      update(camPos) {
        const near = camPos.distanceToSquared(C0) < 75 * 75;
        const real = !!HR.Humans && HR.Humans.crowdVisible(near);
        crowd.visible = !real && HR.Gfx.level !== 'low' && near;
      },
    };
  };
})(window.HR);
