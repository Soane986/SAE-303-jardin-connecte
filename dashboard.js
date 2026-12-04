// =====================================================================
//  UVEA · tableau de bord commun du jardin connecté
// =====================================================================
// Sur ordinateur, le titre « Tableau de bord » est en haut de la barre de gauche
document.querySelector('#nav').replaceWith(creerNavigation('accueil', 'Tableau\nde bord'));

// Retour depuis le mode AR : la page arrive par le haut (comme dans le prototype Figma)
if (document.referrer.includes('ar.html')) document.body.classList.add('depuis-ar');

const grille = document.querySelector('#plants');
const boutonsFiltre = document.querySelectorAll('.filtre');
let filtre = new URLSearchParams(location.search).get('filtre') || 'toutes';

function appliquerFiltre() {
  for (const b of boutonsFiltre) b.setAttribute('aria-pressed', String(b.dataset.filtre === filtre));
  for (const carte of grille.children) carte.hidden = filtre !== 'toutes' && carte.dataset.famille !== filtre;
}

for (const b of boutonsFiltre) {
  b.addEventListener('click', () => {
    filtre = b.dataset.filtre;
    history.replaceState(null, '', filtre === 'toutes' ? 'tableau.html' : '?filtre=' + filtre);
    appliquerFiltre();
  });
}

function compterFiltres(plants) {
  const n = { toutes: plants.length, succulentes: 0, fleuries: 0, aromatiques: 0 };
  for (const p of plants) { const f = infoEspece(p).famille; if (f in n) n[f]++; }
  for (const b of boutonsFiltre) {
    const nom = { toutes: 'Toutes', succulentes: 'Succulentes', fleuries: 'Fleuries', aromatiques: 'Aromatiques' }[b.dataset.filtre];
    b.textContent = nom + ' · ' + n[b.dataset.filtre];
  }
}

// Arc de la jauge : chaque segment est dessiné avec stroke-dasharray (le chemin vaut 100)
function segment(id, debut, longueur) {
  const arc = document.querySelector(id);
  arc.style.strokeDasharray = Math.max(0, longueur) + ' 100';
  arc.style.strokeDashoffset = String(-debut);
}

function afficherJauge(plants) {
  const n = plants.length || 1;
  const correct = plants.filter((p) => etatSol(p) === 'ok').length;
  const surveiller = plants.filter((p) => ['dry', 'wet'].includes(etatSol(p))).length;
  const alerte = n - correct - surveiller;
  const c = (correct / n) * 100, s = (surveiller / n) * 100, a = (alerte / n) * 100;
  segment('#arc-correct', 0, c);
  segment('#arc-surveiller', c, s);
  segment('#arc-alerte', c + s, a);
  document.querySelector('#pourcentage').textContent = Math.round(c) + ' %';
}

// Humidité des 7 derniers jours : une moyenne par jour, lue sur l'historique de la sonde
const JOURS = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
// Moyenne de plusieurs séries { t, v } point par point (une par sonde)
async function serieMoyenne(devices, requete) {
  const series = await Promise.all(devices.map((id) => lireApi('/devices/' + id + '/measurements?' + requete).then((x) => x.points || []).catch(() => [])));
  const parDate = new Map();
  for (const serie of series) for (const p of serie) {
    if (p.v === null) continue;
    const e = parDate.get(p.t) || { somme: 0, n: 0 };
    e.somme += p.v; e.n++;
    parDate.set(p.t, e);
  }
  return [...parDate.entries()].sort((x, y) => x[0].localeCompare(y[0])).map(([t, e]) => ({ t, v: e.somme / e.n }));
}

async function afficherSemaine(devices) {
  const zone = document.querySelector('#barres');
  try {
    const points = await serieMoyenne(devices, 'metric=soil_moisture&from=-7d&interval=1d&agg=mean');
    // une case par jour, du plus ancien à aujourd'hui
    const jours = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i);
      jours.push({ date: d, v: null });
    }
    for (const pt of points) {
      const d = new Date(pt.t); d.setHours(0, 0, 0, 0);
      const jour = jours.find((j) => j.date.getTime() === d.getTime());
      if (jour) jour.v = pt.v;
    }
    // la moyenne de la semaine, en gros dans l'en-tête de la carte
    const mesures = jours.filter((j) => j.v !== null).map((j) => j.v);
    // Hauteur des barres : l'humidité bouge de quelques dixièmes d'un jour à l'autre.
    // Si les barres partaient de 0 %, elles auraient toutes la même taille. On part donc
    // juste sous le jour le plus sec : la plus haute barre = le jour le plus humide,
    // la plus basse fait au moins 25 %. La vraie valeur reste écrite au-dessus de chaque barre.
    const bas = Math.min(...mesures), haut = Math.max(...mesures);
    const plancher = bas - Math.max(0.2, (haut - bas) * 0.15);
    const hauteur = (v) => 25 + 75 * ((v - plancher) / (haut - plancher || 1));
    document.querySelector('#moyenne-semaine').textContent = mesures.length
      ? formater(Math.round((mesures.reduce((a, b) => a + b, 0) / mesures.length) * 10) / 10, '%') : '—';
    zone.replaceChildren(...jours.map((j, i) => {
      const col = el('div', 'colonne');
      const barre = el('div', 'barre' + (j.v === null ? ' vide' : '') + (i === 6 ? ' aujourdhui' : ''));
      barre.style.height = (j.v === null ? 40 : hauteur(j.v)) + '%';
      barre.title = j.date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) + ' : ' + formater(j.v === null ? null : Math.round(j.v * 10) / 10, '%');
      // la valeur du jour (en %) est toujours écrite au-dessus de sa barre
      barre.append(el('span', 'bulle', j.v === null ? '—' : formater(Math.round(j.v * 10) / 10)));
      // sous la barre : la lettre du jour et la date (« Auj. » pour aujourd'hui)
      const jour = el('span', 'jour');
      jour.append(el('b', '', i === 6 ? 'Auj.' : JOURS[j.date.getDay()]), el('small', '', String(j.date.getDate())));
      col.append(barre, jour);
      return col;
    }));
  } catch (erreur) {
    console.error(erreur);
    zone.replaceChildren(el('p', 'message', 'Historique indisponible pour le moment.'));
  }
}

// ---------- Courbe d'humidité des dernières 24 h (carte « Humidité ») ----------
// L'heure d'une mesure, à l'heure de Paris (l'API donne l'heure UTC) : « 14 h »
function heureDuPoint(iso) {
  return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', timeZone: 'Europe/Paris' });
}

async function afficherCourbe(devices) {
  try {
    const points = await serieMoyenne(devices, 'metric=soil_moisture&from=-24h&interval=1h');
    if (points.length < 2) return;
    const valeurs = points.map((p) => p.v);
    const min = Math.min(...valeurs), max = Math.max(...valeurs);
    const marge = Math.max(0.5, (max - min) * 0.25);
    const xy = valeurs.map((v, i) => [(i / (valeurs.length - 1)) * 200, 46 - ((v - (min - marge)) / (max - min + 2 * marge)) * 42]);
    const pts = xy.map(([x, y]) => x.toFixed(1) + ',' + y.toFixed(1)).join(' ');
    document.querySelector('#courbe-humidite').setAttribute('points', pts);
    // la surface verte sous la courbe
    document.querySelector('#aire-humidite').setAttribute('d', 'M0,50 L' + pts.split(' ').join(' L') + ' L200,50 Z');
    // le point « maintenant » au bout de la courbe
    const point = document.querySelector('#point-humidite');
    point.style.top = (xy[xy.length - 1][1] / 50) * 100 + '%';
    point.hidden = false;
    // 5 heures sous la courbe pour savoir quand c'était
    const reperes = [0, 0.25, 0.5, 0.75, 1].map((k) => points[Math.round(k * (points.length - 1))].t);
    document.querySelector('#heures-humidite').replaceChildren(...reperes.map((t) => el('span', '', heureDuPoint(t))));
  } catch (e) { console.error(e); }
}

// ---------- Lever et coucher du soleil à Béziers (calcul astronomique simplifié) ----------
const LATITUDE = 43.344, LONGITUDE = 3.215;
function soleil(date) {
  const rad = Math.PI / 180;
  const debutAnnee = Date.UTC(date.getFullYear(), 0, 0);
  const jour = Math.floor((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - debutAnnee) / 864e5);
  const g = (2 * Math.PI / 365) * (jour - 1);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g);
  const ha = Math.acos(Math.cos(90.833 * rad) / (Math.cos(LATITUDE * rad) * Math.cos(decl)) - Math.tan(LATITUDE * rad) * Math.tan(decl)) / rad;
  const minutesUTC = (signe) => 720 - 4 * (LONGITUDE + signe * ha) - eqt;
  const aHeure = (min) => { const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())); d.setUTCMinutes(Math.round(min)); return d; };
  return { lever: aHeure(minutesUTC(1)), coucher: aHeure(minutesUTC(-1)) };
}

let meteoActuelle = null;
let pluieSemaine = null;
let plantsActuels = [];

function majCiel() {
  const carte = document.querySelector('#meteo');
  const maintenant = new Date();
  const { lever, coucher } = soleil(maintenant);
  const jour = maintenant >= lever && maintenant < coucher;
  let ciel = jour ? 'soleil' : 'lune', texte = jour ? 'Ensoleillé' : 'Nuit claire';
  if (meteoActuelle) {
    if (meteoActuelle.pluie > 0) { ciel = 'pluie'; texte = 'Il pleut'; }
    // de jour, peu de lumière = ciel couvert
    else if (jour && meteoActuelle.lux !== null && meteoActuelle.lux < 10000) { ciel = 'nuage'; texte = 'Nuageux'; }
    document.querySelector('#meteo-air').textContent = 'Air ' + formater(meteoActuelle.air, '°C') + ' · ' + formater(meteoActuelle.humidite, '%');
  }
  const h = (d) => d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  carte.dataset.ciel = ciel;
  document.querySelector('#meteo-texte').textContent = texte + ' · ' + (jour ? 'coucher ' + h(coucher) : 'lever ' + h(soleil(new Date(maintenant.getTime() + (maintenant > coucher ? 864e5 : 0))).lever));
}

// L'horloge du jardin : heures et minutes, mise à jour à chaque changement de minute
function majHorloge() {
  document.querySelector('#horloge').textContent = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}
majHorloge();
setTimeout(() => { majHorloge(); majCiel(); setInterval(() => { majHorloge(); majCiel(); }, 60 * 1000); }, (60 - new Date().getSeconds()) * 1000);

// ---------- Conseil d'arrosage ----------
function majArrosage() {
  if (!plantsActuels.length) return;
  const carte = document.querySelector('.t-arrosage');
  const secs = plantsActuels.filter((p) => etatSol(p) === 'dry');
  const humides = plantsActuels.filter((p) => etatSol(p) === 'wet');
  const noms = (liste) => liste.map(nomPlante).join(', ');
  let titre, detail;
  if (secs.length) {
    titre = 'Arroser : ' + noms(secs);
    detail = 'Sol trop sec pour ' + (secs.length > 1 ? 'ces plantes' : 'cette plante') + ' (sous la zone idéale de l\'espèce).'
      + (pluieSemaine !== null ? ' Pluie sur 7 jours : ' + formater(Math.round(pluieSemaine * 10) / 10, 'mm') + '.' : '');
  } else if (humides.length) {
    titre = 'Ne pas arroser';
    detail = 'Sol trop humide pour ' + noms(humides) + ' : laisser sécher.';
  } else {
    titre = 'Pas besoin d\'arroser';
    detail = 'Les ' + plantsActuels.length + ' espèces du jardin sont dans leur zone idéale d\'humidité.'
      + (pluieSemaine !== null ? ' ' + formater(Math.round(pluieSemaine * 10) / 10, 'mm') + ' de pluie sur 7 jours.' : '');
  }
  carte.dataset.besoin = secs.length ? 'oui' : 'non';
  document.querySelector('#arrosage-titre').textContent = titre;
  document.querySelector('#arrosage-detail').textContent = detail;
}

// ---------- Station météo du jardin (vent, UV, ciel, pluie) ----------
const STATION = 'station-meteo-jardin1';
const POINTS_CARDINAUX = ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ouest', 'ouest', 'nord-ouest'];

function niveauUV(v) {
  if (v === null) return '';
  if (v < 3) return 'faible';
  if (v < 6) return 'modéré';
  if (v < 8) return 'élevé';
  return 'très élevé';
}

async function afficherMeteo() {
  try {
    const station = await lireApi('/devices/' + STATION);
    const m = (cle) => (station.latest || []).find((x) => x.sensor === cle) || { v: null };

    // Vent : la flèche indique d'où vient le vent (0° = nord), vitesse en km/h
    const dir = m('wind_direction').v, vitesse = m('wind_speed').v, rafale = m('peak_wind_gust').v;
    if (dir !== null) document.querySelector('#fleche-vent').setAttribute('transform', 'rotate(' + dir + ' 80 80)');
    document.querySelector('#vent-vitesse').textContent = vitesse === null ? '—' : formater(Math.round(vitesse * 3.6), 'km/h');
    document.querySelector('#vent-texte').textContent = dir === null ? '' :
      'vent de ' + POINTS_CARDINAUX[Math.round(dir / 45) % 8] + (rafale ? ' · rafales ' + formater(Math.round(rafale * 3.6), 'km/h') : '');

    // UV : l'indice en gros, son niveau dans une pastille de couleur, et la barre de 0 à 11
    const uv = m('UV_index').v;
    document.querySelector('#uv-barre').style.width = (uv === null ? 0 : Math.min(100, (uv / 11) * 100)) + '%';
    document.querySelector('#uv-texte').textContent = 'station du jardin';
    document.querySelector('#uv-valeur').textContent = formater(uv);
    const niveau = document.querySelector('#uv-niveau');
    niveau.textContent = niveauUV(uv);
    niveau.dataset.niveau = niveauUV(uv);
    // le chiffre de l'indice actuel est mis en avant sous la barre
    [...document.querySelectorAll('#uv-graduation span')].forEach((s, i) => s.classList.toggle('actuel', uv !== null && Math.round(uv) === i));

    // Ciel du jardin (soleil, lune, nuages ou pluie) + air
    meteoActuelle = { pluie: m('rainfall').v, lux: m('light_intensity').v, air: m('air_temperature').v, humidite: m('air_humidity').v };
    majCiel();

    // Pluie : le cumul est un compteur qui ne fait que monter -> on regarde ce qu'il a pris chaque jour
    const serie = await lireApi('/devices/' + STATION + '/measurements?metric=rain_accumulation&from=-8d&interval=1d&agg=max');
    const v = (serie.points || []).map((p) => p.v).filter((x) => x !== null);
    let total = 0, joursDePluie = 0;
    for (let i = 1; i < v.length; i++) {
      const pluie = Math.max(0, v[i] - v[i - 1]);
      total += pluie;
      if (pluie >= 0.2) joursDePluie++;
    }
    const nbJours = Math.max(1, v.length - 1);
    const part = Math.round((joursDePluie / nbJours) * 100);
    // petite animation : la part foncée fait le tour du cercle puis s'arrête sur la vraie valeur
    const arc = document.querySelector('#pluie-part');
    if (!arc.dataset.anime) {
      arc.dataset.anime = '1';
      arc.style.strokeDasharray = '100 100';
      setTimeout(() => { arc.style.strokeDasharray = part + ' 100'; }, 900);
    } else {
      arc.style.strokeDasharray = part + ' 100';
    }
    document.querySelector('#pluie-mm').textContent = formater(Math.round(total * 10) / 10, 'mm');
    pluieSemaine = total;
    majArrosage();
    document.querySelector('#pluie-texte').textContent = 'sur 7 jours · ' + joursDePluie + ' jour' + (joursDePluie > 1 ? 's' : '') + ' de pluie (' + part + ' %)';
  } catch (e) {
    console.error(e);
  }
}


// ---------- Les plantes du jardin : une carte par espèce ----------
// Tous les plants enregistrés (/plants) + les dernières mesures de chaque sonde (/measurements/latest) :
// 2 appels par minute. Les plants d'une même espèce ne font qu'une seule carte.
const seuils = {}; // seuils d'humidité de chaque espèce (lus une seule fois)

async function seuilEspece(slug) {
  if (seuils[slug] !== undefined) return seuils[slug];
  try {
    const memo = sessionStorage.getItem('uvea-seuil-' + slug);
    if (memo) return (seuils[slug] = JSON.parse(memo));
  } catch (e) { /* rien */ }
  try {
    const sp = await lireApi('/species/' + slug);
    seuils[slug] = (sp.care && sp.care.soil_moisture_pct) || null;
    try { sessionStorage.setItem('uvea-seuil-' + slug, JSON.stringify(seuils[slug])); } catch (e) { /* rien */ }
  } catch (e) { seuils[slug] = null; }
  return seuils[slug];
}

// Verdict sur l'humidité, comme soil_status de l'API : ok, dry, wet ou unknown
function verdict(humidite, seuil) {
  if (humidite === null || humidite === undefined || !seuil) return { state: 'unknown', label: 'inconnu' };
  if (humidite < seuil.min) return { state: 'dry', label: 'sec', min: seuil.min, max: seuil.max };
  if (humidite > seuil.max) return { state: 'wet', label: 'trop humide', min: seuil.min, max: seuil.max };
  return { state: 'ok', label: 'correct', min: seuil.min, max: seuil.max };
}

// Moyenne d'une grandeur sur plusieurs sondes
function mesuresMoyennes(listes) {
  const parCapteur = new Map();
  for (const liste of listes) for (const m of liste) {
    const e = parCapteur.get(m.sensor) || Object.assign({}, m, { somme: 0, n: 0 });
    if (m.v !== null) { e.somme += m.v; e.n++; }
    if (m.t && (!e.t || m.t > e.t)) e.t = m.t;
    parCapteur.set(m.sensor, e);
  }
  return [...parCapteur.values()].map((e) => ({ sensor: e.sensor, label: e.label, unit: e.unit, t: e.t, v: e.n ? Math.round((e.somme / e.n) * 100) / 100 : null }));
}

const GRAVITE = { dry: 3, wet: 3, unknown: 1, ok: 0 };

async function afficherTableauDeBord() {
  try {
    const [tous, dernieres] = await Promise.all([lireApi('/plants'), lireApi('/measurements/latest')]);
    const parSonde = {};
    for (const dev of dernieres) parSonde[dev.device_id] = dev.measurements || [];

    // regroupe les plants par espèce
    const groupes = new Map();
    for (const p of tous) {
      const slug = p.species.slug;
      if (!groupes.has(slug)) groupes.set(slug, []);
      groupes.get(slug).push(p);
    }
    await Promise.all([...groupes.keys()].map(seuilEspece));

    const especes = [...groupes.entries()].map(([slug, plants]) => {
      const sondes = [...new Set(plants.map((p) => p.device && p.device.device_id).filter(Boolean))];
      // le verdict de l'espèce = le plant le plus en difficulté
      const verdicts = sondes.map((id) => {
        const h = (parSonde[id] || []).find((m) => m.sensor === 'soil_moisture');
        return verdict(h ? h.v : null, seuils[slug]);
      });
      const pire = verdicts.sort((a, b) => GRAVITE[b.state] - GRAVITE[a.state])[0] || verdict(null, null);
      return Object.assign({}, plants[0], {
        latest: mesuresMoyennes(sondes.map((id) => parSonde[id] || [])),
        soil_status: pire,
        sondes,
      });
    });
    // ordre : nos succulentes et fleurs connues d'abord, puis par nom
    especes.sort((a, b) => nomPlante(a).localeCompare(nomPlante(b), 'fr'));

    const sondesSol = Object.keys(parSonde).filter((k) => k.startsWith('capteur'));
    const toutesMesures = { latest: mesuresMoyennes(sondesSol.map((id) => parSonde[id])) };
    const enForme = especes.filter((p) => etatSol(p) === 'ok').length;
    document.querySelector('#stat-forme').textContent = enForme + ' / ' + especes.length;
    document.querySelector('#stat-humidite').textContent = formater(mesure(toutesMesures, 'soil_moisture').v, '%');
    document.querySelector('#stat-humidite-pied').textContent = enForme === especes.length ? 'Dans la zone idéale' : 'À surveiller';
    document.querySelector('#stat-temperature').textContent = formater(mesure(toutesMesures, 'soil_temperature').v, '°C');
    document.querySelector('#stat-sonde').textContent = sondesSol.length + ' sondes';
    const quand = heure(derniereMesure(especes));
    document.querySelector('#stat-heure').textContent = quand;
    document.querySelector('#derniere').textContent = 'Dernière mesure à ' + quand + ' · ' + especes.length + ' espèces';
    document.querySelector('#compte').textContent = especes.length + ' espèces';

    if (sondesSol.length && !document.querySelector('#barres').children.length) {
      afficherSemaine(sondesSol);
      afficherCourbe(sondesSol);
    }

    plantsActuels = especes;
    majArrosage();
    afficherJauge(especes);
    grille.replaceChildren(...especes.map(creerCarte));
    compterFiltres(especes);
    appliquerFiltre();
  } catch (erreur) {
    console.error(erreur);
    if (!grille.children.length || grille.querySelector('.message')) {
      grille.replaceChildren(el('p', 'message erreur', "Impossible de joindre l'API du jardin. Vérifiez la connexion, puis rechargez la page."));
    }
  }
}

afficherTableauDeBord();
afficherMeteo();
setInterval(() => { afficherTableauDeBord(); afficherMeteo(); }, 60 * 1000); // les sondes n'envoient pas plus souvent
