/* Module central d'accès aux données : une seule connexion, lecture seule, via l'API REST de Supabase (PostgREST).
   Aucune dépendance. Seul l'en-tête « apikey » (clé publishable) est envoyé. RLS décide de ce qui est visible. */
(function () {
  const CFG = window.SUPABASE_CONFIG;
  const memo = new Map();

  class DbError extends Error {
    constructor(kind, message, status, code, detail) { super(message); this.kind = kind; this.status = status; this.code = code || ""; this.detail = detail || ""; }
  }
  /* Codes d'erreur PostgREST / PostgreSQL (corps JSON de la réponse), seuls fiables pour qualifier une erreur : le statut HTTP seul ne suffit pas.
     - 42P01 (undefined_table) : PostgreSQL ne trouve pas une relation : absence CERTAINE de CETTE relation, à condition que le message la nomme
       (isRelationAbsent(e, table)). Une relation absente différente (ou un 42P01 sans nom) est une erreur ordinaire, propagée.
     - PGRST205 : PostgREST ne trouve pas la table DANS SON CACHE DE SCHÉMA. Cela ne prouve PAS que la table n'existe pas : elle peut exister mais ne pas
       être (encore) dans le cache (migration appliquée sans rechargement : NOTIFY pgrst, 'reload schema'). Le client ne peut pas trancher : jamais traité
       comme une absence certaine (voir « schema-cache » dans classify).
     - Autres défauts de schéma : relation d'imbrication inconnue (PGRST200), colonne inconnue (PGRST204, 42703), fonction inconnue (PGRST202, 42883).
     « detail » rassemble message, détails et indication de PostgREST : il sert à vérifier QUELLE relation ou colonne est en cause. */
  const SCHEMA_CODES = ["PGRST200", "PGRST204", "PGRST205", "PGRST202", "42P01", "42703", "42883"];
  const isRelationAbsent = (e, table) => e instanceof DbError && e.code === "42P01" && (!table || new RegExp("(^|[^a-z_])" + table + "([^a-z_]|$)", "i").test(e.detail));
  const isSchemaCacheMiss = e => e instanceof DbError && e.code === "PGRST205";
  const isSchemaError = e => e instanceof DbError && SCHEMA_CODES.includes(e.code);
  /* Repli de DB.elections : uniquement quand la relation election_sources (ou son lien avec sources) est en cause. */
  const electionSourcesUnavailable = e => e instanceof DbError && ["PGRST200", "PGRST205", "42P01"].includes(e.code) && /election_sources/i.test(e.detail);
  /* Statuts de formalisation : colonnes ou clé de jointure formalization_* absentes (schéma antérieur à la migration 003). */
  const formalizationAbsent = e => e instanceof DbError && ["42703", "PGRST200"].includes(e.code) && /formalization/i.test(e.detail);

  /* Message compréhensible pour le visiteur. */
  const humanMessage = e => {
    if (!(e instanceof DbError)) return "Une erreur inattendue est survenue.";
    if (e.kind === "timeout") return "La base de données met trop de temps à répondre.";
    if (e.kind === "incomplete") return "La base de données a renvoyé une réponse incomplète.";
    if (e.kind === "network") return "Impossible de joindre la base de données. Vérifiez votre connexion.";
    if (e.status === 401 || e.status === 403) return "L’accès à ces données est refusé.";
    if (e.status === 404) return "Cette donnée est introuvable.";
    if (e.status >= 500) return "La base de données rencontre un problème temporaire.";
    return "La base de données a refusé la requête.";
  };

  async function call(path, opts = {}, attempt = 0) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), CFG.timeoutMs);
    try {
      const res = await fetch(`${CFG.url}/rest/v1/${path}`, {
        method: opts.head ? "HEAD" : "GET", signal: ctl.signal,
        headers: Object.assign({ apikey: CFG.key, Accept: "application/json" }, opts.headers || {})
      });
      if (!res.ok) {
        let body = null; try { body = await res.json(); } catch (_) { /* corps absent ou non JSON : code inconnu */ }
        const detail = body ? [body.message, body.details, body.hint].filter(x => typeof x === "string").join(" · ") : "";
        throw new DbError("http", `HTTP ${res.status}`, res.status, body && typeof body.code === "string" ? body.code : "", detail);
      }
      return res;
    } catch (e) {
      if (e instanceof DbError) throw e;
      if (e.name === "AbortError") throw new DbError("timeout", "timeout");
      if (attempt < 1) return call(path, opts, attempt + 1);
      throw new DbError("network", String(e.message || e));
    } finally { clearTimeout(timer); }
  }

  /* Construit « table?select=…&col=op.val&order=… ». Les valeurs sont encodées. */
  function url(table, o = {}) {
    const p = [`select=${encodeURIComponent(o.select || "*").replace(/%2C/g, ",").replace(/%28/g, "(").replace(/%29/g, ")").replace(/%2A/g, "*").replace(/%21/g, "!")}`];
    Object.entries(o.filter || {}).forEach(([k, v]) => p.push(`${k}=${encodeURIComponent(v).replace(/%2C/g, ",").replace(/%28/g, "(").replace(/%29/g, ")")}`));
    if (o.order) p.push(`order=${o.order}`);
    if (o.limit) p.push(`limit=${o.limit}`);
    if (o.offset) p.push(`offset=${o.offset}`);
    return `${table}?${p.join("&")}`;
  }

  /* ---- Filtrage complémentaire côté navigateur (la protection principale reste RLS) ----
     Tables ayant une colonne publication_status : seules les lignes dont le statut vaut exactement « published »
     sont conservées (statut absent, brouillon, archivé ou inconnu : écartés).
     Tables de liaison sans statut propre (measure_sources, measure_themes, measure_relations, analysis_sources,
     candidacy_sources, candidacy_sponsorship_territories) : pas de filtre de statut ; leurs lignes sont écartées
     quand l'objet publié qu'elles relient (source, thème) n'est pas visible. */
  const PUBLISHED = "published";
  const WITH_STATUS = new Set(["countries", "elections", "people", "parties", "candidacies", "programs", "program_versions",
    "themes", "measures", "sources", "analyses", "indicators", "indicator_observations", "policy_cases", "case_outcomes", "poll_snapshots", "election_sources", "election_round_results", "election_candidate_results"]);
  const REQUIRED_EMBED = { country_dossier_section_sources: "sources", election_sources: "sources", case_measure_relations: "policy_cases", policy_case_sources: "sources", case_outcome_sources: "sources", measure_sources: "sources", analysis_sources: "sources", candidacy_sources: "sources", measure_themes: "themes" };

  /* Nettoyage récursif des données imbriquées : un objet imbriqué portant un statut autre que « published »
     devient null ; une ligne de liaison dont l'objet requis est absent disparaît. */
  function clean(v, key) {
    if (Array.isArray(v)) {
      const need = REQUIRED_EMBED[key];
      return v.map(x => clean(x)).filter(x => x !== null && !(need && x && typeof x === "object" && x[need] == null));
    }
    if (v && typeof v === "object") {
      if (Object.prototype.hasOwnProperty.call(v, "publication_status") && v.publication_status !== PUBLISHED) return null;
      const o = {};
      for (const k of Object.keys(v)) o[k] = clean(v[k], k);
      return o;
    }
    return v;
  }
  const visible = (table, rows) => rows
    .filter(r => !WITH_STATUS.has(table) || (r && r.publication_status === PUBLISHED))
    .map(r => clean(r)).filter(r => r !== null);
  /* Une mesure n'est présentée que si toute sa chaîne parente est visible : version, programme, candidature, candidat. */
  /* Filtre par élection : la candidature de la mesure doit appartenir à l'élection active (sans élection : tout). */
  const inElection = electionId => m => !electionId || String(m.program_versions.programs.candidacies.election_id) === String(electionId);
  const chainOk = m => !!(m && m.program_versions && m.program_versions.programs && m.program_versions.programs.candidacies && m.program_versions.programs.candidacies.people);

  /* Pagination automatique. Le serveur plafonne silencieusement chaque réponse (1000 lignes par défaut, mais ce seuil se
     règle côté Supabase : il n'est donc jamais supposé). La fin des données est établie par le TOTAL EXACT (en-tête
     Content-Range, demandé avec « Prefer: count=exact »), jamais par la taille d'une page.
     - Requête avec « limit » explicite (une ligne, etc.) : inchangée.
     - Sinon : une première requête (page + total). Si elle contient déjà tout, c'est terminé.
     - Sinon les données sont relues avec un ordre déterministe (l'ordre demandé, puis « id » pour départager les ex æquo :
       ni doublon ni omission d'une page à l'autre), en avançant du nombre de lignes RÉELLEMENT reçues, quelle que soit la
       taille de page imposée par le serveur.
     - Total illisible : une requête de sonde (1 ligne à la suite) confirme la fin, puis les pages sont lues jusqu'à une
       page vide.
     - Garde-fous explicites (erreur « incomplete », jamais de résultat tronqué) : total non atteint ou dépassé, doublons,
       page vide avant le total, nombre de requêtes excessif (serveur qui ignorerait « offset », par exemple).
     Les erreurs réseau et HTTP sont propagées telles quelles par call(). */
  const FORMALIZATION = ["official_program", "party_position", "candidate_pledge", "recent_announcement", "press_reported"];
  const PAGE = 1000, HARD_CAP = 20000, NO_TOTAL_CAP = 5000, COUNT = { headers: { Prefer: "count=exact" } };
  const totalOf = res => { const m = /\/(\d+)$/.exec(res.headers.get("content-range") || ""); return m ? +m[1] : null; };
  const hasDupes = list => { const ids = list.map(r => r && r.id).filter(x => x !== undefined && x !== null); return new Set(ids).size !== ids.length; };
  const incomplete = why => new DbError("incomplete", why, 200);
  async function fetchAll(table, o) {
    if (o.limit) return (await call(url(table, o))).json();
    const res = await call(url(table, Object.assign({}, o, { limit: PAGE })), COUNT);
    const first = await res.json(), total = totalOf(res);
    if (total !== null && first.length >= total) { if (first.length > total) throw incomplete("Total incohérent"); return first; }
    if (total === null) {
      if (first.length === 0) return first;
      const probe = await (await call(url(table, Object.assign({}, o, { limit: 1, offset: first.length })))).json();
      if (probe.length === 0) return first;
    }
    const order = o.order ? (/(^|,)id\./.test(o.order) ? o.order : o.order + ",id.asc") : "id.asc";
    const all = []; let t = null;
    /* Garde-fou : avec le total exact, au plus total + 2 requêtes (chaque requête doit apporter au moins une ligne, sinon erreur) ;
       sans total, 5000 requêtes au plus (5 millions de lignes à 1000 par page : bien au-delà de ce site). Dans tous les cas, plafond
       absolu de 20000 requêtes. Un dépassement lève « incomplete » : jamais de résultat tronqué ni de boucle sans fin. */
    const cap = total !== null ? Math.min(total + 2, HARD_CAP) : NO_TOTAL_CAP;
    if (total !== null && total > HARD_CAP) throw incomplete("Volume de données excessif pour la pagination");
    for (let n = 0; n < cap; n++) {
      const r = await call(url(table, Object.assign({}, o, { order, limit: PAGE, offset: all.length })), n === 0 ? COUNT : {});
      const part = await r.json();
      if (n === 0) t = totalOf(r);
      all.push(...part);
      if (t !== null ? all.length >= t : part.length === 0) {
        if (t !== null && all.length !== t) throw incomplete("Total incohérent");
        if (hasDupes(all)) throw incomplete("Doublons entre pages");
        return all;
      }
      if (part.length === 0) throw incomplete("Page vide avant la fin des données");
    }
    throw incomplete("Trop de requêtes de pagination (plafond atteint)");
  }

  async function rows(table, o) {
    const key = url(table, o);
    if (!memo.has(key)) memo.set(key, fetchAll(table, o || {}).then(r => visible(table, r)).catch(e => { memo.delete(key); throw e; }));
    return memo.get(key);
  }
  /* Sans le garde-fou : réservé au diagnostic, pour constater ce que RLS laisse passer. */
  const raw = (table, o) => call(url(table, o)).then(r => r.json());
  async function one(table, o) { const r = await rows(table, Object.assign({}, o, { limit: 1 })); return r[0] || null; }
  /* Nombre de lignes visibles (HEAD + count=exact). */
  async function count(table, filter) {
    const res = await call(url(table, { select: "*", filter }), { head: true, headers: { Prefer: "count=exact", Range: "0-0", "Range-Unit": "items" } });
    const m = /\/(\d+)$/.exec(res.headers.get("content-range") || "");
    if (!m) throw new DbError("incomplete", "Réponse sans total");
    return +m[1];
  }

  /* ---- Fonctions par entité ---- */
  const PERSON = "people(id,first_name,last_name,photo_url,biography,official_website,photo_source_url,photo_credit,publication_status)";
  const PARTY = "parties(id,name,acronym,website_url,political_color,political_position_label,publication_status)";
  /* Nature d'un échec, pour distinguer un droit manquant (401/403) d'une relation absente (404) ou d'une requête invalide (400). */
  const classify = e => !(e instanceof DbError) ? "error" : e.kind === "timeout" ? "timeout" : e.kind === "network" ? "network" : e.kind === "incomplete" ? "incomplete"
    : e.code === "PGRST205" ? "schema-cache" : e.status === 401 || e.status === 403 || e.code === "42501" ? "denied" : e.status === 404 ? "missing" : e.status === 400 ? "invalid" : e.status >= 500 ? "server" : "error";
  /* Chargement COMPLÉMENTAIRE (résultats, sondages) : en cas d'échec, retourne un objet vide portant « error » (nature : denied, network,
     timeout, invalid, missing, server, incomplete, error). L'appelant affiche alors un message discret ; l'erreur n'est JAMAIS présentée comme
     une absence de données (une liste vide sans « error » signifie une absence réelle). Tracé en console. */
  function settle(promise, empty, label) {
    return Promise.resolve(promise).catch(err => { const kind = classify(err); console.warn("[Au résultat] " + label + " : chargement impossible (" + kind + (err && err.code ? ", " + err.code : "") + ")", err && err.message); return Object.assign({}, empty, { error: kind }); });
  }
  /* Date exploitable : analysable, postérieure à 2000, pas dans le futur (marge d'un jour). Sinon null. */
  const validDate = v => { if (!v) return null; const t = Date.parse(v); return Number.isFinite(t) && t >= Date.UTC(2000, 0, 1) && t <= Date.now() + 864e5 ? t : null; };
  const CHAIN = `program_versions(version_label,publication_status,programs(publication_status,candidacies(id,election_id,publication_status,${PERSON},${PARTY})))`;
  /* Jour calendaire à Paris (aaaa-mm-jj) : le même pour le regroupement, l'attribut datetime et l'affichage. */
  const dayKey = t => new Date(t).toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  /* Dates regroupées — réservé aux mesures « récemment ajoutées » (created_at) : un import ou une création en lot ne dit rien d'un ajout
     éditorial. Au-delà de BATCH_MAX éléments portant le même jour calendaire, ces éléments ne sont pas présentés comme des nouveautés.
     NE S'APPLIQUE PAS aux analyses : plusieurs analyses de fond le même jour sont un travail réel (ex. 17 analyses publiées en une
     journée), et les écarter faisait remonter des analyses plus anciennes. */
  const BATCH_MAX = 5;
  const dropBatchDays = list => {
    const n = new Map(); list.forEach(x => { const k = dayKey(x.when); n.set(k, (n.get(k) || 0) + 1); });
    const kept = list.filter(x => n.get(dayKey(x.when)) <= BATCH_MAX);
    kept.excluded = list.length - kept.length; return kept;
  };
  /* Une ligne par mesure (sa dernière analyse datée), mesure publiée et rattachée à l'élection. */
  const latestPerMeasure = (list, electionId) => {
    const best = new Map();
    list.forEach(a => {
      const m = a && a.measures, t = validDate(a && a.last_analyzed_at);
      if (t === null || !chainOk(m) || !inElection(electionId)(m)) return;
      const cur = best.get(m.id);
      if (!cur || t > cur.when) best.set(m.id, { id: m.id, title: m.title, analysisTitle: a.analysis_title || "", when: t, cand: m.program_versions.programs.candidacies });
    });
    /* Une ligne par mesure, tri chronologique décroissant sur last_analyzed_at (égalité : identifiant décroissant, ordre stable). */
    return [...best.values()].sort((a, b) => b.when - a.when || String(b.id).localeCompare(String(a.id), undefined, { numeric: true }));
  };
  const D = {
    dayKey, DbError, humanMessage, classify, isRelationAbsent, isSchemaCacheMiss, isSchemaError, settle, rows, raw, one, count,

    /* Dossiers « Comprendre le pays » : lecture indépendante du chargement des élections et des candidats.
       1) liste des dossiers publiés (sans contenu lourd), 2) contenu du dossier du pays. Les références (sources) sont
       demandées avec les sections ; si elles sont refusées ou indisponibles, les sections sont relues sans références et
       l'état est signalé (sourcesState), jamais masqué. */
    countryDossiers: () => rows("country_dossiers", { select: "*" }).then(r => r.filter(d => d && d.editorial_status === PUBLISHED)),
    countryDossier: async dossierId => {
      const f = { id: "eq." + dossierId };
      const SEC = "country_dossier_sections(*";
      const get = async inner => { const r = await rows("country_dossiers", { select: `*,${SEC}${inner})`, filter: f }); return r.filter(d => d && d.editorial_status === PUBLISHED)[0] || null; };
      try { return { dossier: await get(",country_dossier_section_sources(*,sources(*))"), sourcesState: "ok" }; }
      catch (e) {
        if (!(e instanceof DbError) || ["timeout", "network", "incomplete"].includes(classify(e))) throw e;
        console.warn("[Au résultat] Références du dossier indisponibles (" + classify(e) + ", HTTP " + e.status + ") : sections lues sans références.");
        return { dossier: await get(""), sourcesState: classify(e) };
      }
    },


    /* Résultats officiels d'une élection, tour par tour (migration proposée 005, NON exécutée par défaut). Retourne { rounds } :
       une liste vide signifie « aucun résultat publié ». Trois situations distinctes pour une table inaccessible :
       - fonctionnalité désactivée explicitement (SUPABASE_CONFIG.electionResults === false, avant la migration) : { rounds: [], disabled: true }, sans requête ni message ;
       - table CERTAINEMENT absente (42P01) : { rounds: [], absent: true }, sans message ;
       - PGRST205 sur cette table (cache de schéma) : rubrique inactive, SANS message public (aucun résultat n'existe) ;
         { rounds: [], absent: true, unconfirmed: true }, trace console, avertissement conservé dans le diagnostic.
       Toute autre erreur (réseau, délai, accès refusé, relation ou colonne inexistante, 400/404 sans code reconnu) est propagée. */
    results: async electionId => {
      if (CFG.electionResults === false) return { rounds: [], disabled: true };
      let r;
      try {
        r = await rows("election_round_results", { select: `*,sources(id,title,url,publisher,publication_date,publication_status),election_candidate_results(*,candidacies(id,candidacy_status,publication_status,${PERSON},${PARTY}),${PARTY},${PERSON})`, filter: { election_id: "eq." + electionId }, order: "round_number.asc" });
      } catch (err) {
        if (isRelationAbsent(err, "election_round_results")) { console.info("[Au résultat] Résultats électoraux : table absente (42P01, migration 005 non appliquée), rubrique inactive."); return { rounds: [], absent: true }; }
        /* PGRST205 : rubrique pas encore disponible côté base. Aucun résultat n'existe donc : rien n'est affiché au public
           (trace console ; le diagnostic le signale toujours en avertissement). Les vraies erreurs restent propagées. */
        if (isSchemaCacheMiss(err) && /election_round_results/.test(String(err.detail || ""))) { console.warn("[Au résultat] Résultats électoraux : table absente du cache de schéma (PGRST205), rubrique inactive."); return { rounds: [], absent: true, unconfirmed: true }; }
        throw err;
      }
      const ok = x => (x.entity_kind !== "candidacy" || x.candidacies) && (x.entity_kind !== "party" || x.parties) && (x.entity_kind !== "person" || x.people);
      return { rounds: r.map(x => Object.assign({}, x, { candidates: (x.election_candidate_results || []).filter(ok) })) };
    },

    /* Sondages individuels d'une élection. Retourne { rows } : une liste vide signifie une ABSENCE RÉELLE de sondages publiés.
       Toute erreur (permission, table ou relation absente, schéma, réseau…) est propagée à l'appelant, qui la distingue avec
       DB.classify : une erreur n'est jamais présentée comme « aucun sondage ». Une ligne dont l'entité désignée (candidature,
       parti, personne) n'est pas publiée est écartée. */
    polls: async electionId => {
      const r = await rows("poll_snapshots", { select: `*,sources(id,title,url,publisher,publication_date,publication_status),candidacies(id,candidacy_status,publication_status,${PERSON}),${PARTY},${PERSON}`, filter: { election_id: "eq." + electionId, record_kind: "eq.poll" }, order: "poll_date.desc.nullslast,snapshot_date.desc,value_percent.desc" });
      const ok = x => (x.entity_kind !== "candidacy" || x.candidacies) && (x.entity_kind !== "party" || x.parties) && (x.entity_kind !== "person" || x.people);
      return { rows: r.filter(ok) };
    },

    /* Statuts de formalisation des mesures (colonnes optionnelles de measures, migration 003 non exécutée par défaut).
       Requête SÉPARÉE des listes de mesures : son échec ne bloque jamais une page. Retourne une Map id de mesure -> { status,
       date, note, source }. Un statut n'est retenu que s'il est complet et justifié : valeur autorisée, date de référence, source
       publiée ET associée à la mesure (measure_sources). Sinon il est ignoré (aucun badge) et le nombre d'écarts est signalé en
       console. Colonnes ou clé de jointure formalization_* PROUVÉES absentes (42703 ou PGRST200 nommant formalization_*, avant la migration) : fonctionnalité inactive
       (Map.absent, sans message). Toute autre erreur : Map vide portant .error (nature de l'erreur), avertissement en console, non mise en cache. Jamais déduit de reliability_level. */
    formalizations: () => D._fm || (D._fm = (async () => {
      const out = new Map(); let transient = false;
      try {
        const r = await rows("measures", { select: "id,publication_status,formalization_status,formalization_status_date,formalization_measure_source_id,formalization_note,justification:measure_sources!measures_formalization_measure_source_fk(id,measure_id,page_reference,sources(id,title,url,publisher,publication_date,publication_status))", filter: { formalization_status: "not.is.null" }, order: "id.asc" });
        let ignored = 0;
        r.forEach(m => {
          /* La base garantit que la ligne de measure_sources appartient à la mesure (clé étrangère composite) ; on le revérifie par prudence.
             La source de cette ligne doit être publiée : une source dépubliée (null après nettoyage) supprime le statut. */
          const j = m.justification, src = j && j.sources;
          if (FORMALIZATION.includes(m.formalization_status) && m.formalization_status_date && j && String(j.measure_id) === String(m.id) && src)
            out.set(String(m.id), { status: m.formalization_status, date: m.formalization_status_date, note: m.formalization_note || "", source: src, page: j.page_reference || "" });
          else ignored++;
        });
        if (ignored) console.warn(`[statuts] ${ignored} statut(s) ignoré(s) : valeur inconnue, date manquante, source (référence documentaire) absente, non publiée ou non rattachée à la mesure.`);
      } catch (e) {
        /* Seule l'absence PROUVÉE des colonnes ou de la clé de jointure formalization_* (schéma antérieur à la migration 003) désactive la
           fonctionnalité, sans message (out.absent). Toute autre erreur (réseau, délai, accès refusé, requête invalide, serveur, schéma sans
           rapport) est signalée : out.error porte sa nature et les pages affichent un message discret ; elle n'est jamais mise en cache. */
        if (formalizationAbsent(e)) { out.absent = true; console.info("[statuts] colonnes de statut absentes (" + e.code + ") : fonctionnalité inactive."); }
        else { transient = true; out.error = classify(e); console.warn("[statuts] lecture impossible :", out.error, e && e.code, e && e.message); }
      }
      if (transient) D._fm = null;
      return out;
    })()),

    /* Thèmes : familles (parent_id nul) et sous-thèmes. */
    themes: () => rows("themes", { order: "display_order.asc,name.asc" }),

    /* Élections publiées, avec leur pays. Aucune élection n'est codée en dur : tout vient de la base. */
    elections: () => {
      const q = sel => rows("elections", { select: sel, order: "scheduled_date.asc.nullslast,year.asc" });
      const base = "*,countries(id,name,iso2,publication_status)";
      /* Sources de l'élection (election_sources → sources). Si la relation est indisponible, l'élection reste lisible sans ses sources. */
      return q(base + ",election_sources(*,sources(*))").catch(e => { if (!electionSourcesUnavailable(e)) throw e; console.warn("[Au résultat] Relation election_sources indisponible (" + e.code + ") : élections lues sans leurs documents de référence."); return q(base); });
    },

    /* Programmes publiés d'une élection, avec leurs versions et mesures. */
    programs: electionId => rows("programs", {
      select: `*,candidacies!inner(id,election_id,candidacy_status,publication_status,${PERSON},${PARTY}),program_versions(id,version_number,version_label,publication_date,publication_status,measures(id,title,reliability_level,display_order,publication_status))`,
      filter: { "candidacies.election_id": "eq." + electionId }
    }).then(r => r.filter(p => p.candidacies && p.candidacies.people && String(p.candidacies.election_id) === String(electionId))),

    /* Une candidature dont le candidat n'est pas visible n'est pas présentée. */
    candidacies: electionId => rows("candidacies", {
      select: `*,${PERSON},${PARTY}`, filter: { election_id: "eq." + electionId }, order: "display_order.asc.nullslast,announcement_date.asc.nullslast"
    }).then(r => r.filter(c => c.people)),

    /* Les thèmes des mesures servent au regroupement de la fiche ; si cette jointure échoue, la fiche reste lisible sans regroupement. */
    candidacy: id => {
      const sel = themes => `*,${PERSON},${PARTY},elections(id,name,year,scheduled_date,second_round_date,publication_status),candidacy_sources(*,sources(*)),candidacy_sponsorship_territories(*,sources(title,url,publication_status)),programs(*,program_versions(*,measures(id,title,reliability_level,display_order,publication_status${themes ? ",measure_themes(themes(id,name,slug,parent_id,display_order,publication_status))" : ""})))`;
      const q = themes => rows("candidacies", { limit: 1, select: sel(themes), filter: { id: "eq." + id } });
      return q(true).catch(e => {
        /* Repli sans les thèmes UNIQUEMENT si la jointure elle-même est refusée (colonne ou relation absente, accès refusé) ; une panne réseau ou un délai se propage. */
        if (!["invalid", "missing", "denied", "server"].includes(classify(e))) throw e;
        console.warn("[Au résultat] Jointure des thèmes indisponible (" + classify(e) + ", HTTP " + e.status + ") : fiche lue sans regroupement thématique.");
        return q(false);
      }).then(r => (r[0] && r[0].people) ? r[0] : null);
    },

    measure: id => rows("measures", { limit: 1,
      select: `*,program_versions(*,programs(*,candidacies(id,election_id,candidacy_status,${PERSON},${PARTY}))),measure_themes(themes(id,name,slug,parent_id,display_order,publication_status)),measure_sources!measure_sources_measure_id_fkey(*,sources(*)),analyses(*,analysis_sources(*,sources(*))),case_measure_relations(*,policy_cases(*,countries(*),case_outcomes(*,case_outcome_sources(*,sources(*))),policy_case_sources(*,sources(*))))`,
      filter: { id: "eq." + id }
    }).then(r => chainOk(r[0]) ? r[0] : null),

    /* Mesures (avec candidat) pour un ensemble de thèmes. */
    measuresByThemes: (themeIds, electionId) => rows("measures", {
      select: `id,title,reliability_level,publication_status,program_versions(version_label,publication_status,programs(publication_status,candidacies(id,election_id,publication_status,${PERSON}))),measure_themes!inner(theme_id)`,
      filter: { "measure_themes.theme_id": `in.(${themeIds.join(",")})` }, order: "display_order.asc"
    }).then(r => r.filter(chainOk).filter(inElection(electionId))),

    /* Mesures détaillées pour le comparateur. */
    measuresForCompare: (themeIds, electionId) => rows("measures", {
      select: `*,program_versions(version_label,publication_status,programs(publication_status,candidacies(id,election_id,publication_status,${PERSON},${PARTY}))),measure_themes!inner(theme_id)`,
      filter: { "measure_themes.theme_id": `in.(${themeIds.join(",")})` }, order: "display_order.asc"
    }).then(r => r.filter(chainOk).filter(inElection(electionId))),
    /* ---- Activité récente d'une élection (page d'accueil de l'élection) ----
       Seules des lignes publiées, dont toute la chaîne parente (mesure → version → programme → candidature → candidat) est publiée.
       Aucune date n'est déduite : une ligne sans date valide est écartée, jamais datée « d'office ». */
    recentAnalyses: electionId => rows("analyses", {
      select: `id,measure_id,analysis_title,last_analyzed_at,publication_status,measures(id,title,publication_status,${CHAIN})`,
      filter: { last_analyzed_at: "not.is.null" }, order: "last_analyzed_at.desc"
    }).then(r => latestPerMeasure(r, electionId)),
    recentMeasures: electionId => rows("measures", {
      select: `id,title,created_at,publication_status,${CHAIN}`,
      filter: { created_at: "not.is.null" }, order: "created_at.desc"
    }).then(r => r.filter(chainOk).filter(inElection(electionId)).map(m => ({ id: m.id, title: m.title, when: validDate(m.created_at), cand: m.program_versions.programs.candidacies }))
      .filter(x => x.when !== null).sort((a, b) => b.when - a.when)).then(dropBatchDays),
    relations: ids => rows("measure_relations", { filter: { or: `(measure_a_id.in.(${ids.join(",")}),measure_b_id.in.(${ids.join(",")}))` } }),

    indicators: () => rows("indicators", { order: "domain.asc,name.asc" }),
    observations: () => rows("indicator_observations", { select: "*,countries(name,iso2,publication_status),sources(title,url,publication_status)", order: "period_end.desc.nullslast" }),

    /* Recherche : jeu léger chargé à la demande. */
    searchIndex: async electionId => {
      const [themes, measures, cands] = await Promise.all([
        D.themes(),
        rows("measures", { select: "id,title,publication_status,program_versions(publication_status,programs(publication_status,candidacies(id,election_id,publication_status,people(id,publication_status))))" }).then(r => r.filter(chainOk).filter(inElection(electionId))),
        rows("candidacies", { select: `id,election_id,publication_status,${PERSON}` }).then(r => r.filter(c => c.people && (!electionId || String(c.election_id) === String(electionId))))
      ]);
      return { themes, measures, cands };
    }
  };
  window.DB = D;
})();
