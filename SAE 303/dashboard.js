const titre = document.querySelector('#titre');
const grille = document.querySelector('#plants');

async function afficherTableauDeBord() {
  const tracker = await lireApi('/ar/trackers/' + MON_TRACKER);
  titre.textContent = tracker.name;

  const plants = await lirePlants(tracker.plants);
  grille.replaceChildren(...plants.map(creerCarte));
}

afficherTableauDeBord();
setInterval(afficherTableauDeBord, 60 * 1000); // actualisation toutes les minutes
