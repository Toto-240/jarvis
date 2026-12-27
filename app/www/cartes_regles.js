/* Jarvis — Carte : les règles de calcul de chaque jeu. Au lieu de taper les points, on dit ce qui s'est passé
   (qui a pris le Barbu, combien de plis, le contrat au Tarot…) et les points sont calculés tout seuls.
   Chaque règle : etat0(ctx, det) → état du formulaire ; rendu(S, ctx) → HTML ; action(S, cle, valeur, ctx) ;
   erreur(S, ctx) → message ou '' ; calc(det, ctx, suivi) → points par colonne ; etiquette(det, ctx) → texte court.
   ctx = {p, n (colonnes), noms (noms des colonnes), k (n° de la manche)}. Chargé avant cartes.js. */

const crPlusMoins = (cle, i, v) => `<span class="cr-step"><button data-a="${cle}" data-i="${i}" data-v="-1">−</button><b>${v}</b><button data-a="${cle}" data-i="${i}" data-v="1">+</button></span>`;
const crChips = (cle, choix, actuel, multi) => `<div class="ca-chips">${choix.map(([v, t]) => {
  const on = multi ? (actuel || []).includes(v) : actuel === v;
  return `<button class="${on ? 'on' : ''}" data-a="${cle}" data-v="${esc(String(v))}">${t}</button>`; }).join('')}</div>`;
const crJoueurs = (ctx, avec) => ctx.noms.map((n, i) => [i, esc(n)]).concat(avec || []);
const crNum = v => { const n = parseFloat(String(v ?? '').replace(',', '.').replace(/\s/g, '')); return isNaN(n) ? 0 : n; };
const crVal = v => { if (v === 'null') return null; if (v === 'true') return true; if (v === 'false') return false; return /^-?\d+(\.\d+)?$/.test(v) ? +v : v; };
const crZeros = n => Array.from({length: n}, () => 0);
const crChamp = (cle, i, v, ph, signe) => `<span class="cr-champ">${signe ? `<button class="ca-signe" data-a="signe" data-c="${cle}" data-i="${i}">±</button>` : ''}<input class="ca-in" data-in="${cle}" data-i="${i}" inputmode="decimal" placeholder="${ph || '0'}" value="${v === '' || v == null ? '' : esc(String(v))}"></span>`;

// ================= BARBU =================
const BARBU_CONTRATS = [
  ['plis', '🚫 Sans pli', 'Chaque pli ramassé coûte des points'],
  ['coeurs', '♥️ Les cœurs', 'Chaque cœur ramassé coûte des points'],
  ['dames', '👸 Les dames', 'Chaque dame ramassée coûte des points'],
  ['dernier', '🔚 Dernier pli', 'Celui qui fait le dernier pli perd des points'],
  ['barbu', '🧔 Le Barbu', 'Celui qui ramasse le roi de cœur perd des points'],
  ['suite', '🔢 La suite', 'Le 1er et le 2e à vider leur main gagnent des points'],
  ['salade', '🥗 La salade', 'Tout à la fois : plis, cœurs, dames, dernier pli et Barbu'],
];
const BARBU_BAREME = {pli: -5, coeur: -10, dame: -20, dernier: -40, barbu: -50, suite1: 100, suite2: 50, tout: 40};
const BARBU_NOMS_BAREME = {pli: 'Par pli (sans pli, salade)', coeur: 'Par cœur', dame: 'Par dame', dernier: 'Dernier pli', barbu: 'Roi de cœur (Barbu)',
  suite1: '1er à finir la suite', suite2: '2e à finir la suite', tout: 'Bonus s\'il ramasse tout (plis, cœurs ou dames)'};
function barbuJeu(p) {
  const n = p.cols.length, paquet = p.paquet || 32;
  const cartes = paquet === 32 ? (n === 3 || n === 5 ? 30 : n === 6 ? 30 : 32) : (n === 5 ? 50 : n === 3 ? 51 : n === 6 ? 48 : 52);
  return {plis: Math.floor(cartes / n), coeurs: paquet === 32 ? 8 : 13, dames: 4};
}
const REGLE_BARBU = {
  aide: p => { const B = Object.assign({}, BARBU_BAREME, p.bareme), J = barbuJeu(p);
    return `<p>Chaque joueur est donneur à son tour et joue les 7 contrats une fois : la partie fait <b>${7 * p.cols.length} donnes</b>. Le plus de points gagne.</p>
      <ul><li>Sans pli : ${B.pli} par pli (${J.plis} plis)</li><li>Cœurs : ${B.coeur} par cœur (${J.coeurs} cœurs)</li><li>Dames : ${B.dame} par dame</li>
      <li>Dernier pli : ${B.dernier}</li><li>Barbu (roi de cœur) : ${B.barbu}</li><li>Suite : +${B.suite1} au 1er, +${B.suite2} au 2e</li>
      <li>Ramasser tous les plis, tous les cœurs ou toutes les dames : +${B.tout} au lieu du malus</li><li>Salade : tout se cumule</li></ul>`; },
  fin: p => p.manches.length >= 7 * p.cols.length,
  progres: p => {
    const n = p.cols.length, k = p.manches.length;
    if (k >= 7 * n) return 'Toutes les donnes sont jouées';
    const d = k % n, joues = (p.det || []).filter(x => x && x.donneur === d).map(x => x.contrat);
    const suivant = BARBU_CONTRATS.find(c => !joues.includes(c[0]));
    return `Donne ${k + 1}/${7 * n} · donneur ${p.nomsCols[d]}${suivant ? ' · ' + suivant[1] : ''}`;
  },
  etat0(ctx, det) {
    if (det) return JSON.parse(JSON.stringify(det));
    const n = ctx.n, d = ctx.k % n;
    const joues = (ctx.p.det || []).filter(x => x && x.donneur === d).map(x => x.contrat);
    const suivant = (BARBU_CONTRATS.find(c => !joues.includes(c[0])) || BARBU_CONTRATS[0])[0];
    return {contrat: suivant, donneur: d, plis: crZeros(n), coeurs: crZeros(n), dames: crZeros(n), dernier: null, barbu: null, s1: null, s2: null};
  },
  rendu(S, ctx) {
    const J = barbuJeu(ctx.p), c = S.contrat, tot = a => a.reduce((s, v) => s + v, 0);
    const comptes = (cle, total, titre) => `<label>${titre} <small class="${tot(S[cle]) === total ? 'ok' : ''}">${tot(S[cle])} / ${total}</small></label>
      <div class="cr-liste">${ctx.noms.map((nm, i) => `<div class="cr-l"><b>${esc(nm)}</b>${crPlusMoins(cle, i, S[cle][i])}</div>`).join('')}</div>`;
    let h = `<label>Contrat <small>donneur : ${esc(ctx.noms[S.donneur] || '?')}</small></label>${crChips('contrat', BARBU_CONTRATS.map(x => [x[0], x[1]]), c)}
      <small class="ca-doux">${BARBU_CONTRATS.find(x => x[0] === c)[2]}</small>`;
    if (c === 'plis' || c === 'salade') h += comptes('plis', J.plis, 'Plis ramassés');
    if (c === 'coeurs' || c === 'salade') h += comptes('coeurs', J.coeurs, 'Cœurs ramassés');
    if (c === 'dames' || c === 'salade') h += comptes('dames', J.dames, 'Dames ramassées');
    if (c === 'dernier' || c === 'salade') h += `<label>Qui a fait le dernier pli ?</label>${crChips('dernier', crJoueurs(ctx), S.dernier)}`;
    if (c === 'barbu' || c === 'salade') h += `<label>Qui a pris le roi de cœur ?</label>${crChips('barbu', crJoueurs(ctx), S.barbu)}`;
    if (c === 'suite') h += `<label>1er à vider sa main</label>${crChips('s1', crJoueurs(ctx), S.s1)}
      ${ctx.n > 2 ? `<label>2e</label>${crChips('s2', crJoueurs(ctx).filter(x => x[0] !== S.s1), S.s2)}` : ''}`;
    return h;
  },
  action(S, cle, v, ctx, i) {
    if (cle === 'contrat') { S.contrat = v; return true; }
    if (['plis', 'coeurs', 'dames'].includes(cle)) { S[cle][i] = Math.max(0, S[cle][i] + v); return true; }
    if (cle === 's1' && S.s2 === v) S.s2 = null;
    S[cle] = S[cle] === v ? null : v; return true;
  },
  erreur(S, ctx) {
    const J = barbuJeu(ctx.p), c = S.contrat, tot = a => a.reduce((s, v) => s + v, 0);
    if ((c === 'plis' || c === 'salade') && tot(S.plis) !== J.plis) return `Il faut ${J.plis} plis en tout`;
    if ((c === 'coeurs' || c === 'salade') && tot(S.coeurs) !== J.coeurs) return `Il faut ${J.coeurs} cœurs en tout`;
    if ((c === 'dames' || c === 'salade') && tot(S.dames) !== 4) return 'Il faut 4 dames en tout';
    if ((c === 'dernier' || c === 'salade') && S.dernier == null) return 'Qui a fait le dernier pli ?';
    if ((c === 'barbu' || c === 'salade') && S.barbu == null) return 'Qui a pris le roi de cœur ?';
    if (c === 'suite' && (S.s1 == null || (ctx.n > 2 && S.s2 == null))) return 'Choisis le 1er et le 2e';
    return '';
  },
  calc(S, ctx) {
    const B = Object.assign({}, BARBU_BAREME, ctx.p.bareme), J = barbuJeu(ctx.p), c = S.contrat, pts = crZeros(ctx.n);
    const compter = (a, unite, total) => a.forEach((v, i) => { pts[i] += v === total && total > 0 ? B.tout : v * unite; });
    if (c === 'plis' || c === 'salade') compter(S.plis, B.pli, J.plis);
    if (c === 'coeurs' || c === 'salade') compter(S.coeurs, B.coeur, J.coeurs);
    if (c === 'dames' || c === 'salade') compter(S.dames, B.dame, 4);
    if ((c === 'dernier' || c === 'salade') && S.dernier != null) pts[S.dernier] += B.dernier;
    if ((c === 'barbu' || c === 'salade') && S.barbu != null) pts[S.barbu] += B.barbu;
    if (c === 'suite') { if (S.s1 != null) pts[S.s1] += B.suite1; if (S.s2 != null) pts[S.s2] += B.suite2; }
    return pts;
  },
  etiquette: S => (BARBU_CONTRATS.find(x => x[0] === S.contrat) || ['', ''])[1],
};

// ================= TAROT =================
const TAROT_CONTRATS = [['P', 'Petite', 1], ['G', 'Garde', 2], ['GS', 'Garde sans', 4], ['GC', 'Garde contre', 6]];
const TAROT_BESOIN = [56, 51, 41, 36];
const REGLE_TAROT = {
  aide: () => `<p>Règles officielles (FFT), de 3 à 5 joueurs.</p><ul>
    <li>Points à faire selon les bouts : 0 bout 56, 1 bout 51, 2 bouts 41, 3 bouts 36</li>
    <li>Donne = (25 + écart) × contrat : Petite ×1, Garde ×2, Garde sans ×4, Garde contre ×6</li>
    <li>Petit au bout : 10 × contrat pour le camp qui le fait</li><li>Poignée : simple 20, double 30, triple 40, au camp gagnant</li>
    <li>Chelem : annoncé et réussi +400, réussi sans annonce +200, annoncé et raté −200</li>
    <li>Le preneur gagne ou perd la donne × nombre de défenseurs ; à 5, l'appelé en prend une part</li></ul>`,
  etat0: (ctx, det) => det ? JSON.parse(JSON.stringify(det)) : {preneur: null, appele: null, contrat: 'G', bouts: null, points: '', petit: 'non', poignee: 0, chelem: 'non'},
  rendu(S, ctx) {
    const r = S.bouts != null && S.points !== '' ? tarotDonne(S, ctx) : null;
    return `<label>Preneur</label>${crChips('preneur', crJoueurs(ctx), S.preneur)}
      ${ctx.n === 5 ? `<label>Appelé (roi appelé)</label>${crChips('appele', crJoueurs(ctx).filter(x => x[0] !== S.preneur).concat([['seul', 'Il s\'est appelé']]), S.appele)}` : ''}
      <label>Contrat</label>${crChips('contrat', TAROT_CONTRATS.map(c => [c[0], c[1]]), S.contrat)}
      <label>Bouts du preneur</label>${crChips('bouts', [[0, '0 bout'], [1, '1'], [2, '2'], [3, '3']], S.bouts)}
      <label>Points faits par le preneur <small>${S.bouts != null ? `il faut ${TAROT_BESOIN[S.bouts]}` : ''}</small></label>
      <div class="cr-l">${crChamp('points', 0, S.points, 'sur 91')}<b id="cr-tarot" class="${r ? (r.reussi ? 'ok' : 'rate') : ''}">${r ? (r.reussi ? `Réussi de ${crFmt(r.ecart)}` : `Chuté de ${crFmt(r.ecart)}`) : ''}</b></div>
      <label>Petit au bout</label>${crChips('petit', [['non', 'Non'], ['att', 'Attaque'], ['def', 'Défense']], S.petit)}
      <label>Poignée</label>${crChips('poignee', [[0, 'Aucune'], [20, 'Simple'], [30, 'Double'], [40, 'Triple']], S.poignee)}
      <label>Chelem</label>${crChips('chelem', [['non', 'Non'], ['ra', 'Annoncé réussi'], ['rn', 'Réussi sans annonce'], ['ar', 'Annoncé raté']], S.chelem)}`;
  },
  action(S, cle, v) { if (cle === 'preneur' && S.appele === v) S.appele = null; S[cle] = (cle === 'preneur' || cle === 'appele') && S[cle] === v ? null : v; return true; },
  erreur(S, ctx) {
    if (S.preneur == null) return 'Qui a pris ?';
    if (ctx.n === 5 && S.appele == null) return 'Qui est l\'appelé ?';
    if (S.bouts == null) return 'Combien de bouts ?';
    const v = crNum(S.points);
    if (S.points === '' || v < 0 || v > 91) return 'Points du preneur entre 0 et 91';
    return '';
  },
  calc(S, ctx) {
    const r = tarotDonne(S, ctx), pts = crZeros(ctx.n), D = r.S;
    const appele = ctx.n === 5 && S.appele !== 'seul' && S.appele != null && S.appele !== S.preneur ? S.appele : null;
    for (let i = 0; i < ctx.n; i++) pts[i] = -D;
    if (appele != null) { pts[S.preneur] = 2 * D; pts[appele] = D; }
    else pts[S.preneur] = (ctx.n - 1) * D;
    return pts;
  },
  etiquette: (S, ctx) => { const c = TAROT_CONTRATS.find(x => x[0] === S.contrat); const r = tarotDonne(S, ctx);
    return `${c ? c[1] : ''} · ${(ctx.noms[S.preneur] || '?').split(' ')[0]} ${r.reussi ? '✓' : '✗'}`; },
};
const crFmt = n => (Math.round(n * 10) / 10).toLocaleString('fr-FR');
function tarotDonne(S) {
  const mult = (TAROT_CONTRATS.find(c => c[0] === S.contrat) || [0, 0, 1])[2];
  const besoin = TAROT_BESOIN[S.bouts ?? 0], v = crNum(S.points), reussi = v >= besoin, ecart = Math.abs(v - besoin);
  let D = (reussi ? 1 : -1) * (25 + ecart) * mult;
  if (S.petit === 'att') D += 10 * mult; else if (S.petit === 'def') D -= 10 * mult;
  D += (reussi ? 1 : -1) * (+S.poignee || 0);
  D += {ra: 400, rn: 200, ar: -200}[S.chelem] || 0;
  return {S: Math.round(D * 10) / 10, reussi, ecart};
}

// ================= BELOTE (2 équipes) =================
const REGLE_BELOTE = {
  equipes: true,
  aide: () => `<p>En 2 équipes. Une donne vaut 162 points (dix de der compris).</p><ul>
    <li>L'équipe qui a pris doit faire plus de points que l'autre (belote comprise), sinon elle est « dedans » : l'autre marque 162</li>
    <li>Belote-rebelote : +20, toujours gardée par l'équipe qui l'annonce</li><li>Capot (tous les plis) : 252</li>
    <li>Égalité (litige) : la défense marque ses points, ceux du preneur vont à l'équipe qui gagne la donne suivante</li>
    <li>La première équipe au score à atteindre gagne</li></ul>`,
  etat0: (ctx, det) => det ? JSON.parse(JSON.stringify(det)) : {preneur: null, points: '', belote: null, capot: false},
  rendu(S, ctx) {
    return `<label>Équipe qui a pris</label>${crChips('preneur', crJoueurs(ctx), S.preneur)}
      <label class="cr-coche"><input type="checkbox" data-in="capot" ${S.capot ? 'checked' : ''}> Capot : elle a fait tous les plis</label>
      ${S.capot ? '' : `<label>Points de l'équipe qui a pris <small>dix de der compris, sur 162</small></label>
        <div class="cr-l">${crChamp('points', 0, S.points, 'ex. 94')}<b id="cr-belote"></b></div>`}
      <label>Belote-rebelote</label>${crChips('belote', [[null, 'Personne'], ...crJoueurs(ctx)], S.belote)}`;
  },
  action(S, cle, v) { S[cle] = cle === 'preneur' && S[cle] === v ? null : v; return true; },
  erreur(S) {
    if (S.preneur == null) return 'Quelle équipe a pris ?';
    const v = crNum(S.points);
    if (!S.capot && (S.points === '' || v < 0 || v > 162)) return 'Points entre 0 et 162';
    return '';
  },
  calc(S, ctx, suivi) {
    const a = S.preneur, d = 1 - a, pts = [0, 0];
    const ba = S.belote === a ? 20 : 0, bd = S.belote === d ? 20 : 0;
    const res = suivi.reserve || 0;
    if (S.capot) { pts[a] = 252 + ba + res; pts[d] = bd; suivi.reserve = 0; return pts; }
    const pa = crNum(S.points), pd = 162 - pa, ta = pa + ba, td = pd + bd;
    if (ta > td) { pts[a] = ta + res; pts[d] = td; suivi.reserve = 0; }
    else if (ta === td) { pts[a] = ba; pts[d] = td; suivi.reserve = res + pa; }
    else { pts[d] = 162 + bd + res; pts[a] = ba; suivi.reserve = 0; }
    return pts;
  },
  etiquette: (S, ctx) => `${S.capot ? 'Capot' : crNum(S.points) + ' pts'} · ${S.preneur == null ? '' : 'éq. ' + (S.preneur + 1)}`,
};

// ================= FLIP 7 =================
const REGLE_FLIP7 = {
  aide: () => `<ul><li>Si un joueur a pioché deux fois le même nombre, il saute : 0 point</li>
    <li>Sinon : somme de ses cartes nombres, doublée s'il a le ×2, puis + ses cartes bonus (+2 à +10)</li>
    <li>7 nombres différents (Flip 7) : +15</li><li>Le premier à 200 points gagne</li></ul>`,
  etat0: (ctx, det) => det ? JSON.parse(JSON.stringify(det)) : {j: ctx.noms.map(() => ({perdu: false, nums: [], x2: false, mods: []}))},
  rendu(S, ctx) {
    return ctx.noms.map((nm, i) => { const J = S.j[i];
      return `<div class="cr-bloc"><div class="cr-l"><b>${esc(nm)}</b><span class="cr-pts">${flipScore(J)} pts</span></div>
        <div class="ca-chips"><button class="${J.perdu ? 'on' : ''}" data-a="perdu" data-i="${i}" data-v="1">💥 A sauté</button></div>
        ${J.perdu ? '' : `<div class="cr-nums">${Array.from({length: 13}, (_, v) => `<button class="${J.nums.includes(v) ? 'on' : ''}" data-a="num" data-i="${i}" data-v="${v}">${v}</button>`).join('')}</div>
        <div class="ca-chips">${[['x2', '×2'], [2, '+2'], [4, '+4'], [6, '+6'], [8, '+8'], [10, '+10']].map(([v, t]) =>
          `<button class="${v === 'x2' ? (J.x2 ? 'on' : '') : (J.mods.includes(v) ? 'on' : '')}" data-a="mod" data-i="${i}" data-v="${v}">${t}</button>`).join('')}
          ${J.nums.length === 7 ? '<span class="cr-flip">🎉 Flip 7 +15</span>' : ''}</div>`}</div>`; }).join('');
  },
  action(S, cle, v, ctx, i) {
    const J = S.j[i];
    if (cle === 'perdu') J.perdu = !J.perdu;
    if (cle === 'num') { if (J.nums.includes(v)) J.nums = J.nums.filter(x => x !== v); else if (J.nums.length < 7) J.nums.push(v); else toast('7 nombres au maximum', true); }
    if (cle === 'mod') { if (v === 'x2') J.x2 = !J.x2; else J.mods = J.mods.includes(v) ? J.mods.filter(x => x !== v) : [...J.mods, v]; }
    return true;
  },
  erreur: () => '',
  calc: S => S.j.map(flipScore),
  etiquette: S => { const f = S.j.filter(j => !j.perdu && j.nums.length === 7).length, s = S.j.filter(j => j.perdu).length;
    return [f ? `Flip 7 ×${f}` : '', s ? `${s} sauté${s > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · '); },
};
const flipScore = J => J.perdu ? 0 : J.nums.reduce((s, v) => s + v, 0) * (J.x2 ? 2 : 1) + J.mods.reduce((s, v) => s + v, 0) + (J.nums.length >= 7 ? 15 : 0);

// ================= UNO =================
const REGLE_UNO = {
  aide: () => `<ul><li>Celui qui pose sa dernière carte marque les cartes restées dans la main des autres</li>
    <li>Cartes chiffres : leur valeur · +2, Inversion, Passe : 20 · Joker et +4 : 50</li><li>Le premier à 500 points gagne</li></ul>`,
  etat0: (ctx, det) => det ? JSON.parse(JSON.stringify(det)) : {gagnant: null, ch: ctx.noms.map(() => ''), act: crZeros(ctx.n), jok: crZeros(ctx.n)},
  rendu(S, ctx) {
    return `<label>Qui a fini ?</label>${crChips('gagnant', crJoueurs(ctx), S.gagnant)}
      ${S.gagnant == null ? '' : `<label>Cartes restées dans les mains</label>${ctx.noms.map((nm, i) => i === S.gagnant ? '' : `<div class="cr-bloc">
        <div class="cr-l"><b>${esc(nm)}</b><span class="cr-pts" data-sous="${i}">${unoMain(S, i)} pts</span></div>
        <div class="cr-l cr-petit"><span>Chiffres (total)</span>${crChamp('ch', i, S.ch[i], '0')}</div>
        <div class="cr-l cr-petit"><span>+2, Inversion, Passe (20)</span>${crPlusMoins('act', i, S.act[i])}</div>
        <div class="cr-l cr-petit"><span>Joker, +4 (50)</span>${crPlusMoins('jok', i, S.jok[i])}</div></div>`).join('')}`}`;
  },
  action(S, cle, v, ctx, i) {
    if (cle === 'act' || cle === 'jok') { S[cle][i] = Math.max(0, S[cle][i] + v); return true; }
    S[cle] = S[cle] === v ? null : v; return true;
  },
  erreur: S => S.gagnant == null ? 'Qui a fini ?' : '',
  calc(S, ctx) { const pts = crZeros(ctx.n); ctx.noms.forEach((_, i) => { if (i !== S.gagnant) pts[S.gagnant] += unoMain(S, i); }); return pts; },
  etiquette: (S, ctx) => `${(ctx.noms[S.gagnant] || '?').split(' ')[0]} a fini`,
};
const unoMain = (S, i) => crNum(S.ch[i]) + 20 * (S.act[i] || 0) + 50 * (S.jok[i] || 0);

// ================= SKYJO =================
const REGLE_SKYJO = {
  aide: () => `<ul><li>Chacun compte la somme de ses 12 cartes (de −2 à 12)</li>
    <li>Celui qui a retourné toutes ses cartes en premier voit son score doublé s'il n'a pas strictement le plus petit (et si son score est positif)</li>
    <li>Quand quelqu'un atteint 100, la partie s'arrête : le plus petit total gagne</li></ul>`,
  etat0: (ctx, det) => det ? JSON.parse(JSON.stringify(det)) : {pts: ctx.noms.map(() => ''), fini: null},
  rendu(S, ctx) {
    return `<label>Somme des cartes de chacun</label><div class="cr-liste">${ctx.noms.map((nm, i) => `<div class="cr-l"><b>${esc(nm)}</b>${crChamp('pts', i, S.pts[i], '0', true)}</div>`).join('')}</div>
      <label>Qui a fini en premier ?</label>${crChips('fini', crJoueurs(ctx), S.fini)}`;
  },
  action(S, cle, v) { S[cle] = S[cle] === v ? null : v; return true; },
  erreur: S => S.fini == null ? 'Qui a fini en premier ?' : '',
  calc(S) {
    const pts = S.pts.map(crNum);
    if (S.fini != null) { const v = pts[S.fini], autres = pts.filter((_, i) => i !== S.fini); if (v > 0 && autres.length && !(v < Math.min(...autres))) pts[S.fini] = v * 2; }
    return pts;
  },
  etiquette: (S, ctx) => { const pts = REGLE_SKYJO.calc(S); return `${(ctx.noms[S.fini] || '?').split(' ')[0]} a fini${S.fini != null && pts[S.fini] !== crNum(S.pts[S.fini]) ? ' · doublé' : ''}`; },
};

// ================= RAMI =================
const REGLE_RAMI = {
  aide: () => `<ul><li>Celui qui pose toutes ses cartes marque 0</li><li>Les autres marquent les points restés en main (figures 10, as 1 ou 11, joker 20 selon vos règles)</li>
    <li>Rami sec (posé d'un coup) : les points des autres sont doublés</li><li>Le plus petit total gagne</li></ul>`,
  etat0: (ctx, det) => det ? JSON.parse(JSON.stringify(det)) : {gagnant: null, pts: ctx.noms.map(() => ''), sec: false},
  rendu(S, ctx) {
    return `<label>Qui a fini ?</label>${crChips('gagnant', crJoueurs(ctx), S.gagnant)}
      <label class="cr-coche"><input type="checkbox" data-in="sec" ${S.sec ? 'checked' : ''}> Rami sec (tout posé d'un coup)</label>
      ${S.gagnant == null ? '' : `<label>Points restés en main</label><div class="cr-liste">${ctx.noms.map((nm, i) => i === S.gagnant ? '' : `<div class="cr-l"><b>${esc(nm)}</b>${crChamp('pts', i, S.pts[i], '0')}</div>`).join('')}</div>`}`;
  },
  action(S, cle, v) { S[cle] = S[cle] === v ? null : v; return true; },
  erreur: S => S.gagnant == null ? 'Qui a fini ?' : '',
  calc: (S, ctx) => ctx.noms.map((_, i) => i === S.gagnant ? 0 : crNum(S.pts[i]) * (S.sec ? 2 : 1)),
  etiquette: (S, ctx) => `${(ctx.noms[S.gagnant] || '?').split(' ')[0]} a fini${S.sec ? ' · sec' : ''}`,
};

// ================= PRÉSIDENT =================
const presPoints = (n, r) => r === 0 ? 2 : r === n - 1 ? -2 : (n >= 4 && r === 1) ? 1 : (n >= 4 && r === n - 2) ? -1 : 0;
const presTitre = (n, r) => r === 0 ? 'Président' : r === n - 1 ? 'Trou du cul' : (n >= 4 && r === 1) ? 'Vice-président' : (n >= 4 && r === n - 2) ? 'Vice-trou' : 'Neutre';
const REGLE_PRESIDENT = {
  aide: p => `<p>Touche les joueurs dans l'ordre où ils ont fini.</p><ul>${Array.from({length: p.cols.length}, (_, r) => `<li>${r + 1}${r ? 'e' : 'er'} · ${presTitre(p.cols.length, r)} : ${presPoints(p.cols.length, r) > 0 ? '+' : ''}${presPoints(p.cols.length, r)}</li>`).join('')}</ul>`,
  etat0: (ctx, det) => det ? JSON.parse(JSON.stringify(det)) : {ordre: []},
  rendu(S, ctx) {
    return `<label>Ordre d'arrivée <small>${S.ordre.length} / ${ctx.n}</small></label>
      <div class="ca-chips">${ctx.noms.map((nm, i) => { const r = S.ordre.indexOf(i);
        return `<button class="${r >= 0 ? 'on' : ''}" data-a="ordre" data-v="${i}">${r >= 0 ? (r + 1) + '. ' : ''}${esc(nm)}</button>`; }).join('')}</div>
      ${S.ordre.length ? `<div class="cr-liste">${S.ordre.map((i, r) => `<div class="cr-l cr-petit"><span>${r + 1}. ${esc(ctx.noms[i])}</span><b>${presTitre(ctx.n, r)}</b></div>`).join('')}</div>` : ''}`;
  },
  action(S, cle, v) { S.ordre = S.ordre.includes(v) ? S.ordre.filter(x => x !== v) : [...S.ordre, v]; return true; },
  erreur: (S, ctx) => S.ordre.length < ctx.n ? 'Touche tous les joueurs dans l\'ordre d\'arrivée' : '',
  calc: (S, ctx) => ctx.noms.map((_, i) => presPoints(ctx.n, S.ordre.indexOf(i))),
  etiquette: (S, ctx) => `${(ctx.noms[S.ordre[0]] || '?').split(' ')[0]} président`,
};

// ================= saisie libre (autre jeu, anciennes parties) =================
const REGLE_LIBRE = {
  aide: p => `<p>Tu tapes les points de chacun à chaque manche. ${p.sens === 'moins' ? 'Le moins de points gagne.' : 'Le plus de points gagne.'}${p.cible ? ` Fin à ${p.cible}.` : ''}</p>`,
  etat0: (ctx, det, ancien) => det ? JSON.parse(JSON.stringify(det)) : {pts: ancien ? ancien.map(v => v === '' || v == null ? '' : String(v)) : ctx.noms.map(() => '')},
  rendu: (S, ctx) => `<div class="cr-liste">${ctx.noms.map((nm, i) => `<div class="cr-l"><b>${esc(nm)}</b>${crChamp('pts', i, S.pts[i], '0', true)}</div>`).join('')}</div>
    <small class="ca-doux">± met le nombre en négatif. Une case vide compte 0.</small>`,
  action: () => false,
  erreur: () => '',
  calc: S => S.pts.map(crNum),
  etiquette: () => '',
};

const CA_REGLES = {'Barbu': REGLE_BARBU, 'Tarot': REGLE_TAROT, 'Belote': REGLE_BELOTE, 'Flip 7': REGLE_FLIP7, 'Uno': REGLE_UNO,
  'Skyjo': REGLE_SKYJO, 'Rami': REGLE_RAMI, 'Président': REGLE_PRESIDENT};
// une partie créée avant les règles (v1) reste en saisie libre
const caRegle = p => (p.v === 2 && CA_REGLES[p.jeu]) || REGLE_LIBRE;

// recalcule toutes les manches à partir de ce qui s'est passé (nécessaire pour la réserve de la belote, ou un barème changé)
function caRecalculer(p) {
  const R = caRegle(p), suivi = {};
  p.det = p.det || [];
  p.manches = p.manches.map((m, k) => {
    const d = p.det[k];
    if (!d) return m;
    const R2 = d.libre ? REGLE_LIBRE : R;
    return R2.calc(d, {p, n: p.cols.length, noms: p.nomsCols, k}, suivi);
  });
  return p;
}
