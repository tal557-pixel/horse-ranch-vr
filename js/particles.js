'use strict';
/* Horse Ranch 3D — small living details drawn as camera-facing sprites in one instanced mesh:
   dust kicked up by hooves (by surface: sand, dirt path, grass, snow), water spray at fords, leaves drifting
   down in the woods, pollen in the meadows, dust motes glinting in the stable light and birds gliding overhead. */
(function (HR) {
  const T = THREE;
  const MAX = 420;

  const VS = `
    attribute vec4 iA; attribute vec4 iB; attribute vec3 iCol;
    uniform vec3 uLight;
    varying vec2 vUv; varying vec4 vCol; varying float vShape; varying float vFlip;
    #include <common>
    #include <fog_pars_vertex>
    void main() {
      vUv = uv;
      vShape = iB.z;
      vFlip = iB.w;
      float lit = step(iB.z, 2.5);                    // shapes above 2.5 glow by themselves
      vCol = vec4(iCol * mix(vec3(1.0), uLight, lit), iB.y);
      vec4 mvPosition = modelViewMatrix * vec4(iA.xyz, 1.0);
      vCol.a *= mix(1.0, smoothstep(0.7, 2.6, -mvPosition.z), step(2.5, iB.z));   // motes right at the eye would be discs
      float c = cos(iB.x), s = sin(iB.x);
      vec2 q = position.xy;
      if (iB.z > 0.5 && iB.z < 1.5) q.x *= iB.w;      // leaves tumble
      mvPosition.xy += vec2(q.x * c - q.y * s, q.x * s + q.y * c) * iA.w;
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`;
  const FS = `
    varying vec2 vUv; varying vec4 vCol; varying float vShape; varying float vFlip;
    #include <common>
    #include <fog_pars_fragment>
    void main() {
      vec2 q = (vUv - 0.5) * 2.0;
      float a;
      vec3 col = vCol.rgb;
      if (vShape < 0.5 || vShape > 2.5) {
        float d = length(q);                                                   // dust: a soft cloud; motes: a small bright dot
        a = vShape < 0.5 ? pow(smoothstep(1.0, 0.0, d), 1.8) : smoothstep(1.0, 0.15, d);
      } else if (vShape < 1.5) {
        float e = q.x * q.x * 3.4 + q.y * q.y * 1.05 + abs(q.x) * 0.5;        // leaf: pointed ellipse with a midrib
        a = smoothstep(1.0, 0.86, e);
        col *= 0.8 + 0.2 * smoothstep(0.0, 0.1, abs(q.x));
      } else {
        float xx = abs(q.x);                                                   // bird: two arched wings
        float arc = (0.5 - xx) * xx * 2.6 * vFlip - 0.12 * vFlip;
        float th = 0.15 * (1.0 - xx * 0.75) + 0.02;
        a = smoothstep(th, th * 0.45, abs(q.y - arc)) * step(xx, 0.96);
        a = max(a, smoothstep(0.2, 0.1, length(q * vec2(2.2, 1.0))));         // body
      }
      a *= vCol.a;
      if (a < 0.004) discard;
      gl_FragColor = vec4(col, a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }`;

  class Particles {
    constructor(scene) {
      const base = new T.PlaneGeometry(1, 1);
      const g = new T.InstancedBufferGeometry();
      g.index = base.index;
      g.setAttribute('position', base.attributes.position);
      g.setAttribute('uv', base.attributes.uv);
      this.a = new Float32Array(MAX * 4);
      this.b = new Float32Array(MAX * 4);
      this.c = new Float32Array(MAX * 3);
      const dyn = (arr, n) => {
        const at = new T.InstancedBufferAttribute(arr, n);
        at.setUsage(T.DynamicDrawUsage);
        return at;
      };
      g.setAttribute('iA', (this.atA = dyn(this.a, 4)));
      g.setAttribute('iB', (this.atB = dyn(this.b, 4)));
      g.setAttribute('iCol', (this.atC = dyn(this.c, 3)));
      g.instanceCount = 0;
      this.geo = g;
      this.light = new T.Color(1, 1, 1);
      this.mat = new T.ShaderMaterial({
        vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, fog: true,
        uniforms: T.UniformsUtils.merge([T.UniformsLib.fog, { uLight: { value: this.light } }]),
      });
      this.mat.uniforms.uLight.value = this.light;
      this.mesh = new T.Mesh(g, this.mat);
      this.mesh.frustumCulled = false;
      this.mesh.renderOrder = 6;
      scene.add(this.mesh);
      this.list = [];
      this.pool = [];
    }

    get count() {
      return this.list.length;
    }

    /**
     * o: x y z, vx vy vz, life, s0 s1 (size start/end), alpha, r g b, shape (0 puff, 1 leaf, 2 bird, 3 glowing mote),
     * grav, drag, spin, sway, tag. Returns the particle (or null when full).
     */
    emit(o) {
      if (this.list.length >= MAX) return null;
      const p = this.pool.pop() || {};
      p.x = o.x; p.y = o.y; p.z = o.z;
      p.vx = o.vx || 0; p.vy = o.vy || 0; p.vz = o.vz || 0;
      p.age = 0; p.life = o.life || 1;
      p.s0 = o.s0 === undefined ? 0.3 : o.s0; p.s1 = o.s1 === undefined ? p.s0 : o.s1;
      p.alpha = o.alpha === undefined ? 0.5 : o.alpha;
      p.r = o.r; p.g = o.g; p.b = o.b;
      p.shape = o.shape || 0;
      p.grav = o.grav || 0; p.drag = o.drag || 0;
      p.rot = o.rot === undefined ? Math.random() * 6.28 : o.rot; p.spin = o.spin || 0;
      p.sway = o.sway || 0; p.ph = Math.random() * 6.28;
      p.tag = o.tag || 0;
      p.fade = o.fade === undefined ? 0.12 : o.fade;
      p.floor = o.floor === undefined ? -1e9 : o.floor;
      this.list.push(p);
      return p;
    }

    /** Count of live particles with a tag (ambient kinds keep a steady population). */
    tagged(tag) {
      let n = 0;
      for (const p of this.list) if (p.tag === tag) n++;
      return n;
    }

    clear(tag) {
      for (let i = this.list.length - 1; i >= 0; i--) {
        if (tag && this.list[i].tag !== tag) continue;
        this.pool.push(this.list[i]);
        this.list[i] = this.list[this.list.length - 1];
        this.list.pop();
      }
    }

    update(dt, time) {
      const L = this.list, a = this.a, b = this.b, c = this.c;
      for (let i = L.length - 1; i >= 0; i--) {
        const p = L[i];
        p.age += dt;
        if (p.age >= p.life || p.y < p.floor) {
          this.pool.push(p);
          L[i] = L[L.length - 1];
          L.pop();
          continue;
        }
        const k = Math.exp(-p.drag * dt);
        p.vx *= k; p.vz *= k; p.vy = p.vy * k - p.grav * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.sway) {
          p.x += Math.sin(time * 1.7 + p.ph) * p.sway * dt;
          p.z += Math.cos(time * 1.3 + p.ph * 1.7) * p.sway * dt;
        }
        p.rot += p.spin * dt;
      }
      const n = L.length;
      for (let i = 0; i < n; i++) {
        const p = L[i], t = p.age / p.life;
        const i4 = i * 4, i3 = i * 3;
        a[i4] = p.x; a[i4 + 1] = p.y; a[i4 + 2] = p.z;
        a[i4 + 3] = p.s0 + (p.s1 - p.s0) * (p.shape === 0 ? 1 - (1 - t) * (1 - t) : t);
        const fin = Math.min(1, t / p.fade), fout = t > 0.45 ? 1 - (t - 0.45) / 0.55 : 1;
        b[i4] = p.rot;
        b[i4 + 1] = p.alpha * fin * fout * (p.shape === 3 ? 0.55 + 0.45 * Math.sin(time * 3.1 + p.ph * 5) : 1);
        b[i4 + 2] = p.shape;
        b[i4 + 3] = p.shape === 1 ? Math.cos(time * 4.2 + p.ph * 3) : p.shape === 2 ? 0.35 + 0.65 * Math.sin(time * (p.spinF || 7) + p.ph) : 1;
        c[i3] = p.r; c[i3 + 1] = p.g; c[i3 + 2] = p.b;
      }
      this.geo.instanceCount = n;
      if (n) {
        this.atA.needsUpdate = this.atB.needsUpdate = this.atC.needsUpdate = true;
        this.atA.clearUpdateRanges();
        this.atB.clearUpdateRanges();
        this.atC.clearUpdateRanges();
        this.atA.addUpdateRange(0, n * 4);
        this.atB.addUpdateRange(0, n * 4);
        this.atC.addUpdateRange(0, n * 3);
      }
      this.mesh.visible = n > 0;
    }
  }
  HR.Particles = Particles;

  // ================================================================= game side
  const rnd = (a, b) => a + Math.random() * (b - a);
  const DUST = { sand: '#b7a283', snow: '#f2f6fc', grass: '#746c50' };
  const cache = {};
  const rgb = (hex) => cache[hex] || (cache[hex] = HR.col(hex));

  Object.assign(HR.Game.prototype, {
    initParticles() {
      this.parts = new Particles(this.scene);
      this.ambT = 0;
      this.birdsOn = null;
    },

    /** A hoof lands: dust, snow or spray by what is underfoot (speed in m/s). */
    hoofFx(x, z, yaw, leg, speed) {
      const P = this.parts;
      if (!P || speed < 1.2 || HR.Gfx.level === 'low') return;
      const W = this.world;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const front = leg < 2 ? 1 : -1, side = leg % 2 ? 1 : -1;
      const px = x + fx * 0.62 * front + fz * 0.17 * side, pz = z + fz * 0.62 * front - fx * 0.17 * side;
      let surf = W.surfaceAt(px, pz), col = null, amt = 0;
      const fast = HR.clamp((speed - 1.2) / 9, 0, 1);
      if (surf === 'water') {
        const y = W.heightAt(px, pz) + (W.waterAt ? Math.max(0, W.waterAt(px, pz)) : 0);
        const n = 2 + Math.round(fast * 4);
        for (let i = 0; i < n; i++) P.emit({ x: px + rnd(-0.15, 0.15), y: y + 0.05, z: pz + rnd(-0.15, 0.15), vx: rnd(-1.3, 1.3) + fx * speed * 0.25, vy: rnd(1.6, 3.4) + fast * 1.5, vz: rnd(-1.3, 1.3) + fz * speed * 0.25, life: rnd(0.45, 0.8), s0: rnd(0.05, 0.11), s1: 0.03, alpha: 0.8, r: 0.92, g: 0.97, b: 1, grav: 9.8, fade: 0.02, floor: y - 0.05 });
        P.emit({ x: px, y: y + 0.12, z: pz, vx: fx * speed * 0.15, vy: 0.5, vz: fz * speed * 0.15, life: 0.7, s0: 0.3, s1: 1.0 + fast * 0.6, alpha: 0.32, r: 0.9, g: 0.96, b: 1, drag: 1.5 });
        return;
      }
      if (surf === 'hard' || surf === 'ice') return;
      if (W.kind === 'trail') {
        const q = W.nearestPath(px, pz);
        if (q && q.d < (W.def.pathHalf || 1.7) + 0.3 && surf !== 'snow') {
          col = this.pathDust || (this.pathDust = {});
          col = col[W.id] || (col[W.id] = HR.col(W.def.colors.path).lerp(HR.col('#d8ccb8'), 0.35));
          amt = surf === 'sand' ? 1 : 0.75;
        }
      }
      if (!col) {
        col = rgb(DUST[surf] || DUST.grass);
        amt = surf === 'sand' ? 1 : surf === 'snow' ? 0.9 : 0.3;
      }
      amt *= 0.35 + fast * 0.9;
      const y = W.heightAt(px, pz);
      // several soft, overlapping puffs per hoof-fall read as one drifting cloud rather than separate balls
      const n = amt > 0.8 ? 3 : amt > 0.45 ? 2 : Math.random() < amt * 1.6 ? 1 : 0;
      const snow = surf === 'snow';
      for (let i = 0; i < n; i++) {
        const v = snow ? 0.9 + Math.random() * 0.1 : 0.6 + Math.random() * 0.16;
        P.emit({
          x: px + rnd(-0.22, 0.22), y: y + rnd(0.05, 0.18), z: pz + rnd(-0.22, 0.22),
          vx: -fx * speed * 0.1 + rnd(-0.45, 0.45), vy: rnd(0.3, 0.85) * (0.6 + fast), vz: -fz * speed * 0.1 + rnd(-0.45, 0.45),
          life: rnd(1.2, 2.1) * (0.7 + amt * 0.5), s0: rnd(0.24, 0.42), s1: rnd(1.2, 1.9) * (0.6 + amt * 0.6), alpha: (snow ? 0.34 : 0.2) * Math.min(1, 0.45 + amt),
          r: col.r * v, g: col.g * v, b: col.b * v, drag: 1.4, grav: -0.16, spin: rnd(-0.4, 0.4), fade: 0.22,
        });
      }
      // a few clods of sand or turf fly up at speed
      if (fast > 0.45 && surf !== 'snow' && Math.random() < 0.5) {
        P.emit({ x: px, y: y + 0.05, z: pz, vx: -fx * speed * 0.2 + rnd(-0.8, 0.8), vy: rnd(1.5, 3), vz: -fz * speed * 0.2 + rnd(-0.8, 0.8), life: 0.7, s0: rnd(0.035, 0.07), s1: 0.03, alpha: 0.9, r: col.r * 0.55, g: col.g * 0.5, b: col.b * 0.45, grav: 9.8, fade: 0.02, floor: y });
      }
    },

    /** Leaves, pollen, stable motes and birds: a steady, small population around the camera. */
    updateAmbientFx(dt) {
      const P = this.parts;
      if (!P) return;
      const low = HR.Gfx.level === 'low';
      // particles pick up the light of the place (dimmer under a roof)
      const hemi = this.hemi, sun = this.sun;
      P.light.copy(hemi.color).multiplyScalar(hemi.intensity * 0.32 * (1 - 0.45 * (this.indoor || 0))).add(_c.copy(sun.color).multiplyScalar(sun.intensity * 0.3 * (1 - 0.8 * (this.indoor || 0))));
      this.ambT -= dt;
      if (this.ambT <= 0 && !low && this.mode !== 'title') {
        this.ambT = 0.12;
        const cam = this.camera.position, W = this.world;
        const kind = W.kind === 'trail' ? W.def.ambientFx || AMBIENT[W.id] : null;
        if (kind === 'leaves' || kind === 'leaves2') {
          const want = kind === 'leaves' ? 46 : 16;
          const pal = kind === 'leaves' ? ['#d9772a', '#c9482e', '#e3ab33', '#b85f2a', '#e8c64a'] : ['#8fae4e', '#a9b850', '#c9b84a', '#7f9a44'];
          for (let k = P.tagged(1); k < want; k += 6) {
            const a = Math.random() * 6.28, d = 3 + Math.random() * 20;
            const x = cam.x + Math.sin(a) * d, z = cam.z + Math.cos(a) * d;
            const gy = W.heightAt(x, z);
            const c = rgb(pal[Math.floor(Math.random() * pal.length)]);
            P.emit({ x, y: gy + rnd(3, 9), z, vx: rnd(-0.3, 0.3), vy: -rnd(0.55, 1.1), vz: rnd(-0.3, 0.3), life: 9, s0: rnd(0.16, 0.26), alpha: 1, r: c.r, g: c.g, b: c.b, shape: 1, spin: rnd(-2.2, 2.2), sway: rnd(0.4, 1.1), tag: 1, fade: 0.04, floor: gy + 0.04 });
          }
        } else if (kind === 'pollen') {
          for (let k = P.tagged(1); k < 34; k += 8) {
            const a = Math.random() * 6.28, d = 2 + Math.random() * 14;
            const x = cam.x + Math.sin(a) * d, z = cam.z + Math.cos(a) * d;
            P.emit({ x, y: W.heightAt(x, z) + rnd(0.4, 3.2), z, vx: rnd(-0.25, 0.25), vy: rnd(-0.05, 0.12), vz: rnd(-0.25, 0.25), life: rnd(5, 9), s0: rnd(0.03, 0.06), alpha: 0.75, r: 2.2, g: 2.1, b: 1.7, shape: 3, sway: 0.35, tag: 1 });
          }
        }
        // motes in the stable light
        if (this.mapId === 'ranch' && (this.indoor || 0) > 0.35) {
          for (let k = P.tagged(2); k < 46; k += 6) {
            P.emit({ x: rnd(-1.6, 1.6), y: rnd(0.7, 2.9), z: HR.clamp(cam.z + rnd(-7, 7), -9.6, 9.6), vx: rnd(-0.04, 0.04), vy: rnd(-0.03, 0.02), vz: rnd(-0.04, 0.04), life: rnd(5, 10), s0: rnd(0.013, 0.027), alpha: 0.7, r: 2.4, g: 2.05, b: 1.5, shape: 3, sway: 0.05, tag: 2 });
          }
        }
        // birds wheel high above open country
        if ((this.indoor || 0) < 0.2 && P.tagged(3) < (kind === 'none' ? 0 : 6) && Math.random() < 0.3) {
          const a = Math.random() * 6.28, d = 50 + Math.random() * 90;
          const dir = a + Math.PI * (0.5 + rnd(-0.2, 0.2)) * (Math.random() < 0.5 ? 1 : -1), sp = rnd(5, 8);
          const p = P.emit({ x: cam.x + Math.sin(a) * d, y: cam.y + rnd(22, 48), z: cam.z + Math.cos(a) * d, vx: Math.sin(dir) * sp, vy: rnd(-0.1, 0.15), vz: Math.cos(dir) * sp, life: rnd(16, 26), s0: rnd(1.3, 1.9), alpha: 0.9, r: 0.05, g: 0.05, b: 0.06, shape: 2, rot: 0, tag: 3, fade: 0.08 });
          if (p) p.spinF = rnd(5.5, 8.5);
        }
      }
      P.update(dt, this.time);
    },
  });
  const _c = new T.Color();
  // which trails get which drifting things
  const AMBIENT = { autumn: 'leaves', grove: 'leaves2', pine: 'leaves2', meadow: 'pollen', river: 'pollen', vineyard: 'pollen', racetrack: 'pollen', snow: 'none', canyon: 'none' };

  // hooks: per-frame update, a clean slate on every map change
  const upd0 = HR.Game.prototype.update;
  HR.Game.prototype.update = function (dt) {
    upd0.call(this, dt);
    this.updateAmbientFx(dt);
  };
  for (const fn of ['switchToTrail', 'switchToRanch']) {
    const f0 = HR.Game.prototype[fn];
    HR.Game.prototype[fn] = function (a) {
      if (this.parts) this.parts.clear();
      return f0.call(this, a);
    };
  }
})(window.HR);
