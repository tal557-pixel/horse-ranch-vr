'use strict';
/* Horse Ranch 3D — realistic rendering helpers: quality presets, atmospheric sky with clouds (also used
   as image-based lighting), wind-blown grass field, foliage cards for trees, water and normal maps. */
(function (HR) {
  const T = THREE;

  // ================================================================= quality
  const PRESETS = {
    low: { shadows: false, shadowSize: 1024, shadowRange: 16, grass: 3200, grassL: 30, pr: 1.0, lod: 5, shrubs: 18, fx: 0 },
    medium: { shadows: true, shadowSize: 2048, shadowRange: 27, grass: 8000, grassL: 42, pr: 1.5, lod: 8, shrubs: 28, fx: 1 },
    high: { shadows: true, shadowSize: 2048, shadowRange: 38, grass: 14000, grassL: 50, pr: 2.0, lod: 14, shrubs: 38, fx: 2 },
    ultra: { shadows: true, shadowSize: 4096, shadowRange: 46, grass: 22000, grassL: 62, pr: 2.5, lod: 22, shrubs: 52, fx: 3 },
  };
  // 1.8: the cinematic renderer starts at 'medium' – a device that was stepped down to 'low' gets one more try
  if (HR.storage.get('gfxMig', 0) < 18) {
    HR.storage.set('gfxMig', 18);
    if (HR.storage.get('gfx', 'medium') === 'low') HR.storage.set('gfx', 'medium');
  }
  // 1.9: every device starts on the best level once; the automatic quality steps down if it cannot keep up
  if (HR.storage.get('gfxMig', 0) < 19) {
    HR.storage.set('gfxMig', 19);
    HR.storage.set('gfx', 'ultra');
  }
  const saved = HR.storage.get('gfx', 'ultra');

  HR.Gfx = {
    PRESETS,
    LEVELS: ['low', 'medium', 'high', 'ultra'],
    level: PRESETS[saved] ? saved : 'ultra',
    get q() {
      return PRESETS[this.level];
    },
    time: { value: 0 },
    setLevel(l) {
      if (!PRESETS[l]) return;
      this.level = l;
      HR.storage.set('gfx', l);
    },
    tick(dt) {
      this.time.value += dt;
      for (const w of waterMats) w.normalMap.offset.set(this.time.value * 0.012, this.time.value * 0.007);
    },
  };

  // ================================================================= grading in the materials
  // Pictures drawn straight to the screen (VR, and the 'low' level) get their look from the tone mapping itself:
  // ACES, then a gentle grade – a little contrast and colour, cool shadows and warm lights.
  {
    const src = T.ShaderChunk.tonemapping_pars_fragment;
    const re = /vec3 CustomToneMapping\( vec3 color \) \{[^}]*\}/;
    if (re.test(src)) {
      T.ShaderChunk.tonemapping_pars_fragment = src.replace(
        re,
        `vec3 CustomToneMapping( vec3 color ) {
	vec3 c = ACESFilmicToneMapping( color );
	vec3 p = pow( max( c, vec3( 0.0 ) ), vec3( 1.0 / 2.2 ) );
	float l = dot( p, vec3( 0.2126, 0.7152, 0.0722 ) );
	p = mix( vec3( l ), p, 1.08 );
	p = ( p - 0.46 ) * 1.12 + 0.46;
	p *= mix( vec3( 0.965, 0.98, 1.012 ), vec3( 1.012, 0.995, 0.965 ), smoothstep( 0.15, 0.85, l ) );
	return pow( clamp( p, 0.0, 1.0 ), vec3( 2.2 ) );
}`
      );
      HR.Gfx.toneMapping = T.CustomToneMapping;
    } else HR.Gfx.toneMapping = T.ACESFilmicToneMapping;
  }

  /** Give fully transparent pixels the average colour of the opaque ones so mipmaps don't darken edges. */
  HR.Gfx.bleed = function (canvas) {
    const g = canvas.getContext('2d');
    const img = g.getImageData(0, 0, canvas.width, canvas.height);
    const d = img.data;
    let r = 0, gg = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] > 200) {
        r += d[i];
        gg += d[i + 1];
        b += d[i + 2];
        n++;
      }
    }
    if (!n) return canvas;
    r /= n;
    gg /= n;
    b /= n;
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3] / 255;
      if (a < 0.99) {
        d[i] = d[i] * a + r * (1 - a);
        d[i + 1] = d[i + 1] * a + gg * (1 - a);
        d[i + 2] = d[i + 2] * a + b * (1 - a);
      }
    }
    g.putImageData(img, 0, 0);
    return canvas;
  };

  // ================================================================= normal maps
  /** Normal map from the luminance of an image/canvas (treated as height). */
  HR.Gfx.normalFrom = function (src, strength, repeat) {
    const w = src.width, h = src.height;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    g.drawImage(src, 0, 0);
    const inp = g.getImageData(0, 0, w, h).data;
    const out = g.createImageData(w, h);
    const L = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) L[i] = (inp[i * 4] * 0.3 + inp[i * 4 + 1] * 0.59 + inp[i * 4 + 2] * 0.11) / 255;
    const s = strength || 2;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const xl = (x - 1 + w) % w, xr = (x + 1) % w, yu = (y - 1 + h) % h, yd = (y + 1) % h;
        const dx = (L[y * w + xr] - L[y * w + xl]) * s, dy = (L[yd * w + x] - L[yu * w + x]) * s;
        const il = 1 / Math.sqrt(dx * dx + dy * dy + 1);
        const o = (y * w + x) * 4;
        out.data[o] = (-dx * il * 0.5 + 0.5) * 255;
        out.data[o + 1] = (dy * il * 0.5 + 0.5) * 255;
        out.data[o + 2] = (il * 0.5 + 0.5) * 255;
        out.data[o + 3] = 255;
      }
    }
    g.putImageData(out, 0, 0);
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.NoColorSpace;
    t.wrapS = t.wrapT = repeat === false ? T.ClampToEdgeWrapping : T.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  };

  /** Standard (PBR) material built from a colour texture: adds a matching normal map. */
  HR.Gfx.pbr = function (map, opts) {
    const o = opts || {};
    const m = new T.MeshStandardMaterial(Object.assign({ map, roughness: 0.88, metalness: 0 }, o.params || {}));
    if (map && map.image && o.normal !== 0) {
      const n = HR.Gfx.normalFrom(map.image, o.normal || 2.5);
      n.repeat.copy(map.repeat);
      m.normalMap = n;
      m.normalScale.set(o.normalScale || 1, o.normalScale || 1);
    }
    return m;
  };

  // ================================================================= sky
  const SKY_VS = `
    varying vec3 vDir;
    void main() {
      vDir = position;
      vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      gl_Position = p.xyww;
    }`;
  const SKY_FS = `
    uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uGround; uniform vec3 uSunDir; uniform vec3 uSunColor;
    uniform float uCloud; uniform float uTime; uniform float uSunSize; uniform float uDisc;
    uniform sampler2D uPano; uniform float uPanoMode; uniform float uPanoRot; uniform vec3 uPanoTint; uniform float uPanoRows; uniform vec3 uHaze;
    varying vec3 vDir;
    float sh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float sn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(sh(i), sh(i + vec2(1.0, 0.0)), f.x), mix(sh(i + vec2(0.0, 1.0)), sh(i + vec2(1.0, 1.0)), f.x), f.y); }
    float sfbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * sn(p); p = p * 2.07 + 13.1; a *= 0.5; } return s / 0.97; }
    vec3 panoSky(vec3 d) {
      float az = atan(d.x, -d.z);
      float u = fract(0.5 + (az - uPanoRot) / 6.2831853);
      float el = asin(clamp(d.y, -1.0, 1.0));
      float v = (0.5 - el / 3.1415926) / uPanoRows;
      vec3 c = texture2D(uPano, vec2(u, 1.0 - min(v, 0.998))).rgb * uPanoTint;
      // sky-only: below the photo's tree line the colour fades into the map's haze
      if (uPanoMode > 1.5) c = mix(c, uHaze, smoothstep(0.13, 0.035, d.y));
      else c = mix(c, uHaze, smoothstep(-0.06, -0.2, d.y));
      return c;
    }
    void main() {
      vec3 d = normalize(vDir);
      float h = d.y;
      if (uPanoMode > 0.5) {
        // alpha 0 marks the photographed sky for the cinematic renderer (it is shown without tone mapping)
        gl_FragColor = vec4(panoSky(d), 0.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        return;
      }
      vec3 sky = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.48));
      sky = mix(sky, uGround, smoothstep(0.0, -0.12, h));
      float sd = max(dot(d, uSunDir), 0.0);
      sky += uSunColor * (0.1 * pow(sd, 5.0) + 0.3 * pow(sd, 40.0)) * smoothstep(-0.1, 0.05, h);
      sky += uSunColor * uDisc * 24.0 * smoothstep(1.0 - uSunSize, 1.0 - uSunSize * 0.55, sd);
      if (uCloud > 0.0 && h > -0.02) {
        vec2 uv = d.xz / (max(h, 0.0) + 0.1) * 0.55 + uTime * vec2(0.0035, 0.0018);
        float n = sfbm(uv * 1.8);
        float c = smoothstep(1.0 - uCloud, 1.0 - uCloud + 0.3, n) * smoothstep(0.0, 0.16, h);
        float lit = 0.72 + 0.5 * pow(sd, 3.0);
        vec3 cc = mix(uHorizon, vec3(1.0), 0.7) * lit * mix(1.0, 0.78, smoothstep(0.5, 0.95, n));
        sky = mix(sky, cc, c * 0.93);
      }
      gl_FragColor = vec4(sky, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;

  function skyUniforms() {
    return {
      uZenith: { value: new T.Color() },
      uHorizon: { value: new T.Color() },
      uGround: { value: new T.Color() },
      uSunDir: { value: new T.Vector3(0, 1, 0) },
      uSunColor: { value: new T.Color() },
      uCloud: { value: 0.45 },
      uTime: HR.Gfx.time,
      uSunSize: { value: 0.0009 },
      uDisc: { value: 1 },
      uPano: { value: null },
      uPanoMode: { value: 0 },
      uPanoRot: { value: 0 },
      uPanoTint: { value: new T.Color(1, 1, 1) },
      uPanoRows: { value: 1 },
      uHaze: { value: new T.Color() },
    };
  }

  /** Sky dome that follows the camera. set(L) takes a map lighting preset. */
  HR.Gfx.makeSky = function () {
    const U = skyUniforms();
    const mat = new T.ShaderMaterial({ uniforms: U, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: T.BackSide, depthWrite: false, fog: false });
    const mesh = new T.Mesh(new T.SphereGeometry(400, 32, 16), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;
    return {
      mesh,
      uniforms: U,
      set(L) {
        const S = L.skyGfx;
        U.uZenith.value.copy(HR.col(S.zenith));
        U.uHorizon.value.copy(HR.col(S.horizon));
        U.uGround.value.copy(HR.col(S.ground));
        U.uSunColor.value.copy(HR.col(L.sun[0])).multiplyScalar(S.sunGlow || 1);
        U.uSunDir.value.set(L.sun[2][0], L.sun[2][1], L.sun[2][2]).normalize();
        U.uCloud.value = S.cloud;
        U.uDisc.value = S.disc === undefined ? 1 : S.disc;
        // photo sky (HDRI): shown as photographed, without the renderer's tone mapping
        const pano = L.pano && HR.Photo;
        U.uPanoMode.value = pano ? (L.pano.mode === 'full' ? 1 : 2) : 0;
        if (pano) {
          U.uPano.value = HR.Photo.skyTexture();
          U.uPanoRows.value = HR.Photo.sky.skyRows / HR.Photo.sky.skyHeight;
          U.uPanoRot.value = HR.Photo.sunFor(L.sun[2]).rot;
          U.uPanoTint.value.copy(HR.col(L.pano.tint || '#ffffff')).multiplyScalar(L.pano.bright || 1);
          U.uHaze.value.copy(HR.col(L.pano.haze || S.horizon)).convertSRGBToLinear();
        }
        if (mat.toneMapped !== !pano) {
          mat.toneMapped = !pano;
          mat.needsUpdate = true;
        }
      },
    };
  };

  /** Image-based lighting from the same sky (no clouds, no sun disc). */
  let pmrem = null, envRT = null;
  HR.Gfx.envFromSky = function (renderer, sky) {
    if (!pmrem) pmrem = new T.PMREMGenerator(renderer);
    const s = new T.Scene();
    const U = skyUniforms();
    for (const k in U) if (k !== 'uTime') U[k].value = sky.uniforms[k].value.clone ? sky.uniforms[k].value.clone() : sky.uniforms[k].value;
    U.uDisc.value = 0;
    U.uCloud.value = 0;
    const m = new T.Mesh(new T.SphereGeometry(10, 32, 16), new T.ShaderMaterial({ uniforms: U, vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }', fragmentShader: SKY_FS, side: T.BackSide }));
    s.add(m);
    const rt = pmrem.fromScene(s, 0, 0.1, 50);
    m.geometry.dispose();
    m.material.dispose();
    if (envRT) envRT.dispose();
    envRT = rt;
    return rt.texture;
  };

  // ================================================================= distant mountains
  /**
   * Ridged mountain ranges on a ring around a centre: forest-green lower slopes, rock on steep faces,
   * snow above snowLine, and aerial haze that thickens with distance (added as light, like real haze).
   * o: { rIn, rOut, hMin, hMax, center [x, z], base (y), seed, grass, rock, snow (hex), snowLine (m),
   *      haze (hex), hazeNear, hazeFar, scaleAt(angle) -> 0..1, segments }
   */
  HR.Gfx.mountains = function (o) {
    const NA = o.segments || (HR.Gfx.level === 'low' ? 180 : 320), NR = HR.Gfx.level === 'low' ? 10 : 16;
    const cx = (o.center && o.center[0]) || 0, cz = (o.center && o.center[1]) || 0;
    const seed = o.seed || 1;
    const hsh = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453; return s - Math.floor(s); };
    const vn = (x, y) => {
      const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
      const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
      const a = hsh(ix, iy), b = hsh(ix + 1, iy), c = hsh(ix, iy + 1), d = hsh(ix + 1, iy + 1);
      return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
    };
    const ridged = (x, y) => {
      let s = 0, amp = 0.55, f = 1, w = 1;
      for (let k = 0; k < 5; k++) {
        let n = 1 - Math.abs(vn(x * f, y * f) * 2 - 1);
        n = n * n * w;
        w = Math.min(1, n * 1.6 + 0.25);
        s += n * amp;
        amp *= 0.5;
        f *= 2.03;
      }
      return s;
    };
    const P = [], H = [], hz = [];
    const heights = [];
    for (let j = 0; j <= NR; j++) {
      const t = j / NR;
      const r = o.rIn + (o.rOut - o.rIn) * t;
      for (let i = 0; i <= NA; i++) {
        const a = (i / NA) * Math.PI * 2;
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        const big = 0.4 + 0.6 * vn(Math.cos(a) * 2.2 + 11, Math.sin(a) * 2.2 + 5);
        const env = HR.smooth(Math.min(1, t / 0.4)) * (1 - 0.3 * HR.smooth(Math.max(0, (t - 0.75) / 0.25)));
        const rr = ridged(x / 170, z / 170);
        const sc = o.scaleAt ? o.scaleAt(a) : 1;
        const h = (o.hMin + (o.hMax - o.hMin) * big) * env * (0.25 + 0.95 * rr) * sc;
        heights.push(h);
        P.push(cx + x, (o.base || 0) + h, cz + z);
        // thicker haze far away and low down (valleys), thinner on the crests
        const low = 1 - HR.smooth(Math.min(1, h / Math.max(1, o.hMax * 0.55)));
        hz.push(Math.min(0.85, (o.hazeNear || 0.3) + ((o.hazeFar || 0.6) - (o.hazeNear || 0.3)) * t + 0.2 * low));
      }
    }
    const I = [];
    const W = NA + 1;
    for (let j = 0; j < NR; j++) for (let i = 0; i < NA; i++) {
      const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
      I.push(a, b, c, b, d, c);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
    g.setIndex(I);
    g.computeVertexNormals();
    const N = g.attributes.normal;
    const cGrass = HR.col(o.grass || '#3e5a32'), cRock = HR.col(o.rock || '#6d665c'), cSnow = HR.col(o.snow || '#f3f5f8');
    const col = [], tmp = new T.Color();
    for (let k = 0; k < heights.length; k++) {
      const ny = N.getY(k), h = heights[k];
      const x = P[k * 3], z = P[k * 3 + 2];
      const n1 = vn(x / 23, z / 23), n2 = vn(x / 7 + 3, z / 7 + 9);
      const rock = HR.smooth(HR.clamp((0.86 - ny) / 0.16 + (n1 - 0.5) * 0.8 + (h / (o.hMax || 100) - 0.55) * 1.2, 0, 1));
      tmp.copy(cGrass).multiplyScalar(0.75 + 0.5 * n2).lerp(cRock, rock);
      if (o.snowLine !== undefined) {
        const sn = HR.smooth(HR.clamp((h - o.snowLine + (n1 - 0.5) * 30) / 14, 0, 1)) * HR.smooth(HR.clamp((ny - 0.45) / 0.25, 0, 1));
        tmp.lerp(cSnow, sn);
      }
      col.push(tmp.r, tmp.g, tmp.b);
    }
    g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    g.setAttribute('haze', new T.Float32BufferAttribute(hz, 1));
    const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, fog: false });
    const U = { uHazeCol: { value: HR.col(o.haze || '#b8c8d2') } };
    m.userData.U = U;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float haze; varying float vHz;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHz = haze;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uHazeCol; varying float vHz;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= (1.0 - vHz);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uHazeCol * vHz;');
    };
    m.customProgramCacheKey = () => 'hr-mountains-1';
    const mesh = new T.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.name = 'mountains';
    return mesh;
  };

  // ================================================================= grass
  let grassTex = null;
  function grassTexture() {
    if (grassTex) return grassTex;
    if (HR.Photo) {
      // photo-scanned tufts (2 x 2 atlas)
      grassTex = HR.Photo.tex('tufts', 'color', { clamp: true, aniso: 4 });
      grassTex.userData.atlas = true;
      return grassTex;
    }
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    for (let i = 0; i < 70; i++) {
      const x0 = 128 + (Math.random() - 0.5) * 120, w = 3 + Math.random() * 5;
      const hgt = 120 + Math.random() * 130, lean = (Math.random() - 0.5) * 90;
      const l = 120 + Math.random() * 135;
      g.fillStyle = 'rgb(' + Math.round(l * 0.9) + ',' + Math.round(l) + ',' + Math.round(l * 0.8) + ')';
      g.beginPath();
      g.moveTo(x0 - w, 256);
      g.quadraticCurveTo(x0 + lean * 0.3, 256 - hgt * 0.55, x0 + lean, 256 - hgt);
      g.quadraticCurveTo(x0 + lean * 0.3 + w * 0.4, 256 - hgt * 0.5, x0 + w, 256);
      g.closePath();
      g.fill();
    }
    HR.Gfx.bleed(c);
    grassTex = new T.CanvasTexture(c);
    grassTex.colorSpace = T.SRGBColorSpace;
    grassTex.anisotropy = 4;
    return grassTex;
  }

  /**
   * Infinite grass around the camera: instanced crossed cards wrapped into a moving tile,
   * placed on a height texture, thinned by a density mask, swaying in the wind.
   * opts: { base, tip (hex), height, mask (texture), rect [minX, minZ, sizeX, sizeZ], heightTex }
   */
  HR.Gfx.Grass = class {
    constructor(scene) {
      this.scene = scene;
      this.mesh = null;
    }

    build(opts) {
      this.dispose();
      if (!opts) return;
      const q = HR.Gfx.q;
      const n = Math.round(q.grass * (opts.density === undefined ? 1 : opts.density));
      if (n <= 0 || !opts.mask) return;
      const L = q.grassL;
      const base = new T.BufferGeometry();
      const P = [], UV = [], I = [];
      for (let k = 0; k < 2; k++) {
        const a = k * Math.PI * 0.5 + 0.3;
        const cx = Math.cos(a) * 0.42, cz = Math.sin(a) * 0.42;
        const o = P.length / 3;
        const ch = HR.Photo ? 0.46 : 0.55;
        P.push(-cx, 0, -cz, cx, 0, cz, cx, ch, cz, -cx, ch, -cz);
        UV.push(0, 0, 1, 0, 1, 1, 0, 1);
        I.push(o, o + 1, o + 2, o, o + 2, o + 3);
      }
      const g = new T.InstancedBufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
      g.setAttribute('uv', new T.Float32BufferAttribute(UV, 2));
      g.setIndex(I);
      const off = new Float32Array(n * 3), scl = new Float32Array(n * 2);
      const r = HR.rng(77);
      for (let i = 0; i < n; i++) {
        off[i * 3] = r() * L;
        off[i * 3 + 1] = r() * L;
        off[i * 3 + 2] = r();
        scl[i * 2] = (0.55 + r() * 0.75) * (opts.height || 1);
        scl[i * 2 + 1] = 0.7 + r() * 0.6;
      }
      g.setAttribute('aOff', new T.InstancedBufferAttribute(off, 3));
      g.setAttribute('aScl', new T.InstancedBufferAttribute(scl, 2));
      g.instanceCount = n;
      const flat = !opts.heightTex;
      const U = {
        uCam: { value: new T.Vector2() },
        uL: { value: L },
        uTime: HR.Gfx.time,
        uMask: { value: opts.mask },
        uHeight: { value: opts.heightTex || opts.mask },
        uRect: { value: new T.Vector4(...opts.rect) },
        uFlat: { value: flat ? 1 : 0 },
        uBase: { value: HR.col(opts.base) },
        uTip: { value: HR.col(opts.tip) },
      };
      const gtex = grassTexture();
      const atlas = !!gtex.userData.atlas;
      const m = new T.MeshLambertMaterial({ map: gtex, alphaTest: atlas ? 0.42 : 0.5, side: T.DoubleSide });
      m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, U);
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', `#include <common>
            attribute vec3 aOff; attribute vec2 aScl;
            uniform vec2 uCam; uniform float uL; uniform float uTime; uniform sampler2D uMask; uniform sampler2D uHeight;
            uniform vec4 uRect; uniform float uFlat; varying float vGy; varying float vVar;`)
          .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
          .replace('#include <begin_vertex>', `
            vec2 rel = mod(aOff.xy - uCam + 0.5 * uL, uL) - 0.5 * uL;
            vec2 wxz = uCam + rel;
            vec2 muv = (wxz - uRect.xy) / uRect.zw;
            float dens = texture2D(uMask, muv).r;
            float fade = smoothstep(0.5 * uL, 0.5 * uL - 7.0, length(rel));
            float s = step(aOff.z, dens - 0.02) * fade * aScl.x;
            float ang = aOff.z * 37.7;
            vec3 lp = vec3(position.x * aScl.y, position.y, position.z * aScl.y);
            lp = vec3(lp.x * cos(ang) - lp.z * sin(ang), lp.y, lp.x * sin(ang) + lp.z * cos(ang)) * s;
            float w = sin(uTime * 1.7 + wxz.x * 0.33 + wxz.y * 0.21) * 0.6 + sin(uTime * 2.9 + wxz.x * 1.1 + aOff.z * 9.0) * 0.3;
            float bend = uv.y * uv.y * s;
            lp.x += w * 0.13 * bend; lp.z += w * 0.07 * bend;
            float gy = uFlat > 0.5 ? 0.0 : texture2D(uHeight, muv).r;
            vec3 transformed = vec3(wxz.x, gy - 0.04, wxz.y) + lp;
            vGy = uv.y; vVar = fract(aOff.z * 13.7);`)
          .replace('#include <uv_vertex>', atlas ? `#include <uv_vertex>
            float tile = floor(fract(aOff.z * 7.31) * 3.999);
            vMapUv = vec2((uv.x + mod(tile, 2.0)) * 0.5, (uv.y * 0.98 + 1.0 - floor(tile / 2.0)) * 0.5);` : '#include <uv_vertex>');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 uBase; uniform vec3 uTip; varying float vGy; varying float vVar;')
          .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(uBase, uTip, vGy) * (0.82 + 0.36 * vVar);')
          .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
      };
      m.customProgramCacheKey = () => (atlas ? 'hr-grass-2' : 'hr-grass-1');
      const mesh = new T.Mesh(g, m);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.userData.U = U;
      this.scene.add(mesh);
      this.mesh = mesh;
    }

    update(cam) {
      if (this.mesh) this.mesh.userData.U.uCam.value.set(cam.x, cam.z);
    }

    setVisible(v) {
      if (this.mesh) this.mesh.visible = v;
    }

    dispose() {
      if (!this.mesh) return;
      this.scene.remove(this.mesh);
      this.mesh.geometry.dispose();
      this.mesh.material.dispose();
      this.mesh = null;
    }
  };

  /** Density mask painted on a canvas: fn(ctx, toPx) draws black where no grass. */
  HR.Gfx.maskTexture = function (size, draw) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, size, size);
    draw(g);
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.NoColorSpace;
    t.flipY = false;
    t.wrapS = t.wrapT = T.ClampToEdgeWrapping;
    return t;
  };

  // ================================================================= foliage cards
  let atlas = null;
  function foliageAtlas() {
    if (atlas) return atlas;
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 512;
    const g = c.getContext('2d');
    // A: broadleaf cluster (0..512) — photo leaves when available
    const photoLeaves = HR.Photo && HR.Photo.image('leaves');
    if (photoLeaves) g.drawImage(photoLeaves, 0, 0, 512, 512);
    for (let i = 0; i < (photoLeaves ? 0 : 420); i++) {
      const a = Math.random() * Math.PI * 2, r = Math.pow(Math.random(), 0.6) * 215;
      const x = 256 + Math.cos(a) * r, y = 256 + Math.sin(a) * r;
      const l = 110 + (i / 420) * 120 + Math.random() * 30;
      g.save();
      g.translate(x, y);
      g.rotate(Math.random() * Math.PI * 2);
      g.fillStyle = 'rgb(' + Math.round(l * 0.86) + ',' + Math.round(l) + ',' + Math.round(l * 0.78) + ')';
      g.beginPath();
      g.ellipse(0, 0, 9 + Math.random() * 7, 4.5 + Math.random() * 3, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(40,50,30,0.35)';
      g.lineWidth = 1;
      g.stroke();
      g.restore();
    }
    // B: conifer branch (512..1024, 0..256): twig from the left edge with needles
    for (let k = 0; k < 3; k++) {
      const y0 = 128 + (k - 1) * 38;
      g.strokeStyle = 'rgb(90,70,50)';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(512, 128);
      g.lineTo(1010, y0);
      g.stroke();
      for (let i = 0; i < 260; i++) {
        const t = Math.random();
        const x = 512 + t * 498, y = 128 + (y0 - 128) * t;
        const spread = (1 - t) * 70 + 14;
        const l = 90 + Math.random() * 110;
        g.strokeStyle = 'rgb(' + Math.round(l * 0.8) + ',' + Math.round(l) + ',' + Math.round(l * 0.82) + ')';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + 10 + Math.random() * 16, y + (Math.random() < 0.5 ? -1 : 1) * Math.random() * spread);
        g.stroke();
      }
    }
    // C: palm frond (512..1024, 256..512)
    g.strokeStyle = 'rgb(150,140,90)';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(512, 384);
    g.quadraticCurveTo(760, 370, 1015, 400);
    g.stroke();
    for (let i = 0; i < 70; i++) {
      const t = i / 70, x = 520 + t * 490, y = 384 + 16 * t * t;
      const len = 110 * Math.sin(Math.PI * (0.15 + 0.85 * t)) + 12;
      for (const s of [-1, 1]) {
        const l = 120 + Math.random() * 90;
        g.fillStyle = 'rgb(' + Math.round(l * 0.82) + ',' + Math.round(l) + ',' + Math.round(l * 0.7) + ')';
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + 26, y + s * len);
        g.lineTo(x + 12, y + s * len * 0.95);
        g.closePath();
        g.fill();
      }
    }
    HR.Gfx.bleed(c);
    atlas = new T.CanvasTexture(c);
    atlas.colorSpace = T.SRGBColorSpace;
    atlas.anisotropy = 4;
    return atlas;
  }
  const CELL = { leaf: [0, 0, 0.5, 1], fir: [0.5, 0.5, 1, 1], palm: [0.5, 0, 1, 0.5] };

  /** Collects foliage quads (with soft spherical normals) into spatial tiles for culling. */
  HR.Foliage = class {
    constructor(tile) {
      this.tile = tile || 96;
      this.tiles = new Map();
    }
    buf(cx, cz) {
      const k = Math.floor(cx / this.tile) + ',' + Math.floor(cz / this.tile);
      let b = this.tiles.get(k);
      if (!b) this.tiles.set(k, (b = { p: [], n: [], uv: [], c: [], i: [] }));
      return b;
    }
    /** Quad from 4 corners (counter-clockwise), normals pointing away from `centre`. */
    quad(v, centre, cell, col, up) {
      const b = this.buf(centre.x, centre.z);
      const o = b.p.length / 3;
      const C = CELL[cell];
      const uvs = [[C[0], C[1]], [C[2], C[1]], [C[2], C[3]], [C[0], C[3]]];
      for (let k = 0; k < 4; k++) {
        const p = v[k];
        b.p.push(p.x, p.y, p.z);
        let nx = p.x - centre.x, ny = p.y - centre.y + (up || 0), nz = p.z - centre.z;
        const l = Math.hypot(nx, ny, nz) || 1;
        b.n.push(nx / l, ny / l, nz / l);
        b.uv.push(uvs[k][0], uvs[k][1]);
        const cc = Array.isArray(col) ? col[k] : col;
        b.c.push(cc.r, cc.g, cc.b);
      }
      b.i.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    /** Round leafy crown made of cards. */
    ball(c, rx, ry, count, tint, r, vary, cell) {
      const V = HR.V;
      for (let i = 0; i < count; i++) {
        const u = r() * 2 - 1, a = r() * Math.PI * 2;
        const s = Math.sqrt(1 - u * u);
        const dir = V(s * Math.cos(a), u * 0.8 + 0.2, s * Math.sin(a)).normalize();
        const p = V(c.x + dir.x * rx * 0.55, c.y + dir.y * ry * 0.55, c.z + dir.z * rx * 0.55);
        const size = (0.55 + r() * 0.4) * Math.max(rx, ry) * 0.95;
        // card plane roughly facing outward, random roll
        const n = dir.clone().add(V(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(0.8)).normalize();
        let t1 = new T.Vector3(0, 1, 0).cross(n);
        if (t1.lengthSq() < 1e-4) t1.set(1, 0, 0);
        t1.normalize();
        const t2 = n.clone().cross(t1).normalize();
        const roll = r() * Math.PI * 2;
        const e1 = t1.clone().multiplyScalar(Math.cos(roll)).addScaledVector(t2, Math.sin(roll)).multiplyScalar(size * 0.5);
        const e2 = n.clone().cross(e1);
        const k = 0.8 + r() * 0.35 * (vary === undefined ? 1 : vary);
        const col = tint.clone().multiplyScalar(k * (0.85 + 0.25 * (dir.y * 0.5 + 0.5)));
        this.quad([p.clone().sub(e1).sub(e2), p.clone().add(e1).sub(e2), p.clone().add(e1).add(e2), p.clone().sub(e1).add(e2)], c, cell || 'leaf', col, ry * 0.3);
      }
    }
    /** Conifer: tiers of drooping branch cards around the trunk. snow > 0 whitens the tops. */
    conifer(x, y, z, height, radius, tint, r, snow, narrow) {
      const V = HR.V;
      const tiers = Math.max(5, Math.round(height * 1.4));
      const centre = V(x, y + height * 0.5, z);
      for (let t = 0; t < tiers; t++) {
        const f = t / (tiers - 1);
        const hy = y + height * (0.18 + 0.8 * f);
        const rad = radius * (1 - f * 0.88) * (narrow ? 0.7 : 1) + 0.15;
        const nb = Math.max(4, Math.round(7 - f * 2));
        const a0 = r() * Math.PI * 2;
        for (let b = 0; b < nb; b++) {
          const a = a0 + (b / nb) * Math.PI * 2 + (r() - 0.5) * 0.4;
          const dir = V(Math.cos(a), 0, Math.sin(a));
          const side = V(-dir.z, 0, dir.x).multiplyScalar(rad * 0.38);
          const root = V(x, hy + 0.1, z);
          const tip = V(x + dir.x * rad, hy - rad * 0.38, z + dir.z * rad);
          const col0 = tint.clone().multiplyScalar(0.75 + r() * 0.2);
          const col1 = tint.clone().multiplyScalar(0.95 + r() * 0.25);
          if (snow) col1.lerp(new T.Color(0.92, 0.95, 1), snow * (0.5 + 0.5 * f));
          this.quad([root.clone().sub(side), tip.clone().sub(side), tip.clone().add(side), root.clone().add(side)], centre, 'fir', [col0, col1, col1, col0], 0.6);
          // a second, tilted card for volume
          const up = V(0, rad * 0.32, 0);
          this.quad([root.clone().sub(up), tip.clone().sub(up), tip.clone().add(up), root.clone().add(up)], centre, 'fir', [col0, col1, col1, col0], 0.6);
        }
      }
    }
    /** Palm crown: long drooping fronds. */
    palm(top, size, tint, r) {
      const V = HR.V;
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * Math.PI * 2 + r() * 0.4;
        const dir = V(Math.cos(a), 0, Math.sin(a));
        const side = V(-dir.z, 0, dir.x).multiplyScalar(size * 0.42);
        const segs = 3;
        let p = top.clone();
        for (let s = 0; s < segs; s++) {
          const droop = 0.1 + s * 0.35;
          const q = p.clone().addScaledVector(dir, size * 0.85).add(V(0, -droop * size * 0.5 + (s === 0 ? 0.25 * size : 0), 0));
          const u0 = s / segs, u1 = (s + 1) / segs;
          const b = this.buf(top.x, top.z);
          const o = b.p.length / 3;
          const C = CELL.palm;
          const pts = [p.clone().sub(side), q.clone().sub(side), q.clone().add(side), p.clone().add(side)];
          const uvs = [[C[0] + (C[2] - C[0]) * u0, C[1]], [C[0] + (C[2] - C[0]) * u1, C[1]], [C[0] + (C[2] - C[0]) * u1, C[3]], [C[0] + (C[2] - C[0]) * u0, C[3]]];
          const col = tint.clone().multiplyScalar(0.85 + r() * 0.3);
          for (let i = 0; i < 4; i++) {
            b.p.push(pts[i].x, pts[i].y, pts[i].z);
            const n = pts[i].clone().sub(top).add(V(0, 1.2, 0)).normalize();
            b.n.push(n.x, n.y, n.z);
            b.uv.push(uvs[i][0], uvs[i][1]);
            b.c.push(col.r, col.g, col.b);
          }
          b.i.push(o, o + 1, o + 2, o, o + 2, o + 3);
          p = q;
        }
      }
    }
    /** One mesh per tile; leaves cast dappled shadows. */
    build(group) {
      const mat = HR.Foliage.material();
      const meshes = [];
      for (const b of this.tiles.values()) {
        if (!b.i.length) continue;
        const g = new T.BufferGeometry();
        g.setAttribute('position', new T.Float32BufferAttribute(b.p, 3));
        g.setAttribute('normal', new T.Float32BufferAttribute(b.n, 3));
        g.setAttribute('uv', new T.Float32BufferAttribute(b.uv, 2));
        g.setAttribute('color', new T.Float32BufferAttribute(b.c, 3));
        g.setIndex(b.p.length / 3 > 65535 ? new T.Uint32BufferAttribute(b.i, 1) : new T.Uint16BufferAttribute(b.i, 1));
        g.computeBoundingSphere();
        const m = new T.Mesh(g, mat);
        m.castShadow = true;
        m.receiveShadow = true;
        m.customDepthMaterial = HR.Foliage.depthMaterial();
        m.matrixAutoUpdate = false;
        group.add(m);
        meshes.push(m);
      }
      this.tiles.clear();
      return meshes;
    }
  };
  let folMat = null, folDepth = null;
  HR.Foliage.material = () => {
    if (folMat) return folMat;
    folMat = new T.MeshLambertMaterial({ map: foliageAtlas(), vertexColors: true, alphaTest: 0.5, side: T.DoubleSide });
    folMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = HR.Gfx.time;
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat sw = sin(uTime * 1.3 + position.x * 0.21 + position.z * 0.17) * 0.04 + sin(uTime * 2.3 + position.y * 0.9) * 0.02;\ntransformed.xz += sw * smoothstep(1.0, 6.0, position.y - 0.0);');
    };
    folMat.customProgramCacheKey = () => 'hr-foliage-1';
    return folMat;
  };
  HR.Foliage.depthMaterial = () => folDepth || (folDepth = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, map: foliageAtlas(), alphaTest: 0.5, side: T.DoubleSide }));

  // ================================================================= water
  let waterN = null;
  const waterMats = [];
  function waterNormals() {
    if (waterN) return waterN;
    const s = 256;
    const c = document.createElement('canvas');
    c.width = c.height = s;
    const g = c.getContext('2d');
    const img = g.createImageData(s, s);
    const H = (x, y) => {
      let v = 0;
      for (let k = 0; k < 6; k++) {
        const a = k * 1.9 + 0.4, f = 2 + k * 2;
        v += Math.sin(((x * Math.cos(a) + y * Math.sin(a)) / s) * Math.PI * 2 * f + k) / f;
      }
      return v;
    };
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const dx = (H(x + 1, y) - H(x - 1, y)) * 6, dy = (H(x, y + 1) - H(x, y - 1)) * 6;
        const l = 1 / Math.sqrt(dx * dx + dy * dy + 1);
        const o = (y * s + x) * 4;
        img.data[o] = (-dx * l * 0.5 + 0.5) * 255;
        img.data[o + 1] = (dy * l * 0.5 + 0.5) * 255;
        img.data[o + 2] = (l * 0.5 + 0.5) * 255;
        img.data[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    waterN = new T.CanvasTexture(c);
    waterN.colorSpace = T.NoColorSpace;
    waterN.wrapS = waterN.wrapT = T.RepeatWrapping;
    return waterN;
  }
  /**
   * Reflective, gently rippling water surface. repeat = ripples per world unit scale.
   * bed (optional): { tex: terrain height texture, rect: [x0, z0, width, depth], level } — the water then shows its depth:
   * clear over the shallows with the bottom showing through, darker where it is deep, a soft edge and a little foam at the shore.
   */
  HR.Gfx.waterMaterial = function (color, repeat, opacity, bed) {
    const n = waterNormals().clone();
    n.needsUpdate = true;
    n.repeat.set(repeat, repeat);
    const m = new T.MeshStandardMaterial({ color: HR.col(color), roughness: 0.06, metalness: 0.0, normalMap: n, normalScale: new T.Vector2(0.35, 0.35), transparent: true, opacity: opacity || 0.86, depthWrite: false, envMapIntensity: 1.3 });
    if (bed) {
      const base = HR.col(color);
      const U = {
        uBed: { value: bed.tex },
        uBedRect: { value: new T.Vector4(bed.rect[0], bed.rect[1], bed.rect[2], bed.rect[3]) },
        uBedLevel: { value: bed.level },
        uShallow: { value: base.clone().lerp(HR.col(bed.shallow || '#a8d8cc'), 0.5) },
        uDeep: { value: base.clone().multiplyScalar(0.62) },
        uWTime: HR.Gfx.time,
      };
      m.userData.uniforms = U;
      m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, U);
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vWaterW;')
          .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWaterW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        sh.fragmentShader = sh.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
            uniform sampler2D uBed; uniform vec4 uBedRect; uniform float uBedLevel; uniform vec3 uShallow; uniform vec3 uDeep; uniform float uWTime;
            varying vec3 vWaterW;`
          )
          .replace(
            '#include <map_fragment>',
            `{
              vec2 buv = (vWaterW.xz - uBedRect.xy) / uBedRect.zw;
              float wd = max(uBedLevel - texture2D(uBed, clamp(buv, 0.0, 1.0)).r, 0.0);
              // beyond the mapped ground (open sea, the far side of a lake) the water is simply deep
              vec2 bo = abs(buv - 0.5) * 2.0;
              wd = mix(wd, 8.0, smoothstep(0.96, 1.0, max(bo.x, bo.y)));
              float wk = 1.0 - exp(-wd * 0.95);
              diffuseColor.rgb = mix(uShallow, uDeep, wk);
              float shore = smoothstep(0.0, 0.09, wd);
              // small waves lap at the shore: a line of foam that comes and goes
              float lap = 0.5 + 0.5 * sin(uWTime * 1.1 + (vWaterW.x + vWaterW.z) * 0.35 + sin(vWaterW.x * 0.21 - vWaterW.z * 0.17) * 2.0);
              float foam = smoothstep(0.16 + 0.12 * lap, 0.03, wd) * shore * (0.45 + 0.55 * lap);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.95, 0.96), foam * 0.7);
              diffuseColor.a = shore * max(mix(0.3, opacity, smoothstep(0.0, 1.3, wd)), foam * 0.75);
            }`
          )
          .replace(
            '#include <normal_fragment_maps>',
            `{
              // ripples mapped in world space (the surface is level): two layers drifting across each other
              vec2 wuv = vWaterW.xz / 9.0;
              vec3 r1 = texture2D(normalMap, wuv + uWTime * vec2(0.012, 0.007)).xyz * 2.0 - 1.0;
              vec3 r2 = texture2D(normalMap, wuv * 0.43 + vec2(0.31, 0.67) - uWTime * vec2(0.005, 0.009)).xyz * 2.0 - 1.0;
              vec2 rxy = (r1.xy + r2.xy * 0.8) * normalScale;
              vec3 wn = normalize(vec3(rxy.x, 1.0, -rxy.y));
              normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
            }`
          );
      };
      m.customProgramCacheKey = () => 'hr-water-bed-2';
    }
    waterMats.push(m);
    const dispose = m.dispose.bind(m);
    m.dispose = () => {
      const i = waterMats.indexOf(m);
      if (i >= 0) waterMats.splice(i, 1);
      n.dispose();
      dispose();
    };
    return m;
  };
})(window.HR);
