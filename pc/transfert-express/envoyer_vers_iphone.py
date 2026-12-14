# -*- coding: utf-8 -*-
"""Clic droit sur des fichiers → Envoyer vers → iPhone.
Envoie les fichiers choisis directement à l'iPhone par Transfert Express.
Sans fichier (lancé tout seul) : envoie le texte copié dans le presse-papiers."""
import mimetypes
import os
import sys
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ouvrir_transfert import allumer_serveur, config, message, port  # noqa: E402


def envoyer(corps, type_mime, nom=None):
    cfg = config()
    h = {"Content-Type": type_mime, "X-De": "PC",
         "X-Pour": urllib.parse.quote(cfg.get("appareil_defaut", "iPhone Tom"))}
    if nom:
        h["X-Nom"] = urllib.parse.quote(nom)
    req = urllib.request.Request(f"http://127.0.0.1:{port()}/api/send", data=corps,
                                 headers=h, method="POST")
    with urllib.request.urlopen(req, timeout=300) as r:
        return r.status == 200


def lire_presse_papiers():
    if os.name != "nt":
        return ""
    import ctypes
    from ctypes import wintypes
    u32, k32 = ctypes.windll.user32, ctypes.windll.kernel32
    u32.GetClipboardData.restype = wintypes.HANDLE
    k32.GlobalLock.argtypes = [wintypes.HGLOBAL]
    k32.GlobalLock.restype = ctypes.c_void_p
    k32.GlobalUnlock.argtypes = [wintypes.HGLOBAL]
    if not u32.OpenClipboard(None):
        return ""
    try:
        h = u32.GetClipboardData(13)  # CF_UNICODETEXT
        if not h:
            return ""
        p = k32.GlobalLock(h)
        try:
            return ctypes.wstring_at(p)
        finally:
            k32.GlobalUnlock(h)
    finally:
        u32.CloseClipboard()


if __name__ == "__main__":
    appareil = config().get("appareil_defaut", "iPhone Tom")
    if not allumer_serveur():
        message("Transfert Express", "Le serveur n'a pas pu démarrer.")
        sys.exit(1)
    fichiers = [f for f in sys.argv[1:] if os.path.isfile(f)]
    try:
        if fichiers:
            for f in fichiers:
                with open(f, "rb") as fh:
                    envoyer(fh.read(), mimetypes.guess_type(f)[0] or "application/octet-stream",
                            os.path.basename(f))
            noms = "\n".join("• " + os.path.basename(f) for f in fichiers[:8])
            message("Envoyé ✓", f"Envoyé à {appareil} :\n{noms}\n\nOuvre Jarvis › Transfert.")
        else:
            texte = lire_presse_papiers()
            if not texte.strip():
                message("Transfert Express", "Rien à envoyer : copie un texte, ou fais un clic droit "
                        "sur un fichier → Envoyer vers → iPhone.")
            else:
                envoyer(texte.encode("utf-8"), "text/plain; charset=utf-8")
                message("Envoyé ✓", f"Texte envoyé à {appareil}.")
    except Exception as e:
        message("Transfert Express", f"L'envoi a échoué : {e}")
