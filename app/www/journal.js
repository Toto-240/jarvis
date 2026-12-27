/* Jarvis — Ma journée : on note au fil de la journée ce qu'on a fait, et on retrouve tout par jour, par mois et par année.
   Clé : journal_jours {"AAAA-MM-JJ": {h: humeur 1-5, e: [{id, t:"HH:MM", x: texte, c: catégorie, s: moment fort}], n: note du soir}}.
   Rappel du soir : notification 85000 (clé journal_rappel "HH:MM"). Chargé avant app.js. */

const JO_CATS = [
  ['ecole', '🎓', 'École'], ['travail', '💼', 'Travail'], ['projet', '💻', 'Projet / code'], ['sport', '🏃', 'Sport'],
  ['amis', '👥', 'Amis'], ['famille', '🏡', 'Famille'], ['jeux', '🎮', 'Jeux'], ['ecran', '🎬', 'Film / série'],
  ['sortie', '🚶', 'Sortie'], ['repas', '🍽', 'Repas'], ['achat', '🛍', 'Achat'], ['autre', '📌', 'Autre'],
];
const JO_HUMEURS = ['😢', '😕', '😐', '🙂', '😄'];
const JO_NOTIF = 85000;
const JO_MOTS = [
  ['ecole', /\b(cours|ds|exam|partiel|ecam|tp|td|réviser|révision|revision|devoir|prof|classe|école|ecole|moodle)\b/i],
  ['travail', /\b(alternance|boulot|travail|entretien|stage|cv|candidature|iziA|entreprise)\b/i],
  ['projet', /\b(code|coder|jarvis|appli|app|python|site|programm|github|raspberry|linux)\w*/i],
  ['sport', /\b(sport|foot|muscu|salle|course|courir|vélo|velo|piscine|nager|basket|marche|footing)\b/i],
  ['jeux', /\b(jeu|jeux|joué|jouer|gta|aniimo|supremacy|échecs|echecs|partie|switch|ps5|pc gamer|barbu|tarot|belote|cartes)\b/i],
  ['ecran', /\b(film|série|serie|ciné|cine|cinéma|netflix|épisode|episode|stream|twitch|youtube)\b/i],
  ['amis', /\b(potes?|amis?|copains?|soirée|soiree)\b/i],
  ['famille', /\b(famille|parents?|mère|mere|père|pere|maman|papa|frère|frere|sœur|soeur|grand-?m[eè]re|grand-?p[eè]re|cousin\w*|noël|noel)\b/i],
  ['repas', /\b(mangé|manger|resto|restaurant|repas|déjeuner|dejeuner|dîner|diner|petit-déj|cuisine|cuisiné)\b/i],
  ['sortie', /\b(sorti|sortie|balade|promenade|ville|visite|voyage|parc|musée|musee)\b/i],
  ['achat', /\b(acheté|achat|commandé|commande|courses|magasin)\b/i],
];
let JO_VUE = 'jour', JO_JOUR = null, JO_MOIS = null, JO_AN = null, JO_CAT = null, JO_CHERCHE = '';

const joCle = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const joAuj = () => joCle(new Date());
const joDate = k => new Date(k + 'T12:00');
const joDecale = (k, n) => { const d = joDate(k); d.setDate(d.getDate() + n); return joCle(d); };
const joCat = c => JO_CATS.find(x => x[0] === c) || null;
const joDevine = txt => (JO_MOTS.find(([, re]) => re.test(txt)) || [null])[0];
const joJours = () => Stock.lire('journal_jours', {});
const joSauver = j => Stock.ecrire('journal_jours', j);
const joPlein = j => j && ((j.e && j.e.length) || j.h || (j.n && j.n.trim()));
const JO_MOIS_NOMS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const joMaj = s => s.charAt(0).toUpperCase() + s.slice(1);
function joSerie(jours) {
  let k = joAuj(), n = 0;
  if (!joPlein(jours[k])) k = joDecale(k, -1);
  while (joPlein(jours[k])) { n++; k = joDecale(k, -1); }
  return n;
}

async function vueJournal() {
  const zone = $('#vue');
  if (!JO_JOUR) JO_JOUR = joAuj();
  const jours = await joJours();
  const onglets = `<div class="jo-onglets">${[['jour', 'Jour'], ['mois', 'Mois'], ['annee', 'Année'], ['chercher', '🔍']].map(([v, t]) =>
    `<button class="${JO_VUE === v ? 'on' : ''}" data-v="${v}">${t}</button>`).join('')}</div>`;
  if (JO_VUE === 'mois') zone.innerHTML = onglets + joHtmlMois(jours);
  else if (JO_VUE === 'annee') zone.innerHTML = onglets + joHtmlAnnee(jours);
  else if (JO_VUE === 'chercher') zone.innerHTML = onglets + joHtmlChercher(jours);
  else zone.innerHTML = onglets + await joHtmlJour(jours);
  zone.querySelectorAll('.jo-onglets [data-v]').forEach(b => b.onclick = () => { JO_VUE = b.dataset.v; vueJournal(); });
  if (JO_VUE === 'jour') joBrancherJour(jours);
  if (JO_VUE === 'mois') joBrancherMois();
  if (JO_VUE === 'annee') zone.querySelectorAll('[data-mois]').forEach(b => b.onclick = () => { JO_MOIS = b.dataset.mois; JO_VUE = 'mois'; vueJournal(); });
  if (JO_VUE === 'chercher') {
    const c = $('#jo-q'); c.focus(); c.setSelectionRange(c.value.length, c.value.length);
    c.oninput = () => { JO_CHERCHE = c.value; $('#jo-res').innerHTML = joResultats(jours); joBrancherLiens(); };
    joBrancherLiens();
  }
}
const joBrancherLiens = () => document.querySelectorAll('[data-jour]').forEach(b => b.onclick = () => { JO_JOUR = b.dataset.jour; JO_VUE = 'jour'; vueJournal(); });

// ---------- un jour
async function joHtmlJour(jours) {
  const k = JO_JOUR, j = jours[k] || {}, auj = joAuj();
  const d = joDate(k), titre = joMaj(d.toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long'})) + (d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '');
  const rel = k === auj ? 'Aujourd\'hui' : k === joDecale(auj, -1) ? 'Hier' : '';
  const e = (j.e || []).slice().sort((a, b) => a.t.localeCompare(b.t));
  const serie = joSerie(jours);
  const rappel = await Stock.lire('journal_rappel', null);
  const enfants = JO_CATS.map(([c, i, n]) => `<button class="${JO_CAT === c ? 'on' : ''}" data-c="${c}">${i} ${n}</button>`).join('');
  return `
    <div class="jo-date"><button id="jo-prec" aria-label="Jour précédent">‹</button>
      <div><small>${rel || '&nbsp;'}</small><b>${esc(titre)}</b></div>
      <button id="jo-suiv" aria-label="Jour suivant" ${k >= auj ? 'disabled' : ''}>›</button></div>
    ${k !== auj ? '<button class="jo-auj" id="jo-auj">Revenir à aujourd\'hui</button>' : ''}
    ${serie > 1 ? `<div class="jo-serie">🔥 ${serie} jours d'affilée</div>` : ''}
    <div class="jo-carte"><label>Ta journée</label><div class="jo-humeurs">${JO_HUMEURS.map((h, i) => `<button class="${j.h === i + 1 ? 'on' : ''}" data-h="${i + 1}">${h}</button>`).join('')}</div></div>
    <div class="jo-carte jo-ajout">
      <textarea id="jo-txt" rows="2" placeholder="Qu'est-ce que tu as fait ? (tu peux dicter avec le micro du clavier)"></textarea>
      <div class="jo-cats" id="jo-cats">${enfants}</div>
      <div class="jo-ajl"><input id="jo-heure" type="time" value="${k === auj ? new Date().toTimeString().slice(0, 5) : '12:00'}"><button class="btn" id="jo-add">Ajouter</button></div>
    </div>
    ${e.length ? `<div class="jo-liste">${e.map(x => { const c = joCat(x.c); return `<button class="jo-item${x.s ? ' fort' : ''}" data-id="${esc(x.id)}">
        <span class="jo-h">${esc(x.t)}</span><span class="jo-ci">${c ? c[1] : '•'}</span><span class="jo-x">${esc(x.x)}</span>
        <span class="jo-etoile" data-s="${esc(x.id)}">${x.s ? '⭐' : '☆'}</span></button>`; }).join('')}</div>`
      : `<div class="carte vide">${k === auj ? 'Rien de noté pour l\'instant. Ajoute ce que tu fais au fil de la journée.' : 'Rien de noté ce jour-là.'}</div>`}
    <div class="jo-carte"><label>Le mot de la fin <small>ce que tu retiens de la journée</small></label>
      <textarea id="jo-note" rows="3" placeholder="Une phrase sur ta journée…">${esc(j.n || '')}</textarea></div>
    <label class="ligne jo-rappel"><span>🔔 Rappel chaque soir<br><small class="note">Pour penser à remplir ta journée</small></span>
      <span class="jo-rappel-d"><input type="time" id="jo-rh" value="${rappel || '21:30'}" ${rappel ? '' : 'disabled'}><input type="checkbox" id="jo-ron" ${rappel ? 'checked' : ''}></span></label>
    <p class="source">Tout reste sur ton iPhone (et dans la sauvegarde de Jarvis).</p>`;
}

function joBrancherJour(jours) {
  const k = JO_JOUR;
  const jour = () => (jours[k] = jours[k] || {e: []});
  $('#jo-prec').onclick = () => { JO_JOUR = joDecale(k, -1); vueJournal(); };
  $('#jo-suiv').onclick = () => { if (k < joAuj()) { JO_JOUR = joDecale(k, 1); vueJournal(); } };
  if ($('#jo-auj')) $('#jo-auj').onclick = () => { JO_JOUR = joAuj(); vueJournal(); };
  document.querySelectorAll('[data-h]').forEach(b => b.onclick = async () => {
    const j = jour(), v = +b.dataset.h; j.h = j.h === v ? null : v; await joSauver(jours);
    document.querySelectorAll('[data-h]').forEach(x => x.classList.toggle('on', +x.dataset.h === j.h));
  });
  let catAuto = true;
  const marquer = () => document.querySelectorAll('#jo-cats [data-c]').forEach(x => x.classList.toggle('on', x.dataset.c === JO_CAT));
  document.querySelectorAll('#jo-cats [data-c]').forEach(b => b.onclick = () => { JO_CAT = JO_CAT === b.dataset.c ? null : b.dataset.c; catAuto = false; marquer(); });
  $('#jo-txt').oninput = () => { if (catAuto) { JO_CAT = joDevine($('#jo-txt').value); marquer(); } };
  const ajouter = async () => {
    const x = $('#jo-txt').value.trim();
    if (!x) return $('#jo-txt').focus();
    const j = jour(); j.e = j.e || [];
    j.e.push({id: Date.now().toString(36), t: $('#jo-heure').value || '12:00', x: x.slice(0, 600), c: JO_CAT || joDevine(x) || null, s: false});
    await joSauver(jours); JO_CAT = null; vueJournal();
    toast('Ajouté ✓');
  };
  $('#jo-add').onclick = ajouter;
  $('#jo-txt').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ajouter(); } };
  let minuterie = null;
  $('#jo-note').oninput = () => { clearTimeout(minuterie); minuterie = setTimeout(async () => { jour().n = $('#jo-note').value; await joSauver(jours); }, 500); };
  $('#jo-note').onblur = async () => { clearTimeout(minuterie); if ((jours[k] && jours[k].n || '') !== $('#jo-note').value) { jour().n = $('#jo-note').value; await joSauver(jours); } };
  document.querySelectorAll('.jo-item').forEach(b => b.onclick = async ev => {
    const it = jour().e.find(x => x.id === b.dataset.id); if (!it) return;
    if (ev.target.closest('[data-s]')) { it.s = !it.s; await joSauver(jours); vueJournal(); if (it.s) toast('⭐ Moment fort'); return; }
    joFeuilleItem(jours, k, it);
  });
  $('#jo-ron').onchange = async () => {
    $('#jo-rh').disabled = !$('#jo-ron').checked;
    const h = $('#jo-ron').checked ? $('#jo-rh').value || '21:30' : null;
    if (await joPlanifier(h)) { await Stock.ecrire('journal_rappel', h); toast(h ? `Rappel chaque soir à ${h.replace(':', ' h ')} 🔔` : 'Rappel désactivé'); }
    else $('#jo-ron').checked = false;
  };
  $('#jo-rh').onchange = async () => { const h = $('#jo-rh').value; if (h && await joPlanifier(h)) { await Stock.ecrire('journal_rappel', h); toast(`Rappel à ${h.replace(':', ' h ')} 🔔`); } };
}

function joFeuilleItem(jours, k, it) {
  rFeuille(`<div class="r-ftete"><b>Modifier</b><button class="btn sec petit" onclick="rFermer()">Annuler</button></div>
    <div class="ca-f">
      <textarea id="jf-txt" class="ca-in" rows="3">${esc(it.x)}</textarea>
      <div class="jo-cats" id="jf-cats">${JO_CATS.map(([c, i, n]) => `<button class="${it.c === c ? 'on' : ''}" data-c="${c}">${i} ${n}</button>`).join('')}</div>
      <div class="jo-ajl"><input id="jf-heure" type="time" value="${esc(it.t)}"><label class="cr-coche"><input type="checkbox" id="jf-s" ${it.s ? 'checked' : ''}> ⭐ Moment fort</label></div>
      <button class="btn ca-go" id="jf-ok">Enregistrer</button>
      <button class="btn sec ca-rouge ca-go" id="jf-sup">Supprimer</button></div>`);
  let cat = it.c;
  document.querySelectorAll('#jf-cats [data-c]').forEach(b => b.onclick = () => { cat = cat === b.dataset.c ? null : b.dataset.c;
    document.querySelectorAll('#jf-cats [data-c]').forEach(x => x.classList.toggle('on', x.dataset.c === cat)); });
  $('#jf-ok').onclick = async () => {
    const x = $('#jf-txt').value.trim(); if (!x) return;
    Object.assign(it, {x: x.slice(0, 600), c: cat, t: $('#jf-heure').value || it.t, s: $('#jf-s').checked});
    await joSauver(jours); rFermer(); vueJournal();
  };
  $('#jf-sup').onclick = async () => {
    jours[k].e = jours[k].e.filter(x => x !== it);
    if (!joPlein(jours[k])) delete jours[k];
    await joSauver(jours); rFermer(); vueJournal(); toast('Supprimé');
  };
}

// ---------- un mois : calendrier et récap
function joStats(jours, prefixe) {
  const cles = Object.keys(jours).filter(k => k.startsWith(prefixe) && joPlein(jours[k])).sort();
  const cats = {}, forts = [], humeurs = [];
  let n = 0;
  for (const k of cles) {
    const j = jours[k];
    if (j.h) humeurs.push(j.h);
    for (const e of j.e || []) { n++; const c = e.c || 'aucune'; cats[c] = (cats[c] || 0) + 1; if (e.s) forts.push([k, e]); }
  }
  const moy = humeurs.length ? humeurs.reduce((s, v) => s + v, 0) / humeurs.length : null;
  return {cles, cats: Object.entries(cats).sort((a, b) => b[1] - a[1]), forts, n, moy};
}
const joHumeurMoy = m => m == null ? '—' : JO_HUMEURS[Math.round(m) - 1];
function joBarres(cats, n) {
  if (!cats.length) return '';
  const max = cats[0][1];
  return `<div class="jo-barres">${cats.slice(0, 8).map(([c, v]) => { const k = joCat(c);
    return `<div class="jo-barre"><span>${k ? k[1] + ' ' + k[2] : '• Sans catégorie'}</span><i style="--l:${Math.max(6, v / max * 100)}%"></i><b>${v}</b></div>`; }).join('')}</div>`;
}
function joFortsHtml(forts, lim) {
  if (!forts.length) return '<small class="ca-doux">Touche ☆ sur une activité pour la garder comme moment fort.</small>';
  return `<div class="jo-liste">${forts.slice(-lim).reverse().map(([k, e]) => { const c = joCat(e.c);
    return `<button class="jo-item fort" data-jour="${k}"><span class="jo-h">${joDate(k).toLocaleDateString('fr-FR', {day: 'numeric', month: 'short'})}</span><span class="jo-ci">${c ? c[1] : '•'}</span><span class="jo-x">${esc(e.x)}</span></button>`; }).join('')}</div>`;
}
function joHtmlMois(jours) {
  if (!JO_MOIS) JO_MOIS = joAuj().slice(0, 7);
  const [a, m] = JO_MOIS.split('-').map(Number), auj = joAuj();
  const premier = new Date(a, m - 1, 1), nb = new Date(a, m, 0).getDate(), decal = (premier.getDay() + 6) % 7;
  const st = joStats(jours, JO_MOIS);
  const cases = [];
  for (let i = 0; i < decal; i++) cases.push('<span></span>');
  for (let d = 1; d <= nb; d++) {
    const k = `${JO_MOIS}-${String(d).padStart(2, '0')}`, j = jours[k], plein = joPlein(j);
    cases.push(`<button class="jo-case${plein ? ' plein' : ''}${k === auj ? ' auj' : ''}" data-jour="${k}" ${k > auj ? 'disabled' : ''}>
      <small>${d}</small><span>${j && j.h ? JO_HUMEURS[j.h - 1] : plein ? '<i class="jo-pt"></i>' : ''}</span>${j && j.e && j.e.length ? `<em>${j.e.length}</em>` : ''}</button>`);
  }
  return `
    <div class="jo-date"><button id="jo-mprec">‹</button><div><small>${a}</small><b>${joMaj(JO_MOIS_NOMS[m - 1])}</b></div>
      <button id="jo-msuiv" ${JO_MOIS >= auj.slice(0, 7) ? 'disabled' : ''}>›</button></div>
    <div class="jo-cal"><div class="jo-sem">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(x => `<span>${x}</span>`).join('')}</div><div class="jo-grille">${cases.join('')}</div></div>
    <div class="jo-chiffres"><span><b>${st.cles.length}</b><small>jour${st.cles.length > 1 ? 's' : ''} notés</small></span><span><b>${st.n}</b><small>activités</small></span><span><b>${joHumeurMoy(st.moy)}</b><small>humeur moyenne</small></span></div>
    ${st.n ? `<div class="jo-carte"><label>Ce que tu as fait</label>${joBarres(st.cats, st.n)}</div>` : ''}
    <div class="jo-carte"><label>⭐ Moments forts du mois</label>${joFortsHtml(st.forts, 30)}</div>
    ${st.cles.length ? `<div class="jo-carte"><label>Jour par jour</label><div class="jo-jours">${st.cles.slice().reverse().map(k => { const j = jours[k];
      return `<button class="jo-jr" data-jour="${k}"><b>${joMaj(joDate(k).toLocaleDateString('fr-FR', {weekday: 'short', day: 'numeric'}))} ${j.h ? JO_HUMEURS[j.h - 1] : ''}</b>
        <span>${esc((j.e || []).slice().sort((x, y) => x.t.localeCompare(y.t)).map(e => e.x).join(' · ') || j.n || '')}</span></button>`; }).join('')}</div></div>` : ''}`;
}
function joBrancherMois() {
  const [a, m] = JO_MOIS.split('-').map(Number);
  const aller2 = n => { const d = new Date(a, m - 1 + n, 1); JO_MOIS = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; vueJournal(); };
  $('#jo-mprec').onclick = () => aller2(-1);
  $('#jo-msuiv').onclick = () => { if (JO_MOIS < joAuj().slice(0, 7)) aller2(1); };
  joBrancherLiens();
}

// ---------- une année
function joHtmlAnnee(jours) {
  if (!JO_AN) JO_AN = new Date().getFullYear();
  const an = JO_AN, maintenant = joAuj().slice(0, 7), st = joStats(jours, String(an));
  const ans = [...new Set(Object.keys(jours).map(k => +k.slice(0, 4)))].concat([new Date().getFullYear()]);
  return `
    <div class="jo-date"><button id="jo-aprec" ${an <= Math.min(...ans) ? 'disabled' : ''}>‹</button><div><small>Ton année</small><b>${an}</b></div>
      <button id="jo-asuiv" ${an >= new Date().getFullYear() ? 'disabled' : ''}>›</button></div>
    <div class="jo-chiffres"><span><b>${st.cles.length}</b><small>jours notés</small></span><span><b>${st.n}</b><small>activités</small></span><span><b>${st.forts.length}</b><small>moments forts</small></span></div>
    <div class="jo-mois">${JO_MOIS_NOMS.map((nom, i) => { const cle = `${an}-${String(i + 1).padStart(2, '0')}`, s = joStats(jours, cle), futur = cle > maintenant;
      const top = s.cats.filter(c => c[0] !== 'aucune').slice(0, 3).map(c => joCat(c[0])[1]).join('');
      return `<button class="jo-m${s.cles.length ? ' plein' : ''}" data-mois="${cle}" ${futur ? 'disabled' : ''}><b>${joMaj(nom)}</b>
        <span>${s.cles.length ? `${s.cles.length} j · ${s.n} act.` : futur ? '' : '—'}</span><em>${s.moy != null ? joHumeurMoy(s.moy) : ''} ${top}</em></button>`; }).join('')}</div>
    ${st.n ? `<div class="jo-carte"><label>Ton année en activités</label>${joBarres(st.cats, st.n)}</div>` : ''}
    <div class="jo-carte"><label>⭐ Moments forts de l'année</label>${joFortsHtml(st.forts, 50)}</div>`;
}

// ---------- recherche dans tout le journal
function joResultats(jours) {
  const q = JO_CHERCHE.trim().toLowerCase();
  if (q.length < 2) return '<small class="ca-doux">Tape au moins 2 lettres : un mot, un nom, un lieu…</small>';
  const res = [];
  for (const k of Object.keys(jours).sort().reverse()) {
    const j = jours[k];
    for (const e of j.e || []) if (e.x.toLowerCase().includes(q)) res.push([k, e]);
    if (j.n && j.n.toLowerCase().includes(q)) res.push([k, {x: j.n, c: null, note: true}]);
  }
  if (!res.length) return '<div class="carte vide">Rien trouvé.</div>';
  return `<small class="ca-doux">${res.length} résultat${res.length > 1 ? 's' : ''}</small><div class="jo-liste">${res.slice(0, 200).map(([k, e]) => { const c = joCat(e.c);
    return `<button class="jo-item" data-jour="${k}"><span class="jo-h">${joDate(k).toLocaleDateString('fr-FR', {day: 'numeric', month: 'short', year: '2-digit'})}</span>
      <span class="jo-ci">${e.note ? '✍️' : c ? c[1] : '•'}</span><span class="jo-x">${esc(e.x)}</span></button>`; }).join('')}</div>`;
}
function joHtmlChercher(jours) {
  return `<input id="jo-q" class="ca-in jo-q" placeholder="Chercher dans ton journal…" value="${esc(JO_CHERCHE)}" autocomplete="off"><div id="jo-res">${joResultats(jours)}</div>`;
}

// ---------- rappel du soir
async function joPlanifier(hhmm) {
  if (typeof LocalNotifications === 'undefined' || !LocalNotifications) { if (hhmm) toast("Les rappels marchent seulement dans l'appli sur l'iPhone", true); return !hhmm; }
  try {
    await LocalNotifications.cancel({notifications: [{id: JO_NOTIF}]});
    if (!hhmm || !(await notifOk('journal'))) return true;
    let perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') perm = await LocalNotifications.requestPermissions();
    if (perm.display !== 'granted') { toast('Autorise les notifications de Jarvis dans les Réglages de l\'iPhone', true); return false; }
    const [hh, mm] = hhmm.split(':').map(Number);
    await LocalNotifications.schedule({notifications: [{id: JO_NOTIF, title: '📔 Ta journée', body: 'Qu\'est-ce que tu as fait aujourd\'hui ? Note-le dans Ma journée.',
      schedule: {on: {hour: hh, minute: mm}, repeats: true, allowWhileIdle: true}, extra: {route: '#journal'}}]});
    return true;
  } catch (err) { toast('Rappel impossible : ' + err.message, true); return false; }
}
