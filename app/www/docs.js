/* Jarvis — Documents : scanner un document, transformer une photo ou une capture en PDF / Word / texte / image,
   compresser, ranger dans des dossiers, retrouver (recherche dans le texte), ouvrir / surligner / signer sans Adobe.
   Le travail sur l'iPhone (scanner, lecture du texte, PDF, lecteur) passe par le module natif « Documents ».
   Les fichiers sont dans Fichiers › Sur mon iPhone › Jarvis › Mes documents.
   Chargé avant app.js : n'utilise ses outils (Stock, Filesystem, Share, rFeuille…) qu'à l'appel. */

const D_RACINE = 'Mes documents';
const D_DOSSIERS = ['Cours', 'Alternance', 'Administratif', 'Divers'];
const D_COMPRESSION = {leger: ['Léger', 0.85, 2400], moyen: ['Moyen', 0.65, 1700], fort: ['Fort', 0.45, 1200]};
const D_FORMATS = {pdf: '📄 PDF', docx: '📝 Word', txt: '🔤 Texte', jpg: '🖼 Image'};
const D_ICONES = {pdf: '📄', docx: '📝', doc: '📝', txt: '🔤', jpg: '🖼', jpeg: '🖼', png: '🖼', heic: '🖼', xlsx: '📊', pptx: '📽', autre: '📎'};
let D_DOSSIER = 'tous', D_RECH = '', D_MINI = null, D_SEL = null;   // D_SEL : Set des documents choisis en mode sélection
const Docs = () => plugin('Documents');

const dExt = nom => (String(nom).split('.').pop() || '').toLowerCase();
const dTaille = o => o >= 1048576 ? (o / 1048576).toFixed(1).replace('.', ',') + ' Mo' : Math.max(1, Math.round(o / 1024)) + ' Ko';
const dNorm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const dPropre = s => String(s || '').replace(/[\\/:*?"<>|#%&{}$!'@+`=]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Document';
async function dIndex() { return await Stock.lire('docs_index', []); }
async function dSauverIndex(l) { await Stock.ecrire('docs_index', l); }
async function dDossiers() { return await Stock.lire('docs_dossiers', D_DOSSIERS); }
async function dUri(chemin, dir = 'DOCUMENTS') { return (await Filesystem.getUri({path: chemin, directory: dir})).uri; }
async function dExiste(chemin) { try { await Filesystem.stat({path: chemin, directory: 'DOCUMENTS'}); return true; } catch (e) { return false; } }
async function dCheminLibre(dossier, nom, ext) {
  let base = `${D_RACINE}/${dossier}/${dPropre(nom)}`, c = `${base}.${ext}`, i = 2;
  while (await dExiste(c)) c = `${base} (${i++}).${ext}`;
  return c;
}
async function dMinis() { if (!D_MINI) D_MINI = await Stock.lire('docs_mini', {}); return D_MINI; }
async function dMiniature(doc) {
  const m = await dMinis();
  if (m[doc.id]) return m[doc.id];
  if (!Docs() || !['pdf', 'jpg', 'jpeg', 'png', 'heic'].includes(doc.type)) return '';
  try {
    const r = await Docs().miniature({chemin: await dUri(doc.chemin), taille: 200});
    if (r.image) {
      m[doc.id] = r.image;
      const cles = Object.keys(m); if (cles.length > 120) delete m[cles[0]];
      await Stock.ecrire('docs_mini', m);
    }
    return r.image || '';
  } catch (e) { return ''; }
}

// les fichiers mis à la main dans Fichiers › Jarvis › Mes documents apparaissent aussi
async function dSynchroniser() {
  if (!Filesystem) return dIndex();
  const index = await dIndex(), vus = new Set(), dossiers = await dDossiers();
  let lus = [];
  try { lus = (await Filesystem.readdir({path: D_RACINE, directory: 'DOCUMENTS'})).files; } catch (e) {
    try { await Filesystem.mkdir({path: D_RACINE + '/Divers', directory: 'DOCUMENTS', recursive: true}); } catch (x) {}
  }
  for (const d of lus.filter(x => x.type === 'directory')) {
    if (!dossiers.includes(d.name)) dossiers.push(d.name);
    let fichiers = [];
    try { fichiers = (await Filesystem.readdir({path: `${D_RACINE}/${d.name}`, directory: 'DOCUMENTS'})).files; } catch (e) {}
    for (const f of fichiers.filter(x => x.type !== 'directory' && !x.name.startsWith('.'))) {
      const chemin = `${D_RACINE}/${d.name}/${f.name}`;
      vus.add(chemin);
      if (!index.some(x => x.chemin === chemin)) {
        index.push({id: 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), nom: f.name.replace(/\.[^.]+$/, ''), dossier: d.name,
          chemin, type: dExt(f.name), octets: f.size || 0, date: f.mtime || Date.now(), texte: '', source: 'fichiers'});
      }
    }
  }
  const garde = lus.length ? index.filter(x => vus.has(x.chemin)) : index;
  await Stock.ecrire('docs_dossiers', dossiers);
  await dSauverIndex(garde);
  return garde;
}

// ---------- Word (.docx) fait à la main : un petit zip « stocké » (sans compression)
function dCrc32(o) {
  let t = dCrc32.t; if (!t) { t = dCrc32.t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } }
  let c = 0xFFFFFFFF; for (let i = 0; i < o.length; i++) c = t[(c ^ o[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0;
}
function dZip(fichiers) {
  const enc = new TextEncoder(), morceaux = [], central = []; let decalage = 0;
  const u16 = v => [v & 255, (v >>> 8) & 255], u32 = v => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
  for (const [nom, contenu] of fichiers) {
    const n = enc.encode(nom), d = enc.encode(contenu), crc = dCrc32(d);
    const tete = [...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(d.length), ...u32(d.length), ...u16(n.length), ...u16(0)];
    morceaux.push(new Uint8Array(tete), n, d);
    central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(d.length), ...u32(d.length),
      ...u16(n.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(decalage)]), n);
    decalage += tete.length + n.length + d.length;
  }
  const tailleCentral = central.reduce((s, x) => s + x.length, 0);
  const fin = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(fichiers.length), ...u16(fichiers.length), ...u32(tailleCentral), ...u32(decalage), ...u16(0)]);
  return new Blob([...morceaux, ...central, fin], {type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
}
function dDocx(titre, texte) {
  const x = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const para = t => `<w:p>${t.split('\n').map((l, i) => (i ? '<w:r><w:br/></w:r>' : '') + `<w:r><w:t xml:space="preserve">${x(l)}</w:t></w:r>`).join('')}</w:p>`;
  const corps = `<w:p><w:pPr><w:spacing w:after="200"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:t xml:space="preserve">${x(titre)}</w:t></w:r></w:p>`
    + (texte.trim() ? texte.split(/\n{2,}/).map(para).join('') : para('(aucun texte trouvé)'));
  return dZip([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
    ['word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${corps}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`],
  ]);
}

// ---------- page principale
async function vueDocs() {
  const zone = $('#vue');
  if (!Filesystem) { zone.innerHTML = '<div class="carte vide">Documents marche dans l\'app sur l\'iPhone.</div>'; return; }
  const index = await dSynchroniser();
  const dossiers = await dDossiers();
  const q = dNorm(D_RECH);
  const liste = index.filter(d => (D_DOSSIER === 'tous' || d.dossier === D_DOSSIER) && (!q || dNorm(d.nom + ' ' + d.texte).includes(q)))
    .sort((a, b) => b.date - a.date);
  const total = index.reduce((s, d) => s + (d.octets || 0), 0);
  const camOn = await Stock.lire('camera_on', true);
  zone.innerHTML = `
    <div class="d-actions">
      <button class="d-gros${camOn ? '' : ' d-off'}" id="d-scan"><span>${camOn ? '📷' : '🚫'}</span>${camOn ? 'Scanner' : 'Caméra coupée'}</button>
      <button class="d-gros" id="d-photo"><span>🖼</span>Photo ou capture</button>
      <button class="d-gros" id="d-import"><span>📥</span>Importer</button>
    </div>
    <input type="file" id="d-in-photo" accept="image/*" multiple hidden>
    <input type="file" id="d-in-import" accept=".pdf,.docx,.doc,.txt,.rtf,.xlsx,.xls,.pptx,.jpg,.jpeg,.png,.heic,application/pdf,image/*" multiple hidden>
    <input type="search" id="d-rech" class="d-rech" placeholder="🔍 Rechercher (nom ou texte du document)" value="${esc(D_RECH)}">
    <div class="d-dossiers">${['tous', ...dossiers].map(d => `<button class="d-dos${d === D_DOSSIER ? ' on' : ''}" data-d="${esc(d)}">${d === 'tous' ? 'Tous' : '📁 ' + esc(d)}
      <small>${d === 'tous' ? index.length : index.filter(x => x.dossier === d).length}</small></button>`).join('')}<button class="d-dos" id="d-newdos">＋</button></div>
    ${liste.length ? `<div class="d-seltete">${D_SEL ? `<button id="d-seltout">${liste.every(d => D_SEL.has(d.id)) ? 'Tout désélectionner' : 'Tout sélectionner'}</button><button id="d-selfin" class="fort">OK</button>`
        : `<button id="d-selon">Sélectionner</button>`}</div>
      <div class="d-grille${D_SEL ? ' d-enselection' : ''}">${liste.map(d => `<button class="d-doc${D_SEL && D_SEL.has(d.id) ? ' choisi' : ''}" data-id="${esc(d.id)}">
        <span class="d-coche"></span>
        <span class="d-mini" data-mini="${esc(d.id)}"><i>${D_ICONES[d.type] || D_ICONES.autre}</i></span>
        <b>${esc(d.nom)}</b><small>${esc(d.type.toUpperCase())} · ${dTaille(d.octets || 0)}${d.pages ? ' · ' + d.pages + ' p.' : ''}</small>
        <small>${esc(new Date(d.date).toLocaleDateString('fr-FR', {day: 'numeric', month: 'short'}))} · ${esc(d.dossier)}</small></button>`).join('')}</div>`
      : `<div class="carte vide">${index.length ? 'Aucun document ici.' : 'Aucun document pour l\'instant.<br>Scanne une feuille, transforme une photo ou importe un PDF.'}</div>`}
    <p class="source">${index.length} document${index.length > 1 ? 's' : ''} · ${dTaille(total)} · dans Fichiers › Jarvis › ${D_RACINE}</p>
    ${D_SEL ? `<div class="d-selbarre"><span id="d-selnb"></span><button id="d-selpart">⬆️ Partager</button><button id="d-selsupp" class="rouge">🗑 Supprimer</button></div>` : ''}`;
  $('#d-scan').onclick = dScanner;
  $('#d-photo').onclick = () => $('#d-in-photo').click();
  $('#d-import').onclick = () => $('#d-in-import').click();
  $('#d-in-photo').onchange = e => dDepuisPhotos([...e.target.files]);
  $('#d-in-import').onchange = e => dImporter([...e.target.files]);
  $('#d-rech').oninput = e => { D_RECH = e.target.value; clearTimeout(window.__dRech); window.__dRech = setTimeout(async () => { await vueDocs(); const r = $('#d-rech'); if (r) { r.focus(); r.setSelectionRange(r.value.length, r.value.length); } }, 250); };
  zone.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { D_DOSSIER = b.dataset.d; vueDocs(); });
  $('#d-newdos').onclick = async () => {
    const nom = dPropre(prompt('Nom du nouveau dossier :') || '');
    if (!nom || nom === 'Document') return;
    const l = await dDossiers(); if (l.includes(nom)) return toast('Ce dossier existe déjà', true);
    try { await Filesystem.mkdir({path: `${D_RACINE}/${nom}`, directory: 'DOCUMENTS', recursive: true}); } catch (e) {}
    l.push(nom); await Stock.ecrire('docs_dossiers', l); D_DOSSIER = nom; vueDocs();
  };
  // sélection de plusieurs documents (bouton « Sélectionner » ou appui long sur un document)
  const majSel = () => {
    zone.querySelectorAll('.d-doc').forEach(b => b.classList.toggle('choisi', !!D_SEL && D_SEL.has(b.dataset.id)));
    const n = D_SEL ? D_SEL.size : 0, nb = $('#d-selnb');
    if (nb) nb.textContent = n ? `${n} choisi${n > 1 ? 's' : ''} · ${dTaille(index.filter(d => D_SEL.has(d.id)).reduce((s, d) => s + (d.octets || 0), 0))}` : 'Touche les documents';
    ['#d-selpart', '#d-selsupp'].forEach(id => { const b = $(id); if (b) b.disabled = !n; });
    const t = $('#d-seltout'); if (t) t.textContent = liste.every(d => D_SEL.has(d.id)) ? 'Tout désélectionner' : 'Tout sélectionner';
  };
  if ($('#d-selon')) $('#d-selon').onclick = () => { D_SEL = new Set(); vueDocs(); };
  if ($('#d-selfin')) $('#d-selfin').onclick = () => { D_SEL = null; vueDocs(); };
  if ($('#d-seltout')) $('#d-seltout').onclick = () => {
    if (liste.every(d => D_SEL.has(d.id))) liste.forEach(d => D_SEL.delete(d.id)); else liste.forEach(d => D_SEL.add(d.id));
    majSel();
  };
  zone.querySelectorAll('.d-doc').forEach(b => {
    let appui = null, long = false;
    b.addEventListener('touchstart', () => { long = false; appui = setTimeout(() => {
      long = true; if (!D_SEL) { D_SEL = new Set([b.dataset.id]); try { navigator.vibrate && navigator.vibrate(15); } catch (e) {} vueDocs(); }
    }, 480); }, {passive: true});
    ['touchend', 'touchmove', 'touchcancel'].forEach(ev => b.addEventListener(ev, () => clearTimeout(appui), {passive: true}));
    b.oncontextmenu = e => e.preventDefault();
    b.onclick = () => {
      if (long) { long = false; return; }
      if (D_SEL) { D_SEL.has(b.dataset.id) ? D_SEL.delete(b.dataset.id) : D_SEL.add(b.dataset.id); majSel(); }
      else dFeuilleDoc(b.dataset.id);
    };
  });
  if (D_SEL) {
    majSel();
    $('#d-selpart').onclick = async () => {
      const choisis = index.filter(d => D_SEL.has(d.id));
      if (!choisis.length) return;
      try {
        const files = [];
        for (const d of choisis) files.push(await dUri(d.chemin));
        await Share.share(files.length === 1 ? {url: files[0], title: choisis[0].nom} : {files, title: `${files.length} documents`});
      } catch (e) { if (!/cancel|annul/i.test(String(e && e.message || e))) toast('Partage impossible : ' + (e.message || e), true); }
    };
    $('#d-selsupp').onclick = async () => {
      const choisis = index.filter(d => D_SEL.has(d.id));
      if (!choisis.length) return;
      if (!confirm(choisis.length === 1 ? `Supprimer « ${choisis[0].nom} » ? Il sera effacé de l'iPhone.`
        : `Supprimer ces ${choisis.length} documents ? Ils seront effacés de l'iPhone.`)) return;
      for (const d of choisis) { try { await Filesystem.deleteFile({path: d.chemin, directory: 'DOCUMENTS'}); } catch (e) {} }
      await dSauverIndex(index.filter(d => !D_SEL.has(d.id)));
      toast(choisis.length === 1 ? 'Supprimé' : `${choisis.length} documents supprimés`);
      D_SEL = null; vueDocs();
    };
  }
  for (const d of liste.slice(0, 60)) {
    dMiniature(d).then(src => { const el = document.querySelector(`[data-mini="${CSS.escape(d.id)}"]`); if (src && el) el.innerHTML = `<img src="${src}" alt="">`; });
  }
}

// ---------- nouvelles pages : scanner ou photos
async function dScanner() {
  if (!(await Stock.lire('camera_on', true))) {
    rFeuille(`<div class="r-ftete"><b>🚫 Appareil photo désactivé</b><button class="btn sec petit" onclick="rFermer()">Fermer</button></div>
      <p>Tu as désactivé l'appareil photo dans Jarvis. Le scanner ne peut pas s'ouvrir.</p>
      <p class="note">Tu peux quand même transformer une photo de ta galerie avec « Photo ou capture ».</p>
      <button class="btn plein" id="cam-on">Réactiver l'appareil photo</button>`);
    $('#cam-on').onclick = async () => { await Stock.ecrire('camera_on', true); rFermer(); toast('Appareil photo réactivé 📷'); vueDocs(); };
    return;
  }
  if (!Docs()) return toast('Le scanner arrive avec la mise à jour de Jarvis (module Documents)', true);
  try {
    const r = await Docs().scanner();
    if (r.pages && r.pages.length) dFeuilleNouveau(r.pages, r.titre && !/^(Scanned Document|Document numérisé)/i.test(r.titre) ? r.titre : '', 'scan');
  } catch (e) { if (!/annul/i.test(String(e.message || e))) toast('Scanner : ' + (e.message || e), true); }
}
async function dDepuisPhotos(fichiers) {
  if (!fichiers.length) return;
  const pages = [];
  for (const [i, f] of fichiers.entries()) {
    const data = await blobVersBase64(f);
    const res = await Filesystem.writeFile({path: `jarvis-photos/${Date.now()}-${i}.jpg`, data, directory: 'CACHE', recursive: true});
    pages.push(res.uri);
  }
  dFeuilleNouveau(pages, fichiers.length === 1 ? fichiers[0].name.replace(/\.[^.]+$/, '').replace(/^IMG_\d+$/i, '') : '', 'photo');
}

async function dFeuilleNouveau(pages, titre, source) {
  const dossiers = await dDossiers();
  const choix = Object.assign({format: 'pdf', compression: 'moyen', noirBlanc: false, dossier: D_DOSSIER !== 'tous' ? D_DOSSIER : 'Divers'},
    await Stock.lire('docs_choix', {}));
  if (!dossiers.includes(choix.dossier)) choix.dossier = dossiers[0];
  const defaut = titre || `${source === 'scan' ? 'Scan' : 'Photo'} du ${new Date().toLocaleDateString('fr-FR', {day: 'numeric', month: 'short'})} ${new Date().toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'}).replace(':', 'h')}`;
  rFeuille(`<div class="r-ftete"><b>Nouveau document · ${pages.length} page${pages.length > 1 ? 's' : ''}</b><button class="btn sec petit" id="dn-x">Annuler</button></div>
    <div class="d-pages">${pages.map((p, i) => `<span class="d-page" data-p="${i}"><i>${i + 1}</i></span>`).join('')}</div>
    <label class="d-lab">Nom</label><input id="dn-nom" value="${esc(defaut)}" autocomplete="off">
    <label class="d-lab">Format</label><div class="d-choix" id="dn-format">${Object.entries(D_FORMATS).map(([k, n]) => `<button data-v="${k}" class="${k === choix.format ? 'on' : ''}">${n}</button>`).join('')}</div>
    <p class="note d-aide" id="dn-aide"></p>
    <div id="dn-comp-bloc"><label class="d-lab">Taille</label><div class="d-choix" id="dn-comp">${Object.entries(D_COMPRESSION).map(([k, v]) => `<button data-v="${k}" class="${k === choix.compression ? 'on' : ''}">${v[0]}</button>`).join('')}</div>
      <label class="ligne d-nb"><input type="checkbox" id="dn-nb" ${choix.noirBlanc ? 'checked' : ''}> Noir et blanc (plus léger, idéal pour du texte)</label></div>
    <label class="d-lab">Dossier</label><div class="d-choix d-choix-dos" id="dn-dos">${dossiers.map(d => `<button data-v="${esc(d)}" class="${d === choix.dossier ? 'on' : ''}">${esc(d)}</button>`).join('')}</div>
    <button class="btn plein" id="dn-ok" style="margin-top:14px">Enregistrer</button>`);
  // miniatures des pages
  pages.forEach(async (p, i) => {
    try { const r = Docs() ? await Docs().miniature({chemin: p, taille: 120}) : null; const el = document.querySelector(`.d-page[data-p="${i}"]`); if (r && r.image && el) el.innerHTML = `<img src="${r.image}" alt=""><i>${i + 1}</i>`; } catch (e) {}
  });
  const aides = {pdf: 'PDF avec le texte reconnu dedans : tu pourras chercher et copier les mots.', docx: 'Le texte de la feuille, modifiable dans Word (la mise en page n\'est pas gardée).',
    txt: 'Seulement le texte, pour le copier-coller.', jpg: 'Une image par page, redressée et nette.'};
  const majAide = () => { $('#dn-aide').textContent = aides[choix.format]; $('#dn-comp-bloc').style.display = ['pdf', 'jpg'].includes(choix.format) ? '' : 'none'; };
  const groupe = (id, cle) => document.querySelectorAll(`#${id} [data-v]`).forEach(b => b.onclick = () => {
    choix[cle] = b.dataset.v; document.querySelectorAll(`#${id} [data-v]`).forEach(x => x.classList.toggle('on', x === b)); majAide();
  });
  groupe('dn-format', 'format'); groupe('dn-comp', 'compression'); groupe('dn-dos', 'dossier'); majAide();
  $('#dn-nb').onchange = e => { choix.noirBlanc = e.target.checked; };
  $('#dn-x').onclick = rFermer;
  $('#dn-ok').onclick = async () => {
    const b = $('#dn-ok'); b.disabled = true; b.textContent = choix.format === 'pdf' ? 'Création du PDF et lecture du texte…' : 'Traitement…';
    try {
      await Stock.ecrire('docs_choix', choix);
      const docs = await dCreer(pages, $('#dn-nom').value, choix, source);
      rFermer();
      const o = docs.reduce((s, d) => s + d.octets, 0);
      toast(`${docs.length > 1 ? docs.length + ' fichiers' : D_FORMATS[choix.format].split(' ')[1]} enregistré${docs.length > 1 ? 's' : ''} · ${dTaille(o)} ✓`);
      D_DOSSIER = choix.dossier; vueDocs();
    } catch (e) { toast('Impossible : ' + (e.message || e), true); b.disabled = false; b.textContent = 'Enregistrer'; }
  };
}

async function dCreer(pages, nom, choix, source) {
  const [, qualite, maxPx] = D_COMPRESSION[choix.compression];
  const base = {dossier: choix.dossier, date: Date.now(), source};
  const nouveau = (chemin, ext, octets, extra = {}) => Object.assign({id: 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    nom: chemin.split('/').pop().replace(/\.[^.]+$/, ''), chemin, type: ext, octets, texte: '', pages: 0}, base, extra);
  const D = Docs();
  if (!D) throw new Error('module Documents absent (mets Jarvis à jour)');
  const out = [];
  if (choix.format === 'pdf') {
    const chemin = await dCheminLibre(choix.dossier, nom, 'pdf');
    const r = await D.creerPdf({images: pages, sortie: await dUri(chemin), qualite, maxPx, texte: true, noirBlanc: !!choix.noirBlanc});
    let texte = '';
    try { texte = (await D.texteDuPdf({chemin: r.chemin})).texte || ''; } catch (e) {}
    out.push(nouveau(chemin, 'pdf', r.octets, {pages: r.pages, texte: texte.slice(0, 4000)}));
  } else if (choix.format === 'docx' || choix.format === 'txt') {
    const t = (await D.lireTexte({chemins: pages})).pages.map(x => x.trim()).filter(Boolean).join('\n\n');
    const titre = dPropre(nom);
    const blob = choix.format === 'docx' ? dDocx(titre, t) : new Blob([t || '(aucun texte trouvé)'], {type: 'text/plain'});
    const chemin = await dCheminLibre(choix.dossier, nom, choix.format);
    await Filesystem.writeFile({path: chemin, data: await blobVersBase64(blob), directory: 'DOCUMENTS', recursive: true});
    out.push(nouveau(chemin, choix.format, blob.size, {texte: t.slice(0, 4000)}));
    if (!t) toast('Aucun texte reconnu sur la photo', true);
  } else {
    for (const [i, p] of pages.entries()) {
      const chemin = await dCheminLibre(choix.dossier, pages.length > 1 ? `${nom} - page ${i + 1}` : nom, 'pdf');
      // une page -> PDF temporaire, puis miniature en JPG via le module (image redressée et compressée)
      const tmp = await D.creerPdf({images: [p], sortie: await dUri(`jarvis-photos/tmp-${Date.now()}.pdf`, 'CACHE'), qualite, maxPx, texte: false, noirBlanc: !!choix.noirBlanc});
      const mini = await D.miniature({chemin: tmp.chemin, taille: maxPx / 1.4});
      const data = (mini.image || '').split(',')[1];
      if (!data) continue;
      const cheminJpg = chemin.replace(/\.pdf$/, '.jpg');
      await Filesystem.writeFile({path: cheminJpg, data, directory: 'DOCUMENTS', recursive: true});
      out.push(nouveau(cheminJpg, 'jpg', Math.round(data.length * 0.75)));
    }
  }
  const index = await dIndex(); index.push(...out); await dSauverIndex(index);
  return out;
}

async function dImporter(fichiers) {
  if (!fichiers.length) return;
  const dossier = D_DOSSIER !== 'tous' ? D_DOSSIER : 'Divers';
  const index = await dIndex(); let n = 0;
  for (const f of fichiers) {
    const ext = dExt(f.name) || 'autre';
    const chemin = await dCheminLibre(dossier, f.name.replace(/\.[^.]+$/, ''), ext);
    await Filesystem.writeFile({path: chemin, data: await blobVersBase64(f), directory: 'DOCUMENTS', recursive: true});
    const doc = {id: 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), nom: chemin.split('/').pop().replace(/\.[^.]+$/, ''),
      dossier, chemin, type: ext, octets: f.size, date: Date.now(), texte: '', pages: 0, source: 'import'};
    if (ext === 'pdf' && Docs()) { try { const r = await Docs().texteDuPdf({chemin: await dUri(chemin)}); doc.texte = (r.texte || '').slice(0, 4000); doc.pages = r.pages; } catch (e) {} }
    if (ext === 'txt') { try { doc.texte = (await f.text()).slice(0, 4000); } catch (e) {} }
    index.push(doc); n++;
  }
  await dSauverIndex(index);
  toast(`${n} fichier${n > 1 ? 's' : ''} importé${n > 1 ? 's' : ''} dans ${dossier} ✓`);
  vueDocs();
}

// ---------- un document : ouvrir, convertir, compresser, renommer, déplacer, partager, supprimer
async function dFeuilleDoc(id) {
  const index = await dIndex(), doc = index.find(d => d.id === id);
  if (!doc) return;
  const image = ['jpg', 'jpeg', 'png', 'heic'].includes(doc.type), pdf = doc.type === 'pdf';
  rFeuille(`<div class="r-ftete"><b>${D_ICONES[doc.type] || D_ICONES.autre} ${esc(doc.nom)}</b><button class="btn sec petit" id="dd-x">Fermer</button></div>
    <p class="note" style="margin:0 0 10px">${esc(doc.type.toUpperCase())} · ${dTaille(doc.octets || 0)}${doc.pages ? ' · ' + doc.pages + ' page' + (doc.pages > 1 ? 's' : '') : ''} · 📁 ${esc(doc.dossier)}</p>
    <button class="btn plein" id="dd-ouvrir">${pdf ? '📖 Lire · surligner · annoter · signer' : 'Ouvrir'}</button>
    <div class="d-liste-act">
      ${pdf || image ? '<button data-a="vrai" class="d-vrai">📄 PDF en vrai <small>vrai texte, même mise en page ou texte simple</small></button>' : ''}
      ${pdf ? '<button data-a="compresser">🗜 Compresser</button><button data-a="docx">📝 En Word</button><button data-a="txt">🔤 En texte</button>' : ''}
      ${image ? '<button data-a="img-pdf">📄 En PDF</button><button data-a="img-docx">📝 En Word</button><button data-a="img-txt">🔤 En texte</button>' : ''}
      <button data-a="partager">📤 Partager / envoyer</button>
      <button data-a="renommer">✏️ Renommer</button>
      <button data-a="deplacer">📁 Changer de dossier</button>
      <button data-a="supprimer" class="d-rouge">🗑 Supprimer</button>
    </div>`);
  $('#dd-x').onclick = rFermer;
  $('#dd-ouvrir').onclick = async () => {
    try {
      const uri = await dUri(doc.chemin);
      if (Docs()) {
        // PDF : le lecteur de Jarvis (chercher, surligner, texte, formulaires, signature) ; le reste : aperçu iOS
        const r = pdf && Docs().lecteur ? await Docs().lecteur({chemin: uri, titre: doc.nom}) : await Docs().ouvrir({chemin: uri});
        if (r && r.modifie) {   // annotations enregistrées : nouvelle taille, nouvelle miniature
          try { const st = await Filesystem.stat({path: doc.chemin, directory: 'DOCUMENTS'}); doc.octets = st.size; } catch (e) {}
          const m = await dMinis(); delete m[doc.id]; await Stock.ecrire('docs_mini', m);
          await dSauverIndex(index); toast('Modifications enregistrées ✓'); rFermer(); vueDocs();
        }
      } else if (Share) await Share.share({url: uri, title: doc.nom});
    } catch (e) { toast('Ouverture impossible : ' + (e.message || e), true); }
  };
  document.querySelectorAll('.d-liste-act [data-a]').forEach(b => b.onclick = () => dAction(b.dataset.a, doc, index, b));
}

async function dAction(a, doc, index, bouton) {
  const D = Docs();
  const occupe = t => { bouton.disabled = true; bouton.textContent = t; };
  try {
    if (a === 'partager') { await Share.share({url: await dUri(doc.chemin), title: doc.nom}); return; }
    if (a === 'renommer') {
      const nom = dPropre(prompt('Nouveau nom :', doc.nom) || ''); if (!nom || nom === doc.nom) return;
      const vers = await dCheminLibre(doc.dossier, nom, doc.type);
      await Filesystem.rename({from: doc.chemin, to: vers, directory: 'DOCUMENTS', toDirectory: 'DOCUMENTS'});
      doc.chemin = vers; doc.nom = vers.split('/').pop().replace(/\.[^.]+$/, '');
      await dSauverIndex(index); rFermer(); vueDocs(); return;
    }
    if (a === 'deplacer') {
      const dossiers = (await dDossiers()).filter(d => d !== doc.dossier);
      rFeuille(`<div class="r-ftete"><b>Changer de dossier</b><button class="btn sec petit" onclick="rFermer()">Annuler</button></div>
        <div class="d-liste-act">${dossiers.map(d => `<button data-dos="${esc(d)}">📁 ${esc(d)}</button>`).join('')}</div>`);
      document.querySelectorAll('[data-dos]').forEach(b => b.onclick = async () => {
        const vers = await dCheminLibre(b.dataset.dos, doc.nom, doc.type);
        await Filesystem.rename({from: doc.chemin, to: vers, directory: 'DOCUMENTS', toDirectory: 'DOCUMENTS'});
        doc.chemin = vers; doc.dossier = b.dataset.dos; await dSauverIndex(index); rFermer(); toast(`Rangé dans ${b.dataset.dos} ✓`); vueDocs();
      });
      return;
    }
    if (a === 'supprimer') {
      if (!confirm(`Supprimer « ${doc.nom} » ? Il sera effacé de l'iPhone.`)) return;
      try { await Filesystem.deleteFile({path: doc.chemin, directory: 'DOCUMENTS'}); } catch (e) {}
      await dSauverIndex(index.filter(d => d.id !== doc.id)); rFermer(); toast('Supprimé'); vueDocs(); return;
    }
    if (!D) throw new Error('module Documents absent (mets Jarvis à jour)');
    const uri = await dUri(doc.chemin);
    if (a === 'compresser') {
      occupe('Compression…');
      const vers = await dCheminLibre(doc.dossier, doc.nom + ' (compressé)', 'pdf');
      const [, q, px] = D_COMPRESSION.moyen;
      const r = await D.compresserPdf({chemin: uri, sortie: await dUri(vers), qualite: q, maxPx: px});
      if (r.apres >= r.avant) {
        try { await Filesystem.deleteFile({path: vers, directory: 'DOCUMENTS'}); } catch (e) {}
        toast('Ce PDF est déjà léger : la compression ne le réduit pas', true); rFermer(); return;
      }
      index.push(Object.assign({}, doc, {id: 'd' + Date.now().toString(36), chemin: vers, nom: vers.split('/').pop().replace(/\.pdf$/, ''), octets: r.apres, date: Date.now()}));
      await dSauverIndex(index); rFermer();
      toast(`${dTaille(r.avant)} → ${dTaille(r.apres)} (-${Math.min(99, Math.round(100 - r.apres * 100 / r.avant))} %) ✓`); vueDocs(); return;
    }
    if (a === 'docx' || a === 'txt') {
      occupe('Lecture du texte…');
      const t = ((await D.texteDuPdf({chemin: uri})).texte || '').trim();
      if (!t) { toast('Ce PDF ne contient pas de texte lisible (une image scannée sans texte)', true); rFermer(); return; }
      return dEnregistrerTexte(a, doc, t, index);
    }
    if (a === 'img-txt' || a === 'img-docx') {
      occupe('Lecture du texte…');
      const t = (await D.lireTexte({chemins: [uri]})).pages.join('\n\n').trim();
      if (!t) { toast('Aucun texte reconnu sur cette image', true); rFermer(); return; }
      return dEnregistrerTexte(a === 'img-txt' ? 'txt' : 'docx', doc, t, index);
    }
    if (a === 'vrai') {
      rFeuille(`<div class="r-ftete"><b>📄 PDF en vrai</b><button class="btn sec petit" onclick="rFermer()">Annuler</button></div>
        <div class="d-liste-act">
          <button data-v="vrai-page" class="d-vrai">📰 Même mise en page <small>le vrai texte à la même place, photos gardées</small></button>
          <button data-v="vrai-texte" class="d-vrai">📝 Texte simple <small>texte remis à la suite, très léger, facile à lire</small></button>
        </div>`);
      document.querySelectorAll('[data-v^="vrai-"]').forEach(b => b.onclick = () => dAction(b.dataset.v, doc, index, b));
      return;
    }
    if (a === 'vrai-page') {
      occupe('📰 Lecture et mise en page…');
      const vers0 = await dCheminLibre(doc.dossier, doc.nom + ' (vrai PDF)', 'pdf');
      const r = await D.pdfMemePage({source: uri, sortie: await dUri(vers0)});
      if (!r.lignes) {
        try { await Filesystem.deleteFile({path: vers0, directory: 'DOCUMENTS'}); } catch (e) {}
        toast('Aucun texte reconnu sur cette page', true); rFermer(); return;
      }
      let vers = vers0;
      const titre = r.titre ? dPropre(r.titre.replace(/[.:;,]+$/, '')) : '';
      if (titre.length >= 6) {
        const joli = await dCheminLibre(doc.dossier, titre, 'pdf');
        try { await Filesystem.rename({from: vers0, to: joli, directory: 'DOCUMENTS', toDirectory: 'DOCUMENTS'}); vers = joli; } catch (e) {}
      }
      let texte = '';
      try { texte = ((await D.texteDuPdf({chemin: await dUri(vers)})).texte || '').slice(0, 4000); } catch (e) {}
      const nouveau = {id: 'd' + Date.now().toString(36), nom: vers.split('/').pop().replace(/\.pdf$/, ''), dossier: doc.dossier, chemin: vers,
        type: 'pdf', octets: r.octets, pages: r.pages, date: Date.now(), texte, source: 'vrai'};
      index.push(nouveau); await dSauverIndex(index); rFermer(); vueDocs();
      toast(`Vrai PDF créé ✓ ${dTaille(r.octets)} · ${r.photos} photo${r.photos > 1 ? 's' : ''} gardée${r.photos > 1 ? 's' : ''} · relis-le`);
      if (D.lecteur) { try { await D.lecteur({chemin: await dUri(vers), titre: nouveau.nom}); } catch (e) {} }
      return;
    }
    if (a === 'vrai-texte') {
      occupe('📄 Lecture de la page…');
      const lu = await D.lignesTexte({source: uri});
      const mp = dMiseEnPage(lu.pages || []);
      if (!mp.nb) { toast('Aucun texte reconnu sur cette page', true); rFermer(); return; }
      occupe('📄 Mise en page…');
      const nom = mp.titre && mp.titre.length >= 6 ? mp.titre.replace(/[.:;,]+$/, '') : doc.nom + ' (vrai PDF)';
      const vers = await dCheminLibre(doc.dossier, nom, 'pdf');
      const r = await D.htmlEnPdf({html: mp.html, sortie: await dUri(vers), titre: mp.titre || doc.nom});
      let texte = '';
      try { texte = ((await D.texteDuPdf({chemin: await dUri(vers)})).texte || '').slice(0, 4000); } catch (e) {}
      const nouveau = {id: 'd' + Date.now().toString(36), nom: vers.split('/').pop().replace(/\.pdf$/, ''), dossier: doc.dossier, chemin: vers,
        type: 'pdf', octets: r.octets, pages: r.pages, date: Date.now(), texte, source: 'vrai'};
      index.push(nouveau); await dSauverIndex(index); rFermer(); vueDocs();
      toast(`Vrai PDF créé ✓ ${dTaille(r.octets)} · ${r.pages} page${r.pages > 1 ? 's' : ''} · relis-le, la lecture peut faire des fautes`);
      if (D.lecteur) { try { await D.lecteur({chemin: await dUri(vers), titre: nouveau.nom}); } catch (e) {} }
      return;
    }
    if (a === 'img-pdf') {
      occupe('Création du PDF…');
      const vers = await dCheminLibre(doc.dossier, doc.nom, 'pdf');
      const [, q, px] = D_COMPRESSION.moyen;
      const r = await D.creerPdf({images: [uri], sortie: await dUri(vers), qualite: q, maxPx: px, texte: true});
      index.push({id: 'd' + Date.now().toString(36), nom: vers.split('/').pop().replace(/\.pdf$/, ''), dossier: doc.dossier, chemin: vers, type: 'pdf', octets: r.octets, pages: r.pages,
        date: Date.now(), texte: '', source: 'photo'});
      await dSauverIndex(index); rFermer(); toast(`PDF créé · ${dTaille(r.octets)} ✓`); vueDocs(); return;
    }
  } catch (e) { toast('Impossible : ' + (e.message || e), true); rFermer(); }
}
async function dEnregistrerTexte(format, doc, t, index) {
  const blob = format === 'docx' ? dDocx(doc.nom, t) : new Blob([t], {type: 'text/plain'});
  const vers = await dCheminLibre(doc.dossier, doc.nom, format);
  await Filesystem.writeFile({path: vers, data: await blobVersBase64(blob), directory: 'DOCUMENTS', recursive: true});
  index.push({id: 'd' + Date.now().toString(36), nom: vers.split('/').pop().replace(/\.[^.]+$/, ''), dossier: doc.dossier, chemin: vers, type: format,
    octets: blob.size, pages: 0, date: Date.now(), texte: t.slice(0, 4000), source: 'conversion'});
  await dSauverIndex(index); rFermer(); toast(`${format === 'docx' ? 'Word' : 'Texte'} créé ✓`); vueDocs();
}

// ===== « PDF en vrai » : le texte d'une photo de page est remis en page comme un vrai document =====
// lignes OCR (x, y, w, h en fraction de la page, origine en haut à gauche) → titres, chapeau, paragraphes dans le bon ordre de lecture
function dMiseEnPage(pages) {
  const blocsDoc = [];
  for (const pg of pages) {
    const R = pg.ratio || 0.707;   // largeur / hauteur : on mesure tout en « hauteurs de page »
    let L = (pg.lignes || []).map(l => ({t: String(l.t || '').replace(/\s+/g, ' ').trim(), x: l.x * R, y: l.y, w: l.w * R, h: l.h, c: l.c == null ? 1 : l.c}))
      .filter(l => (l.t.match(/[A-Za-zÀ-ÿ0-9]/g) || []).length >= 2 && l.c >= 0.3);
    // bouts de ligne sur la même rangée et collés : une seule ligne
    L.sort((a, b) => a.y - b.y || a.x - b.x);
    const fus = [];
    for (const l of L) {
      const p = fus.find(f => Math.abs((f.y + f.h / 2) - (l.y + l.h / 2)) < Math.min(f.h, l.h) * 0.5 && Math.abs(f.h - l.h) < Math.max(f.h, l.h) * 0.4
        && l.x > f.x && l.x - (f.x + f.w) < f.h * 1.2 && l.x - (f.x + f.w) > -f.h * 0.5);
      if (p) { p.t += ' ' + l.t; const fin = Math.max(p.x + p.w, l.x + l.w); p.y = Math.min(p.y, l.y); p.w = fin - p.x; p.h = Math.max(p.h, l.h); }
      else fus.push(Object.assign({}, l));
    }
    L = fus;
    if (!L.length) continue;
    const hs = L.map(l => l.h).sort((a, b) => a - b), med = hs[Math.floor(hs.length / 2)];
    // découpe en blocs (colonnes, titres…) en coupant dans les grands espaces vides
    const decouper = (bx, prof) => {
      if (bx.length <= 1 || prof > 40) return [bx];
      const trou = axe => {
        const s = bx.map(b => axe === 'y' ? [b.y, b.y + b.h] : [b.x, b.x + b.w]).sort((a, b) => a[0] - b[0]);
        let fin = s[0][1], g = null;
        for (let i = 1; i < s.length; i++) { const e = s[i][0] - fin; if (e > 0 && (!g || e > g.e)) g = {e, a: fin + e / 2}; fin = Math.max(fin, s[i][1]); }
        return g;
      };
      const gy = trou('y'), gx = trou('x');
      const okY = gy && gy.e > med * 0.6, okX = gx && gx.e > med * 0.45;
      let axe = null;
      if (okY && okX) axe = gy.e >= gx.e ? 'y' : 'x'; else if (okY) axe = 'y'; else if (okX) axe = 'x';
      if (!axe) return [bx];
      const g = axe === 'y' ? gy : gx;
      const A = bx.filter(b => (axe === 'y' ? b.y + b.h / 2 : b.x + b.w / 2) < g.a), B = bx.filter(b => !A.includes(b));
      return [...decouper(A, prof + 1), ...decouper(B, prof + 1)];
    };
    for (const bloc of decouper(L, 0)) {
      bloc.sort((a, b) => a.y - b.y);
      const hm = bloc.reduce((s, l) => s + l.h, 0) / bloc.length;
      const gauche = Math.min(...bloc.map(l => l.x)), droite = Math.max(...bloc.map(l => l.x + l.w)), larg = droite - gauche;
      const sorte = hm >= med * 2.1 ? 'h1' : hm >= med * 1.5 ? 'h2' : hm >= med * 1.18 ? 'chapo' : hm <= med * 0.82 ? 'petit' : 'p';
      const paras = [];
      let cur = null, prec = null;
      for (const l of bloc) {
        let nouveau = !cur;
        if (prec && sorte !== 'h1' && sorte !== 'h2') {
          const ecart = l.y - (prec.y + prec.h);
          const finPhrase = /[.!?»:"”)]$/.test(prec.t);
          if (ecart > hm * 0.75) nouveau = true;
          else if (finPhrase && (l.x - gauche > larg * 0.04 || prec.x + prec.w < droite - larg * 0.18)) nouveau = true;
        }
        if (prec && /^[-–•·»>]\s?[A-ZÀ-Ý0-9]/.test(l.t)) nouveau = true;   // listes (ingrédients…)
        if (nouveau) { cur = {sorte, t: l.t, hm}; paras.push(cur); }
        else if (/[A-Za-zÀ-ÿ][-‐]$/.test(cur.t) && /^[a-zà-ÿ]/.test(l.t)) cur.t = cur.t.replace(/[-‐]$/, '') + l.t;
        else cur.t += ' ' + l.t;
        prec = l;
      }
      blocsDoc.push(...paras);
    }
  }
  // ménage : bruit (bouts de photo, numéro de page) et paragraphes coupés entre deux colonnes
  const propres = [];
  for (const b of blocsDoc) {
    if ((b.t.match(/[A-Za-zÀ-ÿ]/g) || []).length < 5) continue;
    let k = propres.length - 1;
    while (k >= 0 && propres[k].sorte === 'petit' && b.sorte === 'p') k--;   // on saute les légendes de photo
    if (b.sorte === 'p' && /^[a-zà-ÿ]/.test(b.t))   // mot coupé « enco- » … « re » avec une légende entre les deux
      for (let j = propres.length - 1; j >= Math.max(0, propres.length - 4); j--) if (propres[j].sorte === 'p' && /[A-Za-zÀ-ÿ][-‐]$/.test(propres[j].t)) { k = j; break; }
    const d = propres[k];
    if (d && d.sorte === 'p' && b.sorte === 'p' && !/[.!?»:"”)]$/.test(d.t) && /^[a-zà-ÿ]/.test(b.t)) {
      d.t = /[A-Za-zÀ-ÿ][-‐]$/.test(d.t) ? d.t.replace(/[-‐]$/, '') + b.t : d.t + ' ' + b.t;
      continue;
    }
    propres.push(b);
  }
  blocsDoc.length = 0; blocsDoc.push(...propres);
  // titre du document : le plus gros titre
  const t1 = blocsDoc.filter(b => b.sorte === 'h1' || b.sorte === 'h2').sort((a, b) => b.hm - a.hm)[0];
  const titre = t1 ? t1.t.replace(/\s+/g, ' ').trim() : '';
  for (const b of blocsDoc) if (b.sorte === 'h1' && b !== t1) b.sorte = 'h2';   // un seul grand titre
  const corps = blocsDoc.map(b => {
    const t = esc(b.t.replace(/ ([,.])/g, '$1').replace(/\s+/g, ' ').trim());
    if (b.sorte === 'h1') return `<h1>${t}</h1>`;
    if (b.sorte === 'h2') return `<h2>${t}</h2>`;
    if (b.sorte === 'chapo') return `<p class="chapo">${t}</p>`;
    if (b.sorte === 'petit') return `<p class="petit">${t}</p>`;
    if (/^[-–•·»>]\s?[A-ZÀ-Ý0-9]/.test(b.t)) return `<p class="liste">${t}</p>`;
    return `<p>${t}</p>`;
  }).join('\n');
  const html = `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><style>
body{font-family:Georgia,'Times New Roman',serif;font-size:11.5pt;line-height:1.5;color:#111;margin:0}
h1{font-family:-apple-system,Helvetica,Arial,sans-serif;font-size:22pt;line-height:1.15;margin:0 0 12pt;font-weight:800}
h2{font-family:-apple-system,Helvetica,Arial,sans-serif;font-size:14.5pt;line-height:1.25;margin:16pt 0 6pt;font-weight:700}
p{margin:0 0 8pt;text-align:justify;-webkit-hyphens:auto;hyphens:auto}
p.chapo{font-family:-apple-system,Helvetica,Arial,sans-serif;font-size:12.5pt;font-weight:600;line-height:1.4;text-align:left;margin-bottom:12pt}
p.liste{margin:0 0 3pt 12pt;text-align:left}
p.petit{font-size:9pt;color:#555;font-style:italic;text-align:left}
</style></head><body>${corps}</body></html>`;
  return {html, titre, nb: blocsDoc.length};
}
window.addEventListener('hashchange', () => { if (location.hash !== '#docs') D_SEL = null; });
