/* Jarvis — Révisions : réviser une fiche de cours avant un DS.
   - Fiche : le cours, module par module
   - Cartes : recto / verso, avec répétition espacée (boîtes de Leitner : une carte sue revient de plus en plus tard)
   - Quiz : 10 questions au hasard (ou d'un module), correction expliquée, les erreurs reviennent dans « Mes erreurs »
   - Progression : maîtrise par module, série de jours, compte à rebours avant le DS
   Les paquets sont dans rev_*.js (REV_PAQUETS). Chargé avant app.js. */

const REV_DELAIS = [0, 0, 1, 2, 4, 7];          // jours avant de revoir une carte selon sa boîte (0 = nouvelle)
let REV = {paquet: null, vue: 'accueil', module: '', session: null};

const revCle = id => 'rev_' + id;
async function revEtat(id) {
  return Object.assign({boites: {}, revu: {}, qok: {}, qerr: {}, scores: [], serie: {der: '', n: 0}, ds: '2027-01-04', lu: {}}, await Stock.lire(revCle(id), {}));
}
const revSauver = (id, e) => Stock.ecrire(revCle(id), e);
const revAuj = () => cgIso(new Date());
function revCompterJour(e) {
  const a = revAuj(); if (e.serie.der === a) return;
  const h = new Date(); h.setDate(h.getDate() - 1);
  e.serie.n = e.serie.der === cgIso(h) ? e.serie.n + 1 : 1; e.serie.der = a;
}
function revMelange(t) { const a = t.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const revJours = iso => Math.ceil((new Date(iso + 'T08:00:00') - new Date()) / 864e5);

// maîtrise d'un module (ou de tout) : cartes en boîte ≥ 3 + questions réussies la dernière fois
function revMaitrise(p, e, m) {
  const cartes = p.cartes.map((c, i) => [c, i]).filter(([c]) => !m || c[0] === m);
  const qs = p.qcm.map((q, i) => [q, i]).filter(([q]) => !m || q[0] === m);
  const ok = cartes.filter(([, i]) => (e.boites[i] || 0) >= 3).length + qs.filter(([, i]) => e.qok[i] && !e.qerr[i]).length;
  return Math.round(100 * ok / Math.max(1, cartes.length + qs.length));
}
const revDues = (p, e, m) => p.cartes.map((c, i) => i).filter(i => (!m || p.cartes[i][0] === m) && (!e.revu[i] || (Date.now() - e.revu[i]) / 864e5 >= REV_DELAIS[e.boites[i] || 0] - 0.1));

async function vueRevisions() {
  const zone = $('#vue');
  const p = REV_PAQUETS.find(x => x.id === REV.paquet) || REV_PAQUETS[0];
  if (!p) { zone.innerHTML = '<div class="carte vide">Aucune fiche à réviser.</div>'; return; }
  REV.paquet = p.id;
  const e = await revEtat(p.id);
  if (REV.vue === 'fiche') return revVueFiche(zone, p, e);
  if (REV.vue === 'cartes') return revVueCartes(zone, p, e);
  if (REV.vue === 'quiz') return revVueQuiz(zone, p, e);

  const j = revJours(e.ds), tout = revMaitrise(p, e), dues = revDues(p, e).length, nbErr = Object.keys(e.qerr).length;
  const der = e.scores[e.scores.length - 1];
  zone.innerHTML = `
    ${REV_PAQUETS.length > 1 ? `<div class="cu-filtres">${REV_PAQUETS.map(x => `<button class="${x.id === p.id ? 'on' : ''}" data-pq="${x.id}">${x.ico} ${esc(x.titre)}</button>`).join('')}</div>` : ''}
    <div class="rv-tete" style="--rv:${p.coul}">
      <div class="rv-t1"><span class="rv-ico">${p.ico}</span><div><small>${esc(p.sujet || 'Révision')}</small><b>${esc(p.titre)}</b></div></div>
      <div class="rv-stats">
        <button id="rv-ds"><b>${j > 0 ? 'J-' + j : j === 0 ? "Aujourd'hui" : 'Passé'}</b><small>DS le ${new Date(e.ds + 'T12:00').toLocaleDateString('fr-FR', {day: 'numeric', month: 'short'})} ✎</small></button>
        <div><b>${tout} %</b><small>maîtrisé</small></div>
        <div><b>${e.serie.n || 0} 🔥</b><small>jour${(e.serie.n || 0) > 1 ? 's' : ''} d'affilée</small></div>
      </div>
      <div class="rv-barre"><i style="width:${tout}%"></i></div>
      ${j > 0 ? `<p>Objectif : environ <b>${Math.max(5, Math.ceil(dues / Math.max(1, j)))} cartes</b> et <b>1 quiz</b> par jour d'ici le DS.</p>` : ''}
    </div>
    <div class="rv-actions">
      <button class="rv-act" data-go="cartes"><span>🃏</span><b>Cartes</b><small>${dues ? dues + ' à revoir' : 'tout est à jour ✓'}</small></button>
      <button class="rv-act" data-go="quiz"><span>🎯</span><b>Quiz</b><small>${der ? 'dernier : ' + der.s + '/' + der.t : '10 questions'}</small></button>
      <button class="rv-act" data-go="fiche"><span>📖</span><b>Le cours</b><small>${p.modules.length} modules</small></button>
      <button class="rv-act" data-go="erreurs" ${nbErr ? '' : 'disabled'}><span>⚡</span><b>Mes erreurs</b><small>${nbErr ? nbErr + ' question' + (nbErr > 1 ? 's' : '') : 'aucune'}</small></button>
    </div>
    <h3 class="cg-titre">Par module</h3>
    ${p.modules.map(m => { const pc = revMaitrise(p, e, m.id), d = revDues(p, e, m.id).length;
      return `<div class="rv-mod"><div class="rv-mt"><b>${esc(m.titre)}</b><small>${pc} % · ${d ? d + ' carte' + (d > 1 ? 's' : '') + ' à revoir' : 'à jour'}</small><div class="rv-barre petit"><i style="width:${pc}%"></i></div></div>
        <span class="rv-mb"><button data-mc="${m.id}" aria-label="Cartes du module">🃏</button><button data-mq="${m.id}" aria-label="Quiz du module">🎯</button><button data-mf="${m.id}" aria-label="Cours du module">📖</button></span></div>`; }).join('')}
    ${e.scores.length ? `<h3 class="cg-titre">Derniers quiz</h3><div class="rv-scores">${e.scores.slice(-8).reverse().map(s => `<span class="${s.s / s.t >= .8 ? 'bon' : s.s / s.t >= .5 ? 'moy' : 'bas'}">${s.s}/${s.t}<small>${new Date(s.d).toLocaleDateString('fr-FR', {day: 'numeric', month: 'short'})}</small></span>`).join('')}</div>` : ''}
    <button class="lien-clair rv-raz" id="rv-raz" style="display:block;margin:22px auto 8px">Remettre ma progression à zéro</button>`;

  zone.querySelectorAll('[data-pq]').forEach(b => b.onclick = () => { REV.paquet = b.dataset.pq; REV.vue = 'accueil'; vueRevisions(); });
  zone.querySelectorAll('[data-go]').forEach(b => b.onclick = () => {
    const g = b.dataset.go; REV.module = '';
    if (g === 'erreurs') { REV.vue = 'quiz'; REV.session = revNouveauQuiz(p, e, '', true); }
    else { REV.vue = g; REV.session = g === 'quiz' ? revNouveauQuiz(p, e, '') : g === 'cartes' ? revNouvellesCartes(p, e, '') : null; }
    vueRevisions(); window.scrollTo(0, 0);
  });
  zone.querySelectorAll('[data-mc]').forEach(b => b.onclick = () => { REV.vue = 'cartes'; REV.module = b.dataset.mc; REV.session = revNouvellesCartes(p, e, REV.module); vueRevisions(); window.scrollTo(0, 0); });
  zone.querySelectorAll('[data-mq]').forEach(b => b.onclick = () => { REV.vue = 'quiz'; REV.module = b.dataset.mq; REV.session = revNouveauQuiz(p, e, REV.module); vueRevisions(); window.scrollTo(0, 0); });
  zone.querySelectorAll('[data-mf]').forEach(b => b.onclick = () => { REV.vue = 'fiche'; REV.module = b.dataset.mf; vueRevisions(); window.scrollTo(0, 0); });
  $('#rv-ds').onclick = () => {
    rFeuille(`<div class="r-ftete"><b>📅 Date du DS</b><button class="btn sec petit" id="rv-dx">Fermer</button></div>
      <input type="date" id="rv-dd" value="${esc(e.ds)}"><button class="btn plein" id="rv-dok" style="margin-top:12px">Enregistrer</button>`);
    $('#rv-dx').onclick = rFermer;
    $('#rv-dok').onclick = async () => { const v = $('#rv-dd').value; if (!v) return; const x = await revEtat(p.id); x.ds = v; await revSauver(p.id, x); rFermer(); vueRevisions(); };
  };
  $('#rv-raz').onclick = async () => {
    if (!confirm('Remettre toute ta progression à zéro pour cette fiche ?')) return;
    const x = await revEtat(p.id); await revSauver(p.id, {ds: x.ds}); toast('Progression remise à zéro'); vueRevisions();
  };
}

const revRetour = () => `<button class="rv-retour" id="rv-ret">‹ Révisions</button>`;
function revBrancherRetour() { $('#rv-ret').onclick = () => { REV.vue = 'accueil'; REV.session = null; vueRevisions(); window.scrollTo(0, 0); }; }

// ---------- le cours
async function revVueFiche(zone, p, e) {
  const mods = REV.module ? p.modules.filter(m => m.id === REV.module) : p.modules;
  zone.innerHTML = `${revRetour()}
    <div class="cu-filtres">${[['', 'Tout'], ...p.modules.map(m => [m.id, m.court])].map(([k, n]) => `<button class="${k === REV.module ? 'on' : ''}" data-fm="${k}">${esc(n)}</button>`).join('')}</div>
    ${mods.map(m => `<h2 class="rv-h2">${esc(m.titre)}</h2>${m.sections.map(([t, pts]) => `<div class="rv-sec"><h4>${esc(t)}</h4><ul>${pts.map(x => `<li>${x}</li>`).join('')}</ul></div>`).join('')}`).join('')}
    <button class="btn plein" id="rv-f2c" style="margin:16px 0 8px">🃏 Passer aux cartes${REV.module ? ' de ce module' : ''}</button>`;
  revBrancherRetour();
  zone.querySelectorAll('[data-fm]').forEach(b => b.onclick = () => { REV.module = b.dataset.fm; vueRevisions(); window.scrollTo(0, 0); });
  $('#rv-f2c').onclick = () => { REV.vue = 'cartes'; REV.session = revNouvellesCartes(p, e, REV.module); vueRevisions(); window.scrollTo(0, 0); };
  const x = await revEtat(p.id); revCompterJour(x); await revSauver(p.id, x);
}

// ---------- cartes
function revNouvellesCartes(p, e, m) {
  let ids = revDues(p, e, m).sort((a, b) => (e.boites[a] || 0) - (e.boites[b] || 0));
  const libre = !ids.length;
  if (libre) ids = revMelange(p.cartes.map((c, i) => i).filter(i => !m || p.cartes[i][0] === m));
  return {ids: revMelange(ids.slice(0, 20)), k: 0, retourne: false, sues: 0, libre};
}
async function revVueCartes(zone, p, e) {
  const s = REV.session || (REV.session = revNouvellesCartes(p, e, REV.module));
  if (s.k >= s.ids.length) {
    zone.innerHTML = `${revRetour()}<div class="rv-fin"><span>🎉</span><b>Série terminée !</b><p>${s.sues} / ${s.ids.length} cartes sues.${s.libre ? '' : ' Les cartes ratées reviendront demain, les autres plus tard.'}</p>
      <button class="btn plein" id="rv-encore">🃏 Encore une série</button><button class="btn sec plein" id="rv-c2q" style="margin-top:8px">🎯 Faire un quiz</button></div>`;
    revBrancherRetour();
    $('#rv-encore').onclick = async () => { REV.session = revNouvellesCartes(p, await revEtat(p.id), REV.module); vueRevisions(); };
    $('#rv-c2q').onclick = async () => { REV.vue = 'quiz'; REV.session = revNouveauQuiz(p, await revEtat(p.id), REV.module); vueRevisions(); };
    return;
  }
  const i = s.ids[s.k], c = p.cartes[i], m = p.modules.find(x => x.id === c[0]), boite = e.boites[i] || 0;
  zone.innerHTML = `${revRetour()}
    <div class="rv-prog"><span>${s.k + 1} / ${s.ids.length}</span><div class="rv-barre petit"><i style="width:${100 * s.k / s.ids.length}%"></i></div></div>
    ${s.libre && s.k === 0 ? '<p class="note" style="margin:0 2px 8px">Toutes tes cartes sont à jour : série libre pour t\'entraîner en plus.</p>' : ''}
    <button class="rv-carte${s.retourne ? ' ret' : ''}" id="rv-carte">
      <small>${esc(m ? m.court : '')} · ${boite ? 'boîte ' + boite + '/5' : 'nouvelle'}</small>
      <b>${esc(c[1])}</b>
      ${s.retourne ? `<div class="rv-rep">${esc(c[2])}</div>` : '<em>Touche pour voir la réponse</em>'}
    </button>
    ${s.retourne ? `<div class="rv-choix"><button class="rv-non" id="rv-non">✗ À revoir</button><button class="rv-oui" id="rv-oui">✓ Je savais</button></div>` : ''}`;
  revBrancherRetour();
  $('#rv-carte').onclick = () => { s.retourne = !s.retourne; vueRevisions(); };
  const noter = async ok => {
    const x = await revEtat(p.id);
    x.boites[i] = ok ? Math.min(5, (x.boites[i] || 0) + 1) : 1; x.revu[i] = Date.now();
    revCompterJour(x); await revSauver(p.id, x);
    if (ok) s.sues++;
    s.k++; s.retourne = false; vueRevisions();
  };
  if ($('#rv-oui')) { $('#rv-oui').onclick = () => noter(true); $('#rv-non').onclick = () => noter(false); }
}

// ---------- quiz
function revNouveauQuiz(p, e, m, erreurs) {
  let ids = p.qcm.map((q, i) => i).filter(i => !m || p.qcm[i][0] === m);
  if (erreurs) ids = ids.filter(i => e.qerr[i]);
  ids = revMelange(ids).slice(0, erreurs ? 15 : 10);
  return {ids, k: 0, rep: {}, choix: Object.fromEntries(ids.map(i => [i, revMelange([p.qcm[i][2], ...p.qcm[i][3]])])), erreurs: !!erreurs, fini: false};
}
async function revVueQuiz(zone, p, e) {
  const s = REV.session || (REV.session = revNouveauQuiz(p, e, REV.module));
  if (!s.ids.length) { REV.vue = 'accueil'; return vueRevisions(); }
  if (s.fini) {
    const bons = s.ids.filter(i => s.rep[i] === p.qcm[i][2]).length, pct = bons / s.ids.length;
    zone.innerHTML = `${revRetour()}
      <div class="rv-fin"><span>${pct >= .8 ? '🏆' : pct >= .5 ? '👍' : '💪'}</span><b>${bons} / ${s.ids.length}</b>
        <p>${pct >= .8 ? 'Excellent, tu maîtrises !' : pct >= .5 ? 'Pas mal, encore un effort.' : 'Relis le cours et retente.'}${s.ids.length - bons ? ' Les questions ratées sont dans « Mes erreurs ».' : ''}</p></div>
      ${s.ids.map((i, k) => { const q = p.qcm[i], ok = s.rep[i] === q[2];
        return `<div class="rv-corr ${ok ? 'ok' : 'ko'}"><b>${k + 1}. ${esc(q[1])}</b>${ok ? `<small>✅ ${esc(q[2])}</small>` : `<small>❌ Ta réponse : ${esc(s.rep[i])}<br>✅ ${esc(q[2])}</small>`}<em>${esc(q[4])}</em></div>`; }).join('')}
      <button class="btn plein" id="rv-rq" style="margin:14px 0 8px">🎯 Nouveau quiz</button>`;
    revBrancherRetour();
    $('#rv-rq').onclick = async () => { REV.session = revNouveauQuiz(p, await revEtat(p.id), REV.module); vueRevisions(); window.scrollTo(0, 0); };
    return;
  }
  const i = s.ids[s.k], q = p.qcm[i], m = p.modules.find(x => x.id === q[0]), rep = s.rep[i];
  zone.innerHTML = `${revRetour()}
    <div class="rv-prog"><span>${s.erreurs ? '⚡ ' : ''}${s.k + 1} / ${s.ids.length}</span><div class="rv-barre petit"><i style="width:${100 * s.k / s.ids.length}%"></i></div></div>
    <div class="cg-q rv-q"><small class="rv-qm">${esc(m ? m.court : '')}</small><b>${esc(q[1])}</b>
      <div class="cg-choix">${s.choix[i].map(c => `<button data-c="${esc(c)}" class="${rep ? (c === q[2] ? 'bon' : c === rep ? 'faux' : 'eteint') : ''}" ${rep ? 'disabled' : ''}>${esc(c)}</button>`).join('')}</div>
      ${rep ? `<small class="cg-expl">${rep === q[2] ? '✅ Bonne réponse !' : '❌ Raté.'} ${esc(q[4])}</small>` : ''}</div>
    ${rep ? `<button class="btn plein" id="rv-suiv">${s.k + 1 < s.ids.length ? 'Question suivante ›' : 'Voir mon score'}</button>` : ''}`;
  revBrancherRetour();
  zone.querySelectorAll('[data-c]').forEach(b => b.onclick = async () => {
    if (s.rep[i]) return;
    s.rep[i] = b.dataset.c;
    const x = await revEtat(p.id);
    if (b.dataset.c === q[2]) { x.qok[i] = (x.qok[i] || 0) + 1; delete x.qerr[i]; } else x.qerr[i] = (x.qerr[i] || 0) + 1;
    revCompterJour(x); await revSauver(p.id, x);
    vueRevisions();
  });
  if ($('#rv-suiv')) $('#rv-suiv').onclick = async () => {
    if (s.k + 1 < s.ids.length) { s.k++; return vueRevisions(); }
    s.fini = true;
    const x = await revEtat(p.id), bons = s.ids.filter(j => s.rep[j] === p.qcm[j][2]).length;
    x.scores = [...x.scores, {d: Date.now(), s: bons, t: s.ids.length}].slice(-50);
    await revSauver(p.id, x); vueRevisions(); window.scrollTo(0, 0);
  };
}
