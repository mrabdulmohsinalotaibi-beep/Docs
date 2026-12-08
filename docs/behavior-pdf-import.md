# Behavior PDF drafts

Entry: الأقسام والأدوات → شؤون الطلاب → السلوك والمواظبة → استيراد كشف السلوك PDF.
A student's private file also opens that student's existing local drafts.

- Reads a selectable-text PDF with a ruled grid and the twelve expected Arabic headings. Up to 5 MiB, 25 pages and 500 rows. Does not do OCR, infer a missing date, import mismatched table layouts, or use a cloud PDF conversion service.
- Previews all parsed rows before writing. An unambiguous match requires the name, grade and section. Ambiguous matches need an explicit choice; unmatched rows and invalid Hijri dates are not saved.
- Creates encrypted draft records in the existing local fieldwork store, using the existing account-bound cipher. They are not included in the peer sync payload and do not appear as approval or an official system submission. The PDF bytes are never persisted. Matching does not rewrite the roster. Reimport skips repeated exact observed occurrences.
- Edits never change the linked student or the imported roster fields. "Save and review next" records local review progress but leaves the record a draft. Closing a dirty edit asks for confirmation.
- Test fixture is a fabricated report modeled on the supplied headings. Matching against an actual export is not implied merely by validating the fixture; review all parsed values against the source, especially if the exporter changes its sheet layout.
