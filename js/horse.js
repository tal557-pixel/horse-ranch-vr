'use strict';
/* Horse Ranch 3D — procedural skinned horse model, procedural gait animation, tack models and reins */
(function (HR) {
  const T = THREE;
  const V = HR.V;
  const UP = HR.UP;

  // Bone indices
  const B = { root: 0, body: 1, neck: 2, head: 3, tail: 4, FLu: 5, FLl: 6, FRu: 7, FRl: 8, HLu: 9, HLl: 10, HRu: 11, HRl: 12 };
  HR.HORSE_BONES = B;

  // Rig from the converted model (tools-gen/glbhorse.js): horse faces +Z, +X is the horse's left side
  const GLB = HR.HORSE_GLB;
  const RG = GLB.rig;
  const A3 = (a) => V(a[0], a[1], a[2]);
  const J = {
    body: A3(RG.body),
    neck: A3(RG.neck),
    head: A3(RG.head),
    tail: A3(RG.tail),
    shoulder: RG.shoulder.map(A3),
    knee: RG.knee.map(A3),
    hip: RG.hip.map(A3),
    hock: RG.hock.map(A3),
  };
  const HEAD_DIR = A3(RG.headDir).normalize();
  const NECK_DIR = J.head.clone().sub(J.neck).normalize();
  const HEAD_Q = new T.Quaternion().setFromUnitVectors(UP, HEAD_DIR);

  HR.HORSE_GEOM = { J, NECK_DIR, HEAD_DIR, HEAD_Q };

  // ---------------------------------------------------------------- mesh + textures
  function decode(b64, Type) {
    const bin = atob(b64);
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Type(u8.buffer);
  }
  let geoCache = null;
  /** Shared skinned geometry (bind pose in model space, skinned to the 13-bone rig). */
  function horseGeometry() {
    if (geoCache) return geoCache;
    const d = GLB.geo;
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(decode(d.pos, Float32Array), 3));
    g.setAttribute('normal', new T.BufferAttribute(decode(d.nor, Int8Array), 3, true));
    g.setAttribute('tangent', new T.BufferAttribute(decode(d.tan, Int8Array), 4, true));
    g.setAttribute('uv', new T.BufferAttribute(decode(d.uv, Uint16Array), 2, true));
    g.setAttribute('skinIndex', new T.BufferAttribute(decode(d.si, Uint8Array), 4));
    g.setAttribute('skinWeight', new T.BufferAttribute(decode(d.sw, Uint8Array), 4, true));
    g.setIndex(new T.BufferAttribute(decode(d.idx, Uint16Array), 1));
    const [mn, mx] = RG.bounds;
    g.boundingBox = new T.Box3(V(mn[0] - 0.5, mn[1] - 0.3, mn[2] - 0.6), V(mx[0] + 0.5, mx[1] + 0.6, mx[2] + 0.6));
    g.boundingSphere = g.boundingBox.getBoundingSphere(new T.Sphere());
    geoCache = g;
    return g;
  }

  // textures are embedded as data URIs; HR.horseAssets resolves once they are decoded
  const TEX = {};
  HR.horseAssets = Promise.all(
    ['detail', 'normal', 'color'].map(
      (k) =>
        new Promise((resolve) => {
          const img = new Image();
          img.onload = img.onerror = () => {
            const t = new T.Texture(img);
            t.flipY = false;
            t.wrapS = t.wrapT = T.ClampToEdgeWrapping;
            t.colorSpace = k === 'color' ? T.SRGBColorSpace : T.NoColorSpace;
            t.anisotropy = 4;
            t.needsUpdate = true;
            TEX[k] = t;
            resolve();
          };
          img.src = GLB.tex[k];
        })
    )
  );

  // ---------------------------------------------------------------- fur shading
  /** Pattern per coat: 0 solid, 1 dapple grey, 2 pinto, 3 roan, 4 dun, 5 appaloosa. */
  const COAT_STYLE = {
    Bay: { p: 0, points: 1, muzzle: 0.55, rough: 0.6 },
    Chestnut: { p: 0, points: 0, muzzle: 0.8, rough: 0.58 },
    JetBlack: { p: 0, points: 0, muzzle: 1.0, rough: 0.48 },
    DappleGrey: { p: 1, points: 1, muzzle: 0.55, rough: 0.66 },
    Palomino: { p: 0, points: 0, muzzle: 0.7, rough: 0.58 },
    Pinto: { p: 2, points: 0, muzzle: 0.8, rough: 0.62 },
    Buckskin: { p: 0, points: 1, muzzle: 0.6, rough: 0.62 },
    Roan: { p: 3, points: 1, muzzle: 0.8, rough: 0.66 },
    Dun: { p: 4, points: 1, muzzle: 0.6, rough: 0.66 },
    Appaloosa: { p: 5, points: 0, muzzle: 0.7, rough: 0.64 },
  };

  const NOISE_GLSL = `
    float hrH(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    float hrN(vec3 x) {
      vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(mix(hrH(i), hrH(i + vec3(1, 0, 0)), f.x), mix(hrH(i + vec3(0, 1, 0)), hrH(i + vec3(1, 1, 0)), f.x), f.y),
                 mix(mix(hrH(i + vec3(0, 0, 1)), hrH(i + vec3(1, 0, 1)), f.x), mix(hrH(i + vec3(0, 1, 1)), hrH(i + vec3(1, 1, 1)), f.x), f.y), f.z);
    }
    float hrF(vec3 p) { return (0.5 * hrN(p) + 0.25 * hrN(p * 2.03) + 0.125 * hrN(p * 4.01)) / 0.875; }
    float hrW(vec3 p) {
      vec3 i = floor(p); vec3 f = fract(p); float d = 2.0;
      for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        vec3 g = vec3(float(x), float(y), float(z));
        vec3 o = vec3(hrH(i + g), hrH(i + g + 17.1), hrH(i + g + 31.7));
        d = min(d, length(g + o - f));
      }
      return d;
    }`;

  const COAT_GLSL = `
    uniform vec3 uBase; uniform vec3 uSecond; uniform vec3 uPoints;
    uniform float uHasPoints; uniform float uPattern; uniform vec4 uSocks; uniform float uBlaze; uniform float uStar;
    uniform float uSeed; uniform float uMuzzle; uniform mat3 uHeadInv; uniform vec3 uHeadPos; uniform float uRough;
    varying vec3 vRest;
    ${NOISE_GLSL}
    vec3 hrCoat(vec3 p, out float rough) {
      vec3 white = vec3(0.93, 0.92, 0.89);
      float y = p.y;
      float ax = abs(p.x);
      float leg = smoothstep(0.74, 0.46, y + 0.04 * hrN(p * 18.0)) * smoothstep(0.06, 0.1, ax);
      float lowLeg = smoothstep(0.58, 0.44, y) * smoothstep(0.06, 0.1, ax);
      vec3 hl = uHeadInv * (p - uHeadPos);
      float head = smoothstep(-0.12, -0.04, hl.y) * smoothstep(0.36, 0.3, length(hl.xz));
      vec3 col = uBase;
      // counter-shading and broad mottling
      col *= 0.92 + 0.16 * hrF(p * 4.0 + uSeed);
      col *= mix(1.0, 0.9, smoothstep(1.45, 1.75, y) * (1.0 - head));
      col *= mix(1.0, 1.06, smoothstep(1.15, 0.95, y) * (1.0 - leg));
      rough = uRough;
      if (uPattern > 0.5 && uPattern < 1.5) {
        float w = hrW(p * vec3(10.0, 10.0, 8.5) + uSeed);
        float body = (1.0 - leg) * (1.0 - head * 0.7);
        col = mix(col, mix(uBase * 1.32, uSecond, smoothstep(0.42, 0.85, w)), body);
        col = mix(col, uBase * 1.35, head * 0.6);
      } else if (uPattern > 1.5 && uPattern < 2.5) {
        float m = hrF(p * vec3(2.1, 1.5, 1.3) + uSeed) + 0.35 * leg - 0.25 * head + 0.12 * smoothstep(1.2, 0.9, y);
        col = mix(col, uSecond, smoothstep(0.55, 0.59, m));
      } else if (uPattern > 2.5 && uPattern < 3.5) {
        float body = (1.0 - leg) * (1.0 - head);
        col = mix(col, uSecond, body * (0.42 + 0.2 * hrN(p * 150.0)));
      } else if (uPattern > 3.5 && uPattern < 4.5) {
        float stripe = smoothstep(0.035, 0.015, ax) * smoothstep(1.5, 1.62, y) * step(-1.25, p.z) * step(p.z, 0.55);
        col = mix(col, uPoints, stripe * 0.85);
        col = mix(col, uPoints, lowLeg * 0.25 * (0.5 + 0.5 * sin(y * 70.0)));
      } else if (uPattern > 4.5) {
        float blanket = smoothstep(-0.12, -0.46, p.z) * smoothstep(1.12, 1.32, y) * (1.0 - leg);
        blanket = smoothstep(0.35, 0.55, blanket + 0.25 * (hrF(p * 3.0 + uSeed) - 0.5));
        float spot = 1.0 - smoothstep(0.2, 0.3, hrW(p * 13.0 + uSeed));
        col = mix(col, uSecond, blanket);
        col = mix(col, uBase * 0.8, spot * blanket);
        float spot2 = 1.0 - smoothstep(0.12, 0.2, hrW(p * 9.0 + uSeed + 5.0));
        col = mix(col, uSecond, spot2 * (1.0 - blanket) * (1.0 - leg) * 0.8);
      }
      // dark points on the lower legs, ear tips
      col = mix(col, uPoints, uHasPoints * leg);
      col = mix(col, uPoints, uHasPoints * smoothstep(uHeadPos.y + 0.17, uHeadPos.y + 0.22, y));
      // white socks
      float fl = step(0.0, p.x), fr = 1.0 - fl, front = step(0.0, p.z), hind = 1.0 - front;
      float sockOn = dot(uSocks, vec4(fl * front, fr * front, fl * hind, fr * hind));
      float sockH = 0.27 + 0.03 * hrN(p * 30.0);
      col = mix(col, white, sockOn * smoothstep(sockH + 0.015, sockH - 0.015, y) * smoothstep(0.06, 0.1, ax));
      // face: muzzle, blaze, star
      float facing = smoothstep(-0.015, -0.06, hl.z);
      float muz = smoothstep(0.44, 0.56, hl.y) * head;
      col = mix(col, col * uMuzzle + vec3(0.025), muz);
      float bw = 0.022 + 0.035 * clamp(hl.y, 0.0, 0.6);
      float blaze = uBlaze * smoothstep(bw + 0.006, bw - 0.006, abs(hl.x)) * facing * smoothstep(0.04, 0.09, hl.y) * smoothstep(0.62, 0.52, hl.y) * head;
      float sd = abs(hl.x) * 1.35 + abs(hl.y - 0.19) * 0.9 + 0.012 * (hrN(p * 70.0) - 0.5);
      float star = uStar * (1.0 - smoothstep(0.022, 0.03, sd)) * facing * head;
      col = mix(col, white, max(blaze, star));
      // hooves (horn colour under white socks)
      float hoof = smoothstep(0.093, 0.084, y);
      vec3 horn = mix(vec3(0.07, 0.06, 0.055), vec3(0.42, 0.36, 0.28), sockOn);
      horn *= 0.8 + 0.4 * hrN(vec3(p.x * 90.0, y * 8.0, p.z * 90.0));
      col = mix(col, horn, hoof);
      rough = mix(rough, 0.62, hoof);
      // fine hair texture, faded out where it would shimmer
      float fw = length(fwidth(p));
      float detail = 1.0 - smoothstep(0.0015, 0.008, fw);
      float hair = hrN(p * vec3(330.0, 140.0, 120.0));
      col *= 1.0 + (hair - 0.5) * 0.18 * detail;
      rough += (hair - 0.5) * 0.1 * detail;
      return col;
    }`;

  let hairTexture = null;
  /** Strand texture (alpha) shared by mane, forelock and tail cards. */
  function hairTex() {
    if (hairTexture) return hairTexture;
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 512;
    const g = c.getContext('2d');
    g.clearRect(0, 0, 256, 512);
    let sd = 7;
    const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 1500; i++) {
      const x = rnd() * 256, w = 0.6 + rnd() * 1.2, l = 512 * (0.3 + 0.7 * Math.pow(rnd(), 0.9));
      const sh = 140 + rnd() * 115;
      g.strokeStyle = 'rgba(' + sh + ',' + sh + ',' + sh + ',1)';
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(x, 0);
      const bend = (rnd() - 0.5) * 22;
      g.bezierCurveTo(x + bend * 0.3, l * 0.35, x + bend, l * 0.7, x + bend * 1.2, l);
      g.stroke();
    }
    // wrap the strands horizontally so tiled cards have no seams
    g.drawImage(c, 0, 0, 24, 512, 256 - 24, 0, 24, 512);
    if (HR.Gfx) HR.Gfx.bleed(c);
    hairTexture = new T.CanvasTexture(c);
    hairTexture.colorSpace = T.SRGBColorSpace;
    hairTexture.wrapS = T.RepeatWrapping;
    hairTexture.anisotropy = 4;
    return hairTexture;
  }

  function hairMaterial(def) {
    const P = HR.COATS[def.coat];
    const m = new T.MeshStandardMaterial({ color: HR.col(P.mane), map: hairTex(), alphaTest: 0.45, side: T.DoubleSide, roughness: 0.64, metalness: 0 });
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float shade;\nvarying float vShade;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShade = shade;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vShade;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vShade;')
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
    };
    m.customProgramCacheKey = () => 'hr-hair-2';
    return m;
  }

  let hairGeo = null;
  function hairGeometry() {
    if (hairGeo) return hairGeo;
    const d = GLB.hair;
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(decode(d.pos, Float32Array), 3));
    g.setAttribute('normal', new T.BufferAttribute(decode(d.nor, Int8Array), 3, true));
    g.setAttribute('uv', new T.BufferAttribute(decode(d.uv, Float32Array), 2));
    g.setAttribute('shade', new T.BufferAttribute(decode(d.shade, Uint8Array), 1, true));
    g.setAttribute('skinIndex', new T.BufferAttribute(decode(d.si, Uint8Array), 4));
    g.setAttribute('skinWeight', new T.BufferAttribute(decode(d.sw, Uint8Array), 4, true));
    g.setIndex(new T.BufferAttribute(decode(d.idx, Uint16Array), 1));
    g.boundingBox = horseGeometry().boundingBox.clone();
    g.boundingSphere = horseGeometry().boundingSphere.clone();
    hairGeo = g;
    return g;
  }

  /**
   * Coat material for one horse: the painted fur detail of the model (luminance relative to its local mean)
   * is multiplied with a procedural coat computed per pixel from the bind-pose position, so every horse keeps
   * its own colour, pattern and markings. Mane/tail use the mane colour; eyes, nostrils and mouth keep the
   * original paint.
   */
  function coatMaterial(def) {
    const P = HR.COATS[def.coat];
    const st = COAT_STYLE[def.coat] || COAT_STYLE.Bay;
    const m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: st.rough, metalness: 0, map: TEX.detail, normalMap: TEX.normal });
    m.normalScale.set(1, 1);
    const headInv = new T.Matrix3().setFromMatrix4(new T.Matrix4().makeRotationFromQuaternion(HEAD_Q).invert());
    const U = {
      uBase: { value: HR.col(P.base) },
      uSecond: { value: HR.col(P.second) },
      uPoints: { value: HR.col(P.points || P.mane) },
      uMane: { value: HR.col(P.mane) },
      uHasPoints: { value: st.points && P.points ? 1 : 0 },
      uPattern: { value: st.p },
      uSocks: { value: new T.Vector4(...(def.socks || [0, 0, 0, 0])) },
      uBlaze: { value: def.blaze ? 1 : 0 },
      uStar: { value: def.star && !def.blaze ? 1 : 0 },
      uSeed: { value: (def.id.length * 13.7) % 10 },
      uMuzzle: { value: st.muzzle },
      uHeadInv: { value: headInv },
      uHeadPos: { value: J.head.clone() },
      uRough: { value: st.rough },
      uRim: { value: HR.col(P.base).lerp(new T.Color(1, 1, 1), 0.5) },
      uOrig: { value: TEX.color },
    };
    m.userData.uniforms = U;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uRim;\nuniform vec3 uMane;\nuniform sampler2D uOrig;\n' + COAT_GLSL)
        .replace(
          '#include <map_fragment>',
          `vec4 hrD = texture2D(map, vMapUv);
          float hrRough;
          float hrDet = hrD.r * 2.0;
          vec3 hrC = hrCoat(vRest, hrRough) * hrDet;
          hrC = mix(hrC, uMane * mix(1.0, hrDet, 0.85), hrD.g);
          vec3 hrO = pow(texture2D(uOrig, vMapUv).rgb, vec3(2.2));
          hrC = mix(hrC, hrO, hrD.b);
          diffuseColor.rgb = hrC;`
        )
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(mix(hrRough, 0.58, hrD.g) - 0.25 * hrD.b, 0.15, 1.0);')
        .replace('#include <opaque_fragment>', 'outgoingLight += uRim * diffuseColor.rgb * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 3.0) * 0.3;\n#include <opaque_fragment>');
    };
    m.customProgramCacheKey = () => 'hr-coat-2';
    return m;
  }

  // ---------------------------------------------------------------- horse

  /**
   * Builds one horse. Returns { group, mesh, bones, sockets, anchor, hitboxes, material, setLod }.
   * Geometry is shared by all horses; only the fur / mane materials are per horse.
   */
  HR.buildHorse = function (def) {
    // skeleton (bind pose: all rotations identity, positions = joints)
    const bones = [];
    const mk = (name, world, parent, parentWorld) => {
      const b = new T.Bone();
      b.name = name;
      b.position.copy(world).sub(parentWorld);
      if (parent) parent.add(b);
      b.userData.rest = b.position.clone();
      bones.push(b);
      return b;
    };
    const O = V(0, 0, 0);
    const root = mk('root', O, null, O);
    const body = mk('body', J.body, root, O);
    const neck = mk('neck', J.neck, body, J.body);
    const head = mk('head', J.head, neck, J.neck);
    const tail = mk('tail', J.tail, body, J.body);
    const legs = [];
    const legDefs = [
      [J.shoulder[0], J.knee[0]],
      [J.shoulder[1], J.knee[1]],
      [J.hip[0], J.hock[0]],
      [J.hip[1], J.hock[1]],
    ];
    for (let i = 0; i < 4; i++) {
      const u = mk('legU' + i, legDefs[i][0], body, J.body);
      const l = mk('legL' + i, legDefs[i][1], u, legDefs[i][0]);
      legs.push({ upper: u, lower: l, front: i < 2 });
    }
    const group = new T.Group();
    group.add(root);
    group.updateMatrixWorld(true);
    const skeleton = new T.Skeleton(bones);
    const material = coatMaterial(def);
    const mesh = new T.SkinnedMesh(horseGeometry(), material);
    mesh.bind(skeleton, new T.Matrix4());
    // fixed local bounds: SkinnedMesh would otherwise compute them once from world-space bone matrices
    mesh.boundingSphere = horseGeometry().boundingSphere.clone();
    mesh.boundingBox = horseGeometry().boundingBox.clone();
    mesh.frustumCulled = true;
    mesh.name = 'horse_' + def.id;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    const hairMat = hairMaterial(def);
    const hair = new T.SkinnedMesh(hairGeometry(), hairMat);
    hair.bind(skeleton, new T.Matrix4());
    hair.boundingSphere = mesh.boundingSphere;
    hair.boundingBox = mesh.boundingBox;
    hair.name = 'hair_' + def.id;
    hair.castShadow = true;
    hair.receiveShadow = true;
    group.add(hair);
    // far away the strand cards are skipped (the painted mane remains)
    const setLod = (lod) => {
      hair.visible = lod !== 'lo';
    };

    // sockets
    const saddleSocket = new T.Object3D();
    saddleSocket.name = 'Spine_Saddle_Socket';
    saddleSocket.position.copy(A3(RG.saddle)).sub(J.body);
    body.add(saddleSocket);

    const bridleSocket = new T.Object3D();
    bridleSocket.name = 'Head_Bridle_Socket';
    bridleSocket.quaternion.copy(HEAD_Q);
    head.add(bridleSocket);

    const anchor = new T.Object3D();
    anchor.name = 'RiderCameraAnchor';
    anchor.position.copy(A3(RG.anchor)).sub(J.body);
    body.add(anchor);

    const withers = new T.Object3D();
    withers.position.copy(A3(RG.withers)).sub(J.body);
    body.add(withers);

    // invisible raycast targets
    const hitMat = new T.MeshBasicMaterial({ visible: false });
    const hb1 = new T.Mesh(new T.BoxGeometry(1.0, 1.9, 2.7), hitMat);
    hb1.position.set(0, 1.15, 0.05);
    const hb2 = new T.Mesh(new T.BoxGeometry(0.55, 0.95, 1.0), hitMat);
    hb2.position.set(0, 1.95, 1.45);
    group.add(hb1, hb2);

    return {
      group,
      mesh,
      material,
      hairMaterial: hairMat,
      setLod,
      bones: { root, body, neck, head, tail, legs },
      sockets: { saddle: saddleSocket, bridle: bridleSocket, withers },
      anchor,
      hitboxes: [hb1, hb2],
    };
  };

  /** Frees the per-horse materials (geometry is shared). */
  HR.disposeHorse = (h) => {
    h.material.dispose();
    h.hairMaterial.dispose();
  };

  // ---------------------------------------------------------------- animation

  /** Per-horse animation state. */
  HR.makeAnimState = (seed) => ({
    phase: 0,
    prof: Object.assign({}, HR.GAITS[0]),
    offsets: HR.GAITS[0].legs.slice(),
    lastT: [0, 0, 0, 0],
    drinkW: 0,
    t: seed * 13.7,
    seed,
    idleLookY: 0,
    idleLookX: 0,
    idleTarget: 0,
    idleTimer: 0,
  });

  const PROF_KEYS = ['freq', 'vert', 'lat', 'roll', 'pitch', 'vib', 'legA', 'knee', 'duty', 'nod2', 'nod1'];

  /** Gait profile blended by absolute speed (m/s) for a horse with the given speed multiplier. */
  HR.sampleProfile = (speed, mult, out) => {
    const G = HR.GAITS;
    let a = G[0], b = G[0], t = 0;
    if (speed > 0) {
      a = G[G.length - 1];
      b = a;
      for (let i = 1; i < G.length; i++) {
        const lo = G[i - 1].speed * mult, hi = G[i].speed * mult;
        if (speed <= hi) {
          a = G[i - 1];
          b = G[i];
          t = HR.invLerp(lo, hi, speed);
          break;
        }
      }
    }
    for (const k of PROF_KEYS) out[k] = a[k] + (b[k] - a[k]) * t;
    return out;
  };

  const tmpProf = {};

  /**
   * Animates bones. speed = signed m/s, mult = speed multiplier, gait = current gait index,
   * steer = -1..1, drinking = bool. onStrike(legIndex, strength) is called on hoof strikes.
   */
  HR.animateHorse = (h, dt, speed, mult, gait, steer, drinking, onStrike) => {
    const A = h.anim;
    const bones = h.bones;
    A.t += dt;
    const sp = Math.abs(speed);
    HR.sampleProfile(sp, mult, tmpProf);
    const k = 1 - Math.exp(-6 * dt);
    for (const key of PROF_KEYS) A.prof[key] += (tmpProf[key] - A.prof[key]) * k;
    const P = A.prof;

    const target = HR.GAITS[gait].legs;
    for (let i = 0; i < 4; i++) A.offsets[i] += (target[i] - A.offsets[i]) * k;

    const dir = speed < 0 ? -1 : 1;
    A.phase = (A.phase + P.freq * Math.PI * 2 * dt * (sp > 0.02 ? 1 : 0.0)) % (Math.PI * 2);
    const ph = A.phase;
    const walkSpeed = HR.GAITS[1].speed * mult;
    const motion = HR.clamp(sp / Math.max(0.01, walkSpeed * 0.6), 0, 1);

    // legs
    for (let i = 0; i < 4; i++) {
      const leg = bones.legs[i];
      let t = (ph / (Math.PI * 2) + A.offsets[i]) % 1;
      if (t < 0) t += 1;
      const d = HR.clamp(P.duty, 0.2, 0.9);
      let ang, flex;
      if (t < d) {
        ang = P.legA * (1 - (2 * t) / d);
        flex = 0.04;
      } else {
        const s = (t - d) / (1 - d);
        ang = -P.legA + 2 * P.legA * HR.smooth(s);
        flex = P.knee * Math.sin(Math.PI * s);
      }
      ang *= motion * dir;
      flex *= motion;
      leg.upper.rotation.x = -ang;
      leg.lower.rotation.x = leg.front ? flex : flex * 0.85;
      if (onStrike && motion > 0.3 && A.lastT[i] > 0.8 && t < 0.2) onStrike(i, P.legA);
      A.lastT[i] = t;
    }

    // body motion
    const breathe = Math.sin(A.t * 1.6 + A.seed) * 0.004;
    bones.body.position.y = J.body.y + breathe + P.vert * Math.sin(ph * 2) * motion;
    bones.body.rotation.x = P.pitch * HR.deg * Math.sin(ph + Math.PI / 2) * motion;
    bones.body.rotation.z = P.roll * 0.4 * HR.deg * Math.sin(ph) * motion + steer * 0.05 * HR.clamp(sp / 6, 0, 1);

    // idle head behaviour when standing
    A.idleTimer -= dt;
    if (A.idleTimer <= 0) {
      const r = HR.hash2(Math.floor(A.t * 10), 7, A.seed);
      A.idleTimer = 2.5 + r * 5;
      A.idleTarget = (r - 0.5) * 0.7;
    }
    const idle = 1 - motion;
    A.idleLookY = HR.damp(A.idleLookY, A.idleTarget * idle, 1.5, dt);
    A.idleLookX = HR.damp(A.idleLookX, (Math.sin(A.t * 0.23 + A.seed) * 0.08) * idle, 1.5, dt);

    // drinking pose
    A.drinkW = HR.moveTowards(A.drinkW, drinking ? 1 : 0, dt / 0.9);
    const dw = HR.smooth(A.drinkW);

    const nod = (P.nod2 * Math.sin(ph * 2 + 0.6) + P.nod1 * Math.sin(ph - 0.4)) * motion;
    A.riddenW = HR.damp(A.riddenW || 0, h.ridden ? 1 : 0, 2, dt);
    const carriage = A.riddenW * 0.24 + HR.clamp(sp / 12, 0, 1) * 0.2;
    bones.neck.rotation.x = nod + A.idleLookX * (1 - A.riddenW) + HR.lerp(carriage, 1.12, dw);
    bones.neck.rotation.y = A.idleLookY - steer * 0.18 * motion;
    bones.head.rotation.x = dw * 0.32 + nod * 0.4;

    // tail
    bones.tail.rotation.z = Math.sin(A.t * 1.7 + A.seed) * 0.22 * (1 - motion * 0.6);
    bones.tail.rotation.x = HR.clamp(sp / 12, 0, 1) * 0.55 + motion * 0.08;

    // jump pose: push off with the hind legs, tuck the front legs, arch over the fence, reach for the landing
    const JP = h.jump, Bk = h.balk;
    A.jumpW = HR.moveTowards(A.jumpW || 0, JP ? 1 : 0, dt * (JP ? 10 : 4));
    if (JP) A.jumpU = HR.clamp(JP.t / JP.T, 0, 1);
    if (A.jumpW > 0.001) {
      const u = JP ? A.jumpU : 1;
      const w = HR.smooth(A.jumpW);
      const bump = (a, b) => (u <= a || u >= b ? 0 : Math.sin((Math.PI * (u - a)) / (b - a)));
      const pitch = -0.3 * Math.sin(2 * Math.PI * u);
      const fU = -0.95 * bump(0.02, 0.72) - 0.3 * bump(0.7, 1.0);
      const fK = 1.9 * bump(0.04, 0.7);
      const hU = 0.55 * (u < 0.28 ? 1 - u / 0.28 : 0) - 0.55 * bump(0.3, 0.88);
      const hK = 1.3 * bump(0.3, 0.88);
      for (const leg of bones.legs) {
        leg.upper.rotation.x = HR.lerp(leg.upper.rotation.x, leg.front ? fU : hU, w);
        leg.lower.rotation.x = HR.lerp(leg.lower.rotation.x, leg.front ? fK : hK, w);
      }
      bones.body.rotation.x = HR.lerp(bones.body.rotation.x, pitch, w);
      bones.neck.rotation.x += 0.28 * Math.sin(Math.PI * u) * w;
      bones.tail.rotation.x = HR.lerp(bones.tail.rotation.x, 0.75 * Math.sin(Math.PI * u), w);
    }

    // refusal pose: sliding stop – front legs braced, hind legs under the body, head up
    const refuseTarget = Bk && !Bk.runOut ? Math.sin(Math.PI * HR.clamp(Bk.t / Bk.dur, 0, 1)) : 0;
    A.refuseW = HR.damp(A.refuseW || 0, refuseTarget, 10, dt);
    if (A.refuseW > 0.001) {
      const w = A.refuseW;
      for (const leg of bones.legs) {
        leg.upper.rotation.x = HR.lerp(leg.upper.rotation.x, leg.front ? -0.42 : -0.32, w);
        leg.lower.rotation.x = HR.lerp(leg.lower.rotation.x, leg.front ? 0.05 : 0.55, w);
      }
      bones.body.rotation.x = HR.lerp(bones.body.rotation.x, -0.14, w);
      bones.body.position.y -= 0.08 * w;
      bones.neck.rotation.x -= 0.3 * w;
    }

    // natural behaviour (h.act = { kind, t, T, side }): rear, buck, playful hop, pawing, head toss, shake, resting a hind leg
    const act = h.act;
    if (act) {
      A.actKind = act.kind;
      A.actU = HR.clamp(act.t / act.T, 0, 1);
      A.actSide = act.side || 1;
      A.actAmp = act.amp || 1;
    }
    A.actW = HR.moveTowards(A.actW || 0, act ? 1 : 0, dt * (act ? 8 : 2.5));
    bones.body.position.z = J.body.z;
    if (A.actW > 0.001 && A.actKind) actPose(A, bones, HR.smooth(A.actW), A.t);

    return P;
  };

  const ss = (a, b, x) => HR.smooth(HR.clamp((x - a) / (b - a), 0, 1));
  const lerpTo = (o, k, v, w) => (o[k] = o[k] + (v - o[k]) * w);
  /** Blends one behaviour pose over the gait pose (u = 0..1 through the action, w = blend weight). */
  function actPose(A, bones, w, time) {
    const u = A.actU, kind = A.actKind, side = A.actSide, amp = A.actAmp;
    const L = bones.legs, body = bones.body, neck = bones.neck, head = bones.head, tail = bones.tail;
    if (kind === 'rear') {
      // up on the hind legs: body pitched nose-up round the hips, hind legs under the body, front legs paddling
      const e = ss(0, 0.32, u) * (1 - ss(0.7, 1, u)) * w * amp;
      const pad = Math.sin(time * 9);
      lerpTo(body.rotation, 'x', -0.78, e);
      body.position.y += 0.37 * e;
      body.position.z -= 0.06 * e;
      for (const leg of L) {
        if (leg.front) {
          lerpTo(leg.upper.rotation, 'x', -1.05 + 0.28 * pad, e);
          lerpTo(leg.lower.rotation, 'x', 1.75 + 0.3 * Math.sin(time * 9 + 1.2), e);
        } else {
          lerpTo(leg.upper.rotation, 'x', 1.02, e);
          lerpTo(leg.lower.rotation, 'x', 0.62, e);
        }
      }
      lerpTo(neck.rotation, 'x', 0.38, e);
      head.rotation.x += 0.22 * e;
      lerpTo(tail.rotation, 'x', 0.25, e);
    } else if (kind === 'buck') {
      // hindquarters thrown up, hind legs kicking out, head down, front legs braced
      const e = Math.sin(Math.PI * u) * w * amp;
      const kick = ss(0.25, 0.5, u) * (1 - ss(0.62, 0.95, u));
      lerpTo(body.rotation, 'x', 0.34, e);
      body.position.y += 0.1 * e;
      body.position.z += 0.36 * e;
      for (const leg of L) {
        if (leg.front) {
          lerpTo(leg.upper.rotation, 'x', -0.36, e);
          lerpTo(leg.lower.rotation, 'x', 0.05, e);
        } else {
          lerpTo(leg.upper.rotation, 'x', -0.3 - 0.75 * kick, e);
          lerpTo(leg.lower.rotation, 'x', 0.35 - 0.3 * kick, e);
        }
      }
      lerpTo(neck.rotation, 'x', 0.95, e);
      lerpTo(tail.rotation, 'x', 0.9, e);
    } else if (kind === 'hop') {
      // a playful leap: all four off the ground, legs tucked
      const s = Math.sin(Math.PI * u);
      const e = w * amp;
      body.position.y += 0.34 * s * e;
      body.rotation.x += -0.16 * Math.sin(2 * Math.PI * u) * e;
      for (const leg of L) {
        lerpTo(leg.upper.rotation, 'x', leg.front ? -0.55 : 0.3, s * e);
        lerpTo(leg.lower.rotation, 'x', leg.front ? 1.25 : 0.75, s * e);
      }
      neck.rotation.x += -0.15 * s * e;
      lerpTo(tail.rotation, 'x', 0.7, s * e);
    } else if (kind === 'paw') {
      // one front hoof scrapes the ground, three times
      const e = ss(0, 0.12, u) * (1 - ss(0.88, 1, u)) * w;
      const c = Math.max(0, Math.sin(u * Math.PI * 2 * 3));
      const leg = L[side > 0 ? 0 : 1];
      lerpTo(leg.upper.rotation, 'x', -0.55 * c + 0.12, e);
      lerpTo(leg.lower.rotation, 'x', 1.25 * c + 0.05, e);
      neck.rotation.x += 0.3 * e;
      neck.rotation.y += 0.12 * side * e;
    } else if (kind === 'toss') {
      // head thrown up and shaken
      const e = Math.sin(Math.PI * u) * w * amp;
      neck.rotation.x += -0.5 * e;
      neck.rotation.y += 0.22 * Math.sin(u * Math.PI * 4) * e;
      head.rotation.x += -0.25 * e;
    } else if (kind === 'shake') {
      // a shake from the head down the body (after a roll, or against flies)
      const e = ss(0, 0.15, u) * (1 - ss(0.75, 1, u)) * w;
      const f = Math.sin(time * 38);
      neck.rotation.y += 0.32 * f * e;
      neck.rotation.x += 0.1 * e;
      body.rotation.z += 0.05 * Math.sin(time * 38 - 1.2) * e * ss(0.25, 0.45, u);
      tail.rotation.z += 0.5 * f * e;
    } else if (kind === 'rest') {
      // dozing: weight off one hind leg (hip dropped, hoof tipped), head low
      const e = ss(0, 0.15, u) * (1 - ss(0.85, 1, u)) * w;
      const leg = L[side > 0 ? 2 : 3];
      lerpTo(leg.lower.rotation, 'x', 0.5, e);
      lerpTo(leg.upper.rotation, 'x', 0.16, e);
      body.rotation.z += 0.035 * side * e;
      body.position.y -= 0.025 * e;
      neck.rotation.x += 0.3 * e;
    } else if (kind === 'swish') {
      const e = Math.sin(Math.PI * u) * w;
      tail.rotation.z += 0.6 * Math.sin(time * 14) * e;
      tail.rotation.x += 0.2 * e;
    }
  }

  // ---------------------------------------------------------------- tack models

  const tackCache = new Map();
  let tackMaterial = null;

  function tackMat() {
    if (!tackMaterial) tackMaterial = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.05, side: T.DoubleSide });
    return tackMaterial;
  }

  function P(parts, geo, pos, color, q, scale) {
    parts.push({ geo, matrix: HR.trs(pos, q || null, scale || null), color: HR.col(color), uv: 'solid' });
  }

  // ---------------------------------------------------------------- tack fitted to the sculpted body
  // HR.HORSE_GLB.tack holds surface samples (point + normal): the back/barrel under the saddle (saddle
  // socket frame), a ring around the girth, and strap paths over the head (bridle socket frame).
  const readPts = (arr) => {
    const out = [];
    for (let i = 0; i < arr.length; i += 6) out.push({ p: V(arr[i], arr[i + 1], arr[i + 2]), n: V(arr[i + 3], arr[i + 4], arr[i + 5]).normalize() });
    return out;
  };
  let TKC = null;
  const TK = () => {
    if (TKC) return TKC;
    const t = GLB.tack;
    TKC = { back: readPts(t.back), nt: t.nt, nz: t.nz, girth: readPts(t.girth), bit: t.bit.map((b) => V(b[0], b[1], b[2])) };
    for (const k of ['crown', 'throat', 'brow', 'nose', 'cheekL', 'cheekR']) TKC[k] = readPts(t[k]);
    return TKC;
  };

  /** Sweeps a 2D profile [(side, out)] along surface points. */
  function sweep(parts, pts, profile, color, closed) {
    const pos = [], idx = [];
    const N = pts.length, M = profile.length;
    if (N < 2) return;
    const tg = new T.Vector3(), side = new T.Vector3();
    for (let i = 0; i < N; i++) {
      const a = pts[closed ? (i - 1 + N) % N : Math.max(0, i - 1)].p, b = pts[closed ? (i + 1) % N : Math.min(N - 1, i + 1)].p;
      tg.copy(b).sub(a).normalize();
      const n = pts[i].n;
      side.crossVectors(tg, n).normalize();
      for (const [sx, hy] of profile) {
        const q = pts[i].p.clone().addScaledVector(side, sx).addScaledVector(n, hy);
        pos.push(q.x, q.y, q.z);
      }
    }
    const segs = closed ? N : N - 1;
    for (let i = 0; i < segs; i++) {
      const i2 = (i + 1) % N;
      for (let k = 0; k < M; k++) {
        const k2 = (k + 1) % M;
        idx.push(i * M + k, i * M + k2, i2 * M + k2, i * M + k, i2 * M + k2, i2 * M + k);
      }
    }
    if (!closed) for (const i of [0, N - 1]) for (let k = 1; k < M - 1; k++) idx.push(i * M, i * M + k, i * M + k + 1);
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    parts.push({ geo: g, color: HR.col(color), uv: 'solid' });
  }
  const strapProfile = (w, t, lift) => [[-w / 2, lift], [w / 2, lift], [w / 2, lift + t], [-w / 2, lift + t]];
  const ropeProfile = (r, lift) => {
    const out = [];
    for (let k = 0; k < 8; k++) out.push([Math.cos((k / 8) * Math.PI * 2) * r, lift + r + Math.sin((k / 8) * Math.PI * 2) * r]);
    return out;
  };

  /** A thick panel lying on the back grid between rows i0..i1 and columns j0..j1. */
  function panel(parts, i0, i1, j0, j1, liftFn, thick, color) {
    const G = TK(), nt = G.nt;
    const W = j1 - j0 + 1, H = i1 - i0 + 1;
    const pos = [], idx = [];
    for (let layer = 0; layer < 2; layer++) {
      for (let i = i0; i <= i1; i++) {
        for (let j = j0; j <= j1; j++) {
          const g = G.back[i * nt + j];
          const q = g.p.clone().addScaledVector(g.n, liftFn(i, j) + (layer ? thick : 0));
          pos.push(q.x, q.y, q.z);
        }
      }
    }
    const id = (layer, i, j) => layer * W * H + (i - i0) * W + (j - j0);
    for (let i = i0; i < i1; i++) {
      for (let j = j0; j < j1; j++) {
        idx.push(id(1, i, j), id(1, i + 1, j), id(1, i + 1, j + 1), id(1, i, j), id(1, i + 1, j + 1), id(1, i, j + 1));
        idx.push(id(0, i, j), id(0, i + 1, j + 1), id(0, i + 1, j), id(0, i, j), id(0, i, j + 1), id(0, i + 1, j + 1));
      }
    }
    const rim = (list) => {
      for (let k = 0; k < list.length - 1; k++) {
        const [a, b] = [list[k], list[k + 1]];
        idx.push(id(0, a[0], a[1]), id(0, b[0], b[1]), id(1, b[0], b[1]), id(0, a[0], a[1]), id(1, b[0], b[1]), id(1, a[0], a[1]));
      }
    };
    const edge = [];
    for (let j = j0; j <= j1; j++) edge.push([i0, j]);
    for (let i = i0 + 1; i <= i1; i++) edge.push([i, j1]);
    for (let j = j1 - 1; j >= j0; j--) edge.push([i1, j]);
    for (let i = i1 - 1; i >= i0; i--) edge.push([i, j0]);
    rim(edge);
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    parts.push({ geo: g, color: HR.col(color), uv: 'solid' });
  }
  const at = (i, j, lift) => {
    const G = TK();
    const g = G.back[i * G.nt + j];
    return g.p.clone().addScaledVector(g.n, lift || 0);
  };

  /** Stirrup leather hanging straight down from a point on the flap, with an iron (or wooden stirrup). */
  function stirrupSet(parts, top, drop, leather, iron, western) {
    const bot = top.clone().add(V(0, -drop, 0));
    if (western) {
      P(parts, new T.BoxGeometry(0.03, drop, 0.16), top.clone().add(bot).multiplyScalar(0.5), leather);
      P(parts, new T.BoxGeometry(0.06, 0.05, 0.13), bot.clone().add(V(0, -0.03, 0)), iron);
      return;
    }
    P(parts, new T.BoxGeometry(0.012, drop, 0.028), top.clone().add(bot).multiplyScalar(0.5), leather);
    parts.push({ geo: new T.TorusGeometry(0.06, 0.011, 6, 14), matrix: HR.trs(bot.clone().add(V(0, -0.055, 0)), HR.eulerQ(0, Math.PI / 2, 0)), color: HR.col(iron), uv: 'solid' });
    P(parts, new T.BoxGeometry(0.1, 0.012, 0.05), bot.clone().add(V(0, -0.11, 0)), iron);
  }

  const SADDLES = {
    jumping: { pad: '#22325c', padRows: [2, 13], padCols: [3, 19], padT: 0.014, seat: '#8a5530', flap: '#8a5530', flapRows: [7, 12], flapCols: 2, roll: '#6e4122', girth: '#b49770', leather: '#5e3a1e', iron: '#c4c8cc', drop: 0.34 },
    dressage: { pad: '#f2f2f2', padRows: [1, 13], padCols: [2, 20], padT: 0.014, seat: '#141414', flap: '#121212', flapRows: [5, 11], flapCols: 0, roll: '#1e1e1e', girth: '#141414', leather: '#141414', iron: '#c4c8cc', drop: 0.42 },
    western: { pad: '#8c2f2a', padRows: [2, 13], padCols: [4, 18], padT: 0.03, seat: '#7a4524', flap: '#6b3d1e', flapRows: [3, 12], flapCols: 3, roll: null, girth: '#3a2a1a', leather: '#7a4524', iron: '#5a3418', drop: 0.4, western: true },
  };

  function buildSaddle(id) {
    const st = SADDLES[id] || SADDLES.jumping;
    const parts = [];
    const L0 = 0.006;
    // saddle pad / blanket
    panel(parts, st.padRows[0], st.padRows[1], st.padCols[0], st.padCols[1], () => L0, st.padT, st.pad);
    const base = L0 + st.padT + 0.003;
    // flaps (skirts) down both sides
    for (const [c0, c1] of [[st.flapCols, 8], [14, 22 - st.flapCols]]) panel(parts, st.flapRows[0], st.flapRows[1], c0, c1, () => base, 0.012, st.flap);
    // seat: dips in the middle, rises to the cantle (back) and pommel (front)
    const seatLift = (i) => base + 0.018 + [0, 0, 0, 0, 0.085, 0.045, 0.02, 0.008, 0.004, 0.006, 0.02, 0.045, 0.07][i] || base;
    panel(parts, 4, 12, 8, 14, (i) => seatLift(i), 0.028, st.seat);
    // pommel arch and cantle: rolls following the back's cross-section
    const roll = (row, j0, j1, lift, r, color) => {
      const G = TK(), pts = [];
      for (let j = j0; j <= j1; j++) {
        const g = G.back[row * G.nt + j];
        pts.push({ p: g.p.clone().addScaledVector(g.n, lift), n: g.n });
      }
      sweep(parts, pts, ropeProfile(r, 0), color, false);
    };
    const pr = st.western ? 0.045 : 0.032, cr = id === 'dressage' ? 0.042 : 0.03;
    roll(12, 8, 14, seatLift(12) - 0.03, pr, st.seat);
    roll(4, 8, 14, seatLift(4) - 0.03, cr, st.seat);
    const pom = at(12, 11, seatLift(12) + 2 * pr - 0.03);
    if (st.roll) {
      for (const j of [6, 16]) P(parts, new T.SphereGeometry(1, 10, 8), at(12, j, base + 0.03), st.roll, HR.eulerQ(0.3, 0, 0), V(0.035, 0.11, 0.05));
    }
    if (st.western) {
      P(parts, new T.CylinderGeometry(0.026, 0.032, 0.06, 10), pom.clone().add(V(0, 0.01, 0.01)), "#5a3418");
      P(parts, new T.CylinderGeometry(0.055, 0.05, 0.02, 14), pom.clone().add(V(0, 0.045, 0.01)), "#4a2a12");
    }
    // stirrups hang from the flaps
    for (const j of [5, 17]) stirrupSet(parts, at(10, j, base + 0.02), st.drop, st.leather, st.iron, st.western);
    // girth under the belly, from flap to flap
    const G = TK();
    sweep(parts, G.girth.slice(5, 32), strapProfile(0.075, 0.012, 0.004), st.girth, false);
    return { parts, pommel: pom.clone().add(V(0, 0.02, 0)) };
  }

  function buildBridle(id) {
    const G = TK();
    const parts = [];
    if (id === 'rope') {
      const rope = '#c9b48a';
      sweep(parts, G.crown, ropeProfile(0.01, 0.002), rope, false);
      sweep(parts, G.nose, ropeProfile(0.01, 0.002), rope, true);
      for (const ch of [G.cheekL, G.cheekR]) sweep(parts, ch.filter((q) => q.p.y < 0.41), ropeProfile(0.009, 0.002), rope, false);
      const under = G.nose[0];
      P(parts, new T.SphereGeometry(0.026, 8, 6), under.p.clone().addScaledVector(under.n, 0.02), '#b39c70');
      for (const ch of [G.cheekL, G.cheekR]) {
        const k = ch.filter((q) => q.p.y < 0.41).pop();
        if (k) P(parts, new T.SphereGeometry(0.02, 8, 6), k.p.clone().addScaledVector(k.n, 0.012), '#b39c70');
      }
      const a = under.p.clone().addScaledVector(under.n, 0.04);
      return { parts, attach: [a.clone().add(V(0.01, 0, 0)), a.clone().add(V(-0.01, 0, 0))], reinColor: rope, reinWidth: 0.026 };
    }
    const dark = id === 'classic' ? '#5a321a' : '#151515';
    const accent = id === 'classic' ? '#5a321a' : '#f2f2f2';
    sweep(parts, G.crown, strapProfile(0.026, 0.005, 0.003), dark, false);
    sweep(parts, G.throat, strapProfile(0.014, 0.004, 0.003), dark, false);
    sweep(parts, G.brow, strapProfile(0.022, 0.005, 0.004), accent, false);
    for (const ch of [G.cheekL, G.cheekR]) sweep(parts, ch.filter((q) => q.p.y < 0.5), strapProfile(0.02, 0.005, 0.004), dark, false);
    sweep(parts, G.nose, strapProfile(id === 'dressagebridle' ? 0.045 : 0.032, 0.006, 0.004), id === 'dressagebridle' ? '#f2f2f2' : dark, true);
    // bit: mouthpiece and rings at the corners of the mouth
    const [b0, b1] = G.bit;
    const mid = b0.clone().add(b1).multiplyScalar(0.5);
    P(parts, new T.CylinderGeometry(0.007, 0.007, b0.distanceTo(b1) + 0.03, 6), mid, '#c8ccd0', HR.eulerQ(0, 0, Math.PI / 2));
    const rings = [];
    for (const b of [b0, b1]) {
      const sx = Math.sign(b.x);
      const c = b.clone().add(V(sx * 0.016, 0, 0));
      parts.push({ geo: new T.TorusGeometry(0.024, 0.005, 6, 14), matrix: HR.trs(c, HR.eulerQ(0, Math.PI / 2, 0)), color: HR.col('#c8ccd0'), uv: 'solid' });
      if (id === 'dressagebridle') parts.push({ geo: new T.TorusGeometry(0.024, 0.005, 6, 14), matrix: HR.trs(c.clone().add(V(0, -0.05, 0.02)), HR.eulerQ(0, Math.PI / 2, 0)), color: HR.col('#c8ccd0'), uv: 'solid' });
      rings.push(c.clone().add(V(sx * 0.005, 0.0, 0.022)));
    }
    return { parts, attach: rings, reinColor: dark, reinWidth: 0.02 };
  }

  /** Returns { mesh, info } for a tack item. Geometry is cached and shared. */
  HR.buildTack = function (id) {
    const def = HR.tackById(id);
    if (!tackCache.has(id)) {
      const built = def.slot === 'saddle' ? buildSaddle(id) : buildBridle(id);
      tackCache.set(id, { geo: HR.mergeParts(built.parts), info: built });
    }
    const cached = tackCache.get(id);
    const mesh = new T.Mesh(cached.geo, tackMat());
    mesh.name = 'tack_' + id;
    mesh.castShadow = mesh.receiveShadow = true;
    return { mesh, info: cached.info };
  };

  // ---------------------------------------------------------------- reins

  const SEG = 8;
  const _a = new T.Vector3(), _b = new T.Vector3(), _c = new T.Vector3(), _p = new T.Vector3(), _side = new T.Vector3(), _dir = new T.Vector3();

  /** Two sagging leather ribbons from the bit to the rider's hands or the saddle. World-space dynamic mesh. */
  HR.Reins = class {
    constructor(scene) {
      const verts = 2 * (SEG + 1) * 2;
      this.positions = new Float32Array(verts * 3);
      const normals = new Float32Array(verts * 3);
      for (let i = 0; i < verts; i++) normals[i * 3 + 1] = 1;
      const idx = [];
      for (let r = 0; r < 2; r++) {
        const o = r * (SEG + 1) * 2;
        for (let i = 0; i < SEG; i++) {
          const a = o + i * 2;
          idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(this.positions, 3));
      g.setAttribute('normal', new T.BufferAttribute(normals, 3));
      g.setIndex(idx);
      this.material = new T.MeshStandardMaterial({ color: 0x5a321a, side: T.DoubleSide, roughness: 0.55 });
      this.mesh = new T.Mesh(g, this.material);
      this.mesh.frustumCulled = false;
      this.mesh.visible = false;
      scene.add(this.mesh);
    }
    setStyle(color, width) {
      this.material.color.set(color);
      this.width = width;
    }
    /** a0/a1 = bit points, b0/b1 = hand / saddle points (world). sag in metres. */
    update(a0, a1, b0, b1, sag) {
      const pos = this.positions;
      const w = (this.width || 0.02) / 2;
      const pairs = [[a0, b0], [a1, b1]];
      for (let r = 0; r < 2; r++) {
        const A = pairs[r][0], Bp = pairs[r][1];
        _c.copy(A).add(Bp).multiplyScalar(0.5);
        _c.y -= sag;
        _dir.copy(Bp).sub(A).normalize();
        _side.crossVectors(_dir, HR.UP);
        if (_side.lengthSq() < 1e-6) _side.set(1, 0, 0);
        _side.normalize().multiplyScalar(w);
        for (let i = 0; i <= SEG; i++) {
          const t = i / SEG;
          const u = 1 - t;
          _p.set(
            u * u * A.x + 2 * u * t * _c.x + t * t * Bp.x,
            u * u * A.y + 2 * u * t * _c.y + t * t * Bp.y,
            u * u * A.z + 2 * u * t * _c.z + t * t * Bp.z
          );
          const k = (r * (SEG + 1) * 2 + i * 2) * 3;
          pos[k] = _p.x - _side.x;
          pos[k + 1] = _p.y - _side.y;
          pos[k + 2] = _p.z - _side.z;
          pos[k + 3] = _p.x + _side.x;
          pos[k + 4] = _p.y + _side.y;
          pos[k + 5] = _p.z + _side.z;
        }
      }
      this.mesh.geometry.attributes.position.needsUpdate = true;
      this.mesh.visible = true;
    }
    hide() {
      this.mesh.visible = false;
    }
  };

  HR._tmpVec = [_a, _b];
})(window.HR);
