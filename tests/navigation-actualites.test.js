/* Menu latéral + activité récente de l'élection. Playwright, Supabase simulé, données entièrement fictives.
   Serveur statique 8765 sous /site-politique-/. */
const D = require('./fixtures/donnees-factices.js');
const { chromium } = require('playwright');
const B = 'http://localhost:8765/site-politique-/';
let res = 0, bad = 0;
const rep = (ok, n, i) => { res++; if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', n, ok ? '' : JSON.stringify(i === undefined ? '' : i).slice(0, 500)); };
const M = id => D.measures.find(m => m.id === id);
const an = (id, mid, date, over = {}, mover = {}) => Object.assign({ id, measure_id: mid, analysis_title: 'Analyse ' + id, last_analyzed_at: date, publication_status: 'published',
  measures: Object.assign({ id: mid, title: M(mid).title, publication_status: 'published', program_versions: M(mid).program_versions }, mover) }, over);
const ANALYSES = [
  an(1, 2, '2026-11-20T10:00:00Z'), an(2, 2, '2026-10-01T10:00:00Z'), an(3, 1, '2026-11-25T09:00:00Z'),
  an(4, 3, null), an(5, 4, '2099-01-01T00:00:00Z'), an(6, 5, '2026-11-10T00:00:00Z', { publication_status: 'draft' }),
  an(7, 6, '2026-11-11T00:00:00Z', {}, { publication_status: 'draft' }),
  an(8, 7, '2026-11-01T12:00:00Z'), an(9, 8, '2026-10-20T12:00:00Z'), an(10, 9, '2026-10-15T12:00:00Z'), an(11, 10, '2026-10-10T12:00:00Z'), an(12, 11, '2026-10-05T12:00:00Z')
];
const created = { 1: '2026-11-24T08:00:00Z', 2: '2026-11-18T08:00:00Z', 3: null, 4: '1970-01-01T00:00:00Z', 5: '2026-11-05T08:00:00Z' };
const ADDED = D.measures.map(m => ({ id: m.id, title: m.title, publication_status: m.id === 12 ? 'draft' : 'published', created_at: m.id in created ? created[m.id] : '2026-09-' + String(10 + m.id).padStart(2, '0') + 'T08:00:00Z', program_versions: m.program_versions }));
const BATCH_AN = [...[1, 2, 3, 4, 5, 6, 7, 8].map(i => an(100 + i, i, '2026-11-26T0' + i + ':00:00Z')), an(109, 9, '2026-11-02T10:00:00Z'), an(110, 10, '2026-11-03T10:00:00Z')];
const BATCH_AD = D.measures.map(m => ({ id: m.id, title: m.title, publication_status: m.id === 12 ? 'draft' : 'published', created_at: m.id <= 8 ? '2026-11-26T0' + m.id + ':00:00Z' : m.id === 9 ? '2026-11-02T10:00:00Z' : m.id === 10 ? '2026-11-03T10:00:00Z' : '2026-11-04T10:00:00Z', program_versions: m.program_versions }));
let mode = 'ok';
const route = (t, u) => {
  const sel = u.searchParams.get('select') || '';
  if (t === 'analyses') { if (mode === 'err') return { __status: 400, body: { code: '42703', message: 'column analyses.last_analyzed_at does not exist' } }; return mode === 'empty' ? [] : mode === 'batch' ? BATCH_AN : ANALYSES; }
  if (t === 'measures' && sel.startsWith('id,title,created_at')) return mode === 'empty' ? [] : mode === 'batch' ? BATCH_AD : ADDED;
  return D.route(t, u);
};
const open = async (br, url, { w = 1280, h = 900, theme = 'light', mob = false, m = 'ok', pre } = {}) => {
  mode = m;
  const ctx = await br.newContext({ viewport: { width: w, height: h }, hasTouch: mob, isMobile: mob });
  await ctx.addInitScript(v => { try { localStorage.setItem('ar.theme', v); } catch (e) {} }, theme);
  if (pre) await ctx.addInitScript(pre);
  const pg = await ctx.newPage(); const errs = [];
  pg.on('pageerror', e => errs.push(e.message));
  await pg.route('**/rest/v1/**', r => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': 'content-range' } });
    const u = new URL(r.request().url()), t = u.pathname.split('/').pop(), data = route(t, u);
    if (data && data.__status) return r.fulfill({ status: data.__status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(data.body) });
    r.fulfill({ status: 200, contentType: 'application/json', headers: { 'content-range': `0-${Math.max(data.length - 1, 0)}/${data.length}`, 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range' }, body: JSON.stringify(data) });
  });
  await pg.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await pg.goto(B + url, { waitUntil: 'networkidle' }); await pg.waitForTimeout(400);
  return { ctx, pg, errs };
};
const OLD = ['Accueil', 'Analyses internationales', 'Méthodologie'], OLDE = ['Vue d’ensemble', 'Candidats', 'Programmes', 'Thématiques', 'Comparateur', 'Indicateurs', 'Comprendre le pays'];

(async () => {
  const br = await chromium.launch();
  /* ---------- Activité récente : contenu, ordre, dates, exclusions ---------- */
  for (const th of ['light']) {
    const { ctx, pg, errs } = await open(br, 'election.html?e=1', { theme: th });
    const r = await pg.evaluate(() => {
      const rows = id => [...document.querySelectorAll(`#${id} .ac-list li`)].map(li => ({ t: li.querySelector('.ac-t').textContent, href: li.querySelector('.ac-t').getAttribute('href'), d: li.querySelector('.ac-d').textContent, dt: li.querySelector('time').getAttribute('datetime'), hid: li.hidden, w: li.querySelector('.ac-w').textContent }));
      const sec = document.querySelector('.activite'), head = document.querySelector('.p-head'), grid = document.querySelector('.p-grid--rubriques');
      return { an: rows('ac-an'), ad: rows('ac-ad'), sec: !!sec, after: !!(head.compareDocumentPosition(sec) & 4), before: !!(sec.compareDocumentPosition(grid) & 4), ov: document.documentElement.scrollWidth - innerWidth };
    });
    const vis = x => x.filter(y => !y.hid);
    rep(r.sec && r.after && r.before, `${th} : activité placée après l’introduction et avant les rubriques`);
    rep(vis(r.an).length === 5 && r.an.length === 7, `${th} : 5 analyses visibles sur 7 (une ligne par mesure)`, [vis(r.an).length, r.an.length]);
    rep(r.an[0].t === M(1).title && r.an[0].dt === '2026-11-25' && /25 nov\.? 2026/.test(r.an[0].d) && r.an[1].dt === '2026-11-20', `${th} : tri par last_analyzed_at décroissant, dates exactes`, r.an.slice(0, 2));
    const titles = r.an.map(x => x.t);
    rep(![3, 4, 5, 6].some(i => titles.includes(M(i).title)), `${th} : analyses non datées, datées dans le futur, brouillons ou mesure non publiée écartés`, titles);
    rep(r.an.filter(x => x.t === M(2).title).length === 1 && r.an.find(x => x.t === M(2).title).dt === '2026-11-20', `${th} : une seule ligne par mesure, avec sa dernière analyse`);
    rep(r.an[0].href === 'mesure.html?e=1#1' && /Alexis Fictif/.test(r.an[0].w), `${th} : lien vers la mesure et candidat associé`, r.an[0]);
    const ids = r.ad.map(x => x.href.split('#')[1]);
    rep(!ids.includes('3') && !ids.includes('4') && !ids.includes('12') && ids[0] === '1' && r.ad[0].dt === '2026-11-24', `${th} : derniers ajouts sur created_at (sans date, 1970 ou brouillon écartés)`, ids);
    rep(r.ov <= 0 && !errs.length, `${th} : pas de débordement, aucune erreur JS`, [r.ov, errs]);
    const cp = await pg.evaluate(() => { const d = [...document.querySelectorAll('.ac-blk')]; return { n: d.length, closed: d.every(x => x.tagName === 'DETAILS' && !x.open), h: Math.round(document.querySelector('.activite').getBoundingClientRect().height), bg: getComputedStyle(d[0]).backgroundColor, card: getComputedStyle(document.querySelector('.ac-list li')).backgroundColor, cnt: [...document.querySelectorAll('.ac-n')].map(x => x.textContent) }; });
    rep(cp.n === 2 && cp.closed && cp.h <= 60 && cp.bg !== cp.card && cp.bg === 'rgb(232, 236, 244)' && cp.cnt.join() === '7,9', `${th} : deux menus déroulants fermés (≤ 60 px), fond plus sombre que les cartes`, cp);
    await pg.locator('#ac-an > summary').click(); await pg.locator('#ac-ad > summary').click();
    rep(await pg.evaluate(() => [...document.querySelectorAll('#ac-an .ac-list li')].filter(l => l.getBoundingClientRect().height > 0).length) === 5 && await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, `${th} : ouverts, 5 cartes visibles par menu, sans débordement`);
    await pg.locator('#ac-an > summary').click(); await pg.locator('#ac-ad > summary').click();
    if (th === 'light') {
      await pg.locator('#ac-an > summary').click();
      await pg.locator('#ac-an .ac-all').click();
      const n = await pg.evaluate(() => [...document.querySelectorAll('#ac-an .ac-list li')].filter(l => !l.hidden).length);
      rep(n === 7, 'bouton « Voir toutes les analyses » : liste complète', n);
      await pg.locator('#ac-an .ac-all').click();
      rep(await pg.evaluate(() => [...document.querySelectorAll('#ac-an .ac-list li')].filter(l => !l.hidden).length) === 5, 'liste de nouveau réduite');
    }
    await ctx.close();
  }
  { const { ctx, pg, errs } = await open(br, 'election.html?e=1', { w: 400, h: 800, mob: true, theme: 'light' });
    await pg.locator('#ac-an > summary').click(); await pg.locator('#ac-ad > summary').click(); await pg.locator('#ac-an .ac-all').click();
    const r = await pg.evaluate(() => ({ ov: document.documentElement.scrollWidth - innerWidth, cols: getComputedStyle(document.querySelector('.ac-grid')).gridTemplateColumns.split(' ').length, right: Math.max(...[...document.querySelectorAll('.activite *')].map(e => e.getBoundingClientRect().right)) }));
    rep(r.ov <= 0 && r.cols === 1 && r.right <= 400 && !errs.length, 'mobile 400 px sombre : une colonne, aucun débordement', r);
    await ctx.close(); }
  { const { ctx, pg, errs } = await open(br, 'election.html?e=1', { m: 'batch' });
    const r = await pg.evaluate(() => ({ an: [...document.querySelectorAll('#ac-an .ac-t')].map(x => x.getAttribute('href').split('#')[1]), ad: [...document.querySelectorAll('#ac-ad .ac-t')].map(x => x.getAttribute('href').split('#')[1]), note: document.querySelectorAll('.ac-src').length, h: [...document.querySelectorAll('.ac-blk > summary .ac-st')].map(x => x.textContent) }));
    rep(r.an.join() === '8,7,6,5,4,3,2,1,10,9' && r.ad.join() === '11,10,9' && errs.length === 0, 'même jour : analyses toutes conservées ; mesures créées en lot non présentées comme récentes', r);
    rep(r.h.join('|') === 'Récemment analysées|Récemment ajoutées' && r.note === 0, 'intitulés demandés, et plus aucune note explicative', r.h); await ctx.close(); }
  { const { ctx, pg } = await open(br, 'election.html?e=1', { m: 'empty' });
    rep(await pg.locator('.activite').count() === 0 && await pg.locator('.p-grid--rubriques').count() === 1, 'sans donnée : aucun bloc d’activité (pas de coquille vide)'); await ctx.close(); }
  { const { ctx, pg, errs } = await open(br, 'election.html?e=1', { m: 'err' });
    await pg.locator('#ac-an > summary').click(); const t = await pg.locator('#ac-an').innerText().catch(() => '');
    rep(/Indisponible/.test(t) && await pg.locator('.p-grid--rubriques').count() === 1 && await pg.locator('#ac-ad .ac-list li').count() > 0, 'colonne last_analyzed_at absente : bloc signalé indisponible, reste de la page intact', t); await ctx.close(); }

  /* ---------- Menu latéral : ordinateur ---------- */
  for (const th of ['light']) {
    const { ctx, pg, errs } = await open(br, 'election.html?e=1', { theme: th });
    const r = await pg.evaluate(() => ({ labels: [...document.querySelectorAll('.side-nav a .si-l')].map(x => x.textContent), side: document.getElementById('site-menu').getBoundingClientRect().width, pad: parseFloat(getComputedStyle(document.body).paddingLeft), hdr: getComputedStyle(document.querySelector('.site-header')).display, close: getComputedStyle(document.querySelector('.side-close')).display, ov: document.documentElement.scrollWidth - innerWidth, hh: getComputedStyle(document.documentElement).getPropertyValue('--header-h') }));
    rep([...OLD, ...OLDE].every(l => r.labels.includes(l)), `${th} ordinateur : toutes les rubriques présentes`, r.labels);
    rep(r.side === 260 && r.pad === 260 && r.hdr === 'none' && r.close === 'none' && r.ov <= 0 && !errs.length, `${th} ordinateur : colonne fixe, contenu décalé, pas de débordement`, r);
    if (th === 'light') {
      const w0 = await pg.evaluate(() => document.querySelector('main').getBoundingClientRect().width);
      await pg.locator('.side-fold').click(); await pg.waitForTimeout(350);
      const c = await pg.evaluate(() => ({ side: document.getElementById('site-menu').getBoundingClientRect().width, pad: parseFloat(getComputedStyle(document.body).paddingLeft), lab: [...document.querySelectorAll('.si-l')].every(x => getComputedStyle(x).display === 'none'), tips: [...document.querySelectorAll('.side-nav a')].every(a => a.title), exp: document.querySelector('.side-fold').getAttribute('aria-expanded'), mw: document.querySelector('main').getBoundingClientRect().width, ls: localStorage.getItem('ar.side'), ov: document.documentElement.scrollWidth - innerWidth }));
      rep(c.side === 64 && c.pad === 64 && c.lab && c.tips && c.exp === 'false' && c.mw > w0 && c.ls === '1' && c.ov <= 0, 'ordinateur : replié (icônes + infobulles), contenu élargi, état mémorisé', [w0, c]);
      await pg.reload({ waitUntil: 'networkidle' }); await pg.waitForTimeout(300);
      rep(await pg.evaluate(() => document.body.classList.contains('side-collapsed')), 'ordinateur : état replié restauré au rechargement');
      await pg.locator('.side-fold').click(); await pg.waitForTimeout(300);
      rep(await pg.evaluate(() => document.getElementById('site-menu').getBoundingClientRect().width) === 260, 'ordinateur : redéployé');
      await pg.locator('.side-nav a', { hasText: 'Méthodologie' }).click(); await pg.waitForLoadState('networkidle');
      rep(/methodologie\.html/.test(pg.url()), 'ordinateur : un lien du menu mène à la bonne page', pg.url());
    }
    await ctx.close();
  }

  /* ---------- Menu latéral : mobile ---------- */
  for (const th of ['light']) {
    const { ctx, pg, errs } = await open(br, 'election.html?e=1', { w: 400, h: 800, mob: true, theme: th });
    const c0 = await pg.evaluate(() => { const s = document.getElementById('site-menu'), b = s.getBoundingClientRect(), cs = getComputedStyle(s); return { vis: cs.visibility, right: b.right, pad: parseFloat(getComputedStyle(document.body).paddingLeft), btn: document.querySelector('.menu-btn').getBoundingClientRect().width, exp: document.querySelector('.menu-btn').getAttribute('aria-expanded'), ov: document.documentElement.scrollWidth - innerWidth, hh: document.querySelector('.site-header').getBoundingClientRect().height }; });
    rep(c0.vis === 'hidden' && c0.right <= 0 && c0.pad === 0 && c0.btn >= 44 && c0.exp === 'false' && c0.ov <= 0 && c0.hh <= 70, `${th} mobile : menu fermé hors écran, sans emprise (bandeau ${c0.hh} px)`, c0);
    await pg.locator('.menu-btn').click(); await pg.waitForTimeout(350);
    const o = await pg.evaluate(() => { const s = document.getElementById('site-menu'), b = s.getBoundingClientRect(); return { left: b.left, w: b.width, labels: [...s.querySelectorAll('.si-l')].map(x => x.textContent), exp: document.querySelector('.menu-btn').getAttribute('aria-expanded'), sel: !!document.getElementById('elec-select').offsetParent, th: !!s.querySelector('.theme-pick'), lock: document.body.classList.contains('side-lock'), focus: document.activeElement.className, bd: !document.getElementById('side-backdrop').hidden }; });
    rep(o.left === 0 && o.w <= 344 && [...OLD, ...OLDE].every(l => o.labels.includes(l)) && o.exp === 'true' && o.sel && o.lock && o.bd, `${th} mobile : panneau ouvert à gauche avec toutes les rubriques et le choix d’élection`, o);
    if (th === 'light') {
      const tab = async n => { for (let i = 0; i < n; i++) await pg.keyboard.press('Tab'); return pg.evaluate(() => !!document.activeElement.closest('#site-menu')); };
      rep(await tab(25), 'mobile : le focus reste piégé dans le panneau');
      await pg.locator('.side-close').click(); await pg.waitForTimeout(300);
      rep(await pg.evaluate(() => !document.getElementById('site-menu').classList.contains('open') && document.activeElement.classList.contains('menu-btn')), 'mobile : bouton de fermeture, focus rendu au bouton hamburger');
      await pg.locator('.menu-btn').click(); await pg.waitForTimeout(300);
      await pg.mouse.click(390, 400); await pg.waitForTimeout(300);
      rep(await pg.evaluate(() => !document.getElementById('site-menu').classList.contains('open')), 'mobile : clic à l’extérieur ferme le panneau');
      await pg.locator('.menu-btn').click(); await pg.waitForTimeout(300); await pg.keyboard.press('Escape'); await pg.waitForTimeout(200);
      rep(await pg.evaluate(() => !document.getElementById('site-menu').classList.contains('open')), 'mobile : Échap ferme le panneau');
      await pg.locator('.menu-btn').click(); await pg.waitForTimeout(300);
      await pg.locator('#side-elec a', { hasText: 'Candidats' }).click(); await pg.waitForLoadState('networkidle');
      rep(/candidats\.html\?e=1/.test(pg.url()), 'mobile : navigation vers une rubrique d’élection (paramètre ?e= conservé)', pg.url());
      rep(await pg.evaluate(() => !document.getElementById('site-menu').classList.contains('open')), 'mobile : panneau fermé après navigation');
      const tg = await pg.evaluate(() => [...document.querySelectorAll('.side-nav a')].map(a => a.getBoundingClientRect().height));
      await pg.locator('.menu-btn').click(); await pg.waitForTimeout(300);
      const hs = await pg.evaluate(() => [...document.querySelectorAll('.side-nav a')].map(a => Math.round(a.getBoundingClientRect().height)));
      rep(Math.min(...hs) >= 44, 'mobile : zones de toucher ≥ 44 px', hs);
    }
    rep(!errs.length, `${th} mobile : aucune erreur JS`, errs);
    await ctx.close();
  }
  /* Pages hors élection : menu présent, section d'élection sans rubriques parasites */
  { const { ctx, pg, errs } = await open(br, 'methodologie.html', {});
    const r = await pg.evaluate(() => ({ labels: [...document.querySelectorAll('.side-nav a .si-l')].map(x => x.textContent), cur: document.querySelector('.side-nav a[aria-current="page"] .si-l')?.textContent }));
    rep(OLD.every(l => r.labels.includes(l)) && r.cur === 'Méthodologie' && !errs.length, 'page hors élection : menu complet, page courante marquée', r); await ctx.close(); }
  await br.close();
  console.log(`\n${res} contrôles, ${bad} échec(s)`); process.exit(bad ? 1 : 0);
})();
