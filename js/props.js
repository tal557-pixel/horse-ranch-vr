'use strict';
/* Horse Ranch 3D — 3D set dressing for the ranch: the things a working yard is full of (buckets, feed sacks,
   tools, a wheelbarrow, saddles on racks, lanterns, barn doors, a bench, a hitching rail, bleachers and floodlights
   at the arena) and the countryside around it (a farmhouse with a silo, a turning wind pump, round hay bales),
   plus the light inside the stable: glowing cones under the lamps and shafts of sunlight from the skylights. */
(function (HR) {
  const T = THREE;
  const V = HR.V;
  const C = (hex, m) => {
    const c = HR.col(hex);
    return m ? c.multiplyScalar(m) : c;
  };

  // where the countryside buildings stand: trees keep clear of them, grass does not grow through them
  const HOUSE = { x: -80, z: 28, W: 9, D: 7 }, SILO = { x: -85, z: 42 }, PUMP = { x: -74, z: 66 };
  HR.RANCH_CLEAR = [[HOUSE.x, HOUSE.z, 11], [SILO.x, SILO.z, 7.5], [PUMP.x, PUMP.z, 6.5]];
  HR.RANCH_NOGRASS = [
    [HOUSE.x - HOUSE.D / 2 - 0.4, HOUSE.z - HOUSE.W / 2 - 0.4, HOUSE.x + HOUSE.D / 2 + 2.3, HOUSE.z + HOUSE.W / 2 + 0.4],
    [SILO.x - 2.2, SILO.z - 2.2, SILO.x + 2.2, SILO.z + 2.2],
    [-26.7, 48.1, -23.9, 59.9], // bleachers
  ];

  /** Collects vertex-coloured parts in three finishes; parts are placed relative to a movable origin. */
  class Kit {
    constructor() {
      this.lists = { matte: [], metal: [], glow: [] };
      this.base = new T.Matrix4();
    }
    /** Sets the origin for the following parts: position, heading, optional lean (rotation about local x / z). */
    at(x, y, z, yaw, tiltX, tiltZ) {
      this.base.compose(V(x, y, z), HR.eulerQ(tiltX || 0, yaw || 0, tiltZ || 0, 'YXZ'), V(1, 1, 1));
      return this;
    }
    add(kind, geo, x, y, z, col, q, s) {
      const m = new T.Matrix4().compose(V(x, y, z), q || new T.Quaternion(), s || V(1, 1, 1));
      this.lists[kind].push({ geo, matrix: m.premultiply(this.base), color: col, uv: 'raw' });
    }
    box(kind, w, h, d, x, y, z, col, q) {
      this.add(kind, new T.BoxGeometry(w, h, d), x, y, z, col, q);
    }
    cyl(kind, rt, rb, h, x, y, z, col, q, seg) {
      this.add(kind, new T.CylinderGeometry(rt, rb, h, seg || 12), x, y, z, col, q);
    }
    /** A bar from a to b (local coordinates). */
    beam(kind, a, b, th, col) {
      const d = b.clone().sub(a), len = d.length();
      const q = new T.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize());
      this.add(kind, new T.BoxGeometry(th, len, th), (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, col, q);
    }
    build(parent) {
      const mats = {
        matte: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 }),
        metal: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.65 }),
        glow: new T.MeshBasicMaterial({ vertexColors: true }),
      };
      const out = {};
      for (const k in this.lists) {
        if (!this.lists[k].length) continue;
        const m = new T.Mesh(HR.mergeParts(this.lists[k]), mats[k]);
        m.castShadow = k !== 'glow';
        m.receiveShadow = k !== 'glow';
        m.matrixAutoUpdate = false;
        parent.add(m);
        out[k] = m;
      }
      return out;
    }
  }
  HR.PropKit = Kit;

  // ---------------------------------------------------------------- props (origin on the ground, front = +z)
  const QX = (a) => HR.eulerQ(a, 0, 0), QZ = (a) => HR.eulerQ(0, 0, a);
  const lathe = (pts, seg) => new T.LatheGeometry(pts.map(([r, y]) => new T.Vector2(r, y)), seg || 14);
  const P = {
    /** fill: colour of what is inside (water, feed) or null for an empty bucket. */
    bucket(K, col, fill, metal) {
      const kind = metal ? 'metal' : 'matte';
      const fy = fill ? 0.22 : 0.035;
      K.add(kind, lathe([[0, 0], [0.13, 0], [0.17, 0.3], [0.156, 0.3], [0.13 + 0.026 * (fy / 0.3), fy]]), 0, 0, 0, col);
      const disc = new T.CircleGeometry(0.13 + 0.026 * (fy / 0.3), 14);
      disc.rotateX(-Math.PI / 2);
      K.add('matte', disc, 0, fy, 0, fill || col.clone().multiplyScalar(0.55));
      K.add(kind, new T.TorusGeometry(0.166, 0.011, 6, 16), 0, 0.3, 0, col.clone().multiplyScalar(0.85), QX(Math.PI / 2));
      K.add('metal', new T.TorusGeometry(0.172, 0.006, 5, 14, Math.PI), 0, 0.29, 0, C('#8d9499'), QX(1.25));
    },
    sack(K, col, n) {
      for (let i = 0; i < (n || 1); i++) {
        const q = HR.eulerQ(0, i * 0.22 - 0.12, 0);
        const c = col.clone().multiplyScalar(1 - i * 0.05);
        K.add('matte', new T.SphereGeometry(1, 12, 8), i * 0.03, 0.14 + i * 0.25, 0, c, q, V(0.3, 0.14, 0.44));
        const e = V(0, 0, 0.44).applyQuaternion(q);
        K.box('matte', 0.2, 0.05, 0.05, i * 0.03 + e.x, 0.15 + i * 0.25, e.z, c.clone().multiplyScalar(0.8), q);
      }
    },
    wheelbarrow(K) {
      const green = C('#3f7a4c'), wood = C('#8a6a44'), steel = C('#70767c');
      K.add('matte', lathe([[0, 0], [0.3, 0], [0.47, 0.27], [0.445, 0.27], [0.29, 0.03], [0, 0.03]], 4), 0, 0.4, 0.12, green, HR.eulerQ(0, Math.PI / 4, 0), V(1, 1, 1.35));
      K.add('matte', new T.SphereGeometry(1, 10, 7), 0, 0.6, 0.1, C('#c9ae5c'), null, V(0.27, 0.14, 0.38));
      K.add('matte', new T.TorusGeometry(0.2, 0.05, 8, 18), 0, 0.25, 0.86, C('#1d1d1f'), HR.eulerQ(0, Math.PI / 2, 0));
      K.cyl('metal', 0.03, 0.03, 0.14, 0, 0.25, 0.86, steel, QZ(Math.PI / 2), 8);
      for (const s of [-1, 1]) {
        K.beam('matte', V(s * 0.3, 0.62, -0.95), V(s * 0.08, 0.27, 0.86), 0.04, wood);
        K.box('metal', 0.03, 0.42, 0.03, s * 0.25, 0.21, -0.3, steel);
      }
    },
    pitchfork(K) {
      K.cyl('matte', 0.014, 0.016, 1.35, 0, 0.9, 0, C('#a8824e'), null, 6);
      K.box('metal', 0.24, 0.02, 0.02, 0, 0.22, 0, C('#5d6368'));
      for (let i = 0; i < 4; i++) K.cyl('metal', 0.008, 0.004, 0.26, -0.11 + i * 0.073, 0.09, 0, C('#5d6368'), null, 5);
    },
    broom(K) {
      K.cyl('matte', 0.013, 0.013, 1.35, 0, 0.82, 0, C('#b08a52'), null, 6);
      K.box('matte', 0.34, 0.05, 0.07, 0, 0.16, 0, C('#6a4a2c'));
      K.box('matte', 0.32, 0.14, 0.05, 0, 0.07, 0, C('#c2a455'));
    },
    /** Wall lantern: origin at the lamp, the wall 0.22 behind it (-z). */
    lantern(K, lit) {
      const iron = C('#23262a');
      K.box('metal', 0.03, 0.03, 0.22, 0, 0.16, -0.11, iron);
      K.box('metal', 0.05, 0.24, 0.02, 0, 0.07, -0.215, iron);
      K.box('metal', 0.16, 0.02, 0.16, 0, 0.13, 0, iron);
      K.add('metal', new T.ConeGeometry(0.13, 0.08, 4), 0, 0.18, 0, iron, HR.eulerQ(0, Math.PI / 4, 0));
      K.box('metal', 0.14, 0.02, 0.14, 0, -0.1, 0, iron);
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) K.box('metal', 0.012, 0.22, 0.012, sx * 0.065, 0.01, sz * 0.065, iron);
      K.box('glow', 0.1, 0.19, 0.1, 0, 0.01, 0, lit ? new T.Color(3.4, 2.4, 1.15) : new T.Color(0.85, 0.82, 0.74));
    },
    /** Garden bench, back towards -z. */
    bench(K, S, x, z, yaw) {
      const q = HR.eulerQ(0, yaw, 0);
      const put = (key, lx, ly, lz, w, h, d, extra) => {
        const p = V(lx, ly, lz).applyQuaternion(q);
        S.box(key, x + p.x, ly, z + p.z, w, h, d, { tex: 1, q: extra ? q.clone().multiply(extra) : q });
      };
      for (const dz of [-0.14, 0, 0.14]) put('wood', 0, 0.46, dz, 1.5, 0.04, 0.12);
      for (const dy of [0.72, 0.9]) put('wood', 0, dy, -0.26 - (dy - 0.72) * 0.1, 1.5, 0.12, 0.035, QX(-0.12));
      K.at(x, 0, z, yaw);
      for (const s of [-0.62, 0.62]) {
        K.box('metal', 0.04, 0.46, 0.04, s, 0.23, 0.16, C('#2a2d31'));
        K.box('metal', 0.04, 0.98, 0.04, s, 0.49, -0.24, C('#2a2d31'), QX(-0.1));
        K.box('metal', 0.04, 0.04, 0.44, s, 0.43, -0.04, C('#2a2d31'));
      }
    },
    barrel(K, col, top) {
      K.add('matte', lathe([[0, 0], [0.24, 0], [0.3, 0.2], [0.32, 0.42], [0.3, 0.66], [0.25, 0.86], [0.225, 0.86], [0.225, 0.8], [0, 0.8]], 16), 0, 0, 0, col);
      if (top) {
        const d = new T.CircleGeometry(0.225, 16);
        d.rotateX(-Math.PI / 2);
        K.add('matte', d, 0, 0.805, 0, top);
      }
      for (const [y, rr] of [[0.14, 0.285], [0.43, 0.322], [0.72, 0.29]]) K.add('metal', new T.TorusGeometry(rr, 0.012, 5, 18), 0, y, 0, C('#3a3d42'), QX(Math.PI / 2));
    },
    floodlight(K, h) {
      const steel = C('#868c92');
      K.cyl('metal', 0.06, 0.1, h, 0, h / 2, 0, steel, null, 8);
      K.box('metal', 1.3, 0.06, 0.06, 0, h - 0.1, 0, steel);
      for (const s of [-0.45, 0.45]) {
        K.box('metal', 0.5, 0.3, 0.16, s, h - 0.3, 0.1, C('#3a3f45'), QX(0.5));
        K.box('glow', 0.42, 0.22, 0.02, s, h - 0.345, 0.185, new T.Color(0.75, 0.8, 0.86), QX(0.5));
      }
    },
  };
  HR.Props = P;

  /**
   * Light that hangs in dusty air: additive, fades where the surface turns edge-on, leaves alpha untouched.
   * flat: no edge fade (a patch of light lying on the floor).
   */
  const beamMaterial = (flat) =>
    new T.ShaderMaterial({
      vertexShader: `
        varying vec3 vCol; varying vec3 vN; varying vec3 vV;
        void main() {
          vCol = color;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vN = mat3(modelMatrix) * normal;
          vV = cameraPosition - wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: `
        uniform float uGain;
        varying vec3 vCol; varying vec3 vN; varying vec3 vV;
        void main() {
          #ifdef FLAT
          float f = 1.0;
          #else
          float f = abs(dot(normalize(vN), normalize(vV)));
          f = f * f * (3.0 - 2.0 * f);
          #endif
          // straight to the screen (no HDR pipeline) the light is added in display space: keep it gentle
          #ifdef TONE_MAPPING
          f *= 0.8;
          #endif
          gl_FragColor = vec4(vCol * (f * uGain), 1.0);
        }`,
      uniforms: { uGain: { value: 1 } },
      defines: flat ? { FLAT: 1 } : {},
      vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide,
      blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.OneFactor, blendDst: T.OneFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor,
    });

  /** Merges position / colour / (normal) of simple geometries. */
  const mergeLit = (list) => {
    const pos = [], col = [], idx = [];
    let base = 0;
    for (const g of list) {
      const p = g.attributes.position, c = g.attributes.color;
      for (let i = 0; i < p.count; i++) {
        pos.push(p.getX(i), p.getY(i), p.getZ(i));
        col.push(c.getX(i), c.getY(i), c.getZ(i));
      }
      const I = g.index;
      for (let i = 0; i < I.count; i++) idx.push(I.getX(i) + base);
      base += p.count;
    }
    const out = new T.BufferGeometry();
    out.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    out.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    out.setIndex(idx);
    out.computeVertexNormals();
    return out;
  };
  /** A tube between two rings (same vertex count); colour fades from c0 (first ring) to c1. */
  const tube = (ringA, ringB, c0, c1) => {
    const n = ringA.length, pos = [], col = [], idx = [];
    for (let i = 0; i < n; i++) {
      pos.push(ringA[i].x, ringA[i].y, ringA[i].z, ringB[i].x, ringB[i].y, ringB[i].z);
      col.push(c0.r, c0.g, c0.b, c1.r, c1.g, c1.b);
      const a = i * 2, b = ((i + 1) % n) * 2;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    return g;
  };
  const ring = (cx, cy, cz, rx, rz, n) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      out.push(V(cx + Math.cos(a) * rx, cy, cz + Math.sin(a) * rz));
    }
    return out;
  };

  // ================================================================= the ranch
  /**
   * ctx: { root, S (StaticBuilder), addCol, terrainH, sunDir [x, y, z] }.
   * Call before S.build(). Returns { update(dt, time) } for the moving parts.
   */
  HR.dressRanch = function (ctx) {
    const { root, S, addCol, terrainH } = ctx;
    const K = new Kit();
    const r = HR.rng(4242);
    const galv = C('#a3abb0'), burlap = C('#b59c70'), iron = C('#2a2d31');
    const rubber = [C('#2b2b2e'), C('#2f5d8a'), C('#8a2f2f'), C('#2f6a45')];
    const water = C('#3f6f8a'), feed = C('#c8a860');
    /** Hay bale (key 'hay' casts shadows, unlike the bedding) with its two strings. */
    const bale = (x, y, z, w) => {
      S.box('hay', x, y, z, w, 0.6, 0.7, { tex: 0.8 });
      K.at(x, y, z, 0);
      for (const s of [-0.28, 0.28]) K.box('matte', 0.02, 0.61, 0.71, s * (w / 1.1), 0, 0, C('#5a3f22'));
    };

    // ---------------------------------------------------------- stable: storage alcoves at both ends of the aisle
    for (const side of [1, -1]) for (const z of [9.53, -9.53]) S.box('concrete', side * 3.8, -0.02, z, 3.6, 0.1, 1.02, { tex: 2 });
    // right of the door: feed sacks, buckets, tools leaning on the wall
    K.at(2.95, 0, 9.55, Math.PI / 2 + 0.08);
    P.sack(K, burlap, 3);
    K.at(3.95, 0, 9.5, Math.PI / 2 - 0.1);
    P.sack(K, C('#c9b68c'), 2);
    K.at(4.72, 0, 9.3, 0);
    P.bucket(K, galv, feed, true);
    K.at(4.95, 0, 9.62, 1.2);
    P.bucket(K, rubber[1], water);
    K.at(5.3, 0, 9.28, 0.5);
    P.bucket(K, rubber[0], null);
    K.at(5.45, 0, 9.74, 0, 0.16);
    P.pitchfork(K);
    K.at(4.6, 0, 9.78, 0, 0.14);
    P.broom(K);
    addCol(2.2, 5.6, 9.1, 9.95);
    // left of the door: saddles on wall racks, blankets on a rail over the tack trunk, lead ropes
    const trunk = C('#6a3f26'), brass = C('#b8943e');
    K.at(-4.9, 0, 9.45, 0);
    K.box('matte', 0.95, 0.5, 0.5, 0, 0.25, 0, trunk);
    K.box('matte', 0.99, 0.06, 0.54, 0, 0.53, 0, trunk.clone().multiplyScalar(0.8));
    for (const s of [-0.4, 0.4]) K.box('metal', 0.04, 0.51, 0.52, s, 0.25, 0, brass);
    K.box('metal', 0.1, 0.08, 0.02, 0, 0.42, 0.26, brass);
    K.at(-4.9, 1.25, 10.0, 0);
    K.cyl('matte', 0.022, 0.022, 1.0, 0, 0, -0.2, C('#7a5632'), QZ(Math.PI / 2), 6);
    for (const s of [-0.47, 0.47]) K.box('metal', 0.03, 0.03, 0.2, s, 0, -0.1, iron);
    [['#8a2f3a', -0.3], ['#2f4f8a', 0.02], ['#c9b68c', 0.32]].forEach(([c, dx]) => K.box('matte', 0.26, 0.42, 0.07, dx, -0.19, -0.2, C(c)));
    [[-3.25, '#c8b890'], [-4.22, '#3a5a8a']].forEach(([x, c]) => {
      K.at(x, 1.95, 10.0, 0);
      K.box('metal', 0.03, 0.03, 0.08, 0, 0, -0.04, iron);
      K.add('matte', new T.TorusGeometry(0.11, 0.014, 6, 14), 0, -0.14, -0.07, C(c), null, V(1, 1.5, 1));
    });
    const ARM_Y = 1.16;
    [['western', -2.75], ['jumping', -3.75]].forEach(([id, x]) => {
      K.at(x, ARM_Y, 9.99, Math.PI);
      K.cyl('matte', 0.05, 0.05, 0.62, 0, 0, 0.31, C('#7a5632'), QX(Math.PI / 2), 8);
      K.box('matte', 0.2, 0.3, 0.04, 0, -0.05, 0.02, C('#6a4a2c'));
      try {
        // the saddle sits astride the arm as on a horse's back, pommel towards the room
        const sd = HR.buildTack(id).mesh;
        const g = sd.geometry, p = g.attributes.position;
        if (!g.boundingBox) g.computeBoundingBox();
        let spine = Infinity, zs = 0, n = 0;
        for (let i = 0; i < p.count; i++) {
          const y = p.getY(i);
          if (Math.abs(p.getX(i)) > 0.04 || y < g.boundingBox.max.y - 0.4) continue;
          spine = Math.min(spine, y);
          zs += p.getZ(i);
          n++;
        }
        if (!n) return;
        sd.rotation.y = Math.PI;
        sd.position.set(x, ARM_Y + 0.05 - spine, 9.99 - 0.33 + zs / n);
        root.add(sd);
      } catch (e) {
        /* no saddle model: the rack stays empty */
      }
    });
    addCol(-5.6, -2.2, 9.1, 9.95);
    // back of the stable: hay stores either side of the trough
    for (const side of [-1, 1]) {
      const bx = side * 3.8;
      for (const [dx, y, w] of [[-0.9, 0.3, 1.1], [0.25, 0.3, 1.1], [1.3, 0.3, 0.9], [-0.35, 0.9, 1.1], [0.8, 0.9, 1.1], [0.2, 1.5, 1.1]]) bale(bx + dx * 0.98, y, -9.52, w);
      addCol(bx - 1.75, bx + 1.85, -9.95, -9.1);
    }
    // a water bucket hanging inside each stall, beside the door
    for (const side of [1, -1]) {
      for (const zc of [-7.2, -3.6, 0, 3.6, 7.2]) {
        K.at(side * 2.24, 0.8, zc + 1.25, 0);
        P.bucket(K, rubber[(Math.abs(zc * 7) | 0) % 4], water);
        K.box('metal', 0.22, 0.03, 0.03, -side * 0.11, 0.31, 0, iron);
      }
    }

    // ---------------------------------------------------------- stable front: sliding doors, lanterns, bench, rain barrels
    for (const side of [1, -1]) {
      const cx = side * 3.36;
      S.box('woodInt', cx, 1.52, 10.21, 2.16, 2.96, 0.06, { tex: 2.2 });
      for (const y of [0.1, 1.52, 2.94]) S.box('woodDark', cx, y, 10.25, 2.2, y === 1.52 ? 0.12 : 0.14, 0.05, { tex: 1 });
      for (const e of [-1.04, 1.04]) S.box('woodDark', cx + e, 1.52, 10.25, 0.12, 2.96, 0.05, { tex: 1 });
      // Z braces on the two panels
      const dl = Math.hypot(1.96, 1.28);
      for (const [cy, sgn] of [[0.81, 1], [2.23, -1]]) S.box('woodDark', cx, cy, 10.25, dl, 0.11, 0.045, { tex: 1, q: QZ(sgn * side * Math.atan2(1.28, 1.96)) });
      K.at(cx, 0, 10.29, 0);
      K.box('metal', 0.035, 0.26, 0.03, -side * 0.9, 1.35, 0, iron);
      for (const hx of [-0.75, 0.75]) K.box('metal', 0.07, 0.3, 0.02, hx, 3.1, 0.0, iron);
      K.at(side * 5.0, 2.45, 10.38, 0);
      P.lantern(K, true);
    }
    K.at(0, 3.27, 10.29, 0);
    K.box('metal', 9.2, 0.06, 0.05, 0, 0, 0, iron);
    for (const x of [-4.4, -2.2, 0, 2.2, 4.4]) K.box('metal', 0.08, 0.1, 0.12, x, 0, -0.06, iron);
    P.bench(K, S, 5.05, 10.72, 0);
    addCol(4.3, 5.8, 10.4, 11.0, { low: true });
    for (const x of [-5.3, 6.35]) {
      const z = x < 0 ? 10.72 : 10.7;
      K.at(x, 0, z, r() * 3);
      P.barrel(K, C('#7a5632'), C('#2c4a58'));
      addCol(x - 0.32, x + 0.32, z - 0.32, z + 0.32, { low: true });
    }
    // a weather vane on the ridge
    K.at(0, 4.75, 9.2, 0.6);
    K.cyl('metal', 0.02, 0.025, 1.1, 0, 0.55, 0, iron, null, 6);
    K.box('metal', 0.6, 0.02, 0.02, 0, 0.72, 0, iron);
    K.box('metal', 0.02, 0.02, 0.6, 0, 0.72, 0, iron);
    K.box('metal', 0.9, 0.025, 0.025, 0, 1.0, 0, brass);
    K.add('metal', new T.ConeGeometry(0.07, 0.2, 4), 0.5, 1.0, 0, brass, QZ(-Math.PI / 2));
    K.box('metal', 0.22, 0.2, 0.012, -0.38, 1.0, 0, brass);

    // ---------------------------------------------------------- yard
    K.at(-7.6, 0, 11.9, 2.7);
    P.wheelbarrow(K);
    addCol(-8.15, -7.05, 11.2, 12.6, { low: true });
    K.at(-5.2, 0, 13.27, 0, -0.25);
    P.pitchfork(K);
    K.at(6.15, 0, 12.25, 0.4);
    P.bucket(K, galv, water, true);
    K.at(6.6, 0, 12.75, 2);
    P.bucket(K, rubber[3], null);
    // the bales by the door (shadow-casting) and their strings
    for (const [x, y, z] of [[-4.6, 0.3, 12.6], [-5.8, 0.3, 12.6], [-5.2, 0.9, 12.6], [5.2, 0.3, 12.8]]) bale(x, y, z, 1.1);
    // hitching rail with a lead rope left on it
    for (const x of [7.2, 9.0, 10.8]) S.box('woodDark', x, 0.6, 16.5, 0.16, 1.2, 0.16, { tex: 1 });
    S.box('woodDark', 9.0, 1.12, 16.5, 4.0, 0.12, 0.12, { tex: 1 });
    addCol(7.1, 10.9, 16.4, 16.6);
    K.at(8.1, 1.12, 16.5, 0);
    K.add('matte', new T.TorusGeometry(0.1, 0.012, 6, 14), 0, -0.1, 0.02, C('#c8b890'), null, V(1, 1.6, 1));
    // mounting block beside the way into the arena
    S.box('wood', -4.5, 0.2, 21.6, 0.9, 0.4, 0.8, { tex: 1 });
    S.box('wood', -4.5, 0.5, 21.4, 0.9, 0.2, 0.4, { tex: 1 });
    addCol(-4.95, -4.05, 21.2, 22.0, { low: true });

    // ---------------------------------------------------------- arena: bleachers, floodlights
    for (let k = 0; k < 3; k++) {
      const x = -24.4 - k * 0.75, y = 0.45 + k * 0.4;
      S.box('wood', x, y, 54, 0.32, 0.05, 11, { tex: 1.5 });
      S.box('wood', x + 0.3, y - 0.3, 54, 0.26, 0.04, 11, { tex: 1.5 });
    }
    K.at(-25.2, 0, 54, 0);
    const frame = C('#4a4f55');
    for (const z of [-5.3, -2.65, 0, 2.65, 5.3]) {
      K.beam('metal', V(0.95, 0, z), V(-1.0, 1.28, z), 0.05, frame);
      K.box('metal', 0.05, 1.28, 0.05, -1.0, 0.64, z, frame);
      K.box('metal', 0.05, 0.42, 0.05, 0.8, 0.21, z, frame);
      K.box('metal', 0.05, 0.84, 0.05, 0.05, 0.42, z, frame);
    }
    addCol(-26.3, -24.1, 48.4, 59.6);
    for (const [x, z, yaw] of [[-23.4, 25.2, 0.7], [23.4, 25.2, -0.7], [-23.4, 82.8, 2.45], [23.4, 82.8, -2.45]]) {
      K.at(x, 0, z, yaw);
      P.floodlight(K, 7.5);
      addCol(x - 0.14, x + 0.14, z - 0.14, z + 0.14);
    }

    // ---------------------------------------------------------- countryside: farmhouse, silo, wind pump, hay rolls
    const span = (x, z, w, d) => {
      let lo = Infinity, hi = -Infinity;
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) {
        const h = terrainH(x + (sx * w) / 2, z + (sz * d) / 2);
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
      return { lo, hi };
    };
    {
      // farmhouse (faces the ranch): white boards, red roof, porch
      const W = HOUSE.W, D = HOUSE.D, H = 3.4;
      // the floor sits at the level of the ground in front; the back of the house is dug into the slope
      const g = span(HOUSE.x + 1.5, HOUSE.z, D + 5, W + 1);
      const y0 = Math.max(terrainH(HOUSE.x + D / 2, HOUSE.z - 3), terrainH(HOUSE.x + D / 2, HOUSE.z + 3), terrainH(HOUSE.x + D / 2, HOUSE.z)) + 0.2;
      K.at(HOUSE.x, y0, HOUSE.z, Math.PI / 2);
      const white = C('#eeeae0'), trim = C('#d4cfc2'), red = C('#8f3328'), stone = C('#8f8a80');
      const fh = Math.max(0.6, y0 - g.lo + 0.5);
      K.box('matte', W + 0.3, fh, D + 0.3, 0, 0.05 - fh / 2, 0, stone);
      K.box('matte', W - 1.15, fh, 1.8, 0, 0.02 - fh / 2, D / 2 + 0.95, stone.clone().multiplyScalar(0.9));
      K.box('matte', W, H, D, 0, H / 2, 0, white);
      for (let i = 1; i < 9; i++) K.box('matte', W + 0.04, 0.02, D + 0.04, 0, (i * H) / 9, 0, trim);
      // gable roof, ridge along the width
      const rise = 2.2, half = D / 2 + 0.4, slope = Math.hypot(half, rise), ang = Math.atan2(rise, half);
      for (const s of [-1, 1]) K.box('matte', W + 0.8, 0.14, slope + 0.1, 0, H + rise / 2, (s * half) / 2, red, QX(s * ang));
      for (const s of [-1, 1]) {
        const tri = new T.BufferGeometry();
        tri.setAttribute('position', new T.Float32BufferAttribute([0, 0, -half, 0, 0, half, 0, rise, 0], 3));
        tri.setIndex(s > 0 ? [0, 2, 1] : [0, 1, 2]);
        tri.computeVertexNormals();
        K.add('matte', tri, (s * W) / 2, H, 0, white);
      }
      K.box('matte', 0.7, 1.7, 0.7, W / 2 - 1.6, H + rise + 0.15, 0.9, C('#7a4a3a'));
      K.box('matte', 0.84, 0.1, 0.84, W / 2 - 1.6, H + rise + 1.0, 0.9, C('#5f3a2e'));
      // porch on the front: deck, posts, lean-to roof, door and windows
      K.box('matte', W - 1, 0.18, 1.9, 0, 0.09, D / 2 + 0.95, C('#8a6a48'));
      for (let i = 0; i < 3; i++) K.box('matte', 1.6, 0.16, 0.34, 0, 0.02 - i * 0.17, D / 2 + 2.05 + i * 0.32, C('#8a6a48'));
      for (const x of [-3.6, -1.2, 1.2, 3.6]) K.box('matte', 0.14, 2.3, 0.14, x, 1.15 + 0.18, D / 2 + 1.75, white);
      K.box('matte', W - 0.6, 0.1, 2.3, 0, 2.68, D / 2 + 1.0, red, QX(0.16));
      K.box('matte', 1.0, 2.1, 0.08, 0, 1.23, D / 2 + 0.03, C('#5a3a26'));
      const glass = new T.Color(0.5, 0.62, 0.74);
      for (const x of [-2.9, 2.9]) {
        K.box('matte', 1.3, 1.4, 0.06, x, 1.7, D / 2 + 0.02, trim);
        K.box('glow', 1.1, 1.2, 0.02, x, 1.7, D / 2 + 0.05, glass);
        K.box('matte', 0.05, 1.2, 0.03, x, 1.7, D / 2 + 0.06, white);
        K.box('matte', 1.1, 0.05, 0.03, x, 1.7, D / 2 + 0.06, white);
      }
      for (const s of [-1, 1]) for (const z of [-1.7, 1.7]) {
        K.box('matte', 0.06, 1.4, 1.2, (s * W) / 2 + s * 0.02, 1.9, z, trim);
        K.box('glow', 0.02, 1.2, 1.0, (s * W) / 2 + s * 0.05, 1.9, z, glass);
      }
      // silo beside the house
      const sg = span(SILO.x, SILO.z, 5, 5);
      K.at(SILO.x, sg.lo - 0.3, SILO.z, 0);
      K.cyl('matte', 2.0, 2.0, 9.6, 0, 4.8, 0, C('#c4c8cc'), null, 20);
      for (let i = 1; i < 6; i++) K.add('metal', new T.TorusGeometry(2.01, 0.035, 4, 24), 0, i * 1.6, 0, C('#8f969c'), QX(Math.PI / 2));
      K.add('metal', new T.SphereGeometry(2.02, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0, 9.6, 0, C('#9aa1a8'), null, V(1, 0.55, 1));
      K.box('metal', 0.5, 9.2, 0.06, 0, 4.7, 2.04, C('#70767c'));
    }
    // wind pump: lattice tower with a turning wheel and a tail vane
    const pump = new T.Group();
    {
      const px = PUMP.x, pz = PUMP.z, ph = terrainH(px, pz) - 0.15;
      K.at(px, ph, pz, 0.5);
      const steel = C('#8a9198'), Ht = 9.2, b = 1.25, t = 0.2;
      const corner = (i, f) => {
        const sx = i < 2 ? -1 : 1, sz = i % 2 ? 1 : -1, w = b + (t - b) * f;
        return V(sx * w, Ht * f, sz * w);
      };
      for (let i = 0; i < 4; i++) K.beam('metal', corner(i, 0), corner(i, 1), 0.07, steel);
      const order = [0, 2, 3, 1];
      for (let lv = 1; lv <= 4; lv++) {
        const f0 = (lv - 1) / 4.4, f1 = lv / 4.4;
        for (let k = 0; k < 4; k++) {
          const a = order[k], c = order[(k + 1) % 4];
          K.beam('metal', corner(a, f1), corner(c, f1), 0.04, steel);
          K.beam('metal', corner(a, f0), corner(c, f1), 0.03, steel);
        }
      }
      K.box('metal', 0.9, 0.06, 0.9, 0, Ht, 0, steel);
      K.cyl('metal', 0.06, 0.06, 0.9, 0, Ht + 0.45, 0, steel, null, 6);
      K.cyl('metal', 0.035, 0.035, Ht, 0, Ht / 2, 0, C('#6a7076'), null, 5);
      // stock tank at the foot
      K.add('metal', lathe([[0, 0], [1.3, 0], [1.3, 0.9], [1.24, 0.9], [1.24, 0.78], [0, 0.78]], 20), 2.6, 0.15, 0.4, C('#7f868c'));
      const wd = new T.CircleGeometry(1.24, 20);
      wd.rotateX(-Math.PI / 2);
      K.add('matte', wd, 2.6, 0.94, 0.4, C('#35607a'));
      // wheel + tail (turn together into the wind; the wheel spins)
      const wk = new Kit();
      const blade = C('#b9bfc4');
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2;
        const q = HR.eulerQ(0, 0, a).multiply(HR.eulerQ(0, 0.38, 0));
        wk.add('metal', new T.BoxGeometry(0.34, 1.15, 0.015), -Math.sin(a) * 1.25, Math.cos(a) * 1.25, 0, blade, q);
      }
      wk.add('metal', new T.TorusGeometry(1.85, 0.025, 4, 28), 0, 0, 0, steel);
      wk.add('metal', new T.TorusGeometry(0.7, 0.025, 4, 20), 0, 0, 0, steel);
      wk.add('metal', new T.CylinderGeometry(0.1, 0.1, 0.3, 8), 0, 0, 0, steel, QX(Math.PI / 2));
      const wheel = new T.Group();
      wk.build(wheel);
      wheel.position.set(0, 0, 0.55);
      const head = new T.Group();
      head.add(wheel);
      const tk = new Kit();
      tk.box('metal', 0.04, 0.04, 2.4, 0, 0, -1.2, steel);
      tk.box('metal', 0.02, 0.95, 1.25, 0, 0, -2.4, C('#a03a2e'));
      tk.build(head);
      head.position.set(px, ph + Ht + 0.55, pz);
      head.rotation.y = 0.5;
      pump.add(head);
      pump.userData = { wheel, head };
      root.add(pump);
    }
    // round hay bales left in the mown fields beyond the fence
    for (const [x, z] of [[74, 14], [80, 31], [77, 58], [70, 80], [66, 96], [22, 128], [-12, 136], [40, 124], [-40, 122], [-66, 90], [-64, 104], [10, -46], [-30, -50], [40, -42]]) {
      const g = new T.CylinderGeometry(0.78, 0.78, 1.25, 18);
      const uv = g.attributes.uv, nr = g.attributes.normal;
      for (let i = 0; i < uv.count; i++) {
        if (Math.abs(nr.getY(i)) < 0.5) uv.setXY(i, uv.getX(i) * 6, uv.getY(i) * 1.5);
        else uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * 2);
      }
      g.rotateZ(Math.PI / 2);
      S.add('hay', g, HR.trs(V(x, terrainH(x, z) + 0.72, z), HR.eulerQ(0, r() * Math.PI, 0)));
    }

    const built = K.build(root);

    // ---------------------------------------------------------- light in the stable: lamp cones, skylight shafts
    const beams = [];
    const zero = new T.Color(0, 0, 0);
    for (const z of [-5.4, 0, 5.4]) beams.push(tube(ring(0, 2.7, z, 0.17, 0.17, 20), ring(0, 0.1, z, 1.45, 1.45, 20), new T.Color(0.125, 0.085, 0.04), zero));
    // sunlight through the skylights: a slanted shaft down to a bright patch on the floor
    const sd = ctx.sunDir, sl = Math.hypot(sd[0], sd[1], sd[2]);
    const dir = V(-sd[0] / sl, -sd[1] / sl, -sd[2] / sl);
    const patches = [];
    for (const side of [1, -1]) {
      for (const z of [-5.4, 0, 5.4]) {
        const y0 = 3.74, x0 = side * 3.0, hw = 0.7, hd = 0.66;
        const lx0 = x0 + (dir.x * (0.05 - y0)) / dir.y;
        const yFloor = Math.abs(lx0) < 2 ? 0.035 : 0.045;
        const tt = (yFloor - y0) / dir.y, ox = dir.x * tt, oz = dir.z * tt;
        beams.push(tube(ring(x0, y0, z, hw, hd, 18), ring(x0 + ox, yFloor, z + oz, hw, hd, 18), new T.Color(0.105, 0.094, 0.072), new T.Color(0.05, 0.045, 0.034)));
        patches.push([x0 + ox, yFloor + 0.004, z + oz, hw * 1.12, hd * 1.12]);
      }
    }
    const beamMesh = new T.Mesh(mergeLit(beams), beamMaterial());
    beamMesh.renderOrder = 4;
    beamMesh.matrixAutoUpdate = false;
    root.add(beamMesh);
    const pg = [];
    for (const [cx, cy, cz, rx, rz] of patches) {
      const N = 20, pos = [0, 0, 0], col = [0.3, 0.265, 0.19], idx = [];
      for (const [k, f] of [[0.62, 0.8], [1, 0]]) {
        for (let i = 0; i < N; i++) {
          const a = (i / N) * Math.PI * 2;
          pos.push(Math.cos(a) * rx * k, 0, Math.sin(a) * rz * k);
          col.push(0.3 * f, 0.265 * f, 0.19 * f);
        }
      }
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N;
        idx.push(0, 1 + j, 1 + i, 1 + i, 1 + j, 1 + N + i, 1 + j, 1 + N + j, 1 + N + i);
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
      g.setIndex(idx);
      g.translate(cx, cy, cz);
      pg.push(g);
    }
    const patchMat = beamMaterial(true);
    Object.assign(patchMat, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 });
    const patchMesh = new T.Mesh(mergeLit(pg), patchMat);
    patchMesh.renderOrder = 3;
    patchMesh.matrixAutoUpdate = false;
    root.add(patchMesh);

    return {
      meshes: built,
      beams: beamMesh,
      update(dt, time) {
        const u = pump.userData;
        u.wheel.rotation.z -= dt * (1.6 + 0.5 * Math.sin(time * 0.21));
        u.head.rotation.y = 0.5 + 0.12 * Math.sin(time * 0.13);
      },
    };
  };
})(window.HR);
