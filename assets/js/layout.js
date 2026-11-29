/* Bandeau et pied de page partagés par toutes les pages.
   Chaque page déclare <body data-page="..."> et contient <div id="site-header"> et <div id="site-footer">. */
(function () {
  const S = window.SITE, page = document.body.dataset.page || "";
  /* Logo en SVG intégré : ses couleurs viennent des tokens (clair/sombre). assets/img/logo.svg reste l'icône de l'onglet. */
  const logo = `<svg class="logo" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><rect class="lb" width="64" height="64" rx="10"/><rect class="lr" x="14" y="36" width="9" height="14"/><rect class="lr" x="27.5" y="26" width="9" height="24"/><rect class="lr" x="41" y="14" width="9" height="36"/></svg>`;
  /* Apparence : trois choix, mémorisés (voir theme-init.js). Le <select> natif recouvre l'icône : clavier, lecteur d'écran et tactile gérés par le navigateur. */
  const MODES = [["auto", "Automatique"], ["light", "Clair"], ["dark", "Sombre"]];
  const ic = (cls, d) => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const themePick = () => {
    const cur = window.Theme ? window.Theme.pref() : "light";
    return `<div class="theme-pick" data-pref="${cur}">
      ${ic("i-light", '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>')}${ic("i-dark", '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>')}${ic("i-auto", '<circle cx="12" cy="12" r="9"/><path d="M12 3v18" /><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none"/>')}
      <span class="tp-lab" aria-hidden="true">${esc((MODES.find(m => m[0] === cur) || MODES[0])[1])}</span>
      <select id="theme-select" aria-label="Apparence du site">${MODES.map(m => `<option value="${m[0]}"${m[0] === cur ? " selected" : ""}>${m[1]}</option>`).join("")}</select></div>`;
  };

  /* Icônes des rubriques (barre repliée) : une par identifiant de page ; une pastille neutre à défaut. */
  const ICONS = {
    home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    analyses: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
    methodologie: '<path d="M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2z"/><path d="M5 18a2 2 0 0 1 2-2h12M9 8h6"/>',
    election: '<rect x="4" y="10" width="16" height="10" rx="1"/><path d="M8 10V4h8v6M9 15h6"/>',
    candidats: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    programmes: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h7"/>',
    thematiques: '<rect x="3.5" y="3.5" width="7" height="7"/><rect x="13.5" y="3.5" width="7" height="7"/><rect x="3.5" y="13.5" width="7" height="7"/><rect x="13.5" y="13.5" width="7" height="7"/>',
    comparateur: '<path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>',
    indicateurs: '<path d="M5 20V10M12 20V4M19 20v-7"/>',
    pays: '<path d="M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>'
  };
  const icon = id => ic("si-i", ICONS[id] || '<circle cx="12" cy="12" r="3"/>');
  window.SiteUI = { icon };   /* réutilisé par election.js pour les rubriques de l'élection */
  const item = (n, href) => `<li><a href="${esc(href || n.href)}" title="${esc(n.label)}" aria-label="${esc(n.label)}"${n.id === page ? ' aria-current="page"' : ""}>${icon(n.id)}<span class="si-l">${esc(n.label)}</span></a></li>`;
  const nav = S.nav.map(n => item(n)).join("");

  /* Bandeau mobile (menu + nom) ; menu latéral : panneau glissant sur mobile, colonne fixe repliable sur ordinateur. Un seul menu, un seul DOM. */
  const h = document.getElementById("site-header");
  if (h) h.innerHTML =
    `<header class="site-header"><div class="wrap">
      <button type="button" class="menu-btn" aria-expanded="false" aria-controls="site-menu" aria-label="Ouvrir le menu"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
      <a class="brand" href="index.html" aria-label="${esc(S.name)}, accueil">${logo}<span class="brand-name">${esc(S.name)}</span></a>
    </div></header>
    <div class="side-backdrop" id="side-backdrop" hidden></div>
    <aside class="side" id="site-menu" aria-label="Menu du site">
      <div class="side-top">
        <a class="brand" href="index.html" aria-label="${esc(S.name)}, accueil" title="${esc(S.name)}">${logo}<span class="brand-name">${esc(S.name)}</span></a>
        <button type="button" class="side-close" aria-label="Fermer le menu">${ic("", '<path d="M6 6l12 12M18 6L6 18"/>')}</button>
      </div>
      <div class="side-body">
        <nav class="side-nav" aria-label="Navigation principale"><ul>${nav}</ul></nav>
        <div class="side-sec">
          <p class="side-h">Élection</p>
          <div class="elec-pick"><select id="elec-select" aria-label="Choisir l’élection"><option>Chargement…</option></select></div>
          <nav class="side-nav" id="side-elec" aria-label="Rubriques de l’élection"></nav>
        </div>
      </div>
      <div class="side-foot">
        ${themePick()}
        <button type="button" class="side-fold" aria-expanded="true" aria-label="Replier le menu" title="Replier le menu">${ic("", '<path d="M11 6l-6 6 6 6M19 6l-6 6 6 6"/>')}</button>
      </div>
    </aside><div id="elec-bar"></div>`;

  const F = S.footer;
  const f = document.getElementById("site-footer");
  if (f) f.innerHTML =
    `<footer class="site-footer"><div class="wrap">
      <div class="f-grid">
        <div><div class="f-brand">${logo}<b class="brand-inline">${esc(S.name)}</b></div>
          <p>${esc(F.about)}</p></div>
        <div><h2>Explorer</h2><ul>${S.nav.concat(S.electionNav).map(n => `<li><a href="${n.href}">${esc(n.label)}</a></li>`).join("")}</ul></div>
        <div><h2>Méthodologie</h2><p>${esc(F.method)}</p>
          <p><a href="methodologie.html">Lire la méthodologie complète</a></p></div>
        <div><h2>Sources</h2><p>${esc(F.sources)}</p>
          <p><a href="analyses-internationales.html#overview">Voir les analyses internationales et leurs sources</a></p></div>
      </div>
      <div class="f-bottom"><span><b class="brand-inline">${esc(S.name)}</b> · ${esc(S.tagline)}</span></div>
    </div></footer>`;

  const tp = document.querySelector(".theme-pick"), ts = document.getElementById("theme-select");
  if (tp && ts && window.Theme) {
    ts.addEventListener("change", () => window.Theme.set(ts.value));
    /* Reflète le choix courant (y compris un changement fait dans un autre onglet). */
    const sync = () => { const p = window.Theme.pref(); tp.dataset.pref = p; ts.value = p; tp.querySelector(".tp-lab").textContent = (MODES.find(m => m[0] === p) || MODES[0])[1]; };
    document.addEventListener("themechange", sync); sync();
  }

  /* Menu latéral. Mobile : panneau à gauche (bouton, fond cliquable, bouton de fermeture, Échap, navigation) avec focus piégé puis rendu au bouton.
     Ordinateur : colonne fixe, repliable (état mémorisé) ; replié, les icônes restent avec leur infobulle (attribut title). */
  const mb = document.querySelector(".menu-btn"), sm = document.getElementById("site-menu"), bd = document.getElementById("side-backdrop");
  const desk = window.matchMedia("(min-width: 901px)");
  if (mb && sm) {
    const body = document.body, fold = sm.querySelector(".side-fold");
    body.classList.add("has-side");
    const FKEY = "ar.side", getF = () => { try { return localStorage.getItem(FKEY) === "1"; } catch (e) { return false; } };
    const setF = v => { body.classList.toggle("side-collapsed", v); fold.setAttribute("aria-expanded", String(!v)); const t = v ? "Déplier le menu" : "Replier le menu"; fold.setAttribute("aria-label", t); fold.title = t; try { localStorage.setItem(FKEY, v ? "1" : "0"); } catch (e) { /* stockage indisponible */ } };
    if (getF()) { body.classList.add("side-collapsed"); fold.setAttribute("aria-expanded", "false"); fold.setAttribute("aria-label", "Déplier le menu"); fold.title = "Déplier le menu"; }
    fold.addEventListener("click", () => setF(!body.classList.contains("side-collapsed")));
    const focusables = () => [...sm.querySelectorAll('a[href],button,select,input')].filter(x => !x.disabled && x.offsetParent !== null);
    const set = o => {
      sm.classList.toggle("open", o); if (bd) bd.hidden = !o; body.classList.toggle("side-lock", o);
      mb.setAttribute("aria-expanded", String(o)); mb.setAttribute("aria-label", o ? "Fermer le menu" : "Ouvrir le menu");
      if (o) { const c = sm.querySelector(".side-close"); if (c) c.focus(); }
    };
    const close = back => { if (!sm.classList.contains("open")) return; set(false); if (back) mb.focus(); };
    mb.addEventListener("click", () => set(!sm.classList.contains("open")));
    sm.querySelector(".side-close").addEventListener("click", () => close(true));
    if (bd) bd.addEventListener("click", () => close(true));
    sm.addEventListener("click", ev => { if (ev.target.closest && ev.target.closest("a[href]") && !desk.matches) close(false); });
    document.addEventListener("keydown", ev => {
      if (!sm.classList.contains("open")) return;
      if (ev.key === "Escape") { close(true); return; }
      if (ev.key === "Tab") { const f = focusables(); if (!f.length) return; const first = f[0], last = f[f.length - 1];
        if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); } else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); } }
    });
    const onMq = () => { if (desk.matches) close(false); };
    desk.addEventListener ? desk.addEventListener("change", onMq) : desk.addListener(onMq);
  }

  /* Hauteur du bandeau : sert à positionner la barre de pays collée sous lui. */
  const setH = () => {
    const el = document.querySelector(".site-header");
    if (el) document.documentElement.style.setProperty("--header-h", el.offsetHeight + "px");
  };
  setH();
  window.addEventListener("resize", setH);
  window.addEventListener("load", setH);
})();
