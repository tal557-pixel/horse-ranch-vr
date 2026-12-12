'use strict';
/* Horse Ranch 3D — main game: player, riding, vitals, interaction, camera, HUD, tack panel */
(function (HR) {
  const T = THREE;
  const G = HR.GAITS;
  const R = HR.RULES;
  const D2R = Math.PI / 180;
  const { HALT, WALK, TROT, GALLOP } = HR;
  const $ = (id) => document.getElementById(id);

  const EYE = 1.65;
  const PLAYER_R = 0.3;
  const WALK_SPEED = 3.0;
  const INTERACT_RANGE = 3.6;
  const RIDER_BASE_PITCH = -13;
  const H_FOV = 96;

  const _v1 = new T.Vector3(), _v2 = new T.Vector3(), _v3 = new T.Vector3(), _v4 = new T.Vector3();
  const _q1 = new T.Quaternion(), _q2 = new T.Quaternion();
  const _e = new T.Euler(0, 0, 0, 'YXZ');
  const _m = new T.Matrix4();

  // ================================================================= Horse entity
  class Horse {
    constructor(def, index, world, scene) {
      this.def = def;
      this.index = index;
      Object.assign(this, HR.buildHorse(def));
      this.hitboxes.forEach((hb) => (hb.userData.horse = this));
      this.stall = world.stalls[index];
      this.stall.horse = this;
      this.stall.gate.hit.userData.horse = this;
      this.stall.gate.hit.userData.gate = true;
      this.pos = this.group.position;
      this.yaw = 0;
      this.tack = { saddle: null, bridle: null };
      this.tackObj = { saddle: null, bridle: null };
      this.vit = { stamina: def.stamina, thirst: 100, exhausted: false, drinking: false, drinkT: 0, drinkFrom: 0, sinceExert: 1 };
      this.speed = 0;
      this.requested = HALT;
      this.gait = HALT;
      this.steer = 0;
      this.yawRate = 0;
      this.ridden = false;
      this.anim = HR.makeAnimState(index * 7.3 + 1);
      this.reins = new HR.Reins(scene);
      this.group.rotation.order = 'YXZ';
      this.tilt = { p: 0, r: 0 };
      this.groundY = 0;
      this.climb = 0;
      this.away = false; // not on the current map
      this.hiddenByRemote = false; // another online player is riding this horse
      this.seatRider();
      scene.add(this.group);
      this.placeInStall();
    }
    get name() {
      return this.def.name[HR.lang];
    }
    get maxStamina() {
      return this.def.stamina;
    }
    get dehydrated() {
      return this.vit.thirst <= 0.0001;
    }
    get effMaxStamina() {
      return this.dehydrated ? this.def.stamina * R.dehydratedCap : this.def.stamina;
    }
    get maxGait() {
      let c = GALLOP;
      if (this.dehydrated) c = TROT;
      if (this.vit.exhausted) c = WALK;
      return c;
    }
    get fullyTacked() {
      return !!(this.tack.saddle && this.tack.bridle);
    }
    /** A bridle is enough to ride; without a saddle the horse is ridden bareback. */
    get rideable() {
      return !!this.tack.bridle;
    }
    get bareback() {
      return !this.tack.saddle;
    }
    get speedMult() {
      let m = this.def.speed;
      if (this.tack.saddle) m *= HR.tackById(this.tack.saddle).speed;
      else m *= HR.BAREBACK.speed;
      if (this.tack.bridle) m *= HR.tackById(this.tack.bridle).speed;
      return m;
    }
    get turnMult() {
      let m = this.def.agility;
      if (this.tack.saddle) m *= HR.tackById(this.tack.saddle).turn;
      if (this.tack.bridle) m *= HR.tackById(this.tack.bridle).turn;
      return m;
    }
    get present() {
      return !this.away && !this.hiddenByRemote;
    }
    get inStall() {
      return Math.hypot(this.pos.x - this.stall.horsePos.x, this.pos.z - this.stall.horsePos.z) < 1.2;
    }
    gaitSpeed(g) {
      return G[g].speed * this.speedMult;
    }
    forward(out) {
      return out.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    }
    setYaw(y) {
      this.yaw = HR.wrapPi(y);
      this.group.rotation.y = this.yaw;
    }
    placeInStall() {
      this.pos.set(this.stall.horsePos.x, 0, this.stall.horsePos.z);
      this.groundY = 0;
      this.tilt.p = this.tilt.r = 0;
      this.group.rotation.x = this.group.rotation.z = 0;
      this.setYaw(this.stall.horseYaw);
      this.speed = 0;
      this.steer = 0;
      this.yawRate = 0;
      this.requested = HALT;
      this.gait = HALT;
    }
    /** Collision circles: chest, hindquarters, head. */
    circles(out) {
      const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
      out[0].x = this.pos.x + s * 0.75; out[0].z = this.pos.z + c * 0.75; out[0].r = 0.45; out[0].head = false;
      out[1].x = this.pos.x - s * 0.75; out[1].z = this.pos.z - c * 0.75; out[1].r = 0.45; out[1].head = false;
      out[2].x = this.pos.x + s * 1.5; out[2].z = this.pos.z + c * 1.5; out[2].r = 0.24; out[2].head = true;
      return out;
    }
    nose(out) {
      return out.set(this.pos.x + Math.sin(this.yaw) * 1.7, 0, this.pos.z + Math.cos(this.yaw) * 1.7);
    }
    equip(id) {
      const def = HR.tackById(id);
      if (!def) return;
      this.unequip(def.slot);
      const built = HR.buildTack(id);
      (def.slot === 'saddle' ? this.sockets.saddle : this.sockets.bridle).add(built.mesh);
      this.tack[def.slot] = id;
      this.tackObj[def.slot] = built;
      if (def.slot === 'bridle') this.reins.setStyle(built.info.reinColor, built.info.reinWidth);
      this.seatRider();
    }
    unequip(slot) {
      const o = this.tackObj[slot];
      if (o) o.mesh.parent.remove(o.mesh);
      this.tack[slot] = null;
      this.tackObj[slot] = null;
      if (slot === 'bridle') this.reins.hide();
      this.seatRider();
    }
    /** Bareback the rider sits directly on the horse's back, a saddle's height lower. */
    seatRider() {
      if (this.anchorY === undefined) this.anchorY = this.anchor.position.y;
      this.anchor.position.y = this.anchorY - (this.tack.saddle ? 0 : HR.BAREBACK.seatDrop);
    }
  }

  // ================================================================= Game
  class Game {
    constructor() {
      HR.lang = HR.storage.get('lang', 'he');
      this.canvas = $('c');
      this.renderer = new T.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
      const Q = HR.Gfx.q;
      this.renderer.toneMapping = HR.Gfx.toneMapping || T.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.0;
      this.renderer.info.autoReset = false;
      // cinematic renderer (ambient occlusion, bloom, sun shafts, grading); 'low' draws directly
      this.fx = new HR.FX(this.renderer);
      this.fxCut = 0;
      this.fx.setTier(Q.fx);
      this.sunCol = new T.Color();
      this.renderer.shadowMap.enabled = Q.shadows;
      this.renderer.shadowMap.type = T.PCFSoftShadowMap;
      this.maxPR = Math.min(window.devicePixelRatio || 1, Q.pr);
      this.pixelRatio = Math.min(this.maxPR, 1.5);
      this.renderer.setPixelRatio(this.pixelRatio);
      this.scene = new T.Scene();
      this.scene.fog = new T.FogExp2(0xcfe0ee, 0.0045);
      this.initParticles();
      this.camera = new T.PerspectiveCamera(70, 1, 0.1, 820);
      this.scene.add(this.camera);

      const hemi = new T.HemisphereLight(0xd6e8ff, 0x6e5e3e, 0.7);
      const sun = new T.DirectionalLight(0xfff0d8, 2.8);
      sun.position.set(40, 80, 30);
      sun.castShadow = true;
      this.scene.add(hemi, sun, sun.target);
      this.hemi = hemi;
      this.sun = sun;
      this.sunDir = new T.Vector3(40, 80, 30).normalize();
      this.configureShadows();
      this.sky = HR.Gfx.makeSky();
      this.scene.add(this.sky.mesh);
      this.grass = new HR.Gfx.Grass(this.scene);
      this.slowWindows = 0;

      this.world = HR.buildWorld(this.scene);
      this.horses = HR.HORSES.map((def, i) => new Horse(def, i, this.world, this.scene));
      this.course = new HR.Course(this.scene, this.world);
      this.ranch = this.world;
      this.ranchCourse = this.course;
      this.mapId = 'ranch';
      if (this.initFoals) this.initFoals();
      this.setLampLights();
      HR.JumpStats.load();
      this.refreshHitTargets();
      this.restoreTack();

      // blob shadows
      const blobMat = new T.MeshBasicMaterial({ map: HR.Tex.blob(), transparent: true, depthWrite: false, opacity: HR.Gfx.q.shadows ? 0.3 : 0.55, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
      const blobGeo = new T.PlaneGeometry(1, 1);
      blobGeo.rotateX(-Math.PI / 2);
      this.blobs = new T.InstancedMesh(blobGeo, blobMat, this.horses.length);
      this.blobs.frustumCulled = false;
      this.blobs.renderOrder = 1;
      this.scene.add(this.blobs);

      // rider hands & forearms (in the chosen character's jacket and gloves)
      this.initView();
      this.hands = HR.People.hands(this.myLook);

      this.raycaster = new T.Raycaster();
      this.raycaster.far = INTERACT_RANGE;
      this.center = new T.Vector2(0, 0);

      this.input = new HR.Input($('touch'), $('joyBase'), $('joyKnob'));
      this.audio = new HR.Audio();
      this.hud = new Hud(this);

      this.player = { x: this.world.spawn.x, z: this.world.spawn.z, heading: this.world.spawn.yaw, pitch: -4, vx: 0, vz: 0, stepDist: 0 };
      this.mode = 'title';
      this.paused = false;
      this.rider = null;
      this.target = null;
      this.look = { yaw: 0, pitch: 0, idle: 0 };
      this.shake = 0;
      this.time = 0;
      this.trans = null;
      this.actions = ['none', 'none'];
      this.targetObs = null;
      this.ghost = null;
      this.streak = 0;
      this._loc = { lx: 0, lz: 0 };
      this._dir = { dx: 0, dz: 0 };
      this.buildPrefs = Object.assign({ type: 'vertical', h: 0.8, color: 'red' }, HR.storage.get('buildPrefs', {}));
      this.circlesA = [{}, {}, {}];
      this.circlesB = [{}, {}, {}];
      this.frameTimes = [];
      this.resTimer = 0;

      this.input.on('primary', () => this.doAction(this.actions[0]));
      this.input.on('secondary', () => this.doAction(this.actions[1]));
      this.input.on('gaitUp', () => this.gaitUp());
      this.input.on('gaitDown', () => this.gaitDown());
      this.input.on('menu', () => (this.mode === 'title' ? null : this.hud.closeTopPanel() ? null : this.hud.toggleMenu()));
      this.input.on('chat', () => this.hud.openChat && this.hud.openChat());
      this.initTrails();
      this.initNet();

      window.addEventListener('resize', () => this.resize());
      document.addEventListener('visibilitychange', () => {
        // an immersive VR session may hide the page; the game goes on in the headset
        if (this.xr && (this.xr.on || this.xr.starting)) return;
        if (document.hidden) {
          this.audio.suspend();
          if (this.mode !== 'title' && this.hud.el.menu.classList.contains('hidden')) this.hud.toggleMenu(true);
        } else this.audio.resume();
      });
      // Android back button (WebView history): first Back opens the menu, second Back leaves the app
      this.backArmed = false;
      window.addEventListener('popstate', () => {
        this.backArmed = false;
        if (this.mode === 'title') return;
        if (this.hud.tackHorse) {
          this.hud.closeTack();
          this.armBack();
          return;
        }
        if (this.hud.obsOpen) {
          this.hud.closeObstacle(false);
          this.armBack();
          return;
        }
        if (!this.hud.el.stats.classList.contains('hidden')) {
          this.hud.showStats(false);
          this.armBack();
          return;
        }
        if (this.hud.closeTopPanel()) {
          this.armBack();
          return;
        }
        if (!this.hud.el.menu.classList.contains('hidden')) {
          this.hud.toggleMenu(false);
          return;
        }
        this.hud.toggleMenu(true);
      });
      this.canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        this.hud.toast('…', 99);
      });
      this.canvas.addEventListener('webglcontextrestored', () => window.location.reload());

      this.applyLighting(this.world.lighting);
      this.grass.build(this.world.grass);
      if (this.initXR) this.initXR();
      this.applyLanguage();
      this.resize();
      this.last = performance.now();
      this.renderer.setAnimationLoop(() => this.frame());
    }

    // ------------------------------------------------------------ graphics quality
    configureShadows() {
      const Q = HR.Gfx.q;
      const S = this.sun.shadow;
      if (S.mapSize.x !== Q.shadowSize && S.map) {
        S.map.dispose();
        S.map = null;
      }
      S.mapSize.set(Q.shadowSize, Q.shadowSize);
      const c = S.camera;
      c.left = c.bottom = -Q.shadowRange;
      c.right = c.top = Q.shadowRange;
      c.near = 1;
      c.far = 240;
      c.updateProjectionMatrix();
      S.bias = -0.0004;
      S.normalBias = 0.03;
      this.sun.castShadow = Q.shadows;
    }

    setQuality(level) {
      if (level === HR.Gfx.level) return;
      HR.Gfx.setLevel(level);
      const Q = HR.Gfx.q;
      this.setLampLights();
      this.fxCut = 0;
      // in VR the picture goes straight to the headset (no cinematic passes)
      this.fx.setTier(this.xr && this.xr.on ? 0 : Q.fx);
      const had = this.renderer.shadowMap.enabled;
      this.renderer.shadowMap.enabled = Q.shadows;
      this.configureShadows();
      if (had !== Q.shadows) this.scene.traverse((o) => {
        if (!o.material) return;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.needsUpdate = true;
      });
      this.maxPR = Math.min(window.devicePixelRatio || 1, Q.pr);
      this.pixelRatio = Math.min(this.maxPR, Math.max(0.75, this.pixelRatio));
      if (!this.renderer.xr.isPresenting) {
        this.renderer.setPixelRatio(this.pixelRatio);
        this.resize();
      }
      this.grass.build(this.world.grass);
      this.blobs.material.opacity = Q.shadows ? 0.3 : 0.55;
      this.hud.applyLanguage();
    }

    /** Keeps the shadow map centred just ahead of the player, snapped to texels to avoid shimmer. */
    updateShadow() {
      const far = HR.Photo && HR.Photo.shadeCenter.value;
      if (!this.renderer.shadowMap.enabled || !this.sun.castShadow) {
        if (far) far.z = 0; // no shadow map: the baked tree shade shows everywhere
        if (!this.renderer.shadowMap.enabled) return;
      }
      const R = HR.Gfx.q.shadowRange;
      const riding = this.rider && this.mode !== 'foot';
      const fx = riding ? this.rider.pos.x : this.player.x, fz = riding ? this.rider.pos.z : this.player.z;
      const fy = riding ? this.rider.pos.y : this.world.heightAt(fx, fz);
      this.camera.getWorldDirection(_v4);
      const snap = (2 * R) / this.sun.shadow.mapSize.x;
      const cx = Math.round((fx + _v4.x * R * 0.45) / snap) * snap, cz = Math.round((fz + _v4.z * R * 0.45) / snap) * snap;
      this.sun.target.position.set(cx, fy, cz);
      if (far && this.sun.castShadow) far.set(cx, cz, R);
      this.sun.position.set(cx + this.sunDir.x * 110, fy + this.sunDir.y * 110, cz + this.sunDir.z * 110);
      this.sun.target.updateMatrixWorld();
    }

    /** The stable lamps (point lights) are skipped on the lowest graphics setting. */
    setLampLights() {
      for (const L of this.ranch.lampLights || []) L.visible = HR.Gfx.level !== 'low';
    }

    // ------------------------------------------------------------ setup helpers
    buildHands() {
      const parts = [];
      const glove = HR.col('#6a4a32'), sleeve = HR.col('#3d5f8c');
      for (const s of [1, -1]) {
        parts.push({ geo: new T.BoxGeometry(0.056, 0.05, 0.085), matrix: HR.trs(HR.V(s * 0.1, -0.455, 0.62), HR.eulerQ(0.45, 0, s * 0.3)), color: glove, uv: 'raw' });
        parts.push({ geo: new T.SphereGeometry(0.029, 8, 6), matrix: HR.trs(HR.V(s * 0.097, -0.448, 0.66)), color: glove, uv: 'raw' });
        const a = HR.V(s * 0.12, -0.48, 0.56), b = HR.V(s * 0.22, -0.8, 0.12);
        const dir = b.clone().sub(a);
        const len = dir.length();
        parts.push({ geo: new T.CylinderGeometry(0.04, 0.052, len, 8), matrix: HR.trs(a.clone().add(b).multiplyScalar(0.5), new T.Quaternion().setFromUnitVectors(HR.UP, dir.normalize())), color: sleeve, uv: 'raw' });
      }
      const mesh = new T.Mesh(HR.mergeParts(parts), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }));
      mesh.visible = false;
      mesh.frustumCulled = false;
      return mesh;
    }

    restoreTack() {
      const saved = HR.storage.get('tack', {});
      for (const h of this.horses) {
        const t = saved[h.def.id];
        if (!t) continue;
        if (t.saddle && HR.tackById(t.saddle)) h.equip(t.saddle);
        if (t.bridle && HR.tackById(t.bridle)) h.equip(t.bridle);
      }
    }

    saveTack() {
      const out = {};
      for (const h of this.horses) out[h.def.id] = { saddle: h.tack.saddle, bridle: h.tack.bridle };
      HR.storage.set('tack', out);
    }

    setLanguage(lang) {
      HR.lang = lang;
      HR.storage.set('lang', lang);
      this.applyLanguage();
    }

    applyLanguage() {
      const S = HR.STR[HR.lang];
      document.documentElement.lang = HR.lang;
      document.documentElement.dir = S.dir;
      document.querySelectorAll('[data-i18n]').forEach((el) => {
        el.textContent = S[el.dataset.i18n];
      });
      this.ranch.setNames(this.horses.map((h) => h.name)); // stall name plates (also while away on a trail)
      this.hud.applyLanguage();
    }

    resize() {
      // in VR the headset decides the size of the picture
      if (this.renderer.xr.isPresenting) return;
      const w = window.innerWidth, h = window.innerHeight;
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / Math.max(1, h);
      const tanH = Math.tan((H_FOV * D2R) / 2) / this.camera.aspect;
      this.baseFov = HR.clamp((2 * Math.atan(tanH)) / D2R, 46, 74);
      this.camera.updateProjectionMatrix();
      this.hud.resize(w, h);
    }

    armBack() {
      if (this.backArmed) return;
      try {
        window.history.pushState({ hr: 1 }, '');
        this.backArmed = true;
      } catch (e) {
        this.backArmed = false;
      }
    }

    start() {
      this.armBack();
      this.audio.unlock();
      this.mode = 'foot';
      this.hud.showGame();
      this.audio.click();
      // the first seconds (shaders compiling) do not count for the automatic quality
      this.frameTimes.length = 0;
      this.resTimer = -3;
    }

    // ------------------------------------------------------------ main loop
    frame() {
      const now = performance.now();
      let dt = (now - this.last) / 1000;
      this.last = now;
      if (dt > 0.05) dt = 0.05;
      if (dt <= 0) dt = 0.001;
      this.adaptResolution(dt);
      if (this.net) this.net.update(dt);
      if (!this.paused) this.update(dt);
      this.renderView();
    }

    /** One picture: through the cinematic renderer when it is on, otherwise straight to the screen. */
    renderView() {
      const r = this.renderer;
      r.info.reset();
      const fx = this.fx;
      if (fx.tier > 0) {
        let ok = false;
        try {
          this.sunCol.copy(this.sun.color).multiplyScalar(Math.min(1.4, this.sun.intensity / 3));
          ok = fx.render(this.scene, this.camera, { sunDir: this.sunDir, sunColor: this.sunCol, exposure: r.toneMappingExposure * (1 + 0.28 * (this.indoor || 0)), time: this.time });
        } catch (e) {
          fx.fail(e);
        }
        if (ok) return;
      }
      r.setRenderTarget(null);
      r.render(this.scene, this.camera);
    }

    adaptResolution(dt) {
      if (this.mode === 'title') return;
      if (this.loadingMap || this.paused) {
        // loading hitches and open menus say nothing about the frame rate of the game itself
        this.frameTimes.length = 0;
        this.resTimer = -2;
        return;
      }
      this.frameTimes.push(dt);
      this.resTimer += dt;
      if (this.resTimer < 2.5) return;
      const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
      this.frameTimes.length = 0;
      this.resTimer = 0;
      let pr = this.pixelRatio;
      if (avg > 1 / 45 && pr > 0.75) {
        pr = Math.max(0.75, pr - 0.25);
        // do not climb straight back to the resolution that was too slow
        this.prCeil = pr;
        this.prCeilT = this.time + 50;
      } else if (avg < 1 / 57 && pr < this.maxPR && (!this.prCeil || pr + 0.25 <= this.prCeil || this.time > this.prCeilT)) pr = Math.min(this.maxPR, pr + 0.25);
      // still too slow at the lowest resolution: first the heavier effects go, then the quality level (once in a while)
      this.slowWindows = avg > 1 / 27 && this.pixelRatio <= 0.75 ? this.slowWindows + 1 : 0;
      if (this.slowWindows >= 2) {
        this.slowWindows = 0;
        const L = HR.Gfx.LEVELS, li = L.indexOf(HR.Gfx.level);
        if (this.fx.tier > 1 && HR.Gfx.level !== 'ultra') {
          this.fxCut = 1;
          this.fx.setTier(1);
        } else if (li > 0) {
          this.setQuality(L[li - 1]);
          this.hud.toast(HR.STR[HR.lang].gfxLowered, 3);
        }
      }
      if (pr !== this.pixelRatio) {
        this.pixelRatio = pr;
        this.renderer.setPixelRatio(pr);
        this.resize();
      }
    }

    update(dt) {
      this.time += dt;
      const t = this.time;

      if (this.mode === 'title') {
        const a = t * 0.06;
        this.camera.position.set(Math.sin(a) * 34, 10, 22 + Math.cos(a) * 34);
        this.camera.lookAt(0, 2, 16);
        if (this.camera.fov !== this.baseFov) {
          this.camera.fov = this.baseFov;
          this.camera.updateProjectionMatrix();
        }
      } else {
        const mv = this.input.move;
        const look = this.input.consumeLook();
        if (this.mode === 'foot') this.updateFoot(dt, mv, look);
        else if (this.mode === 'riding') this.updateRiding(dt, mv, look);
      }

      for (const h of this.horses) this.tickVitals(h, dt);
      this.animateHorses(dt);

      if (this.mode === 'riding') this.updateRiderCamera(dt);
      else if (this.mode === 'mounting' || this.mode === 'dismounting') this.updateTransition(dt);
      else if (this.mode === 'foot') this.updateFootCamera();
      this.applyView(dt);

      this.world.update(dt, t, this.camera.position);
      HR.Gfx.tick(dt);
      this.sky.mesh.position.copy(this.camera.position);
      // indoors the sky light is mostly blocked by walls and roof
      const cp = this.camera.position;
      const inside = this.mapId === 'ranch' ? HR.clamp(Math.min(5.9 - Math.abs(cp.x), 10.2 - Math.abs(cp.z)) / 2.5, 0, 1) : 0;
      this.indoor = HR.damp(this.indoor || 0, inside, 3, dt);
      this.scene.environmentIntensity = (this.envBase || 0.8) * (1 - 0.32 * this.indoor);
      this.hemi.intensity = this.hemiBase * (1 - 0.25 * this.indoor);
      this.grass.update(this.camera.position);
      this.updateShadow();
      this.course.tick(dt, this.horses);
      if (this.comp) this.comp.update(dt);
      else if (this.mapId !== 'ranch') this.updateRun(dt);
      else this.checkTrailhead();
      this.updateNetPlayers(dt);
      this.audio.update(dt, !this.insideStable(this.camera.position.x, this.camera.position.z), this.world.ambient);

      if (this.mode === 'foot') this.updateTarget();
      this.updateActions();
      this.hud.update(dt);
      this.hud.updateTrailHud(dt);
    }

    // ------------------------------------------------------------ on foot
    updateFoot(dt, mv, look) {
      const p = this.player;
      p.heading = HR.wrapPi(p.heading - look.x * D2R);
      p.pitch = HR.clamp(p.pitch + look.y, -80, 80);
      const s = Math.sin(p.heading), c = Math.cos(p.heading);
      const tx = (s * mv.y - c * mv.x) * WALK_SPEED;
      const tz = (c * mv.y + s * mv.x) * WALK_SPEED;
      const k = 1 - Math.exp(-12 * dt);
      p.vx += (tx - p.vx) * k;
      p.vz += (tz - p.vz) * k;
      const ox = p.x, oz = p.z;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      const circ = { x: p.x, z: p.z, r: PLAYER_R };
      for (let it = 0; it < 2; it++) {
        this.pushStatic(circ, false);
        for (const h of this.horses) if (!h.ridden) this.pushFromHorse(circ, h);
        this.course.pushCircle(circ, null);
        this.pushFromRemotes(circ);
      }
      p.x = circ.x;
      p.z = circ.z;
      const moved = Math.hypot(p.x - ox, p.z - oz);
      p.stepDist += moved;
      if (p.stepDist > 0.62) {
        p.stepDist = 0;
        this.audio.footstep(this.surfaceAt(p.x, p.z) === 'hard' ? 'hard' : 'soft');
      }
    }

    updateFootCamera() {
      const p = this.player;
      const bob = Math.sin(p.stepDist / 0.62 * Math.PI) * 0.025 * HR.clamp(Math.hypot(p.vx, p.vz) / WALK_SPEED, 0, 1);
      this.camera.position.set(p.x, EYE + bob + this.world.heightAt(p.x, p.z), p.z);
      _e.set(p.pitch * D2R, p.heading + Math.PI, 0, 'YXZ');
      this.camera.quaternion.setFromEuler(_e);
      this.camera.fov = HR.damp(this.camera.fov, this.baseFov, 4, 1 / 60);
      this.camera.updateProjectionMatrix();
    }

    updateTarget() {
      let found = null, foundObs = null;
      if (!this.input.blocked) {
        this.camera.updateMatrixWorld();
        this.raycaster.far = 7.5;
        if (this.viewK > 0.5 && this.mode === 'foot') {
          // third person: aim from the walker's eyes along the camera's direction
          const p = this.player;
          this.camera.getWorldDirection(_v1);
          this.raycaster.set(_v2.set(p.x, this.world.heightAt(p.x, p.z) + EYE, p.z), _v1);
        } else if (!(this.xrAim && this.xrAim(this.raycaster))) this.raycaster.setFromCamera(this.center, this.camera);
        const hits = this.raycaster.intersectObjects(this.hitTargets, false);
        for (const hit of hits) {
          const ud = hit.object.userData;
          if (ud.obstacle) {
            foundObs = ud.obstacle;
            break;
          }
          const h = ud.horse;
          if (!h || h.ridden || !h.present || hit.distance > INTERACT_RANGE) continue;
          if (ud.gate && !h.inStall) continue;
          found = h;
          break;
        }
      }
      if (found !== this.target || foundObs !== this.targetObs) {
        this.target = found;
        this.targetObs = foundObs;
        this.hud.setTarget(found, foundObs);
      }
    }

    refreshHitTargets() {
      this.hitTargets = [];
      for (const h of this.horses) this.hitTargets.push(...h.hitboxes, h.stall.gate.hit);
      this.hitTargets.push(...this.course.hitTargets());
    }

    // ------------------------------------------------------------ riding
    setRequested(h, g) {
      if (h.requested !== g) h.requested = g;
    }

    gaitUp() {
      if (this.mode !== 'riding') return;
      const h = this.rider;
      if (h.vit.drinking || h.requested >= GALLOP) return;
      const next = h.requested + 1;
      if (next > h.maxGait) {
        this.hud.toast(HR.STR[HR.lang][h.vit.exhausted ? 'toastLimitTired' : 'toastLimitThirst']);
        return;
      }
      this.setRequested(h, next);
      this.hud.pulse('gaitUp');
    }

    gaitDown() {
      if (this.mode !== 'riding') return;
      const h = this.rider;
      if (h.requested > HALT) this.setRequested(h, h.requested - 1);
      this.hud.pulse('gaitDown');
    }

    turnRate(h, s) {
      const walk = h.gaitSpeed(WALK);
      if (s <= walk) return HR.lerp(G[0].turn, G[1].turn, s / Math.max(0.01, walk));
      for (let i = 2; i < G.length; i++) {
        const hi = h.gaitSpeed(i);
        if (s <= hi) return HR.lerp(G[i - 1].turn, G[i].turn, HR.invLerp(h.gaitSpeed(i - 1), hi, s));
      }
      return G[G.length - 1].turn;
    }

    updateRiding(dt, mv, look) {
      const h = this.rider;
      const v = h.vit;
      const L = this.look;
      L.yaw = HR.clamp(L.yaw - look.x, -75, 75);
      L.pitch = HR.clamp(L.pitch + look.y, -30, 40);
      if (look.x || look.y) L.idle = 0;
      else L.idle += dt;
      if (L.idle > 1.25) {
        L.yaw = HR.damp(L.yaw, 0, 2.5, dt);
        L.pitch = HR.damp(L.pitch, 0, 2.5, dt);
      }

      if (h.jump) {
        this.updateJump(h, dt);
        this.classifyGait(h);
        this.hud.hideMeter();
        this.settleHorse(h);
        return;
      }
      if (h.balk) {
        this.updateBalk(h, dt);
        this.classifyGait(h);
        this.hud.hideMeter();
        this.settleHorse(h);
        return;
      }
      // competition countdown: wait at the start
      if (this.comp && this.comp.holdPlayer) {
        h.speed = HR.moveTowards(h.speed, 0, 8 * dt);
        h.steer = HR.damp(h.steer, 0, 6, dt);
        h.yawRate = 0;
        this.setRequested(h, HALT);
        this.classifyGait(h);
        this.hud.hideMeter();
        this.settleHorse(h);
        return;
      }

      // rein input -> requested gait
      const rein = mv.y;
      const braking = rein < R.brakeAt;
      if (v.drinking) this.setRequested(h, HALT);
      else if (h.requested === HALT) {
        if (rein > R.moveOff) this.setRequested(h, WALK);
      } else if (braking) this.setRequested(h, HALT);
      if (h.requested > h.maxGait) this.setRequested(h, h.maxGait);

      // speed with inertia
      let desired;
      if (v.drinking) desired = 0;
      else if (h.requested === HALT) desired = rein < R.reinBackAt && h.speed <= 0.05 ? -R.reinBack : 0;
      else desired = h.gaitSpeed(h.requested);
      const top = h.gaitSpeed(GALLOP);
      const norm = HR.clamp(Math.abs(h.speed) / top, 0, 1);
      const accelerating = desired * h.speed >= 0 && Math.abs(desired) > Math.abs(h.speed);
      const rate = accelerating ? R.accel * (1 - 0.6 * norm) * h.def.accel : (braking ? R.brake : R.decel) * (0.7 + 0.3 * norm);
      h.speed = HR.moveTowards(h.speed, desired, Math.max(0.05, rate) * dt);

      // steering: turning radius grows with speed
      let sx = mv.x;
      const m = Math.abs(sx);
      sx = m < R.deadZone ? 0 : Math.sign(sx) * HR.invLerp(R.deadZone, 1, m);
      if (v.drinking) sx = 0;
      h.steer = HR.damp(h.steer, sx, R.steerResponse, dt);
      h.yawRate = h.steer * this.turnRate(h, Math.abs(h.speed)) * h.turnMult;

      if (this.checkJumps(h, dt)) {
        if (h.jump) this.updateJump(h, dt);
        else if (h.balk) this.updateBalk(h, dt);
      } else {
        this.moveRidden(h, dt);
      }
      this.classifyGait(h);
      this.updateMeter(h);
      this.settleHorse(h);
    }

    /** Puts the horse on the ground (plus the current jump arc). */
    settleHorse(h) {
      h.groundY = this.world.heightAt(h.pos.x, h.pos.z);
      h.pos.y = h.groundY + (h.jump ? h.jump.lift || 0 : 0);
    }

    classifyGait(h) {
      const sp = Math.abs(h.speed);
      let g = HALT;
      if (sp >= h.gaitSpeed(WALK) * 0.3) {
        g = WALK;
        for (let i = 2; i < G.length; i++) if (sp >= (h.gaitSpeed(i - 1) + h.gaitSpeed(i)) / 2) g = i;
      }
      h.gait = g;
    }

    // ------------------------------------------------------------ jumping
    /** Predictive take-off check: is the horse about to reach the take-off spot of a fence this frame? */
    checkJumps(h, dt) {
      if (h.speed < 0.4) return false;
      const f = h.forward(_v1);
      const ahead = 0.95 + h.speed * dt;
      const cx = h.pos.x + f.x * ahead, cz = h.pos.z + f.z * ahead;
      for (const ob of this.course.list) {
        if (!ob.armed || ob.ignoreHorse === h) continue;
        const L = ob.toLocal(cx, cz, this._loc);
        if (Math.abs(L.lz) > ob.hd0 + 6 || Math.abs(L.lx) > ob.hw + 4) continue;
        const D = ob.dirToLocal(f.x, f.z, this._dir);
        if (L.lz * D.dz >= 0 || Math.abs(D.dz) < 0.34) continue;
        const perp = Math.abs(L.lz) - ob.hd0;
        if (perp > HR.Jump.takeoffDist(ob, h.speed) || perp < -0.3) continue;
        const crossX = L.lx + D.dx * (-L.lz / D.dz);
        if (Math.abs(crossX) > ob.pw - 0.12) continue;
        const angle = Math.acos(HR.clamp(Math.abs(D.dz), 0, 1)) / D2R;
        ob.armed = false;
        ob.armHorse = h;
        this.attemptJump(h, ob, angle, Math.sign(D.dz), crossX);
        return true;
      }
      return false;
    }

    attemptJump(h, ob, angle, dirSign, crossX) {
      const ev = HR.Jump.evaluate(h, ob, h.speed, angle);
      h.vit.stamina = Math.max(0, h.vit.stamina - HR.Jump.cost(ob));
      h.vit.sinceExert = 0;
      if (Math.random() > ev.pGo) {
        const runOut = angle > 28 || Math.random() < 0.3;
        this.startBalk(h, ob, runOut, crossX);
        HR.JumpStats.record(h.def.id, runOut ? 'runout' : 'refuse', ob.height);
        this.streak = 0;
        this.hud.jumpResult(runOut ? 'runout' : 'refuse', ev, ob, this.streak);
        if (this.comp) this.comp.onPlayerJump(ob, runOut ? 'runout' : 'refuse');
        return;
      }
      this.startJump(h, ob, Math.random() < ev.pClear, dirSign, ev);
    }

    startJump(h, ob, clear, dirSign, ev) {
      const L = ob.toLocal(h.pos.x, h.pos.z, this._loc);
      const f = h.forward(_v1);
      const D = ob.dirToLocal(f.x, f.z, this._dir);
      const toCentre = Math.abs(L.lz) / Math.max(0.34, Math.abs(D.dz));
      const dist = Math.max(2.4, 2 * toCentre);
      const v = Math.max(h.speed, 3.4);
      const T = HR.clamp(dist / v, 0.45, 1.15);
      const apex = Math.max(0.2, ob.height - 0.6 + (clear ? 0.2 + Math.random() * 0.12 : -0.08));
      h.jump = { ob, t: 0, T, vh: dist / T, apex, clear, dirSign, knocked: false, ev, speedIn: h.speed };
      ob.ignoreHorse = h;
      h.steer = 0;
      h.yawRate = 0;
      this.audio.jump();
    }

    updateJump(h, dt) {
      const J = h.jump;
      J.t += dt;
      const u = HR.clamp(J.t / J.T, 0, 1);
      h.speed = J.vh;
      h.yawRate = 0;
      this.moveRidden(h, dt);
      J.lift = J.apex * 4 * u * (1 - u);
      if (!J.clear && !J.knocked && u >= 0.45) {
        J.ob.knock(J.dirSign, J.ev.pClear < 0.3 ? 2 : 1);
        J.knocked = true;
        if (J.ob.natural) this.audio.thud();
        else this.audio.knock();
        this.onKnock(J.ob, J.dirSign);
      }
      if (u >= 1) this.landJump(h);
    }

    landJump(h) {
      const J = h.jump;
      h.jump = null;
      this.settleHorse(h);
      h.speed = J.speedIn * (J.clear ? 0.93 : 0.75);
      this.shake = J.clear ? 0.18 : 0.35;
      this.audio.land(J.clear);
      const outcome = J.clear ? 'clear' : 'down';
      HR.JumpStats.record(h.def.id, outcome, J.ob.height);
      this.streak = J.clear ? this.streak + 1 : 0;
      this.hud.jumpResult(outcome, J.ev, J.ob, this.streak);
      if (this.comp) this.comp.onPlayerJump(J.ob, outcome);
    }

    startBalk(h, ob, runOut, crossX) {
      const f = h.forward(_v1);
      const side = Math.sign(crossX) || (Math.random() < 0.5 ? -1 : 1);
      const k = runOut ? 1.3 : 0.35;
      const yawTo = Math.atan2(f.x + ob.ax.x * side * k, f.z + ob.ax.z * side * k);
      h.balk = { t: 0, dur: runOut ? 0.75 : 0.9, runOut, yawFrom: h.yaw, yawTo, speedFrom: h.speed };
      this.audio.refuse();
      if (!runOut) this.shake = 0.45;
    }

    updateBalk(h, dt) {
      const B = h.balk;
      B.t += dt;
      const u = HR.clamp(B.t / B.dur, 0, 1);
      h.setYaw(B.yawFrom + HR.wrapPi(B.yawTo - B.yawFrom) * HR.smooth(u));
      if (B.runOut) h.speed = HR.moveTowards(h.speed, Math.min(B.speedFrom, h.gaitSpeed(TROT)), 8 * dt);
      else h.speed = Math.max(0, h.speed - 17 * dt);
      h.yawRate = 0;
      h.steer = 0;
      this.moveRidden(h, dt);
      if (u >= 1) {
        h.balk = null;
        if (!B.runOut) {
          h.speed = 0;
          this.setRequested(h, HALT);
        } else if (h.requested > TROT) this.setRequested(h, TROT);
      }
    }

    /** Live success-chance meter for the fence the horse is heading at. */
    updateMeter(h) {
      if (h.speed < 0.3) {
        this.hud.hideMeter();
        return;
      }
      const f = h.forward(_v1);
      const cx = h.pos.x + f.x * 0.95, cz = h.pos.z + f.z * 0.95;
      let best = null, bestT = 26, bestAngle = 0;
      for (const ob of this.course.list) {
        if (ob.ignoreHorse === h) continue;
        const L = ob.toLocal(cx, cz, this._loc);
        const D = ob.dirToLocal(f.x, f.z, this._dir);
        if (L.lz * D.dz >= 0 || Math.abs(D.dz) < 0.34) continue;
        const t = -L.lz / D.dz;
        if (t <= 0 || t >= bestT) continue;
        if (Math.abs(L.lx + D.dx * t) > ob.pw + 0.6) continue;
        best = ob;
        bestT = t;
        bestAngle = Math.acos(HR.clamp(Math.abs(D.dz), 0, 1)) / D2R;
      }
      if (!best) {
        this.hud.hideMeter();
        return;
      }
      this.hud.showMeter(best, HR.Jump.evaluate(h, best, h.speed, bestAngle), bestT);
    }

    // ------------------------------------------------------------ course builder
    openBuilder() {
      if (this.mode !== 'foot' || this.mapId !== 'ranch') return;
      const S = HR.STR[HR.lang];
      if (this.net.inRoom && !this.net.isHost) {
        this.hud.toast(S.onlyHostBuilds);
        return;
      }
      const p = this.player;
      if (this.insideStable(p.x, p.z)) {
        this.hud.toast(S.notInStable);
        return;
      }
      if (this.course.list.length >= HR.OBS.MAX) {
        this.hud.toast(S.maxObstacles);
        return;
      }
      const spec = Object.assign({}, this.buildPrefs, { x: p.x + Math.sin(p.heading) * 5.5, z: p.z + Math.cos(p.heading) * 5.5, rot: p.heading });
      this.ghost = new HR.Obstacle(spec, this.scene, true);
      this.validateGhost();
      this.hud.openObstacle(null, this.ghost.spec);
    }

    validateGhost() {
      if (!this.ghost) return false;
      this.ghost.valid = this.course.canPlace(this.ghost.spec, null, this.horses, this.player);
      this.ghost.setGhost(this.ghost.valid);
      return this.ghost.valid;
    }

    /** Builder panel changed type/height/colour. Returns the resulting spec. */
    changeObstacle(target, changes) {
      if (!target) {
        this.ghost.update(changes);
        this.validateGhost();
        this.buildPrefs = { type: this.ghost.spec.type, h: this.ghost.spec.h, color: this.ghost.spec.color };
        HR.storage.set('buildPrefs', this.buildPrefs);
        return this.ghost.spec;
      }
      const next = HR.Obstacle.sanitize(Object.assign({}, target.spec, changes));
      if (!this.course.canPlace(next, target, this.horses, this.player)) {
        this.hud.toast(HR.STR[HR.lang].noRoom);
        return target.spec;
      }
      target.update(changes);
      this.course.save();
      this.refreshHitTargets();
      return target.spec;
    }

    placeGhost() {
      const S = HR.STR[HR.lang];
      if (!this.ghost) return false;
      if (!this.validateGhost()) {
        this.hud.toast(S.noRoom);
        return false;
      }
      const spec = this.ghost.spec;
      this.ghost.dispose();
      this.ghost = null;
      this.course.add(spec);
      this.refreshHitTargets();
      this.hud.toast(S.placed);
      this.audio.chime();
      return true;
    }

    cancelGhost() {
      if (this.ghost) {
        this.ghost.dispose();
        this.ghost = null;
      }
    }

    removeObstacle(ob) {
      this.course.remove(ob);
      this.refreshHitTargets();
      this.targetObs = null;
      this.hud.setTarget(this.target, null);
      this.hud.toast(HR.STR[HR.lang].removed);
    }

    clearCourse() {
      this.course.clear();
      this.refreshHitTargets();
      this.hud.toast(HR.STR[HR.lang].courseCleared);
    }

    restoreCourse() {
      this.course.restoreDefault();
      this.refreshHitTargets();
      this.hud.toast(HR.STR[HR.lang].courseRestored);
    }

    moveRidden(h, dt) {
      const W = this.world;
      h.setYaw(h.yaw - h.yawRate * D2R * (W.onIce(h.pos.x, h.pos.z) ? 0.7 : 1) * dt);
      const f = h.forward(_v1);
      // terrain: climbing and wading slow the horse; cliffs and deep water stop it
      let k = 1;
      h.climb = 0;
      if (W.kind === 'trail' && !h.jump) {
        const dir = h.speed < 0 ? -1 : 1;
        const g0 = W.heightAt(h.pos.x - f.x * 0.6, h.pos.z - f.z * 0.6), g1 = W.heightAt(h.pos.x + f.x * 0.6, h.pos.z + f.z * 0.6);
        h.climb = ((g1 - g0) / 1.2) * dir;
        if (h.climb > 0) k *= HR.clamp(1 - h.climb * 1.15, 0.35, 1);
        if (W.waterAt(h.pos.x, h.pos.z) > 0.15) k *= 0.55;
      }
      const ox = h.pos.x, oz = h.pos.z;
      h.pos.x += f.x * h.speed * k * dt;
      h.pos.z += f.z * h.speed * k * dt;
      if (W.kind === 'trail' && !h.jump && Math.abs(h.speed) > 0.01) {
        const dir = h.speed < 0 ? -1 : 1;
        const cx = h.pos.x + f.x * 0.95 * dir, cz = h.pos.z + f.z * 0.95 * dir;
        const deep = W.waterAt(cx, cz) > 0.95;
        const steep = (W.heightAt(cx + f.x * 0.5 * dir, cz + f.z * 0.5 * dir) - W.heightAt(cx - f.x * 0.5 * dir, cz - f.z * 0.5 * dir)) > 0.85;
        if (deep || steep) {
          h.pos.x = ox;
          h.pos.z = oz;
          const fast = Math.abs(h.speed) > h.gaitSpeed(TROT) * 0.9;
          if (fast) {
            this.shake = 0.3;
            this.audio.snort();
            if (h.requested > WALK) this.setRequested(h, WALK);
          }
          h.speed = 0;
          if (h === this.rider && this.time - (this.blockToastT || -9) > 2.5) {
            this.blockToastT = this.time;
            this.hud.toast(HR.STR[HR.lang][deep ? 'deepWater' : 'tooSteep']);
          }
          return;
        }
      }
      let px = 0, pz = 0;
      const cs = this.circlesA;
      for (let it = 0; it < 3; it++) {
        h.circles(cs);
        for (const c of cs) {
          const ox = c.x, oz = c.z;
          this.pushStatic(c, c.head);
          if (!c.head) this.course.pushCircle(c, h);
          for (const o of this.horses) if (o !== h) this.pushFromHorse(c, o);
          this.pushFromRemotes(c);
          const dx = c.x - ox, dz = c.z - oz;
          if (dx || dz) {
            h.pos.x += dx;
            h.pos.z += dz;
            px += dx;
            pz += dz;
            for (const c2 of cs) {
              c2.x += dx;
              c2.z += dz;
            }
          }
        }
      }
      const along = (px * f.x + pz * f.z) * (h.speed < 0 ? -1 : 1);
      if (along < -0.0005 && Math.abs(h.speed) > 0.05) {
        const lost = -along / dt / Math.max(0.2, k);
        const fast = Math.abs(h.speed) > h.gaitSpeed(TROT) * 0.9;
        if (fast && lost > Math.abs(h.speed) * 0.4) {
          h.speed *= 0.15;
          if (h.requested > WALK) this.setRequested(h, WALK);
          this.shake = 0.35;
          this.audio.snort();
        } else {
          h.speed = Math.sign(h.speed) * Math.max(0, Math.abs(h.speed) - lost);
        }
      }
    }

    pushStatic(c, ignoreLow) {
      const near = this.world.circlesNear(c.x, c.z);
      for (let i = 0; i < near.length; i++) {
        const o = near[i];
        if (ignoreLow && o.low) continue;
        const dx = c.x - o.x, dz = c.z - o.z;
        const rr = c.r + o.r;
        const d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr) continue;
        const d = Math.sqrt(d2) || 0.0001;
        const k = (rr - d) / d;
        c.x += dx * k;
        c.z += dz * k;
      }
      for (const b of this.world.colliders) {
        if (!b.on || (ignoreLow && b.low)) continue;
        const nx = c.x < b.x0 ? b.x0 : c.x > b.x1 ? b.x1 : c.x;
        const nz = c.z < b.z0 ? b.z0 : c.z > b.z1 ? b.z1 : c.z;
        const dx = c.x - nx, dz = c.z - nz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= c.r * c.r) continue;
        if (d2 > 1e-10) {
          const d = Math.sqrt(d2);
          const k = (c.r - d) / d;
          c.x += dx * k;
          c.z += dz * k;
        } else {
          const l = c.x - b.x0, r = b.x1 - c.x, f = c.z - b.z0, k2 = b.z1 - c.z;
          const mn = Math.min(l, r, f, k2);
          if (mn === l) c.x = b.x0 - c.r;
          else if (mn === r) c.x = b.x1 + c.r;
          else if (mn === f) c.z = b.z0 - c.r;
          else c.z = b.z1 + c.r;
        }
      }
    }

    pushFromHorse(c, h) {
      if (!h.present) return;
      const cs = h.circles(this.circlesB);
      for (const o of cs) {
        if (c.head && o.head) continue;
        const dx = c.x - o.x, dz = c.z - o.z;
        const rr = c.r + o.r;
        const d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr) continue;
        const d = Math.sqrt(d2) || 0.0001;
        const k = (rr - d) / d;
        c.x += dx * k;
        c.z += dz * k;
      }
    }

    // ------------------------------------------------------------ vitals
    tickVitals(h, dt) {
      const v = h.vit;
      const isRider = h === this.rider && this.mode === 'riding';
      const gait = isRider ? h.gait : HALT;
      const S = HR.STR[HR.lang];

      if (v.drinking) {
        v.drinkT += dt;
        v.thirst = HR.lerp(v.drinkFrom, 100, HR.clamp(v.drinkT / R.drinkTime, 0, 1));
        if (v.drinkT >= R.drinkTime) {
          v.thirst = 100;
          v.drinking = false;
          if (isRider) {
            this.hud.toast(S.toastDrank);
            this.audio.chime();
          }
        }
      } else {
        let rate = h.def.thirst;
        if (gait === GALLOP) rate *= R.gallopThirstMul;
        if (isRider) rate *= this.world.thirstMul;
        const was = h.dehydrated;
        v.thirst = Math.max(0, v.thirst - rate * dt);
        if (!was && h.dehydrated && isRider) this.hud.toast(S.toastDehydrated);
      }

      let rate;
      if (gait === HALT) rate = R.regenHalt;
      else if (gait === WALK) rate = R.regenWalk;
      else if (gait === TROT) rate = -R.drainTrot;
      else if (gait === GALLOP) rate = -R.drainGallop;
      else rate = -R.drainCanter;
      // long-distance pace on the trails; climbing costs extra stamina, more the faster you go
      if (isRider && rate < 0) rate *= this.world.staminaMul;
      if (isRider && h.climb > 0.04 && gait > HALT) rate -= h.climb * 12 * HR.clamp(Math.abs(h.speed) / h.gaitSpeed(HR.CANTER), 0.25, 1.4);
      if (rate < 0) {
        v.sinceExert = 0;
        v.stamina = Math.max(0, v.stamina + rate * dt);
      } else {
        v.sinceExert += dt;
        if (v.sinceExert >= R.regenDelay) v.stamina += rate * dt;
      }
      v.stamina = HR.clamp(v.stamina, 0, h.effMaxStamina);

      if (!v.exhausted && v.stamina <= 0) {
        v.exhausted = true;
        if (isRider) {
          this.hud.toast(S.toastExhausted);
          this.audio.snort();
        }
      } else if (v.exhausted) {
        const at = Math.min(h.maxStamina * R.recoverAt, h.effMaxStamina * 0.95);
        if (v.stamina >= at) {
          v.exhausted = false;
          if (isRider) this.hud.toast(S.toastRecovered);
        }
      }
    }

    inTroughZone(h) {
      const src = this.drinkSource(h);
      return src === 'trough' || src === 'water';
    }

    /** What the horse could drink from right now: 'trough' | 'water' | 'salt' | null. */
    drinkSource(h) {
      const n = h.nose(_v2);
      for (const tr of this.world.troughs) if (HR.troughContains(tr, n.x, n.z)) return 'trough';
      const W = this.world;
      if (W.kind !== 'trail') return null;
      const f = h.forward(_v3);
      for (const k of [0, 0.5, 1.0]) {
        const x = n.x + f.x * k, z = n.z + f.z * k;
        const depth = W.waterAt(x, z);
        if (depth > 0.03 && h.groundY - (W.heightAt(x, z) + depth) < 1.3) return W.freshWater ? 'water' : 'salt';
      }
      return null;
    }

    canDrink(h) {
      return this.mode === 'riding' && h === this.rider && !h.vit.drinking && Math.abs(h.speed) <= R.drinkMaxSpeed && h.vit.thirst < 99.5 && this.inTroughZone(h);
    }

    canDismount(h) {
      return this.mode === 'riding' && this.mapId === 'ranch' && Math.abs(h.speed) < 0.35 && !h.vit.drinking;
    }

    drink() {
      const h = this.rider;
      if (!h || !this.canDrink(h)) return;
      h.vit.drinking = true;
      h.vit.drinkT = 0;
      h.vit.drinkFrom = h.vit.thirst;
      h.speed = 0;
      h.steer = 0;
      this.setRequested(h, HALT);
      this.audio.drink();
    }

    // ------------------------------------------------------------ animation
    animateHorses(dt) {
      const camPos = this.camera.position;
      const W = this.world;
      for (let i = 0; i < this.horses.length; i++) {
        const h = this.horses[i];
        if (!h.present) {
          if (h.group.visible) {
            h.group.visible = false;
            h.reins.hide();
          }
          _m.makeScale(0, 0, 0);
          this.blobs.setMatrixAt(i, _m);
          continue;
        }
        if (!h.group.visible) h.group.visible = true;
        const isRider = h === this.rider && this.mode === 'riding';
        h.setLod(isRider || h === this.rider || h.pos.distanceToSquared(camPos) < HR.Gfx.q.lod * HR.Gfx.q.lod ? 'hi' : 'lo');
        const far = h.pos.distanceToSquared(camPos) > 80 * 80;
        if (!far || isRider) {
          const onStrike = isRider && !h.jump ? (leg, strength) => {
            this.audio.hoof(this.world.surfaceAt(h.pos.x, h.pos.z), 0.35 + strength * 0.9);
            this.hoofFx(h.pos.x, h.pos.z, h.yaw, leg, Math.abs(h.speed));
          } : null;
          HR.animateHorse(h, dt, h.speed, h.speedMult, isRider || Math.abs(h.speed) > 0.05 ? h.gait : HALT, h.steer, h.vit.drinking || !!h.grazing, onStrike);
        }
        // stand with the slope: pitch fully, roll a little
        let tp = 0, tr = 0;
        if (W.kind === 'trail') {
          const sn = Math.sin(h.yaw), cs = Math.cos(h.yaw);
          const fwd = (W.heightAt(h.pos.x + sn * 0.9, h.pos.z + cs * 0.9) - W.heightAt(h.pos.x - sn * 0.9, h.pos.z - cs * 0.9)) / 1.8;
          const lat = (W.heightAt(h.pos.x + cs * 0.6, h.pos.z - sn * 0.6) - W.heightAt(h.pos.x - cs * 0.6, h.pos.z + sn * 0.6)) / 1.2;
          tp = -Math.atan(fwd);
          tr = Math.atan(lat) * 0.35;
        }
        h.tilt.p = HR.damp(h.tilt.p, tp, 9, dt);
        h.tilt.r = HR.damp(h.tilt.r, tr, 9, dt);
        h.group.rotation.x = h.tilt.p;
        h.group.rotation.z = h.tilt.r;
        h.group.updateMatrixWorld(true);
        this.updateReins(h);
        const lift = Math.max(0, h.pos.y - h.groundY);
        const sh = 1 - Math.min(0.5, lift * 0.3);
        if (W.kind === 'trail') {
          const gx = W.heightAt(h.pos.x + 0.8, h.pos.z) - W.heightAt(h.pos.x - 0.8, h.pos.z), gz = W.heightAt(h.pos.x, h.pos.z + 0.8) - W.heightAt(h.pos.x, h.pos.z - 0.8);
          _q2.setFromUnitVectors(HR.UP, _v4.set(-gx / 1.6, 1, -gz / 1.6).normalize());
          _q1.setFromAxisAngle(HR.UP, h.yaw).premultiply(_q2);
        } else _q1.setFromAxisAngle(HR.UP, h.yaw);
        _m.compose(_v1.set(h.pos.x, h.groundY + 0.05, h.pos.z), _q1, _v3.set(1.25 * sh, 1, 2.9 * sh));
        this.blobs.setMatrixAt(i, _m);
      }
      this.blobs.instanceMatrix.needsUpdate = true;
    }

    updateReins(h) {
      const b = h.tackObj.bridle;
      if (!b) return;
      const att = b.info.attach;
      const sock = h.sockets.bridle;
      const a0 = sock.localToWorld(_v1.copy(att[0]));
      const a1 = sock.localToWorld(_v2.copy(att[1]));
      let b0, b1, sag;
      const held = h.ridden && this.xrReinPoints ? this.xrReinPoints(h, _v3, _v4) : 0;
      if (held) {
        b0 = _v3;
        b1 = _v4;
        sag = held;
      } else if (h.ridden && this.figureHands(h, (b0 = _v3), (b1 = _v4))) {
        sag = 0.05;
      } else if (h.ridden && this.hands.visible && this.hands.parent === h.anchor) {
        b0 = h.anchor.localToWorld(_v3.set(0.085, -0.44, 0.68));
        b1 = h.anchor.localToWorld(_v4.set(-0.085, -0.44, 0.68));
        sag = 0.05;
      } else {
        const s = h.tackObj.saddle;
        const sock2 = s ? h.sockets.saddle : h.sockets.withers;
        const p = s ? s.info.pommel : HR.V(0, 0, 0);
        b0 = sock2.localToWorld(_v3.set(p.x + 0.07, p.y - 0.02, p.z - 0.04));
        b1 = sock2.localToWorld(_v4.set(p.x - 0.07, p.y - 0.02, p.z - 0.04));
        sag = 0.12;
      }
      h.reins.update(a0, a1, b0, b1, sag);
    }

    // ------------------------------------------------------------ camera
    riderPose(h, outPos, outQ, extra) {
      h.anchor.getWorldPosition(outPos);
      h.anchor.getWorldQuaternion(outQ);
      const L = this.look;
      const P = h.anim.prof;
      const ph = h.anim.phase;
      const motion = HR.clamp(Math.abs(h.speed) / Math.max(0.01, h.gaitSpeed(WALK) * 0.6), 0, 1);
      let lat = 0, roll = 0, shx = 0, shy = 0, shr = 0;
      if (extra) {
        lat = Math.sin(ph) * P.lat * motion;
        roll = Math.sin(ph) * P.roll * motion - h.steer * 4 * HR.clamp(Math.abs(h.speed) / 6, 0, 1);
        if (P.vib > 0.0001) {
          const nt = this.time * 28;
          shx = (HR.vnoise(nt, 0.37, 3) - 0.5) * 2 * P.vib;
          shy = (HR.vnoise(1.91, nt, 5) - 0.5) * 2 * P.vib;
          shr = (HR.vnoise(nt * 0.8, 4.2, 9) - 0.5) * 2 * P.vib * 60;
        }
        if (this.shake > 0) {
          shy += Math.sin(this.time * 60) * this.shake * 0.05;
          shr += Math.sin(this.time * 47) * this.shake * 3;
        }
      }
      const drink = HR.smooth(h.anim.drinkW);
      outPos.add(_v4.set(lat + shx, shy, 0).applyQuaternion(outQ));
      const jumpComp = (h.bones.body.rotation.x * 0.5 * (h.anim.jumpW || 0)) / D2R;
      const slopeComp = (h.group.rotation.x * 0.45) / D2R;
      roll += (h.group.rotation.z * 0.8) / D2R;
      _e.set((RIDER_BASE_PITCH + L.pitch - drink * 26 + shr + jumpComp + slopeComp) * D2R, Math.PI + L.yaw * D2R, roll * D2R, 'YXZ');
      outQ.multiply(_q2.setFromEuler(_e));
    }

    updateRiderCamera(dt) {
      const h = this.rider;
      this.shake = Math.max(0, this.shake - dt);
      this.riderPose(h, this.camera.position, this.camera.quaternion, true);
      const trot = h.gaitSpeed(TROT), top = h.gaitSpeed(GALLOP);
      const fov = this.baseFov + 7 * HR.invLerp(trot, top, Math.abs(h.speed));
      this.camera.fov = HR.damp(this.camera.fov, fov, 3, dt);
      this.camera.updateProjectionMatrix();
    }

    // ------------------------------------------------------------ mount / dismount
    startMount(h) {
      if (!h || this.mode !== 'foot') return;
      if (!h.rideable) {
        this.hud.toast(HR.STR[HR.lang].needTack);
        this.hud.openTack(h);
        return;
      }
      if (h.bareback) this.hud.toast(HR.STR[HR.lang].barebackToast, 3);
      if (h.vit.drinking) return;
      this.mode = 'mounting';
      this.target = null;
      this.hud.setTarget(null);
      this.trans = { t: 0, dur: 1.2, h, fromPos: this.camera.position.clone(), fromQ: this.camera.quaternion.clone() };
      if (h.inStall) {
        this.world.openGate(h.stall);
        this.audio.gate();
      }
      h.ridden = true;
      h.speed = 0;
      h.requested = HALT;
      h.gait = HALT;
      this.look.yaw = this.look.pitch = 0;
      HR.storage.set('lastHorse', h.def.id);
      this.audio.snort();
    }

    startDismount() {
      const h = this.rider;
      if (!h || !this.canDismount(h)) return;
      const spot = this.findDismountSpot(h);
      this.mode = 'dismounting';
      this.hands.visible = false;
      h.anchor.remove(this.hands);
      h.speed = 0;
      h.steer = 0;
      h.requested = HALT;
      h.gait = HALT;
      const heading = Math.atan2(h.pos.x - spot.x, h.pos.z - spot.z);
      this.player.x = spot.x;
      this.player.z = spot.z;
      this.player.heading = heading;
      this.player.pitch = -8;
      this.player.vx = this.player.vz = 0;
      this.trans = { t: 0, dur: 0.8, h, fromPos: this.camera.position.clone(), fromQ: this.camera.quaternion.clone() };
    }

    findDismountSpot(h) {
      const s = Math.sin(h.yaw), c = Math.cos(h.yaw);
      // left side first (horse's left = +X in model space), then right, behind, front
      const cand = [
        [h.pos.x + c * 1.3, h.pos.z - s * 1.3],
        [h.pos.x - c * 1.3, h.pos.z + s * 1.3],
        [h.pos.x - s * 2.4, h.pos.z - c * 2.4],
        [h.pos.x + s * 2.6, h.pos.z + c * 2.6],
      ];
      for (const [x, z] of cand) {
        const circ = { x, z, r: PLAYER_R };
        this.pushStatic(circ, false);
        for (const o of this.horses) this.pushFromHorse(circ, o);
        this.pushFromRemotes(circ);
        if (Math.hypot(circ.x - x, circ.z - z) < 0.02) return { x, z };
      }
      const circ = { x: cand[0][0], z: cand[0][1], r: PLAYER_R };
      for (let i = 0; i < 4; i++) {
        this.pushStatic(circ, false);
        for (const o of this.horses) this.pushFromHorse(circ, o);
      }
      return { x: circ.x, z: circ.z };
    }

    updateTransition(dt) {
      const tr = this.trans;
      tr.t = Math.min(1, tr.t + dt / tr.dur);
      const k = HR.smooth(tr.t);
      if (this.mode === 'mounting') {
        this.riderPose(tr.h, _v1, _q1, false);
      } else {
        const p = this.player;
        _v1.set(p.x, EYE, p.z);
        _e.set(p.pitch * D2R, p.heading + Math.PI, 0, 'YXZ');
        _q1.setFromEuler(_e);
      }
      this.camera.position.lerpVectors(tr.fromPos, _v1, k);
      this.camera.position.y += Math.sin(tr.t * Math.PI) * (this.mode === 'mounting' ? 0.4 : 0.15);
      this.camera.quaternion.slerpQuaternions(tr.fromQ, _q1, k);
      if (tr.t >= 1) {
        if (this.mode === 'mounting') {
          this.mode = 'riding';
          this.rider = tr.h;
          tr.h.anchor.add(this.hands);
          this.hands.visible = true;
          this.hud.showRiding(true);
        } else {
          tr.h.ridden = false;
          this.rider = null;
          this.mode = 'foot';
          this.hud.showRiding(false);
        }
        this.trans = null;
      }
    }

    // ------------------------------------------------------------ actions
    updateActions() {
      let a = 'none', b = 'none';
      if (this.mode === 'foot' && this.targetObs && !this.target && !this.input.blocked) {
        a = 'edit';
      } else if (this.mode === 'foot' && this.target && !this.input.blocked) {
        if (!this.target.rideable) {
          a = 'tack';
          b = 'bareback';
        } else {
          a = 'mount';
          b = 'tack';
        }
      } else if (this.mode === 'riding') {
        const h = this.rider;
        if (!h.vit.drinking) {
          if (this.canDrink(h)) {
            a = 'drink';
            if (this.canDismount(h)) b = 'dismount';
          } else if (this.canDismount(h)) a = 'dismount';
        }
      }
      if (a !== this.actions[0] || b !== this.actions[1]) {
        this.actions = [a, b];
        this.hud.setActions(a, b);
      }
    }

    doAction(a) {
      if (this.paused || this.mode === 'title') return;
      if (a === 'tack' && this.target) this.hud.openTack(this.target);
      else if (a === 'mount' && this.target) this.startMount(this.target);
      else if (a === 'dismount') this.startDismount();
      else if (a === 'drink') this.drink();
      else if (a === 'edit' && this.targetObs) this.hud.openObstacle(this.targetObs, this.targetObs.spec);
      else if (a === 'bareback' && this.target) this.rideBareback(this.target);
    }

    /** Bridle only, no saddle – and up we go. */
    rideBareback(h) {
      if (h.tack.saddle) h.unequip('saddle');
      if (!h.tack.bridle) h.equip('classic');
      this.saveTack();
      this.startMount(h);
    }

    returnHorses() {
      if (this.mapId !== 'ranch') return;
      for (const h of this.horses) {
        if (h.ridden) continue;
        h.placeInStall();
        this.world.closeGate(h.stall);
      }
      this.hud.toast(HR.STR[HR.lang].toastReturned);
    }

    // ------------------------------------------------------------ helpers
    insideStable(x, z) {
      return this.mapId === 'ranch' && Math.abs(x) < 5.8 && z > -10.1 && z < 10.1;
    }

    surfaceAt(x, z) {
      return this.world.surfaceAt(x, z);
    }
  }

  // ================================================================= HUD
  class Hud {
    constructor(game) {
      this.g = game;
      this.el = {};
      for (const id of ['hud', 'title', 'vitals', 'horseName', 'stFill', 'stCap', 'stVal', 'thFill', 'thVal', 'gaitBox', 'gaitBadge', 'status', 'crosshair', 'target', 'gaitBtns', 'gaitUp', 'gaitDown', 'actPrimary', 'actSecondary', 'drinkRing', 'toast', 'menuBtn', 'menu', 'help', 'helpList', 'tackPanel', 'tpTitle', 'tpStats', 'tpSaddles', 'tpBridles', 'tpHint', 'tpClose', 'tpDone', 'playBtn', 'langBtn', 'helpBtn', 'mResume', 'mLang', 'mSound', 'mReturn', 'mHelp', 'helpClose', 'rotate', 'loading', 'joyBase', 'buildBtn', 'jumpMeter', 'jmName', 'jmPct', 'jmFill', 'jmSpeed', 'jmAngle', 'jmHeight', 'jmHint', 'obsPanel', 'opTitle', 'opClose', 'opTypes', 'opHeights', 'opColors', 'opInfo', 'opRotate', 'opRemove', 'opReset', 'opPlace', 'stats', 'statsBody', 'statsClose', 'statsReset', 'mStats', 'mClear', 'mDefault', 'tpBare']) {
        this.el[id] = $(id);
      }
      const E = this.el;
      const inp = game.input;
      inp.bindButton(E.gaitUp, 'gaitUp');
      inp.bindButton(E.gaitDown, 'gaitDown');
      inp.bindButton(E.actPrimary, 'primary');
      inp.bindButton(E.actSecondary, 'secondary');
      inp.bindButton(E.menuBtn, 'menu');
      inp.bindButton(E.buildBtn, 'build');
      inp.on('build', () => game.openBuilder());

      const tap = (el, fn) =>
        el.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          game.audio.unlock();
          game.audio.click();
          fn();
        });
      tap(E.playBtn, () => game.start());
      tap(E.langBtn, () => game.setLanguage(HR.lang === 'he' ? 'en' : 'he'));
      tap(E.helpBtn, () => this.showHelp(true));
      tap(E.helpClose, () => this.showHelp(false));
      tap(E.mResume, () => this.toggleMenu(false));
      tap(E.mLang, () => game.setLanguage(HR.lang === 'he' ? 'en' : 'he'));
      tap(E.mSound, () => {
        game.audio.setEnabled(!game.audio.enabled);
        this.applyLanguage();
      });
      E.mGfx = $('mGfx');
      tap(E.mGfx, () => {
        const L = HR.Gfx.LEVELS;
        game.setQuality(L[(L.indexOf(HR.Gfx.level) + 1) % L.length]);
      });
      tap(E.mReturn, () => {
        game.returnHorses();
        this.toggleMenu(false);
      });
      tap(E.mHelp, () => this.showHelp(true));
      tap(E.tpClose, () => this.closeTack());
      tap(E.tpDone, () => {
        const h = this.tackHorse;
        const ready = h && h.rideable;
        this.closeTack();
        if (ready) game.startMount(h);
      });
      tap(E.tpBare, () => {
        const h = this.tackHorse;
        if (!h) return;
        if (h.tack.saddle) {
          h.lastSaddle = h.tack.saddle;
          h.unequip('saddle');
          if (!h.tack.bridle) h.equip('classic');
        } else h.equip(h.lastSaddle || 'jumping');
        game.saveTack();
        this.renderTack();
      });
      tap(E.opClose, () => this.closeObstacle(false));
      tap(E.opRotate, () => this.changeObstacle({ rot: this.obsSpec.rot + Math.PI / 2 }));
      tap(E.opRemove, () => {
        const ob = this.obsTarget;
        this.closeObstacle(true);
        if (ob) game.removeObstacle(ob);
      });
      tap(E.opReset, () => {
        if (this.obsTarget) this.obsTarget.resetRails();
        this.renderObstacle();
      });
      tap(E.opPlace, () => {
        if (this.obsTarget) this.closeObstacle(true);
        else if (game.placeGhost()) this.closeObstacle(true);
        else this.renderObstacle();
      });
      tap(E.mStats, () => this.showStats(true));
      tap(E.statsClose, () => this.showStats(false));
      tap(E.statsReset, () => {
        HR.JumpStats.reset();
        this.renderStats();
      });
      tap(E.mClear, () => {
        game.clearCourse();
        this.toggleMenu(false);
      });
      tap(E.mDefault, () => {
        game.restoreCourse();
        this.toggleMenu(false);
      });
      ['tackPanel', 'obsPanel', 'stats', 'menu', 'help', 'title'].forEach((id) => {
        E[id].addEventListener('pointerdown', (e) => e.stopPropagation());
      });
      this.modalPause = false;
      this.initTrailUi();
      this.initNetUi();
      if (this.initCompUi) this.initCompUi();
      if (this.initViewUi) this.initViewUi();
      if (this.initFoalUi) this.initFoalUi();

      this.tackHorse = null;
      this.obsOpen = false;
      this.obsTarget = null;
      this.obsSpec = null;
      this.meterKey = '';
      this.toastTimer = 0;
      this.last = { st: -1, th: -1, cap: -1, gait: -1, status: null, exhausted: null, crit: null };
    }

    resize(w, h) {
      this.el.rotate.classList.toggle('show', h > w * 1.05);
    }

    applyLanguage() {
      const S = HR.STR[HR.lang];
      const E = this.el;
      E.langBtn.textContent = S.lang;
      E.mLang.textContent = S.lang;
      E.mSound.textContent = S.sound + ': ' + (this.g.audio.enabled ? S.on : S.off);
      if (E.mGfx) E.mGfx.textContent = S.graphics + ': ' + S.gfxLevels[HR.Gfx.level];
      E.helpList.innerHTML = S.help.map(([icon, text]) => '<li><span class="hi">' + icon + '</span><span>' + text + '</span></li>').join('');
      this.setActions(this.g.actions ? this.g.actions[0] : 'none', this.g.actions ? this.g.actions[1] : 'none');
      this.last.gait = -1;
      this.last.status = null;
      if (this.g.rider) E.horseName.textContent = this.g.rider.name;
      this.setTarget(this.g.target || null, this.g.targetObs || null);
      if (this.tackHorse) this.renderTack();
      if (this.obsOpen) this.renderObstacle();
      if (!this.el.stats.classList.contains('hidden')) this.renderStats();
      this.meterKey = '';
      this.applyTrailLanguage();
      this.applyNetLanguage();
    }

    showGame() {
      this.el.title.classList.add('hidden');
      this.el.hud.classList.remove('hidden');
      this.showRiding(false);
    }

    showRiding(on) {
      const E = this.el;
      E.vitals.classList.toggle('hidden', !on);
      E.gaitBox.classList.toggle('hidden', !on);
      E.gaitBtns.classList.toggle('hidden', !on);
      E.crosshair.classList.toggle('hidden', on);
      if (!on) this.hideMeter();
      if (on) {
        E.horseName.textContent = this.g.rider.name;
        this.last.gait = -1;
        this.last.st = this.last.th = -1;
      }
    }

    setTarget(h, ob) {
      const E = this.el;
      if (!h && ob) {
        const S = HR.STR[HR.lang];
        E.target.innerHTML = '<b>' + HR.esc(HR.obstacleType(ob.type).name[HR.lang]) + '</b> <span>' + Math.round(ob.height * 100) + ' ' + S.cm + '</span>';
        E.crosshair.classList.add('on');
        return;
      }
      if (!h) {
        E.target.textContent = '';
        E.crosshair.classList.remove('on');
        return;
      }
      const coat = HR.COATS[h.def.coat].name[HR.lang];
      E.target.innerHTML = '<b>' + HR.esc(h.name) + '</b> <span>' + HR.esc(coat) + '</span>';
      E.crosshair.classList.add('on');
    }

    setActions(a, b) {
      const S = HR.STR[HR.lang];
      const E = this.el;
      const label = { tack: S.tack, mount: S.mount, dismount: S.dismount, drink: S.drink, edit: S.edit, bareback: S.barebackAct, none: '' };
      const paint = (el, act) => {
        el.className = 'action act-' + act + (el === E.actSecondary ? ' small' : '') + (act === 'none' || this.tackHorse || this.obsOpen || this.modalPause ? ' hidden' : '');
        el.querySelector('span').textContent = label[act];
      };
      paint(E.actPrimary, a);
      paint(E.actSecondary, b);
    }

    pulse(id) {
      const el = this.el[id];
      el.classList.remove('pulse');
      void el.offsetWidth;
      el.classList.add('pulse');
    }

    toast(msg, seconds, kind) {
      const E = this.el;
      E.toast.textContent = msg;
      E.toast.className = 'show' + (kind ? ' ' + kind : '');
      this.toastTimer = seconds || 2.4;
    }

    update(dt) {
      const showBuild = this.g.mode === 'foot' && this.g.mapId === 'ranch' && !this.tackHorse && !this.obsOpen && !this.modalPause;
      if (showBuild === this.el.buildBtn.classList.contains('hidden')) this.el.buildBtn.classList.toggle('hidden', !showBuild);
      if (this.toastTimer > 0) {
        this.toastTimer -= dt;
        if (this.toastTimer <= 0) this.el.toast.classList.remove('show');
      }
      const g = this.g;
      if (this.tackHorse && this.tackStatsTimer !== undefined) {
        this.tackStatsTimer -= dt;
        if (this.tackStatsTimer <= 0) {
          this.renderTackStats();
          this.tackStatsTimer = 0.5;
        }
      }
      if (g.mode !== 'riding' || !g.rider) return;
      const h = g.rider;
      const v = h.vit;
      const E = this.el;
      const S = HR.STR[HR.lang];
      const L = this.last;

      const st = Math.round((v.stamina / h.maxStamina) * 1000) / 10;
      if (st !== L.st) {
        L.st = st;
        E.stFill.style.width = st + '%';
        E.stVal.textContent = Math.round(v.stamina) + '/' + h.maxStamina;
      }
      if (v.exhausted !== L.exhausted) {
        L.exhausted = v.exhausted;
        E.stFill.classList.toggle('tired', v.exhausted);
      }
      const cap = Math.round((1 - h.effMaxStamina / h.maxStamina) * 100);
      if (cap !== L.cap) {
        L.cap = cap;
        E.stCap.style.width = cap + '%';
      }
      const th = Math.round(v.thirst * 10) / 10;
      if (th !== L.th) {
        L.th = th;
        E.thFill.style.width = th + '%';
        E.thVal.textContent = Math.round(v.thirst) + '%';
        const crit = v.thirst < 20;
        if (crit !== L.crit) {
          L.crit = crit;
          E.thFill.classList.toggle('crit', crit);
        }
      }
      if (h.gait !== L.gait) {
        L.gait = h.gait;
        E.gaitBadge.textContent = S.gaits[h.gait];
        E.gaitBadge.className = 'g' + h.gait;
      }
      let status = '';
      const src = v.drinking ? null : g.drinkSource(h);
      if (v.drinking) status = S.stDrinking;
      else if (src === 'salt' && v.thirst < 99.5) status = S.saltWater;
      else if (v.exhausted) status = S.stExhausted;
      else if (h.dehydrated) status = S.stDehydrated;
      else if ((src === 'trough' || src === 'water') && v.thirst < 99.5 && Math.abs(h.speed) > R.drinkMaxSpeed) status = src === 'water' ? S.stDrinkWater : S.stHaltToDrink;
      else if (h.requested !== h.gait) status = S.stGoTo + S.gaits[h.requested];
      if (status !== L.status) {
        L.status = status;
        E.status.textContent = status;
      }
      const ring = v.drinking ? HR.clamp(v.drinkT / R.drinkTime, 0, 1) : 0;
      E.drinkRing.style.strokeDashoffset = String(Math.round((1 - ring) * 302));
      E.drinkRing.parentNode.classList.toggle('hidden', !v.drinking);
      if (v.drinking && E.actPrimary.classList.contains('hidden')) {
        E.actPrimary.classList.remove('hidden');
        E.actPrimary.className = 'action act-drink busy';
        E.actPrimary.querySelector('span').textContent = S.drink;
      }
    }

    // ------------------------------------------------------------ menus
    toggleMenu(force) {
      const open = force === undefined ? this.el.menu.classList.contains('hidden') : force;
      this.el.menu.classList.toggle('hidden', !open);
      this.g.paused = open || this.modalPause;
      this.g.input.setBlocked(open || !!this.tackHorse || this.obsOpen || this.modalPause);
      if (open) this.refreshMenu();
      if (!open) {
        this.showHelp(false);
        this.g.armBack();
      }
    }

    showHelp(on) {
      this.el.help.classList.toggle('hidden', !on);
    }

    // ------------------------------------------------------------ jump meter & results
    hideMeter() {
      if (!this.el.jumpMeter.classList.contains('hidden')) this.el.jumpMeter.classList.add('hidden');
      this.meterKey = '';
    }

    showMeter(ob, ev, dist) {
      const S = HR.STR[HR.lang];
      const E = this.el;
      const pct = Math.round(ev.p * 100);
      const key = [ob.spec.type, ob.spec.h, pct, ev.speedState, ev.angleState, ev.heightState, ev.gait, HR.lang].join('|');
      if (E.jumpMeter.classList.contains('hidden')) E.jumpMeter.classList.remove('hidden');
      if (key === this.meterKey) return;
      this.meterKey = key;
      E.jmName.textContent = HR.obstacleType(ob.type).name[HR.lang] + ' · ' + Math.round(ob.height * 100) + ' ' + S.cm;
      E.jmPct.textContent = S.chance + ' ' + pct + '%';
      E.jmFill.style.width = pct + '%';
      E.jumpMeter.dataset.level = pct >= 70 ? 'hi' : pct >= 40 ? 'mid' : 'lo';
      const chip = (el, label, text, cls) => {
        el.textContent = label + ': ' + text;
        el.className = 'chip ' + cls;
      };
      const sp = { slow: [S.sSlow, 'bad'], good: [S.sGood, 'ok'], fast: [S.sFast, 'warn'] }[ev.speedState];
      const an = { good: [S.aGood, 'ok'], sharp: [S.aSharp, 'warn'], bad: [S.aBad, 'bad'] }[ev.angleState];
      const ht = { easy: [S.hEasy, 'ok'], ok: [S.hOk, 'ok'], hard: [S.hHard, 'warn'], tooHigh: [S.hTooHigh, 'bad'] }[ev.heightState];
      chip(E.jmSpeed, S.fSpeed, sp[0], sp[1]);
      chip(E.jmAngle, S.fAngle, an[0], an[1]);
      chip(E.jmHeight, S.fHeight, ht[0], ht[1]);
      E.jmHint.textContent = ev.speedState === 'good' ? '' : S.recommended + S.gaits[ev.gait];
    }

    jumpResult(outcome, ev, ob, streak) {
      const S = HR.STR[HR.lang];
      const msg = { clear: S.rClear, down: ob.natural ? S.rTouch : S.rDown, refuse: S.rRefuse, runout: S.rRunOut }[outcome];
      let text = msg + ' · ' + S.rWas + ' ' + Math.round(ev.p * 100) + '%';
      if (outcome === 'clear' && streak >= 2) text += ' · ' + S.streak + ': ' + streak;
      this.toast(text, 3.2, outcome === 'clear' ? 'good' : 'bad');
    }

    // ------------------------------------------------------------ obstacle builder panel
    openObstacle(target, spec) {
      this.obsTarget = target;
      this.obsSpec = Object.assign({}, spec);
      this.obsOpen = true;
      this.g.input.setBlocked(true);
      this.el.obsPanel.classList.remove('hidden');
      this.renderObstacle();
      this.setActions(this.g.actions[0], this.g.actions[1]);
    }

    closeObstacle(done) {
      if (!this.obsTarget && !done) this.g.cancelGhost();
      this.obsOpen = false;
      this.obsTarget = null;
      this.el.obsPanel.classList.add('hidden');
      this.g.input.setBlocked(!this.el.menu.classList.contains('hidden') || !!this.tackHorse || this.modalPause);
      this.setActions(this.g.actions[0], this.g.actions[1]);
    }

    changeObstacle(changes) {
      if (changes.type) {
        const td = HR.obstacleType(changes.type);
        changes.h = HR.clamp(this.obsSpec.h, td.minH, td.maxH);
      }
      this.obsSpec = Object.assign({}, this.g.changeObstacle(this.obsTarget, changes));
      this.renderObstacle();
    }

    renderObstacle() {
      const S = HR.STR[HR.lang];
      const E = this.el;
      const spec = this.obsSpec;
      const td = HR.obstacleType(spec.type);
      const editing = !!this.obsTarget;
      E.opTitle.textContent = editing ? S.obsEdit : S.obsNew;

      E.opTypes.innerHTML = '';
      for (const t of HR.OBSTACLE_TYPES) {
        if (t.natural) continue;
        const b = document.createElement('button');
        b.className = 'opt' + (t.id === spec.type ? ' sel' : '');
        b.innerHTML = obstacleIcon(t.id) + '<span>' + HR.esc(t.name[HR.lang]) + '</span>';
        b.addEventListener('click', (e) => {
          e.preventDefault();
          this.g.audio.click();
          this.changeObstacle({ type: t.id });
        });
        E.opTypes.appendChild(b);
      }
      E.opHeights.innerHTML = '';
      for (const hgt of HR.HEIGHTS) {
        const b = document.createElement('button');
        const ok = hgt >= td.minH - 1e-6 && hgt <= td.maxH + 1e-6;
        b.className = 'chipbtn' + (Math.abs(hgt - spec.h) < 0.01 ? ' sel' : '');
        b.disabled = !ok;
        b.textContent = Math.round(hgt * 100);
        b.addEventListener('click', (e) => {
          e.preventDefault();
          this.g.audio.click();
          this.changeObstacle({ h: hgt });
        });
        E.opHeights.appendChild(b);
      }
      E.opColors.innerHTML = '';
      for (const c of HR.POLE_COLORS) {
        const b = document.createElement('button');
        b.className = 'swatch' + (c.id === spec.color ? ' sel' : '');
        b.style.background = 'repeating-linear-gradient(90deg,' + c.a + ' 0 12px,' + c.b + ' 12px 24px)';
        b.addEventListener('click', (e) => {
          e.preventDefault();
          this.g.audio.click();
          this.changeObstacle({ color: c.id });
        });
        E.opColors.appendChild(b);
      }

      // what this fence asks of a typical horse
      const avg = { def: { scope: 1.35 }, vit: { stamina: 100, exhausted: false }, maxStamina: 100, dehydrated: false, tack: {}, gaitSpeed: (g) => HR.GAITS[g].speed };
      const ev = HR.Jump.evaluate(avg, { type: spec.type, height: spec.h }, 0, 0);
      let info = '<div>' + HR.esc(td.desc[HR.lang]) + '</div><div>' + S.recommended + '<b>' + S.gaits[ev.gait] + '</b> · ' + S.idealSpeed + ' ~' + Math.round(ev.vIdeal * 3.6) + ' ' + S.kmh + '</div>';
      const ghostBad = !editing && this.g.ghost && !this.g.ghost.valid;
      info += '<div class="' + (ghostBad ? 'warn' : 'muted') + '">' + (ghostBad ? S.noRoom : editing ? '' : S.placeHint) + '</div>';
      E.opInfo.innerHTML = info;

      E.opRotate.textContent = S.rotate;
      E.opRemove.textContent = S.remove;
      E.opReset.textContent = S.resetRails;
      E.opRemove.classList.toggle('hidden', !editing);
      E.opReset.classList.toggle('hidden', !editing || !this.obsTarget.knocked);
      E.opPlace.textContent = editing ? S.done : S.place;
      E.opPlace.classList.toggle('dim', ghostBad);
    }

    // ------------------------------------------------------------ statistics
    showStats(on) {
      this.el.stats.classList.toggle('hidden', !on);
      if (on) this.renderStats();
    }

    renderStats() {
      const S = HR.STR[HR.lang];
      const rows = [];
      const tot = { att: 0, clear: 0, down: 0, ref: 0 };
      for (const h of this.g.horses) {
        const e = HR.JumpStats.entry(h.def.id);
        const ref = e.refuse + e.runout;
        tot.att += e.att;
        tot.clear += e.clear;
        tot.down += e.down;
        tot.ref += ref;
        rows.push('<tr><td>' + HR.esc(h.name) + '</td><td>' + e.att + '</td><td>' + e.clear + '</td><td>' + e.down + '</td><td>' + ref + '</td><td>' + (e.att ? Math.round((e.clear / e.att) * 100) + '%' : '–') + '</td><td>' + (e.best ? Math.round(e.best * 100) + ' ' + S.cm : '–') + '</td></tr>');
      }
      rows.push('<tr class="tot"><td>' + S.stTotal + '</td><td>' + tot.att + '</td><td>' + tot.clear + '</td><td>' + tot.down + '</td><td>' + tot.ref + '</td><td>' + (tot.att ? Math.round((tot.clear / tot.att) * 100) + '%' : '–') + '</td><td></td></tr>');
      this.el.statsBody.innerHTML =
        '<table><thead><tr><th>' + S.stHorse + '</th><th>' + S.stAttempts + '</th><th>' + S.stClear + '</th><th>' + S.stDown + '</th><th>' + S.stRefuse + '</th><th>' + S.stRate + '</th><th>' + S.stBest + '</th></tr></thead><tbody>' + rows.join('') + '</tbody></table>';
    }

    // ------------------------------------------------------------ tack panel
    openTack(h) {
      if (!h || h.ridden) return;
      this.tackHorse = h;
      this.g.input.setBlocked(true);
      this.el.tackPanel.classList.remove('hidden');
      this.renderTack();
      this.tackStatsTimer = 0.5;
      this.setActions(this.g.actions[0], this.g.actions[1]);
    }

    closeTack() {
      this.tackHorse = null;
      this.tackStatsTimer = undefined;
      this.el.tackPanel.classList.add('hidden');
      this.g.input.setBlocked(!this.el.menu.classList.contains('hidden') || this.modalPause);
      this.setActions(this.g.actions[0], this.g.actions[1]);
    }

    renderTack() {
      const h = this.tackHorse;
      const S = HR.STR[HR.lang];
      const E = this.el;
      E.tpTitle.textContent = h.name;
      const row = (slot, container) => {
        container.innerHTML = '';
        const items = [null].concat(HR.TACK.filter((t) => t.slot === slot));
        for (const it of items) {
          const btn = document.createElement('button');
          const selected = (it ? it.id : null) === h.tack[slot];
          btn.className = 'opt' + (selected ? ' sel' : '');
          const sw = it ? '<i style="background:' + it.swatch + '"></i>' : '<i class="none"></i>';
          let meta = '';
          if (it) {
            const parts = [];
            if (it.speed !== 1) parts.push(S.statSpeed + ' ×' + it.speed.toFixed(2));
            if (it.turn !== 1) parts.push(S.statAgility + ' ×' + it.turn.toFixed(2));
            meta = '<small>' + HR.esc(parts.join(' · ') || it.desc[HR.lang]) + '</small>';
          }
          if (!it && slot === 'saddle') meta = '<small>' + HR.esc(S.barebackOpt) + '</small>';
          btn.innerHTML = sw + '<span>' + HR.esc(it ? it.name[HR.lang] : S.none) + '</span>' + meta;
          btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.g.audio.click();
            if (it) h.equip(it.id);
            else h.unequip(slot);
            this.g.saveTack();
            this.renderTack();
          });
          container.appendChild(btn);
        }
      };
      row('saddle', E.tpSaddles);
      row('bridle', E.tpBridles);
      // one-tap switch for riding without a saddle
      E.tpBare.classList.toggle('sel', !h.tack.saddle);
      E.tpBare.innerHTML = '🐎 ' + HR.esc(S.barebackToggle) + ' <b>' + (h.tack.saddle ? S.off : S.on) + '</b>';
      E.tpHint.textContent = h.fullyTacked ? S.readyToRide : h.rideable ? S.readyBareback : S.needTack;
      E.tpHint.classList.toggle('ok', h.rideable);
      E.tpDone.textContent = h.rideable ? S.mountNow : S.done;
      E.tpDone.classList.toggle('go', h.rideable);
      this.renderTackStats();
    }

    renderTackStats() {
      const h = this.tackHorse;
      if (!h) return;
      const S = HR.STR[HR.lang];
      const v = h.vit;
      const coat = HR.COATS[h.def.coat].name[HR.lang];
      const bar = (label, val, max, cls) =>
        '<div class="mini"><span>' + label + '</span><b class="' + cls + '"><em style="width:' + HR.clamp((val / max) * 100, 0, 100).toFixed(1) + '%"></em></b><span>' + Math.round(val) + '/' + Math.round(max) + '</span></div>';
      this.el.tpStats.innerHTML =
        '<div class="kv"><span>' + S.coat + '</span><b>' + HR.esc(coat) + '</b></div>' +
        '<div class="kv"><span>' + S.statSpeed + '</span><b>×' + h.speedMult.toFixed(2) + '</b></div>' +
        '<div class="kv"><span>' + S.statStamina + '</span><b>' + h.maxStamina + '</b></div>' +
        '<div class="kv"><span>' + S.statAgility + '</span><b>×' + h.turnMult.toFixed(2) + '</b></div>' +
        '<div class="kv"><span>' + S.statThirst + '</span><b>' + (h.def.thirst * 60).toFixed(1) + S.perMin + '</b></div>' +
        '<div class="kv"><span>' + S.jumpAbility + '</span><b>' + h.def.scope.toFixed(2) + ' ' + S.m + '</b></div>' +
        '<div class="kv"><span>' + S.jumpRecord + '</span><b>' + HR.JumpStats.entry(h.def.id).clear + '/' + HR.JumpStats.entry(h.def.id).att + '</b></div>' +
        bar(S.stamina, v.stamina, h.maxStamina, 'st') +
        bar(S.thirst, v.thirst, 100, 'th');
    }
  }

  function obstacleIcon(type) {
    const post = '<rect x="6" y="6" width="4" height="30" rx="1" fill="#fff"/><rect x="62" y="6" width="4" height="30" rx="1" fill="#fff"/>';
    let body;
    if (type === 'cross') body = '<line x1="10" y1="12" x2="62" y2="32" stroke="#e5533f" stroke-width="5"/><line x1="10" y1="32" x2="62" y2="12" stroke="#f2f2f2" stroke-width="5"/>';
    else if (type === 'vertical') body = '<rect x="10" y="9" width="52" height="5" fill="#e5533f"/><rect x="10" y="19" width="52" height="5" fill="#f2f2f2"/><rect x="10" y="29" width="52" height="5" fill="#e5533f"/>';
    else if (type === 'oxer') body = '<rect x="10" y="13" width="52" height="5" fill="#f2f2f2"/><rect x="10" y="24" width="52" height="5" fill="#f2f2f2"/><rect x="14" y="8" width="52" height="5" fill="#3f7be0"/><rect x="14" y="19" width="52" height="5" fill="#3f7be0"/>';
    else body = '<rect x="10" y="10" width="52" height="25" fill="#b4573e"/><path d="M10 17h52M10 24h52M10 31h52M23 10v7M49 10v7M36 17v7M23 24v7M49 24v7" stroke="#d9cfc0" stroke-width="1.2"/><rect x="8" y="7" width="56" height="4" fill="#f0c02c"/>';
    return '<svg class="ico" viewBox="0 0 72 40">' + post + body + '<rect x="2" y="36" width="68" height="2" fill="#8a6a44"/></svg>';
  }

  HR.Game = Game;
  HR.Hud = Hud;
  HR.HorseEntity = Horse;
  HR.obstacleIcon = obstacleIcon;

  // ================================================================= boot
  HR.boot = function () {
    const loading = $('loading');
    const fail = (err) => {
      if (loading) loading.textContent = 'Error: ' + (err && err.message ? err.message : err);
      console.error(err);
    };
    Promise.all([HR.horseAssets || Promise.resolve(), HR.photoAssets || Promise.resolve()]).then(() =>
      requestAnimationFrame(() =>
        setTimeout(() => {
          try {
            HR.game = new Game();
            document.body.classList.add('ready');
          } catch (err) {
            fail(err);
          }
        }, 30)
      )
    );
  };
})(window.HR);
