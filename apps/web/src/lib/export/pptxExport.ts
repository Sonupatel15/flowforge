/**
 * Dependency-free PowerPoint (.pptx) writer. Each slide gets an editable title,
 * an optional PNG scaled to fit, and an optional editable caption.
 */

import { createZip, type ZipEntry } from './zip';

export interface PptxSlide {
  title: string;
  image?: { png: Uint8Array; width: number; height: number };
  caption?: string;
}

export interface PptxOptions {
  title?: string;
  author?: string;
}

interface Rect {
  x: number;
  y: number;
  cx: number;
  cy: number;
}

// Sizes are in EMU (914400 per inch). 16:9 widescreen slide.
const SLIDE_WIDTH = 12192000;
const SLIDE_HEIGHT = 6858000;
const MARGIN = 457200;
const GAP = 182880;
const TITLE_HEIGHT = 914400;
const CAPTION_HEIGHT = 685800;
const TITLE_FONT_SIZE = 2800;
const CAPTION_FONT_SIZE = 1600;

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const REL_TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PML_NAMESPACES = `xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}"`;
const CT_PML = 'application/vnd.openxmlformats-officedocument.presentationml';

// XML 1.0 forbids most control characters, even escaped.
// eslint-disable-next-line no-control-regex
const INVALID_XML_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

function escapeXml(value: string): string {
  return value
    .replace(INVALID_XML_CHARS, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

interface Relationship {
  id: string;
  type: string;
  target: string;
}

function relationshipsXml(relationships: Relationship[]): string {
  const items = relationships
    .map((rel) => `<Relationship Id="${rel.id}" Type="${rel.type}" Target="${rel.target}"/>`)
    .join('');
  return `${XML_HEADER}<Relationships xmlns="${NS_PKG_REL}">${items}</Relationships>`;
}

function contentTypesXml(slideCount: number): string {
  const overrides: Array<[string, string]> = [
    ['/ppt/presentation.xml', `${CT_PML}.presentation.main+xml`],
    ['/ppt/slideMasters/slideMaster1.xml', `${CT_PML}.slideMaster+xml`],
    ['/ppt/slideLayouts/slideLayout1.xml', `${CT_PML}.slideLayout+xml`],
    ['/ppt/theme/theme1.xml', 'application/vnd.openxmlformats-officedocument.theme+xml'],
    ['/ppt/presProps.xml', `${CT_PML}.presProps+xml`],
    ['/ppt/viewProps.xml', `${CT_PML}.viewProps+xml`],
    ['/ppt/tableStyles.xml', `${CT_PML}.tableStyles+xml`],
    ['/docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml'],
    ['/docProps/app.xml', 'application/vnd.openxmlformats-officedocument.extended-properties+xml'],
  ];
  for (let n = 1; n <= slideCount; n += 1) {
    overrides.push([`/ppt/slides/slide${n}.xml`, `${CT_PML}.slide+xml`]);
  }
  const overrideXml = overrides
    .map(([part, type]) => `<Override PartName="${part}" ContentType="${type}"/>`)
    .join('');
  return (
    `${XML_HEADER}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Default Extension="png" ContentType="image/png"/>' +
    `${overrideXml}</Types>`
  );
}

function rootRelationshipsXml(): string {
  return relationshipsXml([
    { id: 'rId1', type: `${REL_TYPE}/officeDocument`, target: 'ppt/presentation.xml' },
    {
      id: 'rId2',
      type: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties',
      target: 'docProps/core.xml',
    },
    { id: 'rId3', type: `${REL_TYPE}/extended-properties`, target: 'docProps/app.xml' },
  ]);
}

function corePropertiesXml(title: string, author: string): string {
  // W3CDTF without fractional seconds, which some Office versions reject.
  const now = `${new Date().toISOString().slice(0, 19)}Z`;
  return (
    `${XML_HEADER}<cp:coreProperties ` +
    'xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
    'xmlns:dcmitype="http://purl.org/dc/dcmitype/" ' +
    'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    `<dc:title>${escapeXml(title)}</dc:title>` +
    `<dc:creator>${escapeXml(author)}</dc:creator>` +
    `<cp:lastModifiedBy>${escapeXml(author)}</cp:lastModifiedBy>` +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created>` +
    `<dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified>` +
    '</cp:coreProperties>'
  );
}

function appPropertiesXml(slideCount: number): string {
  return (
    `${XML_HEADER}<Properties ` +
    'xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" ' +
    'xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
    '<Application>FlowForge</Application>' +
    '<PresentationFormat>Widescreen</PresentationFormat>' +
    `<Slides>${slideCount}</Slides>` +
    '</Properties>'
  );
}

function presentationXml(slideCount: number): string {
  const slideIds = Array.from(
    { length: slideCount },
    // rId1 is the slide master, so slides start at rId2.
    (_, index) => `<p:sldId id="${256 + index}" r:id="rId${index + 2}"/>`,
  ).join('');
  return (
    `${XML_HEADER}<p:presentation ${PML_NAMESPACES} saveSubsetFonts="1">` +
    '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>' +
    `<p:sldIdLst>${slideIds}</p:sldIdLst>` +
    `<p:sldSz cx="${SLIDE_WIDTH}" cy="${SLIDE_HEIGHT}"/>` +
    '<p:notesSz cx="6858000" cy="9144000"/>' +
    '</p:presentation>'
  );
}

function presentationRelationshipsXml(slideCount: number): string {
  const relationships: Relationship[] = [
    { id: 'rId1', type: `${REL_TYPE}/slideMaster`, target: 'slideMasters/slideMaster1.xml' },
  ];
  for (let n = 1; n <= slideCount; n += 1) {
    relationships.push({ id: `rId${n + 1}`, type: `${REL_TYPE}/slide`, target: `slides/slide${n}.xml` });
  }
  const next = slideCount + 2;
  relationships.push(
    { id: `rId${next}`, type: `${REL_TYPE}/presProps`, target: 'presProps.xml' },
    { id: `rId${next + 1}`, type: `${REL_TYPE}/viewProps`, target: 'viewProps.xml' },
    { id: `rId${next + 2}`, type: `${REL_TYPE}/theme`, target: 'theme/theme1.xml' },
    { id: `rId${next + 3}`, type: `${REL_TYPE}/tableStyles`, target: 'tableStyles.xml' },
  );
  return relationshipsXml(relationships);
}

const EMPTY_GROUP_SHAPE =
  '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
  '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/>' +
  '<a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

function slideMasterXml(): string {
  const level = (size: number): string =>
    `<a:lvl1pPr><a:defRPr sz="${size}"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill>` +
    '<a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl1pPr>';
  return (
    `${XML_HEADER}<p:sldMaster ${PML_NAMESPACES}>` +
    '<p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>' +
    `<p:spTree>${EMPTY_GROUP_SHAPE}</p:spTree></p:cSld>` +
    '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" ' +
    'accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
    '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>' +
    `<p:txStyles><p:titleStyle>${level(4400)}</p:titleStyle>` +
    `<p:bodyStyle>${level(2800)}</p:bodyStyle>` +
    `<p:otherStyle>${level(1800)}</p:otherStyle></p:txStyles>` +
    '</p:sldMaster>'
  );
}

function slideMasterRelationshipsXml(): string {
  return relationshipsXml([
    { id: 'rId1', type: `${REL_TYPE}/slideLayout`, target: '../slideLayouts/slideLayout1.xml' },
    { id: 'rId2', type: `${REL_TYPE}/theme`, target: '../theme/theme1.xml' },
  ]);
}

function slideLayoutXml(): string {
  return (
    `${XML_HEADER}<p:sldLayout ${PML_NAMESPACES} type="blank" preserve="1">` +
    `<p:cSld name="Blank"><p:spTree>${EMPTY_GROUP_SHAPE}</p:spTree></p:cSld>` +
    '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>' +
    '</p:sldLayout>'
  );
}

function slideLayoutRelationshipsXml(): string {
  return relationshipsXml([
    { id: 'rId1', type: `${REL_TYPE}/slideMaster`, target: '../slideMasters/slideMaster1.xml' },
  ]);
}

function themeXml(): string {
  const solid = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const line = `<a:ln w="9525">${solid}</a:ln>`;
  const effect = '<a:effectStyle><a:effectLst/></a:effectStyle>';
  const font = '<a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/>';
  const accents = ['4F46E5', '0EA5E9', '10B981', 'F59E0B', 'EF4444', '8B5CF6']
    .map((hex, index) => `<a:accent${index + 1}><a:srgbClr val="${hex}"/></a:accent${index + 1}>`)
    .join('');
  return (
    `${XML_HEADER}<a:theme xmlns:a="${NS_A}" name="FlowForge">` +
    '<a:themeElements>' +
    '<a:clrScheme name="FlowForge">' +
    '<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1>' +
    '<a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>' +
    '<a:dk2><a:srgbClr val="1F2937"/></a:dk2>' +
    '<a:lt2><a:srgbClr val="F3F4F6"/></a:lt2>' +
    accents +
    '<a:hlink><a:srgbClr val="2563EB"/></a:hlink>' +
    '<a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink>' +
    '</a:clrScheme>' +
    `<a:fontScheme name="FlowForge"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme>` +
    '<a:fmtScheme name="FlowForge">' +
    `<a:fillStyleLst>${solid.repeat(3)}</a:fillStyleLst>` +
    `<a:lnStyleLst>${line.repeat(3)}</a:lnStyleLst>` +
    `<a:effectStyleLst>${effect.repeat(3)}</a:effectStyleLst>` +
    `<a:bgFillStyleLst>${solid.repeat(3)}</a:bgFillStyleLst>` +
    '</a:fmtScheme>' +
    '</a:themeElements>' +
    '<a:objectDefaults/><a:extraClrSchemeLst/>' +
    '</a:theme>'
  );
}

function presPropsXml(): string {
  return `${XML_HEADER}<p:presentationPr ${PML_NAMESPACES}/>`;
}

function viewPropsXml(): string {
  return (
    `${XML_HEADER}<p:viewPr ${PML_NAMESPACES}>` +
    '<p:gridSpacing cx="76200" cy="76200"/>' +
    '</p:viewPr>'
  );
}

function tableStylesXml(): string {
  // The default GUID is PowerPoint's built-in "Medium Style 2 - Accent 1".
  return `${XML_HEADER}<a:tblStyleLst xmlns:a="${NS_A}" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`;
}

function transformXml(rect: Rect): string {
  return `<a:xfrm><a:off x="${rect.x}" y="${rect.y}"/><a:ext cx="${rect.cx}" cy="${rect.cy}"/></a:xfrm>`;
}

interface TextBoxSpec {
  id: number;
  name: string;
  text: string;
  rect: Rect;
  fontSize: number;
  bold: boolean;
  anchor: 't' | 'ctr' | 'b';
}

function textBoxXml(spec: TextBoxSpec): string {
  const boldAttribute = spec.bold ? ' b="1"' : '';
  const runProperties = `sz="${spec.fontSize}"${boldAttribute}`;
  // One paragraph per line so multi-line text stays editable line by line.
  const paragraphs = spec.text
    .split(/\r?\n/)
    .map((line) => {
      if (!line) return `<a:p><a:endParaRPr ${runProperties}/></a:p>`;
      return `<a:p><a:r><a:rPr ${runProperties}/><a:t>${escapeXml(line)}</a:t></a:r></a:p>`;
    })
    .join('');
  return (
    '<p:sp>' +
    `<p:nvSpPr><p:cNvPr id="${spec.id}" name="${escapeXml(spec.name)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr>${transformXml(spec.rect)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
    `<p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="${spec.anchor}"><a:normAutofit/></a:bodyPr>` +
    `<a:lstStyle/>${paragraphs}</p:txBody>` +
    '</p:sp>'
  );
}

function pictureXml(id: number, description: string, relationshipId: string, rect: Rect): string {
  return (
    '<p:pic>' +
    `<p:nvPicPr><p:cNvPr id="${id}" name="Image ${id}" descr="${escapeXml(description)}"/>` +
    '<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>' +
    `<p:blipFill><a:blip r:embed="${relationshipId}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
    `<p:spPr>${transformXml(rect)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
    '</p:pic>'
  );
}

/** Largest rect with the image's aspect ratio that fits inside `area`, centred. */
function fitImage(width: number, height: number, area: Rect): Rect {
  const scale = Math.min(area.cx / width, area.cy / height);
  const cx = Math.round(width * scale);
  const cy = Math.round(height * scale);
  return {
    x: area.x + Math.round((area.cx - cx) / 2),
    y: area.y + Math.round((area.cy - cy) / 2),
    cx,
    cy,
  };
}

function slideXml(slide: PptxSlide, imageRelationshipId: string): string {
  const contentWidth = SLIDE_WIDTH - 2 * MARGIN;
  const titleRect: Rect = { x: MARGIN, y: MARGIN, cx: contentWidth, cy: TITLE_HEIGHT };
  const bodyTop = MARGIN + TITLE_HEIGHT + GAP;
  const bodyBottom = SLIDE_HEIGHT - MARGIN;
  const caption = slide.caption?.trim() ? slide.caption : undefined;

  const shapes = [
    textBoxXml({
      id: 2,
      name: 'Title',
      text: slide.title,
      rect: titleRect,
      fontSize: TITLE_FONT_SIZE,
      bold: true,
      anchor: 'b',
    }),
  ];

  let captionRect: Rect = { x: MARGIN, y: bodyTop, cx: contentWidth, cy: bodyBottom - bodyTop };
  if (slide.image) {
    const captionTop = bodyBottom - CAPTION_HEIGHT;
    const imageBottom = caption ? captionTop - GAP : bodyBottom;
    const imageArea: Rect = { x: MARGIN, y: bodyTop, cx: contentWidth, cy: imageBottom - bodyTop };
    const imageRect = fitImage(slide.image.width, slide.image.height, imageArea);
    shapes.push(pictureXml(3, slide.title, imageRelationshipId, imageRect));
    captionRect = { x: MARGIN, y: captionTop, cx: contentWidth, cy: CAPTION_HEIGHT };
  }
  if (caption) {
    shapes.push(
      textBoxXml({
        id: 4,
        name: 'Caption',
        text: caption,
        rect: captionRect,
        fontSize: CAPTION_FONT_SIZE,
        bold: false,
        anchor: 't',
      }),
    );
  }

  return (
    `${XML_HEADER}<p:sld ${PML_NAMESPACES}>` +
    `<p:cSld><p:spTree>${EMPTY_GROUP_SHAPE}${shapes.join('')}</p:spTree></p:cSld>` +
    '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>' +
    '</p:sld>'
  );
}

function assertValidImage(slide: PptxSlide, index: number): void {
  if (!slide.image) return;
  const { width, height, png } = slide.image;
  const validSize = Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0;
  if (!validSize) {
    throw new Error(`Slide ${index + 1} has an invalid image size (${width}×${height})`);
  }
  if (png.length === 0) {
    throw new Error(`Slide ${index + 1} has an empty image`);
  }
}

export function buildPptx(slides: PptxSlide[], options: PptxOptions = {}): Uint8Array {
  if (slides.length === 0) throw new Error('Nothing to export');
  slides.forEach(assertValidImage);

  const slideCount = slides.length;
  const entries: ZipEntry[] = [
    // [Content_Types].xml must be the first part for some strict readers.
    { path: '[Content_Types].xml', data: contentTypesXml(slideCount) },
    { path: '_rels/.rels', data: rootRelationshipsXml() },
    {
      path: 'docProps/core.xml',
      data: corePropertiesXml(options.title ?? slides[0].title, options.author ?? 'FlowForge'),
    },
    { path: 'docProps/app.xml', data: appPropertiesXml(slideCount) },
    { path: 'ppt/presentation.xml', data: presentationXml(slideCount) },
    { path: 'ppt/_rels/presentation.xml.rels', data: presentationRelationshipsXml(slideCount) },
    { path: 'ppt/slideMasters/slideMaster1.xml', data: slideMasterXml() },
    { path: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', data: slideMasterRelationshipsXml() },
    { path: 'ppt/slideLayouts/slideLayout1.xml', data: slideLayoutXml() },
    { path: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', data: slideLayoutRelationshipsXml() },
    { path: 'ppt/theme/theme1.xml', data: themeXml() },
    { path: 'ppt/presProps.xml', data: presPropsXml() },
    { path: 'ppt/viewProps.xml', data: viewPropsXml() },
    { path: 'ppt/tableStyles.xml', data: tableStylesXml() },
  ];

  let imageCount = 0;
  slides.forEach((slide, index) => {
    const slideNumber = index + 1;
    const relationships: Relationship[] = [
      { id: 'rId1', type: `${REL_TYPE}/slideLayout`, target: '../slideLayouts/slideLayout1.xml' },
    ];
    const imageRelationshipId = 'rId2';
    if (slide.image) {
      imageCount += 1;
      const mediaName = `image${imageCount}.png`;
      entries.push({ path: `ppt/media/${mediaName}`, data: slide.image.png });
      relationships.push({ id: imageRelationshipId, type: `${REL_TYPE}/image`, target: `../media/${mediaName}` });
    }
    entries.push(
      { path: `ppt/slides/slide${slideNumber}.xml`, data: slideXml(slide, imageRelationshipId) },
      { path: `ppt/slides/_rels/slide${slideNumber}.xml.rels`, data: relationshipsXml(relationships) },
    );
  });

  return createZip(entries);
}
