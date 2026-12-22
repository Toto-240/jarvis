/* Jarvis — Réseau : trouve les appareils connectés au même Wi-Fi que l'iPhone (IP, nom, type deviné, ports ouverts,
   temps de réponse), signale les nouveaux appareils, et permet de leur donner un surnom.
   iOS cache les adresses MAC et le trafic des autres appareils à toutes les applis : ce n'est donc pas affiché.
   À utiliser seulement sur ton réseau ou un réseau où tu as l'autorisation. Chargé avant app.js. */

const RS_PORTS = [22, 53, 80, 139, 443, 445, 554, 631, 3389, 5000, 7000, 8008, 8080, 9100, 62078];
const RS_NOMS_PORTS = {21: 'FTP', 22: 'SSH', 23: 'Telnet', 53: 'DNS', 80: 'Web (HTTP)', 139: 'Partage Windows (NetBIOS)', 443: 'Web sécurisé (HTTPS)',
  445: 'Partage Windows (SMB)', 554: 'Flux vidéo (RTSP)', 631: 'Imprimante (IPP)', 3389: 'Bureau à distance (RDP)', 5000: 'UPnP / AirPlay',
  7000: 'AirPlay', 8008: 'Chromecast', 8080: 'Web (alternatif)', 9100: 'Imprimante (RAW)', 62078: 'Synchro iPhone / iPad'};
const RS_RISQUES = {23: 'Telnet : mot de passe envoyé en clair', 21: 'FTP : mot de passe en clair', 3389: 'Bureau à distance ouvert', 445: 'Partage de fichiers ouvert'};
const RS_BONJOUR = ['_airplay._tcp', '_raop._tcp', '_googlecast._tcp', '_ipp._tcp', '_ipps._tcp', '_printer._tcp', '_pdl-datastream._tcp', '_smb._tcp',
  '_companion-link._tcp', '_device-info._tcp', '_http._tcp', '_ssh._tcp', '_rfb._tcp', '_hap._tcp', '_spotify-connect._tcp', '_workstation._tcp',
  '_sftp-ssh._tcp', '_amzn-wplay._tcp', '_homekit._tcp', '_sonos._tcp'];
let RS_EN_COURS = false, RS_DEBUT = 0;
// un scan bloqué ne doit jamais empêcher d'en relancer un : au-delà d'une minute on considère qu'il est fini
const rsOccupe = () => RS_EN_COURS && Date.now() - RS_DEBUT < 60000;
const rsIci = () => (location.hash || '').startsWith('#reseau');
// chaque étape a une durée maximum (sinon le bouton pourrait rester bloqué)
const rsDelai = (pr, ms, defaut) => Promise.race([pr, new Promise((ok, ko) => setTimeout(() => defaut === undefined ? ko(new Error('Le scan a pris trop de temps. Relance-le.')) : ok(defaut), ms))]);

const rsPlugin = () => window.__ReseauTest || plugin('Reseau');
const ipNum = ip => ip.split('.').reduce((a, b) => a * 256 + +b, 0);
const numIp = n => [24, 16, 8, 0].map(d => (n >>> d) & 255).join('.');

// les adresses à essayer (on se limite aux 254 voisines, même sur un grand réseau)
function rsAdresses(ip, masque) {
  let m = ipNum(masque || '255.255.255.0'), moi = ipNum(ip);
  if ((~m >>> 0) > 255) m = ipNum('255.255.255.0');
  const reseau = (moi & m) >>> 0, diff = (~m >>> 0);
  const res = [];
  for (let k = 1; k < diff; k++) { const a = numIp((reseau + k) >>> 0); if (a !== ip) res.push(a); }
  return {liste: res, reseau: numIp(reseau), passerelle: numIp((reseau + 1) >>> 0), bits: 32 - Math.log2(diff + 1)};
}

// devine le type d'appareil
function rsType(a) {
  const p = new Set(a.ports || []), t = (a.services || []).map(s => s.type).join(' '), n = ((a.dns || '') + ' ' + (a.bonjour || '')).toLowerCase();
  if (a.soi) return ['📱', 'Ton iPhone'];
  if (a.box) return ['📡', 'Box / routeur'];
  if (/iphone|ipad/.test(n) || (p.has(62078) && !/macbook|imac|mac-/.test(n))) return ['📱', 'iPhone / iPad'];
  if (/googlecast|amzn-wplay/.test(t) || p.has(8008) || /chromecast|tv|bravia|roku|firetv/.test(n)) return ['📺', 'TV / Chromecast'];
  if (/_ipp|_printer|pdl-datastream/.test(t) || p.has(9100) || p.has(631) || /printer|imprim|laserjet|epson|canon|brother/.test(n)) return ['🖨', 'Imprimante'];
  if (p.has(554) || /cam|ipc|dvr/.test(n)) return ['📷', 'Caméra'];
  if (/_airplay|_raop/.test(t) && /mac/.test(n)) return ['💻', 'Mac'];
  if (/_airplay|_raop/.test(t)) return ['🔊', 'Appareil AirPlay'];
  if (p.has(3389) || p.has(445) || p.has(139) || /desktop-|laptop-|pc-|windows/.test(n)) return ['💻', 'PC Windows'];
  if (/macbook|imac|mac-/.test(n)) return ['💻', 'Mac'];
  if (/raspberry|pi\b|ubuntu|debian/.test(n) || (p.has(22) && p.size <= 2)) return ['🐧', 'Linux / Raspberry Pi'];
  if (/_hap|homekit|sonos|spotify/.test(t)) return ['🏠', 'Objet connecté'];
  if (/android|galaxy|pixel|xiaomi|huawei|oneplus/.test(n)) return ['📱', 'Téléphone Android'];
  return ['❔', 'Appareil'];
}
const rsCourt = n => (n || '').replace(/\.(home|lan|local|box|localdomain|fritz\.box|bbox|livebox)\.?$/i, '').replace(/\.$/, '');

async function rsHistorique() { return await Stock.lire('reseau_hist', {}); }

async function vueReseau() {
  const zone = $('#vue');
  const dernier = await Stock.lire('reseau_dernier', null);
  const surnoms = await Stock.lire('reseau_surnoms', {});
  const P = rsPlugin();
  zone.innerHTML = `
    <div class="rs-tete">
      <div class="rs-radar${rsOccupe() ? ' tourne' : ''}"><i></i><span>📶</span></div>
      <div><b>Appareils de ton Wi-Fi</b><small>${dernier ? `Dernier scan : ${new Date(dernier.quand).toLocaleString('fr-FR', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'})} · ${dernier.appareils.length} appareil${dernier.appareils.length > 1 ? 's' : ''}` : 'Aucun scan pour l\'instant'}</small></div>
    </div>
    <button class="btn plein" id="rs-go" ${rsOccupe() || !P ? 'disabled' : ''}>${rsOccupe() ? 'Scan en cours…' : dernier ? '🔄 Relancer le scan' : '🔍 Scanner le réseau'}</button>
    <div class="rs-prog" id="rs-prog" hidden><i></i></div><p class="note" id="rs-etat" style="margin:6px 2px 0;min-height:18px">${P ? '' : 'Le scan marche seulement dans l\'appli Jarvis sur l\'iPhone.'}</p>
    <div id="rs-res">${dernier ? rsHtmlResultats(dernier, surnoms) : ''}</div>
    ${dernier || Object.keys(surnoms).length ? '<button class="btn sec plein" id="rs-reinit" style="margin-top:6px">🗑 Réinitialiser…</button>' : ''}
    <details class="carte rs-info"><summary>ℹ️ Ce que Jarvis peut voir (et pas)</summary>
      <p>✅ Les appareils qui répondent sur le Wi-Fi, leur <b>adresse IP</b>, leur <b>nom</b> quand ils l'annoncent, leurs <b>ports ouverts</b> et leur temps de réponse.</p>
      <p>❌ Les <b>adresses MAC</b> et le <b>trafic des autres</b> (qui envoie quoi, quelles applis) : iOS l'interdit à toutes les applis.</p>
      <p>⚠️ Certains appareils ne répondent pas (pare-feu, téléphone en veille) et peuvent manquer. Relance le scan pour être sûr.</p>
      <p>⚖️ Scanne seulement <b>ton réseau</b> ou un réseau où tu as l'autorisation (TP à l'école…). Scanner le réseau de quelqu'un d'autre sans accord est interdit.</p>
    </details>`;
  if (P) $('#rs-go').onclick = rsScanner;
  if ($('#rs-reinit')) $('#rs-reinit').onclick = rsFeuilleReinit;
  rsBrancher(dernier, surnoms);
}

function rsHtmlResultats(d, surnoms) {
  const nouveaux = d.appareils.filter(a => a.nouveau).length;
  const risques = d.appareils.filter(a => (a.ports || []).some(p => RS_RISQUES[p]) && !a.soi).length;
  return `
    <div class="rs-resume">
      <div><b>${d.appareils.length}</b><small>appareils</small></div>
      <div><b>${nouveaux}</b><small>nouveau${nouveaux > 1 ? 'x' : ''}</small></div>
      <div><b>${d.appareils.reduce((s, a) => s + (a.ports || []).length, 0)}</b><small>ports ouverts</small></div>
    </div>
    <p class="note" style="margin:0 2px 10px">Réseau ${esc(d.reseau)}/${d.bits} · ton IP ${esc(d.ip)}${d.publique ? ' · IP publique ' + esc(d.publique) : ''}${risques ? ` · ⚠️ ${risques} appareil${risques > 1 ? 's' : ''} à vérifier` : ''}</p>
    ${d.appareils.map(a => { const [ico, type] = rsType(a), cle = d.cle + '|' + a.ip;
      const nom = surnoms[cle] || a.bonjour || rsCourt(a.dns) || type;
      const alerte = (a.ports || []).some(p => RS_RISQUES[p]) && !a.soi;
      return `<button class="rs-app${a.soi ? ' soi' : ''}" data-ip="${esc(a.ip)}">
        <span class="rs-ico">${ico}</span>
        <span class="rs-t"><b>${esc(nom)}${a.nouveau ? ' <em class="rs-new">Nouveau</em>' : ''}${alerte ? ' <em class="rs-warn">⚠️</em>' : ''}</b>
          <small>${esc(a.ip)} · ${esc(type)}${a.ms != null && !a.soi ? ' · ' + a.ms + ' ms' : ''}</small>
          ${(a.ports || []).length ? `<span class="rs-ports">${a.ports.map(p => `<i>${p}</i>`).join('')}</span>` : ''}</span>
        <span class="rs-chev">›</span></button>`; }).join('')}`;
}

function rsBrancher(d, surnoms) {
  document.querySelectorAll('.rs-app').forEach(b => b.onclick = () => rsFiche(d, b.dataset.ip, surnoms));
}

function rsFiche(d, ip, surnoms) {
  const a = d.appareils.find(x => x.ip === ip); if (!a) return;
  const [ico, type] = rsType(a), cle = d.cle + '|' + ip;
  rFeuille(`<div class="r-ftete"><b>${ico} ${esc(surnoms[cle] || a.bonjour || rsCourt(a.dns) || type)}</b><button class="btn sec petit" id="rs-fx">Fermer</button></div>
    <div class="rs-det">
      <div><small>Adresse IP</small><b>${esc(ip)}</b></div>
      <div><small>Type deviné</small><b>${esc(type)}</b></div>
      ${a.ms != null && !a.soi ? `<div><small>Temps de réponse</small><b>${a.ms} ms</b></div>` : ''}
      ${a.dns ? `<div><small>Nom sur le réseau (DNS)</small><b>${esc(a.dns)}</b></div>` : ''}
      ${a.bonjour ? `<div><small>Nom annoncé (Bonjour)</small><b>${esc(a.bonjour)}</b></div>` : ''}
      <div><small>Vu la première fois</small><b>${a.premier ? new Date(a.premier).toLocaleDateString('fr-FR', {day: 'numeric', month: 'long', year: 'numeric'}) : "aujourd'hui"}</b></div>
      <div><small>Adresse MAC</small><b class="rs-gris">cachée par iOS</b></div>
    </div>
    <h4 class="rs-h">Ports ouverts</h4>
    ${(a.ports || []).length ? a.ports.map(p => `<div class="rs-port"><i>${p}</i><span>${esc(RS_NOMS_PORTS[p] || 'Service inconnu')}${RS_RISQUES[p] ? `<small>⚠️ ${esc(RS_RISQUES[p])}</small>` : ''}</span></div>`).join('')
      : `<p class="note" style="margin:0">${a.soi ? "Ton iPhone ne se scanne pas lui-même." : 'Aucun des ports testés n\'est ouvert (l\'appareil a juste répondu).'}</p>`}
    ${(a.services || []).length ? `<h4 class="rs-h">Services annoncés</h4><div class="chips">${[...new Set(a.services.map(s => s.type.replace(/^_|\._tcp\.?$/g, '')))].map(s => `<span class="chip">${esc(s)}</span>`).join('')}</div>` : ''}
    ${a.soi ? '' : `<h4 class="rs-h">Surnom</h4><div class="ligne"><input id="rs-sn" placeholder="Ex. : PC de Sam, box, imprimante…" value="${esc(surnoms[cle] || '')}" style="flex:1"><button class="btn" id="rs-sok">OK</button></div>`}
    <button class="btn sec plein" id="rs-copie" style="margin-top:12px">Copier l'adresse IP</button>`);
  $('#rs-fx').onclick = rFermer;
  $('#rs-copie').onclick = async () => { try { await navigator.clipboard.writeText(ip); toast('IP copiée ✓'); } catch (e) { toast(ip); } };
  if ($('#rs-sok')) $('#rs-sok').onclick = async () => {
    const s = await Stock.lire('reseau_surnoms', {}), v = $('#rs-sn').value.trim();
    if (v) s[cle] = v; else delete s[cle];
    await Stock.ecrire('reseau_surnoms', s); rFermer(); toast(v ? 'Surnom enregistré ✓' : 'Surnom retiré'); vueReseau();
  };
}

async function rsScanner() {
  const P = rsPlugin(); if (!P || rsOccupe()) return;
  RS_EN_COURS = true; RS_DEBUT = Date.now(); await vueReseau();
  const etat = t => { const e = $('#rs-etat'); if (e) e.textContent = t; };
  const prog = (f, t) => { const p = $('#rs-prog'); if (p) { p.hidden = false; p.firstElementChild.style.width = Math.round(100 * f / t) + '%'; } };
  let ecoute;
  try {
    const inf = await rsDelai(P.infos(), 5000);
    if (!inf.wifi) throw new Error("Connecte l'iPhone à un Wi-Fi pour scanner le réseau.");
    const {liste, reseau, passerelle, bits} = rsAdresses(inf.ip, inf.masque);
    etat(`Recherche sur ${liste.length} adresses…`); prog(0, 1);
    try { ecoute = await P.addListener('progres', d => { prog(d.fait, d.total); etat(`${d.fait} / ${d.total} adresses · ${d.trouves} appareil${d.trouves > 1 ? 's' : ''} trouvé${d.trouves > 1 ? 's' : ''}`); }); } catch (e) {}
    const [scan, bj, pub] = await Promise.all([
      rsDelai(P.scanner({hotes: liste, ports: RS_PORTS, delai: 700}), 45000),
      rsDelai(P.bonjour({types: RS_BONJOUR, duree: 5000}).catch(() => ({services: []})), 9000, {services: []}),
      rsDelai(fetch('https://api.ipify.org?format=json').then(r => r.json()).then(j => j.ip).catch(() => ''), 4000, ''),
    ]);
    const appareils = new Map();
    for (const a of scan.appareils || []) appareils.set(a.ip, {ip: a.ip, ports: a.ports || [], ms: a.ms});
    for (const s of bj.services || []) for (const ip of s.ips || []) {
      if (ip === inf.ip) continue;
      const a = appareils.get(ip) || {ip, ports: [], ms: null};
      a.services = [...(a.services || []), {type: s.type, nom: s.nom}];
      if (!a.bonjour || /_airplay|_companion|_device-info|_smb|_workstation/.test(s.type)) a.bonjour = s.nom.replace(/\s*\[[0-9a-f:]+\]$/i, '');
      appareils.set(ip, a);
    }
    etat('Recherche des noms…');
    const nm = await rsDelai(P.noms({ips: [...appareils.keys()]}).catch(() => ({noms: {}})), 7000, {noms: {}});
    for (const [ip, n] of Object.entries(nm.noms || {})) if (appareils.has(ip)) appareils.get(ip).dns = n;
    if (appareils.has(passerelle)) appareils.get(passerelle).box = true;
    appareils.set(inf.ip, {ip: inf.ip, ports: [], ms: null, soi: true});
    // historique : nouveaux appareils sur ce réseau
    const cle = reseau + '/' + bits + (pub ? '@' + pub : '');
    const hist = await rsHistorique(), h = hist[cle] || {};
    const premierScan = !hist[cle];
    const maintenant = Date.now();
    const ident = a => (a.bonjour || rsCourt(a.dns) || a.ip).toLowerCase();
    const connus = new Set(Object.values(h).map(x => x.id));
    for (const a of appareils.values()) {
      const id = ident(a), deja = h[a.ip] && h[a.ip].id === id ? h[a.ip] : Object.values(h).find(x => x.id === id);
      a.premier = deja ? deja.premier : maintenant;
      a.nouveau = !premierScan && !a.soi && !connus.has(id);
      h[a.ip] = {id, premier: a.premier, dernier: maintenant};
    }
    hist[cle] = h; await Stock.ecrire('reseau_hist', hist);
    const n = v => v ? 1 : 0;
    const tri = [...appareils.values()].sort((x, y) => (n(y.soi) - n(x.soi)) || (n(y.box) - n(x.box)) || (n(y.nouveau) - n(x.nouveau)) || ipNum(x.ip) - ipNum(y.ip));
    const res = {quand: maintenant, ip: inf.ip, reseau, bits, cle, publique: pub, appareils: tri};
    await Stock.ecrire('reseau_dernier', res);
    RS_EN_COURS = false; if (!rsIci()) { toast('Scan du réseau terminé ✓'); return; } await vueReseau();
    const autres = tri.length - 1, nouv = tri.filter(a => a.nouveau).length;
    if (!autres) etat("Aucun autre appareil trouvé. Si iOS a demandé l'accès au réseau local, accepte (Réglages › Jarvis › Réseau local) puis relance.");
    else { etat(''); toast(`${autres} appareil${autres > 1 ? 's' : ''} trouvé${autres > 1 ? 's' : ''}${nouv ? ` · ${nouv} nouveau${nouv > 1 ? 'x' : ''} !` : ''}`); }
  } catch (e) {
    RS_EN_COURS = false; if (!rsIci()) return; await vueReseau(); etat('⚠️ ' + (e.message || 'Scan impossible'));
  } finally { try { ecoute?.remove(); } catch (e) {} }
}

// remettre à zéro : le dernier scan, les appareils connus (étiquettes « Nouveau »), ou tout (surnoms compris)
function rsFeuilleReinit() {
  rFeuille(`<div class="r-ftete"><b>🗑 Réinitialiser</b><button class="btn sec petit" id="rs-rx">Fermer</button></div>
    <button class="btn sec plein" id="rs-r1">Effacer le dernier scan</button>
    <p class="note" style="margin:4px 2px 12px">La liste disparaît jusqu'au prochain scan.</p>
    <button class="btn sec plein" id="rs-r2">Oublier les appareils connus</button>
    <p class="note" style="margin:4px 2px 12px">Au prochain scan, tout repart de zéro : aucun appareil ne sera marqué « Nouveau » la première fois.</p>
    <button class="btn plein rs-danger" id="rs-r3">Tout réinitialiser</button>
    <p class="note" style="margin:4px 2px 0">Efface aussi les surnoms que tu as donnés.</p>`);
  $('#rs-rx').onclick = rFermer;
  const fin = async msg => { RS_EN_COURS = false; rFermer(); toast(msg); await vueReseau(); };
  $('#rs-r1').onclick = async () => { await Stock.ecrire('reseau_dernier', null); fin('Dernier scan effacé'); };
  $('#rs-r2').onclick = async () => { await Stock.ecrire('reseau_hist', {}); await Stock.ecrire('reseau_dernier', null); fin('Appareils connus oubliés'); };
  $('#rs-r3').onclick = async () => {
    if (!confirm('Tout effacer, surnoms compris ?')) return;
    await Stock.ecrire('reseau_hist', {}); await Stock.ecrire('reseau_dernier', null); await Stock.ecrire('reseau_surnoms', {});
    fin('Réseau réinitialisé');
  };
}
