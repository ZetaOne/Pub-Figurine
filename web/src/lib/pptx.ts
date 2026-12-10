// PowerPoint export with editable objects. Text, panel letters, boxes,
// ellipses, lines and arrows become native PowerPoint objects; image panels,
// plots, icons, colour bars, brackets and typeset maths become pictures (PNG,
// plus an SVG copy that PowerPoint 2016+ draws as vectors). One slide per page,
// slide size = page size. Written from the ECMA-376 (Office Open XML) spec.

import { zipSync, type Zippable } from 'fflate';
import { PT_TO_MM, type Item, type Page, type Project, type ShapeItem, type TextItem, type ArrowHead } from './model';
import { parseRich, TEXT_ASCENT, type LabelPos } from './render';

export const EMU_PER_MM = 36000;
export const emu = (mm: number) => Math.round(mm * EMU_PER_MM);

const xesc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Characters XML 1.0 forbids (control codes) would make PowerPoint refuse the file.
const xtext = (s: string) => xesc(s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''));

/** '#rgb' / '#rrggbb' → 'RRGGBB'; anything else black. */
export function hex6(c: string | undefined): string {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((c ?? '').trim());
  if (!m) return '000000';
  const h = m[1].length === 3 ? [...m[1]].map((x) => x + x).join('') : m[1];
  return h.toUpperCase();
}

/** The bundled fonts' metric-compatible system fonts, which every PowerPoint has. */
export function officeFont(family: string): string {
  return { Arimo: 'Arial', Tinos: 'Times New Roman', Cousine: 'Courier New' }[family] ?? family;
}

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

function xfrm(x: number, y: number, w: number, h: number, rotDeg = 0, flipH = false, flipV = false): string {
  const rot = rotDeg ? ` rot="${Math.round((((rotDeg % 360) + 360) % 360) * 60000)}"` : '';
  return `<a:xfrm${rot}${flipH ? ' flipH="1"' : ''}${flipV ? ' flipV="1"' : ''}><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(Math.abs(w))}" cy="${emu(Math.abs(h))}"/></a:xfrm>`;
}
const fill = (c: string | undefined) => (!c || c === 'none' || c === 'transparent' ? '<a:noFill/>' : `<a:solidFill><a:srgbClr val="${hex6(c)}"/></a:solidFill>`);

// ---------- objects ----------

export interface RunStyle {
  family: string;
  sizePt: number;
  bold: boolean;
  italic: boolean;
  color: string;
}

function runs(line: string, st: RunStyle): string {
  const rs = parseRich(line);
  if (!rs.length) return `<a:endParaRPr lang="en-US" sz="${Math.round(st.sizePt * 100)}"/>`;
  return rs
    .map((r) => {
      const base = r.script === 1 ? ' baseline="30000"' : r.script === -1 ? ' baseline="-25000"' : '';
      const font = officeFont(st.family);
      return `<a:r><a:rPr lang="en-US" sz="${Math.round(st.sizePt * 100)}"${st.bold ? ' b="1"' : ''}${st.italic ? ' i="1"' : ''}${base} dirty="0">${fill(st.color)}<a:latin typeface="${xesc(font)}"/><a:cs typeface="${xesc(font)}"/></a:rPr><a:t>${xtext(r.text)}</a:t></a:r>`;
    })
    .join('');
}

/** A text box (no wrapping, no insets) whose first baseline sits where the SVG puts it. */
export function textBox(id: number, name: string, box: { x: number; y: number; w: number; h: number }, text: string, st: RunStyle, o: { align?: 'start' | 'middle' | 'end'; vertical?: boolean; rotation?: number } = {}): string {
  const algn = o.align === 'middle' ? 'ctr' : o.align === 'end' ? 'r' : 'l';
  const paras = text
    .split('\n')
    .map((l) => `<a:p><a:pPr algn="${algn}"><a:lnSpc><a:spcPct val="100000"/></a:lnSpc></a:pPr>${runs(l, st)}</a:p>`)
    .join('');
  const vert = o.vertical ? ' vert="vert270"' : '';
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${xesc(name)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr>${xfrm(box.x, box.y, box.w, box.h, o.rotation)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
    `<p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="${o.vertical ? 'ctr' : 't'}" anchorCtr="0" rtlCol="0"${vert}><a:noAutofit/></a:bodyPr><a:lstStyle/>${paras}</p:txBody></p:sp>`
  );
}

function line(st: { stroke: string; strokePt: number; dashed: boolean }, ends = ''): string {
  return `<a:ln w="${Math.round(st.strokePt * 12700)}">${fill(st.stroke)}${st.dashed ? '<a:prstDash val="dash"/>' : ''}${ends}</a:ln>`;
}

const HEAD: Partial<Record<ArrowHead, string>> = { filled: 'triangle', open: 'arrow', stealth: 'stealth', dot: 'oval', none: 'none' };
/** Arrow heads PowerPoint can draw natively ('bar' cannot). */
export const nativeHeads = (it: ShapeItem) => (it.head ?? (it.type === 'arrow' ? 'filled' : 'none')) in HEAD && (it.tail ?? 'none') in HEAD;

function headSize(it: ShapeItem): string {
  const s = (it.headScale ?? 1) * Math.max(1.4, it.strokePt * PT_TO_MM * 5) / Math.max(0.1, it.strokePt * PT_TO_MM);
  const k = s < 3 ? 'sm' : s < 6 ? 'med' : 'lg';
  return `w="${k}" len="${k}"`;
}

export function shape(id: number, it: ShapeItem): string {
  const name = it.type === 'rect' ? 'Box' : it.type === 'ellipse' ? 'Ellipse' : it.type === 'arrow' ? 'Arrow' : 'Line';
  const nv = `<p:nvSpPr><p:cNvPr id="${id}" name="${name} ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>`;
  if (it.type === 'rect' || it.type === 'ellipse') {
    const x = Math.min(it.x, it.x + it.w);
    const y = Math.min(it.y, it.y + it.h);
    return `<p:sp>${nv}<p:spPr>${xfrm(x, y, it.w, it.h, it.rotation)}<a:prstGeom prst="${it.type === 'rect' ? 'rect' : 'ellipse'}"><a:avLst/></a:prstGeom>${fill(it.fill)}${line(it)}</p:spPr></p:sp>`;
  }
  // DrawingML: headEnd is at the path start, tailEnd at its end (our "head").
  const head = HEAD[it.head ?? (it.type === 'arrow' ? 'filled' : 'none')] ?? 'none';
  const tail = HEAD[it.tail ?? 'none'] ?? 'none';
  const sz = headSize(it);
  const ends = `<a:headEnd type="${tail}"${tail !== 'none' ? ` ${sz}` : ''}/><a:tailEnd type="${head}"${head !== 'none' ? ` ${sz}` : ''}/>`;
  const x = Math.min(it.x, it.x + it.w);
  const y = Math.min(it.y, it.y + it.h);
  return `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${id}" name="${name} ${id}"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>${xfrm(x, y, it.w, it.h, it.rotation, it.w < 0, it.h < 0)}<a:prstGeom prst="line"><a:avLst/></a:prstGeom>${line(it, ends)}</p:spPr></p:cxnSp>`;
}

export function picture(id: number, name: string, descr: string, box: { x: number; y: number; w: number; h: number }, pngRel: string, svgRel?: string): string {
  const svg = svgRel
    ? `<a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${svgRel}"/></a:ext></a:extLst>`
    : '';
  return (
    `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${xesc(name)}" descr="${xtext(descr)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>` +
    `<p:blipFill><a:blip r:embed="${pngRel}">${svg}</a:blip><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
    `<p:spPr>${xfrm(box.x, box.y, box.w, box.h)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`
  );
}

/** Text item → text box, unless it needs typesetting (LaTeX), which goes as a picture. */
export function textItem(id: number, it: TextItem, project: Project): string {
  const st: RunStyle = { family: it.fontFamily ?? project.style.fontFamily, sizePt: it.sizePt, bold: it.bold, italic: it.italic, color: it.color };
  return textBox(id, `Text ${id}`, it, it.text, st, { align: it.align, vertical: it.vertical, rotation: it.rotation });
}

export function labelBox(id: number, l: LabelPos, project: Project): string {
  const st = project.style;
  const fs = st.labelSizePt * PT_TO_MM;
  const w = Math.max(fs, l.text.length * fs * 0.7);
  return textBox(id, `Label ${l.text}`, { x: l.x, y: l.y - fs * TEXT_ASCENT, w, h: fs * 1.2 }, l.text, { family: st.fontFamily, sizePt: st.labelSizePt, bold: st.labelBold, italic: false, color: l.color });
}

/** Items that go as native objects rather than pictures. */
export function isNative(it: Item): boolean {
  if (it.type === 'text') return !it.latex;
  if (it.type === 'rect' || it.type === 'ellipse') return true;
  if (it.type === 'line' || it.type === 'arrow') return nativeHeads(it);
  return false;
}

// ---------- package ----------

export interface Slide {
  shapes: string[];
  background?: string;
  /** rId → media file name (in ppt/media/). rId1 is the layout. */
  rels: Map<string, string>;
}

function slideXml(s: Slide): string {
  const bg = s.background && s.background !== 'none' ? `<p:bg><p:bgPr>${fill(s.background)}<a:effectLst/></p:bgPr></p:bg>` : '';
  return (
    `${XML}<p:sld ${NS}><p:cSld>${bg}<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
    `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>` +
    s.shapes.join('') +
    `</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`
  );
}

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (list: [string, string, string][]) =>
  `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${type.startsWith('http') ? type : `${REL}/${type}`}" Target="${xesc(target)}"/>`).join('')}</Relationships>`;

const THEME = `${XML}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Pub-Figurine"><a:themeElements>
<a:clrScheme name="Pub-Figurine"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F2937"/></a:dk2><a:lt2><a:srgbClr val="F3F4F6"/></a:lt2><a:accent1><a:srgbClr val="0072B2"/></a:accent1><a:accent2><a:srgbClr val="E69F00"/></a:accent2><a:accent3><a:srgbClr val="009E73"/></a:accent3><a:accent4><a:srgbClr val="D55E00"/></a:accent4><a:accent5><a:srgbClr val="CC79A7"/></a:accent5><a:accent6><a:srgbClr val="56B4E9"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme>
<a:fontScheme name="Pub-Figurine"><a:majorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>
<a:fmtScheme name="Pub-Figurine"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>
<a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>
<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>
<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>
</a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`;

const GROUP = `<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>`;
const MASTER = `${XML}<p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${GROUP}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="2400"/></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr><a:defRPr sz="1200"/></a:lvl1pPr></p:bodyStyle><p:otherStyle><a:lvl1pPr><a:defRPr sz="1200"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
const LAYOUT = `${XML}<p:sldLayout ${NS} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>${GROUP}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;

/** Assemble the .pptx (a zip of XML parts). All slides share one size, the first page's. */
export function buildPptx(slides: Slide[], media: Map<string, Uint8Array>, size: { widthMm: number; heightMm: number }, title: string, when = new Date()): Uint8Array {
  // PowerPoint accepts slides from 1 to 56 inches a side.
  const cx = Math.max(914400, Math.min(51206400, emu(size.widthMm)));
  const cy = Math.max(914400, Math.min(51206400, emu(size.heightMm)));
  const enc = new TextEncoder();
  const z: Zippable = {};
  const put = (path: string, s: string) => (z[path] = enc.encode(s));

  put(
    '[Content_Types].xml',
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="svg" ContentType="image/svg+xml"/>` +
      `<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>` +
      `<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>` +
      `<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>` +
      `<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>` +
      `<Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>` +
      `<Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/>` +
      `<Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/>` +
      `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
      `<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>` +
      slides.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join('') +
      `</Types>`,
  );
  put(
    '_rels/.rels',
    rels([
      ['rId1', 'officeDocument', 'ppt/presentation.xml'],
      ['rId2', 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', 'docProps/core.xml'],
      ['rId3', 'extended-properties', 'docProps/app.xml'],
    ]),
  );
  const iso = when.toISOString().replace(/\.\d+Z$/, 'Z');
  put(
    'docProps/core.xml',
    `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xtext(title)}</dc:title><dc:creator>Pub-Figurine</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${iso}</dcterms:modified></cp:coreProperties>`,
  );
  put('docProps/app.xml', `${XML}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Pub-Figurine</Application><Slides>${slides.length}</Slides></Properties>`);
  put(
    'ppt/presentation.xml',
    `${XML}<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${10 + i}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${cx}" cy="${cy}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
  );
  put(
    'ppt/_rels/presentation.xml.rels',
    rels([
      ['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'],
      ['rId2', 'presProps', 'presProps.xml'],
      ['rId3', 'viewProps', 'viewProps.xml'],
      ['rId4', 'theme', 'theme/theme1.xml'],
      ['rId5', 'tableStyles', 'tableStyles.xml'],
      ...slides.map((_, i) => [`rId${10 + i}`, 'slide', `slides/slide${i + 1}.xml`] as [string, string, string]),
    ]),
  );
  put('ppt/presProps.xml', `${XML}<p:presentationPr ${NS}/>`);
  put('ppt/viewProps.xml', `${XML}<p:viewPr ${NS}><p:gridSpacing cx="36000" cy="36000"/></p:viewPr>`);
  put('ppt/tableStyles.xml', `${XML}<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`);
  put('ppt/theme/theme1.xml', THEME);
  put('ppt/slideMasters/slideMaster1.xml', MASTER);
  put('ppt/slideMasters/_rels/slideMaster1.xml.rels', rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'theme', '../theme/theme1.xml']]));
  put('ppt/slideLayouts/slideLayout1.xml', LAYOUT);
  put('ppt/slideLayouts/_rels/slideLayout1.xml.rels', rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']]));
  slides.forEach((s, i) => {
    put(`ppt/slides/slide${i + 1}.xml`, slideXml(s));
    put(
      `ppt/slides/_rels/slide${i + 1}.xml.rels`,
      rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ...[...s.rels].map(([id, f]) => [id, 'image', `../media/${f}`] as [string, string, string])]),
    );
  });
  for (const [name, bytes] of media) z[`ppt/media/${name}`] = [bytes, { level: 0 }];
  return zipSync(z, { level: 6 });
}

/** Region (mm) a picture of this item covers: its box (rotation included) plus room for strokes and tick labels. */
export function pictureBox(it: Item, bb: { x: number; y: number; w: number; h: number }): { x: number; y: number; w: number; h: number } {
  const pad = it.type === 'image' ? 0.3 : it.type === 'colorbar' ? 6 : it.type === 'bracket' ? 4 : 1;
  return { x: bb.x - pad, y: bb.y - pad, w: bb.w + 2 * pad, h: bb.h + 2 * pad };
}

export type { Page };
