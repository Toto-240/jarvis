/* Jarvis — le hub de Tom. Mini-apps : Transfert, Mon cinéma, Fichiers, ECAM.
   Pour ajouter une mini-app : une entrée dans MINI_APPS + une fonction vue. */
'use strict';
let VERSION = '1.1';

// ------------------------------------------------------------------ outils
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const natif = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
// d'abord le module tel que l'appli l'annonce (Capacitor.Plugins), comme Mon ECAM : registerPlugin peut échouer
const plugin = nom => {
  if (!natif) return null;
  try { const p = window.Capacitor.Plugins && window.Capacitor.Plugins[nom]; if (p) return p; } catch (e) {}
  try { return window.Capacitor.registerPlugin ? window.Capacitor.registerPlugin(nom) : null; } catch (e) { return null; }
};
const Preferences = plugin('Preferences');
const Filesystem = plugin('Filesystem');
const Share = plugin('Share');
const AppLauncher = plugin('AppLauncher');
const LocalNotifications = plugin('LocalNotifications');
const AppInfo = plugin('App');
const Browser = plugin('Browser');
const InAppBrowser = plugin('InAppBrowser');
const Securite = plugin('Securite');   // module natif de Jarvis : Face ID + trousseau iOS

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
    if (cle === 'reglages' && Securite && r && typeof r === 'object') r = await trousseauFusion(r);
    this.cache[cle] = r; return r;
  },
  async ecrire(cle, val) {
    this.cache[cle] = val;
    if (cle === 'reglages' && Securite && val && typeof val === 'object') val = await trousseauRanger(val);
    const v = JSON.stringify(val);
    try { Preferences ? await Preferences.set({key: cle, value: v}) : localStorage.setItem('jarvis_' + cle, v); } catch (e) {}
  }
};
// ------------------------------------------------------------------ trousseau iOS (clé Transfert, jetons TMDB et GitHub)
// Les secrets ne sont plus dans les réglages ordinaires : ils vont dans le trousseau, le coffre-fort chiffré de l'iPhone.
// Si le trousseau répond mal, on les laisse là où ils étaient (jamais de perte).
const SECRETS = ['te_cle', 'tmdb', 'gh_cine', 'gl_mdp'];
async function trousseauRanger(val) {
  const reste = Object.assign({}, val);
  for (const s of SECRETS) {
    if (!(s in reste)) continue;
    try {
      if (reste[s]) await Securite.ecrire({cle: s, valeur: String(reste[s])}); else await Securite.supprimer({cle: s});
      delete reste[s];
    } catch (e) { /* trousseau indisponible : on garde la valeur dans les réglages */ }
  }
  return reste;
}
async function trousseauFusion(r) {
  const out = Object.assign({}, r);
  let migre = false;
  for (const s of SECRETS) {
    try {
      if (out[s]) {   // ancienne version : le secret est encore dans les réglages → on le range
        await Securite.ecrire({cle: s, valeur: String(out[s])});
        if ((await Securite.lire({cle: s})).valeur === String(out[s])) migre = true;
      }
      const v = (await Securite.lire({cle: s})).valeur;
      if (v != null) out[s] = v;
    } catch (e) {}
  }
  if (migre) {   // réglages ordinaires réécrits sans les secrets déjà rangés
    const sans = Object.assign({}, out);
    for (const s of SECRETS) { try { if ((await Securite.lire({cle: s})).valeur === String(sans[s])) delete sans[s]; } catch (e) {} }
    try { await Preferences.set({key: 'reglages', value: JSON.stringify(sans)}); } catch (e) {}
  }
  return out;
}

// ------------------------------------------------------------------ verrou Face ID (toute l'appli, redemandé à chaque retour)
const Verrou = {
  on: false, occupe: false,
  montrer() { const v = $('#verrou'); if (v) { v.hidden = false; $('#verrou-msg').textContent = ''; } },
  cacher() { const v = $('#verrou'); if (v) v.hidden = true; },
  async ouvrir() {
    if (!Securite) return this.cacher();
    if (this.occupe) return;
    this.occupe = true;
    try { await Securite.authentifier({raison: 'Déverrouiller Jarvis'}); this.cacher(); }
    catch (e) {
      $('#verrou-msg').textContent = 'Jarvis est toujours verrouillé. Touche le bouton pour réessayer.';
      // Face ID non reconnu ou code annulé : on ferme Jarvis (retour à l'écran d'accueil). Pas si l'iPhone n'a ni Face ID ni code.
      if (e && e.code === 'REFUSE' && Securite.quitter) { this.occupe = false; try { await Securite.quitter(); } catch (_) {} return; }
    }
    this.occupe = false;
  },
};

const REGLAGES_DEFAUT = {
  te_adresse: 'https://transfert.tom-paret.com', te_cle: '', te_appareil: 'iPhone Tom',
  tmdb: '', gh_cine: '', ecam_app: 'monecam://', ecam_web: 'https://toto-240.github.io/mon-ecam/',
  gl_login: '', gl_mdp: '', code_tunnel: '', depots: 'Toto-240/jarvis, Toto-240/mon-ecam', notifs_cine: true
};
async function reglages() { return Object.assign({}, REGLAGES_DEFAUT, await Stock.lire('reglages', {})); }

// ------------------------------------------------------------------ navigation
const SVG = d => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const MINI_APPS = [
  {id: 'transfert', nom: 'Transfert', desc: "Entre l'iPhone et le PC", coul: '#007aff',
   ico: SVG('<path d="M7 4v14M3 14l4 4 4-4M17 20V6M13 10l4-4 4 4"/>')},
  {id: 'meteo', nom: 'Météo', desc: 'Charly, Tassin, Lyon… et notification du matin', coul: '#32ade6',
   ico: SVG('<circle cx="9" cy="9" r="3.2"/><path d="M9 2.5v1.3M3.2 9H2M4.5 4.5l.9.9M13.5 4.5l-.9.9"/><path d="M8 19h9a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.6 1.3A2.9 2.9 0 0 0 8 19z"/>')},
  {id: 'repas', nom: 'Repas', desc: 'Planning, recettes, stock et courses', coul: '#ff9f0a',
   ico: SVG('<path d="M4 12h16a8 8 0 0 1-16 0z"/><path d="M9 4c-1 1.5 1 2.5 0 4M13 4c-1 1.5 1 2.5 0 4"/>')},
  {id: 'cinema', nom: 'Mon cinéma', desc: 'Séances Pathé Lyon et CGR Brignais', coul: '#ff2d55',
   ico: SVG('<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M10 9.5v5l4.5-2.5z" fill="#fff"/>')},
  {id: 'monpc', nom: 'Mon PC', desc: 'Processeur, mémoire, batterie… et actions à distance', coul: '#30d158',
   ico: SVG('<rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20M7 11h2.5l1.5-3 2 5 1.5-2H17"/>')},
  {id: 'trajets', nom: 'Trajets', desc: "Maison ↔ ECAM en TCL et TER, en direct", coul: '#e2001a',
   ico: SVG('<rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M8 20l1.5-3M16 20l-1.5-3"/><circle cx="8.5" cy="14" r=".8"/><circle cx="15.5" cy="14" r=".8"/>')},
  {id: 'docs', nom: 'Documents', desc: 'Scanner, PDF, Word, compresser, lire et signer', coul: '#a3e635',
   ico: SVG('<path d="M6.5 3h7.5l4.5 4.5V19a2 2 0 0 1-2 2H6.5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M14 3v4.5h4.5M8 12h8M8 15.5h5.5"/>')},
  {id: 'revisions', nom: 'Révisions', desc: 'Réviser tes DS : cours, cartes, quiz', coul: '#22c55e',
   ico: SVG('<path d="M4 4.5A1.5 1.5 0 0 1 5.5 3H19v15H5.5A1.5 1.5 0 0 0 4 19.5z"/><path d="M4 19.5A1.5 1.5 0 0 0 5.5 21H19v-3M9 8l2 2 4-4"/>')},
  {id: 'reseau', nom: 'Réseau', desc: 'Les appareils de ton Wi-Fi', coul: '#2dd4bf',
   ico: SVG('<path d="M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1"/>')},
  {id: 'journal', nom: 'Ma journée', desc: 'Ce que tu as fait chaque jour, chaque mois', coul: '#a78bfa',
   ico: SVG('<path d="M5 3.5h12a2 2 0 0 1 2 2v15H7a2 2 0 0 1-2-2z"/><path d="M5 18.5a2 2 0 0 1 2-2h12M9 8h6M9 11.5h4"/>')},
  {id: 'cartes', nom: 'Carte', desc: 'Les scores de vos parties de cartes', coul: '#ef4444',
   ico: SVG('<rect x="3" y="5" width="11" height="15" rx="2"/><path d="M10 5.5 17.6 3.6a2 2 0 0 1 2.4 1.5l2.8 11.3a2 2 0 0 1-1.5 2.4L14 20.6"/>')},
  {id: 'cultes', nom: 'Films cultes', desc: 'Les films les mieux notés à cocher', coul: '#f43f5e',
   ico: SVG('<path d="M12 3l2.7 5.5 6 .9-4.35 4.25 1 6L12 16.8 6.65 19.65l1-6L3.3 9.4l6-.9z"/>')},
  {id: 'culture', nom: 'Culture G', desc: 'Un fait par jour et un petit quiz', coul: '#facc15',
   ico: SVG('<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>')},
  {id: 'focus', nom: 'Focus', desc: 'Minuteur de révision et temps révisé', coul: '#ff9500',
   ico: SVG('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9.5 2.5h5"/>')},
  {id: 'fichiers', nom: 'Fichiers', desc: 'iPhone et PC', coul: '#32ade6',
   ico: SVG('<path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2h8.5A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/>')},
  {id: 'actu', nom: 'Actu cyber', desc: 'Le journal de la cybersécurité, vérifié', coul: '#0a84ff',
   ico: SVG('<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>')},
  {id: 'multilive', nom: 'MultiLive', desc: 'Plusieurs streams Twitch, YouTube ou Kick en même temps', coul: '#9146ff',
   ico: SVG('<rect x="2.5" y="4" width="8.5" height="7" rx="1.5"/><rect x="13" y="4" width="8.5" height="7" rx="1.5"/><rect x="2.5" y="13" width="8.5" height="7" rx="1.5"/><rect x="13" y="13" width="8.5" height="7" rx="1.5"/>')},
  {id: 'anniv', nom: 'Anniversaires', desc: 'Les dates de naissance, rappelées en grand le jour J', coul: '#ec4899',
   ico: SVG('<path d="M4 21h16v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2zM4 16c2 1.2 4 1.2 6 0s4-1.2 6 0 3 .8 4 0M12 11V7M12 3.5c.9 1 .9 2 0 3-.9-1-.9-2 0-3z"/>')},
  {id: 'emissions', nom: 'Émissions', desc: 'Podcasts, émissions et cartes en direct : tech et cyber', coul: '#14b8a6',
   ico: SVG('<rect x="3" y="7" width="18" height="12" rx="2"/><path d="M8 3l4 4 4-4M10 11v5l4-2.5z"/>')},
  {id: 'alternance', nom: 'Alternance', desc: 'Offres iziA faites pour toi', coul: '#30b0c7',
   ico: SVG('<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3 13h18"/>')},
  {id: 'ecam', nom: 'Mon ECAM', desc: "Ouvrir l'appli", coul: '#ff9500',
   ico: SVG('<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c0 1.5 3 3 6 3s6-1.5 6-3v-5"/>')},
  {id: 'site', nom: 'Mon site', desc: 'tom-paret.com', coul: '#34c759',
   ico: SVG('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/>')},
  {id: 'code', nom: 'Code', desc: "VS Code sur l'iPhone", coul: '#5856d6',
   ico: SVG('<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/>')},
  {id: 'apps', nom: 'Mes apps', desc: 'IPA et mises à jour', coul: '#af52de',
   ico: SVG('<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>')},
];
let minuteur = null;
function aller(h) { location.hash = h; }
window.addEventListener('hashchange', afficher);
$('#retour').onclick = () => history.length > 1 ? history.back() : aller('');
$('#btn-reglages').onclick = () => aller('#reglages');
$('#btn-apps').onclick = () => aller('#apps');
$('#btn-focus').onclick = () => aller('#focus');

async function afficher() {
  clearInterval(minuteur); minuteur = null;
  const [route, arg] = location.hash.replace('#', '').split('/');
  const vues = {'': vueAccueil, transfert: vueTransfert, cinema: vueCinema, film: vueFilm, seance: vueSeance, meteo: vueMeteo, 'meteo-notif': vueMeteoNotif, repas: vueRepas, monpc: vueMonPC, notes: vueNotes,
                fichiers: vueFichiers, pc: vuePC, ecam: vueEcam, reglages: vueReglages,
                code: vueCode, apps: vueApps, site: vueSite, alternance: vueAlternance, actu: vueActu, trajets: vueTrajets, focus: vueFocus, docs: vueDocs, culture: vueCulture, cultes: vueCultes, cartes: vueCartes, journal: vueJournal, emissions: vueEmissions, anniv: vueAnniv, multilive: vueMultilive, reseau: vueReseau, revisions: vueRevisions};
  const accueil = !route;
  $('#retour').hidden = accueil;
  $('#barre').className = accueil ? 'accueil' : '';
  document.body.classList.toggle('accueil', accueil);
  if (!accueil) document.body.classList.remove('mode-perso');
  if (!accueil) document.body.classList.remove('rangement');
  $('#titre').textContent = accueil ? 'Jarvis' : ({transfert: 'Transfert', cinema: 'Mon cinéma', film: 'Film', seance: 'Film', meteo: 'Météo', 'meteo-notif': 'Notification météo', repas: 'Repas', monpc: 'Mon PC', notes: 'Notes',
    fichiers: 'Fichiers', pc: 'Fichiers', ecam: 'Mon ECAM', reglages: 'Réglages', code: 'Code',
    apps: 'Mes apps', site: 'Mon site', alternance: 'Alternance', actu: 'Actu cyber', trajets: 'Trajets', focus: 'Focus', docs: 'Documents', culture: 'Culture G', cultes: 'Films cultes', cartes: 'Carte', journal: 'Ma journée', emissions: 'Émissions', anniv: 'Anniversaires', multilive: 'MultiLive', reseau: 'Réseau', revisions: 'Révisions'}[route] || 'Jarvis');
  $('#btn-reglages').style.visibility = route === 'reglages' ? 'hidden' : 'visible';
  $('#btn-apps').style.visibility = route === 'apps' ? 'hidden' : 'visible';
  $('#btn-focus').style.visibility = route === 'focus' ? 'hidden' : 'visible';
  pastilleFocus();
  window.scrollTo(0, 0);
  try { await (vues[route] || vueAccueil)(arg); }
  catch (e) { $('#vue').innerHTML = `<div class="carte vide">Oups : ${esc(e.message)}</div>`; }
}

// ------------------------------------------------------------------ ACCUEIL
// icônes de l'accueil, dessinées pour Jarvis (fond dégradé + pictogramme blanc)
// icônes « Néon » : [couleur, picto]. Classes : p = forme principale, s = forme secondaire, st = trait ; var(--k) = découpe
const ICONES = {
  transfert: ['#00c6ff', '<rect class="s" x="3" y="2.5" width="10.5" height="18" rx="2.6"/><circle class="p" cx="16" cy="15.2" r="6.2"/><path stroke="var(--k)" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none" d="M16 18.4v-6.2M13.4 14.7 16 12.1l2.6 2.6"/>'],
  meteo: ['#56ccf2', '<circle class="s" cx="9" cy="8.5" r="4.6"/><path class="p" d="M7.6 20.5h9.8a4 4 0 0 0 .5-8 5.4 5.4 0 0 0-10.3 1.7 3.2 3.2 0 0 0 0 6.3z"/>'],
  cinema: ['#ff5f6d', '<path class="s" d="M3.3 8.4 19.4 4.1a.9.9 0 0 1 1.1.6l.5 2a.9.9 0 0 1-.6 1.1L4.3 12.1z"/><rect class="p" x="3" y="10" width="18" height="11" rx="2.2"/><path fill="var(--k)" d="M10.3 12.9v5.4l4.5-2.7z"/>'],
  repas: ['#ffd26f', '<path class="p" d="M2.8 11h18.4a9.2 8.2 0 0 1-18.4 0z"/><rect class="s" x="7.5" y="19.2" width="9" height="2.3" rx="1.15"/><path class="st" d="M8.6 3.2c-1 1.3 1 2.3 0 3.9M12 2.6c-1 1.3 1 2.3 0 3.9M15.4 3.2c-1 1.3 1 2.3 0 3.9"/>'],
  monpc: ['#34d399', '<rect class="s" x="3.8" y="4" width="16.4" height="11.6" rx="2"/><path class="p" d="M1.8 17.4h20.4l-.9 2.4a1 1 0 0 1-.9.7H3.6a1 1 0 0 1-.9-.7z"/><path class="st2" d="M6.4 10.4h2.6l1.5-3 2.6 6 1.5-3h3"/>'],
  fichiers: ['#f7b733', '<rect class="s" x="2.8" y="3.6" width="18.4" height="5" rx="1.4"/><path class="p" d="M4.3 9.8h15.4v9.2a2.2 2.2 0 0 1-2.2 2.2H6.5A2.2 2.2 0 0 1 4.3 19z"/><rect fill="var(--k)" x="9.3" y="12.2" width="5.4" height="2.2" rx="1.1"/>'],
  alternance: ['#a18cd1', '<path class="st" d="M9 6.3V4.9A1.9 1.9 0 0 1 10.9 3h2.2A1.9 1.9 0 0 1 15 4.9v1.4"/><rect class="p" x="2.4" y="6.3" width="19.2" height="14.2" rx="2.8"/><path stroke="var(--k)" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none" d="M2.6 12.6h18.8"/><rect class="s2" x="10.2" y="10.9" width="3.6" height="3.4" rx=".9"/>'],
  docs: ['#a3e635', '<path class="p" d="M6.5 2.8h7.6l4.6 4.6v11.8a2 2 0 0 1-2 2H6.5a2 2 0 0 1-2-2V4.8a2 2 0 0 1 2-2z"/><path class="s" d="M14.1 2.8v4.6h4.6z"/><path class="st" d="M8 12.2h8M8 15.6h5.6"/>'],
  focus: ['#ffb340', '<rect class="s" x="9.4" y="1.4" width="5.2" height="2.4" rx="1.2"/><circle class="p" cx="12" cy="13.6" r="8.2"/><path stroke="var(--k)" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none" d="M12 9.4v4.4l3 2"/>'],
  revisions: ['#22c55e', '<path class="s" d="M4.2 4.6A1.8 1.8 0 0 1 6 2.8h13.2v15.6H6a1.8 1.8 0 0 0-1.8 1.8z"/><path class="p" d="M4.2 20.2A1.8 1.8 0 0 0 6 22h13.2v-3.6H6a1.8 1.8 0 0 0-1.8 1.8z"/><path fill="none" stroke="var(--k)" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" d="M8.6 9.6l2.2 2.2 4.4-4.6"/>'],
  reseau: ['#2dd4bf', '<path fill="none" stroke="var(--k)" stroke-width="2.1" stroke-linecap="round" d="M2.6 9.2a14 14 0 0 1 18.8 0M5.6 12.6a9.4 9.4 0 0 1 12.8 0M8.8 16a4.8 4.8 0 0 1 6.4 0"/><circle class="p" cx="12" cy="19.4" r="1.7"/>'],
  multilive: ['#9146ff', '<rect class="p" x="2.4" y="3.8" width="8.8" height="7.2" rx="1.8"/><rect class="s" x="12.8" y="3.8" width="8.8" height="7.2" rx="1.8"/><rect class="s" x="2.4" y="13" width="8.8" height="7.2" rx="1.8"/><rect class="p" x="12.8" y="13" width="8.8" height="7.2" rx="1.8"/><path fill="var(--k)" d="M5.8 5.6v3.6l3-1.8z"/>'],
  anniv: ['#ec4899', '<path class="p" d="M3.6 21.2h16.8v-7.6a2.2 2.2 0 0 0-2.2-2.2H5.8a2.2 2.2 0 0 0-2.2 2.2z"/><path stroke="var(--k)" stroke-width="1.6" fill="none" stroke-linecap="round" d="M3.8 16.2c2.2 1.3 4.2 1.3 6.2 0s4-1.3 6 0 3.2.9 4.2 0"/><path class="s" d="M11 11.4V7.6h2v3.8z"/><path class="p" d="M12 2.6c1.2 1.3 1.2 2.6 0 3.9-1.2-1.3-1.2-2.6 0-3.9z"/>'],
  emissions: ['#14b8a6', '<rect class="s" x="2.6" y="6.2" width="18.8" height="13.4" rx="2.6"/><path class="p" d="M7.6 2.6l4.4 3.6 4.4-3.6"/><path fill="var(--k)" d="M10 10v6.2l5.2-3.1z"/><circle class="p" cx="19.4" cy="4.6" r="2.2"/>'],
  journal: ['#a78bfa', '<path class="s" d="M6.6 2.6h11.2a2 2 0 0 1 2 2v13.6H6.6z"/><path class="p" d="M4.2 4.8a2.2 2.2 0 0 1 2.2-2.2h1.4v16.6H6.4a2.2 2.2 0 0 0-2.2 2.2z"/><path class="p" d="M4.2 21.4a2.2 2.2 0 0 1 2.2-2.2h13.4v2.4H6.4z"/><path stroke="var(--k)" stroke-width="1.8" stroke-linecap="round" fill="none" d="M10.6 7.6h6M10.6 11h4.2"/>'],
  cartes: ['#ef4444', '<rect class="s" x="9.2" y="2.6" width="11.4" height="15.4" rx="2.2" transform="rotate(12 14.9 10.3)"/><rect class="p" x="3.4" y="5.6" width="11.4" height="15.8" rx="2.2"/><path fill="var(--k)" d="M9.1 10.2c-1.3-1.5-3.4-.4-2.9 1.3.4 1.4 2.9 3.1 2.9 3.1s2.5-1.7 2.9-3.1c.5-1.7-1.6-2.8-2.9-1.3z"/>'],
  cultes: ['#f43f5e', '<rect class="s" x="2.6" y="4" width="18.8" height="16" rx="3.2"/><path class="p" d="M12 7.4l1.5 3.05 3.35.5-2.42 2.36.57 3.33L12 15.07l-3 1.57.57-3.33-2.42-2.36 3.35-.5z"/>'],
  culture: ['#facc15', '<path class="p" d="M12 2.4a7 7 0 0 0-4.2 12.6c.7.5 1.1 1.3 1.1 2.1v.4h6.2v-.4c0-.8.4-1.6 1.1-2.1A7 7 0 0 0 12 2.4z"/><rect class="s" x="8.9" y="18.6" width="6.2" height="1.8" rx=".9"/><rect class="s" x="9.9" y="21" width="4.2" height="1.6" rx=".8"/><path stroke="var(--k)" stroke-width="1.7" stroke-linecap="round" fill="none" d="M9.3 9.6a2.9 2.9 0 0 1 2.7-2.5"/>'],
  trajets: ['#ff4b5c', '<rect class="p" x="4.8" y="2.3" width="14.4" height="15.4" rx="3.6"/><rect fill="var(--k)" x="7.3" y="4.9" width="9.4" height="5.3" rx="1.3"/><circle fill="var(--k)" cx="8.9" cy="14" r="1.2"/><circle fill="var(--k)" cx="15.1" cy="14" r="1.2"/><path class="st" d="M8.6 21.5l1.6-3.3M15.4 21.5l-1.6-3.3"/>'],
  actu: ['#38bdf8', '<path class="s" d="M16.6 8h3.4a1.1 1.1 0 0 1 1.1 1.1v9.9a2.2 2.2 0 0 1-4.5 0z"/><path class="p" d="M2.9 5A1.6 1.6 0 0 1 4.5 3.4h11A1.6 1.6 0 0 1 17.1 5v14.2a1.8 1.8 0 0 0 1.8 1.8H4.6a1.7 1.7 0 0 1-1.7-1.7z"/><rect fill="var(--k)" x="5.5" y="6.2" width="9" height="4.2" rx=".9"/><path stroke="var(--k)" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none" d="M5.9 13.8h8.2M5.9 17h5.6"/>'],
  ecam: ['#6a8dff', '<path class="s" d="M5.8 11.8v4.6c1.8 1.6 3.8 2.4 6.2 2.4s4.4-.8 6.2-2.4v-4.6L12 14.9z"/><path class="p" d="M1.4 9.4 12 4.3l10.6 5.1L12 14.5z"/><path class="st" d="M21.2 10v5.2"/>'],
  site: ['#43e97b', '<circle class="p" cx="12" cy="12" r="9.6"/><path stroke="var(--k)" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none" d="M2.6 12h18.8M12 2.4c2.7 2.7 4 6 4 9.6s-1.3 6.9-4 9.6M12 2.4C9.3 5.1 8 8.4 8 12s1.3 6.9 4 9.6"/>'],
  code: ['#22d3ee', '<rect class="p" x="2.4" y="4" width="19.2" height="16" rx="3"/><path stroke="var(--k)" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none" d="M6.8 9.6l3 2.5-3 2.5M12.4 15h4.8"/>'],
  apps: ['#f093fb', '<rect class="p" x="3.5" y="3.5" width="7.3" height="7.3" rx="2"/><rect class="p" x="13.2" y="3.5" width="7.3" height="7.3" rx="2"/><rect class="p" x="3.5" y="13.2" width="7.3" height="7.3" rx="2"/><path class="st" d="M16.85 13.4v6.8M14 17.6l2.85 2.85 2.85-2.85"/>'],
};
const NOMS_COURTS = {actu: 'Actu', monpc: 'Mon PC', cinema: 'Cinéma', ecam: 'Mon ECAM', site: 'Mon site', apps: 'Mes apps'};
function iconeApp(id) {
  const [c, dessin] = ICONES[id] || ['#8e8e93', '<circle class="p" cx="12" cy="12" r="6"/>'];
  return `<span class="app-ico neon" style="--c1:${c}"><svg viewBox="0 0 24 24" aria-hidden="true">${dessin}</svg></span>`;
}

// ---------- deux modes : École et Perso (chaque appli est dans l'un, l'autre ou les deux ; réglable)
const MODES_DEFAUT = {repas: 'perso', cinema: 'perso', cultes: 'perso', cartes: 'perso', journal: 'perso', anniv: 'perso', multilive: 'perso'};
const modeActuel = async () => (await Stock.lire('jarvis_mode', 'ecole')) === 'perso' ? 'perso' : 'ecole';
async function modesApps() { return Object.assign({}, MODES_DEFAUT, await Stock.lire('apps_modes', {})); }
const dansMode = (modes, id, mode) => { const m = modes[id] || 'ecole'; return m === 'deux' || m === mode; };
function feuilleModes(modes) {
  const apps = MINI_APPS.filter(a => a.id !== 'apps');
  const dessiner = () => {
    $('#fm-liste').innerHTML = apps.map(a => { const m = modes[a.id] || 'ecole';
      return `<div class="fm-l"><span class="fm-n">${esc(a.nom)}</span><span class="fm-seg">${[['ecole', '🎓'], ['deux', 'Les 2'], ['perso', '🏠']].map(([k, t]) =>
        `<button data-fm="${a.id}" data-m="${k}" class="${m === k ? 'on' : ''}" aria-label="${a.nom} : ${k === 'deux' ? 'les deux modes' : k === 'ecole' ? 'mode École' : 'mode Perso'}">${t}</button>`).join('')}</span></div>`; }).join('');
    document.querySelectorAll('[data-fm]').forEach(b => b.onclick = () => { modes[b.dataset.fm] = b.dataset.m; dessiner(); });
  };
  rFeuille(`<div class="r-ftete"><b>Applis de chaque mode</b><button class="btn sec petit" id="fm-x">Fermer</button></div>
    <p class="note" style="margin:0 0 8px">🎓 = mode École · 🏠 = mode Perso · « Les 2 » = dans les deux.</p>
    <div id="fm-liste"></div><button class="btn plein" id="fm-ok" style="margin-top:12px">Enregistrer</button>`);
  dessiner();
  $('#fm-x').onclick = rFermer;
  $('#fm-ok').onclick = async () => { await Stock.ecrire('apps_modes', modes); rFermer(); toast('Modes enregistrés ✓'); vueAccueil(); };
}

async function ordreApps() {
  const enr = await Stock.lire('accueil_ordre', []);
  const rang = id => { const k = enr.indexOf(id); return k < 0 ? 1000 + MINI_APPS.findIndex(a => a.id === id) : k; };
  // « Mes apps » n'est plus dans la grille : bouton en haut, à côté des Réglages
  return MINI_APPS.filter(a => a.id !== 'apps').sort((a, b) => rang(a.id) - rang(b.id));
}

// ranger les icônes : appui long (ou « Ranger les icônes »), puis glisser ; « Terminé » pour enregistrer
function brancherRangement() {
  const grille = $('#grille'), bouton = $('#ranger');
  if (!grille) return;
  const entrer = () => {
    document.body.classList.add('rangement'); bouton.textContent = 'Terminé';
    try { navigator.vibrate?.(15); } catch (e) {}
  };
  const sortir = async () => {
    document.body.classList.remove('rangement'); bouton.textContent = 'Ranger les icônes';
    const vus = [...grille.querySelectorAll('.app')].map(a => a.dataset.id);
    const autres = (await ordreApps()).map(a => a.id).filter(id => !vus.includes(id));
    await Stock.ecrire('accueil_ordre', [...vus, ...autres]);
    toast('Ordre enregistré ✓');
  };
  bouton.onclick = () => document.body.classList.contains('rangement') ? sortir() : entrer();
  $('#reinit-ordre')?.remove();
  let appui = null, glisse = null, x0 = 0, y0 = 0;
  grille.addEventListener('contextmenu', e => e.preventDefault());
  grille.querySelectorAll('.app').forEach(app => {
    app.addEventListener('pointerdown', e => {
      x0 = e.clientX; y0 = e.clientY;
      if (!document.body.classList.contains('rangement')) {
        appui = setTimeout(() => { appui = null; entrer(); }, 550);
        return;
      }
      e.preventDefault();
      glisse = app; app.classList.add('levee');
    });
  });
  const bouger = e => {
    if (appui && Math.hypot(e.clientX - x0, e.clientY - y0) > 10) { clearTimeout(appui); appui = null; }
    if (!glisse) return;
    e.preventDefault();
    glisse.style.pointerEvents = 'none';
    const cible = document.elementFromPoint(e.clientX, e.clientY)?.closest('.app');
    glisse.style.pointerEvents = '';
    if (!cible || cible === glisse || cible.parentNode !== grille) return;
    const liste = [...grille.children], i = liste.indexOf(glisse), j = liste.indexOf(cible);
    grille.insertBefore(glisse, i < j ? cible.nextSibling : cible);
  };
  const fin = () => {
    if (appui) { clearTimeout(appui); appui = null; }
    if (glisse) { glisse.classList.remove('levee'); glisse = null; }
  };
  window.__finRangement?.();   // enlève les écouteurs de l'accueil précédent
  document.addEventListener('pointermove', bouger, {passive: false});
  document.addEventListener('pointerup', fin);
  document.addEventListener('pointercancel', fin);
  window.__finRangement = () => { document.removeEventListener('pointermove', bouger); document.removeEventListener('pointerup', fin); document.removeEventListener('pointercancel', fin); };
  grille.addEventListener('touchmove', e => { if (glisse) e.preventDefault(); }, {passive: false});
}

// widgets de l'accueil : lesquels, et dans quel ordre (les « demi » se rangent deux par ligne)
const WIDGETS = [
  {id: 'meteo', nom: '🌤 Météo', html: '<button class="w-meteo" id="w-meteo"><span class="wm-c">Météo…</span></button>'},
  {id: 'notes', nom: '📝 Notes', demi: true, html: '<div class="w-notes" id="w-notes"></div>'},
  {id: 'trajet', nom: '🚌 Trajets', demi: true, html: '<button class="w-trajet" id="w-trajet" hidden></button>'},
  {id: 'anniv', nom: '🎂 Anniversaires', demi: true, html: '<button class="w-anniv" id="w-anniv"></button>'},
];
const cleWidgets = mode => mode === 'perso' ? 'accueil_widgets_perso' : 'accueil_widgets';
async function widgetsAccueil(mode = 'ecole') {
  const enr = await Stock.lire(cleWidgets(mode), mode === 'perso' ? [{id: 'meteo', on: true}, {id: 'notes', on: false}, {id: 'trajet', on: false}, {id: 'anniv', on: false}] : []);
  const liste = enr.filter(w => WIDGETS.some(x => x.id === w.id));
  WIDGETS.forEach(w => { if (!liste.some(x => x.id === w.id)) liste.push({id: w.id, on: w.id !== 'anniv'}); });
  return liste;
}
function htmlWidgets(liste) {
  let html = '', duo = [];
  const vider = () => { if (duo.length) html += `<div class="w-duo">${duo.join('')}</div>`; duo = []; };
  liste.filter(w => w.on).forEach(w => { const d = WIDGETS.find(x => x.id === w.id); if (d.demi) duo.push(d.html); else { vider(); html += d.html; } });
  vider();
  return html;
}
function feuilleWidgets(liste, mode = 'ecole') {
  const dessiner = () => {
    $('#fw-liste').innerHTML = liste.map((w, i) => `<div class="fw-l"><label class="ligne"><input type="checkbox" data-wo="${i}" ${w.on ? 'checked' : ''}> ${esc(WIDGETS.find(x => x.id === w.id).nom)}</label>
      <span><button class="btn sec petit" data-wu="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Monter">↑</button> <button class="btn sec petit" data-wd="${i}" ${i === liste.length - 1 ? 'disabled' : ''} aria-label="Descendre">↓</button></span></div>`).join('');
    document.querySelectorAll('[data-wo]').forEach(c => c.onchange = () => { liste[+c.dataset.wo].on = c.checked; });
    document.querySelectorAll('[data-wu]').forEach(b => b.onclick = () => { const i = +b.dataset.wu; [liste[i - 1], liste[i]] = [liste[i], liste[i - 1]]; dessiner(); });
    document.querySelectorAll('[data-wd]').forEach(b => b.onclick = () => { const i = +b.dataset.wd; [liste[i + 1], liste[i]] = [liste[i], liste[i + 1]]; dessiner(); });
  };
  rFeuille(`<div class="r-ftete"><b>Widgets · mode ${mode === 'perso' ? 'Perso 🏠' : 'École 🎓'}</b><button class="btn sec petit" id="fw-x">Fermer</button></div>
    <p class="note" style="margin:0 0 6px">Coche ceux à afficher et range-les. Notes et Trajets se mettent deux par ligne.</p>
    <div id="fw-liste"></div><button class="btn plein" id="fw-ok" style="margin-top:12px">Enregistrer</button>`);
  dessiner();
  $('#fw-x').onclick = rFermer;
  $('#fw-ok').onclick = async () => { await Stock.ecrire(cleWidgets(mode), liste); rFermer(); toast('Widgets enregistrés ✓'); vueAccueil(); };
}

async function vueAccueil() {
  const mode = await modeActuel(), modes = await modesApps();
  const ordre = (await ordreApps()).filter(a => dansMode(modes, a.id, mode));
  const widgets = await widgetsAccueil(mode);
  document.body.classList.toggle('mode-perso', mode === 'perso');
  const jour = new Date().toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long'});
  $('#vue').innerHTML = `
    <div class="salut"><span>${jour}</span></div>
    <div class="mode-sw" role="tablist" aria-label="Mode">
      <button role="tab" data-mode="ecole" aria-selected="${mode === 'ecole'}">🎓 École</button>
      <button role="tab" data-mode="perso" aria-selected="${mode === 'perso'}">🏠 Perso</button><i class="mode-curseur"></i></div>
    <div id="anniv-jour" hidden></div>
    ${htmlWidgets(widgets)}
    <div id="rappels"></div>
    ${ordre.length ? '' : `<div class="carte vide" style="margin-top:6px">Aucune appli dans ce mode.<br>Touche « Modes » en bas pour en ajouter.</div>`}
    <div class="grille-apps" id="grille">${ordre.map(a => `
      <button class="app" data-id="${a.id}" aria-label="${esc(a.nom)}">${iconeApp(a.id)}
        <span class="badge app-badge" id="badge-${a.id}" hidden></span><span class="app-nom">${esc(NOMS_COURTS[a.id] || a.nom)}</span></button>`).join('')}</div>
    <div class="accueil-bas"><button class="lien-clair" id="ranger">Ranger les icônes</button><button class="lien-clair" id="btn-widgets">Widgets</button><button class="lien-clair" id="btn-modes">Modes</button></div>
    <p class="source accueil-v">Jarvis ${esc(VERSION)}</p>`;
  document.querySelectorAll('.app[data-id]').forEach(t => t.onclick = () => {
    if (document.body.classList.contains('rangement')) return;
    const id = t.dataset.id; id === 'ecam' ? ouvrirEcam() : aller('#' + id);
  });
  brancherRangement();
  $('#btn-widgets').onclick = () => feuilleWidgets(widgets.map(w => ({...w})), mode);
  $('#btn-modes').onclick = () => feuilleModes({...modes});
  document.querySelectorAll('[data-mode]').forEach(b => b.onclick = async () => {
    if (b.dataset.mode === mode) return;
    await Stock.ecrire('jarvis_mode', b.dataset.mode);
    try { navigator.vibrate?.(10); } catch (e) {}
    vueAccueil();
  });
  if ($('#w-meteo')) { $('#w-meteo').onclick = () => aller('#meteo'); widgetMeteo(); }
  widgetNotes();
  widgetTrajet();
  widgetFocus();
  anBandeauAccueil(); widgetAnniv();
  const pastille = (id, n) => { const b = $('#badge-' + id); if (b && n) { b.textContent = n > 99 ? '99+' : n; b.hidden = false; } };
  // transferts reçus
  nouveauxTransferts().then(n => pastille('transfert', n)).catch(() => {});
  // films de ma liste qui sortent dans les 7 jours
  const liste = await Stock.lire('cine_liste', []);
  const auj = aujourdhui(), dans7 = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  pastille('cinema', liste.filter(f => f.date && f.date >= auj && f.date <= dans7).length);
  // alternance : nouvelles offres pas encore vues
  nouvellesOffres().then(n => pastille('alternance', n)).catch(() => {});
  // actu cyber : actus des dernières 24 h pas encore lues
  actusNonLues().then(n => pastille('actu', n)).catch(() => {});
  // repas : articles à acheter pour les 7 prochains jours
  repasACheter().then(n => pastille('repas', n)).catch(() => {});
  // mise à jour de Jarvis
  try {
    const maj = await verifierMiseAJour();
    if (maj) {
      $('#rappels').innerHTML = `<button class="maj-bandeau" onclick="aller('#apps')">⬇︎ Jarvis ${esc(maj)} est disponible · <b>Installer</b></button>`;
      $('#badge-apps-barre').hidden = false;
    }
  } catch (e) {}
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
    <div class="ligne" style="justify-content:space-between;margin-bottom:12px">
      <div class="statut" style="margin:0"><span class="point" id="pt"></span><span id="etat">Connexion…</span></div>
      <button class="btn sec petit" id="b-inv">🎟 Code invité</button></div>
    <div class="carte" id="inv" hidden style="text-align:center"></div>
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
  $('#b-inv').onclick = async () => {
    try {
      const d = await (await teFetch('/api/invite?minutes=30', {method: 'POST'})).json();
      const h = new Date(d.expire * 1000).toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'});
      const z = $('#inv'); z.hidden = false;
      z.innerHTML = `<div class="note">Code invité · valable jusqu'à ${h} · un seul appareil</div>
        <div style="font-size:38px;font-weight:800;letter-spacing:5px;margin:10px 0">${esc(d.code)}</div>
        <div class="note" style="margin-bottom:12px">Sur l'autre appareil : <b>transfert.tom-paret.com</b>, puis ce code.<br>
        L'invité ne voit que ce qui est échangé pendant sa session, jamais tes fichiers.</div>
        <div class="ligne" style="justify-content:center">
          <button class="btn petit" id="inv-part">Partager le lien</button>
          <button class="btn sec petit" id="inv-rev">Révoquer tout</button></div>`;
      $('#inv-part').onclick = async () => {
        try { if (Share) await Share.share({title: 'Transfert Express', text: 'Code : ' + d.code, url: d.lien});
              else { await navigator.clipboard.writeText(d.lien); toast('Lien copié ✓'); } } catch (e) {}
      };
      $('#inv-rev').onclick = async () => {
        try { await teFetch('/api/invites', {method: 'DELETE'}); z.hidden = true; toast('Codes et invités coupés ✓'); }
        catch (e) { toast(e.message, true); }
      };
    } catch (e) { toast(e.message, true); }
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
let ONGLET_CINE = 'seances';
async function tmdb(chemin, params = {}) {
  const r = await reglages();
  // nettoie le jeton : espaces, retours à la ligne, caractères invisibles, guillemets, « Bearer » collé avec
  const jeton = String(r.tmdb || '').replace(/^\s*bearer\s+/i, '').replace(/[\s\u200B-\u200D\u2060\uFEFF"'«»]/g, '');
  if (!jeton) throw new Error('Ajoute ton jeton TMDB dans les Réglages');
  const u = new URL('https://api.themoviedb.org/3' + chemin);
  Object.entries(Object.assign({language: 'fr-FR'}, params)).forEach(([k, v]) => u.searchParams.set(k, v));
  const cleCourte = /^[0-9a-f]{32}$/i.test(jeton);          // « Clé d'API » (32 caractères) : marche aussi
  if (cleCourte) u.searchParams.set('api_key', jeton);
  let rep;
  try { rep = await fetch(u, {headers: cleCourte ? {accept: 'application/json'} : {Authorization: 'Bearer ' + jeton, accept: 'application/json'}}); }
  catch (e) { throw new Error('Pas de connexion Internet'); }
  if (rep.status === 401) {
    let msg = ''; try { msg = (await rep.json()).status_message || ''; } catch (e) {}
    throw new Error(`Jeton TMDB refusé (${jeton.length} caractères, commence par « ${jeton.slice(0, 3)} »). ${msg}`.trim());
  }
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
  const onglets = [['seances', 'Séances'], ['bientot', 'Prochainement'], ['liste', 'Ma liste'], ['vus', 'Vus'], ['cherche', '🔍']];
  if (!onglets.some(o => o[0] === ONGLET_CINE)) ONGLET_CINE = 'seances';
  $('#vue').innerHTML = `<div class="onglets">${onglets.map(([k, n]) => `<button class="onglet${k === ONGLET_CINE ? ' actif' : ''}" data-o="${k}">${n}</button>`).join('')}</div>
    <div id="cine"></div><p class="source">Fiches films : TMDB. Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB.</p>`;
  document.querySelectorAll('.onglet').forEach(b => b.onclick = () => { ONGLET_CINE = b.dataset.o; vueCinema(); });
  const zone = $('#cine');
  const brancher = () => zone.querySelectorAll('.film').forEach(f => f.onclick = () => aller('#film/' + f.dataset.id));
  if (ONGLET_CINE === 'seances') return ongletSeances(zone);
  if (ONGLET_CINE === 'bientot') return ongletProchainement(zone);
  if (ONGLET_CINE === 'liste' || ONGLET_CINE === 'vus') {
    const cle = ONGLET_CINE === 'liste' ? 'cine_liste' : 'cine_vus';
    if (ONGLET_CINE === 'liste') rafraichirListeCine(false).then(n => { if (n && ONGLET_CINE === 'liste') vueCinema(); });
    let films = await Stock.lire(cle, []);
    if (ONGLET_CINE === 'liste') films = films.slice().sort((a, b) => (a.date || '9') < (b.date || '9') ? -1 : 1);
    if (!films.length) { zone.innerHTML = `<div class="carte vide">${ONGLET_CINE === 'liste' ? 'Ta liste est vide.<br>Ajoute des films depuis « À l\'affiche » ou « Bientôt ».' : 'Aucun film vu pour l\'instant.'}</div>`; return; }
    const auj = aujourdhui();
    zone.innerHTML = `<div class="affiches">${films.map(f => carteFilm(f, ONGLET_CINE === 'vus'
      ? (f.note ? `<span class="pastille">${'★'.repeat(f.note)}</span>` : '')
      : (f.reporte && f.date > auj ? `<span class="pastille" style="background:rgba(255,149,0,.9)">Reportée</span>` : f.date && f.date > auj ? `<span class="pastille">Sortie</span>` : `<span class="pastille" style="color:var(--ok)">Dispo</span>`))).join('')}</div>`;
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
  if (dansListe) { const x = liste.find(y => y.id === f.id);
    if (x && (x.date !== dateSortie || x.affiche !== f.poster_path)) { if (x.date && x.date !== dateSortie) x.reporte = true;
      Object.assign(x, fiche); await Stock.ecrire('cine_liste', liste); planifierNotifsCine(false); } }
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
      <button class="btn sec" style="flex:1" id="b-allo">AlloCiné ↗</button>
    </div>
    <p class="source">Données : TMDB</p>`;
  $('#b-liste').onclick = async () => {
    let l = await Stock.lire('cine_liste', []);
    l = dansListe ? l.filter(x => x.id !== f.id) : [fiche, ...l];
    await Stock.ecrire('cine_liste', l); toast(dansListe ? 'Retiré de ta liste' : 'Ajouté à ta liste ✓');
    planifierNotifsCine(!dansListe); vueFilm(id);
  };
  $('#b-vu').onclick = async () => {
    let v = await Stock.lire('cine_vus', []);
    if (vu) v = v.filter(x => x.id !== f.id);
    else { v = [Object.assign({}, fiche, {vu_le: aujourdhui(), note: 0}), ...v];
      await Stock.ecrire('cine_liste', (await Stock.lire('cine_liste', [])).filter(x => x.id !== f.id)); }
    await Stock.ecrire('cine_vus', v); planifierNotifsCine(false); toast(vu ? 'Retiré des films vus' : 'Marqué comme vu ✓ Donne une note !'); vueFilm(id);
  };
  document.querySelectorAll('.etoiles button').forEach(b => b.onclick = async () => {
    const v = await Stock.lire('cine_vus', []); const x = v.find(y => y.id === f.id); if (!x) return;
    x.note = +b.dataset.n; await Stock.ecrire('cine_vus', v);
    document.querySelectorAll('.etoiles button').forEach(e => e.className = +e.dataset.n <= x.note ? 'on' : '');
  });
  if (ba) $('#b-ba').onclick = () => ouvrirLien('https://www.youtube.com/watch?v=' + ba.key);
  $('#b-allo').onclick = () => ouvrirLien('https://www.allocine.fr/rechercher/?q=' + encodeURIComponent(f.title));
  $('#b-seances').onclick = async () => {
    try { const d = await chargerCine(false); const k = Object.keys(d.films || {}).find(x => d.films[x].tmdb === f.id);
      if (k) return aller('#seance/' + k); toast('Pas de séance à Lyon ou Brignais pour ce film'); }
    catch (e) { ouvrirLien('https://www.allocine.fr/rechercher/?q=' + encodeURIComponent(f.title)); }
  };
}

// ------------------------------------------------------------------ MON CINÉMA (séances Pathé Lyon + CGR Brignais)
// Les séances viennent du robot privé Toto-240/jarvis-cine (cine.json, mis à jour 2 fois par jour sur GitHub).
const DEPOT_CINE = 'Toto-240/jarvis-cine';
let CINE = null;            // données en mémoire
let CINE_SALLE = null;      // cinéma choisi (null = tous)
let CINE_JOUR = null;       // jour choisi (AAAA-MM-JJ)
function dateLocale(d = new Date()) { return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); }
async function chargerCine(forcer) {
  if (!CINE) CINE = await Stock.lire('cine_data', null);
  const der = await Stock.lire('cine_data_t', 0);
  if (CINE && !forcer && Date.now() - der < 3600e3) return CINE;
  const r = await reglages();
  if (!r.gh_cine) { if (CINE) return CINE; throw new Error('Ajoute le jeton GitHub « Mon cinéma » dans les Réglages'); }
  let rep;
  try { rep = await fetch(`https://api.github.com/repos/${DEPOT_CINE}/contents/cine.json?t=${Date.now()}`, {cache: 'no-store',
    headers: {Authorization: 'Bearer ' + r.gh_cine.trim(), Accept: 'application/vnd.github.raw+json'}}); }
  catch (e) { if (CINE) return CINE; throw new Error('Pas de connexion Internet'); }
  if (!rep.ok) { if (CINE && rep.status >= 500) return CINE;
    throw new Error(rep.status === 401 ? 'Jeton GitHub refusé ou expiré (Réglages)' : rep.status === 404 ? 'Jeton GitHub sans accès à jarvis-cine (Réglages)' : 'GitHub : erreur ' + rep.status); }
  CINE = await rep.json();
  await Stock.ecrire('cine_data', CINE); await Stock.ecrire('cine_data_t', Date.now());
  return CINE;
}
const nomSalle = id => (CINE?.cinemas || []).find(c => c.id === id)?.nom || id;
const courtSalle = id => nomSalle(id).replace(/^(Pathé|CGR)\s+/, '');
function dureeTxt(m) { return m ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : ''; }
function seancesAVenir(liste) {
  const maint = new Date(), auj = dateLocale(), hm = maint.toTimeString().slice(0, 5);
  return liste.filter(s => s.date > auj || (s.date === auj && s.heure >= hm));
}
function boutonSeance(s, avecSalle) {
  const v = s.version && s.version !== 'VF' ? `<em>${esc(s.version)}</em>` : '';
  const t = (s.tags || []).filter(x => x !== 'AVP').slice(0, 2).map(x => `<em>${esc(x)}</em>`).join('');
  const avp = (s.tags || []).includes('AVP') ? '<em class="avp">AVP</em>' : '';
  return `<button class="seance" data-lien="${esc(s.lien || '')}"><b>${esc(s.heure)}</b>${v}${t}${avp}${avecSalle ? `<small>${esc(courtSalle(s.cinema))}</small>` : ''}</button>`;
}
function tuile(s, avecSalle) {
  const tags = (s.tags || []).filter(x => x !== 'AVP').slice(0, 2);
  const avp = (s.tags || []).includes('AVP');
  return `<button class="seance tuile${avp ? ' avp' : ''}" data-lien="${esc(s.lien || '')}">
    <b>${esc(s.heure)}</b><span class="v">${esc(s.version || 'VF')}</span>
    ${tags.length ? `<span class="fmt">${tags.map(esc).join(' · ')}</span>` : avp ? '<span class="fmt">Avant-première</span>' : '<span class="fmt">&nbsp;</span>'}
    ${avecSalle ? `<small>${esc(courtSalle(s.cinema))}</small>` : ''}</button>`;
}
function brancherSeances(zone) {
  zone.querySelectorAll('.seance').forEach(b => b.onclick = e => { e.stopPropagation(); if (b.dataset.lien) ouvrirLien(b.dataset.lien); });
  zone.querySelectorAll('[data-film]').forEach(f => f.onclick = () => aller('#seance/' + f.dataset.film));
}
function afficheFilm(f) { return f.affiche || ''; }
function notesTxt(f) {
  const n = [];
  if (f.note) n.push(`★ ${f.note.toFixed ? f.note.toFixed(1) : f.note}/10`);
  if (f.allocine_spect) n.push(`Spectateurs ${String(f.allocine_spect).replace('.', ',')}/5`);
  if (f.allocine_presse) n.push(`Presse ${String(f.allocine_presse).replace('.', ',')}/5`);
  return n.join(' · ');
}

async function ongletSeances(zone) {
  zone.innerHTML = '<div class="vide">Chargement des séances…</div>';
  let d;
  try { d = await chargerCine(false); }
  catch (e) { zone.innerHTML = `<div class="carte vide">${esc(e.message)}<br><br><button class="btn sec petit" onclick="aller('#reglages')">Ouvrir les Réglages</button></div>`; return; }
  if (!CINE_SALLE) CINE_SALLE = await Stock.lire('cine_salle', 'tous');
  const avenir = seancesAVenir(d.seances || []);
  const jours = [...new Set(avenir.map(s => s.date))].sort().slice(0, 7);
  if (!CINE_JOUR || !jours.includes(CINE_JOUR)) CINE_JOUR = jours[0];
  const auj = dateLocale(), demain = dateLocale(new Date(Date.now() + 864e5));
  const lib = j => j === auj ? "Auj." : j === demain ? 'Demain' : new Date(j + 'T12:00').toLocaleDateString('fr-FR', {weekday: 'short', day: 'numeric'}).replace('.', '');
  const salles = [{id: 'tous', nom: 'Tous'}, ...(d.cinemas || []).map(c => ({id: c.id, nom: courtSalle(c.id)}))];
  const choix = avenir.filter(s => s.date === CINE_JOUR && (CINE_SALLE === 'tous' || s.cinema === CINE_SALLE));
  const parFilm = {};
  choix.forEach(s => (parFilm[s.film] = parFilm[s.film] || []).push(s));
  const films = Object.keys(parFilm).sort((a, b) => parFilm[b].length - parFilm[a].length);
  const maj = d.maj ? new Date(d.maj).toLocaleString('fr-FR', {weekday: 'short', hour: '2-digit', minute: '2-digit'}) : '?';
  const sousTitre = f => [dureeTxt(f.duree), (f.genres || []).slice(0, 2).join(', ')].filter(Boolean).join(' · ');
  const rails = ss => CINE_SALLE === 'tous'
    ? [...new Set(ss.map(s => s.cinema))].map(c => `<div class="salle-nom">${esc(nomSalle(c))}</div><div class="rail">${ss.filter(s => s.cinema === c).map(s => tuile(s)).join('')}</div>`).join('')
    : `<div class="rail">${ss.map(s => tuile(s)).join('')}</div>`;
  let corps = '';
  if (!films.length) corps = '<div class="carte vide">Plus de séance ce jour-là ici.</div>';
  else {
    corps = films.map(k => { const f = d.films[k] || {titre: k};
      return `<article class="grand-film">
        <div class="hero" data-film="${esc(k)}" style="background-image:url('${esc(f.fond || afficheFilm(f) || '')}')">
          <div class="hero-ombre"></div>
          ${afficheFilm(f) ? `<img class="hero-aff" src="${esc(afficheFilm(f))}" alt="" loading="lazy">` : ''}
          <div class="hero-txt"><h3>${esc(f.titre)}</h3><small>${esc(sousTitre(f))}</small>${notesTxt(f) ? `<small class="notes">${esc(notesTxt(f))}</small>` : ''}</div>
        </div>
        <div class="grand-seances">${rails(parFilm[k])}</div></article>`; }).join('');
  }
  zone.innerHTML = `
    <div class="defile">${salles.map(c => `<button class="puce${c.id === CINE_SALLE ? ' on' : ''}" data-salle="${c.id}">${esc(c.nom)}</button>`).join('')}</div>
    <div class="defile jours">${jours.map(j => `<button class="jour-tuile${j === CINE_JOUR ? ' on' : ''}" data-jour="${j}"><small>${esc(lib(j).split(' ')[0])}</small><b>${new Date(j + 'T12:00').getDate()}</b></button>`).join('')}</div>
    ${corps}
    <p class="source">Mis à jour ${esc(maj)} · <a href="#" id="maj-cine">Actualiser</a><br>Séances : Pathé et CGR (via AlloCiné) · Fiches : TMDB</p>`;
  zone.querySelectorAll('[data-salle]').forEach(b => b.onclick = async () => { CINE_SALLE = b.dataset.salle; await Stock.ecrire('cine_salle', CINE_SALLE); ongletSeances(zone); });
  zone.querySelectorAll('[data-jour]').forEach(b => b.onclick = () => { CINE_JOUR = b.dataset.jour; ongletSeances(zone); });
  $('#maj-cine').onclick = async e => { e.preventDefault(); try { await chargerCine(true); toast('Séances à jour ✓'); } catch (x) { toast(x.message, true); } ongletSeances(zone); };
  brancherSeances(zone);
}

async function ongletProchainement(zone) {
  zone.innerHTML = '<div class="vide">Chargement…</div>';
  let d;
  try { d = await chargerCine(false); }
  catch (e) { zone.innerHTML = `<div class="carte vide">${esc(e.message)}<br><br><button class="btn sec petit" onclick="aller('#reglages')">Ouvrir les Réglages</button></div>`; return; }
  const auj = dateLocale();
  const films = Object.entries(d.films || {}).filter(([, f]) => f.sortie && f.sortie > auj).sort((a, b) => a[1].sortie < b[1].sortie ? -1 : 1);
  if (!films.length) { zone.innerHTML = '<div class="carte vide">Rien d\'annoncé pour l\'instant.</div>'; return; }
  let mois = '';
  zone.innerHTML = films.map(([k, f]) => {
    const m = new Date(f.sortie + 'T12:00').toLocaleDateString('fr-FR', {month: 'long', year: 'numeric'});
    const tete = m !== mois ? `${mois ? '</div>' : ''}<h2>${esc(m)}</h2><div class="affiches">` : '';
    mois = m;
    return tete + `<div class="film" data-film="${esc(k)}"><div class="aff">${afficheFilm(f) ? `<img src="${esc(afficheFilm(f))}" loading="lazy" alt="">` : '<div class="sans">🎬</div>'}
      <span class="pastille">${new Date(f.sortie + 'T12:00').toLocaleDateString('fr-FR', {day: 'numeric', month: 'short'})}</span></div><b>${esc(f.titre)}</b><small>${esc((f.genres || [])[0] || '')}</small></div>`;
  }).join('') + '</div>';
  brancherSeances(zone);
}

async function vueSeance(k) {
  $('#vue').innerHTML = '<div class="vide">Chargement…</div>';
  const d = await chargerCine(false);
  const f = d.films[k];
  if (!f) throw new Error('Film introuvable (les séances ont peut-être changé)');
  const ss = seancesAVenir((d.seances || []).filter(s => s.film === k));
  const auj = dateLocale(), demain = dateLocale(new Date(Date.now() + 864e5));
  const lib = j => j === auj ? "Aujourd'hui" : j === demain ? 'Demain' : new Date(j + 'T12:00').toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long'});
  const jours = [...new Set(ss.map(s => s.date))].sort();
  const liste = await Stock.lire('cine_liste', []), vus = await Stock.lire('cine_vus', []);
  const id = f.tmdb, dansListe = id && liste.some(x => x.id === id), vu = id && vus.find(x => x.id === id);
  const fiche = id ? {id, titre: f.titre, affiche: null, date: f.sortie} : null;
  // l'affiche TMDB (chemin court) sert à « Ma liste » ; on la récupère à l'ajout
  $('#vue').innerHTML = `
    <div class="fond-film" style="background-image:url('${esc(f.fond || afficheFilm(f))}')"></div>
    <div class="tete-film">${afficheFilm(f) ? `<img src="${esc(afficheFilm(f))}" alt="">` : ''}
      <div><h3>${esc(f.titre)}</h3><div class="meta">${f.sortie ? dateFr(f.sortie) : ''}${f.duree ? ' · ' + dureeTxt(f.duree) : ''}${f.public && f.public !== 'Tout public' ? '<br>' + esc(f.public) : ''}</div></div></div>
    <div class="chips">${(f.genres || []).map(g => `<span class="chip">${esc(g)}</span>`).join('')}</div>
    ${notesTxt(f) ? `<div class="carte notes-film">${notesTxt(f).split(' · ').map(n => `<span>${esc(n)}</span>`).join('')}</div>` : ''}
    <div class="ligne" style="margin:16px 0">
      ${f.ba ? `<button class="btn" id="b-ba" style="flex:1.3;white-space:nowrap">▶ Bande-annonce</button>` : ''}
      ${id ? `<button class="btn sec" id="b-liste" style="flex:1">${dansListe ? '✓ Ma liste' : vu ? '✓ Vu' : '+ À voir'}</button>` : ''}
    </div>
    <div class="carte"><p style="margin:0;line-height:1.5">${esc(f.synopsis || 'Pas encore de résumé.')}</p>
      ${f.realisateur ? `<p class="meta" style="margin:12px 0 0">Réalisation : ${esc(f.realisateur)}</p>` : ''}
      ${f.acteurs ? `<p class="meta" style="margin:4px 0 0">Avec : ${esc(f.acteurs)}</p>` : ''}
      ${id ? `<p style="margin:12px 0 0"><a href="#film/${id}">Fiche complète (plateformes, casting) ›</a></p>` : ''}</div>
    <h2>Séances</h2>
    <div id="toutes">${jours.length ? jours.map(j => `<div class="jour-bloc"><h4>${esc(lib(j))}</h4>
      ${[...new Set(ss.filter(s => s.date === j).map(s => s.cinema))].map(c => `<div class="salle-nom">${esc(nomSalle(c))}</div>
        <div class="rail">${ss.filter(s => s.date === j && s.cinema === c).map(s => tuile(s)).join('')}</div>`).join('')}</div>`).join('')
      : `<div class="carte vide">${f.sortie && f.sortie > auj ? 'Sortie le ' + esc(dateFr(f.sortie)) + '. Pas encore de séance annoncée.' : 'Plus de séance cette semaine.'}</div>`}</div>
    <p class="source">Touche un horaire pour réserver sur le site du cinéma.<br>Séances : Pathé et CGR (via AlloCiné) · Fiche : TMDB</p>`;
  brancherSeances($('#toutes'));
  if (f.ba) $('#b-ba').onclick = () => ouvrirLien('https://www.youtube.com/watch?v=' + f.ba);
  if (id) $('#b-liste').onclick = async () => {
    if (dansListe || vu) return aller('#film/' + id);
    let aff = null;
    try { aff = (await tmdb('/movie/' + id)).poster_path; } catch (e) {}
    await Stock.ecrire('cine_liste', [Object.assign(fiche, {affiche: aff}), ...await Stock.lire('cine_liste', [])]);
    toast('Ajouté à ta liste ✓'); planifierNotifsCine(true); vueSeance(k);
  };
}

// ------------------------------------------------------------------ ALTERNANCE (offres iziA triées par le robot jarvis-cine)
let ALT = null, ALT_ZONE = null;
async function chargerAlternance(forcer) {
  if (!ALT) ALT = await Stock.lire('alt_data', null);
  const der = await Stock.lire('alt_data_t', 0);
  if (ALT && !forcer && Date.now() - der < 15 * 60e3) return ALT;
  const r = await reglages();
  if (!r.gh_cine) { if (ALT) return ALT; throw new Error('Ajoute le jeton GitHub (jarvis-cine) dans les Réglages'); }
  let rep;
  try { rep = await fetch(`https://api.github.com/repos/${DEPOT_CINE}/contents/alternance.json?t=${Date.now()}`, {cache: 'no-store',
    headers: {Authorization: 'Bearer ' + r.gh_cine.trim(), Accept: 'application/vnd.github.raw+json'}}); }
  catch (e) { if (ALT) return ALT; throw new Error('Pas de connexion Internet'); }
  if (rep.status === 404) throw new Error("Le robot Alternance n'a pas encore tourné (ou il attend le code iziA)");
  if (!rep.ok) { if (ALT && rep.status >= 500) return ALT; throw new Error(rep.status === 401 ? 'Jeton GitHub refusé ou expiré (Réglages)' : 'GitHub : erreur ' + rep.status); }
  ALT = await rep.json();
  await Stock.ecrire('alt_data', ALT); await Stock.ecrire('alt_data_t', Date.now());
  return ALT;
}
async function nouvellesOffres() {
  // pastille : seulement les offres propres à iziA pas encore vues
  const d = await chargerAlternance(false); const vus = new Set(await Stock.lire('alt_vus', []));
  return (d.izia || []).filter(o => !vus.has(String(o.id))).length;
}
function quandOffre(iso) {
  if (!iso) return '';
  const j = Math.round((new Date(aujourdhui() + 'T12:00') - new Date(iso + 'T12:00')) / 864e5);
  return j <= 0 ? "aujourd'hui" : j === 1 ? 'hier' : j < 31 ? `il y a ${j} j` : new Date(iso + 'T12:00').toLocaleDateString('fr-FR', {day: 'numeric', month: 'short'});
}
function carteOffre(o, vus, smax, marquerNouveau = true) {
  return `<button class="rangee offre" data-id="${esc(o.id)}" data-lien="${esc(o.lien)}">
    <span class="logo-ent">${o.logo ? `<img src="${esc(o.logo)}" alt="" loading="lazy" onerror="this.remove()">` : ''}<b>${esc((o.entreprise || '?')[0])}</b></span>
    <span class="txt"><span>${marquerNouveau && !vus.has(String(o.id)) ? '<i class="pastille-new">Nouveau</i>' : ''}${esc(o.titre)}
      <small>${esc(o.entreprise)}${o.ville ? ' · ' + esc(o.ville) : ''}${o.date ? ' · ' + esc(quandOffre(o.date)) : ''}</small>
      ${o.type ? `<span class="raisons"><em class="izia-type">⭐ ${esc(o.type)}</em>${o.pour_toi === false ? '<em class="hors">Hors de ton cursus</em>' : ''}</span>` : ''}
      <span class="raisons">${(o.raisons || []).map(r => `<em>${esc(r)}</em>`).join('')}</span>
      ${smax ? `<span class="jauge"><span style="width:${Math.round(100 * (o.score || 0) / smax)}%"></span></span>` : ''}</span>
      <i class="chevron"></i></span>
  </button>`;
}
async function vueAlternance() {
  const zone = $('#vue');
  zone.innerHTML = '<div class="vide">Chargement des offres…</div>';
  let d;
  try { d = await chargerAlternance(false); }
  catch (e) { zone.innerHTML = `<div class="carte vide">${esc(e.message)}<br><br><button class="btn sec petit" onclick="aller('#reglages')">Ouvrir les Réglages</button></div>`; return; }
  if (!ALT_ZONE) ALT_ZONE = await Stock.lire('alt_zone', 'lyon');
  const ailleursOuvert = await Stock.lire('alt_ailleurs', false);
  const vus = new Set(await Stock.lire('alt_vus', []));
  const izia = d.izia || [];
  const toutes = d.offres || [];
  const filtre = o => ALT_ZONE === 'toutes' || (ALT_ZONE === 'lyon' ? o.zone === 'lyon' : o.zone !== 'autre');
  const liste = toutes.filter(filtre);
  const nb = z => toutes.filter(o => z === 'toutes' || (z === 'lyon' ? o.zone === 'lyon' : o.zone !== 'autre')).length;
  const nouvIzia = izia.filter(o => !vus.has(String(o.id))).length;
  const maj = d.maj ? new Date(d.maj).toLocaleString('fr-FR', {weekday: 'short', hour: '2-digit', minute: '2-digit'}) : '?';
  const smax = Math.max(1, ...toutes.map(o => o.score || 0));
  zone.innerHTML = `
    <h2 style="margin-top:4px">⭐ Offres iziA${izia.length ? ' · ' + izia.length : ''}</h2>
    ${izia.length ? `
      ${nouvIzia ? `<div class="ligne" style="justify-content:space-between;margin:0 2px 10px"><span class="note">${nouvIzia} nouvelle${nouvIzia > 1 ? 's' : ''}</span>
        <button class="btn sec petit" id="tout-vu">Tout marquer comme vu</button></div>` : ''}
      <div class="liste offres">${izia.map(o => carteOffre(o, vus, 0)).join('')}</div>`
    : `<div class="carte vide alt-vide"><b>Aucune offre propre à iziA pour l'instant</b><br>
        Ce sont les offres déposées par les entreprises partenaires de l'ECAM ou suggérées par ton CFA, et nulle part ailleurs.
        Le robot vérifie toutes les 2 heures et <b>te prévient dès qu'il y en a une</b>.</div>`}
    <p class="source">Mis à jour ${esc(maj)} · <a href="#" id="maj-alt">Actualiser</a></p>
    <button class="alt-ailleurs" id="alt-ailleurs">${ailleursOuvert ? '▾' : '▸'} Offres récupérées ailleurs <small>LinkedIn, Indeed, Hellowork… · ${toutes.length}</small></button>
    ${ailleursOuvert ? `
      <div class="onglets">${[['lyon', 'Lyon'], ['aura', 'Rhône-Alpes'], ['toutes', 'Toutes']].map(([k, n]) =>
        `<button class="onglet${k === ALT_ZONE ? ' actif' : ''}" data-z="${k}">${n} <small>${nb(k)}</small></button>`).join('')}</div>
      ${liste.length ? `<div class="liste offres">${liste.map(o => carteOffre(o, vus, smax, false)).join('')}</div>`
        : '<div class="carte vide">Aucune offre ici pour l\'instant.<br>Essaie « Rhône-Alpes » ou « Toutes ».</div>'}
      <p class="source">Annonces d'autres sites qu'iziA reprend automatiquement, triées selon ton cursus. Pas de notification pour celles-ci.</p>` : ''}`;
  zone.querySelectorAll('[data-z]').forEach(b => b.onclick = async () => { ALT_ZONE = b.dataset.z; await Stock.ecrire('alt_zone', ALT_ZONE); vueAlternance(); });
  $('#alt-ailleurs').onclick = async () => { await Stock.ecrire('alt_ailleurs', !ailleursOuvert); vueAlternance(); };
  zone.querySelectorAll('.offre').forEach(b => b.onclick = async () => {
    const v = await Stock.lire('alt_vus', []); if (!v.includes(b.dataset.id)) { v.push(b.dataset.id); await Stock.ecrire('alt_vus', v.slice(-3000)); }
    b.querySelector('.pastille-new')?.remove();
    ouvrirLien(b.dataset.lien, true);   // dans Safari, où tu es déjà connecté à iziA
  });
  if ($('#tout-vu')) $('#tout-vu').onclick = async () => {
    const v = new Set(await Stock.lire('alt_vus', [])); izia.forEach(o => v.add(String(o.id)));
    await Stock.ecrire('alt_vus', [...v].slice(-3000)); vueAlternance();
  };
  $('#maj-alt').onclick = async e => { e.preventDefault(); try { await chargerAlternance(true); toast('Offres à jour ✓'); } catch (x) { toast(x.message, true); } vueAlternance(); };
}

// ------------------------------------------------------------------ MÉTÉO (Open-Meteo, modèle Météo-France)
const LIEUX_FAV = [
  {nom: 'Charly', lat: 45.6497, lon: 4.7944},
  {nom: 'Tassin-la-Demi-Lune', lat: 45.7640, lon: 4.7800},
  {nom: 'Lyon (ECAM)', lat: 45.7614, lon: 4.8240},
];
const METEO_CODES = {0: ['Ciel dégagé', '☀️', '🌙'], 1: ['Peu nuageux', '🌤️', '🌙'], 2: ['Partiellement nuageux', '⛅', '☁️'], 3: ['Couvert', '☁️', '☁️'],
  45: ['Brouillard', '🌫️'], 48: ['Brouillard givrant', '🌫️'], 51: ['Bruine légère', '🌦️', '🌧️'], 53: ['Bruine', '🌦️', '🌧️'], 55: ['Bruine forte', '🌧️'],
  56: ['Bruine verglaçante', '🌧️'], 57: ['Bruine verglaçante', '🌧️'], 61: ['Pluie faible', '🌦️', '🌧️'], 63: ['Pluie', '🌧️'], 65: ['Forte pluie', '🌧️'],
  66: ['Pluie verglaçante', '🌧️'], 67: ['Pluie verglaçante', '🌧️'], 71: ['Neige faible', '🌨️'], 73: ['Neige', '🌨️'], 75: ['Forte neige', '❄️'],
  77: ['Grains de neige', '🌨️'], 80: ['Averses', '🌦️', '🌧️'], 81: ['Averses', '🌧️'], 82: ['Fortes averses', '⛈️'], 85: ['Averses de neige', '🌨️'],
  86: ['Averses de neige', '❄️'], 95: ['Orage', '⛈️'], 96: ['Orage et grêle', '⛈️'], 99: ['Orage et grêle', '⛈️']};
const meteoTxt = c => (METEO_CODES[c] || ['—'])[0];
const meteoEmo = (c, jour = 1) => { const m = METEO_CODES[c] || ['', '🌡️']; return (!jour && m[2]) || m[1]; };
const deg = v => v == null ? '–' : Math.round(v) + '°';

async function lieuMeteo() { return await Stock.lire('meteo_lieu', LIEUX_FAV[2]); }

async function chargerMeteo(l, forcer) {
  const cle = `meteo_${l.lat.toFixed(3)}_${l.lon.toFixed(3)}`;
  const cache = await Stock.lire(cle, null);
  if (cache && !forcer && Date.now() - cache.t < 15 * 60e3) return cache.d;
  const base = {latitude: l.lat, longitude: l.lon, timezone: 'Europe/Paris', forecast_days: 8,
    current: 'temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m,wind_gusts_10m,relative_humidity_2m,precipitation',
    hourly: 'temperature_2m,precipitation_probability,precipitation,weather_code,is_day,wind_speed_10m',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max,wind_gusts_10m_max',
    minutely_15: 'precipitation', forecast_minutely_15: 12};
  let d = null;
  for (const modele of ['meteofrance_seamless', '']) {
    const q = new URLSearchParams(Object.assign({}, base, modele ? {models: modele} : {}));
    try { const r = await fetch('https://api.open-meteo.com/v1/forecast?' + q); if (r.ok) { d = await r.json(); break; } } catch (e) {}
  }
  if (!d) { if (cache) return cache.d; throw new Error('Météo indisponible (pas de connexion ?)'); }
  try {
    const r = await fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${l.lat}&longitude=${l.lon}&current=european_aqi&timezone=Europe%2FParis`);
    if (r.ok) d.air = (await r.json()).current?.european_aqi;
  } catch (e) {}
  await Stock.ecrire(cle, {t: Date.now(), d});
  return d;
}

function conseilsMeteo(d) {
  const out = [], h = d.hourly, now = new Date();
  const idx = h.time.map((t, i) => [new Date(t), i])
    .filter(([t]) => t.toDateString() === now.toDateString() && t >= new Date(now.getTime() - 3600e3) && t.getHours() <= 21);
  const pluie = idx.find(([, i]) => (h.precipitation_probability[i] ?? 0) >= 50 || (h.precipitation[i] ?? 0) >= 0.3);
  const code = d.daily.weather_code[0];
  if (pluie) out.push(['☔', pluie[0].getHours() <= now.getHours() ? 'Il pleut en ce moment → parapluie' : `Pluie vers ${pluie[0].getHours()} h → prends un parapluie`]);
  if ([71, 73, 75, 77, 85, 86].includes(code)) out.push(['❄️', 'Neige prévue → chaussures qui accrochent']);
  const ress = d.current.apparent_temperature;
  if (ress <= 1) out.push(['🧣', `${Math.round(ress)}° ressentis → grosse veste${ress <= 0 ? ', verglas possible' : ''}`]);
  else if (ress <= 8) out.push(['🧥', 'Frais → prends une veste']);
  if ((d.daily.wind_gusts_10m_max?.[0] ?? 0) >= 60) out.push(['💨', `Rafales jusqu'à ${Math.round(d.daily.wind_gusts_10m_max[0])} km/h`]);
  if ((d.daily.uv_index_max?.[0] ?? 0) >= 6) out.push(['😎', 'UV forts → lunettes et crème']);
  if (!out.length) out.push(['👍', 'Rien de spécial, bonne journée']);
  return out;
}

function pluieUneHeure(d) {
  const m = d.minutely_15; if (!m?.time) return null;
  const now = Date.now();
  const pts = m.time.map((t, i) => ({t: new Date(t), p: m.precipitation[i] ?? 0})).filter(x => x.t.getTime() >= now - 15 * 60e3).slice(0, 8);
  if (!pts.length) return null;
  const pleut = pts[0].p >= 0.1, idx = pts.findIndex(x => (x.p >= 0.1) !== pleut);
  const dans = idx < 0 ? null : Math.max(0, Math.round((pts[idx].t - now) / 60e3));
  const txt = pleut ? (dans == null ? 'Pluie pendant les 2 prochaines heures' : `Pluie, fin dans ${dans} min`)
    : (dans == null ? 'Pas de pluie dans les 2 prochaines heures' : `Pluie dans ${dans} min`);
  return {txt, pts, pleut: pleut || dans != null};
}

function fondMeteo(code, jour) {
  if (!jour) return 'linear-gradient(160deg,#0b1430,#1d2b5a)';
  if (code <= 1) return 'linear-gradient(160deg,#2f80ed,#56ccf2)';
  if (code <= 3 || code === 45 || code === 48) return 'linear-gradient(160deg,#5b6b82,#8fa1b8)';
  if (code >= 95) return 'linear-gradient(160deg,#2c2f4a,#5b4f7c)';
  if (code >= 71 && code <= 86 && ![80, 81, 82].includes(code)) return 'linear-gradient(160deg,#7f9cc0,#c9d8ea)';
  return 'linear-gradient(160deg,#3a5878,#5f7f9e)';
}

async function vueMeteo() {
  const zone = $('#vue');
  const l = await lieuMeteo();
  const favs = LIEUX_FAV.some(f => f.nom === l.nom) ? LIEUX_FAV : [...LIEUX_FAV, l];
  zone.innerHTML = `
    <div class="meteo-cherche"><input id="m-q" type="search" placeholder="Chercher une ville…" autocomplete="off" enterkeyhint="search"><div id="m-res" class="m-res" hidden></div></div>
    <div class="defile">${favs.map(f => `<button class="puce${f.nom === l.nom ? ' on' : ''}" data-lieu='${esc(JSON.stringify(f))}'>${esc(f.nom)}</button>`).join('')}</div>
    <div id="m-corps"><div class="vide">Chargement de la météo…</div></div>`;
  zone.querySelectorAll('[data-lieu]').forEach(b => b.onclick = async () => { await Stock.ecrire('meteo_lieu', JSON.parse(b.dataset.lieu)); vueMeteo(); });
  // recherche de ville
  let t;
  $('#m-q').oninput = () => { clearTimeout(t); t = setTimeout(async () => {
    const q = $('#m-q').value.trim(), res = $('#m-res');
    if (q.length < 2) { res.hidden = true; return; }
    try {
      const r = await (await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=8&language=fr`)).json();
      const villes = r.results || [];
      res.innerHTML = villes.length ? villes.map(v => `<button data-v='${esc(JSON.stringify({nom: v.name, lat: v.latitude, lon: v.longitude}))}'>
        <b>${esc(v.name)}</b><small>${esc([v.postcodes?.[0], v.admin2 || v.admin1, v.country].filter(Boolean).join(' · '))}</small></button>`).join('')
        : '<div class="vide" style="padding:12px">Aucune ville trouvée</div>';
      res.hidden = false;
      res.querySelectorAll('[data-v]').forEach(b => b.onclick = async () => { await Stock.ecrire('meteo_lieu', JSON.parse(b.dataset.v)); vueMeteo(); });
    } catch (e) { res.innerHTML = '<div class="vide" style="padding:12px">Pas de connexion</div>'; res.hidden = false; }
  }, 300); };
  let d;
  try { d = await chargerMeteo(l, false); }
  catch (e) { $('#m-corps').innerHTML = `<div class="carte vide">${esc(e.message)}</div>`; return; }
  const c = d.current, dy = d.daily, h = d.hourly;
  const now = new Date();
  const i0 = Math.max(0, h.time.findIndex(x => new Date(x) > new Date(now.getTime() - 3600e3)));
  const heures = h.time.slice(i0, i0 + 25).map((x, k) => ({t: new Date(x), i: i0 + k}));
  const p1 = pluieUneHeure(d);
  const tmin = Math.min(...dy.temperature_2m_min.slice(0, 7)), tmax = Math.max(...dy.temperature_2m_max.slice(0, 7));
  const hm = s => s ? new Date(s).toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'}) : '–';
  const aqi = d.air == null ? null : d.air <= 20 ? ['Très bonne', '#30d158'] : d.air <= 40 ? ['Bonne', '#30d158'] : d.air <= 60 ? ['Moyenne', '#ffd60a']
    : d.air <= 80 ? ['Médiocre', '#ff9f0a'] : ['Mauvaise', '#ff453a'];
  $('#m-corps').innerHTML = `
    <div class="m-hero" style="background:${fondMeteo(c.weather_code, c.is_day)}">
      <div class="m-lieu">${esc(l.nom)}</div>
      <div class="m-temp">${deg(c.temperature_2m)}</div>
      <div class="m-ciel">${meteoEmo(c.weather_code, c.is_day)} ${esc(meteoTxt(c.weather_code))}</div>
      <div class="m-minmax">Ressenti ${deg(c.apparent_temperature)} · ↓ ${deg(dy.temperature_2m_min[0])} ↑ ${deg(dy.temperature_2m_max[0])}</div>
    </div>
    <div class="carte m-conseils">${conseilsMeteo(d).map(([e, t]) => `<div><span>${e}</span>${esc(t)}</div>`).join('')}</div>
    ${p1 ? `<div class="carte m-pluie"><b>${p1.pleut ? '🌧️' : '🌂'} ${esc(p1.txt)}</b>
      <div class="m-barres">${p1.pts.map(x => `<span style="height:${Math.min(100, 8 + x.p * 40)}%" class="${x.p >= 0.1 ? 'on' : ''}"></span>`).join('')}</div>
      <div class="m-axe"><small>maint.</small><small>+1 h</small><small>+2 h</small></div></div>` : ''}
    <h2>Heure par heure</h2>
    <div class="rail">${heures.map(({t, i}, k) => `<div class="m-heure${k === 0 ? ' now' : ''}"><small>${k === 0 ? 'Maint.' : t.getHours() + ' h'}</small>
      <span class="e">${meteoEmo(h.weather_code[i], h.is_day[i])}</span><b>${deg(h.temperature_2m[i])}</b>
      <small class="pp">${(h.precipitation_probability[i] ?? 0) >= 20 ? '💧' + h.precipitation_probability[i] + '%' : '&nbsp;'}</small></div>`).join('')}</div>
    <h2>7 jours</h2>
    <div class="carte m-jours">${dy.time.slice(0, 7).map((j, k) => {
      const a = dy.temperature_2m_min[k], b = dy.temperature_2m_max[k];
      const g = (a - tmin) / Math.max(1, tmax - tmin) * 100, w = (b - a) / Math.max(1, tmax - tmin) * 100;
      return `<div class="m-jour"><span class="n">${k === 0 ? "Aujourd'hui" : new Date(j + 'T12:00').toLocaleDateString('fr-FR', {weekday: 'short', day: 'numeric'})}</span>
        <span class="e">${meteoEmo(dy.weather_code[k])}</span><span class="pp">${(dy.precipitation_probability_max[k] ?? 0) >= 20 ? dy.precipitation_probability_max[k] + '%' : ''}</span>
        <span class="mn">${deg(a)}</span><span class="tb"><i style="left:${g}%;width:${Math.max(4, w)}%"></i></span><span class="mx">${deg(b)}</span></div>`; }).join('')}</div>
    <h2>Détails</h2>
    <div class="m-details">
      <div class="carte"><small>💨 Vent</small><b>${Math.round(c.wind_speed_10m)} km/h</b><small>rafales ${Math.round(c.wind_gusts_10m)} km/h</small></div>
      <div class="carte"><small>☀️ UV max</small><b>${Math.round(dy.uv_index_max[0] ?? 0)}</b><small>${(dy.uv_index_max[0] ?? 0) >= 6 ? 'fort' : (dy.uv_index_max[0] ?? 0) >= 3 ? 'modéré' : 'faible'}</small></div>
      <div class="carte"><small>💧 Humidité</small><b>${Math.round(c.relative_humidity_2m)} %</b><small>&nbsp;</small></div>
      <div class="carte"><small>🌅 Soleil</small><b>${hm(dy.sunrise[0])}</b><small>coucher ${hm(dy.sunset[0])}</small></div>
      ${aqi ? `<div class="carte"><small>🌿 Air</small><b style="color:${aqi[1]}">${aqi[0]}</b><small>indice ${Math.round(d.air)}</small></div>` : ''}
    </div>
    <button class="btn plein" id="m-notif" style="margin-top:18px">🔔 Notification du matin</button>
    <p class="source">Prévisions Météo-France via Open-Meteo · ${esc(new Date().toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'}))} · <a href="#" id="m-maj">Actualiser</a></p>`;
  $('#m-notif').onclick = () => aller('#meteo-notif');
  $('#m-maj').onclick = async e => { e.preventDefault(); try { await chargerMeteo(l, true); } catch (x) { toast(x.message, true); } vueMeteo(); };
  requestAnimationFrame(() => zone.querySelector('.m-heure.now')?.scrollIntoView({inline: 'start', block: 'nearest'}));
}

// ---------- notification du matin (réglages lus par le robot Météo de jarvis-cine)
const METEO_CFG_DEFAUT = {lieu: LIEUX_FAV[2], cours: {actif: true, heure: '06:45', jours: [1, 2, 3, 4, 5]},
  weekend: {actif: false, heure: '09:30'}, vacances: [], speciaux: []};
async function ghCine(chemin, opts = {}) {
  const r = await reglages();
  if (!r.gh_cine) throw new Error('Ajoute le jeton GitHub (jarvis-cine) dans les Réglages');
  return fetch(`https://api.github.com/repos/${DEPOT_CINE}/contents/${chemin}`, Object.assign({cache: 'no-store'}, opts,
    {headers: Object.assign({Authorization: 'Bearer ' + r.gh_cine.trim(), Accept: 'application/vnd.github+json'}, opts.headers || {})}));
}
const b64utf8 = s => btoa(unescape(encodeURIComponent(s)));
const utf8b64 = s => decodeURIComponent(escape(atob(s.replace(/\s/g, ''))));
function regleMeteo(cfg, jour) {
  const iso = jour.toISOString ? dateLocale(jour) : jour;
  const dj = new Date(iso + 'T12:00').getDay() || 7;
  const s = (cfg.speciaux || []).find(x => x.date === iso); if (s) return s.actif ? [s.heure, 'jour spécial'] : null;
  const v = (cfg.vacances || []).find(x => x.du <= iso && iso <= x.au); if (v) return v.actif ? [v.heure, 'vacances'] : null;
  if (cfg.cours?.actif && (cfg.cours.jours || []).includes(dj)) return [cfg.cours.heure, 'jour de cours'];
  if (dj >= 6) return cfg.weekend?.actif ? [cfg.weekend.heure, 'week-end'] : null;
  return null;
}
function prochaineNotif(cfg) {
  const maint = new Date();
  for (let k = 0; k < 60; k++) {
    const j = new Date(maint.getTime() + k * 864e5), r = regleMeteo(cfg, j);
    if (!r) continue;
    const [hh, mm] = r[0].split(':').map(Number), quand = new Date(dateLocale(j) + 'T00:00'); quand.setHours(hh, mm);
    if (quand > maint) return `${k === 0 ? "Aujourd'hui" : k === 1 ? 'Demain' : quand.toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long'})} à ${r[0]} (${r[1]})`;
  }
  return 'Aucune dans les 60 prochains jours';
}
const AIDE_JETON = `<div class="carte aide-jeton"><b>🔑 Autoriser Jarvis à enregistrer (30 secondes)</b>
  <ol><li>Sur <b>github.com</b> : ta photo → <b>Settings</b> → <b>Developer settings</b> → <b>Personal access tokens</b> → <b>Fine-grained tokens</b>.</li>
  <li>Touche ton jeton de Jarvis (celui pour <b>jarvis-cine</b>).</li>
  <li>Dans <b>Repository permissions</b> → <b>Contents</b> : passe de <i>Read-only</i> à <b>Read and write</b>.</li>
  <li>En bas : <b>Update</b>. C'est tout : le jeton ne change pas, rien à recopier dans Jarvis.</li></ol></div>`;

async function vueMeteoNotif() {
  const zone = $('#vue');
  zone.innerHTML = '<div class="vide">Chargement de tes réglages…</div>';
  let cfg = JSON.parse(JSON.stringify(METEO_CFG_DEFAUT)), sha = null, erreur = null;
  try {
    const r = await ghCine('meteo_config.json?ref=main&t=' + Date.now());
    if (r.ok) { const j = await r.json(); sha = j.sha; cfg = Object.assign(cfg, JSON.parse(utf8b64(j.content))); }
    else if (r.status !== 404) erreur = r.status === 401 ? 'Jeton GitHub refusé ou expiré' : 'GitHub : erreur ' + r.status;
  } catch (e) { erreur = e.message; }
  const JOURS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
  const lieux = [...LIEUX_FAV]; const cur = await lieuMeteo();
  if (!lieux.some(x => x.nom === cur.nom)) lieux.push(cur);
  if (!lieux.some(x => x.nom === cfg.lieu.nom)) lieux.push(cfg.lieu);
  const ligne = (type, x, k) => `<div class="m-regle" data-type="${type}" data-k="${k}">
      ${type === 'vacances' ? `<input type="date" class="du" value="${esc(x.du || '')}"><span>→</span><input type="date" class="au" value="${esc(x.au || '')}">`
        : `<input type="date" class="date" value="${esc(x.date || '')}">`}
      <label class="mini"><input type="checkbox" class="actif" ${x.actif ? 'checked' : ''}> notif</label>
      <input type="time" class="heure" value="${esc(x.heure || '07:00')}" ${x.actif ? '' : 'disabled'}>
      <button class="suppr" aria-label="Supprimer">✕</button></div>`;
  const dessiner = () => {
    zone.innerHTML = `
      ${erreur ? `<div class="carte vide">${esc(erreur)}</div>` : ''}
      <div class="carte m-prochaine">🔔 Prochaine notification<br><b id="m-proch">${esc(prochaineNotif(cfg))}</b></div>
      <h2>Lieu</h2>
      <div class="defile">${lieux.map((x, k) => `<button class="puce${x.nom === cfg.lieu.nom ? ' on' : ''}" data-l="${k}">${esc(x.nom)}</button>`).join('')}</div>
      <h2>Jours de cours</h2>
      <div class="carte m-form">
        <label class="m-ligne"><span>Notification</span><input type="checkbox" id="c-actif" ${cfg.cours.actif ? 'checked' : ''}></label>
        <label class="m-ligne"><span>Heure</span><input type="time" id="c-heure" value="${esc(cfg.cours.heure)}"></label>
        <div class="m-jours-sel">${JOURS.map((j, k) => `<button class="${(cfg.cours.jours || []).includes(k + 1) ? 'on' : ''}" data-j="${k + 1}">${j}</button>`).join('')}</div>
      </div>
      <h2>Week-end</h2>
      <div class="carte m-form">
        <label class="m-ligne"><span>Notification</span><input type="checkbox" id="w-actif" ${cfg.weekend.actif ? 'checked' : ''}></label>
        <label class="m-ligne"><span>Heure</span><input type="time" id="w-heure" value="${esc(cfg.weekend.heure)}"></label>
      </div>
      <h2>Vacances</h2>
      <div class="carte m-form">${cfg.vacances.map((x, k) => ligne('vacances', x, k)).join('') || '<p class="note">Aucune période.</p>'}
        <button class="btn sec petit" id="add-vac">+ Ajouter des vacances</button></div>
      <h2>Jours spéciaux</h2>
      <div class="carte m-form"><p class="note" style="margin-top:0">Une heure différente (ou pas de notification) pour un jour précis : journée chargée, sortie, examen…</p>
        ${cfg.speciaux.map((x, k) => ligne('speciaux', x, k)).join('')}
        <button class="btn sec petit" id="add-spe">+ Ajouter un jour</button></div>
      <button class="btn plein" id="m-save" style="margin-top:18px">Enregistrer</button>
      <p class="note">Priorité : jour spécial, puis vacances, puis jours de cours (les jours cochés), puis week-end. La notification arrive sur ntfy, même Jarvis fermé.</p>
      <div id="m-aide"></div>
      <details class="carte"><summary>🔑 Le bouton Enregistrer ne marche pas ?</summary>${AIDE_JETON.replace('<div class="carte aide-jeton">', '<div class="aide-jeton">')}</details>`;
    const lire = () => {
      cfg.cours = {actif: $('#c-actif').checked, heure: $('#c-heure').value || '06:45',
        jours: [...zone.querySelectorAll('.m-jours-sel .on')].map(b => +b.dataset.j)};
      cfg.weekend = {actif: $('#w-actif').checked, heure: $('#w-heure').value || '09:30'};
      zone.querySelectorAll('.m-regle').forEach(r => {
        const x = cfg[r.dataset.type][+r.dataset.k];
        if (r.dataset.type === 'vacances') { x.du = r.querySelector('.du').value; x.au = r.querySelector('.au').value; }
        else x.date = r.querySelector('.date').value;
        x.actif = r.querySelector('.actif').checked; x.heure = r.querySelector('.heure').value;
      });
      $('#m-proch').textContent = prochaineNotif(cfg);
    };
    zone.oninput = zone.onchange = e => {
      if (e.target.classList.contains('actif')) e.target.closest('.m-regle').querySelector('.heure').disabled = !e.target.checked;
      lire();
    };
    zone.querySelectorAll('[data-l]').forEach(b => b.onclick = () => { lire(); cfg.lieu = lieux[+b.dataset.l]; dessiner(); });
    zone.querySelectorAll('[data-j]').forEach(b => b.onclick = () => { b.classList.toggle('on'); lire(); });
    zone.querySelectorAll('.suppr').forEach(b => b.onclick = () => { lire(); const r = b.closest('.m-regle'); cfg[r.dataset.type].splice(+r.dataset.k, 1); dessiner(); });
    $('#add-vac').onclick = () => { lire(); const a = dateLocale(); cfg.vacances.push({du: a, au: a, actif: false, heure: '10:00'}); dessiner(); };
    $('#add-spe').onclick = () => { lire(); cfg.speciaux.push({date: dateLocale(new Date(Date.now() + 864e5)), actif: true, heure: '06:00'}); dessiner(); };
    $('#m-save').onclick = async () => {
      lire();
      const mauvais = cfg.vacances.find(v => !v.du || !v.au || v.du > v.au) || cfg.speciaux.find(s => !s.date);
      if (mauvais) return toast('Une date est vide ou à l\'envers', true);
      const b = $('#m-save'); b.disabled = true; b.textContent = 'Enregistrement…';
      try {
        cfg.vacances.sort((x, y) => x.du < y.du ? -1 : 1); cfg.speciaux.sort((x, y) => x.date < y.date ? -1 : 1);
        const r = await ghCine('meteo_config.json', {method: 'PUT', headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(Object.assign({message: 'Météo : réglages de la notification', branch: 'main',
            content: b64utf8(JSON.stringify(cfg, null, 2))}, sha ? {sha} : {}))});
        if (r.status === 403 || r.status === 404) { $('#m-aide').innerHTML = AIDE_JETON; throw new Error("Ton jeton ne peut pas encore écrire : suis l'aide ci-dessous"); }
        if (r.status === 409 || r.status === 422) throw new Error('Réglages modifiés ailleurs : rouvre cet écran et recommence');
        if (!r.ok) throw new Error('GitHub : erreur ' + r.status);
        sha = (await r.json()).content.sha;
        toast('Notification enregistrée ✓');
      } catch (e) { toast(e.message, true); }
      b.disabled = false; b.textContent = 'Enregistrer';
    };
  };
  dessiner();
}

async function widgetMeteo() {
  const w = $('#w-meteo'); if (!w) return;
  try {
    const l = await lieuMeteo(), d = await chargerMeteo(l, false), c = d.current;
    w.style.background = fondMeteo(c.weather_code, c.is_day);
    w.innerHTML = `<span class="wm-e">${meteoEmo(c.weather_code, c.is_day)}</span>
      <span class="wm-t"><b>${deg(c.temperature_2m)}</b><small>${esc(l.nom)} · ↓${deg(d.daily.temperature_2m_min[0])} ↑${deg(d.daily.temperature_2m_max[0])}</small></span>
      <span class="wm-c">${esc(conseilsMeteo(d)[0].join(' '))}</span>`;
  } catch (e) { w.innerHTML = '<span class="wm-c">🌡️ Météo indisponible</span>'; }
}

// ------------------------------------------------------------------ MON PC (tableau de bord du PC portable, via Transfert Express)
let PC_ETEINDRE = 0;   // heure de la demande d'extinction (pour proposer « Annuler »)
const octets = n => n >= 1e12 ? (n / 1e12).toFixed(1) + ' To' : n >= 1e9 ? (n / 1e9).toFixed(1) + ' Go' : n >= 1e6 ? (n / 1e6).toFixed(0) + ' Mo' : Math.round(n / 1e3) + ' ko';
const debit = n => n >= 1e6 ? (n / 1e6).toFixed(1) + ' Mo/s' : n >= 1e3 ? Math.round(n / 1e3) + ' ko/s' : Math.round(n) + ' o/s';
function dureeDepuis(s) { const m = Math.floor(s / 60), h = Math.floor(m / 60), j = Math.floor(h / 24);
  return j ? `${j} j ${h % 24} h` : h ? `${h} h ${String(m % 60).padStart(2, '0')}` : `${m} min`; }
function jauge(pct, couleur, centre, sous) {
  const p = Math.max(0, Math.min(100, pct || 0)), c = 2 * Math.PI * 34;
  return `<svg class="jauge-ronde" viewBox="0 0 80 80"><circle cx="40" cy="40" r="34" class="fond-j"/>
    <circle cx="40" cy="40" r="34" stroke="${couleur}" stroke-dasharray="${c * p / 100} ${c}" transform="rotate(-90 40 40)"/>
    <text x="40" y="${sous ? 40 : 46}" text-anchor="middle" class="t1">${centre}</text>${sous ? `<text x="40" y="56" text-anchor="middle" class="t2">${sous}</text>` : ''}</svg>`;
}
const couleurPct = p => p >= 90 ? '#ff453a' : p >= 70 ? '#ff9f0a' : '#30d158';
function courbe(vals) {
  if (!vals || vals.length < 2) return '<div class="note" style="margin:6px 0 0">La courbe apparaît après quelques secondes.</div>';
  const w = 300, h = 54, pts = vals.map((v, i) => `${(i / (vals.length - 1) * w).toFixed(1)},${(h - v / 100 * h).toFixed(1)}`).join(' ');
  return `<svg class="courbe" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><polyline points="0,${h} ${pts} ${w},${h}" class="aire"/><polyline points="${pts}" class="ligne-c"/></svg>`;
}

async function vueMonPC() {
  const zone = $('#vue');
  zone.innerHTML = '<div class="vide">Connexion au PC…</div>';
  const ici = () => location.hash === '#monpc';
  const charger = async () => {
    let d;
    try {
      const r = await teFetch('/api/systeme', {timeout: 8000});
      d = await r.json();
      if (!ici()) return;   // on a quitté Mon PC pendant le chargement : ne rien réafficher
    } catch (e) {
      if (!ici()) return;
      const vieux = /Erreur 404/.test(e.message);
      zone.innerHTML = `<div class="carte pc-hs"><span class="point ko"></span><div><b>${vieux ? 'Transfert Express à mettre à jour' : 'PC injoignable'}</b>
        <small>${vieux ? 'Remplace le dossier Transfert Express par la version 2.4, puis relance-le.' : 'PC éteint, en veille, ou serveur Transfert Express arrêté.'}</small></div></div>
        <button class="btn sec plein" id="pc-re">Réessayer</button>`;
      $('#pc-re').onclick = vueMonPC;
      return;
    }
    if (d.erreur) { zone.innerHTML = `<div class="carte vide">${esc(d.erreur)}</div>`; return; }
    const b = d.batterie, g = d.gpu, c = d.cpu;
    const garderScroll = window.scrollY;
    zone.innerHTML = `
      <div class="carte pc-tete"><span class="point ok"></span><div><b>${esc(d.nom)}</b><small>${esc(d.systeme)} · allumé depuis ${dureeDepuis(d.maintenant - d.demarre)}</small></div></div>
      <div class="pc-jauges">
        <div class="carte">${jauge(c.pct, couleurPct(c.pct), Math.round(c.pct) + '%')}<b>Processeur</b><small>${c.coeurs} cœurs${c.freq ? ' · ' + (c.freq / 1000).toFixed(1) + ' GHz' : ''}${c.temp != null ? ' · ' + c.temp + '°' : ''}</small></div>
        <div class="carte">${jauge(d.ram.pct, couleurPct(d.ram.pct), Math.round(d.ram.pct) + '%')}<b>Mémoire</b><small>${octets(d.ram.utilise)} / ${octets(d.ram.total)}</small></div>
        ${b ? `<div class="carte">${jauge(b.pct, b.pct <= 20 ? '#ff453a' : b.pct <= 40 ? '#ff9f0a' : '#30d158', b.pct + '%', b.secteur ? '⚡' : '')}<b>Batterie</b>
          <small>${b.secteur ? (b.pct >= 99 ? 'Chargée' : 'En charge') : b.reste_min != null ? 'Reste ' + dureeDepuis(b.reste_min * 60) : 'Sur batterie'}</small></div>` : ''}
        ${g ? `<div class="carte">${jauge(g.util, couleurPct(g.util), Math.round(g.util) + '%', g.temp + '°')}<b>Carte graphique</b><small>${esc(g.nom.replace(/NVIDIA GeForce /, ''))}</small></div>` : ''}
      </div>
      <div class="carte"><div class="pc-titre"><b>Processeur · 5 dernières minutes</b><small>${Math.round(c.pct)} %</small></div>${courbe(c.histo)}</div>
      <h2>Disques</h2>
      <div class="carte">${d.disques.map(x => `<div class="pc-disque"><div class="pc-titre"><b>${esc(x.nom)}</b><small>${octets(x.libre)} libres sur ${octets(x.total)}</small></div>
        <div class="pc-barre"><i style="width:${x.pct}%;background:${couleurPct(x.pct)}"></i></div></div>`).join('')}</div>
      <h2>Réseau</h2>
      <div class="carte pc-reseau">
        <div><small>Connexion</small><b>${d.reseau.wifi ? '📶 ' + esc(d.reseau.wifi) : '🔌 Câble ou autre'}</b></div>
        <div><small>Adresse locale</small><b>${esc(d.reseau.ip || '—')}</b></div>
        <div><small>↓ Réception</small><b>${debit(d.reseau.descendant)}</b></div>
        <div><small>↑ Envoi</small><b>${debit(d.reseau.montant)}</b></div>
      </div>
      <h2>Programmes qui consomment le plus</h2>
      <div class="liste">${d.programmes.map(p => `<div class="rangee"><span class="txt"><span>${esc(p.nom)}<small>${octets(p.ram)} de mémoire</small></span>
        <span class="pc-cpu" style="color:${couleurPct(p.cpu * 2)}">${p.cpu.toFixed(1)} %</span></span></div>`).join('')}</div>
      <h2>Actions à distance</h2>
      <div class="pc-actions">
        <button class="btn sec" data-a="verrouiller">🔒 Verrouiller</button>
        <button class="btn sec" data-a="veille">💤 Veille</button>
        <button class="btn danger" data-a="eteindre">⏻ Éteindre</button>
      </div>
      ${Date.now() - PC_ETEINDRE < 70e3 ? '<button class="btn plein" data-a="annuler" style="margin-top:8px">✋ Annuler l\'extinction</button>' : '<button class="lien" data-a="annuler">Annuler une extinction en cours</button>'}
      <p class="note">${d.alertes_ntfy ? '🔔 Alertes ntfy activées : batterie sous 20 %, disque plein à 90 %, processeur à 100 % pendant 5 min.'
        : '🔕 Alertes ntfy désactivées : dans le config.json de Transfert Express, mets ton sujet ntfy dans "ntfy", puis relance le serveur.'}</p>
      <p class="source">Actualisé toutes les 5 secondes · ${new Date().toLocaleTimeString('fr-FR')}</p>`;
    window.scrollTo(0, garderScroll);
    zone.querySelectorAll('[data-a]').forEach(bt => bt.onclick = () => actionPC(bt.dataset.a));
  };
  await charger();
  if (!ici()) return;
  clearInterval(minuteur);
  minuteur = setInterval(() => { if (!ici()) { clearInterval(minuteur); return; } if (!document.hidden) charger(); }, 5000);
}

async function actionPC(nom) {
  const textes = {verrouiller: ['Verrouiller la session du PC ?', 'Verrouiller'], veille: ['Mettre le PC en veille ?', 'Mettre en veille'],
    eteindre: ['Éteindre le PC ? Il s\'éteindra dans 60 secondes (tu pourras annuler).', 'Éteindre'], annuler: null};
  if (textes[nom] && !confirm(textes[nom][0])) return;
  const c = await te();
  try {
    const r = await fetch(c.base + '/api/action', {method: 'POST', headers: {'X-Cle': c.cle, 'Content-Type': 'application/json'}, body: JSON.stringify({action: nom})});
    const j = await r.json().catch(() => ({}));
    if (r.status === 404) throw new Error('Mets à jour Transfert Express (version 2.4)');
    if (!r.ok || !j.ok) throw new Error(j.message || j.erreur || 'Erreur ' + r.status);
    if (nom === 'eteindre') PC_ETEINDRE = Date.now();
    if (nom === 'annuler') PC_ETEINDRE = 0;
    toast(j.message + ' ✓');
  } catch (e) { toast(e.message === 'Load failed' || e.message === 'Failed to fetch' ? 'PC injoignable' : e.message, true); }
  if (location.hash === '#monpc') vueMonPC();
}

// ------------------------------------------------------------------ FICHIERS (mini cloud : iPhone + PC)
function ongletsFichiers(actif) {
  return `<div class="onglets"><button class="onglet${actif === 'iphone' ? ' actif' : ''}" onclick="aller('#fichiers')">📱 Sur l'iPhone</button>
    <button class="onglet${actif === 'pc' ? ' actif' : ''}" onclick="aller('#pc')">🖥 Sur le PC</button></div>`;
}
function iconeFichier(nom, dossier) {
  return dossier ? '📁' : /\.(jpe?g|png|heic|gif|webp)$/i.test(nom) ? '🖼' : /\.pdf$/i.test(nom) ? '📕'
    : /\.(mp4|mov|m4v)$/i.test(nom) ? '🎞' : /\.(mp3|m4a|wav)$/i.test(nom) ? '🎵' : /\.(py|js|html|css|json|ipynb)$/i.test(nom) ? '🧩' : '📄';
}
async function partagerBlob(blob, nom) {
  const data = await blobVersBase64(blob);
  const res = await Filesystem.writeFile({path: 'partage/' + nom, data, directory: 'CACHE', recursive: true});
  await Share.share({url: res.uri, title: nom});
}

async function vueFichiers(sous) {
  const dossier = sous ? decodeURIComponent(sous) : '';
  if (!Filesystem) { $('#vue').innerHTML = ongletsFichiers('iphone') + '<div class="carte vide">Disponible dans l\'app sur l\'iPhone.</div>'; return; }
  let entrees = [];
  try { entrees = (await Filesystem.readdir({path: dossier || '', directory: 'DOCUMENTS'})).files; } catch (e) {}
  entrees = entrees.filter(e => !e.name.startsWith('.')).sort((a, b) => (a.type === 'directory' ? 0 : 1) - (b.type === 'directory' ? 0 : 1) || a.name.localeCompare(b.name));
  $('#vue').innerHTML = ongletsFichiers('iphone') + `
    <div class="note" style="margin:0 4px 12px">Aussi dans l'app <b>Fichiers</b> › Sur mon iPhone › Jarvis.${dossier ? '<br>📁 ' + esc(dossier) : ''}</div>
    <label class="btn plein" style="display:block;text-align:center;margin-bottom:12px">＋ Ajouter des fichiers<input id="aj" type="file" multiple hidden></label>
    <div class="carte" id="lf">${entrees.length ? entrees.map((e, i) => `
      <div class="el"><div class="vign">${iconeFichier(e.name, e.type === 'directory')}</div>
      <div class="info"><b>${esc(e.name)}</b><small>${e.type === 'directory' ? 'Dossier' : taille(e.size || 0) + (e.mtime ? ' · ' + quand(e.mtime) : '')}</small>
      <div class="act">${e.type === 'directory' ? `<button class="btn petit" data-i="${i}" data-a="ouvrir">Ouvrir</button>`
        : `<button class="btn petit" data-i="${i}" data-a="partager">Ouvrir / Partager</button><button class="btn sec petit" data-i="${i}" data-a="pc">→ PC</button>`}
        <button class="btn sec petit" data-i="${i}" data-a="suppr">✕</button></div></div></div>`).join('')
      : '<div class="vide">Aucun fichier.<br>Garde un fichier reçu, ou ajoute-en ici.</div>'}</div>`;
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
        if (!confirm('Supprimer « ' + e.name + ' » de l\'iPhone ?')) return;
        e.type === 'directory' ? await Filesystem.rmdir({path: chemin(e.name), directory: 'DOCUMENTS', recursive: true})
          : await Filesystem.deleteFile({path: chemin(e.name), directory: 'DOCUMENTS'});
        vueFichiers(sous);
      } else if (b.dataset.a === 'pc') {
        b.disabled = true; b.textContent = 'Envoi…';
        const r = await Filesystem.readFile({path: chemin(e.name), directory: 'DOCUMENTS'});
        const bin = Uint8Array.from(atob(r.data), c => c.charCodeAt(0));
        await envoyerCloud(new Blob([bin]), e.name, '');
        toast('Copié dans le cloud du PC ✓'); b.disabled = false; b.textContent = '→ PC';
      }
    } catch (err) { if (!/cancel/i.test(err.message || '')) toast(err.message || 'Erreur', true); b.disabled = false; }
  });
}

function envoyerCloud(blob, nom, dossier, prog) {
  return new Promise(async (ok, ko) => {
    const c = await te();
    if (blob.size > 100 * 1048576 && c.base.startsWith('https')) return ko(new Error('Plus de 100 Mo : passe par le Wi-Fi de la maison'));
    const x = new XMLHttpRequest();
    x.open('POST', c.base + '/api/cloud/upload?chemin=' + encodeURIComponent(dossier || ''));
    x.setRequestHeader('X-Cle', c.cle);
    x.setRequestHeader('Content-Type', 'application/octet-stream');
    x.setRequestHeader('X-Nom', encodeURIComponent(nom));
    if (prog) x.upload.onprogress = ev => { if (ev.lengthComputable) prog(ev.loaded / ev.total); };
    x.onload = () => x.status === 200 ? ok() : ko(new Error(x.status === 401 ? 'Clé refusée' : 'Erreur ' + x.status));
    x.onerror = () => ko(new Error('PC injoignable (allumé ? serveur lancé ?)'));
    x.send(blob);
  });
}

async function vuePC(sous) {
  const dossier = sous ? decodeURIComponent(sous) : '';
  $('#vue').innerHTML = ongletsFichiers('pc') + '<div class="vide">Connexion au PC…</div>';
  let d;
  try { d = await (await teFetch('/api/cloud/list?chemin=' + encodeURIComponent(dossier))).json(); }
  catch (e) {
    $('#vue').innerHTML = ongletsFichiers('pc') + `<div class="carte vide">${esc(e.message)}<br><br><button class="btn sec petit" onclick="aller('#reglages')">Vérifier les réglages</button></div>`;
    return;
  }
  const parent = dossier.includes('/') ? dossier.slice(0, dossier.lastIndexOf('/')) : '';
  const c = await te();
  const elts = [...d.dossiers.map(x => Object.assign({dossier: true}, x)), ...d.fichiers];
  $('#vue').innerHTML = ongletsFichiers('pc') + `
    <div class="statut"><span class="point ok"></span>🖥 ${esc(d.racine)}${dossier ? ' / ' + esc(dossier) : ''}</div>
    <div class="ligne" style="margin-bottom:12px">
      ${dossier ? `<button class="btn sec petit" id="haut">⬆ Remonter</button>` : ''}
      <label class="btn petit" style="flex:1;text-align:center">＋ Envoyer ici<input id="aj" type="file" multiple hidden></label>
      <button class="btn sec petit" id="nd">📁 Nouveau dossier</button>
    </div>
    <div class="barre-prog" id="prog"><i></i></div>
    <div class="carte" id="lf">${elts.length ? elts.map((e, i) => {
      const url = `${c.base}/api/cloud/file?chemin=${encodeURIComponent((dossier ? dossier + '/' : '') + e.nom)}&cle=${encodeURIComponent(c.cle)}`;
      const vign = !e.dossier && (e.mime || '').startsWith('image/') ? `<img class="vign" src="${url}" loading="lazy" alt="">` : `<div class="vign">${iconeFichier(e.nom, e.dossier)}</div>`;
      return `<div class="el">${vign}<div class="info"><b>${esc(e.nom)}</b><small>${e.dossier ? 'Dossier' : taille(e.taille)} · ${quand(e.date)}</small>
      <div class="act">${e.dossier ? `<button class="btn petit" data-i="${i}" data-a="ouvrir">Ouvrir</button>`
        : `<button class="btn petit" data-i="${i}" data-a="partager">Ouvrir / Partager</button><button class="btn sec petit" data-i="${i}" data-a="garder">→ iPhone</button>`}
        <button class="btn sec petit" data-i="${i}" data-a="suppr">✕</button></div></div></div>`;
    }).join('') : '<div class="vide">Dossier vide.</div>'}</div>
    <p class="note" style="margin:8px 4px">Les éléments supprimés vont dans la « .Corbeille Jarvis » du PC : rien n'est perdu.</p>`;
  const chemin = n => (dossier ? dossier + '/' : '') + n;
  if ($('#haut')) $('#haut').onclick = () => aller('#pc/' + encodeURIComponent(parent));
  $('#nd').onclick = async () => {
    const n = prompt('Nom du nouveau dossier'); if (!n || !n.trim()) return;
    try { await teFetch(`/api/cloud/mkdir?chemin=${encodeURIComponent(dossier)}&nom=${encodeURIComponent(n.trim())}`, {method: 'POST'}); vuePC(sous); }
    catch (e) { toast(e.message, true); }
  };
  $('#aj').onchange = async ev => {
    const fs = [...ev.target.files]; const p = $('#prog'); p.style.display = 'block';
    try { for (const f of fs) await envoyerCloud(f, f.name, dossier, r => p.firstElementChild.style.width = (r * 100) + '%');
      toast('Envoyé sur le PC ✓'); } catch (e) { toast(e.message, true); }
    vuePC(sous);
  };
  $('#lf').querySelectorAll('[data-a]').forEach(b => b.onclick = async () => {
    const e = elts[+b.dataset.i];
    try {
      if (b.dataset.a === 'ouvrir') return aller('#pc/' + encodeURIComponent(chemin(e.nom)));
      if (b.dataset.a === 'suppr') {
        if (!confirm('Mettre « ' + e.nom + ' » à la corbeille du PC ?')) return;
        await teFetch('/api/cloud/item?chemin=' + encodeURIComponent(chemin(e.nom)), {method: 'DELETE'}); return vuePC(sous);
      }
      b.disabled = true; const t = b.textContent; b.textContent = 'Téléchargement…';
      const blob = await (await teFetch('/api/cloud/file?chemin=' + encodeURIComponent(chemin(e.nom)), {timeout: 180000})).blob();
      b.disabled = false; b.textContent = t;
      if (!Filesystem) { const l = document.createElement('a'); l.href = URL.createObjectURL(blob); l.download = e.nom; l.click(); return; }
      if (b.dataset.a === 'garder') {
        await Filesystem.writeFile({path: 'Du PC/' + e.nom, data: await blobVersBase64(blob), directory: 'DOCUMENTS', recursive: true});
        toast('Copié sur l\'iPhone (Fichiers › Jarvis › Du PC) ✓');
      } else await partagerBlob(blob, e.nom);
    } catch (err) { if (!/cancel/i.test(err.message || '')) toast(err.message || 'Erreur', true); b.disabled = false; }
  });
}

// ------------------------------------------------------------------ CODE (VS Code sur l'iPhone via les tunnels de VS Code)
// Ouvre une page en plein écran DANS Jarvis : pas de barre d'adresse, pas de Safari, juste « Jarvis » pour revenir.
async function ouvrirPleinEcran(url) {
  if (!InAppBrowser) return ouvrirLien(url);
  try {
    await InAppBrowser.openInWebView({url, options: {
      showURL: false, showToolbar: true, closeButtonText: '‹ Jarvis', toolbarPosition: 0 /* haut */,
      showNavigationButtons: false, leftToRight: false, clearCache: false, clearSessionCache: false,
      mediaPlaybackRequiresUserAction: false, customWebViewUserAgent: null,
      android: {allowZoom: false, hardwareBack: true, pauseMedia: true, isIsolated: false},
      iOS: {allowOverScroll: false, enableViewportScale: false, allowInLineMediaPlayback: true,
            surpressIncrementalRendering: false, viewStyle: 2 /* plein écran */, animationEffect: 2,
            allowsBackForwardNavigationGestures: true}}});
  } catch (e) { toast('Ouverture plein écran impossible : ouverture classique', true); ouvrirLien(url); }
}

async function vueCode() {
  const r = await reglages();
  const t = r.code_tunnel.trim();
  $('#vue').innerHTML = `
    <div class="carte">
      <button class="btn plein" id="vsc" ${t ? '' : 'disabled'}>💻 Ouvrir VS Code de mon PC</button>
      <p class="note" style="margin:10px 2px 0">${t ? `Tunnel : <b>${esc(t)}</b>. Connexion avec ton compte GitHub : personne d'autre ne peut entrer. Le PC doit être allumé.`
        : 'Indique d\'abord le nom de ton tunnel dans les Réglages (étapes ci-dessous).'}</p>
    </div>
    <div class="carte">
      <button class="btn sec plein" id="ghd" style="margin-bottom:8px">✏️ Modifier Jarvis dans github.dev</button>
      <button class="btn sec plein" id="gh">🐙 Mes dépôts GitHub</button>
      <p class="note" style="margin:10px 2px 0">github.dev marche même PC éteint : idéal pour une petite correction. Chaque modification de Jarvis fabrique une nouvelle IPA.</p>
    </div>
    <h2>Activer une fois sur le PC</h2>
    <div class="carte note" style="line-height:1.6">
      1. Ouvre <b>VS Code</b> sur le PC.<br>
      2. En bas à gauche, clique sur l'icône <b>Comptes</b> (le bonhomme) → <b>Activer l'accès au tunnel distant</b> (Turn on Remote Tunnel Access).<br>
      3. Choisis <b>Installer en tant que service</b> : il tournera même VS Code fermé, à chaque démarrage.<br>
      4. Connecte-toi avec <b>GitHub</b> (Toto-240).<br>
      5. Donne un nom à la machine (ex. <b>pc-tom</b>) et mets ce nom dans Jarvis › Réglages › Code.
    </div>`;
  // VS Code a besoin du vrai moteur Safari (service workers) : fenêtre Safari intégrée à Jarvis, en plein écran
  const ouvrir = u => ouvrirLien(u);
  if (t) $('#vsc').onclick = () => ouvrir('https://vscode.dev/tunnel/' + encodeURIComponent(t));
  $('#ghd').onclick = () => ouvrir('https://github.dev/Toto-240/jarvis');
  $('#gh').onclick = () => ouvrirLien('https://github.com/Toto-240?tab=repositories');
}

// ------------------------------------------------------------------ MON SITE (tom-paret.com)
const SITE = 'https://tom-paret.com';
const PAGES_SITE = [
  {groupe: 'Public', note: 'Ce que tout le monde voit.', pages: [
    {nom: 'Portfolio', desc: 'Ma page d\'accueil', url: SITE + '/', coul: '#007aff', ico: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"/>'},
    {nom: 'PyQuest', desc: 'S\'entraîner en Python', url: SITE + '/pyquest/', coul: '#ffcc00', ico: '<path d="M9 4C7 4 6 5 6 7v2c0 1.5-1 2.5-2 3 1 .5 2 1.5 2 3v2c0 2 1 3 3 3M15 4c2 0 3 1 3 3v2c0 1.5 1 2.5 2 3-1 .5-2 1.5-2 3v2c0 2-1 3-3 3"/>'}]},
  {groupe: 'QG privé', note: 'Protégé par Cloudflare : connexion avec tom.paret@ecam.fr, valable 4 h.', pages: [
    {nom: 'QG', desc: 'Toutes mes tuiles', url: SITE + '/admin/', coul: '#636366', ico: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>'},
    {nom: 'ElecQuest', desc: 'Réviser le DS de génie électrique', url: SITE + '/admin/elec/', coul: '#ff9500', ico: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>'},
    {nom: 'LinuxQuest', desc: 'S\'entraîner au shell Linux', url: SITE + '/admin/linux/', coul: '#30b0c7', ico: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M12 15h5"/>'}]},
  {groupe: 'Gestion', note: '', pages: [
    {nom: 'Cloudflare', desc: 'Mise en ligne, Access, tunnel', url: 'https://dash.cloudflare.com/', coul: '#f38020', ico: '<path d="M7 18h11a4 4 0 0 0 .5-8A6 6 0 0 0 7 9a4.5 4.5 0 0 0 0 9z"/>'},
    {nom: 'Amen', desc: 'Nom de domaine (expire le 07/12/2027)', url: 'https://www.amen.fr/', coul: '#8e8e93', ico: '<path d="M4 7h16M4 12h16M4 17h10"/>'}]},
];
async function vueSite() {
  $('#vue').innerHTML = `
    <div class="carte" style="display:flex;align-items:center;gap:14px;padding:16px">
      <span class="ico" style="width:56px;height:56px;border-radius:14px;background:#0b1020;display:flex;align-items:center;justify-content:center;flex:none;
        font:800 20px/1 -apple-system,system-ui;color:#7df9ff;letter-spacing:.5px">TP<span style="color:#c084fc">_</span></span>
      <div style="flex:1;min-width:0"><b style="font-size:20px">tom-paret.com</b>
        <div class="statut" style="margin:4px 0 0"><span class="point" id="site-pt"></span><span id="site-etat">Vérification…</span></div></div>
      <button class="btn petit" id="site-ouvrir">Ouvrir</button>
    </div>
    ${PAGES_SITE.map(g => `<h2>${esc(g.groupe)}</h2><div class="liste">${g.pages.map((p, i) => `
      <button class="rangee" data-url="${esc(p.url)}"><span class="ico" style="background:${p.coul}">${SVG(p.ico)}</span>
        <span class="txt"><span>${esc(p.nom)}<small>${esc(p.desc)}</small></span><i class="chevron"></i></span></button>`).join('')}</div>
      ${g.note ? `<p class="note" style="margin:7px 16px 0">${esc(g.note)}</p>` : ''}`).join('')}
    <p class="source">Les pages s'ouvrent dans Jarvis. Tes modifications du site se font toujours depuis le dossier Cloudfare du PC.</p>`;
  $('#site-ouvrir').onclick = () => ouvrirLien(SITE + '/');
  document.querySelectorAll('[data-url]').forEach(b => b.onclick = () => ouvrirLien(b.dataset.url));
  try {
    const ctrl = new AbortController(); setTimeout(() => ctrl.abort(), 7000);
    const t0 = performance.now();
    await fetch(SITE + '/robots.txt', {mode: 'no-cors', cache: 'no-store', signal: ctrl.signal});
    $('#site-pt').className = 'point ok'; $('#site-etat').textContent = `En ligne · ${Math.round(performance.now() - t0)} ms`;
  } catch (e) { $('#site-pt').className = 'point ko'; $('#site-etat').textContent = 'Injoignable (pas d\'Internet ?)'; }
}

// ------------------------------------------------------------------ MES APPS (IPA publiées sur GitHub)
function compareVersions(a, b) {
  const pa = String(a).replace(/^v/, '').split('.').map(n => parseInt(n) || 0), pb = String(b).replace(/^v/, '').split('.').map(n => parseInt(n) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0); }
  return 0;
}
async function derniereIpa(depot) {
  let r;
  try { r = await fetch(`https://api.github.com/repos/${depot}/releases?per_page=10`, {headers: {Accept: 'application/vnd.github+json'}}); }
  catch (e) { throw new Error('Pas de connexion Internet'); }
  if (r.status === 404) throw new Error('Dépôt introuvable ou privé');
  if (r.status === 403) throw new Error('GitHub : trop de vérifications, réessaie dans 1 h');
  if (!r.ok) throw new Error('GitHub : erreur ' + r.status);
  for (const rel of await r.json()) {
    const a = (rel.assets || []).find(x => /\.ipa$/i.test(x.name));
    if (a && !rel.draft) return {tag: rel.tag_name, nom: rel.name || rel.tag_name, date: rel.published_at, url: a.browser_download_url, taille: a.size, page: rel.html_url};
  }
  return null;
}
async function verifierMiseAJour(forcer) {
  const cache = await Stock.lire('maj_cache', null);
  let info = cache && !forcer && Date.now() - cache.t < 6 * 3600e3 ? cache.info : null;
  if (!info) { info = await derniereIpa('Toto-240/jarvis'); await Stock.ecrire('maj_cache', {t: Date.now(), info}); }
  if (!info) return null;
  const v = info.tag.replace(/^v/, '');
  return compareVersions(v, VERSION) > 0 ? v : null;
}
async function vueApps() {
  const r = await reglages();
  const depots = r.depots.split(/[,\s]+/).map(x => x.trim()).filter(x => /^[\w.-]+\/[\w.-]+$/.test(x));
  $('#vue').innerHTML = `<div class="note" style="margin:0 4px 12px">Jarvis installé : <b>${esc(VERSION)}</b>. Les dépôts suivis se changent dans les Réglages.</div><div id="apps"></div>
    <div class="carte note" style="line-height:1.55"><b>Installer une IPA</b><br>
    • Avec <b>SideStore</b> : bouton « Installer avec SideStore » (installe et met à jour directement sur l'iPhone).<br>
    • Avec <b>iloader / Sideloadly</b> : télécharge l'IPA sur le PC, puis installe-la depuis le PC.<br>
    Compte Apple gratuit : 3 apps maximum en même temps, à rafraîchir tous les 7 jours.</div>`;
  const zone = $('#apps');
  for (const d of depots) {
    const div = document.createElement('div'); div.className = 'carte'; div.innerHTML = `<b>${esc(d.split('/')[1])}</b><div class="note">Vérification…</div>`; zone.appendChild(div);
    try {
      const i = await derniereIpa(d);
      if (!i) { div.innerHTML = `<b>${esc(d.split('/')[1])}</b><div class="note">Aucune IPA publiée pour l'instant.</div>`; continue; }
      const estJarvis = /\/jarvis$/i.test(d);
      const etat = estJarvis ? (compareVersions(i.tag, VERSION) > 0 ? `<span style="color:var(--alerte)">🆕 Mise à jour disponible</span>` : `<span style="color:var(--ok)">✓ À jour</span>`) : '';
      div.innerHTML = `<div class="ligne" style="justify-content:space-between"><b style="font-size:17px">${esc(d.split('/')[1])}</b>${etat}</div>
        <div class="meta">${esc(i.nom)} · ${new Date(i.date).toLocaleDateString('fr-FR', {day: 'numeric', month: 'short', year: 'numeric'})} · ${taille(i.taille)}</div>
        <div class="ligne" style="margin-top:10px">
          <button class="btn petit" data-u="${esc('sidestore://install?url=' + encodeURIComponent(i.url))}">Installer avec SideStore</button>
          <button class="btn sec petit" data-u="${esc(i.url)}">Télécharger l'IPA</button>
          <button class="btn sec petit" data-u="${esc(i.page)}">Notes</button></div>`;
      div.querySelectorAll('[data-u]').forEach(b => b.onclick = () => ouvrirLien(b.dataset.u, /\.ipa$|^sidestore:/.test(b.dataset.u)));
    } catch (e) { div.innerHTML = `<b>${esc(d.split('/')[1])}</b><div class="note">${esc(e.message)}</div>`; }
  }
}

// Remet à jour les films de « Ma liste » (date de sortie FR, titre, affiche) depuis TMDB.
// Au plus une fois toutes les 6 h ; renvoie le nombre de dates qui ont changé.
async function rafraichirListeCine(forcer) {
  const r = await reglages(); if (!r.tmdb) return 0;
  const der = await Stock.lire('cine_maj', 0);
  if (!forcer && Date.now() - der < 6 * 3600e3) return 0;
  const liste = await Stock.lire('cine_liste', []); if (!liste.length) return 0;
  let changes = 0;
  for (const f of liste) {
    try {
      const d = await tmdb('/movie/' + f.id, {append_to_response: 'release_dates'});
      const fr = (d.release_dates?.results || []).find(x => x.iso_3166_1 === 'FR');
      const s = fr?.release_dates?.find(x => x.type === 3) || fr?.release_dates?.[0];
      const date = s ? s.release_date.slice(0, 10) : (d.release_date || f.date);
      if (date && date !== f.date) { f.ancienne_date = f.date; f.date = date; f.reporte = true; changes++; }
      if (d.title) f.titre = d.title;
      if (d.poster_path) f.affiche = d.poster_path;
    } catch (e) { if (/Internet|Jeton/.test(e.message)) break; }
  }
  await Stock.ecrire('cine_liste', liste);
  await Stock.ecrire('cine_maj', Date.now());
  if (changes) planifierNotifsCine(false);
  return changes;
}

// ------------------------------------------------------------------ NOTIFICATIONS (sorties ciné, sans serveur)
// ---------- interrupteurs de toutes les notifications (Réglages › Notifications)
const NOTIFS_IPHONE = [
  ['cine', '🎬 Sorties de films', 'Films de ta liste : la veille à 19 h et le jour J à 9 h'],
  ['repas', '🍲 Repas', 'Décongélation et rappels du planning'],
  ['notes', '📝 Notes', 'Rappels des notes importantes'],
  ['trajets', '🚌 Trajets', '« Pars dans 5 min »'],
  ['focus', '⏱ Focus', 'Fin de séance et de pause'],
  ['culture', '🧠 Culture G', 'Rappel du fait du jour (heure réglée dans Culture G)'],
  ['anniv', '🎂 Anniversaires', 'Le jour J à 9 h'],
  ['journal', '📔 Ma journée', 'Rappel du soir pour noter ta journée (heure réglée dans Ma journée)'],
];
const NOTIFS_ROBOTS = [
  ['alternance', '💼 Offres d\'alternance iziA', 'Les nouvelles offres (la demande de code iziA reste toujours active)'],
  ['actu', '🚨 Actu cyber', 'Failles graves'],
  ['meteo', '🌦 Météo du matin', 'Heure réglée dans Météo'],
  ['trafic', '🚧 Trafic TCL', 'Perturbations sur tes lignes'],
];
async function notifOk(cle) {
  const m = await Stock.lire('notifs_on', {});
  if (cle in m) return !!m[cle];
  if (cle === 'cine') return !!(await reglages()).notifs_cine;
  return true;
}
async function replanifierTout() {
  planifierNotifsCine(false); rPlanifier(false); nPlanifier(false); tPlanifier(false);
  try { const f = await fAvancer(); fPlanifier(f.e, f.c); } catch (e) {}
  const h = await Stock.lire('cg_rappel', null); cgPlanifier(h || null);
  const hj = await Stock.lire('journal_rappel', null); joPlanifier(hj || null);
  anPlanifier();
}
// toucher une notification qui a une route (ex. rappel de Ma journée) ouvre le bon écran
try { if (LocalNotifications) LocalNotifications.addListener('localNotificationActionPerformed', a => { const r = a && a.notification && a.notification.extra && a.notification.extra.route; if (r) aller(r); }); } catch (e) {}

// interrupteurs dans Réglages : iPhone (tout de suite) et robots (fichier notifs.json du dépôt jarvis-cine)
function brancherNotifs() {
  document.querySelectorAll('[data-nt]').forEach(c => c.onchange = async () => {
    const m = await Stock.lire('notifs_on', {}); m[c.dataset.nt] = c.checked; await Stock.ecrire('notifs_on', m);
    await replanifierTout();
    const n = NOTIFS_IPHONE.find(x => x[0] === c.dataset.nt);
    toast(`${n ? n[1] : 'Notification'} : ${c.checked ? 'activée 🔔' : 'désactivée 🔕'}`);
  });
  const zone = $('#nt-robots'); if (!zone) return;
  let sha = null, cfg = {};
  const dessiner = actif => {
    zone.innerHTML = NOTIFS_ROBOTS.map(([k, t, d]) => `<label class="ligne nt-l"><span>${t}<br><small class="note">${d}</small></span>
      <input type="checkbox" data-nr="${k}" ${cfg[k] !== false ? 'checked' : ''} ${actif ? '' : 'disabled'}></label>`).join('')
      + (actif ? '' : '<p class="note" style="margin:6px 0 0">Ajoute le jeton GitHub (jarvis-cine) plus haut pour régler les robots.</p>');
    zone.querySelectorAll('[data-nr]').forEach(c => c.onchange = async () => {
      const avant = !c.checked; c.disabled = true;
      try {
        cfg[c.dataset.nr] = c.checked;
        const r = await ghCine('notifs.json', {method: 'PUT', headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(Object.assign({message: 'Notifications : réglage depuis Jarvis', branch: 'main', content: b64utf8(JSON.stringify(cfg, null, 2))}, sha ? {sha} : {}))});
        if (r.status === 409 || r.status === 422) throw new Error('Réglage modifié ailleurs : rouvre les Réglages');
        if (!r.ok) throw new Error('GitHub : erreur ' + r.status);
        sha = (await r.json()).content.sha;
        const n = NOTIFS_ROBOTS.find(x => x[0] === c.dataset.nr);
        toast(`${n[1]} : ${c.checked ? 'activée 🔔' : 'désactivée 🔕'}`);
      } catch (e) { cfg[c.dataset.nr] = avant; c.checked = avant; toast(e.message, true); }
      c.disabled = false;
    });
  };
  (async () => {
    if (!(await reglages()).gh_cine) return dessiner(false);
    try {
      const r = await ghCine('notifs.json?ref=main&t=' + Date.now());
      if (r.ok) { const j = await r.json(); sha = j.sha; cfg = JSON.parse(utf8b64(j.content)); }
      dessiner(true);
    } catch (e) { dessiner(false); zone.insertAdjacentHTML('beforeend', `<p class="note">${esc(e.message)}</p>`); }
  })();
}

async function planifierNotifsCine(demander) {
  if (!LocalNotifications) return;
  const r = await reglages();
  try {
    const pend = await LocalNotifications.getPending();
    const nos = (pend.notifications || []).filter(n => n.extra && n.extra.cine);
    if (nos.length) await LocalNotifications.cancel({notifications: nos.map(n => ({id: n.id}))});
    if (!(await notifOk('cine'))) return;
    let perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted' && demander) perm = await LocalNotifications.requestPermissions();
    if (perm.display !== 'granted') return;
    const liste = await Stock.lire('cine_liste', []);
    const maintenant = Date.now(), notifs = [];
    for (const f of liste) {
      if (!f.date) continue;
      const jour = new Date(f.date + 'T09:00:00');
      if (jour.getTime() > maintenant) notifs.push({id: 100000 + (f.id % 900000), title: '🎬 Sortie aujourd\'hui', body: `${f.titre} sort au cinéma aujourd'hui !`,
        schedule: {at: jour, allowWhileIdle: true}, extra: {cine: true, film: f.id}});
      const veille = new Date(jour.getTime() - 864e5); veille.setHours(19, 0, 0, 0);
      if (veille.getTime() > maintenant) notifs.push({id: 1000000 + (f.id % 900000), title: '🎬 Demain au cinéma', body: `${f.titre} sort demain.`,
        schedule: {at: veille, allowWhileIdle: true}, extra: {cine: true, film: f.id}});
    }
    if (notifs.length) await LocalNotifications.schedule({notifications: notifs.slice(0, 8)});   // iOS : 64 au total (8 ciné + 12 repas + 10 notes + 6 trajets + 2 focus + 1 culture + 1 journal + 3 anniversaires + 20 Mon ECAM)
  } catch (e) { console.warn('notifs', e); }
}

// ------------------------------------------------------------------ ECAM
async function ouvrirLien(url, dehors) {
  try { if (Browser && !dehors && /^https:\/\//.test(url) && !/youtube\.com|github\.com\/.*\/releases\/download/.test(url)) {
    await Browser.open({url, presentationStyle: 'fullscreen', toolbarColor: '#000000'}); return; } } catch (e) {}
  try { if (AppLauncher) { await AppLauncher.openUrl({url}); return; } } catch (e) {}
  window.open(url, '_blank');
}
// Mon ECAM s'ouvre DANS Jarvis (même fenêtre) : enregistreur, impression et rappels viennent des modules de Jarvis.
// Le bouton « ‹ Jarvis » de Mon ECAM ramène ici.
const ECAM_URL = 'https://toto-240.github.io/mon-ecam/';
// MultiLive : page en ligne (Twitch n'accepte d'être intégré que dans une page https), ouverte DANS Jarvis
const MULTILIVE_URL = 'https://toto-240.github.io/mon-ecam/multilive/';
function vueMultilive() {
  if (natif) {
    try { sessionStorage.setItem('jarvis_vers_ecam', String(Date.now())); } catch (e) {}   // pas de Face ID au retour
    location.href = MULTILIVE_URL + '?jarvis=1';
    return;
  }
  $('#vue').innerHTML = `<div class="carte"><p style="margin-top:0"><b>MultiLive</b> : plusieurs lives Twitch, YouTube ou Kick en même temps, en grille.</p>
    <button class="btn plein" id="ml-ouvrir">📺 Ouvrir MultiLive</button></div>`;
  $('#ml-ouvrir').onclick = () => window.open(MULTILIVE_URL, '_blank');
}
async function ouvrirEcam() {
  if (natif) {
    try { sessionStorage.setItem('jarvis_vers_ecam', String(Date.now())); } catch (e) {}
    location.href = ECAM_URL + '?jarvis=1';
    return;
  }
  const r = await reglages();
  const lien = r.ecam_app || 'monecam://';
  if (AppLauncher) {
    try { const ok = await AppLauncher.openUrl({url: lien}); if (ok && ok.completed !== false) return; } catch (e) {}
    toast("Mon ECAM n'est pas installée (ou trop ancienne) : ouverture du site", true);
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
      <button class="btn sec plein" id="t-tmdb" style="margin-top:12px">Tester TMDB</button>
      ${champ('gh_cine', 'Jeton GitHub (lecture seule de jarvis-cine) : cinéma et alternance', r.gh_cine, 'password', 'github_pat_…')}
      <p class="note" style="margin:6px 0 0">github.com → Settings → Developer settings → Fine-grained tokens → Generate. Repository access : <b>Only jarvis-cine</b>. Permissions : <b>Contents : Read-only</b>.</p>
      <button class="btn sec plein" id="t-gh" style="margin-top:12px">Tester les séances</button></div>
    <h2>🚌 Trajets (temps réel TCL)</h2><div class="carte">
      ${champ('gl_login', 'Identifiant data.grandlyon.com (e-mail)', r.gl_login, 'email')}
      ${champ('gl_mdp', 'Mot de passe data.grandlyon.com', r.gl_mdp, 'password')}
      <p class="note" style="margin:6px 0 0">Seulement pour les prochains passages en direct. Rangé dans le trousseau de l'iPhone.</p></div>
    <h2>🎓 ECAM</h2><div class="carte">
      ${champ('ecam_app', 'Lien d\'ouverture de l\'app Mon ECAM (si elle en a un)', r.ecam_app, 'text', 'ex. monecam://')}
      ${champ('ecam_web', 'Sinon, adresse web', r.ecam_web, 'url')}</div>
    <h2>💻 Code</h2><div class="carte">
      ${champ('code_tunnel', 'Nom du tunnel VS Code de ton PC', r.code_tunnel, 'text', 'ex. pc-tom')}
</div>
    <h2>📦 Mes apps</h2><div class="carte">
      ${champ('depots', 'Dépôts GitHub suivis (séparés par des virgules)', r.depots)}</div>
    <h2>🔔 Notifications</h2><div class="carte">
      <p class="note" style="margin:0 0 8px">Active seulement celles dont tu as besoin.</p>
      <b class="nt-g">Sur l'iPhone</b>
      ${await (async () => { const out = []; for (const [k, t, d] of NOTIFS_IPHONE) out.push(`<label class="ligne nt-l"><span>${t}<br><small class="note">${d}</small></span>
        <input type="checkbox" data-nt="${k}" ${(await notifOk(k)) ? 'checked' : ''}></label>`); return out.join(''); })()}
      <b class="nt-g">Robots (via l'appli ntfy)</b>
      <div id="nt-robots"><p class="note">Chargement…</p></div>
      <p class="note" style="margin:10px 0 0">Les rappels de cours de Mon ECAM se règlent dans Mon ECAM. Pour tout couper d'un coup : Réglages de l'iPhone › Notifications › Jarvis.</p></div>
    ${await htmlSauvegarde()}
    <h2>📷 Appareil photo</h2><div class="carte"><label class="ligne" style="justify-content:space-between">
      <span>Jarvis peut utiliser l'appareil photo<br><small class="note">Pour le scanner de Documents. Désactivé : Jarvis ne l'ouvre jamais.</small></span>
      <input type="checkbox" id="camera_on" ${(await Stock.lire('camera_on', true)) ? 'checked' : ''} style="width:24px;height:24px"></label>
      <p class="note" style="margin:10px 0 6px">Pour retirer aussi l'autorisation à iOS : Réglages de l'iPhone › Jarvis › Appareil photo.</p>
      <button class="btn sec petit" id="ouvrir-reglages-ios">Ouvrir les Réglages de l'iPhone</button></div>
    <h2>🔐 Sécurité</h2><div class="carte"><label class="ligne" style="justify-content:space-between">
      <span>Face ID à chaque ouverture<br><small class="note">Redemandé à chaque fois que tu quittes Jarvis. Code de l'iPhone si Face ID échoue.</small></span>
      <input type="checkbox" id="faceid" ${Verrou.on ? 'checked' : ''} ${Securite ? '' : 'disabled'} style="width:24px;height:24px"></label>
      <p class="note" style="margin:10px 0 0">${Securite ? '🔑 Ta clé Transfert, tes jetons TMDB et GitHub et ton mot de passe Grand Lyon sont rangés dans le trousseau de l\'iPhone (chiffré).'
        : 'Face ID et trousseau : seulement dans l\'appli Jarvis installée.'}</p></div>
    <button class="btn plein" id="sauver">Enregistrer</button>
    <h2>Diagnostic</h2><div class="carte note" id="diag">…</div>
    <p class="source">Jarvis ${VERSION} · fait pour Tom<br>Données films : TMDB · disponibilités : JustWatch</p>`;
  try {
    const dispo = natif ? Object.keys(window.Capacitor.Plugins || {}) : [];
    const voulus = ['App', 'Browser', 'InAppBrowser', 'Preferences', 'Filesystem', 'Share', 'AppLauncher', 'LocalNotifications', 'Securite'];
    $('#diag').innerHTML = (natif ? '📱 Appli iPhone' : '🌐 Navigateur (pas l\'appli)') + '<br>'
      + voulus.map(n => `${dispo.includes(n) ? '✅' : '❌'} ${n}`).join(' · ');
  } catch (e) { $('#diag').textContent = 'Diagnostic impossible : ' + e.message; }
  const lire = () => { const o = Object.assign({}, r); Object.keys(REGLAGES_DEFAUT).forEach(k => { const el = $('#' + k);
    if (el) o[k] = el.type === 'checkbox' ? el.checked : el.value.trim(); }); return o; };
  brancherSauvegarde();
  brancherNotifs();
  $('#camera_on').onchange = async e => { await Stock.ecrire('camera_on', e.target.checked); toast(e.target.checked ? 'Appareil photo autorisé dans Jarvis 📷' : 'Appareil photo désactivé dans Jarvis 🚫'); };
  $('#ouvrir-reglages-ios').onclick = async () => {
    try { if (AppLauncher) { await AppLauncher.openUrl({url: 'app-settings:'}); return; } } catch (e) {}
    toast("Ouvre Réglages › Jarvis sur l'iPhone", true);
  };
  $('#faceid').onchange = async e => {
    const voulu = e.target.checked;
    e.target.checked = !voulu;   // on ne change qu'après Face ID réussi
    try {
      await Securite.authentifier({raison: voulu ? 'Activer Face ID pour Jarvis' : 'Désactiver Face ID pour Jarvis'});
      await Stock.ecrire('faceid', voulu); Verrou.on = voulu; e.target.checked = voulu;
      toast(voulu ? 'Face ID activé ✓' : 'Face ID désactivé');
    } catch (x) { toast('Face ID : ' + (x.message || 'refusé'), true); }
  };
  $('#sauver').onclick = async () => { await Stock.ecrire('reglages', lire()); planifierNotifsCine(true); toast('Enregistré ✓'); };
  $('#t-te').onclick = async () => {
    await Stock.ecrire('reglages', lire());
    try { const d = await (await teFetch('/api/list?pour=x', {timeout: 8000})).json(); toast('Connecté ✓ (' + d.appareils.length + ' appareil(s) connu(s))'); }
    catch (e) { toast(e.message, true); }
  };
  $('#t-gh').onclick = async () => {
    await Stock.ecrire('reglages', lire());
    try { const d = await chargerCine(true); toast('Séances OK ✓ (' + d.seances.length + ' séances)'); } catch (e) { toast(e.message, true); }
  };
  $('#t-tmdb').onclick = async () => {
    await Stock.ecrire('reglages', lire());
    try { await tmdb('/configuration'); toast('TMDB fonctionne ✓'); } catch (e) { toast(e.message, true); }
  };
}

// ------------------------------------------------------------------ démarrage
document.addEventListener('visibilitychange', () => { if (!document.hidden && !location.hash) afficher(); });
(async () => {
  Verrou.on = !!Securite && await Stock.lire('faceid', false);
  // retour depuis Mon ECAM (déjà déverrouillé en partant, et Mon ECAM a son propre mot de passe) : pas de Face ID en plus
  let retourEcam = false;
  try { const t = +sessionStorage.getItem('jarvis_vers_ecam') || 0; sessionStorage.removeItem('jarvis_vers_ecam'); retourEcam = t && Date.now() - t < 6 * 3600e3; } catch (e) {}
  if (Verrou.on && !retourEcam) { Verrou.montrer(); Verrou.ouvrir(); }
  try {   // on cache tout dès que Jarvis passe en arrière-plan (aussi dans le sélecteur d'applis), Face ID au retour
    AppInfo && AppInfo.addListener('pause', () => { if (Verrou.on) Verrou.montrer(); });
    AppInfo && AppInfo.addListener('resume', async () => {
      if (Verrou.on) { Verrou.montrer(); Verrou.ouvrir(); }
      if (await nSyncWidget()) { if (location.hash === '' || location.hash === '#') widgetNotes(); else if (location.hash === '#notes') vueNotes(); }
    });
    // lien jarvis://notes (toucher le widget)
    AppInfo && AppInfo.addListener('appUrlOpen', e => { const r = String(e && e.url || '').replace(/^jarvis:\/\//, '').replace(/\/$/, ''); if (r === 'ecam') ouvrirEcam(); else if (r) aller('#' + r); });
  } catch (e) {}
  document.addEventListener('visibilitychange', () => { if (document.hidden && Verrou.on) Verrou.montrer(); });
  try { if (AppInfo) VERSION = (await AppInfo.getInfo()).version || VERSION; } catch (e) {}
  afficher();
  planifierNotifsCine(false);
  rPlanifier(false);   // rappels Repas (décongélation selon le planning)
  nPlanifier(false);   // rappels des Notes
  nSyncWidget().then(c => { if (c && (location.hash === '' || location.hash === '#')) widgetNotes(); });   // widget de l'écran d'accueil
  tPlanifier(false);   // « Pars dans 5 min » (Trajets)
  setTimeout(sauvegardeAuto, 8000);   // sauvegarde automatique (une fois par jour)
  rafraichirListeCine(false).then(n => { if (n) { toast(n > 1 ? n + ' dates de sortie ont changé' : 'Une date de sortie a changé');
    if (!location.hash) afficher(); } });
  // toucher une notification de sortie ouvre la fiche du film
  try { LocalNotifications && LocalNotifications.addListener('localNotificationActionPerformed', a => {
    const ex = (a.notification && a.notification.extra) || {};
    if (ex.film) aller('#film/' + ex.film); else if (ex.note) aller('#notes'); else if (ex.trajet) aller('#trajets'); else if (ex.focus) aller('#focus'); else if (ex.culture) aller('#culture'); }); } catch (e) {}
})();
