import SwiftUI
import LocalAuthentication
import PhotosUI
import UniformTypeIdentifiers

@main
struct AthatDocsApp: App {
    @UIApplicationDelegateAdaptor(PrivacyShield.self) private var privacyShield
    var body: some Scene { WindowGroup { Workspace().environment(\.layoutDirection, .rightToLeft) } }
}

private let copper = Color(red: 0.52, green: 0.29, blue: 0.21)
private let paper = Color(uiColor: .systemGroupedBackground)

struct BackupFile: FileDocument {
    static let readableContentTypes: [UTType] = [.data]
    var data: Data
    init(data: Data) { self.data = data }
    init(configuration: ReadConfiguration) throws { data = configuration.file.regularFileContents ?? Data() }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper { FileWrapper(regularFileWithContents: data) }
}

struct Workspace: View {
    @Environment(\.scenePhase) private var phase
    @State private var vault: Vault?
    @State private var rows: [Work] = []
    @State private var editor: Work?
    @State private var filter: Work.State?
    @State private var search = ""
    @State private var removed: Work?
    @State private var notice = ""
    @State private var showNotice = false
    @State private var authenticating = false
    @State private var pendingAuth: UUID?
    @State private var backupMode: BackupMode?
    @State private var export: BackupFile?
    @State private var showExporter = false
    @State private var showImporter = false
    @State private var backupIn: Data?
    @State private var importRows: [Work]?
    @State private var showMerge = false
    enum BackupMode: String, Identifiable {
        case export = "تصدير نسخة مشفّرة", restore = "استعادة نسخة"
        var id: String { rawValue }
    }

    private var shown: [Work] {
        rows.filter { row in
            (filter == nil || row.state == filter) &&
            (search.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ||
             "\(row.title) \(row.category)".localizedStandardContains(search))
        }.sorted { $0.date > $1.date }
    }

    var body: some View {
        ZStack {
            if vault == nil { gate } else { list }
            if phase != .active {
                paper.ignoresSafeArea()
                    .overlay(Image(systemName: "lock.shield.fill").font(.system(size: 46)).foregroundStyle(copper))
                    .accessibilityHidden(true)
            }
        }
        .tint(copper)
        .onChange(of: phase) { _, phase in
            if phase == .background && !authenticating {
                pendingAuth = nil
                vault = nil; rows = []; editor = nil; removed = nil
                backupMode = nil; backupIn = nil; importRows = nil; showMerge = false
                notice = ""; showNotice = false
            }
        }
        .sheet(item: $editor) { work in
            WorkEditor(work: work) { value in
                let current = rows.filter { $0.id != value.id } + [value]
                guard let vault else { throw VaultError.storage }
                try vault.save(current)
                rows = current
            }.environment(\.layoutDirection, .rightToLeft)
        }
        .sheet(item: $backupMode, onDismiss: { backupIn = nil }) { mode in
            PasswordPanel(title: mode.rawValue, needsConfirmation: mode == .export) { secret in
                if mode == .export {
                    export = BackupFile(data: try Vault.backup(rows, password: secret))
                } else {
                    guard let value = backupIn else { throw VaultError.invalid }
                    importRows = try Vault.restore(value, password: secret)
                }
            } onDone: {
                // Wait for the password sheet to close before presenting the system UI.
                Task { @MainActor in
                    try? await Task.sleep(for: .milliseconds(450))
                    if mode == .export { showExporter = export != nil }
                    else { showMerge = importRows != nil && vault != nil }
                }
            }
            .environment(\.layoutDirection, .rightToLeft)
        }
        .alert("مستندات الذات", isPresented: $showNotice) { Button("حسنًا", role: .cancel) {} } message: { Text(notice) }
        .confirmationDialog("حذف العمل؟", isPresented: Binding(get: { removed != nil }, set: { if !$0 { removed = nil } }), titleVisibility: .visible, presenting: removed) { work in
            Button("حذف العمل من هذا الجهاز", role: .destructive) { commit(rows.filter { $0.id != work.id }); removed = nil }
            Button("إلغاء", role: .cancel) { removed = nil }
        } message: { _ in Text("يمكن استعادته فقط إذا كان ضمن نسخة احتياطية سابقة.") }
        .confirmationDialog("استعادة النسخة؟", isPresented: $showMerge, titleVisibility: .visible) {
            Button("استعادة ودمج") {
                if let incoming = importRows { commit(Vault.merge(rows, incoming)) }
                importRows = nil
            }
            Button("إلغاء", role: .cancel) { importRows = nil }
        } message: { Text("الملف يحتوي على \(importRows?.count ?? 0) عمل. لا تُحذف أعمالك الحالية؛ تُحفظ النسخ المختلفة منفصلة.") }
        .fileExporter(isPresented: $showExporter, document: export, contentType: .data, defaultFilename: "مستندات-الذات.athatbackup") { result in
            if case .failure(let error) = result { show(error.localizedDescription) }
            export = nil
        }
        .fileImporter(isPresented: $showImporter, allowedContentTypes: [.data]) { result in
            do {
                let url = try result.get()
                let access = url.startAccessingSecurityScopedResource()
                defer { if access { url.stopAccessingSecurityScopedResource() } }
                guard let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize, size <= Vault.maxBytes else { throw VaultError.tooLarge }
                let handle = try FileHandle(forReadingFrom: url)
                defer { try? handle.close() }
                let bytes = try handle.read(upToCount: Vault.maxBytes + 1) ?? Data()
                guard bytes.count <= Vault.maxBytes else { throw VaultError.tooLarge }
                guard vault != nil else { return }
                backupIn = bytes; backupMode = .restore
            } catch { show(error.localizedDescription) }
        }
    }

    private var gate: some View {
        VStack(spacing: 18) {
            Image("DocsBrand").resizable().scaledToFit().frame(maxWidth: 125, maxHeight: 80).accessibilityHidden(true)
            Text("مستندات الذات").font(.largeTitle.bold()).accessibilityAddTraits(.isHeader)
            Text("نسخة تجريبية محلية للآيفون والآيباد").font(.headline).foregroundStyle(.secondary)
            Text("جرّبها ببيانات وهمية. ما ترتبط بحساب الموقع ولا تستورد سجلاته.").multilineTextAlignment(.center)
            Button(authenticating ? "جارٍ التحقق…" : "فتح برمز الجهاز أو البصمة") { unlock() }
                .buttonStyle(.borderedProminent).disabled(authenticating)
        }
        .padding(24).frame(maxWidth: .infinity, maxHeight: .infinity).background(paper)
    }

    private var list: some View {
        NavigationStack {
            List {
                Section {
                    Text("نسخة محلية تجريبية • جرّبها ببيانات وهمية").font(.footnote).foregroundStyle(.secondary)
                    Picker("حالة العمل", selection: $filter) {
                        Text("الكل").tag(Work.State?.none)
                        ForEach(Work.State.allCases) { item in Text(item.rawValue).tag(Optional(item)) }
                    }.pickerStyle(.menu)
                }
                Section("الأعمال · \(shown.count)") {
                    if shown.isEmpty {
                        ContentUnavailableView(rows.isEmpty ? "ما فيه أعمال بعد" : "ما فيه نتائج", systemImage: "doc.text",
                                               description: Text(rows.isEmpty ? "اضغط «إضافة عمل» لتجربة جدول أعمالي." : "غيّر البحث أو الفلتر."))
                    }
                    ForEach(shown) { row in
                        Button { editor = row } label: {
                            VStack(alignment: .leading, spacing: 6) {
                                Text(row.title).font(.headline).foregroundStyle(.primary)
                                Text(row.category + " · " + row.state.rawValue).font(.subheadline).foregroundStyle(.secondary)
                                Label(Report.hijri(row.date), systemImage: row.evidence == nil ? "calendar" : "paperclip").font(.caption).foregroundStyle(copper)
                            }.padding(.vertical, 4)
                        }
                        .contextMenu {
                            Button("تعديل", systemImage: "pencil") { editor = row }
                            Button(role: .destructive) { removed = row } label: { Label("حذف", systemImage: "trash") }
                        }
                    }
                }
            }
            .searchable(text: $search, prompt: "ابحث في أعمالك")
            .navigationTitle("جدول أعمالي")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("إضافة عمل", systemImage: "plus") { editor = Work() }.labelStyle(.titleAndIcon)
                }
                ToolbarItem(placement: .topBarLeading) {
                    Menu("النسخ والقفل", systemImage: "ellipsis.circle") {
                        Button("تصدير نسخة مشفّرة", systemImage: "square.and.arrow.up") { backupMode = .export }
                        Button("استعادة نسخة", systemImage: "square.and.arrow.down") { showImporter = true }
                        Button("قفل التطبيق", systemImage: "lock") { vault = nil; rows = []; filter = nil; search = "" }
                    }
                }
            }
        }
    }

    private func show(_ message: String) { notice = message; showNotice = true }
    private func commit(_ next: [Work]) {
        do { guard let vault else { throw VaultError.storage }; try vault.save(next); rows = next }
        catch { show(error.localizedDescription) }
    }
    private func unlock() {
        let context = LAContext()
        var error: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else {
            show("يلزم ضبط رمز قفل لهذا الجهاز لتشغيل الحفظ المشفّر."); return
        }
        let id = UUID(); pendingAuth = id; authenticating = true
        context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "افتح جدول أعمالك المحفوظ على هذا الجهاز") { success, _ in
            DispatchQueue.main.async {
                guard pendingAuth == id else { return }
                authenticating = false; pendingAuth = nil
                guard success else { return }
                do { let value = try Vault.live(); rows = try value.load(); vault = value }
                catch { show(error.localizedDescription) }
            }
        }
    }
}

struct PasswordPanel: View {
    let title: String
    let needsConfirmation: Bool
    let action: (String) throws -> Void
    let onDone: () -> Void
    @State private var password = ""
    @State private var confirmation = ""
    @State private var error = ""
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            Form {
                SecureField("عبارة المرور", text: $password).textContentType(needsConfirmation ? .newPassword : .password)
                if needsConfirmation {
                    SecureField("تأكيد العبارة", text: $confirmation)
                    Text("اكتب 12 حرفًا على الأقل. تحتاج هذه العبارة للاستعادة، ولا يمكن استرجاعها من التطبيق.").font(.footnote)
                }
                if !error.isEmpty { Text(error).foregroundStyle(.red) }
            }
            .navigationTitle(title).navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("إلغاء") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("متابعة") {
                        guard !needsConfirmation || confirmation == password else { error = "العبارتان غير متطابقتين."; return }
                        do { try action(password); password = ""; confirmation = ""; dismiss(); onDone() }
                        catch let failure { error = errorDescription(failure) }
                    }.disabled(password.isEmpty)
                }
            }
        }
    }
    private func errorDescription(_ value: Error) -> String { value.localizedDescription }
}
