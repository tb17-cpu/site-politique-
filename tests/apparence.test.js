/* Apparence : un seul mode (clair), même si le système est en sombre ; ancien réglage effacé ; focus clavier visible sur bandeau marine et pied de page. Serveur 8765. */
const { chromium } = require('playwright');
const B='http://localhost:8765/site-politique-/';
let res=0,bad=0;const rep=(ok,n,i)=>{res++;if(!ok)bad++;console.log(ok?'ok  ':'FAIL',n,ok?'':JSON.stringify(i||''))};
const lum=c=>{const f=v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)};return .2126*f(c[0])+.7152*f(c[1])+.0722*f(c[2])};
const rgb=s=>s.match(/[\d.]+/g).slice(0,3).map(Number);const ratio=(a,b)=>{const x=lum(rgb(a))+.05,y=lum(rgb(b))+.05;return Math.max(x,y)/Math.min(x,y)};
const ELEC=[{id:1,name:'Élection présidentielle française de 2027',year:2027,scheduled_date:'2027-04-18',second_round_date:'2027-05-02',publication_status:'published',election_type:'presidential',description:'',countries:{id:1,name:'France',iso2:'FR',publication_status:'published'},country_id:1,election_sources:[]}];
(async()=>{
 const br=await chromium.launch();
 const mk=async(scheme)=>{const ctx=await br.newContext({colorScheme:scheme,viewport:{width:1280,height:800}});await ctx.route('**/rest/v1/**',r=>r.fulfill({status:200,headers:{'content-type':'application/json','access-control-allow-origin':'*','content-range':'0-0/0'},body:'[]'}));return ctx};
 // 1. options du sélecteur
 let ctx=await mk('light'),p=await ctx.newPage();await p.goto(B+'methodologie.html',{waitUntil:'networkidle'});
const lightBg=async p=>p.evaluate(()=>getComputedStyle(document.documentElement).backgroundColor+'|'+getComputedStyle(document.body).backgroundColor);
 rep(await p.locator('.theme-pick, #theme-select').count()===0,'aucun sélecteur d’apparence : un seul mode');
 rep(await p.evaluate(()=>typeof window.Theme==='undefined'&&!document.documentElement.hasAttribute('data-theme')),'plus de mécanisme de thème (ni window.Theme ni data-theme)');
 rep((await lightBg(p))==='rgb(237, 240, 246)|rgb(237, 240, 246)','fond clair (#edf0f6)',await lightBg(p));
 // 2. système en mode sombre + ancien choix « dark » mémorisé : le site reste clair, l'ancienne clé est effacée
 await ctx.close();
 ctx=await br.newContext({colorScheme:'dark',viewport:{width:1280,height:800}});await ctx.addInitScript(()=>{try{localStorage.setItem('ar.theme','dark')}catch(e){}});await ctx.route('**/rest/v1/**',r=>r.fulfill({status:200,headers:{'content-type':'application/json','access-control-allow-origin':'*','content-range':'0-0/1'},body:JSON.stringify(ELEC)}));
 const p2=await ctx.newPage();await p2.goto(B+'methodologie.html',{waitUntil:'networkidle'});
 rep((await lightBg(p2))==='rgb(237, 240, 246)|rgb(237, 240, 246)','système en sombre : le site reste clair',await lightBg(p2));
 rep(await p2.evaluate(()=>localStorage.getItem('ar.theme'))===null,'ancien réglage « ar.theme » effacé');
 rep(await p2.evaluate(()=>document.querySelector('meta[name="theme-color"]').content)==='#ffffff','barre du navigateur mobile : blanc');
 // 3. stockage indisponible
 ctx=await br.newContext({colorScheme:'dark'});await ctx.addInitScript(()=>{Object.defineProperty(window,'localStorage',{get(){throw new Error('blocked')}})});
 p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));await p.goto(B+'index.html',{waitUntil:'networkidle'});
 rep((await lightBg(p))==='rgb(237, 240, 246)|rgb(237, 240, 246)'&&!errs.length,'stockage bloqué : clair par défaut, sans erreur',errs);await ctx.close();
 // 4. focus clavier
 for(const th of ['light']){
  ctx=await br.newContext({colorScheme:th,viewport:{width:1280,height:800}});await ctx.addInitScript(v=>{try{localStorage.setItem('ar.theme',v)}catch(e){}},th);await ctx.route('**/rest/v1/**',r=>{if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-expose-headers':'content-range'}});const t=new URL(r.request().url()).pathname.split('/').pop();const d=t==='elections'?ELEC:[];r.fulfill({status:200,headers:{'content-type':'application/json','access-control-allow-origin':'*','access-control-expose-headers':'content-range','content-range':`0-0/${d.length}`},body:JSON.stringify(d)})});
  p=await ctx.newPage();await p.goto(B+'index.html',{waitUntil:'networkidle'});
  const pe=await ctx.newPage();await pe.goto(B+'election.html?e=1',{waitUntil:'networkidle'});
  for(const [zone,sel] of [['menu latéral élection','#side-elec a'],['pied de page','.site-footer a'],['menu latéral','.side-nav a'],['contenu','main a']]){
   const pg=zone==='menu latéral élection'?pe:p;const el=pg.locator(sel).first();if(!await el.count()){rep(false,`${th} ${zone} : élément introuvable`);continue}
   await el.focus();await pg.keyboard.press('Shift+Tab');await pg.keyboard.press('Tab');
   const r=await el.evaluate(e=>{const c=getComputedStyle(e);let x=e,bg;while(x){const b=getComputedStyle(x).backgroundColor;if(b&&!/rgba\(0, 0, 0, 0\)|transparent/.test(b)){bg=b;break}x=x.parentElement}return {style:c.outlineStyle,w:parseFloat(c.outlineWidth),col:c.outlineColor,bg:bg||getComputedStyle(document.body).backgroundColor}});
   rep(r.style!=='none'&&r.w>=2&&ratio(r.col,r.bg)>=3,`${th} focus ${zone} : contour ${r.w}px ${r.col} sur ${r.bg} = ${ratio(r.col,r.bg).toFixed(1)}:1 (≥ 3:1)`,r);
  }
  await ctx.close();
 }
 await br.close();console.log(`${res} contrôles, ${bad} échec(s)`);process.exit(bad?1:0);
})();
