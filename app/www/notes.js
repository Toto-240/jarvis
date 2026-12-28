/* Jarvis — Notes : widget sous la météo + page « Notes ».
   Chaque note : texte, Important (en haut, en rouge), rappel facultatif (date + heure, notification même Jarvis fermé).
   Gardé sur l'iPhone (Stock). Chargé avant app.js : n'utilise ses outils qu'à l'appel. */

const NOTES_MAX_WIDGET = 3;
const nTrier = l => [...l].sort((a, b) => (a.fait - b.fait) || (b.important - a.important) ||
  ((a.rappel || '9') < (b.rappel || '9') ? -1 : (a.rappel || '9') > (b.rappel || '9') ? 1 : 0) || b.cree - a.cree);
async function nLire() { return await Stock.lire('notes', []); }
async function nEcrire(l) { await Stock.ecrire('notes', l); nPlanifier(false); nWidget(l); }
// widget de l'écran d'accueil de l'iPhone : on lui envoie les notes, et on reprend ce qui y a été coché
const WidgetNatif = () => { try { return window.Capacitor && window.Capacitor.isNativePlatform() ? (window.Capacitor.Plugins.Widget || null) : null; } catch (e) { return null; } };
async function nWidget(l) {
  const W = WidgetNatif(); if (!W) return;
  try { await W.notes({notes: nTrier(l || await nLire()).slice(0, 30).map(n => ({id: n.id, t: n.texte, imp: !!n.important, fait: !!n.fait, rappel: n.rappel || undefined}))}); } catch (e) {}
}
async function nSyncWidget() {
  const W = WidgetNatif(); if (!W) return false;
  let change = false;
  try {
    const b = (await W.bascules()).bascules || {};
    if (Object.keys(b).length) {
      const l = await nLire();
      for (const [id, fait] of Object.entries(b)) { const n = l.find(x => x.id === +id); if (n && n.fait !== fait) { n.fait = fait; change = true; } }
      if (change) { await Stock.ecrire('notes', l); nPlanifier(false); }
    }
    await nWidget();
  } catch (e) {}
  return change;
}
function nQuandRappel(iso) {
  const d = new Date(iso), auj = new Date(), dem = new Date(Date.now() + 864e5);
  const h = d.toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'});
  if (d.toDateString() === auj.toDateString()) return `aujourd'hui ${h}`;
  if (d.toDateString() === dem.toDateString()) return `demain ${h}`;
  return d.toLocaleDateString('fr-FR', {weekday: 'short', day: 'numeric', month: 'short'}) + ' ' + h;
}
function nLigne(n, compacte) {
  const passe = n.rappel && new Date(n.rappel) < new Date();
  return `<div class="n-ligne${n.important ? ' imp' : ''}${n.fait ? ' fait' : ''}" data-n="${n.id}">
    <button class="n-ck" aria-label="${n.fait ? 'Pas faite' : 'Faite'}">${n.fait ? '✓' : ''}</button>
    <span class="n-txt">${n.important ? '<i class="n-imp">Important</i>' : ''}${esc(compacte && n.texte.length > 90 ? n.texte.slice(0, 90) + '…' : n.texte)}${n.rappel ? `<small class="${passe && !n.fait ? 'n-passe' : ''}">🔔 ${esc(nQuandRappel(n.rappel))}</small>` : ''}</span></div>`;
}
function nBrancher(zone, apres) {
  zone.querySelectorAll('.n-ligne').forEach(l => {
    l.querySelector('.n-ck').onclick = async e => {
      e.stopPropagation();
      const liste = await nLire(), n = liste.find(x => x.id === +l.dataset.n); if (!n) return;
      n.fait = !n.fait; await nEcrire(liste); apres();
    };
    l.querySelector('.n-txt').onclick = async () => { const n = (await nLire()).find(x => x.id === +l.dataset.n); if (n) nFeuille(n, apres); };
  });
}

// ---------- widget de l'accueil
async function widgetNotes() {
  const w = $('#w-notes'); if (!w) return;
  const liste = nTrier(await nLire()), afaire = liste.filter(n => !n.fait);
  w.innerHTML = `<div class="wn-tete"><b>📝 Notes</b><span>${afaire.length ? afaire.length + ' à faire' : ''}</span>
      <button class="wn-plus" aria-label="Nouvelle note">+</button></div>
    ${afaire.length ? afaire.slice(0, NOTES_MAX_WIDGET).map(n => nLigne(n, true)).join('') : '<p class="wn-vide">Aucune note. Touche + pour en ajouter une.</p>'}
    ${liste.length ? `<button class="wn-tout">Voir tout${liste.length > NOTES_MAX_WIDGET ? ` (${liste.length})` : ''} ›</button>` : ''}`;
  w.querySelector('.wn-plus').onclick = () => nFeuille(null, widgetNotes);
  const tout = w.querySelector('.wn-tout'); if (tout) tout.onclick = () => aller('#notes');
  nBrancher(w, widgetNotes);
}

// ---------- page Notes
async function vueNotes() {
  const zone = $('#vue'), liste = nTrier(await nLire());
  const afaire = liste.filter(n => !n.fait), faites = liste.filter(n => n.fait);
  zone.innerHTML = `<button class="btn plein" id="n-new">+ Nouvelle note</button>
    <h2>À faire${afaire.length ? ' · ' + afaire.length : ''}</h2>
    <div class="carte n-liste">${afaire.map(n => nLigne(n)).join('') || '<p class="note">Rien à faire 👍</p>'}</div>
    ${faites.length ? `<h2>Faites · ${faites.length}</h2><div class="carte n-liste">${faites.map(n => nLigne(n)).join('')}</div>
      <button class="lien" id="n-vider">Supprimer les notes faites</button>` : ''}`;
  $('#n-new').onclick = () => nFeuille(null, vueNotes);
  if ($('#n-vider')) $('#n-vider').onclick = async () => {
    if (!confirm(`Supprimer les ${faites.length} note${faites.length > 1 ? 's' : ''} faite${faites.length > 1 ? 's' : ''} ?`)) return;
    await nEcrire((await nLire()).filter(n => !n.fait)); vueNotes();
  };
  nBrancher(zone, vueNotes);
}

// ---------- écrire / modifier une note
function nFeuille(n, apres) {
  const x = n ? {...n} : {id: Date.now(), texte: '', important: false, rappel: null, fait: false, cree: Date.now()};
  const dans1h = new Date(Date.now() + 3600e3); dans1h.setMinutes(0, 0, 0);
  const r = x.rappel ? new Date(x.rappel) : dans1h;
  rFeuille(`
    <div class="r-ftete"><b>${n ? 'Modifier la note' : 'Nouvelle note'}</b><button class="btn sec petit" id="nf-x">Fermer</button></div>
    <textarea id="nf-t" rows="4" placeholder="Ta note…">${esc(x.texte)}</textarea>
    <label class="n-opt"><span>❗ Important<small>En haut de la liste, en rouge</small></span><input type="checkbox" id="nf-imp" ${x.important ? 'checked' : ''}></label>
    <label class="n-opt"><span>🔔 Me le rappeler<small>Notification à l'heure choisie, même Jarvis fermé</small></span><input type="checkbox" id="nf-rap" ${x.rappel ? 'checked' : ''}></label>
    <div class="n-quand" id="nf-quand" ${x.rappel ? '' : 'hidden'}>
      <input type="date" id="nf-d" value="${dateLocale(r)}"><input type="time" id="nf-h" value="${String(r.getHours()).padStart(2, '0')}:${String(r.getMinutes()).padStart(2, '0')}">
      <div class="n-vite">${[['Dans 1 h', 1], ['Ce soir 19 h', 'soir'], ['Demain 8 h', 'matin']].map(([t, v]) => `<button class="puce" data-v="${v}">${t}</button>`).join('')}</div>
    </div>
    <div class="ligne" style="gap:8px;margin-top:14px"><button class="btn" id="nf-ok" style="flex:1">Enregistrer</button>${n ? '<button class="btn danger" id="nf-suppr">Supprimer</button>' : ''}</div>`);
  $('#nf-t').focus();
  $('#nf-x').onclick = rFermer;
  $('#nf-rap').onchange = e => { $('#nf-quand').hidden = !e.target.checked; };
  document.querySelectorAll('.n-vite [data-v]').forEach(b => b.onclick = () => {
    let d = new Date();
    if (b.dataset.v === '1') d = new Date(Date.now() + 3600e3);
    else if (b.dataset.v === 'soir') { d.setHours(19, 0, 0, 0); if (d < new Date()) d.setDate(d.getDate() + 1); }
    else { d.setDate(d.getDate() + 1); d.setHours(8, 0, 0, 0); }
    $('#nf-d').value = dateLocale(d); $('#nf-h').value = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  });
  $('#nf-ok').onclick = async () => {
    x.texte = $('#nf-t').value.trim(); x.important = $('#nf-imp').checked;
    if (!x.texte) return toast('Écris ta note', true);
    if ($('#nf-rap').checked) {
      const quand = new Date(`${$('#nf-d').value}T${$('#nf-h').value || '08:00'}`);
      if (isNaN(quand)) return toast('Date du rappel invalide', true);
      if (quand <= new Date() && (!n || n.rappel !== quand.toISOString())) return toast('Le rappel doit être dans le futur', true);
      x.rappel = quand.toISOString();
    } else x.rappel = null;
    const liste = await nLire(), k = liste.findIndex(y => y.id === x.id);
    if (k >= 0) liste[k] = x; else liste.push(x);
    await nEcrire(liste);
    if (x.rappel) { const ok = await nPlanifier(true); if (ok === null) toast('Note enregistrée (autorise les notifications pour le rappel)', true); else toast('Note et rappel enregistrés ✓'); }
    else toast('Note enregistrée ✓');
    rFermer(); apres();
  };
  if (n) $('#nf-suppr').onclick = async () => { await nEcrire((await nLire()).filter(y => y.id !== x.id)); rFermer(); apres(); };
}

// ---------- rappels (notifications de l'iPhone, ids 80000-89999)
async function nPlanifier(demander) {
  if (typeof LocalNotifications === 'undefined' || !LocalNotifications) return null;
  try {
    const pend = await LocalNotifications.getPending();
    const nos = (pend.notifications || []).filter(x => x.id >= 80000 && x.id < 90000);
    if (nos.length) await LocalNotifications.cancel({notifications: nos.map(x => ({id: x.id}))});
    if (!(await notifOk('notes'))) return 0;
    let perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted' && demander) perm = await LocalNotifications.requestPermissions();
    if (perm.display !== 'granted') return null;
    const maint = new Date();
    const notifs = (await nLire()).filter(x => !x.fait && x.rappel && new Date(x.rappel) > maint)
      .sort((a, b) => a.rappel < b.rappel ? -1 : 1).slice(0, 10)   // iOS : 64 au total (voir app.js)
      .map((x, i) => ({id: 80000 + i, title: x.important ? '❗ Important' : '📝 Rappel',
        body: x.texte.slice(0, 180), schedule: {at: new Date(x.rappel), allowWhileIdle: true}, extra: {note: x.id}}));
    if (notifs.length) await LocalNotifications.schedule({notifications: notifs});
    return notifs.length;
  } catch (e) { console.warn('rappels notes', e); return null; }
}
