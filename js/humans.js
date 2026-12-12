'use strict';
/* Horse Ranch 3D — realistic people: Microsoft Rocketbox avatars (MIT licence) — scanned-quality skinned meshes
   with photo textures. Riders and walkers follow the procedural poses of the figures in people.js (the bones of
   the avatar copy the rotations of the figure's limbs); spectators play motion-captured clips (idle, looking
   around, clapping, cheering, sitting). The avatar data (js/humans/*.js) loads on demand. */
(function (HR) {
  const T = THREE;
  const IDS = ['f01', 'f03', 'f08', 'fs2', 'm02', 'm05', 'm08', 'm12'];
  const SEX = { f01: 'f', f03: 'f', f08: 'f', fs2: 'f', m02: 'm', m05: 'm', m08: 'm', m12: 'm' };
  /** The preset characters' faces. */
  const PRESET = { noa: 'f01', itai: 'm08', maya: 'f08', omer: 'm12', shira: 'f03', ron: 'm02', lia: 'fs2', yuval: 'm05' };
  const THUMB = {"f01":"data:image/jpeg;base64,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","f03":"data:image/jpeg;base64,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","f08":"data:image/jpeg;base64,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","fs2":"data:image/jpeg;base64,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","m02":"data:image/jpeg;base64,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","m05":"data:image/jpeg;base64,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","m08":"data:image/jpeg;base64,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","m12":"data:image/jpeg;base64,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"};
  const H = (HR.Humans = { IDS, SEX, PRESET, THUMB });
  HR.HUMAN_DATA = HR.HUMAN_DATA || {};

  const base = (() => {
    const s = document.currentScript;
    return s && s.src ? s.src.replace(/[^/]*$/, '') : 'js/';
  })();

  // ---------------------------------------------------------------- which avatar for a look
  /** null = the stylised figure ('classic' style, old clients, spectators built by hand). */
  H.idFor = (L) => {
    if (!L || L.av === 1 || L.jacketHex || L.hat === 'none' || L.hat === 'cap') return null;
    const fem = L.body !== 'm';
    for (const ch of HR.CHARACTERS) {
      const c = ch.look;
      if (c.body === L.body && c.skin === L.skin && c.hair === L.hair && c.hairColor === L.hairColor) return PRESET[ch.id] || null;
    }
    const list = IDS.filter((id) => SEX[id] === (fem ? 'f' : 'm'));
    return list[((L.skin | 0) * 7 + (L.hair | 0) * 3 + (L.hairColor | 0)) % list.length];
  };
  /** Realistic people are drawn from 'medium' graphics up (the stylised figures stay on 'low'). */
  H.active = () => !HR.Gfx || !HR.Gfx.level || HR.Gfx.level !== 'low';

  // ---------------------------------------------------------------- loading
  const pending = {};
  const have = (id) => (id === 'anims' ? !!HR.HUMAN_ANIMS : !!HR.HUMAN_DATA[id]);
  H.loaded = (id) => {
    const p = pending[id];
    if (!p) return;
    p.done = true;
    const cbs = p.cbs;
    p.cbs = [];
    cbs.forEach((f) => f());
  };
  H.load = (id, cb) => {
    if (have(id)) {
      if (cb) cb();
      return;
    }
    let p = pending[id];
    if (!p) {
      p = pending[id] = { cbs: [], done: false };
      const s = document.createElement('script');
      s.src = base + 'humans/' + id + '.js';
      s.async = true;
      s.onerror = () => (p.failed = true);
      document.head.appendChild(s);
    }
    if (cb) p.cbs.push(cb);
  };

  const b64 = (s) => {
    const bin = atob(s);
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u.buffer;
  };

  // ---------------------------------------------------------------- templates (shared geometry, textures, rest pose)
  const tpl = {};
  const _v = new T.Vector3(), _v2 = new T.Vector3(), _q = new T.Quaternion(), _q2 = new T.Quaternion(), _s = new T.Vector3();
  const IDENT = new T.Matrix4();
  const DOWN = new T.Vector3(0, -1, 0);
  let half = false;

  function texture(uri, srgb, onDone) {
    const tex = new T.Texture();
    if (srgb) tex.colorSpace = T.SRGBColorSpace;
    tex.anisotropy = 4;
    const img = new Image();
    img.onload = () => {
      let src = img;
      if (half) {
        const c = document.createElement('canvas');
        c.width = Math.max(1, img.width >> 1);
        c.height = Math.max(1, img.height >> 1);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        src = c;
      }
      tex.image = src;
      tex.needsUpdate = true;
      onDone();
    };
    img.onerror = onDone;
    img.src = uri;
    return tex;
  }

  function template(id) {
    let t = tpl[id];
    if (t) return t.ready ? t : null;
    const D = HR.HUMAN_DATA[id];
    if (!D) {
      H.load(id);
      return null;
    }
    t = tpl[id] = { id, ready: false, sex: SEX[id] };
    half = HR.Gfx && HR.Gfx.level === 'medium' && !(HR.game && HR.game.xr && HR.game.xr.on);
    // geometry
    const n = D.v;
    const q = new Int16Array(b64(D.pos));
    const P = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) P[i] = D.mn[i % 3] + ((q[i] + 32768) / 65535) * D.sz[i % 3];
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(P, 3));
    g.setAttribute('normal', new T.BufferAttribute(new Int8Array(b64(D.nrm)), 3, true));
    g.setAttribute('uv', new T.BufferAttribute(new Uint16Array(b64(D.uv)), 2, true));
    const SI = new Uint8Array(b64(D.si)), SW = new Uint8Array(b64(D.sw));
    g.setAttribute('skinIndex', new T.BufferAttribute(SI, 4));
    g.setAttribute('skinWeight', new T.BufferAttribute(SW, 4, true));
    g.setIndex(new T.BufferAttribute(new Uint16Array(b64(D.idx)), 1));
    g.addGroup(0, D.nOpaque, 0);
    if (D.nHair) g.addGroup(D.nOpaque, D.nHair, 1);
    g.computeBoundingSphere();
    t.sphere = g.boundingSphere.clone();
    t.sphere.radius *= 1.3;
    t.geo = g;
    // materials (textures decode in the background; the template is ready when they are)
    let left = D.hair ? 3 : 2;
    const done = () => {
      if (--left === 0) t.ready = true;
    };
    const body = new T.MeshStandardMaterial({ map: texture(D.col, true, done), normalMap: texture(D.nor, false, done), roughness: 0.74, metalness: 0 });
    body.normalScale.set(0.85, 0.85);
    const hair = D.hair
      ? new T.MeshStandardMaterial({ map: texture(D.hair, true, done), alphaTest: 0.42, side: T.DoubleSide, roughness: 0.62, metalness: 0 })
      : body;
    t.mats = [body, hair];
    // rest pose
    const B = (t.bones = D.bones);
    const NB = B.length;
    t.index = {};
    B.forEach((b, i) => (t.index[b.n] = i));
    const Lq = B.map((b) => new T.Quaternion().fromArray(b.q));
    const Lt = B.map((b) => new T.Vector3().fromArray(b.t));
    const Wq = B.map(() => new T.Quaternion()), Wp = B.map(() => new T.Vector3());
    const fk = () => {
      for (let i = 0; i < NB; i++) {
        const p = B[i].p;
        if (p < 0) {
          Wq[i].copy(Lq[i]);
          Wp[i].copy(Lt[i]);
        } else {
          Wq[i].copy(Wq[p]).multiply(Lq[i]);
          Wp[i].copy(Lt[i]).applyQuaternion(Wq[p]).add(Wp[p]);
        }
      }
    };
    fk();
    const restWq = Wq.map((x) => x.clone()), restWp = Wp.map((x) => x.clone());
    t.inv = B.map((b, i) => new T.Matrix4().compose(restWp[i], restWq[i], _s.set(1, 1, 1)).invert());
    t.restQ = Lq.map((x) => x.clone());
    t.restT = Lt.map((x) => x.clone());
    const I = (n) => t.index['Bip01_' + n];
    // the figure's rest pose (arms and legs straight down) for the avatar: swing the limbs down
    const aim = (bi, ci) => {
      fk();
      const d = _v.copy(Wp[ci]).sub(Wp[bi]).normalize();
      const r = _q.setFromUnitVectors(d, DOWN);
      const want = r.multiply(Wq[bi]);
      Lq[bi].copy(Wq[B[bi].p]).invert().multiply(want);
    };
    for (const s of ['L', 'R']) {
      aim(I(s + '_UpperArm'), I(s + '_Forearm'));
      aim(I(s + '_Forearm'), I(s + '_Hand'));
      aim(I(s + '_Thigh'), I(s + '_Calf'));
      aim(I(s + '_Calf'), I(s + '_Foot'));
      fk();
      const f = I(s + '_Foot');
      Lq[f].copy(Wq[B[f].p]).invert().multiply(restWq[f]);
    }
    fk();
    t.O = Wq.map((x) => x.clone());
    // figure segment that drives each bone: [a, b, w] = slerp(seg a, seg b, w)
    const SEGS = { root: 0, torso: 1, head: 2, shL: 3, elL: 4, shR: 5, elR: 6, hipL: 7, knL: 8, hipR: 9, knR: 10 };
    const map = new Array(NB).fill(null);
    const set = (n, a, b, w) => {
      const i = I(n);
      if (i !== undefined) map[i] = [SEGS[a], SEGS[b || a], w || 0];
    };
    set('', 'root');
    set('Pelvis', 'root'); // the pelvis is the root bone (Bip01 itself carries no skin)
    set('Spine', 'root', 'torso', 0.35);
    set('Spine1', 'root', 'torso', 0.7);
    set('Spine2', 'torso');
    set('Neck', 'torso', 'head', 0.4);
    set('Head', 'head');
    for (const s of ['L', 'R']) {
      set(s + '_Clavicle', 'torso');
      set(s + '_UpperArm', 'sh' + s);
      set(s + '_Forearm', 'el' + s);
      set(s + '_Hand', 'el' + s);
      set(s + '_Thigh', 'hip' + s);
      set(s + '_Calf', 'kn' + s);
      set(s + '_Foot', 'kn' + s);
    }
    t.map = map;
    // fingers curl round the reins
    t.curl = new Array(NB).fill(null);
    for (let i = 0; i < NB; i++) {
      const m = /^Bip01_[LR]_Finger(\d)(\d?)$/.exec(B[i].n);
      if (!m) continue;
      const thumb = m[1] === '0';
      const a = thumb ? (m[2] ? 0.35 : 0.15) : m[2] === '' ? 0.75 : m[2] === '1' ? 0.95 : 0.7;
      t.curl[i] = Lq[i].clone().copy(t.restQ[i]).multiply(_q2.setFromAxisAngle(_v2.set(0, 0, 1), -a));
    }
    // proportions
    const len = (a, b) => restWp[I(a)].distanceTo(restWp[I(b)]);
    t.leg = len('L_Thigh', 'L_Calf') + len('L_Calf', 'L_Foot');
    t.hipY = restWp[0].y;
    t.spine = I('Spine');
    // the helmet: round the head and the hair above the ears (head frame = world at rest)
    const hi = I('Head'), hp = restWp[hi];
    const bb = new T.Box3();
    const ii = new Uint16Array(b64(D.idx));
    for (let k = 0; k < D.nOpaque; k++) {
      const vi = ii[k];
      if (SI[vi * 4] !== hi || SW[vi * 4] < 128) continue;
      const y = P[vi * 3 + 1];
      if (y < hp.y + 0.06) continue;
      bb.expandByPoint(_v.set(P[vi * 3], y, P[vi * 3 + 2]));
    }
    const c = bb.getCenter(new T.Vector3()), sz = bb.getSize(new T.Vector3());
    const r = sz.x * 0.5 + 0.016;
    t.helmet = { off: new T.Vector3(c.x - hp.x, bb.max.y + 0.022 - 1.22 * r - hp.y, c.z - hp.z + 0.008), r, Oinv: t.O[hi].clone().invert(), head: hi };
    return null;
  }

  function skeleton(t) {
    const bones = t.bones.map((b, i) => {
      const o = new T.Bone();
      o.name = b.n;
      o.position.copy(t.restT[i]);
      o.quaternion.copy(t.restQ[i]);
      return o;
    });
    t.bones.forEach((b, i) => {
      if (b.p >= 0) bones[b.p].add(bones[i]);
    });
    return bones;
  }

  function instance(t) {
    const bones = skeleton(t);
    const mesh = new T.SkinnedMesh(t.geo, t.mats);
    mesh.add(bones[0]);
    mesh.bind(new T.Skeleton(bones, t.inv), IDENT);
    mesh.boundingSphere = t.sphere.clone();
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = 'human_' + t.id;
    return { mesh, bones };
  }

  // ---------------------------------------------------------------- riding helmet on the head bone
  let helmetGeo = null;
  const helmetMats = {};
  function helmet(t, hex) {
    if (!helmetGeo) {
      const shell = new T.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.56);
      const peak = new T.SphereGeometry(1, 20, 6, -Math.PI * 0.3, Math.PI * 0.6, Math.PI * 0.53, Math.PI * 0.07);
      peak.scale(1.12, 1, 1.32);
      const harness = new T.TorusGeometry(0.98, 0.022, 6, 32);
      harness.rotateX(Math.PI / 2);
      harness.translate(0, 0.05, 0);
      helmetGeo = HR.mergeParts
        ? HR.mergeParts([
            { geo: shell, matrix: new T.Matrix4(), color: new T.Color(1, 1, 1), uv: 'raw' },
            { geo: peak, matrix: new T.Matrix4().makeTranslation(0, 0.02, 0), color: new T.Color(1, 1, 1), uv: 'raw' },
            { geo: harness, matrix: new T.Matrix4(), color: new T.Color(0.25, 0.25, 0.25), uv: 'raw' },
          ])
        : shell;
    }
    const key = hex || '#16181d';
    if (!helmetMats[key]) helmetMats[key] = new T.MeshStandardMaterial({ color: new T.Color(key), vertexColors: !!HR.mergeParts, roughness: 0.38, metalness: 0.05 });
    const m = new T.Mesh(helmetGeo, helmetMats[key]);
    m.castShadow = true;
    const r = t.helmet.r;
    m.scale.set(r * 1.06, r * 1.22, r * 1.14);
    const holder = new T.Group();
    holder.quaternion.copy(t.helmet.Oinv);
    holder.position.copy(t.helmet.off).applyQuaternion(t.helmet.Oinv);
    holder.add(m);
    return holder;
  }

  // ---------------------------------------------------------------- followers: an avatar copying a figure's pose
  const followers = new Set();
  const SEGQ = Array.from({ length: 11 }, () => new T.Quaternion());
  const _p = new T.Vector3();

  class Follower {
    constructor(fig, id) {
      this.fig = fig;
      this.id = id;
      this.inst = null;
      this.figMeshes = [];
      fig.root.traverse((o) => o.isMesh && this.figMeshes.push(o));
      this.box = new T.Group();
      this.box.name = 'human';
      this.on = false;
      this.wq = [];
      followers.add(this);
      H.load(id);
    }
    attach() {
      const t = template(this.id);
      if (!t) return false;
      this.t = t;
      this.inst = instance(t);
      this.box.add(this.inst.mesh);
      const k = (this.fig.root === null ? 1 : 1) * this.figLeg() / t.leg;
      this.box.scale.setScalar(k);
      this.box.position.set(0, -0.03, 0);
      const L = this.fig.look || {};
      if ((L.hat || 'helmet') === 'helmet') {
        const hex = HR.LOOK_OPT.helmet[HR.clamp(L.helmet | 0, 0, HR.LOOK_OPT.helmet.length - 1)];
        this.inst.bones[t.helmet.head].add(helmet(t, hex));
      }
      this.wq = t.bones.map(() => new T.Quaternion());
      return true;
    }
    figLeg() {
      // hip -> knee -> ankle of the stylised figure (in its own units)
      return 0.44 + 0.45;
    }
    setOn(on) {
      if (on === this.on) return;
      this.on = on;
      for (const m of this.figMeshes) m.visible = !on;
      if (on) this.fig.root.add(this.box);
      else if (this.box.parent) this.box.parent.remove(this.box);
    }
    dispose() {
      this.setOn(false);
      followers.delete(this);
      if (this.inst) this.inst.mesh.skeleton.dispose();
    }
    update() {
      const F = this.fig;
      const t = this.t;
      F.root.updateWorldMatrix(true, false);
      const segs = [F.root, F.torso, F.head, F.armL.sh, F.armL.el, F.armR.sh, F.armR.el, F.legL.hip, F.legL.kn, F.legR.hip, F.legR.kn];
      F.root.updateWorldMatrix(false, true);
      for (let i = 0; i < 11; i++) segs[i].matrixWorld.decompose(_p, SEGQ[i], _s);
      const B = t.bones, bones = this.inst.bones, W = this.wq, map = t.map;
      const box = SEGQ[0]; // the box and the mesh are not rotated against the figure's root
      for (let i = 0; i < B.length; i++) {
        const pw = B[i].p < 0 ? box : W[B[i].p];
        const m = map[i];
        if (m) {
          if (m[2] > 0) W[i].slerpQuaternions(SEGQ[m[0]], SEGQ[m[1]], m[2]);
          else W[i].copy(SEGQ[m[0]]);
          W[i].multiply(t.O[i]);
          bones[i].quaternion.copy(pw).invert().multiply(W[i]);
        } else {
          bones[i].quaternion.copy(t.curl[i] || t.restQ[i]);
          W[i].copy(pw).multiply(bones[i].quaternion);
        }
      }
      bones[0].position.set(0, 0, 0);
    }
  }

  /** Hand positions of the avatar (for the reins), or false. */
  H.hands = (fig, outL, outR) => {
    const f = fig && fig.human;
    if (!f || !f.on || !f.inst) return false;
    const t = f.t;
    f.inst.bones[t.index.Bip01_L_Hand].getWorldPosition(outL);
    f.inst.bones[t.index.Bip01_R_Hand].getWorldPosition(outR);
    return true;
  };

  // People.build / dispose: realistic avatars on the riders and walkers
  const build0 = HR.People.build, dispose0 = HR.People.dispose;
  HR.People.build = function (look, opts) {
    const P = build0(look);
    if (!(opts && opts.real === false)) {
      const id = H.idFor(P.look);
      if (id) P.human = new Follower(P, id);
    }
    return P;
  };
  HR.People.dispose = function (P) {
    if (P && P.human) {
      P.human.dispose();
      P.human = null;
    }
    return dispose0(P);
  };

  // ---------------------------------------------------------------- actors: motion-captured spectators
  let clips = null;
  const ANIM_ORDER = [];
  function decodeClips() {
    const A = HR.HUMAN_ANIMS;
    if (!A) return null;
    if (clips) return clips;
    clips = {};
    for (const k in A.clips) {
      const c = A.clips[k];
      const qi = new Int16Array(b64(c.q)), pi = new Int16Array(b64(c.p));
      const q = new Float32Array(qi.length), p = new Float32Array(pi.length);
      for (let i = 0; i < qi.length; i++) q[i] = qi[i] / 32767;
      for (let i = 0; i < pi.length; i++) p[i] = pi[i] / 1000;
      clips[k] = { n: c.n, dur: (c.n - 1) / A.fps, q, p };
    }
    clips.fps = A.fps;
    clips.bones = A.bones;
    clips.ref = { f: clips.f_idle_neutral_01.p[1], m: clips.m_idle_neutral_01.p[1] };
    return clips;
  }
  const UPPER = /Clavicle|UpperArm|Forearm|Hand/;
  const _qa = new Float32Array(4), _qb = new Float32Array(4), _root = new T.Quaternion();

  function sampleQ(c, t, bi, nb, out) {
    const f = Math.min(c.n - 1.001, Math.max(0, t * clips.fps));
    const f0 = Math.floor(f), u = f - f0;
    T.Quaternion.slerpFlat(out, 0, c.q, (f0 * nb + bi) * 4, c.q, ((f0 + 1) * nb + bi) * 4, u);
    return out;
  }

  const actors = [];
  class Actor {
    constructor(id, spot) {
      this.id = id;
      this.spot = spot;
      this.sex = SEX[id];
      this.inst = null;
      this.cur = null;
      this.nxt = null;
      this.fade = 1;
      this.cheer = 0;
      this.clap = null;
      this.seed = Math.random() * 100;
      this.box = new T.Group();
      this.box.position.set(spot.x, spot.y, spot.z);
      this.box.rotation.y = spot.yaw;
    }
    ready() {
      if (this.inst) return true;
      const t = template(this.id);
      if (!t || !decodeClips()) return false;
      this.t = t;
      this.inst = instance(t);
      this.box.add(this.inst.mesh);
      this.boneIdx = clips.bones.map((n) => t.index[n]);
      this.upper = clips.bones.map((n) => UPPER.test(n));
      this.ratio = t.hipY / clips.ref[this.sex];
      this.play(this.pick(), Math.random() * 6);
      this.fade = 1;
      return true;
    }
    pick() {
      const s = this.spot.sitting ? ['sit_chair_idle_neutral_01', 'sit_chair_breathe_01', 'sit_chair_idle_look_around'] : ['idle_neutral_01', 'idle_breathe_01', 'idle_look_around_01', 'idle_neutral_01'];
      return clips[this.sex + '_' + s[Math.floor(Math.random() * s.length)]];
    }
    play(c, t0) {
      if (this.cur) {
        this.prev = this.cur;
        this.prevT = this.curT;
        this.fade = 0;
      }
      this.cur = c;
      this.curT = t0 || 0;
    }
    update(dt) {
      const c = this.cur;
      this.curT += dt;
      if (this.prev) this.prevT = Math.min(this.prev.dur, this.prevT + dt);
      this.fade = Math.min(1, this.fade + dt / 0.6);
      if (this.curT > c.dur - 0.7) this.play(this.pick(), 0);
      if (this.cheer > 0) this.cheer -= dt;
      const clapW = (this.clapW = HR.damp(this.clapW || 0, this.cheer > 0 ? 1 : 0, 4, dt));
      if (this.cheer > 0 || clapW > 0.01) this.clapT = (this.clapT || 0) + dt;
      const nb = clips.bones.length, bones = this.inst.bones;
      for (let i = 0; i < nb; i++) {
        const b = i === 0 ? null : bones[this.boneIdx[i]];
        if (!b && i > 0) continue;
        sampleQ(this.cur, this.curT, i, nb, _qa);
        if (this.fade < 1 && this.prev) {
          sampleQ(this.prev, this.prevT, i, nb, _qb);
          T.Quaternion.slerpFlat(_qa, 0, _qb, 0, _qa, 0, HR.smooth(this.fade));
        }
        if (clapW > 0.01 && (this.upper[i] || !this.spot.sitting)) {
          const cc = this.clap || (this.clap = clips[this.sex + (this.spot.sitting || Math.random() < 0.6 ? '_claphands_01' : '_cheer_01')]);
          sampleQ(cc, (this.clapT + this.seed) % cc.dur, i, nb, _qb);
          T.Quaternion.slerpFlat(_qa, 0, _qa, 0, _qb, 0, clapW);
        }
        if (i === 0) _root.fromArray(_qa); // Bip01: whole-body turn, folded into the pelvis
        else if (i === 1) b.quaternion.fromArray(_qa).premultiply(_root);
        else b.quaternion.fromArray(_qa);
      }
      // root: height and sway of the clip, scaled to this body
      const f = Math.min(this.cur.n - 1, Math.round(this.curT * clips.fps));
      const p = this.cur.p;
      const r = this.ratio;
      bones[0].position.set(p[f * 3] * r * 0.25, p[f * 3 + 1] * r, p[f * 3 + 2] * r * 0.25);
      if (this.spot.sitting) this.box.position.y = this.spot.y + this.spot.hip - clips[this.sex + '_sit_chair_idle_neutral_01'].p[1] * r;
    }
  }

  let crowd = null;
  /** The show ground hands over its spectator spots: real people replace the merged figures when ready. */
  H.crowd = (spots, merged, parent) => {
    crowd = { spots, merged, group: new T.Group(), list: [], parent, want: false, built: false };
    crowd.group.name = 'humanCrowd';
    parent.add(crowd.group);
    crowd.group.visible = false;
    const rng = HR.rng(4121);
    spots.forEach((s, i) => {
      const id = IDS[(i * 5 + Math.floor(rng() * 3)) % IDS.length];
      crowd.list.push(new Actor(id, s));
    });
  };
  /** Called by the show ground each frame with the camera distance check already done. */
  H.crowdVisible = (near) => {
    if (!crowd) return false;
    if (!near || !H.active()) {
      crowd.group.visible = false;
      return false;
    }
    if (!crowd.want) {
      crowd.want = true;
      H.load('anims');
      for (const id of IDS) H.load(id);
    }
    if (!crowd.built) {
      let all = true;
      for (const a of crowd.list) if (!a.ready()) all = false;
      if (!all) return false;
      for (const a of crowd.list) crowd.group.add(a.box);
      crowd.built = true;
    }
    crowd.group.visible = true;
    return true;
  };
  /** Spectators near (x, z) clap and cheer for a while. */
  H.cheer = (x, z, r) => {
    if (!crowd || !crowd.built) return;
    for (const a of crowd.list) {
      const d = Math.hypot(a.spot.x - x, a.spot.z - z);
      if (d < (r || 45)) {
        a.cheer = 2.5 + Math.random() * 2.5;
        a.clap = null;
      }
    }
  };

  // ---------------------------------------------------------------- per frame (just before drawing)
  let tick = 0;
  H.update = (g) => {
    const on = H.active();
    const cam = g.camera.position;
    for (const f of followers) {
      if (!on) {
        f.setOn(false);
        continue;
      }
      // own body in VR shows only the legs: the stylised figure does that better
      if (!f.fig.torso.visible) {
        f.setOn(false);
        continue;
      }
      if (!f.inst && !f.attach()) continue;
      if (!f.on) f.setOn(true);
      let o = f.fig.root, vis = true;
      while (o) {
        if (!o.visible) {
          vis = false;
          break;
        }
        o = o.parent;
      }
      if (vis) f.update();
    }
    if (crowd && crowd.built && crowd.group.visible) {
      tick++;
      const dt = Math.min(0.1, g.dtLast || 1 / 60);
      for (const a of crowd.list) {
        const d2 = (a.spot.x - cam.x) ** 2 + (a.spot.z - cam.z) ** 2;
        // far spectators move at half rate
        if (d2 > 30 * 30 && (tick + (a.seed | 0)) % 2) {
          a.lag = (a.lag || 0) + dt;
          continue;
        }
        a.update(dt + (a.lag || 0));
        a.lag = 0;
      }
    }
  };

  // ---------------------------------------------------------------- hooks
  const P = HR.Game.prototype;
  const render0 = P.renderView;
  P.renderView = function () {
    H.update(this);
    render0.call(this);
  };
  const frame0 = P.frame;
  P.frame = function () {
    const now = performance.now();
    this.dtLast = this.lastFrameAt ? Math.min(0.1, (now - this.lastFrameAt) / 1000) : 1 / 60;
    this.lastFrameAt = now;
    return frame0.call(this);
  };
})(window.HR);
