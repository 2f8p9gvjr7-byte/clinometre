"use strict";

/* Calculs du clinomètre. Fichier sans accès au DOM, pour pouvoir le tester. */
(function (global) {
  function rad(deg) { return deg * Math.PI / 180; }

  function checkNumber(value, label) {
    if (typeof value !== "number" || !isFinite(value)) {
      throw new Error(label + " : nombre manquant ou illisible.");
    }
  }

  function checkAngle(deg, label) {
    checkNumber(deg, label);
    if (deg <= -85 || deg >= 85) {
      throw new Error(label + " : angle trop raide pour un résultat fiable (entre -85° et 85°).");
    }
  }

  /*
   * Angle de visée de la caméra arrière au-dessus de l'horizontale, en degrés,
   * à partir de beta et gamma. Reste juste si le téléphone est penché sur le
   * côté, contrairement à « beta − 90 ».
   */
  function angleVisee(beta, gamma) {
    var s = -Math.cos(rad(beta)) * Math.cos(rad(gamma || 0));
    return Math.asin(Math.max(-1, Math.min(1, s))) * 180 / Math.PI;
  }

  /* Moyenne et dispersion (écart-type) d'une série d'angles. */
  function moyenne(valeurs) {
    var n = valeurs.length;
    var m = valeurs.reduce(function (a, b) { return a + b; }, 0) / n;
    var v = valeurs.reduce(function (a, b) { return a + (b - m) * (b - m); }, 0) / n;
    return { moyenne: m, dispersion: Math.sqrt(v) };
  }

  /*
   * Distance horizontale connue jusqu'à l'objet.
   * - Sans angle du bas : le bas est supposé au sol, au même niveau que
   *   l'observateur ; hauteur = hauteur du téléphone + D × tan(haut).
   * - Avec angle du bas : hauteur entre les deux points visés
   *   = D × (tan(haut) − tan(bas)), la hauteur du téléphone ne sert plus.
   */
  function heightKnownDistance(opts) {
    var distance = opts.distance;
    var eye = opts.eye;
    var topDeg = opts.topDeg;
    var baseDeg = (opts.baseDeg === null || opts.baseDeg === undefined) ? null : opts.baseDeg;
    checkNumber(distance, "Distance");
    if (distance <= 0) throw new Error("Distance : elle doit être supérieure à 0 m.");
    checkAngle(topDeg, "Angle du haut");
    if (baseDeg !== null) {
      checkAngle(baseDeg, "Angle du bas");
      if (topDeg <= baseDeg) {
        throw new Error("L'angle du haut doit être plus grand que l'angle du bas.");
      }
      return distance * (Math.tan(rad(topDeg)) - Math.tan(rad(baseDeg)));
    }
    checkNumber(eye, "Hauteur du téléphone");
    if (eye < 0) throw new Error("Hauteur du téléphone : elle ne peut pas être négative.");
    var height = eye + distance * Math.tan(rad(topDeg));
    if (height <= 0) throw new Error("Résultat négatif : vérifiez l'angle du haut et la distance.");
    return height;
  }

  /*
   * Distance inconnue : on vise le haut depuis un premier point, puis on
   * recule en ligne droite d'une longueur connue et on vise à nouveau.
   * Terrain plat, même hauteur de téléphone aux deux points.
   * Hauteur au-dessus du téléphone = recul × tan(près) × tan(loin)
   *                                   / (tan(près) − tan(loin)).
   */
  function heightTwoPositions(opts) {
    var baseline = opts.baseline;
    var eye = opts.eye;
    var nearDeg = opts.nearDeg;
    var farDeg = opts.farDeg;
    checkNumber(baseline, "Recul");
    if (baseline <= 0) throw new Error("Recul : il doit être supérieur à 0 m.");
    checkNumber(eye, "Hauteur du téléphone");
    if (eye < 0) throw new Error("Hauteur du téléphone : elle ne peut pas être négative.");
    checkAngle(nearDeg, "Angle de près");
    checkAngle(farDeg, "Angle de loin");
    if (farDeg <= 0) {
      throw new Error("Angle de loin : il doit rester positif, sinon reculez moins ou rapprochez-vous.");
    }
    if (nearDeg <= farDeg) {
      throw new Error("L'angle de près doit être plus grand que l'angle de loin : reculez davantage, bien en ligne droite.");
    }
    var tanNear = Math.tan(rad(nearDeg));
    var tanFar = Math.tan(rad(farDeg));
    return eye + baseline * tanNear * tanFar / (tanNear - tanFar);
  }

  /*
   * Hauteurs extrêmes si les deux angles sont faux de « erreurDeg » au plus.
   * La hauteur est la plus basse avec (près + e, loin − e), la plus haute avec
   * (près − e, loin + e). max vaut null quand ces deux angles se rejoignent :
   * les visées deviennent parallèles et la hauteur n'a plus de limite haute.
   */
  function margeTwoPositions(opts, erreurDeg) {
    function brut(nearDeg, farDeg) {
      return opts.eye + opts.baseline / (1 / Math.tan(rad(farDeg)) - 1 / Math.tan(rad(nearDeg)));
    }
    var loinMin = opts.farDeg - erreurDeg;
    var presMin = opts.nearDeg - erreurDeg;
    var loinMax = opts.farDeg + erreurDeg;
    return {
      min: loinMin <= 0 ? opts.eye : brut(opts.nearDeg + erreurDeg, loinMin),
      max: presMin - loinMax < 1e-9 ? null : brut(presMin, loinMax)
    };
  }

  /* Variation de hauteur quand un angle passe de angleDeg à angleDeg + erreurDeg. */
  function ecartAngle(distance, angleDeg, erreurDeg) {
    return distance * (Math.tan(rad(angleDeg + erreurDeg)) - Math.tan(rad(angleDeg)));
  }

  /*
   * Montagne ou objet très loin : on connaît la distance horizontale
   * (relevée sur une carte) et l'altitude du point d'observation.
   * Dénivelé = distance × tan(angle) + correction de courbure terrestre.
   * La correction vaut distance² / (2 × rayon efficace), le rayon efficace
   * tenant compte de la réfraction moyenne de l'air (7/6 du rayon terrestre) :
   * environ 7 m à 10 km, 27 m à 20 km, 168 m à 50 km.
   */
  var RAYON_EFFICACE = 6371000 * 7 / 6;

  function altitudeSommet(opts) {
    var distanceKm = opts.distanceKm;
    var altitudeDepart = opts.altitudeDepart;
    var angleDeg = opts.angleDeg;
    checkNumber(distanceKm, "Distance");
    if (distanceKm <= 0) throw new Error("Distance : elle doit être supérieure à 0 km.");
    if (distanceKm > 300) throw new Error("Distance : au-delà de 300 km, le sommet ne serait de toute façon pas visible.");
    checkNumber(altitudeDepart, "Altitude de départ");
    checkNumber(angleDeg, "Angle du sommet");
    if (angleDeg <= -20 || angleDeg >= 70) {
      throw new Error("Angle du sommet : entre -20° et 70° pour une montagne.");
    }
    var distance = distanceKm * 1000;
    var correction = distance * distance / (2 * RAYON_EFFICACE);
    var denivele = distance * Math.tan(rad(angleDeg)) + correction;
    return {
      altitude: altitudeDepart + denivele,
      denivele: denivele,
      correctionCourbure: correction
    };
  }

  var api = {
    rad: rad,
    angleVisee: angleVisee,
    moyenne: moyenne,
    margeTwoPositions: margeTwoPositions,
    ecartAngle: ecartAngle,
    heightKnownDistance: heightKnownDistance,
    heightTwoPositions: heightTwoPositions,
    altitudeSommet: altitudeSommet
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.ClinometreCalc = api;
})(typeof window !== "undefined" ? window : globalThis);
