'use strict';
/* Horse Ranch 3D — horsemanship:
   - natural horse behaviour: horses in the stalls doze, paw, toss their heads and shake; horses left outside
     wander and graze near where they were left; a small herd of mares lives in the paddock with the foals and
     grazes, walks, plays, rears, bucks and leaps; foals frolic; the ridden horse has moods of its own (pawing
     when kept standing, a joyful leap in the canter, a rear after a fast run, a buck when the crop is overused);
   - the riding crop: taken from the menu; a button / the C key (or, in VR, held in the hand and swung against
     the horse's side) urges the horse on;
   - reins in the hands in VR: the grip buttons take hold of the reins; pull one rein to turn, both back to slow
     down (a short pull = one gait down, a long pull = stop / back up), push the hands forward to walk on, a quick
     flick of the reins to go faster. Gloved hands on the controllers. */
(function (HR) {
  const T = THREE;
  const { HALT, WALK, TROT, CANTER, GALLOP } = HR;
  const V = HR.V;
  const D2R = Math.PI / 180;
  const S = () => HR.STR[HR.lang];
  const _a = new T.Vector3(), _b = new T.Vector3(), _c = new T.Vector3(), _q = new T.Quaternion();

  // ================================================================= behaviour actions
  const ACT_T = { rear: 2.6, buck: 1.15, hop: 0.8, paw: 2.2, toss: 0.9, shake: 1.25, rest: 9, swish: 1.2 };
  /** Starts a behaviour on a horse (if it is not busy). */
  HR.horseAct = (h, kind, opts) => {
    if (!h || h.act || h.jump || h.balk) return false;
    const o = opts || {};
    h.act = { kind, t: 0, T: o.T || ACT_T[kind] * (0.85 + Math.random() * 0.3), side: o.side || (Math.random() < 0.5 ? -1 : 1), amp: o.amp || 1, snd: 0 };
    return true;
  };
  const pick = (list) => {
    let s = 0;
    for (const e of list) s += e[1];
    let r = Math.random() * s;
    for (const e of list) if ((r -= e[1]) <= 0) return e[0];
    return list[0][0];
  };

  /** Advances a horse's behaviour action; sounds only when the horse is close to the camera. */
  function tickAct(g, h, dt, x, z) {
    const a = h.act;
    if (!a) return;
    const t0 = a.t;
    a.t += dt;
    const cam = g.camera.position;
    const near = (x - cam.x) ** 2 + (z - cam.z) ** 2 < 16 * 16;
    if (near && g.audio.ready()) {
      if (t0 === 0 && (a.kind === 'toss' || a.kind === 'shake' || a.kind === 'rear' || a.kind === 'buck')) g.audio.snort();
      if (a.kind === 'paw') {
        // three strikes of the hoof
        const k = Math.floor((a.t / a.T) * 3 + 0.25);
        if (k > a.snd && k <= 3) {
          a.snd = k;
          g.audio.thud();
        }
      }
      if ((a.kind === 'rear' || a.kind === 'hop' || a.kind === 'buck') && t0 < a.T * 0.85 && a.t >= a.T * 0.85) g.audio.land(false);
    }
    if (a.t >= a.T) h.act = null;
  }

  // ================================================================= free roaming (horses left outside, the herd)
  /**
   * Moves an unridden horse-like object { pos|x,z, yaw, speed, gait } towards a wander target with turning and
   * collisions. Returns the new speed. `o` = { x, z, yaw, set(x, z, yaw), speedFor(g), r }.
   */
  function steerTo(g, s, tx, tz, want, dt) {
    const err = HR.wrapPi(Math.atan2(tx - s.x, tz - s.z) - s.yaw);
    const rate = (95 - Math.min(60, s.speed * 9)) * D2R;
    const turn = want > 0.05 ? HR.clamp(err * 2.5, -rate, rate) : 0;
    s.yaw = HR.wrapPi(s.yaw + turn * dt);
    s.steer = HR.damp(s.steer || 0, -turn / rate, 5, dt);
    want *= HR.clamp(1.25 - Math.abs(err) * 0.8, 0.2, 1);
    s.speed = HR.moveTowards(s.speed, want, (want > s.speed ? 2.2 : 3.4) * dt);
    s.x += Math.sin(s.yaw) * s.speed * dt;
    s.z += Math.cos(s.yaw) * s.speed * dt;
    // body circles against fences and buildings
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
    let dx = 0, dz = 0;
    for (const off of [0.7, -0.7]) {
      const c = { x: s.x + fx * off, z: s.z + fz * off, r: 0.45 };
      g.pushStatic(c, false);
      dx += c.x - (s.x + fx * off);
      dz += c.z - (s.z + fz * off);
    }
    s.x += dx * 0.5;
    s.z += dz * 0.5;
  }

  const gaitOf = (sp, gs) => {
    let gi = HALT;
    if (sp > gs(WALK) * 0.3) {
      gi = WALK;
      for (let i = 2; i <= GALLOP; i++) if (sp >= (gs(i - 1) + gs(i)) / 2) gi = i;
    }
    return gi;
  };

  /**
   * Idle mind of a standing or roaming horse. `b` = behaviour state, `ctx` = { inStall, roam: { x, z, r } or
   * rect, calm (person close), herd }. Starts actions and sets b.target / b.graze.
   */
  function think(h, b, ctx, dt) {
    b.timer = (b.timer === undefined ? 1 + Math.random() * 5 : b.timer) - dt;
    if (b.timer > 0 || h.act) return;
    const calm = ctx.calm;
    if (ctx.inStall) {
      b.timer = 4 + Math.random() * 9;
      const k = pick([['rest', 3], ['toss', 1.5], ['paw', 1.2], ['shake', 0.8], ['swish', 1.5], ['look', 2]]);
      if (k === 'look') b.look = (Math.random() - 0.5) * 0.5;
      else HR.horseAct(h, k);
      return;
    }
    b.timer = 3 + Math.random() * 6;
    const play = !calm && ctx.play;
    const k = pick([
      ['graze', 5],
      ['walk', 3],
      ['stand', 1.5],
      ['rest', 1],
      ['toss', 1],
      ['swish', 1.2],
      ['shake', 0.6],
      ['paw', 0.6],
      ['trot', play ? 1.2 : 0],
      ['canter', play ? 0.7 : 0],
      ['hop', play ? 0.5 : 0],
      ['buck', play ? 0.4 : 0],
      ['rear', play ? 0.3 : 0],
    ]);
    b.graze = 0;
    b.target = null;
    if (k === 'graze') {
      b.graze = 5 + Math.random() * 10;
      b.timer = b.graze;
    } else if (k === 'walk' || k === 'trot' || k === 'canter') {
      const R = ctx.roam;
      let tx, tz;
      if (R.x0 !== undefined) {
        tx = R.x0 + 2 + Math.random() * (R.x1 - R.x0 - 4);
        tz = R.z0 + 2 + Math.random() * (R.z1 - R.z0 - 4);
      } else {
        const a = Math.random() * Math.PI * 2, r = Math.random() * R.r;
        tx = R.x + Math.sin(a) * r;
        tz = R.z + Math.cos(a) * r;
      }
      b.target = { x: tx, z: tz, gait: k === 'walk' ? WALK : k === 'trot' ? TROT : CANTER };
      b.timer = 12;
      if (k !== 'walk' && Math.random() < 0.5) b.playAt = 0.6 + Math.random() * 1.4;
    } else if (k === 'rest' || k === 'toss' || k === 'swish' || k === 'shake' || k === 'paw' || k === 'hop' || k === 'buck' || k === 'rear') {
      HR.horseAct(h, k, k === 'rear' || k === 'buck' ? { amp: 0.75 + Math.random() * 0.25 } : null);
    }
  }

  // ================================================================= the paddock herd
  const PAD = { x0: 27, x1: 45, z0: -6, z1: 12 };
  const HERD = [
    { base: 'patches', id: 'herd_bella', name: { he: 'בלה', en: 'Bella' }, x: 31, z: 0 },
    { base: 'silvermist', id: 'herd_luna', name: { he: 'לונה', en: 'Luna' }, x: 39, z: 7 },
    { base: 'goldie', id: 'herd_tami', name: { he: 'תמי', en: 'Tami' }, x: 41, z: -2, blaze: true },
  ];

  class HerdHorse {
    constructor(g, spec) {
      this.g = g;
      const base = HR.HORSES.find((d) => d.id === spec.base) || HR.HORSES[0];
      this.def = Object.assign({}, base, { id: spec.id, name: spec.name });
      if (spec.blaze !== undefined) this.def.blaze = spec.blaze;
      const h = Object.assign(HR.buildHorse(this.def), { def: this.def, anim: HR.makeAnimState(spec.id.length * 3.1 + spec.x), jump: null, balk: null, ridden: false, act: null });
      this.h = h;
      const halter = HR.buildTack('rope');
      h.sockets.bridle.add(halter.mesh);
      g.scene.add(h.group);
      this.x = spec.x;
      this.z = spec.z;
      this.yaw = Math.random() * 6;
      this.speed = 0;
      this.steer = 0;
      this.b = { timer: Math.random() * 4 };
      this.mult = base.speed * 0.95;
    }
    gs(i) {
      return HR.GAITS[i].speed * this.mult;
    }
    update(dt, near) {
      const g = this.g, h = this.h, b = this.b;
      const show = g.mapId === 'ranch';
      h.group.visible = show;
      if (!show) return;
      const cam = g.camera.position;
      const d2 = (this.x - cam.x) ** 2 + (this.z - cam.z) ** 2;
      if (d2 > 110 * 110) return;
      const p = g.player;
      const person = g.mode === 'foot' ? Math.hypot(p.x - this.x, p.z - this.z) : g.mode === 'riding' && g.rider ? Math.hypot(g.rider.pos.x - this.x, g.rider.pos.z - this.z) : 99;
      think(h, b, { roam: PAD, calm: person < 5, play: true }, dt);
      let tx = this.x, tz = this.z, want = 0;
      if (b.target && !(h.act && (h.act.kind === 'rear' || h.act.kind === 'rest' || h.act.kind === 'paw'))) {
        tx = b.target.x;
        tz = b.target.z;
        if (Math.hypot(tx - this.x, tz - this.z) < 1.2) b.target = null;
        else want = this.gs(b.target.gait);
        if (b.playAt !== undefined) {
          b.playAt -= dt;
          if (b.playAt <= 0) {
            b.playAt = undefined;
            HR.horseAct(h, pick([['hop', 2], ['buck', 1.5], ['toss', 1]]), { amp: 0.7 + Math.random() * 0.3 });
          }
        }
      }
      // keep a little apart from each other, the foals and people
      for (const o of near) {
        if (o === this) continue;
        const dx = this.x - o.x, dz = this.z - o.z, d = Math.hypot(dx, dz);
        if (d < 2.6 && d > 0.01) {
          this.x += (dx / d) * (2.6 - d) * 0.5 * Math.min(1, dt * 4);
          this.z += (dz / d) * (2.6 - d) * 0.5 * Math.min(1, dt * 4);
        }
      }
      if (person < 2.2 && g.mode === 'foot') {
        tx = this.x + (this.x - p.x);
        tz = this.z + (this.z - p.z);
        want = Math.max(want, 0.9);
      }
      if (h.act && h.act.kind === 'rear') want = 0;
      steerTo(g, this, tx, tz, want, dt);
      this.x = HR.clamp(this.x, PAD.x0 + 1.4, PAD.x1 - 1.4);
      this.z = HR.clamp(this.z, PAD.z0 + 1.4, PAD.z1 - 1.4);
      const grazing = b.graze > 0 && this.speed < 0.2;
      if (b.graze > 0) b.graze -= dt;
      tickAct(g, h, dt, this.x, this.z);
      h.group.position.set(this.x, g.world.heightAt(this.x, this.z), this.z);
      h.group.rotation.set(0, this.yaw, 0);
      if (h.setLod) h.setLod(d2 < HR.Gfx.q.lod * HR.Gfx.q.lod ? 'hi' : 'lo');
      if (d2 < 85 * 85) HR.animateHorse(h, dt, this.speed, this.mult, gaitOf(this.speed, (i) => this.gs(i)), this.steer, grazing, null);
    }
  }

  // ================================================================= the riding crop
  let cropGeo = null, cropMat = null;
  function buildCrop() {
    if (!cropGeo) {
      const parts = [];
      const add = (geo, pos, q, col) => parts.push({ geo, matrix: HR.trs(pos, q || null), color: HR.col(col), uv: 'raw' });
      // along -y from the top of the handle (origin) to the flap
      add(new T.CylinderGeometry(0.0125, 0.0115, 0.16, 10), V(0, -0.08, 0), null, '#1b1714');
      add(new T.SphereGeometry(0.016, 10, 8), V(0, 0.004, 0), null, '#2a221c');
      add(new T.CylinderGeometry(0.0062, 0.0042, 0.5, 8), V(0, -0.41, 0), null, '#141414');
      add(new T.BoxGeometry(0.03, 0.05, 0.004), V(0, -0.68, 0), null, '#1a1a1a');
      cropGeo = HR.mergeParts(parts);
      cropMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05 });
    }
    const m = new T.Mesh(cropGeo, cropMat);
    m.castShadow = true;
    m.frustumCulled = false;
    const pivot = new T.Group();
    pivot.add(m);
    pivot.userData.tip = new T.Object3D();
    pivot.userData.tip.position.set(0, -0.68, 0);
    m.add(pivot.userData.tip);
    pivot.userData.mesh = m;
    return pivot;
  }

  // ================================================================= VR gloves
  let gloveGeo = null, gloveMat = null;
  function buildGlove(side) {
    if (!gloveGeo) {
      const parts = [];
      const add = (geo, pos, q, col) => parts.push({ geo, matrix: HR.trs(pos, q || null), color: HR.col(col), uv: 'raw' });
      // a closed fist round the handle (grip space: -z along the handle, palm towards -x for the right hand)
      add(new T.SphereGeometry(1, 16, 12).scale(0.036, 0.04, 0.052), V(0.006, 0.0, 0.006), null, '#3a2c22');
      add(new T.CylinderGeometry(0.019, 0.019, 0.085, 12).rotateX(Math.PI / 2), V(-0.016, -0.012, 0.004), null, '#352820');
      add(new T.SphereGeometry(1, 10, 8).scale(0.013, 0.013, 0.03), V(-0.018, 0.026, -0.03), HR.eulerQ(0.4, 0, 0), '#3a2c22');
      add(new T.CylinderGeometry(0.03, 0.033, 0.06, 12).rotateX(Math.PI / 2), V(0.012, -0.004, 0.075), null, '#2b211a');
      add(new T.CylinderGeometry(0.033, 0.034, 0.012, 12).rotateX(Math.PI / 2), V(0.012, -0.004, 0.05), null, '#efe9dc');
      gloveGeo = HR.mergeParts(parts);
      gloveMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0 });
    }
    const m = new T.Mesh(gloveGeo, gloveMat);
    m.scale.x = side; // mirrored for the left hand
    m.castShadow = false;
    m.visible = false;
    return m;
  }

  // ================================================================= game methods
  const P = HR.Game.prototype;
  Object.assign(P, {
    initRiding() {
      this.crop = { on: HR.storage.get('crop', '0') === '1', swing: 0, taps: [], obj: null, at: null, prevTip: new T.Vector3(), tipOk: false, cool: 0 };
      this.herd = HERD.map((s) => new HerdHorse(this, s));
      this.input.on('crop', () => this.cropTap());
      for (const h of this.horses) h.beh = { timer: Math.random() * 6 };
    },

    /** Behaviour of every horse, once per frame (before the animation). */
    updateBehaviour(dt) {
      const g = this;
      // the herd and the foals share the paddock
      const near = this.herd.slice();
      if (this.foals) for (const f of this.foals) near.push({ x: f.x, z: f.z });
      for (const m of this.herd) m.update(dt, near);
      if (this.foals) for (const f of this.foals) this.foalPlay(f, dt);
      // the player's horses
      const p = this.player;
      for (const h of this.horses) {
        if (!h.present) continue;
        const b = h.beh || (h.beh = { timer: 3 });
        const ridden = this.mode === 'riding' && h === this.rider;
        const busy = (this.mode === 'mounting' || this.mode === 'dismounting') && h === this.rider;
        if (busy || this.hud.tackHorse === h) {
          h.act = null;
          h.grazing = false;
          continue;
        }
        if (ridden) {
          this.riddenMood(h, b, dt);
          tickAct(g, h, dt, h.pos.x, h.pos.z);
          continue;
        }
        const person = Math.hypot(p.x - h.pos.x, p.z - h.pos.z);
        const inStall = h.inStall;
        if (inStall) {
          b.home = null;
          think(h, b, { inStall: true, calm: person < 2 }, dt);
          // turn the head and body a little in the stall
          const want = h.stall.horseYaw + (b.look || 0);
          if (Math.abs(HR.wrapPi(want - h.yaw)) > 0.005) h.setYaw(h.yaw + HR.clamp(HR.wrapPi(want - h.yaw), -0.6 * dt, 0.6 * dt));
          h.grazing = false;
        } else if (this.mapId === 'ranch' || h === this.rider) {
          // left outside: wander and graze near where it was left (stand still when someone is close)
          if (!b.home) b.home = { x: h.pos.x, z: h.pos.z, r: 3.2 };
          const calm = person < 3.2 || this.mode === 'riding';
          think(h, b, { roam: b.home, calm, play: false }, dt);
          let want = 0, tx = h.pos.x, tz = h.pos.z;
          if (b.target && !calm && !(h.act && h.act.kind === 'rest')) {
            tx = b.target.x;
            tz = b.target.z;
            if (Math.hypot(tx - h.pos.x, tz - h.pos.z) < 0.9) b.target = null;
            else want = h.gaitSpeed(WALK) * 0.85;
          } else if (calm) b.target = null;
          const s = { x: h.pos.x, z: h.pos.z, yaw: h.yaw, speed: h.speed, steer: h.steer };
          steerTo(this, s, tx, tz, want, dt);
          h.pos.x = s.x;
          h.pos.z = s.z;
          h.speed = s.speed;
          h.steer = s.steer;
          h.setYaw(s.yaw);
          h.groundY = this.world.heightAt(h.pos.x, h.pos.z);
          h.pos.y = h.groundY;
          h.gait = gaitOf(h.speed, (i) => h.gaitSpeed(i));
          h.grazing = b.graze > 0 && h.speed < 0.2;
          if (b.graze > 0) b.graze -= dt;
        }
        tickAct(g, h, dt, h.pos.x, h.pos.z);
      }
    },

    /** The horse under the rider: moods, never in the way of the controls. */
    riddenMood(h, b, dt) {
      h.grazing = false;
      b.home = null;
      const sp = Math.abs(h.speed);
      const fast = h.gait >= CANTER;
      b.energy = HR.clamp((b.energy || 0) + (h.gait === GALLOP ? 0.05 : h.gait === CANTER ? 0.02 : -0.012) * dt * 4, 0, 1);
      if (h.jump || h.balk || this.comp || this.loadingMap) {
        b.still = 0;
        return;
      }
      b.still = sp < 0.05 ? (b.still || 0) + dt : 0;
      b.mood = (b.mood === undefined ? 6 : b.mood) - dt;
      if (h.act) {
        // a rear stops the horse; a buck or a leap costs some speed
        if (h.act.kind === 'rear') h.speed = HR.moveTowards(h.speed, 0, 6 * dt);
        return;
      }
      if (b.mood > 0) return;
      const vr = this.xr && this.xr.on;
      if (b.still > 1.5) {
        b.mood = 4 + Math.random() * 6;
        // after a fast run the horse may rear once it is stopped (not in VR unless comfort is off)
        if (b.energy > 0.55 && Math.random() < 0.35 && (!vr || this.xr.comfort === 'off')) {
          HR.horseAct(h, 'rear', { amp: 0.7 });
          b.energy = 0;
          return;
        }
        HR.horseAct(h, pick([['paw', 3], ['toss', 2], ['shake', 1.2], ['swish', 1.5]]));
      } else if (fast) {
        b.mood = 25 + Math.random() * 50;
        // a joyful leap in the canter (small)
        if (Math.random() < 0.45 && (!vr || this.xr.comfort !== 'full')) HR.horseAct(h, 'hop', { amp: 0.45 });
        else HR.horseAct(h, 'toss', { amp: 0.7 });
      } else {
        b.mood = 8 + Math.random() * 14;
        HR.horseAct(h, pick([['toss', 2], ['swish', 2]]), { amp: 0.6 });
      }
    },

    /** Foals frolic: leaps and bucks when they trot or run, head tosses and shakes when they stand. */
    foalPlay(f, dt) {
      const h = f.h;
      if (!f.obj.visible) {
        h.act = null;
        return;
      }
      f.playT = (f.playT === undefined ? 2 + Math.random() * 6 : f.playT) - dt;
      if (f.playT <= 0 && !h.act && f.state === 'idle' && this.foalLead !== f) {
        f.playT = 5 + Math.random() * 9;
        if (f.speed > 1.6) HR.horseAct(h, pick([['hop', 3], ['buck', 2]]), { amp: 0.8 });
        else if (f.speed < 0.2) HR.horseAct(h, pick([['toss', 2], ['shake', 1], ['swish', 1.5], ['paw', 0.6], ['rest', 0.8]]));
      }
      tickAct(this, h, dt, f.x, f.z);
    },

    // ------------------------------------------------------------ the crop
    toggleCrop() {
      const c = this.crop;
      c.on = !c.on;
      HR.storage.set('crop', c.on ? '1' : '0');
      this.hud.toast(S()[c.on ? 'cropTaken' : 'cropReturned'], 2);
      this.hud.renderCrop();
    },

    /** Flat screen: a tap of the crop behind the leg (button / C key). */
    cropTap() {
      const c = this.crop;
      if (!c.on || this.mode !== 'riding' || !this.rider || this.paused) return;
      if (c.swing > 0) return;
      c.swing = 0.0001;
      c.hitDone = false;
    },

    /** The horse feels the crop. */
    cropHit(strength) {
      const h = this.rider;
      if (!h || this.mode !== 'riding' || h.jump || h.balk) return;
      const c = this.crop;
      const now = this.time;
      c.taps = c.taps.filter((t) => now - t < 6);
      c.taps.push(now);
      this.audio.crop(strength);
      if (c.taps.length >= 4) {
        // too much: the horse protests
        c.taps.length = 0;
        HR.horseAct(h, 'buck', { amp: 0.55 });
        h.speed *= 0.6;
        this.hud.toast(S().cropTooMuch, 3);
        this.shake = Math.max(this.shake || 0, 0.25);
        return;
      }
      if (h.requested === HALT) this.setRequested(h, WALK);
      else this.gaitUp();
      h.speed = Math.min(h.speed + 0.7, h.gaitSpeed(Math.min(GALLOP, h.requested + 1)));
      if (!h.act) HR.horseAct(h, 'toss', { amp: 0.5 });
      this.hud.pulse('gaitUp');
    },

    /** Where the crop is: in the right hand (first-person gloves, the figure's hand or the VR controller). */
    updateCrop(dt) {
      const c = this.crop;
      const X = this.xr;
      const riding = this.mode === 'riding' && this.rider;
      const show = c.on && riding;
      if (!show) {
        if (c.obj) c.obj.visible = false;
        c.swing = 0;
        return;
      }
      if (!c.obj) c.obj = buildCrop();
      c.obj.visible = true;
      const vr = X && X.on;
      let parent, mode;
      if (vr) {
        const R = X.right || X.ctrls.find((k) => k.hand === 'right');
        parent = R ? R.grip : null;
        mode = 'vr';
      } else if (this.selfFig && this.selfFig.root.visible && this.selfOn === this.rider) {
        parent = this.selfFig.armR.hand;
        mode = 'fig';
      } else if (this.hands && this.hands.visible) {
        parent = this.hands;
        mode = 'fp';
      }
      if (!parent) {
        c.obj.visible = false;
        return;
      }
      if (c.obj.parent !== parent || c.mode !== mode) {
        parent.add(c.obj);
        c.mode = mode;
        c.tipOk = false;
      }
      // swing (flat): lift, then a quick flick down and back
      let sw = 0;
      if (c.swing > 0) {
        c.swing += dt;
        const u = c.swing / 0.5;
        sw = u < 0.35 ? HR.smooth(u / 0.35) : u < 0.55 ? 1 - 1.9 * HR.smooth((u - 0.35) / 0.2) : -0.9 * (1 - HR.smooth((u - 0.55) / 0.45));
        if (!c.hitDone && u >= 0.5) {
          c.hitDone = true;
          this.cropHit(0.8);
        }
        if (u >= 1) c.swing = 0;
      }
      c.sw = sw;
      if (mode === 'vr') {
        // held in the fist, the shaft coming out under the little finger, down and back
        c.obj.position.set(0, -0.005, 0.04);
        c.obj.quaternion.setFromEuler(new T.Euler(-1.95, 0, 0));
        this.cropVrHit(dt);
      } else {
        // down and back along the thigh (first person: from the right glove; third person: from the figure's hand)
        const fp = mode === 'fp';
        if (fp) c.obj.position.set(-0.1, -0.45, 0.63);
        else c.obj.position.set(0, -0.02, 0.02);
        const dir = fp ? _a.set(-0.3, -0.6, -0.72) : _a.set(-0.22, 0.72, -0.62);
        c.obj.quaternion.setFromUnitVectors(_b.set(0, -1, 0), dir.normalize());
        // the flick: lifted, then swept down and back
        c.obj.quaternion.premultiply(_q.setFromAxisAngle(_b.set(1, 0, 0), (fp ? 1.0 : -1.0) * sw));
      }
    },

    /** VR: the tip of the crop swung against the horse's side (behind the leg or on the shoulder). */
    cropVrHit(dt) {
      const c = this.crop, h = this.rider;
      c.cool = Math.max(0, c.cool - dt);
      const tip = c.obj.userData.tip;
      tip.updateMatrixWorld(true);
      tip.getWorldPosition(_a);
      if (!c.tipOk) {
        c.prevTip.copy(_a);
        c.tipOk = true;
        return;
      }
      const v = _b.copy(_a).sub(c.prevTip).divideScalar(Math.max(1e-3, dt));
      c.prevTip.copy(_a);
      h.group.updateMatrixWorld(true);
      const loc = h.group.worldToLocal(_c.copy(_a));
      const ax = Math.abs(loc.x);
      const inside = ax > 0.1 && ax < 0.6 && loc.y > 0.75 && loc.y < 1.8 && loc.z > -1.1 && loc.z < 0.9;
      if (inside && c.cool <= 0 && v.length() > 1.6) {
        c.cool = 0.6;
        const k = HR.clamp((v.length() - 1.6) / 3, 0, 1);
        this.cropHit(0.5 + 0.5 * k);
        const R = this.xr.right;
        if (R) this.xrPulse(R, 0.6 + 0.4 * k, 60);
      }
    },

    // ------------------------------------------------------------ VR: reins in the hands
    xrGloves(show) {
      const X = this.xr;
      for (const c of X.ctrls) {
        if (!c.glove) {
          c.glove = buildGlove(c.i === 0 ? 1 : 1);
          c.grip.add(c.glove);
        }
        const side = c.hand === 'left' ? -1 : 1;
        if (c.glove.scale.x !== side) c.glove.scale.x = side;
        c.glove.visible = show;
        if (c.model) c.model.visible = !show;
      }
    },

    /**
     * Reads the hands on the reins. Returns null when no hand holds a rein, else { x: steer, y: rein }.
     * Positions are taken relative to the head in the rig's frame (-z = the horse's forward).
     */
    xrReins(L, R, dt) {
      const X = this.xr;
      const RN = X.reins || (X.reins = { hold: [false, false], n: [new T.Vector3(), new T.Vector3()], rel: [new T.Vector3(), new T.Vector3()], prevY: [0, 0], vy: [0, 0], hist: [[], []], cool: 0, half: true, hinted: false, tension: 0 });
      const hands = [L, R];
      const head = X.cam.position;
      let held = 0;
      for (let i = 0; i < 2; i++) {
        const c = hands[i];
        const g = c && c.src && c.src.gamepad;
        const grip = !!(g && g.buttons[1] && g.buttons[1].pressed);
        const rel = RN.rel[i].copy(c ? c.grip.position : head).sub(head);
        if (grip && !RN.hold[i]) {
          RN.n[i].copy(rel);
          RN.vy[i] = 0;
          this.xrPulse(c, 0.25, 25);
        }
        RN.hold[i] = grip && !!c;
        if (RN.hold[i]) {
          held++;
          // height history of the last 0.2 s: a flick is a quick drop of the hand
          const hist = RN.hist[i];
          hist.push(this.time, rel.y);
          while (hist.length > 4 && this.time - hist[0] > 0.2) hist.splice(0, 2);
          let top = rel.y;
          for (let k = 1; k < hist.length; k += 2) top = Math.max(top, hist[k]);
          RN.vy[i] = top - rel.y;
        } else RN.hist[i].length = 0;
      }
      if (!held) {
        RN.tension = 0;
        return null;
      }
      const pull = [0, 0], lat = [0, 0];
      for (let i = 0; i < 2; i++) {
        if (!RN.hold[i]) continue;
        const d = _a.copy(RN.rel[i]).sub(RN.n[i]);
        pull[i] = d.z; // towards the rider
        lat[i] = d.x;
        // slow drift compensation while the hand is near its neutral place
        if (Math.abs(d.z) < 0.035 && Math.abs(d.x) < 0.035) RN.n[i].lerp(RN.rel[i], Math.min(1, dt * 0.12));
      }
      const both = RN.hold[0] && RN.hold[1];
      let x, back, give;
      if (both) {
        x = (pull[1] - pull[0]) / 0.1 + (lat[0] + lat[1]) / 2 / 0.14;
        back = Math.min(pull[0], pull[1]);
        give = Math.max(pull[0], pull[1]);
      } else {
        const i = RN.hold[0] ? 0 : 1;
        x = lat[i] / 0.12;
        back = pull[i] * 0.85;
        give = pull[i];
      }
      if (Math.abs(x) < 0.12) x = 0;
      x = HR.clamp(x, -1, 1);
      let y = 0;
      // a short pull: one gait down (half-halt); a long pull: stop and back up; hands forward: walk on
      if (back > 0.06 && RN.half) {
        RN.half = false;
        this.gaitDown();
        for (const c of hands) if (c) this.xrPulse(c, 0.35, 35);
      } else if (back < 0.035) RN.half = true;
      if (back > 0.12) y = -1;
      else if (give < -0.07) y = 0.8;
      // flick of the reins: a quick move of the hands down = go faster
      RN.cool = Math.max(0, RN.cool - dt);
      const drop = both ? (RN.vy[0] + RN.vy[1]) / 2 : RN.vy[RN.hold[0] ? 0 : 1];
      if (drop > 0.075 && RN.cool <= 0 && back < 0.06) {
        RN.hist[0].length = RN.hist[1].length = 0;
        RN.cool = 0.55;
        const h = this.rider;
        if (h && h.requested === HALT) this.setRequested(h, WALK);
        else this.gaitUp();
        this.audio.crop(0.25);
        for (const c of hands) if (c) this.xrPulse(c, 0.45, 40);
      }
      RN.tension = HR.clamp(back / 0.1, 0, 1);
      return { x, y };
    },

    /** VR rein ends at the hands that hold them; returns the sag (0 = not held). */
    xrReinPoints(h, b0, b1) {
      const X = this.xr;
      if (!X || !X.on || !X.reins || this.mode !== 'riding' || h !== this.rider) return 0;
      const RN = X.reins;
      if (!RN.hold[0] && !RN.hold[1]) return 0;
      const L = X.left, R = X.right;
      const p = (c, out) => {
        c.grip.updateMatrixWorld(true);
        return c.grip.localToWorld(out.set(0, -0.012, -0.012));
      };
      if (RN.hold[0] && L) p(L, b0);
      if (RN.hold[1] && R) p(R, b1);
      if (!RN.hold[0]) b0.copy(b1);
      if (!RN.hold[1]) b1.copy(b0);
      return HR.lerp(0.12, 0.012, RN.tension);
    },
  });

  // ================================================================= hooks into the game
  const init0 = P.initXR;
  const update0 = P.update;
  P.update = function (dt) {
    if (!this.crop) this.initRiding();
    if (this.mode !== 'title') this.updateBehaviour(dt);
    update0.call(this, dt);
    this.updateCrop(dt);
    const X = this.xr;
    if (X && X.on) {
      const riding = this.mode === 'riding';
      this.xrGloves(riding);
      if (riding && !X.reinsHinted) {
        X.reinsHinted = true;
        this.hud.toast(S().vrReinsHint, 7);
      }
    } else if (X && X.ctrls && X.ctrls.length && X.ctrls[0].glove) this.xrGloves(false);
  };
  void init0;

  // VR: no fixed gloves on the rider's anchor (the hands are on the controllers)
  const applyView0 = P.applyView;
  P.applyView = function (dt) {
    applyView0.call(this, dt);
    if (this.xr && this.xr.on && this.hands) this.hands.visible = false;
  };

  // third person: the arm swings the crop
  const poseSelf0 = P.poseSelf;
  P.poseSelf = function (dt) {
    poseSelf0.call(this, dt);
    const c = this.crop;
    if (c && c.swing > 0 && this.selfFig && this.mode === 'riding') {
      const F = this.selfFig, sw = c.sw || 0;
      F.armR.sh.rotation.x += -0.7 * Math.max(0, sw) + 0.25 * Math.min(0, sw);
      F.armR.sh.rotation.z += -0.35 * Math.abs(sw);
      F.armR.el.rotation.x += 0.4 * Math.max(0, sw);
    }
  };

  // mounting / dismounting interrupt whatever the horse was doing
  for (const name of ['startMount', 'startDismount']) {
    const f0 = P[name];
    if (!f0) continue;
    P[name] = function (h) {
      const horse = h || this.rider;
      if (horse) {
        horse.act = null;
        horse.grazing = false;
        if (horse.beh) horse.beh.home = null;
      }
      return f0.apply(this, arguments);
    };
  }

  // spectators clap and cheer a clean jump near the show ground
  const land0 = P.landJump;
  P.landJump = function (h) {
    const clear = !!(h.jump && h.jump.clear);
    const r = land0.apply(this, arguments);
    if (clear && this.mapId === 'ranch' && HR.Humans && HR.Humans.cheer) HR.Humans.cheer(h.pos.x, h.pos.z, 48);
    return r;
  };

  // crack of the crop (and a softer slap of the reins)
  HR.Audio.prototype.crop = function (strength) {
    if (!this.ready()) return;
    const k = HR.clamp(strength === undefined ? 0.8 : strength, 0.1, 1);
    this.burst(2400, 1.2, 0.06, 0.16 * k);
    this.burst(900, 0.9, 0.09, 0.1 * k, this.ctx.currentTime + 0.01);
  };

  // ================================================================= HUD: crop button and menu entry
  Object.assign(HR.Hud.prototype, {
    initCropUi() {
      const E = this.el, g = this.g;
      E.cropBtn = document.getElementById('cropBtn');
      E.mCrop = document.getElementById('mCrop');
      if (E.cropBtn) this.g.input.bindButton(E.cropBtn, 'crop');
      if (E.mCrop)
        E.mCrop.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          g.audio.unlock();
          g.audio.click();
          g.toggleCrop();
        });
      this.renderCrop();
    },
    renderCrop() {
      const E = this.el, g = this.g;
      if (!E.mCrop) return;
      const on = !!(g.crop && g.crop.on);
      E.mCrop.textContent = '🏇 ' + S()[on ? 'cropReturn' : 'cropTake'];
      if (E.cropBtn) E.cropBtn.title = S().cropUse;
    },
  });
  const hudUpdate0 = HR.Hud.prototype.update;
  HR.Hud.prototype.update = function (dt) {
    if (!this.cropInit) {
      this.cropInit = true;
      this.initCropUi();
    }
    const g = this.g, E = this.el;
    if (E.cropBtn) {
      const show = !!(g.crop && g.crop.on) && g.mode === 'riding' && !(g.xr && g.xr.on);
      if (show === E.cropBtn.classList.contains('hidden')) E.cropBtn.classList.toggle('hidden', !show);
    }
    return hudUpdate0.call(this, dt);
  };
  const lang0 = HR.Hud.prototype.applyLanguage;
  if (lang0)
    HR.Hud.prototype.applyLanguage = function () {
      const r = lang0.apply(this, arguments);
      if (this.cropInit) this.renderCrop();
      return r;
    };
})(window.HR);
