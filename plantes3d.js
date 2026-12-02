// =====================================================================
//  UVEA · les 5 plantes du massif T04 en 3D (three.js, sans modèle à charger)
//  Tout passe par A-Frame 1.5.0 (il fournit le moteur three.js) :
//  composants plante-3d / plateau-3d / tourner-au-doigt (AR et fiche),
//  et vignettes du tableau de bord.
//  Unités : la largeur du tracker vaut 1. Une plante fait environ 0,35 de haut.
// =====================================================================

(function () {
  const T = window.THREE;
  if (!T) { console.warn('plantes3d.js : THREE introuvable'); return; }

  // Hasard reproductible : la même plante a toujours la même forme
  function hasard(graine) {
    let a = graine >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const couleur = (hex) => new T.Color(hex);
  const ANGLE_OR = Math.PI * (3 - Math.sqrt(5)); // spirale des rosettes

  // Dégradé de couleur le long de l'axe Y d'une géométrie (base -> pointe)
  function degrade(geo, base, pointe, debut = 0.55) {
    geo.computeBoundingBox();
    const { min, max } = geo.boundingBox;
    const pos = geo.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    const c = new T.Color();
    for (let i = 0; i < pos.count; i++) {
      const k = (pos.getY(i) - min.y) / (max.y - min.y || 1);
      const t = Math.max(0, (k - debut) / (1 - debut));
      c.copy(base).lerp(pointe, t);
      cols.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new T.BufferAttribute(cols, 3));
    return geo;
  }

  // Beaucoup de copies d'une même forme en un seul appel de dessin
  function instances(geo, mat, liste) {
    const mesh = new T.InstancedMesh(geo, mat, liste.length);
    const m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler();
    liste.forEach((it, i) => {
      e.set(it.rx || 0, it.ry || 0, it.rz || 0, 'YXZ');
      q.setFromEuler(e);
      m.compose(new T.Vector3(it.x || 0, it.y || 0, it.z || 0), q, new T.Vector3(it.sx || 1, it.sy || 1, it.sz || 1));
      mesh.setMatrixAt(i, m);
      if (it.c) mesh.setColorAt(i, it.c);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    return mesh;
  }

  const matiere = (opts) => new T.MeshStandardMaterial(Object.assign({ roughness: 0.75, metalness: 0, flatShading: true }, opts));

  // ---------- Le socle : graviers blancs comme sur la maquette ----------
  function graviers(rayon, graine) {
    const g = new T.Group();
    const r = hasard(graine);
    const disque = new T.Mesh(new T.CylinderGeometry(rayon, rayon * 1.04, 0.012, 32), matiere({ color: 0xcfd3c6, flatShading: false }));
    disque.position.y = 0.006;
    g.add(disque);
    const caillou = new T.IcosahedronGeometry(0.014, 0);
    const teintes = [0xf1ece1, 0xe3d6bf, 0xd2c3a8, 0xfaf8f2, 0xb9a88c];
    const liste = [];
    for (let i = 0; i < 70; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * rayon * 0.95;
      const s = 0.6 + r() * 0.9;
      liste.push({ x: Math.cos(a) * d, y: 0.014, z: Math.sin(a) * d, rx: r() * 3, ry: r() * 3, sx: s, sy: s * 0.6, sz: s * 0.8, c: couleur(teintes[i % teintes.length]) });
    }
    g.add(instances(caillou, matiere({ color: 0xffffff }), liste));
    return g;
  }

  // ---------- Rosette générique (aloès, echeveria, joubarbe) ----------
  function rosette(geo, mat, opts, r) {
    const liste = [];
    for (let i = 0; i < opts.nombre; i++) {
      const k = i / opts.nombre;                 // 0 = coeur, 1 = extérieur
      const angle = i * ANGLE_OR;
      const incl = opts.inclMin + (opts.inclMax - opts.inclMin) * Math.pow(k, 0.8);
      const taille = opts.tailleMin + (opts.tailleMax - opts.tailleMin) * Math.pow(k, 0.6);
      const ecart = opts.ecart * k;
      liste.push({
        x: Math.sin(angle) * ecart, y: opts.hauteur || 0.02, z: Math.cos(angle) * ecart,
        ry: angle, rx: incl + (r() - 0.5) * 0.12,
        sx: taille, sy: taille * (0.9 + r() * 0.2), sz: taille,
        c: opts.teinte ? opts.teinte(r) : undefined,
      });
    }
    return instances(geo, mat, liste);
  }

  // Feuille pointue : cône aplati, posé par sa base
  function feuillePointue(longueur, largeur, epaisseur) {
    const geo = new T.ConeGeometry(largeur, longueur, 5, 3);
    geo.translate(0, longueur / 2, 0);
    geo.scale(1, 1, epaisseur);
    return geo;
  }

  // Feuille charnue : goutte allongée
  function feuilleCharnue(longueur, largeur, epaisseur) {
    const geo = new T.SphereGeometry(1, 10, 8);
    geo.scale(largeur, longueur / 2, epaisseur);
    geo.translate(0, longueur / 2, 0);
    // pointe un peu effilée
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / longueur;
      const f = y > 0.6 ? 1 - (y - 0.6) * 1.2 : 1;
      pos.setX(i, pos.getX(i) * f);
      pos.setZ(i, pos.getZ(i) * f);
    }
    geo.computeVertexNormals();
    return geo;
  }

  function aloes() {
    const g = new T.Group(), r = hasard(11);
    const geo = degrade(feuillePointue(0.2, 0.022, 0.42), couleur(0x3f7a4a), couleur(0x24502f), 0.1);
    const mat = matiere({ vertexColors: true, color: 0xffffff });
    g.add(rosette(geo, mat, { nombre: 46, inclMin: 0.15, inclMax: 1.25, tailleMin: 0.55, tailleMax: 1.05, ecart: 0.035,
      teinte: (r) => couleur(0xffffff).multiplyScalar(0.85 + r() * 0.25) }, r));
    // ponctuations blanches et filaments au bout des feuilles
    const point = new T.SphereGeometry(0.0035, 4, 3);
    const pts = [];
    for (let i = 0; i < 160; i++) {
      const a = r() * Math.PI * 2, d = 0.03 + r() * 0.13;
      pts.push({ x: Math.cos(a) * d, y: 0.03 + (0.16 - d) * 0.9 * r(), z: Math.sin(a) * d });
    }
    g.add(instances(point, matiere({ color: 0xe8efe6 }), pts));
    return g;
  }

  function echeveria() {
    const g = new T.Group(), r = hasard(23);
    const geo = degrade(feuilleCharnue(0.13, 0.042, 0.018), couleur(0x9cc4b4), couleur(0xd98aa0), 0.7);
    const mat = matiere({ vertexColors: true, color: 0xffffff, roughness: 0.55, flatShading: false });
    g.add(rosette(geo, mat, { nombre: 38, inclMin: 0.25, inclMax: 1.45, tailleMin: 0.45, tailleMax: 1.15, ecart: 0.05,
      teinte: (r) => couleur(0xffffff).multiplyScalar(0.9 + r() * 0.15) }, r));
    return g;
  }

  function joubarbe() {
    const g = new T.Group(), r = hasard(37);
    const geo = degrade(feuillePointue(0.085, 0.022, 0.45), couleur(0x7c9b52), couleur(0x8c3a30), 0.45);
    const mat = matiere({ vertexColors: true, color: 0xffffff });
    // trois petites rosettes serrées, comme une touffe de joubarbes
    [[0, 0, 1], [0.085, 0.04, 0.7], [-0.07, 0.07, 0.6], [0.02, -0.09, 0.55]].forEach(([x, z, s], n) => {
      const ros = rosette(geo, mat, { nombre: 34, inclMin: 0.1, inclMax: 1.35, tailleMin: 0.5, tailleMax: 1.1, ecart: 0.03,
        teinte: (r) => couleur(0xffffff).multiplyScalar(0.85 + r() * 0.25) }, hasard(40 + n));
      ros.position.set(x, 0, z);
      ros.scale.setScalar(s);
      g.add(ros);
    });
    return g;
  }

  function euphorbe() {
    const g = new T.Group(), r = hasard(51);
    const tige = matiere({ color: 0x7d9a82 });
    // feuilles linéaires bleu-vert, bien visibles, qui retombent un peu
    const feuille = degrade(feuillePointue(0.075, 0.009, 0.35), couleur(0x6e9585), couleur(0x8fb0a0), 0.3);
    const feuilles = [], fleurs = [];
    const nbTiges = 11;
    for (let i = 0; i < nbTiges; i++) {
      const a = (i / nbTiges) * Math.PI * 2 + r() * 0.4;
      const pente = 0.12 + r() * 0.3;
      const haut = 0.2 + r() * 0.16;
      const base = new T.Vector3(Math.cos(a) * 0.03, 0.01, Math.sin(a) * 0.03);
      const dir = new T.Vector3(Math.cos(a) * pente, 1, Math.sin(a) * pente).normalize();
      const cyl = new T.Mesh(new T.CylinderGeometry(0.003, 0.005, haut, 4), tige);
      cyl.position.copy(base).addScaledVector(dir, haut / 2);
      cyl.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir);
      g.add(cyl);
      // feuilles en spirale serrée tout le long de la tige
      const nb = 26;
      for (let k = 0; k < nb; k++) {
        const t = 0.05 + (k / nb) * 0.85;
        const p = base.clone().addScaledVector(dir, haut * t);
        feuilles.push({ x: p.x, y: p.y, z: p.z, ry: k * ANGLE_OR * 2 + i, rx: 0.9 + r() * 0.5 + t * 0.3,
          sx: 1, sy: 1.15 - t * 0.5 + r() * 0.2, sz: 1, c: couleur(0xffffff).multiplyScalar(0.85 + r() * 0.25) });
      }
      // grappe fleurie jaune-vert, allongée comme chez Euphorbia characias
      const sommet = base.clone().addScaledVector(dir, haut);
      for (let k = 0; k < 34; k++) {
        const u = r() * Math.PI * 2, v = r();
        const rr = 0.026 * (1 - v * 0.6) + r() * 0.006;
        fleurs.push({ x: sommet.x + Math.cos(u) * rr, y: sommet.y - 0.01 + v * 0.07, z: sommet.z + Math.sin(u) * rr,
          c: couleur(k % 3 ? 0xd4dc4c : 0xaebd3a) });
      }
    }
    g.add(instances(feuille, matiere({ vertexColors: true, color: 0xffffff }), feuilles));
    g.add(instances(new T.IcosahedronGeometry(0.0095, 0), matiere({ color: 0xffffff }), fleurs));
    return g;
  }

  function scabieuse() {
    const g = new T.Group(), r = hasard(67);
    // touffe de feuilles gris-vert à la base
    const geo = degrade(feuilleCharnue(0.08, 0.016, 0.006), couleur(0x8fa392), couleur(0xa9b8a8), 0.4);
    g.add(rosette(geo, matiere({ vertexColors: true, color: 0xffffff, flatShading: false }),
      { nombre: 40, inclMin: 0.6, inclMax: 1.4, tailleMin: 0.7, tailleMax: 1.2, ecart: 0.07 }, r));
    // tiges fines et fleurs lavande
    const tige = matiere({ color: 0x7d8f74 });
    const fleur = matiere({ color: 0xb7a2dc, roughness: 0.9, flatShading: false });
    const coeur = matiere({ color: 0xe9e1f5, flatShading: false });
    for (let i = 0; i < 8; i++) {
      const a = r() * Math.PI * 2, d = 0.03 + r() * 0.06;
      const haut = 0.22 + r() * 0.14;
      const pente = 0.05 + r() * 0.12;
      const base = new T.Vector3(Math.cos(a) * d * 0.4, 0.02, Math.sin(a) * d * 0.4);
      const dir = new T.Vector3(Math.cos(a) * pente, 1, Math.sin(a) * pente).normalize();
      const cyl = new T.Mesh(new T.CylinderGeometry(0.0025, 0.004, haut, 4), tige);
      cyl.position.copy(base).addScaledVector(dir, haut / 2);
      cyl.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir);
      g.add(cyl);
      const sommet = base.clone().addScaledVector(dir, haut);
      const tete = new T.Mesh(new T.SphereGeometry(0.03, 12, 8), fleur);
      tete.scale.set(1, 0.45, 1);
      tete.position.copy(sommet);
      const c = new T.Mesh(new T.SphereGeometry(0.013, 10, 6), coeur);
      c.scale.set(1, 0.6, 1);
      c.position.copy(sommet).y += 0.01;
      g.add(tete, c);
    }
    return g;
  }

  // ---------- Les autres espèces du jardin (zones des autres groupes) ----------
  // Une touffe de feuilles + des tiges fleuries : on règle les couleurs et la forme des fleurs
  function touffe(o) {
    const g = new T.Group(), r = hasard(o.graine || 90);
    const geo = degrade(feuilleCharnue(o.feuille[0], o.feuille[1], o.feuille[2]), couleur(o.vert), couleur(o.vertClair || o.vert), 0.3);
    const mat = matiere({ vertexColors: true, color: 0xffffff, flatShading: false });
    // feuilles réparties dans une demi-sphère (un buisson rond)
    const feuilles = [];
    for (let i = 0; i < o.nbFeuilles; i++) {
      const a = r() * Math.PI * 2, h = Math.pow(r(), 0.7) * o.hauteur, rayon = o.largeur * Math.sqrt(1 - (h / (o.hauteur * 1.05)) ** 2) * (0.4 + r() * 0.6);
      feuilles.push({ x: Math.cos(a) * rayon, y: 0.02 + h, z: Math.sin(a) * rayon, ry: a + Math.PI / 2, rx: 0.6 + r() * 0.9, rz: (r() - 0.5) * 0.6,
        c: couleur(0xffffff).multiplyScalar(0.85 + r() * 0.25) });
    }
    g.add(instances(geo, mat, feuilles));
    if (!o.fleurs) return g;
    const fleurs = [];
    for (let i = 0; i < o.nbFleurs; i++) {
      const a = r() * Math.PI * 2, d = r() * o.largeur * 0.9;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      const y = o.fleurs === 'disque' ? o.hauteur * (0.75 + r() * 0.3) * Math.sqrt(1 - (d / (o.largeur + 0.01)) ** 2) + 0.03 : 0.02;
      if (o.fleurs === 'disque') {
        fleurs.push({ x, y, z, rx: -0.3 + r() * 0.6, rz: -0.3 + r() * 0.6, sx: 1, sy: 0.25, sz: 1, c: couleur(o.fleur) });
      } else {
        // épi : une tige fine avec des petites fleurs empilées (sauge, phlomis)
        const haut = o.hauteurEpi * (0.8 + r() * 0.4);
        const tige = new T.Mesh(new T.CylinderGeometry(0.003, 0.004, haut, 4), matiere({ color: o.tige || 0x7d8f74 }));
        tige.position.set(x * 0.6, haut / 2, z * 0.6);
        g.add(tige);
        const etages = o.fleurs === 'verticille' ? 4 : 7;
        for (let k = 0; k < etages; k++) {
          const yy = haut * (0.55 + (k / etages) * 0.45);
          const n = o.fleurs === 'verticille' ? 8 : 3;
          for (let m = 0; m < n; m++) {
            const b = (m / n) * Math.PI * 2 + k;
            const rr = o.fleurs === 'verticille' ? 0.022 : 0.008;
            fleurs.push({ x: x * 0.6 + Math.cos(b) * rr, y: yy, z: z * 0.6 + Math.sin(b) * rr, sx: 0.8, sy: 0.8, sz: 0.8, c: couleur(o.fleur) });
          }
        }
      }
    }
    const forme = o.fleurs === 'disque' ? new T.CylinderGeometry(o.tailleFleur || 0.022, o.tailleFleur || 0.022, 0.01, 7) : new T.IcosahedronGeometry(o.tailleFleur || 0.009, 0);
    g.add(instances(forme, matiere({ color: 0xffffff, flatShading: false }), fleurs));
    return g;
  }

  const ciste = () => touffe({ graine: 101, vert: 0x7f9479, vertClair: 0x9fb197, feuille: [0.045, 0.014, 0.006], nbFeuilles: 160, hauteur: 0.2, largeur: 0.15,
    fleurs: 'disque', fleur: 0xd98bb8, nbFleurs: 16, tailleFleur: 0.024 });
  const sauge = () => touffe({ graine: 113, vert: 0x8a9c86, vertClair: 0xaab8a4, feuille: [0.05, 0.016, 0.006], nbFeuilles: 120, hauteur: 0.14, largeur: 0.13,
    fleurs: 'epi', fleur: 0x8f72c9, nbFleurs: 9, hauteurEpi: 0.3 });
  const saugePetitesFeuilles = () => touffe({ graine: 127, vert: 0x5f8a4e, vertClair: 0x7da06a, feuille: [0.028, 0.012, 0.005], nbFeuilles: 200, hauteur: 0.22, largeur: 0.15,
    fleurs: 'epi', fleur: 0xd2354a, nbFleurs: 12, hauteurEpi: 0.32, tailleFleur: 0.011 });
  const menthe = () => touffe({ graine: 131, vert: 0x3f8f3e, vertClair: 0x6bb85a, feuille: [0.04, 0.02, 0.006], nbFeuilles: 220, hauteur: 0.16, largeur: 0.16,
    fleurs: 'epi', fleur: 0xe9d8f2, nbFleurs: 6, hauteurEpi: 0.22, tailleFleur: 0.007 });
  const phlomis = () => touffe({ graine: 137, vert: 0x5d7f45, vertClair: 0x7f9d5c, feuille: [0.1, 0.04, 0.008], nbFeuilles: 40, hauteur: 0.08, largeur: 0.16,
    fleurs: 'verticille', fleur: 0xe8c53a, nbFleurs: 6, hauteurEpi: 0.36, tailleFleur: 0.012 });

  function iris() {
    const g = new T.Group(), r = hasard(149);
    // éventail de feuilles en épée
    const geo = degrade(feuillePointue(0.34, 0.02, 0.18), couleur(0x6f9480), couleur(0x8fb0a0), 0.2);
    const liste = [];
    for (let i = 0; i < 14; i++) {
      liste.push({ x: (r() - 0.5) * 0.08, y: 0.01, z: (r() - 0.5) * 0.04, ry: (r() - 0.5) * 0.6, rz: (i / 13 - 0.5) * 0.9, sx: 1, sy: 0.7 + r() * 0.4, sz: 1 });
    }
    g.add(instances(geo, matiere({ vertexColors: true, color: 0xffffff }), liste));
    const petale = matiere({ color: 0x6a4bb0, flatShading: false });
    for (let i = 0; i < 3; i++) {
      const x = (i - 1) * 0.05, y = 0.36 + r() * 0.06;
      const tige = new T.Mesh(new T.CylinderGeometry(0.004, 0.005, y, 5), matiere({ color: 0x6f9480 }));
      tige.position.set(x, y / 2, 0);
      g.add(tige);
      for (let k = 0; k < 3; k++) {
        const p = new T.Mesh(new T.SphereGeometry(0.03, 10, 6), petale);
        p.scale.set(0.55, 0.3, 1);
        p.position.set(x + Math.cos(k * 2.1) * 0.022, y + 0.01, Math.sin(k * 2.1) * 0.022);
        p.rotation.y = -k * 2.1;
        p.rotation.x = 0.5;
        g.add(p);
      }
    }
    return g;
  }

  const FABRIQUES = { aloes, echeveria, joubarbe, euphorbe, scabieuse, ciste, sauge, saugePetitesFeuilles, menthe, phlomis, iris };

  // Les plantes hautes sont réduites (le socle de graviers garde sa taille)
  const TAILLE = { euphorbe: 0.75, scabieuse: 0.75, iris: 0.75, phlomis: 0.78, sauge: 0.82, saugePetitesFeuilles: 0.8 };

  // Une plante complète sur son socle de graviers, centrée en (0, 0, 0)
  function creerPlante3D(cle) {
    const g = new T.Group();
    g.name = 'plante-' + cle;
    g.add(graviers(0.17, cle.length * 7));
    const fab = FABRIQUES[cle];
    if (fab) {
      const plante = fab();
      plante.scale.setScalar(TAILLE[cle] || 1);
      g.add(plante);
    }
    return g;
  }

  // ---------- Le plateau en bois du massif (vue AR, comme la maquette) ----------
  // Positions des espèces sur le plateau (x, z) : fond = z négatif
  const DISPOSITION = {
    euphorbe:  [0.42, -0.27],
    scabieuse: [-0.42, -0.27],
    aloes:     [0, 0.0],
    echeveria: [-0.43, 0.28],
    joubarbe:  [0.43, 0.29],
  };

  function creerPlateau() {
    const g = new T.Group();
    const bois = matiere({ color: 0xc8904f, flatShading: false, roughness: 0.85 });
    const boisFonce = matiere({ color: 0x5b3a1d, flatShading: false });
    const fond = new T.Mesh(new T.BoxGeometry(1.5, 0.05, 1.1), bois);
    fond.position.y = -0.025;
    g.add(fond);
    // liseré sombre gravé, comme sur le tracker
    const lis = 0.012;
    [[0, -0.46, 1.3, lis], [0, 0.46, 1.3, lis], [-0.65, 0, lis, 0.92], [0.65, 0, lis, 0.92]].forEach(([x, z, w, d]) => {
      const b = new T.Mesh(new T.BoxGeometry(w, 0.003, d), boisFonce);
      b.position.set(x, 0.0015, z);
      g.add(b);
    });
    // rebord
    const bord = matiere({ color: 0xb07a3e, flatShading: false });
    [[0, -0.55, 1.5, 0.03], [0, 0.55, 1.5, 0.03], [-0.75, 0, 0.03, 1.1], [0.75, 0, 0.03, 1.1]].forEach(([x, z, w, d]) => {
      const b = new T.Mesh(new T.BoxGeometry(w, 0.04, d), bord);
      b.position.set(x, 0.0, z);
      g.add(b);
    });
    return g;
  }

  // ---------- Vignettes pour le tableau de bord (une image par espèce, en cache) ----------
  let rendu = null;
  const cache = {};
  function lumieres(scene) {
    scene.add(new T.HemisphereLight(0xffffff, 0x8a9a80, 1.6));
    const soleil = new T.DirectionalLight(0xffffff, 1.6);
    soleil.position.set(0.6, 1.2, 0.8);
    scene.add(soleil);
  }

  // Place la caméra pour que toute la plante tienne dans l'image, vue un peu de dessus
  function cadrer(cam, objet, marge) {
    const sphere = new T.Box3().setFromObject(objet).getBoundingSphere(new T.Sphere());
    const dist = (sphere.radius * marge) / Math.sin(T.MathUtils.degToRad(cam.fov / 2));
    const dir = new T.Vector3(0, 0.5, 0.86).normalize();
    cam.position.copy(sphere.center).addScaledVector(dir, dist);
    cam.lookAt(sphere.center);
    cam.updateProjectionMatrix();
  }

  function rendrePlante(cle, taille = 260) {
    if (cache[cle]) return cache[cle];
    try {
      const memo = sessionStorage.getItem('uvea-3d-v4-' + cle);
      if (memo) return (cache[cle] = memo);
    } catch (e) { /* stockage indisponible */ }
    if (!rendu) {
      rendu = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      rendu.setPixelRatio(1);
    }
    const ratio = 1.6; // même format que le visuel des cartes
    rendu.setSize(taille * ratio, taille, false);
    const scene = new T.Scene();
    lumieres(scene);
    const plante = creerPlante3D(cle);
    scene.add(plante);
    const cam = new T.PerspectiveCamera(30, ratio, 0.01, 10);
    cadrer(cam, plante, 0.78 / (TAILLE[cle] || 1));
    rendu.render(scene, cam);
    const url = rendu.domElement.toDataURL('image/png');
    cache[cle] = url;
    try { sessionStorage.setItem('uvea-3d-v4-' + cle, url); } catch (e) { /* trop gros : tant pis */ }
    return url;
  }

  window.Plantes3D = { creerPlante3D, creerPlateau, rendrePlante, TAILLE, DISPOSITION, especes: Object.keys(FABRIQUES) };

  // ---------- Composants A-Frame (mode AR et fiche) ----------
  if (window.AFRAME) {
    // <a-entity plante-3d="espece: aloes"> : une plante sur son socle de graviers
    AFRAME.registerComponent('plante-3d', {
      schema: { espece: { type: 'string' } },
      update() {
        if (!this.data.espece) return;
        this.el.setObject3D('plante', creerPlante3D(this.data.espece));
      },
      remove() { this.el.removeObject3D('plante'); },
    });

    // <a-entity tourner-au-doigt> : glisser pour faire tourner (fiche), sinon rotation lente
    AFRAME.registerComponent('tourner-au-doigt', {
      init() {
        this.angle = 0.4; this.vitesse = 0.004; this.glisse = false; this.x0 = 0;
        const scene = this.el.sceneEl;
        const brancher = () => {
          const c = scene.canvas;
          c.style.touchAction = 'pan-y';
          c.addEventListener('pointerdown', (e) => { this.glisse = true; this.x0 = e.clientX; this.vitesse = 0; c.setPointerCapture(e.pointerId); });
          c.addEventListener('pointermove', (e) => {
            if (!this.glisse) return;
            const dx = e.clientX - this.x0; this.x0 = e.clientX;
            this.angle += dx * 0.012; this.vitesse = dx * 0.0008;
          });
          const fin = () => { this.glisse = false; };
          c.addEventListener('pointerup', fin);
          c.addEventListener('pointercancel', fin);
        };
        if (scene.canvas) brancher(); else scene.addEventListener('render-target-loaded', brancher, { once: true });
      },
      tick() {
        if (!this.glisse) { this.angle += this.vitesse; this.vitesse += (0.004 - this.vitesse) * 0.02; }
        this.el.object3D.rotation.y = this.angle;
      },
    });

    AFRAME.registerComponent('plateau-3d', {
      init() { this.el.setObject3D('plateau', creerPlateau()); },
      remove() { this.el.removeObject3D('plateau'); },
    });
  }
})();
