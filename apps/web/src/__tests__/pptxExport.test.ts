import { describe, expect, it } from 'vitest';

import { buildPptx, type PptxSlide } from '@/lib/export/pptxExport';
import { crc32, createZip, readZip } from '@/lib/export/zip';

const PNG_1X1 = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='),
  (char) => char.charCodeAt(0),
);

const REQUIRED_PARTS = [
  '[Content_Types].xml',
  '_rels/.rels',
  'docProps/core.xml',
  'docProps/app.xml',
  'ppt/presentation.xml',
  'ppt/_rels/presentation.xml.rels',
  'ppt/slideMasters/slideMaster1.xml',
  'ppt/slideMasters/_rels/slideMaster1.xml.rels',
  'ppt/slideLayouts/slideLayout1.xml',
  'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
  'ppt/theme/theme1.xml',
  'ppt/presProps.xml',
  'ppt/viewProps.xml',
  'ppt/tableStyles.xml',
];

const decoder = new TextDecoder();

function text(files: Map<string, Uint8Array>, path: string): string {
  const data = files.get(path);
  if (!data) throw new Error(`Missing part ${path}`);
  return decoder.decode(data);
}

/**
 * Small XML well-formedness check (the test environment has no DOMParser):
 * balanced tags, a single root, well-formed attributes, no stray `<` and
 * only known or numeric entities.
 */
function assertWellFormedXml(xml: string, label: string): void {
  const body = xml.replace(/^<\?xml[^?]*\?>\s*/, '');
  const tag = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y;
  const entity = /&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g;
  const stack: string[] = [];
  let roots = 0;
  let index = 0;

  // A stray `<` in text fails the tag match below, so text only needs an entity check.
  const checkText = (value: string): void => {
    if (value.replace(entity, '').includes('&')) throw new Error(`${label}: bare ampersand in "${value}"`);
  };

  while (index < body.length) {
    const nextTag = body.indexOf('<', index);
    const textEnd = nextTag === -1 ? body.length : nextTag;
    const between = body.slice(index, textEnd);
    if (stack.length === 0 && between.trim()) throw new Error(`${label}: text outside the root element`);
    checkText(between);
    if (nextTag === -1) break;

    tag.lastIndex = nextTag;
    const match = tag.exec(body);
    if (!match) throw new Error(`${label}: malformed tag at ${nextTag}: ${body.slice(nextTag, nextTag + 60)}`);
    const [whole, closing, name, attributes, selfClosing] = match;
    const attributeNames = [...attributes.matchAll(/([\w:.-]+)\s*=/g)].map((attr) => attr[1]);
    if (new Set(attributeNames).size !== attributeNames.length) {
      throw new Error(`${label}: duplicate attribute on <${name}>`);
    }
    checkText(attributes);

    if (closing) {
      if (selfClosing || attributes.trim()) throw new Error(`${label}: malformed closing tag </${name}>`);
      const open = stack.pop();
      if (open !== name) throw new Error(`${label}: </${name}> closes <${open ?? 'nothing'}>`);
    } else {
      if (stack.length === 0) roots += 1;
      if (!selfClosing) stack.push(name);
    }
    index = nextTag + whole.length;
  }

  if (stack.length > 0) throw new Error(`${label}: unclosed <${stack[stack.length - 1]}>`);
  if (roots !== 1) throw new Error(`${label}: expected one root element, found ${roots}`);
}

describe('zip', () => {
  it('computes the standard CRC-32 check value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it('round-trips entries, including non-ASCII names and content', () => {
    const binary = new Uint8Array([0, 1, 2, 254, 255]);
    const zip = createZip([
      { path: 'hello.txt', data: 'Hello, world' },
      { path: 'folder/naïve-文件.txt', data: 'Grüße — 你好 🚀' },
      { path: 'bin/data.bin', data: binary },
    ]);
    const files = readZip(zip);

    expect([...files.keys()]).toEqual(['hello.txt', 'folder/naïve-文件.txt', 'bin/data.bin']);
    expect(text(files, 'hello.txt')).toBe('Hello, world');
    expect(text(files, 'folder/naïve-文件.txt')).toBe('Grüße — 你好 🚀');
    expect(files.get('bin/data.bin')).toEqual(binary);
  });

  it('writes the UTF-8 flag and a matching end-of-central-directory record', () => {
    const zip = createZip([{ path: 'a.txt', data: 'a' }]);
    const view = new DataView(zip.buffer);

    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(6, true) & 0x0800).toBe(0x0800);
    expect(view.getUint32(zip.length - 22, true)).toBe(0x06054b50);
    expect(view.getUint16(zip.length - 12, true)).toBe(1);
  });

  it('rejects duplicate paths', () => {
    expect(() =>
      createZip([
        { path: 'a.txt', data: '1' },
        { path: 'a.txt', data: '2' },
      ]),
    ).toThrow(/Duplicate/);
  });
});

describe('buildPptx', () => {
  const slides: PptxSlide[] = [
    {
      title: 'Checkout <flow> & "payments"',
      image: { png: PNG_1X1, width: 1600, height: 900 },
      caption: "Step 1: user's cart\nStep 2: pay",
    },
    { title: 'Notes only', caption: 'No image on this slide' },
    { title: 'Tall diagram', image: { png: PNG_1X1, width: 300, height: 1200 } },
  ];

  it('throws when there is nothing to export', () => {
    expect(() => buildPptx([])).toThrow('Nothing to export');
  });

  it('rejects images with an invalid size', () => {
    expect(() => buildPptx([{ title: 'Bad', image: { png: PNG_1X1, width: 0, height: 10 } }])).toThrow(
      /invalid image size/,
    );
  });

  it('produces every required package part plus one part per slide and image', () => {
    const files = readZip(buildPptx(slides, { title: 'My story', author: 'Ada & co' }));

    for (const part of REQUIRED_PARTS) expect(files.has(part), part).toBe(true);
    for (let n = 1; n <= slides.length; n += 1) {
      expect(files.has(`ppt/slides/slide${n}.xml`)).toBe(true);
      expect(files.has(`ppt/slides/_rels/slide${n}.xml.rels`)).toBe(true);
    }
    expect([...files.keys()].filter((path) => /^ppt\/slides\/slide\d+\.xml$/.test(path))).toHaveLength(3);
    expect([...files.keys()].filter((path) => path.startsWith('ppt/media/'))).toEqual([
      'ppt/media/image1.png',
      'ppt/media/image2.png',
    ]);
    expect(files.get('ppt/media/image1.png')).toEqual(PNG_1X1);
    expect([...files.keys()][0]).toBe('[Content_Types].xml');
  });

  it('lists every slide in the content types, presentation and its relationships', () => {
    const files = readZip(buildPptx(slides));
    const contentTypes = text(files, '[Content_Types].xml');
    const presentation = text(files, 'ppt/presentation.xml');
    const presentationRels = text(files, 'ppt/_rels/presentation.xml.rels');

    expect(contentTypes).toContain('<Default Extension="png" ContentType="image/png"/>');
    for (let n = 1; n <= slides.length; n += 1) {
      expect(contentTypes).toContain(
        `<Override PartName="/ppt/slides/slide${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`,
      );
      expect(presentationRels).toContain(`Target="slides/slide${n}.xml"`);
    }
    expect(presentation.match(/<p:sldId /g)).toHaveLength(3);
    expect(presentation).toContain('<p:sldSz cx="12192000" cy="6858000"/>');
    expect(text(files, 'docProps/app.xml')).toContain('<Slides>3</Slides>');
  });

  it('writes titles and captions as escaped, editable text runs', () => {
    const files = readZip(buildPptx(slides, { title: 'Deck <1>', author: 'Ada & co' }));
    const first = text(files, 'ppt/slides/slide1.xml');

    expect(first).toContain('<a:t>Checkout &lt;flow&gt; &amp; &quot;payments&quot;</a:t>');
    expect(first).toContain('<a:t>Step 1: user&apos;s cart</a:t>');
    expect(first).toContain('<a:t>Step 2: pay</a:t>');
    expect(first).toContain('r:embed="rId2"');
    expect(text(files, 'ppt/slides/_rels/slide1.xml.rels')).toContain('Target="../media/image1.png"');
    expect(text(files, 'ppt/slides/slide2.xml')).not.toContain('<p:pic>');
    expect(text(files, 'ppt/slides/_rels/slide2.xml.rels')).not.toContain('media/');

    const core = text(files, 'docProps/core.xml');
    expect(core).toContain('<dc:title>Deck &lt;1&gt;</dc:title>');
    expect(core).toContain('<dc:creator>Ada &amp; co</dc:creator>');
  });

  it('fits images inside the slide, keeping their aspect ratio', () => {
    const files = readZip(buildPptx(slides));
    for (const n of [1, 3]) {
      const slide = text(files, `ppt/slides/slide${n}.xml`);
      const picture = slide.slice(slide.indexOf('<p:pic>'));
      const [, x, y] = picture.match(/<a:off x="(\d+)" y="(\d+)"\/>/) ?? [];
      const [, cx, cy] = picture.match(/<a:ext cx="(\d+)" cy="(\d+)"\/>/) ?? [];
      const rect = { x: Number(x), y: Number(y), cx: Number(cx), cy: Number(cy) };
      const image = slides[n - 1].image;
      if (!image) throw new Error('fixture slide has no image');

      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.cx).toBeLessThanOrEqual(12192000);
      expect(rect.y + rect.cy).toBeLessThanOrEqual(6858000);
      expect(rect.cx / rect.cy).toBeCloseTo(image.width / image.height, 2);
    }
  });

  it('emits only well-formed XML parts', () => {
    const files = readZip(buildPptx(slides, { title: 'A & B', author: '<me>' }));
    const xmlParts = [...files.keys()].filter((path) => /\.(xml|rels)$/.test(path));

    expect(xmlParts.length).toBe(REQUIRED_PARTS.length + slides.length * 2);
    for (const path of xmlParts) {
      expect(() => assertWellFormedXml(text(files, path), path)).not.toThrow();
    }
  });

  it('well-formedness check catches broken XML', () => {
    expect(() => assertWellFormedXml('<a><b></a></b>', 'mismatch')).toThrow();
    expect(() => assertWellFormedXml('<a>x & y</a>', 'ampersand')).toThrow();
    expect(() => assertWellFormedXml('<a/><b/>', 'two roots')).toThrow();
    expect(() => assertWellFormedXml('<a x="1" x="2"/>', 'duplicate attribute')).toThrow();
  });
});
