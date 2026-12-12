'use strict';
/* Horse Ranch 3D — unified input: floating joystick (left), swipe look (right), buttons, keyboard */
(function (HR) {
  const JOY_RADIUS = 60; // px, knob travel
  const JOY_ZONE = 0.45; // fraction of screen width used by the joystick

  HR.Input = class {
    constructor(touchEl, joyBase, joyKnob) {
      this.el = touchEl;
      this.joyBase = joyBase;
      this.joyKnob = joyKnob;
      this.joy = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
      this.look = { id: null, lx: 0, ly: 0 };
      this.lookAcc = { x: 0, y: 0 };
      this.keys = new Set();
      this.blocked = false;
      this.handlers = {};
      this.sensitivity = 1;

      const opts = { passive: false };
      touchEl.addEventListener('pointerdown', (e) => this.onDown(e), opts);
      touchEl.addEventListener('pointermove', (e) => this.onMove(e), opts);
      touchEl.addEventListener('pointerup', (e) => this.onUp(e), opts);
      touchEl.addEventListener('pointercancel', (e) => this.onUp(e), opts);
      touchEl.addEventListener('lostpointercapture', (e) => this.onUp(e), opts);
      window.addEventListener('keydown', (e) => this.onKey(e, true));
      window.addEventListener('keyup', (e) => this.onKey(e, false));
      window.addEventListener('blur', () => {
        this.keys.clear();
        this.resetTouches();
      });
      document.addEventListener('contextmenu', (e) => e.preventDefault());
      this.placeIdleJoystick();
      window.addEventListener('resize', () => this.placeIdleJoystick());
    }

    /** Register a callback for a named action: primary, secondary, gaitUp, gaitDown, menu. */
    on(name, fn) {
      this.handlers[name] = fn;
    }

    fire(name) {
      if (this.handlers[name]) this.handlers[name]();
    }

    /** Wire an HTML button to an action (fires on press for responsiveness). */
    bindButton(el, name) {
      el.addEventListener(
        'pointerdown',
        (e) => {
          e.preventDefault();
          e.stopPropagation();
          el.classList.add('pressed');
          this.fire(name);
        },
        { passive: false }
      );
      const up = () => el.classList.remove('pressed');
      el.addEventListener('pointerup', up);
      el.addEventListener('pointerleave', up);
      el.addEventListener('pointercancel', up);
    }

    setBlocked(b) {
      this.blocked = b;
      if (b) this.resetTouches();
    }

    resetTouches() {
      this.joy.id = null;
      this.joy.x = this.joy.y = 0;
      this.look.id = null;
      this.lookAcc.x = this.lookAcc.y = 0;
      this.placeIdleJoystick();
    }

    placeIdleJoystick() {
      if (this.joy.id !== null) return;
      const h = window.innerHeight;
      this.joyBase.style.left = 'calc(' + Math.round(Math.max(110, window.innerWidth * 0.14)) + 'px + env(safe-area-inset-left))';
      this.joyBase.style.top = Math.round(h - Math.max(110, h * 0.28)) + 'px';
      this.joyKnob.style.transform = 'translate(-50%, -50%)';
      this.joyBase.classList.remove('active');
    }

    onDown(e) {
      e.preventDefault();
      if (this.blocked) return;
      const x = e.clientX, y = e.clientY;
      if (x < window.innerWidth * JOY_ZONE && this.joy.id === null) {
        this.joy.id = e.pointerId;
        this.joy.ox = x;
        this.joy.oy = y;
        this.joy.x = this.joy.y = 0;
        this.joyBase.style.left = x + 'px';
        this.joyBase.style.top = y + 'px';
        this.joyBase.classList.add('active');
      } else if (this.look.id === null) {
        this.look.id = e.pointerId;
        this.look.lx = x;
        this.look.ly = y;
      } else {
        return;
      }
      try {
        this.el.setPointerCapture(e.pointerId);
      } catch (err) {
        /* capture is best-effort */
      }
    }

    onMove(e) {
      if (e.pointerId === this.joy.id) {
        e.preventDefault();
        let dx = e.clientX - this.joy.ox, dy = e.clientY - this.joy.oy;
        const d = Math.hypot(dx, dy);
        if (d > JOY_RADIUS) {
          dx = (dx / d) * JOY_RADIUS;
          dy = (dy / d) * JOY_RADIUS;
        }
        this.joyKnob.style.transform = 'translate(calc(-50% + ' + dx + 'px), calc(-50% + ' + dy + 'px))';
        let nx = dx / JOY_RADIUS, ny = -dy / JOY_RADIUS;
        const m = Math.hypot(nx, ny);
        const dead = 0.1;
        if (m < dead) nx = ny = 0;
        else {
          const k = (m - dead) / (1 - dead) / m;
          nx *= k;
          ny *= k;
        }
        this.joy.x = nx;
        this.joy.y = ny;
      } else if (e.pointerId === this.look.id) {
        e.preventDefault();
        this.lookAcc.x += e.clientX - this.look.lx;
        this.lookAcc.y += e.clientY - this.look.ly;
        this.look.lx = e.clientX;
        this.look.ly = e.clientY;
      }
    }

    onUp(e) {
      if (e.pointerId === this.joy.id) {
        this.joy.id = null;
        this.joy.x = this.joy.y = 0;
        this.placeIdleJoystick();
      }
      if (e.pointerId === this.look.id) this.look.id = null;
    }

    onKey(e, down) {
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        this.keys.delete(k);
        return;
      }
      if (down) {
        if (this.keys.has(k)) return;
        this.keys.add(k);
        if (e.key === 'Escape') this.fire('menu');
        if (this.blocked) return;
        if (k === 't') {
          e.preventDefault();
          this.fire('chat');
        } else if (k === 'e' || k === 'Enter' || k === ' ') this.fire('primary');
        else if (k === 'q') this.fire('secondary');
        else if (k === 'r' || k === '+' || k === '=' || k === 'Shift') this.fire('gaitUp');
        else if (k === 'f' || k === '-' || k === 'Control') this.fire('gaitDown');
        else if (k === 'c') this.fire('crop');
      } else {
        this.keys.delete(k);
      }
    }

    /** Movement vector, magnitude <= 1 (x = right/steer, y = forward). */
    get move() {
      if (this.blocked) return { x: 0, y: 0 };
      let x = this.joy.x, y = this.joy.y;
      const K = this.keys;
      if (K.has('w') || K.has('ArrowUp')) y += 1;
      if (K.has('s') || K.has('ArrowDown')) y -= 1;
      if (K.has('d') || K.has('ArrowRight')) x += 1;
      if (K.has('a') || K.has('ArrowLeft')) x -= 1;
      const m = Math.hypot(x, y);
      if (m > 1) {
        x /= m;
        y /= m;
      }
      return { x, y };
    }

    /** Look delta in degrees since last call (x = yaw right, y = pitch up). */
    consumeLook() {
      const w = Math.max(320, window.innerWidth);
      const k = (190 / w) * this.sensitivity;
      const out = { x: this.lookAcc.x * k, y: -this.lookAcc.y * k };
      this.lookAcc.x = this.lookAcc.y = 0;
      if (this.blocked) return { x: 0, y: 0 };
      return out;
    }
  };
})(window.HR);
