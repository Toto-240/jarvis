import Foundation
import Capacitor
#if canImport(AlarmKit)
import AlarmKit
import SwiftUI
#endif

/// Vrais réveils (AlarmKit, iOS 26+) : ils sonnent comme ceux de l'appli Horloge, même en silencieux ou en concentration.
/// Mon ECAM (ouvert dans Jarvis) calcule les heures d'après l'emploi du temps et appelle `programmer` :
/// tous les réveils de Jarvis sont remplacés par la nouvelle liste.
@objc(ReveilPlugin)
public class ReveilPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ReveilPlugin"
    public let jsName = "Reveil"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "disponible", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "autoriser", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "programmer", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "liste", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "toutAnnuler", returnType: CAPPluginReturnPromise),
    ]
    private let cleListe = "jarvis_reveils_programmes"

    @objc func disponible(_ call: CAPPluginCall) {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            let e = AlarmManager.shared.authorizationState
            call.resolve(["ok": true, "autorise": e == .authorized, "refuse": e == .denied]); return
        }
        #endif
        call.resolve(["ok": false, "autorise": false, "refuse": false])
    }

    @objc func autoriser(_ call: CAPPluginCall) {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            Task {
                do {
                    let e = try await AlarmManager.shared.requestAuthorization()
                    call.resolve(["autorise": e == .authorized])
                } catch { call.reject("Autorisation impossible : \(error.localizedDescription)") }
            }
            return
        }
        #endif
        call.reject("Il faut iOS 26 ou plus")
    }

    /// reveils : [{date: "2027-01-04T06:15:00" (heure locale), titre: "Cours à 8 h"}]
    @objc func programmer(_ call: CAPPluginCall) {
        let liste = call.getArray("reveils", JSObject.self) ?? []
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            Task {
                let m = AlarmManager.shared
                if m.authorizationState != .authorized {
                    let e = (try? await m.requestAuthorization()) ?? .denied
                    if e != .authorized { call.reject("Réveils non autorisés : autorise-les pour Jarvis dans Réglages › Jarvis", "REFUSE"); return }
                }
                // on enlève les anciens réveils de Jarvis
                for a in (try? m.alarms) ?? [] { try? m.cancel(id: a.id) }
                let f = DateFormatter()
                f.locale = Locale(identifier: "en_US_POSIX"); f.timeZone = .current; f.dateFormat = "yyyy-MM-dd'T'HH:mm:ss"
                var faits: [[String: String]] = [], erreurs = 0
                for r in liste {
                    guard let s = r["date"] as? String, let d = f.date(from: s.count == 16 ? s + ":00" : s), d > Date() else { continue }
                    let titre = (r["titre"] as? String) ?? "Réveil"
                    let stop = AlarmButton(text: "Arrêter", textColor: .white, systemImageName: "stop.circle")
                    let alerte = AlarmPresentation.Alert(title: LocalizedStringResource(stringLiteral: titre), stopButton: stop)
                    let attrs = AlarmAttributes<ReveilMeta>(presentation: AlarmPresentation(alert: alerte), tintColor: Color(red: 0.23, green: 0.51, blue: 0.96))
                    let config = AlarmManager.AlarmConfiguration<ReveilMeta>(schedule: .fixed(d), attributes: attrs)
                    do {
                        let id = UUID()
                        _ = try await m.schedule(id: id, configuration: config)
                        faits.append(["id": id.uuidString, "date": s, "titre": titre])
                    } catch { erreurs += 1 }
                }
                UserDefaults.standard.set(faits, forKey: self.cleListe)
                call.resolve(["programmes": faits.count, "erreurs": erreurs, "reveils": faits])
            }
            return
        }
        #endif
        call.reject("Il faut iOS 26 ou plus", "INDISPONIBLE")
    }

    @objc func liste(_ call: CAPPluginCall) {
        var l = (UserDefaults.standard.array(forKey: cleListe) as? [[String: String]]) ?? []
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            let ids = Set(((try? AlarmManager.shared.alarms) ?? []).map { $0.id.uuidString })
            l = l.filter { ids.contains($0["id"] ?? "") }
        }
        #endif
        call.resolve(["reveils": l])
    }

    @objc func toutAnnuler(_ call: CAPPluginCall) {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            let m = AlarmManager.shared
            for a in (try? m.alarms) ?? [] { try? m.cancel(id: a.id) }
        }
        #endif
        UserDefaults.standard.set([[String: String]](), forKey: cleListe)
        call.resolve()
    }
}

#if canImport(AlarmKit)
@available(iOS 26.0, *)
struct ReveilMeta: AlarmMetadata {}
#endif
