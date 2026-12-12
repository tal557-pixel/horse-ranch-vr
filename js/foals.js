'use strict';
/* Horse Ranch 3D — foals: two foals in a paddock beside the stable. Pet, brush and treat them to build trust,
   lead them on a rope (around the ranch, or along on a ride: they follow the horse), train them on the lunge
   line and get them used to a saddle. Each training stage makes the foal grow, until it is ready to be ridden. */
(function (HR) {
  const T = THREE;
  const V = HR.V;
  const D2R = Math.PI / 180;
  const $ = (id) => document.getElementById(id);
  const { HALT, WALK, TROT, CANTER } = HR;
  const _a = new T.Vector3(), _b = new T.Vector3();

  const FOALS = [
    { id: 'shoko', base: 'ember', name: { he: 'שוקו', en: 'Shoko' }, star: true, blaze: false, socks: [0, 0, 1, 1] },
    { id: 'pitzi', base: 'patches', name: { he: 'פיצי', en: 'Pitzi' } },
  ];
  const PAD = { x0: 27, x1: 45, z0: -6, z1: 12, gz0: 1.2, gz1: 4.8 };
  const MULT = 0.72; // foal gait speeds relative to a grown horse
  const STAGES = 5;
  HR.FOAL_STAGES = STAGES;
  const inPad = (x, z, m) => x > PAD.x0 + m && x < PAD.x1 - m && z > PAD.z0 + m && z < PAD.z1 - m;

  // ================================================================= paddock (part of the ranch)
  function buildPaddock(g) {
    const W = g.ranch;
    const parts = [];
    const wood = HR.col('#8a6240'), dark = HR.col('#5c3e26'), roof = HR.col('#7a2f24');
    const box = (w, h, d, x, y, z, c, ry) => parts.push({ geo: new T.BoxGeometry(w, h, d), matrix: HR.trs(V(x, y, z), ry ? HR.eulerQ(0, ry, 0) : null), color: c, uv: 'raw' });
    const fence = (x0, z0, x1, z1) => {
      const len = Math.hypot(x1 - x0, z1 - z0), ry = Math.atan2(x1 - x0, z1 - z0);
      const n = Math.max(1, Math.round(len / 3));
      for (let i = 0; i <= n; i++) box(0.14, 1.3, 0.14, x0 + ((x1 - x0) * i) / n, 0.65, z0 + ((z1 - z0) * i) / n, dark);
      for (const y of [0.55, 1.1]) box(0.07, 0.12, len, (x0 + x1) / 2, y, (z0 + z1) / 2, wood, ry);
      W.colliders.push({ x0: Math.min(x0, x1) - 0.12, x1: Math.max(x0, x1) + 0.12, z0: Math.min(z0, z1) - 0.12, z1: Math.max(z0, z1) + 0.12, on: true, low: false });
    };
    fence(PAD.x0, PAD.z0, PAD.x1, PAD.z0);
    fence(PAD.x0, PAD.z1, PAD.x1, PAD.z1);
    fence(PAD.x1, PAD.z0, PAD.x1, PAD.z1);
    fence(PAD.x0, PAD.z0, PAD.x0, PAD.gz0);
    fence(PAD.x0, PAD.gz1, PAD.x0, PAD.z1);
    // open gate leaf swung back against the fence
    box(0.06, 1.1, PAD.gz1 - PAD.gz0, PAD.x0 - 1.7, 0.75, PAD.gz0 - 1.0, wood, Math.PI / 2);
    // field shelter in the far corner: posts, a sloped roof, hay rack and a small trough
    const sx0 = PAD.x1 - 5, sx1 = PAD.x1 - 0.3, sz0 = PAD.z1 - 6, sz1 = PAD.z1 - 0.3;
    for (const [x, z, h] of [[sx0, sz0, 2.4], [sx0, sz1, 2.4], [sx1, sz0, 2.0], [sx1, sz1, 2.0]]) {
      box(0.16, h, 0.16, x, h / 2, z, dark);
      W.colliders.push({ x0: x - 0.12, x1: x + 0.12, z0: z - 0.12, z1: z + 0.12, on: true, low: false });
    }
    parts.push({ geo: new T.BoxGeometry(sx1 - sx0 + 0.8, 0.1, sz1 - sz0 + 0.8), matrix: HR.trs(V((sx0 + sx1) / 2, 2.25, (sz0 + sz1) / 2), HR.eulerQ(0, 0, -0.09)), color: roof, uv: 'raw' });
    box(sx1 - sx0, 1.6, 0.08, (sx0 + sx1) / 2, 1.0, sz1, wood);
    box(1.6, 0.7, 0.5, sx1 - 1.2, 0.9, sz1 - 0.4, dark);
    box(1.5, 0.12, 0.42, sx1 - 1.2, 1.28, sz1 - 0.4, HR.col('#cdb46a'));
    box(1.6, 0.5, 0.6, sx0 + 1.4, 0.25, sz1 - 0.5, HR.col('#9c968c'));
    box(1.45, 0.02, 0.45, sx0 + 1.4, 0.48, sz1 - 0.5, HR.col('#3f86b8'));
    W.colliders.push({ x0: sx0 + 0.55, x1: sx0 + 2.25, z0: sz1 - 0.85, z1: sz1 - 0.15, on: true, low: true });
    // sign
    const mesh = new T.Mesh(HR.mergeParts(parts), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
    mesh.castShadow = mesh.receiveShadow = true;
    W.root.add(mesh);
  }

  // ================================================================= a foal
  class Foal {
    constructor(g, spec, save) {
      this.g = g;
      this.spec = spec;
      this.id = spec.id;
      this.data = Object.assign({ trust: 10, stage: 0, lead: 0, lunge: 0, tack: 0 }, save || {});
      const base = HR.HORSES.find((d) => d.id === spec.base) || HR.HORSES[0];
      this.def = Object.assign({}, base, { id: 'foal_' + spec.id, name: spec.name });
      for (const k of ['star', 'blaze', 'socks']) if (spec[k] !== undefined) this.def[k] = spec[k];
      const h = Object.assign(HR.buildHorse(this.def), { def: this.def, anim: HR.makeAnimState(spec.id.length * 5.3), jump: null, balk: null, ridden: false });
      this.h = h;
      // foal proportions: long legs, big head, short tail
      for (const leg of h.bones.legs) {
        leg.upper.scale.setScalar(1.16);
        leg.lower.scale.setScalar(1.1);
      }
      h.bones.head.scale.setScalar(1.24);
      h.bones.neck.scale.setScalar(0.9);
      h.bones.tail.scale.setScalar(0.55);
      // lift so the (now longer) legs stand on the ground
      h.group.updateMatrixWorld(true);
      h.mesh.skeleton.update();
      let minY = Infinity;
      const P = h.mesh.geometry.attributes.position;
      for (let i = 0; i < P.count; i += 3) {
        h.mesh.getVertexPosition(i, _a);
        if (_a.y < minY) minY = _a.y;
      }
      this.lift = isFinite(minY) ? -minY : 0;
      h.group.position.y = this.lift;
      // rope halter (the lead rope clips on to it)
      const halter = HR.buildTack('rope');
      h.sockets.bridle.add(halter.mesh);
      this.attach = halter.info.attach;
      this.rope = new HR.Reins(g.scene);
      this.rope.setStyle(halter.info.reinColor, halter.info.reinWidth);
      this.obj = new T.Group();
      this.obj.add(h.group);
      g.scene.add(this.obj);
      for (const hb of h.hitboxes) hb.userData.foal = this;
      // position: in the paddock
      this.x = PAD.x0 + 4 + Math.random() * 10;
      this.z = PAD.z0 + 3 + Math.random() * 10;
      this.yaw = Math.random() * 6;
      this.speed = 0;
      this.gait = HALT;
      this.steer = 0;
      this.state = 'idle';
      this.wander = null;
      this.graze = 0;
      this.timer = 1 + Math.random() * 3;
      this.scaleNow = this.targetScale;
      this.cool = { pet: 0, brush: 0, treat: 0 };
      this.extraTack = null;
      this.hearts = [];
    }

    get name() {
      return this.spec.name[HR.lang];
    }
    get stage() {
      return this.data.stage;
    }
    get targetScale() {
      return 0.58 + 0.055 * this.data.stage;
    }
    gaitSpeed(gi) {
      return HR.GAITS[gi].speed * MULT;
    }

    save() {
      const all = HR.storage.get('foals', {});
      all[this.id] = this.data;
      HR.storage.set('foals', all);
    }

    placeNear(x, z, yaw) {
      this.x = x;
      this.z = z;
      this.yaw = yaw;
      this.speed = 0;
    }

    /** Where it wants to go and how fast (by state), then moves, collides and animates. */
    update(dt) {
      const g = this.g, W = g.world;
      const led = g.foalLead === this;
      this.obj.visible = led || g.mapId === 'ranch';
      if (!this.obj.visible) {
        this.rope.hide();
        return;
      }
      for (const k in this.cool) this.cool[k] = Math.max(0, this.cool[k] - dt);
      let tx = this.x, tz = this.z, want = 0;
      let grazing = false;
      if (this.state === 'lunge' && g.lunge && g.lunge.foal === this) {
        const L = g.lunge;
        const sp = this.gaitSpeed(L.gait) * (L.gait === HALT ? 0 : 1);
        this.speed = HR.moveTowards(this.speed, sp, 2.2 * dt);
        L.ang += (this.speed / L.r) * dt;
        const nx = L.cx + Math.sin(L.ang) * L.r, nz = L.cz + Math.cos(L.ang) * L.r;
        this.yaw = Math.atan2(nx - this.x, nz - this.z) || this.yaw;
        if (this.speed < 0.05) this.yaw = L.ang + Math.PI / 2;
        this.x = nx;
        this.z = nz;
      } else {
        if (led) {
          const riding = g.mode === 'riding' && g.rider;
          const lx = riding ? g.rider.pos.x : g.player.x, lz = riding ? g.rider.pos.z : g.player.z;
          const lyaw = riding ? g.rider.yaw : g.player.heading;
          const fx = Math.sin(lyaw), fz = Math.cos(lyaw);
          // walk at the leader's right shoulder (behind it when on foot)
          const side = riding ? 1.7 : 0.9, back = riding ? 0.6 : 1.5;
          tx = lx - fz * side - fx * back;
          tz = lz + fx * side - fz * back;
          const d = Math.hypot(tx - this.x, tz - this.z);
          if (d > 30) this.placeNear(tx, tz, lyaw);
          else if (d > 0.5) want = Math.min(this.gaitSpeed(4) * 1.05, (d - 0.3) * 1.8 + (riding ? Math.abs(g.rider.speed) * 0.9 : 0));
          // counts as leading practice while walking along
          if (this.speed > 0.4) this.leadDist(this.speed * dt);
        } else if (this.state === 'home') {
          // back to the paddock through its gate
          const inside = inPad(this.x, this.z, 0.5);
          const gx = PAD.x0 + (inside ? 3 : -2), gz = (PAD.gz0 + PAD.gz1) / 2;
          if (!inside && Math.hypot(this.x - gx, this.z - gz) > 1.5) {
            tx = gx;
            tz = gz;
            want = this.gaitSpeed(WALK) * 1.2;
          } else if (!inside) {
            tx = PAD.x0 + 4;
            tz = gz;
            want = this.gaitSpeed(WALK);
          } else this.state = 'idle';
        } else {
          // idle in the paddock: wander, graze, sometimes a playful trot
          this.timer -= dt;
          if (this.timer <= 0) {
            const r = Math.random();
            if (r < 0.45) {
              this.graze = 4 + Math.random() * 6;
              this.wander = null;
            } else {
              this.wander = { x: PAD.x0 + 2 + Math.random() * (PAD.x1 - PAD.x0 - 4), z: PAD.z0 + 2 + Math.random() * (PAD.z1 - PAD.z0 - 4), fast: r > 0.88 };
              this.graze = 0;
            }
            this.timer = 5 + Math.random() * 7;
          }
          if (this.graze > 0) {
            this.graze -= dt;
            grazing = true;
          } else if (this.wander) {
            tx = this.wander.x;
            tz = this.wander.z;
            if (Math.hypot(tx - this.x, tz - this.z) < 0.8) this.wander = null;
            else want = this.gaitSpeed(this.wander.fast ? TROT : WALK);
          }
          // keep a respectful distance from the player
          const p = g.player;
          if (g.mode === 'foot' && Math.hypot(p.x - this.x, p.z - this.z) < 1.1) {
            tx = this.x + (this.x - p.x);
            tz = this.z + (this.z - p.z);
            want = Math.max(want, 1);
          }
        }
        const err = HR.wrapPi(Math.atan2(tx - this.x, tz - this.z) - this.yaw);
        const rate = (120 - Math.min(80, this.speed * 12)) * D2R;
        const turn = want > 0.05 ? HR.clamp(err * 3, -rate, rate) : 0;
        this.yaw = HR.wrapPi(this.yaw + turn * dt);
        this.steer = HR.damp(this.steer, -turn / rate, 5, dt);
        want *= HR.clamp(1.25 - Math.abs(err) * 0.8, 0.25, 1);
        this.speed = HR.moveTowards(this.speed, want, (want > this.speed ? 2.6 : 4.0) * dt);
        this.x += Math.sin(this.yaw) * this.speed * dt;
        this.z += Math.cos(this.yaw) * this.speed * dt;
        const c = { x: this.x, z: this.z, r: 0.38 };
        g.pushStatic(c, false);
        this.x = c.x;
        this.z = c.z;
      }
      // gait from speed (for the animation)
      let gi = HALT;
      if (this.speed > this.gaitSpeed(WALK) * 0.3) {
        gi = WALK;
        for (let i = 2; i < HR.GAITS.length; i++) if (this.speed >= (this.gaitSpeed(i - 1) + this.gaitSpeed(i)) / 2) gi = i;
      }
      this.gait = gi;
      this.scaleNow = HR.moveTowards(this.scaleNow, this.targetScale, dt * 0.05);
      this.obj.scale.setScalar(this.scaleNow);
      this.obj.position.set(this.x, W.heightAt(this.x, this.z), this.z);
      this.obj.rotation.set(0, this.yaw, 0);
      HR.animateHorse(this.h, dt, this.speed / this.scaleNow * 0.62, MULT / this.scaleNow * 0.62, gi, this.steer, grazing, null);
      this.updateHearts(dt);
      this.updateRope();
    }

    updateRope() {
      const g = this.g;
      const leading = g.foalLead === this || (g.lunge && g.lunge.foal === this);
      if (!leading) {
        this.rope.hide();
        return;
      }
      this.obj.updateMatrixWorld(true);
      const a = this.h.sockets.bridle.localToWorld(_a.copy(this.attach[0]));
      const b = _b;
      if (!g.handPoint(b)) {
        this.rope.hide();
        return;
      }
      this.rope.update(a, a, b, b, g.lunge ? 0.35 : 0.22);
    }

    leadDist(d) {
      this.data.lead += d;
      this.leadAcc = (this.leadAcc || 0) + d;
      if (this.leadAcc > 40) {
        this.leadAcc = 0;
        this.addTrust(1);
        this.g.checkFoalStage(this);
      }
    }

    addTrust(n) {
      this.data.trust = HR.clamp(this.data.trust + n, 0, 100);
    }

    heart(emoji) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const x = c.getContext('2d');
      x.font = '48px system-ui, "Noto Color Emoji", sans-serif';
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.fillText(emoji || '❤️', 32, 36);
      const tex = new T.CanvasTexture(c);
      tex.colorSpace = T.SRGBColorSpace;
      const sp = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
      sp.scale.setScalar(0.45);
      sp.position.set(this.x + (Math.random() - 0.5) * 0.4, this.g.world.heightAt(this.x, this.z) + 1.7 * this.scaleNow + 0.4, this.z);
      sp.userData.t = 1.4;
      this.g.scene.add(sp);
      this.hearts.push(sp);
    }

    updateHearts(dt) {
      for (let i = this.hearts.length - 1; i >= 0; i--) {
        const sp = this.hearts[i];
        sp.userData.t -= dt;
        sp.position.y += dt * 0.6;
        sp.material.opacity = HR.clamp(sp.userData.t, 0, 1);
        if (sp.userData.t <= 0) {
          this.g.scene.remove(sp);
          sp.material.map.dispose();
          sp.material.dispose();
          this.hearts.splice(i, 1);
        }
      }
    }

    /** A saddle on its back for a few seconds (tack training). */
    showTack(sec) {
      this.hideTack();
      this.extraTack = HR.buildTack('western').mesh;
      this.h.sockets.saddle.add(this.extraTack);
      this.tackT = sec;
    }
    hideTack() {
      if (this.extraTack) {
        this.extraTack.parent.remove(this.extraTack);
        this.extraTack.traverse((o) => o.isMesh && o.geometry && o.geometry.dispose && 0);
        this.extraTack = null;
      }
    }
  }

  // ================================================================= game side
  const upd0 = HR.Game.prototype.update;
  Object.assign(HR.Game.prototype, {
    initFoals() {
      buildPaddock(this);
      const saved = HR.storage.get('foals', {});
      this.foals = FOALS.map((s) => new Foal(this, s, saved[s.id]));
      this.foalLead = null;
      this.lunge = null;
      this.targetFoal = null;
    },

    /** World position of the hand that holds the rope (first or third person, riding or on foot). */
    handPoint(out) {
      const F = this.selfFig;
      if (F && F.root.visible && this.viewK > 0.12) {
        F.armR.hand.getWorldPosition(out);
        return true;
      }
      if (this.mode === 'riding' && this.rider) {
        this.rider.anchor.localToWorld(out.set(-0.1, -0.45, 0.62));
        return true;
      }
      if (this.mode === 'foot') {
        this.camera.updateMatrixWorld();
        this.camera.localToWorld(out.set(0.22, -0.45, -0.5));
        return true;
      }
      return false;
    },

    updateFoals(dt) {
      if (!this.foals) return;
      for (const f of this.foals) {
        f.update(dt);
        if (f.tackT > 0 && (f.tackT -= dt) <= 0) f.hideTack();
      }
      if (this.lunge) this.updateLunge(dt);
    },

    startLead(f) {
      const S = HR.STR[HR.lang];
      if (this.foalLead && this.foalLead !== f) this.releaseFoal(true);
      this.foalLead = f;
      f.state = 'lead';
      this.hud.toast(S.foalLeading.replace('{n}', f.name), 3, 'good');
      this.audio.snort();
    },

    releaseFoal(silent) {
      const f = this.foalLead;
      if (!f) return;
      this.foalLead = null;
      f.rope.hide();
      if (this.mapId === 'ranch') f.state = inPad(f.x, f.z, 0.5) ? 'idle' : 'home';
      else {
        // away from the ranch it goes back to its paddock
        f.state = 'idle';
        f.placeNear(PAD.x0 + 5, (PAD.z0 + PAD.z1) / 2, Math.PI / 2);
      }
      if (!silent) this.hud.toast(HR.STR[HR.lang].foalReleased.replace('{n}', f.name), 2.4);
    },

    /** Stage goals; returns { text, done, need } for the panel. */
    foalGoal(f) {
      const S = HR.STR[HR.lang], d = f.data;
      switch (d.stage) {
        case 0:
          return { text: S.foalGoal0, val: d.trust, need: 40 };
        case 1:
          return { text: S.foalGoal1, val: Math.round(d.lead), need: 250 };
        case 2:
          return { text: S.foalGoal2, val: d.lunge, need: 2 };
        case 3:
          return { text: S.foalGoal3, val: d.tack, need: 3 };
        case 4:
          return { text: S.foalGoal4, val: d.trust >= 90 ? 1 : 0, need: 1, sub: S.foalGoal4b.replace('{t}', d.trust) };
        default:
          return { text: S.foalGoalDone, val: 1, need: 1 };
      }
    },

    checkFoalStage(f) {
      const d = f.data, S = HR.STR[HR.lang];
      let up = false;
      if (d.stage === 0 && d.trust >= 40) up = true;
      else if (d.stage === 1 && d.lead >= 250) up = true;
      else if (d.stage === 2 && d.lunge >= 2) up = true;
      else if (d.stage === 3 && d.tack >= 3) up = true;
      if (up) {
        d.stage++;
        if (d.stage >= 3) d.lunge = 0;
        this.audio.chime();
        setTimeout(() => this.audio.chime(), 220);
        this.hud.toast((d.stage >= STAGES ? '🎓 ' : '⭐ ') + S.foalStageUp.replace('{n}', f.name).replace('{s}', S.foalStages[d.stage]), 4, 'good');
        f.heart('⭐');
      }
      f.save();
      if (this.hud.foalOpen) this.hud.renderFoal();
    },

    foalCare(f, what) {
      const S = HR.STR[HR.lang];
      if (f.cool[what] > 0) return;
      if (what === 'pet') {
        f.cool.pet = 1.2;
        f.addTrust(3);
        f.heart('❤️');
        this.audio.snort();
      } else if (what === 'brush') {
        f.cool.brush = 3;
        f.addTrust(5);
        f.heart('✨');
      } else if (what === 'treat') {
        f.cool.treat = 15;
        f.addTrust(7);
        f.heart('🍎');
        this.audio.snort();
      } else if (what === 'tack') {
        if (f.stage < 3) return;
        f.cool.tack = 4;
        const p = Math.min(0.95, 0.45 + f.data.trust / 200);
        if (Math.random() < p) {
          f.data.tack++;
          f.showTack(5);
          f.heart('👍');
          this.hud.toast(S.foalTackOk.replace('{n}', f.name), 2.6, 'good');
        } else {
          f.speed = -1.5;
          this.hud.toast(S.foalTackSpook.replace('{n}', f.name), 3, 'bad');
          this.audio.snort();
        }
      }
      this.checkFoalStage(f);
    },

    // ---------------------------------------------------------------- lunging
    canLungeHere() {
      if (this.mapId !== 'ranch') return false;
      const p = this.player;
      return (p.x > -22 + 6.5 && p.x < 22 - 6.5 && p.z > 24 + 6.5 && p.z < 84 - 6.5) || inPad(p.x, p.z, 0) && p.x > PAD.x0 + 6.5 && p.x < PAD.x1 - 6.5 && p.z > PAD.z0 + 6.5 && p.z < PAD.z1 - 6.5;
    },

    startLunge(f) {
      const S = HR.STR[HR.lang];
      if (this.mode !== 'foot') return;
      if (f.stage < 2) {
        this.hud.toast(S.foalLungeLocked, 3);
        return;
      }
      if (!this.canLungeHere()) {
        this.hud.toast(S.foalLungeWhere, 3.5);
        return;
      }
      if (this.foalLead) this.releaseFoal(true);
      const p = this.player;
      const r = 5.2;
      const a0 = Math.atan2(f.x - p.x, f.z - p.z) || 0;
      f.placeNear(p.x + Math.sin(a0) * r, p.z + Math.cos(a0) * r, a0 + Math.PI / 2);
      f.state = 'lunge';
      const allowed = f.stage >= 3 ? [WALK, TROT, CANTER, HALT] : [WALK, TROT, HALT];
      this.lunge = { foal: f, cx: p.x, cz: p.z, r, ang: a0, gait: HALT, allowed, prompt: WALK, promptT: 0, prompts: 0, hits: 0, total: 6, tries: 0, done: false, hit: false, t: 0 };
      this.nextLungePrompt(true);
      this.hud.showLunge(true);
      this.hud.toast(S.foalLungeStart, 3.5);
    },

    nextLungePrompt(first) {
      const L = this.lunge;
      if (!first) L.prompts++;
      if (L.prompts >= L.total) {
        this.endLunge(false);
        return;
      }
      let gk;
      do gk = L.allowed[Math.floor(Math.random() * L.allowed.length)];
      while (gk === L.gait || (first && gk === HALT));
      L.prompt = gk;
      L.promptT = 7;
      L.hit = false;
      L.tries = 0;
      this.hud.renderLunge();
    },

    lungeCommand(gk) {
      const L = this.lunge, S = HR.STR[HR.lang];
      if (!L) return;
      const f = L.foal;
      // a young foal does not always listen: more trust and training, more often
      const p = HR.clamp(0.5 + f.data.trust / 260 + f.stage * 0.05 + L.tries * 0.15, 0, 0.97);
      L.tries++;
      if (Math.random() < p) {
        L.gait = gk;
        if (gk === L.prompt && !L.hit) {
          L.hit = true;
          L.hits++;
          f.heart('👍');
          this.audio.chime();
          L.promptT = Math.min(L.promptT, 2.2);
        }
      } else this.hud.toast(S.foalIgnored.replace('{n}', f.name), 1.8);
      this.hud.renderLunge();
    },

    updateLunge(dt) {
      const L = this.lunge;
      if (this.mode !== 'foot') {
        this.endLunge(true);
        return;
      }
      const p = this.player;
      p.x = L.cx;
      p.z = L.cz;
      p.vx = p.vz = 0;
      const f = L.foal;
      const want = Math.atan2(f.x - p.x, f.z - p.z);
      p.heading = HR.wrapPi(p.heading + HR.wrapPi(want - p.heading) * Math.min(1, dt * 6));
      L.promptT -= dt;
      if (L.promptT <= 0) this.nextLungePrompt(false);
      this.hud.updateLungeTimer();
    },

    endLunge(aborted) {
      const L = this.lunge;
      if (!L) return;
      this.lunge = null;
      const f = L.foal, S = HR.STR[HR.lang];
      f.state = 'lead';
      this.foalLead = f;
      this.hud.showLunge(false);
      if (aborted) return;
      const score = L.hits / L.total;
      const pct = Math.round(score * 100);
      f.addTrust(3);
      if (f.stage === 2 && score >= 0.6) f.data.lunge++;
      if (f.stage === 4 && score >= 0.8 && f.data.trust >= 90) {
        f.data.stage = STAGES;
        this.audio.chime();
        setTimeout(() => this.audio.chime(), 220);
        setTimeout(() => this.audio.chime(), 440);
        this.hud.toast('🎓 ' + S.foalGraduated.replace('{n}', f.name), 5, 'good');
        f.heart('🎓');
        f.save();
        return;
      }
      this.hud.toast(S.foalLungeDone.replace('{p}', pct) + (score >= (f.stage === 4 ? 0.8 : 0.6) ? ' ✓' : ''), 3.5, score >= 0.6 ? 'good' : '');
      this.checkFoalStage(f);
    },
  });

  // hooks into the main game
  HR.Game.prototype.update = function (dt) {
    upd0.call(this, dt);
    if (this.mode !== 'title') this.updateFoals(dt);
  };
  const refresh0 = HR.Game.prototype.refreshHitTargets;
  HR.Game.prototype.refreshHitTargets = function () {
    refresh0.call(this);
    if (this.foals) for (const f of this.foals) this.hitTargets.push(...f.h.hitboxes);
  };
  const target0 = HR.Game.prototype.updateTarget;
  HR.Game.prototype.updateTarget = function () {
    target0.call(this);
    let foal = null;
    if (!this.target && !this.targetObs && this.foals && !this.input.blocked && !this.lunge) {
      // the ray was just cast from the camera (or the walker's eyes): look at what it hit first
      const hits = this.raycaster.intersectObjects(this.hitTargets, false);
      if (hits.length && hits[0].object.userData.foal && hits[0].distance < 4.2 + (this.viewK > 0.5 ? 1 : 0)) foal = hits[0].object.userData.foal;
      if (foal && !foal.obj.visible) foal = null;
    }
    if (foal !== this.targetFoal) {
      this.targetFoal = foal;
      this.hud.setFoalTarget(foal);
    }
  };
  const actions0 = HR.Game.prototype.updateActions;
  HR.Game.prototype.updateActions = function () {
    if (this.lunge) {
      if (this.actions[0] !== 'lungeEnd' || this.actions[1] !== 'none') {
        this.actions = ['lungeEnd', 'none'];
        this.hud.setActions('lungeEnd', 'none');
      }
      return;
    }
    actions0.call(this);
    let [a, b] = this.actions;
    const f = this.targetFoal;
    if (this.mode === 'foot' && f && a === 'none' && !this.input.blocked) {
      a = 'foalCare';
      b = this.foalLead === f ? 'foalRelease' : 'foalLead';
    } else if (this.foalLead && b === 'none' && (this.mode === 'foot' || this.mode === 'riding') && this.mapId === 'ranch') b = 'foalRelease';
    if (a !== this.actions[0] || b !== this.actions[1]) {
      this.actions = [a, b];
      this.hud.setActions(a, b);
    }
  };
  const doAction0 = HR.Game.prototype.doAction;
  HR.Game.prototype.doAction = function (a) {
    if (this.paused || this.mode === 'title') return;
    if (a === 'foalCare' && this.targetFoal) this.hud.openFoal(this.targetFoal);
    else if (a === 'foalLead' && this.targetFoal) this.startLead(this.targetFoal);
    else if (a === 'foalRelease') this.releaseFoal(false);
    else if (a === 'lungeEnd') this.endLunge(false);
    else doAction0.call(this, a);
  };
  // a led foal comes along to the trails and back
  const toTrail0 = HR.Game.prototype.switchToTrail, toRanch0 = HR.Game.prototype.switchToRanch;
  const bringFoal = (g) => {
    const f = g.foalLead;
    if (!f) return;
    const h = g.rider;
    if (h) f.placeNear(h.pos.x - Math.cos(h.yaw) * 1.7 - Math.sin(h.yaw) * 1.5, h.pos.z + Math.sin(h.yaw) * 1.7 - Math.cos(h.yaw) * 1.5, h.yaw);
  };
  HR.Game.prototype.switchToTrail = function (def) {
    if (this.lunge) this.endLunge(true);
    const r = toTrail0.call(this, def);
    bringFoal(this);
    return r;
  };
  HR.Game.prototype.switchToRanch = function () {
    const r = toRanch0.call(this);
    bringFoal(this);
    return r;
  };
  // competitions: the foal waits at home
  const comp0 = HR.Game.prototype.startCompetition;
  HR.Game.prototype.startCompetition = function (cfg, fromNet) {
    if (this.foalLead) this.releaseFoal(true);
    if (this.lunge) this.endLunge(true);
    return comp0.call(this, cfg, fromNet);
  };
  // on foot the foal is solid for the player
  const foot0 = HR.Game.prototype.updateFoot;
  HR.Game.prototype.updateFoot = function (dt, mv, look) {
    if (this.lunge) {
      foot0.call(this, dt, { x: 0, y: 0 }, look);
      return;
    }
    foot0.call(this, dt, mv, look);
    if (!this.foals) return;
    const p = this.player;
    for (const f of this.foals) {
      if (!f.obj.visible) continue;
      const dx = p.x - f.x, dz = p.z - f.z, rr = 0.3 + 0.5 * f.scaleNow;
      const d2 = dx * dx + dz * dz;
      if (d2 < rr * rr && d2 > 1e-6) {
        const d = Math.sqrt(d2), k = (rr - d) / d;
        p.x += dx * k;
        p.z += dz * k;
      }
    }
  };

  // ================================================================= HUD: target label, actions, foal panel, lunge bar
  const setActions0 = HR.Hud.prototype.setActions;
  Object.assign(HR.Hud.prototype, {
    initFoalUi() {
      const E = this.el, g = this.g;
      for (const id of ['foalPanel', 'fpTitle', 'fpBody', 'fpClose', 'fpActs', 'lungeBox', 'lgPrompt', 'lgScore', 'lgBtns', 'lgBar']) E[id] = $(id);
      const tap = (el, fn) =>
        el.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          g.audio.unlock();
          g.audio.click();
          fn();
        });
      tap(E.fpClose, () => this.closeFoal());
      E.foalPanel.addEventListener('pointerdown', (e) => e.stopPropagation());
      E.lungeBox.addEventListener('pointerdown', (e) => e.stopPropagation());
      this.foalOpen = null;
    },

    setActions(a, b) {
      setActions0.call(this, a === 'foalCare' || a === 'lungeEnd' ? 'none' : a, b === 'foalLead' || b === 'foalRelease' ? 'none' : b);
      const S = HR.STR[HR.lang], E = this.el;
      const extra = { foalCare: S.foalCare, foalLead: S.foalLead, foalRelease: S.foalRelease, lungeEnd: S.foalLungeEnd };
      const paint = (el, act) => {
        if (!extra[act]) return;
        el.className = 'action act-' + act + (el === E.actSecondary ? ' small' : '') + (this.tackHorse || this.obsOpen || this.modalPause ? ' hidden' : '');
        el.querySelector('span').textContent = extra[act];
      };
      paint(E.actPrimary, a);
      paint(E.actSecondary, b);
    },

    setFoalTarget(f) {
      const E = this.el, S = HR.STR[HR.lang];
      if (!f) {
        if (!this.g.target && !this.g.targetObs) {
          E.target.textContent = '';
          E.crosshair.classList.remove('on');
        }
        return;
      }
      E.target.innerHTML = '<b>' + HR.esc(f.name) + '</b> <span>' + S.foalWord + ' · ' + '★'.repeat(f.stage) + '☆'.repeat(STAGES - f.stage) + '</span>';
      E.crosshair.classList.add('on');
    },

    openFoal(f) {
      this.foalOpen = f;
      this.el.foalPanel.classList.remove('hidden');
      this.setModal('foal', true);
      this.renderFoal();
    },

    closeFoal() {
      if (!this.foalOpen) return;
      this.foalOpen = null;
      this.el.foalPanel.classList.add('hidden');
      this.setModal('foal', false);
    },

    renderFoal() {
      const f = this.foalOpen;
      if (!f) return;
      const S = HR.STR[HR.lang], E = this.el, g = this.g, d = f.data;
      E.fpTitle.textContent = '🐴 ' + f.name;
      const goal = g.foalGoal(f);
      const bar = (label, v, max, cls) => '<div class="fp-row"><span>' + label + '</span><b class="track"><i class="' + (cls || '') + '" style="width:' + Math.round(HR.clamp(v / max, 0, 1) * 100) + '%"></i></b><em>' + v + (max === 100 ? '' : '/' + max) + '</em></div>';
      let html = '<div class="fp-stage">' + '★'.repeat(d.stage) + '<i>' + '★'.repeat(STAGES - d.stage) + '</i> <span>' + S.foalStages[d.stage] + '</span></div>';
      html += bar(S.foalTrust, d.trust, 100, 'tr');
      if (d.stage < STAGES) {
        html += '<div class="tp-label">' + S.foalNext + '</div><div class="fp-goal">' + goal.text + (goal.sub ? '<small>' + goal.sub + '</small>' : '') + '</div>';
        if (goal.need > 1) html += bar(S.foalProgress, Math.min(goal.val, goal.need), goal.need, 'pr');
      } else html += '<div class="fp-goal good">🎓 ' + S.foalGoalDone + '</div>';
      E.fpBody.innerHTML = html;
      E.fpActs.innerHTML = '';
      const btn = (label, fn, dis, cls) => {
        const b = document.createElement('button');
        b.className = 'chipbtn fp-act' + (cls ? ' ' + cls : '');
        b.innerHTML = label;
        b.disabled = !!dis;
        b.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          g.audio.click();
          fn();
        });
        E.fpActs.appendChild(b);
      };
      btn('🤚 ' + S.foalPet, () => g.foalCare(f, 'pet'));
      btn('🪮 ' + S.foalBrush, () => g.foalCare(f, 'brush'));
      btn('🍎 ' + S.foalTreat, () => g.foalCare(f, 'treat'), f.cool.treat > 0);
      btn('🦮 ' + (g.foalLead === f ? S.foalRelease : S.foalLead), () => {
        this.closeFoal();
        if (g.foalLead === f) g.releaseFoal(false);
        else g.startLead(f);
      });
      btn('⭕ ' + S.foalLunge, () => {
        this.closeFoal();
        g.startLunge(f);
      }, d.stage < 2, d.stage < 2 ? 'locked' : '');
      btn('🏇 ' + S.foalTackTrain, () => g.foalCare(f, 'tack'), d.stage < 3 || f.cool.tack > 0, d.stage < 3 ? 'locked' : '');
    },

    showLunge(on) {
      const E = this.el;
      E.lungeBox.classList.toggle('hidden', !on);
      if (!on) return;
      const S = HR.STR[HR.lang], g = this.g;
      E.lgBtns.innerHTML = '';
      const names = { [HALT]: '✋ ' + S.gaits[0], [WALK]: '🐢 ' + S.gaits[1], [TROT]: '🐴 ' + S.gaits[2], [CANTER]: '💨 ' + S.gaits[3] };
      for (const gk of g.lunge.allowed) {
        const b = document.createElement('button');
        b.className = 'chipbtn lg-btn';
        b.dataset.g = gk;
        b.textContent = names[gk];
        b.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          g.lungeCommand(gk);
        });
        E.lgBtns.appendChild(b);
      }
      this.renderLunge();
    },

    renderLunge() {
      const L = this.g.lunge;
      if (!L) return;
      const S = HR.STR[HR.lang], E = this.el;
      const gname = S.gaits;
      E.lgPrompt.innerHTML = L.hit ? '✓ ' + S.foalLungeGood : S.foalLungeAsk.replace('{g}', '<b>' + gname[L.prompt] + '</b>');
      E.lgScore.textContent = Math.min(L.prompts + 1, L.total) + '/' + L.total + ' · ✓ ' + L.hits;
      for (const b of E.lgBtns.children) b.classList.toggle('sel', +b.dataset.g === L.gait);
    },

    updateLungeTimer() {
      const L = this.g.lunge;
      if (L) this.el.lgBar.style.width = Math.round(HR.clamp(L.promptT / 7, 0, 1) * 100) + '%';
    },
  });

  // closing panels with Back
  const closeTop0 = HR.Hud.prototype.closeTopPanel;
  HR.Hud.prototype.closeTopPanel = function () {
    if (this.foalOpen) {
      this.closeFoal();
      return true;
    }
    return closeTop0.call(this);
  };
})(window.HR);
