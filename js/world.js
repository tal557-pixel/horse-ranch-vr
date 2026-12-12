'use strict';
/* Horse Ranch 3D — environment: stable, stalls, arena (menage), troughs, fences, scenery, colliders */
(function (HR) {
  const T = THREE;
  const V = HR.V;

  const STALL_Z = [-7.2, -3.6, 0, 3.6, 7.2];
  const STALL_W = 3.6;
  const AISLE = 2.0; // half width
  const STALL_BACK = 5.6;
  const OPEN = 0.8; // half width of the stall doorway
  const GATE_SLIDE = 1.65;

  HR.buildWorld = function (scene) {
    const colliders = [];
    const addCol = (x0, x1, z0, z1, opt) => {
      const c = { x0: Math.min(x0, x1), x1: Math.max(x0, x1), z0: Math.min(z0, z1), z1: Math.max(z0, z1), on: true, low: !!(opt && opt.low) };
      colliders.push(c);
      return c;
    };

    // ------------------------------------------------------------ materials
    const tex = {
      grass: HR.Tex.grass(11),
      dirt: HR.Tex.dirt(23),
      sand: HR.Tex.sand(37),
      wood: HR.Tex.wood(41, '#a2703f'),
      woodInt: HR.Tex.wood(43, '#977657'),
      woodDark: HR.Tex.wood(47, '#5e3d23'),
      straw: HR.Tex.straw(53),
      concrete: HR.Tex.concrete(59),
      roof: HR.Tex.roof(61),
    };
    const lam = (o) => new T.MeshStandardMaterial(Object.assign({ roughness: 0.86, metalness: 0 }, o));
    const M = {
      wood: lam({ map: tex.wood }),
      woodInt: lam({ map: tex.woodInt }),
      woodDark: lam({ map: tex.woodDark }),
      fence: lam({ map: tex.woodDark, color: 0xd8c8b0 }),
      white: lam({ color: 0xf1efe8 }),
      metal: lam({ color: 0x3b3f45 }),
      straw: lam({ map: tex.straw, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }),
      concrete: HR.Photo
        ? HR.Photo.groundMaterial({ a: 'blue_floor_tiles_01', sizeA: 2.2, noise: 6, tint: '#e2e2e2', polygonOffset: 1, roughness: 0.7 })
        : lam({ map: tex.concrete, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }),
      roof: lam({ map: tex.roof, side: T.DoubleSide }),
      roofUnder: lam({ map: tex.woodDark, color: 0x8a7a6a }),
      stone: lam({ map: tex.concrete, color: 0xb8b4ac }),
      red: lam({ color: 0xb23a2e }),
      vc: lam({ vertexColors: true }),
      vcFlat: lam({ vertexColors: true, flatShading: true }),
      window: lam({ color: 0xbcdcf4, emissive: 0x9cc8ee, emissiveIntensity: 0.9, roughness: 0.08, metalness: 0.1 }),
      skylight: lam({ color: 0xfff6e2, emissive: 0xfff2dc, emissiveIntensity: 1.25, roughness: 0.4, side: T.DoubleSide }),
    };
    // relief (normal maps from the textures) and per-surface roughness
    const relief = { wood: 2.2, woodInt: 2.2, woodDark: 2.2, fence: 2.2, straw: 3, concrete: 1.6, roof: 3, roofUnder: 2, stone: 1.6 };
    if (HR.Photo) delete relief.concrete;
    for (const k in relief) M[k].normalMap = HR.Gfx.normalFrom(M[k].map.image, relief[k]);
    M.roof.roughness = 0.72;
    M.hay = M.straw.clone();
    M.hay.polygonOffset = false;
    M.metal.roughness = 0.42;
    M.metal.metalness = 0.65;
    M.white.roughness = 0.55;
    M.red.roughness = 0.6;

    const root = new T.Group();
    root.name = 'world';
    scene.add(root);
    const S = new HR.StaticBuilder();

    // ------------------------------------------------------------ ground: flat ranch, rolling hills beyond the fence
    const photo = !!HR.Photo;
    const RX0 = -60, RX1 = 60, RZ0 = -32, RZ1 = 110;
    const terrainH = (x, z) => {
      const dx = Math.max(RX0 - 12 - x, 0, x - (RX1 + 12));
      const dz = Math.max(RZ0 - 12 - z, 0, z - (RZ1 + 12));
      if (dx <= 0 && dz <= 0) return 0;
      const d = Math.hypot(dx, dz);
      const k = HR.smooth(HR.clamp(d / 75, 0, 1));
      const hills = HR.fbm(x * 0.0075 + 3.1, z * 0.0075 + 7.7, 5, 4) * 36 + HR.fbm(x * 0.03 + 1.7, z * 0.03 + 9.2, 9, 2) * 4 - 9;
      return k * Math.max(0.4, hills) + HR.smooth(HR.clamp(d / 12, 0, 1)) * 0.25;
    };
    const SHADE_RECT = [-270, -230, 540, 540];
    const ground = (() => {
      // non-uniform grid: ~2 m cells around the ranch, ~18 m at the horizon
      const N = 180, E = 650;
      const coord = (u) => Math.sign(u) * (Math.abs(u) * 0.25 + Math.pow(Math.abs(u), 3) * 0.75) * E;
      const xs = [], zs = [];
      for (let i = 0; i <= N; i++) {
        const u = (i / N) * 2 - 1;
        xs.push(coord(u));
        zs.push(coord(u) + 40);
      }
      const pos = new Float32Array((N + 1) * (N + 1) * 3), uv = new Float32Array((N + 1) * (N + 1) * 2), idx = [];
      for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
        const k = j * (N + 1) + i;
        pos[k * 3] = xs[i];
        pos[k * 3 + 1] = terrainH(xs[i], zs[j]);
        pos[k * 3 + 2] = zs[j];
        uv[k * 2] = xs[i] / 5;
        uv[k * 2 + 1] = zs[j] / 5;
      }
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(pos, 3));
      g.setAttribute('uv', new T.BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      const m = new T.Mesh(
        g,
        photo
          ? HR.Photo.groundMaterial({ a: 'leafy_grass', b: 'forrest_ground_01', sizeA: 3.4, sizeB: 4.3, mix: 0.55, noise: 21, tint: '#f4f8ec', roughness: 0.95, far: '#557637', farMix: 0.8, shade: SHADE_RECT })
          : lam({ map: tex.grass, roughness: 0.95, normalMap: HR.Gfx.normalFrom(tex.grass.image, 3) })
      );
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      return m;
    })();
    root.add(ground);

    const flat = (mat, x0, x1, z0, z1, y, tsize) => {
      const g = new T.PlaneGeometry(x1 - x0, z1 - z0);
      g.rotateX(-Math.PI / 2);
      g.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * (x1 - x0)) / tsize, (uv.getY(i) * (z1 - z0)) / tsize);
      const m = new T.Mesh(g, mat);
      root.add(m);
      return m;
    };
    const overlay = (map, k) => lam({ map, roughness: 0.97, normalMap: HR.Gfx.normalFrom(map.image, 3.5), polygonOffset: true, polygonOffsetFactor: -1 * k, polygonOffsetUnits: -4 * k });
    // photo-scanned surfaces: packed earth around the stable, arena footing
    const yardMat = photo ? HR.Photo.groundMaterial({ a: 'dirt_floor', b: 'road_damaged_2', sizeA: 3.2, sizeB: 4.5, mix: 0.3, noise: 9, tint: '#c9b8a4', polygonOffset: 1, roughness: 0.96 }) : overlay(tex.dirt, 1);
    const arenaMat = photo ? HR.Photo.groundMaterial({ a: 'sand_02', b: 'dirt_floor', sizeA: 2.4, sizeB: 3.1, mix: 0.25, noise: 13, tint: '#fff1dc', polygonOffset: 1, roughness: 0.98, normalScale: 0.9 }) : overlay(tex.sand, 1);
    flat(yardMat, -9, 9, 9.8, 25, 0.012, 4);
    flat(yardMat, -8, 8, -13, -9.8, 0.012, 4);
    flat(arenaMat, -22, 22, 24, 84, 0.022, 5);

    // ------------------------------------------------------------ stable
    S.box('concrete', 0, -0.02, 0, AISLE * 2, 0.1, 20, { tex: 2 });
    for (const side of [1, -1]) {
      S.box('straw', side * ((AISLE + STALL_BACK) / 2), -0.01, 0, STALL_BACK - AISLE, 0.1, 18, { tex: 1.5 });
    }
    const WALL_H = 3.2;
    // long outer walls
    for (const side of [1, -1]) {
      S.box('wood', side * 5.75, WALL_H / 2, 0, 0.15, WALL_H, 20.3, { tex: 2.5 });
      S.box('woodInt', side * 5.66, 1.3, 0, 0.04, 2.6, 18, { tex: 2.5 });
      addCol(side * 5.6, side * 5.85, -10.2, 10.2);
      // windows above each stall
      for (const z of STALL_Z) {
        S.box('woodDark', side * 5.835, 2.25, z, 0.03, 0.82, 1.24, { tex: 1 });
        S.box('window', side * 5.855, 2.25, z, 0.02, 0.7, 1.1);
      }
    }
    // back wall + gable
    S.box('wood', 0, WALL_H / 2, -10.08, 11.8, WALL_H, 0.15, { tex: 2.5 });
    addCol(-5.9, 5.9, -10.3, -9.9);
    // front wall with a wide doorway
    for (const side of [1, -1]) {
      S.box('wood', side * 3.95, WALL_H / 2, 10.08, 3.7, WALL_H, 0.15, { tex: 2.5 });
      addCol(side * 2.1, side * 5.9, 9.9, 10.3);
      S.box('woodDark', side * 2.12, 1.55, 10.12, 0.22, 3.1, 0.24, { tex: 1 });
    }
    S.box('woodDark', 0, 3.05, 10.12, 4.5, 0.25, 0.24, { tex: 1 });
    S.box('wood', 0, 3.13, 10.08, 4.2, 0.14, 0.15, { tex: 2.5 });
    for (const z of [-10.08, 10.08]) {
      S.add('wood', HR.gableGeo(11.8, 1.5, 0.15, 2.5), HR.trs(V(0, WALL_H, z)));
    }
    // roof slabs
    const pitch = Math.atan2(1.5, 6.3);
    const slabW = Math.hypot(6.6, 1.5);
    for (const side of [1, -1]) {
      const q = HR.eulerQ(0, 0, -side * pitch);
      S.box('roof', side * 3.2, WALL_H + 0.78, 0, slabW, 0.12, 21.4, { tex: 2, q });
      S.box('roofUnder', side * 3.15, WALL_H + 0.69, 0, slabW - 0.3, 0.04, 20.2, { tex: 2, q });
    }
    S.box('woodDark', 0, WALL_H + 1.52, 0, 0.3, 0.16, 21.5, { tex: 1 });
    // ceiling beams
    for (let z = -9; z <= 9; z += 3.6) S.box('woodDark', 0, 3.08, z, 11.4, 0.18, 0.2, { tex: 1 });
    // skylights: translucent panels in both roof slopes, over each pair of stalls
    for (const side of [1, -1]) {
      const q = HR.eulerQ(0, 0, -side * pitch);
      for (const z of [-5.4, 0, 5.4]) S.box('skylight', side * 3.0, WALL_H + 0.62, z, 1.6, 0.03, 1.5, { q });
    }

    // lamps along the aisle: warm light without shadows (dims on lower graphics settings)
    const lampLights = [];
    const lampMat = new T.MeshStandardMaterial({ color: 0xfff1d6, emissive: 0xffd9a0, emissiveIntensity: 2.6 });
    const shadeParts = [];
    for (const z of [-5.4, 0, 5.4]) {
      shadeParts.push({ geo: new T.ConeGeometry(0.26, 0.2, 14, 1, true), matrix: HR.trs(V(0, 2.84, z)), uv: 'raw' });
      shadeParts.push({ geo: new T.CylinderGeometry(0.012, 0.012, 0.16, 5), matrix: HR.trs(V(0, 3.0, z)), uv: 'raw' });
      const bulb = new T.Mesh(new T.SphereGeometry(0.075, 12, 8), lampMat);
      bulb.position.set(0, 2.76, z);
      root.add(bulb);
      const L = new T.PointLight(0xffe0bc, 12, 13, 1.6);
      L.position.set(0, 2.6, z);
      root.add(L);
      lampLights.push(L);
    }
    const shades = new T.Mesh(HR.mergeParts(shadeParts), new T.MeshStandardMaterial({ color: 0x2c3036, roughness: 0.45, metalness: 0.6, side: T.DoubleSide }));
    root.add(shades);

    // stalls
    const stalls = [];
    const partitionZ = [-9, -5.4, -1.8, 1.8, 5.4, 9];
    for (const side of [1, -1]) {
      for (const pz of partitionZ) {
        const cx = side * ((AISLE + STALL_BACK) / 2);
        S.box('woodInt', cx, 0.65, pz, STALL_BACK - AISLE, 1.3, 0.08, { tex: 2 });
        S.box('woodDark', cx, 2.32, pz, STALL_BACK - AISLE, 0.08, 0.1, { tex: 1 });
        for (let x = AISLE + 0.2; x < STALL_BACK - 0.05; x += 0.24) S.box('metal', side * x, 1.8, pz, 0.025, 1.0, 0.025);
        addCol(side * AISLE, side * STALL_BACK, pz - 0.06, pz + 0.06);
      }
      STALL_Z.forEach((zc, i) => {
        // front wall pieces either side of the doorway
        for (const dz of [-1, 1]) {
          const segC = zc + dz * ((OPEN + STALL_W / 2) / 2);
          const segL = STALL_W / 2 - OPEN;
          S.box('woodInt', side * AISLE, 0.65, segC, 0.08, 1.3, segL, { tex: 2 });
          S.box('woodDark', side * AISLE, 2.32, segC, 0.1, 0.08, segL, { tex: 1 });
          for (let z = segC - segL / 2 + 0.12; z < segC + segL / 2; z += 0.24) S.box('metal', side * AISLE, 1.8, z, 0.025, 1.0, 0.025);
          addCol(side * (AISLE - 0.06), side * (AISLE + 0.06), segC - segL / 2, segC + segL / 2);
        }
        // feeder in the back corner
        S.box('woodDark', side * (STALL_BACK - 0.3), 0.9, zc - 1.35, 0.5, 0.35, 0.7, { tex: 1 });
        S.box('straw', side * (STALL_BACK - 0.3), 1.05, zc - 1.35, 0.42, 0.06, 0.62, { tex: 1 });
        addCol(side * (STALL_BACK - 0.55), side * STALL_BACK, zc - 1.7, zc - 1.0, { low: true });

        const index = side > 0 ? i : 5 + i;
        stalls[index] = {
          index,
          side,
          zc,
          horsePos: { x: side * 3.95, z: zc },
          horseYaw: side > 0 ? -Math.PI / 2 : Math.PI / 2,
          frontX: side * AISLE,
          gate: buildGate(side, zc),
        };
      });
    }

    function buildGate(side, zc) {
      const parts = [];
      const add = (mat, g, pos) => parts.push({ mat, g, pos });
      add('woodInt', HR.boxGeo(0.06, 1.25, OPEN * 2, 2), V(0, 0.68, 0));
      add('woodDark', HR.boxGeo(0.08, 0.08, OPEN * 2 + 0.04, 1), V(0, 2.12, 0));
      add('woodDark', HR.boxGeo(0.08, 2.1, 0.08, 1), V(0, 1.08, OPEN));
      add('woodDark', HR.boxGeo(0.08, 2.1, 0.08, 1), V(0, 1.08, -OPEN));
      for (let z = -OPEN + 0.2; z < OPEN - 0.1; z += 0.22) add('metal', new T.BoxGeometry(0.025, 0.8, 0.025), V(0, 1.7, z));
      const grp = new T.Group();
      const byMat = {};
      for (const p of parts) {
        (byMat[p.mat] = byMat[p.mat] || []).push({ geo: p.g, matrix: HR.trs(p.pos), uv: 'raw' });
      }
      for (const k of Object.keys(byMat)) grp.add(new T.Mesh(HR.mergeParts(byMat[k]), M[k]));
      const x = side * (AISLE - 0.12);
      grp.position.set(x, 0, zc);
      root.add(grp);
      const hit = new T.Mesh(new T.BoxGeometry(0.2, 2.1, OPEN * 2), new T.MeshBasicMaterial({ visible: false }));
      hit.position.set(0, 1.05, 0);
      grp.add(hit);
      const col = addCol(side * (AISLE - 0.18), side * (AISLE - 0.02), zc - OPEN, zc + OPEN);
      return { group: grp, hit, collider: col, t: 0, target: 0, zc };
    }

    // nameplates above each doorway (atlas texture, one row per stall)
    const plateTex = HR.Tex.nameplates([]);
    const plateParts = [];
    stalls.forEach((st) => {
      const g = new T.PlaneGeometry(1.1, 0.22);
      const uv = g.attributes.uv;
      const v0 = 1 - (st.index + 1) / 10, v1 = 1 - st.index / 10;
      for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) > 0.5 ? v1 - 0.004 : v0 + 0.004);
      const q = HR.eulerQ(0, st.side > 0 ? -Math.PI / 2 : Math.PI / 2, 0);
      plateParts.push({ geo: g, matrix: HR.trs(V(st.side * (AISLE - 0.07), 2.5, st.zc), q), uv: 'raw' });
    });
    const plates = new T.Mesh(HR.mergeParts(plateParts), new T.MeshLambertMaterial({ map: plateTex, emissive: 0x2a1a0a }));
    root.add(plates);

    // stable trough (aisle end)
    const troughs = [];
    troughs.push(buildTrough(0, -9.5, 1.9, 0.62, false, { x0: -1.6, x1: 1.6, z0: -10, z1: -8.55 }));

    // hay bales by the door
    addCol(-6.4, -4.0, 12.2, 13.0, { low: true });
    addCol(4.6, 5.8, 12.4, 13.2, { low: true });

    // ------------------------------------------------------------ arena (menage)
    const AX0 = -22, AX1 = 22, AZ0 = 24, AZ1 = 84, GATE = 3;
    const fencePosts = (x0, z0, x1, z1, mat, step, h, rails, skip) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.max(1, Math.round(len / step));
      for (let i = 0; i <= n; i++) {
        const x = x0 + ((x1 - x0) * i) / n, z = z0 + ((z1 - z0) * i) / n;
        if (skip && skip(x, z)) continue;
        S.box(mat, x, h / 2, z, 0.14, h, 0.14, { tex: 1 });
      }
      const ry = Math.atan2(x1 - x0, z1 - z0);
      for (const ryH of rails) {
        S.box(mat, (x0 + x1) / 2, ryH, (z0 + z1) / 2, 0.06, 0.12, len, { ry, tex: 2 });
      }
    };
    fencePosts(AX0, AZ0, AX0, AZ1, 'white', 3, 1.35, [0.55, 1.15]);
    fencePosts(AX1, AZ0, AX1, AZ1, 'white', 3, 1.35, [0.55, 1.15]);
    fencePosts(AX0, AZ1, AX1, AZ1, 'white', 3, 1.35, [0.55, 1.15]);
    fencePosts(AX0, AZ0, -GATE, AZ0, 'white', 3, 1.35, [0.55, 1.15]);
    fencePosts(GATE, AZ0, AX1, AZ0, 'white', 3, 1.35, [0.55, 1.15]);
    S.box('white', -GATE, 1.0, AZ0, 0.22, 2.0, 0.22);
    S.box('white', GATE, 1.0, AZ0, 0.22, 2.0, 0.22);
    addCol(AX0 - 0.15, AX0 + 0.15, AZ0, AZ1);
    addCol(AX1 - 0.15, AX1 + 0.15, AZ0, AZ1);
    addCol(AX0, AX1, AZ1 - 0.15, AZ1 + 0.15);
    addCol(AX0, -GATE, AZ0 - 0.15, AZ0 + 0.15);
    addCol(GATE, AX1, AZ0 - 0.15, AZ0 + 0.15);

    troughs.push(buildTrough(21.0, 38.5, 0.8, 2.4, true, { x0: 19.1, x1: 22, z0: 36.6, z1: 40.4 }));

    // barrels (barrel-racing pattern)
    const barrelParts = [];
    for (const [bx, bz] of [[-10, 46], [10, 46], [0, 70]]) {
      barrelParts.push({ geo: new T.CylinderGeometry(0.33, 0.33, 0.9, 14), matrix: HR.trs(V(bx, 0.45, bz)), color: HR.col('#b8392c'), uv: 'raw' });
      for (const by of [0.2, 0.7]) barrelParts.push({ geo: new T.CylinderGeometry(0.336, 0.336, 0.08, 14), matrix: HR.trs(V(bx, by, bz)), color: HR.col('#f2f2f2'), uv: 'raw' });
      addCol(bx - 0.33, bx + 0.33, bz - 0.33, bz + 0.33, { low: true });
    }
    // dressage letter boards
    const letters = [['A', 0, AZ0 + 0.5], ['C', 0, AZ1 - 0.5], ['E', AX0 + 0.5, 54], ['B', AX1 - 0.5, 54], ['K', AX1 - 0.5, 30], ['F', AX0 + 0.5, 30], ['M', AX1 - 0.5, 78], ['H', AX0 + 0.5, 78]];
    const letterTex = letterAtlas(letters.map((l) => l[0]));
    const letterParts = [];
    letters.forEach(([ch, x, z], i) => {
      if (ch === 'A') return;
      const g = new T.PlaneGeometry(0.6, 0.6);
      const uv = g.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setX(k, (i + uv.getX(k)) / letters.length);
      const ry = Math.abs(x) < 1 ? (z > 50 ? Math.PI : 0) : x < 0 ? Math.PI / 2 : -Math.PI / 2;
      const nx = Math.abs(x) < 1 ? 0 : x < 0 ? 0.08 : -0.08;
      const nz = Math.abs(x) < 1 ? (z > 50 ? -0.08 : 0.08) : 0;
      letterParts.push({ geo: g, matrix: HR.trs(V(x + nx, 0.95, z + nz), HR.eulerQ(0, ry, 0)), uv: 'raw' });
    });
    root.add(new T.Mesh(HR.mergeParts(letterParts), new T.MeshLambertMaterial({ map: letterTex, side: T.DoubleSide })));
    root.add(new T.Mesh(HR.mergeParts(barrelParts), M.vc));

    // ------------------------------------------------------------ ranch boundary fence & scenery
    fencePosts(RX0, RZ0, RX0, RZ1, 'fence', 4, 1.3, [0.6, 1.1]);
    fencePosts(RX1, RZ0, RX1, RZ1, 'fence', 4, 1.3, [0.6, 1.1]);
    fencePosts(RX0, RZ0, RX1, RZ0, 'fence', 4, 1.3, [0.6, 1.1]);
    fencePosts(RX0, RZ1, RX1, RZ1, 'fence', 4, 1.3, [0.6, 1.1]);
    addCol(RX0 - 0.2, RX0 + 0.2, RZ0, RZ1);
    addCol(RX1 - 0.2, RX1 + 0.2, RZ0, RZ1);
    addCol(RX0, RX1, RZ0 - 0.2, RZ0 + 0.2);
    addCol(RX0, RX1, RZ1 - 0.2, RZ1 + 0.2);

    const leaves = new HR.Foliage(80);
    const bark = new HR.Trees.Bark(80);
    const rnd = HR.rng(77);
    const treeSpots = [], shadeSpots = [];
    const addTree = (x, z, s, collide, far) => {
      for (const c of HR.RANCH_CLEAR || []) {
        const d = Math.hypot(x - c[0], z - c[1]);
        if (d >= c[2]) continue;
        const k = c[2] / Math.max(d, 0.5);
        x = c[0] + (x - c[0]) * k;
        z = c[1] + (z - c[1]) * k;
      }
      treeSpots.push([x, z, s]);
      const y = terrainH(x, z);
      const kind = rnd();
      let r0;
      if (kind < 0.4) r0 = HR.Trees.conifer(bark, leaves, x, y, z, s, rnd, { h: 7.4, radius: 2.1, tint: HR.col(rnd() < 0.5 ? '#3f6e46' : '#4a7a4c') });
      else r0 = HR.Trees.broadleaf(bark, leaves, x, y, z, s, rnd, kind < 0.8 ? 'oak' : 'groveoak', { cardsMul: far ? 0.6 : 1 });
      shadeSpots.push(kind < 0.4 ? [x, z, 1.8 * s, 3.4 * s] : [x, z, (kind < 0.8 ? 3.5 : 4.0) * s, 4.2 * s]);
      if (collide) addCol(x - r0 - 0.1, x + r0 + 0.1, z - r0 - 0.1, z + r0 + 0.1);
    };
    for (let i = 0; i < 110; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 1 + rnd() * 0.6;
      const x = Math.cos(a) * 85 * r, z = 40 + Math.sin(a) * 105 * r;
      addTree(x, z, 0.9 + rnd() * 0.7, false);
    }
    // woods on the hills further out (fewer leaf cards: only seen from afar)
    for (let i = 0; i < 150; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 1.6 + rnd() * 0.9;
      const x = Math.cos(a) * 85 * r, z = 40 + Math.sin(a) * 105 * r;
      if (Math.hypot(x, z - 40) > 300) continue;
      addTree(x, z, 1 + rnd() * 0.6, false, true);
    }
    for (const [x, z] of [[-40, 4], [42, -12], [-46, 62], [47, 92], [-34, 22], [-30, 98], [32, 100], [-50, -20], [52, 50]]) {
      addTree(x, z, 1 + rnd() * 0.3, true);
    }
    bark.build(root);
    leaves.build(root);
    if (photo) ground.material.userData.uniforms.uShade.value = HR.Photo.treeShade(shadeSpots, SHADE_RECT, [40, 80, 30]);

    // boulders on the hillsides and a few along the fences
    {
      const rockParts = [];
      const rr = HR.rng(901);
      const rockGeo = (() => {
        const g = new T.IcosahedronGeometry(1, 2);
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
          const k = 0.78 + 0.32 * HR.fbm(x * 1.7 + 5, z * 1.7 + y * 1.3, 33, 3);
          p.setXYZ(i, x * k, y * k, z * k);
        }
        g.computeVertexNormals();
        return g;
      })();
      const spots = [];
      for (let i = 0; i < 70; i++) {
        const a = rr() * Math.PI * 2, r = 1.15 + rr() * 1.3;
        spots.push([Math.cos(a) * 85 * r, 40 + Math.sin(a) * 105 * r, 0.6 + rr() * 1.6]);
      }
      for (const [x, z, s2] of [[-62.5, 30, 0.7], [-63, 33, 0.5], [62.8, 70, 0.8], [20, -34.5, 0.6], [-25, 112.5, 0.7], [64, -10, 0.9]]) spots.push([x, z, s2]);
      for (const [x, z, sc] of spots) {
        const y = terrainH(x, z);
        const c = HR.col(rr() < 0.5 ? '#8c877e' : '#9a958a').multiplyScalar(0.85 + rr() * 0.25);
        rockParts.push({ geo: rockGeo, matrix: HR.trs(V(x, y + 0.15 * sc, z), HR.eulerQ(rr() * 3, rr() * 6, rr() * 3), V(sc * (1 + rr() * 0.5), sc * (0.55 + rr() * 0.35), sc * (0.9 + rr() * 0.5))), color: c, uv: 'raw' });
      }
      const rocks = new T.Mesh(HR.mergeParts(rockParts), photo ? HR.Photo.groundMaterial({ a: 'road_damaged_2', sizeA: 1.6, noise: 5, mode: 'detail', detail: 0.6, vertexColors: true, roughness: 0.9 }) : M.vc);
      rocks.castShadow = rocks.receiveShadow = true;
      root.add(rocks);
    }

    // distant mountain ranges (two layers: wooded ridges, then higher hazy peaks)
    if (photo) {
      const near = HR.Gfx.mountains({ rIn: 230, rOut: 420, hMin: 18, hMax: 58, center: [0, 40], base: -3, seed: 3, grass: '#4b6a3e', rock: '#8a8172', haze: '#9fb2c2', hazeNear: 0.08, hazeFar: 0.26 });
      const far = HR.Gfx.mountains({ rIn: 470, rOut: 690, hMin: 45, hMax: 125, center: [0, 40], base: -6, seed: 9, grass: '#50694a', rock: '#8c877f', snowLine: 100, haze: '#a9bccb', hazeNear: 0.28, hazeFar: 0.48 });
      root.add(near, far);
    } else {
      const hillParts = [];
      for (let i = 0; i < 26; i++) {
        const a = (i / 26) * Math.PI * 2 + rnd() * 0.2;
        const r = 230 + rnd() * 90;
        const h = 25 + rnd() * 40;
        const c = HR.col(rnd() < 0.5 ? '#6f8f62' : '#7d9a74');
        hillParts.push({ geo: new T.ConeGeometry(55 + rnd() * 50, h, 7), matrix: HR.trs(V(Math.cos(a) * r, h / 2 - 4, 40 + Math.sin(a) * r), HR.eulerQ(0, rnd() * 3, 0)), color: c, uv: 'raw' });
      }
      root.add(new T.Mesh(HR.mergeParts(hillParts), M.vcFlat));
    }

    // ------------------------------------------------------------ trailhead: arch that leads to the trail rides
    const TH = { x: -30, z: 16, r: 2.7 };
    flat(yardMat, -31.5, -9, 14.2, 17.8, 0.012, 4);
    for (const dz of [-2.8, 2.8]) {
      S.box('woodDark', TH.x, 1.9, TH.z + dz, 0.26, 3.8, 0.26, { tex: 1 });
      addCol(TH.x - 0.16, TH.x + 0.16, TH.z + dz - 0.16, TH.z + dz + 0.16);
    }
    S.box('woodDark', TH.x, 3.86, TH.z, 0.3, 0.2, 6.2, { tex: 1 });
    const signTex = trailSign();
    const signMat = new T.MeshLambertMaterial({ map: signTex, emissive: 0x2a1a0a });
    for (const sx of [1, -1]) {
      const sg = new T.Mesh(new T.PlaneGeometry(5.2, 1.0), signMat);
      sg.position.set(TH.x + sx * 0.09, 3.25, TH.z);
      sg.rotation.y = (sx * Math.PI) / 2;
      root.add(sg);
    }
    S.box('wood', TH.x, 3.25, TH.z, 0.14, 1.1, 5.4, { tex: 2 });

    // ------------------------------------------------------------ troughs
    function buildTrough(cx, cz, w, d, alongZ, zone) {
      const sx = alongZ ? w : w, sz = d;
      S.box('stone', cx, 0.36, cz, sx, 0.72, sz, { tex: 1 });
      S.box('woodDark', cx, 0.73, cz, sx + 0.06, 0.04, sz + 0.06, { tex: 1 });
      const water = new T.Mesh(new T.PlaneGeometry(sx - 0.16, sz - 0.16), HR.Gfx.waterMaterial('#2c5a70', 1.5, 0.9));
      water.rotation.x = -Math.PI / 2;
      water.position.set(cx, 0.66, cz);
      root.add(water);
      addCol(cx - sx / 2, cx + sx / 2, cz - sz / 2, cz + sz / 2, { low: true });
      return { zone, water, center: { x: cx, z: cz } };
    }

    function trailSign() {
      const c = document.createElement('canvas');
      c.width = 1024;
      c.height = 200;
      const g = c.getContext('2d');
      g.fillStyle = '#6e4a2c';
      g.fillRect(0, 0, 1024, 200);
      g.strokeStyle = '#f2d6a2';
      g.lineWidth = 10;
      g.strokeRect(12, 12, 1000, 176);
      g.fillStyle = '#fff4dc';
      g.font = 'bold 92px Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(HR.STR.he.trailhead + '  ·  ' + HR.STR.en.trailhead.toUpperCase(), 512, 106);
      const t = new T.CanvasTexture(c);
      t.colorSpace = T.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    }

    function letterAtlas(chars) {
      const c = document.createElement('canvas');
      c.width = 64 * chars.length;
      c.height = 64;
      const g = c.getContext('2d');
      chars.forEach((ch, i) => {
        g.fillStyle = '#ffffff';
        g.fillRect(i * 64, 0, 64, 64);
        g.strokeStyle = '#222';
        g.lineWidth = 4;
        g.strokeRect(i * 64 + 3, 3, 58, 58);
        g.fillStyle = '#111';
        g.font = 'bold 44px Arial, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(ch, i * 64 + 32, 35);
      });
      const t = new T.CanvasTexture(c);
      t.colorSpace = T.SRGBColorSpace;
      return t;
    }

    function scaleUV(g, k) {
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * k, uv.getY(i) * k);
    }

    const SUN_DIR = [40, 80, 30];
    const dressing = HR.dressRanch ? HR.dressRanch({ root, S, addCol, terrainH, sunDir: SUN_DIR }) : null;
    const show = HR.dressShowground ? HR.dressShowground({ root, addCol, terrainH }) : null;
    S.build(M, root);
    root.traverse((o) => {
      if (!o.isMesh) return;
      if (o.material && o.material.transparent) return;
      o.receiveShadow = true;
      if (o !== ground && !(o.material && o.material.polygonOffset)) o.castShadow = true;
    });
    // where grass grows (white) on the ranch: not in the stable, yard, arena, paths or troughs
    const GR = [-140, -100, 280, 280];
    const grassMask = HR.Gfx.maskTexture(256, (g) => {
      const px = (x) => ((x - GR[0]) / GR[2]) * 256, pz = (z) => ((z - GR[1]) / GR[3]) * 256;
      const rect = (x0, z0, x1, z1) => g.fillRect(px(x0), pz(z0), px(x1) - px(x0), pz(z1) - pz(z0));
      g.filter = 'blur(1.2px)';
      g.fillStyle = '#000';
      rect(-7.5, -13.5, 7.5, 11.5);
      rect(-9.5, 9.5, 9.5, 25.5);
      rect(-22.6, 23.4, 22.6, 84.6);
      rect(-32, 13.6, -8.5, 18.4);
      rect(18.8, 36, 22.6, 41);
      rect(-6.8, 11.8, -3.6, 13.4);
      rect(4.2, 12, 6.2, 13.6);
      for (const q of HR.RANCH_NOGRASS || []) rect(q[0], q[1], q[2], q[3]);
      g.fillStyle = '#777';
      rect(-60, -32, 60, -31);
    });
    // grass follows the hills beyond the fence
    const grassHeight = (() => {
      const GS = 256, cell = GR[2] / GS;
      const hData = new Uint16Array(GS * GS);
      for (let j = 0; j < GS; j++) for (let i = 0; i < GS; i++) hData[j * GS + i] = T.DataUtils.toHalfFloat(terrainH(GR[0] + (i + 0.5) * cell, GR[1] + (j + 0.5) * (GR[3] / GS)));
      const t = new T.DataTexture(hData, GS, GS, T.RedFormat, T.HalfFloatType);
      t.magFilter = t.minFilter = T.LinearFilter;
      t.needsUpdate = true;
      return t;
    })();
    // ------------------------------------------------------------ shrubs (photo-scanned plants) where grass grows
    let shrubs = null;
    if (photo) {
      const sr = HR.rng(321);
      const md = grassMask.image.getContext('2d').getImageData(0, 0, 256, 256).data;
      const grassAt = (x, z) => {
        const u = Math.floor(((x - GR[0]) / GR[2]) * 256), v = Math.floor(((z - GR[1]) / GR[3]) * 256);
        if (u < 0 || v < 0 || u > 255 || v > 255) return 1;
        return md[(v * 256 + u) * 4] / 255;
      };
      const list = [];
      const add = (x, z, sc) => {
        if (grassAt(x, z) < 0.7) return;
        if (Math.abs(x + 20) < 13 && Math.abs(z - 16) < 3.5) return; // trailhead path
        list.push(HR.Photo.shrubAt(x, terrainH(x, z), z, sr, sc));
      };
      // a bush = a few plants of one kind grown together
      const clump = (x, z, n, spread, sc) => {
        const kind = [HR.Photo.SHRUB_KINDS[Math.floor(sr() * HR.Photo.SHRUB_KINDS.length)]];
        const m = Math.max(2, Math.min(3, n));
        for (let k = 0; k < m; k++) {
          if (grassAt(x, z) < 0.7 || (Math.abs(x + 20) < 13 && Math.abs(z - 16) < 3.5)) return;
          const px = x + (sr() - 0.5) * 0.7, pz = z + (sr() - 0.5) * 0.7;
          const it = HR.Photo.shrubAt(px, terrainH(px, pz) - 0.03, pz, sr, sc * (k ? 0.8 : 1), kind);
          list.push(it);
        }
      };
      for (const [x, z, s2] of treeSpots) {
        const a = sr() * Math.PI * 2, r = (1.3 + sr() * 2) * s2;
        clump(x + Math.cos(a) * r, z + Math.sin(a) * r, 2 + Math.floor(sr() * 2), 1.6, 1);
      }
      for (let z = RZ0 + 2; z < RZ1; z += 3 + sr() * 6) {
        if (sr() < 0.6) clump(RX0 + (sr() < 0.5 ? -1 : 1) * (0.6 + sr() * 0.8), z, 1 + Math.floor(sr() * 3), 1.2, 1.1);
        if (sr() < 0.6) clump(RX1 + (sr() < 0.5 ? -1 : 1) * (0.6 + sr() * 0.8), z, 1 + Math.floor(sr() * 3), 1.2, 1.1);
      }
      for (let x = RX0 + 2; x < RX1; x += 3 + sr() * 6) {
        if (sr() < 0.6) clump(x, RZ0 + (sr() < 0.5 ? -1 : 1) * (0.6 + sr() * 0.8), 1 + Math.floor(sr() * 3), 1.2, 1.1);
        if (sr() < 0.6) clump(x, RZ1 + (sr() < 0.5 ? -1 : 1) * (0.6 + sr() * 0.8), 1 + Math.floor(sr() * 3), 1.2, 1.1);
      }
      for (let z = 25; z < 84; z += 3 + sr() * 5) {
        if (sr() < 0.7) clump(-23.4 - sr() * 1.2, z, 1 + Math.floor(sr() * 2), 0.8, 0.9);
        if (sr() < 0.7) clump(23.4 + sr() * 1.2, z, 1 + Math.floor(sr() * 2), 0.8, 0.9);
      }
      for (const side of [-1, 1]) for (let z = -9; z < 9; z += 2.2 + sr() * 2) if (sr() < 0.6) clump(side * (6.4 + sr() * 0.8), z, 1, 0.5, 0.8);
      for (let i = 0; i < 45; i++) clump((sr() - 0.5) * 250, 40 + (sr() - 0.5) * 320, 3, 1, 1);
      shrubs = new HR.Photo.Shrubs(root, list);
    }

    // ------------------------------------------------------------ runtime
    const gates = stalls.map((s) => s.gate);
    const EMPTY = [];
    return {
      kind: 'ranch',
      id: 'ranch',
      root,
      colliders,
      trailhead: TH,
      thirstMul: 1,
      staminaMul: 1,
      freshWater: false,
      ambient: 'birds',
      lighting: { fx: { roof: [-5.9, -10.2, 5.9, 10.2] }, fog: [0xcfe0ee, 70, 300], hemi: [0xd6e8ff, 0x6e5e3e, 1.55], sun: [0xfff0d8, 2.1, SUN_DIR], clear: 0xcfe5f6, skyGfx: { zenith: '#2a62bf', horizon: '#b8d2ea', ground: '#7d8a68', cloud: 0.45 }, fogDensity: 0.0032, exposure: 1.0, pano: HR.Photo ? { mode: 'sky', haze: '#b8c8d2', fog: '#a8bccb' } : null },
      grass: { mask: grassMask, heightTex: grassHeight, rect: GR, base: '#5a8a38', tip: '#b2cf68', height: 1, density: 1 },
      heightAt: terrainH,
      waterAt: () => -1,
      onIce: () => false,
      circlesNear: () => EMPTY,
      nearestPath: () => null,
      surfaceAt(x, z) {
        if (Math.abs(x) < 5.8 && z > -10.1 && z < 10.1) return Math.abs(x) < 2 ? 'hard' : 'grass';
        if (x > -22 && x < 22 && z > 24 && z < 84) return 'sand';
        return 'grass';
      },
      stalls,
      troughs,
      plateTex,
      bounds: { x0: RX0, x1: RX1, z0: RZ0, z1: RZ1 },
      spawn: { x: 0, z: 8.2, yaw: Math.PI },
      shrubs,
      lampLights,
      setNames(names) {
        HR.Tex.drawNameplates(plateTex, names);
      },
      openGate(stall) {
        stall.gate.target = 1;
        stall.gate.collider.on = false;
      },
      closeGate(stall) {
        stall.gate.target = 0;
        stall.gate.collider.on = true;
      },
      update(dt, time, camPos) {
        if (shrubs) shrubs.update(camPos);
        if (dressing) dressing.update(dt, time);
        if (show) show.update(camPos);
        for (const g of gates) {
          if (g.t !== g.target) {
            g.t = HR.moveTowards(g.t, g.target, dt / 0.7);
            g.group.position.z = g.zc + GATE_SLIDE * HR.smooth(g.t);
          }
        }
      },
    };
  };
})(window.HR);
