/* Jarvis — Anniversaires : on note les dates de naissance ; le jour J, un grand bandeau s'affiche sur l'accueil
   et une notification arrive à 9 h. Tout est sur le téléphone : marche avec ou sans réseau.
   Clé anniv : [{id, nom, j, m, a (année ou null), c (catégorie), note}]. Notifications 86000-86002. Chargé avant app.js. */

const AN_CATS = [['famille', '🏡', 'Famille'], ['ami', '👥', 'Ami'], ['ecole', '🎓', 'École'], ['travail', '💼', 'Travail'], ['autre', '⭐', 'Autre']];
const AN_MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const AN_NOTIF = 86000, AN_NOTIF_MAX = 3;
let AN_CHERCHE = '';

const anLire = () => Stock.lire('anniv', []);
const anBissextile = a => (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;
// date de l'anniversaire pour l'année donnée (29 février → 28 février les autres années)
const anDateEn = (p, an) => new Date(an, p.m - 1, p.m === 2 && p.j === 29 && !anBissextile(an) ? 28 : p.j);
function anProchain(p, depuis = new Date()) {
  const auj = new Date(depuis.getFullYear(), depuis.getMonth(), depuis.getDate());
  let d = anDateEn(p, auj.getFullYear());
  if (d < auj) d = anDateEn(p, auj.getFullYear() + 1);
  const jours = Math.round((d - auj) / 864e5);
  return {date: d, jours, age: p.a ? d.getFullYear() - p.a : null};
}
const anTrier = l => l.map(p => ({p, ...anProchain(p)})).sort((x, y) => x.jours - y.jours || x.p.nom.localeCompare(y.p.nom));
const anQuand = j => j === 0 ? 'Aujourd\'hui 🎉' : j === 1 ? 'Demain' : `Dans ${j} jours`;
const anCat = c => AN_CATS.find(x => x[0] === c) || AN_CATS[4];
const anDateTxt = p => `${p.j} ${AN_MOIS[p.m - 1]}${p.a ? ' ' + p.a : ''}`;
const anAns = n => `${n} an${n > 1 ? 's' : ''}`;

// ---------- bandeau du jour sur l'accueil (en dehors des widgets : il s'affiche toujours le jour J)
async function anBandeauAccueil() {
  const el = $('#anniv-jour'); if (!el) return;
  const l = anTrier(await anLire()), auj = l.filter(x => x.jours === 0), demain = l.filter(x => x.jours === 1);
  if (!auj.length && !demain.length) { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = auj.length ? `<div class="an-bandeau"><span class="an-gateau">🎂</span>
      <div><small>Aujourd'hui, c'est l'anniversaire de</small>
      ${auj.map(x => `<b>${esc(x.p.nom)}${x.age != null ? ` <em>${anAns(x.age)}</em>` : ''}</b>`).join('')}</div><span class="an-conf">🎉</span></div>
      ${demain.length ? `<div class="an-demain">Demain : ${demain.map(x => esc(x.p.nom)).join(', ')}</div>` : ''}`
    : `<div class="an-demain an-seul">🎁 Demain, c'est l'anniversaire de <b>${demain.map(x => esc(x.p.nom)).join(', ')}</b></div>`;
  el.onclick = () => aller('#anniv');
}
// widget « Anniversaires » (les 3 prochains)
async function widgetAnniv() {
  const w = $('#w-anniv'); if (!w) return;
  const l = anTrier(await anLire()).slice(0, 3);
  w.innerHTML = `<div class="wa-tete"><b>🎂 Anniversaires</b><span>›</span></div>${l.length ? l.map(x => `<div class="wa-l"><span>${esc(x.p.nom)}</span>
      <small>${x.jours === 0 ? 'Aujourd\'hui 🎉' : x.jours === 1 ? 'Demain' : `${x.date.getDate()} ${AN_MOIS[x.date.getMonth()].slice(0, 4)}. · ${x.jours} j`}</small></div>`).join('')
    : '<p class="wn-vide">Ajoute les dates de naissance de tes proches.</p>'}`;
  w.onclick = () => aller('#anniv');
}

// ---------- page
async function vueAnniv() {
  const zone = $('#vue');
  const liste = await anLire(), tri = anTrier(liste);
  const q = AN_CHERCHE.trim().toLowerCase();
  const vis = q ? tri.filter(x => x.p.nom.toLowerCase().includes(q) || (x.p.note || '').toLowerCase().includes(q)) : tri;
  const auj = tri.filter(x => x.jours === 0);
  const ligne = x => `<button class="an-l${x.jours === 0 ? ' jour' : ''}" data-id="${esc(x.p.id)}">
      <span class="an-ic">${anCat(x.p.c)[1]}</span>
      <span class="an-t"><b>${esc(x.p.nom)}</b><small>${esc(anDateTxt(x.p))}${x.age != null ? ` · ${x.jours === 0 ? 'a' : 'aura'} ${anAns(x.age)}` : ''}${x.p.note ? ' · ' + esc(x.p.note) : ''}</small></span>
      <span class="an-j${x.jours <= 7 ? ' proche' : ''}">${x.jours === 0 ? '🎉' : x.jours === 1 ? 'Demain' : x.jours + ' j'}</span></button>`;
  // regroupé par mois à venir (à partir du mois en cours)
  const groupes = [];
  for (const x of vis) {
    const cle = x.date.getFullYear() * 12 + x.date.getMonth();
    let g = groupes.find(y => y.cle === cle);
    if (!g) groupes.push(g = {cle, nom: AN_MOIS[x.date.getMonth()] + (x.date.getFullYear() !== new Date().getFullYear() ? ' ' + x.date.getFullYear() : ''), l: []});
    g.l.push(x);
  }
  zone.innerHTML = `
    ${auj.length ? `<div class="an-bandeau an-grand"><span class="an-gateau">🎂</span><div><small>Aujourd'hui, c'est l'anniversaire de</small>
      ${auj.map(x => `<b>${esc(x.p.nom)}${x.age != null ? ` <em>${anAns(x.age)}</em>` : ''}</b>`).join('')}</div><span class="an-conf">🎉</span></div>` : ''}
    <button class="btn plein" id="an-new">+ Ajouter un anniversaire</button>
    ${liste.length > 5 ? `<input class="ca-in an-q" id="an-q" placeholder="Chercher un nom…" value="${esc(AN_CHERCHE)}" autocomplete="off">` : ''}
    ${!liste.length ? '<div class="carte vide">Aucun anniversaire pour l\'instant.<br>Ajoute ceux de ta famille et de tes amis : le jour J, Jarvis te le rappelle en grand.</div>'
      : !vis.length ? '<div class="carte vide">Personne avec ce nom.</div>'
      : groupes.map(g => `<h2 class="an-h">${esc(g.nom.charAt(0).toUpperCase() + g.nom.slice(1))}</h2><div class="an-liste">${g.l.map(ligne).join('')}</div>`).join('')}
    ${liste.length ? `<p class="source">${liste.length} anniversaire${liste.length > 1 ? 's' : ''} · rappel à 9 h le jour J · marche sans réseau</p>` : ''}`;
  $('#an-new').onclick = () => anFeuille(null);
  zone.querySelectorAll('[data-id]').forEach(b => b.onclick = () => anFeuille(liste.find(p => p.id === b.dataset.id)));
  const c = $('#an-q');
  if (c) c.oninput = () => { AN_CHERCHE = c.value; const pos = c.selectionStart; vueAnniv().then(() => { const c2 = $('#an-q'); if (c2) { c2.focus(); c2.setSelectionRange(pos, pos); } }); };
}

function anFeuille(p) {
  const nouveau = !p;
  p = p ? Object.assign({}, p) : {id: 'a' + Date.now().toString(36), nom: '', j: null, m: null, a: null, c: 'ami', note: ''};
  const joursDans = m => m ? [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1] : 31;
  rFeuille(`<div class="r-ftete"><b>${nouveau ? '🎂 Nouvel anniversaire' : '🎂 ' + esc(p.nom)}</b><button class="btn sec petit" onclick="rFermer()">Annuler</button></div>
    <div class="ca-f">
      <label>Prénom et nom</label><input class="ca-in" id="af-nom" value="${esc(p.nom)}" placeholder="ex. Sam" autocomplete="off">
      <label>Date de naissance</label>
      <div class="an-date"><select class="ca-in" id="af-j"><option value="">Jour</option>${Array.from({length: 31}, (_, i) => `<option ${p.j === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select>
        <select class="ca-in" id="af-m"><option value="">Mois</option>${AN_MOIS.map((n, i) => `<option value="${i + 1}" ${p.m === i + 1 ? 'selected' : ''}>${n}</option>`).join('')}</select>
        <input class="ca-in" id="af-a" inputmode="numeric" maxlength="4" placeholder="Année" value="${p.a || ''}"></div>
      <small class="ca-doux">L'année est facultative : avec, Jarvis affiche l'âge.</small>
      <label>C'est…</label><div class="ca-chips" id="af-c">${AN_CATS.map(([k, i, n]) => `<button class="${p.c === k ? 'on' : ''}" data-c="${k}">${i} ${n}</button>`).join('')}</div>
      <label>Note <small>(idée cadeau, à appeler…)</small></label><input class="ca-in" id="af-note" value="${esc(p.note || '')}" placeholder="facultatif" autocomplete="off">
      <button class="btn ca-go" id="af-ok">Enregistrer</button>
      ${nouveau ? '' : '<button class="btn sec ca-rouge ca-go" id="af-sup">Supprimer</button>'}
    </div>`);
  document.querySelectorAll('#af-c [data-c]').forEach(b => b.onclick = () => { p.c = b.dataset.c; document.querySelectorAll('#af-c [data-c]').forEach(x => x.classList.toggle('on', x === b)); });
  $('#af-ok').onclick = async () => {
    const nom = $('#af-nom').value.trim().slice(0, 40), j = +$('#af-j').value, m = +$('#af-m').value;
    const aTxt = $('#af-a').value.trim(), a = aTxt ? +aTxt : null, anNow = new Date().getFullYear();
    if (!nom) return toast('Écris un nom', true);
    if (!j || !m) return toast('Choisis le jour et le mois', true);
    if (j > joursDans(m)) return toast(`Il n'y a pas de ${j} ${AN_MOIS[m - 1]}`, true);
    if (aTxt && (!Number.isInteger(a) || a < 1900 || a > anNow)) return toast(`Année entre 1900 et ${anNow}`, true);
    if (a && m === 2 && j === 29 && !anBissextile(a)) return toast(`${a} n'est pas une année bissextile : pas de 29 février`, true);
    if (a && new Date(a, m - 1, j) > new Date()) return toast('Cette date est dans le futur', true);
    Object.assign(p, {nom, j, m, a, note: $('#af-note').value.trim().slice(0, 80)});
    const l = await anLire(), i = l.findIndex(x => x.id === p.id);
    if (i >= 0) l[i] = p; else l.push(p);
    await Stock.ecrire('anniv', l); rFermer(); anPlanifier(l); vueAnniv();
    const x = anProchain(p); toast(`${nom} : ${anQuand(x.jours).toLowerCase()}${x.age != null ? ` (${anAns(x.age)})` : ''} ✓`);
  };
  if ($('#af-sup')) $('#af-sup').onclick = async () => {
    if (!confirm(`Supprimer l'anniversaire de ${p.nom} ?`)) return;
    const l = (await anLire()).filter(x => x.id !== p.id);
    await Stock.ecrire('anniv', l); rFermer(); anPlanifier(l); vueAnniv(); toast('Supprimé');
  };
}

// ---------- notifications : les 3 prochains anniversaires, à 9 h le jour J (iOS n'en garde que 64 en tout)
async function anPlanifier(l) {
  if (typeof LocalNotifications === 'undefined' || !LocalNotifications) return;
  try {
    const ids = Array.from({length: AN_NOTIF_MAX}, (_, i) => ({id: AN_NOTIF + i}));
    await LocalNotifications.cancel({notifications: ids});
    if (!(await notifOk('anniv'))) return;
    const maint = new Date();
    const prochains = anTrier(l || await anLire()).map(x => ({...x, quand: new Date(x.date.getFullYear(), x.date.getMonth(), x.date.getDate(), 9, 0)}))
      .filter(x => x.quand > maint).slice(0, AN_NOTIF_MAX);
    if (!prochains.length) return;
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') return;
    await LocalNotifications.schedule({notifications: prochains.map((x, i) => ({id: AN_NOTIF + i,
      title: `🎂 Anniversaire de ${x.p.nom}`, body: x.age != null ? `${x.p.nom} a ${anAns(x.age)} aujourd'hui !${x.p.note ? ' · ' + x.p.note : ''}` : `C'est l'anniversaire de ${x.p.nom} aujourd'hui !${x.p.note ? ' · ' + x.p.note : ''}`,
      schedule: {at: x.quand, allowWhileIdle: true}, extra: {route: '#anniv'}}))});
  } catch (e) {}
}
