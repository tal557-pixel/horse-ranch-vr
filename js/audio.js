'use strict';
/* Horse Ranch 3D — small procedural WebAudio sound set (hooves, drinking, gate, UI, birds) */
(function (HR) {
  HR.Audio = class {
    constructor() {
      this.ctx = null;
      this.enabled = HR.storage.get('sound', true);
      this.master = null;
      this.noise = null;
      this.birdTimer = 4;
    }

    /** Must be called from a user gesture. */
    unlock() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        return;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
      } catch (e) {
        this.ctx = null;
        return;
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = this.enabled ? 0.8 : 0;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noise = buf;
    }

    setEnabled(on) {
      this.enabled = on;
      HR.storage.set('sound', on);
      if (this.master) this.master.gain.setTargetAtTime(on ? 0.8 : 0, this.ctx.currentTime, 0.05);
    }

    suspend() {
      if (this.ctx && this.ctx.state === 'running') this.ctx.suspend();
    }

    resume() {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    }

    ready() {
      return this.ctx && this.enabled && this.ctx.state === 'running';
    }

    burst(freq, q, dur, vol, when) {
      const c = this.ctx;
      const t = when || c.currentTime;
      const src = c.createBufferSource();
      src.buffer = this.noise;
      const f = c.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = freq;
      f.Q.value = q;
      const g = c.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      src.connect(f).connect(g).connect(this.master);
      src.start(t, Math.random() * 0.5, dur + 0.05);
    }

    tone(freq, dur, vol, type, slideTo, when) {
      const c = this.ctx;
      const t = when || c.currentTime;
      const o = c.createOscillator();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      const g = c.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      o.connect(g).connect(this.master);
      o.start(t);
      o.stop(t + dur + 0.05);
    }

    /** Hoof strike. surface: 'sand' | 'hard' | 'grass' | 'snow' | 'water' | 'ice'. strength 0..1 */
    hoof(surface, strength) {
      if (!this.ready()) return;
      const s = HR.clamp(strength, 0.2, 1);
      if (surface === 'water') {
        this.burst(1300 + Math.random() * 900, 0.7, 0.16, 0.2 * s);
        this.burst(420, 0.9, 0.12, 0.14 * s);
        return;
      }
      if (surface === 'snow') {
        this.burst(2600 + Math.random() * 800, 0.6, 0.08, 0.1 * s);
        this.tone(90, 0.08, 0.12 * s, 'sine', 65);
        return;
      }
      if (surface === 'hard' || surface === 'ice') {
        this.burst(1800 + Math.random() * 500, 3, 0.05, 0.22 * s);
        this.tone(140, 0.07, 0.18 * s, 'sine', 90);
      } else if (surface === 'sand') {
        this.burst(500 + Math.random() * 200, 0.8, 0.09, 0.3 * s);
        this.tone(85, 0.09, 0.22 * s, 'sine', 60);
      } else {
        this.burst(700 + Math.random() * 300, 1, 0.07, 0.24 * s);
        this.tone(100, 0.08, 0.2 * s, 'sine', 70);
      }
    }

    footstep(surface) {
      if (!this.ready()) return;
      this.burst(surface === 'hard' ? 2400 : 900, 1.2, 0.05, 0.07);
    }

    drink() {
      if (!this.ready()) return;
      const t0 = this.ctx.currentTime;
      for (let i = 0; i < 6; i++) {
        const t = t0 + 0.25 + i * 0.45 + Math.random() * 0.08;
        this.tone(220 + Math.random() * 60, 0.12, 0.12, 'sine', 120, t);
        this.burst(900, 2, 0.08, 0.05, t);
      }
    }

    gate() {
      if (!this.ready()) return;
      const c = this.ctx;
      const src = c.createBufferSource();
      src.buffer = this.noise;
      const f = c.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = 6;
      f.frequency.setValueAtTime(600, c.currentTime);
      f.frequency.linearRampToValueAtTime(1100, c.currentTime + 0.6);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0, c.currentTime);
      g.gain.linearRampToValueAtTime(0.12, c.currentTime + 0.08);
      g.gain.linearRampToValueAtTime(0.0, c.currentTime + 0.65);
      src.connect(f).connect(g).connect(this.master);
      src.start(c.currentTime, 0, 0.7);
    }

    click() {
      if (!this.ready()) return;
      this.tone(880, 0.05, 0.06, 'triangle');
    }

    snort() {
      if (!this.ready()) return;
      this.burst(380, 0.6, 0.35, 0.18);
      this.burst(1200, 0.7, 0.25, 0.06, this.ctx.currentTime + 0.05);
    }

    /** Take-off: effort grunt + rush of air. */
    jump() {
      if (!this.ready()) return;
      this.burst(260, 0.6, 0.3, 0.22);
      this.tone(95, 0.18, 0.2, 'sine', 60);
      this.burst(1400, 0.5, 0.45, 0.05, this.ctx.currentTime + 0.05);
    }

    /** Landing thud (two pairs of hooves). */
    land(clean) {
      if (!this.ready()) return;
      const t = this.ctx.currentTime;
      this.tone(70, 0.22, 0.32, 'sine', 45, t);
      this.burst(420, 0.7, 0.18, 0.32, t);
      this.tone(80, 0.18, 0.26, 'sine', 50, t + 0.11);
      this.burst(520, 0.7, 0.15, 0.26, t + 0.11);
      if (clean) this.chime();
    }

    /** Wooden rail hitting the ground. */
    knock() {
      if (!this.ready()) return;
      const t = this.ctx.currentTime;
      this.tone(330, 0.12, 0.22, 'triangle', 250, t);
      this.burst(1600, 4, 0.06, 0.18, t);
      this.tone(210, 0.16, 0.2, 'triangle', 170, t + 0.32);
      this.burst(1100, 3, 0.08, 0.14, t + 0.32);
    }

    /** Refusal: hooves skidding + snort. */
    refuse() {
      if (!this.ready()) return;
      const c = this.ctx;
      const src = c.createBufferSource();
      src.buffer = this.noise;
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(1800, c.currentTime);
      f.frequency.linearRampToValueAtTime(500, c.currentTime + 0.5);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0, c.currentTime);
      g.gain.linearRampToValueAtTime(0.22, c.currentTime + 0.05);
      g.gain.linearRampToValueAtTime(0.0, c.currentTime + 0.55);
      src.connect(f).connect(g).connect(this.master);
      src.start(c.currentTime, 0, 0.6);
      setTimeout(() => this.snort(), 380);
    }

    chime() {
      if (!this.ready()) return;
      const t = this.ctx.currentTime;
      this.tone(660, 0.18, 0.08, 'triangle', null, t);
      this.tone(990, 0.25, 0.07, 'triangle', null, t + 0.12);
    }

    /** Dull thump of a hoof brushing a log. */
    thud() {
      if (!this.ready()) return;
      const t = this.ctx.currentTime;
      this.tone(110, 0.16, 0.28, 'sine', 70, t);
      this.burst(300, 0.8, 0.12, 0.2, t);
    }

    /** Looping background: 'birds' (chirps only), 'wind' or 'waves'. */
    setAmbient(kind) {
      this.ambientKind = kind;
      if (!this.ctx) return;
      if (this.amb && this.amb.kind === kind) return;
      if (this.amb) {
        const old = this.amb;
        old.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.4);
        setTimeout(() => {
          try {
            old.src.stop();
          } catch (e) {
            /* already stopped */
          }
        }, 1600);
        this.amb = null;
      }
      if (kind !== 'wind' && kind !== 'waves') return;
      const c = this.ctx;
      const src = c.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = kind === 'wind' ? 380 : 650;
      const gain = c.createGain();
      gain.gain.value = 0;
      src.connect(f).connect(gain).connect(this.master);
      src.start();
      this.amb = { kind, src, f, gain, t: 0 };
    }

    /** Ambient birdsong and the wind / surf loop; call every frame. */
    update(dt, outdoors, ambient) {
      if (!this.ready()) return;
      if (ambient && ambient !== this.ambientKind) this.setAmbient(ambient);
      else if (this.ambientKind && (!this.amb || this.amb.kind !== this.ambientKind) && (this.ambientKind === 'wind' || this.ambientKind === 'waves')) this.setAmbient(this.ambientKind);
      if (this.amb) {
        const A = this.amb;
        A.t += dt;
        const now = this.ctx.currentTime;
        if (A.kind === 'wind') {
          A.gain.gain.setTargetAtTime(0.05 + 0.035 * Math.sin(A.t * 0.37) + 0.02 * Math.sin(A.t * 1.13), now, 0.3);
          A.f.frequency.setTargetAtTime(330 + 120 * Math.sin(A.t * 0.21), now, 0.5);
        } else {
          const w = 0.5 + 0.5 * Math.sin(A.t * 0.95);
          A.gain.gain.setTargetAtTime(0.025 + 0.09 * w * w, now, 0.25);
          A.f.frequency.setTargetAtTime(420 + 520 * w, now, 0.3);
        }
      }
      if (ambient && ambient !== 'birds') return;
      this.birdTimer -= dt;
      if (this.birdTimer > 0) return;
      this.birdTimer = 3 + Math.random() * 7;
      const t0 = this.ctx.currentTime;
      const base = 2200 + Math.random() * 1500;
      const n = 2 + Math.floor(Math.random() * 4);
      const vol = outdoors ? 0.035 : 0.012;
      for (let i = 0; i < n; i++) {
        this.tone(base, 0.09, vol, 'sine', base * (1.15 + Math.random() * 0.3), t0 + i * 0.13);
      }
    }
  };
})(window.HR);
