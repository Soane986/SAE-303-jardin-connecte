// =====================================================================
//  UVEA · fiche d'une plante (fiche.html?code=ALO-03)
// =====================================================================
document.querySelector('#nav').replaceWith(creerNavigation('accueil'));

const code = new URLSearchParams(location.search).get('code') || Object.keys(MES_PLANTES)[0];
const TUILES = ['soil_temperature', 'soil_EC', 'soil_pore_EC', 'epsilon'];
let vueLancee = false;
let especeChargee = null;
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

// Fiche de l'espèce (description, entretien) : elle ne change pas, on la lit une seule fois
async function afficherEspece(slug) {
  if (especeChargee === slug) return;
  especeChargee = slug;
  try {
    const sp = await lireApi('/species/' + encodeURIComponent(slug));
    const care = sp.care || {};
    document.querySelector('#resume').textContent = sp.summary || '';
    const puces = [
      ['Exposition', care.exposure],
      ['Besoins en eau', care.water_needs],
      ['Rusticité', care.hardiness_min_c !== undefined && care.hardiness_min_c !== null ? 'jusqu\'à ' + formater(care.hardiness_min_c, '°C') : null],
      ['Floraison', sp.flowering && sp.flowering.start_month ? 'de ' + MOIS[sp.flowering.start_month - 1] + ' à ' + MOIS[sp.flowering.end_month - 1] : null],
      ['Famille', sp.family],
      ['Hauteur max.', sp.height_max_cm ? formater(sp.height_max_cm, 'cm') : null],
    ].filter(([, v]) => v);
    document.querySelector('#puces').replaceChildren(...puces.map(([k, v]) => {
      const p = el('div', 'puce');
      p.append(el('small', '', k), el('strong', '', v));
      return p;
    }));
    document.querySelector('#a-propos').hidden = false;
  } catch (e) {
    console.error(e);
    especeChargee = null;
  }
}

// Courbe de l'humidité du sol de la sonde de ce plant sur 24 h
async function afficherCourbe(deviceId) {
  try {
    const serie = await lireApi('/devices/' + encodeURIComponent(deviceId) + '/measurements?metric=soil_moisture&from=-24h&interval=1h');
    const valeurs = (serie.points || []).map((p) => p.v).filter((v) => v !== null);
    if (valeurs.length < 2) return;
    const min = Math.min(...valeurs), max = Math.max(...valeurs);
    const marge = Math.max(0.5, (max - min) * 0.25);
    document.querySelector('#courbe-fiche').setAttribute('points', valeurs.map((v, i) =>
      ((i / (valeurs.length - 1)) * 200).toFixed(1) + ',' + (46 - ((v - (min - marge)) / (max - min + 2 * marge)) * 42).toFixed(1)).join(' '));
  } catch (e) { console.error(e); }
}

async function afficherFiche() {
  try {
    const plant = await lireApi('/plants/' + encodeURIComponent(code));
    const esp = infoEspece(plant);
    document.title = 'UVEA · ' + nomPlante(plant);

    document.querySelector('#nom').textContent = nomPlante(plant);
    document.querySelector('#sous').textContent = plant.species.common_name
      + (plant.species.scientific_name ? ' (' + plant.species.scientific_name + ')' : '')
      + ' · mesuré à ' + heure(derniereMesure([plant]));

    const etat = etatSol(plant);
    const pastille = document.querySelector('#pastille');
    pastille.dataset.sol = etat;
    pastille.lastElementChild.textContent = texteSol(plant);

    // Jauge d'humidité : zone idéale de l'espèce (min/max de soil_status) et valeur actuelle
    const h = mesure(plant, 'soil_moisture');
    const s = plant.soil_status || {};
    const echelle = Math.max(40, Math.ceil(((s.max || 0) * 1.4) / 10) * 10, Math.ceil(((h.v || 0) * 1.2) / 10) * 10);
    const pc = (v) => Math.min(100, Math.max(0, (v / echelle) * 100)) + '%';
    document.querySelector('#jauge').dataset.sol = etat;
    document.querySelector('#humidite').textContent = formater(h.v, h.unit);
    document.querySelector('#borne-max').textContent = echelle + ' %';
    const zone = document.querySelector('#zone');
    if (s.min !== undefined && s.max !== undefined && s.min !== null) {
      zone.style.left = pc(s.min);
      zone.style.width = 'calc(' + pc(s.max) + ' - ' + pc(s.min) + ')';
      document.querySelector('#zone-texte').textContent = 'Zone idéale : ' + formater(s.min) + ' à ' + formater(s.max) + ' %';
    } else {
      zone.style.display = 'none';
    }
    const curseur = document.querySelector('#curseur');
    curseur.hidden = h.v === null;
    curseur.style.left = pc(h.v || 0);

    // Les 4 autres mesures en tuiles
    document.querySelector('#tuiles').replaceChildren(...TUILES.map((capteur) => {
      const m = mesure(plant, capteur);
      const tuile = el('div', 'tuile-mesure');
      const label = m.label === 'Permittivité diélectrique' ? 'Permittivité' : m.label;
      tuile.append(el('small', '', label), el('strong', '', formater(m.v, m.unit)));
      return tuile;
    }));

    afficherEspece(plant.species.slug);
    if (plant.device && plant.device.device_id) afficherCourbe(plant.device.device_id);
    document.querySelector('#maj').textContent = 'En direct · ' + new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

    if (!vueLancee && esp.cle) {
      vueLancee = true;
      // la plante est un composant A-Frame (plantes3d.js) posé dans la scène de la fiche
      document.querySelector('#plante').setAttribute('plante-3d', 'espece: ' + esp.cle);
    }
  } catch (erreur) {
    console.error(erreur);
    document.querySelector('#nom').textContent = 'Plante introuvable';
    document.querySelector('#sous').textContent = "Le code « " + code + " » n'existe pas dans l'API, ou l'API ne répond pas.";
  }
}

afficherFiche();
setInterval(afficherFiche, 60 * 1000);
