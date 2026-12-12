'use strict';
/* Horse Ranch 3D — photo-scanned assets: ground materials, HDRI sky + lighting, shrub models (HR.PHOTO, CC0). */
(function (HR) {
  const T = THREE;
  const P = HR.PHOTO;
  const V = HR.V;

  // ---------------------------------------------------------------- decode all images once at start-up
  const IMG = {};
  const load = (key, src) =>
    new Promise((res) => {
      const im = new Image();
      im.onload = im.onerror = () => {
        IMG[key] = im;
        res();
      };
      im.src = src;
    });
  const jobs = [];
  for (const k in P.ground) jobs.push(load(k + ':diff', P.ground[k].diff), load(k + ':nor', P.ground[k].nor));
  jobs.push(load('tufts', P.grassTufts), load('sky', P.sky.img), load('ibl', P.sky.ibl), load('leaves', P.leafCluster));
  for (const s in P.shrubs) jobs.push(load('shrub:' + s, P.shrubs[s].tex));
  HR.photoAssets = Promise.all(jobs);

  const cache = {};
  /** Texture for an image key; kind 'color' (sRGB) or 'data'. Cached, repeat-wrapped, mip-mapped. */
  function tex(key, kind, opts) {
    const id = key + '|' + kind;
    if (cache[id]) return cache[id];
    const t = new T.Texture(IMG[key]);
    t.colorSpace = kind === 'color' ? T.SRGBColorSpace : T.NoColorSpace;
    t.wrapS = t.wrapT = (opts && opts.clamp) ? T.ClampToEdgeWrapping : T.RepeatWrapping;
    t.anisotropy = (opts && opts.aniso) || 8;
    if (opts && opts.noMips) {
      t.generateMipmaps = false;
      t.minFilter = T.LinearFilter;
    }
    t.needsUpdate = true;
    cache[id] = t;
    return t;
  }

  // tileable value-noise texture (R, G: fbm at two offsets, B: single octave) — replaces per-pixel noise maths
  let noiseTex = null;
  function noiseTexture() {
    if (noiseTex) return noiseTex;
    const N = 128;
    const d = new Uint8Array(N * N * 4);
    const lat = (seed, f) => {
      const g = new Float32Array(f * f);
      const r = HR.rng(seed);
      for (let i = 0; i < g.length; i++) g[i] = r();
      return (x, y) => {
        const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
        const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
        const at = (a, b) => g[((b % f) + f) % f * f + (((a % f) + f) % f)];
        const a = at(ix, iy), b = at(ix + 1, iy), c = at(ix, iy + 1), e = at(ix + 1, iy + 1);
        return a + (b - a) * ux + (c - a) * uy + (a - b - c + e) * ux * uy;
      };
    };
    const n1 = lat(11, 8), n2 = lat(23, 16), n3 = lat(37, 32), m1 = lat(51, 8), m2 = lat(63, 16), m3 = lat(77, 32), s1 = lat(91, 16);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = (x / N) * 8, v = (y / N) * 8;
      const a = 0.5 * n1(u, v) + 0.3 * n2(u * 2, v * 2) + 0.2 * n3(u * 4, v * 4);
      const b = 0.5 * m1(u, v) + 0.3 * m2(u * 2, v * 2) + 0.2 * m3(u * 4, v * 4);
      const c = s1(u * 2, v * 2);
      const i = (y * N + x) * 4;
      d[i] = Math.round(a * 255);
      d[i + 1] = Math.round(b * 255);
      d[i + 2] = Math.round(c * 255);
      d[i + 3] = 255;
    }
    noiseTex = new T.DataTexture(d, N, N, T.RGBAFormat);
    noiseTex.wrapS = noiseTex.wrapT = T.RepeatWrapping;
    noiseTex.magFilter = T.LinearFilter;
    noiseTex.minFilter = T.LinearMipmapLinearFilter;
    noiseTex.generateMipmaps = true;
    noiseTex.needsUpdate = true;
    return noiseTex;
  }

  // ---------------------------------------------------------------- world-mapped ground material


  /**
   * Ground material mapped in world space (no UVs needed, works on terrain): two photo textures blended by
   * low-frequency noise, the main one sampled twice (rotated) against visible tiling, with matching normals.
   * opts: { a, b, sizeA, sizeB, mix (0..1 share of b), noise (m), mode 'color' | 'detail', detail (0..1),
   *         tint (hex), normalScale, roughness, vertexColors, polygonOffset (k),
   *         shade: [x0, z0, width, depth] — the ground takes baked tree shade over that area; the texture is
   *         set later with material.userData.uniforms.uShade.value = HR.Photo.treeShade(...) }
   * 'detail' keeps the surface colour (vertex colours) and only adds the photo's variation and relief.
   */
  HR.Photo = {};
  HR.Photo.tex = tex;
  HR.Photo.image = (k) => IMG[k];
  HR.Photo.noise = noiseTexture;
  /** Centre (x, z) and radius of the real shadow map: baked tree shade on the ground only shows beyond it. */
  HR.Photo.shadeCenter = { value: new T.Vector3(0, 0, 0) };
  /**
   * Soft shadows of trees baked into a small top-down texture, for trees too far away for the shadow map.
   * spots: [x, z, canopy radius, canopy height]; rect: [x0, z0, width, depth] of the area; sun: direction to the sun.
   */
  HR.Photo.treeShade = function (spots, rect, sun, size) {
    const N = size || 1024, d = new Uint8Array(N * N).fill(255);
    const sl = Math.hypot(sun[0], sun[1], sun[2]) || 1, hl = Math.hypot(sun[0], sun[2]);
    const dx = hl > 1e-4 ? -sun[0] / hl : 0, dz = hl > 1e-4 ? -sun[2] / hl : 1;
    const cot = Math.min(1.7, hl / sl / Math.max(0.2, sun[1] / sl)); // shadow length per metre of height
    const kx = N / rect[2], kz = N / rect[3];
    for (const [x, z, r, h] of spots) {
      const cx = x + dx * h * cot, cz = z + dz * h * cot;
      const a = r * (1 + 0.45 * cot), b = r;
      const i0 = Math.max(1, Math.floor((cx - a - rect[0]) * kx)), i1 = Math.min(N - 2, Math.ceil((cx + a - rect[0]) * kx));
      const j0 = Math.max(1, Math.floor((cz - a - rect[1]) * kz)), j1 = Math.min(N - 2, Math.ceil((cz + a - rect[1]) * kz));
      for (let j = j0; j <= j1; j++) {
        const pz = rect[1] + (j + 0.5) / kz - cz;
        for (let i = i0; i <= i1; i++) {
          const px = rect[0] + (i + 0.5) / kx - cx;
          const u = (px * dx + pz * dz) / a, v = (pz * dx - px * dz) / b;
          const q = u * u + v * v;
          if (q >= 1) continue;
          const f = Math.min(1, (1 - q) * 1.7), k = 1 - 0.46 * f * f * (3 - 2 * f);
          d[j * N + i] = Math.max(118, Math.round(d[j * N + i] * k));
        }
      }
    }
    const t = new T.DataTexture(d, N, N, T.RedFormat);
    t.unpackAlignment = 1;
    t.magFilter = T.LinearFilter;
    t.minFilter = T.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.needsUpdate = true;
    return t;
  };
  let whiteTex = null;
  const white = () => {
    if (!whiteTex) {
      whiteTex = new T.DataTexture(new Uint8Array([255]), 1, 1, T.RedFormat);
      whiteTex.unpackAlignment = 1;
      whiteTex.needsUpdate = true;
    }
    return whiteTex;
  };
  HR.Photo.groundMaterial = function (o) {
    const A = P.ground[o.a], B = P.ground[o.b || o.a];
    const params = { roughness: o.roughness === undefined ? 0.92 : o.roughness, metalness: 0, vertexColors: !!o.vertexColors };
    if (o.polygonOffset) Object.assign(params, { polygonOffset: true, polygonOffsetFactor: -o.polygonOffset, polygonOffsetUnits: -4 * o.polygonOffset });
    const m = new T.MeshStandardMaterial(params);
    // low graphics quality: one sample per texture (no anti-tiling second sample)
    const lite = HR.Gfx.level === 'low';
    m.defines = m.defines || {};
    if (lite) m.defines.HR_LITE = 1;
    if (o.shade) m.defines.HR_SHADE = 1;
    const lin = (c) => new T.Vector3(Math.pow(c[0], 2.2), Math.pow(c[1], 2.2), Math.pow(c[2], 2.2));
    const U = {
      uDA: { value: tex(o.a + ':diff', 'color') },
      uNA: { value: tex(o.a + ':nor', 'data') },
      uDB: { value: tex((o.b || o.a) + ':diff', 'color') },
      uNB: { value: tex((o.b || o.a) + ':nor', 'data') },
      uSizeA: { value: o.sizeA || 3.5 },
      uSizeB: { value: o.sizeB || 4.6 },
      uMix: { value: o.b ? (o.mix === undefined ? 0.5 : o.mix) : 0 },
      uNoise: { value: o.noise || 18 },
      uDetail: { value: o.mode === 'detail' ? (o.detail === undefined ? 0.85 : o.detail) : -1 },
      uAvgA: { value: lin(A.avg) },
      uAvgB: { value: lin(B.avg) },
      uTint: { value: HR.col(o.tint || '#ffffff') },
      uNScale: { value: o.normalScale === undefined ? 1 : o.normalScale },
      uNoiseTex: { value: noiseTexture() },
      uFar: { value: HR.col(o.far || '#ffffff') },
      uFarMix: { value: o.far ? (o.farMix === undefined ? 0.8 : o.farMix) : 0 },
    };
    if (o.shade) {
      U.uShade = { value: white() };
      U.uShadeRect = { value: new T.Vector4(o.shade[0], o.shade[1], o.shade[2], o.shade[3]) };
      U.uShadeC = HR.Photo.shadeCenter;
    }
    m.userData.uniforms = U;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGW; varying vec3 vGN;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvGW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvGN = normalize(mat3(modelMatrix) * objectNormal);');
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform sampler2D uDA; uniform sampler2D uNA; uniform sampler2D uDB; uniform sampler2D uNB;
          uniform float uSizeA; uniform float uSizeB; uniform float uMix; uniform float uNoise; uniform float uDetail;
          uniform vec3 uAvgA; uniform vec3 uAvgB; uniform vec3 uTint; uniform float uNScale; uniform vec3 uFar; uniform float uFarMix;
          uniform sampler2D uNoiseTex;
          #ifdef HR_SHADE
          uniform sampler2D uShade; uniform vec4 uShadeRect; uniform vec3 uShadeC;
          #endif
          varying vec3 vGW; varying vec3 vGN;`
        )
        .replace(
          '#include <map_fragment>',
          `vec2 gp = vec2(vGW.x, -vGW.z);
          vec2 gA = gp / uSizeA;
          vec2 gA2 = mat2(0.8, -0.6, 0.6, 0.8) * gA * 0.71 + 0.37;
          vec2 gB = gp / uSizeB;
          // one noise texture covers 8 x 8 noise cells
          vec4 gNz = texture2D(uNoiseTex, vGW.xz / (uNoise * 8.0));
          vec4 gNz2 = texture2D(uNoiseTex, vGW.xz / (uNoise * 3.44) + 0.31);
          float gN1 = gNz.r;
          float gN2 = gNz2.g;
          float gwA = smoothstep(0.38, 0.62, gN2);
          float gwB = smoothstep(0.5 - 0.12, 0.5 + 0.12, gN1) * uMix;
          #ifdef HR_LITE
          vec3 gcA = texture2D(uDA, gA).rgb;
          #else
          vec3 gcA = mix(texture2D(uDA, gA).rgb, texture2D(uDA, gA2).rgb, gwA);
          #endif
          vec3 gcB = texture2D(uDB, gB).rgb;
          vec3 gc;
          if (uDetail < 0.0) {
            gc = mix(gcA, gcB, gwB) * uTint;
          } else {
            gc = mix(gcA / uAvgA, gcB / uAvgB, gwB);
            gc = mix(vec3(1.0), gc, uDetail) * uTint;
          }
          vec4 gNz3 = texture2D(uNoiseTex, vGW.xz / (uNoise * 20.8) + 0.57);
          gc *= 0.86 + 0.28 * gNz3.b;
          // far away the (unseen) grass blades dominate the colour of a field
          float gfar = smoothstep(9.0, 34.0, distance(vGW, cameraPosition)) * uFarMix;
          gc = mix(gc, uFar * (0.8 + 0.4 * texture2D(uNoiseTex, vGW.xz / 72.0).b), gfar);
          #ifdef HR_SHADE
          {
            // shade of far trees (baked): fades in where the real shadow map ends
            float gsh = texture2D(uShade, (vGW.xz - uShadeRect.xy) / uShadeRect.zw).r;
            float gsk = clamp((distance(vGW.xz, uShadeC.xy) - uShadeC.z * 0.78) / (uShadeC.z * 0.24 + 0.01), 0.0, 1.0);
            gc *= mix(1.0, gsh, gsk);
          }
          #endif
          diffuseColor.rgb *= gc;`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `{
            #ifdef HR_LITE
            vec3 tA = texture2D(uNA, gA).xyz * 2.0 - 1.0;
            #else
            vec3 tA = mix(texture2D(uNA, gA).xyz, texture2D(uNA, gA2).xyz, gwA) * 2.0 - 1.0;
            #endif
            vec3 tB = texture2D(uNB, gB).xyz * 2.0 - 1.0;
            vec3 tn = mix(tA, tB, gwB);
            tn.xy *= uNScale;
            tn = normalize(tn);
            vec3 Ng = normalize(vGN);
            vec3 Tx = normalize(vec3(1.0, 0.0, 0.0) - Ng * Ng.x);
            vec3 Bz = normalize(vec3(0.0, 0.0, -1.0) + Ng * Ng.z);
            vec3 wn = normalize(Tx * tn.x + Bz * tn.y + Ng * tn.z);
            normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
          }`
        );
    };
    const key = 'hr-ground-3' + (lite ? 'l' : '') + (o.shade ? 's' : '');
    m.customProgramCacheKey = () => key;
    return m;
  };

  // ---------------------------------------------------------------- photo sky + image-based lighting
  const SKY = P.sky;
  HR.Photo.sky = SKY;
  HR.Photo.skyTexture = () => tex('sky', 'color', { noMips: true, clamp: false });
  /** Azimuth convention used by the sky shader: az = atan(d.x, -d.z). */
  const azOf = (x, z) => Math.atan2(x, -z);
  const photoAz = (SKY.sunU - 0.5) * Math.PI * 2;
  /** Sun direction for a map: its own azimuth, the photo's elevation. Returns { dir, rot }. */
  HR.Photo.sunFor = function (sunXYZ) {
    const az = azOf(sunXYZ[0], sunXYZ[2]);
    const el = SKY.sunElev;
    const dir = V(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    return { dir, rot: az - photoAz };
  };

  let iblData = null;
  function iblPixels() {
    if (iblData) return iblData;
    const im = IMG.ibl;
    const c = document.createElement('canvas');
    c.width = im.width;
    c.height = im.height;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(im, 0, 0);
    const d = g.getImageData(0, 0, im.width, im.height).data;
    const w = im.width, h = im.height;
    const f = new Float32Array(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      const e = d[i * 4 + 3];
      const s = e ? Math.pow(2, e - 136) : 0; // (mantissa / 256) * 2^(e - 128)
      f[i * 3] = d[i * 4] * s;
      f[i * 3 + 1] = d[i * 4 + 1] * s;
      f[i * 3 + 2] = d[i * 4 + 2] * s;
    }
    iblData = { f, w, h };
    return iblData;
  }
  let pmrem = null, envRT = null;
  /** Prefiltered environment from the HDRI, rotated like the sky and tinted. */
  HR.Photo.environment = function (renderer, rot, tint) {
    const { f, w, h } = iblPixels();
    const tc = HR.col(tint || '#ffffff');
    const data = new Uint16Array(w * h * 4);
    const shift = 0.25 - rot / (Math.PI * 2);
    for (let y = 0; y < h; y++) {
      const sy = h - 1 - y; // DataTexture row 0 = bottom
      for (let x = 0; x < w; x++) {
        let sx = Math.floor((x + 0.5) / w * w + shift * w) % w;
        if (sx < 0) sx += w;
        const si = (sy * w + sx) * 3, di = (y * w + x) * 4;
        data[di] = T.DataUtils.toHalfFloat(f[si] * tc.r);
        data[di + 1] = T.DataUtils.toHalfFloat(f[si + 1] * tc.g);
        data[di + 2] = T.DataUtils.toHalfFloat(f[si + 2] * tc.b);
        data[di + 3] = T.DataUtils.toHalfFloat(1);
      }
    }
    const t = new T.DataTexture(data, w, h, T.RGBAFormat, T.HalfFloatType);
    t.mapping = T.EquirectangularReflectionMapping;
    t.magFilter = t.minFilter = T.LinearFilter;
    t.needsUpdate = true;
    if (!pmrem) pmrem = new T.PMREMGenerator(renderer);
    const rt = pmrem.fromEquirectangular(t);
    t.dispose();
    if (envRT) envRT.dispose();
    envRT = rt;
    return rt.texture;
  };

  // ---------------------------------------------------------------- shrubs (instanced, distance-culled)
  function decode(b64, Type) {
    const bin = atob(b64);
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Type(u8.buffer);
  }
  const shrubGeo = {};
  function shrubGeometry(sp, k) {
    const id = sp + k;
    if (shrubGeo[id]) return shrubGeo[id];
    const v = P.shrubs[sp].variants[k];
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(decode(v.pos, Float32Array), 3));
    g.setAttribute('normal', new T.BufferAttribute(decode(v.nor, Int8Array), 3, true));
    g.setAttribute('uv', new T.BufferAttribute(decode(v.uv, Uint16Array), 2, true));
    g.setAttribute('ao', new T.BufferAttribute(decode(v.ao, Uint8Array), 1, true));
    g.setIndex(new T.BufferAttribute(decode(v.idx, Uint16Array), 1));
    g.computeBoundingSphere();
    shrubGeo[id] = g;
    return g;
  }
  const shrubMats = {};
  function shrubMaterial(sp) {
    if (shrubMats[sp]) return shrubMats[sp];
    const map = tex('shrub:' + sp, 'color', { aniso: 4 });
    map.flipY = true;
    map.wrapS = map.wrapT = T.ClampToEdgeWrapping;
    const m = new T.MeshStandardMaterial({ map, alphaTest: 0.5, side: T.DoubleSide, roughness: 0.75, metalness: 0 });
    const U = { uTime: HR.Gfx.time, uCam: { value: new T.Vector3() }, uRange: { value: 40 }, uTint: { value: new T.Color(1, 1, 1) } };
    m.userData.U = U;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float ao; varying float vAo; uniform float uTime; uniform vec3 uCam; uniform float uRange;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vAo = ao;
          vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          float fadeS = smoothstep(uRange, uRange - 6.0, distance(ip.xz, uCam.xz));
          transformed *= fadeS;
          float sway = sin(uTime * 1.6 + ip.x * 0.7 + ip.z * 0.5) * 0.5 + sin(uTime * 3.1 + ip.x * 2.3) * 0.25;
          transformed.x += sway * 0.035 * position.y * position.y * 6.0;
          transformed.z += sway * 0.02 * position.y * position.y * 6.0;`
        );
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vAo; uniform vec3 uTint;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vAo * uTint;')
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);')
        .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= vAo;');
    };
    m.customProgramCacheKey = () => 'hr-shrub-1';
    const depth = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, map, alphaTest: 0.5 });
    shrubMats[sp] = { m, depth, U };
    return shrubMats[sp];
  }

  /**
   * Shrub field: a list of placements { x, y, z, s (scale), r (yaw), sp ('shrub03'|'shrub04'), k (variant) }.
   * Only the plants near the camera are drawn (one instanced mesh per variant, refilled as the camera moves).
   */
  HR.Photo.Shrubs = class {
    constructor(parent, list, tint) {
      this.parent = parent;
      this.list = list;
      this.tint = HR.col(tint || '#ffffff');
      this.groups = {};
      for (const it of list) {
        const id = it.sp + it.k;
        (this.groups[id] = this.groups[id] || { sp: it.sp, k: it.k, items: [] }).items.push(it);
      }
      this.meshes = [];
      for (const id in this.groups) {
        const G = this.groups[id];
        const mat = shrubMaterial(G.sp);
        const cap = Math.min(G.items.length, 160);
        const mesh = new T.InstancedMesh(shrubGeometry(G.sp, G.k), mat.m, cap);
        mesh.customDepthMaterial = mat.depth;
        mesh.count = 0;
        mesh.frustumCulled = false;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.name = 'shrubs_' + id;
        parent.add(mesh);
        G.mesh = mesh;
        G.cap = cap;
        this.meshes.push(mesh);
      }
      this.last = null;
      this.range = 40;
    }

    update(cam, force) {
      const q = HR.Gfx.q;
      const range = q.shrubs || 40;
      for (const sp in shrubMats) {
        shrubMats[sp].U.uCam.value.copy(cam);
        shrubMats[sp].U.uRange.value = range;
        shrubMats[sp].U.uTint.value.copy(this.tint);
      }
      if (!force && this.last && this.last.distanceToSquared(cam) < 9 && this.range === range) return;
      this.last = (this.last || new T.Vector3()).copy(cam);
      this.range = range;
      const m4 = new T.Matrix4(), qq = new T.Quaternion(), sc = new T.Vector3(), ps = new T.Vector3(), up = new T.Vector3(0, 1, 0);
      const r2 = (range + 4) * (range + 4);
      for (const id in this.groups) {
        const G = this.groups[id];
        let n = 0;
        for (const it of G.items) {
          const dx = it.x - cam.x, dz = it.z - cam.z;
          if (dx * dx + dz * dz > r2 || n >= G.cap) continue;
          qq.setFromAxisAngle(up, it.r);
          m4.compose(ps.set(it.x, it.y, it.z), qq, sc.set(it.s, it.s * (it.sy || 1), it.s));
          G.mesh.setMatrixAt(n++, m4);
        }
        G.mesh.count = n;
        G.mesh.instanceMatrix.needsUpdate = true;
      }
    }

    setShadows(on) {
      for (const m of this.meshes) m.castShadow = on;
    }

    dispose() {
      for (const m of this.meshes) {
        this.parent.remove(m);
        m.dispose();
      }
      this.meshes = [];
    }
  };
  HR.Photo.SHRUB_KINDS = Object.keys(P.shrubs).flatMap((sp) => P.shrubs[sp].variants.map((_, k) => [sp, k]));
  /** Random shrub placement helper: returns an item for position (x, y, z) using rng r. */
  HR.Photo.shrubAt = function (x, y, z, r, scale, kinds) {
    const K = kinds || HR.Photo.SHRUB_KINDS;
    const [sp, k] = K[Math.floor(r() * K.length) % K.length];
    const base = sp === 'shrub04' ? 4.6 : 3.6;
    return { x, y, z, s: (scale || 1) * base * (0.7 + r() * 0.6), sy: 0.85 + r() * 0.3, r: r() * Math.PI * 2, sp, k };
  };
})(window.HR);
