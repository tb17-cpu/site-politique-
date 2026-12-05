/* Bloc « Récemment analysées » : une ligne par mesure, tri chronologique sur analyses.last_analyzed_at, sans exclusion par « journée chargée ».
   Playwright, Supabase simulé, données entièrement fictives. Serveur statique 8765 sous /site-politique-/. */
const D = require('./fixtures/donnees-factices.js');
const { chromium } = require('playwright');
const B = 'http://localhost:8765/site-politique-/';
let res = 0, bad = 0;
const rep = (ok, n, i) => { res++; if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', n, ok ? '' : JSON.stringify(i === undefined ? '' : i).slice(0, 600)); };
const clone = o => JSON.parse(JSON.stringify(o));
const BASE = D.measures[0];
const cand = (cid, elec, last, over = {}) => Object.assign({ id: cid, election_id: elec, publication_status: 'published', people: Object.assign(clone(BASE.program_versions.programs.candidacies.people), { id: 900 + cid, first_name: 'Prénom' + cid, last_name: last }), parties: clone(BASE.program_versions.programs.candidacies.parties) }, over);
const mk = (id, c, over = {}) => {
  const pv = clone(BASE.program_versions); pv.programs.candidacies = c;
  return Object.assign({ id, title: 'Mesure fictive ' + id, publication_status: 'published', program_versions: pv }, over);
};
const an = (id, m, date, over = {}) => Object.assign({ id, measure_id: m.id, analysis_title: 'Analyse ' + id, last_analyzed_at: date, publication_status: 'published', measures: m }, over);
const L = cand(1, 1, 'Lisnardfictif'), M = cand(2, 1, 'Melenfictif'), X = cand(3, 2, 'Autrefictif');
let ANALYSES = [], EXPECT = [];
const build = () => {
  const ms = {}; const get = (id, c, o) => ms[id] || (ms[id] = mk(id, c, o));
  const out = [];
  /* 17 analyses publiées le 4 déc. 2026 sur 14 mesures de L (3 mesures analysées deux fois ce jour-là) */
  for (let i = 0; i < 14; i++) out.push(an(1000 + i, get(201 + i, L), `2026-12-04T${String(8 + i).padStart(2, '0')}:00:00Z`));
  [0, 1, 2].forEach((k, j) => out.push(an(1100 + j, get(201 + k, L), `2026-12-04T0${j + 1}:00:00Z`)));   /* plus anciennes, même jour : ne doivent pas remplacer */
  out.push(an(1200, get(204, L), '2026-11-01T10:00:00Z'));                                         /* analyse ancienne de la mesure 204 */
  /* autre candidat, entre-deux chronologique, et plus ancien */
  out.push(an(1300, get(301, M), '2026-12-04T20:00:00Z'), an(1301, get(302, M), '2026-11-29T10:00:00Z'));
  /* à exclure */
  out.push(an(1400, get(401, L), null), an(1401, get(402, L), '1970-01-01T00:00:00Z'), an(1402, get(403, L), '2099-01-01T00:00:00Z'),
    an(1403, get(404, L), '2026-12-05T10:00:00Z', { publication_status: 'draft' }),
    an(1404, mk(405, L, { publication_status: 'draft' }), '2026-12-05T11:00:00Z'),
    an(1405, (() => { const m = mk(406, L); m.program_versions.publication_status = 'draft'; return m; })(), '2026-12-05T12:00:00Z'),
    an(1406, (() => { const m = mk(407, cand(1, 1, 'Lisnardfictif', { publication_status: 'draft' })); return m; })(), '2026-12-05T13:00:00Z'),
    an(1407, get(501, X), '2026-12-05T14:00:00Z'));                                                /* autre élection, la plus récente de toutes */
  ANALYSES = out;
  /* attendu, calculé indépendamment : mesures publiées de l'élection 1, dernière date valide par mesure, tri décroissant */
  const best = {}; out.forEach(a => { const m = a.measures, t = Date.parse(a.last_analyzed_at);
    if (a.publication_status !== 'published' || m.publication_status !== 'published' || m.program_versions.publication_status !== 'published' || m.program_versions.programs.candidacies.publication_status !== 'published' || m.program_versions.programs.candidacies.election_id !== 1) return;
    if (!a.last_analyzed_at || !(t >= Date.UTC(2000, 0, 1)) || t > Date.now() + 864e5) return; if (!best[m.id] || t > best[m.id]) best[m.id] = t; });
  EXPECT = Object.entries(best).sort((a, b) => b[1] - a[1] || b[0] - a[0]).map(([id]) => Number(id));
};
let reqs = { analyses: 0 };
const open = async (br, url, { w = 1280, h = 900, mob = false } = {}) => {
  const ctx = await br.newContext({ viewport: { width: w, height: h }, hasTouch: mob, isMobile: mob });
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.route('**/rest/v1/**', r => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': 'content-range' } });
    const u = new URL(r.request().url()), t = u.pathname.split('/').pop(), sel = u.searchParams.get('select') || '';
    let data;
    if (t === 'analyses') { reqs.analyses++; data = ANALYSES; }
    else if (t === 'measures' && sel.startsWith('id,title,created_at')) data = [];
    else data = D.route(t, u);
    r.fulfill({ status: 200, contentType: 'application/json', headers: { 'content-range': `0-${Math.max(data.length - 1, 0)}/${data.length}`, 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range' }, body: JSON.stringify(data) });
  });
  await pg.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await pg.goto(B + url, { waitUntil: 'networkidle' }); await pg.waitForTimeout(400);
  return { ctx, pg, errs };
};
const ids = pg => pg.evaluate(() => [...document.querySelectorAll('#ac-an .ac-t')].map(a => Number(decodeURIComponent(a.getAttribute('href').split('#')[1]))));
(async () => {
  const br = await chromium.launch(); build();
  rep(EXPECT.length === 16 && EXPECT[0] === 214 && EXPECT.includes(301) && EXPECT.includes(302), 'jeu de test cohérent (16 mesures éligibles, 17 analyses du même jour)', EXPECT);
  { const { ctx, pg, errs } = await open(br, 'election.html?e=1');
    const vis = await pg.evaluate(() => [...document.querySelectorAll('#ac-an .ac-list li')].map(li => !li.hidden));
    const all = await ids(pg);
    rep(JSON.stringify(all) === JSON.stringify(EXPECT), 'liste complète = mesures éligibles, une ligne par mesure, ordre chronologique décroissant', { all, EXPECT });
    rep(vis.filter(Boolean).length === 5 && vis.slice(0, 5).every(Boolean), 'les 5 premières lignes sont visibles (5 mesures, pas 5 journées ni 5 lignes brutes)', vis);
    rep(JSON.stringify(all.slice(0, 5)) === JSON.stringify([214, 301, 213, 212, 211]), '17 analyses le même jour : les plus récentes apparaissent', all.slice(0, 5));
    rep(new Set(all).size === all.length && all.filter(x => x === 201).length === 1, 'plusieurs analyses d’une même mesure : une seule entrée');
    const row201 = await pg.evaluate(() => { const a = [...document.querySelectorAll('#ac-an .ac-t')].find(x => x.getAttribute('href').endsWith('#201')); return a.parentElement.querySelector('time').getAttribute('datetime'); });
    const row204 = await pg.evaluate(() => { const a = [...document.querySelectorAll('#ac-an .ac-t')].find(x => x.getAttribute('href').endsWith('#204')); return a.parentElement.querySelector('time').getAttribute('datetime'); });
    rep(row201 === '2026-12-04' && row204 === '2026-12-04', 'chaque mesure porte la date de sa plus récente analyse (204 : 4 déc., pas 1er nov.)', [row201, row204]);
    const pos = id => all.indexOf(id);
    rep(all[0] === 214 && pos(301) === 1 && pos(213) === 2 && pos(302) === all.length - 1, 'plusieurs candidats : classement chronologique, sans priorité à un candidat (301 s’intercale entre 214 et 213, 302 en dernier)', { p301: pos(301), p302: pos(302) });
    rep(![401, 402, 403, 404, 405, 406, 407, 501].some(x => all.includes(x)), 'sans date valide (null, 1970, futur), non publiées (analyse, mesure, version, candidature), autre élection : exclues', all);
    const who = await pg.evaluate(() => [...document.querySelectorAll('#ac-an .ac-w')].map(x => x.textContent));
    rep(who.every(w => /Lisnardfictif|Melenfictif/.test(w)) && !who.some(w => /Autrefictif/.test(w)), 'seuls les candidats de l’élection active apparaissent', [...new Set(who)]);
    const n = await pg.evaluate(() => document.querySelector('#ac-an .ac-n').textContent);
    rep(n === '16', 'compteur du menu = nombre de mesures', n);
    rep(reqs.analyses === 1 && !errs.length, 'une seule requête « analyses » au chargement, aucune erreur JS', [reqs.analyses, errs]);
    /* actualisation : une nouvelle analyse publiée apparaît après rechargement, une seule requête de plus */
    const m999 = mk(999, L); ANALYSES = ANALYSES.concat(an(1999, m999, '2026-12-05T09:00:00Z'));
    await pg.reload({ waitUntil: 'networkidle' }); await pg.waitForTimeout(300);
    const a2 = await ids(pg);
    rep(a2[0] === 999 && reqs.analyses === 2, 'rechargement : la nouvelle analyse remonte en tête, une requête par chargement (pas de cache persistant)', [a2.slice(0, 2), reqs.analyses]);
    await ctx.close(); }
  /* mobile 400 px, tout ouvert */
  { build(); const { ctx, pg } = await open(br, 'election.html?e=1', { w: 400, h: 900, mob: true });
    await pg.locator('#ac-an > summary').click(); await pg.locator('#ac-an .ac-all').click();
    rep(await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, 'mobile 400 px, liste complète ouverte : aucun débordement'); await ctx.close(); }
  await br.close();
  console.log(`\n${res} contrôles, ${bad} échec(s)`); process.exit(bad ? 1 : 0);
})();
