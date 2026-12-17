"""État du PC pour le tableau de bord « Mon PC » de Jarvis (CPU, mémoire, disques, batterie, GPU, réseau…),
actions à distance (verrouiller, veille, éteindre) et alertes ntfy. Utilisé par transfert_express.py.

Besoin : py -m pip install psutil
"""
import json
import os
import platform
import re
import shutil
import socket
import subprocess
import threading
import time
import urllib.request

try:
    import psutil
except ImportError:  # le reste de Transfert Express marche sans
    psutil = None

SANS_FENETRE = 0x08000000 if os.name == "nt" else 0   # CREATE_NO_WINDOW
HISTO = []          # [(t, cpu %)] des 5 dernières minutes
RESEAU = {"montant": 0.0, "descendant": 0.0}
_CACHE = {}
_VERROU = threading.Lock()
CONFIG = {}


def _cmd(args, delai=6):
    try:
        r = subprocess.run(args, capture_output=True, text=True, timeout=delai, creationflags=SANS_FENETRE)
        return r.stdout if r.returncode == 0 else ""
    except (OSError, subprocess.SubprocessError):
        return ""


def _cache(cle, duree, fn):
    c = _CACHE.get(cle)
    if c and time.time() - c[0] < duree:
        return c[1]
    try:
        v = fn()
    except Exception:
        v = None
    _CACHE[cle] = (time.time(), v)
    return v


def _gpu():
    if not shutil.which("nvidia-smi"):
        return None
    out = _cmd(["nvidia-smi", "--query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total",
                "--format=csv,noheader,nounits"])
    if not out.strip():
        return None
    nom, util, temp, mu, mt = [x.strip() for x in out.strip().splitlines()[0].split(",")]
    return {"nom": nom, "util": float(util), "temp": float(temp), "mem_used": float(mu), "mem_total": float(mt)}


def _temp_cpu():
    if psutil and hasattr(psutil, "sensors_temperatures"):
        try:
            t = psutil.sensors_temperatures()
            for v in t.values():
                if v:
                    return round(v[0].current)
        except Exception:
            pass
    if os.name == "nt":   # marche sur certains PC (souvent il faut être administrateur)
        out = _cmd(["powershell", "-NoProfile", "-Command",
                    "(Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction SilentlyContinue"
                    " | Select-Object -First 1).CurrentTemperature"])
        if out.strip().isdigit():
            return round(int(out.strip()) / 10 - 273.15)
    return None


def _wifi():
    if os.name != "nt":
        return None
    out = _cmd(["netsh", "wlan", "show", "interfaces"])
    m = re.search(r"^\s*SSID\s*:\s*(.+)$", out, re.M)
    return m.group(1).strip() if m else None


def _ip_locale():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        return None


def _echantillonner():
    """Tourne en fond : CPU toutes les 5 s, débit réseau, prépare la mesure CPU par programme, alertes."""
    precedent = psutil.net_io_counters()
    t0 = time.time()
    for p in psutil.process_iter():
        try:
            p.cpu_percent(None)
        except Exception:
            pass
    while True:
        time.sleep(5)
        try:
            cpu = psutil.cpu_percent(None)
            maint = time.time()
            n = psutil.net_io_counters()
            dt = max(0.5, maint - t0)
            with _VERROU:
                HISTO.append((int(maint), cpu))
                del HISTO[:-60]
                RESEAU["montant"] = (n.bytes_sent - precedent.bytes_sent) / dt
                RESEAU["descendant"] = (n.bytes_recv - precedent.bytes_recv) / dt
            precedent, t0 = n, maint
            _alertes()
        except Exception:
            pass


def demarrer(cfg):
    CONFIG.update(cfg or {})
    if psutil:
        psutil.cpu_percent(None)
        threading.Thread(target=_echantillonner, daemon=True).start()


def _top_programmes(n=5):
    noyaux = psutil.cpu_count() or 1
    par_nom = {}
    for p in psutil.process_iter(["name", "memory_info"]):
        try:
            nom = (p.info["name"] or "?").removesuffix(".exe")
            if nom.lower() in ("system idle process", "idle"):
                continue
            c = par_nom.setdefault(nom, {"nom": nom, "cpu": 0.0, "ram": 0})
            c["cpu"] += p.cpu_percent(None) / noyaux
            c["ram"] += p.info["memory_info"].rss if p.info["memory_info"] else 0
        except Exception:
            continue
    liste = sorted(par_nom.values(), key=lambda x: (x["cpu"], x["ram"]), reverse=True)[:n]
    return [{"nom": x["nom"], "cpu": round(x["cpu"], 1), "ram": x["ram"]} for x in liste]


def etat():
    if not psutil:
        return {"erreur": "psutil manquant sur le PC : py -m pip install psutil"}
    mem = psutil.virtual_memory()
    disques = []
    for part in psutil.disk_partitions(all=False):
        if "cdrom" in part.opts or not part.fstype:
            continue
        try:
            u = psutil.disk_usage(part.mountpoint)
        except Exception:
            continue
        disques.append({"nom": part.mountpoint.rstrip("\\"), "total": u.total, "libre": u.free, "pct": u.percent})
    bat = None
    try:
        b = psutil.sensors_battery()
        if b:
            bat = {"pct": round(b.percent), "secteur": bool(b.power_plugged),
                   "reste_min": None if b.secsleft in (psutil.POWER_TIME_UNLIMITED, psutil.POWER_TIME_UNKNOWN) or b.secsleft < 0
                   else int(b.secsleft / 60)}
    except Exception:
        pass
    with _VERROU:
        histo = list(HISTO)
        reseau = dict(RESEAU)
    return {
        "nom": socket.gethostname(),
        "systeme": f"{platform.system()} {platform.release()}",
        "demarre": int(psutil.boot_time()),
        "maintenant": int(time.time()),
        "cpu": {"pct": histo[-1][1] if histo else psutil.cpu_percent(0.3), "coeurs": psutil.cpu_count(),
                "freq": round(psutil.cpu_freq().current) if psutil.cpu_freq() else None,
                "temp": _cache("temp", 60, _temp_cpu), "histo": [c for _, c in histo]},
        "ram": {"total": mem.total, "utilise": mem.total - mem.available, "pct": mem.percent},
        "disques": disques,
        "batterie": bat,
        "gpu": _cache("gpu", 5, _gpu),
        "reseau": {"ip": _cache("ip", 60, _ip_locale), "wifi": _cache("wifi", 60, _wifi),
                   "montant": round(reseau["montant"]), "descendant": round(reseau["descendant"])},
        "programmes": _cache("top", 4, _top_programmes),
        "alertes_ntfy": bool(CONFIG.get("ntfy")),
    }


# ------------------------------------------------------------------ actions à distance
def action(nom):
    if os.name != "nt":
        return False, "Seulement sous Windows"
    if nom == "verrouiller":
        import ctypes
        ok = bool(ctypes.windll.user32.LockWorkStation())
        return ok, "Session verrouillée" if ok else "Impossible de verrouiller"
    if nom == "veille":
        # léger délai pour que la réponse parte avant la mise en veille
        threading.Timer(2, lambda: _cmd(["rundll32.exe", "powrprof.dll,SetSuspendState", "0,1,0"])).start()
        return True, "Mise en veille dans 2 secondes"
    if nom == "eteindre":
        subprocess.run(["shutdown", "/s", "/t", "60", "/c", "Extinction demandée depuis Jarvis (iPhone)"],
                       creationflags=SANS_FENETRE)
        return True, "Le PC s'éteint dans 60 secondes"
    if nom == "annuler":
        r = subprocess.run(["shutdown", "/a"], creationflags=SANS_FENETRE)
        return r.returncode == 0, "Extinction annulée" if r.returncode == 0 else "Aucune extinction en cours"
    return False, "Action inconnue"


# ------------------------------------------------------------------ alertes ntfy
_DERNIERE = {}


def _envoyer(cle, titre, message, delai_s):
    sujet = (CONFIG.get("ntfy") or "").strip()
    if not sujet or time.time() - _DERNIERE.get(cle, 0) < delai_s:
        return
    _DERNIERE[cle] = time.time()
    corps = json.dumps({"topic": sujet, "title": titre, "message": message, "tags": ["computer"], "priority": 4}).encode()
    try:
        urllib.request.urlopen(urllib.request.Request("https://ntfy.sh/", data=corps,
                                                      headers={"Content-Type": "application/json"}), timeout=10)
    except Exception:
        pass


def _alertes():
    nom = CONFIG.get("nom_pc") or socket.gethostname()
    try:
        b = psutil.sensors_battery()
        if b and not b.power_plugged and b.percent <= 20:
            _envoyer("bat", f"🔋 {nom} : batterie à {round(b.percent)} %", "Branche le chargeur.", 3600)
        if b and b.power_plugged:
            _DERNIERE.pop("bat", None)
    except Exception:
        pass
    for part in psutil.disk_partitions(all=False):
        try:
            u = psutil.disk_usage(part.mountpoint)
        except Exception:
            continue
        if u.percent >= 90:
            _envoyer("disque" + part.mountpoint, f"💾 {nom} : disque {part.mountpoint.rstrip(chr(92))} presque plein",
                     f"Plus que {u.free / 1e9:.1f} Go libres ({u.percent:.0f} % utilisés).", 86400)
    with _VERROU:
        derniers = [c for _, c in HISTO[-60:]]
    if len(derniers) >= 60 and sum(derniers) / len(derniers) >= 95:
        _envoyer("cpu", f"🔥 {nom} : processeur à 100 %", "Depuis 5 minutes. Regarde les programmes dans Jarvis › Mon PC.", 3600)
