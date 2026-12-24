/* Jarvis — mini-app « Repas » : planning de la semaine, recettes, stock, liste de courses (avec le total) et rappels.
   Tout est gardé sur l'iPhone (Stock). Chargé avant app.js : n'utilise ses outils ($, esc, Stock…) qu'à l'appel. */

const R_ONGLETS = [['semaine', 'Semaine'], ['recettes', 'Recettes'], ['stock', 'Stock'], ['courses', 'Courses'], ['rappels', 'Rappels']];
const R_UNITES = ['g', 'kg', 'ml', 'L', 'pièce', 'paquet', 'boîte', 'tranche', 'c. à s.'];
const R_LIEUX = [['frigo', '🧊 Frigo'], ['placard', '🗄️ Placard'], ['congel', '❄️ Congélateur']];
const R_RAYONS = [
  ['Fruits et légumes', /tomate|salade|oignon|ail|carotte|courgette|poivron|pomme|banane|citron|avocat|champignon|patate|pomme de terre|légume|fruit|concombre|brocoli|épinard|persil|basilic/i],
  ['Viande et poisson', /poulet|bœuf|boeuf|steak|haché|jambon|lardon|saumon|thon|poisson|dinde|porc|saucisse|viande/i],
  ['Frais', /lait|beurre|crème|creme|fromage|yaourt|œuf|oeuf|emmental|mozza|parmesan|feta|chèvre/i],
  ['Surgelés', /surgel|glace|frites/i],
  ['Épicerie', /pâte|pates|riz|farine|sucre|sel|poivre|huile|vinaigre|sauce|épice|conserve|haricot|lentille|pois|wrap|tortilla|pain|céréale|semoule|bouillon|moutarde|ketchup|mayo|chocolat|café|thé/i],
];
const R_SEMAINE = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const R_REPAS = [['midi', '☀️ Midi'], ['soir', '🌙 Soir']];

const R_RECETTES_DEPART = [
  {nom: 'Pâtes bolognaise', emoji: '🍝', temps: 25, tags: ['pas cher'], etapes: 'Faire revenir l\'oignon et la viande, ajouter la sauce tomate 10 min. Cuire les pâtes.',
    ingr: [['pâtes', 120, 'g'], ['steak haché', 125, 'g'], ['sauce tomate', 150, 'g'], ['oignon', 0.5, 'pièce'], ['emmental râpé', 20, 'g']]},
  {nom: 'Poulet riz', emoji: '🍗', temps: 25, tags: ['à emporter'], etapes: 'Cuire le riz. Dorer le poulet en morceaux avec les épices.',
    ingr: [['riz', 90, 'g'], ['blanc de poulet', 150, 'g'], ['huile', 1, 'c. à s.'], ['poivron', 0.5, 'pièce']]},
  {nom: 'Omelette fromage', emoji: '🍳', temps: 10, tags: ['rapide', 'pas cher'], etapes: 'Battre les œufs, cuire à la poêle, ajouter le fromage.',
    ingr: [['œufs', 3, 'pièce'], ['emmental râpé', 30, 'g'], ['beurre', 10, 'g']]},
  {nom: 'Wraps poulet', emoji: '🌯', temps: 15, tags: ['rapide', 'à emporter'], etapes: 'Griller le poulet, garnir les wraps avec salade, tomate et sauce.',
    ingr: [['wraps', 2, 'pièce'], ['blanc de poulet', 120, 'g'], ['salade', 30, 'g'], ['tomate', 1, 'pièce'], ['sauce blanche', 1, 'c. à s.']]},
  {nom: 'Chili con carne', emoji: '🌶️', temps: 40, tags: ['batch cooking'], etapes: 'Revenir oignon et viande, ajouter tomates, haricots et épices, mijoter 25 min.',
    ingr: [['steak haché', 125, 'g'], ['haricots rouges', 120, 'g'], ['tomates concassées', 150, 'g'], ['oignon', 0.5, 'pièce'], ['riz', 70, 'g']]},
  {nom: 'Croque-monsieur', emoji: '🥪', temps: 15, tags: ['rapide'], etapes: 'Pain, jambon, fromage, au four ou à la poêle.',
    ingr: [['pain de mie', 4, 'tranche'], ['jambon', 2, 'tranche'], ['emmental râpé', 40, 'g'], ['beurre', 10, 'g']]},
];

let R_ONGLET = 'semaine', R_LUNDI = null;

// ---------- données
async function rLire() {
  let recettes = await Stock.lire('repas_recettes', null);
  if (!recettes) {
    recettes = R_RECETTES_DEPART.map((r, k) => ({id: 'r' + (k + 1), portions: 1, ...r, ingr: r.ingr.map(([nom, qte, unite]) => ({nom, qte, unite}))}));
    await Stock.ecrire('repas_recettes', recettes);
  }
  return {
    recettes,
    planning: await Stock.lire('repas_planning', {}),
    stock: await Stock.lire('repas_stock', []),
    prix: await Stock.lire('repas_prix', {}),
    extras: await Stock.lire('repas_extras', []),
    coches: await Stock.lire('repas_coches', []),
    rappels: await Stock.lire('repas_rappels', null),
    budget: await Stock.lire('repas_budget', 0),
  };
}
const rCle = n => String(n || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/oe/g, 'oe').replace(/s$/, '');
// unité de base pour pouvoir additionner / soustraire
function rBase(qte, unite) {
  if (unite === 'kg') return [qte * 1000, 'g'];
  if (unite === 'L') return [qte * 1000, 'ml'];
  return [qte, unite];
}
function rJoli(qte, unite) {
  if (unite === 'g' && qte >= 1000) return `${(+(qte / 1000).toFixed(2)).toLocaleString('fr-FR')} kg`;
  if (unite === 'ml' && qte >= 1000) return `${(+(qte / 1000).toFixed(2)).toLocaleString('fr-FR')} L`;
  const q = (Math.round(qte * 100) / 100).toLocaleString('fr-FR');
  return unite === 'pièce' ? `${q} pièce${qte > 1 ? 's' : ''}` : `${q} ${unite}`;
}
const rEuro = v => (Math.round(v * 100) / 100).toLocaleString('fr-FR', {style: 'currency', currency: 'EUR'});
function rRayon(nom, prix) {
  const p = prix[rCle(nom)];
  if (p?.rayon) return p.rayon;
  const r = R_RAYONS.find(([, re]) => re.test(nom));
  return r ? r[0] : 'Autres';
}
function rLundi(d = new Date()) { const x = new Date(d); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
const rJour = (lundi, k) => { const x = new Date(lundi); x.setDate(x.getDate() + k); return dateLocale(x); };

// besoins = ingrédients des repas prévus (non mangés) de maintenant à dans 7 jours, moins le stock
function rBesoins(d) {
  const auj = dateLocale(), fin = dateLocale(new Date(Date.now() + 7 * 864e5));
  const tot = {};
  for (const [jour, rep] of Object.entries(d.planning)) {
    if (jour < auj || jour > fin) continue;
    for (const moment of ['midi', 'soir']) {
      const r = rep[moment]; if (!r || r.mange || !r.recette) continue;
      const rec = d.recettes.find(x => x.id === r.recette); if (!rec) continue;
      const fois = (r.portions || 1) / (rec.portions || 1);
      for (const i of rec.ingr) {
        const [q, u] = rBase(i.qte * fois, i.unite), k = rCle(i.nom) + '|' + u;
        tot[k] = tot[k] || {nom: i.nom, qte: 0, unite: u, pour: []};
        tot[k].qte += q; tot[k].pour.push(rec.nom);
      }
    }
  }
  const lignes = [];
  for (const [k, b] of Object.entries(tot)) {
    const enStock = d.stock.filter(s => rCle(s.nom) === rCle(b.nom)).reduce((a, s) => { const [q, u] = rBase(s.qte, s.unite); return a + (u === b.unite ? q : 0); }, 0);
    const manque = b.qte - enStock;
    if (manque > 0.001) lignes.push({cle: k, nom: b.nom, qte: manque, unite: b.unite, pour: [...new Set(b.pour)], auto: true});
  }
  return lignes;
}
// prix d'une ligne de courses : on achète des paquets entiers
function rPrixLigne(l, prix) {
  const p = prix[rCle(l.nom)]; if (!p || !p.prix) return null;
  const [pq, pu] = rBase(p.pour || 1, p.unite || l.unite);
  if (pu !== l.unite) return {paquets: 1, total: p.prix};
  const paquets = Math.max(1, Math.ceil(l.qte / pq - 1e-9));
  return {paquets, total: paquets * p.prix, taille: rJoli(p.pour || 1, p.unite || l.unite)};
}

// ---------- vue principale
async function vueRepas() {
  const zone = $('#vue');
  const d = await rLire();
  if (!R_LUNDI) R_LUNDI = rLundi();
  zone.innerHTML = `<div class="onglets r-onglets">${R_ONGLETS.map(([k, n]) => `<button class="onglet${k === R_ONGLET ? ' actif' : ''}" data-o="${k}">${n}</button>`).join('')}</div><div id="r-zone"></div>`;
  zone.querySelectorAll('[data-o]').forEach(b => b.onclick = () => { R_ONGLET = b.dataset.o; vueRepas(); });
  const z = $('#r-zone');
  ({semaine: rSemaine, recettes: rRecettes, stock: rStock, courses: rCourses, rappels: rRappels})[R_ONGLET](z, d);
}

// ---------- 1. Semaine
function rSemaine(z, d) {
  const lundi = R_LUNDI, auj = dateLocale();
  const dimanche = new Date(lundi); dimanche.setDate(dimanche.getDate() + 6);
  const fmt = x => x.toLocaleDateString('fr-FR', {day: 'numeric', month: 'short'});
  z.innerHTML = `
    <div class="r-sem"><button class="btn sec petit" id="r-prec">‹</button><b>${fmt(lundi)} → ${fmt(dimanche)}</b><button class="btn sec petit" id="r-suiv">›</button></div>
    ${R_SEMAINE.map((nom, k) => { const jour = rJour(lundi, k), rep = d.planning[jour] || {};
      return `<div class="carte r-jour${jour === auj ? ' auj' : ''}${jour < auj ? ' passe' : ''}"><div class="r-jnom">${nom} <small>${new Date(jour + 'T12:00').getDate()}</small></div>
        ${R_REPAS.map(([m, lib]) => { const r = rep[m], rec = r?.recette && d.recettes.find(x => x.id === r.recette);
          return `<button class="r-creneau${r ? ' plein' : ''}${r?.mange ? ' mange' : ''}" data-j="${jour}" data-m="${m}">
            <small>${lib}</small><span>${r ? `${esc(rec?.emoji || '🍽️')} ${esc(rec?.nom || r.texte || '?')}${(r.portions || 1) > 1 ? ` ×${r.portions}` : ''}${r.mange ? ' ✓' : ''}` : '<em>+ Ajouter</em>'}</span></button>`; }).join('')}
      </div>`; }).join('')}
    <button class="btn sec plein" id="r-copier">Copier la semaine précédente</button>
    <p class="note">Coche « Mangé » sur un repas : ses ingrédients sont retirés de ton stock.</p>`;
  $('#r-prec').onclick = () => { R_LUNDI = new Date(lundi.getTime() - 7 * 864e5); vueRepas(); };
  $('#r-suiv').onclick = () => { R_LUNDI = new Date(lundi.getTime() + 7 * 864e5); vueRepas(); };
  $('#r-copier').onclick = async () => {
    let n = 0;
    for (let k = 0; k < 7; k++) {
      const src = d.planning[rJour(new Date(lundi.getTime() - 7 * 864e5), k)]; if (!src) continue;
      const dst = rJour(lundi, k); d.planning[dst] = d.planning[dst] || {};
      for (const m of ['midi', 'soir']) if (src[m] && !d.planning[dst][m]) { d.planning[dst][m] = {...src[m], mange: false}; n++; }
    }
    await Stock.ecrire('repas_planning', d.planning); toast(n ? `${n} repas copiés ✓` : 'Rien à copier', !n); vueRepas(); rPlanifier();
  };
  z.querySelectorAll('.r-creneau').forEach(b => b.onclick = () => rFeuilleRepas(d, b.dataset.j, b.dataset.m));
}

function rFeuille(html) {
  let f = $('#r-feuille');
  if (!f) { f = document.createElement('div'); f.id = 'r-feuille'; f.className = 'r-feuille'; document.body.appendChild(f); }
  f.innerHTML = `<div class="r-fond"></div><div class="r-carte">${html}</div>`;
  f.hidden = false;
  f.querySelector('.r-fond').onclick = () => { f.hidden = true; };
  return f;
}
function rFermer() { const f = $('#r-feuille'); if (f) f.hidden = true; }

function rFeuilleRepas(d, jour, moment) {
  const r = d.planning[jour]?.[moment] || null;
  const t0 = `${new Date(jour + 'T12:00').toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric'})} · ${moment}`;
  const titre = t0[0].toUpperCase() + t0.slice(1);
  const f = rFeuille(`
    <div class="r-ftete"><b>${esc(titre)}</b><button class="btn sec petit" id="rf-x">Fermer</button></div>
    ${r ? `<div class="ligne" style="gap:8px;margin:10px 0">
      <button class="btn ${r.mange ? 'sec' : ''} petit" id="rf-mange">${r.mange ? '↩︎ Pas encore mangé' : '✓ Mangé'}</button>
      <button class="btn danger petit" id="rf-suppr">Retirer</button></div>` : ''}
    <label class="champ">Portions</label>
    <div class="r-pas"><button class="btn sec petit" id="rf-moins">−</button><b id="rf-p">${r?.portions || 1}</b><button class="btn sec petit" id="rf-plus">+</button></div>
    <label class="champ">Choisir une recette</label>
    <input id="rf-q" placeholder="Chercher…" autocomplete="off">
    <div class="r-choix" id="rf-liste"></div>
    <label class="champ">Ou écrire (resto, chez un ami…)</label>
    <div class="ligne" style="gap:8px"><input id="rf-texte" placeholder="Ex. : Resto U" value="${esc(r && !r.recette ? r.texte || '' : '')}"><button class="btn petit" id="rf-ok">OK</button></div>`);
  let portions = r?.portions || 1;
  const enregistrer = async (val) => {
    d.planning[jour] = d.planning[jour] || {};
    if (val) d.planning[jour][moment] = val; else delete d.planning[jour][moment];
    await Stock.ecrire('repas_planning', d.planning); rFermer(); vueRepas(); rPlanifier();
  };
  const liste = () => {
    const q = rCle($('#rf-q').value);
    $('#rf-liste').innerHTML = d.recettes.filter(x => !q || rCle(x.nom).includes(q)).map(x => `<button data-r="${x.id}" class="${r?.recette === x.id ? 'on' : ''}">
      <span>${esc(x.emoji || '🍽️')}</span>${esc(x.nom)}<small>${x.temps ? x.temps + ' min' : ''}</small></button>`).join('') || '<p class="note">Aucune recette.</p>';
    $('#rf-liste').querySelectorAll('[data-r]').forEach(b => b.onclick = () => enregistrer({recette: b.dataset.r, portions, mange: false}));
  };
  liste();
  $('#rf-q').oninput = liste;
  $('#rf-x').onclick = rFermer;
  $('#rf-moins').onclick = () => { portions = Math.max(1, portions - 1); $('#rf-p').textContent = portions; if (r) r.portions = portions; };
  $('#rf-plus').onclick = () => { portions = Math.min(12, portions + 1); $('#rf-p').textContent = portions; if (r) r.portions = portions; };
  $('#rf-ok').onclick = () => { const t = $('#rf-texte').value.trim(); if (t) enregistrer({texte: t, portions, mange: false}); };
  if (r) {
    $('#rf-suppr').onclick = () => enregistrer(null);
    $('#rf-mange').onclick = async () => {
      const rec = r.recette && d.recettes.find(x => x.id === r.recette);
      if (rec) {   // retire (ou remet) les ingrédients du stock
        const fois = (r.portions || 1) / (rec.portions || 1), signe = r.mange ? 1 : -1;
        for (const i of rec.ingr) {
          const [q, u] = rBase(i.qte * fois, i.unite);
          const s = d.stock.find(x => rCle(x.nom) === rCle(i.nom) && rBase(1, x.unite)[1] === u);
          if (!s) continue;
          const [sq] = rBase(s.qte, s.unite), facteur = s.unite === 'kg' || s.unite === 'L' ? 1000 : 1;
          s.qte = Math.max(0, Math.round((sq + signe * q) / facteur * 1000) / 1000);
        }
        d.stock = d.stock.filter(s => s.qte > 0.0001);
        await Stock.ecrire('repas_stock', d.stock);
      }
      r.mange = !r.mange; r.portions = portions; enregistrer(r);
      toast(r.mange ? 'Bon appétit ✓ stock mis à jour' : 'Remis dans le stock');
    };
  }
  return f;
}

// ---------- 2. Recettes
function rRecettes(z, d) {
  z.innerHTML = `<button class="btn plein" id="r-new">+ Nouvelle recette</button>
    <div class="liste" style="margin-top:12px">${d.recettes.map(x => {
      const cout = x.ingr.reduce((a, i) => { const [q, u] = rBase(i.qte, i.unite); const p = rPrixLigne({nom: i.nom, qte: q, unite: u}, d.prix);
        const pp = d.prix[rCle(i.nom)]; if (!pp?.prix) return a; const [pq] = rBase(pp.pour || 1, pp.unite || u); return a + pp.prix * q / pq; }, 0);
      return `<button class="rangee" data-r="${x.id}"><span class="ico r-emo">${esc(x.emoji || '🍽️')}</span>
        <span class="txt"><span>${esc(x.nom)}<small>${x.ingr.length} ingrédients${x.temps ? ' · ' + x.temps + ' min' : ''}${cout ? ' · ~' + rEuro(cout / (x.portions || 1)) + ' / portion' : ''}${(x.tags || []).length ? ' · ' + x.tags.join(', ') : ''}</small></span><i class="chevron"></i></span></button>`; }).join('')}</div>`;
  $('#r-new').onclick = () => rFeuilleRecette(d, null);
  z.querySelectorAll('[data-r]').forEach(b => b.onclick = () => rFeuilleRecette(d, d.recettes.find(x => x.id === b.dataset.r)));
}

function rFeuilleRecette(d, rec) {
  const x = rec ? JSON.parse(JSON.stringify(rec)) : {id: 'r' + Date.now(), nom: '', emoji: '🍽️', portions: 1, temps: 15, tags: [], ingr: [{nom: '', qte: 1, unite: 'g'}], etapes: ''};
  const ligneIngr = (i, k) => `<div class="r-ingr" data-k="${k}"><input class="n" placeholder="Ingrédient" value="${esc(i.nom)}">
    <input class="q" type="number" inputmode="decimal" step="any" min="0" value="${i.qte}"><select class="u">${R_UNITES.map(u => `<option${u === i.unite ? ' selected' : ''}>${u}</option>`).join('')}</select>
    <button class="r-x" aria-label="Retirer">✕</button></div>`;
  const dessiner = () => {
    rFeuille(`
      <div class="r-ftete"><b>${rec ? 'Modifier la recette' : 'Nouvelle recette'}</b><button class="btn sec petit" id="rr-x">Fermer</button></div>
      <div class="ligne" style="gap:8px"><input id="rr-emo" value="${esc(x.emoji)}" style="width:56px;text-align:center"><input id="rr-nom" placeholder="Nom du plat" value="${esc(x.nom)}"></div>
      <div class="ligne" style="gap:8px;margin-top:8px"><label class="mini">Pour <input id="rr-por" type="number" min="1" value="${x.portions}" style="width:56px"> pers.</label>
        <label class="mini"><input id="rr-tps" type="number" min="0" value="${x.temps || ''}" style="width:64px"> min</label></div>
      <input id="rr-tags" placeholder="Étiquettes : rapide, pas cher…" value="${esc((x.tags || []).join(', '))}" style="margin-top:8px">
      <label class="champ">Ingrédients</label><div id="rr-ingr">${x.ingr.map(ligneIngr).join('')}</div>
      <button class="btn sec petit" id="rr-plus">+ Ingrédient</button>
      <label class="champ">Étapes</label><textarea id="rr-etapes" rows="4" placeholder="Comment le préparer…">${esc(x.etapes || '')}</textarea>
      <div class="ligne" style="gap:8px;margin-top:12px"><button class="btn" id="rr-ok" style="flex:1">Enregistrer</button>${rec ? '<button class="btn danger" id="rr-suppr">Supprimer</button>' : ''}</div>`);
    const lire = () => {
      x.emoji = $('#rr-emo').value.trim() || '🍽️'; x.nom = $('#rr-nom').value.trim();
      x.portions = Math.max(1, +$('#rr-por').value || 1); x.temps = +$('#rr-tps').value || 0;
      x.tags = $('#rr-tags').value.split(',').map(t => t.trim()).filter(Boolean); x.etapes = $('#rr-etapes').value;
      x.ingr = [...document.querySelectorAll('#rr-ingr .r-ingr')].map(l => ({nom: l.querySelector('.n').value.trim(), qte: +l.querySelector('.q').value || 0, unite: l.querySelector('.u').value}));
    };
    $('#rr-x').onclick = rFermer;
    $('#rr-plus').onclick = () => { lire(); x.ingr.push({nom: '', qte: 1, unite: 'g'}); dessiner(); };
    document.querySelectorAll('#rr-ingr .r-x').forEach(b => b.onclick = () => { lire(); x.ingr.splice(+b.closest('.r-ingr').dataset.k, 1); dessiner(); });
    $('#rr-ok').onclick = async () => {
      lire(); x.ingr = x.ingr.filter(i => i.nom && i.qte > 0);
      if (!x.nom) return toast('Donne un nom au plat', true);
      const k = d.recettes.findIndex(r => r.id === x.id);
      if (k >= 0) d.recettes[k] = x; else d.recettes.push(x);
      d.recettes.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
      await Stock.ecrire('repas_recettes', d.recettes); rFermer(); toast('Recette enregistrée ✓'); vueRepas();
    };
    if (rec) $('#rr-suppr').onclick = async () => {
      if (!confirm(`Supprimer « ${x.nom} » ?`)) return;
      d.recettes = d.recettes.filter(r => r.id !== x.id); await Stock.ecrire('repas_recettes', d.recettes); rFermer(); vueRepas();
    };
  };
  dessiner();
}

// ---------- 3. Stock
function rStock(z, d) {
  const bientot = dateLocale(new Date(Date.now() + 2 * 864e5)), auj = dateLocale();
  z.innerHTML = `<button class="btn plein" id="r-sadd">+ Ajouter au stock</button>
    ${R_LIEUX.map(([l, lib]) => { const items = d.stock.map((s, k) => ({...s, k})).filter(s => (s.lieu || 'placard') === l).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
      return `<h2>${lib}</h2>${items.length ? `<div class="liste">${items.map(s => `<div class="rangee r-sligne" data-k="${s.k}">
        <span class="txt"><span>${esc(s.nom)}${s.peremption ? `<small class="${s.peremption < auj ? 'r-perime' : s.peremption <= bientot ? 'r-bientot' : ''}">à consommer avant le ${new Date(s.peremption + 'T12:00').toLocaleDateString('fr-FR', {day: 'numeric', month: 'short'})}</small>` : ''}</span>
        <span class="r-q"><button class="r-m" data-d="-1">−</button><b>${esc(rJoli(s.qte, s.unite))}</b><button class="r-m" data-d="1">+</button></span></span></div>`).join('')}</div>` : '<p class="note">Vide.</p>'}`; }).join('')}`;
  $('#r-sadd').onclick = () => rFeuilleStock(d, null);
  z.querySelectorAll('.r-sligne').forEach(l => {
    const s = d.stock[+l.dataset.k];
    l.querySelector('.txt > span').onclick = () => rFeuilleStock(d, +l.dataset.k);
    l.querySelectorAll('.r-m').forEach(b => b.onclick = async e => {
      e.stopPropagation();
      const pas = ['g', 'ml'].includes(s.unite) ? 50 : ['kg', 'L'].includes(s.unite) ? 0.1 : 1;
      s.qte = Math.max(0, Math.round((s.qte + pas * +b.dataset.d) * 1000) / 1000);
      if (s.qte === 0) d.stock.splice(+l.dataset.k, 1);
      await Stock.ecrire('repas_stock', d.stock); vueRepas();
    });
  });
}

function rFeuilleStock(d, k) {
  const s = k == null ? {nom: '', qte: 1, unite: 'pièce', lieu: 'frigo', peremption: ''} : {...d.stock[k]};
  rFeuille(`
    <div class="r-ftete"><b>${k == null ? 'Ajouter au stock' : 'Modifier'}</b><button class="btn sec petit" id="rs-x">Fermer</button></div>
    <input id="rs-nom" placeholder="Ex. : œufs, riz, poulet…" value="${esc(s.nom)}">
    <div class="ligne" style="gap:8px;margin-top:8px"><input id="rs-q" type="number" inputmode="decimal" step="any" min="0" value="${s.qte}">
      <select id="rs-u">${R_UNITES.map(u => `<option${u === s.unite ? ' selected' : ''}>${u}</option>`).join('')}</select></div>
    <div class="defile" style="margin-top:10px">${R_LIEUX.map(([l, lib]) => `<button class="puce${l === (s.lieu || 'placard') ? ' on' : ''}" data-l="${l}">${lib}</button>`).join('')}</div>
    <label class="champ">À consommer avant (facultatif)</label><input id="rs-per" type="date" value="${esc(s.peremption || '')}">
    <div class="ligne" style="gap:8px;margin-top:12px"><button class="btn" id="rs-ok" style="flex:1">Enregistrer</button>${k != null ? '<button class="btn danger" id="rs-suppr">Retirer</button>' : ''}</div>`);
  document.querySelectorAll('#r-feuille [data-l]').forEach(b => b.onclick = () => { s.lieu = b.dataset.l; document.querySelectorAll('#r-feuille [data-l]').forEach(x => x.classList.toggle('on', x === b)); });
  $('#rs-x').onclick = rFermer;
  $('#rs-ok').onclick = async () => {
    s.nom = $('#rs-nom').value.trim(); s.qte = +$('#rs-q').value || 0; s.unite = $('#rs-u').value; s.peremption = $('#rs-per').value;
    if (!s.nom || !s.qte) return toast('Nom et quantité nécessaires', true);
    if (k == null) {   // même produit, même endroit : on additionne
      const deja = d.stock.find(x => rCle(x.nom) === rCle(s.nom) && (x.lieu || 'placard') === s.lieu && rBase(1, x.unite)[1] === rBase(1, s.unite)[1]);
      if (deja) { const [a] = rBase(deja.qte, deja.unite), [b] = rBase(s.qte, s.unite), f = ['kg', 'L'].includes(deja.unite) ? 1000 : 1; deja.qte = Math.round((a + b) / f * 1000) / 1000; }
      else d.stock.push(s);
    } else d.stock[k] = s;
    await Stock.ecrire('repas_stock', d.stock); rFermer(); toast('Stock mis à jour ✓'); vueRepas(); rPlanifier();
  };
  if (k != null) $('#rs-suppr').onclick = async () => { d.stock.splice(k, 1); await Stock.ecrire('repas_stock', d.stock); rFermer(); vueRepas(); };
}

// ---------- 4. Courses (et leur total)
function rCourses(z, d) {
  const auto = rBesoins(d), coches = new Set(d.coches);
  const lignes = [...auto, ...d.extras.map((e, k) => ({...e, cle: 'x' + k, extra: k}))];
  let total = 0, sansPrix = 0;
  for (const l of lignes) { const p = rPrixLigne(l, d.prix); l.p = p; if (p) total += p.total; else sansPrix++; }
  const rayons = {};
  lignes.forEach(l => (rayons[rRayon(l.nom, d.prix)] = rayons[rRayon(l.nom, d.prix)] || []).push(l));
  const ordre = [...R_RAYONS.map(r => r[0]), 'Autres'].filter(r => rayons[r]);
  const reste = lignes.filter(l => !coches.has(l.cle)).length;
  z.innerHTML = `
    <div class="carte r-total"><div><small>Total estimé</small><b>${rEuro(total)}</b>${sansPrix ? `<small>${sansPrix} article${sansPrix > 1 ? 's' : ''} sans prix</small>` : ''}</div>
      <div><small>Budget</small><b class="${d.budget && total > d.budget ? 'r-trop' : ''}">${d.budget ? rEuro(d.budget) : '—'}</b><a href="#" id="r-budget">${d.budget ? 'modifier' : 'définir'}</a></div></div>
    ${lignes.length ? `<p class="note">Calculée d'après ton planning des 7 prochains jours, moins ton stock. Touche le prix pour le changer.</p>
      ${ordre.map(r => `<h2>${esc(r)}</h2><div class="liste">${rayons[r].map(l => `<div class="rangee r-cligne${coches.has(l.cle) ? ' coche' : ''}" data-c="${esc(l.cle)}">
        <input type="checkbox" class="r-ck" ${coches.has(l.cle) ? 'checked' : ''}>
        <span class="txt"><span>${esc(l.nom)}<small>${esc(rJoli(l.qte, l.unite))}${l.p?.taille ? ` → ${l.p.paquets} × ${esc(l.p.taille)}` : ''}${l.pour ? ' · ' + esc(l.pour.slice(0, 2).join(', ')) : ' · ajouté'}</small></span>
        <button class="r-prix" data-n="${esc(l.nom)}" data-u="${esc(l.unite)}">${l.p ? rEuro(l.p.total) : '+ prix'}</button>
        ${l.extra != null ? `<button class="r-x" data-e="${l.extra}">✕</button>` : ''}</span></div>`).join('')}</div>`).join('')}`
      : '<div class="carte vide">Rien à acheter 👍<br>Ajoute des repas dans la Semaine, ou un article ci-dessous.</div>'}
    <div class="ligne" style="gap:8px;margin-top:14px"><input id="r-xnom" placeholder="Ajouter (dentifrice, eau…)"><button class="btn petit" id="r-xadd">+</button></div>
    ${lignes.length ? `<button class="btn plein" id="r-fini" style="margin-top:14px">🧺 J'ai fait les courses (${lignes.length - reste}/${lignes.length})</button>
      <button class="btn sec plein" id="r-partager" style="margin-top:8px">Partager la liste</button>` : ''}`;
  z.querySelectorAll('.r-ck').forEach(c => c.onchange = async () => {
    const k = c.closest('[data-c]').dataset.c; c.checked ? coches.add(k) : coches.delete(k);
    await Stock.ecrire('repas_coches', [...coches]); c.closest('.r-cligne').classList.toggle('coche', c.checked);
    const b = $('#r-fini'); if (b) b.textContent = `🧺 J'ai fait les courses (${[...coches].filter(x => lignes.some(l => l.cle === x)).length}/${lignes.length})`;
  });
  z.querySelectorAll('.r-prix').forEach(b => b.onclick = () => rFeuillePrix(d, b.dataset.n, b.dataset.u));
  z.querySelectorAll('.r-x[data-e]').forEach(b => b.onclick = async () => { d.extras.splice(+b.dataset.e, 1); await Stock.ecrire('repas_extras', d.extras); vueRepas(); });
  $('#r-xadd').onclick = async () => { const n = $('#r-xnom').value.trim(); if (!n) return; d.extras.push({nom: n, qte: 1, unite: 'pièce'}); await Stock.ecrire('repas_extras', d.extras); vueRepas(); };
  $('#r-budget').onclick = async e => {
    e.preventDefault(); const v = prompt('Budget courses par semaine (€) — vide pour aucun', d.budget || '');
    if (v === null) return; await Stock.ecrire('repas_budget', Math.max(0, parseFloat(String(v).replace(',', '.')) || 0)); vueRepas();
  };
  if ($('#r-fini')) $('#r-fini').onclick = async () => {
    const achetes = lignes.filter(l => coches.has(l.cle));
    if (!achetes.length) return toast('Coche ce que tu as acheté', true);
    for (const l of achetes) {
      if (l.extra != null) continue;   // les articles ajoutés à la main ne vont pas dans le stock
      const p = d.prix[rCle(l.nom)], [pq, pu] = p ? rBase(p.pour || 1, p.unite || l.unite) : [l.qte, l.unite];
      const qte = l.p && pu === l.unite ? l.p.paquets * pq : l.qte;
      const s = d.stock.find(x => rCle(x.nom) === rCle(l.nom) && rBase(1, x.unite)[1] === l.unite);
      const lieu = /Frais|Viande/.test(rRayon(l.nom, d.prix)) ? 'frigo' : /Surgel/.test(rRayon(l.nom, d.prix)) ? 'congel' : 'placard';
      if (s) { const [a] = rBase(s.qte, s.unite), f = ['kg', 'L'].includes(s.unite) ? 1000 : 1; s.qte = Math.round((a + qte) / f * 1000) / 1000; }
      else d.stock.push({nom: l.nom, qte: Math.round(qte * 1000) / 1000, unite: l.unite, lieu});
    }
    d.extras = d.extras.filter((e, k) => !coches.has('x' + k));
    await Stock.ecrire('repas_stock', d.stock); await Stock.ecrire('repas_extras', d.extras); await Stock.ecrire('repas_coches', []);
    toast(`${achetes.length} article${achetes.length > 1 ? 's' : ''} rangé${achetes.length > 1 ? 's' : ''} dans le stock ✓`); vueRepas();
  };
  if ($('#r-partager')) $('#r-partager').onclick = async () => {
    const txt = '🛒 Courses\n' + ordre.map(r => `\n${r}\n` + rayons[r].map(l => `- ${l.nom} (${rJoli(l.qte, l.unite)})`).join('\n')).join('\n') + `\n\nTotal estimé : ${rEuro(total)}`;
    const Share = plugin('Share');
    try { if (Share) await Share.share({title: 'Liste de courses', text: txt}); else if (navigator.share) await navigator.share({text: txt}); else { await navigator.clipboard.writeText(txt); toast('Liste copiée ✓'); } } catch (e) {}
  };
}

function rFeuillePrix(d, nom, unite) {
  const p = d.prix[rCle(nom)] || {prix: '', pour: ['g', 'ml'].includes(unite) ? 500 : 1, unite: unite === 'g' ? 'g' : unite === 'ml' ? 'ml' : unite, rayon: ''};
  rFeuille(`
    <div class="r-ftete"><b>Prix : ${esc(nom)}</b><button class="btn sec petit" id="rp-x">Fermer</button></div>
    <p class="note">Le prix d'un paquet tel que tu l'achètes (ex. : 1,20 € pour 500 g).</p>
    <div class="ligne" style="gap:8px"><input id="rp-prix" type="number" inputmode="decimal" step="0.01" min="0" placeholder="Prix €" value="${p.prix}">
      <span>€ pour</span><input id="rp-pour" type="number" inputmode="decimal" step="any" min="0" value="${p.pour}" style="width:80px">
      <select id="rp-u">${R_UNITES.map(u => `<option${u === p.unite ? ' selected' : ''}>${u}</option>`).join('')}</select></div>
    <label class="champ">Rayon</label><select id="rp-r">${[...R_RAYONS.map(r => r[0]), 'Autres'].map(r => `<option${r === rRayon(nom, d.prix) ? ' selected' : ''}>${r}</option>`).join('')}</select>
    <button class="btn plein" id="rp-ok" style="margin-top:12px">Enregistrer</button>`);
  $('#rp-x').onclick = rFermer;
  $('#rp-ok').onclick = async () => {
    const prix = parseFloat(String($('#rp-prix').value).replace(',', '.'));
    d.prix[rCle(nom)] = {prix: prix > 0 ? prix : 0, pour: +$('#rp-pour').value || 1, unite: $('#rp-u').value, rayon: $('#rp-r').value};
    await Stock.ecrire('repas_prix', d.prix); rFermer(); vueRepas();
  };
}

// ---------- 5. Rappels programmables (notifications de l'iPhone, même Jarvis fermé)
const R_RAPPELS_DEPART = [
  {id: 1, titre: '🛒 Fais ta liste de courses', heure: '18:00', jours: [7], actif: true},
  {id: 2, titre: '🥡 N\'oublie pas ta lunchbox', heure: '07:00', jours: [1, 2, 3, 4, 5], actif: false},
  {id: 3, titre: '🍽️ Qu\'est-ce que tu manges ce soir ?', heure: '18:30', jours: [1, 2, 3, 4, 5, 6, 7], actif: false},
];
function rRappels(z, d) {
  const rap = d.rappels || R_RAPPELS_DEPART;
  const auto = d.rappelsAuto ?? true;
  const J = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
  z.innerHTML = `
    ${!LocalNotifications ? '<div class="carte vide">Les rappels marchent dans l\'app Jarvis installée sur l\'iPhone.</div>' : ''}
    <div class="liste">${rap.map((r, k) => `<div class="r-rappel" data-k="${k}">
      <div class="ligne" style="gap:8px"><input class="t" value="${esc(r.titre)}"><input class="h" type="time" value="${esc(r.heure)}"><input class="a" type="checkbox" ${r.actif ? 'checked' : ''}></div>
      <div class="ligne" style="gap:6px;margin-top:8px">${J.map((j, i) => `<button class="r-jb${r.jours.includes(i + 1) ? ' on' : ''}" data-j="${i + 1}">${j}</button>`).join('')}
        <button class="r-x" aria-label="Supprimer">✕</button></div></div>`).join('')}</div>
    <button class="btn sec plein" id="r-radd" style="margin-top:10px">+ Nouveau rappel</button>
    <h2>Automatique</h2>
    <div class="carte"><label class="ligne" style="justify-content:space-between"><span>❄️ Sortir du congélateur la veille à 20 h<br><small class="note">quand un repas prévu utilise un produit du congélateur</small></span>
      <input type="checkbox" id="r-auto" ${auto ? 'checked' : ''}></label></div>
    <button class="btn plein" id="r-rsave" style="margin-top:14px">Enregistrer les rappels</button>`;
  const lire = () => [...z.querySelectorAll('.r-rappel')].map((el, k) => ({id: rap[k]?.id || Date.now() % 100000 + k,
    titre: el.querySelector('.t').value.trim() || 'Rappel', heure: el.querySelector('.h').value || '12:00', actif: el.querySelector('.a').checked,
    jours: [...el.querySelectorAll('.r-jb.on')].map(b => +b.dataset.j)}));
  z.querySelectorAll('.r-jb').forEach(b => b.onclick = () => b.classList.toggle('on'));
  z.querySelectorAll('.r-rappel .r-x').forEach(b => b.onclick = async () => { const l = lire(); l.splice(+b.closest('.r-rappel').dataset.k, 1); await Stock.ecrire('repas_rappels', l); vueRepas(); });
  $('#r-radd').onclick = async () => { const l = lire(); l.push({id: Date.now() % 100000, titre: 'Rappel', heure: '12:00', jours: [1, 2, 3, 4, 5], actif: true}); await Stock.ecrire('repas_rappels', l); vueRepas(); };
  $('#r-rsave').onclick = async () => {
    const l = lire();
    if (l.some(r => r.actif && !r.jours.length)) return toast('Choisis au moins un jour pour chaque rappel actif', true);
    await Stock.ecrire('repas_rappels', l); await Stock.ecrire('repas_rappels_auto', $('#r-auto').checked);
    const n = await rPlanifier(true);
    toast(n == null ? 'Enregistré (notifications non autorisées)' : `Rappels programmés ✓ (${n})`, n == null);
  };
  Stock.lire('repas_rappels_auto', true).then(v => { const c = $('#r-auto'); if (c) c.checked = v; });
}

// programme toutes les notifications « Repas » (ids 70000-79999)
async function rPlanifier(demander) {
  if (typeof LocalNotifications === 'undefined' || !LocalNotifications) return null;
  try {
    const pend = await LocalNotifications.getPending();
    const nos = (pend.notifications || []).filter(n => n.id >= 70000 && n.id < 80000);
    if (nos.length) await LocalNotifications.cancel({notifications: nos.map(n => ({id: n.id}))});
    if (!(await notifOk('repas'))) return 0;
    let perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted' && demander) perm = await LocalNotifications.requestPermissions();
    if (perm.display !== 'granted') return null;
    const d = await rLire(), rap = d.rappels || R_RAPPELS_DEPART, notifs = [];
    for (const r of rap) {
      if (!r.actif) continue;
      const [hh, mm] = r.heure.split(':').map(Number);
      // iOS : 1 = dimanche … 7 = samedi
      for (const j of r.jours) notifs.push({id: 70000 + (r.id % 1000) * 10 + j, title: r.titre, body: 'Rappel Repas · Jarvis',
        schedule: {on: {weekday: j === 7 ? 1 : j + 1, hour: hh, minute: mm}, allowWhileIdle: true}, extra: {repas: true}});
    }
    if (await Stock.lire('repas_rappels_auto', true)) {   // décongeler la veille à 20 h
      const congel = new Set(d.stock.filter(s => s.lieu === 'congel').map(s => rCle(s.nom)));
      for (let k = 1; k <= 7; k++) {
        const jour = dateLocale(new Date(Date.now() + k * 864e5)), rep = d.planning[jour] || {};
        const aSortir = new Set();
        for (const m of ['midi', 'soir']) { const rec = rep[m]?.recette && d.recettes.find(x => x.id === rep[m].recette);
          if (rec && !rep[m].mange) rec.ingr.forEach(i => congel.has(rCle(i.nom)) && aSortir.add(i.nom)); }
        if (!aSortir.size) continue;
        const veille = new Date(jour + 'T20:00'); veille.setDate(veille.getDate() - 1);
        if (veille > new Date()) notifs.push({id: 79000 + k, title: '❄️ Sors du congélateur', body: `${[...aSortir].join(', ')} pour demain`,
          schedule: {at: veille, allowWhileIdle: true}, extra: {repas: true}});
      }
    }
    if (notifs.length) await LocalNotifications.schedule({notifications: notifs.slice(0, 12)});
    return notifs.length;
  } catch (e) { console.warn('rappels repas', e); return null; }
}

// pour l'accueil : nombre d'articles à acheter pour les 7 prochains jours
async function repasACheter() { const d = await rLire(), c = new Set(d.coches); return rBesoins(d).filter(l => !c.has(l.cle)).length; }
