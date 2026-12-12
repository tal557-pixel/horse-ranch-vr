'use strict';
/* Horse Ranch 3D — riders: a modelled human figure (shaped torso, face, hair styles, riding helmet, show jacket,
   breeches, tall boots, gloves) built from smooth lathe/tube shapes, eight preset characters, customisation,
   a compact look code for online play, poses (riding, walking, standing) and first-person hands. */
(function (HR) {
  const T = THREE;
  const V = HR.V;

  // ---------------------------------------------------------------- looks
  const OPT = {
    body: ['f', 'm'],
    skin: ['#f4d3bb', '#e9bb98', '#d49c70', '#b07650', '#8a5636', '#5f3a24'],
    hair: ['ponytail', 'bun', 'braid', 'short', 'long', 'curly'],
    hairColor: ['#2c1d14', '#4e3220', '#7a4e2c', '#b98a52', '#e0c07e', '#9c3d1c', '#121212', '#8d8a86'],
    jacket: ['#1d2b4a', '#141518', '#5a1c27', '#204c36', '#465568', '#7a4a2a', '#ece8de', '#2f72ad', '#a8326a', '#5f3d8a'],
    breeches: ['#efebe0', '#d8c7a4', '#2b3654', '#1b1b1d'],
    helmet: ['#16181d', '#1d2b4a', '#5a3a24', '#70747a', '#ece8de'],
    boots: ['#161616', '#3d2617'],
    eyes: ['#4a2f1c', '#3b6a9e', '#4f7a48', '#6b5a3c'],
    av: ['real', 'classic'], // 1.10: realistic (Rocketbox) or the stylised figure
  };
  HR.LOOK_OPT = OPT;
  const KEYS = ['skin', 'hair', 'hairColor', 'jacket', 'breeches', 'helmet', 'boots', 'eyes', 'av'];

  HR.CHARACTERS = [
    { id: 'noa', name: { he: 'נועה', en: 'Noa' }, look: { body: 'f', skin: 1, hair: 0, hairColor: 2, jacket: 0, breeches: 0, helmet: 0, boots: 0, eyes: 0 } },
    { id: 'itai', name: { he: 'איתי', en: 'Itai' }, look: { body: 'm', skin: 2, hair: 3, hairColor: 1, jacket: 1, breeches: 1, helmet: 1, boots: 0, eyes: 0 } },
    { id: 'maya', name: { he: 'מאיה', en: 'Maya' }, look: { body: 'f', skin: 0, hair: 2, hairColor: 4, jacket: 2, breeches: 0, helmet: 0, boots: 0, eyes: 1 } },
    { id: 'omer', name: { he: 'עומר', en: 'Omer' }, look: { body: 'm', skin: 4, hair: 5, hairColor: 6, jacket: 3, breeches: 1, helmet: 2, boots: 1, eyes: 0 } },
    { id: 'shira', name: { he: 'שירה', en: 'Shira' }, look: { body: 'f', skin: 1, hair: 1, hairColor: 5, jacket: 7, breeches: 0, helmet: 4, boots: 0, eyes: 2 } },
    { id: 'ron', name: { he: 'רון', en: 'Ron' }, look: { body: 'm', skin: 0, hair: 3, hairColor: 3, jacket: 5, breeches: 1, helmet: 2, boots: 1, eyes: 1 } },
    { id: 'lia', name: { he: 'ליה', en: 'Lia' }, look: { body: 'f', skin: 5, hair: 4, hairColor: 6, jacket: 9, breeches: 3, helmet: 0, boots: 0, eyes: 0 } },
    { id: 'yuval', name: { he: 'יובל', en: 'Yuval' }, look: { body: 'm', skin: 3, hair: 3, hairColor: 0, jacket: 4, breeches: 2, helmet: 3, boots: 0, eyes: 3 } },
  ];

  const P36 = '0123456789abcdefghijklmnopqrstuvwxyz';
  /** Look → short code ("f10200000"), safe to send online. */
  HR.lookCode = (L) => (L.body === 'm' ? 'm' : 'f') + KEYS.map((k) => P36[HR.clamp(L[k] | 0, 0, OPT[k].length - 1)]).join('');
  /** Code → look (null if invalid). */
  HR.lookFrom = (code) => {
    // codes from before 1.10 have no style letter (realistic)
    if (typeof code !== 'string' || (code.length !== KEYS.length + 1 && code.length !== KEYS.length) || (code[0] !== 'f' && code[0] !== 'm')) return null;
    const L = { body: code[0] };
    if (code.length === KEYS.length) code += '0';
    for (let i = 0; i < KEYS.length; i++) {
      const v = P36.indexOf(code[i + 1]);
      if (v < 0 || v >= OPT[KEYS[i]].length) return null;
      L[KEYS[i]] = v;
    }
    return L;
  };
  /** Old clients send no look: a default figure wearing their colour. */
  HR.lookForColor = (color) => Object.assign({}, HR.CHARACTERS[0].look, { jacketHex: color });

  // ---------------------------------------------------------------- shared materials
  let MAT = null;
  const mats = () =>
    MAT ||
    (MAT = {
      cloth: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 }),
      satin: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, metalness: 0 }),
      gloss: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.26, metalness: 0.05 }),
    });

  // ---------------------------------------------------------------- geometry helpers
  /** Surface of revolution from [r, y] pairs; depth(y) squashes front-back, fwd(y) shifts forward. */
  function lathe(prof, seg, depth, fwd) {
    const g = new T.LatheGeometry(prof.map(([r, y]) => new T.Vector2(r, y)), seg);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const z = p.getZ(i) * (depth ? (typeof depth === 'number' ? depth : depth(y)) : 1) + (fwd ? fwd(y) : 0);
      p.setZ(i, z);
    }
    g.computeVertexNormals();
    return g;
  }
  /** Tapered tube through points (Vector3) with radii. */
  function tube(pts, radii, seg) {
    const pos = [], idx = [];
    const t = new T.Vector3(), n = new T.Vector3(), b = new T.Vector3(), q = new T.Vector3();
    t.subVectors(pts[1], pts[0]).normalize();
    n.set(1, 0, 0);
    if (Math.abs(t.x) > 0.9) n.set(0, 0, 1);
    n.sub(q.copy(t).multiplyScalar(n.dot(t))).normalize();
    for (let i = 0; i < pts.length; i++) {
      if (i < pts.length - 1) t.subVectors(pts[i + 1], pts[i]).normalize();
      n.sub(q.copy(t).multiplyScalar(n.dot(t))).normalize();
      b.crossVectors(t, n);
      for (let k = 0; k <= seg; k++) {
        const a = (k / seg) * Math.PI * 2;
        const c = Math.cos(a), s = Math.sin(a);
        pos.push(pts[i].x + (n.x * c + b.x * s) * radii[i], pts[i].y + (n.y * c + b.y * s) * radii[i], pts[i].z + (n.z * c + b.z * s) * radii[i]);
      }
    }
    for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < seg; k++) {
      const a = i * (seg + 1) + k, c = a + seg + 1;
      idx.push(a, c, a + 1, a + 1, c, c + 1);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  const ell = (rx, ry, rz, w, h) => new T.SphereGeometry(1, w || 14, h || 10).scale(rx, ry, rz);

  /** Collects parts per material and returns meshes added to `parent`. */
  function group(parent) {
    const lists = { cloth: [], satin: [], gloss: [] };
    return {
      add(mat, geo, pos, color, q) {
        lists[mat].push({ geo, matrix: HR.trs(pos || V(0, 0, 0), q || null), color, uv: 'raw' });
      },
      build() {
        const M = mats();
        for (const k in lists) {
          if (!lists[k].length) continue;
          const m = new T.Mesh(HR.mergeParts(lists[k]), M[k]);
          m.castShadow = true;
          m.receiveShadow = true;
          parent.add(m);
        }
      },
    };
  }

  // ---------------------------------------------------------------- the figure
  /**
   * Builds a rider. Returns { root (pivot at the hips), torso, head, armL/armR {sh, el, hand}, legL/legR {hip, kn},
   * standY (hip height when standing), look }. Front = +z.
   */
  HR.People = {};
  HR.People.build = function (look) {
    const L = Object.assign({}, HR.CHARACTERS[0].look, look || {});
    const fem = L.body !== 'm';
    const C = (k) => HR.col(OPT[k][HR.clamp(L[k] | 0, 0, OPT[k].length - 1)]);
    const skin = C('skin'), hairC = C('hairColor'), jacket = L.jacketHex ? HR.col(L.jacketHex) : C('jacket'), breeches = C('breeches'), helmet = C('helmet'), boots = C('boots'), eye = C('eyes');
    const glove = boots.clone().lerp(HR.col('#2a221c'), 0.5);
    const white = HR.col('#f4f2ec'), lip = skin.clone().multiply(HR.col('#d88a80')), brow = hairC.clone().multiplyScalar(0.8);
    const scale = fem ? 0.97 : 1.04;

    const root = new T.Group();
    root.scale.setScalar(scale);
    const torso = new T.Group();
    root.add(torso);

    // ---- torso: jacket, pelvis in breeches, collar, buttons
    const tg = group(torso);
    const jprof = fem
      ? [[0.0, -0.08], [0.15, -0.075], [0.167, -0.025], [0.164, 0.03], [0.153, 0.1], [0.132, 0.18], [0.138, 0.26], [0.15, 0.33], [0.155, 0.39], [0.163, 0.44], [0.162, 0.475], [0.13, 0.512], [0.075, 0.545], [0.048, 0.56], [0.0, 0.565]]
      : [[0.0, -0.08], [0.146, -0.075], [0.16, -0.025], [0.158, 0.03], [0.151, 0.1], [0.147, 0.18], [0.158, 0.26], [0.172, 0.33], [0.182, 0.39], [0.19, 0.44], [0.186, 0.475], [0.148, 0.515], [0.082, 0.548], [0.052, 0.562], [0.0, 0.567]];
    const depth = (y) => (y < 0.12 ? 0.66 : y < 0.34 ? HR.lerp(0.6, 0.7, (y - 0.12) / 0.22) : HR.lerp(0.7, 0.5, HR.clamp((y - 0.34) / 0.16, 0, 1)));
    tg.add('cloth', lathe(jprof, 20, depth, (y) => (y > 0.22 && y < 0.46 ? 0.012 * Math.sin(((y - 0.22) / 0.24) * Math.PI) : 0)), null, jacket);
    tg.add('cloth', lathe([[0.0, -0.15], [0.06, -0.146], [0.118, -0.122], [0.142, -0.085], [0.148, -0.05], [0.0, -0.045]], 18, 0.7), null, breeches);
    if (fem) for (const sx of [-1, 1]) tg.add('cloth', ell(0.052, 0.046, 0.042), V(sx * 0.056, 0.345, 0.06), jacket);
    for (const sx of [-1, 1]) tg.add('cloth', ell(0.058, 0.046, 0.052), V(sx * (fem ? 0.152 : 0.168), 0.452, -0.004), jacket);
    // white shirt and stock at the neck, jacket collar, buttons, back vent
    tg.add('satin', lathe([[0.052, 0.515], [0.05, 0.585], [0.0, 0.59]], 14, 0.92), null, white);
    tg.add('satin', ell(0.034, 0.05, 0.012), V(0, 0.475, 0.083), white, HR.eulerQ(-0.25, 0, 0));
    tg.add('cloth', lathe([[0.062, 0.5], [0.064, 0.55], [0.0, 0.551]], 14, 0.95), null, jacket.clone().multiplyScalar(0.8));
    for (const y of [0.27, 0.33, 0.39]) tg.add('gloss', ell(0.011, 0.011, 0.006, 8, 6), V(0, y, 0.105 + (y > 0.3 ? 0.006 : 0)), HR.col('#c9a650'));
    tg.add('cloth', new T.BoxGeometry(0.004, 0.12, 0.004), V(0, 0.02, -0.11), jacket.clone().multiplyScalar(0.6));
    // neck
    tg.add('satin', lathe([[fem ? 0.041 : 0.047, 0.53], [fem ? 0.039 : 0.045, 0.64], [0.0, 0.645]], 12, 0.95), null, skin);
    tg.build();

    // ---- head (own group so it can turn)
    const head = new T.Group();
    head.position.set(0, 0.7, 0.008);
    torso.add(head);
    const hg = group(head);
    hg.add('satin', ell(0.085, 0.104, 0.097, 20, 16), V(0, 0.006, 0), skin);
    hg.add('satin', ell(fem ? 0.064 : 0.07, 0.058, 0.07), V(0, -0.05, 0.024), skin);
    hg.add('satin', ell(0.013, 0.023, 0.019), V(0, -0.013, 0.096), skin, HR.eulerQ(-0.25, 0, 0));
    hg.add('satin', ell(0.014, 0.011, 0.012), V(0, -0.03, 0.103), skin);
    for (const sx of [-1, 1]) {
      hg.add('gloss', ell(0.0148, 0.0112, 0.009, 12, 8), V(sx * 0.031, 0.012, 0.086), white);
      hg.add('gloss', ell(0.0082, 0.0082, 0.0045, 10, 8), V(sx * 0.031, 0.012, 0.0945), eye);
      hg.add('gloss', ell(0.0036, 0.0036, 0.002, 8, 6), V(sx * 0.031, 0.012, 0.0988), HR.col('#0c0a08'));
      hg.add('satin', new T.BoxGeometry(0.03, 0.0035, 0.006), V(sx * 0.031, 0.0225, 0.0935), HR.col(fem ? '#1a120c' : '#3a2a20'), HR.eulerQ(0, 0, sx * -0.08));
      hg.add('satin', new T.BoxGeometry(0.032, 0.0075, 0.008), V(sx * 0.032, 0.035, 0.091), brow, HR.eulerQ(0, 0, sx * -0.12));
      hg.add('satin', ell(0.02, 0.013, 0.007), V(sx * 0.047, -0.028, 0.082), skin.clone().multiply(HR.col('#f6c2b2')));
      hg.add('satin', ell(0.011, 0.024, 0.017), V(sx * 0.086, -0.004, 0.0), skin);
      hg.add('satin', ell(0.022, 0.018, 0.012), V(sx * 0.045, -0.03, 0.074), skin);
    }
    hg.add('satin', ell(0.021, 0.0068, 0.009), V(0, -0.051, 0.09), lip);
    hg.add('satin', ell(0.017, 0.0045, 0.006), V(0, -0.0565, 0.088), lip.clone().multiplyScalar(0.85));
    const hat = L.hat || 'helmet';
    if (hat === 'helmet') {
      // helmet with peak and harness
      hg.add('gloss', new T.SphereGeometry(0.112, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.53).scale(1, 0.97, 1.1), V(0, 0.016, -0.006), helmet);
      hg.add('cloth', new T.CylinderGeometry(0.08, 0.08, 0.01, 18, 1, false, -Math.PI / 2, Math.PI).scale(1, 1, 0.75), V(0, 0.012, 0.094), helmet.clone().multiplyScalar(0.85), HR.eulerQ(0.22, 0, 0));
      hg.add('cloth', lathe([[0.114, 0.0], [0.114, 0.012], [0.0, 0.013]], 22, 1.1), V(0, 0.01, -0.006), helmet.clone().multiplyScalar(0.7));
      for (const sx of [-1, 1]) hg.add('cloth', new T.BoxGeometry(0.006, 0.085, 0.012), V(sx * 0.08, -0.05, 0.022), HR.col('#1c1c1c'), HR.eulerQ(0.15, 0, sx * 0.12));
      hg.add('cloth', new T.TorusGeometry(0.058, 0.004, 4, 16, Math.PI).rotateZ(Math.PI), V(0, -0.075, 0.03), HR.col('#1c1c1c'), HR.eulerQ(0.6, 0, 0));
    } else {
      // bare head (spectators): a crown of hair, maybe a cap
      hg.add('satin', new T.SphereGeometry(0.097, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.56).scale(1, 0.98, 1.08), V(0, 0.012, -0.008), hairC);
      if (hat === 'cap') {
        const capC = HR.col(L.capHex || '#1f2c52');
        hg.add('cloth', new T.SphereGeometry(0.103, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(1, 0.82, 1.08), V(0, 0.022, -0.006), capC);
        hg.add('cloth', new T.CylinderGeometry(0.085, 0.085, 0.008, 18, 1, false, -Math.PI / 2, Math.PI).scale(1, 1, 0.95), V(0, 0.024, 0.096), capC.clone().multiplyScalar(0.88), HR.eulerQ(0.1, 0, 0));
      }
    }
    // hair
    const style = OPT.hair[HR.clamp(L.hair | 0, 0, OPT.hair.length - 1)];
    const nape = () => hg.add('satin', ell(0.088, 0.068, 0.08), V(0, -0.016, -0.03), hairC);
    if (style === 'short') {
      hg.add('satin', ell(0.089, 0.06, 0.085), V(0, -0.01, -0.022), hairC);
      for (const sx of [-1, 1]) hg.add('satin', ell(0.008, 0.025, 0.014), V(sx * 0.084, -0.012, 0.03), hairC);
    } else if (style === 'ponytail') {
      nape();
      hg.add('satin', tube([V(0, -0.005, -0.09), V(0, -0.05, -0.135), V(0, -0.13, -0.15), V(0, -0.22, -0.138), V(0.006, -0.29, -0.12)], [0.03, 0.034, 0.03, 0.02, 0.006], 10), null, hairC);
      hg.add('cloth', new T.TorusGeometry(0.03, 0.007, 6, 12), V(0, -0.015, -0.1), HR.col('#1c1c1c'), HR.eulerQ(0.9, 0, 0));
    } else if (style === 'bun') {
      nape();
      hg.add('satin', ell(0.046, 0.04, 0.038), V(0, -0.045, -0.118), hairC);
    } else if (style === 'braid') {
      nape();
      for (let k = 0; k < 8; k++) hg.add('satin', ell(0.026 - k * 0.0018, 0.03, 0.022), V((k % 2 ? 1 : -1) * 0.007, -0.03 - k * 0.04, -0.105 - Math.sin(k * 0.4) * 0.03), hairC);
    } else if (style === 'long') {
      nape();
      hg.add('satin', tube([V(0, 0.0, -0.085), V(0, -0.08, -0.105), V(0, -0.18, -0.11), V(0, -0.27, -0.1)], [0.06, 0.066, 0.06, 0.035], 12).scale(1.5, 1, 0.55), null, hairC);
      for (const sx of [-1, 1]) hg.add('satin', tube([V(sx * 0.074, 0.0, -0.02), V(sx * 0.082, -0.08, -0.03), V(sx * 0.08, -0.16, -0.04)], [0.022, 0.024, 0.012], 8), null, hairC);
    } else {
      nape();
      const cr = HR.rng(7);
      for (let k = 0; k < 14; k++) {
        const a = Math.PI * (0.15 + 0.7 * (k / 13)) + Math.PI / 2;
        hg.add('satin', ell(0.024, 0.022, 0.022, 8, 6), V(Math.cos(a) * 0.088, -0.03 - cr() * 0.04, Math.sin(a) * -0.07 - 0.03), hairC);
      }
    }
    hg.build();

    // ---- arms
    const arm = (side) => {
      const sh = new T.Group();
      sh.position.set(side * (fem ? 0.19 : 0.207), 0.462, -0.004);
      torso.add(sh);
      const ug = group(sh);
      ug.add('cloth', lathe([[0.0, 0.04], [0.048, 0.022], [0.052, -0.02], [0.048, -0.13], [0.041, -0.25], [0.037, -0.29], [0.0, -0.31]], 12, 0.92), null, jacket);
      ug.build();
      const el = new T.Group();
      el.position.set(0, -0.29, 0);
      sh.add(el);
      const fg = group(el);
      fg.add('cloth', lathe([[0.0, 0.03], [0.039, 0.012], [0.041, -0.06], [0.034, -0.2], [0.031, -0.245], [0.0, -0.25]], 12, 0.9), null, jacket);
      fg.add('satin', lathe([[0.031, -0.235], [0.03, -0.258], [0.0, -0.26]], 10, 0.9), null, white);
      // gloved hand holding the reins: palm, curled fingers, thumb
      fg.add('satin', ell(0.024, 0.044, 0.036), V(0, -0.298, 0.004), glove);
      fg.add('satin', ell(0.021, 0.026, 0.03), V(-side * 0.002, -0.334, 0.02), glove);
      fg.add('satin', ell(0.011, 0.022, 0.011), V(side * -0.017, -0.304, 0.03), glove, HR.eulerQ(0.4, 0, 0));
      fg.build();
      const hand = new T.Object3D();
      hand.position.set(0, -0.31, 0.012);
      el.add(hand);
      return { sh, el, hand };
    };

    // ---- legs: breeches, tall boots
    const leg = (side) => {
      const hip = new T.Group();
      hip.position.set(side * (fem ? 0.09 : 0.096), -0.03, 0);
      root.add(hip);
      const lg = group(hip);
      lg.add('cloth', lathe([[0.0, 0.05], [0.074, 0.025], [0.088, -0.05], [0.08, -0.2], [0.063, -0.37], [0.057, -0.43], [0.0, -0.455]], 14, 0.95, (y) => 0.008 * Math.sin(((-y) / 0.44) * Math.PI)), null, breeches);
      lg.build();
      const kn = new T.Group();
      kn.position.set(0, -0.44, 0);
      hip.add(kn);
      const bg = group(kn);
      bg.add('gloss', lathe([[0.0, 0.03], [0.057, 0.02], [0.062, -0.04], [0.055, -0.12], [0.049, -0.3], [0.041, -0.41], [0.04, -0.435], [0.0, -0.44]], 14, 0.97), null, boots);
      bg.add('gloss', ell(0.046, 0.038, 0.118), V(0, -0.448, 0.05), boots);
      bg.add('cloth', new T.BoxGeometry(0.075, 0.03, 0.07), V(0, -0.47, -0.03), boots.clone().multiplyScalar(0.7));
      bg.add('cloth', new T.BoxGeometry(0.092, 0.014, 0.25), V(0, -0.482, 0.04), HR.col('#1a1612'));
      bg.build();
      return { hip, kn };
    };
    const P = { root, torso, head, armL: arm(1), armR: arm(-1), legL: leg(1), legR: leg(-1), standY: 0.955 * scale, scale, look: L };
    return P;
  };

  /** Frees a figure's geometry (materials are shared). */
  HR.People.dispose = (P) => {
    if (!P) return;
    if (P.root.parent) P.root.parent.remove(P.root);
    P.root.traverse((o) => {
      if (o.isMesh) o.geometry.dispose();
    });
  };

  // ---------------------------------------------------------------- poses
  /** Seated: lean forward with speed, hands low and forward on the reins; post = rising trot 0..1. */
  HR.People.poseRiding = (P, lean, bounce, post) => {
    const up = (post || 0) * 0.07;
    P.torso.rotation.set(lean + up * 1.2, 0, 0);
    P.torso.position.y = bounce + up;
    P.head.rotation.set(-lean * 0.7, 0, 0);
    P.legL.hip.rotation.set(-1.08 + up * 0.5, 0, 0.36);
    P.legR.hip.rotation.set(-1.08 + up * 0.5, 0, -0.36);
    P.legL.kn.rotation.set(1.3 - up * 0.5, 0, -0.08);
    P.legR.kn.rotation.set(1.3 - up * 0.5, 0, 0.08);
    P.armL.sh.rotation.set(-0.45 - lean, 0, 0.1);
    P.armR.sh.rotation.set(-0.45 - lean, 0, -0.1);
    P.armL.el.rotation.set(-0.95, 0, -0.12);
    P.armR.el.rotation.set(-0.95, 0, 0.12);
  };

  /** Walking (amt 0 = standing, with a slight idle sway). */
  HR.People.poseWalking = (P, phase, amt, t) => {
    const s = Math.sin(phase) * 0.55 * amt;
    const idle = (1 - amt) * Math.sin((t || 0) * 1.3) * 0.015;
    P.torso.rotation.set(0.04 * amt + idle, 0, 0);
    P.torso.position.y = Math.abs(Math.cos(phase)) * 0.025 * amt;
    P.head.rotation.set(-0.03 * amt, Math.sin((t || 0) * 0.4) * 0.15 * (1 - amt), 0);
    P.legL.hip.rotation.set(-s, 0, 0.02);
    P.legR.hip.rotation.set(s, 0, -0.02);
    P.legL.kn.rotation.set(0.06 + Math.max(0, Math.sin(phase + 1.9)) * 0.85 * amt, 0, 0);
    P.legR.kn.rotation.set(0.06 + Math.max(0, Math.sin(phase + 1.9 + Math.PI)) * 0.85 * amt, 0, 0);
    P.armL.sh.rotation.set(s * 0.75, 0, 0.07);
    P.armR.sh.rotation.set(-s * 0.75, 0, -0.07);
    P.armL.el.rotation.set(-0.18 - 0.2 * amt, 0, 0);
    P.armR.el.rotation.set(-0.18 - 0.2 * amt, 0, 0);
  };

  /** Hand on a lead rope (right arm forward and low). */
  HR.People.poseLeading = (P) => {
    P.armR.sh.rotation.set(-0.55, 0, -0.18);
    P.armR.el.rotation.set(-0.45, 0, 0);
  };

  // ---------------------------------------------------------------- first-person hands and forearms
  HR.People.hands = function (look) {
    const L = Object.assign({}, HR.CHARACTERS[0].look, look || {});
    const jacket = L.jacketHex ? HR.col(L.jacketHex) : HR.col(OPT.jacket[L.jacket | 0]);
    const boots = HR.col(OPT.boots[L.boots | 0]);
    const glove = boots.clone().lerp(HR.col('#2a221c'), 0.5);
    const white = HR.col('#f4f2ec');
    const root = new T.Group();
    const g = group(root);
    for (const s of [1, -1]) {
      const a = V(s * 0.12, -0.48, 0.56), b = V(s * 0.22, -0.8, 0.12);
      const dir = b.clone().sub(a);
      const len = dir.length();
      const q = new T.Quaternion().setFromUnitVectors(V(0, -1, 0), dir.clone().normalize());
      // sleeve from the elbow (b) to the wrist (a), cuff, gloved fist
      const sleeve = lathe([[0.0, 0.0], [0.043, -0.01], [0.047, -len * 0.5], [0.054, -len], [0.0, -len - 0.01]], 12, 0.9);
      g.add('cloth', sleeve, a.clone(), jacket, q);
      g.add('satin', lathe([[0.04, 0.012], [0.041, -0.016], [0.0, -0.017]], 10, 0.9), a.clone(), white, q);
      g.add('satin', ell(0.034, 0.03, 0.05), V(s * 0.1, -0.455, 0.625), glove, HR.eulerQ(0.45, 0, s * 0.3));
      g.add('satin', ell(0.03, 0.026, 0.028), V(s * 0.094, -0.447, 0.66), glove);
      g.add('satin', ell(0.012, 0.012, 0.024), V(s * 0.082, -0.425, 0.632), glove, HR.eulerQ(0.5, 0, 0));
    }
    g.build();
    root.visible = false;
    root.traverse((o) => (o.frustumCulled = false));
    return root;
  };
})(window.HR);
