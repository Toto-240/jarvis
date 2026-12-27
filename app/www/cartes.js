/* Jarvis — Carte : feuille de scores des jeux de cartes (Barbu, Tarot, Belote, Flip 7, Uno…).
   On dit ce qui s'est passé à chaque donne, les points sont calculés avec les règles du jeu (cartes_regles.js).
   Clés : cartes_joueurs [{id, nom}], cartes_parties [{id, v:2, jeu, date, joueurs:[id], cols:[[id…]], manches:[[pts]], det:[…],
   sens, cible, paquet, bareme, finie, fin, gagnants}]. Chargé avant app.js. */

const CA_JEUX = [
  {nom: 'Barbu', ico: '🧔', sens: 'plus', cible: null, min: 3, max: 6},
  {nom: 'Tarot', ico: '🃏', sens: 'plus', cible: null, min: 3, max: 5},
  {nom: 'Belote', ico: '♥️', sens: 'plus', cible: 1000, min: 2, max: 4, equipes: true},
  {nom: 'Flip 7', ico: '7️⃣', sens: 'plus', cible: 200, min: 2},
  {nom: 'Uno', ico: '🟥', sens: 'plus', cible: 500, min: 2},
  {nom: 'Skyjo', ico: '🟦', sens: 'moins', cible: 100, min: 2},
  {nom: 'Rami', ico: '♠️', sens: 'moins', cible: null, min: 2},
  {nom: 'Président', ico: '👑', sens: 'plus', cible: null, min: 3},
];
const caIco = jeu => (CA_JEUX.find(j => j.nom === jeu) || {ico: '🎴'}).ico;
const caId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const caJoueurs = () => Stock.lire('cartes_joueurs', []);
const caParties = () => Stock.lire('cartes_parties', []);
const caNomJ = (joueurs, id) => (joueurs.find(j => j.id === id) || {nom: '?'}).nom;
const caFmt = n => (Math.round(n * 100) / 100).toLocaleString('fr-FR');
const caDate = t => new Date(t).toLocaleDateString('fr-FR', {weekday: 'short', day: 'numeric', month: 'short'});
// colonnes du tableau : un joueur, ou une équipe à la belote
function caPrep(p, joueurs) {
  if (!p.cols) p.cols = p.joueurs.map(id => [id]);
  p.det = p.det || [];
  p.nomsCols = p.cols.map(c => c.map(id => caNomJ(joueurs, id)).join(' & '));
  return p;
}
const caTotaux = p => p.cols.map((_, i) => p.manches.reduce((s, m) => s + (Number(m[i]) || 0), 0));
function caClassement(p) {
  const t = caTotaux(p);
  return t.map((v, i) => i).sort((a, b) => p.sens === 'moins' ? t[a] - t[b] : t[b] - t[a]);
}
function caGagnants(p) {
  if (!p.manches.length) return [];
  const t = caTotaux(p), meilleur = p.sens === 'moins' ? Math.min(...t) : Math.max(...t);
  return p.cols.filter((_, i) => t[i] === meilleur).flat();
}
// la partie est-elle arrivée au bout (score à atteindre, toutes les donnes du Barbu…) ?
function caFinAtteinte(p) {
  const R = caRegle(p);
  if (R.fin) return R.fin(p);
  return !!(p.cible && caTotaux(p).some(t => t >= p.cible));
}

let CA_FILTRE = '';

async function vueCartes(arg) {
  if (arg) return caVuePartie(arg);
  const zone = $('#vue');
  const joueurs = await caJoueurs();
  const parties = (await caParties()).sort((a, b) => b.date - a.date).map(p => caPrep(p, joueurs));
  const enCours = parties.filter(p => !p.finie);
  const finies = parties.filter(p => p.finie && (!CA_FILTRE || p.jeu === CA_FILTRE));
  const jeuxJoues = [...new Set(parties.filter(p => p.finie).map(p => p.jeu))];
  const stats = joueurs.map(j => {
    const ps = parties.filter(p => p.finie && p.joueurs.includes(j.id) && (!CA_FILTRE || p.jeu === CA_FILTRE));
    return {j, n: ps.length, v: ps.filter(p => (p.gagnants || caGagnants(p)).includes(j.id)).length};
  }).sort((a, b) => b.v - a.v || b.n - a.n || a.j.nom.localeCompare(b.j.nom));
  const ligne = p => {
    const g = p.gagnants || caGagnants(p);
    return `<button class="ca-partie" data-p="${esc(p.id)}"><span class="ca-pico">${caIco(p.jeu)}</span>
      <span class="ca-ptxt"><b>${esc(p.jeu)}</b><small>${esc(caDate(p.date))} · ${p.manches.length} manche${p.manches.length > 1 ? 's' : ''} · ${esc(p.nomsCols.join(', '))}</small></span>
      ${p.finie ? `<span class="ca-gagne">🏆 ${esc(g.map(id => caNomJ(joueurs, id)).join(' et ') || '—')}</span>` : '<span class="ca-encours">En cours</span>'}</button>`;
  };
  zone.innerHTML = `
    <button class="ca-nouvelle" id="ca-new"><span>🎴</span><b>Nouvelle partie</b><small>Barbu, Tarot, Belote, Flip 7, Uno… les points se calculent tout seuls</small></button>
    ${enCours.length ? `<h3 class="ca-h">En cours</h3><div class="ca-liste">${enCours.map(ligne).join('')}</div>` : ''}
    <h3 class="ca-h">Joueurs <button class="ca-lien" id="ca-joueurs">Gérer</button></h3>
    ${stats.length ? `<div class="ca-stats">${stats.map((s, i) => `<div class="ca-stat"><span>${i === 0 && s.v ? '🥇' : i === 1 && s.v ? '🥈' : i === 2 && s.v ? '🥉' : '👤'}</span>
        <b>${esc(s.j.nom)}</b><small>${s.v} victoire${s.v > 1 ? 's' : ''} · ${s.n} partie${s.n > 1 ? 's' : ''}</small></div>`).join('')}</div>`
      : '<div class="carte vide">Ajoute les joueurs en créant ta première partie.</div>'}
    <h3 class="ca-h">Historique</h3>
    ${jeuxJoues.length > 1 ? `<div class="ca-filtres"><button class="${CA_FILTRE ? '' : 'on'}" data-f="">Tous</button>${jeuxJoues.map(j => `<button class="${CA_FILTRE === j ? 'on' : ''}" data-f="${esc(j)}">${caIco(j)} ${esc(j)}</button>`).join('')}</div>` : ''}
    ${finies.length ? `<div class="ca-liste">${finies.map(ligne).join('')}</div>` : '<div class="carte vide">Les parties terminées s\'afficheront ici.</div>'}`;
  $('#ca-new').onclick = () => caFeuilleNouvelle();
  $('#ca-joueurs').onclick = () => caFeuilleJoueurs();
  zone.querySelectorAll('[data-p]').forEach(b => b.onclick = () => aller('#cartes/' + b.dataset.p));
  zone.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { CA_FILTRE = b.dataset.f; vueCartes(); });
}

// ---------- nouvelle partie
async function caFeuilleNouvelle() {
  let joueurs = await caJoueurs();
  const parties = (await caParties()).sort((a, b) => b.date - a.date);
  const derniere = parties[0];
  let jeu = derniere ? derniere.jeu : 'Barbu';
  let choisis = derniere ? derniere.joueurs.filter(id => joueurs.some(j => j.id === id)) : [];
  const defaut = n => CA_JEUX.find(j => j.nom === n) || {sens: 'plus', cible: null, min: 2};
  const prec = n => parties.find(p => p.jeu === n);
  let sens = defaut(jeu).sens, cible = (prec(jeu) && prec(jeu).v === 2 ? prec(jeu).cible : defaut(jeu).cible), paquet = (prec(jeu) && prec(jeu).paquet) || 32;
  const autres = [...new Set(parties.map(p => p.jeu))].filter(n => !CA_JEUX.some(j => j.nom === n));
  rFeuille(`<div class="r-ftete"><b>🎴 Nouvelle partie</b><button class="btn sec petit" onclick="rFermer()">Annuler</button></div>
    <div class="ca-f" id="ca-nf"></div>`);
  const dessiner = () => {
    const J = CA_JEUX.find(j => j.nom === jeu), regle = !!J;
    $('#ca-nf').innerHTML = `
      <label>Jeu</label><div class="ca-chips" id="ca-jeux">${[...CA_JEUX.map(j => j.nom), ...autres].map(n => `<button class="${n === jeu ? 'on' : ''}" data-j="${esc(n)}">${caIco(n)} ${esc(n)}</button>`).join('')}</div>
      <input id="ca-autre" class="ca-in" placeholder="Autre jeu : tape son nom (points à la main)" autocomplete="off" value="${regle || autres.includes(jeu) ? '' : esc(jeu)}">
      ${regle ? '<small class="ca-doux">✨ Les points sont calculés avec les règles du jeu</small>' : ''}
      <label>Joueurs <small>${choisis.length ? `(${choisis.length} · dans l'ordre où vous êtes assis)` : ''}</small></label>
      <div class="ca-chips">${joueurs.length ? joueurs.map(j => `<button class="${choisis.includes(j.id) ? 'on' : ''}" data-id="${esc(j.id)}">${choisis.includes(j.id) ? (choisis.indexOf(j.id) + 1) + '. ' : ''}${esc(j.nom)}</button>`).join('')
        : '<small class="ca-doux">Aucun joueur pour l\'instant : ajoute-les ci-dessous.</small>'}</div>
      <div class="ca-ajout"><input id="ca-nomj" class="ca-in" placeholder="Nouveau joueur" autocomplete="off"><button class="btn" id="ca-addj">Ajouter</button></div>
      ${J && J.equipes && choisis.length === 4 ? `<small class="ca-doux">Équipes : <b>${esc(caNomJ(joueurs, choisis[0]))} & ${esc(caNomJ(joueurs, choisis[2]))}</b> contre <b>${esc(caNomJ(joueurs, choisis[1]))} & ${esc(caNomJ(joueurs, choisis[3]))}</b> (1 et 3 contre 2 et 4)</small>` : ''}
      ${jeu === 'Barbu' ? `<label>Jeu de cartes</label><div class="ca-seg"><button data-pq="32" class="${paquet === 32 ? 'on' : ''}">32 cartes</button><button data-pq="52" class="${paquet === 52 ? 'on' : ''}">52 cartes</button></div>` : ''}
      ${regle ? '' : `<label>Qui gagne ?</label><div class="ca-seg"><button data-s="plus" class="${sens === 'plus' ? 'on' : ''}">Le plus de points</button><button data-s="moins" class="${sens === 'moins' ? 'on' : ''}">Le moins de points</button></div>`}
      ${!regle || J.cible ? `<label>Score de fin <small>${jeu === 'Skyjo' ? '(dès qu\'un joueur l\'atteint)' : '(laisser vide si aucun)'}</small></label>
        <input id="ca-cible" class="ca-in" inputmode="numeric" placeholder="ex. 200" value="${cible || ''}">` : ''}
      <button class="btn ca-go" id="ca-go">Commencer</button>`;
    document.querySelectorAll('#ca-jeux [data-j]').forEach(b => b.onclick = () => {
      jeu = b.dataset.j; const d = defaut(jeu), pr = prec(jeu);
      sens = pr && !CA_JEUX.some(j => j.nom === jeu) ? pr.sens : d.sens;
      cible = pr && pr.v === 2 ? pr.cible : d.cible; paquet = (pr && pr.paquet) || 32; dessiner();
    });
    $('#ca-autre').oninput = e => { const v = e.target.value.trim(); if (v) { jeu = v; sens = 'plus'; document.querySelectorAll('#ca-jeux button').forEach(b => b.classList.remove('on')); } };
    $('#ca-autre').onchange = () => { if ($('#ca-autre').value.trim()) dessiner(); };
    document.querySelectorAll('#ca-nf [data-id]').forEach(b => b.onclick = () => {
      const id = b.dataset.id; choisis = choisis.includes(id) ? choisis.filter(x => x !== id) : [...choisis, id]; dessiner();
    });
    document.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { sens = b.dataset.s; dessiner(); });
    document.querySelectorAll('[data-pq]').forEach(b => b.onclick = () => { paquet = +b.dataset.pq; dessiner(); });
    if ($('#ca-cible')) $('#ca-cible').oninput = e => { cible = parseInt(e.target.value, 10) || null; };
    const ajouter = async () => {
      const nom = $('#ca-nomj').value.trim().slice(0, 24);
      if (!nom) return;
      let j = joueurs.find(x => x.nom.toLowerCase() === nom.toLowerCase());
      if (!j) { j = {id: caId(), nom}; joueurs.push(j); await Stock.ecrire('cartes_joueurs', joueurs); }
      if (!choisis.includes(j.id)) choisis.push(j.id);
      dessiner(); $('#ca-nomj').focus();
    };
    $('#ca-addj').onclick = ajouter;
    $('#ca-nomj').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); ajouter(); } };
    $('#ca-go').onclick = async () => {
      if ($('#ca-nomj').value.trim()) await ajouter();
      const J2 = CA_JEUX.find(j => j.nom === jeu);
      if (choisis.length < ((J2 && J2.min) || 2)) return toast(`Il faut au moins ${(J2 && J2.min) || 2} joueurs`, true);
      if (J2 && J2.max && choisis.length > J2.max) return toast(`${jeu} : ${J2.max} joueurs au maximum`, true);
      if (J2 && J2.equipes && choisis.length === 3) return toast('Belote : 2 joueurs, ou 4 pour 2 équipes', true);
      const cols = J2 && J2.equipes && choisis.length === 4 ? [[choisis[0], choisis[2]], [choisis[1], choisis[3]]] : choisis.map(id => [id]);
      const p = {id: caId(), v: 2, jeu: (jeu || 'Partie').slice(0, 30), date: Date.now(), joueurs: choisis, cols, manches: [], det: [],
        sens: J2 ? J2.sens : sens, cible: cible || null, finie: false};
      if (jeu === 'Barbu') { p.paquet = paquet; const pr = prec('Barbu'); if (pr && pr.bareme) p.bareme = Object.assign({}, pr.bareme); }
      const toutes = await caParties(); toutes.push(p); await Stock.ecrire('cartes_parties', toutes);
      rFermer(); aller('#cartes/' + p.id);
    };
  };
  dessiner();
}

// ---------- gérer les joueurs
async function caFeuilleJoueurs() {
  const joueurs = await caJoueurs();
  const parties = await caParties();
  rFeuille(`<div class="r-ftete"><b>👥 Joueurs</b><button class="btn sec petit" onclick="rFermer()">Fermer</button></div>
    <div class="ca-f">${joueurs.length ? joueurs.map(j => `<div class="ca-jl"><b>${esc(j.nom)}</b>
      <button class="btn sec petit" data-ren="${esc(j.id)}">Renommer</button><button class="btn sec petit ca-rouge" data-sup="${esc(j.id)}">Supprimer</button></div>`).join('')
      : '<div class="carte vide">Aucun joueur.</div>'}
      <div class="ca-ajout"><input id="ca-nomj2" class="ca-in" placeholder="Nouveau joueur" autocomplete="off"><button class="btn" id="ca-addj2">Ajouter</button></div></div>`);
  const fin = async () => { await Stock.ecrire('cartes_joueurs', joueurs); caFeuilleJoueurs(); if (location.hash === '#cartes') vueCartes(); };
  document.querySelectorAll('[data-ren]').forEach(b => b.onclick = async () => {
    const j = joueurs.find(x => x.id === b.dataset.ren);
    const nom = (prompt('Nouveau nom :', j.nom) || '').trim().slice(0, 24);
    if (nom) { j.nom = nom; await fin(); }
  });
  document.querySelectorAll('[data-sup]').forEach(b => b.onclick = async () => {
    const j = joueurs.find(x => x.id === b.dataset.sup);
    if (parties.some(p => p.joueurs.includes(j.id))) return toast(`${j.nom} est dans des parties enregistrées : renomme-le plutôt`, true);
    if (!confirm(`Supprimer ${j.nom} ?`)) return;
    joueurs.splice(joueurs.indexOf(j), 1); await fin();
  });
  $('#ca-addj2').onclick = async () => {
    const nom = $('#ca-nomj2').value.trim().slice(0, 24);
    if (!nom || joueurs.some(x => x.nom.toLowerCase() === nom.toLowerCase())) return;
    joueurs.push({id: caId(), nom}); await fin();
  };
}

// ---------- saisie d'une donne avec les règles du jeu
function caSaisie(p, k, sauver, apres) {
  const nouvelle = k == null, kk = nouvelle ? p.manches.length : k;
  let libre = !nouvelle && (!p.det[k] || p.det[k].libre) ? true : false;
  if (caRegle(p) === REGLE_LIBRE) libre = true;
  const ctx = {p, n: p.cols.length, noms: p.nomsCols, k: kk};
  let R = libre ? REGLE_LIBRE : caRegle(p);
  let S = R.etat0(ctx, nouvelle ? null : p.det[k], nouvelle ? null : p.manches[k]);
  rFeuille(`<div class="r-ftete"><b>${nouvelle ? `${caIco(p.jeu)} Donne ${kk + 1}` : `Corriger la donne ${kk + 1}`}</b><button class="btn sec petit" onclick="rFermer()">Annuler</button></div>
    <div class="ca-f"><div id="cr-corps"></div>
      <div class="cr-apercu" id="cr-apercu"></div>
      <button class="btn ca-go" id="cr-ok">${nouvelle ? 'Ajouter la donne' : 'Enregistrer'}</button>
      ${caRegle(p) !== REGLE_LIBRE ? `<button class="ca-lien cr-bascule" id="cr-libre">${libre ? '✨ Revenir au calcul automatique' : '✏️ Taper les points à la main pour cette donne'}</button>` : ''}
      ${nouvelle ? '' : '<button class="btn sec ca-rouge ca-go" id="cr-sup">Supprimer cette donne</button>'}</div>`);
  const apercu = () => {
    const e = R.erreur(S, ctx), el = $('#cr-apercu');
    if (e) { el.innerHTML = `<span class="cr-manque">${esc(e)}</span>`; return; }
    const suivi = {}; caRecalculerJusqua(p, kk, suivi);
    const pts = R.calc(JSON.parse(JSON.stringify(S)), ctx, suivi);
    el.innerHTML = p.nomsCols.map((n, i) => `<span class="${pts[i] < 0 ? 'neg' : pts[i] > 0 ? 'pos' : ''}"><small>${esc(n)}</small><b>${pts[i] > 0 ? '+' : ''}${caFmt(pts[i])}</b></span>`).join('');
    if ($('#cr-tarot') && R === REGLE_TAROT) { const r = tarotDonne(S); $('#cr-tarot').textContent = S.points === '' ? '' : r.reussi ? `Réussi de ${crFmt(r.ecart)}` : `Chuté de ${crFmt(r.ecart)}`; $('#cr-tarot').className = r.reussi ? 'ok' : 'rate'; }
    if ($('#cr-belote') && S.points !== '') $('#cr-belote').textContent = `l'autre équipe : ${162 - crNum(S.points)}`;
  };
  const dessiner = () => {
    $('#cr-corps').innerHTML = R.rendu(S, ctx);
    $('#cr-corps').querySelectorAll('[data-a]').forEach(b => b.onclick = () => {
      if (b.dataset.a === 'signe') {
        const c = $('#cr-corps').querySelector(`input[data-in="${b.dataset.c}"][data-i="${b.dataset.i}"]`); const v = c.value.trim();
        c.value = v.startsWith('-') ? v.slice(1) : '-' + v; c.dispatchEvent(new Event('input')); return;
      }
      if (R.action(S, b.dataset.a, crVal(b.dataset.v), ctx, b.dataset.i == null ? null : +b.dataset.i)) dessiner();
    });
    $('#cr-corps').querySelectorAll('[data-in]').forEach(c => {
      const maj = () => {
        const cle = c.dataset.in, i = c.dataset.i;
        const v = c.type === 'checkbox' ? c.checked : c.value;
        if (i != null && Array.isArray(S[cle])) S[cle][+i] = v; else S[cle] = v;
        if (c.type === 'checkbox') dessiner(); else {
          apercu();
          const sous = $('#cr-corps').querySelector(`[data-sous="${i}"]`); if (sous && R === REGLE_UNO) sous.textContent = unoMain(S, +i) + ' pts';
        }
      };
      c.oninput = maj; c.onchange = maj;
    });
    const champs = [...$('#cr-corps').querySelectorAll('input.ca-in')];
    champs.forEach((c, i) => c.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); if (champs[i + 1]) champs[i + 1].focus(); else c.blur(); } });
    apercu();
  };
  dessiner();
  $('#cr-ok').onclick = async () => {
    const e = R.erreur(S, ctx);
    if (e) return toast(e, true);
    const det = JSON.parse(JSON.stringify(S)); if (R === REGLE_LIBRE) det.libre = true;
    if (nouvelle) { p.manches.push([]); p.det.push(det); } else p.det[k] = det;
    caRecalculer(p);
    await sauver(); rFermer(); apres(nouvelle);
  };
  if ($('#cr-libre')) $('#cr-libre').onclick = () => {
    libre = !libre; R = libre ? REGLE_LIBRE : caRegle(p);
    S = libre ? REGLE_LIBRE.etat0(ctx, null, nouvelle ? null : p.manches[k]) : R.etat0(ctx, nouvelle || !p.det[k] || p.det[k].libre ? null : p.det[k]);
    $('#cr-libre').textContent = libre ? '✨ Revenir au calcul automatique' : '✏️ Taper les points à la main pour cette donne';
    dessiner();
  };
  if ($('#cr-sup')) $('#cr-sup').onclick = async () => { p.manches.splice(k, 1); p.det.splice(k, 1); caRecalculer(p); await sauver(); rFermer(); apres(false); };
}
// suivi (réserve de la belote…) des donnes avant la donne k
function caRecalculerJusqua(p, k, suivi) {
  const R = caRegle(p);
  for (let i = 0; i < k; i++) { const d = p.det[i]; if (d) (d.libre ? REGLE_LIBRE : R).calc(d, {p, n: p.cols.length, noms: p.nomsCols, k: i}, suivi); }
}

// ---------- barème du Barbu (modifiable selon vos règles)
function caFeuilleBareme(p, sauver, apres) {
  const B = Object.assign({}, BARBU_BAREME, p.bareme);
  rFeuille(`<div class="r-ftete"><b>⚙️ Barème du Barbu</b><button class="btn sec petit" onclick="rFermer()">Annuler</button></div>
    <div class="ca-f"><small class="ca-doux">Mets les points de vos règles à vous : ils serviront aussi pour les prochaines parties.</small>
      ${Object.keys(BARBU_BAREME).map(c => `<div class="cr-l"><span>${BARBU_NOMS_BAREME[c]}</span><input class="ca-in cr-bar" data-b="${c}" inputmode="decimal" value="${B[c]}"></div>`).join('')}
      <button class="btn ca-go" id="cr-bok">Enregistrer et recalculer</button>
      <button class="ca-lien cr-bascule" id="cr-bdef">Remettre le barème par défaut</button></div>`);
  $('#cr-bok').onclick = async () => {
    const nb = {}; document.querySelectorAll('[data-b]').forEach(c => { nb[c.dataset.b] = crNum(c.value); });
    p.bareme = nb; caRecalculer(p); await sauver(); rFermer(); apres();
  };
  $('#cr-bdef').onclick = () => document.querySelectorAll('[data-b]').forEach(c => { c.value = BARBU_BAREME[c.dataset.b]; });
}

// ---------- une partie : le tableau des scores
async function caVuePartie(id) {
  const zone = $('#vue');
  const joueurs = await caJoueurs();
  const toutes = await caParties();
  const p = toutes.find(x => x.id === id);
  if (!p) { zone.innerHTML = '<div class="carte vide">Partie introuvable.</div>'; return; }
  caPrep(p, joueurs);
  const R = caRegle(p);
  $('#titre').textContent = `${caIco(p.jeu)} ${p.jeu}`;
  const sauver = async () => { const q = Object.assign({}, p); delete q.nomsCols; toutes[toutes.indexOf(p)] = p; await Stock.ecrire('cartes_parties', toutes.map(x => { const y = Object.assign({}, x); delete y.nomsCols; return y; })); };
  const totaux = caTotaux(p), classe = caClassement(p), rangDe = i => classe.indexOf(i);
  const gagnants = p.finie ? (p.gagnants || caGagnants(p)) : [];
  const fini = !p.finie && p.manches.length && caFinAtteinte(p);
  const noms = p.nomsCols;
  const etiq = k => { const d = p.det[k]; if (!d || d.libre) return ''; try { return (R.etiquette(d, {p, n: p.cols.length, noms, k}) || ''); } catch (e) { return ''; } };
  zone.innerHTML = `
    <div class="ca-info"><span>${esc(caDate(p.date))}</span><span>${p.sens === 'moins' ? '⬇️ Le moins de points gagne' : '⬆️ Le plus de points gagne'}</span>${p.cible && !R.fin ? `<span>🎯 ${caFmt(p.cible)}</span>` : ''}
      ${R !== REGLE_LIBRE ? '<button class="ca-regles" id="ca-regles">📖 Règles de calcul</button>' : ''}</div>
    ${R.progres && !p.finie ? `<div class="ca-progres">${esc(R.progres(p))}</div>` : ''}
    ${p.finie ? `<div class="ca-fin">🏆 <b>${esc(gagnants.map(g => caNomJ(joueurs, g)).join(' et '))}</b> ${gagnants.length > 1 ? 'gagnent' : 'gagne'} !</div>`
      : fini ? `<div class="ca-fin ca-alerte">🏁 La partie est arrivée au bout : tu peux la terminer.</div>` : ''}
    <div class="ca-tabwrap"><table class="ca-tab">
      <thead><tr><th class="ca-n">#</th>${noms.map((n, i) => `<th class="${p.manches.length && rangDe(i) === 0 ? 'ca-tete-1' : ''}">${esc(n)}</th>`).join('')}</tr></thead>
      <tbody>${p.manches.map((m, k) => { const e = etiq(k); return `<tr data-m="${k}"><td class="ca-n">${k + 1}${e ? `<small>${esc(e)}</small>` : ''}</td>${p.cols.map((_, i) => {
        const v = Number(m[i]) || 0; return `<td class="${v < 0 ? 'neg' : ''}">${caFmt(v)}</td>`; }).join('')}</tr>`; }).join('')
        || `<tr><td class="ca-vide" colspan="${p.cols.length + 1}">Aucune donne : touche « ＋ Donne » après chaque donne.</td></tr>`}</tbody>
      <tfoot><tr><td class="ca-n">Σ</td>${totaux.map((t, i) => `<td class="${p.manches.length && rangDe(i) === 0 ? 'ca-1' : ''}">${caFmt(t)}</td>`).join('')}</tr>
        ${p.manches.length ? `<tr class="ca-rangs"><td class="ca-n"></td>${p.cols.map((_, i) => `<td>${['🥇', '🥈', '🥉'][rangDe(i)] || (rangDe(i) + 1) + 'e'}</td>`).join('')}</tr>` : ''}</tfoot>
    </table></div>
    ${p.finie ? '' : '<button class="btn ca-manche" id="ca-plus">＋ Donne</button>'}
    <div class="ca-actions">
      ${p.finie ? '<button class="btn sec" id="ca-rouvrir">↩️ Reprendre la partie</button>' : `<button class="btn sec" id="ca-finir"${p.manches.length ? '' : ' disabled'}>🏁 Terminer la partie</button>`}
      ${p.jeu === 'Barbu' && R !== REGLE_LIBRE ? '<button class="btn sec" id="ca-bareme">⚙️ Barème du Barbu</button>' : ''}
      <button class="btn sec" id="ca-rejouer">🔁 Rejouer avec les mêmes</button>
      <button class="btn sec" id="ca-partager">⬆️ Partager les scores</button>
      <button class="btn sec ca-rouge" id="ca-suppr">🗑 Supprimer la partie</button>
    </div>
    ${p.finie ? '' : '<p class="source">Touche une ligne pour la corriger ou la supprimer.</p>'}`;
  const recharger = () => caVuePartie(id);
  if ($('#ca-plus')) $('#ca-plus').onclick = () => caSaisie(p, null, sauver, nouvelle => {
    recharger();
    if (nouvelle && caFinAtteinte(p)) toast(R.fin ? '🏁 Toutes les donnes sont jouées !' : `🎯 ${caFmt(p.cible)} atteint !`);
  });
  if (!p.finie) zone.querySelectorAll('[data-m]').forEach(tr => tr.onclick = () => caSaisie(p, +tr.dataset.m, sauver, recharger));
  if ($('#ca-regles')) $('#ca-regles').onclick = () => rFeuille(`<div class="r-ftete"><b>📖 ${esc(p.jeu)} : calcul des points</b><button class="btn sec petit" onclick="rFermer()">Fermer</button></div>
    <div class="ca-f cr-aide">${R.aide(p)}<small class="ca-doux">Si vos règles sont différentes, dis-le-moi et je les adapte.</small></div>`);
  if ($('#ca-bareme')) $('#ca-bareme').onclick = () => caFeuilleBareme(p, sauver, recharger);
  if ($('#ca-finir')) $('#ca-finir').onclick = async () => {
    p.finie = true; p.fin = Date.now(); p.gagnants = caGagnants(p); await sauver(); recharger();
    toast(`🏆 ${p.gagnants.map(g => caNomJ(joueurs, g)).join(' et ')} ${p.gagnants.length > 1 ? 'gagnent' : 'gagne'} !`);
  };
  if ($('#ca-rouvrir')) $('#ca-rouvrir').onclick = async () => { p.finie = false; delete p.gagnants; await sauver(); recharger(); };
  $('#ca-rejouer').onclick = async () => {
    const n = {id: caId(), v: p.v, jeu: p.jeu, date: Date.now(), joueurs: p.joueurs.slice(), cols: p.cols.map(c => c.slice()), manches: [], det: [],
      sens: p.sens, cible: p.cible, paquet: p.paquet, bareme: p.bareme, finie: false};
    toutes.push(n); await sauver(); aller('#cartes/' + n.id);
  };
  $('#ca-partager').onclick = async () => {
    const texte = [`${caIco(p.jeu)} ${p.jeu} — ${caDate(p.date)}`, ...caClassement(p).map((i, r) => `${['🥇', '🥈', '🥉'][r] || (r + 1) + '.'} ${noms[i]} : ${caFmt(totaux[i])}`),
      `${p.manches.length} donne${p.manches.length > 1 ? 's' : ''}`].join('\n');
    try { if (typeof Share !== 'undefined' && Share) await Share.share({text: texte, title: p.jeu}); else { await navigator.clipboard.writeText(texte); toast('Scores copiés ✓'); } }
    catch (e) { if (!/cancel|annul/i.test(String(e && e.message || e))) { try { await navigator.clipboard.writeText(texte); toast('Scores copiés ✓'); } catch (e2) {} } }
  };
  $('#ca-suppr').onclick = async () => {
    if (!confirm(`Supprimer cette partie de ${p.jeu} ?`)) return;
    toutes.splice(toutes.indexOf(p), 1); await Stock.ecrire('cartes_parties', toutes.map(x => { const y = Object.assign({}, x); delete y.nomsCols; return y; })); aller('#cartes');
  };
}
