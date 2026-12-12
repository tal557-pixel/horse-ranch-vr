'use strict';
/* Horse Ranch 3D — cinematic renderer. The scene is drawn into an HDR buffer with a depth texture; from the
   depth come ambient occlusion (soft contact shadows in corners, under horses, between planks and leaves),
   aerial haze lit by the sun and drifting cloud shadows; then bloom, sun shafts, filmic tone mapping, colour
   grading, vignette and FXAA. Everything is optional by quality level and falls back to direct rendering
   when the device cannot do it (or when the first frame comes out wrong). */
(function (HR) {
  const T = THREE;

  // ================================================================= shaders
  const VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  // with a world-space view ray per pixel (vRay.z = -1 in view space, so position = camera + vRay * depth)
  const VS_RAY = `
    uniform mat3 uCamRot; uniform vec2 uTan;
    varying vec2 vUv; varying vec3 vRay;
    void main() { vUv = uv; vRay = uCamRot * vec3(position.xy * uTan, -1.0); gl_Position = vec4(position.xy, 0.0, 1.0); }`;
  const DEPTH = `
    uniform sampler2D tDepth; uniform vec2 uNF;
    float linZ(float d) { return (uNF.x * uNF.y) / (uNF.y - d * (uNF.y - uNF.x)); }
    float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;

  // ---- ambient occlusion (half resolution): occlusion in .r, linear depth packed in .gb for the blur
  const FS_AO = `
    varying vec2 vUv;
    ${DEPTH}
    uniform vec2 uInvP; uniform vec2 uTexel; uniform float uRadius; uniform float uProj; uniform float uAspect; uniform float uIntensity;
    vec3 vpos(vec2 uv, float z) { return vec3((uv * 2.0 - 1.0) * uInvP * z, -z); }
    void main() {
      float d = texture2D(tDepth, vUv).x;
      if (d >= 0.99999) { gl_FragColor = vec4(1.0); return; }
      float z = linZ(d);
      vec3 p = vpos(vUv, z);
      // surface normal from depth, taking the nearer neighbour on each axis (clean at silhouettes)
      vec2 dx = vec2(uTexel.x, 0.0), dy = vec2(0.0, uTexel.y);
      float zl = linZ(texture2D(tDepth, vUv - dx).x), zr = linZ(texture2D(tDepth, vUv + dx).x);
      float zd = linZ(texture2D(tDepth, vUv - dy).x), zu = linZ(texture2D(tDepth, vUv + dy).x);
      vec3 ddx = abs(zl - z) < abs(zr - z) ? p - vpos(vUv - dx, zl) : vpos(vUv + dx, zr) - p;
      vec3 ddy = abs(zd - z) < abs(zu - z) ? p - vpos(vUv - dy, zd) : vpos(vUv + dy, zu) - p;
      vec3 n = normalize(cross(ddx, ddy));
      float rad = uRadius * (1.0 + z * 0.03);
      float ruv = clamp(rad * uProj / z, 3.0 * uTexel.y, 0.11);
      float a0 = ign(gl_FragCoord.xy) * 6.2831853;
      float r2 = rad * rad, sum = 0.0;
      for (int i = 0; i < AO_N; i++) {
        float t = (float(i) + 0.5) / float(AO_N);
        float ang = a0 + float(i) * 2.3999632;
        vec2 o = vec2(cos(ang), sin(ang)) * (ruv * sqrt(t));
        o.x /= uAspect;
        vec2 suv = vUv + o;
        float zs = linZ(texture2D(tDepth, suv).x);
        vec3 v = vpos(suv, zs) - p;
        float vv = dot(v, v), vn = dot(v, n);
        float f = max(r2 - vv, 0.0);
        sum += f * f * f * max((vn - 0.012 - 0.004 * z) / (vv + 0.0012), 0.0);
      }
      float ao = max(0.0, 1.0 - sum * uIntensity * 5.0 / (r2 * r2 * r2 * float(AO_N)));
      ao = mix(ao, 1.0, smoothstep(24.0, 48.0, z));
      float zn = clamp(z / uNF.y, 0.0, 0.9999) * 255.0;
      gl_FragColor = vec4(ao, floor(zn) / 255.0, fract(zn), 1.0);
    }`;
  const FS_AOBLUR = `
    varying vec2 vUv;
    uniform sampler2D tAO; uniform vec2 uDir;
    float unz(vec4 c) { return c.g + c.b / 255.0; }
    void main() {
      vec4 c = texture2D(tAO, vUv);
      float zc = unz(c);
      float sum = c.r * 0.227, w = 0.227;
      for (int i = 1; i <= 3; i++) {
        float g = i == 1 ? 0.194 : (i == 2 ? 0.121 : 0.054);
        for (int s = -1; s <= 1; s += 2) {
          vec4 t = texture2D(tAO, vUv + uDir * float(i * s));
          float wz = g * max(0.0, 1.0 - abs(unz(t) - zc) * 22.0 / max(zc, 0.0001));
          sum += t.r * wz;
          w += wz;
        }
      }
      gl_FragColor = vec4(sum / w, c.g, c.b, 1.0);
    }`;

  // ---- bloom: bright parts (half resolution) + the mask for sun shafts in alpha (sky near the sun)
  const FS_PRE = `
    varying vec2 vUv; varying vec3 vRay;
    uniform sampler2D tScene; ${DEPTH}
    uniform vec2 uTexel; uniform float uExposure; uniform float uThreshold; uniform vec3 uSunDir;
    vec3 tap(vec2 o, inout float ws) {
      vec4 s = texture2D(tScene, vUv + o * uTexel);
      vec3 c = min(s.rgb, vec3(24.0)) * mix(1.0, uExposure, clamp(s.a, 0.0, 1.0));
      float w = 1.0 / (1.0 + max(c.r, max(c.g, c.b)));
      ws += w;
      return c * w;
    }
    void main() {
      float ws = 0.0;
      vec3 c = tap(vec2(-1.0, -1.0), ws) + tap(vec2(1.0, -1.0), ws) + tap(vec2(-1.0, 1.0), ws) + tap(vec2(1.0, 1.0), ws);
      c /= ws;
      float l = max(c.r, max(c.g, c.b));
      float soft = clamp(l - uThreshold + 0.25, 0.0, 0.5);
      soft = soft * soft / 1.0;
      float k = max(soft, l - uThreshold) / max(l, 0.0001);
      float sky = step(0.99999, texture2D(tDepth, vUv).x);
      float mu = dot(normalize(vRay), uSunDir);
      gl_FragColor = vec4(c * k, sky * smoothstep(0.93, 0.998, mu));
    }`;
  const FS_DOWN = `
    varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uH;
    void main() {
      vec4 s = texture2D(tSrc, vUv) * 4.0;
      s += texture2D(tSrc, vUv - uH);
      s += texture2D(tSrc, vUv + uH);
      s += texture2D(tSrc, vUv + vec2(uH.x, -uH.y));
      s += texture2D(tSrc, vUv - vec2(uH.x, -uH.y));
      gl_FragColor = s / 8.0;
    }`;
  const FS_UP = `
    varying vec2 vUv; uniform sampler2D tSrc; uniform sampler2D tAdd; uniform vec2 uH;
    void main() {
      vec4 s = texture2D(tSrc, vUv + vec2(-uH.x * 2.0, 0.0));
      s += texture2D(tSrc, vUv + vec2(-uH.x, uH.y)) * 2.0;
      s += texture2D(tSrc, vUv + vec2(0.0, uH.y * 2.0));
      s += texture2D(tSrc, vUv + vec2(uH.x, uH.y)) * 2.0;
      s += texture2D(tSrc, vUv + vec2(uH.x * 2.0, 0.0));
      s += texture2D(tSrc, vUv + vec2(uH.x, -uH.y)) * 2.0;
      s += texture2D(tSrc, vUv + vec2(0.0, -uH.y * 2.0));
      s += texture2D(tSrc, vUv + vec2(-uH.x, -uH.y)) * 2.0;
      gl_FragColor = s / 12.0 + texture2D(tAdd, vUv);
    }`;

  // ---- sun shafts (quarter resolution): march towards the sun through the sky mask
  const FS_RAYS = `
    varying vec2 vUv; uniform sampler2D tPre; uniform vec2 uSun; uniform float uAspect; uniform float uVis;
    void main() {
      vec2 d = uSun - vUv;
      float dist = length(d * vec2(uAspect, 1.0));
      vec2 stp = d * (0.92 / float(RAY_N));
      vec2 uv = vUv;
      float acc = 0.0, w = 1.0, ws = 0.0;
      for (int i = 0; i < RAY_N; i++) {
        acc += texture2D(tPre, uv).a * w;
        ws += w;
        w *= 0.955;
        uv += stp;
      }
      float r = acc / ws * smoothstep(1.25, 0.1, dist) * uVis;
      gl_FragColor = vec4(r, r, r, 1.0);
    }`;

  // ---- composite: occlusion, haze, cloud shadows, bloom, shafts, tone mapping, grading -> sRGB (+ luma in alpha)
  const FS_COMP = `
    varying vec2 vUv; varying vec3 vRay;
    uniform sampler2D tScene; uniform sampler2D tAO; uniform sampler2D tBloom; uniform sampler2D tRays; uniform sampler2D tNoise;
    ${DEPTH}
    uniform vec3 uCamPos; uniform vec3 uSunDir; uniform vec3 uSunCol;
    uniform float uExposure; uniform float uAO; uniform float uBloom; uniform float uRays; uniform float uScatter; uniform float uTime;
    uniform vec4 uMist; uniform vec3 uMistCol; uniform vec4 uCloud; uniform vec4 uRoof; uniform vec4 uGrade; uniform vec3 uTintLo; uniform vec3 uTintHi;
    vec3 fit(vec3 v) { vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
    vec3 aces(vec3 c) {
      const mat3 I = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
      const mat3 O = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
      return clamp(O * fit(I * (c / 0.6)), 0.0, 1.0);
    }
    vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(0.41666)) - 0.055, step(vec3(0.0031308), c)); }
    void main() {
      vec4 s = texture2D(tScene, vUv);
      vec3 col = min(s.rgb, vec3(48.0));
      float alpha = clamp(s.a, 0.0, 1.0);
      float d = texture2D(tDepth, vUv).x;
      vec3 add = vec3(0.0);
      if (d < 0.99999) {
        float z = linZ(d);
        float dist = z * length(vRay);
        vec3 ray = normalize(vRay);
        vec3 wp = uCamPos + vRay * z;
        #ifdef USE_AO
          float ao = texture2D(tAO, vUv).r;
          float lum = dot(col, vec3(0.2126, 0.7152, 0.0722)) * uExposure;
          ao = mix(ao, 1.0, smoothstep(1.0, 3.2, lum));
          col *= mix(1.0, ao, uAO);
        #endif
        #ifdef USE_CLOUDS
          // soft cloud shadows drifting over open ground (not under the stable roof)
          vec2 cuv = wp.xz * uCloud.y + uTime * uCloud.zw;
          float cl = texture2D(tNoise, cuv).r * 0.65 + texture2D(tNoise, cuv * 2.3 + 0.37).g * 0.35;
          float roof = step(uRoof.x, wp.x) * step(wp.x, uRoof.z) * step(uRoof.y, wp.z) * step(wp.z, uRoof.w);
          col *= 1.0 - smoothstep(0.5, 0.7, cl) * uCloud.x * (1.0 - roof) * smoothstep(900.0, 500.0, dist);
        #endif
        // low mist that gathers in hollows
        if (uMist.x > 0.0) {
          float hh = exp(-max(wp.y - uMist.y, 0.0) / uMist.z) + exp(-max(uCamPos.y - uMist.y, 0.0) / uMist.z);
          col = mix(col, uMistCol, (1.0 - exp(-dist * uMist.x * 0.5 * hh)) * uMist.w);
        }
        // haze glows where you look towards the sun
        float mu = max(dot(ray, uSunDir), 0.0);
        add += uSunCol * (uScatter * (1.0 - exp(-dist * 0.0045)) * (0.2 * mu * mu + 0.8 * pow(mu, 10.0)));
      }
      add += texture2D(tBloom, vUv).rgb * uBloom;
      #ifdef USE_RAYS
        add += uSunCol * (texture2D(tRays, vUv).r * uRays);
      #endif
      vec3 tm = aces(col * uExposure + add);
      vec3 a1 = min(add, vec3(1.0));
      vec3 raw = col + a1 * (1.0 - min(col, vec3(1.0)));   // photographed sky: shown as is, glow screened on
      vec3 o = toSRGB(mix(raw, tm, alpha));
      // grade: saturation, contrast, cool shadows / warm lights
      float l = dot(o, vec3(0.299, 0.587, 0.114));
      o = mix(vec3(l), o, uGrade.y);
      o = mix(o, o * o * (3.0 - 2.0 * o), uGrade.x);
      o *= mix(uTintLo, uTintHi, smoothstep(0.1, 0.8, l));
      vec2 q = vUv - 0.5;
      o *= 1.0 - uGrade.w * smoothstep(0.25, 1.05, dot(q, q) * 2.4);
      o += (ign(gl_FragCoord.xy + fract(uTime * 7.31) * 61.0) - 0.5) * (uGrade.z / 255.0);
      o = clamp(o, 0.0, 1.0);
      #ifdef DEBUG_AO
        o = vec3(texture2D(tAO, vUv).r);
      #endif
      gl_FragColor = vec4(o, dot(o, vec3(0.299, 0.587, 0.114)));
    }`;

  // ---- FXAA + a little sharpening, to the screen
  const FS_FXAA = `
    varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uPx; uniform float uSharp;
    void main() {
      vec4 nw = texture2D(tSrc, vUv + vec2(-1.0, -1.0) * uPx), ne = texture2D(tSrc, vUv + vec2(1.0, -1.0) * uPx);
      vec4 sw = texture2D(tSrc, vUv + vec2(-1.0, 1.0) * uPx), se = texture2D(tSrc, vUv + vec2(1.0, 1.0) * uPx);
      vec4 m = texture2D(tSrc, vUv);
      float lMin = min(m.a, min(min(nw.a, ne.a), min(sw.a, se.a))), lMax = max(m.a, max(max(nw.a, ne.a), max(sw.a, se.a)));
      vec3 c = m.rgb;
      if (lMax - lMin > max(0.06, lMax * 0.16)) {
        vec2 dir = vec2(-((nw.a + ne.a) - (sw.a + se.a)), (nw.a + sw.a) - (ne.a + se.a));
        float red = max((nw.a + ne.a + sw.a + se.a) * 0.03125, 0.0078125);
        dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + red), -8.0, 8.0) * uPx;
        vec3 a = 0.5 * (texture2D(tSrc, vUv + dir * (1.0 / 3.0 - 0.5)).rgb + texture2D(tSrc, vUv + dir * (2.0 / 3.0 - 0.5)).rgb);
        vec3 b = a * 0.5 + 0.25 * (texture2D(tSrc, vUv - dir * 0.5).rgb + texture2D(tSrc, vUv + dir * 0.5).rgb);
        float lb = dot(b, vec3(0.299, 0.587, 0.114));
        c = (lb < lMin || lb > lMax) ? a : b;
      } else {
        // flat area: gentle unsharp mask brings back texture detail
        vec3 blur = (nw.rgb + ne.rgb + sw.rgb + se.rgb) * 0.25;
        c = clamp(c + (c - blur) * uSharp, 0.0, 1.0);
      }
      gl_FragColor = vec4(c, 1.0);
    }`;

  // ================================================================= pipeline
  const QUALITY = {
    1: { ao: 7, levels: 3, rays: false },
    2: { ao: 11, levels: 4, rays: true },
    3: { ao: 16, levels: 5, rays: true, rayN: 40 },
  };
  /** Look of a map; lighting presets may override any of these in `fx`. */
  const DEFAULTS = {
    ao: 0.85, aoRadius: 0.6, bloom: 0.5, threshold: 1.05, rays: 0.3, scatter: 0.14,
    mist: [0, 0, 6, 1], mistColor: '#c9d6de', clouds: 0.2, cloudScale: 0.0021, cloudSpeed: [0.0016, 0.0009],
    contrast: 0.18, saturation: 1.07, vignette: 0.24, grain: 1.6, tintLo: '#f6f9ff', tintHi: '#fffaf3', sharp: 0.3,
  };

  class FX {
    constructor(renderer) {
      this.renderer = renderer;
      const ext = renderer.extensions;
      this.supported = !!(renderer.capabilities.isWebGL2 !== false && (ext.has('EXT_color_buffer_half_float') || ext.has('EXT_color_buffer_float')));
      this.failed = false;
      this.tested = false;
      this.tier = 0;
      this.w = this.h = 0;
      this.look = Object.assign({}, DEFAULTS);
      this.mats = null;
      this.rt = null;
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
      g.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
      this.quad = new T.Mesh(g, null);
      this.quad.frustumCulled = false;
      this.qscene = new T.Scene();
      this.qscene.add(this.quad);
      this.qcam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      this.size = new T.Vector2();
      this.v = new T.Vector3();
      // uniforms shared by several passes
      this.U = {
        uNF: { value: new T.Vector2(0.1, 800) }, uInvP: { value: new T.Vector2(1, 1) }, uTan: { value: new T.Vector2(1, 1) },
        uCamRot: { value: new T.Matrix3() }, uCamPos: { value: new T.Vector3() }, uSunDir: { value: new T.Vector3(0, 1, 0) },
        uSunCol: { value: new T.Color(1, 1, 1) }, uExposure: { value: 1 }, uTime: { value: 0 }, uAspect: { value: 1 },
      };
    }

    get usable() {
      return this.supported && !this.failed;
    }

    /** tier: 0 off, 1 standard (occlusion, bloom, grading), 2 full (finer occlusion, wider bloom, sun shafts). */
    setTier(tier) {
      tier = this.usable ? tier : 0;
      if (tier === this.tier) return;
      this.tier = tier;
      this.disposeMaterials();
      if (tier > 0) this.build();
      else this.disposeTargets();
    }

    /** Map look: defaults + the map's own overrides. */
    setLook(o) {
      this.look = Object.assign({}, DEFAULTS, o || {});
      if (this.mats) this.applyLook();
    }

    build() {
      const Q = QUALITY[this.tier], U = this.U;
      const mk = (fs, uniforms, defines, vs) =>
        new T.ShaderMaterial({ vertexShader: vs || VS, fragmentShader: fs, uniforms, defines: defines || {}, depthTest: false, depthWrite: false, toneMapped: false, fog: false, blending: T.NoBlending });
      const noise = HR.Photo && HR.Photo.noise ? HR.Photo.noise() : null;
      const cdef = { USE_AO: 1 };
      if (Q.rays) cdef.USE_RAYS = 1;
      if (noise) cdef.USE_CLOUDS = 1;
      if (this.debug === 'ao') cdef.DEBUG_AO = 1;
      this.mats = {
        ao: mk(FS_AO, { tDepth: { value: null }, uNF: U.uNF, uInvP: U.uInvP, uTexel: { value: new T.Vector2() }, uRadius: { value: 0.55 }, uProj: { value: 1 }, uAspect: U.uAspect, uIntensity: { value: 1 } }, { AO_N: Q.ao }),
        blur: mk(FS_AOBLUR, { tAO: { value: null }, uDir: { value: new T.Vector2() } }),
        pre: mk(FS_PRE, { tScene: { value: null }, tDepth: { value: null }, uNF: U.uNF, uTexel: { value: new T.Vector2() }, uExposure: U.uExposure, uThreshold: { value: 1 }, uSunDir: U.uSunDir, uCamRot: U.uCamRot, uTan: U.uTan }, null, VS_RAY),
        down: mk(FS_DOWN, { tSrc: { value: null }, uH: { value: new T.Vector2() } }),
        up: mk(FS_UP, { tSrc: { value: null }, tAdd: { value: null }, uH: { value: new T.Vector2() } }),
        rays: mk(FS_RAYS, { tPre: { value: null }, uSun: { value: new T.Vector2(0.5, 0.5) }, uAspect: U.uAspect, uVis: { value: 0 } }, { RAY_N: Q.rayN || 26 }),
        comp: mk(FS_COMP, {
          tScene: { value: null }, tDepth: { value: null }, tAO: { value: null }, tBloom: { value: null }, tRays: { value: null }, tNoise: { value: noise },
          uNF: U.uNF, uCamPos: U.uCamPos, uSunDir: U.uSunDir, uSunCol: U.uSunCol, uExposure: U.uExposure, uTime: U.uTime, uCamRot: U.uCamRot, uTan: U.uTan,
          uAO: { value: 0.8 }, uBloom: { value: 0.5 }, uRays: { value: 0.5 }, uScatter: { value: 0.2 },
          uMist: { value: new T.Vector4(0, 0, 6, 1) }, uMistCol: { value: new T.Color() }, uCloud: { value: new T.Vector4(0, 0.002, 0.001, 0.001) },
          uRoof: { value: new T.Vector4(1, 1, 0, 0) }, uGrade: { value: new T.Vector4(0.2, 1.1, 1.5, 0.25) }, uTintLo: { value: new T.Color(1, 1, 1) }, uTintHi: { value: new T.Color(1, 1, 1) },
        }, cdef, VS_RAY),
        fxaa: mk(FS_FXAA, { tSrc: { value: null }, uPx: { value: new T.Vector2() }, uSharp: { value: 0.3 } }),
      };
      this.applyLook();
      this.w = this.h = 0; // (re)create the buffers at the next frame
    }

    applyLook() {
      const L = this.look, M = this.mats;
      M.ao.uniforms.uRadius.value = L.aoRadius;
      M.pre.uniforms.uThreshold.value = L.threshold;
      const C = M.comp.uniforms;
      C.uAO.value = L.ao;
      C.uBloom.value = L.bloom;
      C.uRays.value = L.rays;
      C.uScatter.value = L.scatter;
      C.uMist.value.set(L.mist[0], L.mist[1], L.mist[2], L.mist[3] === undefined ? 1 : L.mist[3]);
      C.uMistCol.value.copy(HR.col(L.mistColor));
      C.uCloud.value.set(L.clouds, L.cloudScale, L.cloudSpeed[0], L.cloudSpeed[1]);
      const r = L.roof || [1, 1, 0, 0];
      C.uRoof.value.set(r[0], r[1], r[2], r[3]);
      C.uGrade.value.set(L.contrast, L.saturation, L.grain, L.vignette);
      C.uTintLo.value.copy(HR.col(L.tintLo));
      C.uTintHi.value.copy(HR.col(L.tintHi));
      M.fxaa.uniforms.uSharp.value = L.sharp;
    }

    setSize(w, h) {
      w = Math.max(8, Math.floor(w));
      h = Math.max(8, Math.floor(h));
      if (w === this.w && h === this.h && this.rt) return;
      this.w = w;
      this.h = h;
      this.disposeTargets();
      if (!this.tier) return;
      const Q = QUALITY[this.tier];
      const mk = (ww, hh, type, depth) => {
        const o = { type, format: T.RGBAFormat, minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: !!depth, stencilBuffer: false, generateMipmaps: false };
        const rt = new T.WebGLRenderTarget(Math.max(2, Math.round(ww)), Math.max(2, Math.round(hh)), o);
        if (depth) {
          rt.depthTexture = new T.DepthTexture(rt.width, rt.height, T.UnsignedIntType);
          rt.depthTexture.minFilter = rt.depthTexture.magFilter = T.NearestFilter;
        }
        return rt;
      };
      const HF = T.HalfFloatType, U8 = T.UnsignedByteType;
      const R = (this.rt = { scene: mk(w, h, HF, true), ldr: mk(w, h, U8), aoA: mk(w / 2, h / 2, U8), aoB: mk(w / 2, h / 2, U8), pre: mk(w / 2, h / 2, HF), down: [], up: [] });
      for (let i = 0; i < Q.levels; i++) R.down.push(mk(w / (4 << i), h / (4 << i), HF));
      for (let i = 0; i < Q.levels - 1; i++) R.up.push(mk(w / (4 << i), h / (4 << i), HF));
      if (Q.rays) R.rays = mk(w / 4, h / 4, U8);
    }

    disposeTargets() {
      const R = this.rt;
      if (!R) return;
      for (const t of [R.scene, R.ldr, R.aoA, R.aoB, R.pre, R.rays, ...R.down, ...R.up]) {
        if (!t) continue;
        if (t.depthTexture) t.depthTexture.dispose();
        t.dispose();
      }
      this.rt = null;
    }

    disposeMaterials() {
      if (this.mats) for (const k in this.mats) this.mats[k].dispose();
      this.mats = null;
    }

    pass(mat, target) {
      this.quad.material = mat;
      this.renderer.setRenderTarget(target);
      this.renderer.render(this.qscene, this.qcam);
    }

    /**
     * Draws a frame. p: { sunDir (world, towards the sun), sunColor, exposure, time }.
     * Returns false when the pipeline is not available (the caller renders directly).
     */
    render(scene, camera, p) {
      if (!this.tier || !this.usable) return false;
      const r = this.renderer;
      if (!this.tested) {
        // start the self-test from a clean slate (errors left over from start-up are not ours)
        const gl = r.getContext();
        for (let i = 0; i < 8 && gl.getError() !== gl.NO_ERROR; i++);
      }
      r.getDrawingBufferSize(this.size);
      this.setSize(this.size.x, this.size.y);
      const R = this.rt, M = this.mats, U = this.U, Q = QUALITY[this.tier];
      const w = this.w, h = this.h;

      r.setRenderTarget(R.scene);
      r.render(scene, camera);

      const pe = camera.projectionMatrix.elements;
      U.uNF.value.set(camera.near, camera.far);
      U.uInvP.value.set(1 / pe[0], 1 / pe[5]);
      U.uTan.value.set(1 / pe[0], 1 / pe[5]);
      U.uCamRot.value.setFromMatrix4(camera.matrixWorld);
      U.uCamPos.value.setFromMatrixPosition(camera.matrixWorld);
      U.uSunDir.value.copy(p.sunDir).normalize();
      U.uSunCol.value.copy(p.sunColor);
      U.uExposure.value = p.exposure;
      U.uTime.value = p.time;
      U.uAspect.value = w / h;
      const depth = R.scene.depthTexture, color = R.scene.texture;

      // ambient occlusion
      M.ao.uniforms.tDepth.value = depth;
      M.ao.uniforms.uTexel.value.set(1 / w, 1 / h);
      M.ao.uniforms.uProj.value = pe[5] * 0.5;
      this.pass(M.ao, R.aoA);
      M.blur.uniforms.tAO.value = R.aoA.texture;
      M.blur.uniforms.uDir.value.set(1 / R.aoA.width, 0);
      this.pass(M.blur, R.aoB);
      M.blur.uniforms.tAO.value = R.aoB.texture;
      M.blur.uniforms.uDir.value.set(0, 1 / R.aoA.height);
      this.pass(M.blur, R.aoA);

      // bloom
      M.pre.uniforms.tScene.value = color;
      M.pre.uniforms.tDepth.value = depth;
      M.pre.uniforms.uTexel.value.set(1 / w, 1 / h);
      this.pass(M.pre, R.pre);
      let src = R.pre;
      for (let i = 0; i < Q.levels; i++) {
        const dst = R.down[i];
        M.down.uniforms.tSrc.value = src.texture;
        M.down.uniforms.uH.value.set(0.5 / dst.width, 0.5 / dst.height);
        this.pass(M.down, dst);
        src = dst;
      }
      for (let i = Q.levels - 2; i >= 0; i--) {
        const dst = R.up[i];
        M.up.uniforms.tSrc.value = src.texture;
        M.up.uniforms.tAdd.value = R.down[i].texture;
        M.up.uniforms.uH.value.set(0.5 / src.width, 0.5 / src.height);
        this.pass(M.up, dst);
        src = dst;
      }

      // sun shafts: only when the sun is in (or near) the picture
      if (Q.rays) {
        const v = this.v.copy(U.uSunDir.value).transformDirection(camera.matrixWorldInverse);
        let vis = 0;
        if (v.z < -0.03) {
          const nx = (v.x / -v.z) * pe[0], ny = (v.y / -v.z) * pe[5];
          M.rays.uniforms.uSun.value.set(nx * 0.5 + 0.5, ny * 0.5 + 0.5);
          vis = HR.clamp((1.7 - Math.max(Math.abs(nx), Math.abs(ny))) / 0.6, 0, 1) * HR.clamp(-v.z / 0.25, 0, 1);
        }
        M.rays.uniforms.uVis.value = vis;
        M.rays.uniforms.tPre.value = R.pre.texture;
        if (vis > 0 || !this.raysClear) {
          this.pass(M.rays, R.rays);
          this.raysClear = vis <= 0;
        }
      }

      // composite and anti-aliasing
      const C = M.comp.uniforms;
      C.tScene.value = color;
      C.tDepth.value = depth;
      C.tAO.value = R.aoA.texture;
      C.tBloom.value = src.texture;
      C.tRays.value = R.rays ? R.rays.texture : null;
      this.pass(M.comp, R.ldr);
      M.fxaa.uniforms.tSrc.value = R.ldr.texture;
      M.fxaa.uniforms.uPx.value.set(1 / w, 1 / h);
      this.pass(M.fxaa, null);

      if (!this.tested) this.selfTest();
      return !this.failed;
    }

    /** After the first frame: if the picture is black or the GPU reported an error, switch the pipeline off. */
    selfTest() {
      this.tested = true;
      try {
        const gl = this.renderer.getContext();
        const px = new Uint8Array(4);
        let lit = 0;
        for (const [fx, fy] of [[0.5, 0.5], [0.25, 0.3], [0.75, 0.3], [0.3, 0.75], [0.7, 0.8], [0.5, 0.92]]) {
          gl.readPixels(Math.floor(this.w * fx), Math.floor(this.h * fy), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          if (px[0] + px[1] + px[2] > 6) lit++;
        }
        const err = gl.getError();
        if (lit === 0 || (err !== gl.NO_ERROR && err !== gl.CONTEXT_LOST_WEBGL)) this.fail('self-test ' + lit + ' / ' + err);
      } catch (e) {
        this.fail(e);
      }
    }

    fail(why) {
      this.failed = true;
      this.why = String(why);
      this.tier = 0;
      this.disposeMaterials();
      this.disposeTargets();
      this.renderer.setRenderTarget(null);
    }
  }
  HR.FX = FX;
  HR.FX.DEFAULTS = DEFAULTS;
})(window.HR);
