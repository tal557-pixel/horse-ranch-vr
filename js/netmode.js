'use strict';
/* Horse Ranch 3D — online play glue: local state for the network, remote players, shared jump course,
   rails knocked by others, chat, finish times, and the online / chat panels. */
(function (HR) {
  const $ = (id) => document.getElementById(id);
  const r2 = (v) => Math.round(v * 100) / 100;
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const tackIndex = (id) => (id ? HR.TACK.findIndex((t) => t.id === id) : -1);
  const _circ = [{}, {}];

  // ================================================================= game side
  Object.assign(HR.Game.prototype, {
    initNet() {
      this.net = new HR.Net(this);
      this.remotes = new Map();
      this.ranchCourse.onChange = () => {
        if (this.net.inRoom && this.net.isHost) this.net.updateCourse();
      };
    },

    remoteList() {
      return this.remotes.values();
    },

    /** Compact state array sent ~8 times per second. */
    localNetState() {
      const now = Math.round(performance.now());
      if (this.mode === 'riding' && this.rider) {
        const h = this.rider, J = h.jump, B = h.balk;
        const flags = (h.vit.drinking ? 1 : 0) | (J ? 2 : 0) | (B && !B.runOut ? 4 : 0);
        return [now, this.mapId, 1, r2(h.pos.x), r2(h.pos.y), r2(h.pos.z), r3(h.yaw), r2(h.speed), h.gait, r2(h.steer), h.index, tackIndex(h.tack.saddle), tackIndex(h.tack.bridle), flags, J ? r2(J.t / J.T) : 0, r2(h.group.rotation.x), r2(h.group.rotation.z), B ? r2(B.t / B.dur) : 0];
      }
      const p = this.player;
      const moving = this.mode === 'foot' ? Math.hypot(p.vx, p.vz) : 0;
      return [now, this.mapId, 0, r2(p.x), r2(this.world.heightAt(p.x, p.z)), r2(p.z), r3(p.heading), r2(moving), 0, 0, -1, -1, -1, 0, 0, 0, 0, 0];
    },

    onRemoteState(id, arr, info) {
      let rp = this.remotes.get(id);
      if (!rp) {
        rp = new HR.RemotePlayer(this, info);
        this.remotes.set(id, rp);
      } else rp.setInfo(info);
      rp.push(arr, performance.now());
    },

    updateNetPlayers(dt) {
      if (!this.remotes.size) {
        for (const h of this.horses) if (h.hiddenByRemote) h.hiddenByRemote = false;
        return;
      }
      const now = performance.now();
      const taken = new Set();
      for (const rp of this.remotes.values()) {
        rp.update(dt, now);
        if (rp.visibleOnMap && rp.horseIdx >= 0) taken.add(rp.horseIdx);
      }
      for (const h of this.horses) {
        const hide = taken.has(h.index) && h !== this.rider && this.mapId === 'ranch';
        if (hide !== h.hiddenByRemote) {
          h.hiddenByRemote = hide;
          if (hide && this.target === h) {
            this.target = null;
            this.hud.setTarget(null, this.targetObs);
          }
        }
      }
    },

    pushFromRemotes(c) {
      if (!this.remotes.size || this.comp) return; // riders pass through each other in a competition
      for (const rp of this.remotes.values()) {
        const n = rp.circles(_circ);
        for (let i = 0; i < n; i++) {
          const o = _circ[i];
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
    },

    removeRemote(id) {
      const rp = this.remotes.get(id);
      if (!rp) return;
      rp.dispose();
      this.remotes.delete(id);
    },

    onPlayerJoined(p) {
      const S = HR.STR[HR.lang];
      this.hud.toast(p.name + ' ' + S.joined, 2.4, 'good');
      this.hud.addChatLine(null, '→ ' + p.name + ' ' + S.joined);
      this.hud.renderNetBox();
      this.hud.renderNet();
    },

    onPlayerLeft(p) {
      const S = HR.STR[HR.lang];
      this.removeRemote(p.id);
      this.hud.toast(p.name + ' ' + S.left, 2.4);
      this.hud.addChatLine(null, '← ' + p.name + ' ' + S.left);
      this.hud.renderNetBox();
      this.hud.renderNet();
    },

    onNetJoined() {
      this.hud.renderNet();
      this.hud.renderNetBox();
      this.hud.refreshMenu();
      this.hud.addChatLine(null, '🌐 ' + HR.STR[HR.lang].roomCode + ': ' + this.net.code);
    },

    onNetLeft() {
      for (const id of [...this.remotes.keys()]) this.removeRemote(id);
      for (const h of this.horses) h.hiddenByRemote = false;
      // back to the player's own saved jump course
      if (!this.ranchCourse.persist) {
        this.ranchCourse.persist = true;
        this.ranchCourse.load();
        this.ranchCourse.setVisible(this.mapId === 'ranch');
        this.refreshHitTargets();
      }
      this.hud.renderNet();
      this.hud.renderNetBox();
      this.hud.refreshMenu();
    },

    /** Guests mirror the host's jump course (kept out of their own saved course). */
    applyRoomCourse(specs) {
      this.ranchCourse.persist = false;
      if (this.ghost && this.mapId === 'ranch') this.hud.closeObstacle(false);
      this.ranchCourse.setSpecs(specs, false);
      this.ranchCourse.setVisible(this.mapId === 'ranch');
      if (this.mapId === 'ranch') {
        this.targetObs = null;
        this.refreshHitTargets();
      }
    },

    onKnock(ob, dirSign) {
      if (!this.net.inRoom || this.mapId !== 'ranch') return;
      const i = this.ranchCourse.list.indexOf(ob);
      if (i >= 0) this.net.sendEvent({ t: 'knock', i, d: dirSign });
    },

    onRemoteKnock(e) {
      if (this.mapId !== 'ranch') return;
      const ob = this.ranchCourse.list[e.i | 0];
      if (ob && !ob.knocked) {
        ob.knock(e.d > 0 ? 1 : -1, 1);
        if (this.camera.position.distanceTo(ob.group.position) < 40) this.audio.knock();
      }
    },

    onRemoteFinish(p, e) {
      const S = HR.STR[HR.lang];
      this.addResult(e.trail, { id: p.id, name: p.name, color: p.color, ms: e.ms, me: false });
      const def = HR.trailById(e.trail);
      this.hud.toast(p.name + ' ' + S.finishedIn + HR.fmtTime(e.ms) + (def ? ' · ' + def.emoji : ''), 3, 'good');
      this.hud.addChatLine(null, '🏁 ' + p.name + ' · ' + (def ? def.name[HR.lang] : '') + ' · ' + HR.fmtTime(e.ms));
    },

    onChat(p, text) {
      const rp = this.remotes.get(p.id);
      if (rp) rp.say(text);
      this.hud.addChatLine(p, text);
    },

    sendChat(text) {
      const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 120);
      if (!t || !this.net.inRoom) return;
      this.net.sendEvent({ t: 'chat', m: t });
      this.hud.addChatLine({ name: this.net.myName(), color: this.net.myColor(), me: true }, t);
    },
  });

  // ================================================================= HUD side
  Object.assign(HR.Hud.prototype, {
    initNetUi() {
      const E = this.el;
      for (const id of ['netPanel', 'npClose', 'npOut', 'npIn', 'npName', 'npCreate', 'npCode', 'npJoin', 'npUrl', 'npAuto', 'npCustom', 'npCodeShow', 'npPlayers', 'npLeave', 'npStatus', 'netBox', 'chatBtn', 'chatPanel', 'chQuick', 'chInput', 'chSend', 'chClose', 'chatLog']) E[id] = $(id);
      const g = this.g;
      const tap = (el, fn) =>
        el.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          g.audio.unlock();
          g.audio.click();
          fn();
        });
      tap(E.mOnline, () => {
        this.toggleMenu(false);
        this.openNet();
      });
      tap(E.npClose, () => this.closeNet());
      tap(E.netBox, () => this.openNet());
      tap(E.chatBtn, () => this.openChat());
      tap(E.chClose, () => this.closeChat());
      tap(E.npCreate, () => {
        this.saveNetFields();
        g.net.create();
      });
      const join = () => {
        this.saveNetFields();
        g.net.join(E.npCode.value);
      };
      tap(E.npJoin, join);
      tap(E.npLeave, () => g.net.leave());
      tap(E.chSend, () => this.sendChatInput());
      E.npCode.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') join();
      });
      E.npCode.addEventListener('input', () => {
        const v = E.npCode.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
        if (v !== E.npCode.value) E.npCode.value = v;
      });
      E.chInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') this.sendChatInput();
        if (e.key === 'Escape') this.closeChat();
      });
      for (const el of [E.npAuto, E.npCustom]) el.addEventListener('change', () => this.saveNetFields());
      E.npUrl.addEventListener('change', () => this.saveNetFields());
      E.npName.addEventListener('change', () => this.saveNetFields());
      ['netPanel', 'chatPanel'].forEach((id) => E[id].addEventListener('pointerdown', (e) => e.stopPropagation()));
      this.chatOpen = false;
      this.chatLines = [];
      this.chatTimer = 0;
    },

    applyNetLanguage() {
      this.renderNet();
      this.renderNetBox();
      this.renderQuick();
      this.el.chInput.placeholder = HR.STR[HR.lang].typeMessage;
      this.el.npCode.placeholder = HR.STR[HR.lang].codePh;
      this.el.npUrl.placeholder = HR.STR[HR.lang].customUrl;
    },

    saveNetFields() {
      const net = this.g.net, E = this.el;
      net.setName(E.npName.value);
      net.setServer(E.npCustom.checked ? 'custom' : 'auto', E.npUrl.value);
      E.npUrl.disabled = !E.npCustom.checked;
    },

    openNet() {
      if (this.g.mode === 'title') return;
      const net = this.g.net, E = this.el;
      E.npName.value = net.name;
      E.npAuto.checked = net.server !== 'custom';
      E.npCustom.checked = net.server === 'custom';
      E.npUrl.value = net.customUrl;
      E.npUrl.disabled = net.server !== 'custom';
      if (!net.busy && !net.inRoom && net.statusKind !== 'bad') net.status = '';
      E.netPanel.classList.remove('hidden');
      this.setModal('net', true);
      this.renderNet();
    },

    closeNet() {
      const a = document.activeElement;
      if (a && a.blur) a.blur();
      this.el.netPanel.classList.add('hidden');
      this.setModal('net', false);
    },

    renderNet() {
      const E = this.el;
      if (!E.npStatus) return;
      const net = this.g.net, S = HR.STR[HR.lang];
      E.npOut.classList.toggle('hidden', net.inRoom);
      E.npIn.classList.toggle('hidden', !net.inRoom);
      E.npCreate.disabled = E.npJoin.disabled = net.busy;
      E.npStatus.textContent = net.status;
      E.npStatus.className = net.statusKind;
      if (net.inRoom) {
        E.npCodeShow.textContent = net.code;
        E.npPlayers.innerHTML = net
          .roster()
          .map((p) => '<li><i style="background:' + p.color + '"></i><span>' + HR.esc(p.name) + '</span><small>' + [p.host ? S.host : '', p.me ? S.you : ''].filter(Boolean).join(' · ') + '</small></li>')
          .join('');
      }
    },

    renderNetBox() {
      const E = this.el;
      if (!E.netBox) return;
      const net = this.g.net;
      const on = net.inRoom;
      E.netBox.classList.toggle('hidden', !on);
      E.chatBtn.classList.toggle('hidden', !on);
      if (on) E.netBox.innerHTML = '<span class="dot"></span><b>' + HR.esc(net.code) + '</b><span>' + (net.players.size + 1) + '/' + HR.NET.MAX_PLAYERS + '</span>';
      if (!on && this.chatOpen) this.closeChat();
      if (!this.el.netPanel.classList.contains('hidden')) this.renderNet();
    },

    // ------------------------------------------------------------ chat
    renderQuick() {
      const E = this.el;
      E.chQuick.innerHTML = '';
      for (const q of HR.STR[HR.lang].quick) {
        const b = document.createElement('button');
        b.className = 'chipbtn';
        b.textContent = q;
        b.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.g.sendChat(q);
          this.closeChat();
        });
        E.chQuick.appendChild(b);
      }
    },

    openChat() {
      if (!this.g.net.inRoom || this.g.mode === 'title') return;
      this.chatOpen = true;
      this.el.chatPanel.classList.remove('hidden');
      this.g.input.setBlocked(true);
      this.g.armBack();
      this.chatLines.forEach((l) => (l.t = Math.max(l.t, 8)));
      this.renderChatLog();
    },

    closeChat() {
      this.chatOpen = false;
      const a = document.activeElement;
      if (a && a.blur) a.blur();
      this.el.chatPanel.classList.add('hidden');
      this.g.input.setBlocked(!this.el.menu.classList.contains('hidden') || this.modalPause || !!this.tackHorse || this.obsOpen);
    },

    sendChatInput() {
      const v = this.el.chInput.value;
      this.el.chInput.value = '';
      this.g.sendChat(v);
      this.closeChat();
    },

    addChatLine(p, text) {
      this.chatLines.push({ name: p ? p.name : '', color: p ? p.color : '', me: !!(p && p.me), text, t: 12 });
      if (this.chatLines.length > 6) this.chatLines.shift();
      this.renderChatLog();
    },

    renderChatLog() {
      const E = this.el;
      E.chatLog.innerHTML = this.chatLines
        .filter((l) => l.t > 0)
        .map((l) => '<div class="cl' + (l.name ? '' : ' sys') + '" style="opacity:' + HR.clamp(l.t, 0, 1).toFixed(2) + '">' + (l.name ? '<b style="color:' + l.color + '">' + HR.esc(l.name) + ':</b> ' : '') + HR.esc(l.text) + '</div>')
        .join('');
      this.chatTimer = 0.25;
    },

    tickChat(dt) {
      if (!this.chatLines.length) return;
      let changed = false;
      for (const l of this.chatLines) {
        if (l.t <= 0) continue;
        if (!this.chatOpen) l.t -= dt;
        if (l.t < 1.2) changed = true;
      }
      this.chatTimer -= dt;
      if (changed && this.chatTimer <= 0) this.renderChatLog();
    },
  });
})(window.HR);
