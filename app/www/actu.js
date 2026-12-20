/* Jarvis — Actu cyber : le journal de la cybersécurité, préparé par le robot jarvis-cine (actu.json).
   Le robot ne publie que ce qui est vérifié (source officielle ou au moins 2 médias, liens revérifiés).
   Chargé avant app.js : n'utilise ses outils (Stock, reglages, DEPOT_CINE…) qu'à l'appel. */

let ACTU = null, ACTU_FILTRE = 'tout';
const ACTU_THEMES = {
  france: ['🇫🇷', 'France'], faille: ['🛠', 'Failles'], rancongiciel: ['🔒', 'Rançongiciels'],
  fuite: ['💧', 'Fuites'], arnaque: ['🎣', 'Arnaques'], etat: ['🛰', 'Espionnage'],
};

async function chargerActu(forcer) {
  if (!ACTU) ACTU = await Stock.lire('actu_data', null);
  const der = await Stock.lire('actu_data_t', 0);
  if (ACTU && !forcer && Date.now() - der < 10 * 60e3) return ACTU;
  const r = await reglages();
  if (!r.gh_cine) { if (ACTU) return ACTU; throw new Error('Ajoute le jeton GitHub (jarvis-cine) dans les Réglages'); }
  let rep;
  try { rep = await fetch(`https://api.github.com/repos/${DEPOT_CINE}/contents/actu.json?t=${Date.now()}`, {cache: 'no-store',
    headers: {Authorization: 'Bearer ' + r.gh_cine.trim(), Accept: 'application/vnd.github.raw+json'}}); }
  catch (e) { if (ACTU) return ACTU; throw new Error('Pas de connexion Internet'); }
  if (rep.status === 404) throw new Error("Le robot Actu n'a pas encore publié son premier journal");
  if (!rep.ok) { if (ACTU && rep.status >= 500) return ACTU; throw new Error(rep.status === 401 ? 'Jeton GitHub refusé ou expiré (Réglages)' : 'GitHub : erreur ' + rep.status); }
  ACTU = await rep.json();
  await Stock.ecrire('actu_data', ACTU); await Stock.ecrire('actu_data_t', Date.now());
  return ACTU;
}

// pastille de l'accueil : actus importantes des dernières 24 h pas encore lues
async function actusNonLues() {
  const d = await chargerActu(false), lus = new Set(await Stock.lire('actu_lus', []));
  const hier = Date.now() - 864e5;
  return (d.articles || []).filter(a => new Date(a.maj || a.date) > hier && !lus.has(a.id)).length;
}

function actuQuand(iso) {
  const min = Math.round((Date.now() - new Date(iso)) / 60e3);
  if (min < 60) return `il y a ${Math.max(1, min)} min`;
  if (min < 24 * 60) return `il y a ${Math.round(min / 60)} h`;
  const j = Math.round(min / 1440);
  return j === 1 ? 'hier' : j < 7 ? `il y a ${j} jours` : new Date(iso).toLocaleDateString('fr-FR', {day: 'numeric', month: 'short'});
}
function actuNbSources(a) { const n = a.sources.length; return n > 1 ? `${n} sources` : a.sources[0].nom; }
function actuEtiquette(a) {
  if (a.grave) return '<span class="ac-tag rouge">🚨 Faille grave</span>';
  if ((a.cves_exploitees || []).length) return '<span class="ac-tag rouge">Exploitée</span>';
  const t = (a.themes || []).find(x => x !== 'france') || a.themes?.[0];
  return t ? `<span class="ac-tag">${ACTU_THEMES[t][1].replace(/s$/, '')}</span>` : '';
}
function actuVisuel(a, classe) {
  const t = (a.themes || [])[0] || 'faille';
  const emo = (ACTU_THEMES[t] || ['🛡'])[0];
  return `<div class="${classe} ac-fond-${t}">${a.image ? `<img src="${esc(a.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}<span>${emo}</span></div>`;
}

async function vueActu(id) {
  if (id) return vueActuArticle(id);
  const zone = $('#vue');
  zone.innerHTML = '<div class="vide">Chargement du journal…</div>';
  let d;
  try { d = await chargerActu(false); }
  catch (e) { zone.innerHTML = `<div class="carte vide">${esc(e.message)}<br><br><button class="btn sec petit" onclick="aller('#reglages')">Ouvrir les Réglages</button></div>`; return; }
  const lus = new Set(await Stock.lire('actu_lus', []));
  const tous = d.articles || [];
  const liste = ACTU_FILTRE === 'tout' ? tous : tous.filter(a => (a.themes || []).includes(ACTU_FILTRE));
  const presents = Object.keys(ACTU_THEMES).filter(t => tous.some(a => (a.themes || []).includes(t)));
  const une = liste[0], reste = liste.slice(1);
  const jour = new Date().toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'});
  zone.innerHTML = `
    <header class="ac-une-tete">
      <span class="ac-date">${esc(jour)}</span>
      <h1 class="ac-titre-journal">Le Journal Cyber</h1>
      <span class="ac-maj"><i></i>${tous.length} actus vérifiées · mis à jour ${esc(actuQuand(d.maj))}</span>
    </header>
    <div class="ac-filtres">${['tout', ...presents].map(t => `<button class="ac-filtre${t === ACTU_FILTRE ? ' on' : ''}" data-f="${t}">${t === 'tout' ? 'Tout' : ACTU_THEMES[t].join(' ')}</button>`).join('')}</div>
    ${une ? `<article class="ac-une${lus.has(une.id) ? ' lu' : ''}" data-id="${esc(une.id)}">
        ${actuVisuel(une, 'ac-une-img')}
        <div class="ac-une-corps">
          <div class="ac-meta"><b>À la une</b>${actuEtiquette(une)}</div>
          <h2>${esc(une.titre)}</h2>
          <p>${esc(une.resume)}</p>
          <div class="ac-pied"><span class="ac-ok">✓ Vérifié · ${esc(actuNbSources(une))}</span><span>${esc(actuQuand(une.date))}</span></div>
        </div></article>` : '<div class="carte vide">Aucune actu dans cette rubrique cette semaine.</div>'}
    <div class="ac-liste">${reste.map(a => `
      <article class="ac-art${lus.has(a.id) ? ' lu' : ''}" data-id="${esc(a.id)}">
        <div class="ac-art-txt">
          <div class="ac-meta">${actuEtiquette(a)}<span>${esc(actuQuand(a.date))}</span></div>
          <h3>${esc(a.titre)}</h3>
          <span class="ac-ok">✓ ${esc(actuNbSources(a))}</span>
        </div>
        ${actuVisuel(a, 'ac-vign')}
      </article>`).join('')}</div>
    <details class="ac-methode"><summary>Comment les actus sont vérifiées</summary>
      <p>${esc(d.methode || '')}</p><p><b>Sources lues :</b> ${esc((d.sources_lues || []).join(', '))}.</p>
      <p>Le robot passe toutes les 2 heures (de 6 h à 22 h).</p></details>
    <div class="ligne" style="justify-content:center;margin:6px 0 18px"><button class="btn sec petit" id="ac-recharger">↻ Recharger</button></div>`;
  zone.querySelectorAll('.ac-filtre').forEach(b => b.onclick = () => { ACTU_FILTRE = b.dataset.f; vueActu(); });
  zone.querySelectorAll('[data-id]').forEach(c => c.onclick = () => aller('#actu/' + encodeURIComponent(c.dataset.id)));
  $('#ac-recharger').onclick = async () => {
    try { await chargerActu(true); toast('Journal à jour ✓'); } catch (e) { toast(e.message, true); }
    vueActu();
  };
}

async function vueActuArticle(id) {
  id = decodeURIComponent(id);
  const zone = $('#vue');
  let d;
  try { d = await chargerActu(false); } catch (e) { zone.innerHTML = `<div class="carte vide">${esc(e.message)}</div>`; return; }
  const a = (d.articles || []).find(x => x.id === id);
  if (!a) { zone.innerHTML = '<div class="carte vide">Cette actu n\'est plus dans le journal (plus de 7 jours).</div>'; return; }
  const lus = await Stock.lire('actu_lus', []);
  if (!lus.includes(id)) { lus.push(id); await Stock.ecrire('actu_lus', lus.slice(-300)); }
  const principale = a.sources.find(s => s.langue === 'fr' && !s.officielle) || a.sources.find(s => s.langue === 'fr') || a.sources[0];
  zone.innerHTML = `
    ${actuVisuel(a, 'ac-det-img')}
    <div class="ac-meta" style="margin-top:14px">${(a.themes || []).map(t => `<span class="ac-tag">${ACTU_THEMES[t].join(' ')}</span>`).join('')}</div>
    <h1 class="ac-det-titre">${esc(a.titre)}</h1>
    <p class="ac-det-date">${esc(new Date(a.date).toLocaleString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit'}))}${a.maj && a.maj !== a.date ? ` · suivi ${esc(actuQuand(a.maj))}` : ''}</p>
    <p class="ac-det-resume">${esc(a.resume)}</p>
    <button class="btn plein" id="ac-lire">Lire l'article complet · ${esc(principale.nom)}</button>
    ${a.grave ? `<div class="ac-grave">🚨 <b>Faille grave</b> · ${esc(a.grave)}<br><small>Mets à jour les appareils ou logiciels concernés si tu en utilises.</small></div>` : ''}
    <h2>Vérification</h2>
    <div class="carte ac-verifs">${(a.verifs || []).map(v => `<div><i>✓</i>${esc(v)}</div>`).join('')}</div>
    ${(a.cves || []).length ? `<h2>Failles citées</h2><div class="ac-cves">${a.cves.map(c => `<button class="ac-cve${(a.cves_exploitees || []).includes(c) ? ' rouge' : ''}" data-cve="${esc(c)}">${esc(c)}${(a.cves_exploitees || []).includes(c) ? ' · exploitée' : ''}</button>`).join('')}</div>` : ''}
    <h2>Sources · ${a.sources.length}</h2>
    <div class="carte ac-sources">${a.sources.map((s, i) => `
      <button class="ac-src" data-i="${i}"><span><b>${esc(s.nom)}</b>${s.officielle ? '<em>Officiel</em>' : ''}</span><small>${s.langue === 'fr' ? '🇫🇷 Français' : '🇬🇧 Anglais'} ›</small></button>`).join('')}</div>`;
  $('#ac-lire').onclick = () => ouvrirLien(principale.lien);
  zone.querySelectorAll('.ac-src').forEach(b => b.onclick = () => ouvrirLien(a.sources[+b.dataset.i].lien));
  zone.querySelectorAll('.ac-cve').forEach(b => b.onclick = () => ouvrirLien('https://nvd.nist.gov/vuln/detail/' + b.dataset.cve));
}
