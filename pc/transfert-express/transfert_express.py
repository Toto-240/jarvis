# -*- coding: utf-8 -*-
"""Transfert Express — l'« AirDrop maison » de Tom (serveur à lancer sur le PC).

- Page web (PC et téléphone) + API pour l'app Jarvis et les Raccourcis iPhone.
- Rien dans le cloud : tout est rangé dans le dossier Transferts à côté du script.
- Depuis Internet (tunnel Cloudflare), chaque requête doit donner la clé secrète.
- Uniquement la bibliothèque standard de Python : rien à installer.

Lancer :  py transfert_express.py        (avec fenêtre, pour voir la clé)
          pythonw transfert_express.py   (en arrière-plan)
"""
import hmac
import io
import html
import json
import mimetypes
import os
import re
import secrets
import socket
import sys
import threading
import time
import urllib.parse
import uuid
from datetime import datetime
from http import cookies
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import systeme  # noqa: E402  état du PC pour Jarvis (Mon PC)

VERSION = "2.4"
DOSSIER = os.path.dirname(os.path.abspath(__file__))
FICHIER_CONFIG = os.path.join(DOSSIER, "config.json")
DOSSIER_RECUS = os.path.join(DOSSIER, "Transferts")
FICHIER_INDEX = os.path.join(DOSSIER_RECUS, "index.json")
FICHIER_JOURNAL = os.path.join(DOSSIER_RECUS, "journal.txt")
TAILLE_MAX = 2 * 1024 * 1024 * 1024  # 2 Go (via Internet, Cloudflare limite déjà à 100 Mo)
NB_MAX_ELEMENTS = 300
VERROU = threading.Lock()


# ------------------------------------------------------------------ config
def charger_config():
    cfg = {"cle": "", "port": 8765, "adresse_publique": "https://transfert.tom-paret.com",
           "nom_pc": "PC", "dossier_cloud": "", "appareil_defaut": "iPhone Tom",
           "ntfy": ""}   # sujet ntfy pour les alertes du PC (batterie, disque, processeur) ; vide = pas d'alerte
    try:
        with open(FICHIER_CONFIG, encoding="utf-8") as f:
            cfg.update(json.load(f))
    except (OSError, ValueError):
        pass
    if not cfg.get("cle"):
        cfg["cle"] = secrets.token_urlsafe(24)
    with open(FICHIER_CONFIG, "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False, indent=2)
    return cfg


CFG = None
CORBEILLE = ".Corbeille Jarvis"
CACHES = {"desktop.ini", "thumbs.db", ".ds_store", CORBEILLE.lower()}


def racine_cloud():
    r = (CFG.get("dossier_cloud") or "").strip() or os.path.join(DOSSIER, "Jarvis Cloud")
    r = os.path.realpath(os.path.expandvars(os.path.expanduser(r)))
    os.makedirs(r, exist_ok=True)
    return r


def chemin_cloud(rel):
    """Chemin réel dans le dossier cloud. Refuse tout ce qui sort du dossier (../ etc.)."""
    racine = racine_cloud()
    rel = (rel or "").replace("\\", "/").strip("/")
    p = os.path.realpath(os.path.join(racine, *[x for x in rel.split("/") if x not in ("", ".")]))
    if os.path.commonpath([racine, p]) != racine:
        raise PermissionError("chemin interdit")
    if CORBEILLE in p[len(racine):].split(os.sep):
        raise PermissionError("chemin interdit")
    return p


def nom_libre(dossier, nom):
    base, ext = os.path.splitext(nom)
    cand, n = nom, 2
    while os.path.exists(os.path.join(dossier, cand)):
        cand = f"{base} ({n}){ext}"
        n += 1
    return cand


def journal(ligne):
    try:
        with open(FICHIER_JOURNAL, "a", encoding="utf-8") as f:
            f.write(f"{datetime.now():%Y-%m-%d %H:%M:%S}  {ligne}\n")
    except OSError:
        pass


# ------------------------------------------------------------------ index des éléments
def lire_index():
    try:
        with open(FICHIER_INDEX, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {"elements": [], "appareils": []}


def ecrire_index(idx):
    tmp = FICHIER_INDEX + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(idx, f, ensure_ascii=False, indent=1)
    os.replace(tmp, FICHIER_INDEX)


def noter_appareil(idx, nom):
    nom = (nom or "").strip()[:40]
    if (nom and nom not in idx["appareils"] and nom != CFG["nom_pc"]
            and nom not in ("Internet", "Réseau local", "Téléphone (web)")):
        idx["appareils"].append(nom)


def ajouter_element(el):
    with VERROU:
        idx = lire_index()
        idx["elements"].insert(0, el)
        noter_appareil(idx, el.get("de"))
        # on garde les 300 plus récents (les fichiers des plus vieux sont supprimés)
        for vieux in idx["elements"][NB_MAX_ELEMENTS:]:
            if vieux.get("fichier"):
                try:
                    os.remove(os.path.join(DOSSIER_RECUS, vieux["fichier"]))
                except OSError:
                    pass
        idx["elements"] = idx["elements"][:NB_MAX_ELEMENTS]
        ecrire_index(idx)


def liste_appareils(idx):
    l = [CFG["nom_pc"]] + idx["appareils"]
    if CFG.get("appareil_defaut") and CFG["appareil_defaut"] not in l:
        l.insert(1, CFG["appareil_defaut"])
    return l


def pour_moi(el, appareil):
    if not appareil:
        return True
    return el.get("pour", "tous") in ("tous", appareil)


def nom_sur(nom):
    nom = os.path.basename(nom or "").strip().replace("\x00", "")
    nom = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", nom)
    return nom[:120] or "fichier"


# ------------------------------------------------------------------ codes invités (temporaires, usage unique)
ALPHABET_CODE = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # sans 0/O, 1/I/L
INVITES = {}   # code -> {"expire": ts, "cree": ts, "utilise": bool}
SESSIONS = {}  # jeton -> {"expire": ts, "debut": iso, "nom": str}
ECHECS = {}    # ip -> [ts, ...]


def _nettoyer():
    t = time.time()
    for d in (INVITES, SESSIONS):
        for k in [k for k, v in d.items() if v["expire"] < t]:
            del d[k]


def creer_invite(minutes=30):
    minutes = max(5, min(int(minutes), 240))
    with VERROU:
        _nettoyer()
        code = "".join(secrets.choice(ALPHABET_CODE) for _ in range(8))
        INVITES[code] = {"expire": time.time() + minutes * 60, "cree": time.time(), "utilise": False}
    journal(f"INVITÉ  code créé ({minutes} min)")
    return code, INVITES[code]["expire"]


def bloque(ip):
    t = time.time()
    ECHECS[ip] = [x for x in ECHECS.get(ip, []) if t - x < 900]
    return len(ECHECS[ip]) >= 8  # 8 essais faux en 15 min → bloqué


def utiliser_code(code, ip):
    """Code valable et jamais utilisé → jeton de session jusqu'à l'expiration du code."""
    code = re.sub(r"[^A-Z0-9]", "", (code or "").upper())
    with VERROU:
        _nettoyer()
        if bloque(ip):
            return None, "trop d'essais : réessaie dans 15 minutes"
        inv = INVITES.get(code)
        if not inv or inv["utilise"]:
            ECHECS.setdefault(ip, []).append(time.time())
            journal(f"INVITÉ  code refusé depuis {ip}")
            return None, "code faux, expiré ou déjà utilisé"
        inv["utilise"] = True
        jeton = secrets.token_urlsafe(24)
        SESSIONS[jeton] = {"expire": inv["expire"], "nom": f"Invité {code[:4]}",
                           "debut": datetime.now().isoformat(timespec="seconds")}
    journal(f"INVITÉ  code utilisé depuis {ip}")
    return jeton, None


def session(jeton):
    if not jeton:
        return None
    with VERROU:
        _nettoyer()
        return SESSIONS.get(jeton)


# ------------------------------------------------------------------ presse-papiers Windows
def copier_presse_papiers_pc(texte):
    if os.name != "nt":
        return False
    try:
        import ctypes
        from ctypes import wintypes
        u32, k32 = ctypes.windll.user32, ctypes.windll.kernel32
        u32.OpenClipboard.argtypes = [wintypes.HWND]
        u32.SetClipboardData.argtypes = [wintypes.UINT, wintypes.HANDLE]
        u32.SetClipboardData.restype = wintypes.HANDLE
        k32.GlobalAlloc.argtypes = [wintypes.UINT, ctypes.c_size_t]
        k32.GlobalAlloc.restype = wintypes.HGLOBAL
        k32.GlobalLock.argtypes = [wintypes.HGLOBAL]
        k32.GlobalLock.restype = ctypes.c_void_p
        k32.GlobalUnlock.argtypes = [wintypes.HGLOBAL]
        donnees = texte.encode("utf-16-le") + b"\x00\x00"
        for _ in range(10):
            if u32.OpenClipboard(None):
                break
            time.sleep(0.05)
        else:
            return False
        try:
            u32.EmptyClipboard()
            h = k32.GlobalAlloc(0x0002, len(donnees))  # GMEM_MOVEABLE
            p = k32.GlobalLock(h)
            ctypes.memmove(p, donnees, len(donnees))
            k32.GlobalUnlock(h)
            u32.SetClipboardData(13, h)  # CF_UNICODETEXT
        finally:
            u32.CloseClipboard()
        return True
    except Exception:
        return False


# ------------------------------------------------------------------ serveur
class Gestionnaire(BaseHTTPRequestHandler):
    server_version = "TransfertExpress/" + VERSION
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):  # console calme
        pass

    # --- sécurité
    def depuis_internet(self):
        h = self.headers
        if h.get("Cf-Connecting-Ip") or h.get("Cf-Ray") or h.get("X-Forwarded-For"):
            return True
        ip = self.client_address[0]
        return not (ip.startswith(("127.", "10.", "192.168.", "::1", "fe80"))
                    or re.match(r"^172\.(1[6-9]|2\d|3[01])\.", ip))

    def cle_donnee(self):
        cle = self.headers.get("X-Cle", "")
        if not cle:
            q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            cle = (q.get("cle") or [""])[0]
        if not cle and self.headers.get("Cookie"):
            c = cookies.SimpleCookie()
            try:
                c.load(self.headers["Cookie"])
                if "te_cle" in c:
                    cle = c["te_cle"].value
            except cookies.CookieError:
                pass
        return cle

    def ip(self):
        return self.headers.get("Cf-Connecting-Ip") or self.client_address[0]

    def jeton_session(self):
        j = self.headers.get("X-Session", "")
        if not j and self.headers.get("Cookie"):
            c = cookies.SimpleCookie()
            try:
                c.load(self.headers["Cookie"])
                if "te_session" in c:
                    j = c["te_session"].value
            except cookies.CookieError:
                pass
        return j

    def est_admin(self):
        if not self.depuis_internet():
            return True
        return hmac.compare_digest(self.cle_donnee().encode(), CFG["cle"].encode())

    def invite(self):
        """La session invité en cours (dict) ou None."""
        return None if self.est_admin() else session(self.jeton_session())

    def autorise(self):
        return self.est_admin() or self.invite() is not None

    def refuser(self):
        ip = self.headers.get("Cf-Connecting-Ip") or self.client_address[0]
        journal(f"REFUSÉ  {ip}  {self.command} {urllib.parse.urlsplit(self.path).path}")
        if urllib.parse.urlsplit(self.path).path.startswith("/api/"):
            self.repondre_json({"erreur": "clé manquante ou fausse, ou session invité expirée"}, 401)
        else:
            self.repondre(PAGE_CLE.replace("__ERREUR__", "").encode("utf-8"), "text/html; charset=utf-8", 401)

    def interdit_invite(self):
        return self.repondre_json({"erreur": "réservé au propriétaire"}, 403)

    # --- réponses
    def entetes_cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers",
                         "X-Cle, X-Session, X-Nom, X-De, X-Pour, Content-Type")
        self.send_header("Access-Control-Expose-Headers", "Content-Disposition, X-Nom, X-Type")
        self.send_header("Access-Control-Max-Age", "86400")

    def repondre(self, corps, ctype="text/plain; charset=utf-8", code=200, extra=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(corps)))
        self.send_header("Cache-Control", "no-store")
        self.entetes_cors()
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(corps)

    def repondre_json(self, obj, code=200):
        self.repondre(json.dumps(obj, ensure_ascii=False).encode("utf-8"),
                      "application/json; charset=utf-8", code)

    def envoyer_fichier(self, el):
        return self.envoyer_chemin(os.path.join(DOSSIER_RECUS, el["fichier"]), el["nom"],
                                   el.get("mime"))

    def envoyer_chemin(self, chemin, nom, mime=None):
        if not os.path.isfile(chemin):
            return self.repondre_json({"erreur": "fichier disparu"}, 404)
        taille = os.path.getsize(chemin)
        nom_q = urllib.parse.quote(nom)
        self.send_response(200)
        self.send_header("Content-Type", mime or mimetypes.guess_type(nom)[0]
                         or "application/octet-stream")
        self.send_header("Content-Length", str(taille))
        self.send_header("Content-Disposition", f"inline; filename*=UTF-8''{nom_q}")
        self.send_header("X-Nom", nom_q)
        self.send_header("X-Type", "fichier")
        self.send_header("Cache-Control", "no-store")
        self.entetes_cors()
        self.end_headers()
        with open(chemin, "rb") as f:
            while True:
                bloc = f.read(1024 * 256)
                if not bloc:
                    break
                self.wfile.write(bloc)

    def envoyer_element(self, el):
        if el["type"] == "texte":
            self.repondre(el["texte"].encode("utf-8"), extra={"X-Type": "texte"})
        else:
            self.envoyer_fichier(el)

    # --- lecture du corps (normal ou « chunked »)
    def lire_corps_vers(self, f):
        total = 0
        if self.headers.get("Transfer-Encoding", "").lower() == "chunked":
            while True:
                ligne = self.rfile.readline(65537)
                taille = int(ligne.split(b";")[0].strip() or b"0", 16)
                if taille == 0:
                    while self.rfile.readline(65537) not in (b"\r\n", b"\n", b""):
                        pass
                    break
                reste = taille
                while reste:
                    bloc = self.rfile.read(min(reste, 1024 * 256))
                    if not bloc:
                        raise IOError("connexion coupée")
                    f.write(bloc)
                    reste -= len(bloc)
                    total += len(bloc)
                    if total > TAILLE_MAX:
                        raise ValueError("trop gros")
                self.rfile.readline(3)
        else:
            reste = int(self.headers.get("Content-Length") or 0)
            if reste > TAILLE_MAX:
                raise ValueError("trop gros")
            while reste:
                bloc = self.rfile.read(min(reste, 1024 * 256))
                if not bloc:
                    raise IOError("connexion coupée")
                f.write(bloc)
                reste -= len(bloc)
                total += len(bloc)
        return total

    # --- routes
    def do_OPTIONS(self):
        self.send_response(204)
        self.entetes_cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        url = urllib.parse.urlsplit(self.path)
        q = urllib.parse.parse_qs(url.query)
        chemin = url.path

        # lien magique : ?cle=... → cookie puis page propre
        if chemin == "/" and "cle" in q and self.autorise():
            self.send_response(303)
            self.send_header("Set-Cookie", f"te_cle={q['cle'][0]}; Max-Age=31536000; Path=/; "
                                           "HttpOnly; Secure; SameSite=Lax")
            self.send_header("Location", "/")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        # code invité : ?code=XXXX-XXXX → cookie de session (30 min) puis page propre
        if chemin == "/" and "code" in q:
            jeton, err = utiliser_code(q["code"][0], self.ip())
            if not jeton:
                page = PAGE_CLE.replace("__ERREUR__", f'<p style="color:#f87171">{html.escape(err)}</p>')
                return self.repondre(page.encode("utf-8"), "text/html; charset=utf-8", 401)
            reste = int(SESSIONS[jeton]["expire"] - time.time())
            self.send_response(303)
            self.send_header("Set-Cookie", f"te_session={jeton}; Max-Age={reste}; Path=/; "
                                           "HttpOnly; Secure; SameSite=Lax")
            self.send_header("Location", "/")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if chemin == "/api/ping":  # ne révèle rien, sert à tester l'adresse
            return self.repondre_json({"ok": True, "app": "Transfert Express", "version": VERSION,
                                       "cle_valide": self.autorise()})
        if not self.autorise():
            return self.refuser()

        inv = self.invite()
        appareil = inv["nom"] if inv else (q.get("pour") or [""])[0]
        if chemin == "/":
            return self.repondre(page_web(inv).encode("utf-8"), "text/html; charset=utf-8")
        if chemin == "/api/list":
            idx = lire_index()
            els = [e for e in idx["elements"] if pour_moi(e, appareil)]
            if inv:  # un invité ne voit que ce qui a été échangé pendant sa session
                els = [e for e in els if e["date"] >= inv["debut"]]
            return self.repondre_json({"elements": els[:100], "appareils": liste_appareils(idx),
                                       "invite": bool(inv),
                                       "expire": int(inv["expire"]) if inv else None})
        if chemin == "/api/invites":
            if inv:
                return self.interdit_invite()
            with VERROU:
                _nettoyer()
                return self.repondre_json({
                    "codes": [{"code": c[:4] + "-" + c[4:], "expire": int(v["expire"]), "utilise": v["utilise"]}
                              for c, v in INVITES.items()],
                    "sessions": len(SESSIONS)})
        if chemin == "/api/systeme":   # tableau de bord « Mon PC » de Jarvis
            if inv:
                return self.interdit_invite()
            return self.repondre_json(systeme.etat())
        if chemin == "/api/devices":
            return self.repondre_json({"appareils": liste_appareils(lire_index())})
        if chemin == "/api/latest":
            els = [e for e in lire_index()["elements"] if pour_moi(e, appareil)
                   and e.get("de") != appareil]
            if not els:
                return self.repondre_json({"erreur": "rien reçu"}, 404)
            return self.envoyer_element(els[0])
        if chemin.startswith("/api/cloud/"):
            if inv:
                return self.interdit_invite()
            return self.cloud_get(chemin, (q.get("chemin") or [""])[0])
        m = re.match(r"^/api/(file|item)/([\w-]+)$", chemin)
        if m:
            for e in lire_index()["elements"]:
                if e["id"] == m.group(2):
                    if inv and (e["date"] < inv["debut"] or not pour_moi(e, appareil)):
                        break
                    return self.envoyer_element(e)
            return self.repondre_json({"erreur": "introuvable"}, 404)
        self.repondre_json({"erreur": "page inconnue"}, 404)

    def do_POST(self):
        chemin = urllib.parse.urlsplit(self.path).path
        if not self.autorise():
            # on vide le corps pour que la connexion reste propre
            try:
                self.lire_corps_vers(open(os.devnull, "wb"))
            except Exception:
                pass
            return self.refuser()
        inv = self.invite()
        if chemin == "/api/action":   # verrouiller / veille / éteindre / annuler : clé exigée, même depuis le Wi-Fi
            corps = io.BytesIO()
            try:
                self.lire_corps_vers(corps)
                nom = json.loads(corps.getvalue() or b"{}").get("action", "")
            except Exception:
                nom = ""
            if inv or not hmac.compare_digest(self.cle_donnee().encode(), CFG["cle"].encode()):
                return self.repondre_json({"erreur": "action réservée au propriétaire (clé nécessaire)"}, 403)
            ok, msg = systeme.action(nom)
            journal(f"ACTION  {nom}  {self.ip()}  {'ok' if ok else 'échec'}")
            return self.repondre_json({"ok": ok, "message": msg}, 200 if ok else 400)
        if chemin == "/api/invite":
            self.lire_corps_vers(open(os.devnull, "wb"))
            if inv:
                return self.interdit_invite()
            q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            try:
                minutes = int((q.get("minutes") or ["30"])[0])
            except ValueError:
                minutes = 30
            code, expire = creer_invite(minutes)
            joli = code[:4] + "-" + code[4:]
            return self.repondre_json({"code": joli, "expire": int(expire),
                                       "lien": f"{CFG['adresse_publique']}/?code={code}"})
        if chemin.startswith("/api/cloud/"):
            if inv:
                self.lire_corps_vers(open(os.devnull, "wb"))
                return self.interdit_invite()
            return self.cloud_post(chemin)
        if chemin != "/api/send":
            return self.repondre_json({"erreur": "page inconnue"}, 404)

        h = self.headers
        nom = nom_sur(urllib.parse.unquote(h.get("X-Nom", "")))
        de = urllib.parse.unquote(h.get("X-De", "")).strip()[:40] or (
            "Internet" if self.depuis_internet() else "Réseau local")
        if inv:
            de = inv["nom"]  # un invité ne peut pas se faire passer pour un autre appareil
        pour = urllib.parse.unquote(h.get("X-Pour", "")).strip()[:40] or "tous"
        ctype = (h.get("Content-Type") or "application/octet-stream").split(";")[0].strip().lower()
        ident = uuid.uuid4().hex[:12]
        tmp = os.path.join(DOSSIER_RECUS, f".{ident}.part")
        try:
            with open(tmp, "wb") as f:
                taille = self.lire_corps_vers(f)
        except ValueError:
            os.remove(tmp)
            return self.repondre_json({"erreur": "fichier trop gros"}, 413)
        except Exception as e:
            try:
                os.remove(tmp)
            except OSError:
                pass
            return self.repondre_json({"erreur": f"réception interrompue ({e})"}, 400)

        el = {"id": ident, "date": datetime.now().isoformat(timespec="seconds"), "de": de,
              "pour": pour, "taille": taille}
        est_texte = ctype.startswith("text/plain") and not h.get("X-Nom")
        if est_texte and taille <= 2 * 1024 * 1024:
            with open(tmp, "rb") as f:
                texte = f.read().decode("utf-8", errors="replace")
            os.remove(tmp)
            el.update(type="texte", texte=texte)
            if pour in ("tous", CFG["nom_pc"]):
                el["copie_pc"] = copier_presse_papiers_pc(texte)
        else:
            if not h.get("X-Nom"):
                ext = mimetypes.guess_extension(ctype) or ".bin"
                ext = {".jpe": ".jpg", ".jpeg": ".jpg"}.get(ext, ext)
                nom = f"recu-{datetime.now():%Y-%m-%d_%H%M%S}{ext}"
            if ctype in ("application/octet-stream", "") and nom:
                ctype = mimetypes.guess_type(nom)[0] or "application/octet-stream"
            fichier = f"{ident}_{nom}"
            os.replace(tmp, os.path.join(DOSSIER_RECUS, fichier))
            el.update(type="fichier", nom=nom, fichier=fichier, mime=ctype)
        ajouter_element(el)
        journal(f"REÇU    de={de} pour={pour} {el['type']} "
                f"{el.get('nom', '')} {taille} o")
        self.repondre_json({"ok": True, "element": el})

    def do_DELETE(self):
        if not self.autorise():
            return self.refuser()
        if self.invite():
            return self.interdit_invite()
        url = urllib.parse.urlsplit(self.path)
        if url.path == "/api/invites":  # révoquer tous les codes et sessions invités
            with VERROU:
                INVITES.clear()
                SESSIONS.clear()
            journal("INVITÉ  tous les codes et sessions révoqués")
            return self.repondre_json({"ok": True})
        if url.path == "/api/cloud/item":
            q = urllib.parse.parse_qs(url.query)
            return self.cloud_supprimer((q.get("chemin") or [""])[0])
        m = re.match(r"^/api/item/([\w-]+)$", url.path)
        if not m:
            return self.repondre_json({"erreur": "page inconnue"}, 404)
        with VERROU:
            idx = lire_index()
            garde = []
            for e in idx["elements"]:
                if e["id"] == m.group(1):
                    if e.get("fichier"):
                        try:
                            os.remove(os.path.join(DOSSIER_RECUS, e["fichier"]))
                        except OSError:
                            pass
                else:
                    garde.append(e)
            idx["elements"] = garde
            ecrire_index(idx)
        self.repondre_json({"ok": True})


# ------------------------------------------------------------------ cloud (fichiers du PC)
def _cloud_get(self, chemin, rel):
    try:
        p = chemin_cloud(rel)
    except PermissionError:
        return self.repondre_json({"erreur": "chemin interdit"}, 403)
    if chemin == "/api/cloud/list":
        if not os.path.isdir(p):
            return self.repondre_json({"erreur": "dossier introuvable"}, 404)
        dossiers, fichiers = [], []
        try:
            entrees = list(os.scandir(p))
        except OSError as e:
            return self.repondre_json({"erreur": f"accès impossible ({e.strerror})"}, 403)
        for e in entrees:
            if e.name.lower() in CACHES or e.name.startswith((".", "~$")):
                continue
            try:
                st = e.stat()
            except OSError:
                continue
            date = datetime.fromtimestamp(st.st_mtime).isoformat(timespec="seconds")
            if e.is_dir():
                dossiers.append({"nom": e.name, "date": date})
            else:
                fichiers.append({"nom": e.name, "taille": st.st_size, "date": date,
                                 "mime": mimetypes.guess_type(e.name)[0] or ""})
        dossiers.sort(key=lambda x: x["nom"].lower())
        fichiers.sort(key=lambda x: x["date"], reverse=True)
        rel_propre = os.path.relpath(p, racine_cloud()).replace(os.sep, "/")
        return self.repondre_json({"chemin": "" if rel_propre == "." else rel_propre,
                                   "racine": os.path.basename(racine_cloud()),
                                   "dossiers": dossiers, "fichiers": fichiers})
    if chemin == "/api/cloud/file":
        return self.envoyer_chemin(p, os.path.basename(p))
    return self.repondre_json({"erreur": "page inconnue"}, 404)


def _cloud_post(self, chemin):
    q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
    try:
        dossier = chemin_cloud((q.get("chemin") or [""])[0])
    except PermissionError:
        self.lire_corps_vers(open(os.devnull, "wb"))
        return self.repondre_json({"erreur": "chemin interdit"}, 403)
    if chemin == "/api/cloud/mkdir":
        self.lire_corps_vers(open(os.devnull, "wb"))
        nom = nom_sur((q.get("nom") or [""])[0])
        os.makedirs(os.path.join(dossier, nom_libre(dossier, nom)), exist_ok=True)
        return self.repondre_json({"ok": True})
    if chemin == "/api/cloud/upload":
        if not os.path.isdir(dossier):
            return self.repondre_json({"erreur": "dossier introuvable"}, 404)
        nom = nom_libre(dossier, nom_sur(urllib.parse.unquote(self.headers.get("X-Nom", "")))
                        or "fichier")
        tmp = os.path.join(dossier, f".{uuid.uuid4().hex[:8]}.part")
        try:
            with open(tmp, "wb") as f:
                self.lire_corps_vers(f)
            os.replace(tmp, os.path.join(dossier, nom))
        except Exception as e:
            try:
                os.remove(tmp)
            except OSError:
                pass
            return self.repondre_json({"erreur": f"envoi interrompu ({e})"}, 400)
        journal(f"CLOUD   ajout {os.path.join(dossier, nom)}")
        return self.repondre_json({"ok": True, "nom": nom})
    self.lire_corps_vers(open(os.devnull, "wb"))
    return self.repondre_json({"erreur": "page inconnue"}, 404)


def _cloud_supprimer(self, rel):
    """On ne supprime jamais vraiment : l'élément part dans la « .Corbeille Jarvis »."""
    try:
        p = chemin_cloud(rel)
    except PermissionError:
        return self.repondre_json({"erreur": "chemin interdit"}, 403)
    if p == racine_cloud() or not os.path.exists(p):
        return self.repondre_json({"erreur": "introuvable"}, 404)
    corbeille = os.path.join(racine_cloud(), CORBEILLE)
    os.makedirs(corbeille, exist_ok=True)
    if os.name == "nt":
        try:
            import ctypes
            ctypes.windll.kernel32.SetFileAttributesW(corbeille, 0x02)  # dossier caché
        except Exception:
            pass
    dest = os.path.join(corbeille, nom_libre(corbeille, os.path.basename(p)))
    os.replace(p, dest)
    journal(f"CLOUD   corbeille {p}")
    return self.repondre_json({"ok": True})


Gestionnaire.cloud_get = _cloud_get
Gestionnaire.cloud_post = _cloud_post
Gestionnaire.cloud_supprimer = _cloud_supprimer


# ------------------------------------------------------------------ pages
PAGE_CLE = """<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Transfert Express</title>
<style>body{background:#050b18;color:#e0f2fe;font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0}
.b{background:#0b1730;padding:28px;border-radius:18px;border:1px solid #1e3a5f;width:min(90vw,360px)}
input,button{width:100%;padding:12px;border-radius:10px;border:1px solid #1e3a5f;background:#050b18;color:#e0f2fe;font-size:16px;box-sizing:border-box}
button{margin-top:10px;background:#0ea5e9;border:0;font-weight:700;color:#00111f}
#code{text-transform:uppercase;letter-spacing:3px;text-align:center;font-size:22px}
small{color:#7896b8}.ou{text-align:center;color:#7896b8;margin:18px 0 8px}</style></head>
<body><div class="b"><h2>⚡ Transfert Express</h2>__ERREUR__
<form onsubmit="location='/?code='+encodeURIComponent(document.getElementById('code').value);return false">
<p>Code temporaire</p><input id="code" autocomplete="off" autocapitalize="characters" placeholder="XXXX-XXXX" maxlength="9">
<button>Entrer</button><small>Valable 30 min, un seul appareil.</small></form>
<div class="ou">— ou —</div>
<form onsubmit="location='/?cle='+encodeURIComponent(document.getElementById('c').value);return false">
<input id="c" type="password" autocomplete="current-password" placeholder="Clé secrète (propriétaire)"><button>Entrer avec la clé</button></form>
</div></body></html>"""


def page_web(inv=None):
    p = PAGE_WEB.replace("__NOM_PC__", html.escape(CFG["nom_pc"]))
    return p.replace("__INVITE__", json.dumps({"nom": inv["nom"], "expire": int(inv["expire"])} if inv else None))


PAGE_WEB = r"""<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Transfert Express</title>
<style>
:root{--f:#050b18;--c:#0b1730;--b:#1e3a5f;--t:#e0f2fe;--m:#7dd3fc;--a:#0ea5e9;--ok:#34d399}
*{box-sizing:border-box}body{margin:0;background:var(--f);color:var(--t);font-family:system-ui,Segoe UI,sans-serif}
main{max-width:860px;margin:auto;padding:18px}
h1{font-size:22px;margin:6px 0 16px;color:var(--m)}
.carte{background:var(--c);border:1px solid var(--b);border-radius:16px;padding:16px;margin-bottom:14px}
textarea{font-family:inherit;width:100%;min-height:90px;background:var(--f);color:var(--t);border:1px solid var(--b);border-radius:12px;padding:10px;font-size:16px;resize:vertical}
.ligne{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:10px}
button,select,label.btn{background:var(--a);color:#00111f;border:0;border-radius:10px;padding:10px 14px;font-weight:700;font-size:15px;cursor:pointer}
button.sec,select{background:#13284a;color:var(--t);border:1px solid var(--b)}
#zone{border:2px dashed var(--b);border-radius:14px;padding:22px;text-align:center;color:#94a3b8;margin-top:10px}
#zone.survol{border-color:var(--a);color:var(--t)}
.el{display:flex;flex-wrap:wrap;gap:12px;align-items:center;padding:10px 0;border-top:1px solid #12233f}
@media(max-width:600px){.act{width:100%;padding-left:76px}}
.el:first-child{border-top:0}.el img{width:64px;height:64px;object-fit:cover;border-radius:10px}
.ic{width:64px;height:64px;border-radius:10px;background:#13284a;display:grid;place-items:center;font-size:28px;flex:none}
.info{flex:1;min-width:160px}.info b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.info small{color:#94a3b8}.info p{margin:4px 0 0;white-space:pre-wrap;word-break:break-word;max-height:4.5em;overflow:hidden}
.act{display:flex;gap:6px;flex-wrap:wrap}.act button{padding:7px 10px;font-size:13px}
#toast{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);background:var(--ok);color:#00140c;padding:10px 16px;border-radius:12px;font-weight:700;display:none}
</style></head><body><main>
<div class="ligne" style="justify-content:space-between;margin:6px 0 16px"><h1 style="margin:0">⚡ Transfert Express</h1>
<button class="sec" id="b-inv" onclick="nouveauCode()" hidden>🎟 Code invité</button></div>
<div class="carte" id="inv-ban" hidden style="border-color:#f59e0b;color:#fde68a"></div>
<div class="carte" id="inv-code" hidden style="text-align:center"></div>
<div class="carte">
 <textarea id="texte" placeholder="Écris ou colle un texte… (Ctrl+Entrée pour envoyer)"></textarea>
 <div class="ligne">
  <span>Pour :</span><select id="pour"><option value="tous">Tous les appareils</option></select>
  <button onclick="envoyerTexte()">Envoyer le texte</button>
  <label class="btn sec" style="background:#13284a;color:var(--t)">📎 Fichiers<input id="fic" type="file" multiple hidden></label>
 </div>
 <div id="zone">Glisse des fichiers ici, ou colle une image (Ctrl+V)</div>
 <div id="prog" style="margin-top:8px;color:#94a3b8"></div>
</div>
<div class="carte"><div class="ligne" style="margin:0 0 6px"><b style="flex:1">Reçus</b>
<button class="sec" onclick="charger()">↻</button></div><div id="liste">Chargement…</div></div>
<p style="color:#475569;font-size:12px">Fichiers rangés dans le dossier Transferts du PC (__NOM_PC__).</p>
</main><div id="toast"></div>
<script>
const $=s=>document.querySelector(s);
window._p0=new URLSearchParams(location.search).get('pour');
const INV=__INVITE__;
const MOI=INV?INV.nom:(localStorage.getItem('te_moi')||(/iPhone|iPad|Android/.test(navigator.userAgent)?'Téléphone (web)':'__NOM_PC__'));
function toast(t){const e=$('#toast');e.textContent=t;e.style.display='block';clearTimeout(e._t);e._t=setTimeout(()=>e.style.display='none',2200)}
function taille(o){return o>1048576?(o/1048576).toFixed(1)+' Mo':o>1024?Math.round(o/1024)+' Ko':o+' o'}
function quand(d){const t=new Date(d);return t.toLocaleDateString('fr-FR',{day:'2-digit',month:'2-digit'})+' '+t.toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})}
function esc(s){return String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}
async function envoyer(corps,type,nom){
 const h={'Content-Type':type||'application/octet-stream','X-De':encodeURIComponent(MOI),'X-Pour':encodeURIComponent($('#pour').value)};
 if(nom)h['X-Nom']=encodeURIComponent(nom);
 const r=await fetch('/api/send',{method:'POST',headers:h,body:corps});
 if(!r.ok)throw new Error((await r.json().catch(()=>({}))).erreur||r.status);
}
async function envoyerTexte(){const t=$('#texte').value;if(!t.trim())return;
 try{await envoyer(t,'text/plain; charset=utf-8');$('#texte').value='';toast('Texte envoyé ✓');charger()}catch(e){toast('Erreur : '+e.message)}}
async function envoyerFichiers(fs){for(const f of fs){$('#prog').textContent='Envoi de '+f.name+'…';
 try{await envoyer(f,f.type,f.name)}catch(e){toast('Erreur : '+e.message);break}}
 $('#prog').textContent='';toast('Envoyé ✓');charger()}
$('#fic').onchange=e=>envoyerFichiers([...e.target.files]);
const z=$('#zone');['dragenter','dragover'].forEach(v=>z.addEventListener(v,e=>{e.preventDefault();z.classList.add('survol')}));
['dragleave','drop'].forEach(v=>z.addEventListener(v,e=>{e.preventDefault();z.classList.remove('survol')}));
z.addEventListener('drop',e=>envoyerFichiers([...e.dataTransfer.files]));
document.addEventListener('paste',e=>{const fs=[...e.clipboardData.files];if(fs.length&&document.activeElement!==$('#texte')){e.preventDefault();envoyerFichiers(fs)}});
$('#texte').addEventListener('keydown',e=>{if(e.key==='Enter'&&e.ctrlKey)envoyerTexte()});
async function charger(){
 const r=await fetch('/api/list');if(!r.ok){$('#liste').textContent='Erreur '+r.status;return}
 const d=await r.json();const sel=$('#pour'),v=sel.value;
 sel.innerHTML='<option value="tous">Tous les appareils</option>'+d.appareils.map(a=>`<option>${esc(a)}</option>`).join('');if(!window._init&&_p0&&[...sel.options].some(o=>o.value===_p0))sel.value=_p0;else sel.value=v||'tous';window._init=1;
 if(!d.elements.length){$('#liste').innerHTML='<p style="color:#94a3b8">Rien pour l\'instant.</p>';return}
 $('#liste').innerHTML=d.elements.map(e=>{const u='/api/file/'+e.id;
  const vis=e.type==='texte'?'<div class="ic">📝</div>':(e.mime||'').startsWith('image/')?`<img src="${u}" loading="lazy">`:'<div class="ic">'+((e.mime||'').includes('pdf')?'📕':'📄')+'</div>';
  const t=e.type==='texte'?`<b>Texte</b><p>${esc(e.texte)}</p>`:`<b>${esc(e.nom)}</b>`;
  const a=e.type==='texte'?`<button onclick="copier('${e.id}')">Copier</button>`:`<button onclick="window.open('${u}')">Ouvrir</button><a href="${u}" download="${esc(e.nom)}"><button class="sec">Télécharger</button></a>`;
  return `<div class="el">${vis}<div class="info">${t}<small>${quand(e.date)} · de ${esc(e.de)} → ${esc(e.pour)}${e.type==='fichier'?' · '+taille(e.taille):''}</small></div><div class="act">${a}<button class="sec" onclick="suppr('${e.id}')">✕</button></div></div>`}).join('');
 window._els=d.elements}
function copier(id){const e=_els.find(x=>x.id===id);navigator.clipboard.writeText(e.texte).then(()=>toast('Copié ✓'),()=>{$('#texte').value=e.texte;toast('Copie impossible : texte mis dans la zone')})}
async function suppr(id){await fetch('/api/item/'+id,{method:'DELETE'});charger()}
if(INV){const ban=$('#inv-ban');ban.hidden=false;const maj=()=>{const m=Math.max(0,Math.ceil((INV.expire*1000-Date.now())/60000));
 ban.innerHTML=`👋 Session invité · encore <b>${m} min</b>. Tu ne vois que ce qui est échangé pendant ta session.`;if(m<=0)location.reload()};maj();setInterval(maj,20000)}
else $('#b-inv').hidden=false;
async function nouveauCode(){try{const r=await fetch('/api/invite?minutes=30',{method:'POST'});const d=await r.json();if(!r.ok)throw new Error(d.erreur||r.status);
 const z=$('#inv-code');z.hidden=false;const h=new Date(d.expire*1000).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
 z.innerHTML=`<div style="color:#94a3b8">Code invité · valable jusqu'à ${h} · un seul appareil</div><div style="font-size:40px;font-weight:800;letter-spacing:6px;margin:10px 0">${d.code}</div>
 <div style="color:#94a3b8;margin-bottom:10px">Sur l'autre appareil : <b>transfert.tom-paret.com</b> → entrer ce code</div>
 <div class="ligne" style="justify-content:center"><button onclick="navigator.clipboard.writeText('${d.lien}').then(()=>toast('Lien copié ✓'))">Copier le lien</button>
 <button class="sec" onclick="revoquer()">Révoquer tous les codes</button></div>`}catch(e){toast('Erreur : '+e.message)}}
async function revoquer(){await fetch('/api/invites',{method:'DELETE'});$('#inv-code').hidden=true;toast('Tous les codes et invités sont coupés ✓')}
charger();setInterval(()=>{if(!document.hidden)charger()},5000);
</script></body></html>"""


# ------------------------------------------------------------------ démarrage
def ip_locale():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        return "127.0.0.1"


def main():
    global CFG
    os.makedirs(DOSSIER_RECUS, exist_ok=True)
    CFG = charger_config()
    port = int(CFG.get("port", 8765))
    try:
        serveur = ThreadingHTTPServer(("0.0.0.0", port), Gestionnaire)
    except OSError:
        print(f"Le port {port} est déjà utilisé : Transfert Express tourne sans doute déjà.")
        return
    serveur.daemon_threads = True
    systeme.demarrer(CFG)
    if sys.stdout:
        print("=" * 64)
        print(f" Transfert Express {VERSION} — prêt")
        print(f" Sur ce PC      : http://localhost:{port}")
        print(f" Wi-Fi maison   : http://{ip_locale()}:{port}   (pas besoin de clé)")
        print(f" De partout     : {CFG['adresse_publique']}")
        print(f" Lien magique   : {CFG['adresse_publique']}/?cle={CFG['cle']}")
        print(f" Clé (Jarvis)   : {CFG['cle']}")
        print(f" Cloud (PC)     : {racine_cloud()}")
        print("=" * 64)
        print(" Ne partage ni la clé ni le lien magique. Ctrl+C pour arrêter.")
    journal(f"DÉMARRAGE port {port}")
    try:
        serveur.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()  # avec pythonw, sys.stdout vaut None : les print() sont simplement sautés
