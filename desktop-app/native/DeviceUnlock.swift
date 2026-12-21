import Foundation
import CryptoKit
import LocalAuthentication
import Security

// One process and one fresh context per operation. Only pipes carry key material.
struct Request: Decodable {
    let action: String
    let reason: String?
    let id: String?
    let salt: String?
}
enum Failure: Error { case invalid }
typealias DeviceKey = SecureEnclave.P256.KeyAgreement.PrivateKey

func run(_ request: Request) throws -> [String: String] {
    let context = LAContext()
    context.localizedFallbackTitle = ""
    let available = SecureEnclave.isAvailable &&
        context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
    if request.action == "available" { return ["available": available ? "yes" : "no"] }
    guard available, let raw = request.salt, let salt = Data(base64Encoded: raw),
          salt.count == 32 else { throw Failure.invalid }

    guard let reason = request.reason, !reason.isEmpty else { throw Failure.invalid }
    context.localizedReason = reason

    let shared: SharedSecret
    let handle: Data
    switch request.action {
    case "create":
        guard let policy = SecAccessControlCreateWithFlags(nil,
            kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
            [.privateKeyUsage, .biometryCurrentSet], nil) else { throw Failure.invalid }
        let device = try DeviceKey(accessControl: policy, authenticationContext: context)
        // The ephemeral private key never leaves this process. Enrollment must
        // reproduce the same secret through the protected key before saving.
        let peer = P256.KeyAgreement.PrivateKey()
        shared = try peer.sharedSecretFromKeyAgreement(with: device.publicKey)
        handle = peer.publicKey.x963Representation + device.dataRepresentation
    case "open":
        guard let id = request.id, let data = Data(base64Encoded: id),
              data.count > 65 else { throw Failure.invalid }
        let peer = try P256.KeyAgreement.PublicKey(x963Representation: Data(data.prefix(65)))
        let device = try DeviceKey(dataRepresentation: Data(data.dropFirst(65)),
                                   authenticationContext: context)
        shared = try device.sharedSecretFromKeyAgreement(with: peer)
        handle = data
    default: throw Failure.invalid
    }
    let key = shared.hkdfDerivedSymmetricKey(using: SHA256.self, salt: salt,
        sharedInfo: Data("cc.nault.device-unlock.v1".utf8), outputByteCount: 32)
    return ["id": handle.base64EncodedString(),
            "output": key.withUnsafeBytes { Data($0).base64EncodedString() }]
}

do {
    let request = try JSONDecoder().decode(Request.self, from: FileHandle.standardInput.readDataToEndOfFile())
    FileHandle.standardOutput.write(try JSONEncoder().encode(run(request)))
} catch { exit(1) }