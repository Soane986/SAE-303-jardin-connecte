// =====================================================================
//  UVEA · mode AR (A-Frame 1.5.0 + MindAR 1.2.5 du jardin)
//  Les 10 trackers du jardin sont reconnus (pack « jardin »).
//  Sur chaque tracker : son massif en 3D (plateau + une plante par espèce + étiquettes).
//  Notre tracker T04 n'affiche que nos 5 plantes ; on touche une plante pour voir ses mesures.
// =====================================================================

// Les trackers sont plantés sur un piquet, face à la pelouse ou à l'allée : 'vertical'.
// S'ils sont posés à plat (au sol ou sur une table), mettre 'a-plat'.
const ORIENTATION_TRACKER = 'vertical';
// Taille du massif 3D par rapport au tracker (1 = la largeur du tracker, 10 cm)
const ECHELLE_JARDIN = 1.3;
// Définition demandée à la caméra : plus elle est haute, plus le tracker est reconnu de loin
// (mais plus le téléphone travaille). 1280 x 720 est un bon compromis ; 1920 x 1080 sur un téléphone récent.
const QUALITE_CAMERA = { largeur: 1280, hauteur: 720 };
// Paliers du bouton zoom (seulement ceux que la caméra accepte)
const PALIERS_ZOOM = [0.5, 1, 1.5, 2, 3];
// Caméra choisie (objectif ultra grand angle pour x0,5 sur iPhone) : null = caméra arrière normale
let cameraChoisie = null;

// ---------- Caméra : meilleure définition ----------
// MindAR ouvre la caméra sans préciser de définition : beaucoup de téléphones donnent alors une
// petite image (640 x 480) où un tracker de 10 cm ne fait que quelques pixels dès qu'on recule.
// On intercepte la demande pour réclamer une image plus grande (si le téléphone refuse, on garde l'ancienne).
(function () {
  const md = navigator.mediaDevices;
  if (!md || !md.getUserMedia) return;
  const original = md.getUserMedia.bind(md);
  md.getUserMedia = async (contraintes) => {
    if (contraintes && contraintes.video && typeof contraintes.video === 'object') {
      const video = Object.assign({}, contraintes.video, { width: { ideal: QUALITE_CAMERA.largeur }, height: { ideal: QUALITE_CAMERA.hauteur } });
      if (cameraChoisie) { delete video.facingMode; video.deviceId = { exact: cameraChoisie }; }
      const hd = Object.assign({}, contraintes, { video });
      try { return await original(hd); } catch (e) { console.warn('définition refusée, réglage de base', e); }
    }
    return original(contraintes);
  };
})();
// ---------- Mode « Plantes réelles » : repères posés sur les vraies plantes du jardin ----------
// Le bac fait 6 m (ouest -> est) sur 3 m (nord -> sud). L'API donne la place de chaque tracker
// et de chaque plant en % du bac (location.map_x / map_y). 1 m = 10 unités (le tracker fait 10 cm).
const BAC_LARGEUR_M = 6, BAC_PROFONDEUR_M = 3;
// Hauteur du centre du tracker au-dessus de la terre (piquet), en mètres.
// Tous les piquets du jardin sont les mêmes : la valeur est posée ici une fois pour toutes,
// personne n'a rien à régler sur place.
const HAUTEUR_TRACKER_M = 0.25;
const hauteurTracker = HAUTEUR_TRACKER_M;

// ---------- Précision : le vrai « haut » grâce au capteur d'inclinaison du téléphone ----------
// MindAR devine mal l'inclinaison d'un petit tracker (et le piquet peut pencher) : quelques degrés
// d'erreur décalent les repères de plusieurs dizaines de cm à 1 ou 2 m. Le téléphone, lui, sait
// exactement où est le haut (gravité). On s'en sert pour poser les repères bien à plat sur le sol.
let hautCamera = null;     // direction du haut, dans le repère de la caméra (null = capteur indisponible)
let orientationTel = null; // orientation complète du téléphone (pour garder les repères en place quand on bouge)
const AXE_Z = new THREE.Vector3(0, 0, 1);
const Q_ECRAN = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)); // caméra qui regarde par le dos du téléphone
function lireInclinaison(e) {
  if (e.beta === null || e.gamma === null) return;
  const rad = THREE.MathUtils.degToRad;
  const angleEcran = rad((screen.orientation && screen.orientation.angle) || window.orientation || 0);
  // même calcul que DeviceOrientationControls de three.js
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rad(e.beta), rad(e.alpha || 0), -rad(e.gamma), 'YXZ'));
  q.multiply(Q_ECRAN).multiply(new THREE.Quaternion().setFromAxisAngle(AXE_Z, -angleEcran));
  orientationTel = q;
  // le haut du monde (y) vu depuis la caméra
  hautCamera = new THREE.Vector3(0, 1, 0).applyQuaternion(q.clone().invert()).normalize();
}
window.addEventListener('deviceorientation', lireInclinaison);
// sur iPhone il faut demander la permission (après un appui) : on le fait sur le bouton « Plantes réelles »
function demanderCapteur() {
  if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
    DeviceOrientationEvent.requestPermission().catch(() => {});
  }
}
// iPhone : la permission doit venir d'un appui de l'utilisateur -> on la demande au premier toucher de l'écran
window.addEventListener('pointerup', demanderCapteur, { once: true });

// ---------- Les repères restent en place, même quand on bouge le téléphone ----------
// Le massif 3D et les repères ne sont plus accrochés directement au tracker : ils sont dans un
// « monde » qui recopie la position du tracker tant que MindAR le voit. Quand le tracker sort de
// l'écran, on garde sa dernière position et on la corrige avec le gyroscope du téléphone :
// on peut tourner autour pour regarder toutes les plantes, elles restent à leur place.
AFRAME.registerComponent('suivi-monde', {
  init() {
    this.dernier = new THREE.Matrix4();
    this.qDepart = new THREE.Quaternion();
    this.connu = false;
    this.m = new THREE.Matrix4();
    this.el.object3D.matrixAutoUpdate = false;
    this.el.object3D.visible = false;
  },
  tick() {
    const o = this.el.object3D;
    const ancre = this.ancre && this.ancre.object3D;
    if (!ancre) return;
    if (ancre.visible) {
      // MindAR voit le tracker : on recopie sa position et on note l'orientation du téléphone
      ancre.updateMatrixWorld(true);
      this.dernier.copy(ancre.matrixWorld);
      this.aDepart = Boolean(orientationTel);
      if (orientationTel) this.qDepart.copy(orientationTel);
      this.connu = true;
      o.matrix.copy(this.dernier);
    } else if (this.connu && orientationTel) {
      // le gyroscope s'est réveillé après la perte du tracker : on part de maintenant
      if (!this.aDepart) { this.qDepart.copy(orientationTel); this.aDepart = true; }
      // tracker hors de l'écran : on compense la rotation du téléphone depuis la dernière vue
      const tourne = this.qDepart.clone().invert().multiply(orientationTel).invert();
      o.matrix.multiplyMatrices(this.m.makeRotationFromQuaternion(tourne), this.dernier);
    }
    // sans gyroscope (ordinateur) on garde simplement la dernière position
    o.visible = this.connu && visible === this.cible;
    o.matrixWorldNeedsUpdate = true;
  },
});

// Composant posé sur le conteneur des repères : à chaque image, il le redresse pour que son axe Y
// soit le vrai haut (gravité) et que son axe Z suive l'avant du tracker, avec un lissage anti-tremblement.
AFRAME.registerComponent('sol-reel', {
  init() {
    this.cible = new THREE.Quaternion();
    this.lisse = new THREE.Quaternion();
    this.premier = true;
    this.qAncre = new THREE.Quaternion();
    this.qCam = new THREE.Quaternion();
    this.m = new THREE.Matrix4();
  },
  tick() {
    const o = this.el.object3D;
    if (!o.visible || !o.parent || !o.parent.visible) { this.premier = true; return; }
    let haut;
    if (hautCamera && this.el.sceneEl.camera) {
      this.el.sceneEl.camera.getWorldQuaternion(this.qCam);
      o.parent.getWorldQuaternion(this.qAncre);
      haut = hautCamera.clone().applyQuaternion(this.qCam).applyQuaternion(this.qAncre.invert());
    } else {
      haut = new THREE.Vector3(0, 1, 0); // sans capteur : on fait confiance au tracker
    }
    const y = haut.normalize();
    const z = new THREE.Vector3(0, 0, 1).addScaledVector(y, -y.z);
    if (z.lengthSq() < 1e-4) return;
    z.normalize();
    const x = new THREE.Vector3().crossVectors(y, z).normalize();
    this.m.makeBasis(x, y, z);
    this.cible.setFromRotationMatrix(this.m);
    if (this.premier) { this.lisse.copy(this.cible); this.premier = false; }
    else this.lisse.slerp(this.cible, 0.2); // lissage : les repères ne tremblent plus
    o.quaternion.copy(this.lisse);
  },
});

// Hauteur du plateau 3D par rapport au centre du tracker (0 = au milieu du tracker, 0.5 = au bord du haut).
// Plus petit = plus bas. Mettre une valeur négative pour le descendre encore.
const HAUTEUR_JARDIN = 0;

const scene = document.querySelector('a-scene');
const statut = document.querySelector('#statut span');
const visee = document.querySelector('#visee');
const panneau = document.querySelector('#panneau');
const liste = document.querySelector('#liste');
const choix = document.querySelector('#choix');
const boutonBasculer = document.querySelector('#basculer');
const detail = document.querySelector('#detail');

const scenePrete = new Promise((ok) => {
  if (scene.hasLoaded) ok();
  else scene.addEventListener('loaded', ok, { once: true });
});

const packPret = lireApi('/ar/packs/' + PACK);
// positions des trackers et des plants dans le bac (pour le mode « Plantes réelles »)
const positionsPretes = Promise.all([lireApi('/ar/trackers'), lireApi('/plants')]).catch(() => [[], []]);
let modeReel = false;
packPret.catch(() => {}); // l'erreur est affichée au démarrage, pas avant

let visible = null;          // le tracker visé en ce moment
let perteEnCours = null;     // petit délai avant de cacher le panneau (évite le clignotement)
let plantsAffiches = [];     // fiches des plants du tracker visé
let planteDemandee = new URLSearchParams(location.search).get('plante'); // depuis le bouton de la fiche

// ---------- Démarrage ----------
async function demarrerAR() {
  statut.textContent = 'Chargement du pack de trackers…';
  try {
    const pack = await packPret;
    await scenePrete;
    for (const cible of pack.targets) scene.append(...creerAncre(cible));
    const systeme = scene.systems['mindar-image-system'];
    systeme.imageTargetSrc = pack.mind.file_url;
    systeme.start();
    statut.textContent = 'Visez un tracker du jardin';
  } catch (erreur) {
    console.error(erreur);
    erreurStatut("Impossible de charger le pack de trackers. Vérifiez la connexion et rechargez.");
  }
}

// On arrive ici depuis « Ouvrir la caméra » (page d'accueil) : on démarre tout de suite
demarrerAR();

// ---------- Une ancre par tracker ----------
function creerAncre(cible) {
  const notre = cible.tracker.slug === MON_TRACKER;
  if (notre) cible.plants = mesPlants(cible.plants); // chez nous : seulement nos 5 plantes

  const ancre = document.createElement('a-entity');
  ancre.setAttribute('mindar-image-target', 'targetIndex: ' + cible.target_index);
  // le « monde » de ce tracker : il suit le tracker, puis reste en place quand on bouge
  const monde = document.createElement('a-entity');
  monde.setAttribute('suivi-monde', '');
  monde.addEventListener('loaded', () => { const c = monde.components['suivi-monde']; c.ancre = ancre; c.cible = cible; });
  cible.monde = monde;
  cible.jardin = creerJardin3D(cible, notre);
  monde.append(cible.jardin);
  cible.reel = document.createElement('a-entity');
  cible.reel.setAttribute('visible', false);
  cible.reel.setAttribute('sol-reel', '');
  cible.sol = document.createElement('a-entity');
  cible.sol.classList.add('niveau-sol');
  cible.sol.setAttribute('position', '0 ' + (-hauteurTracker * 10) + ' 0');
  cible.reel.append(cible.sol);
  monde.append(cible.reel);
  creerReperesReels(cible);
  // le nom de la zone sous le tracker
  monde.append(...creerBandeau(sansAccents(cible.tracker.name), '#1f7a4d'));

  ancre.addEventListener('targetFound', () => trackerTrouve(cible));
  ancre.addEventListener('targetLost', () => trackerPerdu(cible));
  return [ancre, monde];
}

// Repère d'une ancre : origine au centre du tracker, largeur du tracker = 1, +Z sort du bois
function creerBandeau(texte, couleurFond) {
  const bandeau = document.createElement('a-plane');
  bandeau.setAttribute('width', 1);
  bandeau.setAttribute('height', 0.2);
  bandeau.setAttribute('position', '0 -0.64 0');
  bandeau.setAttribute('color', couleurFond);
  bandeau.setAttribute('opacity', 0.85);
  const t = document.createElement('a-text');
  t.setAttribute('value', texte);
  t.setAttribute('align', 'center');
  t.setAttribute('width', 0.95);
  t.setAttribute('wrap-count', 30);
  t.setAttribute('position', '0 -0.64 0.01');
  return [bandeau, t];
}

// Place un repère (anneau au sol + étiquette) sur chaque vraie plante de la zone du tracker
async function creerReperesReels(cible) {
  const [trackers, plants] = await positionsPretes;
  const t = trackers.find((x) => x.slug === cible.tracker.slug);
  if (!t || !t.location || t.location.map_x === undefined) return;
  const tx = (t.location.map_x / 100) * BAC_LARGEUR_M, ty = (t.location.map_y / 100) * BAC_PROFONDEUR_M;
  // trackers du sud (face à la pelouse) ou du nord (face à l'allée) : on ne regarde pas dans le même sens
  const sens = t.location.map_y > 50 ? 1 : -1;
  for (const p of plants.filter((x) => x.tracker && x.tracker.slug === cible.tracker.slug)) {
    const loc = p.location || {};
    if (loc.map_x === undefined || loc.map_x === null) continue;
    const x = sens * ((loc.map_x / 100) * BAC_LARGEUR_M - tx) * 10;
    const z = sens * ((loc.map_y / 100) * BAC_PROFONDEUR_M - ty) * 10;
    const cle = infoEspece(p).cle || '';
    const repere = document.createElement('a-entity');
    repere.classList.add('repere-reel');
    repere.dataset.cle = cle;
    repere.setAttribute('position', x.toFixed(2) + ' 0.05 ' + z.toFixed(2));

    const anneau = document.createElement('a-ring');
    anneau.setAttribute('radius-inner', 1.1);
    anneau.setAttribute('radius-outer', 1.35);
    anneau.setAttribute('rotation', '-90 0 0');
    anneau.setAttribute('material', 'shader: flat; color: #ffffff; opacity: 0.9; transparent: true; side: double');
    anneau.setAttribute('animation', 'property: scale; from: 1 1 1; to: 1.12 1.12 1.12; dir: alternate; loop: true; dur: 1200; easing: easeInOutSine');
    // zone qu'on touche : une boule invisible autour de la plante
    const zone = document.createElement('a-sphere');
    zone.setAttribute('radius', 1.4);
    zone.setAttribute('position', '0 1.2 0');
    zone.setAttribute('material', 'transparent: true; opacity: 0; depthWrite: false');
    const etiquette = creerEtiquette(sansAccents(nomPlante(p)), 3);
    etiquette.setAttribute('scale', '4 4 4');
    repere.append(anneau, zone, etiquette);
    cible.sol.append(repere);
  }
}

function changerMode(reel) {
  modeReel = reel;
  if (reel) {
    demanderCapteur();
    // le zoom avant fausse les distances en profondeur : en mode réel on revient à x1 (x0,5 reste possible)
    if (zoomActuel > 1 && pisteVideo()) {
      zoomActuel = 1;
      pisteVideo().applyConstraints({ advanced: [{ zoom: 1 }] }).catch(() => {});
    }
  }
  construirePaliers();
  const bouton = document.querySelector('#mode-reel');
  bouton.setAttribute('aria-pressed', String(reel));
  bouton.querySelector('span').textContent = reel ? 'Massif 3D' : 'Plantes réelles';
  if (!visible) return;
  visible.jardin.setAttribute('visible', !reel);
  visible.reel.setAttribute('visible', reel);
  choix.value = '';
  appliquerChoix();
}
document.querySelector('#mode-reel').addEventListener('click', () => changerMode(!modeReel));



// ---------- Le massif en 3D ----------
// Places sur le plateau selon le nombre d'espèces : une seule plante va au milieu
const DISPOSITIONS = {
  1: [[0, 0.02]],
  2: [[-0.34, 0.02], [0.34, 0.02]],
  3: [[-0.4, -0.2], [0.4, -0.2], [0, 0.26]],
  4: [[-0.4, -0.25], [0.4, -0.25], [-0.4, 0.28], [0.4, 0.28]],
  5: [[-0.42, -0.27], [0.42, -0.27], [0, 0], [-0.43, 0.28], [0.43, 0.29]],
};

// chez nous, chaque plante garde sa place de la maquette
const ORDRE_T04 = ['scabieuse', 'euphorbe', 'aloes', 'echeveria', 'joubarbe'];

function especesDe(cible, notre) {
  const cles = [...new Set(cible.plants.map((p) => infoEspece(p).cle).filter(Boolean))];
  if (notre) cles.sort((a, b) => ORDRE_T04.indexOf(a) - ORDRE_T04.indexOf(b));
  return cles.slice(0, 5);
}

function nomAffiche(cle, cible, notre) {
  const p = cible.plants.find((x) => infoEspece(x).cle === cle);
  if (!p) return cle;
  return nomPlante(p); // même nom partout, quel que soit le tracker
}

function creerJardin3D(cible, notre) {
  const jardin = document.createElement('a-entity');
  if (ORIENTATION_TRACKER === 'vertical') {
    // plateau horizontal, posé au-dessus du tracker et avancé vers nous
    jardin.setAttribute('position', '0 ' + HAUTEUR_JARDIN + ' ' + (0.55 * ECHELLE_JARDIN));
  } else {
    jardin.setAttribute('rotation', '90 0 0');
    jardin.setAttribute('position', '0 0 0.02');
  }
  jardin.setAttribute('scale', ECHELLE_JARDIN + ' ' + ECHELLE_JARDIN + ' ' + ECHELLE_JARDIN);

  // pivot : c'est lui qu'on fait tourner et grossir avec le doigt (autour du centre du plateau)
  const pivot = document.createElement('a-entity');
  pivot.classList.add('pivot');
  jardin.append(pivot);
  const plateau = document.createElement('a-entity');
  plateau.setAttribute('plateau-3d', '');
  pivot.append(plateau);

  const cles = especesDe(cible, notre);
  cles.forEach((cle, i) => {
    const [x, z] = DISPOSITIONS[cles.length][i];
    const groupe = document.createElement('a-entity');
    groupe.classList.add('espece-3d');
    groupe.dataset.cle = cle;
    groupe.dataset.position = x + ' 0 ' + z;
    groupe.setAttribute('position', groupe.dataset.position);

    const plante = document.createElement('a-entity');
    plante.setAttribute('plante-3d', 'espece: ' + cle);
    plante.setAttribute('scale', '1.25 1.25 1.25');
    plante.setAttribute('animation__pousse', 'property: scale; from: 0.05 0.05 0.05; to: 1.25 1.25 1.25; dur: 900; easing: easeOutBack; startEvents: pousse');

    // zone invisible autour de la plante : on la touche (doigt ou souris) pour voir ses mesures
    const zoneTactile = document.createElement('a-cylinder');
    zoneTactile.classList.add('cible-tactile');
    zoneTactile.setAttribute('radius', 0.2);
    zoneTactile.setAttribute('height', 0.5);
    zoneTactile.setAttribute('position', '0 0.25 0');
    zoneTactile.setAttribute('material', 'transparent: true; opacity: 0; depthWrite: false');

    groupe.append(plante, zoneTactile, creerEtiquette(sansAccents(nomAffiche(cle, cible, notre)), (HAUT_PLANTE[cle] || 0.4) * (Plantes3D.TAILLE[cle] || 1) + 0.05));
    pivot.append(groupe);
  });
  return jardin;
}

// Hauteur de chaque plante 3D (étiquette posée juste au-dessus, pour qu'elle reste sur sa plante)
const HAUT_PLANTE = { aloes: 0.34, echeveria: 0.24, joubarbe: 0.22, euphorbe: 0.6, scabieuse: 0.56, ciste: 0.36,
  sauge: 0.48, saugePetitesFeuilles: 0.52, menthe: 0.4, phlomis: 0.56, iris: 0.62 };

function creerEtiquette(texte, hauteur) {
  const etiquette = document.createElement('a-entity');
  etiquette.classList.add('etiquette');
  etiquette.setAttribute('position', '0 ' + hauteur + ' 0.02');
  etiquette.setAttribute('scale', '0.62 0.62 0.62');

  const fond = document.createElement('a-plane');
  fond.setAttribute('width', 0.5);
  fond.setAttribute('height', 0.14);
  fond.setAttribute('color', '#ffffff');
  fond.setAttribute('material', 'shader: flat; side: double');

  const point = document.createElement('a-circle');
  point.classList.add('point-etat');
  point.setAttribute('radius', 0.015);
  point.setAttribute('color', '#2e9e5b');
  point.setAttribute('material', 'shader: flat');
  point.setAttribute('position', '-0.21 0.03 0.002');

  const nom = document.createElement('a-text');
  nom.classList.add('nom-etiquette');
  nom.setAttribute('value', texte);
  nom.setAttribute('color', '#16211a');
  nom.setAttribute('width', 0.9);
  nom.setAttribute('position', '-0.18 0.03 0.003');
  nom.setAttribute('anchor', 'left');

  const valeurs = document.createElement('a-text');
  valeurs.classList.add('valeurs');
  valeurs.setAttribute('value', '...');
  valeurs.setAttribute('color', '#66706a');
  valeurs.setAttribute('width', 0.75);
  valeurs.setAttribute('position', '-0.225 -0.033 0.003');
  valeurs.setAttribute('anchor', 'left');

  etiquette.append(fond, point, nom, valeurs);
  return etiquette;
}

const COULEUR_SOL = { ok: '#2e9e5b', dry: '#d9822b', wet: '#2b7bd9', unknown: '#9aa39d' };

// Met les dernières mesures dans les étiquettes 3D (une par espèce)
function majEtiquettes(cible, plants) {
  for (const groupe of cible.jardin.querySelectorAll('.espece-3d')) {
    const memes = plants.filter((x) => infoEspece(x).cle === groupe.dataset.cle);
    const p = memes.find((x) => etatSol(x) !== 'ok') || memes[0]; // on signale d'abord un plant en difficulté
    if (!p) continue;
    const h = mesure(p, 'soil_moisture'), t = mesure(p, 'soil_temperature');
    const texte = (h.v === null ? '-' : formater(h.v, '%')) + '  .  ' + (t.v === null ? '-' : formater(t.v, 'C'));
    groupe.querySelector('.valeurs').setAttribute('value', sansAccents(texte));
    groupe.querySelector('.point-etat').setAttribute('color', COULEUR_SOL[etatSol(p)] || COULEUR_SOL.unknown);
  }
  // les étiquettes posées sur les vraies plantes (mode « Plantes réelles »)
  for (const repere of cible.reel ? cible.reel.querySelectorAll('.repere-reel') : []) {
    const p = plants.find((x) => infoEspece(x).cle === repere.dataset.cle);
    if (!p) continue;
    const h = mesure(p, 'soil_moisture'), t = mesure(p, 'soil_temperature');
    repere.querySelector('.valeurs').setAttribute('value', sansAccents((h.v === null ? '-' : formater(h.v, '%')) + '  .  ' + (t.v === null ? '-' : formater(t.v, 'C'))));
    repere.querySelector('.point-etat').setAttribute('color', COULEUR_SOL[etatSol(p)] || COULEUR_SOL.unknown);
  }
}

// ---------- Toucher une plante (doigt ou souris) ----------
// On lance un rayon depuis la caméra vers le point touché et on regarde quelle plante il traverse.
const rayon = new THREE.Raycaster();
let appui = null;
function planteTouchee(x, y) {
  if (!visible || !scene.camera || !scene.canvas) return null;
  const r = scene.canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  rayon.setFromCamera(ndc, scene.camera);
  const classe = modeReel ? 'repere-reel' : 'espece-3d';
  const conteneur = modeReel ? visible.reel : visible.jardin;
  const cibles = [...conteneur.querySelectorAll('.' + classe)]
    .filter((g) => g.object3D.visible)
    .map((g) => g.object3D);
  const touche = rayon.intersectObjects(cibles, true)[0];
  if (!touche) return null;
  let o = touche.object;
  while (o && !(o.el && o.el.classList && o.el.classList.contains(classe))) o = o.parent;
  return o ? o.el.dataset.cle : null;
}
// ---------- Bouger le massif avec le doigt ----------
// 1 doigt qui glisse à gauche / à droite : le massif tourne sur lui-même
// 1 doigt qui glisse en haut / en bas : on l'incline pour mieux voir dessus
// 2 doigts qui s'écartent / se rapprochent : zoom (molette de la souris sur ordinateur)
const doigts = new Map();
let ecartDepart = 0, zoomDepart = 1;
const reglage = { angle: 0, inclinaison: 0, zoom: 1 };

function appliquerReglage() {
  if (!visible) return;
  const pivot = visible.jardin.querySelector('.pivot');
  if (!pivot) return;
  pivot.object3D.rotation.set(reglage.inclinaison, reglage.angle, 0);
  pivot.object3D.scale.setScalar(reglage.zoom);
  // les étiquettes restent toujours face à nous, même quand le massif tourne
  for (const etiquette of pivot.querySelectorAll('.etiquette')) etiquette.object3D.rotation.set(-reglage.inclinaison, -reglage.angle, 0);
}

function horsScene(e) { return e.target.closest && e.target.closest('#panneau, .barre-ar'); }

window.addEventListener('pointerdown', (e) => {
  if (horsScene(e)) return;
  doigts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (doigts.size === 2) {
    const [a, b] = [...doigts.values()];
    ecartDepart = Math.hypot(a.x - b.x, a.y - b.y);
    zoomDepart = reglage.zoom;
    appui = null; // un pincement n'est pas un « tap »
  }
});
window.addEventListener('pointermove', (e) => {
  const avant = doigts.get(e.pointerId);
  if (!avant) return;
  doigts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (modeReel) return; // les vraies plantes ne bougent pas !
  if (doigts.size === 1) {
    reglage.angle += (e.clientX - avant.x) * 0.01;
    reglage.inclinaison = Math.max(-0.5, Math.min(0.9, reglage.inclinaison + (e.clientY - avant.y) * 0.006));
  } else if (doigts.size === 2 && ecartDepart) {
    const [a, b] = [...doigts.values()];
    reglage.zoom = Math.max(0.5, Math.min(2.5, zoomDepart * Math.hypot(a.x - b.x, a.y - b.y) / ecartDepart));
  }
  appliquerReglage();
});
const finDoigt = (e) => { doigts.delete(e.pointerId); if (doigts.size < 2) ecartDepart = 0; };
window.addEventListener('pointercancel', finDoigt);
window.addEventListener('wheel', (e) => {
  if (horsScene(e)) return;
  reglage.zoom = Math.max(0.5, Math.min(2.5, reglage.zoom * (e.deltaY < 0 ? 1.08 : 0.92)));
  appliquerReglage();
}, { passive: true });
// double appui : on remet le massif comme au départ
let dernierAppui = 0;

// seulement un vrai « tap » (pas un glissement) et pas sur les boutons ou le panneau
window.addEventListener('pointerdown', (e) => { if (doigts.size <= 1) appui = { x: e.clientX, y: e.clientY, t: Date.now() }; });
window.addEventListener('pointerup', (e) => {
  finDoigt(e);
  if (!appui || horsScene(e)) { appui = null; return; }
  const bouge = Math.hypot(e.clientX - appui.x, e.clientY - appui.y);
  const rapide = Date.now() - appui.t < 600;
  appui = null;
  if (bouge > 12 || !rapide) return;
  const cle = planteTouchee(e.clientX, e.clientY);
  if (cle) { choisirPlante(choix.value === cle ? '' : cle); return; }
  if (Date.now() - dernierAppui < 350) { Object.assign(reglage, { angle: 0, inclinaison: 0, zoom: 1 }); appliquerReglage(); }
  dernierAppui = Date.now();
});

// ---------- Menu « Les plantes » ou une seule ----------
function remplirMenu(cible, notre) {
  const cles = especesDe(cible, notre);
  const tout = el('option', '', cles.length > 1 ? 'Les ' + cles.length + ' plantes' : 'La plante');
  tout.value = '';
  choix.replaceChildren(tout, ...cles.map((cle) => {
    const o = el('option', '', nomAffiche(cle, cible, notre));
    o.value = cle;
    return o;
  }));
}

function appliquerChoix() {
  const cle = choix.value;
  if (visible && visible.reel) {
    for (const r of visible.reel.querySelectorAll('.repere-reel')) {
      // la plante choisie (et ses sœurs de la même espèce) s'allume en jaune, les autres restent blanches
      const actif = Boolean(cle) && r.dataset.cle === cle;
      r.querySelector('a-ring').setAttribute('material', 'color', actif ? '#d4dc4c' : '#ffffff');
    }
  }
  if (visible) {
    for (const groupe of visible.jardin.querySelectorAll('.espece-3d')) {
      const garde = !cle || groupe.dataset.cle === cle;
      groupe.setAttribute('visible', garde);
      // la plante choisie passe au centre du plateau, en plus grand
      groupe.setAttribute('position', cle && garde ? '0 0 0.05' : groupe.dataset.position);
      groupe.setAttribute('scale', cle && garde ? '1.3 1.3 1.3' : '1 1 1');
    }
  }
  for (const ligne of liste.children) ligne.hidden = Boolean(cle) && ligne.dataset.cle !== cle;
  afficherDetail();
}
choix.addEventListener('change', appliquerChoix);

// Toucher une plante (ou la choisir dans le menu) : elle reste seule sur le plateau et le panneau s'ouvre sur ses mesures
function choisirPlante(cle) {
  choix.value = cle;
  appliquerChoix();
  if (cle) replier(false);
}

// Les mesures détaillées de la plante choisie, en tuiles (comme la maquette)
const DETAIL = [
  ['soil_moisture', 'Humidité du sol'], ['soil_temperature', 'Température du sol'],
  ['soil_EC', 'Conductivité du sol'], ['soil_pore_EC', "Conductivité de l'eau"], ['epsilon', 'Permittivité'],
];
function afficherDetail() {
  const cle = choix.value;
  const memes = cle ? plantsAffiches.filter((x) => infoEspece(x).cle === cle) : [];
  const p = memes[0];
  detail.hidden = !p;
  if (!p) return;
  const tuiles = DETAIL.map(([capteur, label]) => {
    const m = mesure(p, capteur);
    const t = el('div', 'tuile-mesure');
    t.append(el('small', '', label), el('strong', '', formater(m.v, m.unit)));
    return t;
  });
  const quand = el('div', 'tuile-mesure');
  quand.append(el('small', '', 'Mesuré à'), el('strong', '', heure(derniereMesure([p]))));
  const pastille = el('span', 'pastille');
  pastille.dataset.sol = etatSol(p);
  pastille.append(el('span', 'point'), el('span', '', texteSol(p)));
  const grille = el('div', 'tuiles');
  grille.append(...tuiles, quand);
  const bloc = [pastille, grille];
  const lien = el('a', 'lien-fiche', 'Voir la fiche complète');
  lien.href = 'fiche.html?code=' + encodeURIComponent(p.code);
  bloc.push(lien);
  detail.replaceChildren(...bloc);
}

// ---------- Panneau des mesures ----------
function replier(replie) {
  panneau.classList.toggle('replie', replie);
  boutonBasculer.textContent = replie ? 'Voir les mesures' : 'Réduire';
  document.body.classList.toggle('panneau-ouvert', !panneau.hidden && !replie);
}
boutonBasculer.addEventListener('click', () => replier(!panneau.classList.contains('replie')));
panneau.querySelector('.poignee').addEventListener('click', () => replier(!panneau.classList.contains('replie')));

async function remplirPanneau(cible) {
  const plants = await lirePlants(cible.plants);
  if (visible !== cible) return; // on vise peut-être déjà un autre tracker
  plantsAffiches = plants;
  const sonde = (cible.plants.find((p) => p.device) || {}).device;
  document.querySelector('#panneau-info').textContent = 'Mesuré à ' + heure(derniereMesure(plants))
    + (sonde ? ' · ' + sonde.device_id.replace('capteur-jardin-', 'sonde ') : '') + ' · glissez pour tourner, pincez pour zoomer, touchez une plante pour ses mesures';
  document.querySelector('#ar-humidite').textContent = formater(moyenne(plants, 'soil_moisture'), '%');
  document.querySelector('#ar-temperature').textContent = formater(moyenne(plants, 'soil_temperature'), '°C');
  // une seule ligne par espèce (plusieurs plants d'une même espèce = mêmes mesures)
  const uniques = plants.filter((p, i) => plants.findIndex((x) => x.species.slug === p.species.slug) === i);
  liste.replaceChildren(...uniques.map((p) => {
    const ligne = creerLigne(p);
    // toucher une ligne montre la plante et ses mesures, sans quitter l'AR
    ligne.addEventListener('click', (e) => { e.preventDefault(); choisirPlante(infoEspece(p).cle || ''); });
    return ligne;
  }));
  majEtiquettes(cible, plants);
  appliquerChoix();
}

function trackerTrouve(cible) {
  clearTimeout(perteEnCours);
  const dejaAffiche = visible === cible;
  visible = cible;
  visee.hidden = true;
  if (dejaAffiche) return;

  const notre = cible.tracker.slug === MON_TRACKER;

  const [court, ...reste] = cible.tracker.name.split(' · ');
  const titre = document.querySelector('#panneau-titre');
  titre.replaceChildren(document.createTextNode(court), el('small', '', reste.join(' · ')));

  remplirMenu(cible, notre);
  choix.value = '';
  if (notre && planteDemandee && [...choix.options].some((o) => o.value === planteDemandee)) {
    choix.value = planteDemandee;
    planteDemandee = null;
  }
  plantsAffiches = [];
  detail.hidden = true;
  liste.replaceChildren(el('p', 'info', 'Chargement des mesures…'));
  panneau.hidden = false;
  replier(panneau.classList.contains('replie'));
  appliquerChoix();

  appliquerReglage();
  document.querySelector('#mode-reel').hidden = false;
  cible.jardin.setAttribute('visible', !modeReel);
  cible.reel.setAttribute('visible', modeReel);
  for (const plante of cible.jardin.querySelectorAll('[plante-3d]')) plante.emit('pousse');
  remplirPanneau(cible).catch((e) => {
    console.error(e);
    if (visible === cible) liste.replaceChildren(el('p', 'info', "Mesures indisponibles pour l'instant (API injoignable)."));
  });
}

function trackerPerdu(cible) {
  // On ne cache plus rien : le massif et les repères restent en place (voir « suivi-monde »),
  // le panneau reste ouvert. On peut viser un autre tracker pour changer de zone.
}

// Mise à jour des mesures toutes les minutes tant qu'un tracker est visé
setInterval(() => { if (visible) remplirPanneau(visible).catch(console.error); }, 60 * 1000);

function erreurStatut(texte) {
  statut.textContent = texte;
  document.querySelector('#statut').classList.add('erreur');
  visee.hidden = false;
}

// ---------- Caméra : mise au point continue + zoom ----------
function pisteVideo() {
  const video = document.querySelector('#ar video');
  return video && video.srcObject && video.srcObject.getVideoTracks ? video.srcObject.getVideoTracks()[0] : null;
}

// Les paliers du bouton : { z: 0.5, type: 'objectif' } = on passe sur l'objectif ultra grand angle (iPhone)
//                        { z: 2, type: 'zoom' }       = zoom de la caméra (Android surtout)
let paliers = [{ z: 1, type: 'zoom' }], palier = 0;
let zoomNatif = { min: 1, max: 1 };
let objectifUltra = null; // identifiant de l'objectif ultra grand angle, s'il existe

// Cherche l'objectif ultra grand angle parmi les caméras (iPhone : « Back Ultra Wide Camera »)
async function chercherUltraGrandAngle() {
  try {
    const cameras = (await navigator.mediaDevices.enumerateDevices()).filter((a) => a.kind === 'videoinput');
    const arriere = cameras.filter((a) => !/front|avant|face|selfie|user/i.test(a.label));
    // iPhone : l'objectif porte son nom (« Back Ultra Wide Camera », « Caméra arrière ultra grand angle »)
    const ultra = arriere.find((a) => /ultra|grand angle|0[.,]5/i.test(a.label));
    if (ultra) return ultra.deviceId;
    // Android : les objectifs s'appellent « camera2 0, facing back », « camera2 2, facing back »…
    // l'ultra grand angle est en général le deuxième objectif arrière : on essaie celui-là
    const actuel = pisteVideo() && pisteVideo().getSettings ? pisteVideo().getSettings().deviceId : null;
    const autres = arriere.filter((a) => /back|arri|rear|environment/i.test(a.label) && a.deviceId !== actuel);
    return autres.length ? autres[0].deviceId : null;
  } catch (e) { return null; }
}

function construirePaliers() {
  paliers = [];
  for (const z of PALIERS_ZOOM) {
    if (z >= zoomNatif.min && z <= zoomNatif.max) paliers.push({ z, type: 'zoom' });
    // l'ultra grand angle demande d'arrêter et relancer MindAR : seulement si MindAR sait le faire
    else if (z === 0.5 && objectifUltra && typeof scene.systems['mindar-image-system'].stop === 'function') paliers.push({ z, type: 'objectif' });
  }
  if (!paliers.some((p) => p.z === 1)) paliers.push({ z: 1, type: 'zoom' });
  paliers.sort((a, b) => a.z - b.z);
  // en mode « Plantes réelles » : seulement x0,5 et x1 (le zoom avant fausse les distances)
  if (modeReel) paliers = paliers.filter((p) => p.z <= 1);
  const actuel = cameraChoisie ? 0.5 : zoomActuel;
  palier = Math.max(0, paliers.findIndex((p) => p.z === actuel));
  majBoutonZoom();
}

let zoomActuel = 1;
function majBoutonZoom() {
  const bouton = document.querySelector('#zoom');
  bouton.hidden = paliers.length < 2;
  bouton.textContent = 'x' + String(paliers[palier] ? paliers[palier].z : 1).replace('.', ',');
  majCadre();
}

// Le carré de visée suit la taille du tracker dans l'image : x0,5 = 2 fois plus petit, x2 = 2 fois plus grand.
// La taille est calculée en pixels (et pas en vw) pour qu'elle ne saute pas quand MindAR recrée la vidéo.
function majCadre() {
  const zoom = cameraChoisie ? 0.5 : zoomActuel; // objectif ultra grand angle (iPhone) = x0,5
  const largeur = window.innerWidth;
  const base = Math.min(largeur * 0.64, 360); // la taille en x1 (64 % de l'écran, 360 px maximum)
  const taille = Math.min(base * zoom, largeur * 0.88); // en zoom avant, le carré ne sort jamais de l'écran
  visee.style.setProperty('--taille-cadre', Math.round(taille) + 'px');
  document.querySelector('#aide-zoom').hidden = zoom >= 1;
}
window.addEventListener('resize', majCadre);

scene.addEventListener('arReady', async () => {
  const piste = pisteVideo();
  const cap = piste && piste.getCapabilities ? piste.getCapabilities() : {};
  // mise au point automatique en continu : le tracker reste net quand on recule
  if (cap.focusMode && cap.focusMode.includes('continuous')) {
    piste.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
  }
  if (cameraChoisie && piste && piste.getSettings && piste.getSettings().deviceId !== cameraChoisie) {
    cameraChoisie = null; objectifUltra = false; // cet objectif n'est pas accessible depuis le navigateur
  }
  // l'objectif ultra grand angle n'a pas de zoom à lui : on ne lit le zoom que sur la caméra normale
  if (!cameraChoisie) zoomNatif = cap.zoom ? { min: cap.zoom.min || 1, max: cap.zoom.max || 1 } : { min: 1, max: 1 };
  if (objectifUltra === null) objectifUltra = await chercherUltraGrandAngle();
  // on revient de l'ultra grand angle vers un zoom avant : on l'applique maintenant
  if (!cameraChoisie && zoomActuel !== 1 && piste) piste.applyConstraints({ advanced: [{ zoom: zoomActuel }] }).catch(() => {});
  construirePaliers();
});

// Change de caméra : MindAR est arrêté puis relancé (il faut viser le tracker à nouveau)
function redemarrerCamera() {
  const systeme = scene.systems['mindar-image-system'];
  try { systeme.stop(); } catch (e) { /* déjà arrêté */ }
  visee.hidden = false;
  statut.textContent = 'Changement d\'objectif…';
  setTimeout(() => { systeme.start(); statut.textContent = 'Visez un tracker du jardin'; }, 300);
}

document.querySelector('#zoom').addEventListener('click', () => {
  if (paliers.length < 2) return;
  const suivant = paliers[(palier + 1) % paliers.length];
  palier = (palier + 1) % paliers.length;
  if (suivant.type === 'objectif') {
    // x0,5 sur iPhone : on passe sur l'objectif ultra grand angle
    cameraChoisie = objectifUltra;
    zoomActuel = 1;
    majBoutonZoom();
    redemarrerCamera();
  } else if (cameraChoisie) {
    // on quitte l'ultra grand angle : retour à la caméra normale (puis zoom si besoin)
    cameraChoisie = null;
    zoomActuel = suivant.z;
    majBoutonZoom();
    redemarrerCamera();
  } else {
    const piste = pisteVideo();
    if (!piste) return;
    zoomActuel = suivant.z;
    piste.applyConstraints({ advanced: [{ zoom: suivant.z }] }).then(majBoutonZoom).catch(() => { zoomActuel = 1; construirePaliers(); });
  }
});

scene.addEventListener('arError', () => {
  erreurStatut('Caméra inaccessible : autorisez-la et vérifiez que la page est en HTTPS.');
});
