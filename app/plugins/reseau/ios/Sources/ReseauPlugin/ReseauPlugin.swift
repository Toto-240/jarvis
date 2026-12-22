import Foundation
import Capacitor
import Darwin

/// Jarvis — Réseau : trouve les appareils du Wi-Fi local (sans adresse MAC : iOS la cache à toutes les applis).
/// - infos : adresse IP et masque de l'iPhone sur le Wi-Fi
/// - scanner : essaie quelques ports TCP sur chaque adresse ; un port ouvert OU un refus immédiat prouve que l'appareil existe
/// - noms : nom DNS (souvent donné par la box) de chaque adresse trouvée
/// - bonjour : noms annoncés sur le réseau (AirPlay, imprimantes, Chromecast, PC partagés…)
@objc(ReseauPlugin)
public class ReseauPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ReseauPlugin"
    public let jsName = "Reseau"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "infos", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scanner", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "noms", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "bonjour", returnType: CAPPluginReturnPromise)
    ]

    private var collecteur: CollecteurBonjour?

    // MARK: - infos (interface Wi-Fi en0)
    @objc func infos(_ call: CAPPluginCall) {
        var liste: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&liste) == 0, let premier = liste else { call.reject("Impossible de lire le réseau"); return }
        defer { freeifaddrs(liste) }
        var res: [String: Any] = [:]
        var p: UnsafeMutablePointer<ifaddrs>? = premier
        while let i = p {
            let nom = String(cString: i.pointee.ifa_name)
            if let a = i.pointee.ifa_addr, a.pointee.sa_family == UInt8(AF_INET), nom == "en0" {
                res["ip"] = ReseauPlugin.texte(a)
                if let m = i.pointee.ifa_netmask { res["masque"] = ReseauPlugin.texte(m) }
            }
            p = i.pointee.ifa_next
        }
        if res["ip"] == nil { call.resolve(["wifi": false]); return }
        res["wifi"] = true
        call.resolve(res)
    }

    static func texte(_ a: UnsafeMutablePointer<sockaddr>) -> String {
        var hote = [CChar](repeating: 0, count: Int(NI_MAXHOST))
        getnameinfo(a, socklen_t(a.pointee.sa_len), &hote, socklen_t(hote.count), nil, 0, NI_NUMERICHOST)
        return String(cString: hote)
    }

    // MARK: - scanner
    @objc func scanner(_ call: CAPPluginCall) {
        let hotes = call.getArray("hotes", String.self) ?? []
        let ports = (call.getArray("ports", Int.self) ?? [80, 443]).prefix(16).map { $0 }
        let delai = Int32(call.getInt("delai") ?? 700)
        let enParallele = max(1, min(12, 180 / max(1, ports.count)))
        if hotes.isEmpty { call.resolve(["appareils": []]); return }
        DispatchQueue.global(qos: .userInitiated).async {
            let etat = EtatScan()
            let file = OperationQueue()
            file.maxConcurrentOperationCount = enParallele
            for h in hotes {
                file.addOperation {
                    let r = ReseauPlugin.sonder(h, ports: ports, delaiMs: delai)
                    let (n, nb) = etat.ajouter(r)
                    if n % 8 == 0 || n == hotes.count {
                        self.notifyListeners("progres", data: ["fait": n, "total": hotes.count, "trouves": nb])
                    }
                }
            }
            file.waitUntilAllOperationsAreFinished()
            call.resolve(["appareils": etat.liste()])
        }
    }

    /// essaie tous les ports d'une adresse en même temps ; renvoie nil si rien ne répond
    static func sonder(_ ip: String, ports: [Int], delaiMs: Int32) -> [String: Any]? {
        var adresse = in_addr()
        guard inet_pton(AF_INET, ip, &adresse) == 1 else { return nil }
        var fds: [Int32] = []
        var portDe: [Int32: Int] = [:]
        let debut = DispatchTime.now()
        var ouverts: [Int] = []
        var vivant = false
        var premiereReponse: Double = -1
        for port in ports {
            let fd = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP)
            if fd < 0 { continue }
            var un: Int32 = 1
            setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &un, socklen_t(MemoryLayout<Int32>.size))
            let flags = fcntl(fd, F_GETFL, 0)
            _ = fcntl(fd, F_SETFL, flags | O_NONBLOCK)
            var sa = sockaddr_in()
            sa.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
            sa.sin_family = sa_family_t(AF_INET)
            sa.sin_port = in_port_t(UInt16(port).bigEndian)
            sa.sin_addr = adresse
            let r = withUnsafePointer(to: &sa) {
                $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) }
            }
            if r == 0 { ouverts.append(port); vivant = true; close(fd); continue }
            if errno == ECONNREFUSED { vivant = true; close(fd); continue }
            if errno != EINPROGRESS { close(fd); continue }
            fds.append(fd); portDe[fd] = port
        }
        // attend les réponses jusqu'au délai
        var restants = fds
        while !restants.isEmpty {
            let ecoule = Int32((DispatchTime.now().uptimeNanoseconds - debut.uptimeNanoseconds) / 1_000_000)
            let reste = delaiMs - ecoule
            if reste <= 0 { break }
            var pfd = restants.map { pollfd(fd: $0, events: Int16(POLLOUT), revents: 0) }
            let n = poll(&pfd, nfds_t(pfd.count), reste)
            if n <= 0 { break }
            var encore: [Int32] = []
            for p in pfd {
                if p.revents == 0 { encore.append(p.fd); continue }
                var err: Int32 = 0
                var lon = socklen_t(MemoryLayout<Int32>.size)
                getsockopt(p.fd, SOL_SOCKET, SO_ERROR, &err, &lon)
                if err == 0 { ouverts.append(portDe[p.fd] ?? 0); vivant = true }
                else if err == ECONNREFUSED { vivant = true }
                if vivant && premiereReponse < 0 {
                    premiereReponse = Double(DispatchTime.now().uptimeNanoseconds - debut.uptimeNanoseconds) / 1_000_000
                }
                close(p.fd)
            }
            restants = encore
        }
        for fd in restants { close(fd) }
        if !vivant { return nil }
        if premiereReponse < 0 { premiereReponse = Double(DispatchTime.now().uptimeNanoseconds - debut.uptimeNanoseconds) / 1_000_000 }
        return ["ip": ip, "ports": ouverts.sorted(), "ms": Int(premiereReponse.rounded())]
    }

    // MARK: - noms DNS (inverse)
    @objc func noms(_ call: CAPPluginCall) {
        let ips = call.getArray("ips", String.self) ?? []
        DispatchQueue.global(qos: .userInitiated).async {
            let etat = EtatNoms()
            let groupe = DispatchGroup()
            for ip in ips.prefix(254) {
                groupe.enter()
                DispatchQueue.global().async {
                    if let n = ReseauPlugin.nomDe(ip) { etat.mettre(ip, n) }
                    groupe.leave()
                }
            }
            _ = groupe.wait(timeout: .now() + 4)
            call.resolve(["noms": etat.copie()])
        }
    }

    static func nomDe(_ ip: String) -> String? {
        var sa = sockaddr_in()
        sa.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        sa.sin_family = sa_family_t(AF_INET)
        guard inet_pton(AF_INET, ip, &sa.sin_addr) == 1 else { return nil }
        var hote = [CChar](repeating: 0, count: Int(NI_MAXHOST))
        let r = withUnsafePointer(to: &sa) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                getnameinfo($0, socklen_t(MemoryLayout<sockaddr_in>.size), &hote, socklen_t(hote.count), nil, 0, NI_NAMEREQD)
            }
        }
        if r != 0 { return nil }
        let n = String(cString: hote)
        return (n.isEmpty || n == ip) ? nil : n
    }

    // MARK: - Bonjour
    @objc func bonjour(_ call: CAPPluginCall) {
        let duree = Double(call.getInt("duree") ?? 4000) / 1000
        let types = call.getArray("types", String.self) ?? []
        DispatchQueue.main.async {
            let c = CollecteurBonjour(types: types)
            self.collecteur = c
            c.demarrer()
            DispatchQueue.main.asyncAfter(deadline: .now() + duree) {
                let res = c.arreter()
                self.collecteur = nil
                call.resolve(["services": res])
            }
        }
    }
}

/// cherche les services Bonjour de plusieurs types et récupère leur adresse IPv4
class CollecteurBonjour: NSObject, NetServiceBrowserDelegate, NetServiceDelegate {
    let types: [String]
    var navigateurs: [NetServiceBrowser] = []
    var services: [NetService] = []
    var resultats: [[String: Any]] = []

    init(types: [String]) { self.types = types }

    func demarrer() {
        for t in types {
            let b = NetServiceBrowser()
            b.delegate = self
            b.searchForServices(ofType: t, inDomain: "local.")
            navigateurs.append(b)
        }
    }

    func arreter() -> [[String: Any]] {
        navigateurs.forEach { $0.stop() }
        services.forEach { $0.stop() }
        return resultats
    }

    func netServiceBrowser(_ browser: NetServiceBrowser, didFind service: NetService, moreComing: Bool) {
        services.append(service)
        service.delegate = self
        service.resolve(withTimeout: 3)
    }

    func netServiceDidResolveAddress(_ sender: NetService) {
        var ips: [String] = []
        for d in sender.addresses ?? [] {
            d.withUnsafeBytes { (brut: UnsafeRawBufferPointer) in
                guard let base = brut.baseAddress else { return }
                let sa = base.assumingMemoryBound(to: sockaddr.self)
                if sa.pointee.sa_family == UInt8(AF_INET) {
                    var hote = [CChar](repeating: 0, count: Int(NI_MAXHOST))
                    getnameinfo(sa, socklen_t(sa.pointee.sa_len), &hote, socklen_t(hote.count), nil, 0, NI_NUMERICHOST)
                    ips.append(String(cString: hote))
                }
            }
        }
        if !ips.isEmpty {
            resultats.append(["nom": sender.name, "type": sender.type, "hote": sender.hostName ?? "", "ips": ips])
        }
    }
}

/// état partagé entre les fils du scan (protégé par un verrou)
final class EtatScan: @unchecked Sendable {
    private let verrou = NSLock()
    private var trouves: [[String: Any]] = []
    private var fait = 0
    func ajouter(_ r: [String: Any]?) -> (Int, Int) {
        verrou.lock(); defer { verrou.unlock() }
        fait += 1
        if let r = r { trouves.append(r) }
        return (fait, trouves.count)
    }
    func liste() -> [[String: Any]] { verrou.lock(); defer { verrou.unlock() }; return trouves }
}

final class EtatNoms: @unchecked Sendable {
    private let verrou = NSLock()
    private var res: [String: String] = [:]
    func mettre(_ ip: String, _ n: String) { verrou.lock(); res[ip] = n; verrou.unlock() }
    func copie() -> [String: String] { verrou.lock(); defer { verrou.unlock() }; return res }
}
