'use strict';
/* Horse Ranch 3D — show-jumping obstacles, course builder storage, jump probability model, jump statistics */
(function (HR) {
  const T = THREE;
  const V = HR.V;

  const PW = 1.65; // pole half-length
  const STD_X = 1.76; // jump standards
  const WING_X0 = 1.86, WING_X1 = 2.42; // decorative wings
  const HALF_LEN = 2.45; // collider half-length along the poles
  const RAIL_R = 0.055;
  const MAX_OBSTACLES = 12;
  const LOG_LEN = 3.0; // half-length of a fallen trunk on the trails
  HR.OBS = { PW, HALF_LEN, MAX: MAX_OBSTACLES, LOG_LEN };

  const spread = (h) => 0.5 + 0.45 * h;
  const depthOf = (type, h) => (type === 'oxer' ? spread(h) + 0.2 : type === 'wall' ? 0.5 : type === 'log' ? h : 0.24);
  HR.obstacleSpread = spread;

  // ------------------------------------------------------------ shared materials & geometry
  let mats = null;
  function materials() {
    if (mats) return mats;
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#cfc7bb';
    g.fillRect(0, 0, 128, 128);
    for (let row = 0; row < 8; row++) {
      for (let col = -1; col < 5; col++) {
        const x = col * 32 + (row % 2) * 16, y = row * 16;
        const n = HR.hash2(col + 7, row, 5);
        const r = 150 + n * 40, gg = 62 + n * 22, b = 48 + n * 14;
        g.fillStyle = 'rgb(' + (r | 0) + ',' + (gg | 0) + ',' + (b | 0) + ')';
        g.fillRect(x + 1.5, y + 1.5, 29, 13);
      }
    }
    const brick = new T.CanvasTexture(c);
    brick.colorSpace = T.SRGBColorSpace;
    brick.wrapS = brick.wrapT = T.RepeatWrapping;
    mats = {
      vc: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0 }),
      wall: new T.MeshStandardMaterial({ map: brick, roughness: 0.9, normalMap: HR.Gfx.normalFrom(brick.image, 3) }),
      ghostOk: new T.MeshBasicMaterial({ color: 0x5dff7a, transparent: true, opacity: 0.38, depthWrite: false }),
      ghostBad: new T.MeshBasicMaterial({ color: 0xff4a3a, transparent: true, opacity: 0.38, depthWrite: false }),
      hit: new T.MeshBasicMaterial({ visible: false }),
    };
    return mats;
  }

  const railCache = new Map();
  function railGeo(len, ca, cb) {
    const key = len.toFixed(3) + ca + cb;
    if (railCache.has(key)) return railCache.get(key);
    const parts = [];
    const n = 6;
    for (let i = 0; i < n; i++) {
      const g = new T.CylinderGeometry(RAIL_R, RAIL_R, len / n, 10, 1, false);
      g.rotateZ(Math.PI / 2);
      g.translate(-len / 2 + (i + 0.5) * (len / n), 0, 0);
      parts.push({ geo: g, color: HR.col(i % 2 ? cb : ca), uv: 'raw' });
    }
    const geo = HR.mergeParts(parts);
    railCache.set(key, geo);
    return geo;
  }

  function blockGeo(w, h, d, color) {
    return HR.mergeParts([{ geo: new T.BoxGeometry(w, h, d), color: HR.col(color), uv: 'raw' }]);
  }

  /** Builds the meshes for one obstacle spec in its local frame (X = along poles, Z = jumping direction). */
  function buildMeshes(spec) {
    const M = materials();
    const type = spec.type;
    const H = spec.h;
    const col = HR.POLE_COLORS.find((c) => c.id === spec.color) || HR.POLE_COLORS[0];
    const white = '#f3f2ee', dark = '#3a3d42';
    const group = new T.Group();
    const parts = [];
    const rails = [];
    const box = (w, h, d, x, y, z, color, q) => parts.push({ geo: new T.BoxGeometry(w, h, d), matrix: HR.trs(V(x, y, z), q || null), color: HR.col(color), uv: 'raw' });

    const addRail = (y, z, len, angle, knockable, row) => {
      const mesh = new T.Mesh(railGeo(len, col.a, col.b), M.vc);
      mesh.position.set(0, y, z);
      mesh.rotation.z = angle || 0;
      group.add(mesh);
      rails.push({ mesh, rest: { y, z, rz: angle || 0, rx: 0, ry: 0 }, knockable: !!knockable, row: row || 0, kind: 'rail' });
      return mesh;
    };
    const standard = (x, z, postH, cupYs) => {
      box(0.11, postH, 0.11, x, postH / 2, z, white);
      box(0.1, 0.06, 0.62, x, 0.03, z, white);
      box(0.34, 0.06, 0.1, x, 0.03, z, white);
      for (const y of cupYs) box(0.08, 0.05, 0.13, x - Math.sign(x) * 0.075, y - 0.075, z, dark);
    };
    const wings = (wingH) => {
      for (const sx of [1, -1]) {
        box(WING_X1 - WING_X0, wingH, 0.05, sx * ((WING_X0 + WING_X1) / 2), wingH / 2 + 0.12, 0, col.a);
        box(WING_X1 - WING_X0 + 0.04, 0.06, 0.08, sx * ((WING_X0 + WING_X1) / 2), wingH + 0.15, 0, white);
        box(0.1, wingH + 0.32, 0.1, sx * WING_X1, (wingH + 0.32) / 2, 0, white);
        box(0.08, 0.06, 0.5, sx * WING_X1, 0.03, 0, white);
      }
    };

    let topY = H;
    if (type === 'log') {
      // fallen tree trunk resting across the trail, with cut ends and a few stubby branches
      const r = H / 2;
      const len = LOG_LEN * 2;
      const rnd = HR.rng(Math.round((spec.x * 31 + spec.z * 17) * 10));
      const bark = HR.col('#6b4a2e'), cut = HR.col('#caa26a');
      const trunk = new T.CylinderGeometry(r * 0.9, r, len, 12, 1);
      trunk.rotateZ(Math.PI / 2);
      parts.push({ geo: trunk, matrix: HR.trs(V(0, r, 0)), color: bark, uv: 'raw' });
      for (const sx of [1, -1]) {
        const cap = new T.CircleGeometry(r * (sx > 0 ? 0.9 : 1) * 0.94, 12);
        cap.rotateY((sx * Math.PI) / 2);
        parts.push({ geo: cap, matrix: HR.trs(V((sx * len) / 2 + sx * 0.004, r, 0)), color: cut, uv: 'raw' });
      }
      for (let k = 0; k < 3; k++) {
        const bx = (rnd() - 0.5) * len * 0.8, a = (rnd() - 0.5) * 1.6;
        const g = new T.CylinderGeometry(0.035, 0.06, 0.5 + rnd() * 0.4, 5);
        g.translate(0, 0.3, 0);
        parts.push({ geo: g, matrix: HR.trs(V(bx, r * 1.6, 0), HR.eulerQ(a, 0, (rnd() - 0.5) * 0.8)), color: bark, uv: 'raw' });
      }
      for (const sx of [0.62, -0.7]) box(0.5, 0.18, 0.5, sx * len * 0.5, 0.09, 0, '#5c4a3a', HR.eulerQ(0, rnd(), 0));
    } else if (type === 'vertical') {
      const ys = [];
      for (let y = H; y > 0.24; y -= 0.34) ys.push(y);
      ys.forEach((y, i) => addRail(y, 0, PW * 2, 0, i === 0));
      addRail(0.07, 0, PW * 2, 0, false);
      for (const sx of [1, -1]) standard(sx * STD_X, 0, Math.max(1.45, H + 0.32), ys);
    } else if (type === 'cross') {
      const hEnd = 2 * H - 0.12;
      topY = hEnd;
      const len = Math.hypot(PW * 2, hEnd - 0.12);
      const ang = Math.atan2(hEnd - 0.12, PW * 2);
      const midY = (hEnd + 0.12) / 2;
      addRail(midY, -0.045, len, ang, true);
      addRail(midY, 0.045, len, -ang, true);
      addRail(0.07, 0, PW * 2, 0, false);
      for (const sx of [1, -1]) standard(sx * STD_X, 0, Math.max(1.45, hEnd + 0.3), [hEnd, 0.12]);
    } else if (type === 'oxer') {
      const s = spread(H);
      for (const [row, z] of [[-1, -s / 2], [1, s / 2]]) {
        const ys = [];
        for (let y = H; y > 0.24; y -= 0.38) ys.push(y);
        ys.forEach((y, i) => addRail(y, z, PW * 2, 0, i === 0, row));
        for (const sx of [1, -1]) standard(sx * STD_X, z, Math.max(1.45, H + 0.32), ys);
      }
      addRail(0.07, -s / 2 - 0.1, PW * 2, 0, false);
      addRail(0.07, s / 2 + 0.1, PW * 2, 0, false);
    } else {
      // wall: brick body, coping blocks on top (they fall when hit), white pillars
      const bodyH = Math.max(0.12, H - 0.17);
      const wallGeo = HR.boxGeo(PW * 2 + 0.1, bodyH, 0.42, 0.5);
      const wall = new T.Mesh(wallGeo, M.wall);
      wall.position.set(0, bodyH / 2, 0);
      group.add(wall);
      const xs = [-1.23, -0.41, 0.41, 1.23];
      xs.forEach((x, i) => {
        const mesh = new T.Mesh(blockGeo(0.8, 0.17, 0.48, i % 2 ? col.b : col.a), M.vc);
        mesh.position.set(x, H - 0.085, 0);
        group.add(mesh);
        rails.push({ mesh, rest: { x, y: H - 0.085, z: 0, rz: 0, rx: 0, ry: 0 }, knockable: true, row: 0, kind: 'block' });
      });
      for (const sx of [1, -1]) {
        box(0.3, H + 0.12, 0.56, sx * 1.8, (H + 0.12) / 2, 0, white);
        box(0.36, 0.06, 0.62, sx * 1.8, H + 0.15, 0, col.a);
      }
    }
    if (type !== 'log') wings(Math.min(1.25, Math.max(0.6, topY * 0.8)));

    const statics = new T.Mesh(HR.mergeParts(parts), M.vc);
    group.add(statics);

    const depth = depthOf(type, H);
    const hitH = Math.max(1.3, topY + 0.35);
    const hit = new T.Mesh(new T.BoxGeometry((type === 'log' ? LOG_LEN : HALF_LEN) * 2, hitH, Math.max(0.9, depth + 0.3)), M.hit);
    hit.position.y = hitH / 2;
    group.add(hit);
    return { group, rails, hit, statics, depth, topY };
  }

  // ------------------------------------------------------------ obstacle
  HR.Obstacle = class {
    constructor(spec, scene, ghost) {
      this.scene = scene;
      this.spec = HR.Obstacle.sanitize(spec);
      this.ghost = !!ghost;
      this.knocked = false;
      this.knockT = 0;
      this.falls = [];
      this.ignoreHorse = null;
      this.armed = true;
      this.build();
    }

    static sanitize(spec) {
      const td = HR.obstacleType(spec.type);
      const h = HR.clamp(Math.round((Number(spec.h) || 0.8) * 10) / 10, td.minH, td.maxH);
      const color = HR.POLE_COLORS.some((c) => c.id === spec.color) ? spec.color : 'red';
      return { type: td.id, h, color, x: Number(spec.x) || 0, y: Number(spec.y) || 0, z: Number(spec.z) || 0, rot: HR.wrapPi(Number(spec.rot) || 0) };
    }

    get type() { return this.spec.type; }
    get height() { return this.spec.h; }
    get x() { return this.spec.x; }
    get z() { return this.spec.z; }
    get rot() { return this.spec.rot; }

    build() {
      if (this.group) this.disposeGroup();
      const b = buildMeshes(this.spec);
      this.group = b.group;
      this.rails = b.rails;
      this.hit = b.hit;
      this.hit.userData.obstacle = this;
      this.depth = b.depth;
      this.topY = b.topY;
      this.hd0 = b.depth / 2;
      this.hd = b.depth / 2 + 0.12;
      this.natural = this.spec.type === 'log';
      this.hw = this.natural ? LOG_LEN : HALF_LEN; // collider half-length
      this.pw = this.natural ? LOG_LEN - 0.25 : PW; // jumpable half-width
      this.knocked = false;
      this.falls = [];
      this.group.position.set(this.spec.x, this.spec.y, this.spec.z);
      this.group.rotation.y = this.spec.rot;
      const s = Math.sin(this.spec.rot), c = Math.cos(this.spec.rot);
      this.ax = { x: c, z: -s }; // along the poles
      this.nz = { x: s, z: c }; // jumping direction
      if (this.ghost) this.setGhost(true);
      else
        this.group.traverse((o) => {
          if (o.isMesh && o !== this.hit) o.castShadow = o.receiveShadow = true;
        });
      this.scene.add(this.group);
    }

    update(spec) {
      this.spec = HR.Obstacle.sanitize(Object.assign({}, this.spec, spec));
      this.build();
    }

    setGhost(valid) {
      const M = materials();
      const m = valid ? M.ghostOk : M.ghostBad;
      this.group.traverse((o) => {
        if (o.isMesh && o !== this.hit) o.material = m;
      });
    }

    disposeGroup() {
      this.scene.remove(this.group);
      const shared = new Set(railCache.values());
      this.group.traverse((o) => {
        if (o.isMesh && o.geometry && !shared.has(o.geometry)) o.geometry.dispose();
      });
      this.group = null;
    }

    dispose() {
      if (this.group) this.disposeGroup();
    }

    /** World (x,z) -> local {lx (along poles), lz (jump direction)}. */
    toLocal(x, z, out) {
      const dx = x - this.spec.x, dz = z - this.spec.z;
      out.lx = dx * this.ax.x + dz * this.ax.z;
      out.lz = dx * this.nz.x + dz * this.nz.z;
      return out;
    }

    dirToLocal(fx, fz, out) {
      out.dx = fx * this.ax.x + fz * this.ax.z;
      out.dz = fx * this.nz.x + fz * this.nz.z;
      return out;
    }

    /** Pushes a circle {x,z,r} out of the obstacle footprint. Returns true if it moved. */
    pushCircle(c) {
      const L = this.toLocal(c.x, c.z, _loc);
      const hw = this.hw, hd = this.hd;
      const nx = HR.clamp(L.lx, -hw, hw), nz = HR.clamp(L.lz, -hd, hd);
      let dx = L.lx - nx, dz = L.lz - nz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= c.r * c.r) return false;
      let px, pz;
      if (d2 > 1e-10) {
        const d = Math.sqrt(d2);
        const k = (c.r - d) / d;
        px = dx * k;
        pz = dz * k;
      } else {
        const ex = hw - Math.abs(L.lx), ez = hd - Math.abs(L.lz);
        if (ex < ez) {
          px = (Math.sign(L.lx) || 1) * (ex + c.r);
          pz = 0;
        } else {
          px = 0;
          pz = (Math.sign(L.lz) || 1) * (ez + c.r);
        }
      }
      c.x += px * this.ax.x + pz * this.nz.x;
      c.z += px * this.ax.z + pz * this.nz.z;
      return true;
    }

    /** Knock down rails / blocks. dirSign = side the horse lands on (+1 = +Z). severity 1..2 */
    knock(dirSign, severity) {
      const cands = this.rails.filter((r) => r.knockable && !r.fallen);
      if (!cands.length) return;
      let pick;
      if (this.spec.type === 'oxer') pick = cands.filter((r) => r.row === dirSign);
      else pick = cands.slice();
      if (!pick.length) pick = cands;
      const n = Math.min(pick.length, this.spec.type === 'wall' ? Math.max(1, Math.round(severity || 1)) : 1);
      for (let i = 0; i < n; i++) {
        const idx = Math.floor(Math.random() * pick.length);
        const r = pick.splice(idx, 1)[0];
        r.fallen = true;
        const twist = (Math.random() - 0.5) * 0.5;
        this.falls.push({ r, t: 0, dir: dirSign, twist, delay: i * 0.08 });
      }
      this.knocked = true;
      this.knockT = 0;
    }

    resetRails() {
      for (const r of this.rails) {
        r.fallen = false;
        const m = r.mesh;
        if (r.rest.x !== undefined) m.position.x = r.rest.x;
        else m.position.x = 0;
        m.position.y = r.rest.y;
        m.position.z = r.rest.z;
        m.rotation.set(r.rest.rx, r.rest.ry, r.rest.rz);
      }
      this.falls = [];
      this.knocked = false;
    }

    tick(dt) {
      if (this.knocked) this.knockT += dt;
      for (const f of this.falls) {
        if (f.t >= 1) continue;
        if (f.delay > 0) {
          f.delay -= dt;
          continue;
        }
        f.t = Math.min(1, f.t + dt / 0.55);
        const u = f.t * f.t;
        const r = f.r, m = r.mesh;
        const groundY = r.kind === 'block' ? 0.085 : 0.06;
        m.position.y = HR.lerp(r.rest.y, groundY, u);
        m.position.z = r.rest.z + f.dir * (r.kind === 'block' ? 0.55 : 0.45) * f.t;
        m.rotation.z = HR.lerp(r.rest.rz, 0, u);
        m.rotation.y = f.twist * f.t;
        if (r.kind === 'block') m.rotation.x = f.dir * 0.6 * f.t;
      }
    }
  };
  const _loc = { lx: 0, lz: 0 };

  // ------------------------------------------------------------ course (all placed obstacles)
  HR.Course = class {
    /** opts.specs = fixed obstacle list (trails, synced rooms); opts.persist = false keeps it out of storage. */
    constructor(scene, world, opts) {
      this.scene = scene;
      this.world = world;
      this.list = [];
      this.persist = !(opts && opts.persist === false);
      this.onChange = null;
      if (opts && opts.specs) this.setSpecs(opts.specs, false);
      else this.load();
    }

    load() {
      const saved = HR.storage.get('course', null);
      this.setSpecs(Array.isArray(saved) ? saved : HR.DEFAULT_COURSE, false);
    }

    /** Replace every obstacle with the given specs. */
    setSpecs(specs, save) {
      for (const o of this.list) o.dispose();
      this.list = [];
      for (const s of (Array.isArray(specs) ? specs : []).slice(0, MAX_OBSTACLES)) {
        if (s && HR.OBSTACLE_TYPES.some((t) => t.id === s.type)) this.list.push(new HR.Obstacle(s, this.scene));
      }
      if (save) this.save();
    }

    specs() {
      return this.list.map((o) => Object.assign({}, o.spec));
    }

    setVisible(v) {
      for (const o of this.list) if (o.group) o.group.visible = v;
    }

    dispose() {
      for (const o of this.list) o.dispose();
      this.list = [];
    }

    save() {
      if (this.persist) HR.storage.set('course', this.list.map((o) => o.spec));
      if (this.onChange) this.onChange();
    }

    add(spec) {
      if (this.list.length >= MAX_OBSTACLES) return null;
      const o = new HR.Obstacle(spec, this.scene);
      this.list.push(o);
      this.save();
      return o;
    }

    remove(o) {
      const i = this.list.indexOf(o);
      if (i < 0) return;
      this.list.splice(i, 1);
      o.dispose();
      this.save();
    }

    clear() {
      for (const o of this.list) o.dispose();
      this.list = [];
      this.save();
    }

    restoreDefault() {
      this.setSpecs(HR.DEFAULT_COURSE, true);
    }

    hitTargets() {
      return this.list.map((o) => o.hit);
    }

    /** Footprint test against stable, fences, other obstacles, horses and the player. */
    canPlace(spec, ignore, horses, player) {
      const s = HR.Obstacle.sanitize(spec);
      const hd = depthOf(s.type, s.h) / 2 + 0.12;
      const rect = obb(s.x, s.z, s.rot, HALF_LEN + 0.15, hd + 0.15);
      const b = this.world.bounds;
      for (const [cx, cz] of rect.corners) {
        if (cx < b.x0 + 2 || cx > b.x1 - 2 || cz < b.z0 + 2 || cz > b.z1 - 2) return false;
      }
      if (satAabb(rect, -7, 7, -11.5, 11.5)) return false;
      for (const c of this.world.colliders) if (satAabb(rect, c.x0, c.x1, c.z0, c.z1)) return false;
      for (const o of this.list) {
        if (o === ignore) continue;
        const r2 = obb(o.spec.x, o.spec.z, o.spec.rot, HALF_LEN + 0.6, o.hd + 0.6);
        if (satObb(rect, r2)) return false;
      }
      const tmp = { x: 0, z: 0, r: 0 };
      const probe = (x, z, r) => {
        tmp.x = x;
        tmp.z = z;
        tmp.r = r;
        return circleInObb(tmp, rect);
      };
      if (horses) {
        for (const h of horses) {
          const sn = Math.sin(h.yaw), cs = Math.cos(h.yaw);
          for (const k of [-0.75, 0.75, 1.5]) if (probe(h.pos.x + sn * k, h.pos.z + cs * k, 0.55)) return false;
        }
      }
      if (player && probe(player.x, player.z, 0.5)) return false;
      return true;
    }

    /** Animations, automatic rail reset and collision re-enable after a jump. */
    tick(dt, horses) {
      for (const o of this.list) {
        o.tick(dt);
        if (o.knocked && o.knockT > 6) {
          let near = false;
          for (const h of horses) if (Math.hypot(h.pos.x - o.spec.x, h.pos.z - o.spec.z) < 7) near = true;
          if (!near) o.resetRails();
        }
        if (o.ignoreHorse) {
          const h = o.ignoreHorse;
          const L = o.toLocal(h.pos.x, h.pos.z, _loc);
          if (!h.jump && (Math.abs(L.lz) > o.hd + 1.6 || Math.abs(L.lx) > o.hw + 1.2)) o.ignoreHorse = null;
        }
        if (!o.armed && o.armHorse) {
          const L = o.toLocal(o.armHorse.pos.x, o.armHorse.pos.z, _loc);
          if (Math.abs(L.lz) > o.hd + 4.5 || Math.abs(L.lx) > o.hw + 3) {
            o.armed = true;
            o.armHorse = null;
          }
        }
      }
    }

    pushCircle(c, skipFor) {
      let moved = false;
      for (const o of this.list) {
        if (skipFor && o.ignoreHorse === skipFor) continue;
        if (o.pushCircle(c)) moved = true;
      }
      return moved;
    }
  };

  // ------------------------------------------------------------ 2D separating-axis helpers
  function obb(x, z, rot, hw, hd) {
    const s = Math.sin(rot), c = Math.cos(rot);
    const ax = [c, -s], nz = [s, c];
    const corners = [];
    for (const [i, j] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) corners.push([x + ax[0] * hw * i + nz[0] * hd * j, z + ax[1] * hw * i + nz[1] * hd * j]);
    return { x, z, ax, nz, hw, hd, corners };
  }
  function projRadius(r, L) {
    return r.hw * Math.abs(r.ax[0] * L[0] + r.ax[1] * L[1]) + r.hd * Math.abs(r.nz[0] * L[0] + r.nz[1] * L[1]);
  }
  function satObb(a, b) {
    const d = [b.x - a.x, b.z - a.z];
    for (const L of [a.ax, a.nz, b.ax, b.nz]) {
      if (Math.abs(d[0] * L[0] + d[1] * L[1]) > projRadius(a, L) + projRadius(b, L)) return false;
    }
    return true;
  }
  function satAabb(a, x0, x1, z0, z1) {
    const b = { x: (x0 + x1) / 2, z: (z0 + z1) / 2, ax: [1, 0], nz: [0, 1], hw: (x1 - x0) / 2, hd: (z1 - z0) / 2 };
    return satObb(a, b);
  }
  function circleInObb(c, r) {
    const dx = c.x - r.x, dz = c.z - r.z;
    const lx = dx * r.ax[0] + dz * r.ax[1], lz = dx * r.nz[0] + dz * r.nz[1];
    const nx = HR.clamp(lx, -r.hw, r.hw), nz = HR.clamp(lz, -r.hd, r.hd);
    return (lx - nx) ** 2 + (lz - nz) ** 2 < c.r * c.r;
  }

  // ------------------------------------------------------------ jump probability model
  /**
   * The chance of a jump is the product of two probabilities:
   *  pGo    – the horse commits to the jump (otherwise it refuses or runs out)
   *  pClear – given it jumps, it clears the fence without knocking a rail down
   * Both are built from the same factors (each 0..1):
   *  speed  – current speed vs. the minimum and ideal approach speed for this height and type
   *  angle  – how square the approach line is (0° = straight at the fence)
   *  height – effective height vs. this horse's jumping ability (scope)
   *  fitness– stamina, exhaustion and thirst; tack – saddle/bridle suited to jumping
   */
  HR.Jump = {
    takeoffDist(ob, speed) {
      const td = HR.obstacleType(ob.type);
      return 1.1 + 0.75 * ob.height * td.typeMul + 0.06 * Math.max(0, speed);
    },

    evaluate(horse, ob, speed, angleDeg) {
      const td = HR.obstacleType(ob.type);
      const H = ob.height;
      const He = H * td.typeMul;
      const sp = ob.type === 'oxer' ? spread(H) : 0;
      const vMin = 1.2 + 4.0 * He + sp * 1.1;
      const vIdeal = 2.8 + 4.6 * He + sp * 0.9;
      const v = Math.max(0, speed);

      // too slow: the horse lacks impulsion -> refusals and rails; too fast: it commits but jumps flat -> rails down
      let speedGo, speedClear;
      if (v >= vIdeal) {
        speedClear = 1 / (1 + Math.pow((v - vIdeal) / 7, 2));
        speedGo = 1 - 0.25 * (1 - speedClear);
      } else {
        speedGo = speedClear = HR.smooth(HR.invLerp(0.5 * vMin, vIdeal, v));
      }
      const speedScore = Math.min(speedGo, speedClear);

      const a = Math.abs(angleDeg);
      const angleScore = a <= 10 ? 1 : a >= 55 ? 0 : 1 - Math.pow((a - 10) / 45, 1.6);

      const r = He / horse.def.scope;
      const heightScore = r <= 0.6 ? 1 : r >= 1.25 ? 0.03 : Math.max(0.03, 1 - Math.pow((r - 0.6) / 0.65, 2));

      const vit = horse.vit;
      const f = vit.stamina / horse.maxStamina;
      let fit = vit.exhausted ? 0.25 : 0.6 + 0.4 * HR.smooth(HR.clamp(f / 0.45, 0, 1));
      if (horse.dehydrated) fit *= 0.75;

      let tack = 1;
      for (const slot of ['saddle', 'bridle']) {
        const t = horse.tack[slot] && HR.tackById(horse.tack[slot]);
        if (t) tack *= t.jump;
      }
      // bareback: the rider can't support the horse as well over a fence
      const bare = !horse.tack.saddle;
      if (bare) tack *= HR.BAREBACK.jump;

      const heightWill = Math.min(1, 0.35 + heightScore);
      const pGo = HR.clamp(0.08 + 0.92 * Math.pow(speedGo, 0.6) * Math.pow(angleScore, 0.8) * heightWill * td.spook * (vit.exhausted ? 0.3 : 1) * (0.85 + 0.15 * fit) * (bare ? HR.BAREBACK.go : 1), 0.02, 0.99);
      const pClear = HR.clamp(Math.sqrt(speedClear) * Math.sqrt(angleScore) * heightScore * fit * tack * td.clear, 0.02, 0.97);

      const speedState = v < vMin * 0.95 ? 'slow' : speedClear < 0.75 ? 'fast' : 'good';
      const angleState = a < 15 ? 'good' : a < 33 ? 'sharp' : 'bad';
      const heightState = r < 0.75 ? 'easy' : r < 1.0 ? 'ok' : r < 1.15 ? 'hard' : 'tooHigh';

      // recommended gait: the gait whose speed is closest to the ideal while reaching the minimum
      let gait = HR.GALLOP, best = Infinity;
      for (let g = HR.TROT; g <= HR.GALLOP; g++) {
        const gs = horse.gaitSpeed(g);
        if (gs < vMin * 0.97) continue;
        const d = Math.abs(gs - vIdeal);
        if (d < best) {
          best = d;
          gait = g;
        }
      }
      return { p: pGo * pClear, pGo, pClear, speedScore, speedGo, speedClear, angleScore, heightScore, fit, tack, vMin, vIdeal, r, speedState, angleState, heightState, gait };
    },

    /** Stamina spent by a jump attempt. */
    cost(ob) {
      return 3 + 6 * ob.height;
    },
  };

  // ------------------------------------------------------------ statistics
  HR.JumpStats = {
    data: null,
    load() {
      const d = HR.storage.get('jumpstats', null);
      this.data = d && typeof d === 'object' ? d : {};
      return this;
    },
    entry(id) {
      if (!this.data[id]) this.data[id] = { att: 0, clear: 0, down: 0, refuse: 0, runout: 0, best: 0 };
      return this.data[id];
    },
    record(horseId, outcome, height) {
      const e = this.entry(horseId);
      e.att += 1;
      if (outcome === 'clear') {
        e.clear += 1;
        if (height > e.best) e.best = height;
      } else if (outcome === 'down') e.down += 1;
      else if (outcome === 'refuse') e.refuse += 1;
      else if (outcome === 'runout') e.runout += 1;
      HR.storage.set('jumpstats', this.data);
      return e;
    },
    reset() {
      this.data = {};
      HR.storage.set('jumpstats', this.data);
    },
  };
})(window.HR);
