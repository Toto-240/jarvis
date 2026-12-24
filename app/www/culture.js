/* Jarvis — Culture G : un fait nouveau chaque jour, un petit quiz de 3 questions (dont 2 pour réviser les faits déjà vus),
   la série de jours, les favoris et tous les faits déjà découverts. Tout marche sans Internet (banque dans culture_data.js).
   Chargé avant app.js : n'utilise ses outils (Stock, $, esc, toast, aller, rFeuille…) qu'à l'appel. */

const CG_NOTIF = 84000;
let CG_ONGLET = 'jour', CG_FILTRE = 'tout';
const cgIso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const cgAuj = () => cgIso(new Date());
const cgHier = () => { const d = new Date(); d.setDate(d.getDate() - 1); return cgIso(d); };
const cgEtat = async () => Object.assign({jours: {}, vus: {}, favs: [], quiz: {}, serie: {der: '', n: 0, max: 0}, score: {bons: 0, total: 0}, bonus: {}, cycle: 0},
  await Stock.lire('cg_etat', {}));
const cgSauver = e => Stock.ecrire('cg_etat', e);

// petit générateur pseudo-aléatoire à graine (pour mélanger toujours pareil un jour donné)
function cgAlea(graine) { let s = 0; for (const c of String(graine)) s = (s * 31 + c.charCodeAt(0)) >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
function cgMelanger(t, graine) { const a = t.slice(), r = cgAlea(graine); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// prochain fait jamais vu (quand tout a été vu, on repart pour un tour dans un autre ordre)
function cgProchain(e) {
  let reste = CG_FAITS.map((_, i) => i).filter(i => !(i in e.vus));
  if (!reste.length) { e.cycle = (e.cycle || 0) + 1; e.vus = {}; reste = CG_FAITS.map((_, i) => i); }
  const ordre = cgMelanger(CG_FAITS.map((_, i) => i), 'cycle' + (e.cycle || 0));
  return ordre.find(i => reste.includes(i));
}
// le fait du jour (choisi une fois, puis gardé)
function cgFaitDuJour(e, iso) {
  if (e.jours[iso] === undefined || !CG_FAITS[e.jours[iso]]) { const i = cgProchain(e); e.jours[iso] = i; e.vus[i] = iso; }
  return e.jours[iso];
}
// série : jours d'affilée où le fait du jour a été lu
function cgCompterJour(e) {
  const auj = cgAuj();
  if (e.serie.der === auj) return false;
  e.serie.n = e.serie.der === cgHier() ? e.serie.n + 1 : 1;
  e.serie.der = auj; e.serie.max = Math.max(e.serie.max || 0, e.serie.n);
  return true;
}
// quiz du jour : la question du fait du jour + 2 faits vus avant (révision), sinon des faits au hasard
function cgQuizDuJour(e, iso, faitJour) {
  if (e.quiz[iso]) return e.quiz[iso];
  const anciens = Object.entries(e.vus).filter(([i, d]) => d < iso && +i !== faitJour).map(([i]) => +i);
  let autres = cgMelanger(anciens, 'q' + iso).slice(0, 2);
  if (autres.length < 2) autres = autres.concat(cgMelanger(CG_FAITS.map((_, i) => i).filter(i => i !== faitJour && !autres.includes(i)), 'h' + iso).slice(0, 2 - autres.length));
  e.quiz[iso] = {qs: [faitJour, ...autres], rep: {}};
  // on ne garde que 60 jours de quiz
  const cles = Object.keys(e.quiz).sort(); while (cles.length > 60) delete e.quiz[cles.shift()];
  return e.quiz[iso];
}
const cgChoix = (i, iso) => cgMelanger([CG_FAITS[i][4], CG_FAITS[i][5], CG_FAITS[i][6]], i + iso);
const cgWiki = t => 'https://fr.wikipedia.org/wiki/' + encodeURIComponent(t.replace(/ /g, '_'));
const cgCat = k => CG_CATS[k] || ['💡', 'Divers', '#8e8e93'];

function cgCarteFait(i, e, grand) {
  const f = CG_FAITS[i], [ico, nom, coul] = cgCat(f[0]), fav = e.favs.includes(i);
  return `<article class="cg-fait${grand ? ' grand' : ''}" style="--cg:${coul}">
    <div class="cg-fait-tete"><span class="cg-cat">${ico} ${esc(nom)}</span>
      <button class="cg-fav${fav ? ' on' : ''}" data-fav="${i}" aria-label="${fav ? 'Retirer des favoris' : 'Ajouter aux favoris'}">${fav ? '★' : '☆'}</button></div>
    <h2>${esc(f[1])}</h2><p>${esc(f[2])}</p>
    <button class="cg-plus" data-wiki="${esc(f[7])}">En savoir plus sur Wikipédia ›</button>
  </article>`;
}

async function vueCulture() {
  const e = await cgEtat(), auj = cgAuj();
  const i = cgFaitDuJour(e, auj);
  const nouveau = cgCompterJour(e);
  const q = cgQuizDuJour(e, auj, i);
  await cgSauver(e);
  if (nouveau && e.serie.n > 1 && e.serie.n % 7 === 0) toast(`🔥 ${e.serie.n} jours d'affilée, bravo !`);
  const zone = $('#vue');
  const onglets = [['jour', "Aujourd'hui"], ['vus', 'Déjà vus'], ['favs', 'Favoris']];
  let corps = '';
  if (CG_ONGLET === 'jour') {
    const bonus = (e.bonus[auj] || []).filter(b => CG_FAITS[b]);
    const nbRep = Object.keys(q.rep).length, nbBons = q.qs.filter((x, k) => q.rep[k] === CG_FAITS[x][4]).length;
    const date = new Date().toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long'});
    corps = `
      <div class="cg-entete"><span class="cg-date">${esc(date)}</span><h1>Le savais-tu ?</h1></div>
      <div class="cg-stats">
        <div><b>${e.serie.n || 0}</b><small>🔥 jours d'affilée</small></div>
        <div><b>${Object.keys(e.vus).length + (e.cycle || 0) * CG_FAITS.length}</b><small>💡 faits découverts</small></div>
        <div><b>${e.score.total ? Math.round(100 * e.score.bons / e.score.total) + ' %' : '–'}</b><small>🎯 bonnes réponses</small></div>
      </div>
      ${cgCarteFait(i, e, true)}
      <h3 class="cg-titre">🧠 Le quiz du jour <small>${nbRep < q.qs.length ? `${nbRep}/${q.qs.length}` : `${nbBons}/${q.qs.length} ✓`}</small></h3>
      <p class="cg-aide">Une question sur le fait du jour, et ${q.qs.length - 1} pour réviser ceux des jours d'avant.</p>
      ${q.qs.map((x, k) => {
        const f = CG_FAITS[x], rep = q.rep[k], choix = cgChoix(x, auj);
        return `<div class="cg-q${rep ? ' fait' : ''}"><b>${k + 1}. ${esc(f[3])}</b>
          <div class="cg-choix">${choix.map(c => `<button data-q="${k}" data-c="${esc(c)}" class="${rep ? (c === f[4] ? 'bon' : c === rep ? 'faux' : 'eteint') : ''}" ${rep ? 'disabled' : ''}>${esc(c)}</button>`).join('')}</div>
          ${rep ? `<small class="cg-expl">${rep === f[4] ? '✅ Bonne réponse !' : '❌ La bonne réponse : ' + esc(f[4]) + '.'}${k ? '<br>Révision du fait : ' + esc(f[1]) : ''}</small>` : ''}</div>`;
      }).join('')}
      ${bonus.length ? `<h3 class="cg-titre">➕ En bonus aujourd'hui</h3>${bonus.map(b => cgCarteFait(b, e)).join('')}` : ''}
      ${bonus.length < 3 ? `<button class="btn sec plein" id="cg-encore" style="margin:6px 0 4px">💡 Encore un fait (${3 - bonus.length} restant${3 - bonus.length > 1 ? 's' : ''} aujourd'hui)</button>` : ''}
      <button class="btn sec plein" id="cg-rappel" style="margin:8px 0 18px">🔔 Rappel quotidien : ${(await Stock.lire('cg_rappel', null)) ? 'à ' + esc(await Stock.lire('cg_rappel', '')) : 'désactivé'}</button>`;
  } else {
    let liste = Object.entries(e.vus).sort((a, b) => b[1].localeCompare(a[1])).map(([x]) => +x);
    if (CG_ONGLET === 'favs') liste = e.favs.filter(x => CG_FAITS[x]).slice().reverse();
    const cats = Object.keys(CG_CATS).filter(k => liste.some(x => CG_FAITS[x][0] === k));
    if (CG_FILTRE !== 'tout' && !cats.includes(CG_FILTRE)) CG_FILTRE = 'tout';
    const vis = CG_FILTRE === 'tout' ? liste : liste.filter(x => CG_FAITS[x][0] === CG_FILTRE);
    corps = `
      <input id="cg-cherche" type="search" placeholder="Chercher un fait…" style="margin-bottom:10px">
      ${cats.length > 1 ? `<div class="cg-filtres">${['tout', ...cats].map(k => `<button class="${k === CG_FILTRE ? 'on' : ''}" data-cf="${k}">${k === 'tout' ? 'Tout' : cgCat(k).slice(0, 2).join(' ')}</button>`).join('')}</div>` : ''}
      <div id="cg-liste">${vis.length ? vis.map(x => `<button class="cg-ligne" data-ouvre="${x}" data-txt="${esc((CG_FAITS[x][1] + ' ' + CG_FAITS[x][2]).toLowerCase())}" style="--cg:${cgCat(CG_FAITS[x][0])[2]}">
          <span class="cg-pt">${cgCat(CG_FAITS[x][0])[0]}</span><span class="cg-lt"><b>${esc(CG_FAITS[x][1])}</b><small>${esc(cgCat(CG_FAITS[x][0])[1])}${e.favs.includes(x) ? ' · ★' : ''}</small></span><span class="cg-chev">›</span></button>`).join('')
        : `<div class="carte vide">${CG_ONGLET === 'favs' ? 'Aucun favori pour l\'instant. Touche ☆ sur un fait pour le garder ici.' : 'Rien ici pour le moment.'}</div>`}</div>`;
  }
  zone.innerHTML = `<div class="onglets">${onglets.map(([k, n]) => `<button class="onglet${k === CG_ONGLET ? ' actif' : ''}" data-o="${k}">${n}</button>`).join('')}</div>${corps}`;

  zone.querySelectorAll('[data-o]').forEach(b => b.onclick = () => { CG_ONGLET = b.dataset.o; vueCulture(); });
  zone.querySelectorAll('[data-cf]').forEach(b => b.onclick = () => { CG_FILTRE = b.dataset.cf; vueCulture(); });
  cgBrancherFaits(zone);
  zone.querySelectorAll('[data-q]').forEach(b => b.onclick = async () => {
    const x = await cgEtat(), qq = x.quiz[auj], k = +b.dataset.q;
    if (!qq || qq.rep[k]) return;
    qq.rep[k] = b.dataset.c;
    x.score.total++; if (b.dataset.c === CG_FAITS[qq.qs[k]][4]) x.score.bons++;
    await cgSauver(x);
    const y = window.scrollY; await vueCulture(); window.scrollTo(0, y);
  });
  const encore = $('#cg-encore');
  if (encore) encore.onclick = async () => {
    const x = await cgEtat(); x.bonus[auj] = x.bonus[auj] || [];
    if (x.bonus[auj].length >= 3) return;
    const n = cgProchain(x); x.vus[n] = auj; x.bonus[auj].push(n);
    const cles = Object.keys(x.bonus).sort(); while (cles.length > 30) delete x.bonus[cles.shift()];
    await cgSauver(x); await vueCulture();
    const der = document.querySelectorAll('.cg-fait'); if (der.length) der[der.length - 1].scrollIntoView({behavior: 'smooth', block: 'center'});
  };
  const rap = $('#cg-rappel'); if (rap) rap.onclick = cgFeuilleRappel;
  const ch = $('#cg-cherche');
  if (ch) ch.oninput = () => { const t = ch.value.trim().toLowerCase(); zone.querySelectorAll('.cg-ligne').forEach(l => { l.hidden = t && !l.dataset.txt.includes(t); }); };
  zone.querySelectorAll('[data-ouvre]').forEach(b => b.onclick = async () => {
    const x = await cgEtat();
    rFeuille(`<div class="r-ftete"><b>Fait</b><button class="btn sec petit" id="cg-fx">Fermer</button></div>${cgCarteFait(+b.dataset.ouvre, x)}`);
    $('#cg-fx').onclick = () => { rFermer(); vueCulture(); };
    cgBrancherFaits($('#r-feuille') || document);
  });
}

function cgBrancherFaits(racine) {
  racine.querySelectorAll('[data-wiki]').forEach(b => b.onclick = () => ouvrirLien(cgWiki(b.dataset.wiki)));
  racine.querySelectorAll('[data-fav]').forEach(b => b.onclick = async () => {
    const x = await cgEtat(), i = +b.dataset.fav, on = !x.favs.includes(i);
    x.favs = on ? [...x.favs, i] : x.favs.filter(v => v !== i);
    await cgSauver(x);
    b.classList.toggle('on', on); b.textContent = on ? '★' : '☆';
    toast(on ? 'Ajouté aux favoris ★' : 'Retiré des favoris');
  });
}

// ---------- rappel quotidien (1 notification qui se répète chaque jour)
async function cgFeuilleRappel() {
  const h = await Stock.lire('cg_rappel', null);
  rFeuille(`<div class="r-ftete"><b>🔔 Rappel quotidien</b><button class="btn sec petit" id="cg-rx">Fermer</button></div>
    <p class="note" style="margin:0 0 10px">Une notification chaque jour pour découvrir le fait du jour et faire le quiz.</p>
    <label class="ligne" style="justify-content:space-between">Heure <input id="cg-rh" type="time" value="${esc(h || '19:00')}" style="width:auto"></label>
    <button class="btn plein" id="cg-ron" style="margin-top:12px">Activer à cette heure</button>
    ${h ? '<button class="btn sec plein" id="cg-roff" style="margin-top:8px">Désactiver le rappel</button>' : ''}`);
  $('#cg-rx').onclick = rFermer;
  $('#cg-ron').onclick = async () => {
    const v = $('#cg-rh').value || '19:00';
    const ok = await cgPlanifier(v);
    if (!ok) return;
    await Stock.ecrire('cg_rappel', v); rFermer(); toast('Rappel tous les jours à ' + v + ' ✓'); vueCulture();
  };
  if ($('#cg-roff')) $('#cg-roff').onclick = async () => { await cgPlanifier(null); await Stock.ecrire('cg_rappel', null); rFermer(); toast('Rappel désactivé'); vueCulture(); };
}
async function cgPlanifier(hhmm) {
  if (typeof LocalNotifications === 'undefined' || !LocalNotifications) { if (hhmm) toast("Les rappels marchent seulement dans l'appli sur l'iPhone", true); return !hhmm; }
  try {
    await LocalNotifications.cancel({notifications: [{id: CG_NOTIF}]});
    if (!hhmm || !(await notifOk('culture'))) return true;
    let perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') perm = await LocalNotifications.requestPermissions();
    if (perm.display !== 'granted') { toast('Autorise les notifications de Jarvis dans les Réglages de l\'iPhone', true); return false; }
    const [hh, mm] = hhmm.split(':').map(Number);
    await LocalNotifications.schedule({notifications: [{id: CG_NOTIF, title: '🧠 Le savais-tu ?', body: 'Ton fait du jour et ton quiz t\'attendent dans Culture G.',
      schedule: {on: {hour: hh, minute: mm}, repeats: true, allowWhileIdle: true}, extra: {culture: 1}}]});
    return true;
  } catch (err) { toast('Rappel impossible : ' + err.message, true); return false; }
}

// ---------- widget de l'accueil
async function widgetCulture() {
  const w = $('#w-culture'); if (!w) return;
  const e = await cgEtat(), auj = cgAuj();
  const i = cgFaitDuJour(e, auj); await cgSauver(e);
  const lu = e.serie.der === auj, f = CG_FAITS[i], [ico, nom] = cgCat(f[0]);
  w.innerHTML = `<span class="wc-tete"><span class="wt-ico">🧠</span>${lu ? `<span class="wc-serie">🔥 ${e.serie.n}</span>` : '<span class="wc-new">Nouveau</span>'}</span>
    <span class="wt-txt"><small>${ico} ${esc(nom)}</small><b>${esc(f[1])}</b></span>`;
  w.onclick = () => aller('#culture');
}
