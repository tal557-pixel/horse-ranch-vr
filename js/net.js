'use strict';
/* Horse Ranch 3D — online rooms for up to 4 players over public MQTT brokers.
   Topics under hr3d-ranch/v1/<CODE>/:
     room      retained, written by the host: roster, map, jump course
     p/<id>    retained presence (cleared by the broker's last-will when a player drops)
     s/<id>    player state, ~8 Hz
     e/<id>    events: hello / welcome / full / chat / knock / finish / bye                       */
(function (HR) {
  const PROTO = 1;
  const MAX_PLAYERS = 4;
  const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const BROKERS = [null, 'wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
  const COLORS = ['#e5533f', '#2e86de', '#2aa36a', '#f0b429'];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const randId = (n) => {
    let s = '';
    for (let i = 0; i < n; i++) s += 'abcdefghijkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 32)];
    return s;
  };
  HR.NET = { PROTO, MAX_PLAYERS, COLORS, BROKERS, ALPH };

  HR.Net = class {
    constructor(game) {
      this.g = game;
      this.client = null;
      this.broker = -1;
      this.code = null;
      this.base = '';
      this.id = null;
      this.inRoom = false;
      this.isHost = false;
      this.busy = false;
      this.room = null;
      this.players = new Map(); // id -> { id, slot, name, color, present }
      this.mySlot = 0;
      this.sendT = 0;
      this.idleT = 0;
      this.lastKey = '';
      this.waiter = null;
      this.status = '';
      this.statusKind = '';
      this.leaving = false;
      const S = HR.STR[HR.lang];
      this.name = String(HR.storage.get('netName', '') || S.defaultName + ' ' + (10 + Math.floor(Math.random() * 90))).slice(0, 16);
      this.server = HR.storage.get('netServer', 'auto') === 'custom' ? 'custom' : 'auto';
      this.customUrl = String(HR.storage.get('netUrl', '') || '');
    }

    myName() {
      return this.name;
    }

    myColor() {
      return COLORS[this.mySlot] || COLORS[0];
    }

    setName(n) {
      const v = String(n || '').replace(/\s+/g, ' ').trim().slice(0, 16);
      if (v) {
        this.name = v;
        HR.storage.set('netName', v);
      }
    }

    setServer(mode, url) {
      this.server = mode === 'custom' ? 'custom' : 'auto';
      this.customUrl = String(url || '').trim();
      HR.storage.set('netServer', this.server);
      HR.storage.set('netUrl', this.customUrl);
    }

    setStatus(text, kind) {
      this.status = text || '';
      this.statusKind = kind || '';
      this.g.hud.renderNet();
    }

    /** Broker indices to try when creating a room: custom server first when configured. */
    brokerOrder() {
      const list = [1, 2, 3];
      if (this.server === 'custom' && /^wss?:\/\//i.test(this.customUrl)) list.unshift(0);
      return list;
    }

    makeCode(b) {
      const firsts = [];
      for (let i = 0; i < ALPH.length; i++) if (i % 4 === b) firsts.push(ALPH[i]);
      let c = firsts[Math.floor(Math.random() * firsts.length)];
      for (let i = 0; i < 3; i++) c += ALPH[Math.floor(Math.random() * ALPH.length)];
      return c;
    }

    static parseCode(raw) {
      const c = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0').replace(/I/g, '1');
      if (c.length !== 4) return null;
      for (const ch of c) if (ALPH.indexOf(ch) < 0) return null;
      return c;
    }

    async connect(b, code) {
      const url = b === 0 ? this.customUrl : BROKERS[b];
      if (!url) throw new Error('no url');
      if (!this.id) this.id = randId(8);
      const base = 'hr3d-ranch/v1/' + code;
      const c = new HR.Mqtt(url, { clientId: 'hr3d_' + this.id + '_' + randId(4), keepalive: 30, will: { topic: base + '/p/' + this.id, payload: '', retain: true } });
      c.onmessage = (t, m, retained) => this.onMessage(t, m, retained);
      this.base = base;
      this.code = code;
      this.broker = b;
      this.client = c;
      await c.connect(7000);
      c.onclose = (why) => this.onClosed(c, why);
      c.subscribe(base + '/#');
      return c;
    }

    pub(sub, obj, retain) {
      if (!this.client) return false;
      return this.client.publish(this.base + '/' + sub, obj === null ? '' : JSON.stringify(obj), !!retain);
    }

    // ------------------------------------------------------------ create / join / leave
    async create() {
      if (this.busy || this.inRoom) return false;
      this.busy = true;
      const S = HR.STR[HR.lang];
      this.resetSession();
      this.setStatus(S.connecting, 'busy');
      for (const b of this.brokerOrder()) {
        const code = this.makeCode(b);
        try {
          await this.connect(b, code);
        } catch (e) {
          this.dropClient();
          continue;
        }
        this.isHost = true;
        this.inRoom = true;
        this.mySlot = 0;
        this.players.clear();
        this.room = { v: PROTO, app: HR.VERSION, host: this.id, map: this.g.mapId, crev: 1, course: this.g.ranchCourse.specs(), players: [{ id: this.id, slot: 0, name: this.name }] };
        this.publishRoom();
        this.publishPresence();
        this.busy = false;
        this.setStatus('', '');
        this.g.onNetJoined();
        return true;
      }
      this.busy = false;
      this.code = null;
      this.setStatus(S.netError, 'bad');
      return false;
    }

    async join(raw) {
      if (this.busy || this.inRoom) return false;
      const S = HR.STR[HR.lang];
      const code = HR.Net.parseCode(raw);
      if (!code) {
        this.setStatus(S.invalidCode, 'bad');
        return false;
      }
      const b = ALPH.indexOf(code[0]) % 4;
      if (b === 0 && !/^wss?:\/\//i.test(this.customUrl)) {
        this.setStatus(S.customNeeded, 'bad');
        return false;
      }
      this.busy = true;
      this.resetSession();
      this.setStatus(S.connecting, 'busy');
      try {
        await this.connect(b, code);
      } catch (e) {
        this.dropClient();
        this.busy = false;
        this.setStatus(S.netError, 'bad');
        return false;
      }
      this.setStatus(S.searching, 'busy');
      // retained room + presence messages arrive right after subscribing
      for (let i = 0; i < 16 && !(this.room && this.players.has(this.room.host)); i++) await sleep(150);
      await sleep(250);
      const room = this.room;
      const fail = (msg) => {
        this.dropClient();
        this.resetSession();
        this.busy = false;
        this.setStatus(msg, 'bad');
        return false;
      };
      if (!room || !room.host || !this.players.has(room.host)) return fail(S.roomNotFound);
      if (room.v !== PROTO) return fail(S.versionMismatch);
      if ((room.players || []).length >= MAX_PLAYERS) return fail(S.roomFull);
      // ask the host for a seat
      let answer = null;
      for (let attempt = 0; attempt < 3 && !answer; attempt++) {
        answer = await new Promise((resolve) => {
          this.waiter = resolve;
          this.sendEvent({ t: 'hello', name: this.name, v: PROTO });
          setTimeout(() => resolve(null), 2200);
        });
        this.waiter = null;
      }
      if (!answer) return fail(S.roomNotFound);
      if (answer.t === 'full') return fail(S.roomFull);
      if (answer.t === 'ver') return fail(S.versionMismatch);
      this.mySlot = answer.slot | 0;
      this.isHost = false;
      this.inRoom = true;
      this.publishPresence();
      this.busy = false;
      this.setStatus('', '');
      this.g.onNetJoined();
      if (this.room) this.applyRoom(null, this.room);
      return true;
    }

    leave() {
      if (!this.client && !this.inRoom) return;
      const c = this.client;
      if (c && this.inRoom) {
        this.leaving = true;
        this.sendEvent({ t: 'bye' });
        this.pub('p/' + this.id, null, true);
        const others = this.room ? (this.room.players || []).filter((p) => p.id !== this.id && this.players.has(p.id)) : [];
        if (this.isHost && !others.length) this.pub('room', null, true);
      }
      this.dropClient(true);
      const was = this.inRoom;
      this.resetSession();
      this.setStatus('', '');
      if (was) this.g.onNetLeft();
    }

    dropClient(graceful) {
      const c = this.client;
      this.client = null;
      if (c) {
        c.onclose = null;
        c.onmessage = null;
        if (graceful) c.end();
        else c.teardown('drop', true);
      }
    }

    resetSession() {
      this.inRoom = false;
      this.isHost = false;
      this.room = null;
      this.players.clear();
      this.waiter = null;
      this.lastKey = '';
      this.leaving = false;
      this.courseApplied = false;
    }

    async onClosed(c, why) {
      if (c !== this.client) return;
      this.client = null;
      if (!this.inRoom || this.leaving) return;
      const S = HR.STR[HR.lang];
      this.setStatus(S.reconnecting, 'busy');
      this.g.hud.toast(S.reconnecting, 2);
      for (let i = 0; i < 4 && this.inRoom; i++) {
        await sleep(800 + i * 1200);
        if (!this.inRoom) return;
        try {
          await this.connect(this.broker, this.code);
          this.publishPresence();
          if (this.isHost) this.publishRoom();
          this.setStatus('', '');
          return;
        } catch (e) {
          this.dropClient();
        }
      }
      if (!this.inRoom) return;
      this.resetSession();
      this.setStatus(S.disconnected, 'bad');
      this.g.hud.toast(S.disconnected, 3, 'bad');
      this.g.onNetLeft();
    }

    // ------------------------------------------------------------ outgoing
    publishRoom() {
      if (this.room) this.pub('room', this.room, true);
    }

    publishPresence() {
      this.pub('p/' + this.id, { name: this.name, slot: this.mySlot, v: PROTO, look: HR.lookCode(this.g.myLook) }, true);
    }

    sendEvent(e) {
      if (!this.client || (!this.inRoom && e.t !== 'hello')) return false;
      return this.pub('e/' + this.id, e, false);
    }

    setMap(mapId) {
      if (!this.inRoom || !this.isHost || !this.room) return;
      this.room.map = mapId;
      this.publishRoom();
    }

    updateCourse() {
      if (!this.inRoom || !this.isHost || !this.room) return;
      this.room.course = this.g.ranchCourse.specs();
      this.room.crev = (this.room.crev || 0) + 1;
      this.publishRoom();
    }

    /** Called every frame (also while paused): state at ~8 Hz, 1 Hz when idle. */
    update(dt) {
      if (!this.inRoom || !this.client || !this.client.connected) return;
      this.sendT -= dt;
      this.idleT += dt;
      if (this.sendT > 0) return;
      this.sendT = 0.125;
      const st = this.g.localNetState();
      const key = st.slice(1, 14).join(',');
      if (key !== this.lastKey || this.idleT > 1) {
        this.lastKey = key;
        this.idleT = 0;
        this.client.publish(this.base + '/s/' + this.id, JSON.stringify(st), false);
      }
    }

    // ------------------------------------------------------------ incoming
    onMessage(topic, text) {
      if (!topic.startsWith(this.base + '/')) return;
      const rest = topic.slice(this.base.length + 1);
      const slash = rest.indexOf('/');
      const kind = slash < 0 ? rest : rest.slice(0, slash);
      const from = slash < 0 ? null : rest.slice(slash + 1);
      let msg = null;
      if (text) {
        try {
          msg = JSON.parse(text);
        } catch (e) {
          return;
        }
      }
      if (kind === 'room') {
        const prev = this.room;
        this.room = msg && typeof msg === 'object' ? msg : null;
        if (this.inRoom && this.room) this.applyRoom(prev, this.room);
        return;
      }
      if (!from || from === this.id || !/^[a-z0-9]{4,12}$/.test(from)) return;
      if (kind === 'p') this.onPresence(from, msg);
      else if (kind === 's') {
        if (this.inRoom && Array.isArray(msg)) {
          const p = this.players.get(from);
          if (p) this.g.onRemoteState(from, msg, p);
        }
      } else if (kind === 'e' && msg && typeof msg === 'object') this.onEvent(from, msg);
    }

    onPresence(from, msg) {
      if (!msg) {
        this.handleLeave(from);
        return;
      }
      const slot = HR.clamp(msg.slot | 0, 0, MAX_PLAYERS - 1);
      const name = String(msg.name || '?').slice(0, 16);
      const look = HR.lookFrom(msg.look) ? msg.look : '';
      const known = this.players.get(from);
      this.players.set(from, { id: from, slot, name, color: COLORS[slot], present: true, look });
      if (!this.inRoom) return;
      if (!known) {
        // a player re-appearing after a reconnect: the host gives the seat back if there is room
        if (this.isHost && this.room && !(this.room.players || []).some((p) => p.id === from)) {
          if (this.room.players.length < MAX_PLAYERS && !this.room.players.some((p) => p.slot === slot)) {
            this.room.players.push({ id: from, slot, name });
            this.publishRoom();
          }
        }
        this.g.onPlayerJoined(this.players.get(from));
      } else if (known.name !== name) this.g.hud.renderNetBox();
    }

    onEvent(from, e) {
      const S = HR.STR[HR.lang];
      switch (e.t) {
        case 'hello': {
          if (!this.inRoom || !this.isHost || !this.room) return;
          if (e.v !== PROTO) {
            this.sendEvent({ t: 'ver', to: from });
            return;
          }
          const list = this.room.players;
          let seat = list.find((p) => p.id === from);
          if (!seat) {
            if (list.length >= MAX_PLAYERS) {
              this.sendEvent({ t: 'full', to: from });
              return;
            }
            let slot = 0;
            while (list.some((p) => p.slot === slot)) slot++;
            seat = { id: from, slot, name: String(e.name || '?').slice(0, 16) };
            list.push(seat);
            this.publishRoom();
          }
          this.sendEvent({ t: 'welcome', to: from, slot: seat.slot });
          return;
        }
        case 'welcome':
        case 'full':
        case 'ver':
          if (e.to === this.id && this.waiter) this.waiter(e);
          return;
        case 'bye':
          this.handleLeave(from);
          return;
        default:
          break;
      }
      if (!this.inRoom || !this.players.has(from)) return;
      const p = this.players.get(from);
      if (e.t === 'chat' && typeof e.m === 'string') this.g.onChat(p, e.m.slice(0, 120));
      else if (e.t === 'knock') this.g.onRemoteKnock(e);
      else if (e.t === 'finish' && typeof e.ms === 'number' && HR.trailById(e.trail)) this.g.onRemoteFinish(p, e);
      else if (e.t === 'emote') this.g.onChat(p, String(e.m || '').slice(0, 40));
      else if ((e.t === 'cres' || e.t === 'cabort' || (e.t === 'cstart' && this.room && this.room.host === from)) && this.g.onCompEvent) this.g.onCompEvent(p, e);
      void S;
    }

    handleLeave(id) {
      const p = this.players.get(id);
      this.players.delete(id);
      if (!this.inRoom) return;
      if (p) this.g.onPlayerLeft(p);
      if (!this.room) return;
      const wasHost = this.room.host === id;
      this.room.players = (this.room.players || []).filter((x) => x.id !== id);
      if (this.isHost) {
        this.publishRoom();
      } else if (wasHost) {
        // host migration: the remaining player with the lowest seat takes over
        const rest = this.room.players.filter((x) => x.id === this.id || this.players.has(x.id)).sort((a, b) => a.slot - b.slot);
        if (rest.length && rest[0].id === this.id) {
          this.isHost = true;
          this.room.host = this.id;
          this.room.map = this.g.mapId;
          this.room.course = this.g.ranchCourse.specs();
          this.room.crev = (this.room.crev || 0) + 1;
          this.publishRoom();
          this.g.hud.toast(HR.STR[HR.lang].nowHost, 2.6, 'good');
        }
      }
      this.g.hud.renderNetBox();
      this.g.hud.refreshMenu();
    }

    applyRoom(prev, r) {
      if (r.host === this.id) {
        if (!this.isHost) this.isHost = true;
      } else if (this.isHost) {
        // two hosts after a race: the lower seat keeps the room
        const other = (r.players || []).find((p) => p.id === r.host);
        if (other && other.slot < this.mySlot) this.isHost = false;
        else {
          this.publishRoom();
          return;
        }
      }
      if (!this.isHost) {
        if (r.map && r.map !== this.g.mapId && (r.map === 'ranch' || HR.trailById(r.map))) {
          if (r.map !== 'ranch') this.g.hud.toast(HR.STR[HR.lang].hostPicked + HR.trailById(r.map).name[HR.lang], 2.6);
          this.g.loadMap(r.map, true);
        }
        if (Array.isArray(r.course) && (!prev || prev.crev !== r.crev || !this.courseApplied)) {
          this.courseApplied = true;
          this.g.applyRoomCourse(r.course);
        }
      }
      // names / seats from the roster
      for (const s of r.players || []) {
        const p = this.players.get(s.id);
        if (p && p.slot !== s.slot) {
          p.slot = s.slot;
          p.color = COLORS[s.slot] || COLORS[0];
        }
        if (s.id === this.id && (s.slot | 0) !== this.mySlot) {
          this.mySlot = s.slot | 0;
          this.publishPresence();
        }
      }
      this.g.hud.renderNetBox();
      this.g.hud.refreshMenu();
    }

    /** Roster for the UI: me first, then by seat. */
    roster() {
      const out = [{ id: this.id, name: this.name, color: this.myColor(), me: true, host: this.isHost, slot: this.mySlot }];
      const hostId = this.room ? this.room.host : null;
      for (const p of this.players.values()) out.push({ id: p.id, name: p.name, color: p.color, me: false, host: p.id === hostId, slot: p.slot });
      out.sort((a, b) => (a.me ? -1 : b.me ? 1 : a.slot - b.slot));
      return out;
    }
  };
})(window.HR);
