import Foundation
import CryptoKit
import Security
import CommonCrypto

struct Work: Codable, Identifiable, Equatable {
    enum State: String, Codable, CaseIterable, Identifiable {
        case draft = "مسودة", progress = "قيد التنفيذ", done = "مكتمل"
        var id: Self { self }
    }
    var id = UUID()
    var title = ""
    var category = "التقارير الإرشادية"
    var details = ""
    var state: State = .draft
    var date = Date()
    var evidence: Data? = nil
    static let categories = ["التقارير الإرشادية","البرامج الإرشادية","الغياب والتأخر","السلوك الإيجابي","لجنة التوجيه","مجالس الحوار"]
    var valid: Bool {
        !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty &&
        title.utf8.count <= 800 && details.utf8.count <= 40_000 &&
        Self.categories.contains(category) && (evidence?.count ?? 0) <= 1_500_000
    }
}

enum VaultError: LocalizedError {
    case storage, invalid, tooLarge, password
    var errorDescription: String? {
        switch self {
        case .storage: return "تعذّر فتح الحفظ المشفّر. لم تُستبدل البيانات."
        case .invalid: return "الملف غير صالح، أو كلمة المرور غير صحيحة."
        case .tooLarge: return "حجم البيانات أكبر من الحد المدعوم في النسخة التجريبية."
        case .password: return "اختر عبارة مرور للنسخة لا تقل عن 12 حرفًا."
        }
    }
}

struct Vault {
    static let maxBytes = 40 * 1024 * 1024
    let file: URL
    let key: SymmetricKey
    private static let header = Data("ATHATIOS1".utf8)

    static func seal(_ records: [Work], key: SymmetricKey, aad: Data) throws -> Data {
        guard records.count <= 1000 else { throw VaultError.tooLarge }
        guard records.allSatisfy({ $0.valid }), Set(records.map(\.id)).count == records.count else { throw VaultError.invalid }
        let json = try JSONEncoder().encode(records)
        guard json.count <= maxBytes - 100 else { throw VaultError.tooLarge }
        guard let data = try AES.GCM.seal(json, using: key, authenticating: aad).combined else { throw VaultError.storage }
        return data
    }

    static func open(_ data: Data, key: SymmetricKey, aad: Data) throws -> [Work] {
        guard data.count <= maxBytes else { throw VaultError.tooLarge }
        do {
            let json = try AES.GCM.open(AES.GCM.SealedBox(combined: data), using: key, authenticating: aad)
            let records = try JSONDecoder().decode([Work].self, from: json)
            guard records.count <= 1000, records.allSatisfy({ $0.valid }),
                  Set(records.map(\.id)).count == records.count else { throw VaultError.invalid }
            return records
        } catch { throw VaultError.invalid }
    }

    static func live() throws -> Vault {
        let base = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        var dir = base.appendingPathComponent("AthatVault", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.complete])
        var flags = URLResourceValues()
        flags.isExcludedFromBackup = true
        try dir.setResourceValues(flags)
        let file = dir.appendingPathComponent("works.v1")
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "app.athat.docs.local-vault",
            kSecAttrAccount as String: "aes-v1"
        ]
        var lookup = query
        lookup[kSecReturnData as String] = true
        var result: CFTypeRef?
        let status = SecItemCopyMatching(lookup as CFDictionary, &result)
        if status == errSecSuccess, let data = result as? Data, data.count == 32 {
            return Vault(file: file, key: SymmetricKey(data: data))
        }
        guard status == errSecItemNotFound, !FileManager.default.fileExists(atPath: file.path) else { throw VaultError.storage }
        let key = SymmetricKey(size: .bits256)
        var insert = query
        insert[kSecValueData as String] = key.withUnsafeBytes { Data($0) }
        insert[kSecAttrAccessible as String] = kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly
        guard SecItemAdd(insert as CFDictionary, nil) == errSecSuccess else { throw VaultError.storage }
        return Vault(file: file, key: key)
    }

    func load() throws -> [Work] {
        guard FileManager.default.fileExists(atPath: file.path) else { return [] }
        return try Self.open(Data(contentsOf: file), key: key, aad: Data("ATHAT VAULT v1".utf8))
    }
    func save(_ rows: [Work]) throws {
        let data = try Self.seal(rows, key: key, aad: Data("ATHAT VAULT v1".utf8))
        try data.write(to: file, options: [.atomic, .completeFileProtection])
    }
    private static func derive(_ password: String, salt: Data) throws -> SymmetricKey {
        guard password.count >= 12, password.utf8.count <= 1024 else { throw VaultError.password }
        let chars = Array(password.utf8)
        var bytes = [UInt8](repeating: 0, count: 32)
        let length = bytes.count
        let code = chars.withUnsafeBytes { p in
            salt.withUnsafeBytes { s in
                CCKeyDerivationPBKDF(CCPBKDFAlgorithm(kCCPBKDF2),
                    p.bindMemory(to: Int8.self).baseAddress!, chars.count,
                    s.bindMemory(to: UInt8.self).baseAddress!, salt.count,
                    CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256), 600_000, &bytes, length)
            }
        }
        guard code == kCCSuccess else { throw VaultError.storage }
        return SymmetricKey(data: bytes)
    }
    static func backup(_ records: [Work], password: String) throws -> Data {
        var salt = [UInt8](repeating: 0, count: 16)
        guard SecRandomCopyBytes(kSecRandomDefault, 16, &salt) == errSecSuccess else { throw VaultError.storage }
        let prefix = header + Data(salt)
        return try prefix + seal(records, key: derive(password, salt: Data(salt)), aad: prefix)
    }
    static func restore(_ data: Data, password: String) throws -> [Work] {
        guard data.count > header.count + 16 + 28 && data.count <= maxBytes,
              data.starts(with: header) else { throw VaultError.invalid }
        let end = header.count + 16
        return try open(Data(data.dropFirst(end)), key: derive(password, salt: Data(data[header.count..<end])), aad: Data(data.prefix(end)))
    }
    static func merge(_ current: [Work], _ imported: [Work]) -> [Work] {
        var result = current
        var known = Dictionary(uniqueKeysWithValues: current.map { ($0.id, $0) })
        for var row in imported {
            if known[row.id] == row { continue }
            if known[row.id] != nil {
                let original = row
                // Identical copies from earlier restores are not duplicated.
                if result.contains(where: { value in
                    var candidate = value; candidate.id = original.id
                    return candidate == original
                }) { continue }
                row.id = UUID()
            }
            known[row.id] = row
            result.append(row)
        }
        return result
    }
}
