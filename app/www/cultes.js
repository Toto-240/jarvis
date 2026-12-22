/* Jarvis — Films cultes : les films les mieux notés au monde (classement TMDB, films avec beaucoup de votes),
   pour cocher ceux qu'on a vus et se faire une vraie culture ciné. Les « vus » sont les mêmes que dans l'appli Cinéma
   (clé cine_vus), et la fiche d'un film est celle de Cinéma (#film/id). Chargé avant app.js. */

const CU_TAILLE = 300;            // nombre de films du classement
const CU_VOTES_MIN = 3000;        // il faut assez de votes pour que la note soit fiable
let CU_FILTRE = 'tous', CU_GENRE = '', CU_DECENNIE = '', CU_CHERCHE = '';

const CU_NIVEAUX = [[0, '🍿', 'Spectateur'], [10, '🎟', 'Curieux'], [25, '🎬', 'Cinéphile'], [50, '🎥', 'Expert'], [75, '🏆', 'Légende du cinéma']];
const cuNiveau = pct => CU_NIVEAUX.filter(n => pct >= n[0]).pop();

// le classement, gardé 7 jours sur le téléphone
async function cuClassement(forcer) {
  const c = await Stock.lire('cultes_top', null);
  if (!forcer && c && c.films?.length && Date.now() - c.quand < 7 * 864e5) return c;
  const genres = {};
  try { (await tmdb('/genre/movie/list')).genres.forEach(g => { genres[g.id] = g.name; }); } catch (e) { if (!c) throw e; return c; }
  const films = [], vus = new Set();
  for (let page = 1; films.length < CU_TAILLE && page <= 20; page++) {
    const d = await tmdb('/discover/movie', {sort_by: 'vote_average.desc', 'vote_count.gte': CU_VOTES_MIN, include_adult: 'false', page});
    for (const f of d.results || []) {
      if (vus.has(f.id)) continue; vus.add(f.id);
      films.push({id: f.id, titre: f.title, vo: f.original_title, affiche: f.poster_path, date: f.release_date || '',
        note: Math.round(f.vote_average * 10) / 10, votes: f.vote_count, genres: (f.genre_ids || []).map(g => genres[g]).filter(Boolean)});
    }
    if (page >= (d.total_pages || 1)) break;
  }
  const res = {quand: Date.now(), films: films.slice(0, CU_TAILLE)};
  await Stock.ecrire('cultes_top', res);
  return res;
}

async function vueCultes() {
  const zone = $('#vue');
  if (!(await Stock.lire('cultes_top', null))) zone.innerHTML = '<div class="vide">Chargement du classement…</div>';
  let top;
  try { top = await cuClassement(false); }
  catch (e) { zone.innerHTML = `<div class="carte vide">${esc(e.message)}</div>`; return; }
  const vusListe = await Stock.lire('cine_vus', []);
  const vus = new Map(vusListe.map(v => [v.id, v]));
  const liste = new Set((await Stock.lire('cine_liste', [])).map(x => x.id));
  const films = top.films.map((f, i) => ({...f, rang: i + 1}));
  const nbVus = films.filter(f => vus.has(f.id)).length, pct = Math.round(100 * nbVus / films.length);
  const niv = cuNiveau(pct), suivant = CU_NIVEAUX.find(n => n[0] > pct);
  const aVoir = suivant ? Math.ceil(suivant[0] * films.length / 100) - nbVus : 0;
  const genres = [...new Set(films.flatMap(f => f.genres))].sort((a, b) => a.localeCompare(b, 'fr'));
  const decennies = [...new Set(films.map(f => f.date.slice(0, 3)).filter(Boolean))].sort().map(d => d + '0');
  const top10 = films.filter(f => !vus.has(f.id)).slice(0, 1)[0];

  let vis = films;
  if (CU_FILTRE === 'vus') vis = vis.filter(f => vus.has(f.id));
  if (CU_FILTRE === 'pasvus') vis = vis.filter(f => !vus.has(f.id));
  if (CU_FILTRE === 'liste') vis = vis.filter(f => liste.has(f.id));
  if (CU_GENRE) vis = vis.filter(f => f.genres.includes(CU_GENRE));
  if (CU_DECENNIE) vis = vis.filter(f => f.date.startsWith(CU_DECENNIE.slice(0, 3)));
  const q = CU_CHERCHE.trim().toLowerCase();
  if (q) vis = vis.filter(f => (f.titre + ' ' + (f.vo || '')).toLowerCase().includes(q));

  zone.innerHTML = `
    <div class="cu-tete">
      <div class="cu-niv"><span>${niv[1]}</span><div><small>Ton niveau</small><b>${niv[2]}</b></div><em>${pct} %</em></div>
      <div class="cu-barre"><i style="width:${pct}%"></i></div>
      <p><b>${nbVus}</b> film${nbVus > 1 ? 's' : ''} vu${nbVus > 1 ? 's' : ''} sur les <b>${films.length}</b> mieux notés au monde${suivant ? ` · encore ${aVoir} pour devenir « ${suivant[2]} »` : ' · tu les as presque tous vus !'}</p>
    </div>
    ${top10 ? `<button class="cu-conseil" data-film="${top10.id}">${top10.affiche ? `<img src="${IMG}w154${top10.affiche}" alt="">` : ''}<span><small>💡 Le mieux noté que tu n'as pas vu</small><b>#${top10.rang} · ${esc(top10.titre)}</b><em>★ ${top10.note.toFixed(1)} · ${top10.date.slice(0, 4)}</em></span></button>` : ''}
    <input type="search" id="cu-q" placeholder="Chercher dans le classement…" value="${esc(CU_CHERCHE)}" autocomplete="off">
    <div class="cu-filtres">${[['tous', 'Tous'], ['pasvus', 'Pas vus'], ['vus', 'Vus ✓'], ['liste', 'Ma liste']].map(([k, n]) => `<button class="${k === CU_FILTRE ? 'on' : ''}" data-cf="${k}">${n}</button>`).join('')}</div>
    <div class="cu-select">
      <select id="cu-g"><option value="">Tous genres</option>${genres.map(g => `<option ${g === CU_GENRE ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select>
      <select id="cu-d"><option value="">Toutes années</option>${decennies.map(d => `<option value="${d}" ${d === CU_DECENNIE ? 'selected' : ''}>Années ${d.slice(2) === '00' ? d : d.slice(2)}</option>`).join('')}</select>
    </div>
    <p class="note" style="margin:4px 2px 8px">${vis.length} film${vis.length > 1 ? 's' : ''}${vis.length !== films.length ? ' (filtrés)' : ''} · touche un film pour sa fiche, ou ○ pour le cocher vu.</p>
    <div id="cu-liste">${vis.length ? vis.map(f => { const v = vus.get(f.id);
      return `<div class="cu-l${v ? ' vu' : ''}" data-film="${f.id}">
        <span class="cu-rang">${f.rang}</span>
        ${f.affiche ? `<img src="${IMG}w92${f.affiche}" loading="lazy" alt="">` : '<span class="cu-sans">🎬</span>'}
        <span class="cu-t"><b>${esc(f.titre)}</b><small>${f.date.slice(0, 4)}${f.genres.length ? ' · ' + esc(f.genres.slice(0, 2).join(', ')) : ''}</small>
          <em>★ ${f.note.toFixed(1)}${v?.note ? ` · toi ${'★'.repeat(v.note)}` : ''}${liste.has(f.id) && !v ? ' · 📌 à voir' : ''}</em></span>
        <button class="cu-coche" data-vu="${f.id}" aria-label="${v ? 'Retirer des vus' : 'Marquer comme vu'}">${v ? '✓' : ''}</button></div>`; }).join('')
      : '<div class="carte vide">Aucun film avec ces filtres.</div>'}</div>
    <button class="btn sec plein" id="cu-maj" style="margin:14px 0 4px">↻ Mettre à jour le classement</button>
    <p class="source">Classement : films notés par le public sur TMDB (au moins ${CU_VOTES_MIN.toLocaleString('fr-FR')} votes). Mis à jour le ${new Date(top.quand).toLocaleDateString('fr-FR')}. Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB.</p>`;

  zone.querySelectorAll('[data-cf]').forEach(b => b.onclick = () => { CU_FILTRE = b.dataset.cf; vueCultes(); });
  $('#cu-g').onchange = e => { CU_GENRE = e.target.value; vueCultes(); };
  $('#cu-d').onchange = e => { CU_DECENNIE = e.target.value; vueCultes(); };
  let t; $('#cu-q').oninput = e => { clearTimeout(t); t = setTimeout(async () => { CU_CHERCHE = e.target.value; await vueCultes(); const c = $('#cu-q'); c.focus(); c.setSelectionRange(c.value.length, c.value.length); }, 300); };
  zone.querySelectorAll('[data-film]').forEach(el => el.onclick = e => { if (e.target.closest('[data-vu]')) return; aller('#film/' + el.dataset.film); });
  zone.querySelectorAll('[data-vu]').forEach(b => b.onclick = async () => {
    const id = +b.dataset.vu, f = films.find(x => x.id === id);
    let v = await Stock.lire('cine_vus', []);
    const deja = v.some(x => x.id === id);
    v = deja ? v.filter(x => x.id !== id) : [{id, titre: f.titre, affiche: f.affiche, date: f.date}, ...v];
    await Stock.ecrire('cine_vus', v);
    if (typeof planifierNotifsCine === 'function') planifierNotifsCine(false);
    try { navigator.vibrate?.(10); } catch (e) {}
    const y = window.scrollY; await vueCultes(); window.scrollTo(0, y);
    if (!deja) toast(`✓ ${f.titre} : vu ! Touche le film pour le noter.`);
  });
  $('#cu-maj').onclick = async () => {
    const b = $('#cu-maj'); b.disabled = true; b.textContent = 'Mise à jour…';
    try { await cuClassement(true); toast('Classement à jour ✓'); } catch (e) { toast(e.message, true); }
    vueCultes();
  };
}
