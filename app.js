"use strict";

var APP_VERSION = "1.2.0";
var Calc = window.ClinometreCalc;

var $ = function (id) { return document.getElementById(id); };

/* Nouvelle clé depuis la v1.2.0 : le calcul de l'angle a changé, une
   calibration faite avec une version plus ancienne n'est donc pas reprise. */
var CLE_CALIBRATION = "clinometre.calibration.v2";
var CALIBRATION_MAX = 10;   // en degrés

var etat = {
  angleBrut: null,      // dernier angle de visée lissé, avant calibration
  angle: null,          // angle corrigé par la calibration
  calibration: parseFloat(localStorage.getItem(CLE_CALIBRATION) || "0") || 0,
  capteursActifs: false,
  captureEnCours: false,
  echantillons: null,   // angles bruts reçus pendant une mesure
  mode: "distance",     // "distance", "recul" ou "montagne"
  derniereMesure: null  // { hauteur, detail } prête à enregistrer
};

function fmt(n, decimales) {
  return n.toFixed(decimales === undefined ? 2 : decimales).replace(".", ",");
}

/* Valeur à écrire dans un champ numérique : toujours avec un point,
   sinon le navigateur vide le champ. */
function pourChamp(n, decimales) { return n.toFixed(decimales); }

function lireNombre(id) {
  var v = $(id).value.replace(",", ".").trim();
  if (v === "") return null;
  var n = parseFloat(v);
  return isFinite(n) ? n : null;
}

function statut(message) { $("status").textContent = message; }

/* ---------- Capteurs : angle de visée ----------
   Téléphone debout (portrait), caméra vers l'avant :
   angle positif vers le haut, négatif vers le bas (voir Calc.angleVisee). */
function surOrientation(evenement) {
  if (evenement.beta === null || evenement.beta === undefined) return;
  var brut = Calc.angleVisee(evenement.beta, evenement.gamma);
  if (etat.echantillons) etat.echantillons.push(brut);
  if (etat.angleBrut === null) {
    etat.angleBrut = brut;
  } else {
    etat.angleBrut = etat.angleBrut + 0.25 * (brut - etat.angleBrut);
  }
  etat.angle = etat.angleBrut - etat.calibration;
  $("angleLive").textContent = fmt(etat.angle, 1) + " °";
}

async function activerCapteurs() {
  if (typeof DeviceOrientationEvent !== "undefined" &&
      typeof DeviceOrientationEvent.requestPermission === "function") {
    var reponse = await DeviceOrientationEvent.requestPermission();
    if (reponse !== "granted") {
      throw new Error("Capteurs refusés : autorisez l'accès aux mouvements du téléphone, puis réessayez.");
    }
  }
  window.addEventListener("deviceorientation", surOrientation);
  etat.capteursActifs = true;
  $("btnCalibrer").disabled = false;
}

async function activerCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error("Caméra non disponible dans ce navigateur. L'angle peut quand même marcher sans image.");
  }
  var flux = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: "environment" } },
    audio: false
  });
  var video = $("video");
  if (video.srcObject) video.srcObject.getTracks().forEach(function (piste) { piste.stop(); });
  video.srcObject = flux;
  await video.play();
  $("viseurVide").hidden = true;
}

$("btnActiver").addEventListener("click", async function () {
  statut("Activation en cours…");
  var messages = [];
  try {
    await activerCapteurs();
    messages.push("Capteurs actifs : l'angle s'affiche en bas du viseur.");
  } catch (e) {
    messages.push(e.message || "Capteurs non activés.");
  }
  try {
    await activerCamera();
    messages.push("Caméra active.");
  } catch (e) {
    messages.push("Caméra non activée (" + (e.message || e.name || "refus") + "). Vous pouvez viser « à l'œil » le long du téléphone, ou ouvrir l'appli dans Safari.");
  }
  if (etat.capteursActifs) {
    messages.push("Tenez le téléphone debout et visez avec la croix jaune.");
  }
  statut(messages.join(" "));
});

function afficherCalibration() {
  $("calibrationInfo").textContent = etat.calibration === 0 ? "Aucune calibration enregistrée."
    : "Calibration active : correction de " + fmt(-etat.calibration, 1) + "°.";
  $("btnRaz").hidden = etat.calibration === 0;
}

$("btnCalibrer").addEventListener("click", async function () {
  if (etat.captureEnCours) return;
  var mesure = await mesurerAngle();
  if (!mesure) {
    statut("Aucun angle reçu pour l'instant : bougez légèrement le téléphone et réessayez.");
    return;
  }
  if (Math.abs(mesure.moyenne) > CALIBRATION_MAX) {
    statut("Calibration refusée : la visée est à " + fmt(mesure.moyenne, 1) +
      "° de l'horizontale (maximum " + CALIBRATION_MAX + "°). Visez un repère à la hauteur du téléphone.");
    return;
  }
  if (mesure.dispersion > DISPERSION_MAX) {
    statut("Calibration refusée : le téléphone a bougé. Calez-le et recommencez.");
    return;
  }
  etat.calibration = mesure.moyenne;
  localStorage.setItem(CLE_CALIBRATION, String(etat.calibration));
  afficherCalibration();
  statut("Calibration enregistrée sur cet appareil : cette visée vaut maintenant 0°. Reprenez les angles déjà pris.");
});

$("btnRaz").addEventListener("click", function () {
  etat.calibration = 0;
  localStorage.removeItem(CLE_CALIBRATION);
  afficherCalibration();
  statut("Calibration effacée. Reprenez les angles déjà pris.");
});

/* ---------- Capture d'angle ----------
   Appuyer fait bouger le téléphone : on attend un court instant, puis on
   prend la moyenne des angles reçus pendant une seconde. */
var ATTENTE_MS = 300;
var DUREE_MS = 1000;
var DISPERSION_MAX = 0.5;   // en degrés, au-delà on conseille de recommencer

function attendre(ms) {
  return new Promise(function (suite) { setTimeout(suite, ms); });
}

function verrouiller(oui) {
  etat.captureEnCours = oui;
  ["btnHaut", "btnBas", "btnPres", "btnLoin", "btnSommet", "btnCalibrer"].forEach(function (id) {
    $(id).disabled = oui || (id === "btnCalibrer" && !etat.capteursActifs);
  });
  $("viseur").classList.toggle("mesure", oui);
}

/* Renvoie { moyenne, dispersion } de l'angle brut, ou null si rien n'arrive. */
async function mesurerAngle() {
  verrouiller(true);
  try {
    statut("Ne bougez plus…");
    await attendre(ATTENTE_MS);
    etat.echantillons = [];
    await attendre(DUREE_MS);
    var recus = etat.echantillons;
    return recus.length ? Calc.moyenne(recus) : null;
  } finally {
    etat.echantillons = null;
    verrouiller(false);
  }
}

async function capturer(idChamp, nom) {
  if (etat.captureEnCours) return;
  if (etat.angle === null) {
    statut("Activez d'abord les capteurs, ou tapez l'angle " + nom + " à la main.");
    return;
  }
  var mesure = await mesurerAngle();
  if (!mesure) {
    statut("Aucun angle reçu : rappuyez sur « Activer », puis réessayez.");
    return;
  }
  var angle = mesure.moyenne - etat.calibration;
  $(idChamp).value = pourChamp(angle, 1);
  calculer();
  statut("Angle " + nom + " repris : " + fmt(angle, 1) + "°." +
    (mesure.dispersion > DISPERSION_MAX ? " Le téléphone a bougé pendant la mesure : mieux vaut recommencer." : ""));
}
$("btnHaut").addEventListener("click", function () { capturer("angleHaut", "du haut"); });
$("btnBas").addEventListener("click", function () { capturer("angleBas", "du bas"); });
$("btnPres").addEventListener("click", function () { capturer("anglePres", "de près"); });
$("btnLoin").addEventListener("click", function () { capturer("angleLoin", "de loin"); });
$("btnSommet").addEventListener("click", function () { capturer("angleSommet", "du sommet"); });

/* Rappelle sous chaque bouton de visée l'angle déjà pris. */
function afficherAnglesPris() {
  [["btnHaut", "angleHaut"], ["btnBas", "angleBas"], ["btnPres", "anglePres"],
   ["btnLoin", "angleLoin"], ["btnSommet", "angleSommet"]].forEach(function (paire) {
    var v = lireNombre(paire[1]);
    $(paire[0]).querySelector("span").textContent = v === null ? "angle à prendre" : fmt(v, 1) + "°";
  });
}

/* ---------- Onglets ---------- */
function choisirMode(mode) {
  etat.mode = mode;
  $("tabDistance").classList.toggle("active", mode === "distance");
  $("tabRecul").classList.toggle("active", mode === "recul");
  $("tabMontagne").classList.toggle("active", mode === "montagne");
  $("panelDistance").hidden = mode !== "distance";
  $("panelRecul").hidden = mode !== "recul";
  $("panelMontagne").hidden = mode !== "montagne";
  $("viserDistance").hidden = mode !== "distance";
  $("viserRecul").hidden = mode !== "recul";
  $("viserMontagne").hidden = mode !== "montagne";
  calculer();
}
$("tabDistance").addEventListener("click", function () { choisirMode("distance"); });
$("tabRecul").addEventListener("click", function () { choisirMode("recul"); });
$("tabMontagne").addEventListener("click", function () { choisirMode("montagne"); });

$("utiliserBas").addEventListener("change", function () {
  $("blocBas").hidden = !$("utiliserBas").checked;
  $("btnBas").hidden = !$("utiliserBas").checked;
  calculer();
});

$("btnPas").addEventListener("click", function () {
  var pas = lireNombre("pas");
  var longueur = lireNombre("longueurPas");
  if (pas === null || longueur === null || pas <= 0 || longueur <= 0) {
    statut("Indiquez le nombre de pas et la longueur d'un pas.");
    return;
  }
  $("distance").value = pourChamp(pas * longueur, 1);
  calculer();
});

/* ---------- Calculs ---------- */
function afficherResultat(id, hauteur, incertitude, detail, titre) {
  var zone = $(id);
  zone.classList.remove("erreur");
  zone.innerHTML = (titre || "Hauteur estimée") + "<br><span class=\"hauteur\">" + fmt(hauteur, hauteur >= 100 ? 0 : 2) + " m</span>" +
    (incertitude ? "<br><span class=\"petit\">" + incertitude + "</span>" : "");
  etat.derniereMesure = { hauteur: hauteur, detail: detail };
  $("resume").textContent = (titre || "Hauteur estimée") + " : " + fmt(hauteur, hauteur >= 100 ? 0 : 2) + " m";
  $("btnEnregistrer").disabled = false;
}

function afficherAttente(id, message) {
  var zone = $(id);
  zone.classList.remove("erreur");
  zone.textContent = message;
  etat.derniereMesure = null;
  $("btnEnregistrer").disabled = true;
}

function afficherErreur(id, message) {
  var zone = $(id);
  zone.classList.add("erreur");
  zone.textContent = message;
  etat.derniereMesure = null;
  $("btnEnregistrer").disabled = true;
}

function calculerDistance() {
  var distance = lireNombre("distance");
  var eye = lireNombre("hauteurTel1");
  var top = lireNombre("angleHaut");
  var utiliserBas = $("utiliserBas").checked;
  var base = utiliserBas ? lireNombre("angleBas") : null;
  if (distance === null || top === null || (!utiliserBas && eye === null) || (utiliserBas && base === null)) {
    afficherAttente("resultatDistance", "Remplissez la distance et l'angle du haut" + (utiliserBas ? " et du bas." : "."));
    return;
  }
  try {
    var hauteur = Calc.heightKnownDistance({ distance: distance, eye: eye, topDeg: top, baseDeg: base });
    var bas = Math.max(0, hauteur + Calc.ecartAngle(distance, top, -0.5));
    var haut = hauteur + Calc.ecartAngle(distance, top, 0.5);
    var incertitude = "Si l'angle du haut est faux de 0,5°, la hauteur serait entre " +
      fmt(bas) + " m et " + fmt(haut) + " m.";
    var detail = "Distance " + fmt(distance, 1) + " m, angle du haut " + fmt(top, 1) + "°" +
      (utiliserBas ? ", angle du bas " + fmt(base, 1) + "°" : ", téléphone à " + fmt(eye) + " m");
    afficherResultat("resultatDistance", hauteur, incertitude, detail);
  } catch (e) {
    afficherErreur("resultatDistance", e.message);
  }
}

function calculerRecul() {
  var recul = lireNombre("recul");
  var eye = lireNombre("hauteurTel2");
  var pres = lireNombre("anglePres");
  var loin = lireNombre("angleLoin");
  if (recul === null || eye === null || pres === null || loin === null) {
    afficherAttente("resultatRecul", "Remplissez le recul et les deux angles.");
    return;
  }
  try {
    var hauteur = Calc.heightTwoPositions({ baseline: recul, eye: eye, nearDeg: pres, farDeg: loin });
    var marge = Calc.margeTwoPositions({ baseline: recul, eye: eye, nearDeg: pres, farDeg: loin }, 0.5);
    var incertitude = marge.max === null
      ? "Résultat peu fiable : les deux angles sont trop proches. S'ils sont faux de 0,5°, la hauteur serait d'au moins " +
        fmt(marge.min) + " m, sans limite haute. Reculez davantage."
      : "Si les angles sont faux de 0,5°, la hauteur pourrait aller de " +
        fmt(marge.min) + " m à " + fmt(marge.max) + " m. Reculer davantage rend le résultat plus sûr.";
    var detail = "Recul " + fmt(recul, 1) + " m, angles " + fmt(pres, 1) + "° puis " + fmt(loin, 1) +
      "°, téléphone à " + fmt(eye) + " m";
    afficherResultat("resultatRecul", hauteur, incertitude, detail);
  } catch (e) {
    afficherErreur("resultatRecul", e.message);
  }
}

function calculerMontagne() {
  var distanceKm = lireNombre("distanceKm");
  var altitudeDepart = lireNombre("altitudeDepart");
  var angle = lireNombre("angleSommet");
  if (distanceKm === null || altitudeDepart === null || angle === null) {
    afficherAttente("resultatMontagne", "Remplissez la distance, votre altitude et l'angle du sommet.");
    return;
  }
  try {
    var r = Calc.altitudeSommet({ distanceKm: distanceKm, altitudeDepart: altitudeDepart, angleDeg: angle });
    var ecart01 = Calc.ecartAngle(distanceKm * 1000, angle, 0.1);
    var ecart05 = Calc.ecartAngle(distanceKm * 1000, angle, 0.5);
    var incertitude = "Dénivelé depuis votre point : " + fmt(r.denivele, 0) + " m" +
      " (dont " + fmt(r.correctionCourbure, 0) + " m de courbure terrestre)." +
      " Une erreur d'angle de 0,1° vaut environ " + fmt(ecart01, 0) + " m, et 0,5° environ " + fmt(ecart05, 0) + " m.";
    var detail = "Montagne : distance " + fmt(distanceKm, 1) + " km, départ " + fmt(altitudeDepart, 0) +
      " m, angle du sommet " + fmt(angle, 1) + "°, dénivelé " + fmt(r.denivele, 0) + " m";
    afficherResultat("resultatMontagne", r.altitude, incertitude, detail, "Altitude estimée du sommet");
  } catch (e) {
    afficherErreur("resultatMontagne", e.message);
  }
}

$("btnGps").addEventListener("click", function () {
  if (!navigator.geolocation) {
    statut("GPS non disponible dans ce navigateur : tapez votre altitude lue sur une carte.");
    return;
  }
  statut("Recherche de la position GPS…");
  navigator.geolocation.getCurrentPosition(function (position) {
    var altitude = position.coords.altitude;
    if (altitude === null || altitude === undefined) {
      statut("Le GPS donne la position mais pas l'altitude ici : tapez votre altitude lue sur une carte.");
      return;
    }
    $("altitudeDepart").value = pourChamp(altitude, 0);
    calculer();
    statut("Altitude GPS remplie : " + fmt(altitude, 0) + " m environ. Elle peut être fausse de quelques dizaines de mètres ; une carte est plus sûre.");
  }, function () {
    statut("Position refusée ou introuvable : tapez votre altitude lue sur une carte.");
  }, { enableHighAccuracy: true, timeout: 15000 });
});

function calculer() {
  if (etat.mode === "distance") calculerDistance();
  else if (etat.mode === "recul") calculerRecul();
  else calculerMontagne();
  if (!etat.derniereMesure) $("resume").textContent = "";
  afficherAnglesPris();
}

["distance", "hauteurTel1", "angleHaut", "angleBas",
 "recul", "hauteurTel2", "anglePres", "angleLoin",
 "distanceKm", "altitudeDepart", "angleSommet"].forEach(function (id) {
  $(id).addEventListener("input", calculer);
});

/* Hauteur du téléphone : même valeur dans les deux modes, gardée sur l'appareil. */
["hauteurTel1", "hauteurTel2"].forEach(function (id) {
  $(id).addEventListener("change", function () {
    var v = $(id).value;
    $("hauteurTel1").value = v;
    $("hauteurTel2").value = v;
    localStorage.setItem("clinometre.hauteurTel", v);
    calculer();
  });
});
var hauteurGardee = localStorage.getItem("clinometre.hauteurTel");
if (hauteurGardee) {
  $("hauteurTel1").value = hauteurGardee;
  $("hauteurTel2").value = hauteurGardee;
}

/* ---------- Historique local ---------- */
function lireHistorique() {
  try {
    var brut = JSON.parse(localStorage.getItem("clinometre.mesures") || "[]");
    return Array.isArray(brut) ? brut : [];
  } catch (e) {
    return [];
  }
}

function afficherHistorique() {
  var mesures = lireHistorique();
  var liste = $("historique");
  liste.innerHTML = "";
  if (!mesures.length) {
    var li = document.createElement("li");
    li.textContent = "Aucune mesure pour l'instant.";
    liste.appendChild(li);
  }
  mesures.forEach(function (m) {
    var li = document.createElement("li");
    var gauche = document.createElement("div");
    var date = document.createElement("div");
    date.className = "d";
    date.textContent = new Date(m.date).toLocaleString("fr-FR");
    var detail = document.createElement("div");
    detail.className = "d";
    detail.textContent = m.detail;
    gauche.appendChild(date);
    gauche.appendChild(detail);
    var h = document.createElement("div");
    h.className = "h";
    h.textContent = fmt(m.hauteur) + " m";
    li.appendChild(gauche);
    li.appendChild(h);
    liste.appendChild(li);
  });
  $("btnEffacer").hidden = mesures.length === 0;
}

$("btnEnregistrer").addEventListener("click", function () {
  if (!etat.derniereMesure) return;
  var mesures = lireHistorique();
  mesures.unshift({
    date: new Date().toISOString(),
    hauteur: etat.derniereMesure.hauteur,
    detail: etat.derniereMesure.detail
  });
  localStorage.setItem("clinometre.mesures", JSON.stringify(mesures));
  afficherHistorique();
  statut("Mesure enregistrée sur cet appareil.");
});

$("btnEffacer").addEventListener("click", function () {
  if (!window.confirm("Effacer toutes les mesures enregistrées ?")) return;
  localStorage.removeItem("clinometre.mesures");
  afficherHistorique();
});

/* ---------- Démarrage ---------- */
$("version").textContent = "v" + APP_VERSION;
afficherHistorique();
afficherCalibration();
calculer();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", function () {
    navigator.serviceWorker.register("sw.js").catch(function () { /* hors ligne non disponible */ });
  });
}
