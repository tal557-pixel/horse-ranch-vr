'use strict';
/* Horse Ranch 3D — 3D trees: branching trunks with photo-scanned bark (Poly Haven bark_brown_01/02, CC0)
   and leaf clusters at the branch tips, so crowns have an irregular, see-through shape instead of a ball. */
(function (HR) {
  const T = THREE;
  const V = HR.V;
  const _n = new T.Vector3(), _b = new T.Vector3(), _t = new T.Vector3(), _p = new T.Vector3(), _q = new T.Vector3();

  // ---------------------------------------------------------------- bark materials (cached)
  const mats = {};
  const BARK = { b1: 'bark_brown_01', b2: 'bark_brown_02' };
  function barkMaterial(key) {
    if (mats[key]) return mats[key];
    const name = BARK[key] || BARK.b1;
    let m;
    if (HR.Photo && HR.PHOTO.ground[name]) {
      m = new T.MeshStandardMaterial({ map: HR.Photo.tex(name + ':diff', 'color'), normalMap: HR.Photo.tex(name + ':nor', 'data'), normalScale: new T.Vector2(1.3, 1.3), vertexColors: true, roughness: 0.95, metalness: 0 });
    } else m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
    m.userData.shared = true;
    mats[key] = m;
    return m;
  }

  /** Collects bark tubes into spatial tiles (one mesh per tile and bark kind). */
  class Bark {
    constructor(tile) {
      this.tile = tile || 96;
      this.tiles = new Map();
    }
    buf(x, z, key) {
      const k = Math.floor(x / this.tile) + ',' + Math.floor(z / this.tile) + ',' + key;
      let b = this.tiles.get(k);
      if (!b) this.tiles.set(k, (b = { key, p: [], n: [], uv: [], c: [], i: [] }));
      return b;
    }
    /**
     * Tapered tube through pts (Vector3) with radii; seg sides. UVs in metres (bark ~1.1 m wide, 1.5 m tall).
     * col: THREE.Color tint (multiplies the bark photo).
     */
    tube(pts, radii, seg, col, key) {
      const b = this.buf(pts[0].x, pts[0].z, key || 'b1');
      const o = b.p.length / 3;
      const m = pts.length;
      // first normal: any vector perpendicular to the first tangent, then parallel transport
      _t.subVectors(pts[1], pts[0]).normalize();
      _n.set(0, 0, 1);
      if (Math.abs(_t.z) > 0.9) _n.set(1, 0, 0);
      _n.sub(_q.copy(_t).multiplyScalar(_n.dot(_t))).normalize();
      let len = 0;
      const prevT = new T.Vector3().copy(_t);
      for (let i = 0; i < m; i++) {
        if (i > 0) len += pts[i].distanceTo(pts[i - 1]);
        if (i < m - 1) _t.subVectors(pts[i + 1], pts[i]).normalize();
        else _t.subVectors(pts[i], pts[i - 1]).normalize();
        if (i > 0) {
          // carry the frame along (project the previous normal onto the new cross-section plane)
          _n.sub(_p.copy(_t).multiplyScalar(_n.dot(_t))).normalize();
          prevT.copy(_t);
        }
        _b.crossVectors(_t, _n).normalize();
        const r = radii[i];
        const circ = Math.max(0.25, 2 * Math.PI * r);
        for (let k = 0; k <= seg; k++) {
          const a = (k / seg) * Math.PI * 2;
          const cs = Math.cos(a), sn = Math.sin(a);
          const nx = _n.x * cs + _b.x * sn, ny = _n.y * cs + _b.y * sn, nz = _n.z * cs + _b.z * sn;
          b.p.push(pts[i].x + nx * r, pts[i].y + ny * r, pts[i].z + nz * r);
          b.n.push(nx, ny, nz);
          b.uv.push(((k / seg) * circ) / 1.1, len / 1.5);
          b.c.push(col.r, col.g, col.b);
        }
      }
      const rs = seg + 1;
      for (let i = 0; i < m - 1; i++) {
        for (let k = 0; k < seg; k++) {
          const a = o + i * rs + k, c = a + rs;
          b.i.push(a, c, a + 1, a + 1, c, c + 1);
        }
      }
    }
    build(group) {
      const out = [];
      for (const b of this.tiles.values()) {
        if (!b.i.length) continue;
        const g = new T.BufferGeometry();
        g.setAttribute('position', new T.Float32BufferAttribute(b.p, 3));
        g.setAttribute('normal', new T.Float32BufferAttribute(b.n, 3));
        g.setAttribute('uv', new T.Float32BufferAttribute(b.uv, 2));
        g.setAttribute('color', new T.Float32BufferAttribute(b.c, 3));
        g.setIndex(b.p.length / 3 > 65535 ? new T.Uint32BufferAttribute(b.i, 1) : new T.Uint16BufferAttribute(b.i, 1));
        g.computeBoundingSphere();
        const mesh = new T.Mesh(g, barkMaterial(b.key));
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        group.add(mesh);
        out.push(mesh);
      }
      this.tiles.clear();
      return out;
    }
  }

  /** A bent polyline from p0 along dir (unit), length L, curving by `bend` (vector added along the way). */
  function limb(p0, dir, L, nseg, bend, wobble, r) {
    const pts = [p0.clone()];
    const d = dir.clone();
    const step = L / nseg;
    const cur = p0.clone();
    for (let i = 1; i <= nseg; i++) {
      d.addScaledVector(bend, 1 / nseg);
      if (wobble) d.add(V((r() - 0.5) * wobble, (r() - 0.5) * wobble * 0.5, (r() - 0.5) * wobble));
      d.normalize();
      cur.addScaledVector(d, step);
      pts.push(cur.clone());
    }
    return pts;
  }

  // species presets for broadleaf trees
  const SPECIES = {
    oak: { h: 3.3, r: 0.27, nb: 5, elev: [0.3, 0.75], start: [0.55, 0.9], spread: 2.5, cluster: 1.55, flat: 0.8, cards: 13, tints: ['#699a46', '#74a64c', '#5f8b3e'], bark: 'b1', barkTint: '#d8d0c4', top: 1.2 },
    groveoak: { h: 3.0, r: 0.3, nb: 6, elev: [0.2, 0.65], start: [0.45, 0.85], spread: 3.0, cluster: 1.65, flat: 0.74, cards: 14, tints: ['#5f8c40', '#6b9644', '#56803a', '#759c48'], bark: 'b2', barkTint: '#e4ddd2', top: 1.3, wobble: 0.35 },
    autumn: { h: 3.4, r: 0.27, nb: 5, elev: [0.35, 0.8], start: [0.5, 0.9], spread: 2.3, cluster: 1.5, flat: 0.8, cards: 12, tints: ['#e07a2a', '#cf4a30', '#e6b030', '#c0602a', '#efcf4a'], bark: 'b1', barkTint: '#c8bcb0', top: 1.1, mixTints: true },
    willow: { h: 3.0, r: 0.36, nb: 6, elev: [0.5, 0.9], start: [0.6, 0.95], spread: 2.1, cluster: 1.0, flat: 1.7, cards: 9, tints: ['#8fb25a', '#9aba62'], bark: 'b2', barkTint: '#d6d0c2', top: 1.3, droop: 1.2 },
    poplar: { h: 4.6, r: 0.2, nb: 7, elev: [1.0, 1.35], start: [0.35, 0.95], spread: 1.1, cluster: 0.75, flat: 1.9, cards: 8, tints: ['#6a9a44', '#5f9040'], bark: 'b1', barkTint: '#c8c4b8', top: 1.0 },
    acacia: { h: 3.0, r: 0.2, nb: 4, elev: [0.45, 0.8], start: [0.55, 0.8], spread: 2.7, cluster: 1.95, flat: 0.3, cards: 15, tints: ['#7f9038', '#8a9a40'], bark: 'b1', barkTint: '#bfae98', top: 1.6 },
    olive: { h: 1.6, r: 0.28, nb: 4, elev: [0.4, 0.8], start: [0.75, 0.95], spread: 1.6, cluster: 1.25, flat: 0.75, cards: 11, tints: ['#93a274', '#8a9a6a'], bark: 'b2', barkTint: '#d0ccc4', top: 1.0, wobble: 0.6, bendTrunk: 0.5 },
  };
  HR.TREE_SPECIES = Object.keys(SPECIES);

  /**
   * Broadleaf tree at (x, y, z), size s. B: Bark collector, L: HR.Foliage. Returns the trunk radius (for collisions).
   * o: species name or preset object; opts.cardsMul scales leaf card counts.
   */
  function broadleaf(B, L, x, y, z, s, r, species, opts) {
    const o = typeof species === 'string' ? SPECIES[species] : species;
    const cm = (opts && opts.cardsMul) || 1;
    const H = o.h * s * (0.85 + r() * 0.3);
    const R0 = o.r * s * (0.9 + r() * 0.2);
    const barkC = HR.col(o.barkTint).multiplyScalar(0.85 + r() * 0.25);
    // trunk: slight lean and bends, flared root
    const lean = V((r() - 0.5) * 0.18, 1, (r() - 0.5) * 0.18).normalize();
    const tp = limb(V(x, y - 0.2, z), lean, H + 0.2, 5, V((r() - 0.5) * (o.bendTrunk || 0.15), 0, (r() - 0.5) * (o.bendTrunk || 0.15)), 0.05 + (o.bendTrunk || 0) * 0.4, r);
    const tr = tp.map((_, i) => {
      const f = i / (tp.length - 1);
      return R0 * (1 - 0.45 * f) * (i === 0 ? 1.55 : i === 1 ? 1.12 : 1);
    });
    B.tube(tp, tr, 8, barkC, o.bark);
    const top = tp[tp.length - 1];
    const tintAt = (k) => {
      const list = o.tints;
      const c = HR.col(list[o.mixTints ? Math.floor(r() * list.length) : k % list.length]);
      return c.multiplyScalar(0.85 + r() * 0.25);
    };
    const baseTint = tintAt(Math.floor(r() * 10));
    const clusters = [];
    // main branches
    const nb = o.nb + (r() < 0.5 ? 0 : 1);
    const a0 = r() * Math.PI * 2;
    for (let k = 0; k < nb; k++) {
      const f = o.start[0] + (o.start[1] - o.start[0]) * (k / Math.max(1, nb - 1)) + (r() - 0.5) * 0.08;
      // point on the trunk at height fraction f
      const fi = f * (tp.length - 1);
      const i0 = Math.min(tp.length - 2, Math.floor(fi));
      const p0 = tp[i0].clone().lerp(tp[i0 + 1], fi - i0);
      const az = a0 + (k / nb) * Math.PI * 2 + (r() - 0.5) * 0.9;
      const el = o.elev[0] + (o.elev[1] - o.elev[0]) * r();
      const dir = V(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)).normalize();
      const Lb = o.spread * s * (0.75 + r() * 0.5) * (1.1 - 0.3 * f);
      const bend = V(0, o.droop ? -o.droop * 0.6 : 0.35, 0);
      const bp = limb(p0, dir, Lb, 3, bend, o.wobble || 0.15, r);
      const rb = Math.max(0.035 * s, tr[i0] * (0.5 - 0.1 * r()));
      B.tube(bp, bp.map((_, i) => rb * (1 - 0.7 * (i / (bp.length - 1)))), 6, barkC, o.bark);
      const end = bp[bp.length - 1];
      clusters.push({ c: end, k: 1 });
      // two twigs from the branch with their own leaf clusters
      for (let t = 0; t < 2; t++) {
        const at = bp[1 + t].clone();
        const td = dir.clone().add(V((r() - 0.5) * 1.4, 0.3 + (o.droop ? -0.5 : 0.3), (r() - 0.5) * 1.4)).normalize();
        const tl = Lb * (0.4 + r() * 0.25);
        const tw = limb(at, td, tl, 2, V(0, 0.2, 0), 0.2, r);
        B.tube(tw, tw.map((_, i) => rb * 0.55 * (1 - 0.7 * (i / (tw.length - 1)))), 5, barkC, o.bark);
        clusters.push({ c: tw[tw.length - 1], k: 0.75 });
      }
    }
    clusters.push({ c: top.clone().add(V(0, o.cluster * s * 0.35, 0)), k: o.top || 1 });
    for (const cl of clusters) {
      const rx = o.cluster * s * cl.k * (0.85 + r() * 0.35);
      const ry = rx * o.flat;
      const cen = cl.c.clone();
      if (o.droop) cen.y -= ry * 0.45;
      const tint = o.mixTints ? tintAt(0) : baseTint.clone().multiplyScalar(0.92 + r() * 0.16);
      L.ball(cen, rx, ry, Math.max(4, Math.round(o.cards * cm * cl.k)), tint, r);
    }
    return R0;
  }

  /** Conifer: bark trunk to the top and tiers of branch cards (HR.Foliage.conifer). */
  function conifer(B, L, x, y, z, s, r, o) {
    o = o || {};
    const H = (o.h || 7.6) * s;
    const R0 = (o.r || 0.25) * s;
    const barkC = HR.col(o.barkTint || '#b8a898').multiplyScalar(0.85 + r() * 0.2);
    const tp = limb(V(x, y - 0.2, z), V((r() - 0.5) * 0.04, 1, (r() - 0.5) * 0.04).normalize(), H, 4, V(0, 0, 0), 0.02, r);
    B.tube(tp, tp.map((_, i) => R0 * (1 - 0.75 * (i / (tp.length - 1))) * (i === 0 ? 1.4 : 1)), 7, barkC, o.bark || 'b1');
    L.conifer(x, y + (o.skirt || 0.7) * s, z, H * 0.96, (o.radius || 2.3) * s, o.tint, r, o.snow || 0, o.narrow);
    return R0;
  }

  /** Mediterranean pine (Aleppo-like): tall bending trunk, branches high up with clumps of needles. */
  function umbrellaPine(B, L, x, y, z, s, r) {
    const H = 6.0 * s * (0.85 + r() * 0.3);
    const R0 = 0.24 * s;
    const barkC = HR.col('#c8b8a6').multiplyScalar(0.85 + r() * 0.2);
    const tp = limb(V(x, y - 0.2, z), V((r() - 0.5) * 0.3, 1, (r() - 0.5) * 0.3).normalize(), H, 5, V((r() - 0.5) * 0.4, 0, (r() - 0.5) * 0.4), 0.08, r);
    B.tube(tp, tp.map((_, i) => R0 * (1 - 0.5 * (i / (tp.length - 1))) * (i === 0 ? 1.45 : 1)), 8, barkC, 'b1');
    const tint = HR.col(['#4f6f3a', '#58783e', '#476836'][Math.floor(r() * 3)]);
    const top = tp[tp.length - 1];
    const nb = 5 + Math.floor(r() * 3);
    for (let k = 0; k < nb; k++) {
      const f = 0.6 + 0.4 * (k / nb);
      const fi = f * (tp.length - 1);
      const i0 = Math.min(tp.length - 2, Math.floor(fi));
      const p0 = tp[i0].clone().lerp(tp[i0 + 1], fi - i0);
      const az = (k / nb) * Math.PI * 2 + r();
      const el = 0.35 + r() * 0.5;
      const dir = V(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
      const bp = limb(p0, dir, (1.6 + r() * 1.2) * s, 3, V(0, 0.25, 0), 0.25, r);
      B.tube(bp, bp.map((_, i) => R0 * 0.45 * (1 - 0.7 * (i / (bp.length - 1)))), 5, barkC, 'b1');
      const end = bp[bp.length - 1];
      L.ball(end.clone().add(V(0, 0.25 * s, 0)), (1.1 + r() * 0.4) * s, 0.55 * s, 9, tint.clone().multiplyScalar(0.9 + r() * 0.2), r, 1, 'fir');
    }
    L.ball(top.clone().add(V(0, 0.4 * s, 0)), 1.3 * s, 0.6 * s, 10, tint, r, 1, 'fir');
    return R0;
  }

  HR.Trees = { Bark, barkMaterial, broadleaf, conifer, umbrellaPine, SPECIES };
})(window.HR);
