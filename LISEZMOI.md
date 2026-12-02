# UVEA · Jardin connecté · groupe T04

Site web (pensé pour téléphone, responsive ordinateur) branché sur l'API du jardin.

| Fichier | Rôle |
|---|---|
| `index.html`        | Page d'accueil (logo UVEA, « Ouvrir la caméra ») : c'est la page qui s'ouvre en premier |
| `tableau.html` + `dashboard.js` | Tableau de bord commun du jardin : chiffres clés, jauge, humidité de la semaine (3 sondes), météo, arrosage, et une carte par espèce |
| `fiche.html` + `fiche.js` | Fiche d'un plant (`fiche.html?code=ALO-03`) : plante 3D à faire tourner, jauge d'humidité, 4 mesures |
| `ar.html` + `ar.js` | Mode AR : la caméra s'ouvre (MindAR), les 10 trackers du jardin sont reconnus, chacun avec son massif 3D. Sur le tracker T04 : massif en 3D + étiquettes + panneau des mesures |
| `plantes3d.js` | Les 5 plantes en 3D, en composants A-Frame : `plante-3d`, `plateau-3d`, `tourner-au-doigt` |
| `commun.js` | Réglages (`MON_TRACKER = 't04-sud-centre-est'`, `PACK = 'jardin'`), lecture de l'API, cartes |
| `style.css` | La DA de la maquette Figma (Tagesschrift + Inter, verts UVEA, frise) |
| `img/` | Logo, frise, petit motif zigzag |

## Mettre en ligne
Remplacer tout le contenu du dossier sur web-mmi par ces fichiers (garder le dossier `img/`).
Le mode AR ne marche qu'en **https**.

## Réglages possibles dans `ar.js`
- `ORIENTATION_TRACKER` : `'vertical'` (tracker sur son piquet, face à la pelouse) ou `'a-plat'`.
- `ECHELLE_JARDIN` : taille du massif 3D (1 = largeur du tracker).
- `ar.html?plante=aloes` : ouvre l'AR avec une seule plante (c'est ce que fait le bouton de la fiche).
- La caméra démarre dès qu'on arrive sur `ar.html`.
