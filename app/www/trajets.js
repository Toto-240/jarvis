/* Jarvis — Trajets : domicile <-> ECAM (Fourvière) en TCL / TER, préparé par le robot jarvis-cine (trajets.json, trafic.json).
   Semaine chez maman : bus C21/C22/C24/114 depuis Aquavert ; semaine chez papa : TER depuis Brignais ;
   puis métro D (Gorge de Loup -> Vieux Lyon) et funiculaire F2 (-> Fourvière).
   Heures de cours : emploi du temps type (réglable, avec exceptions par jour).
   Temps réel (prochains passages TCL) : identifiants data.grandlyon.com dans les Réglages (trousseau), si l'accès est ouvert.
   Chargé avant app.js : n'utilise ses outils (Stock, reglages, DEPOT_CINE…) qu'à l'appel. */

const T_DEF = {home: 5, homeP: 15, school: 5, c1: 4, cT: 5, c2: 3, marge: 5, alerte: true, lieu: 'maman', auto: false, ancre: '',
  edt: {1: ['08:00', '17:30'], 2: ['08:00', '17:30'], 3: ['08:00', '12:30'], 4: ['08:00', '17:30'], 5: ['08:00', '16:00'], 6: null, 0: null},
  except: {}, favoris: []};
const JOURS_NOM = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
let TRJ = null, TRF = null, T_SENS = null, T_JOUR = 0, T_DIRECT = {}, T_DIRECT_T = 0;

async function tCfg() {
  const c = Object.assign({}, T_DEF, await Stock.lire('trajets_cfg', {}));
  c.edt = Object.assign({}, T_DEF.edt, c.edt || {}); c.except = c.except || {}; c.favoris = c.favoris || [];
  return c;
}
async function tSauver(c) { await Stock.ecrire('trajets_cfg', c); tPlanifier(false); }
const tHM = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const tMin = s => { const [h, m] = String(s).split(':'); return +h * 60 + +m; };
const tIso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const tMinOf = d => d.getHours() * 60 + d.getMinutes();
const tAttente = m => m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`;
const tLundi = d => { const x = new Date(d); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };

function tLieu(jour, c) {
  if (!c.auto || !c.ancre) return c.lieu;
  const w = Math.round((tLundi(jour) - tLundi(new Date(c.ancre + 'T12:00:00'))) / (7 * 864e5));
  return w % 2 === 0 ? c.lieu : c.lieu === 'papa' ? 'maman' : 'papa';
}
// heures de cours d'un jour : exception du jour, sinon emploi du temps type ; null = pas de cours
function tCours(jour, c) {
  const iso = tIso(jour);
  if (iso in c.except) return c.except[iso];
  return c.edt[jour.getDay()] || null;
}
const tPremier = (legs, t) => legs.find(l => l[0] >= t);
const tDepart = (j, c, lieu, sens) => lieu === 'papa'
  ? {legs: j[sens + '_ter'] || [], walk: c.homeP, corr: c.cT}
  : {legs: j[sens + '_bus'] || [], walk: c.home, corr: c.c1};
// lignes coupées (alertes trafic du robot : « interrompu », « ne circule pas »…) : tronçons à éviter
const T_COUPE = /interrompu|ne circule(nt)? (pas|plus)|pas de circulation|aucune circulation|circulation (est )?(suspendue|arrêtée|interrompue)|trafic (est )?(interrompu|suspendu|arrêté)|suspendu|à l.arrêt|fermée? (au public|toute la journée)|n.est pas assuré/i;
function tCoupures(jour) {
  const al = ((TRF && TRF.alertes) || []).filter(a => T_COUPE.test(a.titre + ' ' + a.message));
  const base = new Date(jour); base.setHours(0, 0, 0, 0);
  const enMin = s => { const d = new Date(String(s).replace(' ', 'T')); return isNaN(d) ? null : Math.round((d - base) / 60e3); };
  return al.map(a => ({lignes: a.lignes, titre: a.titre, debut: a.debut ? enMin(a.debut) : -1e9, fin: a.fin ? enMin(a.fin) : 1e9,
    finTxt: a.fin ? new Date(String(a.fin).replace(' ', 'T')) : null})).filter(x => x.fin >= 0 && x.debut < 1440 + 300);
}
const tCoupeFn = cps => (ligne, min) => cps.some(x => x.lignes.includes(ligne) && min >= x.debut && min <= x.fin);
const tLibre = () => false;
function tAller(j, c, lieu, coupe = tLibre) {
  const out = [], dp = tDepart(j, c, lieu, 'a');
  for (const b of dp.legs) {
    if (coupe(b[2], b[0])) continue;
    const m = tPremier((j.a_metro || []).filter(x => !coupe(x[2], x[0])), b[1] + dp.corr); if (!m) continue;
    const f = tPremier((j.a_funi || []).filter(x => !coupe(x[2], x[0])), m[1] + c.c2); if (!f) continue;
    out.push({leave: b[0] - dp.walk, bus: b, metro: m, funi: f, arrive: f[1] + c.school});
  }
  return out.filter((x, i) => !out.some((y, k) => k !== i && y.arrive <= x.arrive && y.leave > x.leave));
}
function tRetour(j, c, lieu, coupe = tLibre) {
  const out = [], dp = tDepart(j, c, lieu, 'r');
  for (const f of j.r_funi || []) {
    if (coupe(f[2], f[0])) continue;
    const m = tPremier((j.r_metro || []).filter(x => !coupe(x[2], x[0])), f[1] + c.c2); if (!m) continue;
    const b = tPremier(dp.legs.filter(x => !coupe(x[2], x[0])), m[1] + dp.corr); if (!b) continue;
    out.push({leave: f[0] - c.school, funi: f, metro: m, bus: b, arrive: b[1] + dp.walk});
  }
  return out.filter((x, i) => !out.some((y, k) => k !== i && y.arrive <= x.arrive && y.leave > x.leave));
}

// ---------- données du robot
async function tGit(fichier) {
  const r = await reglages();
  if (!r.gh_cine) throw new Error('Ajoute le jeton GitHub (jarvis-cine) dans les Réglages');
  let rep;
  try { rep = await fetch(`https://api.github.com/repos/${DEPOT_CINE}/contents/${fichier}?t=${Date.now()}`, {cache: 'no-store',
    headers: {Authorization: 'Bearer ' + r.gh_cine.trim(), Accept: 'application/vnd.github.raw+json'}}); }
  catch (e) { throw new Error('Pas de connexion Internet'); }
  if (rep.status === 404) return null;
  if (!rep.ok) throw new Error(rep.status === 401 ? 'Jeton GitHub refusé ou expiré (Réglages)' : 'GitHub : erreur ' + rep.status);
  return rep.json();
}
async function chargerTrajets(forcer) {
  if (!TRJ) TRJ = await Stock.lire('trj_data', null);
  const der = await Stock.lire('trj_data_t', 0);
  if (TRJ && !forcer && Date.now() - der < 3 * 3600e3 && TRJ.jours && TRJ.jours[tIso(new Date())]) return TRJ;
  try {
    const d = await tGit('trajets.json');
    if (!d) { if (TRJ) return TRJ; throw new Error("Le robot Trajets n'a pas encore préparé les horaires"); }
    TRJ = d; await Stock.ecrire('trj_data', d); await Stock.ecrire('trj_data_t', Date.now());
  } catch (e) { if (TRJ) return TRJ; throw e; }
  return TRJ;
}
async function chargerTrafic(forcer) {
  if (!TRF) TRF = await Stock.lire('trf_data', null);
  const der = await Stock.lire('trf_data_t', 0);
  if (TRF && !forcer && Date.now() - der < 10 * 60e3) return TRF;
  try { const d = await tGit('trafic.json'); if (d) { TRF = d; await Stock.ecrire('trf_data', d); await Stock.ecrire('trf_data_t', Date.now()); } }
  catch (e) {}
  return TRF;
}

// ---------- temps réel (data.grandlyon.com, prochains passages)
async function tDirect(quais) {
  const r = await reglages();
  if (!r.gl_login || !r.gl_mdp) return {etat: 'identifiants'};
  const url = 'https://download.data.grandlyon.com/ws/rdata/tcl_sytral.tclpassagearret/all.json?maxfeatures=60&field=id&value=';
  const auth = 'Basic ' + btoa(unescape(encodeURIComponent(r.gl_login.trim() + ':' + r.gl_mdp)));
  const Http = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorHttp;
  const out = [];
  for (const q of quais.slice(0, 6)) {
    let statut, corps;
    try {
      if (Http) { const rep = await Http.request({url: url + encodeURIComponent(q), method: 'GET', headers: {Authorization: auth}, connectTimeout: 8000, readTimeout: 8000});
        statut = rep.status; corps = typeof rep.data === 'string' ? JSON.parse(rep.data) : rep.data; }
      else { const rep = await fetch(url + encodeURIComponent(q), {headers: {Authorization: auth}}); statut = rep.status; corps = rep.ok ? await rep.json() : null; }
    } catch (e) { return {etat: 'reseau'}; }
    if (statut === 401 || statut === 403) return {etat: 'refuse'};
    if (statut !== 200 || !corps) continue;
    out.push(...(corps.values || []));
  }
  const maint = Date.now();
  const passages = out.map(v => {
    const h = new Date(String(v.heurepassage || '').replace(' ', 'T'));
    return {ligne: String(v.ligne || '').replace(/[AB]$/, ''), direction: v.direction || '', quand: h,
      min: Math.round((h - maint) / 60e3), reel: v.type === 'E', delai: v.delaipassage || ''};
  }).filter(p => !isNaN(p.quand) && p.min >= -1).sort((a, b) => a.quand - b.quand)
    .filter((p, i, l) => !l.slice(0, i).some(q => q.ligne === p.ligne && q.direction === p.direction && +q.quand === +p.quand));
  return {etat: 'ok', passages};
}
async function tDirectCache(cle, quais) {
  if (T_DIRECT[cle] && Date.now() - T_DIRECT[cle].t < 30e3) return T_DIRECT[cle].d;
  const d = await tDirect(quais);
  T_DIRECT[cle] = {t: Date.now(), d};
  return d;
}

// ---------- page
async function vueTrajets() {
  const zone = $('#vue');
  if (!TRJ) zone.innerHTML = '<div class="vide">Chargement des horaires…</div>';
  let D;
  try { D = await chargerTrajets(false); }
  catch (e) { zone.innerHTML = `<div class="carte vide">${esc(e.message)}<br><br><button class="btn sec petit" onclick="aller('#reglages')">Ouvrir les Réglages</button></div>`; return; }
  const c = await tCfg();
  const trafic = await chargerTrafic(false);
  const maint = new Date();
  const jour = new Date(); jour.setDate(jour.getDate() + T_JOUR); jour.setHours(0, 0, 0, 0);
  const iso = tIso(jour), j = D.jours && D.jours[iso];
  const auj = T_JOUR === 0, now = auj ? tMinOf(maint) : 0;
  const cours = tCours(jour, c);
  if (!T_SENS) T_SENS = auj && (now >= 12 * 60 || (cours && now >= tMin(cours[0]))) ? 'retour' : 'aller';
  const aller = T_SENS === 'aller';
  const lieu = tLieu(jour, c), papa = lieu === 'papa';
  const depuis = papa ? (D.noms && D.noms.papa) || 'Brignais' : (D.noms && D.noms.maison) || 'Aquavert';
  const badge = papa ? 't-ter' : 't-bus';
  const tAlDate = s => { const d = new Date(String(s).replace(' ', 'T')); return isNaN(d) ? '' : d.toLocaleDateString('fr-FR', {day: 'numeric', month: 'short'}) + ' ' + d.toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'}); };
  const alertes = ((trafic && trafic.alertes) || []).filter(a => !a.debut || new Date(String(a.debut).replace(' ', 'T')) - maint < 36 * 3600e3)
    .sort((a, b) => String(a.debut).localeCompare(String(b.debut)));

  const tete = `
    ${alertes.length ? `<div class="t-alertes">${alertes.slice(0, 3).map(a => `<details class="t-alerte"><summary>🚧 <b>${esc(a.lignes.join(' · '))}</b> ${esc(a.titre)}</summary><p>${esc(a.message)}</p>${a.debut ? `<small class="note">Du ${esc(tAlDate(a.debut))}${a.fin ? ' au ' + esc(tAlDate(a.fin)) : ''}</small>` : ''}</details>`).join('')}${alertes.length > 3 ? `<button class="lien" id="t-al-plus">+ ${alertes.length - 3} autre${alertes.length > 4 ? 's' : ''}</button>` : ''}</div>` : ''}
    <div class="t-seg">${['maman', 'papa'].map(l => `<button data-tl="${l}" class="${lieu === l ? 'on' : ''}">${l === 'maman' ? '🏠 Maman · Aquavert' : '🏡 Papa · Brignais'}</button>`).join('')}</div>
    <div class="t-seg">${[['aller', "🏫 Aller à l'école"], ['retour', '🏠 Retour']].map(([k, n]) => `<button data-ts="${k}" class="${T_SENS === k ? 'on' : ''}">${n}</button>`).join('')}</div>
    <div class="t-seg t-jours">${[0, 1, 2].map(d => { const x = new Date(); x.setDate(x.getDate() + d);
      return `<button data-tj="${d}" class="${T_JOUR === d ? 'on' : ''}">${d === 0 ? "Aujourd'hui" : d === 1 ? 'Demain' : JOURS_NOM[x.getDay()]}</button>`; }).join('')}</div>
    <button class="t-cours" id="t-cours">${cours ? `📚 Cours ${tHM(tMin(cours[0]))} – ${tHM(tMin(cours[1]))}` : '😴 Pas de cours'} <small>${iso in c.except ? '(modifié pour ce jour)' : '(emploi du temps type)'} · changer</small></button>`;
  if (!j) { zone.innerHTML = tete + '<div class="carte vide">Pas d\'horaires pour ce jour-là (mis à jour chaque matin).</div>'; return tBrancher(c, jour); }
  if (papa && !(j.a_ter || []).length && !(j.r_ter || []).length) { zone.innerHTML = tete + '<div class="carte vide">Pas d\'horaires TER pour ce jour-là.</div>'; return tBrancher(c, jour); }

  const cps = tCoupures(jour), coupe = tCoupeFn(cps);
  const tous = aller ? tAller(j, c, lieu, coupe) : tRetour(j, c, lieu, coupe);
  const nbSans = (aller ? tAller(j, c, lieu) : tRetour(j, c, lieu)).length;
  const finCoupure = x => x.finTxt ? (x.finTxt.toDateString() === jour.toDateString() ? "jusqu'à " + x.finTxt.toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'}) : "jusqu'au " + x.finTxt.toLocaleDateString('fr-FR', {weekday: 'short', day: 'numeric'}) + ' ' + x.finTxt.toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'})) : 'pour une durée inconnue';
  const blocCoupe = cps.length && nbSans !== tous.length ? `<div class="t-coupe">⛔ <b>${esc([...new Set(cps.flatMap(x => x.lignes))].join(', '))}</b> coupé${cps.flatMap(x => x.lignes).length > 1 ? 's' : ''} ${esc(finCoupure(cps[0]))}.
    <small>${tous.length ? 'Les trajets qui passent par là pendant la coupure sont retirés.' : 'Aucun trajet complet possible : prévois un autre moyen (bus de remplacement, marche, vélo).'}</small></div>` : '';
  const route = x => aller
    ? `<span class="t-l ${badge}">${esc(x.bus[2])}</span>${tHM(x.bus[0])} <i>›</i> <span class="t-l t-d">D</span>${tHM(x.metro[0])} <i>›</i> <span class="t-l t-f">F2</span>${tHM(x.funi[0])}`
    : `<span class="t-l t-f">F2</span>${tHM(x.funi[0])} <i>›</i> <span class="t-l t-d">D</span>${tHM(x.metro[0])} <i>›</i> <span class="t-l ${badge}">${esc(x.bus[2])}</span>${tHM(x.bus[0])}`;
  const ligne = (x, cls = '') => `<div class="t-row ${cls}">
      <div class="t-pars"><b>${tHM(x.leave)}</b><small>${auj && x.leave >= now ? 'dans ' + tAttente(x.leave - now) : 'départ'}</small></div>
      <div class="t-route">${route(x)}</div>
      <div class="t-arr"><small>${aller ? 'école' : 'maison'}</small><b>${tHM(x.arrive)}</b></div></div>`;

  // conseil selon les cours
  let conseil = '';
  if (aller && cours) {
    const limite = tMin(cours[0]) - c.marge;
    const best = [...tous].reverse().find(x => x.arrive <= limite);
    if (best && (!auj || best.leave >= now - 1)) conseil = `<div class="t-conseil"><small>Pour ton cours de ${tHM(tMin(cours[0]))}</small>
        <div class="t-big">Pars à <b>${tHM(best.leave)}</b> au plus tard</div>${auj ? `<div class="t-compte">${best.leave - now <= 0 ? 'C\'est maintenant !' : 'dans ' + tAttente(best.leave - now)}</div>` : ''}${ligne(best, 'best')}</div>`;
    else if (auj && now < tMin(cours[0])) {
      const vite = tous.find(x => x.leave >= now);
      conseil = `<div class="t-conseil warn">⚠️ Plus aucun trajet ne t'amène à l'heure pour ${tHM(tMin(cours[0]))}.
        ${vite ? `<div class="t-big">Le plus rapide : pars à <b>${tHM(vite.leave)}</b>, école à <b>${tHM(vite.arrive)}</b></div>` : ''}</div>`;
    }
  } else if (!aller && cours) {
    const fin = tMin(cours[1]);
    const next = tous.find(x => x.leave >= Math.max(fin, now));
    if (next) conseil = `<div class="t-conseil"><small>Après tes cours (fin ${tHM(fin)})</small><div class="t-big">Prochain départ : <b>${tHM(next.leave)}</b></div>${ligne(next, 'best')}</div>`;
  }
  const prochains = tous.filter(x => !auj || x.leave >= now).slice(0, 6);
  const dernier = tous[tous.length - 1];
  const der = (legs, nom) => (legs || []).length ? `<li><span>${nom}</span><b>${tHM(legs[legs.length - 1][0])}</b></li>` : '';
  const v = papa ? 'TER' : 'bus';
  const derniers = aller
    ? der(tDepart(j, c, lieu, 'a').legs, `Dernier ${v} à ${esc(depuis)}`) + der(j.a_metro, 'Dernier métro D à Gorge de Loup') + der(j.a_funi, 'Dernier F2 à Vieux Lyon')
    : der(j.r_funi, 'Dernier F2 à Fourvière') + der(j.r_metro, 'Dernier métro D à Vieux Lyon') + der(tDepart(j, c, lieu, 'r').legs, `Dernier ${v} à Gorge de Loup`);

  // en direct : premier tronçon (bus à Aquavert / funi à Fourvière)
  const quaisDirect = (D.quais || {})[aller ? (papa ? '' : 'a_bus') : 'r_funi'] || [];
  const blocDirect = auj && quaisDirect.length ? `<h2>🔴 En direct · ${aller ? esc(depuis) : 'Fourvière'}</h2><div class="carte t-direct" id="t-direct"><span class="note">Chargement…</span></div>` : '';

  zone.innerHTML = tete + blocCoupe + conseil + `
    ${auj ? `<button class="btn sec plein t-retard" id="t-retard">🏃 Je suis en retard : le plus rapide maintenant</button>` : ''}
    ${blocDirect}
    <h2>${auj ? 'Prochains départs' : 'Départs'} depuis ${aller ? esc(depuis) : 'Fourvière'}</h2>
    <div class="carte t-liste">${prochains.length ? prochains.map(x => ligne(x)).join('') : '<p class="note">Plus de trajet complet aujourd\'hui.</p>'}</div>
    <h2>🌙 Derniers départs</h2>
    <div class="carte t-derniers">${dernier ? `<p>Dernier trajet complet : départ <b>${tHM(dernier.leave)}</b>, arrivée <b>${tHM(dernier.arrive)}</b></p>` : ''}<ul>${derniers}</ul></div>
    <h2>⭐ Arrêts favoris</h2>
    <div class="carte t-favs" id="t-favs">${c.favoris.length ? c.favoris.map((f, i) => `<div class="t-fav" data-f="${i}"><div class="t-fav-tete"><b>${esc(f.nom)}</b><button class="lien" data-fx="${i}">Retirer</button></div><div class="t-fav-pass note">…</div></div>`).join('') : '<p class="note">Ajoute un arrêt pour voir ses prochains passages en direct.</p>'}
      <button class="btn sec petit" id="t-fav-add" style="margin-top:8px">+ Ajouter un arrêt</button></div>
    <h2>Réglages du trajet</h2>
    <div class="carte t-cfg">
      <label class="ligne t-auto"><input type="checkbox" id="t-auto" ${c.auto ? 'checked' : ''}> Alterner maman / papa tout seul chaque semaine</label>
      <button class="t-cfg-btn" id="t-edt">📅 Emploi du temps type</button>
      ${[['home', 'Marche maison ↔ Aquavert'], ['homeP', 'Chez papa ↔ gare de Brignais'], ['school', 'Marche Fourvière ↔ école'], ['c1', 'Correspondance bus ↔ métro'], ['cT', 'Correspondance TER ↔ métro'], ['c2', 'Correspondance métro ↔ funi'], ['marge', 'Arriver en avance de']]
        .map(([k, n]) => `<label class="t-num"><span>${n}</span><span><input type="number" min="0" max="60" inputmode="numeric" data-tc="${k}" value="${c[k]}"> min</span></label>`).join('')}
      <label class="ligne t-auto"><input type="checkbox" id="t-alerte" ${c.alerte ? 'checked' : ''}> Notification « Pars dans 5 min » les jours de cours</label>
    </div>
    <p class="source">Horaires TCL et TER du ${esc(D.maj ? new Date(D.maj).toLocaleDateString('fr-FR', {day: 'numeric', month: 'long'}) : '?')} · alertes trafic ${trafic && trafic.maj ? 'à ' + esc(new Date(trafic.maj).toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'})) : 'pas encore'}</p>`;
  tBrancher(c, jour, {j, lieu, aller, tous, now});
  if (blocDirect) tAfficherDirect('trajet', quaisDirect, aller ? (papa ? [] : ['C21', 'C22', 'C24', '114']) : ['F2'], $('#t-direct'), D);
  c.favoris.forEach((f, i) => tAfficherDirect('fav' + i, f.quais, null, document.querySelector(`[data-f="${i}"] .t-fav-pass`), D));
  clearInterval(minuteur);
  minuteur = setInterval(() => { const f = $('#r-feuille'), saisie = document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
    if (location.hash === '#trajets' && (!f || f.hidden) && !saisie) vueTrajets(); }, 45e3);
}

async function tAfficherDirect(cle, quais, lignes, el, D) {
  if (!el) return;
  const r = await tDirectCache(cle, quais);
  if (!document.body.contains(el)) return;
  if (r.etat === 'identifiants') { el.innerHTML = `<span class="note">Pour le direct, ajoute ton compte data.grandlyon.com dans les <a href="#reglages">Réglages</a>.</span>`; return; }
  if (r.etat === 'refuse') { el.innerHTML = `<span class="note">Grand Lyon n'a pas encore ouvert le temps réel sur ton compte (demande d'accès « Prochains passages TCL » sur data.grandlyon.com). En attendant : horaires prévus.</span>`; return; }
  if (r.etat === 'reseau') { el.innerHTML = '<span class="note">Pas de connexion pour le direct.</span>'; return; }
  // lignes du trajet seulement ; si les noms ne correspondent pas (métro, funi), on montre tout ce qui passe au quai
  let ps = r.passages.filter(p => !lignes || lignes.some(l => p.ligne === l || p.ligne.startsWith(l)));
  if (!ps.length) ps = r.passages;
  ps = ps.slice(0, 5);
  el.innerHTML = ps.length ? ps.map(p => `<div class="t-pass"><span class="t-l ${p.ligne === 'D' ? 't-d' : /^F\d/.test(p.ligne) ? 't-f' : 't-bus'}">${esc(p.ligne)}</span>
      <span class="t-dir">${esc(p.direction)}</span><b class="${p.reel ? 'reel' : ''}">${p.min <= 0 ? 'À l\'arrêt' : p.min + ' min'}</b></div>`).join('')
    : '<span class="note">Aucun passage annoncé pour l\'instant.</span>';
}

function tBrancher(c, jour, ctx) {
  const relire = () => vueTrajets();
  document.querySelectorAll('[data-ts]').forEach(b => b.onclick = () => { T_SENS = b.dataset.ts; relire(); });
  document.querySelectorAll('[data-tj]').forEach(b => b.onclick = () => { T_JOUR = +b.dataset.tj; relire(); });
  document.querySelectorAll('[data-tl]').forEach(b => b.onclick = async () => { c.lieu = b.dataset.tl; c.ancre = tIso(tLundi(jour)); await tSauver(c); relire(); });
  const au = $('#t-auto'); if (au) au.onchange = async () => { c.lieu = tLieu(jour, c); c.auto = au.checked; c.ancre = tIso(tLundi(jour)); await tSauver(c); relire(); };
  const al = $('#t-alerte'); if (al) al.onchange = async () => { c.alerte = al.checked; await tSauver(c); if (al.checked) tPlanifier(true); };
  document.querySelectorAll('[data-tc]').forEach(i => i.onchange = async () => { c[i.dataset.tc] = Math.max(0, Math.min(60, +i.value || 0)); await tSauver(c); relire(); });
  $('#t-cours').onclick = () => tFeuilleJour(c, jour);
  if ($('#t-edt')) $('#t-edt').onclick = () => tFeuilleEdt(c);
  if ($('#t-retard') && ctx) $('#t-retard').onclick = () => {
    const vite = [...ctx.tous].filter(x => x.leave >= ctx.now).sort((a, b) => a.arrive - b.arrive)[0];
    rFeuille(`<div class="r-ftete"><b>🏃 Le plus rapide maintenant</b><button class="btn sec petit" onclick="rFermer()">Fermer</button></div>
      ${vite ? `<div class="t-big" style="margin:8px 0">Pars à <b>${tHM(vite.leave)}</b> (${vite.leave - ctx.now <= 0 ? 'maintenant' : 'dans ' + tAttente(vite.leave - ctx.now)})</div>
        <p>${ctx.aller ? 'À l\'école' : 'À la maison'} à <b>${tHM(vite.arrive)}</b>.</p>
        <p class="note">${ctx.aller ? `${esc(vite.bus[2])} à ${tHM(vite.bus[0])} → métro D à ${tHM(vite.metro[0])} → F2 à ${tHM(vite.funi[0])}` : `F2 à ${tHM(vite.funi[0])} → métro D à ${tHM(vite.metro[0])} → ${esc(vite.bus[2])} à ${tHM(vite.bus[0])}`}</p>`
        : '<p>Plus aucun trajet complet aujourd\'hui. 😕</p>'}`);
  };
  document.querySelectorAll('[data-fx]').forEach(b => b.onclick = async () => { c.favoris.splice(+b.dataset.fx, 1); await tSauver(c); relire(); });
  if ($('#t-fav-add')) $('#t-fav-add').onclick = () => tFeuilleFavori(c);
  if ($('#t-al-plus')) $('#t-al-plus').onclick = () => {
    const al = ((TRF && TRF.alertes) || []);
    rFeuille(`<div class="r-ftete"><b>🚧 Alertes trafic</b><button class="btn sec petit" onclick="rFermer()">Fermer</button></div>
      ${al.map(a => `<div class="t-alerte"><b>${esc(a.lignes.join(' · '))}</b> ${esc(a.titre)}<p>${esc(a.message)}</p></div>`).join('')}`);
  };
}

function tFeuilleJour(c, jour) {
  const iso = tIso(jour), cours = tCours(jour, c);
  rFeuille(`<div class="r-ftete"><b>${JOURS_NOM[jour.getDay()]} ${jour.getDate()}</b><button class="btn sec petit" id="tj-x">Fermer</button></div>
    <label class="ligne t-auto"><input type="checkbox" id="tj-on" ${cours ? 'checked' : ''}> J'ai cours ce jour-là</label>
    <div class="t-heures" id="tj-h" ${cours ? '' : 'hidden'}><label>Début<input type="time" id="tj-d" value="${cours ? cours[0] : '08:00'}"></label><label>Fin<input type="time" id="tj-f" value="${cours ? cours[1] : '17:30'}"></label></div>
    <div class="ligne" style="gap:8px;margin-top:14px"><button class="btn" id="tj-ok" style="flex:1">Enregistrer pour ce jour</button>${iso in c.except ? '<button class="btn sec" id="tj-type">Revenir au type</button>' : ''}</div>`);
  $('#tj-x').onclick = rFermer;
  $('#tj-on').onchange = e => { $('#tj-h').hidden = !e.target.checked; };
  $('#tj-ok').onclick = async () => {
    c.except[iso] = $('#tj-on').checked ? [$('#tj-d').value || '08:00', $('#tj-f').value || '17:30'] : null;
    Object.keys(c.except).forEach(k => { if (k < tIso(new Date())) delete c.except[k]; });
    await tSauver(c); rFermer(); toast('Enregistré ✓'); vueTrajets();
  };
  if ($('#tj-type')) $('#tj-type').onclick = async () => { delete c.except[iso]; await tSauver(c); rFermer(); vueTrajets(); };
}
function tFeuilleEdt(c) {
  rFeuille(`<div class="r-ftete"><b>📅 Emploi du temps type</b><button class="btn sec petit" id="te-x">Fermer</button></div>
    <p class="note" style="margin:0 0 8px">Heure du premier cours et fin du dernier. Pour un jour particulier, touche « Cours » en haut de la page.</p>
    ${[1, 2, 3, 4, 5, 6, 0].map(d => { const v = c.edt[d]; return `<div class="t-edt-l"><label class="ligne"><input type="checkbox" data-ed="${d}" ${v ? 'checked' : ''}> <b>${JOURS_NOM[d]}</b></label>
      <span><input type="time" data-edd="${d}" value="${v ? v[0] : '08:00'}" ${v ? '' : 'disabled'}> – <input type="time" data-edf="${d}" value="${v ? v[1] : '17:30'}" ${v ? '' : 'disabled'}></span></div>`; }).join('')}
    <button class="btn plein" id="te-ok" style="margin-top:12px">Enregistrer</button>`);
  $('#te-x').onclick = rFermer;
  document.querySelectorAll('[data-ed]').forEach(i => i.onchange = () => { const d = i.dataset.ed;
    document.querySelector(`[data-edd="${d}"]`).disabled = !i.checked; document.querySelector(`[data-edf="${d}"]`).disabled = !i.checked; });
  $('#te-ok').onclick = async () => {
    [0, 1, 2, 3, 4, 5, 6].forEach(d => { c.edt[d] = document.querySelector(`[data-ed="${d}"]`).checked
      ? [document.querySelector(`[data-edd="${d}"]`).value || '08:00', document.querySelector(`[data-edf="${d}"]`).value || '17:30'] : null; });
    await tSauver(c); rFermer(); toast('Emploi du temps enregistré ✓'); vueTrajets();
  };
}
function tFeuilleFavori(c) {
  const arrets = (TRJ && TRJ.arrets) || [];
  const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  rFeuille(`<div class="r-ftete"><b>⭐ Ajouter un arrêt</b><button class="btn sec petit" id="tf-x">Fermer</button></div>
    <input type="search" id="tf-q" placeholder="Nom de l'arrêt (ex. Bellecour)" autocomplete="off">
    <div id="tf-res" class="t-res"></div>`);
  $('#tf-x').onclick = rFermer;
  const montrer = () => {
    const q = norm($('#tf-q').value.trim());
    const res = q.length < 2 ? [] : arrets.filter(a => norm(a[0]).includes(q)).slice(0, 25);
    $('#tf-res').innerHTML = !arrets.length ? '<p class="note">La liste des arrêts arrive avec les prochains horaires du robot.</p>'
      : res.map((a, i) => `<button class="t-res-l" data-i="${i}">${esc(a[0])}</button>`).join('') || (q.length >= 2 ? '<p class="note">Aucun arrêt trouvé.</p>' : '');
    $('#tf-res').querySelectorAll('[data-i]').forEach(b => b.onclick = async () => {
      const a = res[+b.dataset.i];
      if (c.favoris.some(f => f.nom === a[0])) return toast('Déjà dans tes favoris', true);
      c.favoris.push({nom: a[0], quais: a[1]}); await tSauver(c); rFermer(); toast('Arrêt ajouté ✓'); vueTrajets();
    });
  };
  $('#tf-q').oninput = montrer; montrer(); $('#tf-q').focus();
}

// ---------- widget de l'accueil
async function widgetTrajet() {
  const w = $('#w-trajet'); if (!w) return;
  let D; try { D = await chargerTrajets(false); } catch (e) { w.hidden = true; return; }
  const c = await tCfg(), maint = new Date(), now = tMinOf(maint);
  const j = D.jours && D.jours[tIso(maint)];
  if (!j) { w.hidden = true; return; }
  const lieu = tLieu(maint, c), cours = tCours(maint, c);
  await chargerTrafic(false);
  const coupe = tCoupeFn(tCoupures(maint));
  let html = '';
  if (cours && now < tMin(cours[0])) {
    const tous = tAller(j, c, lieu, coupe).filter(x => x.leave >= now);
    const best = [...tous].reverse().find(x => x.arrive <= tMin(cours[0]) - c.marge) || tous[0];
    const tard = best && best.arrive > tMin(cours[0]) - c.marge;
    if (best) html = `<span class="wt-ico">${tard ? '⚠️' : lieu === 'papa' ? '🚆' : '🚌'}</span><span class="wt-txt"><b>${tard ? 'Le plus tôt : ' : 'Pars à '}${tHM(best.leave)}</b><small>${esc(best.bus[2])} · école à ${tHM(best.arrive)} · cours ${tHM(tMin(cours[0]))}</small></span><span class="wt-dans">${best.leave - now <= 0 ? 'Go !' : tAttente(best.leave - now)}</span>`;
  } else if (cours && now < tMin(cours[1]) + 240) {
    const x = tRetour(j, c, lieu, coupe).find(y => y.leave >= Math.max(now, tMin(cours[1])));
    if (x) html = `<span class="wt-ico">🏠</span><span class="wt-txt"><b>Retour : ${tHM(x.leave)}</b><small>F2 · ${esc(x.bus[2])} · maison à ${tHM(x.arrive)}</small></span><span class="wt-dans">${x.leave - now <= 0 ? 'Go !' : tAttente(x.leave - now)}</span>`;
  }
  const trafic = TRF;
  const nbAl = ((trafic && trafic.alertes) || []).filter(a => { const d = new Date(String(a.debut).replace(' ', 'T')), f = new Date(String(a.fin).replace(' ', 'T'));
    return (isNaN(d) || d <= maint) && (isNaN(f) || f >= maint); }).length;
  if (!html && !nbAl) { w.hidden = true; return; }
  w.hidden = false;
  w.innerHTML = (html || '<span class="wt-ico">🚌</span><span class="wt-txt"><b>Trajets</b><small>Pas de cours aujourd\'hui</small></span>')
    + (nbAl ? `<span class="wt-alerte">🚧 ${nbAl}</span>` : '');
  w.onclick = () => aller('#trajets');
}

// ---------- notifications « Pars dans 5 min » (ids 81000-81099)
async function tPlanifier(demander) {
  if (typeof LocalNotifications === 'undefined' || !LocalNotifications) return null;
  try {
    const pend = await LocalNotifications.getPending();
    const nos = (pend.notifications || []).filter(x => x.id >= 81000 && x.id < 81100);
    if (nos.length) await LocalNotifications.cancel({notifications: nos.map(x => ({id: x.id}))});
    const c = await tCfg();
    if (!c.alerte || !(await notifOk('trajets'))) return 0;
    const D = TRJ || await Stock.lire('trj_data', null);
    if (!TRF) TRF = await Stock.lire('trf_data', null);
    if (!D || !D.jours) return 0;
    let perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted' && demander) perm = await LocalNotifications.requestPermissions();
    if (perm.display !== 'granted') return null;
    const notifs = [];
    for (const [iso, j] of Object.entries(D.jours)) {
      const jour = new Date(iso + 'T12:00:00'), cours = tCours(jour, c);
      if (!cours) continue;
      const lieu = tLieu(jour, c);
      const best = [...tAller(j, c, lieu, tCoupeFn(tCoupures(jour)))].reverse().find(x => x.arrive <= tMin(cours[0]) - c.marge);
      if (!best) continue;
      const quand = new Date(iso + 'T00:00:00'); quand.setMinutes(best.leave - 5);
      if (quand <= new Date()) continue;
      notifs.push({id: 81000 + notifs.length, title: lieu === 'papa' ? '🚆 Pars dans 5 min' : '🚌 Pars dans 5 min',
        body: `${best.bus[2]} à ${tHM(best.bus[0])} → école à ${tHM(best.arrive)}, cours à ${tHM(tMin(cours[0]))}.`,
        schedule: {at: quand, allowWhileIdle: true}, extra: {trajet: 1}});
    }
    const garde = notifs.slice(0, 6);   // iOS : 64 au total (voir app.js)
    if (garde.length) await LocalNotifications.schedule({notifications: garde});
    return garde.length;
  } catch (e) { console.warn('rappels trajets', e); return null; }
}
