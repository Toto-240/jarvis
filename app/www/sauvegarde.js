/* Jarvis — Sauvegarde : toutes tes données (notes, repas, Focus, trajets, cinéma, réglages…) sauf les mots de passe et clés.
   - automatique une fois par jour dans le dépôt privé jarvis-cine (fichier sauvegarde/jarvis.json ; GitHub garde chaque version) ;
   - « Exporter un fichier » pour la garder où tu veux (Fichiers, AirDrop, PC) ;
   - « Restaurer » depuis une version GitHub ou un fichier.
   Chargé avant app.js : n'utilise ses outils (Stock, reglages, SECRETS, Preferences, DEPOT_CINE…) qu'à l'appel. */

const S_FICHIER = 'sauvegarde/jarvis.json';
// caches qu'on peut retélécharger : pas besoin de les sauvegarder
const sCache = k => /(_data|_data_t|_t)$/.test(k) || (/^meteo_/.test(k) && k !== 'meteo_lieu') || ['maj_cache', 'cine_maj', 'sauv_meta', 'docs_mini'].includes(k);
const sSecret = k => SECRETS.includes(k) || /cle|mdp|pass|token|jeton|secret|tunnel/i.test(k);

async function sCles() {
  if (Preferences) { try { return (await Preferences.keys()).keys || []; } catch (e) { return []; } }
  const out = [];
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('jarvis_')) out.push(k.slice(7)); }
  return out;
}

async function sConstruire() {
  const cles = {};
  for (const k of (await sCles()).sort()) {
    if (sCache(k)) continue;
    let v = await Stock.lire(k, null);
    if (v === null) continue;
    if (k === 'reglages' && v && typeof v === 'object') {
      v = Object.fromEntries(Object.entries(v).filter(([c]) => !sSecret(c)));   // jamais de mot de passe ni de clé
    }
    cles[k] = v;
  }
  return {app: 'Jarvis', format: 1, version: typeof VERSION !== 'undefined' ? VERSION : '?', date: new Date().toISOString(), cles};
}
function sEmpreinte(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return String(h); }
function sResume(save) {
  const c = save.cles || {}, n = x => Array.isArray(x) ? x.length : x && typeof x === 'object' ? Object.keys(x).length : 0;
  const morceaux = [[n(c.notes), 'note'], [n(c.repas_recettes), 'recette'], [n(c.cine_liste) + n(c.cine_vus), 'film'], [n(c.focus_log), 'séance Focus']]
    .filter(([v]) => v).map(([v, m]) => `${v} ${m}${v > 1 ? 's' : ''}`);
  return (morceaux.join(', ') || 'réglages') + ` · ${Object.keys(c).length} éléments`;
}

async function sGit(chemin, opts = {}) {
  const r = await reglages();
  if (!r.gh_cine) throw new Error('Ajoute le jeton GitHub (jarvis-cine) dans les Réglages');
  return fetch(`https://api.github.com/repos/${DEPOT_CINE}/${chemin}`, Object.assign({cache: 'no-store'}, opts,
    {headers: Object.assign({Authorization: 'Bearer ' + r.gh_cine.trim(), Accept: 'application/vnd.github+json'}, opts.headers || {})}));
}

// sauvegarde sur GitHub ; auto = true : seulement si quelque chose a changé
async function sauvegarder(auto) {
  const save = await sConstruire();
  const json = JSON.stringify(save, null, 1);
  const emp = sEmpreinte(JSON.stringify(save.cles));
  const meta = await Stock.lire('sauv_meta', {});
  if (auto && meta.emp === emp) { meta.t = Date.now(); await Stock.ecrire('sauv_meta', meta); return 'identique'; }
  let sha;
  const g = await sGit(`contents/${S_FICHIER}?ref=main&t=${Date.now()}`);
  if (g.ok) sha = (await g.json()).sha;
  else if (g.status === 401) throw new Error('Jeton GitHub refusé ou expiré (Réglages)');
  const r = await sGit(`contents/${S_FICHIER}`, {method: 'PUT', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(Object.assign({message: `Sauvegarde Jarvis ${auto ? 'automatique' : 'manuelle'} du ${new Date().toLocaleString('fr-FR')}`,
      branch: 'main', content: b64utf8(json)}, sha ? {sha} : {}))});
  if (r.status === 403 || r.status === 404) throw new Error("Ton jeton GitHub ne peut pas écrire dans jarvis-cine (droit « Contents : Read and write »)");
  if (!r.ok) throw new Error('GitHub : erreur ' + r.status);
  await Stock.ecrire('sauv_meta', Object.assign(meta, {t: Date.now(), emp, ok: Date.now()}));
  return 'ok';
}

// au démarrage : une sauvegarde automatique par jour au plus
async function sauvegardeAuto() {
  try {
    const meta = await Stock.lire('sauv_meta', {});
    if (meta.auto === false) return;
    const r = await reglages();
    if (!r.gh_cine || Date.now() - (meta.t || 0) < 20 * 3600e3) return;
    await sauvegarder(true);
  } catch (e) { console.warn('sauvegarde auto', e); }
}

async function sRestaurer(save) {
  if (!save || save.app !== 'Jarvis' || !save.cles) throw new Error("Ce fichier n'est pas une sauvegarde Jarvis");
  for (const [k, v] of Object.entries(save.cles)) {
    if (sCache(k)) continue;
    if (k === 'reglages') {   // on garde les mots de passe et clés actuels
      const actuels = await Stock.lire('reglages', {});
      const garde = Object.fromEntries(Object.entries(actuels || {}).filter(([c]) => sSecret(c)));
      await Stock.ecrire('reglages', Object.assign({}, v, garde));
    } else await Stock.ecrire(k, v);
  }
  await Stock.ecrire('sauv_meta', Object.assign(await Stock.lire('sauv_meta', {}), {restaure: Date.now()}));
}

async function sExporter() {
  const json = JSON.stringify(await sConstruire(), null, 1);
  const nom = `Jarvis sauvegarde ${dateLocale(new Date())}.json`;
  if (Filesystem && Share) return partagerBlob(new Blob([json], {type: 'application/json'}), nom);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([json], {type: 'application/json'})); a.download = nom;
  document.body.appendChild(a); a.click(); a.remove();
}

// ---------- Réglages : section « Sauvegarde »
async function htmlSauvegarde() {
  const meta = await Stock.lire('sauv_meta', {});
  const quand = meta.ok ? new Date(meta.ok).toLocaleString('fr-FR', {weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}) : 'jamais';
  return `<h2>💾 Sauvegarde</h2><div class="carte s-carte">
    <p class="s-etat">Dernière sauvegarde sur GitHub : <b>${esc(quand)}</b></p>
    <label class="ligne s-auto"><input type="checkbox" id="s-auto" ${meta.auto === false ? '' : 'checked'}> Sauvegarde automatique chaque jour</label>
    <div class="s-btns"><button class="btn" id="s-go">Sauvegarder maintenant</button>
      <button class="btn sec" id="s-exp">Exporter un fichier</button>
      <button class="btn sec" id="s-rest">Restaurer…</button></div>
    <p class="note" style="margin:8px 0 0">Notes, repas, Focus, trajets, films, alternance, ordre des icônes et réglages. Jamais tes mots de passe ni tes clés.</p></div>`;
}
function brancherSauvegarde() {
  if (!$('#s-go')) return;
  $('#s-auto').onchange = async e => { const m = await Stock.lire('sauv_meta', {}); m.auto = e.target.checked; await Stock.ecrire('sauv_meta', m); };
  $('#s-go').onclick = async () => {
    const b = $('#s-go'); b.disabled = true; b.textContent = 'Sauvegarde…';
    try { await sauvegarder(false); toast('Sauvegardé sur GitHub ✓'); } catch (e) { toast(e.message, true); }
    b.disabled = false; b.textContent = 'Sauvegarder maintenant';
    const meta = await Stock.lire('sauv_meta', {});
    if (meta.ok && $('.s-etat b')) $('.s-etat b').textContent = new Date(meta.ok).toLocaleString('fr-FR', {weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});
  };
  $('#s-exp').onclick = async () => { try { await sExporter(); } catch (e) { if (!/cancel|annul/i.test(String(e))) toast('Export impossible : ' + e.message, true); } };
  $('#s-rest').onclick = () => feuilleRestaurer();
}

async function feuilleRestaurer() {
  rFeuille(`<div class="r-ftete"><b>Restaurer une sauvegarde</b><button class="btn sec petit" id="sr-x">Fermer</button></div>
    <p class="note" style="margin:0 0 8px">Remplace les données de Jarvis par celles de la sauvegarde (tes mots de passe et clés actuels sont gardés).</p>
    <label class="btn sec plein s-fichier">📄 Depuis un fichier…<input type="file" id="sr-f" accept=".json,application/json" hidden></label>
    <h2 style="margin-top:14px">Versions sur GitHub</h2><div id="sr-liste" class="s-liste"><p class="note">Chargement…</p></div>`);
  $('#sr-x').onclick = rFermer;
  $('#sr-f').onchange = async e => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    try { sConfirmer(JSON.parse(await f.text()), 'fichier « ' + f.name + ' »'); } catch (x) { toast("Fichier illisible : ce n'est pas une sauvegarde Jarvis", true); }
  };
  try {
    const r = await sGit(`commits?path=${encodeURIComponent(S_FICHIER)}&per_page=15`);
    if (!r.ok) throw new Error(r.status === 401 ? 'Jeton GitHub refusé ou expiré' : 'GitHub : erreur ' + r.status);
    const commits = await r.json();
    $('#sr-liste').innerHTML = commits.length ? commits.map((c, i) => `<button class="s-version" data-sha="${esc(c.sha)}">
        <b>${esc(new Date(c.commit.author.date).toLocaleString('fr-FR', {weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}))}</b>
        <small>${/automatique/.test(c.commit.message) ? 'automatique' : 'manuelle'}${i === 0 ? ' · la plus récente' : ''}</small></button>`).join('')
      : '<p class="note">Aucune sauvegarde sur GitHub pour l\'instant.</p>';
    document.querySelectorAll('.s-version').forEach(b => b.onclick = async () => {
      b.disabled = true;
      try {
        const g = await sGit(`contents/${S_FICHIER}?ref=${b.dataset.sha}`, {headers: {Accept: 'application/vnd.github.raw+json'}});
        if (!g.ok) throw new Error('GitHub : erreur ' + g.status);
        sConfirmer(await g.json(), 'GitHub, version du ' + b.querySelector('b').textContent);
      } catch (e) { toast(e.message, true); b.disabled = false; }
    });
  } catch (e) { $('#sr-liste').innerHTML = `<p class="note">${esc(e.message)}</p>`; }
}

function sConfirmer(save, source) {
  if (!save || save.app !== 'Jarvis' || !save.cles) return toast("Ce n'est pas une sauvegarde Jarvis", true);
  rFeuille(`<div class="r-ftete"><b>Restaurer ?</b><button class="btn sec petit" id="sc-x">Annuler</button></div>
    <p>Sauvegarde du <b>${esc(new Date(save.date).toLocaleString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit'}))}</b></p>
    <p class="note">${esc(sResume(save))}<br>Source : ${esc(source)}</p>
    <p class="s-attention">Les données actuelles de Jarvis seront remplacées. Tes mots de passe et clés restent ceux d'aujourd'hui.</p>
    <button class="btn plein" id="sc-ok">Restaurer cette sauvegarde</button>`);
  $('#sc-x').onclick = rFermer;
  $('#sc-ok').onclick = async () => {
    try { await sRestaurer(save); rFermer(); toast('Sauvegarde restaurée ✓'); setTimeout(() => location.reload(), 900); }
    catch (e) { toast(e.message, true); }
  };
}
