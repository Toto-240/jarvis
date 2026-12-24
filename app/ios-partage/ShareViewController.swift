import UIKit
import Security
import UniformTypeIdentifiers

/// Jarvis — « Transfert Express » dans le menu Partager d'iOS : envoie photos, vidéos, fichiers, liens ou texte au PC
/// (serveur Transfert Express, POST /api/send). La première fois, on règle l'adresse du PC et la clé secrète
/// (gardée dans le trousseau de l'iPhone, propre à cette extension).
final class ShareViewController: UIViewController {

    // MARK: - réglages
    private let defauts = UserDefaults.standard
    private var adresse: String { defauts.string(forKey: "adresse") ?? "https://transfert.tom-paret.com" }
    private var appareil: String { defauts.string(forKey: "appareil") ?? "iPhone Tom" }
    private let service = "com.tomparet.jarvis.partage"

    private func lireCle() -> String? {
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
                                kSecAttrAccount as String: "cle", kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var res: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &res) == errSecSuccess, let d = res as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }
    private func ecrireCle(_ v: String) {
        let base: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: "cle"]
        SecItemDelete(base as CFDictionary)
        var ajout = base
        ajout[kSecValueData as String] = Data(v.utf8)
        ajout[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(ajout as CFDictionary, nil)
    }

    // MARK: - éléments à envoyer
    private enum Element { case fichier(URL, String, String), texte(String) }   // (url, nom, type MIME) ou texte
    private var elements: [Element] = []
    private var dossierTemp: URL = FileManager.default.temporaryDirectory.appendingPathComponent("partage-\(UUID().uuidString)")

    // MARK: - interface
    private let carte = UIView()
    private let titre = UILabel()
    private let detail = UILabel()
    private let barre = UIProgressView(progressViewStyle: .default)
    private let envoyer = UIButton(type: .system)
    private let annuler = UIButton(type: .system)
    private let reglages = UIButton(type: .system)
    private let pile = UIStackView()
    private var session: URLSession?
    private var envoiEnCours = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor.black.withAlphaComponent(0.35)
        carte.backgroundColor = .systemBackground
        carte.layer.cornerRadius = 22
        carte.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(carte)

        pile.axis = .vertical
        pile.spacing = 12
        pile.translatesAutoresizingMaskIntoConstraints = false
        carte.addSubview(pile)

        titre.font = .systemFont(ofSize: 19, weight: .bold)
        titre.text = "⚡ Transfert Express"
        detail.font = .systemFont(ofSize: 15)
        detail.textColor = .secondaryLabel
        detail.numberOfLines = 0
        detail.text = "Préparation…"
        barre.isHidden = true

        style(envoyer, "Envoyer au PC", principal: true)
        style(annuler, "Annuler", principal: false)
        reglages.setTitle("⚙️ Adresse et clé du PC", for: .normal)
        reglages.titleLabel?.font = .systemFont(ofSize: 14)
        envoyer.addTarget(self, action: #selector(toucheEnvoyer), for: .touchUpInside)
        annuler.addTarget(self, action: #selector(toucheAnnuler), for: .touchUpInside)
        reglages.addTarget(self, action: #selector(montrerReglages), for: .touchUpInside)
        envoyer.isEnabled = false

        let boutons = UIStackView(arrangedSubviews: [annuler, envoyer])
        boutons.spacing = 10
        boutons.distribution = .fillEqually
        [titre, detail, barre, boutons, reglages].forEach { pile.addArrangedSubview($0) }

        NSLayoutConstraint.activate([
            carte.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 16),
            carte.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -16),
            carte.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            pile.topAnchor.constraint(equalTo: carte.topAnchor, constant: 22),
            pile.leadingAnchor.constraint(equalTo: carte.leadingAnchor, constant: 20),
            pile.trailingAnchor.constraint(equalTo: carte.trailingAnchor, constant: -20),
            pile.bottomAnchor.constraint(equalTo: carte.bottomAnchor, constant: -16),
            envoyer.heightAnchor.constraint(equalToConstant: 48),
        ])
        chargerElements()
    }

    private func style(_ b: UIButton, _ t: String, principal: Bool) {
        b.setTitle(t, for: .normal)
        b.titleLabel?.font = .systemFont(ofSize: 16, weight: .semibold)
        b.layer.cornerRadius = 14
        b.backgroundColor = principal ? .systemBlue : .secondarySystemBackground
        b.setTitleColor(principal ? .white : .label, for: .normal)
        b.setTitleColor(principal ? UIColor.white.withAlphaComponent(0.5) : .secondaryLabel, for: .disabled)
    }

    // MARK: - lecture de ce qu'on partage
    private func chargerElements() {
        try? FileManager.default.createDirectory(at: dossierTemp, withIntermediateDirectories: true)
        let fournisseurs = (extensionContext?.inputItems as? [NSExtensionItem] ?? []).flatMap { $0.attachments ?? [] }
        let groupe = DispatchGroup()
        let verrou = NSLock()
        var trouves: [(Int, Element)] = []
        for (i, p) in fournisseurs.enumerated() {
            groupe.enter()
            charger(p) { e in
                if let e = e { verrou.lock(); trouves.append((i, e)); verrou.unlock() }
                groupe.leave()
            }
        }
        groupe.notify(queue: .main) {
            // un lien partagé avec une page web arrive souvent aussi comme texte : on évite les doublons
            var vus = Set<String>()
            self.elements = trouves.sorted { $0.0 < $1.0 }.map { $0.1 }.filter {
                if case .texte(let t) = $0 { return vus.insert(t).inserted }
                return true
            }
            self.majResume()
        }
    }

    private func charger(_ p: NSItemProvider, fini: @escaping (Element?) -> Void) {
        let types = p.registeredTypeIdentifiers
        let estFichierOuMedia = types.contains { t in
            guard let u = UTType(t) else { return false }
            return u.conforms(to: .image) || u.conforms(to: .movie) || u.conforms(to: .audio) || u.conforms(to: .pdf)
                || (u.conforms(to: .data) && !u.conforms(to: .text) && !u.conforms(to: .url))
        }
        if !estFichierOuMedia, p.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
            p.loadItem(forTypeIdentifier: UTType.url.identifier, options: nil) { obj, _ in
                if let u = obj as? URL {
                    if u.isFileURL { fini(self.copier(u, nom: u.lastPathComponent)) } else { fini(.texte(u.absoluteString)) }
                } else { fini(nil) }
            }
            return
        }
        if !estFichierOuMedia, p.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
            p.loadItem(forTypeIdentifier: UTType.plainText.identifier, options: nil) { obj, _ in
                if let t = obj as? String { fini(.texte(t)) }
                else if let d = obj as? Data, let t = String(data: d, encoding: .utf8) { fini(.texte(t)) }
                else { fini(nil) }
            }
            return
        }
        // fichier : on prend le type le plus précis (HEIC converti en JPEG pour que le PC l'ouvre partout)
        let choisi = types.first { UTType($0)?.conforms(to: .data) == true } ?? types.first ?? UTType.data.identifier
        p.loadFileRepresentation(forTypeIdentifier: choisi) { url, _ in
            guard let url = url else {
                // certaines applis ne donnent qu'une image en mémoire
                p.loadItem(forTypeIdentifier: choisi, options: nil) { obj, _ in
                    if let img = obj as? UIImage, let d = img.jpegData(compressionQuality: 0.9) {
                        fini(self.ecrire(d, nom: "photo-\(Int(Date().timeIntervalSince1970)).jpg"))
                    } else if let d = obj as? Data {
                        let ext = UTType(choisi)?.preferredFilenameExtension ?? "bin"
                        fini(self.ecrire(d, nom: (p.suggestedName ?? "fichier") + "." + ext))
                    } else { fini(nil) }
                }
                return
            }
            var nom = p.suggestedName.map { n -> String in
                let ext = url.pathExtension
                return (n as NSString).pathExtension.isEmpty && !ext.isEmpty ? n + "." + ext : n
            } ?? url.lastPathComponent
            if let t = UTType(choisi), t.conforms(to: .heic) || t.conforms(to: .heif),
               let img = UIImage(contentsOfFile: url.path), let d = img.jpegData(compressionQuality: 0.9) {
                nom = (nom as NSString).deletingPathExtension + ".jpg"
                fini(self.ecrire(d, nom: nom))
                return
            }
            fini(self.copier(url, nom: nom))
        }
    }

    private func mime(_ nom: String) -> String {
        UTType(filenameExtension: (nom as NSString).pathExtension)?.preferredMIMEType ?? "application/octet-stream"
    }
    private func copier(_ u: URL, nom: String) -> Element? {
        let dest = dossierTemp.appendingPathComponent(UUID().uuidString + "-" + nom)
        do { try FileManager.default.copyItem(at: u, to: dest) } catch { return nil }
        return .fichier(dest, nom, mime(nom))
    }
    private func ecrire(_ d: Data, nom: String) -> Element? {
        let dest = dossierTemp.appendingPathComponent(UUID().uuidString + "-" + nom)
        do { try d.write(to: dest) } catch { return nil }
        return .fichier(dest, nom, mime(nom))
    }

    private func majResume() {
        let nbF = elements.filter { if case .fichier = $0 { return true }; return false }.count
        let nbT = elements.count - nbF
        if elements.isEmpty {
            detail.text = "Rien à envoyer dans ce partage."
            envoyer.isEnabled = false
            return
        }
        var parties: [String] = []
        if nbF > 0 { parties.append("\(nbF) fichier\(nbF > 1 ? "s" : "")") }
        if nbT > 0 { parties.append(nbT > 1 ? "\(nbT) textes" : "1 texte ou lien") }
        let premier: String
        switch elements[0] { case .fichier(_, let n, _): premier = n; case .texte(let t): premier = String(t.prefix(60)) }
        detail.text = parties.joined(separator: " et ") + " → PC\n« \(premier) »" + (elements.count > 1 ? " …" : "")
        envoyer.isEnabled = true
        if lireCle() == nil && !adresseLocale() { montrerReglages() }
    }

    private func adresseLocale() -> Bool {
        adresse.range(of: #"^https?://(192\.168|10\.|172\.(1[6-9]|2\d|3[01])\.|localhost|127\.)"#, options: .regularExpression) != nil
    }

    // MARK: - envoi
    @objc private func toucheEnvoyer() {
        guard !envoiEnCours, !elements.isEmpty else { return }
        guard lireCle() != nil || adresseLocale() else { montrerReglages(); return }
        envoiEnCours = true
        envoyer.isEnabled = false
        reglages.isEnabled = false
        barre.isHidden = false
        barre.progress = 0
        envoyerSuivant(0, erreurs: 0)
    }

    private func envoyerSuivant(_ i: Int, erreurs: Int) {
        if i >= elements.count {
            envoiEnCours = false
            if erreurs == 0 {
                detail.text = "✅ Envoyé au PC !"
                barre.progress = 1
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.9) { self.terminer() }
            } else {
                detail.text = "⚠️ \(erreurs) envoi\(erreurs > 1 ? "s ont" : " a") échoué. " + (detail.text?.components(separatedBy: "\n").last ?? "")
                envoyer.setTitle("Réessayer", for: .normal)
                envoyer.isEnabled = true
                reglages.isEnabled = true
            }
            return
        }
        guard let base = URL(string: adresse.trimmingCharacters(in: CharacterSet(charactersIn: "/ ")) + "/api/send") else {
            detail.text = "Adresse du PC invalide."; envoiEnCours = false; reglages.isEnabled = true; return
        }
        var req = URLRequest(url: base)
        req.httpMethod = "POST"
        req.timeoutInterval = 120
        req.setValue(lireCle() ?? "", forHTTPHeaderField: "X-Cle")
        req.setValue(appareil.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "iPhone", forHTTPHeaderField: "X-De")
        req.setValue("PC", forHTTPHeaderField: "X-Pour")
        let suivant: (Bool, String?) -> Void = { ok, msg in
            DispatchQueue.main.async {
                if !ok { self.detail.text = "Envoi \(i + 1)/\(self.elements.count)\n" + (msg ?? "Erreur") }
                self.envoyerSuivant(i + 1, erreurs: erreurs + (ok ? 0 : 1))
            }
        }
        let delegue = Progression { p in DispatchQueue.main.async { self.barre.progress = (Float(i) + Float(p)) / Float(self.elements.count) } }
        let s = URLSession(configuration: .default, delegate: delegue, delegateQueue: nil)
        session = s
        let fin: (Data?, URLResponse?, Error?) -> Void = { _, rep, err in
            if let err = err { suivant(false, "PC injoignable : allumé ? serveur lancé ? (\(err.localizedDescription))"); return }
            let code = (rep as? HTTPURLResponse)?.statusCode ?? 0
            suivant(code == 200, code == 401 ? "Clé refusée : vérifie la clé du PC (⚙️)." : code == 413 ? "Fichier trop gros." : "Erreur \(code)")
        }
        switch elements[i] {
        case .texte(let t):
            req.setValue("text/plain; charset=utf-8", forHTTPHeaderField: "Content-Type")
            detail.text = "Envoi du texte…"
            s.uploadTask(with: req, from: Data(t.utf8), completionHandler: fin).resume()
        case .fichier(let u, let nom, let type):
            let taille = (try? FileManager.default.attributesOfItem(atPath: u.path)[.size] as? Int) ?? 0
            if taille > 100 * 1_048_576 && adresse.hasPrefix("https") {
                suivant(false, "« \(nom) » fait plus de 100 Mo : envoie-le depuis Jarvis sur le Wi-Fi de la maison."); return
            }
            req.setValue(type, forHTTPHeaderField: "Content-Type")
            req.setValue(nom.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "fichier", forHTTPHeaderField: "X-Nom")
            detail.text = "Envoi \(i + 1)/\(elements.count) · \(nom)"
            s.uploadTask(with: req, fromFile: u, completionHandler: fin).resume()
        }
    }

    @objc private func toucheAnnuler() {
        session?.invalidateAndCancel()
        nettoyer()
        extensionContext?.cancelRequest(withError: NSError(domain: "Partage", code: 0))
    }
    private func terminer() {
        nettoyer()
        extensionContext?.completeRequest(returningItems: nil)
    }
    private func nettoyer() { try? FileManager.default.removeItem(at: dossierTemp) }

    // MARK: - réglages (adresse, clé, nom de l'iPhone)
    @objc private func montrerReglages() {
        let a = UIAlertController(title: "Ton PC (Transfert Express)",
                                  message: "Les mêmes réglages que dans Jarvis › Réglages › Transfert. La clé est affichée au lancement du serveur sur le PC.",
                                  preferredStyle: .alert)
        a.addTextField { $0.text = self.adresse; $0.placeholder = "Adresse du PC"; $0.keyboardType = .URL; $0.autocapitalizationType = .none; $0.autocorrectionType = .no }
        a.addTextField { $0.placeholder = self.lireCle() == nil ? "Clé secrète" : "Clé secrète (déjà enregistrée)"; $0.isSecureTextEntry = true }
        a.addTextField { $0.text = self.appareil; $0.placeholder = "Nom de cet iPhone" }
        a.addAction(UIAlertAction(title: "Annuler", style: .cancel))
        a.addAction(UIAlertAction(title: "Enregistrer", style: .default) { _ in
            let f = a.textFields ?? []
            if let ad = f[0].text?.trimmingCharacters(in: .whitespaces), !ad.isEmpty { self.defauts.set(ad, forKey: "adresse") }
            if let c = f[1].text?.trimmingCharacters(in: .whitespaces), !c.isEmpty { self.ecrireCle(c) }
            if let n = f[2].text?.trimmingCharacters(in: .whitespaces), !n.isEmpty { self.defauts.set(n, forKey: "appareil") }
        })
        present(a, animated: true)
    }
}

/// suit la progression d'un envoi
private final class Progression: NSObject, URLSessionTaskDelegate {
    let maj: (Double) -> Void
    init(_ maj: @escaping (Double) -> Void) { self.maj = maj }
    func urlSession(_ session: URLSession, task: URLSessionTask, didSendBodyData bytesSent: Int64, totalBytesSent: Int64, totalBytesExpectedToSend: Int64) {
        if totalBytesExpectedToSend > 0 { maj(Double(totalBytesSent) / Double(totalBytesExpectedToSend)) }
    }
}
