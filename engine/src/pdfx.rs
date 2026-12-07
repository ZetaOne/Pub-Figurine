//! PDF/X-4 post-processing (best effort, ISO 15930-7 requirements we can meet):
//!
//! * colour is device-independent (krilla writes ICCBased sRGB when
//!   `no_device_cs` is set) — allowed in PDF/X-4 together with an output intent
//! * an `/OutputIntents` entry with `/S /GTS_PDFX` and the CMYK printing profile
//! * `TrimBox` on every page (krilla sets it), PDF version 1.6
//! * Info dictionary: `/GTS_PDFXVersion (PDF/X-4)`, `/Trapped /False`, dates
//! * XMP metadata with `pdfxid:GTS_PDFXVersion`, document/instance/version IDs
//!
//! Fonts are always embedded by krilla; no encryption, no actions/JavaScript.

use lopdf::{dictionary, Document, Object, Stream, StringFormat};

pub struct Info<'a> {
    pub title: &'a str,
    /// [year, month, day, hour, minute, second] UTC
    pub date: [u16; 6],
    pub output_condition: &'a str,
    pub icc: &'a [u8],
    pub icc_description: &'a str,
}

fn fnv(bytes: &[u8], seed: u64) -> u64 {
    let mut h = 0xcbf29ce484222325u64 ^ seed;
    for &b in bytes {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

fn uuid(bytes: &[u8], seed: u64) -> String {
    let a = fnv(bytes, seed);
    let b = fnv(bytes, seed.wrapping_add(0x9e3779b97f4a7c15));
    format!(
        "{:08x}-{:04x}-4{:03x}-{:04x}-{:012x}",
        (a >> 32) as u32,
        (a >> 16) as u16,
        (a & 0xfff) as u16,
        ((b >> 48) as u16 & 0x3fff) | 0x8000,
        b & 0xffff_ffff_ffff
    )
}

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

pub fn make_pdfx4(pdf: &[u8], info: &Info) -> Result<Vec<u8>, String> {
    let mut doc = Document::load_mem(pdf).map_err(|e| format!("PDF/X: could not re-read PDF: {e}"))?;
    doc.version = "1.6".into();
    let [y, mo, d, h, mi, s] = info.date;
    let pdf_date = format!("D:{y:04}{mo:02}{d:02}{h:02}{mi:02}{s:02}Z");
    let xmp_date = format!("{y:04}-{mo:02}-{d:02}T{h:02}:{mi:02}:{s:02}Z");
    let doc_id = uuid(pdf, 1);
    let inst_id = uuid(pdf, 2);

    // Output intent with the CMYK printing condition.
    let icc_stream = Stream::new(dictionary! { "N" => 4 }, info.icc.to_vec()).with_compression(true);
    let icc_id = doc.add_object(icc_stream);
    let intent_id = doc.add_object(dictionary! {
        "Type" => "OutputIntent",
        "S" => "GTS_PDFX",
        "OutputConditionIdentifier" => Object::string_literal(info.output_condition),
        "OutputCondition" => Object::string_literal(info.icc_description),
        "Info" => Object::string_literal(info.icc_description),
        "RegistryName" => Object::string_literal("http://www.color.org"),
        "DestOutputProfile" => icc_id,
    });

    // XMP metadata (uncompressed, as PDF/X readers expect).
    let xmp = format!(
        r#"<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:dc="http://purl.org/dc/elements/1.1/"
    xmlns:xmp="http://ns.adobe.com/xap/1.0/"
    xmlns:pdf="http://ns.adobe.com/pdf/1.3/"
    xmlns:xmpMM="http://ns.adobe.com/xap/1.0/mm/"
    xmlns:pdfxid="http://www.npes.org/pdfx/ns/id/">
   <dc:format>application/pdf</dc:format>
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">{title}</rdf:li></rdf:Alt></dc:title>
   <xmp:CreateDate>{date}</xmp:CreateDate>
   <xmp:ModifyDate>{date}</xmp:ModifyDate>
   <xmp:MetadataDate>{date}</xmp:MetadataDate>
   <xmp:CreatorTool>Pub-Figurine</xmp:CreatorTool>
   <pdf:Producer>Pub-Figurine engine {ver}</pdf:Producer>
   <pdf:Trapped>False</pdf:Trapped>
   <xmpMM:DocumentID>uuid:{doc_id}</xmpMM:DocumentID>
   <xmpMM:InstanceID>uuid:{inst_id}</xmpMM:InstanceID>
   <xmpMM:VersionID>1</xmpMM:VersionID>
   <xmpMM:RenditionClass>default</xmpMM:RenditionClass>
   <pdfxid:GTS_PDFXVersion>PDF/X-4</pdfxid:GTS_PDFXVersion>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>"#,
        title = xml_escape(info.title),
        date = xml_escape(&xmp_date),
        ver = env!("CARGO_PKG_VERSION"),
    );
    let meta_id = doc.add_object(Stream::new(dictionary! { "Type" => "Metadata", "Subtype" => "XML" }, xmp.into_bytes()).with_compression(false));

    {
        let cat = doc.catalog_mut().map_err(|e| format!("PDF/X: no catalog: {e}"))?;
        cat.set("OutputIntents", Object::Array(vec![Object::Reference(intent_id)]));
        cat.set("Metadata", Object::Reference(meta_id));
    }

    // Info dictionary.
    let info_dict = dictionary! {
        "Title" => Object::String(info.title.as_bytes().to_vec(), StringFormat::Literal),
        "Creator" => Object::string_literal("Pub-Figurine"),
        "Producer" => Object::string_literal(format!("Pub-Figurine engine {}", env!("CARGO_PKG_VERSION"))),
        "CreationDate" => Object::string_literal(pdf_date.clone()),
        "ModDate" => Object::string_literal(pdf_date),
        "Trapped" => "False",
        "GTS_PDFXVersion" => Object::string_literal("PDF/X-4"),
    };
    let info_id = doc.add_object(info_dict);
    doc.trailer.set("Info", info_id);

    // Every page needs a TrimBox (or ArtBox); fall back to the MediaBox.
    for (_, page_id) in doc.get_pages() {
        let page = doc.get_dictionary_mut(page_id).map_err(|e| e.to_string())?;
        if page.get(b"TrimBox").is_err() && page.get(b"ArtBox").is_err() {
            if let Ok(mb) = page.get(b"MediaBox").cloned() {
                page.set("TrimBox", mb);
            }
        }
    }

    let mut out = Vec::new();
    doc.save_to(&mut out).map_err(|e| format!("PDF/X: could not write: {e}"))?;
    Ok(out)
}
