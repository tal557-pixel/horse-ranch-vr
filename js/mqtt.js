'use strict';
/* Horse Ranch 3D — minimal MQTT 3.1.1 client over WebSocket (QoS 0, retained messages, last will). */
(function (HR) {
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  const u16 = (n) => [(n >> 8) & 255, n & 255];
  const utf8 = (s) => {
    const b = enc.encode(s);
    return { len: b.length, bytes: b };
  };
  const remLen = (n) => {
    const out = [];
    do {
      let d = n % 128;
      n = Math.floor(n / 128);
      if (n > 0) d |= 128;
      out.push(d);
    } while (n > 0);
    return out;
  };
  /** Concatenate numbers / byte arrays into one Uint8Array. */
  const cat = (chunks) => {
    let len = 0;
    for (const c of chunks) len += typeof c === 'number' ? 1 : c.length;
    const out = new Uint8Array(len);
    let o = 0;
    for (const c of chunks) {
      if (typeof c === 'number') out[o++] = c;
      else {
        out.set(c, o);
        o += c.length;
      }
    }
    return out;
  };
  const packet = (first, body) => cat([first, Uint8Array.from(remLen(body.length)), body]);
  const str = (s) => {
    const u = utf8(s);
    return cat([Uint8Array.from(u16(u.len)), u.bytes]);
  };

  HR.Mqtt = class {
    /**
     * url: wss://host:port/path. opts: { clientId, keepalive (s), will: { topic, payload, retain } }
     * Events: onmessage(topic, text), onclose(reason).
     */
    constructor(url, opts) {
      this.url = url;
      this.opts = opts || {};
      this.clientId = this.opts.clientId || 'hr3d_' + Math.random().toString(36).slice(2, 12);
      this.keepalive = this.opts.keepalive || 30;
      this.ws = null;
      this.buf = new Uint8Array(0);
      this.connected = false;
      this.closed = false;
      this.packetId = 1;
      this.onmessage = null;
      this.onclose = null;
      this.lastRx = 0;
      this.timer = null;
      this.sent = 0;
      this.received = 0;
    }

    /** Resolves once the broker accepted the session (CONNACK 0). */
    connect(timeoutMs) {
      return new Promise((resolve, reject) => {
        let done = false;
        const fail = (why) => {
          if (done) return;
          done = true;
          this.teardown(why);
          reject(new Error(why));
        };
        const to = setTimeout(() => fail('timeout'), timeoutMs || 7000);
        let ws;
        try {
          ws = new WebSocket(this.url, ['mqtt']);
        } catch (e) {
          clearTimeout(to);
          fail('ws: ' + e.message);
          return;
        }
        this.ws = ws;
        ws.binaryType = 'arraybuffer';
        ws.onopen = () => {
          let f = 0x02; // clean session
          const w = this.opts.will;
          if (w) f |= 0x04 | (w.retain ? 0x20 : 0);
          const body = [str('MQTT'), 0x04, f, Uint8Array.from(u16(this.keepalive)), str(this.clientId)];
          if (w) {
            body.push(str(w.topic));
            const p = enc.encode(w.payload || '');
            body.push(Uint8Array.from(u16(p.length)), p);
          }
          this.raw(packet(0x10, cat(body)));
        };
        ws.onmessage = (ev) => {
          this.lastRx = performance.now();
          const data = new Uint8Array(ev.data);
          const merged = new Uint8Array(this.buf.length + data.length);
          merged.set(this.buf, 0);
          merged.set(data, this.buf.length);
          this.buf = merged;
          this.parse((type, flags, body) => {
            if (type === 2 && !done) {
              clearTimeout(to);
              if (body[1] !== 0) {
                fail('refused ' + body[1]);
                return;
              }
              done = true;
              this.connected = true;
              this.startPing();
              resolve(this);
            }
          });
        };
        ws.onerror = () => {
          clearTimeout(to);
          fail('ws error');
        };
        ws.onclose = (ev) => {
          clearTimeout(to);
          if (!done) fail('closed ' + ev.code);
          else this.teardown('closed ' + ev.code);
        };
      });
    }

    parse(onConnack) {
      let b = this.buf;
      for (;;) {
        if (b.length < 2) break;
        let mul = 1, len = 0, i = 1, byte;
        do {
          if (i >= b.length) return this.keep(b);
          byte = b[i++];
          len += (byte & 127) * mul;
          mul *= 128;
          if (i > 5) {
            this.teardown('bad packet');
            return;
          }
        } while (byte & 128);
        if (b.length < i + len) break;
        const type = b[0] >> 4, flags = b[0] & 15;
        const body = b.subarray(i, i + len);
        if (type === 2) onConnack(type, flags, body);
        else if (type === 3) this.onPublish(flags, body);
        // 9 SUBACK, 11 UNSUBACK, 13 PINGRESP: nothing to do (lastRx already updated)
        b = b.subarray(i + len);
      }
      this.keep(b);
    }

    keep(b) {
      this.buf = b.length ? b.slice() : new Uint8Array(0);
    }

    onPublish(flags, body) {
      const tl = (body[0] << 8) | body[1];
      const topic = dec.decode(body.subarray(2, 2 + tl));
      let o = 2 + tl;
      const qos = (flags >> 1) & 3;
      if (qos > 0) {
        const id = (body[o] << 8) | body[o + 1];
        o += 2;
        if (qos === 1) this.raw(Uint8Array.from([0x40, 2, (id >> 8) & 255, id & 255]));
      }
      this.received++;
      const text = dec.decode(body.subarray(o));
      if (this.onmessage) {
        try {
          this.onmessage(topic, text, !!(flags & 1));
        } catch (e) {
          console.error(e);
        }
      }
    }

    raw(bytes) {
      if (this.ws && this.ws.readyState === 1) {
        this.ws.send(bytes);
        this.sent++;
        return true;
      }
      return false;
    }

    publish(topic, text, retain) {
      if (!this.connected) return false;
      return this.raw(packet(0x30 | (retain ? 1 : 0), cat([str(topic), enc.encode(text || '')])));
    }

    subscribe(filter) {
      if (!this.connected) return false;
      const id = this.packetId++ & 0xffff || 1;
      return this.raw(packet(0x82, cat([Uint8Array.from(u16(id)), str(filter), 0])));
    }

    startPing() {
      this.lastRx = performance.now();
      this.timer = setInterval(() => {
        if (!this.connected) return;
        if (performance.now() - this.lastRx > this.keepalive * 1500) {
          this.teardown('timeout');
          return;
        }
        this.raw(Uint8Array.from([0xc0, 0]));
      }, Math.max(4000, this.keepalive * 400));
    }

    /** Graceful disconnect: the broker discards the last will. */
    end() {
      if (this.connected) this.raw(Uint8Array.from([0xe0, 0]));
      this.teardown('end', true);
    }

    teardown(reason, quiet) {
      if (this.closed) return;
      this.closed = true;
      this.connected = false;
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      const ws = this.ws;
      this.ws = null;
      if (ws) {
        ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
        try {
          ws.close();
        } catch (e) {
          /* already closed */
        }
      }
      if (!quiet && this.onclose) this.onclose(reason);
    }
  };
})(window.HR);
