/* Jarvis — le hub de Tom. Mini-apps : Transfert, Cinéma, Fichiers, ECAM.
   Pour ajouter une mini-app : une entrée dans MINI_APPS + une fonction vue. */
'use strict';
const VERSION = '1.0';

// ------------------------------------------------------------------ outils
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const natif = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const plugin = nom => (natif && window.Capacitor.registerPlugin) ? window.Capacitor.registerPlugin(nom) : null;
const Preferences = plugin('Preferences');
const Filesystem = plugin('Filesystem');
const Share = plugin('Share');
const AppLauncher = plugin('AppLauncher');

function toast(txt, err = false) {
  const t = $('#toast'); t.textContent = txt; t.className = 'vu' + (err ? ' err' : '');
  clearTimeout(t._t); t._t = setTimeout(() => t.className = '', 2600);
}
function taille(o) { return o > 1048576 ? (o / 1048576).toFixed(1) + ' Mo' : o > 1024 ? Math.round(o / 1024) + ' Ko' : o + ' o'; }
function quand(d) {
  const t = new Date(d), auj = new Date();
  const h = t.toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'});
  return t.toDateString() === auj.toDateString() ? 'Aujourd\'hui ' + h : t.toLocaleDateString('fr-FR', {day: 'numeric', month: 'short'}) + ' ' + h;
}
function dateFr(iso) { return iso ? new Date(iso + 'T12:00:00').toLocaleDateString('fr-FR', {day: 'numeric', month: 'long', year: 'numeric'}) : 'Date inconnue'; }
function aujourdhui() { return new Date().toISOString().slice(0, 10); }

// ------------------------------------------------------------------ stockage (Preferences sur iPhone, localStorage ailleurs)
const Stock = {
  cache: {},
  async lire(cle, defaut) {
    if (cle in this.cache) return this.cache[cle];
    let v = null;
    try { v = Preferences ? (await Preferences.get({key: cle})).value : localStorage.getItem('jarvis_' + cle); } catch (e) {}
    let r = defaut;
    if (v != null) { try { r = JSON.parse(v); } catch (e) { r = defaut; } }
    this.cache[cle] = r; return r;
  },
  async ecrire(cle, val) {
    this.cache[cle] = val; const v = JSON.stringify(val);
    try { Preferences ? await Preferences.set({key: cle, value: v}) : localStorage.setItem('jarvis_' + cle, v); } catch (e) {}
  }
};
const REGLAGES_DEFAUT = {
  te_adresse: 'https://transfert.tom-paret.com', te_cle: '', te_appareil: 'iPhone Tom',
  tmdb: '', ecam_app: '', ecam_web: 'https://toto-240.github.io/mon-ecam/'
};
async function reglages() { return Object.assign({}, REGLAGES_DEFAUT, await Stock.lire('reglages', {})); }

// ------------------------------------------------------------------ navigation
const MINI_APPS = [
  {id: 'transfert', nom: 'Transfert', desc: 'PC ↔ iPhone', emo: '⚡', coul: '#0c4a6e'},
  {id: 'cinema', nom: 'Cinéma', desc: 'Sorties & ma liste', emo: '🎬', coul: '#4c1d95'},
  {id: 'fichiers', nom: 'Fichiers', desc: 'Mon mini cloud', emo: '🗂', coul: '#064e3b'},
  {id: 'ecam', nom: 'ECAM', desc: 'Ouvrir Mon ECAM', emo: '🎓', coul: '#7c2d12'},
];
let minuteur = null;
function aller(h) { location.hash = h; }
window.addEventListener('hashchange', afficher);
$('#retour').onclick = () => history.length > 1 ? history.back() : aller('');
$('#btn-reglages').onclick = () => aller('#reglages');

async function afficher() {
  clearInterval(minuteur); minuteur = null;
  const [route, arg] = location.hash.replace('#', '').split('/');
  const vues = {'': vueAccueil, transfert: vueTransfert, cinema: vueCinema, film: vueFilm,
                fichiers: vueFichiers, ecam: vueEcam, reglages: vueReglages};
  const accueil = !route;
  $('#retour').hidden = accueil;
  $('#titre').className = accueil ? '' : 'petit';
  $('#titre').textContent = accueil ? 'JARVIS' : ({transfert: 'Transfert', cinema: 'Cinéma', film: 'Film',
    fichiers: 'Fichiers', ecam: 'ECAM', reglages: 'Réglages'}[route] || 'Jarvis');
  $('#btn-reglages').style.visibility = route === 'reglages' ? 'hidden' : 'visible';
  window.scrollTo(0, 0);
  try { await (vues[route] || vueAccueil)(arg); }
  catch (e) { $('#vue').innerHTML = `<div class="carte vide">Oups : ${esc(e.message)}</div>`; }
}

// ------------------------------------------------------------------ ACCUEIL
async function vueAccueil() {
  const h = new Date().getHours();
  const salut = h < 5 ? 'Bonne nuit' : h < 18 ? 'Bonjour' : 'Bonsoir';
  const jour = new Date().toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long'});
  $('#vue').innerHTML = `
    <div class="salut"><b>${salut} Tom</b><span>${jour}</span></div>
    <div class="tuiles">${MINI_APPS.map(a => `
      <button class="tuile" data-id="${a.id}">
        <span class="emo" style="background:${a.coul}">${a.emo}</span>
        <span><b>${a.nom}</b><small>${a.desc}</small></span>
        <span class="badge" id="badge-${a.id}" hidden></span>
      </button>`).join('')}
      <div class="tuile bientot"><span class="emo" style="background:#1e293b">✨</span><span><b>Bientôt</b><small>Prochaine mini-app</small></span></div>
    </div>
    <h2>Rappels</h2><div id="rappels"><div class="carte note">…</div></div>`;
  document.querySelectorAll('.tuile[data-id]').forEach(t => t.onclick = () => {
    const id = t.dataset.id; id === 'ecam' ? ouvrirEcam() : aller('#' + id);
  });
  // badges et rappels (sans bloquer l'affichage)
  const rappels = [];
  try {
    const n = await nouveauxTransferts();
    if (n > 0) { const b = $('#badge-transfert'); b.textContent = n; b.hidden = false;
      rappels.push(`⚡ ${n} nouvel${n > 1 ? 's' : ''} élément${n > 1 ? 's' : ''} reçu${n > 1 ? 's' : ''} du PC`); }
  } catch (e) {}
  const liste = await Stock.lire('cine_liste', []);
  const auj = aujourdhui(), dans7 = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const proches = liste.filter(f => f.date && f.date >= auj && f.date <= dans7);
  if (proches.length) { const b = $('#badge-cinema'); b.textContent = proches.length; b.hidden = false; }
  proches.forEach(f => rappels.push(`🎬 <b>${esc(f.titre)}</b> sort ${f.date === auj ? 'aujourd\'hui' : 'le ' + dateFr(f.date)}`));
  $('#rappels').innerHTML = rappels.length
    ? rappels.map(r => `<div class="carte">${r}</div>`).join('')
    : '<div class="carte note">Rien de spécial. Tout est calme ✨</div>';
}

// ------------------------------------------------------------------ TRANSFERT
async function te() {
  const r = await reglages();
  return {base: r.te_adresse.replace(/\/+$/, ''), cle: r.te_cle, moi: r.te_appareil || 'iPhone'};
}
async function teFetch(chemin, opts = {}) {
  const c = await te();
  if (!c.cle && !/^https?:\/\/(192\.168|10\.|172\.|localhost|127\.)/.test(c.base)) throw new Error('Clé manquante (Réglages)');
  const h = Object.assign({'X-Cle': c.cle}, opts.headers || {});
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), opts.timeout || 12000);
  try {
    const r = await fetch(c.base + chemin, Object.assign({}, opts, {headers: h, signal: ctrl.signal}));
    if (r.status === 401) throw new Error('Clé refusée');
    if (!r.ok) throw new Error('Erreur ' + r.status);
    return r;
  } catch (e) {
    if (e.name === 'AbortError' || e.message === 'Load failed' || e.message === 'Failed to fetch')
      throw new Error('PC injoignable (allumé ? serveur lancé ?)');
    throw e;
  } finally { clearTimeout(t); }
}
async function nouveauxTransferts() {
  const c = await te();
  if (!c.cle && !/^https?:\/\/(192\.168|10\.|localhost|127\.)/.test(c.base)) return 0;
  const vu = await Stock.lire('te_vu', '');
  const d = await (await teFetch('/api/list?pour=' + encodeURIComponent(c.moi), {timeout: 5000})).json();
  return d.elements.filter(e => e.de !== c.moi && e.date > vu).length;
}

async function vueTransfert() {
  const c = await te();
  $('#vue').innerHTML = `
    <div class="statut"><span class="point" id="pt"></span><span id="etat">Connexion…</span></div>
    <div class="carte">
      <textarea id="txt" placeholder="Texte ou lien à envoyer…"></textarea>
      <div class="ligne" style="margin-top:10px">
        <button class="btn sec petit" id="coller">📋 Coller</button>
        <select id="pour" style="flex:1;width:auto"><option value="PC">Vers le PC</option><option value="tous">Vers tous</option></select>
      </div>
      <div class="ligne" style="margin-top:10px">
        <button class="btn" id="envoyer" style="flex:1">Envoyer le texte</button>
        <label class="btn sec" style="flex:1;text-align:center">📎 Photos / fichiers<input id="fic" type="file" multiple hidden></label>
      </div>
      <div class="barre-prog" id="prog"><i></i></div>
      <div class="note" id="prog-txt"></div>
    </div>
    <h2>Reçus sur ${esc(c.moi)}</h2>
    <div class="carte" id="liste"><div class="vide">Chargement…</div></div>`;

  $('#coller').onclick = async () => {
    try { $('#txt').value = await navigator.clipboard.readText(); } catch (e) { toast('Appuie longtemps dans la zone puis « Coller »', true); }
  };
  $('#envoyer').onclick = async () => {
    const t = $('#txt').value; if (!t.trim()) return toast('Écris d\'abord un texte', true);
    try { await envoyerBrut(new Blob([t], {type: 'text/plain;charset=utf-8'}), 'text/plain; charset=utf-8', null);
      $('#txt').value = ''; toast('Texte envoyé ✓'); } catch (e) { toast(e.message, true); }
  };
  $('#fic').onchange = async e => {
    const fs = [...e.target.files]; e.target.value = '';
    for (let i = 0; i < fs.length; i++) {
      $('#prog-txt').textContent = `Envoi ${i + 1}/${fs.length} : ${fs[i].name}`;
      try { await envoyerBrut(fs[i], fs[i].type || 'application/octet-stream', fs[i].name); }
      catch (err) { toast(err.message, true); break; }
    }
    $('#prog-txt').textContent = ''; $('#prog').style.display = 'none';
    toast(fs.length > 1 ? fs.length + ' fichiers envoyés ✓' : 'Envoyé ✓'); chargerRecus();
  };
  await chargerRecus(true);
  minuteur = setInterval(() => { if (!document.hidden) chargerRecus(); }, 6000);
}

function envoyerBrut(corps, type, nom) {
  return new Promise(async (ok, ko) => {
    const c = await te();
    if (!c.cle && !/^https?:\/\/(192\.168|10\.|localhost|127\.)/.test(c.base)) return ko(new Error('Clé manquante (Réglages)'));
    if (corps.size > 100 * 1048576 && c.base.startsWith('https')) return ko(new Error('Plus de 100 Mo : passe par le Wi-Fi de la maison'));
    const x = new XMLHttpRequest();
    x.open('POST', c.base + '/api/send');
    x.setRequestHeader('X-Cle', c.cle);
    x.setRequestHeader('Content-Type', type);
    x.setRequestHeader('X-De', encodeURIComponent(c.moi));
    x.setRequestHeader('X-Pour', encodeURIComponent($('#pour') ? $('#pour').value : 'PC'));
    if (nom) x.setRequestHeader('X-Nom', encodeURIComponent(nom));
    const p = $('#prog');
    if (p) { p.style.display = 'block'; x.upload.onprogress = ev => { if (ev.lengthComputable) p.firstElementChild.style.width = (ev.loaded / ev.total * 100) + '%'; }; }
    x.onloadend = () => { if (p) { p.style.display = 'none'; p.firstElementChild.style.width = '0'; } };
    x.onload = () => x.status === 200 ? ok() : ko(new Error(x.status === 401 ? 'Clé refusée' : x.status === 413 ? 'Fichier trop gros' : 'Erreur ' + x.status));
    x.onerror = () => ko(new Error('PC injoignable (allumé ? serveur lancé ?)'));
    x.send(corps);
  });
}

let ELEMENTS = [];
async function chargerRecus(premier) {
  const c = await te();
  try {
    const d = await (await teFetch('/api/list?pour=' + encodeURIComponent(c.moi))).json();
    $('#pt') && ($('#pt').className = 'point ok'); $('#etat') && ($('#etat').textContent = 'Connecté au PC');
    const sel = $('#pour');
    if (sel && premier) {
      const autres = d.appareils.filter(a => a !== 'PC' && a !== c.moi);
      sel.innerHTML = `<option value="PC">Vers le PC</option>` + autres.map(a => `<option value="${esc(a)}">Vers ${esc(a)}</option>`).join('') + `<option value="tous">Vers tous</option>`;
    }
    const vu = await Stock.lire('te_vu', '');
    ELEMENTS = d.elements.filter(e => e.de !== c.moi);
    if (ELEMENTS.length) await Stock.ecrire('te_vu', ELEMENTS[0].date);
    const l = $('#liste'); if (!l) return;
    if (!ELEMENTS.length) { l.innerHTML = '<div class="vide">Rien reçu pour l\'instant.<br>Envoie quelque chose depuis le PC 🙂</div>'; return; }
    l.innerHTML = ELEMENTS.map(e => {
      const neuf = e.date > vu && e.de !== c.moi ? '<span class="nouveau">• nouveau </span>' : '';
      const url = `${c.base}/api/file/${e.id}?cle=${encodeURIComponent(c.cle)}`;
      const img = (e.mime || '').startsWith('image/');
      const vign = e.type === 'texte' ? '<div class="vign">📝</div>' : img ? `<img class="vign" src="${url}" loading="lazy" alt="">`
        : `<div class="vign">${(e.mime || '').includes('pdf') ? '📕' : (e.mime || '').startsWith('video') ? '🎞' : '📄'}</div>`;
      const corps = e.type === 'texte' ? `<b>${neuf}Texte</b><p>${esc(e.texte)}</p>` : `<b>${neuf}${esc(e.nom)}</b>`;
      const act = e.type === 'texte'
        ? `<button class="btn petit" data-a="copier" data-id="${e.id}">Copier</button>${/^https?:\/\/\S+$/.test(e.texte.trim()) ? `<button class="btn sec petit" data-a="lien" data-id="${e.id}">Ouvrir le lien</button>` : ''}`
        : `<button class="btn petit" data-a="partager" data-id="${e.id}">Ouvrir / Partager</button><button class="btn sec petit" data-a="garder" data-id="${e.id}">Garder dans Fichiers</button>`;
      return `<div class="el">${vign}<div class="info">${corps}<small>${quand(e.date)} · de ${esc(e.de)}${e.type === 'fichier' ? ' · ' + taille(e.taille) : ''}</small>
        <div class="act">${act}<button class="btn sec petit" data-a="suppr" data-id="${e.id}">✕</button></div></div></div>`;
    }).join('');
    l.querySelectorAll('[data-a]').forEach(b => b.onclick = () => actionElement(b.dataset.a, b.dataset.id, b));
  } catch (e) {
    $('#pt') && ($('#pt').className = 'point ko'); $('#etat') && ($('#etat').textContent = e.message);
    if (premier && $('#liste')) $('#liste').innerHTML = `<div class="vide">${esc(e.message)}<br><br><button class="btn sec petit" onclick="aller('#reglages')">Vérifier les réglages</button></div>`;
  }
}

async function telechargerBlob(e) {
  const r = await teFetch('/api/file/' + e.id, {timeout: 120000});
  return await r.blob();
}
function blobVersBase64(b) {
  return new Promise((ok, ko) => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(',')[1]); f.onerror = ko; f.readAsDataURL(b); });
}
async function actionElement(a, id, bouton) {
  const e = ELEMENTS.find(x => x.id === id); if (!e) return;
  try {
    if (a === 'copier') { await navigator.clipboard.writeText(e.texte); toast('Copié ✓'); }
    else if (a === 'lien') ouvrirLien(e.texte.trim());
    else if (a === 'suppr') { await teFetch('/api/item/' + id, {method: 'DELETE'}); chargerRecus(); }
    else if (a === 'partager' || a === 'garder') {
      bouton.disabled = true; bouton.textContent = 'Téléchargement…';
      const blob = await telechargerBlob(e);
      if (!Filesystem) { const u = URL.createObjectURL(blob); const l = document.createElement('a'); l.href = u; l.download = e.nom; l.click(); return; }
      const data = await blobVersBase64(blob);
      if (a === 'garder') {
        await Filesystem.writeFile({path: 'Reçus/' + e.nom, data, directory: 'DOCUMENTS', recursive: true});
        toast('Gardé dans Fichiers › Jarvis › Reçus ✓');
      } else {
        const res = await Filesystem.writeFile({path: 'partage/' + e.nom, data, directory: 'CACHE', recursive: true});
        await Share.share({url: res.uri, title: e.nom});
      }
    }
  } catch (err) { if (!/cancel/i.test(err.message || '')) toast(err.message || 'Erreur', true); }
  finally { if (bouton && (a === 'partager' || a === 'garder')) { bouton.disabled = false; bouton.textContent = a === 'garder' ? 'Garder dans Fichiers' : 'Ouvrir / Partager'; } }
}

// ------------------------------------------------------------------ CINÉMA (données TMDB)
const IMG = 'https://image.tmdb.org/t/p/';
let ONGLET_CINE = 'affiche';
async function tmdb(chemin, params = {}) {
  const r = await reglages();
  if (!r.tmdb) throw new Error('Ajoute ton jeton TMDB dans les Réglages');
  const u = new URL('https://api.themoviedb.org/3' + chemin);
  Object.entries(Object.assign({language: 'fr-FR'}, params)).forEach(([k, v]) => u.searchParams.set(k, v));
  const rep = await fetch(u, {headers: {Authorization: 'Bearer ' + r.tmdb.trim(), accept: 'application/json'}});
  if (rep.status === 401) throw new Error('Jeton TMDB refusé (Réglages)');
  if (!rep.ok) throw new Error('TMDB : erreur ' + rep.status);
  return rep.json();
}
function carteFilm(f, extra = '') {
  const date = f.release_date || f.date;
  const titre = f.title || f.titre; const aff = f.poster_path || f.affiche;
  return `<div class="film" data-id="${f.id}"><div class="aff">${aff ? `<img src="${IMG}w342${aff}" loading="lazy" alt="">` : '<div class="sans">🎬</div>'}${extra}</div>
    <b>${esc(titre)}</b><small>${date ? new Date(date + 'T12:00').toLocaleDateString('fr-FR', {day: 'numeric', month: 'short', year: 'numeric'}) : ''}</small></div>`;
}
async function vueCinema() {
  const onglets = [['affiche', 'À l\'affiche'], ['bientot', 'Bientôt'], ['liste', 'Ma liste'], ['vus', 'Vus'], ['cherche', '🔍']];
  $('#vue').innerHTML = `<div class="onglets">${onglets.map(([k, n]) => `<button class="onglet${k === ONGLET_CINE ? ' actif' : ''}" data-o="${k}">${n}</button>`).join('')}</div>
    <div id="cine"></div><p class="source">Données films : TMDB. Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB.</p>`;
  document.querySelectorAll('.onglet').forEach(b => b.onclick = () => { ONGLET_CINE = b.dataset.o; vueCinema(); });
  const zone = $('#cine');
  const brancher = () => zone.querySelectorAll('.film').forEach(f => f.onclick = () => aller('#film/' + f.dataset.id));
  if (ONGLET_CINE === 'liste' || ONGLET_CINE === 'vus') {
    const cle = ONGLET_CINE === 'liste' ? 'cine_liste' : 'cine_vus';
    let films = await Stock.lire(cle, []);
    if (ONGLET_CINE === 'liste') films = films.slice().sort((a, b) => (a.date || '9') < (b.date || '9') ? -1 : 1);
    if (!films.length) { zone.innerHTML = `<div class="carte vide">${ONGLET_CINE === 'liste' ? 'Ta liste est vide.<br>Ajoute des films depuis « À l\'affiche » ou « Bientôt ».' : 'Aucun film vu pour l\'instant.'}</div>`; return; }
    const auj = aujourdhui();
    zone.innerHTML = `<div class="affiches">${films.map(f => carteFilm(f, ONGLET_CINE === 'vus'
      ? (f.note ? `<span class="pastille">${'★'.repeat(f.note)}</span>` : '')
      : (f.date && f.date > auj ? `<span class="pastille">Sortie</span>` : `<span class="pastille" style="color:var(--ok)">Dispo</span>`))).join('')}</div>`;
    return brancher();
  }
  if (ONGLET_CINE === 'cherche') {
    zone.innerHTML = `<input type="search" id="q" placeholder="Titre d'un film…" autocomplete="off"><div id="res" style="margin-top:12px"></div>`;
    let t; $('#q').oninput = () => { clearTimeout(t); t = setTimeout(async () => {
      const q = $('#q').value.trim(); if (q.length < 2) return $('#res').innerHTML = '';
      try { const d = await tmdb('/search/movie', {query: q, include_adult: 'false'});
        $('#res').innerHTML = d.results.length ? `<div class="affiches">${d.results.slice(0, 18).map(f => carteFilm(f)).join('')}</div>` : '<div class="vide">Aucun résultat</div>';
        $('#res').querySelectorAll('.film').forEach(f => f.onclick = () => aller('#film/' + f.dataset.id));
      } catch (e) { $('#res').innerHTML = `<div class="carte vide">${esc(e.message)}</div>`; }
    }, 350); };
    $('#q').focus(); return;
  }
  zone.innerHTML = '<div class="vide">Chargement…</div>';
  const cleCache = 'cine_cache_' + ONGLET_CINE;
  try {
    let d;
    if (ONGLET_CINE === 'affiche') d = await tmdb('/movie/now_playing', {region: 'FR'});
    else d = await tmdb('/discover/movie', {region: 'FR', 'release_date.gte': aujourdhui(), with_release_type: '3|2',
      sort_by: 'popularity.desc', 'vote_count.gte': '0'});
    const films = d.results.filter(f => f.poster_path);
    await Stock.ecrire(cleCache, films);
    zone.innerHTML = `<div class="affiches">${films.map(f => carteFilm(f)).join('')}</div>`;
  } catch (e) {
    const cache = await Stock.lire(cleCache, []);
    zone.innerHTML = `<div class="carte vide">${esc(e.message)}${e.message.includes('Réglages') ? '<br><br><button class="btn sec petit" onclick="aller(\'#reglages\')">Ouvrir les Réglages</button>' : ''}</div>`
      + (cache.length ? `<h2>Dernière version enregistrée</h2><div class="affiches">${cache.map(f => carteFilm(f)).join('')}</div>` : '');
  }
  brancher();
}

async function vueFilm(id) {
  $('#vue').innerHTML = '<div class="vide">Chargement…</div>';
  const f = await tmdb('/movie/' + id, {append_to_response: 'release_dates,credits,videos,watch/providers'});
  const frs = (f.release_dates?.results || []).find(r => r.iso_3166_1 === 'FR');
  const sortieCine = frs?.release_dates?.find(d => d.type === 3) || frs?.release_dates?.[0];
  const dateSortie = sortieCine ? sortieCine.release_date.slice(0, 10) : f.release_date;
  const real = (f.credits?.crew || []).filter(p => p.job === 'Director').map(p => p.name).join(', ');
  const acteurs = (f.credits?.cast || []).slice(0, 6).map(p => p.name).join(', ');
  const ba = (f.videos?.results || []).find(v => v.site === 'YouTube' && v.type === 'Trailer');
  const prov = f['watch/providers']?.results?.FR;
  const plateformes = [...(prov?.flatrate || []), ...(prov?.free || [])].map(p => p.provider_name);
  const liste = await Stock.lire('cine_liste', []), vus = await Stock.lire('cine_vus', []);
  const dansListe = liste.some(x => x.id === f.id), vu = vus.find(x => x.id === f.id);
  const fiche = {id: f.id, titre: f.title, affiche: f.poster_path, date: dateSortie};
  const duree = f.runtime ? `${Math.floor(f.runtime / 60)} h ${String(f.runtime % 60).padStart(2, '0')}` : '';
  $('#vue').innerHTML = `
    <div class="fond-film" style="background-image:url('${f.backdrop_path ? IMG + 'w780' + f.backdrop_path : ''}')"></div>
    <div class="tete-film">${f.poster_path ? `<img src="${IMG}w342${f.poster_path}" alt="">` : ''}
      <div><h3>${esc(f.title)}</h3><div class="meta">${dateFr(dateSortie)}${duree ? ' · ' + duree : ''}<br>
      ${f.vote_count ? '★ ' + f.vote_average.toFixed(1) + '/10 (' + f.vote_count + ' votes)' : 'Pas encore noté'}</div></div></div>
    <div class="chips">${(f.genres || []).map(g => `<span class="chip">${esc(g.name)}</span>`).join('')}</div>
    <div class="ligne" style="margin:16px 0">
      <button class="btn${dansListe ? ' sec' : ''}" id="b-liste" style="flex:1">${dansListe ? '✓ Dans ma liste' : '+ À voir'}</button>
      <button class="btn sec" id="b-vu" style="flex:1">${vu ? '✓ Vu' : '👁 Marquer vu'}</button>
    </div>
    <div class="carte" id="notation" ${vu ? '' : 'hidden'}><div class="note">Ma note</div>
      <div class="etoiles">${[1, 2, 3, 4, 5].map(n => `<button data-n="${n}" class="${vu && vu.note >= n ? 'on' : ''}">★</button>`).join('')}</div></div>
    <div class="carte"><p style="margin:0;line-height:1.5">${esc(f.overview || 'Pas de résumé en français.')}</p>
      ${real ? `<p class="meta" style="margin:12px 0 0">Réalisation : ${esc(real)}</p>` : ''}
      ${acteurs ? `<p class="meta" style="margin:4px 0 0">Avec : ${esc(acteurs)}</p>` : ''}</div>
    ${plateformes.length ? `<div class="carte"><b>Disponible sur</b><div class="chips">${plateformes.map(p => `<span class="chip">${esc(p)}</span>`).join('')}</div><p class="note" style="margin:8px 0 0">Source : JustWatch</p></div>` : ''}
    <div class="ligne">
      ${ba ? `<button class="btn sec" style="flex:1" id="b-ba">▶ Bande-annonce</button>` : ''}
      <button class="btn sec" style="flex:1" id="b-seances">🎟 Séances</button>
    </div>
    <p class="source">Données : TMDB</p>`;
  $('#b-liste').onclick = async () => {
    let l = await Stock.lire('cine_liste', []);
    l = dansListe ? l.filter(x => x.id !== f.id) : [fiche, ...l];
    await Stock.ecrire('cine_liste', l); toast(dansListe ? 'Retiré de ta liste' : 'Ajouté à ta liste ✓'); vueFilm(id);
  };
  $('#b-vu').onclick = async () => {
    let v = await Stock.lire('cine_vus', []);
    if (vu) v = v.filter(x => x.id !== f.id);
    else { v = [Object.assign({}, fiche, {vu_le: aujourdhui(), note: 0}), ...v];
      await Stock.ecrire('cine_liste', (await Stock.lire('cine_liste', [])).filter(x => x.id !== f.id)); }
    await Stock.ecrire('cine_vus', v); toast(vu ? 'Retiré des films vus' : 'Marqué comme vu ✓ Donne une note !'); vueFilm(id);
  };
  document.querySelectorAll('.etoiles button').forEach(b => b.onclick = async () => {
    const v = await Stock.lire('cine_vus', []); const x = v.find(y => y.id === f.id); if (!x) return;
    x.note = +b.dataset.n; await Stock.ecrire('cine_vus', v);
    document.querySelectorAll('.etoiles button').forEach(e => e.className = +e.dataset.n <= x.note ? 'on' : '');
  });
  if (ba) $('#b-ba').onclick = () => ouvrirLien('https://www.youtube.com/watch?v=' + ba.key);
  $('#b-seances').onclick = () => ouvrirLien('https://www.allocine.fr/rechercher/?q=' + encodeURIComponent(f.title));
}

// ------------------------------------------------------------------ FICHIERS (mini cloud sur l'iPhone)
async function vueFichiers(sous) {
  const dossier = sous ? decodeURIComponent(sous) : '';
  if (!Filesystem) { $('#vue').innerHTML = '<div class="carte vide">Disponible dans l\'app sur l\'iPhone.</div>'; return; }
  let entrees = [];
  try { entrees = (await Filesystem.readdir({path: dossier || '', directory: 'DOCUMENTS'})).files; } catch (e) {}
  entrees = entrees.filter(e => !e.name.startsWith('.')).sort((a, b) => (a.type === 'directory' ? 0 : 1) - (b.type === 'directory' ? 0 : 1) || a.name.localeCompare(b.name));
  $('#vue').innerHTML = `
    <div class="note" style="margin:0 4px 12px">Ces fichiers sont aussi dans l'app <b>Fichiers</b> › Sur mon iPhone › Jarvis.${dossier ? '<br>Dossier : ' + esc(dossier) : ''}</div>
    <label class="btn plein" style="display:block;text-align:center;margin-bottom:12px">＋ Ajouter des fichiers<input id="aj" type="file" multiple hidden></label>
    <div class="carte" id="lf">${entrees.length ? entrees.map((e, i) => `
      <div class="el"><div class="vign">${e.type === 'directory' ? '📁' : /\.(jpe?g|png|heic|gif|webp)$/i.test(e.name) ? '🖼' : /\.pdf$/i.test(e.name) ? '📕' : '📄'}</div>
      <div class="info"><b>${esc(e.name)}</b><small>${e.type === 'directory' ? 'Dossier' : taille(e.size || 0) + (e.mtime ? ' · ' + quand(e.mtime) : '')}</small>
      <div class="act">${e.type === 'directory' ? `<button class="btn petit" data-i="${i}" data-a="ouvrir">Ouvrir</button>`
        : `<button class="btn petit" data-i="${i}" data-a="partager">Ouvrir / Partager</button><button class="btn sec petit" data-i="${i}" data-a="pc">Envoyer au PC</button>`}
        <button class="btn sec petit" data-i="${i}" data-a="suppr">✕</button></div></div></div>`).join('')
      : '<div class="vide">Aucun fichier.<br>Garde un fichier reçu dans Transfert, ou ajoute-en ici.</div>'}</div>`;
  const chemin = n => (dossier ? dossier + '/' : '') + n;
  $('#aj').onchange = async ev => {
    for (const f of ev.target.files) await Filesystem.writeFile({path: chemin(f.name), data: await blobVersBase64(f), directory: 'DOCUMENTS', recursive: true});
    toast('Ajouté ✓'); vueFichiers(sous);
  };
  $('#lf').querySelectorAll('[data-a]').forEach(b => b.onclick = async () => {
    const e = entrees[+b.dataset.i];
    try {
      if (b.dataset.a === 'ouvrir') aller('#fichiers/' + encodeURIComponent(chemin(e.name)));
      else if (b.dataset.a === 'partager') { const u = await Filesystem.getUri({path: chemin(e.name), directory: 'DOCUMENTS'}); await Share.share({url: u.uri}); }
      else if (b.dataset.a === 'suppr') {
        if (!confirm('Supprimer « ' + e.name + ' » ?')) return;
        e.type === 'directory' ? await Filesystem.rmdir({path: chemin(e.name), directory: 'DOCUMENTS', recursive: true})
          : await Filesystem.deleteFile({path: chemin(e.name), directory: 'DOCUMENTS'});
        vueFichiers(sous);
      } else if (b.dataset.a === 'pc') {
        b.disabled = true; b.textContent = 'Envoi…';
        const r = await Filesystem.readFile({path: chemin(e.name), directory: 'DOCUMENTS'});
        const bin = Uint8Array.from(atob(r.data), c => c.charCodeAt(0));
        await envoyerBrut(new Blob([bin]), 'application/octet-stream', e.name);
        toast('Envoyé au PC ✓'); b.disabled = false; b.textContent = 'Envoyer au PC';
      }
    } catch (err) { if (!/cancel/i.test(err.message || '')) toast(err.message || 'Erreur', true); }
  });
}

// ------------------------------------------------------------------ ECAM
async function ouvrirLien(url) {
  try { if (AppLauncher) { await AppLauncher.openUrl({url}); return; } } catch (e) {}
  window.open(url, '_blank');
}
async function ouvrirEcam() {
  const r = await reglages();
  if (r.ecam_app && AppLauncher) {
    try { const ok = await AppLauncher.openUrl({url: r.ecam_app}); if (ok && ok.completed !== false) return; } catch (e) {}
  }
  if (r.ecam_web) return ouvrirLien(r.ecam_web);
  aller('#ecam');
}
async function vueEcam() {
  $('#vue').innerHTML = `<div class="carte"><p style="margin-top:0">Le bouton ECAM de l'accueil ouvre <b>Mon ECAM</b>.</p>
    <p class="note">Mon ECAM reste une app à part. Pour qu'il ouvre l'app (et pas le site), indique son lien d'ouverture dans les Réglages.</p>
    <button class="btn plein" onclick="ouvrirEcam()">🎓 Ouvrir Mon ECAM</button></div>`;
}

// ------------------------------------------------------------------ RÉGLAGES
async function vueReglages() {
  const r = await reglages();
  const champ = (id, lib, val, type = 'text', ph = '') => `<label class="champ" for="${id}">${lib}</label>
    <input type="${type}" id="${id}" value="${esc(val)}" placeholder="${esc(ph)}" autocapitalize="off" autocomplete="off" spellcheck="false">`;
  $('#vue').innerHTML = `
    <h2>⚡ Transfert</h2><div class="carte">
      ${champ('te_adresse', 'Adresse du PC', r.te_adresse, 'url')}
      ${champ('te_cle', 'Clé secrète (affichée au lancement du serveur)', r.te_cle, 'password')}
      ${champ('te_appareil', 'Nom de cet appareil', r.te_appareil, 'text', 'iPhone Tom')}
      <button class="btn sec plein" id="t-te" style="margin-top:12px">Tester la connexion</button></div>
    <h2>🎬 Cinéma</h2><div class="carte">
      ${champ('tmdb', 'Jeton d\'accès en lecture TMDB (le long)', r.tmdb, 'password')}
      <button class="btn sec plein" id="t-tmdb" style="margin-top:12px">Tester TMDB</button></div>
    <h2>🎓 ECAM</h2><div class="carte">
      ${champ('ecam_app', 'Lien d\'ouverture de l\'app Mon ECAM (si elle en a un)', r.ecam_app, 'text', 'ex. monecam://')}
      ${champ('ecam_web', 'Sinon, adresse web', r.ecam_web, 'url')}</div>
    <button class="btn plein" id="sauver">Enregistrer</button>
    <p class="source">Jarvis ${VERSION} · fait pour Tom<br>Données films : TMDB · disponibilités : JustWatch</p>`;
  const lire = () => { const o = {}; Object.keys(REGLAGES_DEFAUT).forEach(k => o[k] = $('#' + k).value.trim()); return o; };
  $('#sauver').onclick = async () => { await Stock.ecrire('reglages', lire()); toast('Enregistré ✓'); };
  $('#t-te').onclick = async () => {
    await Stock.ecrire('reglages', lire());
    try { const d = await (await teFetch('/api/list?pour=x', {timeout: 8000})).json(); toast('Connecté ✓ (' + d.appareils.length + ' appareil(s) connu(s))'); }
    catch (e) { toast(e.message, true); }
  };
  $('#t-tmdb').onclick = async () => {
    await Stock.ecrire('reglages', lire());
    try { await tmdb('/configuration'); toast('TMDB fonctionne ✓'); } catch (e) { toast(e.message, true); }
  };
}

// ------------------------------------------------------------------ démarrage
document.addEventListener('visibilitychange', () => { if (!document.hidden && !location.hash) afficher(); });
afficher();
