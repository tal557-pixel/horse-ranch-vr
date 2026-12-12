'use strict';
/* Horse Ranch 3D — competitions: show jumping in the arena (faults, then time) and races over one lap of a
   trail, against computer riders or against the other players in an online room. Panels and HUD included. */
(function (HR) {
  const T = THREE;
  const { HALT, WALK, TROT, CANTER, GALLOP } = HR;
  const G = HR.GAITS, R = HR.RULES;
  const D2R = Math.PI / 180;
  const $ = (id) => document.getElementById(id);
  const fmt = (ms) => HR.fmtTime(ms);
  const tackIndex = (id) => (id ? HR.TACK.findIndex((t) => t.id === id) : -1);
  const _loc = { lx: 0, lz: 0 }, _dir = { dx: 0, dz: 0 };

  // ================================================================= show-jumping course (arena x -22..22, z 24..84)
  // rot = approach heading (horse yaw convention: forward = (sin, cos)). The course is ridden 1 → 8, then the finish line.
  const FENCES = [
    { x: -14, z: 39, rot: 0 },
    { x: -14, z: 54, rot: 0 },
    { x: -12, z: 69, rot: 0 },
    { x: 2, z: 79, rot: Math.PI / 2 },
    { x: 14, z: 63, rot: Math.PI },
    { x: 14, z: 48, rot: Math.PI },
    { x: 14, z: 34, rot: Math.PI },
    { x: 0, z: 45, rot: 0 },
  ];
  const SHAPE_AFTER = { 6: [[8, 26.5]] }; // extra route points after fence index (the U-turn before fence 8)
  const FINISH = { x: 0, z: 57, rot: 0, half: 6 };
  const START = { x: -14, z: 27.5, yaw: 0 };
  const LEVELS = {
    novice: { types: ['cross', 'vertical', 'cross', 'vertical', 'vertical', 'oxer', 'vertical', 'vertical'], h: [0.6, 0.7, 0.65, 0.7, 0.75, 0.8, 0.75, 0.8], pace: 4.4 },
    medium: { types: ['vertical', 'oxer', 'vertical', 'wall', 'vertical', 'oxer', 'vertical', 'vertical'], h: [0.85, 0.95, 1.0, 0.9, 1.0, 1.05, 1.05, 1.1], pace: 5.0 },
    grand: { types: ['vertical', 'oxer', 'vertical', 'wall', 'oxer', 'vertical', 'oxer', 'vertical'], h: [1.05, 1.15, 1.2, 1.1, 1.2, 1.25, 1.25, 1.3], pace: 5.4 },
  };
  HR.COMP_LEVELS = Object.keys(LEVELS);
  const COLORS = ['red', 'blue', 'green', 'yellow'];

  function jumpCourse(level) {
    const L = LEVELS[level] || LEVELS.medium;
    const specs = FENCES.map((f, k) => ({ type: L.types[k], h: L.h[k], color: COLORS[k % 4], x: f.x, z: f.z, rot: f.rot }));
    const pts = [[START.x, START.z]];
    FENCES.forEach((f, k) => {
      const dx = Math.sin(f.rot), dz = Math.cos(f.rot);
      pts.push([f.x - dx * 7, f.z - dz * 7], [f.x, f.z], [f.x + dx * 4.5, f.z + dz * 4.5]);
      for (const p of SHAPE_AFTER[k] || []) pts.push(p);
    });
    pts.push([FINISH.x, FINISH.z + 5]);
    const route = new Route(pts, false);
    return { level, specs, route, tAllowed: Math.ceil(route.total / L.pace) };
  }

  // ================================================================= polyline route (arc-length parametrised)
  class Route {
    constructor(pts, closed) {
      this.closed = closed;
      this.x = pts.map((p) => p[0]);
      this.z = pts.map((p) => p[1]);
      this.n = pts.length;
      this.cum = [0];
      const segs = closed ? this.n : this.n - 1;
      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % this.n;
        this.cum.push(this.cum[i] + Math.hypot(this.x[j] - this.x[i], this.z[j] - this.z[i]));
      }
      this.total = this.cum[segs];
      this.segs = segs;
    }

    wrap(s) {
      if (!this.closed) return HR.clamp(s, 0, this.total);
      s %= this.total;
      return s < 0 ? s + this.total : s;
    }

    /** Arc length of the closest point; searches the whole route, or ±win segments around hint. */
    project(x, z, hint, win) {
      let best = 0, bd = Infinity;
      let i0 = 0, i1 = this.segs - 1;
      let hi = 0;
      if (hint !== null && hint !== undefined) {
        hi = this.segAt(hint);
        i0 = hi - win;
        i1 = hi + win;
      }
      for (let k = i0; k <= i1; k++) {
        let i = k;
        if (this.closed) i = ((k % this.segs) + this.segs) % this.segs;
        else if (i < 0 || i >= this.segs) continue;
        const j = (i + 1) % this.n;
        const ax = this.x[i], az = this.z[i], bx = this.x[j] - ax, bz = this.z[j] - az;
        const l2 = bx * bx + bz * bz || 1e-9;
        const t = HR.clamp(((x - ax) * bx + (z - az) * bz) / l2, 0, 1);
        const px = ax + bx * t, pz = az + bz * t;
        const d = (x - px) * (x - px) + (z - pz) * (z - pz);
        if (d < bd) {
          bd = d;
          best = this.cum[i] + (this.cum[i + 1] - this.cum[i]) * t;
        }
      }
      return best;
    }

    segAt(s) {
      s = this.wrap(s);
      let lo = 0, hi = this.segs - 1;
      while (lo < hi) {
        const m = (lo + hi + 1) >> 1;
        if (this.cum[m] <= s) lo = m;
        else hi = m - 1;
      }
      return lo;
    }

    pointAt(s, out) {
      s = this.wrap(s);
      const i = this.segAt(s), j = (i + 1) % this.n;
      const t = (s - this.cum[i]) / Math.max(1e-6, this.cum[i + 1] - this.cum[i]);
      const dx = this.x[j] - this.x[i], dz = this.z[j] - this.z[i];
      const l = Math.hypot(dx, dz) || 1;
      out.x = this.x[i] + dx * t;
      out.z = this.z[i] + dz * t;
      out.tx = dx / l;
      out.tz = dz / l;
      return out;
    }

    /** Signed forward distance from a to b along a closed route (−total/2..total/2). */
    delta(a, b) {
      let d = b - a;
      if (this.closed) {
        if (d > this.total / 2) d -= this.total;
        if (d < -this.total / 2) d += this.total;
      }
      return d;
    }
  }

  // ================================================================= computer riders
  // pace (races, fraction of stamina): gallop above `gallop`, canter above `canter`, else trot; below `rest` walk until `resume`
  const SKILL = {
    easy: { bias: -0.08, noise: 0.16, goMul: 0.9, clearMul: 0.86, settle: false, flat: 1.4, pace: { gallop: 2, canter: 0.35, rest: 0.12, resume: 0.45 } },
    medium: { bias: 0, noise: 0.1, goMul: 0.97, clearMul: 0.98, settle: true, flat: 1.16, pace: { gallop: 0.6, canter: 0.25, rest: 0.2, resume: 0.6 } },
    hard: { bias: 0.04, noise: 0.05, goMul: 1, clearMul: 1.1, settle: true, flat: 1.03, pace: { gallop: 0.18, canter: 0.16, rest: 0.18, resume: 0.62 } },
  };
  HR.COMP_SKILLS = Object.keys(SKILL);
  const AI_NAMES = { he: ['נועה', 'איתי', 'מאיה', 'עומר', 'שירה', 'יואב'], en: ['Noa', 'Itai', 'Maya', 'Omer', 'Shira', 'Yoav'] };
  const AI_COLORS = ['#e8556e', '#3fa9e8', '#f0a028', '#9b6ad8'];

  class AiRider {
    constructor(comp, i, opts) {
      this.comp = comp;
      this.g = comp.g;
      this.ai = true;
      this.id = 'ai' + i;
      this.name = opts.name;
      this.color = AI_COLORS[i % AI_COLORS.length];
      this.def = opts.def;
      this.defIndex = HR.HORSES.indexOf(opts.def);
      this.skill = SKILL[opts.skill] || SKILL.medium;
      this.saddle = opts.saddle;
      this.bridle = opts.bridle;
      let mult = this.def.speed * (this.saddle ? HR.tackById(this.saddle).speed : HR.BAREBACK.speed) * HR.tackById(this.bridle).speed;
      const turn = this.def.agility * (this.saddle ? HR.tackById(this.saddle).turn : 1) * HR.tackById(this.bridle).turn;
      const def = this.def;
      this.mult = mult;
      this.turn = turn;
      this.proxy = {
        def,
        vit: { stamina: def.stamina, exhausted: false, thirst: 100, sinceExert: 1 },
        maxStamina: def.stamina,
        dehydrated: false,
        tack: { saddle: this.saddle, bridle: this.bridle },
        gaitSpeed: (gi) => G[gi].speed * mult,
        speedMult: mult,
      };
      this.vis = new HR.RemotePlayer(this.g, { id: this.id, name: this.name, color: this.color, look: opts.look });
      this.vis.direct = true; // simulated here: no network interpolation
      this.x = opts.x;
      this.z = opts.z;
      this.yaw = opts.yaw;
      this.y = this.g.world.heightAt(this.x, this.z);
      this.speed = 0;
      this.steer = 0;
      this.gait = HALT;
      this.plan = CANTER;
      this.tp = this.tr = 0;
      this.jump = null;
      this.balk = null;
      this.detour = null;
      this.forceGo = null;
      this.cool = new Map();
      this.startAt = opts.startAt || 0;
      this.lane = opts.lane || 0;
      this.route = comp.route;
      this.s = this.route.project(this.x, this.z, null, 0);
      this.progress = 0;
      this.need = opts.need; // race: progress needed to finish
      this.next = 0;
      this.faults = 0;
      this.refusals = 0;
      this.status = 'riding';
      this.ms = 0;
      this.t = 0;
      this.noise = Array.from({ length: 12 }, () => (Math.random() * 2 - 1) * this.skill.noise);
      this.lastT = 0;
      this.lastSide = null;
    }

    get started() {
      return this.comp.t >= this.startAt;
    }

    /** One simulation step (dt ≤ 1/30). */
    step(dt) {
      const C = this.comp, W = this.g.world;
      if (this.status !== 'riding') {
        this.speed = HR.moveTowards(this.speed, 0, 4 * dt);
        this.move(dt, 1);
        this.classify();
        return;
      }
      if (!this.started) {
        this.speed = 0;
        this.classify();
        return;
      }
      this.t += dt;
      const P = this.proxy;
      if (this.jump) return this.stepJump(dt);
      if (this.balk) return this.stepBalk(dt);

      // where to go: route point a little ahead (pure pursuit), offset to the rider's lane; or a detour point
      const look = 4.5 + this.speed * 0.55;
      this.s = this.route.project(this.x, this.z, this.s, this.route.closed ? 40 : 6);
      const pt = this.route.pointAt(this.s + look, { x: 0, z: 0, tx: 0, tz: 0 });
      let tx = pt.x, tz = pt.z;
      const nearLog = C.kind === 'race' ? this.logAhead(18) : null;
      const lane = nearLog ? 0 : this.lane;
      tx += -pt.tz * lane;
      tz += pt.tx * lane;
      if (this.detour) {
        tx = this.detour.x;
        tz = this.detour.z;
        if (Math.hypot(tx - this.x, tz - this.z) < 2.2 || (this.detour.t -= dt) <= 0) this.detour = null;
      }
      const want = Math.atan2(tx - this.x, tz - this.z);
      const err = HR.wrapPi(want - this.yaw);
      const maxRate = this.g.turnRate(P, Math.abs(this.speed)) * this.turn * D2R;
      const cmd = HR.clamp(err * 2.6, -maxRate, maxRate);
      this.yaw = HR.wrapPi(this.yaw + cmd * dt);
      this.steer = HR.damp(this.steer, maxRate > 0 ? -cmd / maxRate : 0, 5, dt);

      // how fast
      let desired;
      if (C.kind === 'jump') {
        const ob = C.fenceObj(this.next);
        desired = P.gaitSpeed(CANTER) * (1 + this.skill.bias + this.noise[this.next % 12] * 0.5);
        if (ob) {
          const d = Math.hypot(ob.spec.x - this.x, ob.spec.z - this.z);
          if (d < 24) desired = C.vIdeal[this.next] * (1 + this.skill.bias * 0.5 + this.noise[this.next % 12]);
        }
        desired = HR.clamp(desired, P.gaitSpeed(TROT) * 0.95, P.gaitSpeed(GALLOP));
      } else if (C.kind === 'flat') {
        // flat race: gallop as soon as the stamina left lasts to the line (with the rider's safety margin)
        const v = P.vit, mul = this.g.world.staminaMul || 1;
        const rem = Math.max(1, this.need - this.progress);
        const costG = (rem / P.gaitSpeed(GALLOP)) * R.drainGallop * mul * this.skill.flat;
        const costC = (rem / P.gaitSpeed(CANTER)) * R.drainCanter * mul * this.skill.flat;
        if (v.exhausted) this.plan = WALK;
        else if (v.stamina > costG || (this.plan === GALLOP && v.stamina > costG * 0.9)) this.plan = GALLOP;
        else if (v.stamina > costC) this.plan = CANTER;
        else this.plan = TROT;
        desired = P.gaitSpeed(this.plan) * (1 + this.skill.bias * 0.4 + this.noise[3] * 0.15);
      } else {
        const v = P.vit, f = v.stamina / P.maxStamina, K = this.skill.pace;
        // stamina only comes back at a walk, so the riders alternate hard work and short walking breaks
        if (this.resting && !v.exhausted && f >= K.resume) this.resting = false;
        else if (!this.resting && (v.exhausted || f < K.rest)) this.resting = true;
        this.plan = this.resting ? WALK : f > K.gallop ? GALLOP : f > K.canter ? CANTER : TROT;
        desired = P.gaitSpeed(this.plan) * (1 + this.skill.bias * 0.4);
        if (nearLog && this.skill.settle) desired = Math.min(desired, HR.Jump.evaluate(P, nearLog, desired, 0).vIdeal * 1.08);
      }
      desired *= HR.clamp(1.18 - 0.95 * Math.abs(err), 0.35, 1);
      const top = P.gaitSpeed(GALLOP);
      const norm = HR.clamp(Math.abs(this.speed) / top, 0, 1);
      const acc = desired > this.speed ? R.accel * (1 - 0.6 * norm) * this.def.accel : R.decel * (0.7 + 0.3 * norm);
      this.speed = HR.moveTowards(this.speed, desired, Math.max(0.05, acc) * dt);

      if (!this.checkJumps(dt)) this.move(dt, this.terrainK());
      this.vitals(dt);
      this.classify();
      this.afterMove();
    }

    terrainK() {
      const W = this.g.world;
      if (W.kind !== 'trail') return 1;
      const f = { x: Math.sin(this.yaw), z: Math.cos(this.yaw) };
      const g0 = W.heightAt(this.x - f.x * 0.6, this.z - f.z * 0.6), g1 = W.heightAt(this.x + f.x * 0.6, this.z + f.z * 0.6);
      const climb = (g1 - g0) / 1.2;
      let k = 1;
      if (climb > 0) k *= HR.clamp(1 - climb * 1.15, 0.35, 1);
      if (W.waterAt(this.x, this.z) > 0.15) k *= 0.55;
      this.climb = climb;
      return k;
    }

    move(dt, k) {
      this.x += Math.sin(this.yaw) * this.speed * k * dt;
      this.z += Math.cos(this.yaw) * this.speed * k * dt;
      const W = this.g.world;
      if (W.kind === 'trail') {
        const lim = W.half - 4;
        this.x = HR.clamp(this.x, -lim, lim);
        this.z = HR.clamp(this.z, -lim, lim);
      }
      this.y = W.heightAt(this.x, this.z) + (this.jump ? this.jump.lift || 0 : 0);
    }

    afterMove() {
      const C = this.comp;
      if (C.racing) {
        const s1 = this.route.project(this.x, this.z, this.s, 40);
        this.progress += HR.clamp(this.route.delta(this.s, s1), -20, 20);
        this.s = s1;
        if (this.progress >= this.need) this.finish();
      } else if (this.next >= C.fenceCount && C.crossedFinish(this)) this.finish();
    }

    finish() {
      const C = this.comp;
      this.status = 'done';
      this.ms = Math.round(this.t * 1000);
      if (C.kind === 'jump') this.faults += Math.max(0, Math.ceil(this.t - C.course.tAllowed));
      C.onEntryDone(this);
    }

    /** The next trail log on the route within dist metres, if any. */
    logAhead(dist) {
      const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
      for (const ob of this.g.course.list) {
        const dx = ob.spec.x - this.x, dz = ob.spec.z - this.z;
        const along = dx * fx + dz * fz;
        if (along < 0 || along > dist) continue;
        if (Math.abs(dx * fz - dz * fx) < 6) return ob;
      }
      return null;
    }

    checkJumps(dt) {
      if (this.speed < 0.4) return false;
      const C = this.comp;
      const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
      const ahead = 0.95 + this.speed * dt;
      const cx = this.x + fx * ahead, cz = this.z + fz * ahead;
      const cands = C.kind === 'jump' ? [C.fenceObj(this.next)].filter(Boolean) : this.g.course.list;
      for (const ob of cands) {
        const L = ob.toLocal(cx, cz, _loc);
        if (this.cool.has(ob)) {
          if (Math.abs(L.lz) > ob.hd + 4.5 || Math.abs(L.lx) > ob.hw + 3) this.cool.delete(ob);
          continue;
        }
        if (Math.abs(L.lz) > ob.hd0 + 6 || Math.abs(L.lx) > ob.hw + 4) continue;
        const D = ob.dirToLocal(fx, fz, _dir);
        if (L.lz * D.dz >= 0 || Math.abs(D.dz) < 0.34) continue;
        const perp = Math.abs(L.lz) - ob.hd0;
        if (perp > HR.Jump.takeoffDist(ob, this.speed) || perp < -0.3) continue;
        const crossX = L.lx + D.dx * (-L.lz / D.dz);
        if (Math.abs(crossX) > ob.pw - 0.12) continue;
        const angle = Math.acos(HR.clamp(Math.abs(D.dz), 0, 1)) / D2R;
        this.cool.set(ob, true);
        this.attempt(ob, angle, Math.sign(D.dz), L);
        return true;
      }
      return false;
    }

    attempt(ob, angle, dirSign, L) {
      const C = this.comp, P = this.proxy;
      const ev = HR.Jump.evaluate(P, ob, this.speed, angle);
      P.vit.stamina = Math.max(0, P.vit.stamina - HR.Jump.cost(ob));
      const forced = this.forceGo === ob;
      this.forceGo = null;
      if (!forced && Math.random() > ev.pGo * this.skill.goMul) {
        this.balk = { t: 0, dur: 1.1, ob };
        this.refusals++;
        if (C.kind === 'jump') {
          this.faults += 4;
          if (this.refusals >= 3) {
            this.status = 'out';
            this.ms = Math.round(this.t * 1000);
            C.onEntryDone(this);
          }
        }
        return;
      }
      const clear = Math.random() < Math.min(0.97, ev.pClear * this.skill.clearMul);
      const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
      const lz = ob.toLocal(this.x, this.z, _loc).lz;
      const dz = Math.abs(ob.dirToLocal(fx, fz, _dir).dz);
      const dist = Math.max(2.4, (2 * Math.abs(lz)) / Math.max(0.34, dz));
      const v = Math.max(this.speed, 3.4);
      const Tj = HR.clamp(dist / v, 0.45, 1.15);
      this.jump = { ob, t: 0, T: Tj, vh: dist / Tj, apex: Math.max(0.2, ob.height - 0.6 + (clear ? 0.25 : -0.08)), clear, dirSign, knocked: false, speedIn: this.speed, lift: 0 };
    }

    stepJump(dt) {
      const J = this.jump, C = this.comp;
      J.t += dt;
      const u = HR.clamp(J.t / J.T, 0, 1);
      this.speed = J.vh;
      J.lift = J.apex * 4 * u * (1 - u);
      this.move(dt, 1);
      if (!J.clear && !J.knocked && u >= 0.45) {
        J.knocked = true;
        J.ob.knock(J.dirSign, 1);
        if (C.kind === 'jump' && C.fenceObj(this.next) === J.ob) this.faults += 4;
        if (!C.ff && this.g.camera.position.distanceTo(J.ob.group.position) < 40) {
          if (J.ob.natural) this.g.audio.thud();
          else this.g.audio.knock();
        }
      }
      if (u >= 1) {
        this.jump = null;
        this.speed = J.speedIn * (J.clear ? 0.93 : 0.75);
        this.y = this.g.world.heightAt(this.x, this.z);
        if (C.kind === 'jump' && C.fenceObj(this.next) === J.ob) this.next++;
        this.afterMove();
      }
      this.classify();
    }

    stepBalk(dt) {
      const B = this.balk;
      B.t += dt;
      this.speed = Math.max(0, this.speed - 15 * dt);
      this.move(dt, 1);
      this.classify();
      if (B.t >= B.dur && this.status === 'riding') {
        // circle back for a new approach; the second try always goes
        const ob = B.ob;
        this.balk = null;
        this.forceGo = ob; // (the fence re-arms once the horse is clear of it)
        const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
        const side = Math.random() < 0.5 ? -1 : 1;
        this.detour = { x: this.x - fx * 9 + fz * side * 5, z: this.z - fz * 9 - fx * side * 5, t: 6 };
      }
    }

    vitals(dt) {
      const v = this.proxy.vit, W = this.g.world;
      let rate;
      if (this.gait === HALT) rate = R.regenHalt;
      else if (this.gait === WALK) rate = R.regenWalk;
      else if (this.gait === TROT) rate = -R.drainTrot;
      else if (this.gait === GALLOP) rate = -R.drainGallop;
      else rate = -R.drainCanter;
      if (rate < 0) rate *= W.staminaMul || 1;
      if (rate < 0) {
        v.sinceExert = 0;
        v.stamina = Math.max(0, v.stamina + rate * dt);
      } else {
        v.sinceExert += dt;
        if (v.sinceExert >= R.regenDelay) v.stamina = Math.min(this.proxy.maxStamina, v.stamina + rate * dt);
      }
      if (!v.exhausted && v.stamina <= 0) v.exhausted = true;
      else if (v.exhausted && v.stamina >= this.proxy.maxStamina * R.recoverAt) v.exhausted = false;
    }

    classify() {
      const sp = Math.abs(this.speed), P = this.proxy;
      let g = HALT;
      if (sp >= P.gaitSpeed(WALK) * 0.3) {
        g = WALK;
        for (let i = 2; i < G.length; i++) if (sp >= (P.gaitSpeed(i - 1) + P.gaitSpeed(i)) / 2) g = i;
      }
      this.gait = g;
    }

    /** Feeds the rider/horse figure (the same one used for online players). */
    render(dt) {
      const W = this.g.world;
      if (W.kind === 'trail') {
        const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw);
        const fwd = (W.heightAt(this.x + sn * 0.9, this.z + cs * 0.9) - W.heightAt(this.x - sn * 0.9, this.z - cs * 0.9)) / 1.8;
        const lat = (W.heightAt(this.x + cs * 0.6, this.z - sn * 0.6) - W.heightAt(this.x - cs * 0.6, this.z + sn * 0.6)) / 1.2;
        this.tp = HR.damp(this.tp, -Math.atan(fwd), 9, dt);
        this.tr = HR.damp(this.tr, Math.atan(lat) * 0.35, 9, dt);
      }
      const now = performance.now();
      const t = Math.max(this.lastT + 1, Math.round(now));
      this.lastT = t;
      const J = this.jump, B = this.balk;
      const flags = (J ? 2 : 0) | (B ? 4 : 0);
      this.vis.push([t, this.g.mapId, 1, this.x, this.y, this.z, this.yaw, this.speed, this.gait, this.steer, this.defIndex, tackIndex(this.saddle), tackIndex(this.bridle), flags, J ? J.t / J.T : 0, this.tp, this.tr, B ? B.t / B.dur : 0], now);
      this.vis.update(dt, now);
    }

    dispose() {
      this.vis.dispose();
    }
  }

  // ================================================================= competition
  class Competition {
    /** cfg: { kind 'jump'|'race'|'flat', level, track, laps, ai (count), skill, online, cid, host } */
    constructor(game, cfg) {
      this.g = game;
      this.cfg = cfg;
      this.kind = cfg.kind;
      this.map = cfg.kind === 'jump' ? 'ranch' : cfg.kind === 'flat' ? 'racetrack' : cfg.track;
      this.racing = cfg.kind !== 'jump';
      this.laps = cfg.kind === 'flat' && cfg.laps === 2 ? 2 : 1;
      this.cid = cfg.cid || Math.random().toString(36).slice(2, 8);
      this.phase = 'loading';
      this.t = 0;
      this.count = 0;
      this.holdPlayer = false;
      this.ai = [];
      this.entries = [];
      this.sprites = [];
      this.extra = [];
      this.me = null;
      this.hudT = 0;
      this.posT = 0;
    }

    get fenceCount() {
      return this.kind === 'jump' ? FENCES.length : 0;
    }

    fenceObj(k) {
      return this.kind === 'jump' ? this.g.course.list[k] || null : null;
    }

    begin() {
      const g = this.g, S = HR.STR[HR.lang];
      g.hud.closeForMapChange();
      const h = g.ensureRider();
      this.horse = h;
      // every horse starts a competition rested and watered
      Object.assign(h.vit, { stamina: h.maxStamina, thirst: 100, exhausted: false, sinceExert: 1, drinking: false });
      const net = g.net;
      const online = this.cfg.online && net.inRoom;
      const slot = online ? net.mySlot : 0;
      this.me = { id: net.id || 'me', name: net.myName(), color: net.myColor(), me: true, horse: h.def.id, status: 'riding', faults: 0, refusals: 0, ms: 0, next: 0, progress: 0, s: 0 };
      this.entries = [this.me];
      if (online) {
        for (const p of net.roster()) {
          if (p.me) continue;
          this.entries.push({ id: p.id, name: p.name, color: p.color, remote: true, status: 'riding', faults: 0, ms: 0, progress: 0, s: null });
        }
      }
      const others = HR.HORSES.filter((d) => d !== h.def).sort(() => Math.random() - 0.5);
      // computer riders are the preset characters (not the one the player rides as)
      const mine = HR.lookCode(g.myLook);
      const cast = HR.CHARACTERS.filter((c) => HR.lookCode(c.look) !== mine).sort(() => Math.random() - 0.5);
      const names = cast.map((c) => ({ name: c.name[HR.lang], look: HR.lookCode(c.look) }));
      const nAi = online ? 0 : HR.clamp(this.cfg.ai | 0, 0, 3);

      if (this.kind === 'jump') {
        this.course = jumpCourse(this.cfg.level);
        this.route = this.course.route;
        // the arena gets the competition course (the player's own course comes back afterwards)
        if (!online || net.isHost) {
          g.ranchCourse.persist = false;
          g.ranchCourse.setSpecs(this.course.specs, false);
          if (online) net.updateCourse();
        }
        g.ranchCourse.setVisible(true);
        g.refreshHitTargets();
        // a round is short: stamina is used at a gentler rate than when schooling (like on the trails)
        this.mulSaved = g.ranch.staminaMul;
        g.ranch.staminaMul = 0.5;
        this.vIdeal = this.course.specs.map((sp) => HR.Jump.evaluate(h, { type: sp.type, height: sp.h }, 6, 0).vIdeal);
        const lat = online ? (slot % 2 ? 1 : -1) * Math.ceil(slot / 2) * 2.6 : 0;
        g.placeRider(h, START.x + lat, START.z, START.yaw);
        for (let i = 0; i < nAi; i++) {
          const x = START.x + (i % 2 ? 1 : -1) * (3.2 + Math.floor(i / 2) * 3.2), z = START.z - 1.5;
          const sad = i % 3 === 2 ? null : ['jumping', 'dressage', 'western'][i % 3];
          this.ai.push(new AiRider(this, i, { name: names[i].name, look: names[i].look, def: others[i], skill: this.cfg.skill, saddle: sad, bridle: i % 2 ? 'dressagebridle' : 'classic', x, z, yaw: 0, startAt: 9 + i * 9 }));
        }
        this.buildMarkers();
      } else {
        const W = g.trail;
        this.route = new Route(Array.from({ length: W.path.n }, (_, i) => [W.path.xs[i], W.path.zs[i]]), true);
        g.run = null;
        this.sStart = this.route.cum[W.startIndex];
        if (this.kind === 'flat') this.beginFlat(W, h, online, slot, nAi, names, others);
        else {
        const sx = W.spawn.x, sz = W.spawn.z, fx = Math.sin(W.spawn.yaw), fz = Math.cos(W.spawn.yaw);
        const place = (k) => {
          const lat = (k % 2 ? 1 : -1) * 1.0, back = Math.floor(k / 2) * 4.2;
          return { x: sx - fz * lat - fx * back, z: sz + fx * lat - fz * back };
        };
        const p0 = place(online ? slot : 0);
        g.placeRider(h, p0.x, p0.z, W.spawn.yaw);
        const v = h.vit;
        v.stamina = h.maxStamina;
        v.thirst = 100;
        v.exhausted = false;
        this.sStart = this.route.cum[W.startIndex];
        this.me.s = this.route.project(h.pos.x, h.pos.z, null, 0);
        this.me.need = this.route.total + Math.max(0, this.route.delta(this.me.s, this.sStart));
        for (let i = 0; i < nAi; i++) {
          const p = place(i + 1);
          const ai = new AiRider(this, i, { name: names[i].name, look: names[i].look, def: others[i], skill: this.cfg.skill, saddle: ['western', 'jumping', 'dressage'][i % 3], bridle: 'classic', x: p.x, z: p.z, yaw: W.spawn.yaw, lane: [0.9, -0.9, 0.5][i % 3] });
          ai.need = this.route.total + Math.max(0, this.route.delta(ai.s, this.sStart)) - 6;
          this.ai.push(ai);
        }
        this.cpNext = 0;
        // the minimap reads the run object for its checkpoint marks
        g.run = this.fakeRun = { id: W.id, next: 0, started: true, finished: false, t: 0, comp: true };
        W.setBeacon(W.checkpoints[0]);
        }
      }
      // a horse ridden by a computer rider is not also standing in its stall
      for (const a of this.ai) for (const hh of g.horses) if (hh.def === a.def && hh !== h) hh.away = true;
      this.entries.push(...this.ai);
      this.phase = 'countdown';
      this.count = 3.6;
      this.holdPlayer = true;
      this.lastCount = -1;
      g.hud.compStarted(this);
      g.hud.toast(this.kind === 'race' ? S.compRaceTip : this.kind === 'flat' ? S.compFlatTip : S.compJumpTip, 4.5);
    }

    /** Flat race: everyone in a stall of the starting gate; the doors open on GO. */
    beginFlat(W, h, online, slot, nAi, names, others) {
      const g = this.g;
      W.setBeacon(null);
      if (W.gate) W.gate.show();
      // a longer race spreads the same effort: stamina is used at a rate scaled to the distance
      this.mulSavedTrack = W.staminaMul;
      W.staminaMul = W.staminaMul / this.laps;
      const myStall = online ? Math.min(7, slot * 2 + 1) : 3;
      const at = (k) => (W.gate ? W.gate.stall(k) : { x: W.spawn.x, z: W.spawn.z, yaw: W.spawn.yaw });
      const ps = at(myStall);
      g.placeRider(h, ps.x, ps.z, ps.yaw);
      Object.assign(h.vit, { stamina: h.maxStamina, thirst: 100, exhausted: false });
      this.me.s = this.route.project(h.pos.x, h.pos.z, null, 0);
      this.me.need = this.laps * this.route.total + Math.max(0, this.route.delta(this.me.s, this.sStart));
      const PH = W.def.pathHalf || 7.5, SW = (2 * PH) / 8;
      const stalls = [1, 5, 2, 6, 0, 7].filter((k) => k !== myStall);
      for (let i = 0; i < nAi; i++) {
        const k = stalls[i];
        const p = at(k);
        const ai = new AiRider(this, i, { name: names[i].name, look: names[i].look, def: others[i], skill: this.cfg.skill, saddle: 'jumping', bridle: 'classic', x: p.x, z: p.z, yaw: p.yaw, lane: -PH + (k + 0.5) * SW });
        ai.need = this.laps * this.route.total + Math.max(0, this.route.delta(ai.s, this.sStart));
        this.ai.push(ai);
      }
    }

    /** Fence numbers above the competition fences and a finish banner. */
    buildMarkers() {
      const g = this.g;
      FENCES.forEach((f, k) => {
        const sp = numberSprite(String(k + 1));
        sp.position.set(f.x, 2.5, f.z);
        g.scene.add(sp);
        this.sprites.push(sp);
      });
      const fin = numberSprite('🏁', true);
      fin.position.set(FINISH.x, 3.3, FINISH.z);
      g.scene.add(fin);
      this.extra.push(fin);
      const pole = new T.Mesh(new T.CylinderGeometry(0.06, 0.06, 2.6, 8), new T.MeshStandardMaterial({ color: 0xd8392c, roughness: 0.6 }));
      for (const sx of [-1, 1]) {
        const m = pole.clone();
        m.position.set(FINISH.x + sx * FINISH.half, 1.3, FINISH.z);
        m.castShadow = true;
        g.scene.add(m);
        this.extra.push(m);
      }
      this.refreshMarkers();
    }

    refreshMarkers() {
      const next = this.me ? this.me.next : 0;
      this.sprites.forEach((sp, k) => {
        const st = k < next ? 'done' : k === next ? 'next' : 'todo';
        if (sp.userData.st === st) return;
        sp.userData.st = st;
        drawNumber(sp, String(k + 1), st);
        sp.scale.setScalar(st === 'next' ? 1.5 : 1.05);
      });
    }

    crossedFinish(e) {
      const x = e.x !== undefined ? e.x : e.pos.x, z = e.x !== undefined ? e.z : e.pos.z;
      const side = z - FINISH.z;
      const was = e.lastSide;
      e.lastSide = side;
      return was !== null && was !== undefined && was < 0 && side >= 0 && Math.abs(x - FINISH.x) <= FINISH.half;
    }

    update(dt) {
      const g = this.g, S = HR.STR[HR.lang];
      if (this.phase === 'loading') {
        if (!g.loadingMap && g.mapId === this.map && g.mode !== 'title') this.begin();
        return;
      }
      if (g.mapId !== this.map && !g.loadingMap) {
        g.endCompetition(true);
        return;
      }
      if (this.phase === 'countdown') {
        this.count -= dt;
        const n = Math.ceil(this.count - 0.6);
        if (n !== this.lastCount) {
          this.lastCount = n;
          if (n >= 1) {
            g.hud.compCountdown(String(n));
            g.audio.click();
          }
        }
        if (this.count <= 0.6) {
          this.phase = 'run';
          this.holdPlayer = false;
          this.t = 0;
          if (this.kind === 'flat' && g.trail && g.trail.gate) g.trail.gate.open();
          g.hud.compCountdown(S.compGo, true);
          g.audio.chime();
        }
      } else if (this.phase === 'run' || this.phase === 'done') {
        this.t += dt;
        if (this.fakeRun) this.fakeRun.t = this.t;
        this.updatePlayer(dt);
      }
      if (this.phase === 'countdown' && (g.mode !== 'riding' || g.rider !== this.horse)) this.retire();
      // computer riders (fixed sub-steps for stable steering and jumps)
      if (this.phase !== 'countdown') {
        const n = Math.ceil(dt / (1 / 30));
        for (let i = 0; i < n; i++) for (const a of this.ai) a.step(dt / n);
      }
      for (const a of this.ai) a.render(dt);
      this.posT -= dt;
      if (this.posT <= 0) {
        this.posT = 0.25;
        this.updatePositions();
      }
      this.hudT -= dt;
      if (this.hudT <= 0) {
        this.hudT = 0.1;
        g.hud.renderCompBox(this);
      }
    }

    updatePlayer(dt) {
      const g = this.g, me = this.me, h = this.horse, S = HR.STR[HR.lang];
      if (!h || me.status !== 'riding') return;
      if (g.mode !== 'riding' || g.rider !== h) {
        this.retire();
        return;
      }
      me.t = this.t;
      if (this.kind === 'jump') {
        if (me.next >= FENCES.length && this.crossedFinish(h)) this.finishMe();
        else if (me.next < FENCES.length) this.crossedFinish(h);
      } else {
        const W = g.trail;
        const s1 = this.route.project(h.pos.x, h.pos.z, me.s, 40);
        me.progress += HR.clamp(this.route.delta(me.s, s1), -20, 20);
        me.s = s1;
        if (this.kind === 'flat') {
          const lap = Math.min(this.laps, Math.floor(Math.max(0, me.progress - 2) / this.route.total) + 1);
          if (lap > (me.lap || 1)) {
            me.lap = lap;
            g.audio.chime();
            g.hud.toast(S.compLastLap, 2.2, 'good');
          }
          if (me.progress >= me.need) this.finishMe();
          return;
        }
        const K = W.checkpoints.length;
        const target = this.cpNext < K ? W.checkpoints[this.cpNext] : W.start;
        if (Math.hypot(h.pos.x - target.x, h.pos.z - target.z) < (W.cpRadius || 7)) {
          if (this.cpNext < K) {
            this.cpNext++;
            if (this.fakeRun) this.fakeRun.next = this.cpNext;
            g.audio.chime();
            g.hud.toast(this.cpNext < K ? S.cpPassed.replace('{n}', this.cpNext).replace('{k}', K) : S.toFinish, 2, 'good');
            W.setBeacon(this.cpNext < K ? W.checkpoints[this.cpNext] : W.start);
          } else this.finishMe();
        }
      }
    }

    /** Hook from the game: the player's horse jumped / refused a fence. */
    onPlayerJump(ob, outcome) {
      if (this.phase !== 'run' || this.kind !== 'jump') return;
      const me = this.me, S = HR.STR[HR.lang];
      if (me.status !== 'riding') return;
      const idx = this.g.course.list.indexOf(ob);
      if (idx !== me.next) {
        if (outcome === 'clear' || outcome === 'down') this.g.hud.toast(S.compWrongFence.replace('{n}', me.next + 1), 2.4, 'bad');
        return;
      }
      if (outcome === 'clear') me.next++;
      else if (outcome === 'down') {
        me.faults += 4;
        me.next++;
        this.g.hud.toast(S.compDown4, 2.2, 'bad');
      } else {
        me.faults += 4;
        me.refusals++;
        if (me.refusals >= 3) {
          me.status = 'out';
          me.ms = Math.round(this.t * 1000);
          this.g.hud.toast(S.compEliminated, 3, 'bad');
          this.sendResult();
          this.onEntryDone(me);
          return;
        }
        this.g.hud.toast(S.compRefusal4, 2.2, 'bad');
      }
      if (me.next >= FENCES.length) this.g.hud.toast(S.compToFinish, 2, 'good');
      this.refreshMarkers();
    }

    /** The player got off the horse: out of the competition. */
    retire() {
      const me = this.me;
      if (me.status !== 'riding') return;
      me.status = 'dnf';
      me.ms = Math.round(this.t * 1000);
      this.holdPlayer = false;
      this.g.hud.toast(HR.STR[HR.lang].compRetired, 2.6, 'bad');
      this.sendResult();
      this.onEntryDone(me);
    }

    finishMe() {
      const me = this.me, g = this.g;
      me.status = 'done';
      me.ms = Math.round(this.t * 1000);
      if (this.kind === 'jump') {
        me.timeFaults = Math.max(0, Math.ceil(this.t - this.course.tAllowed));
        me.faults += me.timeFaults;
      } else g.trail.setBeacon(null);
      g.audio.chime();
      setTimeout(() => g.audio.chime(), 260);
      this.sendResult();
      this.onEntryDone(me);
    }

    sendResult() {
      const me = this.me;
      if (this.cfg.online && this.g.net.inRoom) this.g.net.sendEvent({ t: 'cres', cid: this.cid, f: me.faults, ms: me.ms, st: me.status, horse: me.horse });
    }

    onRemoteResult(p, e) {
      const en = this.entries.find((x) => x.id === p.id);
      if (!en || en.status !== 'riding') return;
      en.status = e.st === 'out' ? 'out' : e.st === 'dnf' ? 'dnf' : 'done';
      en.faults = e.f | 0;
      en.ms = e.ms | 0;
      en.horse = e.horse;
      this.onEntryDone(en);
    }

    onPlayerLeft(id) {
      const en = this.entries.find((x) => x.id === id);
      if (en && en.status === 'riding') {
        en.status = 'dnf';
        this.onEntryDone(en);
      }
    }

    onEntryDone(en) {
      const g = this.g;
      if (en === this.me) {
        this.phase = 'done';
        // the computer riders still on course finish their rounds at once (same simulation, not drawn)
        if (this.ai.some((a) => a.status === 'riding')) this.fastForward();
        g.hud.showCompResults(this);
      } else if (en.status === 'done' && this.racing && this.me.status === 'riding') {
        g.hud.toast(en.name + ' ' + HR.STR[HR.lang].compCrossed, 1.8);
      }
      if (g.hud.compResOpen) g.hud.renderCompResults(this);
    }

    /** Live race positions (computer riders and other players by distance along the lap). */
    updatePositions() {
      if (!this.racing) return;
      for (const en of this.entries) {
        if (!en.remote || en.status !== 'riding') continue;
        const rp = this.g.remotes.get(en.id);
        if (!rp || !rp.visibleOnMap) continue;
        const s1 = this.route.project(rp.x, rp.z, en.s, en.s === null ? 0 : 40);
        if (en.s === null) {
          en.need = this.laps * this.route.total + Math.max(0, this.route.delta(s1, this.sStart));
          en.progress = 0;
        } else en.progress += HR.clamp(this.route.delta(en.s, s1), -60, 60);
        en.s = s1;
      }
    }

    /** Standings: finished first (by result), then the riders still going. */
    ranking() {
      const list = this.entries.slice();
      const rank = (e) => (e.status === 'done' ? 0 : e.status === 'riding' ? 1 : 2);
      list.sort((a, b) => {
        const ra = rank(a), rb = rank(b);
        if (ra !== rb) return ra - rb;
        if (ra === 0) return this.kind === 'jump' ? a.faults - b.faults || a.ms - b.ms : a.ms - b.ms;
        if (ra === 1) return this.racing ? (b.progress / (b.need || 1)) - (a.progress / (a.need || 1)) : (b.next || 0) - (a.next || 0);
        return 0;
      });
      return list;
    }

    get allDone() {
      return this.entries.every((e) => e.status !== 'riding');
    }

    /** Computer riders still on course finish instantly (simulated without drawing). */
    fastForward() {
      const t0 = this.t;
      this.ff = true;
      for (let i = 0; i < 30 * 420 && this.ai.some((a) => a.status === 'riding'); i++) {
        this.t += 1 / 30;
        for (const a of this.ai) a.step(1 / 30);
      }
      this.t = t0;
      this.ff = false;
      for (const a of this.ai) if (a.status === 'riding') {
        a.status = 'dnf';
        this.onEntryDone(a);
      }
    }

    dispose() {
      const g = this.g;
      for (const a of this.ai) a.dispose();
      this.ai = [];
      for (const sp of this.sprites) {
        g.scene.remove(sp);
        sp.material.map.dispose();
        sp.material.dispose();
      }
      for (const m of this.extra) {
        g.scene.remove(m);
        if (m.isSprite) {
          m.material.map.dispose();
          m.material.dispose();
        }
      }
      this.sprites = [];
      this.extra = [];
      this.holdPlayer = false;
      if (this.mulSaved !== undefined) {
        g.ranch.staminaMul = this.mulSaved;
        this.mulSaved = undefined;
      }
      if (this.mulSavedTrack !== undefined) {
        if (g.trail && g.trail.id === 'racetrack') g.trail.staminaMul = this.mulSavedTrack;
        this.mulSavedTrack = undefined;
      }
    }
  }
  HR.Competition = Competition;

  function numberSprite(text, flag) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const tex = new T.CanvasTexture(c);
    tex.colorSpace = T.SRGBColorSpace;
    const sp = new T.Sprite(new T.SpriteMaterial({ map: tex, depthWrite: false, transparent: true, fog: false }));
    sp.renderOrder = 15;
    sp.userData.canvas = c;
    drawNumber(sp, text, flag ? 'flag' : 'todo');
    sp.scale.setScalar(flag ? 1.6 : 0.85);
    return sp;
  }

  function drawNumber(sp, text, st) {
    const c = sp.userData.canvas, g = c.getContext('2d');
    g.clearRect(0, 0, 128, 128);
    if (st === 'flag') {
      g.font = '96px system-ui, "Noto Color Emoji", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, 64, 70);
    } else {
      g.fillStyle = st === 'next' ? '#2fae4e' : st === 'done' ? 'rgba(60,60,60,0.55)' : 'rgba(255,255,255,0.92)';
      g.beginPath();
      g.arc(64, 64, 54, 0, Math.PI * 2);
      g.fill();
      g.lineWidth = 6;
      g.strokeStyle = st === 'todo' ? '#1d1d22' : '#ffffff';
      g.stroke();
      g.fillStyle = st === 'todo' ? '#1d1d22' : '#ffffff';
      g.font = 'bold 66px system-ui, Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, 64, 68);
    }
    sp.material.map.needsUpdate = true;
  }

  // ================================================================= game side
  const netLeft = HR.Game.prototype.onNetLeft, playerLeft = HR.Game.prototype.onPlayerLeft;
  Object.assign(HR.Game.prototype, {
    /** Start (or queue until the map is loaded) a competition. fromNet = started by the room's host. */
    startCompetition(cfg, fromNet) {
      const S = HR.STR[HR.lang];
      const online = this.net.inRoom;
      if (online && !this.net.isHost && !fromNet) {
        this.hud.toast(S.compHostOnly);
        return;
      }
      if (this.comp) this.endCompetition(false, true);
      cfg = Object.assign({}, cfg, { online });
      if (online) cfg.ai = 0;
      const comp = new Competition(this, cfg);
      this.comp = comp;
      this.compCfg = cfg;
      this.hud.closeComp();
      this.hud.closeCompResults();
      if (online && this.net.isHost && !fromNet) this.net.sendEvent({ t: 'cstart', cid: comp.cid, kind: cfg.kind, level: cfg.level, track: cfg.track, laps: cfg.laps });
      if (this.mapId !== comp.map) {
        if (fromNet) this.loadMap(comp.map, true);
        else this.loadMap(comp.map, false);
      }
      this.hud.refreshMenu();
    },

    /** Leave the competition. aborted: the map changed or someone quit; silent: no toast. */
    endCompetition(aborted, silent) {
      const c = this.comp;
      if (!c) return;
      if (c.me && c.me.status === 'riding' && c.phase !== 'loading') {
        c.me.status = 'dnf';
        c.sendResult();
      }
      c.dispose();
      this.comp = null;
      this.updateAway();
      if (c.kind === 'jump' && c.phase !== 'loading') {
        // the arena gets its normal course back (own saved course, or the room's)
        if (!this.net.inRoom || this.net.isHost) {
          this.ranchCourse.persist = true;
          this.ranchCourse.load();
          if (this.net.inRoom) this.net.updateCourse();
          this.ranchCourse.setVisible(this.mapId === 'ranch');
          this.refreshHitTargets();
        }
      }
      if (c.kind === 'flat' && this.trail && this.trail.gate) this.trail.gate.hide();
      if (c.racing && this.trail && this.mapId === c.map) this.resetRun();
      if (aborted && !silent) this.hud.toast(HR.STR[HR.lang].compAborted, 2.4);
      this.hud.compEnded();
      this.hud.refreshMenu();
    },

    /** Other players for the minimap, plus the computer riders of a race. */
    remoteList() {
      if (!this.comp || !this.comp.ai.length) return this.remotes.values();
      return [...this.remotes.values(), ...this.comp.ai.map((a) => a.vis)];
    },

    onNetLeft() {
      if (this.comp && this.comp.cfg.online) this.endCompetition(true);
      netLeft.call(this);
    },

    onPlayerLeft(p) {
      playerLeft.call(this, p);
      if (this.comp) this.comp.onPlayerLeft(p.id);
    },

    quitCompetition() {
      if (!this.comp) return;
      if (this.net.inRoom && this.net.isHost) this.net.sendEvent({ t: 'cabort', cid: this.comp.cid });
      this.endCompetition(false, true);
    },

    onCompEvent(p, e) {
      const S = HR.STR[HR.lang];
      if (e.t === 'cstart') {
        if (!['jump', 'race', 'flat'].includes(e.kind)) return;
        if (e.kind === 'race' && !HR.trailById(e.track)) return;
        this.hud.toast(p.name + ' ' + S.compStartedBy, 2.6, 'good');
        this.startCompetition({ kind: e.kind, level: LEVELS[e.level] ? e.level : 'medium', track: e.track, laps: e.laps === 2 ? 2 : 1, cid: String(e.cid || '') }, true);
      } else if (e.t === 'cres') {
        if (this.comp && this.comp.cid === e.cid) this.comp.onRemoteResult(p, e);
      } else if (e.t === 'cabort') {
        if (this.comp && this.comp.cid === e.cid) this.endCompetition(true);
      }
    },
  });

  // ================================================================= HUD side
  const H = HR.Hud.prototype;
  const closeTop = H.closeTopPanel, refreshMenu0 = H.refreshMenu, closeForMap = H.closeForMapChange, trailLang = H.applyTrailLanguage, onMapChanged0 = H.onMapChanged;
  Object.assign(H, {
    closeTopPanel() {
      if (closeTop.call(this)) return true;
      if (this.compResOpen) {
        this.closeCompResults();
        this.g.endCompetition(false, true);
        return true;
      }
      if (this.modals.has('comp')) {
        this.closeComp();
        return true;
      }
      return false;
    },

    refreshMenu() {
      refreshMenu0.call(this);
      const E = this.el, g = this.g;
      if (!E.mComp) return;
      E.mCompQuit.classList.toggle('hidden', !g.comp);
      // no course editing or sending the horses home in the middle of a competition
      if (g.comp) for (const el of [E.mReturn, E.mClear, E.mDefault]) el.classList.add('hidden');
    },

    closeForMapChange() {
      closeForMap.call(this);
      this.closeComp();
    },

    applyTrailLanguage() {
      trailLang.call(this);
      if (this.modals && this.modals.has('comp')) this.renderComp();
      if (this.compResOpen) this.renderCompResults(this.g.comp);
      if (this.g.comp) this.renderCompBox(this.g.comp);
    },

    onMapChanged() {
      onMapChanged0.call(this);
      if (this.g.comp && this.g.comp.phase !== 'loading') this.el.runBox.classList.add('hidden');
    },
  });
  Object.assign(HR.Hud.prototype, {
    initCompUi() {
      const E = this.el;
      for (const id of ['cpKFlat', 'cpFlatOpts', 'cpLaps', 'compPanel', 'cpClose', 'cpDesc', 'cpKJump', 'cpKRace', 'cpJumpOpts', 'cpLevels', 'cpRaceOpts', 'cpTracks', 'cpAiOpts', 'cpCount', 'cpSkill', 'cpNote', 'cpStart', 'compResults', 'crTitle', 'crBody', 'crAgain', 'crSkip', 'crClose', 'compCount', 'compBox', 'mComp', 'mCompQuit']) E[id] = $(id);
      const g = this.g;
      const tap = (el, fn) =>
        el.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          g.audio.unlock();
          g.audio.click();
          fn();
        });
      this.compSel = Object.assign({ kind: 'jump', level: 'medium', track: 'meadow', laps: 1, ai: 3, skill: 'medium' }, HR.storage.get('compSel', {}));
      if (!HR.trailById(this.compSel.track) || HR.trailById(this.compSel.track).special) this.compSel.track = 'meadow';
      tap(E.mComp, () => {
        this.toggleMenu(false);
        this.openComp();
      });
      tap(E.mCompQuit, () => {
        this.toggleMenu(false);
        g.quitCompetition();
      });
      tap(E.cpClose, () => this.closeComp());
      tap(E.cpKJump, () => this.pickComp({ kind: 'jump' }));
      tap(E.cpKRace, () => this.pickComp({ kind: 'race' }));
      tap(E.cpKFlat, () => this.pickComp({ kind: 'flat' }));
      tap(E.cpStart, () => {
        HR.storage.set('compSel', this.compSel);
        g.startCompetition(Object.assign({}, this.compSel), false);
      });
      tap(E.crClose, () => {
        this.closeCompResults();
        g.endCompetition(false, true);
      });
      tap(E.crAgain, () => {
        this.closeCompResults();
        g.startCompetition(Object.assign({}, g.compCfg || this.compSel), false);
      });
      tap(E.crSkip, () => {
        if (g.comp) g.comp.fastForward();
        this.renderCompResults(g.comp);
      });
      ['compPanel', 'compResults'].forEach((id) => E[id].addEventListener('pointerdown', (e) => e.stopPropagation()));
      this.compResOpen = false;
    },

    pickComp(ch) {
      Object.assign(this.compSel, ch);
      this.renderComp();
    },

    openComp() {
      if (this.g.mode === 'title') return;
      this.el.compPanel.classList.remove('hidden');
      this.setModal('comp', true);
      this.renderComp();
    },

    closeComp() {
      if (!this.el.compPanel || this.el.compPanel.classList.contains('hidden')) return;
      this.el.compPanel.classList.add('hidden');
      this.setModal('comp', false);
    },

    renderComp() {
      const E = this.el, S = HR.STR[HR.lang], sel = this.compSel, g = this.g;
      E.cpKJump.classList.toggle('sel', sel.kind === 'jump');
      E.cpKRace.classList.toggle('sel', sel.kind === 'race');
      E.cpKFlat.classList.toggle('sel', sel.kind === 'flat');
      E.cpDesc.textContent = sel.kind === 'jump' ? S.compJumpSub : sel.kind === 'flat' ? S.compFlatSub : S.compRaceSub;
      E.cpJumpOpts.classList.toggle('hidden', sel.kind !== 'jump');
      E.cpRaceOpts.classList.toggle('hidden', sel.kind !== 'race');
      E.cpFlatOpts.classList.toggle('hidden', sel.kind !== 'flat');
      const chips = (el, items, key) => {
        el.innerHTML = '';
        for (const [val, label] of items) {
          const b = document.createElement('button');
          b.className = 'chipbtn' + (sel[key] === val ? ' sel' : '');
          b.textContent = label;
          b.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            g.audio.click();
            this.pickComp({ [key]: val });
          });
          el.appendChild(b);
        }
      };
      chips(E.cpLevels, HR.COMP_LEVELS.map((l) => [l, S.compLevels[l]]), 'level');
      chips(E.cpTracks, HR.TRAILS.filter((t) => !t.special).map((t) => [t.id, t.emoji + ' ' + t.name[HR.lang]]), 'track');
      chips(E.cpLaps, [1, 2].map((n) => [n, S.compLapsN[n]]), 'laps');
      const online = g.net.inRoom;
      E.cpAiOpts.classList.toggle('hidden', online);
      chips(E.cpCount, [1, 2, 3].map((n) => [n, String(n)]), 'ai');
      chips(E.cpSkill, HR.COMP_SKILLS.map((k) => [k, S.compSkills[k]]), 'skill');
      const host = !online || g.net.isHost;
      E.cpNote.textContent = online ? (host ? S.compOnlineHost.replace('{n}', g.net.players.size + 1) : S.compHostOnly) : '';
      E.cpNote.classList.toggle('hidden', !online);
      E.cpStart.disabled = !host;
    },

    /** The competition began on this map: close panels, show the countdown and the status pill. */
    compStarted(c) {
      this.closeComp();
      this.closeCompResults();
      this.el.runBox.classList.add('hidden');
      this.el.compBox.classList.remove('hidden');
      this.renderCompBox(c);
      this.refreshMenu();
    },

    compEnded() {
      this.el.compBox.classList.add('hidden');
      this.el.compCount.classList.add('hidden');
      this.closeCompResults();
      this.onMapChanged();
    },

    compCountdown(text, go) {
      const el = this.el.compCount;
      el.textContent = text;
      el.classList.remove('hidden', 'go', 'pop');
      void el.offsetWidth;
      el.classList.add('pop');
      if (go) el.classList.add('go');
      clearTimeout(this.compCountTimer);
      this.compCountTimer = setTimeout(() => el.classList.add('hidden'), go ? 900 : 950);
    },

    renderCompBox(c) {
      const S = HR.STR[HR.lang], E = this.el;
      const t = c.phase === 'run' || c.phase === 'done' ? (c.me.status === 'riding' ? c.t * 1000 : c.me.ms) : 0;
      let html = '<b>🏆</b><span>⏱ ' + fmt(t) + '</span>';
      if (c.kind === 'jump') {
        html += '<span>🚧 ' + Math.min(c.me.next + 1, FENCES.length) + '/' + FENCES.length + '</span><span class="' + (c.me.faults ? 'bad' : '') + '">⚠ ' + c.me.faults + '</span>';
      } else {
        const r = c.ranking();
        const place = r.indexOf(c.me) + 1;
        html += '<span>' + S.compPlace.replace('{p}', place).replace('{n}', r.length) + '</span>';
        if (c.kind === 'flat' && c.laps > 1) html += '<span>' + S.compLap.replace('{l}', c.me.lap || 1).replace('{n}', c.laps) + '</span>';
      }
      E.compBox.innerHTML = html;
    },

    showCompResults(c) {
      this.compResOpen = true;
      this.el.compResults.classList.remove('hidden');
      this.setModal('compres', true);
      this.renderCompResults(c);
    },

    closeCompResults() {
      if (!this.compResOpen) return;
      this.compResOpen = false;
      this.el.compResults.classList.add('hidden');
      this.setModal('compres', false);
    },

    renderCompResults(c) {
      if (!c) return;
      const S = HR.STR[HR.lang], E = this.el, g = this.g;
      const title = c.kind === 'jump' ? S.compJump + ' · ' + S.compLevels[c.cfg.level] : c.kind === 'flat' ? S.compFlat + ' · ' + S.compLapsN[c.laps] : S.compRace + ' · ' + (HR.trailById(c.map) ? HR.trailById(c.map).name[HR.lang] : '');
      E.crTitle.textContent = '🏆 ' + title;
      const r = c.ranking();
      const me = c.me;
      let head = '';
      if (me.status === 'out') head = '<div class="fi-best bad">' + S.compEliminated + '</div>';
      else if (me.status === 'done') {
        const place = r.indexOf(me) + 1;
        const final = c.allDone;
        head = '<div class="fi-time"><small>' + (c.kind === 'jump' ? S.compYourRound : S.yourTime) + '</small><b>' + (c.kind === 'jump' ? me.faults + ' ' + S.compFaults + ' · ' : '') + fmt(me.ms) + '</b></div>';
        if (c.kind === 'jump' && me.faults === 0) head += '<div class="fi-best good">✨ ' + S.compClear + '</div>';
        if (c.kind === 'jump' && me.timeFaults) head += '<div class="fi-best">' + S.compTimeAllowed + ' ' + c.course.tAllowed + 's · +' + me.timeFaults + ' ' + S.compTimeFaults + '</div>';
        head += '<div class="fi-best ' + (place === 1 && final ? 'good' : '') + '">' + (place === 1 ? (final ? S.compYouWon : S.compLeading) : S.compYourPlace.replace('{p}', place)) + '</div>';
      }
      const medal = ['🥇', '🥈', '🥉'];
      let rows = '';
      r.forEach((e, i) => {
        const horse = e.ai ? e.def : HR.HORSES.find((d) => d.id === e.horse);
        let res;
        if (e.status === 'riding') res = '<em>' + S.compRiding + '</em>';
        else if (e.status === 'out') res = '<em>' + S.compOut + '</em>';
        else if (e.status === 'dnf') res = '<em>' + S.compDNF + '</em>';
        else res = (c.kind === 'jump' ? e.faults + ' · ' : '') + fmt(e.ms);
        rows += '<li' + (e.me ? ' class="me"' : '') + '><span class="md">' + (e.status === 'done' && i < 3 ? medal[i] : i + 1) + '</span><i style="background:' + e.color + '"></i><span>' + HR.esc(e.name) + (e.ai ? ' 🤖' : '') + (horse ? ' <small>· ' + HR.esc(horse.name[HR.lang]) + '</small>' : '') + '</span><b>' + res + '</b></li>';
      });
      const legend = c.kind === 'jump' ? '<div class="tp-label">' + S.compLegendJump + '</div>' : '';
      E.crBody.innerHTML = head + '<div class="fi-lb">' + legend + '<ol>' + rows + '</ol></div>' + (c.allDone ? '' : '<div class="note">' + S.compWaiting + '</div>');
      const aiRiding = c.ai.some((a) => a.status === 'riding');
      E.crSkip.classList.toggle('hidden', !aiRiding);
      E.crAgain.classList.toggle('hidden', g.net.inRoom && !g.net.isHost);
    },
  });
})(window.HR);
