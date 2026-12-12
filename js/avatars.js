'use strict';
/* Horse Ranch 3D — other online players: a rider/walker figure in the player's colour, the horse they
   ride (same model and tack as locally), name tag, chat bubble and snapshot interpolation. */
(function (HR) {
  const T = THREE;
  const V = HR.V;
  const DELAY = 160; // ms of interpolation delay
  const EXTRAP = 0.25; // s of extrapolation when packets are late

  let vcMat = null, blobMat = null, blobGeo = null;
  const material = () => vcMat || (vcMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }));

  // the figures themselves live in people.js (HR.People)
  const buildPerson = (look) => HR.People.build(look);
  const poseRiding = (P, lean, bounce) => HR.People.poseRiding(P, lean, bounce, 0);
  const poseWalking = (P, phase, amt, t) => HR.People.poseWalking(P, phase, amt, t);

  function labelSprite(text, color, bubble) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 96;
    const g = c.getContext('2d');
    g.font = (bubble ? '600 34px' : 'bold 38px') + ' system-ui, "Noto Sans Hebrew", Arial, sans-serif';
    const tw = Math.min(470, g.measureText(text).width);
    const w = tw + (bubble ? 44 : 64), h = 64, x = (512 - w) / 2, y = 14;
    g.fillStyle = bubble ? 'rgba(255,255,255,0.94)' : 'rgba(16,12,8,0.62)';
    g.beginPath();
    if (g.roundRect) g.roundRect(x, y, w, h, 30);
    else g.rect(x, y, w, h);
    g.fill();
    if (bubble) {
      g.beginPath();
      g.moveTo(256 - 12, y + h - 1);
      g.lineTo(256, y + h + 14);
      g.lineTo(256 + 12, y + h - 1);
      g.fill();
    } else {
      g.fillStyle = color;
      g.beginPath();
      g.arc(x + 28, y + h / 2, 11, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = bubble ? '#1c140c' : '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.direction = /[֐-׿]/.test(text) ? 'rtl' : 'ltr';
    g.fillText(text, bubble ? 256 : 256 + 14, y + h / 2 + 2, 470);
    const tex = new T.CanvasTexture(c);
    tex.colorSpace = T.SRGBColorSpace;
    const sp = new T.Sprite(new T.SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, transparent: true, sizeAttenuation: false, fog: false }));
    sp.scale.set(0.34, 0.064, 1);
    sp.center.set(0.5, bubble ? -0.75 : 0);
    sp.renderOrder = 20;
    return sp;
  }

  function disposeSprite(sp) {
    if (!sp) return;
    if (sp.parent) sp.parent.remove(sp);
    sp.material.map.dispose();
    sp.material.dispose();
  }

  const lerpAngle = (a, b, t) => a + HR.wrapPi(b - a) * t;
  const FIELDS = ['t', 'map', 'mode', 'x', 'y', 'z', 'yaw', 'speed', 'gait', 'steer', 'horse', 'saddle', 'bridle', 'flags', 'ju', 'tp', 'tr', 'bu'];
  const _a = new T.Vector3(), _b = new T.Vector3(), _c = new T.Vector3(), _d = new T.Vector3(), _q = new T.Quaternion(), _q2 = new T.Quaternion(), _m = new T.Matrix4();

  HR.RemotePlayer = class {
    constructor(game, info) {
      this.g = game;
      this.id = info.id;
      this.name = info.name;
      this.color = info.color;
      this.snaps = [];
      this.off = null;
      this.lastRecv = 0;
      this.root = new T.Group();
      this.root.name = 'remote_' + this.id;
      game.scene.add(this.root);
      this.lookCode = info.look || '';
      this.person = buildPerson(HR.lookFrom(this.lookCode) || HR.lookForColor(this.color));
      this.root.add(this.person.root);
      this.tag = labelSprite(this.name, this.color, false);
      this.root.add(this.tag);
      this.bubble = null;
      this.bubbleT = 0;
      this.horse = null;
      this.horseKey = '';
      if (!blobMat) {
        blobMat = new T.MeshBasicMaterial({ map: HR.Tex.blob(), transparent: true, depthWrite: false, opacity: 0.55, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
        blobGeo = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
      }
      this.blob = new T.Mesh(blobGeo, blobMat);
      this.blob.renderOrder = 1;
      this.root.add(this.blob);
      this.visibleOnMap = false;
      this.x = this.z = this.yaw = 0;
      this.mode = 0;
      this.horseIdx = -1;
      this.walkPhase = 0;
      this.cur = null;
    }

    setInfo(info) {
      if ((info.look || '') !== this.lookCode) {
        // a new character: swap the figure (it may be sitting on a horse)
        this.lookCode = info.look || '';
        const parent = this.person.root.parent;
        HR.People.dispose(this.person);
        this.person = buildPerson(HR.lookFrom(this.lookCode) || HR.lookForColor(info.color || this.color));
        (parent || this.root).add(this.person.root);
      }
      if (info.name !== this.name || info.color !== this.color) {
        this.name = info.name;
        this.color = info.color;
        disposeSprite(this.tag);
        this.tag = labelSprite(this.name, this.color, false);
        this.root.add(this.tag);
      }
    }

    push(arr, now) {
      if (arr.length < 18) return;
      const s = {};
      for (let i = 0; i < FIELDS.length; i++) s[FIELDS[i]] = arr[i];
      for (const k of ['t', 'mode', 'x', 'y', 'z', 'yaw', 'speed', 'gait', 'steer', 'horse', 'saddle', 'bridle', 'flags', 'ju', 'tp', 'tr', 'bu']) {
        if (typeof s[k] !== 'number' || !isFinite(s[k])) return;
      }
      if (typeof s.map !== 'string') return;
      s.gait = HR.clamp(s.gait | 0, 0, 4);
      s.horse = s.horse | 0;
      const last = this.snaps[this.snaps.length - 1];
      if (last && s.t <= last.t) {
        if (last.t - s.t > 5000) this.snaps.length = 0; // the sender restarted its clock
        else return;
      }
      const est = now - s.t;
      if (this.off === null || est < this.off || this.snaps.length === 0) this.off = est;
      else this.off += (est - this.off) * 0.02;
      this.snaps.push(s);
      if (this.snaps.length > 40) this.snaps.shift();
      this.lastRecv = now;
    }

    sample(now) {
      const S = this.snaps;
      if (!S.length) return null;
      // driven locally (a computer rider): show the latest state as is
      if (this.direct) return Object.assign(this.cur || (this.cur = {}), S[S.length - 1]);
      const rt = now - this.off - DELAY;
      let i = S.length - 1;
      while (i > 0 && S[i - 1].t > rt) i--;
      const s1 = S[i], s0 = i > 0 ? S[i - 1] : null;
      const out = this.cur || (this.cur = {});
      if (!s0 || rt >= s1.t || s1.t <= s0.t || Math.hypot(s1.x - s0.x, s1.z - s0.z) > 25 || s0.map !== s1.map || s0.mode !== s1.mode) {
        const src = rt >= s1.t || !s0 ? s1 : s0;
        Object.assign(out, src);
        if (src === s1 && rt > s1.t) {
          const dt = Math.min(EXTRAP, (rt - s1.t) / 1000);
          out.x = s1.x + Math.sin(s1.yaw) * s1.speed * dt;
          out.z = s1.z + Math.cos(s1.yaw) * s1.speed * dt;
        }
        return out;
      }
      const a = HR.clamp((rt - s0.t) / (s1.t - s0.t), 0, 1);
      Object.assign(out, a < 0.5 ? s0 : s1);
      for (const k of ['x', 'y', 'z', 'speed', 'steer', 'tp', 'tr']) out[k] = s0[k] + (s1[k] - s0[k]) * a;
      out.yaw = lerpAngle(s0.yaw, s1.yaw, a);
      if (s0.flags & 2 && s1.flags & 2 && s1.ju >= s0.ju) out.ju = s0.ju + (s1.ju - s0.ju) * a;
      if (s0.flags & 4 && s1.flags & 4) out.bu = s0.bu + (s1.bu - s0.bu) * a;
      return out;
    }

    setHorse(idx, saddleIdx, bridleIdx) {
      const key = idx + ':' + saddleIdx + ':' + bridleIdx;
      if (key === this.horseKey) return;
      this.horseKey = key;
      this.disposeHorse();
      const def = HR.HORSES[idx];
      if (!def) return;
      const h = Object.assign(HR.buildHorse(def), { def, anim: HR.makeAnimState(idx * 3.1 + 7), jump: null, balk: null, ridden: true, bridleInfo: null, mult: def.speed });
      h.group.rotation.order = 'YXZ';
      const st = HR.TACK[saddleIdx], bt = HR.TACK[bridleIdx];
      if (st && st.slot === 'saddle') {
        h.sockets.saddle.add(HR.buildTack(st.id).mesh);
        h.mult *= st.speed;
      }
      h.reins = new HR.Reins(this.g.scene);
      if (bt && bt.slot === 'bridle') {
        const b = HR.buildTack(bt.id);
        h.sockets.bridle.add(b.mesh);
        h.bridleInfo = b.info;
        h.reins.setStyle(b.info.reinColor, b.info.reinWidth);
        h.mult *= bt.speed;
      }
      this.g.scene.add(h.group);
      this.horse = h;
    }

    disposeHorse() {
      const h = this.horse;
      if (!h) return;
      if (this.person.root.parent !== this.root) this.root.add(this.person.root);
      this.g.scene.remove(h.group);
      HR.disposeHorse(h);
      h.reins.hide();
      this.g.scene.remove(h.reins.mesh);
      h.reins.mesh.geometry.dispose();
      h.reins.material.dispose();
      this.horse = null;
    }

    say(text) {
      if (this.bubble) disposeSprite(this.bubble);
      this.bubble = labelSprite(text, this.color, true);
      this.root.add(this.bubble);
      this.bubbleT = 6;
    }

    update(dt, now) {
      const g = this.g;
      const s = this.sample(now);
      const vis = !!s && s.map === g.mapId && now - this.lastRecv < 8000;
      this.visibleOnMap = vis;
      this.root.visible = vis;
      if (this.horse) this.horse.group.visible = vis && s.mode === 1;
      if (!vis) {
        if (this.horse) this.horse.reins.hide();
        this.horseIdx = -1;
        return;
      }
      this.x = s.x;
      this.z = s.z;
      this.yaw = s.yaw;
      this.mode = s.mode;
      const W = g.world;
      const P = this.person;
      let headY;
      if (s.mode === 1 && s.horse >= 0) {
        this.setHorse(s.horse, s.saddle, s.bridle);
      } else if (this.horse) this.setHorse(-1, -1, -1);
      const h = this.horse;
      this.horseIdx = h ? s.horse : -1;
      if (h) {
        if (P.root.parent !== h.sockets.saddle) {
          h.sockets.saddle.add(P.root);
          P.root.rotation.set(0, 0, 0);
        }
        P.root.position.set(0, s.saddle >= 0 ? 0.17 : 0.17 - HR.BAREBACK.seatDrop, -0.07);
        h.group.visible = true;
        h.group.position.set(s.x, s.y, s.z);
        h.group.rotation.set(s.tp, s.yaw, s.tr);
        if (s.flags & 2) {
          h.jump = h.jump || { t: 0, T: 1 };
          h.jump.t = HR.clamp(s.ju, 0, 1);
        } else h.jump = null;
        h.balk = s.flags & 4 ? { t: HR.clamp(s.bu, 0, 1), dur: 1, runOut: false } : null;
        // other riders raise dust too (when they are close enough to see it)
        const near = !(s.flags & 2) && Math.abs(s.speed) > 3 && (s.x - g.camera.position.x) ** 2 + (s.z - g.camera.position.z) ** 2 < 70 * 70;
        HR.animateHorse(h, dt, s.speed, h.mult, s.gait, s.steer, !!(s.flags & 1), near ? (leg) => g.hoofFx(s.x, s.z, s.yaw, leg, Math.abs(s.speed)) : null);
        const top = HR.GAITS[4].speed * h.mult;
        poseRiding(P, 0.06 + 0.22 * HR.clamp(Math.abs(s.speed) / top, 0, 1) + (h.jump ? 0.25 : 0), 0);
        h.group.updateMatrixWorld(true);
        if (h.bridleInfo) {
          const att = h.bridleInfo.attach;
          h.reins.update(h.sockets.bridle.localToWorld(_a.copy(att[0])), h.sockets.bridle.localToWorld(_b.copy(att[1])), P.armL.hand.getWorldPosition(_c), P.armR.hand.getWorldPosition(_d), 0.05);
        }
        headY = s.y + 2.95;
        const gy = W.heightAt(s.x, s.z);
        this.placeBlob(s.x, gy, s.z, s.yaw, 1.25, 2.9, Math.max(0, s.y - gy));
      } else {
        if (P.root.parent !== this.root) this.root.add(P.root);
        P.root.position.set(s.x, s.y + P.standY, s.z);
        P.root.rotation.set(0, s.yaw, 0);
        const amt = HR.clamp(Math.abs(s.speed) / 3, 0, 1);
        this.walkPhase += dt * (2 + Math.abs(s.speed) * 2.2) * (amt > 0.05 ? 1 : 0);
        poseWalking(P, this.walkPhase, amt, now / 1000);
        headY = s.y + 1.95;
        this.placeBlob(s.x, s.y, s.z, s.yaw, 0.55, 0.55, 0);
      }
      this.tag.position.set(s.x, headY + 0.25, s.z);
      const far = g.camera.position.distanceToSquared(this.tag.position) > 140 * 140;
      this.tag.visible = !far;
      if (this.bubble) {
        this.bubble.position.copy(this.tag.position);
        this.bubbleT -= dt;
        this.bubble.material.opacity = HR.clamp(this.bubbleT, 0, 1);
        if (this.bubbleT <= 0) {
          disposeSprite(this.bubble);
          this.bubble = null;
        }
      }
    }

    placeBlob(x, y, z, yaw, sx, sz, lift) {
      const W = this.g.world;
      if (W.kind === 'trail') {
        const gx = W.heightAt(x + 0.8, z) - W.heightAt(x - 0.8, z), gz = W.heightAt(x, z + 0.8) - W.heightAt(x, z - 0.8);
        _q2.setFromUnitVectors(HR.UP, _a.set(-gx / 1.6, 1, -gz / 1.6).normalize());
        _q.setFromAxisAngle(HR.UP, yaw).premultiply(_q2);
      } else _q.setFromAxisAngle(HR.UP, yaw);
      const k = 1 - Math.min(0.5, lift * 0.3);
      _m.compose(_b.set(x, y + 0.05, z), _q, _c.set(sx * k, 1, sz * k));
      this.blob.matrixAutoUpdate = false;
      this.blob.matrix.copy(_m);
      this.blob.matrixWorldNeedsUpdate = true;
    }

    /** Collision circles for the local player (horse body or the walking figure). */
    circles(out) {
      if (!this.visibleOnMap) return 0;
      if (this.horse) {
        const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw);
        out[0].x = this.x + sn * 0.75;
        out[0].z = this.z + cs * 0.75;
        out[0].r = 0.45;
        out[1].x = this.x - sn * 0.75;
        out[1].z = this.z - cs * 0.75;
        out[1].r = 0.45;
        return 2;
      }
      out[0].x = this.x;
      out[0].z = this.z;
      out[0].r = 0.3;
      return 1;
    }

    dispose() {
      this.disposeHorse();
      disposeSprite(this.tag);
      disposeSprite(this.bubble);
      HR.People.dispose(this.person);
      this.g.scene.remove(this.root);
    }
  };
})(window.HR);
