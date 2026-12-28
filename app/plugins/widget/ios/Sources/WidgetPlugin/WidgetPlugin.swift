import Foundation
import Capacitor
import WidgetKit

/// Partage les notes de Jarvis avec le widget de l'écran d'accueil (groupe d'applis), et récupère ce qui a été coché dans le widget.
@objc(WidgetPlugin)
public class WidgetPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WidgetPlugin"
    public let jsName = "Widget"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "etat", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "notes", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "bascules", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ecam", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "lireEcam", returnType: CAPPluginReturnPromise),
    ]
    static let base = "group.com.tomparet.jarvis"
    private var dossier: URL? {
        var cands: [String] = []
        if let g = Bundle.main.object(forInfoDictionaryKey: "ALTAppGroups") as? [String] { cands += g }
        cands.append(WidgetPlugin.base)
        for c in cands { if let u = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: c) { return u } }
        return nil
    }

    @objc func etat(_ call: CAPPluginCall) {
        call.resolve(["ok": dossier != nil, "groupes": (Bundle.main.object(forInfoDictionaryKey: "ALTAppGroups") as? [String]) ?? []])
    }

    /// notes : [{id, t, imp, fait, rappel}]
    @objc func notes(_ call: CAPPluginCall) {
        guard let d = dossier else { call.resolve(["ok": false]); return }
        let liste = (call.getArray("notes", JSObject.self) ?? []).map { n -> [String: Any] in
            var o: [String: Any] = ["id": (n["id"] as? NSNumber)?.intValue ?? 0, "t": n["t"] as? String ?? "",
                                    "imp": n["imp"] as? Bool ?? false, "fait": n["fait"] as? Bool ?? false]
            if let r = n["rappel"] as? String { o["rappel"] = r }
            return o
        }
        do {
            let data = try JSONSerialization.data(withJSONObject: ["maj": Date().timeIntervalSince1970, "notes": liste])
            try data.write(to: d.appendingPathComponent("notes.json"), options: .atomic)
            WidgetCenter.shared.reloadAllTimelines()
            call.resolve(["ok": true])
        } catch { call.reject("Widget : \(error.localizedDescription)") }
    }

    /// Mon ECAM (ouvert dans Jarvis) : pense-bête et devoirs à rendre, en lecture seule dans le widget
    /// items : [{t, sous, retard}]
    @objc func ecam(_ call: CAPPluginCall) {
        guard let d = dossier else { call.resolve(["ok": false]); return }
        let liste = (call.getArray("items", JSObject.self) ?? []).map { n -> [String: Any] in
            ["t": n["t"] as? String ?? "", "sous": n["sous"] as? String ?? "", "retard": n["retard"] as? Bool ?? false, "devoir": n["devoir"] as? Bool ?? false]
        }
        do {
            let data = try JSONSerialization.data(withJSONObject: ["maj": Date().timeIntervalSince1970, "items": liste])
            try data.write(to: d.appendingPathComponent("ecam.json"), options: .atomic)
            WidgetCenter.shared.reloadAllTimelines()
            call.resolve(["ok": true])
        } catch { call.reject("Widget : \(error.localizedDescription)") }
    }

    /// pour afficher Mon ECAM dans les Notes de Jarvis
    @objc func lireEcam(_ call: CAPPluginCall) {
        guard let d = dossier, let data = try? Data(contentsOf: d.appendingPathComponent("ecam.json")),
              let o = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { call.resolve(["items": [], "maj": 0]); return }
        call.resolve(["items": o["items"] ?? [], "maj": o["maj"] ?? 0])
    }

    /// ce qui a été coché/décoché dans le widget depuis la dernière fois ({"id": fait}), puis on efface
    @objc func bascules(_ call: CAPPluginCall) {
        guard let d = dossier else { call.resolve(["bascules": [:]]); return }
        let u = d.appendingPathComponent("bascules.json")
        var res: [String: Bool] = [:]
        if let data = try? Data(contentsOf: u), let o = try? JSONSerialization.jsonObject(with: data) as? [String: Bool] { res = o }
        try? FileManager.default.removeItem(at: u)
        call.resolve(["bascules": res])
    }
}
