# Clinomètre Hauteur v1.2.0

PWA pour estimer la hauteur d'un objet (arbre, maison, poteau…) en visant son
sommet avec le téléphone.

## Principe

Un angle de visée seul ne donne pas une hauteur : il faut aussi une longueur.
L'appli propose donc deux façons de faire :

1. **Distance connue** — distance horizontale jusqu'à l'objet (mètre ou pas
   comptés), angle du haut, hauteur du téléphone :
   hauteur = hauteur du téléphone + distance × tan(angle du haut).
   Option : viser aussi le bas, utile si le bas n'est pas au même niveau que
   l'observateur.
2. **Distance inconnue** — viser le haut, reculer en ligne droite d'une
   longueur mesurée, viser à nouveau. La hauteur se déduit des deux angles
   et du recul.
3. **Montagne** — distance jusqu'au sommet relevée sur une carte (km) et
   altitude du point d'observation (carte, ou GPS à titre indicatif) :
   altitude du sommet = altitude de départ + distance × tan(angle)
   + correction de courbure terrestre (distance² / (2 × rayon efficace),
   rayon efficace = 7/6 du rayon terrestre pour la réfraction moyenne).
   À 20 km, 0,1° d'erreur d'angle vaut environ 35 m : ordre de grandeur.

L'angle vient des capteurs du téléphone (événement `deviceorientation`,
téléphone tenu debout en portrait, visée = asin(−cos beta × cos gamma),
juste même si le téléphone penche sur le côté). Chaque prise d'angle est la
moyenne d'une seconde de mesures. La caméra arrière
sert de viseur avec une croix centrale. Une calibration à l'horizontale est
possible et gardée sur l'appareil, comme la hauteur du téléphone et
l'historique des mesures (données locales uniquement, aucun serveur).

Chaque résultat affiche l'effet d'une erreur d'angle de 0,5°, pour juger de
la fiabilité.

## Nouveautés de la v1.2.0

- Les boutons de visée et « Remplir la distance » remplissent bien les champs.
- Le texte d'attente ne reste plus affiché sur l'image de la caméra.
- Les boutons de visée et le résultat sont juste sous le viseur.
- Angle juste même si le téléphone penche sur le côté.
- Angle moyenné sur une seconde, avec alerte si le téléphone a bougé.
- Calibration : refusée au-delà de 10° ou si le téléphone bouge, effaçable.
  Celle d'une version plus ancienne n'est pas reprise : recalibrer.
- Mode recul : prévient quand la hauteur n'a pas de limite haute fiable.

## Mise en ligne

Comme les autres applis : publier le contenu de ce dossier en HTTPS
(GitHub Pages ou Vercel). HTTPS est indispensable pour la caméra et les
capteurs. Sur iPhone, ouvrir l'adresse dans Safari, autoriser caméra et
mouvements, puis « Ajouter à l'écran d'accueil » si on veut l'icône.
Si la caméra ne démarre pas depuis l'écran d'accueil, utiliser Safari.

## Limites connues

- Terrain plat supposé, distance horizontale, recul bien en ligne droite.
- Précision typique : quelques dizaines de centimètres sur un objet de
  10 m si la distance est bien mesurée et l'angle autour de 30–45°.
  Le mode « recul » est moins précis : reculer davantage améliore le résultat.
- Pas de mesure de distance automatique : une PWA n'a accès ni au LiDAR ni
  à ARKit sur iPhone.
- Prototype v1.2.0 non encore essayé sur l'iPhone d'Ahmed (capteurs et
  caméra à vérifier sur place).

## Fichiers

- `index.html`, `styles.css`, `app.js` : l'interface.
- `calc.js` : les calculs, sans accès au DOM, testables avec Node.
- `manifest.webmanifest`, `sw.js`, `icon-192.png`, `icon-512.png` : la PWA
  (installation et hors ligne). À chaque version, augmenter ensemble
  `APP_VERSION` dans `app.js` et `VERSION` dans `sw.js`.
