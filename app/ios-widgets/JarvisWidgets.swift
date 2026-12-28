import WidgetKit
import SwiftUI
import AppIntents

// ===== Données partagées avec Jarvis (groupe d'applis) =====
// SideStore renomme le groupe (ajoute l'identifiant de l'équipe) et l'écrit dans ALTAppGroups : on essaie tout.
enum Partage {
    static let base = "group.com.tomparet.jarvis"
    static var dossier: URL? {
        var cands: [String] = []
        if let g = Bundle.main.object(forInfoDictionaryKey: "ALTAppGroups") as? [String] { cands += g }
        let appURL = Bundle.main.bundleURL.deletingLastPathComponent().deletingLastPathComponent()
        if let d = NSDictionary(contentsOf: appURL.appendingPathComponent("Info.plist")), let g = d["ALTAppGroups"] as? [String] { cands += g }
        cands.append(base)
        for c in cands { if let u = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: c) { return u } }
        return nil
    }
    static func lire<T: Decodable>(_ nom: String, _ t: T.Type) -> T? {
        guard let u = dossier?.appendingPathComponent(nom), let d = try? Data(contentsOf: u) else { return nil }
        return try? JSONDecoder().decode(T.self, from: d)
    }
    static func ecrire<T: Encodable>(_ nom: String, _ v: T) {
        guard let u = dossier?.appendingPathComponent(nom), let d = try? JSONEncoder().encode(v) else { return }
        try? d.write(to: u, options: .atomic)
    }
}

struct NoteW: Codable, Identifiable { let id: Int; var t: String; var imp: Bool; var fait: Bool; var rappel: String? }
struct NotesW: Codable { var maj: Double; var notes: [NoteW] }

// cocher / décocher depuis le widget (iOS 17+) : on note le changement, Jarvis le reprend à l'ouverture
@available(iOS 17.0, *)
struct BasculerNote: AppIntent {
    static var title: LocalizedStringResource = "Cocher une note"
    static var isDiscoverable: Bool = false
    @Parameter(title: "Note") var id: Int
    init() {}
    init(id: Int) { self.id = id }
    func perform() async throws -> some IntentResult {
        var n = Partage.lire("notes.json", NotesW.self) ?? NotesW(maj: 0, notes: [])
        var etat = false
        if let i = n.notes.firstIndex(where: { $0.id == id }) { n.notes[i].fait.toggle(); etat = n.notes[i].fait }
        Partage.ecrire("notes.json", n)
        var b = Partage.lire("bascules.json", [String: Bool].self) ?? [:]
        b[String(id)] = etat
        Partage.ecrire("bascules.json", b)
        return .result()
    }
}

struct ItemEcam: Codable, Identifiable { var id: String { t + sous }; let t: String; let sous: String; let retard: Bool; let devoir: Bool }
struct EcamW: Codable { var maj: Double; var items: [ItemEcam] }

struct Entree: TimelineEntry { let date: Date; let notes: [NoteW]; let ecam: [ItemEcam]; let ecamMaj: Double?; let ok: Bool }

struct Fournisseur: TimelineProvider {
    func placeholder(in context: Context) -> Entree {
        Entree(date: Date(), notes: [NoteW(id: 1, t: "Acheter du pain", imp: false, fait: false, rappel: nil), NoteW(id: 2, t: "Appeler Sam", imp: true, fait: false, rappel: nil)],
               ecam: [ItemEcam(t: "Compte rendu TP4", sous: "Génie électrique · demain", retard: false, devoir: true), ItemEcam(t: "Réviser le chapitre 3", sous: "aujourd'hui", retard: false, devoir: false)],
               ecamMaj: Date().timeIntervalSince1970, ok: true)
    }
    func lire() -> Entree {
        let n = Partage.lire("notes.json", NotesW.self), e = Partage.lire("ecam.json", EcamW.self)
        return Entree(date: Date(), notes: n?.notes ?? [], ecam: e?.items ?? [], ecamMaj: e?.maj, ok: Partage.dossier != nil)
    }
    func getSnapshot(in context: Context, completion: @escaping (Entree) -> Void) { completion(context.isPreview ? placeholder(in: context) : lire()) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Entree>) -> Void) {
        completion(Timeline(entries: [lire()], policy: .after(Date().addingTimeInterval(30 * 60))))
    }
}

let violet = Color(red: 0.55, green: 0.36, blue: 0.96)

func quand(_ iso: String?) -> String? {
    guard let iso = iso else { return nil }
    let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    guard let d = f.date(from: iso) ?? ISO8601DateFormatter().date(from: iso) else { return nil }
    let h = DateFormatter(); h.locale = Locale(identifier: "fr_FR"); h.dateFormat = "HH:mm"
    if Calendar.current.isDateInToday(d) { return "auj. " + h.string(from: d) }
    if Calendar.current.isDateInTomorrow(d) { return "demain " + h.string(from: d) }
    h.dateFormat = "d MMM HH:mm"; return h.string(from: d)
}

struct LigneNote: View {
    let n: NoteW; let compacte: Bool
    var body: some View {
        HStack(alignment: .top, spacing: 7) {
            if #available(iOS 17.0, *) {
                Button(intent: BasculerNote(id: n.id)) { coche }.buttonStyle(.plain)
            } else { coche }
            VStack(alignment: .leading, spacing: 1) {
                Text(n.t).font(.system(size: compacte ? 12.5 : 13.5, weight: n.imp && !n.fait ? .semibold : .regular))
                    .foregroundStyle(n.fait ? Color.secondary : (n.imp ? Color.red : Color.primary))
                    .strikethrough(n.fait).lineLimit(compacte ? 1 : 2)
                if !compacte, !n.fait, let q = quand(n.rappel) { Text("🔔 " + q).font(.system(size: 10.5)).foregroundStyle(.secondary) }
            }
            Spacer(minLength: 0)
        }
    }
    var coche: some View {
        ZStack {
            Circle().strokeBorder(n.fait ? violet : Color.secondary.opacity(0.6), lineWidth: 1.6).background(Circle().fill(n.fait ? violet : .clear))
            if n.fait { Image(systemName: "checkmark").font(.system(size: 9, weight: .heavy)).foregroundStyle(.white) }
        }.frame(width: 17, height: 17).padding(.top, 1)
    }
}

let bleu = Color(red: 0.23, green: 0.51, blue: 0.96)

struct LigneEcam: View {
    let i: ItemEcam; let compacte: Bool
    var body: some View {
        HStack(alignment: .top, spacing: 7) {
            Text(i.devoir ? "📝" : "📌").font(.system(size: compacte ? 11 : 12)).frame(width: 17)
            VStack(alignment: .leading, spacing: 1) {
                Text(i.t).font(.system(size: compacte ? 12.5 : 13.5)).lineLimit(compacte ? 1 : 2)
                if !compacte, !i.sous.isEmpty { Text(i.sous).font(.system(size: 10.5)).foregroundStyle(i.retard ? Color.red : Color.secondary).lineLimit(1) }
            }
            Spacer(minLength: 0)
        }
    }
}

struct Titre: View {
    let texte: String; let n: Int; let coul: Color
    var body: some View {
        HStack {
            Text(texte).font(.system(size: 14, weight: .heavy)).foregroundStyle(coul).lineLimit(1)
            Spacer()
            Text("\(n)").font(.system(size: 14, weight: .heavy)).foregroundStyle(n == 0 ? Color.secondary : coul)
        }
    }
}

/// une section : Jarvis (notes, à cocher) ou Mon ECAM (pense-bête et devoirs)
struct SectionJarvis: View {
    let e: Entree; let max: Int; let compacte: Bool
    var body: some View {
        let aFaire = e.notes.filter { !$0.fait }, faites = e.notes.filter { $0.fait }
        let liste = Array((aFaire + faites).prefix(max))
        VStack(alignment: .leading, spacing: compacte ? 4 : 6) {
            Titre(texte: "Jarvis", n: aFaire.count, coul: violet)
            if !e.ok { Text("Ouvre Jarvis une fois pour relier le widget.").font(.system(size: 11.5)).foregroundStyle(.secondary) }
            else if liste.isEmpty { Text("Rien à faire 🎉").font(.system(size: 12.5)).foregroundStyle(.secondary) }
            else { ForEach(liste) { n in LigneNote(n: n, compacte: compacte) } }
        }
    }
}
struct SectionEcam: View {
    let e: Entree; let max: Int; let compacte: Bool
    var body: some View {
        VStack(alignment: .leading, spacing: compacte ? 4 : 6) {
            Titre(texte: "Mon ECAM", n: e.ecam.count, coul: bleu)
            if e.ecamMaj == nil { Text("Ouvre Mon ECAM dans Jarvis pour le relier.").font(.system(size: 11.5)).foregroundStyle(.secondary) }
            else if e.ecam.isEmpty { Text("Rien à rendre 🎉").font(.system(size: 12.5)).foregroundStyle(.secondary) }
            else { ForEach(Array(e.ecam.prefix(max))) { i in Link(destination: URL(string: "jarvis://ecam")!) { LigneEcam(i: i, compacte: compacte) } } }
        }
    }
}

enum Contenu { case tout, jarvis, ecam }

struct VueAFaire: View {
    @Environment(\.widgetFamily) var famille
    let e: Entree; let contenu: Contenu
    var body: some View {
        let nj = e.notes.filter { !$0.fait }
        switch famille {
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 1) {
                if contenu != .ecam { Text("Jarvis · \(nj.count)").font(.system(size: 12, weight: .bold)) }
                if contenu != .ecam { ForEach(nj.prefix(contenu == .tout ? 1 : 2)) { n in Text("• " + n.t).font(.system(size: 12)).lineLimit(1) } }
                if contenu != .jarvis { Text("Mon ECAM · \(e.ecam.count)").font(.system(size: 12, weight: .bold)) }
                if contenu != .jarvis { ForEach(e.ecam.prefix(contenu == .tout ? 1 : 2)) { i in Text("• " + i.t).font(.system(size: 12)).lineLimit(1) } }
            }.frame(maxWidth: .infinity, alignment: .leading)
        case .systemSmall:
            VStack(alignment: .leading, spacing: 8) {
                if contenu != .ecam { SectionJarvis(e: e, max: contenu == .tout ? 2 : 4, compacte: true) }
                if contenu != .jarvis { SectionEcam(e: e, max: contenu == .tout ? 2 : 4, compacte: true) }
                Spacer(minLength: 0)
            }
        case .systemMedium:
            if contenu == .tout {
                HStack(alignment: .top, spacing: 12) {
                    SectionJarvis(e: e, max: 4, compacte: true).frame(maxWidth: .infinity, alignment: .topLeading)
                    Rectangle().fill(Color.secondary.opacity(0.25)).frame(width: 1)
                    SectionEcam(e: e, max: 4, compacte: true).frame(maxWidth: .infinity, alignment: .topLeading)
                }.frame(maxHeight: .infinity, alignment: .top)
            } else {
                VStack(alignment: .leading) {
                    if contenu == .jarvis { SectionJarvis(e: e, max: 4, compacte: false) } else { SectionEcam(e: e, max: 4, compacte: false) }
                    Spacer(minLength: 0)
                }
            }
        default:
            VStack(alignment: .leading, spacing: 12) {
                if contenu != .ecam { SectionJarvis(e: e, max: contenu == .tout ? 5 : 10, compacte: false) }
                if contenu == .tout { Rectangle().fill(Color.secondary.opacity(0.25)).frame(height: 1) }
                if contenu != .jarvis { SectionEcam(e: e, max: contenu == .tout ? 5 : 10, compacte: false) }
                Spacer(minLength: 0)
            }
        }
    }
}

func configWidget(_ kind: String, _ contenu: Contenu, _ nom: String, _ desc: String, _ lien: String) -> some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: Fournisseur()) { e in
        if #available(iOS 17.0, *) {
            VueAFaire(e: e, contenu: contenu).containerBackground(.fill.tertiary, for: .widget).widgetURL(URL(string: lien))
        } else {
            VueAFaire(e: e, contenu: contenu).padding().widgetURL(URL(string: lien))
        }
    }
    .configurationDisplayName(nom)
    .description(desc)
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular])
}

struct WidgetAFaire: Widget {
    var body: some WidgetConfiguration { configWidget("JarvisAFaire", .tout, "À faire · Jarvis + Mon ECAM", "Tes notes Jarvis et ce que tu as à faire dans Mon ECAM, côte à côte.", "jarvis://notes") }
}
struct WidgetNotes: Widget {
    var body: some WidgetConfiguration { configWidget("JarvisNotes", .jarvis, "Notes Jarvis", "Tes notes Jarvis : coche-les directement depuis l'écran d'accueil.", "jarvis://notes") }
}
struct WidgetEcam: Widget {
    var body: some WidgetConfiguration { configWidget("JarvisEcam", .ecam, "À faire · Mon ECAM", "Ton pense-bête et tes devoirs à rendre de Mon ECAM.", "jarvis://ecam") }
}

@main
struct JarvisWidgets: WidgetBundle {
    var body: some Widget { WidgetAFaire(); WidgetNotes(); WidgetEcam() }
}
