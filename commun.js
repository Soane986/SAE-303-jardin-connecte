// =====================================================================
//  UVEA · code commun (tableau de bord, fiche et mode AR)
// =====================================================================

// Réglages du groupe : ce sont les seules lignes à adapter
const API = 'https://web-mmi2.iutbeziers.fr/~damien.marill/jardin-api';
const MON_TRACKER = 't04-sud-centre-est'; // le slug de notre tracker (T04 · Sud centre-est)
const PACK = 'jardin';                    // le pack qui réunit les 10 trackers du jardin

// Nos 5 plantes (codes dans l'API). La zone T04 a 7 plants dans l'API : on n'affiche que les nôtres.
const MES_PLANTES = {
  'ALO-03': 'Aloès',
  'ECH-04': 'Echeveria',
  'EUP-04': 'Euphorbe',
  'JOU-03': 'Joubarbe',
  'LOM-10': 'Scabieuse',
};

// Garde seulement nos 5 plantes, dans l'ordre de la liste ci-dessus
function mesPlants(plants) {
  const codes = Object.keys(MES_PLANTES);
  return plants.filter((p) => codes.includes(p.code)).sort((a, b) => codes.indexOf(a.code) - codes.indexOf(b.code));
}

// On affiche le vrai nom de la plante (son espèce), jamais le surnom que chaque groupe lui a donné
// (« Filament », « Cerise »…) : deux plantes de la même espèce s'affichent exactement pareil.
function nomPlante(plant) {
  const esp = infoEspece(plant);
  return esp.cle ? esp.nom : (plant.species && plant.species.common_name) || plant.code;
}

// Sous-titre : le nom commun complet, ou le nom scientifique s'il est déjà dans le titre
function sousNomPlante(plant) {
  const sp = plant.species || {};
  const titre = nomPlante(plant);
  if (sp.common_name && sp.common_name !== titre) return sp.common_name;
  return sp.scientific_name || sp.display_name || '';
}

async function lireApi(chemin) {
  const reponse = await fetch(API + chemin);
  if (!reponse.ok) throw new Error(chemin + ' a répondu ' + reponse.status);
  const json = await reponse.json();
  return json.data;
}

// La fiche complète de chaque plant (dernières mesures, état du sol), en parallèle
function lirePlants(plants) {
  return Promise.all(plants.map((plant) => lireApi('/plants/' + plant.code)));
}

// ---------- Nos 5 espèces ----------
// slug de l'espèce dans l'API -> clé utilisée pour l'image et la plante 3D
const ESPECES = {
  'aristaloe-aristata':           { cle: 'aloes',     nom: 'Aloès',     famille: 'succulentes' },
  'echeveria':                    { cle: 'echeveria', nom: 'Echeveria', famille: 'succulentes' },
  'sempervivum':                  { cle: 'joubarbe',  nom: 'Joubarbe',  famille: 'succulentes' },
  'euphorbia-characias-wulfenii': { cle: 'euphorbe',  nom: 'Euphorbe',  famille: 'fleuries' },
  'lomelosia-cretica':            { cle: 'scabieuse', nom: 'Scabieuse', famille: 'fleuries' },
  // les espèces des autres zones du jardin
  'cistus-creticus-bali':            { cle: 'ciste', nom: 'Ciste', famille: 'fleuries' },
  'salvia-officinalis':              { cle: 'sauge', nom: 'Sauge officinale', famille: 'aromatiques' },
  'salvia-microphylla-royal-bumble': { cle: 'saugePetitesFeuilles', nom: 'Sauge à petites feuilles', famille: 'fleuries' },
  'mentha':                          { cle: 'menthe', nom: 'Menthe', famille: 'aromatiques' },
  'phlomis-russeliana':              { cle: 'phlomis', nom: 'Phlomis', famille: 'fleuries' },
  'iris-germanica':                  { cle: 'iris', nom: 'Iris', famille: 'fleuries' },
};

function infoEspece(plant) {
  const slug = plant.species && plant.species.slug;
  return ESPECES[slug] || { cle: null, nom: plant.species ? plant.species.common_name : 'Plante', famille: 'autres' };
}

// ---------- Mise en forme ----------
// Une valeur absente vaut null : on affiche un tiret, jamais « null % »
function formater(v, unite) {
  if (v === null || v === undefined) return '—';
  const nombre = Number(v).toLocaleString('fr-FR', { maximumFractionDigits: 2 });
  return unite ? nombre + ' ' + unite : nombre;
}

function mesure(plant, capteur) {
  return (plant.latest || []).find((m) => m.sensor === capteur) || { v: null, unit: null, label: capteur };
}

function resumeMesures(plant) {
  const h = mesure(plant, 'soil_moisture');
  const t = mesure(plant, 'soil_temperature');
  return formater(h.v, h.unit) + ' · ' + formater(t.v, t.unit);
}

function heure(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

// La mesure la plus récente parmi tous les plants
function derniereMesure(plants) {
  let max = null;
  for (const p of plants) for (const m of p.latest || []) if (m.t && (!max || m.t > max)) max = m.t;
  return max;
}

function moyenne(plants, capteur) {
  const valeurs = plants.map((p) => mesure(p, capteur).v).filter((v) => v !== null && v !== undefined);
  if (!valeurs.length) return null;
  return Math.round((valeurs.reduce((a, b) => a + b, 0) / valeurs.length) * 10) / 10;
}

// ok, dry, wet ou unknown -> texte de la pastille
function texteSol(plant) {
  const s = plant.soil_status;
  if (!s) return 'Sol inconnu';
  return 'Sol ' + s.label;
}

function etatSol(plant) {
  return plant.soil_status ? plant.soil_status.state : 'unknown';
}

// La police 3D d'A-Frame ne connaît que l'ASCII : « Crète » s'afficherait « Crte »
function sansAccents(texte) {
  return String(texte).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[–—]/g, '-').replace(/°/g, '');
}

// ---------- Morceaux d'interface partagés ----------
function el(tag, classe, texte) {
  const n = document.createElement(tag);
  if (classe) n.className = classe;
  if (texte !== undefined) n.textContent = texte;
  return n;
}

// Image de la plante : rendu de la plante 3D (plantes3d.js), logo UVEA si l'espèce n'a pas de 3D
function imagePlante(cle, alt) {
  const img = el('img', 'photo');
  img.alt = alt || '';
  img.src = 'img/plante.svg';
  if (cle && window.Plantes3D) {
    try { img.src = Plantes3D.rendrePlante(cle); } catch (e) { console.warn('rendu 3D impossible', e); }
  }
  return img;
}

// Carte d'un plant (tableau de bord et panneau AR)
function creerCarte(plant) {
  const esp = infoEspece(plant);
  const carte = el('a', 'carte-plante');
  carte.href = 'fiche.html?code=' + encodeURIComponent(plant.code);
  carte.dataset.famille = esp.famille;
  carte.dataset.sol = etatSol(plant);

  const visuel = el('div', 'visuel');
  visuel.append(imagePlante(esp.cle, plant.species.common_name));
  const textes = el('div', 'textes');
  textes.append(el('h3', 'nom', nomPlante(plant)), el('p', 'espece', sousNomPlante(plant)));
  const etat = el('p', 'etat');
  etat.append(el('span', 'point'), el('span', '', resumeMesures(plant)));
  carte.append(visuel, textes, etat);
  return carte;
}

// Ligne compacte (liste du panneau AR)
function creerLigne(plant) {
  const esp = infoEspece(plant);
  const ligne = el('a', 'ligne-plante');
  ligne.href = 'fiche.html?code=' + encodeURIComponent(plant.code);
  ligne.dataset.sol = etatSol(plant);
  ligne.dataset.cle = esp.cle || '';
  const vignette = el('span', 'vignette');
  vignette.append(imagePlante(esp.cle, ''));
  const textes = el('span', 'textes');
  textes.append(el('strong', '', nomPlante(plant)), el('small', '', sousNomPlante(plant)));
  const etat = el('span', 'etat');
  etat.append(el('span', 'point'), el('span', '', resumeMesures(plant)));
  ligne.append(vignette, textes, etat);
  return ligne;
}

// Barre de navigation : onglets en bas sur téléphone, barre latérale sur ordinateur.
// titre (facultatif) : le titre de la page à la place de la marque UVEA (tableau de bord)
function creerNavigation(actif, titre) {
  const nav = el('nav', 'navigation');
  const marque = titre
    ? `<span class="titre-nav">${titre}</span><span class="deco frise-anim" aria-hidden="true"></span>`
    : `<span class="logo-texte">UVEA</span><span class="deco frise-anim" aria-hidden="true"></span>
      <small>Jardin connecté de l'IUT</small>`;
  nav.innerHTML = `
    <div class="marque${titre ? ' marque-titre' : ''}">${marque}</div>
    <a class="onglet ${actif === 'accueil' ? 'actif' : ''}" href="tableau.html">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>
      <span>Accueil</span>
    </a>
    <a class="onglet ${actif === 'ar' ? 'actif' : ''}" href="ar.html">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/></svg>
      <span>Mode AR</span>
    </a>
    <div class="encart-tracker">
      <small>Tracker connecté</small>
      <span class="logo-texte">T04</span>
      <span class="en-direct"><span class="point"></span>En direct</span>
    </div>`;
  return nav;
}

// Sur téléphone il n'y a pas de survol : quand le doigt touche une carte, on lui donne
// le même effet (elle se soulève avec une ombre), puis elle redescend quand on lâche.
document.addEventListener('touchstart', (e) => {
  const carte = e.target.closest && e.target.closest('.tuile, .carte-plante');
  if (carte) carte.classList.add('appuye');
}, { passive: true });
for (const fin of ['touchend', 'touchcancel']) {
  document.addEventListener(fin, () => {
    setTimeout(() => document.querySelectorAll('.appuye').forEach((c) => c.classList.remove('appuye')), 180);
  }, { passive: true });
}
