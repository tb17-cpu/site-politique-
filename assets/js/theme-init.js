/* Le site n'a qu'un seul mode : le clair. Ce script minuscule, chargé dans <head> avant les feuilles de style, pose la couleur de la barre
   du navigateur sur mobile (celle de l'en-tête) et efface l'ancien réglage « ar.theme » que d'anciennes visites ont pu mémoriser. */
(function () {
  try { localStorage.removeItem("ar.theme"); } catch (e) { /* stockage indisponible : sans importance */ }
  var m = document.querySelector('meta[name="theme-color"]');
  if (!m && document.head) { m = document.createElement("meta"); m.name = "theme-color"; document.head.appendChild(m); }
  if (m) m.content = "#ffffff";
})();
