/* Jarvis — Focus : minuteur de révision (25 min de travail / 5 min de pause, longue pause toutes les 4 séances)
   avec le temps révisé par jour, par semaine et par matière.
   Le minuteur se base sur l'heure de fin : il continue même si Jarvis est fermé, et une notification sonne à la fin.
   Chargé avant app.js : n'utilise ses outils (Stock, $, esc, toast, minuteur…) qu'à l'appel. */

const F_DEF = {travail: 25, pause: 5, longue: 15, cycles: 4, matieres: ['Linux', 'Python', 'Génie électrique', 'Anglais', 'Autre']};
const F_NOTIF = 82000;
const fCfg = async () => Object.assign({}, F_DEF, await Stock.lire('focus_cfg', {}));
const fEtat = async () => await Stock.lire('focus_etat', {phase: 'travail', fin: 0, reste: 0, marche: false, n: 0, matiere: ''});
const fLog = async () => await Stock.lire('focus_log', []);
const fIso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fMMSS = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const fDuree = min => min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}` : `${min} min`;
const fLongueur = (e, c) => (e.phase === 'travail' ? c.travail : e.phase === 'longue' ? c.longue : c.pause) * 60e3;

async function fNoter(matiere, min, quand) {
  if (min < 1) return;
  const log = await fLog();
  log.push({d: fIso(quand || new Date()), m: matiere || 'Autre', min: Math.round(min)});
  await Stock.ecrire('focus_log', log.slice(-3000));
}

// avance le minuteur jusqu'à maintenant (fins de phase passées pendant que Jarvis était fermé)
async function fAvancer() {
  const c = await fCfg(), e = await fEtat();
  let change = false, fini = null;
  while (e.marche && e.fin && Date.now() >= e.fin) {
    change = true;
    if (e.phase === 'travail') {
      await fNoter(e.matiere, c.travail, new Date(e.fin));
      e.n = (e.n || 0) + 1;
      fini = 'travail';
      e.phase = e.n % c.cycles === 0 ? 'longue' : 'pause';
      e.fin = e.fin + fLongueur(e, c);              // la pause démarre toute seule
    } else {
      fini = 'pause';
      e.phase = 'travail'; e.marche = false; e.fin = 0; e.reste = 0;   // la séance suivante attend « Démarrer »
    }
  }
  if (change) await Stock.ecrire('focus_etat', e);
  return {e, c, fini};
}

async function fPlanifier(e, c) {
  if (typeof LocalNotifications === 'undefined' || !LocalNotifications) return;
  try {
    await LocalNotifications.cancel({notifications: [{id: F_NOTIF}, {id: F_NOTIF + 1}]});
    if (!e.marche || !e.fin || !(await notifOk('focus'))) return;
    let perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') perm = await LocalNotifications.requestPermissions();
    if (perm.display !== 'granted') return;
    const n = [];
    if (e.phase === 'travail') {
      const pauseLong = (e.n + 1) % c.cycles === 0 ? c.longue : c.pause;
      n.push({id: F_NOTIF, title: '☕ Pause !', body: `${c.travail} min de ${e.matiere || 'révision'} faites. ${pauseLong} min de pause.`, schedule: {at: new Date(e.fin), allowWhileIdle: true}, extra: {focus: 1}});
      n.push({id: F_NOTIF + 1, title: '⏱ Fin de la pause', body: 'On reprend ? Ouvre Focus pour lancer la séance suivante.', schedule: {at: new Date(e.fin + pauseLong * 60e3), allowWhileIdle: true}, extra: {focus: 1}});
    } else {
      n.push({id: F_NOTIF + 1, title: '⏱ Fin de la pause', body: 'On reprend ? Ouvre Focus pour lancer la séance suivante.', schedule: {at: new Date(e.fin), allowWhileIdle: true}, extra: {focus: 1}});
    }
    await LocalNotifications.schedule({notifications: n});
  } catch (x) { console.warn('focus notif', x); }
}

async function fAction(quoi) {
  const {e, c} = await fAvancer();
  const L = fLongueur(e, c);
  if (quoi === 'demarrer') {
    if (!e.matiere) e.matiere = c.matieres[0] || 'Autre';
    e.fin = Date.now() + (e.reste || L); e.reste = 0; e.marche = true;
  } else if (quoi === 'pause') {
    e.reste = Math.max(0, e.fin - Date.now()); e.marche = false;
  } else if (quoi === 'passer') {
    if (e.phase === 'travail') {
      const fait = (L - (e.marche ? e.fin - Date.now() : (e.reste || L))) / 60e3;
      await fNoter(e.matiere, fait); e.n = (e.n || 0) + 1;
      e.phase = e.n % c.cycles === 0 ? 'longue' : 'pause'; e.fin = Date.now() + fLongueur(e, c); e.marche = true; e.reste = 0;
    } else { e.phase = 'travail'; e.marche = false; e.fin = 0; e.reste = 0; }
  } else if (quoi === 'arreter') {
    if (e.phase === 'travail' && (e.marche || e.reste)) {
      const fait = (L - (e.marche ? e.fin - Date.now() : e.reste)) / 60e3;
      await fNoter(e.matiere, fait);
      if (fait >= 1) toast(`${fDuree(Math.round(fait))} de ${e.matiere} enregistrées ✓`);
    }
    e.phase = 'travail'; e.marche = false; e.fin = 0; e.reste = 0; e.n = 0;
  }
  await Stock.ecrire('focus_etat', e);
  fPlanifier(e, c);
}

async function vueFocus() {
  const {e, c, fini} = await fAvancer();
  if (fini === 'travail') toast('☕ Séance terminée, c\'est la pause !');
  const log = await fLog();
  const zone = $('#vue');
  const L = fLongueur(e, c);
  const reste = e.marche ? e.fin - Date.now() : (e.reste || L);
  const lance = e.marche || e.reste;
  const couleur = e.phase === 'travail' ? 'var(--accent)' : '#30d158';
  const auj = fIso(new Date());
  const minAuj = log.filter(x => x.d === auj).reduce((s, x) => s + x.min, 0);
  // 7 derniers jours
  const jours = [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - 6 + i); return d; });
  const parJour = jours.map(d => log.filter(x => x.d === fIso(d)).reduce((s, x) => s + x.min, 0));
  const maxJ = Math.max(30, ...parJour);
  const semaine = parJour.reduce((a, b) => a + b, 0);
  const debutSem = fIso(jours[0]);
  const parMat = {};
  log.filter(x => x.d >= debutSem).forEach(x => { parMat[x.m] = (parMat[x.m] || 0) + x.min; });
  const mats = Object.entries(parMat).sort((a, b) => b[1] - a[1]);
  const R = 108, P = 2 * Math.PI * R;
  zone.innerHTML = `
    <div class="f-mats">${c.matieres.map(m => `<button class="f-mat${m === (e.matiere || c.matieres[0]) ? ' on' : ''}" data-m="${esc(m)}" ${lance && e.phase === 'travail' ? 'disabled' : ''}>${esc(m)}</button>`).join('')}
      <button class="f-mat f-plus" id="f-addmat" aria-label="Ajouter une matière">+</button></div>
    <div class="f-rond">
      <svg viewBox="0 0 240 240"><circle cx="120" cy="120" r="${R}" class="f-fond"/>
        <circle cx="120" cy="120" r="${R}" class="f-prog" id="f-prog" style="stroke:${couleur};stroke-dasharray:${P};stroke-dashoffset:${P * (1 - Math.max(0, Math.min(1, (L - reste) / L)))}"/></svg>
      <div class="f-centre"><small>${e.phase === 'travail' ? '📚 ' + esc(e.matiere || c.matieres[0]) : e.phase === 'longue' ? '🌿 Longue pause' : '☕ Pause'}</small>
        <b id="f-temps">${fMMSS(reste)}</b>
        <span class="f-tomates">${[...Array(c.cycles)].map((_, i) => `<i class="${i < (e.n || 0) % c.cycles || (e.phase === 'longue' && (e.n || 0) > 0) ? 'ok' : ''}"></i>`).join('')}</span></div>
    </div>
    <div class="f-btns">
      ${e.marche ? '<button class="btn" id="f-pause">⏸ Pause</button>' : `<button class="btn plein" id="f-go">${e.reste ? '▶︎ Reprendre' : e.phase === 'travail' ? '▶︎ Démarrer' : '▶︎ Lancer la pause'}</button>`}
      ${lance ? `<button class="btn sec" id="f-passer">${e.phase === 'travail' ? 'Pause maintenant' : 'Passer la pause'}</button><button class="btn sec" id="f-stop">Arrêter</button>` : ''}
    </div>
    <div class="f-stats">
      <div class="carte f-chiffre"><small>Aujourd'hui</small><b>${fDuree(minAuj)}</b></div>
      <div class="carte f-chiffre"><small>7 derniers jours</small><b>${fDuree(semaine)}</b></div>
    </div>
    <div class="carte f-graph">${jours.map((d, i) => `<div class="f-barre"><span style="height:${Math.round(100 * parJour[i] / maxJ)}%" title="${parJour[i]} min"></span>
        <small>${parJour[i] ? fDuree(parJour[i]).replace(' min', '') : ''}</small><em>${i === 6 ? 'Auj.' : d.toLocaleDateString('fr-FR', {weekday: 'short'}).slice(0, 3)}</em></div>`).join('')}</div>
    ${mats.length ? `<h2>Par matière · 7 jours</h2><div class="carte f-par">${mats.map(([m, v]) => `<div><span>${esc(m)}</span><span class="f-jauge"><i style="width:${Math.round(100 * v / mats[0][1])}%"></i></span><b>${fDuree(v)}</b></div>`).join('')}</div>` : ''}
    <h2>Réglages</h2>
    <div class="carte t-cfg">
      ${[['travail', 'Séance de travail'], ['pause', 'Pause courte'], ['longue', 'Longue pause'], ['cycles', 'Longue pause toutes les']].map(([k, n]) =>
        `<label class="t-num"><span>${n}</span><span><input type="number" min="1" max="${k === 'cycles' ? 8 : 120}" inputmode="numeric" data-fc="${k}" value="${c[k]}"> ${k === 'cycles' ? 'séances' : 'min'}</span></label>`).join('')}
    </div>
    <p class="source">La notification sonne à la fin de chaque séance, même si Jarvis est fermé.</p>`;
  zone.querySelectorAll('[data-m]').forEach(b => b.onclick = async () => { const x = await fEtat(); x.matiere = b.dataset.m; await Stock.ecrire('focus_etat', x); vueFocus(); });
  $('#f-addmat').onclick = () => {
    rFeuille(`<div class="r-ftete"><b>Matières</b><button class="btn sec petit" id="fm-x">Fermer</button></div>
      <div class="ligne" style="gap:8px"><input id="fm-n" placeholder="Nouvelle matière" style="flex:1"><button class="btn" id="fm-ok">Ajouter</button></div>
      <div class="f-liste-mat">${c.matieres.map((m, i) => `<div><span>${esc(m)}</span>${c.matieres.length > 1 ? `<button class="lien" data-fx="${i}">Retirer</button>` : ''}</div>`).join('')}</div>`);
    $('#fm-x').onclick = rFermer;
    $('#fm-ok').onclick = async () => { const v = $('#fm-n').value.trim(); if (!v) return; if (c.matieres.includes(v)) return toast('Déjà dans la liste', true);
      c.matieres.push(v); await Stock.ecrire('focus_cfg', c); rFermer(); vueFocus(); };
    document.querySelectorAll('.f-liste-mat [data-fx]').forEach(b => b.onclick = async () => { c.matieres.splice(+b.dataset.fx, 1); await Stock.ecrire('focus_cfg', c); rFermer(); vueFocus(); });
  };
  const act = q => async () => { await fAction(q); vueFocus(); };
  if ($('#f-go')) $('#f-go').onclick = act('demarrer');
  if ($('#f-pause')) $('#f-pause').onclick = act('pause');
  if ($('#f-passer')) $('#f-passer').onclick = act('passer');
  if ($('#f-stop')) $('#f-stop').onclick = act('arreter');
  zone.querySelectorAll('[data-fc]').forEach(i => i.onchange = async () => {
    const k = i.dataset.fc; c[k] = Math.max(1, Math.min(k === 'cycles' ? 8 : 120, +i.value || F_DEF[k]));
    await Stock.ecrire('focus_cfg', c); vueFocus();
  });
  clearInterval(minuteur);
  if (e.marche) minuteur = setInterval(async () => {
    if (location.hash !== '#focus') { clearInterval(minuteur); return; }
    const x = await fEtat();
    if (!x.marche) return;
    if (Date.now() >= x.fin) return vueFocus();
    const r = x.fin - Date.now(), Lx = fLongueur(x, c);
    $('#f-temps').textContent = fMMSS(r);
    $('#f-prog').style.strokeDashoffset = P * (1 - Math.max(0, Math.min(1, (Lx - r) / Lx)));
  }, 500);
}

// ---------- widget de l'accueil
async function widgetFocus() {
  const w = $('#w-focus'); if (!w) return;
  const {e, c} = await fAvancer();
  const log = await fLog(), auj = fIso(new Date());
  const minAuj = log.filter(x => x.d === auj).reduce((s, x) => s + x.min, 0);
  const lance = e.marche || e.reste;
  const titre = !lance ? 'Focus' : e.phase === 'travail' ? esc(e.matiere || 'Révision') : e.phase === 'longue' ? 'Longue pause' : 'Pause';
  w.innerHTML = `<span class="wf-tete"><span class="wt-ico">${!lance ? '⏱' : e.phase === 'travail' ? '📚' : '☕'}</span>
      ${lance ? `<span class="wf-temps" id="wf-temps">${fMMSS(e.marche ? e.fin - Date.now() : e.reste)}</span>` : '<span class="wf-go">▶︎</span>'}</span>
    <span class="wt-txt"><b>${titre}${lance && !e.marche ? ' · en pause' : ''}</b><small>${minAuj ? fDuree(minAuj) + " révisées aujourd'hui" : lance ? '' : 'Lancer une séance de ' + c.travail + ' min'}</small></span>`;
  w.onclick = () => aller('#focus');
  if (e.marche) {
    clearInterval(window.__wfTic);
    window.__wfTic = setInterval(() => {
      const t = $('#wf-temps');
      if (!t || location.hash) { clearInterval(window.__wfTic); return; }
      if (Date.now() >= e.fin) { clearInterval(window.__wfTic); widgetFocus(); return; }
      t.textContent = fMMSS(e.fin - Date.now());
    }, 1000);
  }
}

// petit point orange sur l'icône Focus de la barre du haut quand une séance tourne (ou est en pause)
async function pastilleFocus() {
  const p = $('#focus-actif'); if (!p) return;
  try { const {e} = await fAvancer(); p.hidden = !(e.marche || e.reste); } catch (_) { p.hidden = true; }
}
