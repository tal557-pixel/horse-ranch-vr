'use strict';
/* Horse Ranch 3D — trail rides: switching between the ranch and the 10 trail maps, timed runs
   through checkpoints, trailhead arch, minimap and the trail / finish panels. */
(function (HR) {
  const $ = (id) => document.getElementById(id);
  const HALT = HR.HALT;

  const fmtTime = (ms) => {
    const t = Math.max(0, Math.round(ms / 100));
    const m = Math.floor(t / 600), s = Math.floor((t % 600) / 10), d = t % 10;
    return m + ':' + (s < 10 ? '0' : '') + s + '.' + d;
  };
  HR.fmtTime = fmtTime;

  // ================================================================= game side
  Object.assign(HR.Game.prototype, {
    initTrails() {
      this.trail = null;
      this.run = null;
      this.loadingMap = false;
      this.pendingMap = null;
      this.trailBest = HR.storage.get('trailBest', {}) || {};
      this.results = {};
      this.thArmed = true;
    },

    applyLighting(L) {
      const fogCol = HR.col(L.skyGfx.horizon);
      this.scene.fog.color.copy(fogCol);
      this.scene.fog.density = L.fogDensity || 2.3 / L.fog[2];
      this.hemi.color.set(L.hemi[0]);
      this.hemi.groundColor.set(L.hemi[1]);
      this.hemiBase = L.hemi[2] * 0.42;
      this.hemi.intensity = this.hemiBase;
      this.sun.color.set(L.sun[0]);
      this.sun.intensity = L.sun[1] * 1.35;
      this.sunDir.set(L.sun[2][0], L.sun[2][1], L.sun[2][2]).normalize();
      this.renderer.setClearColor(fogCol);
      this.renderer.toneMappingExposure = L.exposure || 1;
      this.sky.set(L);
      if (L.pano && HR.Photo) {
        // lighting from the photographed sky: the sun where the photo has it (height), the map's direction
        const S = HR.Photo.sunFor(L.sun[2]);
        this.sunDir.copy(S.dir);
        const pc = HR.Photo.sky.sunColor;
        this.sun.color.setRGB(pc[0], pc[1], pc[2]).lerp(HR.col(L.sun[0]), 0.55);
        this.sun.intensity = L.sun[1] * 1.35 * (L.pano.sun || 1);
        this.scene.environment = HR.Photo.environment(this.renderer, S.rot, L.pano.tint);
        this.envBase = (this.sun.intensity / 3.06) * (L.pano.ibl || 1);
        this.hemiBase = L.hemi[2] * 0.08;
        this.hemi.intensity = this.hemiBase;
        if (L.pano.fog) this.scene.fog.color.copy(HR.col(L.pano.fog));
        this.renderer.setClearColor(this.scene.fog.color);
      } else {
        this.scene.environment = HR.Gfx.envFromSky(this.renderer, this.sky);
        this.envBase = 0.8;
      }
      this.scene.environmentIntensity = this.envBase;
      this.fx.setLook(L.fx);
    },

    canChooseMap() {
      return !this.net.inRoom || this.net.isHost;
    },

    /** UI entry point: ride a trail (host / offline only). */
    requestTrail(id) {
      if (!this.canChooseMap()) {
        this.hud.toast(HR.STR[HR.lang].hostChooses);
        return;
      }
      if (this.mode === 'title') return;
      this.loadMap(id, false);
    },

    requestRanch() {
      if (!this.canChooseMap()) {
        this.hud.toast(HR.STR[HR.lang].hostChooses);
        return;
      }
      this.loadMap('ranch', false);
    },

    /** Switch maps. fromNet = the host told us to (do not echo it back). */
    loadMap(id, fromNet) {
      if (this.loadingMap) {
        this.pendingMap = id;
        return;
      }
      if (id === this.mapId && (id === 'ranch' || fromNet)) return;
      const def = id === 'ranch' ? null : HR.trailById(id);
      if (id !== 'ranch' && !def) return;
      this.loadingMap = true;
      this.hud.closeForMapChange();
      this.hud.showLoading(def ? def.emoji + ' ' + def.name[HR.lang] : HR.STR[HR.lang].backToRanch);
      const go = () => {
        try {
          if (def) this.switchToTrail(def);
          else this.switchToRanch();
        } catch (err) {
          console.error(err);
        }
        this.loadingMap = false;
        this.hud.showLoading(null);
        if (!fromNet && this.net.inRoom && this.net.isHost) this.net.setMap(this.mapId);
        const p = this.pendingMap;
        this.pendingMap = null;
        if (p && p !== this.mapId) this.loadMap(p, true);
      };
      // let the loading card paint before the (heavy) build; in VR: first a few black frames in the headset
      if (this.xr && this.xr.on) this.xrAfterBlack(() => setTimeout(go, 0));
      else requestAnimationFrame(() => setTimeout(go, 40));
    },

    switchToTrail(def) {
      this.cancelGhost();
      const h = this.ensureRider();
      if (this.trail) {
        this.course.dispose();
        this.trail.dispose();
        this.trail = null;
      } else {
        this.ranch.root.visible = false;
        this.ranchCourse.setVisible(false);
      }
      this.trail = HR.buildTrail(this.scene, def);
      this.world = this.trail;
      this.course = new HR.Course(this.scene, this.trail, { specs: this.trail.logs, persist: false });
      this.mapId = def.id;
      this.applyLighting(this.trail.lighting);
      this.grass.build(this.trail.grass);
      this.updateAway();
      this.resetRun();
      this.audio.setAmbient(this.world.ambient);
      this.refreshHitTargets();
      this.hud.onMapChanged();
      return h;
    },

    switchToRanch() {
      if (!this.trail) return;
      const h = this.ensureRider();
      this.course.dispose();
      this.trail.dispose();
      this.trail = null;
      this.run = null;
      this.world = this.ranch;
      this.course = this.ranchCourse;
      this.ranch.root.visible = true;
      this.ranchCourse.setVisible(true);
      this.mapId = 'ranch';
      this.applyLighting(this.ranch.lighting);
      this.grass.build(this.ranch.grass);
      this.updateAway();
      // arrive in the yard between the stable and the arena (side by side when playing online)
      this.placeRider(h, this.net.inRoom ? (this.net.mySlot - 1.5) * 2.4 : 0, 16, 0);
      this.audio.setAmbient('birds');
      this.thArmed = false;
      this.refreshHitTargets();
      this.hud.onMapChanged();
    },

    placeRider(h, x, z, yaw) {
      h.jump = null;
      h.balk = null;
      h.vit.drinking = false;
      h.groundY = this.world.heightAt(x, z);
      h.pos.set(x, h.groundY, z);
      h.setYaw(yaw);
      h.speed = 0;
      h.steer = 0;
      h.yawRate = 0;
      h.requested = HALT;
      h.gait = HALT;
      h.tilt.p = h.tilt.r = 0;
      h.group.rotation.x = h.group.rotation.z = 0;
      this.look.yaw = this.look.pitch = 0;
      this.shake = 0;
    },

    /** Makes sure the player sits on a horse (mounting the last-ridden one instantly if on foot). */
    ensureRider() {
      if (this.trans) {
        const tr = this.trans;
        this.trans = null;
        if (this.mode === 'mounting') {
          this.mode = 'riding';
          this.rider = tr.h;
          tr.h.anchor.add(this.hands);
          this.hands.visible = true;
          this.hud.showRiding(true);
        } else if (this.mode === 'dismounting') {
          tr.h.ridden = false;
          this.rider = null;
          this.mode = 'foot';
          this.hud.showRiding(false);
        }
      }
      if (this.mode === 'riding' && this.rider) return this.rider;
      if (this.hud.tackHorse) this.hud.closeTack();
      if (this.hud.obsOpen) this.hud.closeObstacle(false);
      const h = this.pickTrailHorse();
      // a horse with a bridle keeps its tack (bareback stays bareback); an untacked one gets saddle and bridle
      if (!h.tack.bridle) {
        h.equip('classic');
        if (!h.tack.saddle) h.equip('western');
      }
      this.saveTack();
      h.hiddenByRemote = false;
      h.ridden = true;
      this.rider = h;
      this.mode = 'riding';
      h.anchor.add(this.hands);
      this.hands.visible = true;
      this.target = null;
      this.targetObs = null;
      this.hud.setTarget(null, null);
      this.hud.showRiding(true);
      HR.storage.set('lastHorse', h.def.id);
      return h;
    },

    pickTrailHorse() {
      const id = HR.storage.get('lastHorse', null);
      return this.horses.find((x) => x.def.id === id && x.present) || this.horses.find((x) => x.rideable && x.present) || this.horses.find((x) => x.present) || this.horses[0];
    },

    updateAway() {
      for (const h of this.horses) {
        h.away = this.mapId !== 'ranch' && h !== this.rider;
        if (!h.present) {
          h.group.visible = false;
          h.reins.hide();
        }
      }
    },

    // ------------------------------------------------------------ timed run
    resetRun() {
      const W = this.trail;
      if (!W) return;
      const h = this.rider;
      let x = W.spawn.x, z = W.spawn.z;
      if (this.net.inRoom) {
        // online: line up two abreast behind the start, by seat
        const slot = this.net.mySlot;
        const fx = Math.sin(W.spawn.yaw), fz = Math.cos(W.spawn.yaw);
        const lat = (slot % 2 ? 1 : -1) * 0.95, back = Math.floor(slot / 2) * 4.2;
        x += -fz * lat - fx * back;
        z += fx * lat - fz * back;
      }
      this.placeRider(h, x, z, W.spawn.yaw);
      const v = h.vit;
      v.stamina = h.maxStamina;
      v.thirst = 100;
      v.exhausted = false;
      v.sinceExert = 1;
      if (W.special === 'free') {
        // free riding: no clock, no checkpoints
        this.run = null;
        W.setBeacon(null);
        this.hud.toast(HR.STR[HR.lang].groveHint, 4.5);
        return;
      }
      this.run = { id: W.id, next: 0, started: false, finished: false, t: 0 };
      W.setBeacon(W.start);
      this.hud.toast(HR.STR[HR.lang][W.special === 'track' ? 'trackHint' : 'startHint'], 3.5);
    },

    /** Golden horseshoes in the grove: ride (or walk) through one to pick it up. */
    updateCollect() {
      const C = this.trail && this.trail.collect;
      if (!C || C.found >= C.total) return;
      const riding = this.mode === 'riding' && this.rider;
      const px = riding ? this.rider.pos.x : this.player.x, pz = riding ? this.rider.pos.z : this.player.z;
      for (const it of C.items) {
        if (it.got || (it.x - px) ** 2 + (it.z - pz) ** 2 > 2.4 * 2.4) continue;
        if (!C.take(it)) continue;
        const S = HR.STR[HR.lang];
        this.audio.chime();
        setTimeout(() => this.audio.chime(), 180);
        if (C.found >= C.total) {
          this.hud.toast(S.shoesAll, 4, 'good');
          const best = HR.storage.get('groveDone', 0);
          HR.storage.set('groveDone', best + 1);
        } else this.hud.toast(S.shoeFound.replace('{n}', C.found).replace('{k}', C.total), 2.4, 'good');
      }
    },

    updateRun(dt) {
      if (this.trail && this.trail.collect) this.updateCollect();
      const run = this.run, W = this.trail, h = this.rider;
      if (!run || !W || !h || this.mode !== 'riding') return;
      const S = HR.STR[HR.lang];
      if (!run.started) {
        const q = W.nearestPath(h.pos.x, h.pos.z);
        if (q) {
          const d = (q.i - W.startIndex + W.path.n) % W.path.n;
          if (d >= 1 && d <= 14) {
            run.started = true;
            run.t = 0;
            run.next = 0;
            W.setBeacon(W.checkpoints[0]);
            this.audio.chime();
            this.hud.toast(S.runStarted, 2.6, 'good');
          }
        }
        return;
      }
      if (run.finished) return;
      run.t += dt;
      const K = W.checkpoints.length;
      const target = run.next < K ? W.checkpoints[run.next] : W.start;
      if (Math.hypot(h.pos.x - target.x, h.pos.z - target.z) < (W.cpRadius || 7)) {
        if (run.next < K) {
          run.next++;
          this.audio.chime();
          this.hud.toast(run.next < K ? S.cpPassed.replace('{n}', run.next).replace('{k}', K) : S.toFinish, 2.2, 'good');
          W.setBeacon(run.next < K ? W.checkpoints[run.next] : W.start);
        } else this.finishRun();
      }
    },

    finishRun() {
      const run = this.run, W = this.trail;
      run.finished = true;
      const ms = Math.round(run.t * 1000);
      const prev = this.trailBest[W.id] || 0;
      const isBest = !prev || ms < prev;
      if (isBest) {
        this.trailBest[W.id] = ms;
        HR.storage.set('trailBest', this.trailBest);
      }
      W.setBeacon(null);
      this.audio.chime();
      setTimeout(() => this.audio.chime(), 260);
      this.addResult(W.id, { id: this.net.id || 'me', name: this.net.myName(), color: this.net.myColor(), ms, me: true, horse: this.rider.def.id });
      this.net.sendEvent({ t: 'finish', trail: W.id, ms, horse: this.rider.def.id });
      this.hud.showFinish(W.def, ms, prev, isBest);
    },

    /** Session leaderboard per trail (own runs + other players' finishes). */
    addResult(trailId, r) {
      const list = this.results[trailId] || (this.results[trailId] = []);
      const same = list.find((x) => x.id === r.id);
      if (same) {
        if (r.ms < same.ms) Object.assign(same, r);
      } else list.push(r);
      list.sort((a, b) => a.ms - b.ms);
      if (this.hud.finishOpen) this.hud.renderFinish();
    },

    restartRun() {
      if (!this.trail) return;
      this.hud.closeFinish();
      this.resetRun();
    },

    checkTrailhead() {
      const TH = this.ranch.trailhead;
      if (!TH || this.mode !== 'riding' || !this.rider || this.loadingMap) return;
      const d = Math.hypot(this.rider.pos.x - TH.x, this.rider.pos.z - TH.z);
      if (d > 6) this.thArmed = true;
      else if (d < TH.r && this.thArmed) {
        this.thArmed = false;
        this.rider.speed *= 0.3;
        this.setRequested(this.rider, HALT);
        this.hud.openTrails();
      }
    },
  });

  // ================================================================= HUD side
  Object.assign(HR.Hud.prototype, {
    initTrailUi() {
      const E = this.el;
      for (const id of ['runBox', 'runTime', 'runCp', 'minimap', 'trailPanel', 'trClose', 'trList', 'trNote', 'finishPanel', 'fiBody', 'fiAgain', 'fiOther', 'fiRanch', 'fiClose', 'mapLoading', 'mlText', 'mTrails', 'mRanch', 'mOnline', 'rtop', 'mGrove', 'mTrack']) E[id] = $(id);
      this.mm = E.minimap.getContext('2d');
      this.mmTimer = 0;
      this.runTimer = 0;
      this.modals = new Set();
      this.finishOpen = false;
      this.finishInfo = null;
      const g = this.g;
      const tap = (el, fn) =>
        el.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          g.audio.unlock();
          g.audio.click();
          fn();
        });
      tap(E.trClose, () => this.closeTrails());
      tap(E.mTrails, () => {
        this.toggleMenu(false);
        this.openTrails();
      });
      tap(E.mRanch, () => {
        this.toggleMenu(false);
        g.requestRanch();
      });
      tap(E.mGrove, () => {
        this.toggleMenu(false);
        g.requestTrail('grove');
      });
      tap(E.mTrack, () => {
        this.toggleMenu(false);
        g.requestTrail('racetrack');
      });
      tap(E.fiAgain, () => g.restartRun());
      tap(E.fiOther, () => {
        this.closeFinish();
        this.openTrails();
      });
      tap(E.fiRanch, () => {
        this.closeFinish();
        g.requestRanch();
      });
      tap(E.fiClose, () => this.closeFinish());
      ['trailPanel', 'finishPanel', 'mapLoading'].forEach((id) => E[id].addEventListener('pointerdown', (e) => e.stopPropagation()));
    },

    /** Panels that pause the game while open. */
    setModal(name, open) {
      if (open) this.modals.add(name);
      else this.modals.delete(name);
      this.modalPause = this.modals.size > 0;
      const menuOpen = !this.el.menu.classList.contains('hidden');
      this.g.paused = menuOpen || this.modalPause;
      this.g.input.setBlocked(menuOpen || this.modalPause || !!this.tackHorse || this.obsOpen);
      this.setActions(this.g.actions[0], this.g.actions[1]);
      if (open) this.g.armBack();
    },

    /** Back button / Escape: close the top-most extra panel. Returns true if something was closed. */
    closeTopPanel() {
      if (this.chatOpen) {
        this.closeChat();
        return true;
      }
      if (this.modals.has('net')) {
        this.closeNet();
        return true;
      }
      if (this.modals.has('finish')) {
        this.closeFinish();
        return true;
      }
      if (this.modals.has('trails')) {
        this.closeTrails();
        return true;
      }
      return false;
    },

    closeForMapChange() {
      if (this.modals.has('trails')) this.closeTrails();
      if (this.modals.has('finish')) this.closeFinish();
      if (!this.el.menu.classList.contains('hidden')) this.toggleMenu(false);
      this.hideMeter();
    },

    showLoading(text) {
      const E = this.el;
      if (text) {
        E.mlText.textContent = HR.STR[HR.lang].loadingTrail + ' ' + text;
        E.mapLoading.classList.remove('hidden');
        this.setModal('loading', true);
      } else {
        E.mapLoading.classList.add('hidden');
        this.setModal('loading', false);
      }
    },

    applyTrailLanguage() {
      if (this.modals && this.modals.has('trails')) this.renderTrails();
      if (this.finishOpen) this.renderFinish();
      this.refreshMenu();
    },

    refreshMenu() {
      const g = this.g, E = this.el;
      if (!E.mRanch) return;
      const onTrail = g.mapId !== 'ranch';
      const builder = !g.net.inRoom || g.net.isHost;
      E.mRanch.classList.toggle('hidden', !onTrail);
      E.mReturn.classList.toggle('hidden', onTrail);
      E.mDefault.classList.toggle('hidden', onTrail || !builder);
      E.mClear.classList.toggle('hidden', onTrail || !builder);
      if (E.mGrove) {
        E.mGrove.classList.toggle('hidden', g.mapId === 'grove');
        E.mTrack.classList.toggle('hidden', g.mapId === 'racetrack');
      }
    },

    onMapChanged() {
      const onTrail = this.g.mapId !== 'ranch';
      this.el.runBox.classList.toggle('hidden', !onTrail);
      this.el.minimap.classList.toggle('hidden', !onTrail);
      this.mmTimer = 0;
      this.runTimer = 0;
      this.refreshMenu();
      this.last.st = this.last.th = -1;
      this.last.status = null;
    },

    updateTrailHud(dt) {
      const g = this.g;
      this.tickChat(dt);
      if (g.mapId === 'ranch' || !g.trail) return;
      this.runTimer -= dt;
      if (this.runTimer <= 0) {
        this.runTimer = 0.1;
        const run = g.run;
        const K = g.trail.checkpoints.length;
        const C = g.trail.collect;
        if (g.trail.special === 'free') {
          this.el.runTime.textContent = C ? '✨ ' + C.found + '/' + C.total + ' ' + HR.STR[HR.lang].shoes : '🌳';
          this.el.runCp.textContent = '';
        } else {
          this.el.runTime.textContent = '⏱ ' + fmtTime(run ? run.t * 1000 : 0);
          this.el.runCp.textContent = '🚩 ' + (run ? Math.min(run.next, K) : 0) + '/' + K;
        }
      }
      this.mmTimer -= dt;
      if (this.mmTimer <= 0) {
        this.mmTimer = 0.12;
        this.drawMinimap();
      }
    },

    drawMinimap() {
      const g = this.g, W = g.trail, ctx = this.mm;
      const cv = this.el.minimap;
      const size = cv.width, c = size / 2, R = c - 3;
      const k = R / 150;
      const me = g.rider || null;
      const px = me ? me.pos.x : g.player.x, pz = me ? me.pos.z : g.player.z;
      const yaw = me ? me.yaw : g.player.heading;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const rx = -fz, rz = fx; // right-hand direction on the ground
      const map = (x, z) => {
        const dx = x - px, dz = z - pz;
        return [c + (dx * rx + dz * rz) * k, c - (dx * fx + dz * fz) * k];
      };
      ctx.clearRect(0, 0, size, size);
      ctx.save();
      ctx.beginPath();
      ctx.arc(c, c, R, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(18,14,10,0.55)';
      ctx.fill();
      ctx.clip();
      // water
      ctx.fillStyle = 'rgba(70,150,220,0.75)';
      for (const L of W.lakes) {
        const [x, y] = map(L.x, L.z);
        ctx.beginPath();
        ctx.arc(x, y, L.r * k, 0, Math.PI * 2);
        ctx.fill();
      }
      // path
      ctx.strokeStyle = 'rgba(255,236,200,0.9)';
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      const m = W.mini;
      for (let i = 0; i <= m.length; i += 2) {
        const j = i % m.length;
        const [x, y] = map(m[j], m[j + 1]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      // troughs
      ctx.fillStyle = '#5fb6ff';
      for (const tr of W.troughs) {
        const [x, y] = map(tr.x, tr.z);
        ctx.fillRect(x - 2.5, y - 2.5, 5, 5);
      }
      // golden horseshoes (grove)
      if (W.collect) {
        ctx.fillStyle = '#ffd23f';
        for (const it of W.collect.items) {
          if (it.got) continue;
          const [x, y] = map(it.x, it.z);
          ctx.beginPath();
          ctx.arc(x, y, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // checkpoints and start
      const run = g.run;
      const next = run ? (run.started ? run.next : -1) : -1;
      const K = W.checkpoints.length;
      if (W.special !== 'free') W.checkpoints.forEach((cp, i) => {
        const [x, y] = map(cp.x, cp.z);
        const passed = run && run.started && i < run.next;
        ctx.beginPath();
        ctx.arc(x, y, i === next ? 4.5 : 3, 0, Math.PI * 2);
        ctx.fillStyle = i === next ? '#ffd23f' : passed ? 'rgba(140,220,120,0.9)' : 'rgba(255,255,255,0.75)';
        ctx.fill();
      });
      if (W.special !== 'free') {
        const [x, y] = map(W.start.x, W.start.z);
        ctx.fillStyle = next === -1 || next >= K ? '#ffd23f' : '#ffffff';
        ctx.fillRect(x - 3.5, y - 3.5, 7, 7);
        ctx.fillStyle = '#111';
        ctx.fillRect(x - 3.5, y - 3.5, 3.5, 3.5);
        ctx.fillRect(x, y, 3.5, 3.5);
      }
      // other players
      for (const rp of g.remoteList()) {
        if (!rp.visibleOnMap) continue;
        const [x, y] = map(rp.x, rp.z);
        ctx.beginPath();
        ctx.arc(x, y, 3.6, 0, Math.PI * 2);
        ctx.fillStyle = rp.color;
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();
      // me: arrow pointing up
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(c, c - 7);
      ctx.lineTo(c + 5, c + 5);
      ctx.lineTo(c, c + 2.5);
      ctx.lineTo(c - 5, c + 5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(c, c, R, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    },

    // ------------------------------------------------------------ trail chooser
    openTrails() {
      if (this.g.mode === 'title') return;
      this.el.trailPanel.classList.remove('hidden');
      this.setModal('trails', true);
      this.renderTrails();
    },

    closeTrails() {
      this.el.trailPanel.classList.add('hidden');
      this.setModal('trails', false);
    },

    renderTrails() {
      const S = HR.STR[HR.lang];
      const g = this.g;
      const can = g.canChooseMap();
      const list = this.el.trList;
      list.innerHTML = '';
      const ordered = HR.TRAILS.filter((t) => t.special).concat(HR.TRAILS.filter((t) => !t.special));
      for (const t of ordered) {
        const b = document.createElement('button');
        b.className = 'trail' + (g.mapId === t.id ? ' cur' : '') + (can ? '' : ' locked') + (t.special ? ' place' : '');
        const best = g.trailBest[t.id];
        const len = t.oval ? (2 * t.oval.straight + 2 * Math.PI * t.oval.radius) / 1000 : (Math.PI * 2 * t.R * (1 + 0.02)) / 1000;
        const sub = t.special === 'free' ? S.placeFree : t.special === 'track' ? S.placeTrack + ' · ~' + len.toFixed(2) + ' ' + S.km : '★'.repeat(t.diff) + '<i>' + '★'.repeat(3 - t.diff) + '</i> · ' + S.diffNames[t.diff] + ' · ~' + len.toFixed(1) + ' ' + S.km;
        b.innerHTML =
          '<span class="te">' + t.emoji + '</span>' +
          '<span class="tn">' + HR.esc(t.name[HR.lang]) + '</span>' +
          '<span class="td">' + sub + '</span>' +
          '<span class="tx">' + HR.esc(t.desc[HR.lang]) + '</span>' +
          (t.special === 'free' ? '' : '<span class="tb">' + (best ? '🏆 ' + S.best + ' ' + fmtTime(best) : S.noBest) + '</span>');
        b.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          g.audio.click();
          if (!g.canChooseMap()) {
            this.toast(S.hostChooses);
            return;
          }
          this.closeTrails();
          g.requestTrail(t.id);
        });
        list.appendChild(b);
      }
      this.el.trNote.textContent = can ? '' : S.hostChooses;
    },

    // ------------------------------------------------------------ finish panel
    showFinish(def, ms, prev, isBest) {
      this.finishInfo = { def, ms, prev, isBest };
      this.finishOpen = true;
      this.el.finishPanel.classList.remove('hidden');
      this.setModal('finish', true);
      this.renderFinish();
    },

    closeFinish() {
      this.finishOpen = false;
      this.el.finishPanel.classList.add('hidden');
      this.setModal('finish', false);
    },

    renderFinish() {
      const S = HR.STR[HR.lang];
      const f = this.finishInfo;
      if (!f) return;
      const g = this.g;
      let html = '<div class="fi-trail">' + f.def.emoji + ' ' + HR.esc(f.def.name[HR.lang]) + '</div>';
      html += '<div class="fi-time"><small>' + S.yourTime + '</small><b>' + fmtTime(f.ms) + '</b></div>';
      if (f.isBest) html += '<div class="fi-best good">🏆 ' + S.newBest + (f.prev ? ' <small>(' + S.prevBest + ' ' + fmtTime(f.prev) + ')</small>' : '') + '</div>';
      else html += '<div class="fi-best">' + S.best + ': ' + fmtTime(f.prev) + '</div>';
      const res = g.results[f.def.id] || [];
      if (g.net.inRoom && res.length) {
        html += '<div class="fi-lb"><div class="tp-label">' + S.leaderboard + '</div><ol>';
        for (const r of res) html += '<li' + (r.me ? ' class="me"' : '') + '><i style="background:' + r.color + '"></i><span>' + HR.esc(r.name) + '</span><b>' + fmtTime(r.ms) + '</b></li>';
        html += '</ol></div>';
      }
      this.el.fiBody.innerHTML = html;
      const can = g.canChooseMap();
      this.el.fiOther.classList.toggle('hidden', !can);
      this.el.fiRanch.classList.toggle('hidden', !can);
    },
  });
})(window.HR);
