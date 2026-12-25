import Foundation
import UIKit
import Capacitor
import VisionKit
import Vision
import PDFKit
import QuickLook
import CoreText
import CoreImage
import CoreImage.CIFilterBuiltins

/// Jarvis — Documents : scanner (VisionKit), lecture du texte sur l'iPhone (Vision), création / compression de PDF,
/// miniatures, et lecteur QuickLook (zoom, surligner, écrire, signer) — sans Internet ni abonnement.
@objc(DocumentsPlugin)
public class DocumentsPlugin: CAPPlugin, CAPBridgedPlugin, VNDocumentCameraViewControllerDelegate,
                              QLPreviewControllerDataSource, QLPreviewControllerDelegate {
    public let identifier = "DocumentsPlugin"
    public let jsName = "Documents"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "disponible", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scanner", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "lireTexte", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "creerPdf", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "compresserPdf", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "texteDuPdf", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "miniature", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ouvrir", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "lecteur", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "vraiPdf", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "lignesTexte", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "htmlEnPdf", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pdfMemePage", returnType: CAPPluginReturnPromise)
    ]

    private var appelScan: CAPPluginCall?
    private var appelApercu: CAPPluginCall?
    private var urlApercu: URL?
    private var apercuModifie = false

    // MARK: - outils
    private func url(_ s: String?) -> URL? {
        guard let s = s, !s.isEmpty else { return nil }
        if s.hasPrefix("file://") { return URL(string: s) ?? URL(fileURLWithPath: String(s.dropFirst(7))) }
        if s.hasPrefix("capacitor://") || s.hasPrefix("http") {
            if let r = s.range(of: "/_capacitor_file_") { return URL(fileURLWithPath: String(s[r.upperBound...]).removingPercentEncoding ?? "") }
            return nil
        }
        return URL(fileURLWithPath: s)
    }

    private func dossierTemp() -> URL {
        let d = FileManager.default.temporaryDirectory.appendingPathComponent("jarvis-scan", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }

    private func redimensionner(_ img: UIImage, maxPx: CGFloat) -> UIImage {
        let w = img.size.width * img.scale, h = img.size.height * img.scale
        let m = max(w, h)
        let r = (maxPx > 0 && m > maxPx) ? maxPx / m : 1
        let taille = CGSize(width: floor(w * r), height: floor(h * r))
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        return UIGraphicsImageRenderer(size: taille, format: format).image { _ in
            UIColor.white.setFill()
            UIRectFill(CGRect(origin: .zero, size: taille))
            img.draw(in: CGRect(origin: .zero, size: taille))
        }
    }

    private func gris(_ img: UIImage) -> UIImage {
        guard let ci = CIImage(image: img), let f = CIFilter(name: "CIPhotoEffectMono") else { return img }
        f.setValue(ci, forKey: kCIInputImageKey)
        guard let out = f.outputImage, let cg = CIContext().createCGImage(out, from: out.extent) else { return img }
        return UIImage(cgImage: cg)
    }

    /// Lignes de texte (coordonnées normalisées, origine en bas à gauche) d'une image.
    private func ocr(_ img: UIImage) -> [(String, CGRect)] {
        guard let cg = img.cgImage else { return [] }
        let req = VNRecognizeTextRequest()
        req.recognitionLevel = .accurate
        req.usesLanguageCorrection = true
        req.recognitionLanguages = ["fr-FR", "en-US"]
        let h = VNImageRequestHandler(cgImage: cg, options: [:])
        try? h.perform([req])
        return (req.results ?? []).compactMap { o in
            guard let c = o.topCandidates(1).first else { return nil }
            return (c.string, o.boundingBox)
        }
    }

    /// texte reconnu mot par mot (pour une couche de texte précise : sélection, recherche et surlignage au bon endroit)
    private func ocrMots(_ img: UIImage) -> [(String, CGRect)] {
        guard let cg = img.cgImage else { return [] }
        let req = VNRecognizeTextRequest()
        req.recognitionLevel = .accurate
        req.usesLanguageCorrection = true
        req.recognitionLanguages = ["fr-FR", "en-US"]
        try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([req])
        var mots: [(String, CGRect)] = []
        for o in req.results ?? [] {
            guard let c = o.topCandidates(1).first else { continue }
            let texte = c.string
            var debut = texte.startIndex
            var ajoute = false
            while debut < texte.endIndex {
                while debut < texte.endIndex, texte[debut] == " " { debut = texte.index(after: debut) }
                if debut >= texte.endIndex { break }
                var fin = debut
                while fin < texte.endIndex, texte[fin] != " " { fin = texte.index(after: fin) }
                if let b = try? c.boundingBox(for: debut..<fin)?.boundingBox, b.width > 0, b.height > 0 {
                    mots.append((String(texte[debut..<fin]), b)); ajoute = true
                }
                debut = fin
            }
            if !ajoute { mots.append((texte, o.boundingBox)) }
        }
        return mots
    }

    private func texteOrdonne(_ lignes: [(String, CGRect)]) -> String {
        // de haut en bas, puis de gauche à droite ; une ligne vide quand l'écart vertical est grand (paragraphe)
        let tri = lignes.sorted { a, b in
            abs(a.1.midY - b.1.midY) > min(a.1.height, b.1.height) * 0.5 ? a.1.midY > b.1.midY : a.1.minX < b.1.minX
        }
        var out = ""
        var precedent: CGRect?
        for (t, r) in tri {
            if let p = precedent {
                let ecart = p.minY - r.maxY
                out += ecart > r.height * 1.2 ? "\n\n" : (abs(p.midY - r.midY) < r.height * 0.5 ? " " : "\n")
            }
            out += t
            precedent = r
        }
        return out
    }

    /// Construit un PDF à partir d'images ; avec texte = true, ajoute une couche de texte invisible (PDF « cherchable »).
    private func ecrirePdf(_ images: [UIImage], vers sortie: URL, qualite: CGFloat, maxPx: CGFloat, texte: Bool, noirBlanc: Bool) throws -> Int {
        let largeurPage: CGFloat = 595.2   // A4 en points
        var pagesTexte = 0
        let premiere = images.first.map { CGSize(width: largeurPage, height: largeurPage * $0.size.height / max($0.size.width, 1)) }
            ?? CGSize(width: 595.2, height: 841.8)
        let rendu = UIGraphicsPDFRenderer(bounds: CGRect(origin: .zero, size: premiere))
        try FileManager.default.createDirectory(at: sortie.deletingLastPathComponent(), withIntermediateDirectories: true)
        try rendu.writePDF(to: sortie) { ctx in
            for brute in images {
                autoreleasepool {
                    var img = redimensionner(brute, maxPx: maxPx)
                    if noirBlanc { img = gris(img) }
                    let jpeg = img.jpegData(compressionQuality: qualite) ?? Data()
                    let compressee = UIImage(data: jpeg) ?? img
                    let page = CGRect(x: 0, y: 0, width: largeurPage, height: largeurPage * img.size.height / max(img.size.width, 1))
                    ctx.beginPage(withBounds: page, pageInfo: [:])
                    compressee.draw(in: page)
                    guard texte else { return }
                    let lignes = ocrMots(img)
                    if !lignes.isEmpty { pagesTexte += 1 }
                    let cg = ctx.cgContext
                    cg.saveGState()
                    cg.translateBy(x: 0, y: page.height)
                    cg.scaleBy(x: 1, y: -1)
                    cg.setTextDrawingMode(.invisible)
                    for (t, r) in lignes {
                        let boite = CGRect(x: r.minX * page.width, y: r.minY * page.height, width: r.width * page.width, height: r.height * page.height)
                        let police = CTFontCreateWithName("Helvetica" as CFString, max(boite.height * 0.85, 2), nil)
                        let ligne = CTLineCreateWithAttributedString(NSAttributedString(string: t + " ", attributes: [.font: police]))
                        let largeur = CGFloat(CTLineGetTypographicBounds(ligne, nil, nil, nil))
                        cg.textMatrix = CGAffineTransform(scaleX: largeur > 0 ? boite.width / largeur : 1, y: 1)
                        cg.textPosition = CGPoint(x: boite.minX, y: boite.minY + boite.height * 0.15)
                        CTLineDraw(ligne, cg)
                    }
                    cg.restoreGState()
                }
            }
        }
        return pagesTexte
    }

    private func taille(_ u: URL) -> Int {
        (try? FileManager.default.attributesOfItem(atPath: u.path)[.size] as? Int) ?? 0
    }

    // MARK: - méthodes appelées par Jarvis
    @objc func disponible(_ call: CAPPluginCall) {
        call.resolve(["scanner": VNDocumentCameraViewController.isSupported, "ocr": true])
    }

    @objc func scanner(_ call: CAPPluginCall) {
        guard VNDocumentCameraViewController.isSupported else { call.reject("Le scanner n'est pas disponible sur cet appareil", "INDISPONIBLE"); return }
        DispatchQueue.main.async {
            self.appelScan = call
            let vc = VNDocumentCameraViewController()
            vc.delegate = self
            self.bridge?.viewController?.present(vc, animated: true)
        }
    }

    public func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan) {
        let dossier = dossierTemp()
        let lot = UUID().uuidString.prefix(8)
        var pages: [String] = []
        for i in 0..<scan.pageCount {
            let img = redimensionner(scan.imageOfPage(at: i), maxPx: 2600)
            let u = dossier.appendingPathComponent("\(lot)-\(i + 1).jpg")
            if let d = img.jpegData(compressionQuality: 0.92), (try? d.write(to: u)) != nil { pages.append(u.absoluteString) }
        }
        controller.dismiss(animated: true) {
            self.appelScan?.resolve(["pages": pages, "titre": scan.title])
            self.appelScan = nil
        }
    }

    public func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
        controller.dismiss(animated: true) { self.appelScan?.reject("Annulé", "ANNULE"); self.appelScan = nil }
    }

    public func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFailWithError error: Error) {
        controller.dismiss(animated: true) { self.appelScan?.reject(error.localizedDescription, "ERREUR"); self.appelScan = nil }
    }

    @objc func lireTexte(_ call: CAPPluginCall) {
        let chemins = call.getArray("chemins", String.self) ?? []
        DispatchQueue.global(qos: .userInitiated).async {
            var pages: [String] = []
            for c in chemins {
                guard let u = self.url(c), let img = UIImage(contentsOfFile: u.path) else { pages.append(""); continue }
                pages.append(self.texteOrdonne(self.ocr(img)))
            }
            call.resolve(["pages": pages])
        }
    }

    @objc func creerPdf(_ call: CAPPluginCall) {
        let chemins = call.getArray("images", String.self) ?? []
        guard let sortie = url(call.getString("sortie")), !chemins.isEmpty else { call.reject("Paramètres manquants"); return }
        let qualite = CGFloat(call.getDouble("qualite") ?? 0.7)
        let maxPx = CGFloat(call.getDouble("maxPx") ?? 1800)
        let texte = call.getBool("texte") ?? true
        let nb = call.getBool("noirBlanc") ?? false
        DispatchQueue.global(qos: .userInitiated).async {
            let images = chemins.compactMap { self.url($0) }.compactMap { UIImage(contentsOfFile: $0.path) }
            guard !images.isEmpty else { call.reject("Images illisibles"); return }
            do {
                let avecTexte = try self.ecrirePdf(images, vers: sortie, qualite: qualite, maxPx: maxPx, texte: texte, noirBlanc: nb)
                call.resolve(["chemin": sortie.absoluteString, "octets": self.taille(sortie), "pages": images.count, "pagesTexte": avecTexte])
            } catch { call.reject("PDF impossible : \(error.localizedDescription)") }
        }
    }

    /// Compression d'un PDF : chaque page est redessinée en image plus légère (+ texte invisible pour garder la recherche).
    @objc func compresserPdf(_ call: CAPPluginCall) {
        guard let src = url(call.getString("chemin")), let sortie = url(call.getString("sortie")) else { call.reject("Paramètres manquants"); return }
        let qualite = CGFloat(call.getDouble("qualite") ?? 0.6)
        let maxPx = CGFloat(call.getDouble("maxPx") ?? 1600)
        let nb = call.getBool("noirBlanc") ?? false
        DispatchQueue.global(qos: .userInitiated).async {
            guard let doc = PDFDocument(url: src) else { call.reject("PDF illisible"); return }
            if doc.isLocked { call.reject("Ce PDF est protégé par un mot de passe"); return }
            var images: [UIImage] = []
            for i in 0..<doc.pageCount {
                guard let p = doc.page(at: i) else { continue }
                let b = p.bounds(for: .mediaBox)
                let echelle = maxPx / max(b.width, b.height, 1)
                images.append(p.thumbnail(of: CGSize(width: b.width * echelle, height: b.height * echelle), for: .mediaBox))
            }
            let avant = self.taille(src)
            do {
                _ = try self.ecrirePdf(images, vers: sortie, qualite: qualite, maxPx: maxPx, texte: true, noirBlanc: nb)
                call.resolve(["chemin": sortie.absoluteString, "avant": avant, "apres": self.taille(sortie), "pages": images.count])
            } catch { call.reject("Compression impossible : \(error.localizedDescription)") }
        }
    }

    @objc func texteDuPdf(_ call: CAPPluginCall) {
        guard let u = url(call.getString("chemin")), let doc = PDFDocument(url: u) else { call.reject("PDF illisible"); return }
        call.resolve(["texte": String((doc.string ?? "").prefix(20000)), "pages": doc.pageCount, "protege": doc.isLocked])
    }

    @objc func miniature(_ call: CAPPluginCall) {
        guard let u = url(call.getString("chemin")) else { call.reject("Chemin manquant"); return }
        let cote = CGFloat(call.getDouble("taille") ?? 240)
        DispatchQueue.global(qos: .utility).async {
            var img: UIImage?
            if u.pathExtension.lowercased() == "pdf", let doc = PDFDocument(url: u), let p = doc.page(at: 0) {
                img = p.thumbnail(of: CGSize(width: cote, height: cote * 1.4), for: .mediaBox)
            } else if let i = UIImage(contentsOfFile: u.path) {
                img = self.redimensionner(i, maxPx: cote * 1.4)
            }
            guard let im = img, let d = im.jpegData(compressionQuality: 0.7) else { call.resolve(["image": ""]); return }
            call.resolve(["image": "data:image/jpeg;base64," + d.base64EncodedString()])
        }
    }

    // MARK: - lecteur QuickLook (zoom, annotations, signature)
    @objc func ouvrir(_ call: CAPPluginCall) {
        guard let u = url(call.getString("chemin")), FileManager.default.fileExists(atPath: u.path) else { call.reject("Fichier introuvable"); return }
        DispatchQueue.main.async {
            self.appelApercu = call
            self.urlApercu = u
            self.apercuModifie = false
            let ql = QLPreviewController()
            ql.dataSource = self
            ql.delegate = self
            self.bridge?.viewController?.present(ql, animated: true)
        }
    }

    // MARK: - « PDF en vrai » : une photo de document devient un vrai scan
    /// page détectée et redressée, fond blanchi et texte net, sur une page A4, avec le texte sélectionnable et un titre
    @objc func vraiPdf(_ call: CAPPluginCall) {
        guard let source = url(call.getString("source")), let sortie = url(call.getString("sortie")) else { call.reject("Paramètres manquants"); return }
        let qualite = CGFloat(call.getDouble("qualite") ?? 0.72)
        DispatchQueue.global(qos: .userInitiated).async {
            var images: [UIImage] = []
            if source.pathExtension.lowercased() == "pdf" {
                guard let d = PDFDocument(url: source) else { call.reject("PDF illisible"); return }
                for i in 0..<d.pageCount {
                    guard let pg = d.page(at: i) else { continue }
                    let b = pg.bounds(for: .mediaBox)
                    let echelle = min(3000 / max(b.width, b.height), 4)
                    images.append(pg.thumbnail(of: CGSize(width: b.width * echelle, height: b.height * echelle), for: .mediaBox))
                }
            } else if let img = UIImage(contentsOfFile: source.path) {
                images = [img]
            }
            guard !images.isEmpty else { call.reject("Image illisible"); return }
            var pagesRedressees = 0
            let propres: [UIImage] = images.map { brute in
                autoreleasepool {
                    let (img, ok) = self.redresser(brute)
                    if ok { pagesRedressees += 1 }
                    return self.nettoyer(img)
                }
            }
            // titre : la ligne écrite le plus gros (souvent le titre de l'article)
            var titre = call.getString("titre") ?? ""
            let lignes = self.ocr(propres[0])
            if let gros = lignes.filter({ $0.0.count >= 6 }).max(by: { $0.1.height < $1.1.height }) {
                titre = gros.0.trimmingCharacters(in: .whitespacesAndNewlines)
            }
            do {
                let nb = try self.ecrireA4(propres, vers: sortie, qualite: qualite, titre: titre)
                call.resolve(["chemin": sortie.absoluteString, "octets": self.taille(sortie), "pages": propres.count,
                              "pagesTexte": nb, "redressees": pagesRedressees, "titre": titre])
            } catch {
                call.reject("Écriture du PDF impossible : \(error.localizedDescription)")
            }
        }
    }

    /// lit le texte d'une photo ou d'un PDF scanné, ligne par ligne avec sa place (page redressée d'abord)
    @objc func lignesTexte(_ call: CAPPluginCall) {
        guard let source = url(call.getString("source")) else { call.reject("Paramètres manquants"); return }
        DispatchQueue.global(qos: .userInitiated).async {
            var images: [UIImage] = []
            if source.pathExtension.lowercased() == "pdf" {
                guard let d = PDFDocument(url: source) else { call.reject("PDF illisible"); return }
                for i in 0..<min(d.pageCount, 30) {
                    guard let pg = d.page(at: i) else { continue }
                    let b = pg.bounds(for: .mediaBox)
                    let e = min(3200 / max(b.width, b.height), 5)
                    images.append(pg.thumbnail(of: CGSize(width: b.width * e, height: b.height * e), for: .mediaBox))
                }
            } else if let img = UIImage(contentsOfFile: source.path) { images = [img] }
            guard !images.isEmpty else { call.reject("Image illisible"); return }
            var pages: [[String: Any]] = []
            for brute in images {
                autoreleasepool {
                    let img = self.nettoyer(self.redresser(brute).0)
                    guard let cg = img.cgImage else { return }
                    let req = VNRecognizeTextRequest()
                    req.recognitionLevel = .accurate
                    req.usesLanguageCorrection = true
                    req.recognitionLanguages = ["fr-FR", "en-US"]
                    try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([req])
                    let lignes: [[String: Any]] = (req.results ?? []).compactMap { o in
                        guard let c = o.topCandidates(1).first else { return nil }
                        let r = o.boundingBox
                        return ["t": c.string, "x": r.minX, "y": 1 - r.maxY, "w": r.width, "h": r.height, "c": c.confidence]
                    }
                    pages.append(["lignes": lignes, "ratio": img.size.width / max(img.size.height, 1)])
                }
            }
            call.resolve(["pages": pages])
        }
    }

    // MARK: - « PDF en vrai » avec la même mise en page : vrai texte placé comme sur la feuille, photos remises à leur place
    private struct LigneMP { var t: String; var x: CGFloat; var y: CGFloat; var w: CGFloat; var h: CGFloat; var c: Float }

    private func lettresMP(_ s: String) -> Int { s.unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) }.count }

    private func lignesMP(_ cg: CGImage) -> [LigneMP] {
        let req = VNRecognizeTextRequest()
        req.recognitionLevel = .accurate
        req.usesLanguageCorrection = true
        req.recognitionLanguages = ["fr-FR", "en-US"]
        try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([req])
        return (req.results ?? []).compactMap { o in
            guard let c = o.topCandidates(1).first else { return nil }
            let r = o.boundingBox
            return LigneMP(t: c.string.trimmingCharacters(in: .whitespaces), x: r.minX, y: 1 - r.maxY, w: r.width, h: r.height, c: c.confidence)
        }
    }

    /// image en pixels RGBA (rangée du haut en premier), réduite à `largeur`
    private func pixelsMP(_ cg: CGImage, largeur: Int) -> (d: [UInt8], w: Int, h: Int) {
        let w = largeur, h = max(1, Int(CGFloat(cg.height) * CGFloat(w) / CGFloat(cg.width)))
        var d = [UInt8](repeating: 255, count: w * h * 4)
        d.withUnsafeMutableBytes { p in
            if let ctx = CGContext(data: p.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                                   space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) {
                ctx.interpolationQuality = .medium
                ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
            }
        }
        return (d, w, h)
    }

    /// repère les photos de la page : grandes zones encrées sans texte (grille de 100 cases de large)
    private func photosMP(_ px: (d: [UInt8], w: Int, h: Int), _ lignes: [LigneMP]) -> [CGRect] {
        let GW = 100, cp = max(1, px.w / GW), GH = max(1, px.h / cp)
        var lum = [Float](repeating: 1, count: px.w * px.h)
        for i in 0..<(px.w * px.h) {
            lum[i] = (0.299 * Float(px.d[i * 4]) + 0.587 * Float(px.d[i * 4 + 1]) + 0.114 * Float(px.d[i * 4 + 2])) / 255
        }
        var ech = stride(from: 0, to: lum.count, by: 7).map { lum[$0] }
        ech.sort()
        let blanc = max(ech.isEmpty ? 1 : ech[Int(Double(ech.count - 1) * 0.9)], 0.3)
        var encre = [Bool](repeating: false, count: GW * GH)
        for gy in 0..<GH { for gx in 0..<GW {
            var s: Float = 0, n: Float = 0
            for yy in (gy * cp)..<min(px.h, gy * cp + cp) { for xx in (gx * cp)..<min(px.w, gx * cp + cp) { s += lum[yy * px.w + xx]; n += 1 } }
            encre[gy * GW + gx] = n > 0 && min(1, s / n / blanc) < 0.9
        } }
        let sures = lignes.filter { lettresMP($0.t) >= 4 && $0.c >= 0.3 }
        guard !sures.isEmpty else { return [] }
        var texte = [Bool](repeating: false, count: GW * GH)
        for l in sures {
            let m = l.h * 0.35
            let x0 = max(0, Int((l.x - m) * CGFloat(GW))), x1 = min(GW, Int(ceil((l.x + l.w + m) * CGFloat(GW))))
            let y0 = max(0, Int((l.y - m) * CGFloat(GH))), y1 = min(GH, Int(ceil((l.y + l.h + m) * CGFloat(GH))))
            if x0 < x1 && y0 < y1 { for y in y0..<y1 { for x in x0..<x1 { texte[y * GW + x] = true } } }
        }
        let cx0 = Int((sures.map { $0.x }.min() ?? 0) * CGFloat(GW)), cx1 = Int(ceil((sures.map { $0.x + $0.w }.max() ?? 1) * CGFloat(GW)))
        let cy0 = Int((sures.map { $0.y }.min() ?? 0) * CGFloat(GH)), cy1 = Int(ceil((sures.map { $0.y + $0.h }.max() ?? 1) * CGFloat(GH)))
        func dil(_ a: [Bool], _ n: Int) -> [Bool] {
            var b = [Bool](repeating: false, count: a.count)
            for y in 0..<GH { for x in 0..<GW where a[y * GW + x] {
                for yy in max(0, y - n)...min(GH - 1, y + n) { for xx in max(0, x - n)...min(GW - 1, x + n) { b[yy * GW + xx] = true } }
            } }
            return b
        }
        func ero(_ a: [Bool], _ n: Int) -> [Bool] { dil(a.map { !$0 }, n).map { !$0 } }
        var pic = [Bool](repeating: false, count: GW * GH)
        for y in max(0, cy0)..<min(GH, max(cy0 + 1, cy1)) { for x in max(0, cx0)..<min(GW, max(cx0 + 1, cx1)) {
            let i = y * GW + x; pic[i] = !texte[i] && encre[i]
        } }
        var ferme = ero(dil(pic, 2), 2)
        for i in 0..<ferme.count where texte[i] { ferme[i] = false }
        let pic2 = dil(ero(ferme, 2), 2)
        let pink = (0..<(GW * GH)).map { encre[$0] && !texte[$0] }
        func part(_ x0: Int, _ y0: Int, _ x1: Int, _ y1: Int) -> Float {
            guard x1 > x0 && y1 > y0 else { return 0 }
            var n = 0
            for y in y0..<y1 { for x in x0..<x1 where pink[y * GW + x] { n += 1 } }
            return Float(n) / Float((x1 - x0) * (y1 - y0))
        }
        func couper(_ a0: Int, _ b0: Int, _ a1: Int, _ b1: Int, _ prof: Int) -> [(Int, Int, Int, Int)] {
            var x0 = a0, y0 = b0, x1 = a1, y1 = b1
            while x1 > x0 && part(x0, y0, x0 + 1, y1) < 0.15 { x0 += 1 }
            while x1 > x0 && part(x1 - 1, y0, x1, y1) < 0.15 { x1 -= 1 }
            while y1 > y0 && part(x0, y0, x1, y0 + 1) < 0.15 { y0 += 1 }
            while y1 > y0 && part(x0, y1 - 1, x1, y1) < 0.15 { y1 -= 1 }
            if x1 - x0 < 5 || y1 - y0 < 5 { return [] }
            if prof < 6 {
                for x in (x0 + 1)..<(x1 - 1) where part(x, y0, x + 1, y1) < 0.08 { return couper(x0, y0, x, y1, prof + 1) + couper(x + 1, y0, x1, y1, prof + 1) }
                for y in (y0 + 1)..<(y1 - 1) where part(x0, y, x1, y + 1) < 0.08 { return couper(x0, y0, x1, y, prof + 1) + couper(x0, y + 1, x1, y1, prof + 1) }
            }
            if part(x0, y0, x1, y1) < 0.3 || (x1 - x0) * (y1 - y0) < 30 { return [] }
            return [(x0, y0, x1, y1)]
        }
        var vu = [Bool](repeating: false, count: GW * GH)
        var res: [CGRect] = []
        for y in 0..<GH { for x in 0..<GW where pic2[y * GW + x] && !vu[y * GW + x] {
            var pile = [(y, x)]; vu[y * GW + x] = true
            var n = 0, mx = x, Mx = x, my = y, My = y
            while let pt = pile.popLast() {
                let (cy, cx) = pt
                n += 1; mx = min(mx, cx); Mx = max(Mx, cx); my = min(my, cy); My = max(My, cy)
                for (ny, nx) in [(cy + 1, cx), (cy - 1, cx), (cy, cx + 1), (cy, cx - 1)] where ny >= 0 && ny < GH && nx >= 0 && nx < GW {
                    let k = ny * GW + nx
                    if pic2[k] && !vu[k] { vu[k] = true; pile.append((ny, nx)) }
                }
            }
            let surf = (Mx - mx + 1) * (My - my + 1)
            var enc = 0
            for yy in my...My { for xx in mx...Mx where encre[yy * GW + xx] { enc += 1 } }
            if n >= 40 && Float(n) / Float(surf) > 0.5 && Float(enc) / Float(surf) >= 0.3 {
                for r in couper(mx, my, Mx + 1, My + 1, 0) {
                    res.append(CGRect(x: CGFloat(r.0) / CGFloat(GW), y: CGFloat(r.1) / CGFloat(GH),
                                      width: CGFloat(r.2 - r.0) / CGFloat(GW), height: CGFloat(r.3 - r.1) / CGFloat(GH)))
                }
            }
        } }
        return res
    }

    /// couleur du texte d'une ligne : ses pixels les plus foncés (noir si ce n'est pas vraiment coloré)
    private func couleurMP(_ px: (d: [UInt8], w: Int, h: Int), _ l: LigneMP) -> CGColor {
        let x0 = max(0, Int(l.x * CGFloat(px.w))), x1 = min(px.w, Int(ceil((l.x + l.w) * CGFloat(px.w))))
        let y0 = max(0, Int(l.y * CGFloat(px.h))), y1 = min(px.h, Int(ceil((l.y + l.h) * CGFloat(px.h))))
        var v: [(Float, Float, Float, Float)] = []
        if x0 < x1 && y0 < y1 { for y in y0..<y1 { for x in x0..<x1 {
            let i = (y * px.w + x) * 4
            let r = Float(px.d[i]) / 255, g = Float(px.d[i + 1]) / 255, b = Float(px.d[i + 2]) / 255
            v.append((0.299 * r + 0.587 * g + 0.114 * b, r, g, b))
        } } }
        let noir = UIColor(white: 0.07, alpha: 1).cgColor
        guard v.count > 4 else { return noir }
        v.sort { $0.0 < $1.0 }
        let sel = v.prefix(max(1, v.count * 15 / 100))
        var r = sel.reduce(Float(0)) { $0 + $1.1 } / Float(sel.count)
        var g = sel.reduce(Float(0)) { $0 + $1.2 } / Float(sel.count)
        var b = sel.reduce(Float(0)) { $0 + $1.3 } / Float(sel.count)
        if max(r, g, b) - min(r, g, b) < 0.15 { return noir }
        let m = (r + g + b) / 3
        if m > 0.5 { r *= 0.5 / m; g *= 0.5 / m; b *= 0.5 / m }
        return UIColor(red: CGFloat(r), green: CGFloat(g), blue: CGFloat(b), alpha: 1).cgColor
    }

    @objc func pdfMemePage(_ call: CAPPluginCall) {
        guard let source = url(call.getString("source")), let sortie = url(call.getString("sortie")) else { call.reject("Paramètres manquants"); return }
        DispatchQueue.global(qos: .userInitiated).async {
            var images: [UIImage] = []
            if source.pathExtension.lowercased() == "pdf" {
                guard let d = PDFDocument(url: source) else { call.reject("PDF illisible"); return }
                for i in 0..<min(d.pageCount, 30) {
                    guard let pg = d.page(at: i) else { continue }
                    let b = pg.bounds(for: .mediaBox)
                    let e = min(3200 / max(b.width, b.height), 5)
                    images.append(pg.thumbnail(of: CGSize(width: b.width * e, height: b.height * e), for: .mediaBox))
                }
            } else if let img = UIImage(contentsOfFile: source.path) { images = [img] }
            guard !images.isEmpty else { call.reject("Image illisible"); return }
            var titre = "", hTitre: CGFloat = 0, nbPhotos = 0, nbLignes = 0
            let format = UIGraphicsPDFRendererFormat()
            let a4 = CGSize(width: 595.28, height: 841.89)
            let rendu = UIGraphicsPDFRenderer(bounds: CGRect(origin: .zero, size: a4), format: format)
            do {
                try FileManager.default.createDirectory(at: sortie.deletingLastPathComponent(), withIntermediateDirectories: true)
                let data = rendu.pdfData { ctx in
                    for brute in images {
                        autoreleasepool {
                            let img = self.nettoyer(self.redresser(brute).0)
                            guard let cg = img.cgImage else { return }
                            let lignes = self.lignesMP(cg)
                            let px = self.pixelsMP(cg, largeur: 1200)
                            let photos = self.photosMP(px, lignes)
                            nbPhotos += photos.count
                            let paysage = img.size.width > img.size.height * 1.1
                            let page = paysage ? CGRect(x: 0, y: 0, width: a4.height, height: a4.width) : CGRect(origin: .zero, size: a4)
                            ctx.beginPage(withBounds: page, pageInfo: [:])
                            UIColor.white.setFill(); UIRectFill(page)
                            let marge: CGFloat = 14, dispo = page.insetBy(dx: marge, dy: marge)
                            let e = min(dispo.width / CGFloat(cg.width), dispo.height / CGFloat(cg.height))
                            let cadre = CGRect(x: dispo.midX - CGFloat(cg.width) * e / 2, y: dispo.midY - CGFloat(cg.height) * e / 2,
                                               width: CGFloat(cg.width) * e, height: CGFloat(cg.height) * e)
                            // les photos, découpées dans la page et remises au même endroit
                            for r in photos {
                                let pr = CGRect(x: r.minX * CGFloat(cg.width), y: r.minY * CGFloat(cg.height),
                                                width: r.width * CGFloat(cg.width), height: r.height * CGFloat(cg.height)).integral
                                guard let morceau = cg.cropping(to: pr) else { continue }
                                let ui = self.redimensionner(UIImage(cgImage: morceau), maxPx: 1400)
                                let jpeg = ui.jpegData(compressionQuality: 0.7) ?? Data()
                                (UIImage(data: jpeg) ?? ui).draw(in: CGRect(x: cadre.minX + r.minX * cadre.width, y: cadre.minY + r.minY * cadre.height,
                                                                           width: r.width * cadre.width, height: r.height * cadre.height))
                            }
                            // le vrai texte, à la même place et à la même taille
                            let dedans: (LigneMP) -> Bool = { l in photos.contains { $0.contains(CGPoint(x: l.x + l.w / 2, y: l.y + l.h / 2)) } }
                            let gardees = lignes.filter { self.lettresMP($0.t) >= 2 && $0.c >= 0.3 && !dedans($0) }
                            let hs = gardees.filter { self.lettresMP($0.t) >= 4 }.map { $0.h }.sorted()
                            let med = hs.isEmpty ? 0.01 : hs[hs.count / 2]
                            let c = ctx.cgContext
                            c.saveGState()
                            c.translateBy(x: 0, y: page.height)
                            c.scaleBy(x: 1, y: -1)
                            c.setTextDrawingMode(.fill)
                            for l in gardees {
                                let gros = l.h > med * 1.5
                                if gros && self.lettresMP(l.t) >= 6 && l.h > hTitre { hTitre = l.h; titre = l.t }
                                let bh = l.h * cadre.height
                                var taille = max(bh * 0.82, 3)
                                let nomPolice = gros ? "Helvetica-Bold" : "TimesNewRomanPSMT"
                                let attrs: (CGFloat) -> NSAttributedString = { t in
                                    NSAttributedString(string: l.t, attributes: [
                                        .font: CTFontCreateWithName(nomPolice as CFString, t, nil),
                                        NSAttributedString.Key(kCTForegroundColorFromContextAttributeName as String): true])
                                }
                                var ligne = CTLineCreateWithAttributedString(attrs(taille))
                                var larg = CGFloat(CTLineGetTypographicBounds(ligne, nil, nil, nil))
                                let boiteL = l.w * cadre.width
                                var sx = larg > 0 ? boiteL / larg : 1
                                if sx < 0.6 {
                                    taille *= sx / 0.6
                                    ligne = CTLineCreateWithAttributedString(attrs(taille))
                                    larg = CGFloat(CTLineGetTypographicBounds(ligne, nil, nil, nil))
                                    sx = larg > 0 ? boiteL / larg : 1
                                }
                                sx = min(max(sx, 0.6), 1.4)
                                c.setFillColor(self.couleurMP(px, l))
                                c.textMatrix = CGAffineTransform(scaleX: sx, y: 1)
                                c.textPosition = CGPoint(x: cadre.minX + l.x * cadre.width,
                                                         y: page.height - (cadre.minY + (l.y + l.h) * cadre.height) + bh * 0.2)
                                CTLineDraw(ligne, c)
                                nbLignes += 1
                            }
                            c.restoreGState()
                        }
                    }
                }
                // titre du document dans les propriétés du PDF
                var final = data
                if !titre.isEmpty, let doc = PDFDocument(data: data) {
                    doc.documentAttributes = [PDFDocumentAttribute.titleAttribute: titre, PDFDocumentAttribute.creatorAttribute: "Jarvis"]
                    if let d2 = doc.dataRepresentation() { final = d2 }
                }
                try final.write(to: sortie, options: .atomic)
                call.resolve(["chemin": sortie.absoluteString, "octets": final.count, "pages": images.count,
                              "photos": nbPhotos, "lignes": nbLignes, "titre": titre])
            } catch {
                call.reject("Écriture du PDF impossible : \(error.localizedDescription)")
            }
        }
    }

    /// met une page HTML en vrai PDF A4 (texte, titres, paragraphes)
    @objc func htmlEnPdf(_ call: CAPPluginCall) {
        guard let html = call.getString("html"), let sortie = url(call.getString("sortie")) else { call.reject("Paramètres manquants"); return }
        let titre = call.getString("titre") ?? ""
        DispatchQueue.main.async {
            let fmt = UIMarkupTextPrintFormatter(markupText: html)
            let r = UIPrintPageRenderer()
            r.addPrintFormatter(fmt, startingAtPageAt: 0)
            let page = CGRect(x: 0, y: 0, width: 595.28, height: 841.89)
            r.setValue(NSValue(cgRect: page), forKey: "paperRect")
            r.setValue(NSValue(cgRect: page.insetBy(dx: 52, dy: 58)), forKey: "printableRect")
            var info: [String: Any] = [kCGPDFContextCreator as String: "Jarvis"]
            if !titre.isEmpty { info[kCGPDFContextTitle as String] = titre }
            let data = NSMutableData()
            UIGraphicsBeginPDFContextToData(data, page, info)
            r.prepare(forDrawingPages: NSRange(location: 0, length: r.numberOfPages))
            let n = r.numberOfPages
            for i in 0..<n {
                UIGraphicsBeginPDFPage()
                r.drawPage(at: i, in: UIGraphicsGetPDFContextBounds())
            }
            UIGraphicsEndPDFContext()
            do {
                try FileManager.default.createDirectory(at: sortie.deletingLastPathComponent(), withIntermediateDirectories: true)
                try data.write(to: sortie, options: .atomic)
                call.resolve(["chemin": sortie.absoluteString, "octets": data.length, "pages": n])
            } catch {
                call.reject("Écriture du PDF impossible : \(error.localizedDescription)")
            }
        }
    }

    /// trouve la feuille dans la photo et la remet bien droite (comme un scanner)
    private func redresser(_ brute: UIImage) -> (UIImage, Bool) {
        let img = redimensionner(brute, maxPx: 3200)
        guard let cg = img.cgImage else { return (img, false) }
        let ci = CIImage(cgImage: cg)
        var obs: VNRectangleObservation?
        if #available(iOS 15.0, *) {
            let r = VNDetectDocumentSegmentationRequest()
            try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([r])
            obs = r.results?.first
        }
        if obs == nil {
            let r = VNDetectRectanglesRequest()
            r.minimumAspectRatio = 0.3
            r.maximumObservations = 1
            r.minimumSize = 0.3
            r.quadratureTolerance = 30
            try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([r])
            obs = r.results?.first
        }
        guard let o = obs, o.confidence > 0.5 else { return (img, false) }
        // on ignore une « feuille » minuscule (mauvaise détection)
        let aire = abs((o.topRight.x - o.topLeft.x) * (o.topLeft.y - o.bottomLeft.y))
        if aire < 0.2 { return (img, false) }
        let w = ci.extent.width, h = ci.extent.height
        let pt = { (p: CGPoint) in CIVector(x: p.x * w, y: p.y * h) }
        let f = CIFilter.perspectiveCorrection()
        f.inputImage = ci
        f.topLeft = pt(o.topLeft).cgPointValue
        f.topRight = pt(o.topRight).cgPointValue
        f.bottomLeft = pt(o.bottomLeft).cgPointValue
        f.bottomRight = pt(o.bottomRight).cgPointValue
        guard let out = f.outputImage, let res = CIContext().createCGImage(out, from: out.extent) else { return (img, false) }
        return (UIImage(cgImage: res), true)
    }

    /// fond blanc, texte net et contrasté (garde les couleurs des photos)
    private func nettoyer(_ img: UIImage) -> UIImage {
        guard let cg = img.cgImage else { return img }
        var ci = CIImage(cgImage: cg)
        if #available(iOS 15.0, *) {
            let d = CIFilter.documentEnhancer()
            d.inputImage = ci
            d.amount = 1.0
            if let o = d.outputImage { ci = o }
        } else {
            let c = CIFilter.colorControls()
            c.inputImage = ci; c.contrast = 1.25; c.brightness = 0.05; c.saturation = 1.0
            if let o = c.outputImage { ci = o }
        }
        let n = CIFilter.sharpenLuminance()
        n.inputImage = ci
        n.sharpness = 0.5
        if let o = n.outputImage { ci = o }
        guard let res = CIContext().createCGImage(ci, from: ci.extent) else { return img }
        return UIImage(cgImage: res)
    }

    /// pages A4 (portrait ou paysage selon l'image), image centrée, couche de texte mot à mot, titre du document
    private func ecrireA4(_ images: [UIImage], vers sortie: URL, qualite: CGFloat, titre: String) throws -> Int {
        let format = UIGraphicsPDFRendererFormat()
        var info: [String: Any] = [kCGPDFContextCreator as String: "Jarvis"]
        if !titre.isEmpty { info[kCGPDFContextTitle as String] = titre }
        format.documentInfo = info
        let a4 = CGSize(width: 595.28, height: 841.89)
        let rendu = UIGraphicsPDFRenderer(bounds: CGRect(origin: .zero, size: a4), format: format)
        var pagesTexte = 0
        try FileManager.default.createDirectory(at: sortie.deletingLastPathComponent(), withIntermediateDirectories: true)
        try rendu.writePDF(to: sortie) { ctx in
            for brute in images {
                autoreleasepool {
                    let img = redimensionner(brute, maxPx: 2600)
                    let paysage = img.size.width > img.size.height * 1.1
                    let page = paysage ? CGRect(x: 0, y: 0, width: a4.height, height: a4.width) : CGRect(origin: .zero, size: a4)
                    ctx.beginPage(withBounds: page, pageInfo: [:])
                    UIColor.white.setFill()
                    UIRectFill(page)
                    let marge: CGFloat = 14
                    let dispo = page.insetBy(dx: marge, dy: marge)
                    let e = min(dispo.width / img.size.width, dispo.height / img.size.height)
                    let cadre = CGRect(x: dispo.midX - img.size.width * e / 2, y: dispo.midY - img.size.height * e / 2,
                                       width: img.size.width * e, height: img.size.height * e)
                    let jpeg = img.jpegData(compressionQuality: qualite) ?? Data()
                    (UIImage(data: jpeg) ?? img).draw(in: cadre)
                    let mots = ocrMots(img)
                    if !mots.isEmpty { pagesTexte += 1 }
                    let cg = ctx.cgContext
                    cg.saveGState()
                    cg.translateBy(x: 0, y: page.height)
                    cg.scaleBy(x: 1, y: -1)
                    cg.setTextDrawingMode(.invisible)
                    let bas = page.height - cadre.maxY   // le cadre, mesuré depuis le bas de la page
                    for (t, r) in mots {
                        let boite = CGRect(x: cadre.minX + r.minX * cadre.width, y: bas + r.minY * cadre.height,
                                           width: r.width * cadre.width, height: r.height * cadre.height)
                        let police = CTFontCreateWithName("Helvetica" as CFString, max(boite.height * 0.85, 2), nil)
                        let ligne = CTLineCreateWithAttributedString(NSAttributedString(string: t + " ", attributes: [.font: police]))
                        let largeur = CGFloat(CTLineGetTypographicBounds(ligne, nil, nil, nil))
                        cg.textMatrix = CGAffineTransform(scaleX: largeur > 0 ? boite.width / largeur : 1, y: 1)
                        cg.textPosition = CGPoint(x: boite.minX, y: boite.minY + boite.height * 0.15)
                        CTLineDraw(ligne, cg)
                    }
                    cg.restoreGState()
                }
            }
        }
        return pagesTexte
    }

    /// vrai lecteur PDF : lire, chercher, surligner, souligner, ajouter du texte, remplir les formulaires, signer
    @objc func lecteur(_ call: CAPPluginCall) {
        guard let u = url(call.getString("chemin")), FileManager.default.fileExists(atPath: u.path) else { call.reject("Fichier introuvable"); return }
        DispatchQueue.main.async {
            guard let doc = PDFDocument(url: u) else { call.reject("PDF illisible"); return }
            let l = LecteurPDF(url: u, document: doc, titre: call.getString("titre") ?? u.deletingPathExtension().lastPathComponent)
            l.fin = { modifie in call.resolve(["modifie": modifie]) }
            let nav = UINavigationController(rootViewController: l)
            nav.modalPresentationStyle = .fullScreen
            self.bridge?.viewController?.present(nav, animated: true)
        }
    }

    public func numberOfPreviewItems(in controller: QLPreviewController) -> Int { urlApercu == nil ? 0 : 1 }

    public func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
        (urlApercu ?? URL(fileURLWithPath: "/")) as NSURL
    }

    public func previewController(_ controller: QLPreviewController, editingModeFor previewItem: QLPreviewItem) -> QLPreviewItemEditingMode {
        .updateContents
    }

    public func previewController(_ controller: QLPreviewController, didUpdateContentsOf previewItem: QLPreviewItem) {
        apercuModifie = true
    }

    public func previewControllerDidDismiss(_ controller: QLPreviewController) {
        appelApercu?.resolve(["modifie": apercuModifie])
        appelApercu = nil
        urlApercu = nil
    }
}


/// Lecteur PDF de Jarvis (PDFKit)
final class LecteurPDF: UIViewController, QLPreviewControllerDataSource, QLPreviewControllerDelegate {
    let url: URL
    var doc: PDFDocument
    let titre: String
    var fin: ((Bool) -> Void)?
    private let vue = PDFView()
    private let miniatures = PDFThumbnailView()
    private let indicateur = UILabel()
    private var hauteurPages: NSLayoutConstraint?
    private var modifie = false
    private var ajouts: [(PDFAnnotation, PDFPage)] = []

    init(url: URL, document: PDFDocument, titre: String) {
        self.url = url; self.doc = document; self.titre = titre
        super.init(nibName: nil, bundle: nil)
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) non utilisé") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        title = titre
        vue.translatesAutoresizingMaskIntoConstraints = false
        vue.document = doc
        vue.autoScales = true
        vue.displayMode = .singlePageContinuous
        vue.displayDirection = .vertical
        vue.backgroundColor = .secondarySystemBackground
        if #available(iOS 16.0, *) { vue.isFindInteractionEnabled = true }
        view.addSubview(vue)

        miniatures.translatesAutoresizingMaskIntoConstraints = false
        miniatures.pdfView = vue
        miniatures.layoutMode = .horizontal
        miniatures.thumbnailSize = CGSize(width: 40, height: 56)
        miniatures.backgroundColor = .systemBackground
        miniatures.isHidden = true
        view.addSubview(miniatures)

        indicateur.translatesAutoresizingMaskIntoConstraints = false
        indicateur.font = .systemFont(ofSize: 13, weight: .semibold)
        indicateur.textColor = .white
        indicateur.backgroundColor = UIColor.black.withAlphaComponent(0.55)
        indicateur.textAlignment = .center
        indicateur.layer.cornerRadius = 10
        indicateur.clipsToBounds = true
        view.addSubview(indicateur)

        let h = miniatures.heightAnchor.constraint(equalToConstant: 0)
        hauteurPages = h
        NSLayoutConstraint.activate([
            h,
            vue.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            vue.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            vue.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            vue.bottomAnchor.constraint(equalTo: miniatures.topAnchor),
            miniatures.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            miniatures.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            miniatures.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),
            indicateur.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            indicateur.bottomAnchor.constraint(equalTo: miniatures.topAnchor, constant: -10),
            indicateur.widthAnchor.constraint(greaterThanOrEqualToConstant: 64),
            indicateur.heightAnchor.constraint(equalToConstant: 24),
        ])

        navigationItem.leftBarButtonItem = UIBarButtonItem(title: "Fermer", style: .done, target: self, action: #selector(fermer))
        var droite: [UIBarButtonItem] = [UIBarButtonItem(barButtonSystemItem: .action, target: self, action: #selector(partager))]
        if #available(iOS 16.0, *) {
            droite.append(UIBarButtonItem(barButtonSystemItem: .search, target: self, action: #selector(chercher)))
        }
        navigationItem.rightBarButtonItems = droite

        let espace = UIBarButtonItem(barButtonSystemItem: .flexibleSpace, target: nil, action: nil)
        toolbarItems = [
            bouton("highlighter", "Surligner", #selector(surligner)), espace,
            bouton("underline", "Souligner", #selector(souligner)), espace,
            bouton("text.bubble", "Texte", #selector(ajouterTexte)), espace,
            bouton("signature", "Signer / dessiner", #selector(dessiner)), espace,
            bouton("arrow.uturn.backward", "Annuler", #selector(annuler)), espace,
            bouton("square.grid.2x2", "Pages", #selector(basculerPages)),
        ]
        navigationController?.isToolbarHidden = false

        NotificationCenter.default.addObserver(self, selector: #selector(pageChangee), name: .PDFViewPageChanged, object: vue)
        pageChangee()
    }

    private func bouton(_ icone: String, _ nom: String, _ action: Selector) -> UIBarButtonItem {
        let b = UIBarButtonItem(image: UIImage(systemName: icone), style: .plain, target: self, action: action)
        b.accessibilityLabel = nom
        return b
    }

    @objc private func pageChangee() {
        guard let p = vue.currentPage else { return }
        indicateur.text = "\(doc.index(for: p) + 1) / \(doc.pageCount)"
    }

    private func message(_ t: String) {
        let a = UIAlertController(title: nil, message: t, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default))
        present(a, animated: true)
    }

    private func marquer(_ type: PDFAnnotationSubtype, couleur: UIColor) {
        guard let sel = vue.currentSelection, !(sel.string ?? "").trimmingCharacters(in: .whitespaces).isEmpty else {
            message("Sélectionne d'abord du texte : appui long sur un mot, puis étire la sélection."); return
        }
        for ligne in sel.selectionsByLine() {
            for page in ligne.pages {
                let a = PDFAnnotation(bounds: ligne.bounds(for: page), forType: type, withProperties: nil)
                a.color = couleur
                page.addAnnotation(a)
                ajouts.append((a, page))
            }
        }
        vue.clearSelection()
        modifie = true
    }
    @objc private func surligner() { marquer(.highlight, couleur: UIColor.systemYellow.withAlphaComponent(0.5)) }
    @objc private func souligner() { marquer(.underline, couleur: .systemRed) }

    @objc private func ajouterTexte() {
        guard let page = vue.currentPage else { return }
        let a = UIAlertController(title: "Ajouter un texte", message: "Il sera placé au milieu de la page affichée.", preferredStyle: .alert)
        a.addTextField { $0.placeholder = "Ton texte"; $0.autocapitalizationType = .sentences }
        a.addAction(UIAlertAction(title: "Annuler", style: .cancel))
        a.addAction(UIAlertAction(title: "Ajouter", style: .default) { [weak self] _ in
            guard let self = self, let t = a.textFields?.first?.text, !t.isEmpty else { return }
            let police = UIFont.systemFont(ofSize: 14)
            let taille = (t as NSString).boundingRect(with: CGSize(width: 260, height: 1000), options: .usesLineFragmentOrigin,
                                                       attributes: [.font: police], context: nil).size
            let boite = page.bounds(for: .cropBox)
            let r = CGRect(x: boite.midX - (taille.width + 12) / 2, y: boite.midY - (taille.height + 8) / 2,
                           width: taille.width + 12, height: taille.height + 8)
            let note = PDFAnnotation(bounds: r, forType: .freeText, withProperties: nil)
            note.contents = t
            note.font = police
            note.fontColor = .black
            note.color = UIColor.systemYellow.withAlphaComponent(0.85)
            page.addAnnotation(note)
            self.ajouts.append((note, page))
            self.modifie = true
        })
        present(a, animated: true)
    }

    @objc private func annuler() {
        guard let (a, p) = ajouts.popLast() else { message("Rien à annuler."); return }
        p.removeAnnotation(a)
        modifie = !ajouts.isEmpty || modifie
    }

    @objc private func basculerPages() {
        let cache = !miniatures.isHidden
        miniatures.isHidden = cache
        hauteurPages?.constant = cache ? 0 : 76
        UIView.animate(withDuration: 0.2) { self.view.layoutIfNeeded() }
    }

    @available(iOS 16.0, *)
    @objc private func chercher() { vue.findInteraction.presentFindNavigator(showingReplace: false) }

    private var aDesFormulaires: Bool {
        for i in 0..<doc.pageCount { if doc.page(at: i)?.annotations.contains(where: { $0.type == "Widget" }) == true { return true } }
        return false
    }

    @discardableResult private func enregistrer() -> Bool {
        guard modifie || aDesFormulaires else { return false }
        let ok = doc.write(to: url)
        if ok { modifie = false; ajouts.removeAll() }
        return ok
    }

    // signature et dessin à main levée : l'outil « Annoter » d'iOS, sur le fichier enregistré
    private var dessinModifie = false
    @objc private func dessiner() {
        enregistrer()
        dessinModifie = false
        let ql = QLPreviewController()
        ql.dataSource = self
        ql.delegate = self
        present(ql, animated: true)
    }
    func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }
    func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem { url as NSURL }
    func previewController(_ controller: QLPreviewController, editingModeFor previewItem: QLPreviewItem) -> QLPreviewItemEditingMode { .updateContents }
    func previewController(_ controller: QLPreviewController, didUpdateContentsOf previewItem: QLPreviewItem) { dessinModifie = true }
    func previewControllerDidDismiss(_ controller: QLPreviewController) {
        guard dessinModifie, let nouveau = PDFDocument(url: url) else { return }
        doc = nouveau
        vue.document = nouveau
        miniatures.pdfView = vue
        dejaModifie = true
        pageChangee()
    }
    private var dejaModifie = false

    @objc private func partager() {
        enregistrer()
        let a = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        a.popoverPresentationController?.barButtonItem = navigationItem.rightBarButtonItems?.first
        present(a, animated: true)
    }

    @objc private func fermer() {
        let avant = modifie || dejaModifie
        let ecrit = enregistrer()
        let rappel = fin
        fin = nil
        dismiss(animated: true) { rappel?(avant || ecrit) }
    }
}
