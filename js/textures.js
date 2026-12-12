'use strict';
/* Horse Ranch 3D — procedural canvas textures (coats and environment) */
(function (HR) {
  const T = THREE;

  function hexRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

  /** Fill a size x size canvas pixel by pixel. fn(x, y, u, v) -> [r,g,b] (0-255). */
  function paint(size, fn) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    const img = g.createImageData(size, size);
    const d = img.data;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const rgb = fn(x, y, x / size, y / size);
        const i = (y * size + x) * 4;
        d[i] = rgb[0] < 0 ? 0 : rgb[0] > 255 ? 255 : rgb[0];
        d[i + 1] = rgb[1] < 0 ? 0 : rgb[1] > 255 ? 255 : rgb[1];
        d[i + 2] = rgb[2] < 0 ? 0 : rgb[2] > 255 ? 255 : rgb[2];
        d[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  function toTexture(canvas, repeat) {
    const t = new T.CanvasTexture(canvas);
    t.colorSpace = T.SRGBColorSpace;
    t.wrapS = t.wrapT = repeat === false ? T.ClampToEdgeWrapping : T.RepeatWrapping;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  }

  HR.Tex = {
    /** Horse coat atlas: pattern everywhere except a pure-white corner used by vertex-coloured parts. */
    coat(coatKey, seed) {
      const P = HR.COATS[coatKey];
      const base = hexRgb(P.base), second = hexRgb(P.second);
      const S = 256;
      const canvas = paint(S, (x, y, u, v) => {
        if (x >= S - 32 && y < 32) return [255, 255, 255];
        const broad = HR.fbm(u * 4, v * 4, seed, 3, 4);
        const hair = HR.vnoise(u * 96, v * 6, seed + 5, 96);
        let c = mul(base, 0.86 + broad * 0.24);
        c = mul(c, 0.95 + hair * 0.09);
        switch (coatKey) {
          case 'Pinto': {
            const n = HR.fbm(u * 3, v * 3, seed + 9, 3, 3);
            const m = HR.clamp((n - 0.5) * 14, 0, 1);
            c = mix(c, mul(second, 0.97 + hair * 0.03), m);
            break;
          }
          case 'Appaloosa': {
            const blanket = HR.clamp((HR.fbm(u * 2, v * 2, seed + 3, 2, 2) - 0.42) * 8, 0, 1);
            c = mix(c, second, blanket);
            const spot = HR.cell(u * 18, v * 18, seed, 18);
            const sm = 1 - HR.clamp((spot - 0.16) * 14, 0, 1);
            c = mix(c, mul(base, 0.75), sm * (0.35 + blanket * 0.65));
            break;
          }
          case 'DappleGrey': {
            const cell = HR.cell(u * 12, v * 12, seed, 12);
            const ring = HR.clamp((cell - 0.22) * 2.6, 0, 1);
            const light = mix(base, [255, 255, 255], 0.38);
            c = mul(mix(light, second, ring), 0.95 + hair * 0.08);
            break;
          }
          case 'Roan': {
            if (HR.hash2(x, y, seed) < 0.42) c = mix(c, second, 0.72);
            break;
          }
          case 'Dun': {
            // dorsal stripe along the top of every body part (top band of the coat UV region)
            const vv = 1 - v;
            const stripe = HR.clamp(1 - Math.abs(vv - 0.835) * 60, 0, 1);
            c = mix(c, second, stripe * 0.8);
            break;
          }
          default:
            break;
        }
        return c;
      });
      return toTexture(canvas);
    },

    grass(seed) {
      const S = 256;
      return toTexture(
        paint(S, (x, y, u, v) => {
          const n = HR.fbm(u * 8, v * 8, seed, 4, 8);
          const f = HR.hash2(x, y, seed + 3);
          let c = mix([70, 112, 46], [112, 150, 62], n);
          c = mul(c, 0.86 + f * 0.24);
          const patch = HR.fbm(u * 3, v * 3, seed + 11, 2, 3);
          if (patch > 0.62) c = mix(c, [128, 128, 70], (patch - 0.62) * 2);
          return c;
        })
      );
    },

    dirt(seed) {
      const S = 256;
      return toTexture(
        paint(S, (x, y, u, v) => {
          const n = HR.fbm(u * 10, v * 10, seed, 4, 10);
          const f = HR.hash2(x, y, seed + 2);
          let c = mix([118, 92, 62], [160, 128, 88], n);
          c = mul(c, 0.88 + f * 0.2);
          if (f > 0.985) c = [180, 170, 150];
          return c;
        })
      );
    },

    sand(seed) {
      const S = 256;
      return toTexture(
        paint(S, (x, y, u, v) => {
          const n = HR.fbm(u * 6, v * 6, seed, 4, 6);
          const f = HR.hash2(x, y, seed + 7);
          const hoof = HR.vnoise(u * 40, v * 40, seed + 1, 40);
          let c = mix([196, 168, 120], [222, 196, 150], n);
          c = mul(c, 0.9 + f * 0.16 - (hoof > 0.8 ? 0.06 : 0));
          return c;
        })
      );
    },

    wood(seed, tint) {
      const S = 256;
      const t = hexRgb(tint || '#8a5a34');
      return toTexture(
        paint(S, (x, y, u, v) => {
          const plank = Math.floor(u * 8);
          const pu = u * 8 - plank;
          const grain = HR.vnoise(u * 8 + plank * 3.1, v * 40, seed + plank, 0);
          const shade = 0.8 + HR.hash2(plank, 1, seed) * 0.3;
          let c = mul(t, shade * (0.85 + grain * 0.25));
          if (pu < 0.04 || pu > 0.97) c = mul(c, 0.45);
          const knot = HR.cell(u * 6, v * 6, seed + plank, 6);
          if (knot < 0.07) c = mul(c, 0.65);
          return c;
        })
      );
    },

    straw(seed) {
      const S = 256;
      return toTexture(
        paint(S, (x, y, u, v) => {
          const a = HR.vnoise(u * 64 + v * 20, v * 6, seed, 0);
          const b = HR.vnoise(u * 8, v * 70 + u * 15, seed + 4, 0);
          const f = HR.hash2(x, y, seed + 1);
          const s = Math.max(a, b);
          let c = mix([150, 118, 52], [232, 200, 120], s);
          return mul(c, 0.8 + f * 0.25);
        })
      );
    },

    concrete(seed) {
      const S = 256;
      return toTexture(
        paint(S, (x, y, u, v) => {
          const n = HR.fbm(u * 6, v * 6, seed, 4, 6);
          const f = HR.hash2(x, y, seed);
          const bx = Math.floor(u * 4), by = Math.floor(v * 4 + (bx % 2) * 0.5);
          const fu = u * 4 - bx, fv = v * 4 + (bx % 2) * 0.5 - by;
          let c = mul([150, 146, 138], 0.85 + n * 0.25 + f * 0.06 + HR.hash2(bx, by, seed) * 0.08);
          if (fu < 0.02 || fv < 0.02) c = mul(c, 0.6);
          return c;
        })
      );
    },

    roof(seed) {
      const S = 256;
      return toTexture(
        paint(S, (x, y, u, v) => {
          const row = Math.floor(v * 8);
          const off = (row % 2) * 0.5;
          const col = Math.floor(u * 6 + off);
          const fv = v * 8 - row;
          const n = HR.hash2(col, row, seed);
          let c = mul([128, 48, 38], 0.75 + n * 0.35);
          c = mul(c, 0.75 + fv * 0.35);
          const fu = u * 6 + off - col;
          if (fu < 0.03) c = mul(c, 0.55);
          return c;
        })
      );
    },

    /** Soft radial blob for fake contact shadows. */
    blob() {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d');
      const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
      gr.addColorStop(0, 'rgba(0,0,0,0.85)');
      gr.addColorStop(0.55, 'rgba(0,0,0,0.45)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 64, 64);
      const t = new T.CanvasTexture(c);
      t.colorSpace = T.SRGBColorSpace;
      return t;
    },

    /** Stall nameplate atlas: one row per horse, redrawn when the language changes. */
    nameplates(names) {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 512;
      const tex = new T.CanvasTexture(c);
      tex.colorSpace = T.SRGBColorSpace;
      tex.anisotropy = 4;
      tex.userData = { canvas: c };
      HR.Tex.drawNameplates(tex, names);
      return tex;
    },

    drawNameplates(tex, names) {
      const c = tex.userData.canvas;
      const g = c.getContext('2d');
      const rows = 10, rh = c.height / rows;
      for (let i = 0; i < rows; i++) {
        const y = i * rh;
        g.fillStyle = '#5b3a1f';
        g.fillRect(0, y, c.width, rh);
        g.fillStyle = '#7a5130';
        g.fillRect(4, y + 4, c.width - 8, rh - 8);
        g.strokeStyle = '#3a2412';
        g.lineWidth = 3;
        g.strokeRect(6, y + 6, c.width - 12, rh - 12);
        g.fillStyle = '#f6e7c8';
        g.font = 'bold 30px system-ui, "Segoe UI", Arial, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(names[i] || '', c.width / 2, y + rh / 2 + 1);
      }
      tex.needsUpdate = true;
    },
  };
})(window.HR);
