'use strict';
/* Horse Ranch 3D — camera views and the player's own character: first person (default) or a third-person
   camera behind the horse / walker that shows the chosen rider; the character picker with a live preview. */
(function (HR) {
  const T = THREE;
  const D2R = Math.PI / 180;
  const $ = (id) => document.getElementById(id);
  const _a = new T.Vector3(), _b = new T.Vector3(), _c = new T.Vector3(), _p = new T.Vector3(), _q = new T.Quaternion(), _m = new T.Matrix4();
  const UP = new T.Vector3(0, 1, 0);

  Object.assign(HR.Game.prototype, {
    initView() {
      this.myLook = HR.lookFrom(HR.storage.get('look', '')) || Object.assign({}, HR.CHARACTERS[0].look);
      this.view = HR.storage.get('view', 'first') === 'third' ? 'third' : 'first';
      this.viewK = this.view === 'third' ? 1 : 0;
      this.selfFig = null;
      this.selfOn = null;
      this.walkPhase = 0;
      this.camTp = { pos: new T.Vector3(), ok: false };
    },

    /** Rebuilds the first-person hands and the third-person figure after a change of character. */
    applyLook() {
      const parent = this.hands && this.hands.parent;
      const vis = this.hands && this.hands.visible;
      if (this.hands) {
        if (parent) parent.remove(this.hands);
        this.hands.traverse((o) => o.isMesh && o.geometry.dispose());
      }
      this.hands = HR.People.hands(this.myLook);
      if (parent) parent.add(this.hands);
      this.hands.visible = !!vis;
      if (this.selfFig) HR.People.dispose(this.selfFig);
      this.selfFig = null;
      this.selfOn = null;
      if (this.net && this.net.inRoom) this.net.publishPresence();
    },

    ensureSelfFig() {
      if (!this.selfFig) {
        this.selfFig = HR.People.build(this.myLook);
        this.scene.add(this.selfFig.root);
      }
      return this.selfFig;
    },

    toggleView() {
      this.view = this.view === 'third' ? 'first' : 'third';
      HR.storage.set('view', this.view);
      this.hud.toast(HR.STR[HR.lang][this.view === 'third' ? 'viewThird' : 'viewFirst'], 1.6);
      this.hud.renderViewBtn();
    },

    /** After the first-person camera is placed: blend towards the third-person camera and pose the own figure. */
    applyView(dt) {
      const third = this.view === 'third' && (this.mode === 'riding' || this.mode === 'foot');
      this.viewK = HR.moveTowards(this.viewK, third ? 1 : 0, dt / 0.45);
      const k = HR.smooth(this.viewK);
      const show = k > 0.12;
      // own figure: on the horse, or walking
      if (show) this.poseSelf(dt);
      else if (this.selfFig) this.selfFig.root.visible = false;
      if (this.hands) this.hands.visible = this.mode === 'riding' && !show && !this.preview;
      if (k <= 0.001) {
        this.camTp.ok = false;
        return;
      }
      this.thirdPersonPose(_a, _q, dt);
      this.camera.position.lerp(_a, k);
      this.camera.quaternion.slerp(_q, k);
    },

    poseSelf(dt) {
      const F = this.ensureSelfFig();
      F.root.visible = true;
      const h = this.rider;
      if ((this.mode === 'riding' || this.mode === 'mounting') && h) {
        if (F.root.parent !== h.sockets.saddle) {
          h.sockets.saddle.add(F.root);
          F.root.rotation.set(0, 0, 0);
        }
        this.selfOn = h;
        F.root.position.set(0, h.tack.saddle ? 0.17 : 0.17 - HR.BAREBACK.seatDrop, -0.07);
        const top = h.gaitSpeed(HR.GALLOP);
        const sp = HR.clamp(Math.abs(h.speed) / top, 0, 1);
        const post = h.gait === HR.TROT ? Math.max(0, Math.sin(h.anim.phase * 2)) : 0;
        HR.People.poseRiding(F, 0.06 + 0.24 * sp + (h.jump ? 0.3 : 0), 0, post);
        F.head.rotation.y = HR.clamp(this.look.yaw * D2R * 0.6, -0.8, 0.8);
      } else {
        if (F.root.parent !== this.scene) this.scene.add(F.root);
        this.selfOn = null;
        const p = this.player;
        const sp = Math.hypot(p.vx, p.vz);
        const amt = HR.clamp(sp / 3, 0, 1);
        this.walkPhase += dt * (2 + sp * 2.2) * (amt > 0.05 ? 1 : 0);
        F.root.position.set(p.x, this.world.heightAt(p.x, p.z) + F.standY, p.z);
        F.root.rotation.set(0, p.heading, 0);
        HR.People.poseWalking(F, this.walkPhase, amt, this.time);
        if (this.foalLead) HR.People.poseLeading(F);
      }
    },

    /** Camera behind and above the horse (or the walker), kept out of walls and the ground. */
    thirdPersonPose(outPos, outQ, dt) {
      const riding = (this.mode === 'riding' || this.mode === 'mounting' || this.mode === 'dismounting') && this.rider;
      let tx, ty, tz, yaw, pitch, dist;
      if (riding && this.mode !== 'dismounting') {
        const h = this.rider;
        tx = h.pos.x;
        tz = h.pos.z;
        ty = h.pos.y + 2.05;
        yaw = h.yaw + this.look.yaw * D2R;
        pitch = 0.3 - this.look.pitch * D2R * 0.6;
        dist = 5.4 + Math.abs(h.speed) * 0.09;
      } else {
        const p = this.player;
        tx = p.x;
        tz = p.z;
        ty = this.world.heightAt(p.x, p.z) + 1.5;
        yaw = p.heading;
        pitch = 0.24 - p.pitch * D2R * 0.5;
        dist = 3.1;
      }
      pitch = HR.clamp(pitch, -0.15, 1.1);
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const cp = Math.cos(pitch), spn = Math.sin(pitch);
      // march out from the target; stop before walls, the stable roof and the ground
      const W = this.world;
      const inStable = this.mapId === 'ranch' && this.insideStable(tx, tz);
      let d = dist;
      const steps = 14;
      for (let i = 1; i <= steps; i++) {
        const dd = (dist * i) / steps;
        const x = tx - fx * cp * dd, z = tz - fz * cp * dd, y = ty + spn * dd;
        let hit = y < W.heightAt(x, z) + 0.35 || (inStable && y > 2.85);
        if (!hit) {
          for (const c of W.colliders) {
            if (!c.on || c.low) continue;
            if (x > c.x0 - 0.25 && x < c.x1 + 0.25 && z > c.z0 - 0.25 && z < c.z1 + 0.25) {
              hit = true;
              break;
            }
          }
        }
        if (hit) {
          d = Math.max(0.6, (dist * (i - 1)) / steps);
          break;
        }
      }
      outPos.set(tx - fx * cp * d, ty + spn * d, tz - fz * cp * d);
      if (inStable) outPos.y = Math.min(outPos.y, 2.85);
      // smooth a little (feels steadier at the gallop); snap after a jump cut
      const C = this.camTp;
      if (!C.ok || C.pos.distanceToSquared(outPos) > 64) C.pos.copy(outPos);
      else C.pos.lerp(outPos, 1 - Math.exp(-14 * dt));
      C.ok = true;
      outPos.copy(C.pos);
      _b.set(tx + fx * 2.2, ty - 0.35, tz + fz * 2.2);
      _m.lookAt(outPos, _b, UP);
      outQ.setFromRotationMatrix(_m);
    },

    /** Reins end at the figure's hands when it is shown on this horse. */
    figureHands(h, b0, b1) {
      if (!this.selfFig || this.selfOn !== h || !this.selfFig.root.visible) return false;
      this.selfFig.armL.hand.getWorldPosition(b0);
      this.selfFig.armR.hand.getWorldPosition(b1);
      return true;
    },

    // ---------------------------------------------------------------- character preview (panel open, game paused)
    updatePreview(dt) {
      const pv = this.preview;
      pv.a += dt * 0.35;
      const F = this.ensureSelfFig();
      F.root.visible = true;
      if (this.hands) this.hands.visible = false;
      const h = this.rider;
      let cx, cy, cz, dist, aim;
      if (this.mode === 'riding' && h) {
        this.poseSelf(0);
        cx = h.pos.x;
        cz = h.pos.z;
        cy = h.pos.y + 2.0;
        dist = 4.2;
        aim = h.yaw;
      } else {
        const p = this.player;
        this.selfOn = null;
        if (F.root.parent !== this.scene) this.scene.add(F.root);
        F.root.position.set(p.x, this.world.heightAt(p.x, p.z) + F.standY, p.z);
        F.root.rotation.set(0, p.heading, 0);
        HR.People.poseWalking(F, 0, 0, this.time + pv.a * 3);
        cx = p.x;
        cz = p.z;
        cy = this.world.heightAt(p.x, p.z) + 1.25;
        dist = 2.5;
        aim = p.heading;
      }
      // camera in front of the character, swinging gently; the figure sits in the half not covered by the panel
      const a = aim + 0.45 * Math.sin(pv.a);
      const fx = Math.sin(a), fz = Math.cos(a);
      this.camera.position.set(cx + fx * dist, cy + 0.15, cz + fz * dist);
      const rx = fz, rz = -fx; // camera's right
      const side = pv.side;
      _c.set(cx - rx * side * dist * 0.32, cy - 0.05, cz - rz * side * dist * 0.32);
      this.camera.lookAt(_c);
      this.camera.updateMatrixWorld();
    },
  });

  // ---------------------------------------------------------------- frame hook: preview renders while paused
  const frame0 = HR.Game.prototype.frame;
  HR.Game.prototype.frame = function () {
    if (this.preview && this.paused) {
      const now = performance.now();
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      if (this.net) this.net.update(dt);
      this.updatePreview(dt);
      this.renderView();
      return;
    }
    frame0.call(this);
  };

  // ================================================================= HUD: view button and character panel
  Object.assign(HR.Hud.prototype, {
    initViewUi() {
      const E = this.el, g = this.g;
      for (const id of ['viewBtn', 'mChar', 'charPanel', 'chClose', 'chPresets', 'chOpts', 'chDone']) E[id] = $(id);
      const tap = (el, fn) =>
        el.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          g.audio.unlock();
          g.audio.click();
          fn();
        });
      tap(E.viewBtn, () => g.toggleView());
      tap(E.mChar, () => {
        this.toggleMenu(false);
        this.openChar();
      });
      tap(E.chClose, () => this.closeChar());
      tap(E.chDone, () => this.closeChar());
      E.charPanel.addEventListener('pointerdown', (e) => e.stopPropagation());
      this.renderViewBtn();
    },

    renderViewBtn() {
      const E = this.el;
      if (!E.viewBtn) return;
      E.viewBtn.textContent = this.g.view === 'third' ? '👁️' : '🎥';
      E.viewBtn.title = HR.STR[HR.lang][this.g.view === 'third' ? 'viewToFirst' : 'viewToThird'];
    },

    openChar() {
      const g = this.g;
      if (g.mode === 'title' || g.mode === 'mounting' || g.mode === 'dismounting') return;
      this.charLook = Object.assign({}, g.myLook);
      this.el.charPanel.classList.remove('hidden');
      this.setModal('char', true);
      g.preview = { a: 0, side: -1 };
      this.renderChar();
    },

    closeChar() {
      const g = this.g;
      if (this.el.charPanel.classList.contains('hidden')) return;
      this.el.charPanel.classList.add('hidden');
      this.setModal('char', false);
      g.preview = null;
      HR.storage.set('look', HR.lookCode(g.myLook));
      if (g.net && g.net.inRoom) g.net.publishPresence();
    },

    /** Change the character right away (the preview updates live). */
    setLook(L) {
      const g = this.g;
      g.myLook = Object.assign({}, L);
      g.applyLook();
      this.renderChar();
    },

    renderChar() {
      const S = HR.STR[HR.lang], g = this.g, E = this.el, L = g.myLook;
      const code = HR.lookCode(L);
      const real = !!HR.Humans && (L.av | 0) === 0;
      E.chPresets.innerHTML = '';
      for (const ch of HR.CHARACTERS) {
        const b = document.createElement('button');
        const sel = HR.lookCode(ch.look) === code;
        b.className = 'ch-pre' + (sel ? ' sel' : '');
        const c = (k) => HR.LOOK_OPT[k][ch.look[k]];
        const face = real && HR.Humans && HR.Humans.THUMB[HR.Humans.PRESET[ch.id]];
        b.innerHTML = (face ? '<i class="face" style="background-image:url(' + face + ')"></i>' : '<i style="background:' + c('jacket') + '"><em style="background:' + c('skin') + '"></em><u style="background:' + c('helmet') + '"></u></i>') + '<span>' + HR.esc(ch.name[HR.lang]) + '</span>';
        b.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          g.audio.click();
          this.setLook(Object.assign({}, ch.look, { av: L.av | 0 }));
        });
        E.chPresets.appendChild(b);
      }
      E.chOpts.innerHTML = '';
      const row = (label, key, items) => {
        const wrap = document.createElement('div');
        wrap.className = 'ch-row';
        wrap.innerHTML = '<div class="tp-label">' + label + '</div>';
        const box = document.createElement('div');
        box.className = 'chips';
        items.forEach(([val, html, swatch]) => {
          const b = document.createElement('button');
          b.className = (swatch ? 'sw' : 'chipbtn') + ((key === 'av' ? L[key] | 0 : L[key]) === val ? ' sel' : '');
          if (swatch) b.style.background = swatch;
          else b.innerHTML = html;
          b.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            g.audio.click();
            this.setLook(Object.assign({}, g.myLook, { [key]: val }));
          });
          box.appendChild(b);
        });
        wrap.appendChild(box);
        E.chOpts.appendChild(wrap);
      };
      const sw = (key) => HR.LOOK_OPT[key].map((hex, i) => [i, '', hex]);
      if (HR.Humans) row(S.chStyle, 'av', [[0, S.chReal], [1, S.chClassic]]);
      if (real) {
        row(S.chHelmet, 'helmet', sw('helmet'));
        const note = document.createElement('div');
        note.className = 'ch-note';
        note.textContent = S.chRealNote;
        E.chOpts.appendChild(note);
        return;
      }
      row(S.chBody, 'body', [['f', S.chFemale], ['m', S.chMale]]);
      row(S.chSkin, 'skin', sw('skin'));
      row(S.chHair, 'hair', HR.LOOK_OPT.hair.map((h, i) => [i, S.chHairs[h]]));
      row(S.chHairColor, 'hairColor', sw('hairColor'));
      row(S.chJacket, 'jacket', sw('jacket'));
      row(S.chBreeches, 'breeches', sw('breeches'));
      row(S.chHelmet, 'helmet', sw('helmet'));
      row(S.chBoots, 'boots', sw('boots'));
      row(S.chEyes, 'eyes', sw('eyes'));
    },
  });
})(window.HR);
