import XCTest
import CryptoKit
import PDFKit
@testable import AthatDocs

final class WorkspaceTests: XCTestCase {
    private func sample(_ name: String) -> Work { Work(title: name, details: "لا تستخدم بيانات حقيقية") }

    func testEncryptedArchiveAndTamper() throws {
        let key = SymmetricKey(size: .bits256)
        let aad = Data("test".utf8)
        let rows = [sample("عنوان تجريبي خاص")]
        let original = try Vault.seal(rows, key: key, aad: aad)
        XCTAssertNil(original.range(of: Data(rows[0].title.utf8)))
        XCTAssertEqual(try Vault.open(original, key: key, aad: aad), rows)
        var changed = original; changed[changed.count - 1] ^= 1
        XCTAssertThrowsError(try Vault.open(changed, key: key, aad: aad))
        XCTAssertThrowsError(try Vault.open(original, key: key, aad: Data("other".utf8)))
        XCTAssertThrowsError(try Vault.seal(rows + rows, key: key, aad: aad))
    }

    func testPortableBackupAndMerge() throws {
        let password = "test synthetic password"
        let row = sample("عمل تجريبي")
        let encrypted = try Vault.backup([row], password: password)
        XCTAssertNotEqual(encrypted, try Vault.backup([row], password: password))
        XCTAssertEqual(try Vault.restore(encrypted, password: password), [row])
        XCTAssertThrowsError(try Vault.restore(encrypted, password: "another test password"))
        XCTAssertThrowsError(try Vault.restore(Data(encrypted.dropLast()), password: password))
        var modified = row; modified.title = "نسخة مختلفة"
        let merged = Vault.merge([row], [modified])
        XCTAssertEqual(merged.map(\.title), [row.title, modified.title])
        XCTAssertNotEqual(merged[0].id, merged[1].id)
        XCTAssertEqual(Vault.merge(merged, [row, modified]), merged)
    }

    func testAtomicFileRoundTrip() throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: url) }
        let vault = Vault(file: url, key: SymmetricKey(size: .bits256))
        let row = sample("شاهد تجريبي")
        XCTAssertEqual(try vault.load(), [])
        try vault.save([row])
        XCTAssertEqual(try vault.load(), [row])
        XCTAssertThrowsError(try vault.save([Work()]))
        XCTAssertEqual(try vault.load(), [row])
    }

    @MainActor func testA4AndReportEscaping() throws {
        let row = sample("<script>test</script>")
        XCTAssertFalse(Report.html(row, brand: nil).contains("<script>"))
        XCTAssertTrue(Report.html(row, brand: nil).contains("&lt;script&gt;"))
        let data = Report.pdf(row)
        let document = try XCTUnwrap(PDFDocument(data: data))
        let page = try XCTUnwrap(document.page(at: 0))
        XCTAssertEqual(page.bounds(for: .mediaBox).width, 595.28, accuracy: 0.5)
        XCTAssertEqual(page.bounds(for: .mediaBox).height, 841.89, accuracy: 0.5)
        XCTAssertFalse((page.string ?? "").isEmpty)
    }
}
