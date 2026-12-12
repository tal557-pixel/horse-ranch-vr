'use strict';
/* Horse Ranch 3D — shared math, noise and geometry helpers */
window.HR = window.HR || {};
(function (HR) {
  const T = THREE;

  HR.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  HR.lerp = (a, b, t) => a + (b - a) * t;
  HR.damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
  HR.smooth = (t) => t * t * (3 - 2 * t);
  HR.invLerp = (a, b, v) => (b === a ? 0 : HR.clamp((v - a) / (b - a), 0, 1));
  HR.moveTowards = (a, b, d) => (Math.abs(b - a) <= d ? b : a + Math.sign(b - a) * d);
  HR.wrapPi = (a) => {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  };
  HR.deg = Math.PI / 180;

  /** Deterministic PRNG (mulberry32). */
  HR.rng = (seed) => {
    let s = seed | 0;
    return () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  HR.hash2 = (x, y, s) => {
    let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 982451653)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };

  /** Smooth value noise in [0,1], tileable with period p (in lattice cells) when p > 0. */
  HR.vnoise = (x, y, s, p) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const w = (a) => (p ? ((a % p) + p) % p : a);
    const a = HR.hash2(w(xi), w(yi), s), b = HR.hash2(w(xi + 1), w(yi), s);
    const c = HR.hash2(w(xi), w(yi + 1), s), d = HR.hash2(w(xi + 1), w(yi + 1), s);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };

  HR.fbm = (x, y, s, oct, p) => {
    let sum = 0, amp = 0.5, norm = 0, f = 1;
    for (let i = 0; i < oct; i++) {
      sum += HR.vnoise(x * f, y * f, s + i * 17, p ? p * f : 0) * amp;
      norm += amp;
      amp *= 0.5;
      f *= 2;
    }
    return sum / norm;
  };

  /** Tileable Worley distance (cell units). */
  HR.cell = (x, y, s, p) => {
    const cx = Math.floor(x), cy = Math.floor(y);
    let best = 9;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const nx = cx + ox, ny = cy + oy;
        const wx = ((nx % p) + p) % p, wy = ((ny % p) + p) % p;
        const fx = nx + HR.hash2(wx, wy, s), fy = ny + HR.hash2(wy, wx, s + 31);
        const dx = x - fx, dy = y - fy;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < best) best = d;
      }
    }
    return best;
  };

  /** Linear-space THREE.Color from an sRGB hex string or number. */
  HR.col = (hex, mul) => {
    const c = new T.Color(hex);
    if (mul !== undefined) c.multiplyScalar(mul);
    return c;
  };

  HR.V = (x, y, z) => new T.Vector3(x, y, z);
  HR.UP = new T.Vector3(0, 1, 0);

  HR.trs = (pos, quat, scale) =>
    new T.Matrix4().compose(pos || new T.Vector3(), quat || new T.Quaternion(), scale || new T.Vector3(1, 1, 1));

  HR.eulerQ = (x, y, z, order) => new T.Quaternion().setFromEuler(new T.Euler(x || 0, y || 0, z || 0, order || 'XYZ'));

  /** Box geometry whose UVs are scaled to world units (texSize metres per texture repeat). */
  HR.boxGeo = (w, h, d, texSize) => {
    const g = new T.BoxGeometry(w, h, d);
    if (texSize) {
      const uv = g.attributes.uv;
      const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
      for (let f = 0; f < 6; f++) {
        for (let i = 0; i < 4; i++) {
          const k = f * 4 + i;
          uv.setXY(k, (uv.getX(k) * dims[f][0]) / texSize, (uv.getY(k) * dims[f][1]) / texSize);
        }
      }
    }
    return g;
  };

  /** Triangular prism (gable end) in the XY plane, extruded along Z by depth. */
  HR.gableGeo = (width, height, depth, texSize) => {
    const hw = width / 2, hd = depth / 2;
    const pos = [
      -hw, 0, hd, hw, 0, hd, 0, height, hd,
      hw, 0, -hd, -hw, 0, -hd, 0, height, -hd,
    ];
    const ts = texSize || 1;
    const uv = [0, 0, width / ts, 0, hw / ts, height / ts, 0, 0, width / ts, 0, hw / ts, height / ts];
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex([0, 1, 2, 3, 4, 5]);
    g.computeVertexNormals();
    return g;
  };

  HR.SOLID_UV = [0.94, 0.94];
  HR.COAT_UV_SCALE = 0.86;

  /**
   * Merge part list into one BufferGeometry.
   * part: { geo, matrix?, color?: THREE.Color, uv?: 'raw'|'coat'|'solid', bone?: int }
   */
  HR.mergeParts = (parts, opts) => {
    const o = opts || {};
    const pos = [], nor = [], uvs = [], cols = [], idx = [], skI = [], skW = [];
    let base = 0;
    for (const p of parts) {
      let g = p.geo.clone();
      if (p.matrix) g.applyMatrix4(p.matrix);
      if (!g.attributes.normal) g.computeVertexNormals();
      const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
      const n = P.count;
      const c = p.color || new T.Color(1, 1, 1);
      for (let i = 0; i < n; i++) {
        pos.push(P.getX(i), P.getY(i), P.getZ(i));
        nor.push(N.getX(i), N.getY(i), N.getZ(i));
        if (p.uv === 'solid' || !U) uvs.push(HR.SOLID_UV[0], HR.SOLID_UV[1]);
        else if (p.uv === 'coat') uvs.push(U.getX(i) * HR.COAT_UV_SCALE, U.getY(i) * HR.COAT_UV_SCALE);
        else uvs.push(U.getX(i), U.getY(i));
        cols.push(c.r, c.g, c.b);
        if (o.skinned) {
          skI.push(p.bone || 0, 0, 0, 0);
          skW.push(1, 0, 0, 0);
        }
      }
      if (g.index) {
        const I = g.index;
        for (let i = 0; i < I.count; i++) idx.push(I.getX(i) + base);
      } else {
        for (let i = 0; i < n; i++) idx.push(i + base);
      }
      base += n;
      g.dispose();
    }
    const out = new T.BufferGeometry();
    out.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    out.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
    out.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
    out.setAttribute('color', new T.Float32BufferAttribute(cols, 3));
    if (o.skinned) {
      out.setAttribute('skinIndex', new T.Uint16BufferAttribute(skI, 4));
      out.setAttribute('skinWeight', new T.Float32BufferAttribute(skW, 4));
    }
    out.setIndex(base > 65535 ? new T.Uint32BufferAttribute(idx, 1) : new T.Uint16BufferAttribute(idx, 1));
    out.computeBoundingSphere();
    out.computeBoundingBox();
    return out;
  };

  /** Collects static props per material key and emits one merged mesh per material. */
  HR.StaticBuilder = class {
    constructor() {
      this.parts = new Map();
    }
    add(key, geo, matrix, color) {
      if (!this.parts.has(key)) this.parts.set(key, []);
      this.parts.get(key).push({ geo, matrix, color, uv: 'raw' });
    }
    box(key, cx, cy, cz, w, h, d, opt) {
      const o = opt || {};
      const g = HR.boxGeo(w, h, d, o.tex || 1);
      const q = o.q || (o.ry ? HR.eulerQ(0, o.ry, 0) : null);
      this.add(key, g, HR.trs(HR.V(cx, cy, cz), q), o.color);
    }
    build(materials, group) {
      const meshes = [];
      for (const [key, list] of this.parts) {
        const geo = HR.mergeParts(list);
        const mesh = new T.Mesh(geo, materials[key]);
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        group.add(mesh);
        meshes.push(mesh);
      }
      return meshes;
    }
  };

  /** Lightweight HTML escaping for dynamic UI strings. */
  HR.esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  HR.storage = {
    get(key, fallback) {
      try {
        const v = window.localStorage.getItem('hr3d.' + key);
        return v === null ? fallback : JSON.parse(v);
      } catch (e) {
        return fallback;
      }
    },
    set(key, value) {
      try {
        window.localStorage.setItem('hr3d.' + key, JSON.stringify(value));
      } catch (e) {
        /* storage unavailable: settings simply do not persist */
      }
    },
  };
})(window.HR);
