import SwiftUI
import UIKit
import PhotosUI
import ImageIO

enum Report {
    static func hijri(_ date: Date) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "ar_SA")
        f.calendar = Calendar(identifier: .islamicUmmAlQura)
        f.dateFormat = "d MMMM yyyy"
        return f.string(from: date) + " هـ"
    }
    static func escape(_ s: String) -> String {
        s.replacingOccurrences(of: "&", with: "&amp;")
         .replacingOccurrences(of: "<", with: "&lt;")
         .replacingOccurrences(of: ">", with: "&gt;")
         .replacingOccurrences(of: String(UnicodeScalar(34)!), with: "&quot;")
    }

    static func html(_ work: Work, brand: String?) -> String {
        // Only app-generated image bytes are embedded. No URLs or scripts are included.
        let head = brand.map { "<img width='82' src='data:image/png;base64,\($0)'>" } ?? ""
        let image = work.evidence.map { "<h2>الشاهد المرفق</h2><img style='max-width:100%; max-height:360pt; object-fit:contain' src='data:image/jpeg;base64,\($0.base64EncodedString())'>" } ?? ""
        return """
        <html dir="rtl" lang="ar"><head><meta charset="utf-8"><style>
        body { font-family: -apple-system, sans-serif; font-size: 13pt; color: #263234; }
        header { text-align:center; border-bottom: 2pt solid #874a36; padding-bottom: 14pt; margin-bottom: 16pt; }
        h1 { font-size: 24pt; color: #683a2b; margin: 10pt 0; overflow-wrap:anywhere; }
        h2 { font-size: 15pt; margin-top: 15pt; }
        .meta { background: #faf3ed; padding: 10pt; line-height: 1.7; }
        .text { line-height:1.65; white-space:pre-wrap; overflow-wrap:anywhere; }
        footer { margin-top: 20pt; border-top: 1px solid #bbb; color: #555; padding-top: 10pt; }
        </style></head><body><header>\(head)<div>مستندات الذات · التوجيه الطلابي</div><h1>\(escape(work.title))</h1></header>
        <div class="meta">التصنيف: \(escape(work.category)) &nbsp; | &nbsp; الحالة: \(escape(work.state.rawValue))<br>التاريخ: \(escape(hijri(work.date)))</div>
        <h2>ملخص العمل</h2><div class="text">\(escape(work.details.isEmpty ? "لا توجد تفاصيل مضافة." : work.details))</div>
        \(image)<footer>نسخة تجريبية · للاستخدام ببيانات وهمية فقط</footer></body></html>
        """
    }

    @MainActor static func pdf(_ work: Work) -> Data {
        let renderer = A4Renderer()
        let icon = UIImage(named: "DocsBrand")?.pngData()?.base64EncodedString()
        renderer.addPrintFormatter(UIMarkupTextPrintFormatter(markupText: html(work, brand: icon)), startingAtPageAt: 0)
        renderer.prepare(forDrawingPages: NSRange(location: 0, length: renderer.numberOfPages))
        return UIGraphicsPDFRenderer(bounds: renderer.paperRect).pdfData { context in
            for page in 0..<renderer.numberOfPages {
                context.beginPage()
                renderer.drawPage(at: page, in: renderer.paperRect)
            }
        }
    }
    @MainActor static func printPDF(_ pdf: Data) -> Bool {
        guard UIPrintInteractionController.canPrint(pdf) else { return false }
        let controller = UIPrintInteractionController.shared
        let info = UIPrintInfo(dictionary: nil)
        info.outputType = .general; info.jobName = "تقرير مستندات الذات"
        controller.printInfo = info
        controller.printingItem = pdf
        let completion: UIPrintInteractionController.CompletionHandler = { _, _, _ in controller.printingItem = nil }
        if UIDevice.current.userInterfaceIdiom == .pad {
            guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first(where: { $0.activationState == .foregroundActive }),
                  let view = scene.windows.first(where: { $0.isKeyWindow }) else { controller.printingItem = nil; return false }
            let rect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            return controller.present(from: rect, in: view, animated: true, completionHandler: completion)
        }
        return controller.present(animated: true, completionHandler: completion)
    }
    static func evidence(_ data: Data) throws -> Data {
        guard data.count <= 25 * 1024 * 1024,
              let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary),
              let cg = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceThumbnailMaxPixelSize: 1600,
                kCGImageSourceCreateThumbnailWithTransform: true
              ] as CFDictionary),
              let jpeg = UIImage(cgImage: cg).jpegData(compressionQuality: 0.74), jpeg.count <= 1_500_000 else { throw VaultError.invalid }
        return jpeg
    }
}

private final class A4Renderer: UIPrintPageRenderer {
    override var paperRect: CGRect { CGRect(x: 0, y: 0, width: 595.28, height: 841.89) }
    override var printableRect: CGRect { paperRect.insetBy(dx: 36, dy: 40) }
}

struct WorkEditor: View {
    @State var work: Work
    let onSave: (Work) throws -> Void
    @State private var photo: PhotosPickerItem?
    @State private var reading = false
    @State private var error = ""
    @State private var pdf: BackupFile?
    @State private var exportPDF = false
    @State private var leaving = false
    @State private var dirty = false
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                Section("بيانات العمل") {
                    TextField("عنوان العمل", text: $work.title)
                    Picker("التصنيف", selection: $work.category) {
                        ForEach(Work.categories, id: \.self) { Text($0).tag($0) }
                    }
                    Picker("الحالة", selection: $work.state) {
                        ForEach(Work.State.allCases) { Text($0.rawValue).tag($0) }
                    }
                    DatePicker("تاريخ العمل", selection: $work.date, displayedComponents: .date)
                        .environment(\.calendar, Calendar(identifier: .islamicUmmAlQura))
                        .environment(\.locale, Locale(identifier: "ar_SA"))
                    TextEditor(text: $work.details).frame(minHeight: 100).accessibilityLabel("تفاصيل العمل")
                }
                Section("الشاهد") {
                    if let evidence = work.evidence, let image = UIImage(data: evidence) {
                        Image(uiImage: image).resizable().scaledToFit().frame(maxHeight: 170).accessibilityLabel("صورة الشاهد")
                        Button("إزالة الصورة من المسودة", role: .destructive) { work.evidence = nil }
                    }
                    PhotosPicker(selection: $photo, matching: .images) { Label("اختيار صورة", systemImage: "photo") }.disabled(reading)
                    if reading { ProgressView("جارٍ تجهيز الصورة…") }
                }
                Section("التقرير") {
                    Button("طباعة A4", systemImage: "printer") {
                        if !Report.printPDF(Report.pdf(work)) { error = "تعذّر فتح الطباعة. جرّب حفظ التقرير PDF." }
                    }.disabled(!work.valid || reading)
                    Button("حفظ PDF", systemImage: "square.and.arrow.down") {
                        pdf = BackupFile(data: Report.pdf(work)); exportPDF = true
                    }.disabled(!work.valid || reading)
                    Text("احفظ التعديلات قبل مغادرة التطبيق. استخدم بيانات وصورًا تجريبية فقط.").font(.footnote).foregroundStyle(.secondary)
                }
                if !error.isEmpty { Text(error).foregroundStyle(.red) }
            }
            .navigationTitle("تحرير العمل").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("إغلاق") { if dirty { leaving = true } else { dismiss() } }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("حفظ") {
                        do { try onSave(work); dirty = false; dismiss() }
                        catch let failure { error = failure.localizedDescription }
                    }.disabled(!work.valid || reading)
                }
            }
        }
        .interactiveDismissDisabled(dirty)
        .confirmationDialog("تجاهل التعديلات غير المحفوظة؟", isPresented: $leaving, titleVisibility: .visible) {
            Button("تجاهل التعديلات", role: .destructive) { dismiss() }
        }
        .onChange(of: work) { _, _ in dirty = true }
        .task(id: photo) {
            guard let photo else { return }
            reading = true
            defer { reading = false }
            do {
                guard let data = try await photo.loadTransferable(type: Data.self) else { throw VaultError.invalid }
                let clean = try Report.evidence(data)
                if !Task.isCancelled { work.evidence = clean; self.photo = nil }
            } catch {
                if !Task.isCancelled { self.error = "تعذّر تجهيز الصورة. جرّب صورة أصغر."; self.photo = nil }
            }
        }
        .fileExporter(isPresented: $exportPDF, document: pdf, contentType: .pdf, defaultFilename: "تقرير-مستندات-الذات") { result in
            if case .failure(let failure) = result { error = failure.localizedDescription }
            pdf = nil
        }
    }
}
