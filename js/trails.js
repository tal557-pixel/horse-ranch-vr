'use strict';
/* Horse Ranch 3D — trail rides: 10 themed maps with heightfield terrain, a carved riding path,
   water (lakes, fords, sea), vegetation, natural log jumps, water troughs and checkpoints. */
(function (HR) {
  const T = THREE;
  const V = HR.V;
  const smoothR = (a, b, v) => HR.smooth(HR.clamp((v - a) / (b - a), 0, 1));

  // ------------------------------------------------------------ catalogue
  const light = (sky, hor, low, fog, fogNear, fogFar, hemiSky, hemiGround, hemiInt, sun, sunInt, dir, extra) =>
    Object.assign({ sky: [sky, hor, low], fog: [fog, fogNear, fogFar], hemi: [hemiSky, hemiGround, hemiInt], sun: [sun, sunInt, dir], clouds: true, sunDisc: false }, extra || {});

  // photo-scanned ground per trail: terrain detail textures, path surface, sky tint, shrubs
  const PHOTO_THEME = {
    meadow: { a: 'leafy_grass', b: 'forrest_ground_01', path: 'dirt_floor', shrubs: 220 },
    pine: { a: 'forrest_ground_01', b: 'forest_floor', path: 'road_damaged_2', shrubs: 170 },
    canyon: { a: 'dirt_floor', b: 'road_damaged_2', detail: 0.7, path: 'dirt_floor', tint: '#fff0dc', shrubs: 50, shrubTint: '#d8c49a' },
    beach: { a: 'dirt_floor', detail: 0.45, path: 'dirt_floor', tint: '#f6fbff', shrubs: 40, shrubTint: '#c8c8a0' },
    mountain: { a: 'forrest_ground_01', b: 'dirt_floor', path: 'dirt_floor', shrubs: 110 },
    river: { a: 'leafy_grass', b: 'forrest_ground_01', path: 'road_damaged_2', shrubs: 200 },
    autumn: { a: 'forest_floor', b: 'forrest_ground_01', detail: 0.9, path: 'forest_floor', tint: '#ffecd6', shrubs: 190, shrubTint: '#e0b070' },
    snow: { a: 'dirt_floor', detail: 0.25, path: 'dirt_floor', shrubs: 0, noPano: true },
    vineyard: { a: 'forrest_ground_01', b: 'dirt_floor', path: 'dirt_floor', tint: '#ffe0bc', shrubs: 110 },
    savanna: { a: 'forrest_ground_01', b: 'dirt_floor', detail: 0.75, path: 'dirt_floor', tint: '#ffdcb4', shrubs: 80, shrubTint: '#d6c08a' },
    grove: { a: 'leafy_grass', b: 'forest_floor', path: 'forest_floor', shrubs: 240 },
    racetrack: { a: 'leafy_grass', b: 'forrest_ground_01', path: 'sand_02', pathDetail: 0.55, shrubs: 50 },
  };

  HR.TRAILS = [
    {
      grass: { base: '#58893a', tip: '#b4d26a', height: 1.0, density: 1 },
      id: 'meadow', emoji: '🌼', diff: 1, seed: 11, R: 165, shape: [0.15, 0.08, 0.05],
      name: { he: 'אחו הפרחים', en: 'Flower Meadow' },
      desc: { he: 'גבעות ירוקות רכות, פרחי בר ואגם קטן. מסלול קל ונעים.', en: 'Soft green hills, wildflowers and a little lake. Easy and relaxing.' },
      terrain: { kind: 'rolling', amp: 7, freq: 0.0055, base: 8, level: 0, lakes: [{ f: 0.31, r: 22, depth: 2.2 }] },
      colors: { ground: ['#5f9a3f', '#86b350'], rock: '#8a8378', shore: '#b9a77a', under: '#5d6b52', path: '#b39a6c', far: '#7aa070' },
      water: { color: '#3d8cc4', fresh: true },
      veg: [['oak', 70], ['birch', 35], ['bush', 140], ['flowers', 900], ['rock', 25]],
      logs: [0.5, 0.6], troughs: [0.78], thirstMul: 1, ambient: 'birds', hoof: 'grass',
      light: light('#4f8fdb', '#d7ecf8', '#b9cdb0', '#d9e8f1', 90, 430, '#d6e8ff', '#6e5e3e', 1.55, '#fff1d8', 2.1, [0.4, 1, 0.3]),
    },
    {
      grass: { base: '#3c5e28', tip: '#7f9a48', height: 0.9, density: 0.55 },
      id: 'pine', emoji: '🌲', diff: 2, seed: 23, R: 175, shape: [0.17, 0.1, 0.05],
      name: { he: 'יער האורנים', en: 'Pine Forest' },
      desc: { he: 'שביל מוצל בין אורנים גבוהים, גבעות ונחל לחצות במעבר מים.', en: 'A shady path among tall pines, hills and a stream to ford.' },
      terrain: { kind: 'rolling', amp: 13, freq: 0.0048, base: 15, level: 0, river: { w: 4, depth: 1.1, valley: 0.004, a1: 40, f1: 0.009, a2: 14, f2: 0.023, off: 25 } },
      colors: { ground: ['#3f6a32', '#5a7d3a'], rock: '#7a7468', shore: '#7c6e52', under: '#4a5244', path: '#8a6e4c', far: '#4d6b48' },
      water: { color: '#3a7f9e', fresh: true },
      veg: [['pine', 520], ['fern', 220], ['bush', 90], ['rock', 45]],
      logs: [0.5, 0.7, 0.6], troughs: [0.62], thirstMul: 1, ambient: 'birds', hoof: 'grass',
      light: light('#5d8fc4', '#cfe0e8', '#9fb39a', '#c3d4d6', 55, 320, '#cfe0ff', '#4d5a35', 1.4, '#fff0d0', 1.8, [0.3, 1, 0.5], { fx: { rays: 0.5, mist: [0.0055, 1, 6, 0.55], mistColor: '#c6d6d4' } }),
    },
    {
      id: 'canyon', emoji: '🏜️', diff: 2, seed: 37, R: 170, shape: [0.14, 0.09, 0.06],
      name: { he: 'קניון המדבר', en: 'Desert Canyon' },
      desc: { he: 'חול אדום, צוקים גבוהים ומעיין עם דקלים. חם וצמא – עצרו לשתות.', en: 'Red sand, towering cliffs and a palm-shaded spring. Hot and thirsty – stop to drink.' },
      terrain: { kind: 'canyon', amp: 3, freq: 0.006, base: 4, level: 0, wall: 24, lakes: [{ f: 0.55, r: 11, depth: 1.4, oasis: true }] },
      colors: { ground: ['#c9864f', '#dba066'], rock: '#a35a36', high: '#b8693e', shore: '#c8a070', under: '#6a5a44', path: '#e0b98a', far: '#c07a52' },
      water: { color: '#2f9aa8', fresh: true },
      veg: [['cactus', 90], ['redrock', 140], ['drybush', 70], ['palm', 10, 'oasis']],
      logs: [], troughs: [0.24], thirstMul: 1.6, ambient: 'wind', hoof: 'sand',
      light: light('#3d7fd0', '#f3d9b0', '#d8b088', '#ecd3ad', 80, 420, '#ffe7c4', '#8a5a3a', 1.6, '#ffe6b8', 2.5, [0.5, 1, 0.2], { clouds: false, fx: { scatter: 0.2, tintHi: '#fff6e6' } }),
    },
    {
      grass: { base: '#7f8048', tip: '#d6cf8a', height: 1.2, density: 0.3 },
      id: 'beach', emoji: '🏖️', diff: 1, seed: 41, R: 165, shape: [0.08, 0.05, 0.03],
      name: { he: 'חוף הים', en: 'Seaside Beach' },
      desc: { he: 'דהירה לאורך קו המים, דיונות ועצי דקל. מי הים מלוחים – יש שוקת בדרך.', en: 'Gallop along the waterline, dunes and palm trees. Sea water is salty – there is a trough on the way.' },
      terrain: { kind: 'beach', amp: 2.5, freq: 0.01, level: 0 },
      colors: { ground: ['#d8c38f', '#e6d4a2'], rock: '#9c8f7c', shore: '#efe2bd', under: '#b8a77a', path: '#c9b07c', far: '#93a88a', grass: '#8aa25a' },
      water: { color: '#2a8fc2', fresh: false, sea: true },
      veg: [['palm', 70], ['beachrock', 35], ['dunegrass', 300], ['umbrella', 5]],
      logs: [0.5, 0.6], troughs: [0.62], thirstMul: 1.1, ambient: 'waves', hoof: 'sand',
      light: light('#3a86e0', '#d8eefb', '#cfe3ee', '#d8ecf6', 100, 520, '#e0f0ff', '#b8a074', 1.6, '#fff6e2', 2.3, [0.6, 1, -0.2], { fx: { bloom: 0.65, clouds: 0.12 } }),
    },
    {
      grass: { base: '#4f6e34', tip: '#9aaa5a', height: 0.8, density: 0.75 },
      id: 'mountain', emoji: '🏔️', diff: 3, seed: 53, R: 175, shape: [0.15, 0.1, 0.05],
      name: { he: 'מעבר ההרים', en: 'Mountain Pass' },
      desc: { he: 'עליות תלולות, פסגות מושלגות ואוויר צלול. דורש סיבולת – שמרו כוח לעליות.', en: 'Steep climbs, snowy peaks and crisp air. Demands stamina – save energy for the climbs.' },
      terrain: { kind: 'mountain', amp: 16, freq: 0.004, base: 6, level: null, peak: 70, snowLine: 48 },
      colors: { ground: ['#6e8a4c', '#87985a'], rock: '#7d7a74', high: '#f2f4f6', path: '#9a8a70', far: '#8e9aaa' },
      veg: [['alpine', 230], ['rock', 160], ['bush', 60]],
      logs: [], troughs: [0.3, 0.72], thirstMul: 1, staminaMul: 0.8, ambient: 'wind', hoof: 'grass',
      light: light('#2f6fd0', '#d4e6f6', '#c8d6e2', '#d6e4f0', 120, 560, '#d8e8ff', '#5f6a4a', 1.5, '#ffffff', 2.3, [0.3, 1, 0.4]),
    },
    {
      grass: { base: '#58893a', tip: '#b4d26a', height: 1.1, density: 0.95 },
      id: 'river', emoji: '🏞️', diff: 2, seed: 61, R: 175, shape: [0.16, 0.08, 0.05],
      name: { he: 'עמק הנהר', en: 'River Valley' },
      desc: { he: 'נהר מתפתל, מעברי מים רדודים ועצי ערבה. אפשר לעצור ולשתות מהנהר.', en: 'A winding river, shallow fords and willow trees. You can stop and drink from the river.' },
      terrain: { kind: 'rolling', amp: 5, freq: 0.006, base: 9, level: 0, river: { w: 8, depth: 1.6, valley: 0.0011, a1: 30, f1: 0.011, a2: 15, f2: 0.027, off: 0 } },
      colors: { ground: ['#5c9442', '#7aa850'], rock: '#80796c', shore: '#a99c78', under: '#5d6a50', path: '#a2875e', far: '#6e9468' },
      water: { color: '#3a8bb8', fresh: true },
      veg: [['willow', 45], ['poplar', 60], ['reeds', 260], ['bush', 80], ['rock', 40]],
      logs: [0.6, 0.5], troughs: [0.8], thirstMul: 1, ambient: 'birds', hoof: 'grass',
      light: light('#4c8ad6', '#d8eaf4', '#b6cbb0', '#d4e6ee', 90, 440, '#d6e8ff', '#5e6a40', 1.5, '#fff3dc', 2.1, [-0.3, 1, 0.4], { fx: { mist: [0.006, 0.5, 5, 0.7] } }),
    },
    {
      grass: { base: '#6a5a2a', tip: '#b59a50', height: 0.8, density: 0.45 },
      id: 'autumn', emoji: '🍂', diff: 2, seed: 71, R: 170, shape: [0.17, 0.09, 0.06],
      name: { he: 'יער השלכת', en: 'Autumn Woods' },
      desc: { he: 'עצים בכתום, אדום וצהוב, שטיח עלים ובולי עץ לקפוץ מעליהם.', en: 'Orange, red and yellow trees, a carpet of leaves and logs to jump.' },
      terrain: { kind: 'rolling', amp: 10, freq: 0.005, base: 12, level: null },
      colors: { ground: ['#8a6a36', '#a07a3a'], rock: '#7a7266', path: '#6e5236', far: '#9a7a4a' },
      veg: [['autumn', 360], ['autumnbush', 90], ['leaves', 900], ['rock', 30]],
      logs: [0.5, 0.6, 0.7, 0.8], troughs: [0.45], thirstMul: 1, ambient: 'birds', hoof: 'grass',
      light: light('#5a86c8', '#f2dcb8', '#c8a878', '#e6d2b0', 70, 360, '#ffe6c8', '#6a4a2a', 1.45, '#ffd9a0', 2.2, [-0.6, 0.8, 0.3], { fx: { rays: 0.5, scatter: 0.2, saturation: 1.1, tintHi: '#fff4e2', mist: [0.005, 1, 6, 0.6], mistColor: '#e2d2ba' } }),
    },
    {
      id: 'snow', emoji: '❄️', diff: 2, seed: 83, R: 168, shape: [0.15, 0.09, 0.05],
      name: { he: 'השביל המושלג', en: 'Snowy Trail' },
      desc: { he: 'שלג לבן, אורנים מושלגים ואגם קפוא. קר וקסום.', en: 'White snow, snowy pines and a frozen lake. Cold and magical.' },
      terrain: { kind: 'rolling', amp: 9, freq: 0.005, base: 10, level: null, ice: { f: 0.5, r: 30 } },
      colors: { ground: ['#e7ecf2', '#f7f9fb'], rock: '#8d939a', path: '#c3c9d0', far: '#c4cfdb' },
      veg: [['snowpine', 360], ['snowrock', 40], ['snowman', 2]],
      logs: [0.5], troughs: [0.7], thirstMul: 0.8, ambient: 'wind', hoof: 'snow', snow: true,
      light: light('#9fb2c8', '#e4eaf0', '#dfe5ea', '#dfe6ec', 50, 300, '#eef3ff', '#9aa4ae', 1.7, '#f4f6ff', 1.4, [0.2, 1, 0.3], { clouds: false, fx: { bloom: 0.7, threshold: 0.95, saturation: 1.0, tintLo: '#eef4ff', rays: 0.15, mist: [0.006, 2, 9, 0.8], mistColor: '#e4eaf0' } }),
    },
    {
      grass: { base: '#76703a', tip: '#c8b870', height: 0.9, density: 0.6 },
      id: 'vineyard', emoji: '🍇', diff: 2, seed: 97, R: 170, shape: [0.14, 0.08, 0.05],
      name: { he: 'הכרמים', en: 'Vineyard Hills' },
      desc: { he: 'טרסות של גפנים, עצי זית וברושים באור שקיעה חמים.', en: 'Terraced vines, olive trees and cypresses in warm evening light.' },
      terrain: { kind: 'terraces', amp: 3, freq: 0.008, base: 4, level: null, step: 3, rise: 0.065 },
      colors: { ground: ['#a08a4e', '#b39a58'], rock: '#a39784', path: '#c4a578', far: '#8e9a6a' },
      veg: [['vines', 2300], ['olive', 70], ['cypress', 55], ['rock', 20]],
      logs: [], troughs: [0.4], thirstMul: 1.1, ambient: 'birds', hoof: 'grass',
      light: light('#6a8cc8', '#f6d8a8', '#d8b888', '#efd2a6', 80, 420, '#ffe2bc', '#6a5a3a', 1.4, '#ffc884', 2.4, [-0.9, 0.45, -0.3], { sunDisc: true, fx: { rays: 0.5, scatter: 0.24, bloom: 0.6, tintHi: '#fff2dc' } }),
    },
    {
      grass: { base: '#94763a', tip: '#ecc87a', height: 1.7, density: 1 },
      id: 'savanna', emoji: '🦒', diff: 1, seed: 109, R: 185, shape: [0.12, 0.08, 0.05],
      name: { he: 'הסוואנה', en: 'Golden Savanna' },
      desc: { he: 'מרחבים פתוחים של עשב זהוב, עצי שיטה ובריכת מים בשקיעה כתומה. מושלם לגאלופ.', en: 'Wide open golden grass, acacia trees and a waterhole at sunset. Perfect for galloping.' },
      terrain: { kind: 'rolling', amp: 2.5, freq: 0.004, base: 3.5, level: 0, lakes: [{ f: 0.7, r: 26, depth: 1.8 }] },
      colors: { ground: ['#c8a453', '#d9b865'], rock: '#9a7c5a', shore: '#a08458', under: '#6a5a3a', path: '#b08a58', far: '#b08a5a' },
      water: { color: '#4a8aa0', fresh: true },
      veg: [['acacia', 80], ['grasstuft', 700], ['termite', 22], ['rock', 25]],
      logs: [0.6], troughs: [0.36], thirstMul: 1.3, ambient: 'birds', hoof: 'grass',
      light: light('#4e6fb0', '#f8b878', '#e0a070', '#f2c28e', 90, 460, '#ffd8b0', '#7a5a3a', 1.35, '#ffb066', 2.5, [0.9, 0.35, 0.4], { sunDisc: true, fx: { rays: 0.55, scatter: 0.28, bloom: 0.65, tintHi: '#fff0d8', clouds: 0.12 } }),
    },
    // ---- special places (not in the trail list): free riding in a grove, and a flat racecourse
    {
      grass: { base: '#4f8236', tip: '#a8c860', height: 0.9, density: 0.85 },
      id: 'grove', special: 'free', emoji: '🌳', diff: 1, seed: 131, R: 115, shape: [0.22, 0.12, 0.07],
      name: { he: 'החורשה', en: 'The Grove' },
      desc: { he: 'חורשת אלונים ואורנים לרכיבה חופשית – בלי שעון ובלי מסלול קבוע. חפשו את 10 פרסות הזהב!', en: 'An oak and pine grove for free riding – no clock, no set route. Look for the 10 golden horseshoes!' },
      terrain: { kind: 'rolling', amp: 6, freq: 0.0065, base: 7, level: 0, lakes: [{ f: 0.42, r: 15, depth: 1.5 }] },
      colors: { ground: ['#5a9040', '#79a84c'], rock: '#8a8378', shore: '#b2a07a', under: '#5d6b52', path: '#9a7e58', far: '#6f9468' },
      water: { color: '#3d86b8', fresh: true },
      veg: [['groveoak', 330], ['grovepine', 150], ['bush', 170], ['fern', 160], ['flowers', 520], ['rock', 45]],
      treeCards: 0.45, logs: [], troughs: [0.75], noArches: true, thirstMul: 1, ambient: 'birds', hoof: 'grass', collect: 10,
      light: light('#4f8fdb', '#d7ecf8', '#b9cdb0', '#d9e8f1', 80, 400, '#d6e8ff', '#6e5e3e', 1.55, '#fff1d8', 2.1, [0.5, 1, 0.25], { fx: { rays: 0.5, mist: [0.006, 0.5, 5, 0.7], mistColor: '#cfdcd6' } }),
    },
    {
      grass: { base: '#558a38', tip: '#a8cc62', height: 0.75, density: 0.9 },
      id: 'racetrack', special: 'track', emoji: '🏟️', diff: 1, seed: 151, R: 150, shape: [0, 0, 0],
      oval: { straight: 230, radius: 78 }, pathHalf: 7.5,
      name: { he: 'מסלול המרוצים', en: 'The Racecourse' },
      desc: { he: 'מסלול אליפסה שטוח של כקילומטר, בלי מכשולים – רק מהירות. יציע קהל, עמודי מרחק וקו סיום.', en: 'A flat oval of about a kilometre with no obstacles – pure speed. Grandstand, distance poles and a finish post.' },
      terrain: { kind: 'rolling', amp: 0.8, freq: 0.004, base: 1, level: null },
      colors: { ground: ['#5f9a3f', '#6fa648'], rock: '#8a8378', path: '#c9a878', far: '#7aa070' },
      veg: [['oak', 45], ['poplar', 30], ['bush', 70], ['flowers', 220]],
      logs: [], troughs: [0.38], noArches: true, thirstMul: 1, staminaMul: 0.16, ambient: 'birds', hoof: 'sand',
      light: light('#4f8fdb', '#d7ecf8', '#b9cdb0', '#d9e8f1', 100, 460, '#d6e8ff', '#6e5e3e', 1.55, '#fff1d8', 2.2, [0.35, 1, -0.3]),
    },
  ];
  HR.trailById = (id) => HR.TRAILS.find((t) => t.id === id) || null;

  // ------------------------------------------------------------ path
  function makePath(def) {
    if (def.oval) {
      // racecourse: two straights and two half circles; index 0 = start of the home straight (heading +x)
      const L = def.oval.straight, R = def.oval.radius;
      const total = 2 * L + 2 * Math.PI * R;
      const n = Math.round(total / 2);
      const xs = new Float32Array(n), zs = new Float32Array(n);
      for (let j = 0; j < n; j++) {
        let s = (j / n) * total;
        if (s < L) {
          xs[j] = -L / 2 + s;
          zs[j] = -R;
        } else if ((s -= L) < Math.PI * R) {
          const a = -Math.PI / 2 + s / R;
          xs[j] = L / 2 + Math.cos(a) * R;
          zs[j] = Math.sin(a) * R;
        } else if ((s -= Math.PI * R) < L) {
          xs[j] = L / 2 - s;
          zs[j] = R;
        } else {
          s -= L;
          const a = Math.PI / 2 + s / R;
          xs[j] = -L / 2 + Math.cos(a) * R;
          zs[j] = Math.sin(a) * R;
        }
      }
      return { xs, zs, n, len: total, step: total / n, cx: 0 };
    }
    const rnd = HR.rng(def.seed * 7 + 3);
    const a1 = rnd() * 6.28, a2 = rnd() * 6.28, a3 = rnd() * 6.28;
    const k = def.shape;
    const cx = def.terrain.kind === 'beach' ? -40 : 0;
    const N = 900;
    const raw = [];
    for (let i = 0; i < N; i++) {
      const th = (i / N) * Math.PI * 2;
      const r = def.R * (1 + k[0] * Math.sin(2 * th + a1) + k[1] * Math.sin(3 * th + a2) + k[2] * Math.sin(5 * th + a3));
      raw.push([cx + Math.cos(th) * r, Math.sin(th) * r]);
    }
    const cum = [0];
    for (let i = 1; i <= N; i++) {
      const a = raw[i - 1], b = raw[i % N];
      cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    const total = cum[N];
    const n = Math.round(total / 2);
    const xs = new Float32Array(n), zs = new Float32Array(n);
    let seg = 0;
    for (let j = 0; j < n; j++) {
      const s = (j / n) * total;
      while (cum[seg + 1] < s) seg++;
      const t = (s - cum[seg]) / (cum[seg + 1] - cum[seg]);
      const a = raw[seg], b = raw[(seg + 1) % N];
      xs[j] = a[0] + (b[0] - a[0]) * t;
      zs[j] = a[1] + (b[1] - a[1]) * t;
    }
    return { xs, zs, n, len: total, step: total / n, cx };
  }

  function tangent(path, i) {
    const n = path.n;
    i = ((i % n) + n) % n;
    const a = (i - 1 + n) % n, b = (i + 1) % n;
    const tx = path.xs[b] - path.xs[a], tz = path.zs[b] - path.zs[a];
    const l = Math.hypot(tx, tz) || 1;
    return { tx: tx / l, tz: tz / l, nx: -tz / l, nz: tx / l };
  }

  /** Spatial hash of path segments for nearest-point queries within maxD. */
  class PathIndex {
    constructor(path, maxD, cell) {
      this.p = path;
      this.cell = cell;
      this.maxD = maxD;
      this.map = new Map();
      const n = path.n;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const x0 = Math.min(path.xs[i], path.xs[j]) - maxD, x1 = Math.max(path.xs[i], path.xs[j]) + maxD;
        const z0 = Math.min(path.zs[i], path.zs[j]) - maxD, z1 = Math.max(path.zs[i], path.zs[j]) + maxD;
        for (let cx = Math.floor(x0 / cell); cx <= Math.floor(x1 / cell); cx++) {
          for (let cz = Math.floor(z0 / cell); cz <= Math.floor(z1 / cell); cz++) {
            const k = this.key(cx, cz);
            let list = this.map.get(k);
            if (!list) this.map.set(k, (list = []));
            list.push(i);
          }
        }
      }
    }
    key(cx, cz) {
      return (cx + 4096) * 8192 + (cz + 4096);
    }
    /** {d, i, t} of the nearest path point within maxD, or null. */
    nearest(x, z) {
      const list = this.map.get(this.key(Math.floor(x / this.cell), Math.floor(z / this.cell)));
      if (!list) return null;
      const p = this.p, n = p.n;
      let best = this.maxD, bi = -1, bt = 0;
      for (let k = 0; k < list.length; k++) {
        const i = list[k], j = (i + 1) % n;
        const ax = p.xs[i], az = p.zs[i];
        const dx = p.xs[j] - ax, dz = p.zs[j] - az;
        const L2 = dx * dx + dz * dz || 1e-6;
        let t = ((x - ax) * dx + (z - az) * dz) / L2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = ax + dx * t - x, ez = az + dz * t - z;
        const d = Math.sqrt(ex * ex + ez * ez);
        if (d < best) {
          best = d;
          bi = i;
          bt = t;
        }
      }
      return bi < 0 ? null : { d: best, i: bi, t: bt };
    }
  }

  // ------------------------------------------------------------ terrain
  function riverCentre(R, x) {
    return R.off + R.a1 * Math.sin(x * R.f1 + 1.3) + R.a2 * Math.sin(x * R.f2 + 0.4);
  }

  /** Natural terrain before the riding path is carved in (no lakes – those are shaped afterwards). */
  function buildBase(def, wallIdx, features) {
    const t = def.terrain, seed = def.seed;
    const nz = (x, z, f, oct) => HR.fbm(x * f + 517.3, z * f + 211.7, seed, oct);
    const ridge = (x, z, f) => {
      const v = 1 - Math.abs(2 * HR.fbm(x * f + 91.1, z * f + 33.3, seed + 5, 4) - 1);
      return v * v;
    };
    const level = t.level === null || t.level === undefined ? null : t.level;
    return (x, z) => {
      let h;
      switch (t.kind) {
        case 'canyon': {
          const q = wallIdx.nearest(x, z);
          let d = q ? q.d : wallIdx.maxD;
          for (const L of features.lakes) d -= 22 * Math.exp(-((x - L.x) ** 2 + (z - L.z) ** 2) / (2 * 26 * 26));
          const wallK = smoothR(9, 30, d);
          const strata = Math.floor((nz(x, z, 0.03, 2) * t.wall * 1.2) / 3) * 3;
          h = t.base + (nz(x, z, t.freq, 3) - 0.5) * 2 * t.amp + wallK * (t.wall * (0.75 + 0.5 * nz(x, z, 0.012, 2)) + strata * 0.4);
          break;
        }
        case 'beach': {
          const inland = features.coast(z) - x;
          if (inland >= 0) {
            const dunes = (nz(x, z, t.freq, 3) - 0.5) * 2 * t.amp * smoothR(18, 55, inland) + Math.max(0, nz(x, z, t.freq * 0.5, 2) - 0.45) * 10 * smoothR(60, 160, inland);
            h = 0.7 + inland * 0.035 + dunes;
          } else {
            h = 0.7 + inland * 0.09;
          }
          h = Math.max(h, -7);
          break;
        }
        case 'mountain': {
          const rc = Math.hypot(x, z);
          h = t.base + t.peak * Math.exp(-((rc / 165) ** 2)) + t.amp * ridge(x, z, t.freq) * 2.2 + 70 * smoothR(def.R + 70, def.R + 230, rc) * (0.6 + 0.6 * ridge(x, z, 0.006));
          break;
        }
        case 'terraces': {
          const h0 = t.base + (z + 330) * t.rise + (nz(x, z, t.freq, 3) - 0.5) * 2 * t.amp;
          const q = h0 / t.step;
          const fl = Math.floor(q);
          h = (fl + smoothR(0.8, 1.0, q - fl)) * t.step;
          break;
        }
        default:
          h = t.base + (nz(x, z, t.freq, 4) - 0.5) * 2 * t.amp + (nz(x, z, t.freq * 5, 2) - 0.5) * 1.2;
      }
      if (t.river) {
        const R = t.river;
        const dr = Math.abs(z - riverCentre(R, x));
        const valley = level + 1.2 + R.valley * dr * dr + (nz(x, z, 0.02, 2) - 0.5) * 1.5;
        h = Math.min(h, valley);
        h = HR.lerp(level - R.depth, h, smoothR(R.w * 0.55, R.w * 1.6, dr));
      }
      if (features.ice) {
        const I = features.ice;
        const d = Math.hypot(x - I.x, z - I.z);
        if (d < I.r + 14) h = HR.lerp(I.level, h, smoothR(I.r, I.r + 14, d));
      }
      return h;
    };
  }

  // ------------------------------------------------------------ shared unit geometry for vegetation
  const GC = new Map();
  const G = (key, make) => {
    let g = GC.get(key);
    if (!g) GC.set(key, (g = make()));
    return g;
  };
  const U = {
    cyl: (rt, rb, h, seg) => ({ g: G('cyl' + seg + '_' + (rt / rb).toFixed(2), () => new T.CylinderGeometry(rt / rb, 1, 1, seg)), s: V(rb, h, rb) }),
    cone: (r, h, seg) => ({ g: G('cone' + seg, () => new T.ConeGeometry(1, 1, seg)), s: V(r, h, r) }),
    coneB: (r, h, seg) => ({ g: G('coneB' + seg, () => new T.ConeGeometry(1, 1, seg).translate(0, 0.5, 0)), s: V(r, h, r) }),
    ico: (r) => ({ g: G('ico', () => new T.IcosahedronGeometry(1, 0)), s: V(r, r, r) }),
    dode: (r) => ({ g: G('dode', () => new T.DodecahedronGeometry(1, 0)), s: V(r, r, r) }),
    oct: (r) => ({ g: G('oct', () => new T.OctahedronGeometry(1, 0)), s: V(r, r, r) }),
    tet: (r) => ({ g: G('tet', () => new T.TetrahedronGeometry(1, 0)), s: V(r, r, r) }),
    sph: (r, w, hs) => ({ g: G('sph' + w + '_' + hs, () => new T.SphereGeometry(1, w, hs)), s: V(r, r, r) }),
    dome: (r, w, hs) => ({ g: G('dome' + w + '_' + hs, () => new T.SphereGeometry(1, w, hs, 0, Math.PI * 2, 0, Math.PI / 2)), s: V(r, r, r) }),
    box: (x, y, z) => ({ g: G('box', () => new T.BoxGeometry(1, 1, 1)), s: V(x, y, z) }),
    leaf: () => ({ g: G('leaf', () => new T.PlaneGeometry(0.4, 0.3).rotateX(-Math.PI / 2)), s: V(1, 1, 1) }),
  };
  const UP = HR.UP;

  function add(p, gs, pos, color, q, extra) {
    const s = gs.s.clone();
    if (extra) s.multiply(extra);
    p.push({ geo: gs.g, matrix: HR.trs(pos, q || null, s), color: typeof color === 'string' ? HR.col(color) : color, uv: 'raw' });
  }
  const yawQ = (a) => HR.eulerQ(0, a, 0);
  let LEAF = null; // foliage collector of the trail being built
  let BARK = null; // bark (trunks and branches) collector of the trail being built
  const TREE = { cardsMul: 0.55 };
  const shade = (hex, k) => HR.col(hex).multiplyScalar(k);
  const pick = (r, list) => list[Math.floor(r() * list.length) % list.length];

  /** Canopy radius and height (per unit size) of the trees: the shade they throw on the ground far from the camera. */
  const CANOPY = {
    oak: [3.5, 4.2], groveoak: [4.3, 4.2], grovepine: [3.2, 6], birch: [1.7, 5], pine: [1.9, 3.5], alpine: [1.6, 3.5], snowpine: [1.9, 3.5], palm: [2.0, 5.8],
    cactus: [0.5, 1.6], acacia: [4.2, 4], olive: [2.5, 2.4], cypress: [0.9, 3.8], willow: [3.0, 3.6], poplar: [1.6, 5.4], autumn: [3.3, 4.2],
  };

  /** Each builder adds parts and returns its collision radius (0 = walk-through). */
  const VEG = {
    oak(p, x, y, z, s, r) {
      return HR.Trees.broadleaf(BARK, LEAF, x, y, z, s, r, 'oak', TREE) + 0.05;
    },
    groveoak(p, x, y, z, s, r) {
      return HR.Trees.broadleaf(BARK, LEAF, x, y, z, s * 1.1, r, 'groveoak', TREE) + 0.05;
    },
    grovepine(p, x, y, z, s, r) {
      return HR.Trees.umbrellaPine(BARK, LEAF, x, y, z, s, r) + 0.05;
    },
    birch(p, x, y, z, s, r) {
      add(p, U.cyl(0.1 * s, 0.17 * s, 5.4 * s, 7), V(x, y + 2.7 * s, z), '#e2ddd2');
      const tint = HR.col('#8fbf55');
      LEAF.ball(V(x, y + 5.0 * s, z), 1.5 * s, 2.1 * s, 16, tint, r);
      LEAF.ball(V(x + 0.4 * s, y + 6.0 * s, z), 1.0 * s, 1.2 * s, 7, tint, r);
      return 0.2 * s;
    },
    pine(p, x, y, z, s, r, snow, narrow) {
      const g = narrow ? '#4a7058' : pick(r, ['#3a6a44', '#447548', '#365f3c']);
      HR.Trees.conifer(BARK, LEAF, x, y, z, s, r, { h: 7.6, radius: narrow ? 1.8 : 2.3, tint: HR.col(g), snow: snow ? 0.85 : 0, narrow });
      return 0.25 * s;
    },
    palm(p, x, y, z, s, r) {
      const lean = r() * Math.PI * 2, tilt = 0.12 + r() * 0.12;
      let px = x, py = y, pz = z;
      const dir = V(0, 1, 0);
      for (let i = 0; i < 6; i++) {
        const seg = 1.0 * s;
        const a = tilt * (i / 5);
        const dx = Math.sin(lean) * Math.sin(a) * seg, dz = Math.cos(lean) * Math.sin(a) * seg, dy = Math.cos(a) * seg;
        dir.set(dx, dy, dz).normalize();
        add(p, U.cyl(0.15 * s, 0.2 * s, seg * 1.05, 6), V(px + dx / 2, py + dy / 2, pz + dz / 2), i % 2 ? '#8a6a44' : '#7a5c3a', new T.Quaternion().setFromUnitVectors(UP, dir));
        px += dx;
        py += dy;
        pz += dz;
      }
      LEAF.palm(V(px, py, pz), 2.6 * s, HR.col('#6e9a44'), r);
      add(p, U.sph(0.16 * s, 6, 4), V(px + 0.15 * s, py - 0.15 * s, pz), '#6a4a2a');
      return 0.2 * s;
    },
    cactus(p, x, y, z, s, r) {
      const g = shade('#4e7a3a', 0.9 + r() * 0.2);
      add(p, U.cyl(0.26 * s, 0.3 * s, 3.2 * s, 8), V(x, y + 1.6 * s, z), g);
      add(p, U.dome(0.26 * s, 8, 3), V(x, y + 3.2 * s, z), g);
      for (const side of [1, -1]) {
        const hy = (1.2 + r() * 0.8) * s;
        add(p, U.cyl(0.16 * s, 0.16 * s, 0.7 * s, 6), V(x + side * 0.45 * s, y + hy, z), g, HR.eulerQ(0, 0, Math.PI / 2));
        add(p, U.cyl(0.16 * s, 0.16 * s, 1.0 * s, 6), V(x + side * 0.8 * s, y + hy + 0.5 * s, z), g);
      }
      return 0.3 * s;
    },
    acacia(p, x, y, z, s, r) {
      return HR.Trees.broadleaf(BARK, LEAF, x, y, z, s, r, 'acacia', TREE);
    },
    olive(p, x, y, z, s, r) {
      return HR.Trees.broadleaf(BARK, LEAF, x, y, z, s, r, 'olive', TREE) + 0.05;
    },
    cypress(p, x, y, z, s, r) {
      HR.Trees.conifer(BARK, LEAF, x, y, z, s, r, { h: 7.8, radius: 1.0, skirt: 0.3, tint: HR.col('#3e5c38'), narrow: true, r: 0.16 });
      return 0.3 * s;
    },
    willow(p, x, y, z, s, r) {
      return HR.Trees.broadleaf(BARK, LEAF, x, y, z, s, r, 'willow', TREE) + 0.05;
    },
    poplar(p, x, y, z, s, r) {
      return HR.Trees.broadleaf(BARK, LEAF, x, y, z, s, r, 'poplar', TREE);
    },
    autumn(p, x, y, z, s, r) {
      return HR.Trees.broadleaf(BARK, LEAF, x, y, z, s, r, 'autumn', TREE) + 0.05;
    },
    bush(p, x, y, z, s, r, color) {
      LEAF.ball(V(x, y + 0.55 * s, z), 0.95 * s, 0.6 * s, 6, HR.col(color || '#5f8a40').multiplyScalar(0.85 + r() * 0.3), r);
      return 0;
    },
    rock(p, x, y, z, s, r, color) {
      add(p, U.dode(0.7 * s), V(x, y + 0.25 * s, z), shade(color || '#8b8780', 0.8 + r() * 0.35), HR.eulerQ(r() * 3, r() * 3, r() * 3), V(1 + r() * 0.6, 0.6 + r() * 0.5, 1 + r() * 0.5));
      return s > 1.2 ? 0.75 * s : 0;
    },
    redrock(p, x, y, z, s, r) {
      if (r() < 0.35) {
        const h = 3 + r() * 6;
        add(p, U.cyl(0.7 * s, 1.1 * s, h * s, 7), V(x, y + (h * s) / 2, z), shade('#b0603a', 0.85 + r() * 0.3));
        add(p, U.cyl(1.3 * s, 0.9 * s, 0.7 * s, 7), V(x, y + h * s + 0.3 * s, z), shade('#9a4e30', 1));
        return 1.1 * s;
      }
      return VEG.rock(p, x, y, z, s * 1.6, r, '#a8603e');
    },
    snowrock(p, x, y, z, s, r) {
      VEG.rock(p, x, y, z, s, r, '#80868e');
      add(p, U.dode(0.62 * s), V(x, y + 0.42 * s, z), '#f3f6f9', HR.eulerQ(r(), r(), 0), V(1.1, 0.35, 1));
      return s > 1.2 ? 0.75 * s : 0;
    },
    beachrock(p, x, y, z, s, r) {
      return VEG.rock(p, x, y, z, s * 1.3, r, '#6f6a62');
    },
    flowers(p, x, y, z, s, r) {
      const c = pick(r, ['#f2d24b', '#e8578d', '#ffffff', '#9b6be0', '#f08a3a', '#e03a3a']);
      for (let k = 0; k < 4; k++) add(p, U.tet(0.09), V(x + (r() - 0.5) * 1.1, y + 0.12 + r() * 0.08, z + (r() - 0.5) * 1.1), c, HR.eulerQ(r() * 3, r() * 3, 0));
      return 0;
    },
    fern(p, x, y, z, s, r) {
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 + r();
        add(p, U.coneB(0.12 * s, 0.9 * s, 4), V(x, y, z), shade('#4c7d34', 0.85 + r() * 0.3), new T.Quaternion().setFromUnitVectors(UP, V(Math.cos(a), 1.1, Math.sin(a)).normalize()));
      }
      return 0;
    },
    drybush(p, x, y, z, s, r) {
      return VEG.bush(p, x, y, z, s * 0.7, r, '#8a7a4a');
    },
    autumnbush(p, x, y, z, s, r) {
      return VEG.bush(p, x, y, z, s, r, pick(r, ['#c0632a', '#b33a2a', '#d09a2a']));
    },
    dunegrass(p, x, y, z, s, r) {
      for (let k = 0; k < 4; k++) add(p, U.cone(0.05, (0.5 + r() * 0.5) * s, 3), V(x + (r() - 0.5) * 0.5, y + 0.3 * s, z + (r() - 0.5) * 0.5), shade('#9aa25a', 0.85 + r() * 0.3), HR.eulerQ((r() - 0.5) * 0.4, 0, (r() - 0.5) * 0.4));
      return 0;
    },
    grasstuft(p, x, y, z, s, r) {
      for (let k = 0; k < 4; k++) add(p, U.cone(0.06, (0.6 + r() * 0.5) * s, 3), V(x + (r() - 0.5) * 0.6, y + 0.35 * s, z + (r() - 0.5) * 0.6), shade('#d8b45a', 0.85 + r() * 0.25), HR.eulerQ((r() - 0.5) * 0.5, 0, (r() - 0.5) * 0.5));
      return 0;
    },
    reeds(p, x, y, z, s, r) {
      for (let k = 0; k < 5; k++) add(p, U.cone(0.045, (1.2 + r() * 0.7) * s, 3), V(x + (r() - 0.5) * 0.7, y + 0.7 * s, z + (r() - 0.5) * 0.7), shade('#6a8a3a', 0.85 + r() * 0.3));
      return 0;
    },
    leaves(p, x, y, z, s, r) {
      add(p, U.leaf(), V(x, y + 0.05, z), pick(r, ['#d2691e', '#c0392b', '#e1a12a', '#a0522d']), yawQ(r() * 6));
      return 0;
    },
    termite(p, x, y, z, s, r) {
      add(p, U.cone(0.6 * s, 2.2 * s, 6), V(x, y + 1.0 * s, z), shade('#b5703e', 0.9 + r() * 0.2));
      return 0.5 * s;
    },
    snowman(p, x, y, z) {
      add(p, U.sph(0.55, 10, 8), V(x, y + 0.5, z), '#f6f8fb');
      add(p, U.sph(0.4, 10, 8), V(x, y + 1.2, z), '#f6f8fb');
      add(p, U.sph(0.28, 10, 8), V(x, y + 1.75, z), '#f6f8fb');
      add(p, U.cone(0.05, 0.3, 6), V(x, y + 1.75, z + 0.38), '#f08a2a', HR.eulerQ(Math.PI / 2, 0, 0));
      add(p, U.cyl(0.22, 0.22, 0.3, 8), V(x, y + 2.1, z), '#202024');
      add(p, U.cyl(0.3, 0.3, 0.04, 8), V(x, y + 1.96, z), '#202024');
      return 0.55;
    },
    umbrella(p, x, y, z, s, r) {
      add(p, U.cyl(0.04, 0.04, 2.4, 5), V(x, y + 1.2, z), '#dddddd');
      add(p, U.cone(1.4, 0.6, 10), V(x, y + 2.4, z), pick(r, ['#e84a3a', '#2e86de', '#f2c12e', '#2aa36a']));
      add(p, U.box(0.9, 0.03, 1.8), V(x + 1.0, y + 0.03, z), pick(r, ['#f2f2f2', '#f6d86a']), yawQ(r() * 3));
      return 0.15;
    },
  };

  // ------------------------------------------------------------ textures
  let detailTex = null;
  function detailTexture() {
    if (detailTex) return detailTex;
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const img = g.createImageData(128, 128);
    for (let y = 0; y < 128; y++) {
      for (let x = 0; x < 128; x++) {
        const n = HR.fbm(x / 16, y / 16, 5, 3, 8);
        const f = HR.hash2(x, y, 3);
        const v = 214 + n * 34 + f * 12 - (f > 0.97 ? 30 : 0);
        const i = (y * 128 + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.min(255, v);
        img.data[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    detailTex = new T.CanvasTexture(c);
    detailTex.colorSpace = T.NoColorSpace;
    detailTex.wrapS = detailTex.wrapT = T.RepeatWrapping;
    detailTex.anisotropy = 4;
    return detailTex;
  }

  let detailNorm = null;
  function detailNormal() {
    if (!detailNorm) detailNorm = HR.Gfx.normalFrom(detailTexture().image, 3);
    return detailNorm;
  }

  function pathTexture(hex, seed) {
    const r0 = parseInt(hex.slice(1, 3), 16), g0 = parseInt(hex.slice(3, 5), 16), b0 = parseInt(hex.slice(5, 7), 16);
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const img = g.createImageData(128, 128);
    for (let y = 0; y < 128; y++) {
      for (let x = 0; x < 128; x++) {
        const u = x / 127;
        const edge = Math.min(u, 1 - u);
        const n = HR.fbm(x / 10, y / 10, seed, 3, 12.8);
        const f = HR.hash2(x, y, seed);
        let k = 0.84 + n * 0.28 + f * 0.08;
        if (Math.abs(u - 0.33) < 0.06 || Math.abs(u - 0.67) < 0.06) k *= 0.9;
        const a = edge < 0.13 ? edge / 0.13 : 1;
        const i = (y * 128 + x) * 4;
        img.data[i] = Math.min(255, r0 * k);
        img.data[i + 1] = Math.min(255, g0 * k);
        img.data[i + 2] = Math.min(255, b0 * k);
        img.data[i + 3] = 255 * a;
      }
    }
    g.putImageData(img, 0, 0);
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    t.wrapS = T.ClampToEdgeWrapping;
    t.wrapT = T.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  }

  function bannerAtlas(accent) {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 256;
    const g = c.getContext('2d');
    for (let k = 0; k < 12; k++) {
      const x = (k % 6) * 170, y = Math.floor(k / 6) * 128;
      if (k === 10) {
        for (let i = 0; i < 10; i++) {
          for (let j = 0; j < 4; j++) {
            g.fillStyle = (i + j) % 2 ? '#111' : '#f4f4f4';
            g.fillRect(x + i * 17, y + j * 32, 17, 32);
          }
        }
        continue;
      }
      g.fillStyle = accent;
      g.fillRect(x, y, 170, 128);
      g.strokeStyle = 'rgba(255,255,255,0.8)';
      g.lineWidth = 8;
      g.strokeRect(x + 6, y + 6, 158, 116);
      g.fillStyle = '#ffffff';
      g.font = 'bold 88px Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(k + 1), x + 85, y + 68);
    }
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }

  // ------------------------------------------------------------ racecourse: rails, grandstand, finish post, distance poles, starting gate
  function racecourseProps(o) {
    const { path, n, PH, sI, heightAt, flora, circles, root } = o;
    const white = HR.col('#f3f2ec');
    const inside = (i) => {
      const t = tangent(path, i);
      return t.nx * -path.xs[i] + t.nz * -path.zs[i] > 0 ? 1 : -1;
    };
    const troughIs = (o.troughs || []).map((t) => t.i);
    const nearTrough = (i) => troughIs.some((ti) => Math.min(Math.abs(i - ti), n - Math.abs(i - ti)) < 7);
    const railAt = (i, side) => {
      const t = tangent(path, i);
      const sgn = inside(i) * side; // side +1 = inner rail, -1 = outer rail
      const x = path.xs[i] + t.nx * sgn * (PH + 0.35), z = path.zs[i] + t.nz * sgn * (PH + 0.35);
      return { x, z, y: heightAt(x, z) };
    };
    for (const side of [1, -1]) {
      for (let i = 0; i < n; i++) {
        if (side === 1 && nearTrough(i)) continue;
        const a = railAt(i, side), b = railAt((i + 1) % n, side);
        circles.push({ x: a.x, z: a.z, r: 0.62 });
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        const yaw = Math.atan2(b.x - a.x, b.z - a.z);
        if (side === 1 && nearTrough((i + 1) % n)) continue;
        const heights = side === 1 ? [1.02] : [1.02, 0.55];
        for (const hy of heights) add(flora, U.box(0.09, 0.13, len + 0.02), V((a.x + b.x) / 2, (a.y + b.y) / 2 + hy, (a.z + b.z) / 2), white, yawQ(yaw));
        if (i % 2 === 0) add(flora, U.box(0.09, 1.08, 0.09), V(a.x, a.y + 0.54, a.z), white);
      }
    }
    // distance poles every 200 m on the inner rail (red/white), the finish post at the line
    const poleEvery = Math.round(200 / path.step);
    for (let k = 1; k * poleEvery < n; k++) {
      const p = railAt((sI + k * poleEvery) % n, 1);
      for (let j = 0; j < 5; j++) add(flora, U.cyl(0.07, 0.07, 0.4, 8), V(p.x, p.y + 0.2 + j * 0.4, p.z), j % 2 ? white : HR.col('#c8322a'));
    }
    const fp = railAt(sI, 1);
    add(flora, U.cyl(0.08, 0.08, 4.2, 8), V(fp.x, fp.y + 2.1, fp.z), white);
    {
      const t = tangent(path, sI);
      const yaw = Math.atan2(t.tx, t.tz);
      add(flora, U.cyl(0.55, 0.55, 0.06, 20), V(fp.x, fp.y + 4.1, fp.z), HR.col('#c8322a'), HR.eulerQ(0, yaw, Math.PI / 2));
      add(flora, U.cyl(0.36, 0.36, 0.07, 20), V(fp.x, fp.y + 4.1, fp.z), white, HR.eulerQ(0, yaw, Math.PI / 2));
      // chequered finish line across the track
      const cx = path.xs[sI], cz = path.zs[sI];
      const tiles = Math.round(PH * 2);
      for (let k = 0; k < tiles; k++) {
        for (let r2 = 0; r2 < 2; r2++) {
          const lat = -PH + (k + 0.5) * ((2 * PH) / tiles);
          const fx = cx + t.nx * lat + t.tx * (r2 - 0.5) * 0.5, fz = cz + t.nz * lat + t.tz * (r2 - 0.5) * 0.5;
          add(flora, U.box((2 * PH) / tiles, 0.025, 0.5), V(fx, heightAt(fx, fz) + 0.075, fz), (k + r2) % 2 ? HR.col('#151515') : white, yawQ(yaw + Math.PI / 2));
        }
      }
    }
    // grandstand along the home straight, outside the outer rail, with a crowd
    const L = o.def.oval.straight, R = o.def.oval.radius;
    const standParts = [];
    const sx0 = -L / 2 + L * 0.35, sx1 = -L / 2 + L * 0.95;
    const z0 = -R - PH - 5.5;
    const tiersN = 7, TD = 0.95, TH = 0.48;
    const concrete = HR.col('#c9c4ba'), roof = HR.col('#2f6a9a'), seatCols = ['#2f6a9a', '#3a7ab0'];
    const SP = (geo, pos, c, q) => standParts.push({ geo, matrix: HR.trs(pos, q || null), color: c, uv: 'raw' });
    const sw = sx1 - sx0, scx = (sx0 + sx1) / 2;
    const gy = heightAt(scx, z0);
    for (let k = 0; k < tiersN; k++) {
      const zf = z0 - k * TD, top = gy + 0.5 + k * TH;
      SP(new T.BoxGeometry(sw, top - gy + 0.2, TD), V(scx, (top + gy - 0.2) / 2, zf - TD / 2), concrete);
      SP(new T.BoxGeometry(sw, 0.12, 0.42), V(scx, top + 0.24, zf - TD * 0.62), HR.col(seatCols[k % 2]));
    }
    const back = z0 - tiersN * TD;
    const topY = gy + 0.5 + tiersN * TH;
    SP(new T.BoxGeometry(sw + 0.4, topY - gy + 3.2, 0.3), V(scx, (topY + gy + 3.2) / 2, back - 0.15), concrete);
    for (const ex of [sx0 - 0.15, sx1 + 0.15]) SP(new T.BoxGeometry(0.3, topY - gy + 3.2, tiersN * TD + 0.3), V(ex, (topY + gy + 3.2) / 2, z0 - (tiersN * TD) / 2), concrete);
    for (let x = sx0 + 2; x <= sx1 - 1; x += 10) SP(new T.CylinderGeometry(0.13, 0.13, topY + 3.2 - gy, 10), V(x, (topY + 3.2 + gy) / 2, z0 + 0.4), white);
    SP(new T.BoxGeometry(sw + 1.4, 0.22, tiersN * TD + 2.2), V(scx, topY + 3.35, z0 - (tiersN * TD) / 2 + 0.5), roof, HR.eulerQ(-0.08, 0, 0));
    // spectators
    const cr = HR.rng(808);
    const skins = ['#f1c9a5', '#e0ac7e', '#c68955', '#8d5a35', '#5e3a22'];
    const shirts = ['#d63b3b', '#3b6fd6', '#f2c12e', '#2aa36a', '#f2f2f2', '#9b59b6', '#e67e22', '#1abc9c', '#34495e', '#e84393'];
    const body = new T.BoxGeometry(0.42, 0.55, 0.28), head = new T.SphereGeometry(0.12, 8, 6), hat = new T.CylinderGeometry(0.13, 0.15, 0.08, 8);
    for (let k = 0; k < tiersN; k++) {
      const zf = z0 - k * TD - TD * 0.5, top = gy + 0.5 + k * TH;
      for (let x = sx0 + 0.6; x < sx1 - 0.4; x += 0.62) {
        if (cr() < 0.32) continue;
        const px = x + (cr() - 0.5) * 0.15;
        const sc = 0.92 + cr() * 0.16;
        SP(body, V(px, top + 0.42 * sc, zf + 0.08), HR.col(shirts[Math.floor(cr() * shirts.length)]).multiplyScalar(0.8 + cr() * 0.3));
        SP(head, V(px, top + 0.82 * sc, zf + 0.1), HR.col(skins[Math.floor(cr() * skins.length)]));
        if (cr() < 0.18) SP(hat, V(px, top + 0.94 * sc, zf + 0.1), HR.col(shirts[Math.floor(cr() * shirts.length)]));
      }
    }
    const stand = new T.Mesh(HR.mergeParts(standParts), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 }));
    stand.castShadow = stand.receiveShadow = true;
    root.add(stand);

    // starting gate: 8 stalls across the track at the line, doors swing open at the start (shown for flat races)
    const gate = new T.Group();
    const STALLS = 8, SW = (2 * PH) / STALLS;
    {
      const gparts = [];
      const GP = (geo, pos, c) => gparts.push({ geo, matrix: HR.trs(pos), color: c, uv: 'raw' });
      const green = HR.col('#2e7d4f');
      for (const sx of [-1, 1]) GP(new T.BoxGeometry(0.5, 4.2, 3.4), V(sx * (PH + 0.3), 2.1, -1.6), green);
      GP(new T.BoxGeometry(2 * PH + 1.1, 0.45, 0.5), V(0, 4.0, -0.1), green);
      GP(new T.BoxGeometry(2 * PH + 1.1, 0.45, 0.5), V(0, 4.0, -3.1), green);
      for (let k = 1; k < STALLS; k++) {
        GP(new T.BoxGeometry(0.06, 1.6, 3.0), V(-PH + k * SW, 1.25, -1.6), white);
        GP(new T.BoxGeometry(0.1, 1.75, 0.1), V(-PH + k * SW, 2.9, -0.1), white);
      }
      const m = new T.Mesh(HR.mergeParts(gparts), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2 }));
      m.castShadow = true;
      gate.add(m);
      const doorGeo = new T.BoxGeometry((SW - 0.1) / 2, 1.5, 0.05).translate((SW - 0.1) / 4, 0, 0);
      const doorMat = new T.MeshStandardMaterial({ color: 0xf2f2ec, roughness: 0.5, metalness: 0.3 });
      gate.userData.doors = [];
      for (let k = 0; k < STALLS; k++) {
        for (const sd of [-1, 1]) {
          const d = new T.Mesh(doorGeo, doorMat);
          const px = -PH + (k + 0.5) * SW + (sd < 0 ? -(SW - 0.1) / 2 : (SW - 0.1) / 2);
          d.position.set(px, 1.2, 0.02);
          d.rotation.y = sd < 0 ? 0 : Math.PI;
          d.userData.base = d.rotation.y;
          d.userData.sd = sd;
          gate.add(d);
          gate.userData.doors.push(d);
        }
      }
      const t = tangent(path, sI);
      const gx = path.xs[sI], gz = path.zs[sI];
      gate.position.set(gx, heightAt(gx, gz), gz);
      gate.rotation.y = Math.atan2(t.tx, t.tz);
      gate.visible = false;
      root.add(gate);
    }
    let open = 0, openTarget = 0, hideIn = 0;
    const api = {
      group: gate,
      stalls: STALLS,
      /** World position and heading of stall k (horse centre 1.7 m behind the doors). */
      stall(k) {
        const t = tangent(path, sI);
        const lat = -PH + (k + 0.5) * SW;
        const x = path.xs[sI] + t.nx * lat - t.tx * 1.7, z = path.zs[sI] + t.nz * lat - t.tz * 1.7;
        return { x, z, yaw: Math.atan2(t.tx, t.tz) };
      },
      show() {
        gate.visible = true;
        open = openTarget = 0;
        hideIn = 0;
        for (const d of gate.userData.doors) d.rotation.y = d.userData.base;
      },
      open() {
        openTarget = 1;
        hideIn = 9;
      },
      hide() {
        gate.visible = false;
        hideIn = 0;
      },
    };
    return {
      gate: api,
      update(dt) {
        if (!gate.visible) return;
        if (open !== openTarget) {
          open = HR.moveTowards(open, openTarget, dt / 0.35);
          for (const d of gate.userData.doors) d.rotation.y = d.userData.base + d.userData.sd * -1.75 * HR.smooth(open);
        }
        if (hideIn > 0 && (hideIn -= dt) <= 0) gate.visible = false;
      },
    };
  }

  // ------------------------------------------------------------ grove: golden horseshoes to find
  function goldenShoes(o) {
    const { def, n, path, idx, PH, heightAt, circles, root, rnd, level, lakes, slopeY, S } = o;
    const items = [];
    const shoeGeo = new T.TorusGeometry(0.3, 0.075, 8, 22, Math.PI * 1.55).rotateZ(-Math.PI * 0.275 + Math.PI);
    const mat = new T.MeshStandardMaterial({ color: 0xffc83d, metalness: 0.85, roughness: 0.22, emissive: 0x5a3c00, emissiveIntensity: 0.8 });
    const pillarMat = new T.MeshBasicMaterial({ color: 0xffd966, transparent: true, opacity: 0.22, depthWrite: false, blending: T.AdditiveBlending, fog: false, side: T.DoubleSide });
    const pillarGeo = new T.CylinderGeometry(0.22, 0.22, 9, 10, 1, true);
    for (let tries = 0; items.length < def.collect && tries < 4000; tries++) {
      const i = Math.floor(rnd() * n);
      const t = tangent(path, i);
      const side = rnd() < 0.5 ? -1 : 1;
      const d = PH + 6 + rnd() * 70;
      const x = path.xs[i] + t.nx * side * d, z = path.zs[i] + t.nz * side * d;
      if (Math.abs(x) > S - 20 || Math.abs(z) > S - 20) continue;
      const y = heightAt(x, z);
      if (level !== null && y < level + 0.5) continue;
      if (slopeY(x, z) < 0.85) continue;
      if (lakes.some((L) => Math.hypot(x - L.x, z - L.z) < L.r + 4)) continue;
      if (circles.some((c) => (c.x - x) ** 2 + (c.z - z) ** 2 < (c.r + 2.2) ** 2)) continue;
      if (items.some((it) => (it.x - x) ** 2 + (it.z - z) ** 2 < 30 * 30)) continue;
      const m = new T.Mesh(shoeGeo, mat);
      m.position.set(x, y + 1.25, z);
      m.castShadow = true;
      root.add(m);
      const pl = new T.Mesh(pillarGeo, pillarMat);
      pl.position.set(x, y + 4.5, z);
      pl.renderOrder = 3;
      root.add(pl);
      items.push({ x, y, z, mesh: m, pillar: pl, got: false, ph: rnd() * 6 });
    }
    return {
      items,
      total: items.length,
      found: 0,
      take(it) {
        if (it.got) return false;
        it.got = true;
        it.mesh.visible = it.pillar.visible = false;
        this.found++;
        return true;
      },
      update(dt, time) {
        for (const it of items) {
          if (it.got) continue;
          it.mesh.rotation.y = time * 1.6 + it.ph;
          it.mesh.position.y = it.y + 1.25 + Math.sin(time * 2 + it.ph) * 0.12;
        }
        pillarMat.opacity = 0.16 + 0.08 * Math.sin(time * 2.4);
      },
    };
  }

  // ------------------------------------------------------------ build
  HR.buildTrail = function (scene, def) {
    const t0 = performance.now();
    const root = new T.Group();
    root.name = 'trail_' + def.id;
    scene.add(root);
    const terr = def.terrain;
    const level = terr.level === null || terr.level === undefined ? null : terr.level;
    const path = makePath(def);
    const n = path.n;
    const PH = def.pathHalf || 1.7; // half width of the riding path
    const idx = new PathIndex(path, Math.max(16, PH + 13), 16);
    const wallIdx = terr.kind === 'canyon' ? new PathIndex(path, 40, 20) : idx;
    const S = Math.round(def.R * 1.32 + 70);
    const S2 = S + 320;
    const rnd = HR.rng(def.seed * 13 + 1);

    const features = { lakes: [], ice: null, coast: null };
    if (terr.kind === 'beach') {
      // coastline 12 m east of the eastern path points, smoothed
      const bins = new Map();
      for (let i = 0; i < n; i++) {
        if (path.xs[i] < path.cx) continue;
        const b = Math.round(path.zs[i] / 4);
        bins.set(b, Math.max(bins.has(b) ? bins.get(b) : -1e9, path.xs[i]));
      }
      const keys = [...bins.keys()].sort((a, b) => a - b);
      const kmin = keys[0], kmax = keys[keys.length - 1];
      const coastAt = (b) => {
        const kb = HR.clamp(b, kmin, kmax);
        let sum = 0, cnt = 0;
        for (let d = -6; d <= 6; d++) {
          const v = bins.get(HR.clamp(kb + d, kmin, kmax));
          if (v !== undefined) {
            sum += v;
            cnt++;
          }
        }
        return sum / Math.max(1, cnt) + 12 + Math.abs(b - kb) * 1.4;
      };
      const table = new Map();
      const get = (b) => {
        let v = table.get(b);
        if (v === undefined) table.set(b, (v = coastAt(b)));
        return v;
      };
      features.coast = (z) => {
        const f = z / 4;
        const b = Math.floor(f);
        return HR.lerp(get(b), get(b + 1), f - b);
      };
    }
    const baseFn = buildBase(def, wallIdx, features);

    // riding path elevation: natural height along the path, smoothed
    let ph = new Float32Array(n);
    for (let i = 0; i < n; i++) ph[i] = baseFn(path.xs[i], path.zs[i]);
    for (let pass = 0; pass < 4; pass++) {
      const out = new Float32Array(n);
      const W = 10;
      for (let i = 0; i < n; i++) {
        let s = 0;
        for (let k = -W; k <= W; k++) s += ph[(i + k + n) % n];
        out[i] = s / (2 * W + 1);
      }
      ph = out;
    }
    const bump = (i, target, hwIdx) => {
      for (let k = -hwIdx; k <= hwIdx; k++) {
        const j = (i + k + n) % n;
        const w = HR.smooth(1 - Math.abs(k) / (hwIdx + 1));
        ph[j] = HR.lerp(ph[j], target, w);
      }
    };
    /** Places a round feature beside the path on the outside of the bend, clear of the rest of the path. */
    const besidePath = (i, r, gap) => {
      const tg = tangent(path, i);
      const ta = tangent(path, i - 8), tb = tangent(path, i + 8);
      const bend = (tb.tx - ta.tx) * tg.nx + (tb.tz - ta.tz) * tg.nz;
      const side = bend > 0 ? -1 : 1;
      for (let it = 0; it < 4; it++) {
        const cx = path.xs[i] + tg.nx * side * (r + gap), cz = path.zs[i] + tg.nz * side * (r + gap);
        let dmin = Infinity;
        for (let j = 0; j < n; j += 2) dmin = Math.min(dmin, Math.hypot(path.xs[j] - cx, path.zs[j] - cz));
        if (dmin >= r + gap - 0.6 || r <= 7) return { x: cx, z: cz, r };
        r = Math.max(7, dmin - gap - 1);
      }
      return { x: path.xs[i] + tg.nx * side * (r + gap), z: path.zs[i] + tg.nz * side * (r + gap), r };
    };

    // lakes sit beside the lowest stretch near their nominal spot; the path dips down to the shore
    const lakes = [];
    for (const Ld of terr.lakes || []) {
      const i0 = Math.floor(Ld.f * n), span = Math.floor(0.07 * n);
      let bi = i0, bh = Infinity;
      for (let k = -span; k <= span; k++) {
        const i = (i0 + k + n) % n;
        if (ph[i] < bh) {
          bh = ph[i];
          bi = i;
        }
      }
      const pos = besidePath(bi, Ld.r, 2.6);
      lakes.push({ x: pos.x, z: pos.z, r: pos.r, depth: Ld.depth, oasis: !!Ld.oasis, i: bi });
    }
    features.lakes = lakes;
    for (const L of lakes) bump(L.i, level + 0.35, 20);

    // fords: the path dips under the river surface where it crosses
    const fords = [];
    if (terr.river) {
      const R = terr.river;
      let prev = path.zs[0] - riverCentre(R, path.xs[0]);
      for (let i = 1; i <= n; i++) {
        const j = i % n;
        const sd = path.zs[j] - riverCentre(R, path.xs[j]);
        if ((sd > 0) !== (prev > 0)) fords.push(j);
        prev = sd;
      }
      for (const i of fords) bump(i, level - 0.3, 13);
    }
    if (terr.ice) {
      const i = Math.floor(terr.ice.f * n);
      const pos = besidePath(i, terr.ice.r, 8);
      features.ice = { x: pos.x, z: pos.z, r: pos.r, level: baseFn(pos.x, pos.z) - 0.3 };
    }
    if (level !== null) for (let i = 0; i < n; i++) ph[i] = Math.max(ph[i], level - 0.32);
    const pathDist = (a, b) => {
      const d = Math.abs(a - b) % n;
      return Math.min(d, n - d) * path.step;
    };
    // start/finish line: on a dry, level stretch away from lakes and fords (racecourse: in front of the stand)
    let sI = 0;
    if (def.oval) sI = Math.round(((def.oval.straight * 0.7) / path.len) * n);
    for (let it = 0; it < 80 && !def.oval; it++) {
      const bad = lakes.some((L) => pathDist(L.i, sI) < 80) || fords.some((f) => pathDist(f, sI) < 80) || Math.abs(ph[(sI + 6) % n] - ph[(sI - 6 + n) % n]) / (12 * path.step) > 0.05;
      if (!bad) break;
      sI = (sI + 7) % n;
    }

    const heightFn = (x, z) => {
      const b = baseFn(x, z);
      const q = idx.nearest(x, z);
      let h = b, dPath = 99;
      if (q) {
        dPath = q.d;
        const p0 = ph[q.i], p1 = ph[(q.i + 1) % n];
        const pv = p0 + (p1 - p0) * q.t;
        h = pv + (b - pv) * smoothR(PH + 0.9, PH + 12, q.d);
      }
      for (const L of lakes) {
        const dx = x - L.x, dz = z - L.z;
        const d2 = dx * dx + dz * dz;
        const R = L.r + 16;
        if (d2 >= R * R) continue;
        const d = Math.sqrt(d2);
        const bowl = d < L.r ? level - 0.18 - L.depth * Math.sqrt(1 - (d / L.r) ** 2) : level - 0.18 + (d - L.r) * 0.13;
        const k = Math.max(smoothR(L.r + 2, L.r + 16, d), 1 - smoothR(1.9, 4.2, dPath));
        h = bowl + (h - bowl) * k;
      }
      return h;
    };

    // ---------------------------------------------------------- terrain grid (exact triangle interpolation)
    const STEP = 4;
    const N = Math.round((2 * S) / STEP);
    const NV = N + 1;
    const H = new Float32Array(NV * NV);
    for (let j = 0; j <= N; j++) {
      const z = -S + j * STEP;
      for (let i = 0; i <= N; i++) H[j * NV + i] = heightFn(-S + i * STEP, z);
    }
    const heightAt = (x, z) => {
      const fx = HR.clamp((x + S) / STEP, 0, N - 0.0001), fz = HR.clamp((z + S) / STEP, 0, N - 0.0001);
      const i = Math.floor(fx), j = Math.floor(fz);
      const u = fx - i, v = fz - j;
      const k = j * NV + i;
      const h00 = H[k], h10 = H[k + 1], h01 = H[k + NV], h11 = H[k + NV + 1];
      if (u + v <= 1) return h00 + (h10 - h00) * u + (h01 - h00) * v;
      return h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
    };

    const C = def.colors;
    const cg0 = HR.col(C.ground[0]), cg1 = HR.col(C.ground[1]), crock = HR.col(C.rock), chigh = C.high ? HR.col(C.high) : null;
    const cshore = C.shore ? HR.col(C.shore) : null, cunder = C.under ? HR.col(C.under) : null, cgrass = C.grass ? HR.col(C.grass) : null;
    const tmp = new T.Color();
    const colorAt = (x, z, h, ny, jitter) => {
      tmp.copy(cg0).lerp(cg1, HR.fbm(x * 0.02, z * 0.02, def.seed + 9, 3));
      if (cgrass) tmp.lerp(cgrass, smoothR(45, 90, features.coast(z) - x) * 0.8);
      tmp.lerp(crock, smoothR(0.9, 0.72, ny));
      if (chigh && terr.snowLine) tmp.lerp(chigh, smoothR(terr.snowLine - 6, terr.snowLine + 4, h + (jitter - 0.5) * 6));
      if (chigh && terr.kind === 'canyon') tmp.lerp(chigh, smoothR(8, 20, h - terr.base) * 0.6);
      if (level !== null && cshore) tmp.lerp(cshore, smoothR(level + 0.9, level + 0.2, h));
      if (level !== null && cunder) tmp.lerp(cunder, smoothR(level - 0.2, level - 1.2, h));
      return tmp;
    };
    const gridMesh = (Hs, nv, x0, step, mask, mat) => {
      const pos = [], uv = [], col = [], index = [];
      const map = new Int32Array(nv * nv).fill(-1);
      const nc = nv - 1;
      const used = (i, j) => !mask || mask(i, j);
      for (let j = 0; j < nc; j++) {
        for (let i = 0; i < nc; i++) {
          if (!used(i, j)) continue;
          for (const [a, b] of [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]]) map[b * nv + a] = 0;
        }
      }
      let count = 0;
      for (let j = 0; j < nv; j++) {
        for (let i = 0; i < nv; i++) {
          const k = j * nv + i;
          if (map[k] < 0) continue;
          map[k] = count++;
          const x = x0 + i * step, z = x0 + j * step, h = Hs[k];
          pos.push(x, h, z);
          uv.push(x / 7, z / 7);
          const hx = Hs[j * nv + Math.min(nc, i + 1)] - Hs[j * nv + Math.max(0, i - 1)];
          const hz = Hs[Math.min(nc, j + 1) * nv + i] - Hs[Math.max(0, j - 1) * nv + i];
          const ny = 1 / Math.sqrt(1 + (hx / (2 * step)) ** 2 + (hz / (2 * step)) ** 2);
          const c = colorAt(x, z, h, ny, HR.hash2(i, j, 4));
          col.push(c.r, c.g, c.b);
        }
      }
      for (let j = 0; j < nc; j++) {
        for (let i = 0; i < nc; i++) {
          if (!used(i, j)) continue;
          const a = map[j * nv + i], b = map[j * nv + i + 1], c = map[(j + 1) * nv + i], d = map[(j + 1) * nv + i + 1];
          index.push(a, c, b, c, d, b);
        }
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
      g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
      g.setIndex(count > 65535 ? new T.Uint32BufferAttribute(index, 1) : new T.Uint16BufferAttribute(index, 1));
      g.computeVertexNormals();
      const m = new T.Mesh(g, mat);
      m.matrixAutoUpdate = false;
      root.add(m);
      return m;
    };
    const PT = HR.Photo ? PHOTO_THEME[def.id] : null;
    const terrainMat = PT
      ? HR.Photo.groundMaterial({ a: PT.a, b: PT.b, sizeA: 3.6, sizeB: 4.7, mix: PT.b ? 0.45 : 0, noise: 19, mode: 'detail', detail: PT.detail === undefined ? 0.85 : PT.detail, vertexColors: true, roughness: 0.94, shade: [-S, -S, 2 * S, 2 * S] })
      : new T.MeshStandardMaterial({ map: detailTexture(), normalMap: detailNormal(), normalScale: new T.Vector2(0.9, 0.9), vertexColors: true, roughness: 0.94, metalness: 0 });
    const terrain = gridMesh(H, NV, -S, STEP, null, terrainMat);
    const shadeMats = PT ? [terrainMat] : [], shadeSpots = [];
    let shadeTex = null;
    terrain.receiveShadow = true;

    // coarse outer skirt so the horizon never shows the edge of the map
    {
      const st = 16;
      const nv = Math.round((2 * S2) / st) + 1;
      const Ho = new Float32Array(nv * nv);
      for (let j = 0; j < nv; j++) for (let i = 0; i < nv; i++) Ho[j * nv + i] = baseFn(-S2 + i * st, -S2 + j * st) - 0.45;
      const inner = S - 10;
      gridMesh(Ho, nv, -S2, st, (i, j) => {
        const x0 = -S2 + i * st, z0 = -S2 + j * st;
        return !(x0 >= -inner && x0 + st <= inner && z0 >= -inner && z0 + st <= inner);
      }, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
    }

    // ---------------------------------------------------------- riding path ribbon (5 vertices across, every metre)
    {
      const ACROSS = [-PH, -PH / 2, 0, PH / 2, PH];
      const rows = n * 2;
      const p = new Float32Array((rows + 1) * 5 * 3), u = new Float32Array((rows + 1) * 5 * 2), id = [];
      for (let r = 0; r <= rows; r++) {
        const s = r / 2;
        const i = Math.floor(s) % n, t = s - Math.floor(s);
        const j = (i + 1) % n;
        const x = HR.lerp(path.xs[i], path.xs[j], t), z = HR.lerp(path.zs[i], path.zs[j], t);
        const a = tangent(path, i), b = tangent(path, j);
        let nx = HR.lerp(a.nx, b.nx, t), nz = HR.lerp(a.nz, b.nz, t);
        const l = Math.hypot(nx, nz) || 1;
        nx /= l;
        nz /= l;
        for (let c = 0; c < 5; c++) {
          const px = x + nx * ACROSS[c], pz = z + nz * ACROSS[c];
          const o = (r * 5 + c) * 3;
          p[o] = px;
          p[o + 1] = heightAt(px, pz) + 0.06;
          p[o + 2] = pz;
          u[(r * 5 + c) * 2] = c / 4;
          u[(r * 5 + c) * 2 + 1] = (r * path.step) / 2 / 3;
        }
        if (r < rows) {
          const o = r * 5;
          for (let c = 0; c < 4; c++) id.push(o + c, o + c + 1, o + c + 5, o + c + 1, o + c + 6, o + c + 5);
        }
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(p, 3));
      g.setAttribute('uv', new T.BufferAttribute(u, 2));
      g.setIndex(id);
      g.computeVertexNormals();
      const ptex = pathTexture(C.path, def.seed);
      let pmat;
      if (PT) {
        // photo dirt tinted towards the trail's path colour; the procedural texture only shapes the edges (alpha)
        pmat = HR.Photo.groundMaterial({ a: PT.path, sizeA: 2.8, noise: 11, roughness: 0.96, mode: 'detail', detail: def.id === 'snow' ? 0.45 : PT.pathDetail || 0.9, tint: C.path, shade: [-S, -S, 2 * S, 2 * S] });
        shadeMats.push(pmat);
        // alpha map: the path texture's alpha copied into grey (three reads the green channel)
        const src = ptex.image;
        const ac = document.createElement('canvas');
        ac.width = src.width;
        ac.height = src.height;
        const ag = ac.getContext('2d');
        ag.drawImage(src, 0, 0);
        const id2 = ag.getImageData(0, 0, ac.width, ac.height);
        for (let q = 0; q < id2.data.length; q += 4) id2.data[q] = id2.data[q + 1] = id2.data[q + 2] = id2.data[q + 3];
        for (let q = 3; q < id2.data.length; q += 4) id2.data[q] = 255;
        ag.putImageData(id2, 0, 0);
        const atex = new T.CanvasTexture(ac);
        atex.wrapS = ptex.wrapS;
        atex.wrapT = ptex.wrapT;
        atex.repeat.copy(ptex.repeat);
        pmat.alphaMap = atex;
        pmat.transparent = true;
        Object.assign(pmat, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 });
      } else {
        pmat = new T.MeshStandardMaterial({ map: ptex, normalMap: HR.Gfx.normalFrom(ptex.image, 4), roughness: 0.96, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 });
        pmat.normalMap.wrapS = T.ClampToEdgeWrapping;
      }
      const m = new T.Mesh(g, pmat);
      m.renderOrder = 1;
      m.receiveShadow = true;
      root.add(m);
    }

    // ---------------------------------------------------------- water & ice
    // the ground height as a texture over the map: the water reads its depth from it, the grass stands on it
    const GS = 384;
    let field = null;
    const heightField = () => {
      if (field) return field;
      const cell = (2 * S) / GS, raw = new Float32Array(GS * GS), half = new Uint16Array(GS * GS);
      for (let j = 0; j < GS; j++) {
        for (let i = 0; i < GS; i++) {
          const h = heightAt(-S + (i + 0.5) * cell, -S + (j + 0.5) * cell);
          raw[j * GS + i] = h;
          half[j * GS + i] = T.DataUtils.toHalfFloat(h);
        }
      }
      const tex = new T.DataTexture(half, GS, GS, T.RedFormat, T.HalfFloatType);
      tex.magFilter = tex.minFilter = T.LinearFilter;
      tex.needsUpdate = true;
      field = { tex, raw, cell };
      return field;
    };
    let water = null;
    if (level !== null) {
      const sea = terr.kind === 'beach';
      const size = sea ? 2600 : 2 * S2;
      const wg = new T.PlaneGeometry(size, size, 1, 1);
      wg.rotateX(-Math.PI / 2);
      const bed = HR.Gfx.level === 'low' ? null : { tex: heightField().tex, rect: [-S, -S, 2 * S, 2 * S], level, shallow: sea ? '#a9e2d6' : '#a8cdb8' };
      water = new T.Mesh(wg, HR.Gfx.waterMaterial(def.water.color, size / 9, sea ? 0.9 : 0.84, bed));
      water.receiveShadow = true;
      water.position.set(sea ? 1080 : 0, level, 0);
      water.renderOrder = 2;
      root.add(water);
    }
    if (features.ice) {
      const I = features.ice;
      const ice = new T.Mesh(new T.CircleGeometry(I.r + 1, 40), new T.MeshStandardMaterial({ color: 0xcfe4f2, roughness: 0.12, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 }));
      ice.receiveShadow = true;
      ice.rotation.x = -Math.PI / 2;
      ice.position.set(I.x, I.level + 0.05, I.z);
      root.add(ice);
    }

    // ---------------------------------------------------------- checkpoints, troughs, logs (reserve their space first)
    const K = 8;
    const cpI = [];
    for (let k = 1; k <= K; k++) cpI.push((sI + Math.round((k / (K + 1)) * n)) % n);
    const keepOut = [];
    keepOut.push({ x: path.xs[sI], z: path.zs[sI], r: 16 });
    for (const i of cpI) keepOut.push({ x: path.xs[i], z: path.zs[i], r: 9 });
    const troughs = [];
    const troughParts = [];
    const troughCircles = [];
    for (const f of def.troughs || []) {
      let i = Math.floor(f * n) % n;
      for (let it = 0; it < 12 && (cpI.some((c) => pathDist(c, i) < 25) || pathDist(sI, i) < 30 || lakes.some((L) => pathDist(L.i, i) < 50) || fords.some((fi) => pathDist(fi, i) < 40)); it++) i = (i + 8) % n;
      const tgn = tangent(path, i);
      const side = lakes.length && Math.hypot(path.xs[i] + tgn.nx * 3.7 - lakes[0].x, path.zs[i] + tgn.nz * 3.7 - lakes[0].z) < lakes[0].r + 6 ? -1 : 1;
      const x = path.xs[i] + tgn.nx * (PH + 2) * side, z = path.zs[i] + tgn.nz * (PH + 2) * side;
      const y = heightAt(x, z);
      const yaw = Math.atan2(tgn.tx, tgn.tz);
      troughParts.push({ geo: U.box(1, 1, 1).g, matrix: HR.trs(V(x, y + 0.31, z), yawQ(yaw), V(0.78, 0.7, 2.1)), color: HR.col('#9c968c'), uv: 'raw' });
      troughParts.push({ geo: U.box(1, 1, 1).g, matrix: HR.trs(V(x, y + 0.67, z), yawQ(yaw), V(0.84, 0.04, 2.16)), color: HR.col('#5e3d23'), uv: 'raw' });
      troughParts.push({ geo: U.box(1, 1, 1).g, matrix: HR.trs(V(x, y + 0.62, z), yawQ(yaw), V(0.62, 0.02, 1.94)), color: HR.col('#3f86b8'), uv: 'raw' });
      for (const s of [-0.55, 0.55]) troughCircles.push({ x: x + tgn.tx * s, z: z + tgn.tz * s, r: 0.5, low: true });
      troughs.push({ x, z, y, ax: tgn.tx, az: tgn.tz, hl: 1.05, hw: 0.39, i });
      keepOut.push({ x, z, r: 8 });
    }
    const logs = [];
    const logH = def.logs || [];
    const headingAt = (i) => {
      const t = tangent(path, i);
      return Math.atan2(t.tx, t.tz);
    };
    logH.forEach((h, j) => {
      let s = (sI + Math.round(((j + 0.5) / logH.length) * n + n / (2 * (K + 1)))) % n;
      for (let it = 0; it < 30; it++) {
        const bad =
          cpI.some((c) => pathDist(c, s) < 28) ||
          pathDist(sI, s) < 40 ||
          troughs.some((tr) => pathDist(tr.i, s) < 30) ||
          lakes.some((L) => pathDist(L.i, s) < 50) ||
          fords.some((fi) => pathDist(fi, s) < 45) ||
          logs.some((lg) => pathDist(lg.i, s) < 60) ||
          Math.abs(ph[(s + 4) % n] - ph[(s - 4 + n) % n]) / (8 * path.step) > 0.1 ||
          Math.abs(HR.wrapPi(headingAt(s + 6) - headingAt(s - 6))) > 0.45;
        if (!bad) break;
        s = (s + 5) % n;
      }
      const x = path.xs[s], z = path.zs[s];
      logs.push({ type: 'log', h, color: 'red', x, z, y: heightAt(x, z), rot: headingAt(s), i: s });
      keepOut.push({ x, z, r: 8 });
    });

    // ---------------------------------------------------------- vegetation
    const flora = [];
    LEAF = new HR.Foliage(96);
    BARK = new HR.Trees.Bark(96);
    TREE.cardsMul = def.treeCards || 0.55;
    const circles = troughCircles.slice();
    const nearKeepOut = (x, z) => keepOut.some((k) => (x - k.x) ** 2 + (z - k.z) ** 2 < k.r * k.r);
    const slopeY = (x, z) => {
      const hx = heightAt(x + 1, z) - heightAt(x - 1, z), hz = heightAt(x, z + 1) - heightAt(x, z - 1);
      return 1 / Math.sqrt(1 + (hx / 2) ** 2 + (hz / 2) ** 2);
    };
    const SMALL = ['flowers', 'fern', 'dunegrass', 'grasstuft', 'leaves', 'reeds', 'bush', 'drybush', 'autumnbush'];
    const place = (kind, count, filter) => {
      const builder = VEG[kind === 'alpine' || kind === 'snowpine' ? 'pine' : kind];
      const wantWater = kind === 'reeds';
      const small = SMALL.includes(kind);
      let placed = 0, tries = 0;
      while (placed < count && tries < count * (wantWater ? 60 : 8)) {
        tries++;
        let x, z;
        if (filter === 'oasis' && lakes.length) {
          const L = lakes[0];
          const a = rnd() * Math.PI * 2, d = L.r + 2 + rnd() * 9;
          x = L.x + Math.cos(a) * d;
          z = L.z + Math.sin(a) * d;
        } else if (wantWater || rnd() < 0.3) {
          x = (rnd() * 2 - 1) * (S - 10);
          z = (rnd() * 2 - 1) * (S - 10);
        } else {
          const i = Math.floor(rnd() * n);
          const tgn = tangent(path, i);
          const side = rnd() < 0.5 ? -1 : 1;
          const d = PH + 2.9 + Math.pow(rnd(), small ? 1.2 : 1.7) * (small ? 60 : 110);
          x = path.xs[i] + tgn.nx * side * d + tgn.tx * (rnd() - 0.5) * 6;
          z = path.zs[i] + tgn.nz * side * d + tgn.tz * (rnd() - 0.5) * 6;
        }
        if (Math.abs(x) > S - 8 || Math.abs(z) > S - 8) continue;
        const qn = idx.nearest(x, z);
        if (qn && qn.d < (small ? PH + 0.9 : PH + 2.5)) continue;
        if (nearKeepOut(x, z)) continue;
        const y = heightAt(x, z);
        if (level !== null) {
          if (wantWater) {
            if (y < level - 0.35 || y > level + 0.5) continue;
          } else if (y < level + 0.35) continue;
        }
        if (features.ice && Math.hypot(x - features.ice.x, z - features.ice.z) < features.ice.r + 2) continue;
        if (!small && slopeY(x, z) < (kind.includes('rock') ? 0.55 : 0.78)) continue;
        if (terr.kind === 'beach' && kind === 'palm' && features.coast(z) - x > 70) continue;
        if (kind === 'umbrella' && (features.coast(z) - x > 11 || features.coast(z) - x < 3)) continue;
        const s = small ? 0.8 + rnd() * 0.5 : 0.8 + rnd() * 0.6;
        const radius = kind === 'alpine' ? builder(flora, x, y, z, s, rnd, false, true) : kind === 'snowpine' ? builder(flora, x, y, z, s, rnd, true) : builder(flora, x, y, z, s, rnd);
        if (radius > 0) circles.push({ x, z, r: radius + 0.25, low: kind.includes('rock') && s < 1.4 });
        const cs = CANOPY[kind];
        if (cs) shadeSpots.push([x, z, cs[0] * s, cs[1] * s]);
        placed++;
      }
    };
    const vines = (def.veg || []).find((v) => v[0] === 'vines');
    if (vines) {
      // vine rows along the terrace contours, within sight of the path
      const cand = [];
      for (let z = -S + 20; z < S - 20; z += 7) {
        for (let x = -S + 20; x < S - 20; x += 6.2) {
          const qn = idx.nearest(x, z);
          const d = qn ? qn.d : 99;
          if (d < 6.5) continue;
          if (!qn) {
            // cheap reject far from the path: sample the path index at coarser cells
            let near = false;
            for (let k = 0; k < n && !near; k += 6) if ((path.xs[k] - x) ** 2 + (path.zs[k] - z) ** 2 < 46 * 46) near = true;
            if (!near) continue;
          }
          cand.push([x, z]);
        }
      }
      const keep = Math.min(1, vines[1] / Math.max(1, cand.length));
      for (const [x, z] of cand) {
        if (rnd() > keep) continue;
        if (nearKeepOut(x, z) || slopeY(x, z) < 0.9 || slopeY(x + 2.6, z) < 0.9 || slopeY(x - 2.6, z) < 0.9) continue;
        const y = Math.min(heightAt(x - 2.6, z), heightAt(x, z), heightAt(x + 2.6, z));
        add(flora, U.box(6, 0.95, 0.55), V(x, y + 0.88, z), shade(rnd() < 0.18 ? '#5a3a5e' : '#5c7f34', 0.85 + rnd() * 0.3));
        add(flora, U.box(0.09, 1.45, 0.09), V(x - 2.9, y + 0.72, z), '#6a5038');
      }
    }
    for (const [kind, count, filter] of def.veg || []) if (kind !== 'vines') place(kind, count, filter);

    // ---------------------------------------------------------- shrubs (photo-scanned plants) beside the path
    let shrubs = null;
    if (PT && PT.shrubs) {
      const srnd = HR.rng(def.seed * 7 + 3);
      const list = [];
      let tries = 0, bushes = 0;
      while (bushes < PT.shrubs && tries < PT.shrubs * 12) {
        tries++;
        const i = Math.floor(srnd() * n);
        const tgn = tangent(path, i);
        const side = srnd() < 0.5 ? -1 : 1;
        const d = PH + 1.7 + Math.pow(srnd(), 1.4) * 40;
        const x = path.xs[i] + tgn.nx * side * d + tgn.tx * (srnd() - 0.5) * 6;
        const z = path.zs[i] + tgn.nz * side * d + tgn.tz * (srnd() - 0.5) * 6;
        if (Math.abs(x) > S - 8 || Math.abs(z) > S - 8) continue;
        const qn = idx.nearest(x, z);
        if (qn && qn.d < PH + 1.3) continue;
        if (nearKeepOut(x, z)) continue;
        const y = heightAt(x, z);
        if (level !== null && y < level + 0.4) continue;
        if (features.ice && Math.hypot(x - features.ice.x, z - features.ice.z) < features.ice.r + 2) continue;
        if (slopeY(x, z) < 0.8) continue;
        if (circles.some((c) => (c.x - x) ** 2 + (c.z - z) ** 2 < (c.r + 0.6) ** 2)) continue;
        const kind = [HR.Photo.SHRUB_KINDS[Math.floor(srnd() * HR.Photo.SHRUB_KINDS.length)]];
        const m = 2 + (srnd() < 0.5 ? 1 : 0);
        for (let k = 0; k < m; k++) {
          const px = x + (srnd() - 0.5) * 0.7, pz = z + (srnd() - 0.5) * 0.7;
          list.push(HR.Photo.shrubAt(px, heightAt(px, pz) - 0.03, pz, srnd, k ? 0.8 : 1, kind));
        }
        bushes++;
      }
      shrubs = new HR.Photo.Shrubs(root, list, PT.shrubTint);
    }

    // ---------------------------------------------------------- arches at checkpoints and the start/finish line
    const archParts = [];
    const bannerParts = [];
    const accent = { meadow: '#3f9a4a', pine: '#2f7a4a', canyon: '#c0582e', beach: '#1f8ad0', mountain: '#5a6fb0', river: '#2a7fb0', autumn: '#c0582e', snow: '#4a7ab0', vineyard: '#7a3a6a', savanna: '#c07a2a' }[def.id] || '#3f9a4a';
    const atlas = bannerAtlas(accent);
    const arch = (i, cell) => {
      const tgn = tangent(path, i);
      const x = path.xs[i], z = path.zs[i];
      if (def.noArches) return { x, z, y: heightAt(x, z), i, yaw: Math.atan2(tgn.tx, tgn.tz) };
      const yaw = Math.atan2(-tgn.nz, tgn.nx);
      const posts = [1, -1].map((sgn) => {
        const px = x + tgn.nx * sgn * 2.8, pz = z + tgn.nz * sgn * 2.8;
        return { px, pz, py: heightAt(px, pz) };
      });
      const top = Math.max(posts[0].py, posts[1].py);
      for (const { px, pz, py } of posts) {
        const hgt = top + 3.8 - py;
        archParts.push({ geo: U.box(1, 1, 1).g, matrix: HR.trs(V(px, py + hgt / 2, pz), null, V(0.22, hgt, 0.22)), color: HR.col('#f0ece4'), uv: 'raw' });
        circles.push({ x: px, z: pz, r: 0.3 });
      }
      const g = new T.BoxGeometry(5.9, 0.75, 0.12);
      const uvs = g.attributes.uv;
      const cu = (cell % 6) * (170 / 1024), cv = 1 - (Math.floor(cell / 6) + 1) * 0.5;
      for (let k = 0; k < uvs.count; k++) uvs.setXY(k, cu + uvs.getX(k) * (170 / 1024), cv + uvs.getY(k) * 0.5);
      bannerParts.push({ geo: g, matrix: HR.trs(V(x, top + 3.45, z), yawQ(yaw)), uv: 'raw' });
      return { x, z, y: heightAt(x, z), i, yaw: Math.atan2(tgn.tx, tgn.tz) };
    };
    const startArch = arch(sI, 10);
    const checkpoints = cpI.map((i, k) => arch(i, k));

    // racecourse furniture and grove treasure
    const extra = def.oval ? racecourseProps({ def, path, n, PH, sI, heightAt, flora, circles, root, troughs }) : null;
    const collect = def.collect ? goldenShoes({ def, n, path, idx, PH, heightAt, circles, root, rnd, level, lakes, slopeY, S }) : null;
    const vcFlat = new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.88 });
    // split the props into tiles so the camera and the shadow map only draw what is near
    const tiles = new Map();
    for (const part of flora.concat(troughParts, archParts)) {
      const e = part.matrix.elements;
      const k = Math.floor(e[12] / 96) + ',' + Math.floor(e[14] / 96);
      if (!tiles.has(k)) tiles.set(k, []);
      tiles.get(k).push(part);
    }
    for (const list of tiles.values()) {
      const m = new T.Mesh(HR.mergeParts(list), vcFlat);
      m.matrixAutoUpdate = false;
      m.castShadow = m.receiveShadow = true;
      root.add(m);
    }
    LEAF.build(root);
    if (shadeMats.length && shadeSpots.length) {
      shadeTex = HR.Photo.treeShade(shadeSpots, [-S, -S, 2 * S, 2 * S], def.light.sun[2], S > 330 ? 1536 : 1024);
      for (const m of shadeMats) m.userData.uniforms.uShade.value = shadeTex;
    }
    LEAF = null;
    BARK.build(root);
    BARK = null;
    const banners = new T.Mesh(HR.mergeParts(bannerParts), new T.MeshStandardMaterial({ map: atlas, side: T.DoubleSide, roughness: 0.7 }));
    banners.castShadow = true;
    root.add(banners);

    const beacon = new T.Mesh(new T.CylinderGeometry(0.8, 0.8, 70, 14, 1, true), new T.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.28, depthWrite: false, blending: T.AdditiveBlending, fog: false, side: T.DoubleSide }));
    beacon.renderOrder = 3;
    beacon.visible = false;
    root.add(beacon);

    // ---------------------------------------------------------- sky, distant backdrop, sun, clouds, snow
    const Lt = def.light;
    let backdrop;
    if (PT) {
      const big = terr.kind === 'mountain' || def.id === 'snow';
      backdrop = HR.Gfx.mountains({
        rIn: 430, rOut: 650, hMin: big ? 70 : terr.kind === 'canyon' ? 35 : 25, hMax: big ? 190 : terr.kind === 'canyon' ? 95 : 80, base: -8, seed: def.seed,
        grass: C.far, rock: terr.kind === 'canyon' ? '#a0704c' : '#857d72', snowLine: big ? 115 : undefined,
        haze: Lt.fog[0], hazeNear: 0.25, hazeFar: 0.5,
        scaleAt: terr.kind === 'beach' ? (a) => 1 - HR.smooth(HR.clamp((Math.cos(a) + 0.1) / 0.35, 0, 1)) : null,
      });
      backdrop.renderOrder = -1;
      root.add(backdrop);
    } else {
      const ringParts = [];
      const fogC = HR.col(Lt.fog[0]);
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2 + rnd() * 0.12;
        if (terr.kind === 'beach' && Math.cos(a) > 0.15) continue;
        const r = 520 + rnd() * 50;
        const big = terr.kind === 'mountain' || def.id === 'snow';
        const hgt = (big ? 90 : terr.kind === 'canyon' ? 55 : 40) + rnd() * (big ? 110 : 45);
        const c = shade(C.far, 0.8 + rnd() * 0.3).lerp(fogC, 0.5);
        ringParts.push({ geo: U.cone(1, 1, 7).g, matrix: HR.trs(V(Math.cos(a) * r, hgt / 2, Math.sin(a) * r), yawQ(rnd() * 3), V(70 + rnd() * 80, hgt, 70 + rnd() * 80)), color: c, uv: 'raw' });
        if (big) ringParts.push({ geo: U.cone(1, 1, 7).g, matrix: HR.trs(V(Math.cos(a) * r, hgt * 0.84, Math.sin(a) * r), null, V(26 + rnd() * 10, hgt * 0.32, 26 + rnd() * 10)), color: HR.col('#f4f6f9').lerp(fogC, 0.35), uv: 'raw' });
      }
      backdrop = new T.Mesh(HR.mergeParts(ringParts), new T.MeshBasicMaterial({ vertexColors: true, fog: false }));
      backdrop.renderOrder = -1;
      backdrop.frustumCulled = false;
      root.add(backdrop);
    }

    let snow = null;
    if (def.snow) {
      const cnt = 900;
      const sp2 = new Float32Array(cnt * 3);
      for (let i = 0; i < cnt; i++) {
        sp2[i * 3] = (rnd() - 0.5) * 50;
        sp2[i * 3 + 1] = rnd() * 22;
        sp2[i * 3 + 2] = (rnd() - 0.5) * 50;
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(sp2, 3));
      snow = new T.Points(g, new T.PointsMaterial({ color: 0xffffff, size: 0.13, transparent: true, opacity: 0.9, depthWrite: false }));
      snow.frustumCulled = false;
      root.add(snow);
    }

    // ---------------------------------------------------------- collisions: map edge + circle grid
    const E = S - 10;
    const colliders = [
      { x0: -S2, x1: -E, z0: -S2, z1: S2, on: true },
      { x0: E, x1: S2, z0: -S2, z1: S2, on: true },
      { x0: -S2, x1: S2, z0: -S2, z1: -E, on: true },
      { x0: -S2, x1: S2, z0: E, z1: S2, on: true },
    ];
    const CELL = 12;
    const cgrid = new Map();
    const ckey = (cx, cz) => (cx + 4096) * 8192 + (cz + 4096);
    for (const c of circles) {
      for (let cx = Math.floor((c.x - c.r) / CELL); cx <= Math.floor((c.x + c.r) / CELL); cx++) {
        for (let cz = Math.floor((c.z - c.r) / CELL); cz <= Math.floor((c.z + c.r) / CELL); cz++) {
          const k = ckey(cx, cz);
          let l = cgrid.get(k);
          if (!l) cgrid.set(k, (l = []));
          l.push(c);
        }
      }
    }
    const EMPTY = [];

    const spawnI = (sI - 6 + n) % n;
    const st = tangent(path, spawnI);
    const lighting = {
      fog: [Lt.fog[0], Lt.fog[1], Lt.fog[2]],
      hemi: Lt.hemi,
      sun: [Lt.sun[0], Lt.sun[1], [Lt.sun[2][0] * 80, Lt.sun[2][1] * 80, Lt.sun[2][2] * 80]],
      clear: Lt.sky[1],
      skyGfx: { zenith: Lt.sky[0], horizon: Lt.sky[1], ground: Lt.sky[2], cloud: Lt.clouds ? 0.45 : 0.12, sunGlow: Lt.sunDisc ? 1.4 : 1 },
      fogDensity: 2.4 / Lt.fog[2],
      exposure: Lt.sunDisc ? 1.05 : 1.0,
      pano: PT && !PT.noPano ? { mode: 'sky', haze: Lt.fog[0], fog: Lt.fog[0], tint: PT.tint } : null,
      fx: Object.assign({}, Lt.clouds === false ? { clouds: 0 } : null, Lt.fx),
    };
    // low mist gathers from the lowest ground of the map (the water, where there is some)
    if (lighting.fx.mist) {
      let base = level;
      if (base === null) {
        base = Infinity;
        for (let i = 0; i < n; i++) base = Math.min(base, ph[i]);
      }
      lighting.fx.mist = [lighting.fx.mist[0], base + (lighting.fx.mist[1] || 0), lighting.fx.mist[2], lighting.fx.mist[3]];
    }
    // grass: height and density textures (sampled at texel centres)
    let grass = null;
    if (def.grass && def.grass.density > 0) {
      const F = heightField(), cell = F.cell;
      const cv = document.createElement('canvas');
      cv.width = cv.height = GS;
      const cx2 = cv.getContext('2d');
      const img = cx2.createImageData(GS, GS);
      for (let j = 0; j < GS; j++) {
        for (let i = 0; i < GS; i++) {
          const x = -S + (i + 0.5) * cell, z = -S + (j + 0.5) * cell;
          const h = F.raw[j * GS + i];
          let d = def.grass.density;
          const q = idx.nearest(x, z);
          if (q) d *= smoothR(PH + 0.6, PH + 2.5, q.d);
          if (level !== null) d *= smoothR(level + 0.1, level + 0.45, h);
          if (terr.snowLine) d *= smoothR(terr.snowLine - 2, terr.snowLine - 9, h);
          if (features.ice && Math.hypot(x - features.ice.x, z - features.ice.z) < features.ice.r + 3) d = 0;
          d *= smoothR(0.7, 0.86, slopeY(x, z));
          const o = (j * GS + i) * 4;
          img.data[o] = img.data[o + 1] = img.data[o + 2] = Math.round(d * 255);
          img.data[o + 3] = 255;
        }
      }
      cx2.putImageData(img, 0, 0);
      const mask = new T.CanvasTexture(cv);
      mask.colorSpace = T.NoColorSpace;
      mask.flipY = false;
      mask.wrapS = mask.wrapT = T.ClampToEdgeWrapping;
      grass = Object.assign({}, def.grass, { mask, heightTex: F.tex, rect: [-S, -S, 2 * S, 2 * S] });
    }
    const mini = [];
    for (let i = 0; i < n; i += 3) mini.push(path.xs[i], path.zs[i]);
    const ice = features.ice;
    const fresh = !!(def.water && def.water.fresh);

    const world = {
      kind: 'trail',
      id: def.id,
      def,
      root,
      path,
      half: S,
      bounds: { x0: -E, x1: E, z0: -E, z1: E },
      colliders,
      circles,
      troughs,
      lakes,
      fords,
      logs,
      special: def.special || null,
      cpRadius: def.pathHalf ? def.pathHalf + 3 : 7,
      gate: extra ? extra.gate : null,
      collect,
      checkpoints,
      start: startArch,
      startIndex: sI,
      mini,
      spawn: { x: path.xs[spawnI], z: path.zs[spawnI], yaw: Math.atan2(st.tx, st.tz) },
      lighting,
      grass,
      thirstMul: def.thirstMul || 1,
      staminaMul: def.staminaMul || 0.65,
      freshWater: fresh,
      ambient: def.ambient,
      buildMs: 0,
      heightAt,
      /** Water depth at (x,z); negative on dry land. */
      waterAt(x, z) {
        return level === null ? -1 : level - heightAt(x, z);
      },
      surfaceAt(x, z) {
        if (level !== null && level - heightAt(x, z) > 0.05) return 'water';
        if (ice && (x - ice.x) ** 2 + (z - ice.z) ** 2 < ice.r * ice.r) return 'ice';
        return def.hoof;
      },
      onIce(x, z) {
        return !!ice && (x - ice.x) ** 2 + (z - ice.z) ** 2 < ice.r * ice.r;
      },
      circlesNear(x, z) {
        return cgrid.get(ckey(Math.floor(x / CELL), Math.floor(z / CELL))) || EMPTY;
      },
      nearestPath(x, z) {
        return idx.nearest(x, z);
      },
      setBeacon(p) {
        if (!p) {
          beacon.visible = false;
          return;
        }
        beacon.visible = true;
        beacon.position.set(p.x, heightAt(p.x, p.z) + 36, p.z);
      },
      update(dt, time, camPos) {
        if (shrubs) shrubs.update(camPos);
        if (collect) collect.update(dt, time);
        if (extra) extra.update(dt, time);
        backdrop.position.set(camPos.x, camPos.y - 28, camPos.z);
        beacon.material.opacity = 0.2 + 0.1 * Math.sin(time * 3);
        if (snow) {
          snow.position.set(camPos.x, camPos.y - 8, camPos.z);
          const a = snow.geometry.attributes.position;
          for (let i = 0; i < a.count; i++) {
            let y = a.getY(i) - dt * 1.6;
            if (y < 0) y += 22;
            a.setY(i, y);
            a.setX(i, a.getX(i) + Math.sin(time + i) * dt * 0.3);
          }
          a.needsUpdate = true;
        }
      },
      dispose() {
        if (shrubs) shrubs.dispose();
        scene.remove(root);
        const shared = new Set([HR.Foliage.material()]);
        root.traverse((o) => {
          if (o.geometry) o.geometry.dispose();
          if (o.material && !shared.has(o.material) && !o.material.userData.shared) {
            if (o.material.map && o.material.map !== detailTex) o.material.map.dispose();
            if (o.material.normalMap && o.material.normalMap !== detailNorm) o.material.normalMap.dispose();
            if (o.material.alphaMap) o.material.alphaMap.dispose();
            o.material.dispose();
          }
        });
        if (grass) grass.mask.dispose();
        if (field) field.tex.dispose();
        if (shadeTex) shadeTex.dispose();
      },
    };
    world.buildMs = Math.round(performance.now() - t0);
    return world;
  };

  /** True when the trough's drinking zone (around its water) contains (x, z). */
  HR.troughContains = (tr, x, z, margin) => {
    if (tr.zone) {
      const zn = tr.zone;
      return x >= zn.x0 && x <= zn.x1 && z >= zn.z0 && z <= zn.z1;
    }
    const dx = x - tr.x, dz = z - tr.z;
    const along = dx * tr.ax + dz * tr.az;
    const across = -dx * tr.az + dz * tr.ax;
    const m = margin === undefined ? 0.75 : margin;
    return Math.abs(along) <= tr.hl + 0.3 && Math.abs(across) <= tr.hw + m;
  };
})(window.HR);
