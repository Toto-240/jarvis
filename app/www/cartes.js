/* Jarvis — Carte : feuille de scores des jeux de cartes (Barbu, Flip 7, Belote, Uno…).
   Les joueurs sont enregistrés une fois, chaque partie garde ses manches, et l'historique reste sur le téléphone.
   Clés : cartes_joueurs [{id, nom}], cartes_parties [{id, jeu, date, joueurs:[id], manches:[[pts]], sens, cible, finie, fin}].
   Chargé avant app.js. */

const CA_JEUX = [
  {nom: 'Barbu', ico: '🧔', sens: 'plus', cible: null},
  {nom: 'Flip 7', ico: '7️⃣', sens: 'plus', cible: 200},
  {nom: 'Belote', ico: '♥️', sens: 'plus', cible: 1000},
  {nom: 'Tarot', ico: '🃏', sens: 'plus', cible: null},
  {nom: 'Uno', ico: '🟥', sens: 'moins', cible: 500},
  {nom: 'Skyjo', ico: '🟦', sens: 'moins', cible: 100},
  {nom: 'Rami', ico: '♠️', sens: 'moins', cible: null},
  {nom: 'Président', ico: '👑', sens: 'plus', cible: null},
];
const caIco = jeu => (CA_JEUX.find(j => j.nom === jeu) || {ico: '🎴'}).ico;
const caId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const caJoueurs = () => Stock.lire('cartes_joueurs', []);
const caParties = () => Stock.lire('cartes_parties', []);
const caNomJ = (joueurs, id) => (joueurs.find(j => j.id === id) || {nom: '?'}).nom;
const caTotaux = p => p.joueurs.map((_, i) => p.manches.reduce((s, m) => s + (Number(m[i]) || 0), 0));
const caFmt = n => (Math.round(n * 100) / 100).toLocaleString('fr-FR');
// classement : indices des joueurs du meilleur au moins bon
function caClassement(p) {
  const t = caTotaux(p);
  return t.map((v, i) => i).sort((a, b) => p.sens === 'moins' ? t[a] - t[b] : t[b] - t[a]);
}
function caGagnants(p) {
  if (!p.manches.length) return [];
  const t = caTotaux(p), meilleur = p.sens === 'moins' ? Math.min(...t) : Math.max(...t);
  return p.joueurs.filter((_, i) => t[i] === meilleur);
}
const caDate = t => new Date(t).toLocaleDateString('fr-FR', {weekday: 'short', day: 'numeric', month: 'short'});

let CA_FILTRE = '';

async function vueCartes(arg) {
  if (arg) return caVuePartie(arg);
  const zone = $('#vue');
  const joueurs = await caJoueurs();
  const parties = (await caParties()).sort((a, b) => b.date - a.date);
  const enCours = parties.filter(p => !p.finie);
  const finies = parties.filter(p => p.finie && (!CA_FILTRE || p.jeu === CA_FILTRE));
  const jeuxJoues = [...new Set(parties.filter(p => p.finie).map(p => p.jeu))];
  // stats des joueurs : parties jouées et gagnées (parties terminées)
  const stats = joueurs.map(j => {
    const ps = parties.filter(p => p.finie && p.joueurs.includes(j.id) && (!CA_FILTRE || p.jeu === CA_FILTRE));
    return {j, n: ps.length, v: ps.filter(p => (p.gagnants || caGagnants(p)).includes(j.id)).length};
  }).sort((a, b) => b.v - a.v || b.n - a.n || a.j.nom.localeCompare(b.j.nom));
  const ligne = p => {
    const g = p.gagnants || caGagnants(p);
    return `<button class="ca-partie" data-p="${esc(p.id)}"><span class="ca-pico">${caIco(p.jeu)}</span>
      <span class="ca-ptxt"><b>${esc(p.jeu)}</b><small>${esc(caDate(p.date))} · ${p.manches.length} manche${p.manches.length > 1 ? 's' : ''} · ${esc(p.joueurs.map(id => caNomJ(joueurs, id)).join(', '))}</small></span>
      ${p.finie ? `<span class="ca-gagne">🏆 ${esc(g.map(id => caNomJ(joueurs, id)).join(' et ') || '—')}</span>` : '<span class="ca-encours">En cours</span>'}</button>`;
  };
  zone.innerHTML = `
    <button class="ca-nouvelle" id="ca-new"><span>🎴</span><b>Nouvelle partie</b><small>Barbu, Flip 7, Belote, Uno…</small></button>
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

// ---------- nouvelle partie : jeu, joueurs, qui gagne, score à atteindre
async function caFeuilleNouvelle() {
  let joueurs = await caJoueurs();
  const parties = await caParties();
  const derniere = parties.sort((a, b) => b.date - a.date)[0];
  let jeu = derniere ? derniere.jeu : 'Barbu';
  let choisis = derniere ? derniere.joueurs.filter(id => joueurs.some(j => j.id === id)) : [];
  const defaut = n => CA_JEUX.find(j => j.nom === n) || {sens: 'plus', cible: null};
  let sens = derniere && derniere.jeu === jeu ? derniere.sens : defaut(jeu).sens;
  let cible = derniere && derniere.jeu === jeu ? derniere.cible : defaut(jeu).cible;
  const autres = [...new Set(parties.map(p => p.jeu))].filter(n => !CA_JEUX.some(j => j.nom === n));
  rFeuille(`<div class="r-ftete"><b>🎴 Nouvelle partie</b><button class="btn sec petit" onclick="rFermer()">Annuler</button></div>
    <div class="ca-f">
      <label>Jeu</label><div class="ca-chips" id="ca-jeux"></div>
      <input id="ca-autre" class="ca-in" placeholder="Autre jeu : tape son nom" autocomplete="off">
      <label>Joueurs <small id="ca-nbj"></small></label><div class="ca-chips" id="ca-js"></div>
      <div class="ca-ajout"><input id="ca-nomj" class="ca-in" placeholder="Nouveau joueur" autocomplete="off"><button class="btn" id="ca-addj">Ajouter</button></div>
      <label>Qui gagne ?</label>
      <div class="ca-seg"><button data-s="plus">Le plus de points</button><button data-s="moins">Le moins de points</button></div>
      <label>Score à atteindre <small>(fin de partie, laisser vide si aucun)</small></label>
      <input id="ca-cible" class="ca-in" inputmode="numeric" placeholder="ex. 200">
      <button class="btn ca-go" id="ca-go">Commencer</button>
    </div>`);
  const dessiner = () => {
    $('#ca-jeux').innerHTML = [...CA_JEUX.map(j => j.nom), ...autres].map(n => `<button class="${n === jeu ? 'on' : ''}" data-j="${esc(n)}">${caIco(n)} ${esc(n)}</button>`).join('');
    $('#ca-js').innerHTML = joueurs.length ? joueurs.map(j => `<button class="${choisis.includes(j.id) ? 'on' : ''}" data-id="${esc(j.id)}">${choisis.includes(j.id) ? (choisis.indexOf(j.id) + 1) + '. ' : ''}${esc(j.nom)}</button>`).join('')
      : '<small class="ca-doux">Aucun joueur pour l\'instant : ajoute-les ci-dessous.</small>';
    $('#ca-nbj').textContent = choisis.length ? `(${choisis.length} · dans l'ordre où tu les touches)` : '';
    document.querySelectorAll('.ca-seg [data-s]').forEach(b => b.classList.toggle('on', b.dataset.s === sens));
    $('#ca-cible').value = cible || '';
    document.querySelectorAll('#ca-jeux [data-j]').forEach(b => b.onclick = () => {
      jeu = b.dataset.j; $('#ca-autre').value = '';
      const d = defaut(jeu); const prec = parties.find(p => p.jeu === jeu);
      sens = prec ? prec.sens : d.sens; cible = prec ? prec.cible : d.cible; dessiner();
    });
    document.querySelectorAll('#ca-js [data-id]').forEach(b => b.onclick = () => {
      const id = b.dataset.id; choisis = choisis.includes(id) ? choisis.filter(x => x !== id) : [...choisis, id]; dessiner();
    });
  };
  dessiner();
  $('#ca-autre').oninput = e => { if (e.target.value.trim()) { jeu = e.target.value.trim(); document.querySelectorAll('#ca-jeux button').forEach(b => b.classList.remove('on')); } };
  document.querySelectorAll('.ca-seg [data-s]').forEach(b => b.onclick = () => { sens = b.dataset.s; dessiner(); });
  $('#ca-cible').oninput = e => { cible = parseInt(e.target.value, 10) || null; };
  const ajouter = async () => {
    const nom = $('#ca-nomj').value.trim().slice(0, 24);
    if (!nom) return;
    let j = joueurs.find(x => x.nom.toLowerCase() === nom.toLowerCase());
    if (!j) { j = {id: caId(), nom}; joueurs.push(j); await Stock.ecrire('cartes_joueurs', joueurs); }
    if (!choisis.includes(j.id)) choisis.push(j.id);
    $('#ca-nomj').value = ''; dessiner(); $('#ca-nomj').focus();
  };
  $('#ca-addj').onclick = ajouter;
  $('#ca-nomj').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); ajouter(); } };
  $('#ca-go').onclick = async () => {
    if ($('#ca-nomj').value.trim()) await ajouter();
    if (choisis.length < 2) return toast('Choisis au moins 2 joueurs', true);
    const p = {id: caId(), jeu: (jeu || 'Partie').slice(0, 30), date: Date.now(), joueurs: choisis, manches: [], sens, cible: cible || null, finie: false};
    const toutes = await caParties(); toutes.push(p); await Stock.ecrire('cartes_parties', toutes);
    rFermer(); aller('#cartes/' + p.id);
  };
}

// ---------- gérer les joueurs (renommer, supprimer)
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

// ---------- une partie : le tableau des scores
async function caVuePartie(id) {
  const zone = $('#vue');
  const joueurs = await caJoueurs();
  const toutes = await caParties();
  const p = toutes.find(x => x.id === id);
  if (!p) { zone.innerHTML = '<div class="carte vide">Partie introuvable.</div>'; return; }
  $('#titre').textContent = `${caIco(p.jeu)} ${p.jeu}`;
  const sauver = async () => { await Stock.ecrire('cartes_parties', toutes); };
  const totaux = caTotaux(p), classe = caClassement(p), rangDe = i => classe.indexOf(i);
  const gagnants = p.finie ? (p.gagnants || caGagnants(p)) : [];
  const atteint = p.cible && totaux.some(t => t >= p.cible);
  const noms = p.joueurs.map(j => caNomJ(joueurs, j));
  zone.innerHTML = `
    <div class="ca-info"><span>${esc(caDate(p.date))}</span><span>${p.sens === 'moins' ? '⬇️ Le moins de points gagne' : '⬆️ Le plus de points gagne'}</span>${p.cible ? `<span>🎯 ${caFmt(p.cible)}</span>` : ''}</div>
    ${p.finie ? `<div class="ca-fin">🏆 <b>${esc(gagnants.map(g => caNomJ(joueurs, g)).join(' et '))}</b> ${gagnants.length > 1 ? 'gagnent' : 'gagne'} !</div>`
      : atteint ? `<div class="ca-fin ca-alerte">🎯 Score de ${caFmt(p.cible)} atteint : tu peux terminer la partie.</div>` : ''}
    <div class="ca-tabwrap"><table class="ca-tab">
      <thead><tr><th class="ca-n">#</th>${noms.map((n, i) => `<th class="${p.manches.length && rangDe(i) === 0 ? 'ca-tete-1' : ''}">${esc(n)}</th>`).join('')}</tr></thead>
      <tbody>${p.manches.map((m, k) => `<tr data-m="${k}"><td class="ca-n">${k + 1}</td>${p.joueurs.map((_, i) => {
        const v = Number(m[i]) || 0; return `<td class="${v < 0 ? 'neg' : ''}">${m[i] === '' || m[i] == null ? '·' : caFmt(v)}</td>`; }).join('')}</tr>`).join('')
        || `<tr><td class="ca-vide" colspan="${p.joueurs.length + 1}">Aucune manche : touche « + Manche » après chaque donne.</td></tr>`}</tbody>
      <tfoot><tr><td class="ca-n">Σ</td>${totaux.map((t, i) => `<td class="${p.manches.length && rangDe(i) === 0 ? 'ca-1' : ''}">${caFmt(t)}</td>`).join('')}</tr>
        ${p.manches.length ? `<tr class="ca-rangs"><td class="ca-n"></td>${p.joueurs.map((_, i) => `<td>${['🥇', '🥈', '🥉'][rangDe(i)] || (rangDe(i) + 1) + 'e'}</td>`).join('')}</tr>` : ''}</tfoot>
    </table></div>
    ${p.finie ? '' : '<button class="btn ca-manche" id="ca-plus">＋ Manche</button>'}
    <div class="ca-actions">
      ${p.finie ? '<button class="btn sec" id="ca-rouvrir">↩️ Reprendre la partie</button>' : `<button class="btn sec" id="ca-finir"${p.manches.length ? '' : ' disabled'}>🏁 Terminer la partie</button>`}
      <button class="btn sec" id="ca-rejouer">🔁 Rejouer avec les mêmes</button>
      <button class="btn sec" id="ca-partager">⬆️ Partager les scores</button>
      <button class="btn sec ca-rouge" id="ca-suppr">🗑 Supprimer la partie</button>
    </div>
    ${p.finie ? '' : '<p class="source">Touche une ligne pour la corriger ou la supprimer.</p>'}`;
  // saisie d'une manche (nouvelle ou correction)
  const saisir = k => {
    const m = k == null ? p.joueurs.map(() => '') : p.manches[k].slice();
    rFeuille(`<div class="r-ftete"><b>${k == null ? `Manche ${p.manches.length + 1}` : `Corriger la manche ${k + 1}`}</b><button class="btn sec petit" onclick="rFermer()">Annuler</button></div>
      <div class="ca-f">${p.joueurs.map((_, i) => `<div class="ca-saisie"><b>${esc(noms[i])}</b>
        <button class="ca-signe" data-sg="${i}" aria-label="Changer le signe">±</button>
        <input class="ca-in" data-i="${i}" inputmode="decimal" placeholder="0" value="${m[i] === '' || m[i] == null ? '' : esc(String(m[i]))}"></div>`).join('')}
        <small class="ca-doux">± met le nombre en négatif (ou en positif). Une case vide compte 0.</small>
        <button class="btn ca-go" id="ca-ok">${k == null ? 'Ajouter la manche' : 'Enregistrer'}</button>
        ${k == null ? '' : '<button class="btn sec ca-rouge ca-go" id="ca-supm">Supprimer cette manche</button>'}</div>`);
    const champs = [...document.querySelectorAll('.ca-saisie input')];
    setTimeout(() => champs[0] && champs[0].focus(), 250);
    champs.forEach((c, i) => c.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); (champs[i + 1] || $('#ca-ok')).focus(); if (!champs[i + 1]) $('#ca-ok').click(); } });
    document.querySelectorAll('[data-sg]').forEach(b => b.onclick = () => {
      const c = champs[+b.dataset.sg]; const v = c.value.trim();
      c.value = v.startsWith('-') ? v.slice(1) : '-' + v; c.focus();
    });
    $('#ca-ok').onclick = async () => {
      const vals = champs.map(c => { const v = c.value.trim().replace(',', '.').replace(/\s/g, ''); const n = parseFloat(v); return isNaN(n) ? 0 : n; });
      if (k == null) p.manches.push(vals); else p.manches[k] = vals;
      await sauver(); rFermer(); caVuePartie(id);
      const t = caTotaux(p);
      if (k == null && p.cible && t.some(x => x >= p.cible)) toast(`🎯 ${caFmt(p.cible)} atteint !`);
    };
    if (k != null) $('#ca-supm').onclick = async () => { p.manches.splice(k, 1); await sauver(); rFermer(); caVuePartie(id); };
  };
  if ($('#ca-plus')) $('#ca-plus').onclick = () => saisir(null);
  if (!p.finie) zone.querySelectorAll('[data-m]').forEach(tr => tr.onclick = () => saisir(+tr.dataset.m));
  if ($('#ca-finir')) $('#ca-finir').onclick = async () => {
    p.finie = true; p.fin = Date.now(); p.gagnants = caGagnants(p); await sauver(); caVuePartie(id);
    toast(`🏆 ${p.gagnants.map(g => caNomJ(joueurs, g)).join(' et ')} ${p.gagnants.length > 1 ? 'gagnent' : 'gagne'} !`);
  };
  if ($('#ca-rouvrir')) $('#ca-rouvrir').onclick = async () => { p.finie = false; delete p.gagnants; await sauver(); caVuePartie(id); };
  $('#ca-rejouer').onclick = async () => {
    const n = {id: caId(), jeu: p.jeu, date: Date.now(), joueurs: p.joueurs.slice(), manches: [], sens: p.sens, cible: p.cible, finie: false};
    toutes.push(n); await sauver(); aller('#cartes/' + n.id);
  };
  $('#ca-partager').onclick = async () => {
    const lignes = [`${caIco(p.jeu)} ${p.jeu} — ${caDate(p.date)}`, ...caClassement(p).map((i, r) => `${['🥇', '🥈', '🥉'][r] || (r + 1) + '.'} ${noms[i]} : ${caFmt(totaux[i])}`),
      `${p.manches.length} manche${p.manches.length > 1 ? 's' : ''}`];
    const texte = lignes.join('\n');
    try { if (typeof Share !== 'undefined' && Share) await Share.share({text: texte, title: p.jeu}); else { await navigator.clipboard.writeText(texte); toast('Scores copiés ✓'); } }
    catch (e) { if (!/cancel|annul/i.test(String(e && e.message || e))) { try { await navigator.clipboard.writeText(texte); toast('Scores copiés ✓'); } catch (e2) {} } }
  };
  $('#ca-suppr').onclick = async () => {
    if (!confirm(`Supprimer cette partie de ${p.jeu} ?`)) return;
    toutes.splice(toutes.indexOf(p), 1); await sauver(); aller('#cartes');
  };
}
