# Jarvis

Le hub iPhone de Tom : **une seule app** qui regroupe plusieurs mini-apps.

| Mini-app | Ce qu'elle fait |
|---|---|
| ⚡ Transfert | Envoyer textes, photos et fichiers entre l'iPhone, le PC et d'autres iPhones (sans AirDrop ni cloud) |
| 🎬 Cinéma | À l'affiche, sorties à venir, ma liste « à voir », films vus avec note (données TMDB) |
| 🗂 Fichiers | Mini cloud : fichiers de l'iPhone (visibles dans l'app Fichiers) et d'un dossier du PC |
| 🎓 ECAM | Raccourci qui ouvre Mon ECAM (app séparée) |
| 🌐 Mon site | tom-paret.com : portfolio, PyQuest, QG (ElecQuest, LinuxQuest), ouverts dans Jarvis |
| 💻 Code | VS Code du PC sur l'iPhone (tunnel VS Code) et github.dev |
| 📦 Mes apps | Dernières IPA de mes dépôts, mises à jour, installation SideStore |

Notifications locales (sans serveur) pour les sorties des films de ma liste.

## Récupérer l'app
Chaque modification du dossier `app/` fabrique une nouvelle IPA (GitHub Actions, sans Mac) :
**Releases → dernière version → `Jarvis.ipa`**, puis installation avec iloader.

## Organisation
- `app/www/` : l'app (HTML, CSS, JavaScript). Une mini-app = une entrée dans `MINI_APPS` + une vue dans `app.js`.
- `app/resources/icon-1024.png` : le logo.
- `.github/workflows/build-ios.yml` : fabrication de l'IPA.
- `pc/transfert-express/` : le serveur à lancer sur le PC (voir son LISEZMOI).

Aucune clé ni aucun mot de passe dans ce dépôt : ils se saisissent dans les Réglages de l'app.

Données films fournies par [TMDB](https://www.themoviedb.org/). Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB.
