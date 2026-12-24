import Foundation
import UIKit
import Capacitor
import LocalAuthentication
import Security

/// Jarvis : déverrouillage par Face ID (ou code de l'iPhone) et rangement des clés dans le trousseau iOS.
@objc(SecuritePlugin)
public class SecuritePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SecuritePlugin"
    public let jsName = "Securite"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "disponible", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "authentifier", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "lire", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ecrire", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "supprimer", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "quitter", returnType: CAPPluginReturnPromise)
    ]
    private let service = "com.tomparet.jarvis.cles"

    @objc func disponible(_ call: CAPPluginCall) {
        let ctx = LAContext()
        var err: NSError?
        let ok = ctx.canEvaluatePolicy(.deviceOwnerAuthentication, error: &err)
        var type = "aucun"
        _ = ctx.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
        switch ctx.biometryType {
        case .faceID: type = "faceid"
        case .touchID: type = "touchid"
        default: type = ok ? "code" : "aucun"
        }
        call.resolve(["ok": ok, "type": type])
    }

    /// Face ID, et si ça échoue le code de l'iPhone (deviceOwnerAuthentication).
    @objc func authentifier(_ call: CAPPluginCall) {
        let raison = call.getString("raison") ?? "Déverrouiller Jarvis"
        let ctx = LAContext()
        ctx.localizedCancelTitle = "Annuler"
        var err: NSError?
        guard ctx.canEvaluatePolicy(.deviceOwnerAuthentication, error: &err) else {
            call.reject("Aucun Face ID ni code sur cet iPhone", "INDISPONIBLE")
            return
        }
        ctx.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: raison) { ok, e in
            DispatchQueue.main.async {
                if ok { call.resolve(["ok": true]); return }
                // l'appli est passée en arrière-plan pendant la demande : ce n'est pas un refus
                let code = (e as? LAError)?.code
                if code == .systemCancel || code == .appCancel { call.reject("Interrompu", "INTERROMPU"); return }
                call.reject(e?.localizedDescription ?? "Refusé", "REFUSE")
            }
        }
    }

    /// renvoie à l'écran d'accueil de l'iPhone (comme le bouton principal) : Jarvis reste verrouillé derrière
    @objc func quitter(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve()
            UIControl().sendAction(#selector(URLSessionTask.suspend), to: UIApplication.shared, for: nil)
        }
    }

    private func requete(_ cle: String) -> [String: Any] {
        return [kSecClass as String: kSecClassGenericPassword,
                kSecAttrService as String: service,
                kSecAttrAccount as String: cle]
    }

    @objc func lire(_ call: CAPPluginCall) {
        guard let cle = call.getString("cle") else { call.reject("cle manquante"); return }
        var q = requete(cle)
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var res: AnyObject?
        let st = SecItemCopyMatching(q as CFDictionary, &res)
        if st == errSecSuccess, let d = res as? Data, let v = String(data: d, encoding: .utf8) {
            call.resolve(["valeur": v])
        } else if st == errSecItemNotFound {
            call.resolve(["valeur": NSNull()])
        } else {
            call.reject("Trousseau illisible (\(st))")
        }
    }

    @objc func ecrire(_ call: CAPPluginCall) {
        guard let cle = call.getString("cle"), let valeur = call.getString("valeur") else { call.reject("cle ou valeur manquante"); return }
        let data = Data(valeur.utf8)
        let q = requete(cle)
        let maj: [String: Any] = [kSecValueData as String: data,
                                  kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        var st = SecItemUpdate(q as CFDictionary, maj as CFDictionary)
        if st == errSecItemNotFound {
            var ajout = q
            ajout.merge(maj) { $1 }
            st = SecItemAdd(ajout as CFDictionary, nil)
        }
        if st == errSecSuccess { call.resolve(["ok": true]) } else { call.reject("Trousseau : écriture impossible (\(st))") }
    }

    @objc func supprimer(_ call: CAPPluginCall) {
        guard let cle = call.getString("cle") else { call.reject("cle manquante"); return }
        let st = SecItemDelete(requete(cle) as CFDictionary)
        if st == errSecSuccess || st == errSecItemNotFound { call.resolve(["ok": true]) } else { call.reject("Trousseau (\(st))") }
    }
}
