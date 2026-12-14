# -*- coding: utf-8 -*-
"""Raccourci « Transfert iPhone » : lance le serveur s'il est éteint, puis ouvre la page
d'envoi dans sa propre fenêtre, avec l'iPhone déjà choisi comme destination."""
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.parse
import urllib.request
import webbrowser

DOSSIER = os.path.dirname(os.path.abspath(__file__))
SERVEUR = os.path.join(DOSSIER, "transfert_express.py")


def config():
    try:
        with open(os.path.join(DOSSIER, "config.json"), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def port():
    return int(config().get("port", 8765))


def serveur_allume():
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port()}/api/ping", timeout=1.5) as r:
            return r.status == 200
    except Exception:
        return False


def allumer_serveur():
    """Lance le serveur dans une fenêtre à part (fermer la fenêtre = l'arrêter)."""
    if serveur_allume():
        return True
    python = sys.executable
    if python.lower().endswith("pythonw.exe"):
        python = python[:-len("pythonw.exe")] + "python.exe"
    options = {"cwd": DOSSIER}
    if os.name == "nt":
        options["creationflags"] = subprocess.CREATE_NEW_CONSOLE
    subprocess.Popen([python, SERVEUR], **options)
    for _ in range(40):
        time.sleep(0.25)
        if serveur_allume():
            return True
    return False


def ouvrir_page():
    appareil = config().get("appareil_defaut", "iPhone Tom")
    url = f"http://localhost:{port()}/?pour={urllib.parse.quote(appareil)}"
    chemins = [shutil.which("chrome"), shutil.which("msedge"),
               os.path.expandvars(r"%ProgramFiles%\Google\Chrome\Application\chrome.exe"),
               os.path.expandvars(r"%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"),
               os.path.expandvars(r"%LocalAppData%\Google\Chrome\Application\chrome.exe"),
               os.path.expandvars(r"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe")]
    for c in chemins:
        if c and os.path.isfile(c):
            # --app : une fenêtre propre, sans onglets ni barre d'adresse
            subprocess.Popen([c, f"--app={url}", "--window-size=520,820"])
            return
    webbrowser.open(url)


def message(titre, texte):
    if os.name == "nt":
        import ctypes
        ctypes.windll.user32.MessageBoxW(None, texte, titre, 0x40)
    else:
        print(titre, ":", texte)


if __name__ == "__main__":
    if allumer_serveur():
        ouvrir_page()
    else:
        message("Transfert Express", "Le serveur n'a pas pu démarrer.\n"
                "Lance transfert_express.py à la main pour voir l'erreur.")
