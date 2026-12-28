/* Jarvis — Émissions : les bonnes émissions, podcasts et chaînes sur l'informatique et la cybersécurité,
   plus les cartes des cyberattaques en direct et les sources officielles. Liste vérifiée à la main
   (encore actives fin 2026, animées par des journalistes ou des pros reconnus). Favoris et « déjà suivi » gardés
   sur le téléphone (em_favs, em_suivis). Chargé avant app.js. */

const EM_VERIF = '28 déc. 2026';
const emPod = t => 'https://podcasts.apple.com/fr/search?term=' + encodeURIComponent(t);
const emYt = t => 'https://www.youtube.com/results?search_query=' + encodeURIComponent(t);
const EM_TYPES = {
  podcast: ['🎧', 'Podcasts'], video: ['📺', 'Émissions vidéo'], youtube: ['▶️', 'Chaînes YouTube'],
  carte: ['🌍', 'Cartes en direct'], officiel: ['🏛', 'Officiel'],
};
// t : type · l : langue · f : fréquence · th : cyber | tech | les deux · pt : pourquoi c'est fiable · liens : [texte, url, dehors]
const EM_LISTE = [
  // ---------- podcasts en français
  {id: 'nolimitsecu', n: 'NoLimitSecu', t: 'podcast', l: 'FR', f: 'Chaque semaine', th: 'cyber', top: true,
    d: 'Le podcast francophone de référence sur la cybersécurité : un sujet par épisode (failles, métiers, outils, événements comme LeHack), avec des spécialistes.',
    pt: 'Plus de 500 épisodes depuis 9 ans, animé par des professionnels de la sécurité.', liens: [['Site', 'https://www.nolimitsecu.fr/'], ['Écouter', emPod('NoLimitSecu'), 1]]},
  {id: 'techco', n: 'Tech&Co, la quotidienne', t: 'video', l: 'FR', f: 'Du lundi au jeudi, 20 h', th: 'tech', top: true,
    d: 'L\'émission tech de BFM Business, à la télé et en podcast : l\'actu du jour, l\'IA, les startups et régulièrement la cybersécurité. Il y a aussi Tech&Co Business le mardi.',
    pt: 'Rédaction de journalistes spécialisés (François Sorel), invités du secteur.', liens: [['Podcast', emPod('Tech&Co la quotidienne'), 1], ['Vidéos', emYt('Tech&Co la quotidienne BFM Business'), 1]]},
  {id: 'mondenum', n: 'Monde Numérique', t: 'podcast', l: 'FR', f: 'Chaque jour', th: 'tech',
    d: 'L\'actu tech et IA décryptée par Jérôme Colombain, avec un hebdo plus long le week-end.',
    pt: 'Journaliste tech depuis plus de 30 ans (France Info, cofondateur de La Chaîne Techno).', liens: [['Écouter', emPod('Monde Numérique Colombain'), 1]]},
  {id: 'codechange', n: 'Le Code a changé', t: 'podcast', l: 'FR', f: 'Tous les 15 jours', th: 'tech',
    d: 'Comment le numérique change nos vies : algorithmes, IA, plateformes, hackers… Une version vidéo existe aussi sur ARTE.',
    pt: 'Produit par France Inter, par le journaliste Xavier de La Porte.', liens: [['Écouter', emPod('Le code a changé'), 1], ['Sur ARTE', emYt('Le Code a changé ARTE'), 1]]},
  {id: 'grandmere', n: 'La cybersécurité expliquée à ma grand-mère', t: 'podcast', l: 'FR', f: 'Régulier', th: 'cyber',
    d: 'Les notions de cyber (défense en profondeur, IAM, Wi-Fi, CRA…) expliquées simplement avec des comparaisons de films ou de tableaux.',
    pt: 'Idéal pour réviser les bases du cours : clair et sans jargon.', liens: [['Écouter', emPod('La cybersécurité expliquée à ma grand-mère'), 1]]},
  {id: 'comptoir', n: 'Le Comptoir Sécu', t: 'podcast', l: 'FR', f: 'Mensuel (irrégulier)', th: 'cyber',
    d: 'Trois ingénieurs en cybersécurité : actualité, dossiers et débats sur la sécurité des systèmes d\'information.',
    pt: 'Animé par des ingénieurs cyber. Vérifie la date du dernier épisode : le rythme varie.', liens: [['Site', 'https://www.comptoirsecu.fr/'], ['Écouter', emPod('Le Comptoir Sécu'), 1]]},
  {id: 'polysecure', n: 'PolySécure Podcast', t: 'podcast', l: 'FR', f: 'Régulier', th: 'cyber',
    d: 'Podcast québécois en français sur la cybersécurité, pour les pros et les curieux : actu et entrevues.',
    pt: 'Équipe de professionnels de la sécurité (Nicolas-Loïc Fortin).', liens: [['Écouter', emPod('PolySécure Podcast'), 1]]},
  {id: 'letstalk', n: 'Let\'s talk about Sec', t: 'podcast', l: 'FR', f: 'Régulier', th: 'cyber',
    d: 'Des témoignages de gens qui font la cyber (analystes, chercheurs, RSSI…) : parfait pour découvrir les métiers.',
    pt: 'Produit par HarfangLab, éditeur français de cybersécurité.', liens: [['Écouter', emPod('Let\'s talk about Sec HarfangLab'), 1]]},
  {id: 'moncarnet', n: 'Mon Carnet, l\'actu numérique', t: 'podcast', l: 'FR', f: 'Chaque semaine', th: 'tech',
    d: 'Le magazine québécois de l\'actu numérique de Bruno Guglielminetti, avec un débrief transatlantique avec Jérôme Colombain.',
    pt: 'Journaliste tech reconnu au Québec.', liens: [['Écouter', emPod('Mon Carnet actualité numérique'), 1]]},
  {id: 'siliconcarne', n: 'Silicon Carne', t: 'video', l: 'FR', f: 'Chaque semaine', th: 'tech',
    d: 'Talk-show tech en français depuis la Silicon Valley (Carlos Diaz) : IA, GAFAM, startups, en vidéo et en podcast.',
    pt: 'Vu de l\'intérieur de la Silicon Valley. Ton engagé : c\'est de l\'analyse et de l\'opinion, pas un journal neutre.', liens: [['Vidéos', emYt('Silicon Carne Carlos Diaz'), 1], ['Podcast', emPod('Silicon Carne'), 1]]},
  // ---------- émissions vidéo / YouTube FR
  {id: 'underscore', n: 'Underscore_', t: 'video', l: 'FR', f: 'Chaque semaine', th: 'les deux', top: true,
    d: 'L\'émission tech de Micode en direct sur Twitch puis sur YouTube : invités du numérique, hacking, IA, histoires d\'arnaques et de cyberattaques.',
    pt: 'Un des podcasts tech les plus écoutés en France. Chroniqueurs et invités du métier.', liens: [['Twitch', 'https://www.twitch.tv/micode', 1], ['YouTube', emYt('Underscore_ Micode'), 1], ['Podcast', emPod('Underscore_'), 1]]},
  {id: 'micode', n: 'Micode', t: 'youtube', l: 'FR', f: 'Régulier', th: 'les deux',
    d: 'Vulgarisation tech et sécurité : enquêtes sur des arnaques, le dark web, des piratages célèbres.',
    pt: 'Plus d\'un million d\'abonnés, équipe de rédaction (Micorp).', liens: [['YouTube', emYt('Micode'), 1]]},
  {id: 'cocadmin', n: 'Cocadmin', t: 'youtube', l: 'FR', f: 'Régulier', th: 'les deux',
    d: 'Informatique et cybersécurité expliquées avec des expériences concrètes (bots, réseaux, failles).',
    pt: 'Vidéaste informatique et cyber suivi par plus de 200 000 personnes.', liens: [['YouTube', emYt('Cocadmin'), 1]]},
  {id: 'itconnect', n: 'IT-Connect', t: 'youtube', l: 'FR', f: 'Chaque semaine', th: 'les deux', alt: true,
    d: 'Administration système (Windows Server, Active Directory), réseau, cloud et cybersécurité côté défense. Il y a aussi des articles d\'actu cyber sur le site.',
    pt: 'Site et chaîne de référence pour les admins système : exactement ton futur métier en alternance.', liens: [['Site', 'https://www.it-connect.fr/'], ['YouTube', emYt('IT-Connect'), 1]]},
  {id: 'processus', n: 'Les Tutos de Processus', t: 'youtube', l: 'FR', f: 'Régulier', th: 'cyber',
    d: 'Tutos de hacking éthique et de cybersécurité en français (outils, CTF, méthodes).',
    pt: 'Dans le top des chaînes cyber francophones d\'IT-Connect.', liens: [['YouTube', emYt('Les Tutos de Processus'), 1]]},
  // ---------- en anglais
  {id: 'darknet', n: 'Darknet Diaries', t: 'podcast', l: 'EN', f: '1er mardi du mois', th: 'cyber', top: true,
    d: 'De vraies histoires de piratages, d\'arnaques et de cybercriminels, racontées comme un documentaire. Bon pour progresser en anglais.',
    pt: 'Enquêtes sourcées (les sources sont sur la page de chaque épisode), créé par un ancien analyste sécurité.', liens: [['Site', 'https://darknetdiaries.com/'], ['Écouter', emPod('Darknet Diaries'), 1]]},
  {id: 'riskybiz', n: 'Risky Business', t: 'podcast', l: 'EN', f: 'Chaque semaine', th: 'cyber',
    d: 'L\'actu cyber de la semaine commentée par Patrick Gray et ses coanimateurs, depuis 2007.',
    pt: 'Une référence chez les pros de la sécurité, avec des invités de haut niveau.', liens: [['Site', 'https://risky.biz/'], ['Écouter', emPod('Risky Business Patrick Gray'), 1]]},
  {id: 'stormcast', n: 'SANS Stormcast', t: 'podcast', l: 'EN', f: 'Chaque jour (5 min)', th: 'cyber',
    d: 'Le résumé quotidien de 5 minutes : failles, correctifs et attaques du jour. Parfait dans le métro.',
    pt: 'SANS Internet Storm Center (Johannes Ullrich), un des organismes de formation cyber les plus connus.', liens: [['Site', 'https://isc.sans.edu/podcast.html'], ['Écouter', emPod('SANS Stormcast'), 1]]},
  {id: 'networkchuck', n: 'NetworkChuck', t: 'youtube', l: 'EN', f: 'Chaque semaine', th: 'les deux', alt: true,
    d: 'Linux, réseau, Python, hacking éthique, Raspberry Pi : très concret et motivant.',
    pt: 'Plus de 5 millions d\'abonnés, contenu orienté apprentissage et certifications réseau.', liens: [['YouTube', 'https://www.youtube.com/@NetworkChuck', 1]]},
  {id: 'johnhammond', n: 'John Hammond', t: 'youtube', l: 'EN', f: 'Chaque semaine', th: 'cyber',
    d: 'Analyse de malwares, CTF et décryptage d\'attaques récentes.',
    pt: 'Chercheur en sécurité reconnu, plus de 2 millions d\'abonnés.', liens: [['YouTube', 'https://www.youtube.com/@_JohnHammond', 1]]},
  // ---------- cartes en direct
  {id: 'kaspersky', n: 'Kaspersky Cybermap', t: 'carte', l: 'EN', f: 'En direct', th: 'cyber', top: true,
    d: 'Un globe 3D avec les menaces détectées en temps réel (malwares, attaques réseau, spam), avec statistiques par pays.',
    pt: 'Ce sont les détections des antivirus Kaspersky : une partie du monde seulement.', liens: [['Ouvrir la carte', 'https://cybermap.kaspersky.com/']]},
  {id: 'checkpoint', n: 'Check Point ThreatCloud', t: 'carte', l: 'EN', f: '24 h glissantes', th: 'cyber',
    d: 'Les attaques par pays d\'origine, cible et type, avec les pays et secteurs les plus visés et les malwares du moment.',
    pt: 'Données des pare-feux Check Point. Remise à zéro chaque jour : c\'est un résumé de la journée, pas du vrai direct.', liens: [['Ouvrir la carte', 'https://threatmap.checkpoint.com/']]},
  {id: 'radware', n: 'Radware Live Threat Map', t: 'carte', l: 'EN', f: 'Presque en direct', th: 'cyber',
    d: 'Attaques DDoS, robots malveillants, scanners et intrusions vues par le réseau de pièges (honeypots) de Radware.',
    pt: 'Données anonymisées de Radware, éditeur spécialiste du DDoS.', liens: [['Ouvrir la carte', 'https://livethreatmap.radware.com/']]},
  {id: 'fortinet', n: 'FortiGuard Threat Map', t: 'carte', l: 'EN', f: 'En direct', th: 'cyber',
    d: 'Malwares, botnets et attaques vus par les équipements Fortinet dans le monde.',
    pt: 'Données de FortiGuard Labs (Fortinet).', liens: [['Ouvrir la carte', 'https://fortiguard.fortinet.com/threat-map']]},
  {id: 'netscout', n: 'NETSCOUT DDoS Map', t: 'carte', l: 'EN', f: 'En direct', th: 'cyber',
    d: 'Les attaques DDoS dans le monde, par taille, région visée et méthode.',
    pt: 'NETSCOUT surveille une grande partie du trafic des opérateurs.', liens: [['Ouvrir la carte', 'https://www.netscout.com/ddos-attack-map']]},
  {id: 'cfradar', n: 'Cloudflare Radar', t: 'carte', l: 'EN', f: 'En direct', th: 'les deux', top: true,
    d: 'L\'état d\'Internet dans le monde : trafic par pays, pannes et coupures (Outage Center), attaques DDoS, IA et robots.',
    pt: 'Mesures réelles du réseau Cloudflare, avec les pannes vérifiées et leurs causes (câbles coupés, coupures imposées, cyberattaques).', liens: [['Radar', 'https://radar.cloudflare.com/'], ['Pannes en cours', 'https://radar.cloudflare.com/outage-center']]},
  // ---------- officiel
  {id: 'certfr', n: 'CERT-FR (ANSSI)', t: 'officiel', l: 'FR', f: 'Chaque jour', th: 'cyber', top: true,
    d: 'Les alertes (danger immédiat), avis de sécurité, bulletins d\'actualité et recommandations de l\'agence française de cybersécurité.',
    pt: 'Source officielle de l\'État : c\'est elle qui confirme les failles graves.', liens: [['Site', 'https://cert.ssi.gouv.fr/']]},
  {id: 'cybermal', n: 'Cybermalveillance.gouv.fr', t: 'officiel', l: 'FR', f: 'Régulier', th: 'cyber',
    d: 'Les arnaques et menaces du moment pour les particuliers et les petites entreprises, avec des fiches pratiques et une aide aux victimes.',
    pt: 'Dispositif officiel de l\'État pour le grand public.', liens: [['Site', 'https://www.cybermalveillance.gouv.fr/']]},
];

let EM_FILTRE = 'tout', EM_LANGUE = '', EM_THEME = '';

async function vueEmissions() {
  const zone = $('#vue');
  const favs = await Stock.lire('em_favs', []), suivis = await Stock.lire('em_suivis', []);
  const ok = e => (EM_FILTRE === 'tout' || (EM_FILTRE === 'favs' ? favs.includes(e.id) : EM_FILTRE === 'top' ? e.top || e.alt : e.t === EM_FILTRE))
    && (!EM_LANGUE || e.l === EM_LANGUE) && (!EM_THEME || e.th === EM_THEME || e.th === 'les deux');
  const liste = EM_LISTE.filter(ok);
  const puce = (v, txt, actuel) => `<button class="${actuel === v ? 'on' : ''}" data-v="${v}">${txt}</button>`;
  const carte = e => `<div class="em-carte${suivis.includes(e.id) ? ' suivi' : ''}" data-id="${e.id}">
      <div class="em-tete"><span class="em-ico">${EM_TYPES[e.t][0]}</span>
        <div class="em-titre"><b>${esc(e.n)}</b><small>${esc(e.f)} · ${e.l === 'FR' ? '🇫🇷 Français' : '🇬🇧 Anglais'}${e.th === 'cyber' ? ' · 🛡 Cyber' : e.th === 'tech' ? ' · 💻 Tech' : ' · 🛡💻'}</small></div>
        <button class="em-fav" data-fav="${e.id}" aria-label="Favori">${favs.includes(e.id) ? '★' : '☆'}</button></div>
      ${e.alt ? '<span class="em-badge">🎯 Utile pour ton alternance</span>' : e.top ? '<span class="em-badge em-badge-top">👍 Ma sélection</span>' : ''}
      <p class="em-d">${esc(e.d)}</p>
      <p class="em-pt">✔︎ ${esc(e.pt)}</p>
      <div class="em-liens">${e.liens.map((l, i) => `<button class="btn ${i ? 'sec ' : ''}petit" data-lien="${e.id}:${i}">${esc(l[0])}</button>`).join('')}
        <button class="em-suivi" data-suivi="${e.id}">${suivis.includes(e.id) ? '✓ Je suis' : '+ Je suis'}</button></div></div>`;
  const groupes = EM_FILTRE === 'tout' ? Object.keys(EM_TYPES).map(t => [t, liste.filter(e => e.t === t)]).filter(g => g[1].length) : [[null, liste]];
  zone.innerHTML = `
    <div class="em-intro"><b>📡 Pour suivre l'actu tech et cyber</b><span>${EM_LISTE.length} sources vérifiées le ${EM_VERIF} : toujours actives, faites par des journalistes ou des pros. Pour les articles du jour, il y a aussi <a href="#actu">Actu cyber</a>.</span></div>
    <div class="em-filtres">${puce('tout', 'Tout', EM_FILTRE)}${puce('top', '👍 Sélection', EM_FILTRE)}${puce('favs', `★ Favoris${favs.length ? ' ' + favs.length : ''}`, EM_FILTRE)}${Object.entries(EM_TYPES).map(([k, v]) => puce(k, v[0] + ' ' + v[1], EM_FILTRE)).join('')}</div>
    <div class="em-filtres em-petits" id="em-sous">${puce('', 'Toutes langues', EM_LANGUE)}${puce('FR', '🇫🇷 Français', EM_LANGUE)}${puce('EN', '🇬🇧 Anglais', EM_LANGUE)}
      <span class="em-sep"></span>${['', 'cyber', 'tech'].map(t => `<button class="${EM_THEME === t ? 'on' : ''}" data-th="${t}">${t === '' ? 'Tous sujets' : t === 'cyber' ? '🛡 Cyber' : '💻 Tech'}</button>`).join('')}</div>
    ${liste.length ? groupes.map(([t, l]) => `${t ? `<h2 class="em-h">${EM_TYPES[t][0]} ${EM_TYPES[t][1]}</h2>` : ''}
      ${(t || EM_FILTRE) === 'carte' ? '<p class="em-note">⚠️ Ces cartes montrent ce que voient les capteurs de chaque entreprise : c\'est une partie du monde seulement, et l\'animation est en partie de la mise en scène. Super pour visualiser, pas pour compter les attaques.</p>' : ''}
      ${l.map(carte).join('')}`).join('') : `<div class="carte vide">${EM_FILTRE === 'favs' ? 'Touche ☆ sur une source pour la garder en favori.' : 'Rien avec ces filtres.'}</div>`}
    <p class="source">Liste vérifiée le ${EM_VERIF}. Dis-moi si une émission s'arrête ou si tu en veux d'autres.</p>`;
  zone.querySelectorAll('.em-filtres:not(.em-petits) [data-v]').forEach(b => b.onclick = () => { EM_FILTRE = b.dataset.v; vueEmissions(); });
  zone.querySelectorAll('#em-sous [data-v]').forEach(b => b.onclick = () => { EM_LANGUE = b.dataset.v; vueEmissions(); });
  zone.querySelectorAll('#em-sous [data-th]').forEach(b => b.onclick = () => { EM_THEME = b.dataset.th; vueEmissions(); });
  zone.querySelectorAll('[data-lien]').forEach(b => b.onclick = () => {
    const [id, i] = b.dataset.lien.split(':'), e = EM_LISTE.find(x => x.id === id), l = e.liens[+i];
    ouvrirLien(l[1], !!l[2]);
  });
  zone.querySelectorAll('[data-fav]').forEach(b => b.onclick = async () => {
    const id = b.dataset.fav, f = await Stock.lire('em_favs', []);
    await Stock.ecrire('em_favs', f.includes(id) ? f.filter(x => x !== id) : [...f, id]); vueEmissions();
  });
  zone.querySelectorAll('[data-suivi]').forEach(b => b.onclick = async () => {
    const id = b.dataset.suivi, s = await Stock.lire('em_suivis', []);
    await Stock.ecrire('em_suivis', s.includes(id) ? s.filter(x => x !== id) : [...s, id]); vueEmissions();
  });
}
