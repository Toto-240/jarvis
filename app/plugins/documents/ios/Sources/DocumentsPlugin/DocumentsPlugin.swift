import Foundation
import UIKit
import Capacitor
import VisionKit
import Vision
import PDFKit
import QuickLook
import CoreText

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
        CAPPluginMethod(name: "ouvrir", returnType: CAPPluginReturnPromise)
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
                    let lignes = ocr(img)
                    if !lignes.isEmpty { pagesTexte += 1 }
                    let cg = ctx.cgContext
                    cg.saveGState()
                    cg.translateBy(x: 0, y: page.height)
                    cg.scaleBy(x: 1, y: -1)
                    cg.setTextDrawingMode(.invisible)
                    for (t, r) in lignes {
                        let boite = CGRect(x: r.minX * page.width, y: r.minY * page.height, width: r.width * page.width, height: r.height * page.height)
                        let police = CTFontCreateWithName("Helvetica" as CFString, max(boite.height * 0.85, 2), nil)
                        let ligne = CTLineCreateWithAttributedString(NSAttributedString(string: t, attributes: [.font: police]))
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
