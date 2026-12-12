'use strict';
/* Horse Ranch 3D — virtual reality on Meta Quest (WebXR).
   The headset looks out of the rider's (or walker's) eyes: the camera sits on a rig that follows the horse or the
   walker, the head turns freely. The controllers ride the horse (sticks: reins, steering, pace) and work the menus:
   every panel of the game is mirrored onto a floating board you point at. Comfort: softened gait bounce, a tunnel
   vignette in fast turns, black fades for mounting and map changes. Graphics go straight to the headset (no
   post-processing passes) with multisampling, alpha-to-coverage foliage, glows around lights and an adaptive
   foveation / quality step-down to hold the frame rate. */
(function (HR) {
  const T = THREE;
  const $ = (id) => document.getElementById(id);
  const D2R = Math.PI / 180;
  const LS = HR.storage;
  const S = () => HR.STR[HR.lang];
  const EYE_FOOT = 1.62;
  const VR_URL = 'https://tal557-pixel.github.io/horse-ranch-vr/';
  const _v = new T.Vector3(), _v2 = new T.Vector3(), _v3 = new T.Vector3(), _q = new T.Quaternion(), _m = new T.Matrix4();
  const wrap = (a) => HR.wrapPi(a);
  const dz = (v) => (Math.abs(v) < 0.15 ? 0 : (Math.sign(v) * (Math.abs(v) - 0.15)) / 0.85);
  // panels mirrored into the headset, the first open one wins
  const PANELS = ['help', 'stats', 'tackPanel', 'obsPanel', 'foalPanel', 'charPanel', 'compResults', 'finishPanel', 'trailPanel', 'compPanel', 'netPanel', 'chatPanel', 'menu', 'lungeBox'];
  const COMFORT = ['full', 'light', 'off'];

  /** The APK's own web view cannot do VR; on a Quest it offers to open the game in the headset's browser. */
  const questApp = () => location.protocol === 'file:' && /Quest|Oculus|Pacific/i.test(navigator.userAgent || '');

  const shown = (el) => el && !el.classList.contains('hidden') && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';

  const canvasTex = (w, h) => {
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const tex = new T.CanvasTexture(cv);
    tex.colorSpace = T.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.minFilter = T.LinearFilter;
    tex.generateMipmaps = false;
    return { cv, ctx: cv.getContext('2d'), tex };
  };
  const overlayMat = (map, order) => new T.MeshBasicMaterial({ map, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false, side: T.DoubleSide });
  const roundRect = (g, x, y, w, h, r) => {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  };
  const parseRgba = (s) => {
    const m = s && s.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(/[ ,/]+/).filter(Boolean).map(parseFloat);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const css = (c, k) => 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + c.a * (k === undefined ? 1 : k) + ')';

  // ---------------------------------------------------------------- input: the headset's sticks join the joystick
  {
    const desc = Object.getOwnPropertyDescriptor(HR.Input.prototype, 'move');
    Object.defineProperty(HR.Input.prototype, 'move', {
      configurable: true,
      get() {
        const m = desc.get.call(this);
        const v = this.vr;
        if (!v || this.blocked || (!v.x && !v.y)) return m;
        let x = m.x + v.x, y = m.y + v.y;
        const l = Math.hypot(x, y);
        if (l > 1) {
          x /= l;
          y /= l;
        }
        return { x, y };
      },
    });
  }

  Object.assign(HR.Game.prototype, {
    initXR() {
      const r = this.renderer;
      const X = (this.xr = {
        ok: false, on: false, starting: false, session: null,
        rig: new T.Group(), cam: new T.PerspectiveCamera(70, 1, 0.05, 820),
        yaw: 0, rideYaw: 0, eyeY: null, offset: new T.Vector3(), recenter: 0, frames: 0,
        fade: 1, fadeTo: 0, blink: 0, vig: 0, black: null,
        comfort: COMFORT.includes(LS.get('vrComfort', 'full')) ? LS.get('vrComfort', 'full') : 'full',
        ctrls: [], prev: {}, snap: true, flick: true, hintT: 0,
        acc: 0, n: 0, adaptT: -3, fov: 0.35, scale: HR.clamp(+LS.get('vrScale', 1.15) || 1.15, 0.8, 1.4),
        lastYaw: 0, hudSig: '', hudT: 0, panel: null, mapT: 0,
      });
      this.input.vr = { x: 0, y: 0 };
      X.rig.name = 'xrRig';
      X.rig.visible = false;
      X.rig.add(X.cam);
      this.scene.add(X.rig);
      r.xr.enabled = true;
      r.xr.setReferenceSpaceType('local');
      r.xr.addEventListener('sessionstart', () => this.onXRStart());
      r.xr.addEventListener('sessionend', () => this.onXREnd());

      // controllers: a ray for pointing, a small model in the hand
      const lineGeo = new T.CylinderGeometry(0.0016, 0.0016, 1, 6, 1, true);
      lineGeo.translate(0, 0.5, 0);
      lineGeo.rotateX(-Math.PI / 2);
      // a plain controller: grip and a rounded head with the buttons' face
      const bodyGeo = new T.CapsuleGeometry(0.016, 0.06, 4, 10);
      bodyGeo.rotateX(Math.PI / 2 - 0.55);
      bodyGeo.translate(0, -0.016, 0.03);
      const ringGeo = new T.SphereGeometry(0.03, 16, 10);
      ringGeo.scale(1, 0.42, 1.05);
      ringGeo.translate(0, 0.004, -0.018);
      const darkMat = new T.MeshStandardMaterial({ color: 0x1d2024, roughness: 0.45, metalness: 0.15 });
      for (let i = 0; i < 2; i++) {
        const ray = r.xr.getController(i), grip = r.xr.getControllerGrip(i);
        const c = { i, ray, grip, src: null, hand: null };
        ray.addEventListener('connected', (e) => {
          c.src = e.data;
          c.hand = e.data.handedness;
        });
        ray.addEventListener('disconnected', () => {
          c.src = null;
          c.hand = null;
        });
        c.line = new T.Mesh(lineGeo, new T.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false, fog: false }));
        c.line.visible = false;
        ray.add(c.line);
        c.dot = new T.Mesh(new T.CircleGeometry(0.008, 16), new T.MeshBasicMaterial({ color: 0xffffff, depthTest: false, depthWrite: false, toneMapped: false, fog: false, transparent: true }));
        c.dot.renderOrder = 990;
        c.dot.visible = false;
        X.rig.add(c.dot);
        c.model = new T.Group();
        c.model.add(new T.Mesh(bodyGeo, darkMat), new T.Mesh(ringGeo, darkMat));
        c.model.traverse((o) => (o.castShadow = false));
        grip.add(c.model);
        X.rig.add(ray, grip);
        X.ctrls.push(c);
      }
      this.buildXRHud();
      this.buildXRPanel();
      this.buildXRComfort();
      this.buildHalos();
      this.xrUiInit();
      if (navigator.xr && navigator.xr.isSessionSupported) {
        navigator.xr
          .isSessionSupported('immersive-vr')
          .then((ok) => {
            X.ok = !!ok;
            this.renderVrUi();
          })
          .catch(() => {});
      }
    },

    // ------------------------------------------------------------ entering / leaving
    async enterVR() {
      const X = this.xr;
      if (X.on || X.starting) return;
      if (!navigator.xr) {
        this.hud.toast(S().vrNoQuest, 3);
        return;
      }
      X.starting = true;
      try {
        const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['layers'] });
        this.renderer.xr.setFramebufferScaleFactor(X.scale);
        await this.renderer.xr.setSession(session);
      } catch (e) {
        console.warn('VR:', e);
        this.hud.toast(S().vrFail, 3);
      }
      X.starting = false;
    },

    exitVR() {
      const X = this.xr;
      if (X.on && X.session) X.session.end().catch(() => {});
    },

    onXRStart() {
      const X = this.xr, r = this.renderer;
      X.on = true;
      X.rig.visible = true;
      X.session = r.xr.getSession();
      X.prevLevel = HR.Gfx.level;
      X.prevView = this.view;
      this.view = 'first';
      this.viewK = 0;
      const lv = LS.get('vrGfx', 'high');
      if (HR.Gfx.PRESETS[lv] && lv !== HR.Gfx.level) this.setQuality(lv);
      this.fx.setTier(0);
      this.setFoliageAA(true);
      r.xr.setFoveation(X.fov);
      try {
        const fr = X.session.supportedFrameRates ? Array.from(X.session.supportedFrameRates) : [];
        X.rate = fr.includes(72) ? 72 : X.session.frameRate || 72;
        if (fr.includes(72) && X.session.updateTargetFrameRate) X.session.updateTargetFrameRate(72).catch(() => {});
      } catch (e) {
        X.rate = 72;
      }
      try {
        const space = r.xr.getReferenceSpace();
        if (space && space.addEventListener) space.addEventListener('reset', () => (X.recenter = 2));
      } catch (e) {
        /* no reset events */
      }
      if (this.mode === 'title') this.start();
      if (!this.hud.el.menu.classList.contains('hidden')) this.hud.toggleMenu(false);
      if (this.mode === 'foot') X.yaw = wrap(this.player.heading + Math.PI);
      X.rideYaw = 0;
      X.eyeY = null;
      X.offset.set(0, 0, 0);
      X.recenter = 2;
      X.frames = 0;
      X.fade = 1;
      X.fadeTo = 0;
      X.acc = X.n = 0;
      X.adaptT = -4;
      X.hintT = 9;
      X.hudSig = '';
      this.audio.resume();
      document.body.classList.add('vr');
      this.hud.toast(S().vrWelcome, 2.5);
      this.renderVrUi();
    },

    onXREnd() {
      const X = this.xr;
      X.on = false;
      X.rig.visible = false;
      X.session = null;
      this.input.vr.x = this.input.vr.y = 0;
      this.setFoliageAA(false);
      this.closeXRPanel();
      if (X.prevView) this.view = X.prevView;
      if (X.prevLevel && X.prevLevel !== HR.Gfx.level) this.setQuality(X.prevLevel);
      else this.fx.setTier(HR.Gfx.q.fx);
      document.body.classList.remove('vr');
      this.halos.visible = this.fx.tier === 0;
      this.frameTimes.length = 0;
      this.resTimer = -3;
      this.resize();
      this.renderVrUi();
    },

    /** Foliage edges smoothed by the headset's multisampling (alpha to coverage). */
    setFoliageAA(on) {
      this.scene.traverse((o) => {
        const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
        for (const m of ms) {
          if (!m || !(m.alphaTest > 0) || m.alphaToCoverage === on) continue;
          m.alphaToCoverage = on;
          m.needsUpdate = true;
        }
      });
    },

    /** Waits for a few black frames in the headset, then runs fn (a heavy map build). */
    xrAfterBlack(fn) {
      const X = this.xr;
      X.fade = 1;
      X.fadeTo = 1;
      X.black = { n: 3, fn };
    },

    // ------------------------------------------------------------ frame
    xrFrame() {
      const X = this.xr;
      const now = performance.now();
      let dt = (now - this.last) / 1000;
      this.last = now;
      if (dt > 0.05) dt = 0.05;
      if (dt <= 0) dt = 0.001;
      X.frames++;
      this.xrTrack(dt);
      this.xrInput(dt);
      if (this.net) this.net.update(dt);
      if (!this.paused) this.update(dt);
      this.xrPlaceRig(dt);
      this.xrUpdateUi(dt);
      const r = this.renderer;
      r.info.reset();
      this.halos.visible = true;
      // indoors the eye adapts to the dimmer light (as the cinematic renderer does)
      const ex = r.toneMappingExposure;
      r.toneMappingExposure = ex * (1 + 0.3 * (this.indoor || 0));
      if (HR.Humans) HR.Humans.update(this);
      r.render(this.scene, X.cam);
      r.toneMappingExposure = ex;
      if (X.black && --X.black.n <= 0) {
        const fn = X.black.fn;
        X.black = null;
        fn();
      }
    },

    /** Frame pacing: soften the periphery first (foveation), then step the quality down. */
    xrTrack(dt) {
      const X = this.xr;
      if (this.loadingMap || this.paused || X.fade > 0.4 || X.panel.open) {
        X.acc = X.n = 0;
        X.adaptT = Math.min(X.adaptT, -1.5);
        return;
      }
      X.acc += dt;
      X.n++;
      X.adaptT += dt;
      if (X.adaptT < 3) return;
      const avg = X.acc / Math.max(1, X.n);
      X.acc = X.n = 0;
      X.adaptT = 0;
      if (avg < (1 / (X.rate || 72)) * 1.13) return;
      if (X.fov < 1) {
        X.fov = Math.min(1, X.fov + 0.33);
        this.renderer.xr.setFoveation(X.fov);
        return;
      }
      const L = HR.Gfx.LEVELS, i = L.indexOf(HR.Gfx.level);
      if (i > 0) {
        this.setQuality(L[i - 1]);
        LS.set('vrScale', 1.0);
        this.hud.toast(S().vrLowered, 3);
        X.adaptT = -4;
      }
    },

    /** Head direction in the rig's frame: yaw (three.js rotation.y convention) and pitch (degrees). */
    xrHead() {
      const f = _v3.set(0, 0, -1).applyQuaternion(this.xr.cam.quaternion);
      return { yaw: Math.atan2(-f.x, -f.z), pitch: Math.asin(HR.clamp(f.y, -1, 1)) / D2R };
    },

    xrRecenter() {
      this.xr.recenter = 1;
    },

    xrPlaceRig(dt) {
      const X = this.xr, rig = X.rig, p = this.player, h = this.rider || (this.trans && this.trans.h);
      const head = this.xrHead();
      if (X.recenter && X.frames > 2) {
        X.offset.copy(X.cam.position);
        if (this.mode === 'riding') X.rideYaw = -head.yaw;
        X.recenter = 0;
      }
      let yaw, x, y, z;
      if ((this.mode === 'riding' || this.mode === 'mounting') && h) {
        yaw = h.yaw + Math.PI + X.rideYaw;
        h.anchor.getWorldPosition(_v);
        if (this.mode === 'mounting') _v.lerpVectors(this.camera.position, _v, HR.smooth(this.trans ? this.trans.t : 1));
        // the gait's up-and-down is softened for comfort (a low-pass of the eye height)
        if (X.eyeY === null) X.eyeY = _v.y;
        X.eyeY = HR.damp(X.eyeY, _v.y, X.comfort === 'off' ? 30 : 3.2, dt);
        const k = X.comfort === 'full' ? 0.22 : X.comfort === 'light' ? 0.55 : 1;
        x = _v.x;
        y = X.eyeY + (_v.y - X.eyeY) * k;
        z = _v.z;
        X.yaw = wrap(yaw);
      } else if (this.mode === 'dismounting') {
        yaw = p.heading - Math.PI - head.yaw;
        X.yaw = wrap(yaw);
        x = this.camera.position.x;
        y = this.camera.position.y;
        z = this.camera.position.z;
        X.eyeY = null;
      } else {
        yaw = X.yaw;
        x = p.x;
        y = this.world.heightAt(p.x, p.z) + EYE_FOOT;
        z = p.z;
        X.eyeY = null;
        // walking goes where you look; the crosshair-free aim follows the head too
        p.heading = wrap(X.yaw + head.yaw + Math.PI);
        p.pitch = HR.clamp(head.pitch, -80, 80);
      }
      rig.rotation.set(0, yaw, 0);
      _v2.copy(X.offset).applyAxisAngle(_v3.set(0, 1, 0), yaw);
      rig.position.set(x - _v2.x, y - _v2.y, z - _v2.z);
      rig.updateMatrixWorld(true);
      // comfort: a tunnel in fast turns, a blink on snap turns, black through mounting
      const turn = Math.abs(wrap(yaw - X.lastYaw)) / Math.max(dt, 1e-3);
      X.lastYaw = yaw;
      const speed = h && this.mode === 'riding' ? Math.abs(h.speed) : Math.hypot(p.vx, p.vz);
      const want = X.comfort === 'off' ? 0 : (HR.clamp((turn - 0.25) * 0.85, 0, 1) * 0.85 + HR.clamp((speed - 6) / 9, 0, 1) * 0.25) * (X.comfort === 'full' ? 1 : 0.55);
      X.vig = HR.damp(X.vig, Math.min(0.9, want), want > X.vig ? 6 : 2.5, dt);
      X.blink = Math.max(0, X.blink - dt * 7);
      const trans = this.trans && (this.mode === 'mounting' || this.mode === 'dismounting') ? Math.sin(Math.PI * this.trans.t) * 0.92 : 0;
      if (!X.black && X.fadeTo >= 1 && !this.loadingMap) X.fadeTo = 0;
      X.fade = HR.moveTowards(X.fade, X.fadeTo, dt * (X.fadeTo > X.fade ? 6 : 1.6));
      const C = X.comfortMesh.material.uniforms;
      C.uVig.value = X.vig;
      C.uFade.value = Math.max(X.fade, trans, X.blink * 0.85);
      X.comfortMesh.visible = C.uVig.value > 0.004 || C.uFade.value > 0.004;
    },

    // ------------------------------------------------------------ controllers
    xrInput(dt) {
      const X = this.xr, inp = this.input;
      let L = null, R = null;
      for (const c of X.ctrls) {
        if (!c.src || !c.src.gamepad) continue;
        if (c.hand === 'left') L = c;
        else R = c;
      }
      const gp = (c) => c && c.src && c.src.gamepad;
      const btn = (c, i) => {
        const g = gp(c);
        return !!(g && g.buttons[i] && g.buttons[i].pressed);
      };
      const ax = (c, i) => {
        const g = gp(c);
        return g && g.axes.length > i ? g.axes[i] || 0 : 0;
      };
      const edge = (key, down) => {
        const was = X.prev[key];
        X.prev[key] = down;
        return down && !was;
      };
      const lx = dz(ax(L, 2)), ly = -dz(ax(L, 3)), rx = dz(ax(R, 2)), ry = -dz(ax(R, 3));
      const trigL = edge('tl', btn(L, 0)), trigR = edge('tr', btn(R, 0));
      const A = edge('a', btn(R, 4)), B = edge('b', btn(R, 5)), Xb = edge('x', btn(L, 4)), Y = edge('y', btn(L, 5));
      X.left = L;
      X.right = R;

      if (Y) inp.fire('menu');
      if (Xb) this.xrRecenter();
      const panel = this.xrPanelPoll(L, R, trigL, trigR, ry, dt);
      if (panel || this.paused || this.loadingMap) {
        inp.vr.x = inp.vr.y = 0;
        return;
      }
      if (A) {
        inp.fire('primary');
        this.xrPulse(R, 0.4, 40);
      }
      if (B) {
        inp.fire('secondary');
        this.xrPulse(R, 0.4, 40);
      }
      const riding = this.mode === 'riding';
      if (riding) {
        // reins in the hands (grip buttons), or on the left stick (forward: walk on, back: halt / back up)
        const hr = this.xrReins ? this.xrReins(L, R, dt) : null;
        inp.vr.x = HR.clamp(lx + rx + (hr ? hr.x : 0), -1, 1);
        inp.vr.y = hr && hr.y ? hr.y : ly;
        // pace: flick the right stick up or down, or the triggers
        if (Math.abs(ry) < 0.3) X.flick = true;
        if (X.flick && ry > 0.7) {
          X.flick = false;
          this.gaitUp();
          this.xrPulse(R, 0.3, 30);
        } else if (X.flick && ry < -0.7) {
          X.flick = false;
          this.gaitDown();
          this.xrPulse(R, 0.3, 30);
        }
        if (trigR) {
          this.gaitUp();
          this.xrPulse(R, 0.3, 30);
        }
        if (trigL) {
          this.gaitDown();
          this.xrPulse(L, 0.3, 30);
        }
      } else {
        inp.vr.x = lx;
        inp.vr.y = ly;
        // snap turns on the right stick
        if (Math.abs(rx) < 0.3) X.snap = true;
        if (X.snap && Math.abs(rx) > 0.75 && this.mode === 'foot') {
          X.snap = false;
          X.yaw = wrap(X.yaw - Math.sign(rx) * 30 * D2R);
          X.blink = X.comfort === 'off' ? 0 : 1;
        }
        if (trigR && this.mode === 'foot') inp.fire('primary');
      }
    },

    xrPulse(c, k, ms) {
      try {
        const a = c && c.src && c.src.gamepad && c.src.gamepad.hapticActuators && c.src.gamepad.hapticActuators[0];
        if (a && a.pulse) a.pulse(k, ms);
      } catch (e) {
        /* no haptics */
      }
    },

    /** On foot the right controller points at horses and fences (instead of the screen centre). */
    xrAim(ray) {
      const X = this.xr;
      if (!X || !X.on || this.mode !== 'foot') return false;
      const c = X.right || X.left;
      if (!c) return false;
      c.ray.updateMatrixWorld(true);
      c.ray.getWorldPosition(_v);
      c.ray.getWorldQuaternion(_q);
      ray.set(_v, _v2.set(0, 0, -1).applyQuaternion(_q).normalize());
      return true;
    },

    // ------------------------------------------------------------ comfort overlay, glows
    buildXRComfort() {
      const X = this.xr;
      const mat = new T.ShaderMaterial({
        uniforms: { uVig: { value: 0 }, uFade: { value: 1 } },
        vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `
          uniform float uVig; uniform float uFade; varying vec2 vP;
          void main() {
            float a = atan(length(vP), 0.12);
            float inner = mix(1.25, 0.42, uVig);
            float v = smoothstep(inner, inner + 0.32, a) * step(0.01, uVig);
            gl_FragColor = vec4(0.0, 0.0, 0.0, max(v, uFade));
          }`,
        transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
      });
      const m = new T.Mesh(new T.PlaneGeometry(1.4, 1.4), mat);
      m.position.z = -0.12;
      m.renderOrder = 1000;
      m.frustumCulled = false;
      X.cam.add(m);
      X.comfortMesh = m;
    },

    /** Soft glows around the stable's lamps, lanterns and skylights: the bloom of the direct (VR / low) picture. */
    buildHalos() {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d');
      const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(255,255,255,1)');
      gr.addColorStop(0.18, 'rgba(255,255,255,0.55)');
      gr.addColorStop(0.5, 'rgba(255,255,255,0.12)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 128, 128);
      const tex = new T.CanvasTexture(c);
      const group = new T.Group();
      const add = (x, y, z, size, col, k) => {
        const m = new T.SpriteMaterial({ map: tex, color: new T.Color(col).multiplyScalar(k), blending: T.AdditiveBlending, depthWrite: false, transparent: true, fog: false });
        const s = new T.Sprite(m);
        s.position.set(x, y, z);
        s.scale.set(size, size, 1);
        group.add(s);
      };
      for (const L of this.ranch.lampLights || []) add(L.position.x, L.position.y + 0.16, L.position.z, 1.0, '#ffd8a0', 0.5);
      for (const x of [-5.0, 5.0]) add(x, 2.46, 10.4, 0.65, '#ffc982', 0.7);
      for (const x of [-3.0, 3.0]) for (const z of [-5.4, 0, 5.4]) add(x, 3.72, z, 2.0, '#fff4e4', 0.16);
      group.visible = false;
      this.ranch.root.add(group);
      this.halos = group;
    },

    // ------------------------------------------------------------ HUD in the headset
    buildXRHud() {
      const X = this.xr;
      const H = canvasTex(1024, 560);
      const mesh = new T.Mesh(new T.PlaneGeometry(0.74, 0.405), overlayMat(H.tex));
      mesh.renderOrder = 900;
      mesh.frustumCulled = false;
      const holder = new T.Group();
      holder.add(mesh);
      X.rig.add(holder);
      X.hud = Object.assign(H, { mesh, holder, yaw: 0 });
      // trail map on the left wrist
      const M = canvasTex(256, 256);
      const mm = new T.Mesh(new T.PlaneGeometry(0.15, 0.15), new T.MeshBasicMaterial({ map: M.tex, transparent: true, toneMapped: false, fog: false, depthWrite: false }));
      mm.renderOrder = 880;
      mm.visible = false;
      X.wristMap = Object.assign(M, { mesh: mm });
    },

    xrUpdateUi(dt) {
      const X = this.xr, U = X.hud;
      X.hintT = Math.max(0, X.hintT - dt);
      // the board follows the body: ahead of the horse when riding, lazily after the head on foot
      const head = this.xrHead();
      const riding = this.mode === 'riding' || this.mode === 'mounting';
      if (riding) U.yaw = HR.damp(U.yaw, 0, 3, dt);
      else {
        const d = wrap(head.yaw - U.yaw);
        if (Math.abs(d) > 0.55) U.yaw = wrap(U.yaw + d * (1 - Math.exp(-4 * dt)));
      }
      U.holder.rotation.set(0, U.yaw, 0);
      const c0 = X.cam.position;
      U.holder.position.set(c0.x, c0.y, c0.z);
      // below the line of sight (over the withers when riding): a glance down reads it
      const hy = riding ? -0.48 : -0.52, hz = riding ? -0.7 : -0.74;
      U.mesh.position.set(0, hy, hz);
      U.mesh.rotation.set(-Math.atan2(-hy, -hz), 0, 0);
      U.mesh.visible = !X.panel.open || X.panel.id === 'lungeBox';
      X.hudT -= dt;
      if (X.hudT <= 0) {
        X.hudT = 0.12;
        this.xrDrawHud();
      }
      // controllers: models on foot and for menus, rays for pointing
      const panel = X.panel.open;
      for (const c of X.ctrls) {
        const has = !!c.src;
        c.model.visible = has && (!riding || panel);
        if (!panel) {
          const aim = has && this.mode === 'foot' && c === (X.right || X.left);
          c.line.visible = aim;
          if (aim) c.line.scale.set(1, 1, this.target || this.targetObs ? 2.4 : 1.2);
          c.line.material.opacity = this.target || this.targetObs ? 0.7 : 0.25;
          c.dot.visible = false;
        }
      }
      // map on the left wrist while on a trail
      const W = X.wristMap, src = this.hud.el.minimap;
      const show = !!(X.left && src && !src.classList.contains('hidden') && this.mapId !== 'ranch');
      if (show !== W.mesh.visible || (show && W.mesh.parent !== X.left.grip)) {
        if (show) {
          X.left.grip.add(W.mesh);
          W.mesh.position.set(0.0, 0.035, 0.06);
          W.mesh.rotation.set(-1.25, 0, 0);
        }
        W.mesh.visible = show;
      }
      if (show) {
        X.mapT -= dt;
        if (X.mapT <= 0) {
          X.mapT = 0.2;
          W.ctx.clearRect(0, 0, 256, 256);
          W.ctx.drawImage(src, 0, 0, 256, 256);
          W.tex.needsUpdate = true;
        }
      }
    },

    xrDrawHud() {
      const X = this.xr, U = X.hud, E = this.hud.el, g = U.ctx;
      const txt = (el) => (el && shown(el) ? el.textContent.replace(/\s+/g, ' ').trim() : '');
      const he = HR.lang === 'he';
      const toast = E.toast.classList.contains('show') ? E.toast.textContent.trim() : '';
      const count = txt($('compCount'));
      const loading = this.loadingMap ? S().vrLoading : '';
      const riding = this.mode === 'riding' && this.rider;
      const st = riding ? txt(E.stVal) : '', th = riding ? txt(E.thVal) : '';
      const stW = riding ? parseFloat(E.stFill.style.width) || 0 : 0, thW = riding ? parseFloat(E.thFill.style.width) || 0 : 0;
      const gait = riding ? txt(E.gaitBadge) : '';
      const status = riding ? txt(E.status) : '';
      const name = riding ? txt(E.horseName) : '';
      const comp = txt(E.compBox) || (shown($('runBox')) ? txt($('runTime')) + '  ' + txt($('runCp')) : '');
      const meter = shown($('jumpMeter')) ? txt($('jmName')) + ' ' + txt($('jmPct')) : '';
      const target = this.mode === 'foot' ? txt(E.target) : '';
      const a1 = !E.actPrimary.classList.contains('hidden') ? E.actPrimary.querySelector('span').textContent : '';
      const a2 = !E.actSecondary.classList.contains('hidden') ? E.actSecondary.querySelector('span').textContent : '';
      const hint = X.hintT > 0 ? S().vrHint : '';
      const sig = [toast, count, loading, st, th, Math.round(stW), Math.round(thW), gait, status, name, comp, meter, target, a1, a2, hint, HR.lang].join('|');
      if (sig === U.hudSig) return;
      U.hudSig = sig;
      const W = 1024, Hh = 560;
      g.clearRect(0, 0, W, Hh);
      g.direction = he ? 'rtl' : 'ltr';
      g.textBaseline = 'middle';
      const FONT = '"Segoe UI", Roboto, "Noto Sans Hebrew", Arial, sans-serif';
      const card = (x, y, w, h, a) => {
        g.fillStyle = 'rgba(14,11,8,' + (a || 0.66) + ')';
        roundRect(g, x, y, w, h, 26);
        g.fill();
      };
      const center = (s, y, size, color, weight) => {
        g.font = (weight || 600) + ' ' + size + 'px ' + FONT;
        g.textAlign = 'center';
        g.fillStyle = color || '#fff';
        g.fillText(s, W / 2, y, W - 60);
      };
      let y = 8;
      // headline: countdown / loading / toast
      const head = count || loading || toast;
      if (head) {
        const big = !!count;
        g.font = '700 ' + (big ? 96 : 40) + 'px ' + FONT;
        const w = Math.min(W - 20, g.measureText(head).width + 70);
        card((W - w) / 2, y, w, big ? 120 : 70, 0.72);
        center(head, y + (big ? 62 : 37), big ? 96 : 40, big ? '#ffe08a' : '#fff', 700);
        y += big ? 132 : 82;
      }
      // rider: horse, gait, stamina and water
      if (riding) {
        card(40, y, W - 80, 150);
        g.textAlign = he ? 'right' : 'left';
        g.font = '700 40px ' + FONT;
        g.fillStyle = '#fff';
        const xs = he ? W - 74 : 74;
        g.fillText(name, xs, y + 40, 420);
        g.textAlign = he ? 'left' : 'right';
        g.fillStyle = '#ffd27a';
        g.fillText(gait + (status ? '  ·  ' + status : ''), he ? 74 : W - 74, y + 40, 470);
        const bar = (yy, frac, col, label, val) => {
          const bx = 74, bw = W - 148;
          g.fillStyle = 'rgba(255,255,255,0.14)';
          roundRect(g, bx, yy, bw, 30, 15);
          g.fill();
          g.fillStyle = col;
          const fw = Math.max(0, Math.min(1, frac / 100)) * bw;
          if (fw > 2) {
            roundRect(g, he ? bx + bw - fw : bx, yy, fw, 30, 15);
            g.fill();
          }
          g.font = '600 24px ' + FONT;
          g.fillStyle = '#fff';
          g.textAlign = 'center';
          g.fillText(label + '  ' + val, W / 2, yy + 16);
        };
        bar(y + 74, stW, '#58c46c', S().stamina || '', st);
        bar(y + 112, thW, '#4aa3e8', S().thirst || '', th);
        y += 162;
      }
      if (comp || meter) {
        const s = [comp, meter].filter(Boolean).join('   ');
        card(140, y, W - 280, 60);
        center(s, y + 31, 34, '#fff', 700);
        y += 72;
      }
      if (target) {
        card(220, y, W - 440, 58);
        center(target, y + 30, 32, '#fff', 600);
        y += 68;
      }
      if (a1 || a2) {
        const parts = [];
        if (a1) parts.push('Ⓐ ' + a1);
        if (a2) parts.push('Ⓑ ' + a2);
        const s = parts.join('     ');
        g.font = '700 36px ' + FONT;
        const w = Math.min(W - 40, g.measureText(s).width + 80);
        card((W - w) / 2, y, w, 64, 0.72);
        center(s, y + 33, 36, '#ffe08a', 700);
        y += 76;
      }
      if (hint && y < Hh - 90) {
        card(20, y, W - 40, Math.min(110, Hh - y - 4), 0.6);
        g.font = '500 28px ' + FONT;
        g.textAlign = 'center';
        g.fillStyle = '#e8eef4';
        const words = hint.split(' ');
        let line = '', yy = y + 32;
        for (const w of words) {
          const t2 = line ? line + ' ' + w : w;
          if (g.measureText(t2).width > W - 90 && line) {
            g.fillText(line, W / 2, yy);
            line = w;
            yy += 36;
          } else line = t2;
        }
        if (line) g.fillText(line, W / 2, yy);
      }
      U.tex.needsUpdate = true;
    },

    // ------------------------------------------------------------ menus mirrored into the headset
    buildXRPanel() {
      const X = this.xr;
      const P = canvasTex(1024, 1024);
      const mesh = new T.Mesh(new T.PlaneGeometry(1, 1), overlayMat(P.tex));
      mesh.renderOrder = 950;
      mesh.frustumCulled = false;
      mesh.visible = false;
      X.rig.add(mesh);
      const hl = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.22, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
      hl.renderOrder = 951;
      hl.visible = false;
      mesh.add(hl);
      X.panel = Object.assign(P, { mesh, hl, open: false, id: null, card: null, rect: null, t: 0, hover: null, svg: new Map(), w: 1, h: 1 });
      this.raycasterXR = new T.Raycaster();
    },

    closeXRPanel() {
      const P = this.xr.panel;
      P.open = false;
      P.id = null;
      P.card = null;
      P.mesh.visible = false;
      for (const c of this.xr.ctrls) {
        c.line.visible = false;
        c.dot.visible = false;
      }
    },

    /** Finds the open panel, keeps the board in front of the player, handles pointing, clicks and scrolling. */
    xrPanelPoll(L, R, trigL, trigR, ry, dt) {
      const X = this.xr, P = X.panel;
      let id = null;
      for (const k of PANELS) {
        if (shown($(k))) {
          id = k;
          break;
        }
      }
      if (!id) {
        if (P.open) this.closeXRPanel();
        return false;
      }
      const el = $(id);
      const card = el.classList.contains('modal') ? el.querySelector('.m-card') || el : el;
      if (!P.open || P.id !== id) {
        P.open = true;
        P.id = id;
        P.card = card;
        P.t = 0;
        // place the board ahead of the eyes, facing them
        const head = this.xrHead(), c0 = X.cam.position;
        const far = id === 'lungeBox' ? 1.3 : 1.15;
        P.mesh.position.set(c0.x - Math.sin(head.yaw) * far, c0.y - (id === 'lungeBox' ? 0.28 : 0.06), c0.z - Math.cos(head.yaw) * far);
        P.mesh.rotation.set(id === 'lungeBox' ? -0.25 : 0, head.yaw, 0, 'YXZ');
        P.mesh.visible = true;
      }
      P.t -= dt;
      if (P.t <= 0) {
        P.t = 0.25;
        this.xrDrawPanel();
      }
      // pointing
      const rc = this.raycasterXR;
      let best = null;
      P.mesh.updateMatrixWorld(true);
      for (const c of X.ctrls) {
        if (!c.src) {
          c.line.visible = c.dot.visible = false;
          continue;
        }
        c.ray.updateMatrixWorld(true);
        c.ray.getWorldPosition(_v);
        c.ray.getWorldQuaternion(_q);
        rc.set(_v, _v2.set(0, 0, -1).applyQuaternion(_q).normalize());
        const hit = rc.intersectObject(P.mesh, false)[0];
        c.line.visible = true;
        c.line.scale.set(1, 1, hit ? hit.distance : 1.6);
        c.line.material.opacity = hit ? 0.8 : 0.3;
        c.dot.visible = !!hit;
        if (hit) {
          X.rig.worldToLocal(c.dot.position.copy(hit.point));
          c.dot.quaternion.copy(P.mesh.quaternion);
          c.dot.position.add(_v3.set(0, 0, 0.004).applyQuaternion(P.mesh.quaternion));
          const mine = c === R ? trigR : c === L ? trigL : false;
          if (!best || mine || (c === R && !best.mine)) best = { c, uv: hit.uv, mine };
        }
      }
      const pt = best ? this.xrPanelPoint(best.uv) : null;
      const under = pt ? this.xrHitTest(P.card, pt.x, pt.y) : null;
      const target = this.xrClickable(under);
      if (target !== P.hover) P.hover = target;
      this.xrHighlight(target);
      if (best && best.mine && pt) {
        this.xrClick(pt, target);
        this.xrPulse(best.c, 0.25, 25);
        P.t = 0.06;
      }
      // scroll the panel with the right stick
      if (Math.abs(ry) > 0.05) {
        let s = under;
        while (s && s !== document.body) {
          const cs = getComputedStyle(s);
          if (/(auto|scroll)/.test(cs.overflowY) && s.scrollHeight > s.clientHeight + 2) break;
          s = s.parentElement;
        }
        if (!s || s === document.body) s = P.card;
        s.scrollTop -= ry * dt * 700;
        P.t = Math.min(P.t, 0.05);
      }
      return id !== 'lungeBox' || this.paused;
    },

    xrPanelPoint(uv) {
      const P = this.xr.panel, r = P.rect;
      if (!r || !uv) return null;
      return { x: r.left + uv.x * r.w, y: r.top + (1 - uv.y) * r.h };
    },

    /** The deepest visible element of the card under a page point (our own hit test: nothing may cover the page). */
    xrHitTest(root, x, y) {
      if (!root) return null;
      const inside = (el) => {
        const r = el.getBoundingClientRect();
        return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
      };
      const visible = (el) => {
        const cs = getComputedStyle(el);
        return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.pointerEvents !== 'none';
      };
      if (!inside(root)) return null;
      let cur = root;
      for (;;) {
        let next = null;
        const kids = cur.children;
        for (let i = kids.length - 1; i >= 0; i--) {
          const k = kids[i];
          if (visible(k) && inside(k)) {
            next = k;
            break;
          }
        }
        if (!next) return cur;
        cur = next;
      }
    },

    xrClickable(el) {
      if (!el) return null;
      const P = this.xr.panel;
      if (!P.card || !P.card.contains(el)) return null;
      const c = el.closest('button, a, label, input, textarea, summary, select, li, .chip, [data-id], [data-v]');
      return c && P.card.contains(c) ? c : null;
    },

    xrHighlight(el) {
      const P = this.xr.panel, r = P.rect;
      if (!el || !r) {
        P.hl.visible = false;
        return;
      }
      const b = el.getBoundingClientRect();
      const x0 = Math.max(b.left, r.left), x1 = Math.min(b.right, r.left + r.w), y0 = Math.max(b.top, r.top), y1 = Math.min(b.bottom, r.top + r.h);
      if (x1 <= x0 || y1 <= y0) {
        P.hl.visible = false;
        return;
      }
      P.hl.visible = true;
      P.hl.scale.set((x1 - x0) / r.w, (y1 - y0) / r.h, 1);
      P.hl.position.set(((x0 + x1) / 2 - r.left) / r.w - 0.5, 0.5 - ((y0 + y1) / 2 - r.top) / r.h, 0.002);
    },

    xrClick(pt, el) {
      const t = el || this.xrHitTest(this.xr.panel.card, pt.x, pt.y);
      if (!t) return;
      this.audio.unlock();
      const o = { bubbles: true, cancelable: true, composed: true, clientX: pt.x, clientY: pt.y, pointerId: 77, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1 };
      try {
        t.dispatchEvent(new PointerEvent('pointerdown', o));
        t.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, o, { buttons: 0 })));
      } catch (e) {
        /* old browsers */
      }
      if ((t.tagName === 'INPUT' && !/radio|checkbox|button|submit/.test(t.type)) || t.tagName === 'TEXTAREA') t.focus();
      else t.click();
    },

    /** Draws the open panel's card into the board's canvas, laid out exactly as the page lays it out. */
    xrDrawPanel() {
      const X = this.xr, P = X.panel, g = P.ctx, card = P.card;
      if (!card) return;
      const b = card.getBoundingClientRect();
      const vw = window.innerWidth, vh = window.innerHeight;
      const left = Math.max(0, b.left), top = Math.max(0, b.top), right = Math.min(vw, b.right), bottom = Math.min(vh, b.bottom);
      const w = right - left, h = bottom - top;
      if (w < 10 || h < 10) return;
      const s = Math.min(1024 / w, 1024 / h, 2.6);
      const cw = Math.ceil(w * s), ch = Math.ceil(h * s);
      P.rect = { left, top, w, h };
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, 1024, 1024);
      g.save();
      g.setTransform(s, 0, 0, s, -left * s, -top * s);
      g.beginPath();
      g.rect(left, top, w, h);
      g.clip();
      // the card's own background, solid enough to read against the world
      const cs = getComputedStyle(card);
      const bg = parseRgba(cs.backgroundColor);
      g.fillStyle = bg && bg.a > 0.05 ? css(bg, 1 / Math.max(bg.a, 0.92)) : 'rgba(24,18,12,0.94)';
      roundRect(g, b.left, b.top, b.width, b.height, parseFloat(cs.borderTopLeftRadius) || 14);
      g.fill();
      this.xrDrawEl(card, g, { top, bottom, left, right }, true);
      g.restore();
      P.tex.repeat.set(cw / 1024, ch / 1024);
      P.tex.offset.set(0, 1 - ch / 1024);
      P.tex.needsUpdate = true;
      // size in the world: about 2 mm per page pixel, at most 1.25 m wide or 1.0 m tall
      const k = Math.min(0.0021, 1.25 / w, 1.0 / h);
      P.mesh.scale.set(w * k, h * k, 1);
    },

    xrDrawEl(el, g, clip, isCard) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return;
      const r = el.getBoundingClientRect();
      if (r.bottom < clip.top || r.top > clip.bottom || r.right < clip.left || r.left > clip.right) {
        if (cs.position !== 'static' || el.children.length === 0) return;
      }
      const tag = el.tagName;
      const op = parseFloat(cs.opacity);
      g.save();
      if (op < 1) g.globalAlpha *= op;
      if (!isCard && r.width > 0 && r.height > 0) {
        const rad = parseFloat(cs.borderTopLeftRadius) || 0;
        let fill = null;
        const bg = parseRgba(cs.backgroundColor);
        if (bg && bg.a > 0.02) fill = css(bg);
        if (cs.backgroundImage && cs.backgroundImage !== 'none') {
          const cols = cs.backgroundImage.match(/rgba?\([^)]*\)/g);
          if (cols && cols.length) {
            const gr = g.createLinearGradient(0, r.top, 0, r.bottom);
            cols.forEach((c, i) => gr.addColorStop(cols.length === 1 ? 0 : i / (cols.length - 1), c));
            fill = gr;
          }
        }
        if (fill) {
          g.fillStyle = fill;
          roundRect(g, r.left, r.top, r.width, r.height, rad);
          g.fill();
        }
        const bw = parseFloat(cs.borderTopWidth) || 0;
        const bc = parseRgba(cs.borderTopColor);
        if (bw > 0 && bc && bc.a > 0.05 && cs.borderTopStyle !== 'none') {
          g.strokeStyle = css(bc);
          g.lineWidth = bw;
          roundRect(g, r.left + bw / 2, r.top + bw / 2, r.width - bw, r.height - bw, rad);
          g.stroke();
        }
      }
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        if (!/radio|checkbox/.test(el.type)) {
          const t = el.value || el.placeholder || '';
          g.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
          g.fillStyle = el.value ? cs.color : 'rgba(255,255,255,0.45)';
          g.textBaseline = 'middle';
          const rtl = cs.direction === 'rtl';
          g.direction = rtl ? 'rtl' : 'ltr';
          g.textAlign = rtl ? 'right' : 'left';
          g.fillText(t, rtl ? r.right - 8 : r.left + 8, (r.top + r.bottom) / 2, r.width - 12);
        } else {
          g.strokeStyle = cs.color;
          g.lineWidth = 2;
          g.beginPath();
          g.arc((r.left + r.right) / 2, (r.top + r.bottom) / 2, Math.min(r.width, r.height) / 2 - 1, 0, Math.PI * 2);
          g.stroke();
          if (el.checked) {
            g.fillStyle = cs.color;
            g.beginPath();
            g.arc((r.left + r.right) / 2, (r.top + r.bottom) / 2, Math.min(r.width, r.height) / 4, 0, Math.PI * 2);
            g.fill();
          }
        }
        g.restore();
        return;
      }
      if (tag === 'CANVAS') {
        try {
          if (el.width > 0 && el.height > 0) g.drawImage(el, r.left, r.top, r.width, r.height);
        } catch (e) {
          /* not drawable */
        }
        g.restore();
        return;
      }
      if (tag === 'svg' || tag === 'SVG') {
        this.xrDrawSvg(el, g, r);
        g.restore();
        return;
      }
      if (tag === 'IMG') {
        if (el.complete && el.naturalWidth) g.drawImage(el, r.left, r.top, r.width, r.height);
        g.restore();
        return;
      }
      for (const n of el.childNodes) {
        if (n.nodeType === 3) this.xrDrawText(n, g, cs);
        else if (n.nodeType === 1) this.xrDrawEl(n, g, clip, false);
      }
      g.restore();
    },

    xrDrawText(node, g, cs) {
      const t = node.textContent.replace(/\s+/g, ' ').trim();
      if (!t) return;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = Array.from(range.getClientRects()).filter((q) => q.width > 0.5 && q.height > 0.5);
      if (!rects.length) return;
      g.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
      g.fillStyle = cs.color;
      g.textBaseline = 'middle';
      const rtl = cs.direction === 'rtl';
      g.direction = rtl ? 'rtl' : 'ltr';
      g.textAlign = rtl ? 'right' : 'left';
      if (rects.length === 1) {
        const q = rects[0];
        g.fillText(t, rtl ? q.right : q.left, (q.top + q.bottom) / 2);
        return;
      }
      const words = t.split(' ');
      let i = 0;
      for (const q of rects) {
        let line = '';
        while (i < words.length) {
          const test = line ? line + ' ' + words[i] : words[i];
          if (line && g.measureText(test).width > q.width + 3) break;
          line = test;
          i++;
        }
        if (line) g.fillText(line, rtl ? q.right : q.left, (q.top + q.bottom) / 2);
      }
    },

    xrDrawSvg(el, g, r) {
      const P = this.xr.panel;
      const key = el.outerHTML;
      let img = P.svg.get(key);
      if (!img) {
        img = new Image();
        let src = key;
        if (!/xmlns=/.test(src)) src = src.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(src);
        img.onload = () => (P.t = Math.min(P.t, 0.02));
        P.svg.set(key, img);
        if (P.svg.size > 200) P.svg.clear();
      }
      if (img.complete && img.naturalWidth) {
        try {
          g.drawImage(img, r.left, r.top, r.width, r.height);
        } catch (e) {
          /* not drawable */
        }
      }
    },

    // ------------------------------------------------------------ buttons on the page
    xrUiInit() {
      const tap = (el, fn) =>
        el &&
        el.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.audio.unlock();
          this.audio.click();
          fn();
        });
      tap($('vrBtn'), () => this.xrButton());
      tap($('mVr'), () => (this.xr.on ? this.exitVR() : this.xrButton()));
      tap($('mVrCenter'), () => {
        this.xrRecenter();
        this.hud.toggleMenu(false);
      });
      tap($('mVrComfort'), () => {
        const X = this.xr;
        X.comfort = COMFORT[(COMFORT.indexOf(X.comfort) + 1) % COMFORT.length];
        LS.set('vrComfort', X.comfort);
        this.renderVrUi();
      });
      const al = this.hud.applyLanguage;
      this.hud.applyLanguage = (...a) => {
        al.apply(this.hud, a);
        this.renderVrUi();
      };
    },

    xrButton() {
      if (this.xr.ok) this.enterVR();
      else if (questApp()) window.location.href = VR_URL;
      else this.hud.toast(S().vrNoQuest, 3);
    },

    renderVrUi() {
      const X = this.xr;
      if (!X) return;
      const s = S();
      const avail = X.ok || questApp();
      const set = (id, show, text) => {
        const el = $(id);
        if (!el) return;
        el.classList.toggle('hidden', !show);
        if (text !== undefined) el.textContent = text;
      };
      const label = X.on ? s.vrExit : X.ok ? s.vrEnter : s.vrQuest;
      set('vrBtn', avail && !X.on, label);
      set('mVr', avail, label);
      set('mVrCenter', X.on, s.vrRecenter);
      set('mVrComfort', X.on, s.vrComfort + ': ' + s.vrComfortLv[X.comfort]);
    },
  });

  // the frame loop: in VR the headset drives it (and the picture goes straight to the headset)
  {
    const P = HR.Game.prototype;
    const frame0 = P.frame;
    P.frame = function () {
      if (this.xr && this.xr.on) return this.xrFrame();
      return frame0.call(this);
    };
    const render0 = P.renderView;
    P.renderView = function () {
      // the glows stand in for bloom when the cinematic renderer is off
      if (this.halos) this.halos.visible = !(this.fx && this.fx.tier > 0);
      return render0.call(this);
    };
    const apply0 = P.applyView;
    P.applyView = function (dt) {
      const vr = this.xr && this.xr.on;
      if (vr) {
        this.view = 'first';
        this.viewK = 0;
      }
      const out = apply0.call(this, dt);
      // in the headset: look down and see your own legs in the stirrups (the body above stays out of the view)
      if (vr && (this.mode === 'riding' || this.mode === 'mounting') && this.rider) {
        this.poseSelf(dt);
        this.selfFig.torso.visible = false;
      } else if (this.selfFig && !this.selfFig.torso.visible) this.selfFig.torso.visible = true;
      return out;
    };
    // a graphics level chosen in VR is the level for VR next time too
    const sq = P.setQuality;
    P.setQuality = function (level) {
      const out = sq.call(this, level);
      if (this.xr && this.xr.on) {
        LS.set('vrGfx', HR.Gfx.level);
        this.setFoliageAA(true);
      }
      return out;
    };
    // haptics on take-off and landing
    for (const k of ['startJump', 'landJump']) {
      const f = P[k];
      if (!f) continue;
      P[k] = function (...a) {
        const out = f.apply(this, a);
        const X = this.xr;
        if (X && X.on) {
          this.xrPulse(X.left, k === 'landJump' ? 0.8 : 0.5, k === 'landJump' ? 90 : 60);
          this.xrPulse(X.right, k === 'landJump' ? 0.8 : 0.5, k === 'landJump' ? 90 : 60);
        }
        return out;
      };
    }
    // new maps get smooth foliage edges in VR too
    for (const k of ['switchToTrail', 'switchToRanch']) {
      const f = P[k];
      if (!f) continue;
      P[k] = function (...a) {
        const out = f.apply(this, a);
        if (this.xr && this.xr.on) this.setFoliageAA(true);
        return out;
      };
    }
  }
})(window.HR);
