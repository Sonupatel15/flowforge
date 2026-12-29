import type { Story } from '@flowforge/shared';
import { describe, expect, it } from 'vitest';

import {
  addAltTextToSvg,
  addAltTextToSvgDataUrl,
  ALT_TEXT_MAX_LENGTH,
  describeDiagram,
  describeVersionDiff,
  toPngText,
} from '@/lib/altText';
import {
  buildPrintDeckHtml,
  dataUrlToBytes,
  frameCaption,
  frameDeckSlides,
  framesInReadingOrder,
  stepFocusNodeIds,
  storyDeckSlides,
} from '@/lib/export/deckCapture';
import {
  dataUrlByteLength,
  estimateEmbeddedSceneBytes,
  estimateImageBytes,
} from '@/lib/export/sizeEstimate';
import { buildStandaloneHtmlReport } from '@/lib/exportReport';
import { renderBoardToSvg } from '@/lib/nativeSvgExport';
import { embedPngText, extractPngText } from '@/lib/sceneEmbed';

import { edge, node } from './testFixtures';

function shop(): { nodes: ReturnType<typeof node>[]; edges: ReturnType<typeof edge>[] } {
  return {
    nodes: [
      node('web', { title: 'Web App', category: 'client' }),
      node('api', { title: 'Orders API', category: 'compute' }),
      node('worker', { title: 'Worker', category: 'compute' }),
      node('db', { title: 'Orders DB', category: 'database' }),
      node('note', { title: 'Remember PCI', shape: 'sticky' }),
      node('frame', { title: 'Backend', shape: 'frame', width: 2000, height: 2000 }),
    ],
    edges: [
      edge('e1', 'web', 'api', { label: 'REST' }),
      edge('e2', 'api', 'db'),
      edge('e3', 'api', 'worker', { direction: 'two-way' }),
    ],
  };
}

const story: Story = {
  id: 's1',
  name: 'Checkout',
  steps: [
    {
      id: 'a',
      targetType: 'node',
      targetId: 'api',
      title: 'API receives order',
      caption: 'Validates',
    },
    { id: 'b', targetType: 'edge', targetId: 'e2', title: '', caption: '' },
    { id: 'c', targetType: 'node', targetId: 'gone', title: 'Missing', caption: '' },
  ],
};

describe('describeDiagram', () => {
  it('summarises counts, categories, groups, connections and stories', () => {
    const { nodes, edges } = shop();
    const alt = describeDiagram({ name: 'Shop', nodes, edges, stories: [story] });
    expect(alt.title).toBe('Shop');
    expect(alt.description).toContain(
      'Diagram “Shop”: 4 components, 3 connections, 1 group, 1 note.',
    );
    expect(alt.description).toContain('Compute & API: Orders API, Worker');
    expect(alt.description).toContain('Groups: Backend.');
    expect(alt.description).toContain('Web App → Orders API (REST)');
    expect(alt.description).toContain('Orders API ↔ Worker');
    expect(alt.description).toContain('Stories: Checkout (3 steps).');
  });

  it('describes only the given items and leaves out stories', () => {
    const { nodes, edges } = shop();
    const alt = describeDiagram({
      name: 'Shop',
      nodes,
      edges,
      stories: [story],
      nodeIds: ['api', 'db'],
    });
    expect(alt.title).toBe('Shop (selection)');
    expect(alt.description).toContain('Part of diagram “Shop”: 2 components, 1 connection.');
    expect(alt.description).not.toContain('Web App');
    expect(alt.description).not.toContain('Stories');
  });

  it('handles empty sheets and caps the length', () => {
    expect(describeDiagram({ name: '', nodes: [], edges: [] }).description).toBe(
      'Diagram “Untitled” is empty.',
    );
    const many = Array.from({ length: 200 }, (_, index) =>
      node(`n${index}`, {
        title: `Component number ${index} with a long name`,
        category: 'compute',
      }),
    );
    const links = many
      .slice(1)
      .map((item, index) => edge(`e${index}`, 'n0', item.id, { label: 'calls' }));
    const alt = describeDiagram({ name: 'Big', nodes: many, edges: links });
    expect(alt.description.length).toBeLessThanOrEqual(ALT_TEXT_MAX_LENGTH);
    expect(
      describeDiagram({ name: 'Big', nodes: many, edges: links }, 80).description.length,
    ).toBeLessThanOrEqual(80);
  });

  it('describes a version comparison', () => {
    const alt = describeVersionDiff('Shop', 'v1', 'Current sheet', {
      added: 2,
      removed: 0,
      moved: 1,
      changed: 0,
    });
    expect(alt.title).toBe('Shop: v1 → Current sheet');
    expect(alt.description).toContain('2 added, 1 moved.');
  });
});

describe('alt text in files', () => {
  it('makes PNG text ASCII-only', () => {
    expect(toPngText('A → B “x” — café…')).toBe('A -> B "x" - cafe...');
    expect(toPngText('日本')).toBe('??');
  });

  it('round-trips a Description chunk through a PNG', () => {
    const png = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      // IEND chunk
      0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
    ]);
    const withText = embedPngText(png, 'Description', toPngText('Web → API'));
    expect(extractPngText(withText, 'Description')).toBe('Web -> API');
  });

  it('adds role, aria-labelledby, <title> and <desc> to an SVG', () => {
    const svg =
      '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="10"><rect/></svg>';
    const result = addAltTextToSvg(svg, { title: 'A & B', description: '<desc>' });
    expect(result).toContain(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" role="img" aria-labelledby="ff-alt-title ff-alt-desc"><title id="ff-alt-title">A &amp; B</title><desc id="ff-alt-desc">&lt;desc&gt;</desc><rect/>',
    );
    // An SVG that already has a title is left alone.
    expect(addAltTextToSvg(result, { title: 'x', description: 'y' })).toBe(result);
  });

  it('adds alt text to base64 and URL-encoded SVG data URLs', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
    const alt = { title: 'T', description: 'D' };
    for (const dataUrl of [
      `data:image/svg+xml;base64,${btoa(svg)}`,
      `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    ]) {
      const decoded = decodeURIComponent(addAltTextToSvgDataUrl(dataUrl, alt).split(',')[1]);
      expect(decoded).toContain('<desc id="ff-alt-desc">D</desc>');
    }
  });

  it('native SVG gets <desc> and aria-labelledby only when a description is given', () => {
    const { nodes, edges } = shop();
    const plain = renderBoardToSvg({ nodes, edges }, { title: 'Shop' }).svg;
    expect(plain).toContain('<title>Shop</title>');
    expect(plain).not.toContain('role="img"');
    const described = renderBoardToSvg(
      { nodes, edges },
      { title: 'Shop', description: 'A & B' },
    ).svg;
    expect(described).toContain('role="img" aria-labelledby="ff-svg-title ff-svg-desc"');
    expect(described).toContain('<title id="ff-svg-title">Shop</title>');
    expect(described).toContain('<desc id="ff-svg-desc">A &amp; B</desc>');
  });

  it('reports use the alt text, table header scopes and a main landmark', () => {
    const { nodes, edges } = shop();
    const html = buildStandaloneHtmlReport(
      { name: 'Shop', description: '', nodes, edges, stories: [], comments: [] },
      'data:image/png;base64,AAAA',
      { diagramAlt: 'Diagram “Shop”: 4 components' },
    );
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('alt="Diagram “Shop”: 4 components"');
    expect(html).toContain('<th scope="col">Relationship</th>');
    expect(html).toContain('<main class="container">');
    expect(html).toContain('aria-label="Filter roles and connections"');
  });
});

describe('size estimates', () => {
  it('measures data URLs', () => {
    expect(dataUrlByteLength(`data:image/png;base64,${btoa('hello')}`)).toBe(5);
    expect(dataUrlByteLength(`data:image/svg+xml;charset=utf-8,${encodeURIComponent('<é>')}`)).toBe(
      4,
    );
  });

  it('estimates raster sizes from pixels, or from a rendered sample', () => {
    expect(estimateImageBytes({ format: 'png', width: 0, height: 100 })).toBe(0);
    expect(estimateImageBytes({ format: 'png', width: 1000, height: 1000 })).toBe(200_000);
    const sample = { format: 'png' as const, bytes: 50_000, width: 500, height: 500 };
    // Same pixels → the sample's size; 4× the pixels → less than 4× the bytes.
    expect(estimateImageBytes({ format: 'png', width: 500, height: 500, sample })).toBe(50_000);
    const doubled = estimateImageBytes({ format: 'png', width: 1000, height: 1000, sample });
    expect(doubled).toBeGreaterThan(50_000);
    expect(doubled).toBeLessThan(200_000);
    // A PNG sample still informs a WebP estimate.
    expect(estimateImageBytes({ format: 'webp', width: 500, height: 500, sample })).toBe(17_500);
  });

  it('uses an SVG sample as is and otherwise counts items', () => {
    const sample = { format: 'svg' as const, bytes: 1234, width: 10, height: 10 };
    expect(estimateImageBytes({ format: 'svg', width: 999, height: 999, sample })).toBe(1234);
    expect(
      estimateImageBytes({ format: 'svg', width: 10, height: 10, nodeCount: 2, edgeCount: 1 }),
    ).toBe(8000 + 7000 + 1200);
    expect(estimateEmbeddedSceneBytes(30_000)).toBe(8000);
  });
});

describe('deck slides', () => {
  it('orders frames by row, then left to right', () => {
    const frames = [
      node('c', { shape: 'frame', position: { x: 0, y: 900 } }),
      node('b', { shape: 'frame', position: { x: 500, y: 20 } }),
      node('a', { shape: 'frame', position: { x: 0, y: 60 } }),
      node('card', { position: { x: 0, y: 0 } }),
    ];
    expect(framesInReadingOrder(frames).map((frame) => frame.id)).toEqual(['a', 'b', 'c']);
  });

  it('captures a step target with its neighbours, or a connection with its ends', () => {
    const { nodes, edges } = shop();
    expect(stepFocusNodeIds({ targetType: 'node', targetId: 'api' }, nodes, edges).sort()).toEqual([
      'api',
      'db',
      'web',
      'worker',
    ]);
    expect(stepFocusNodeIds({ targetType: 'edge', targetId: 'e2' }, nodes, edges)).toEqual([
      'api',
      'db',
    ]);
    expect(stepFocusNodeIds({ targetType: 'node', targetId: 'gone' }, nodes, edges)).toEqual([]);
  });

  it('builds story slides for steps that still exist, with fallback titles', () => {
    const { nodes, edges } = shop();
    const slides = storyDeckSlides(story, nodes, edges);
    expect(slides.map((slide) => slide.title)).toEqual([
      'API receives order',
      'Orders API → Orders DB',
    ]);
    expect(slides[0].caption).toBe('Validates');
  });

  it('builds frame slides with the frame contents and caption', () => {
    const nodes = [
      node('f', {
        shape: 'frame',
        title: 'Edge',
        oneLiner: 'Entry points',
        width: 600,
        height: 400,
      }),
      node('inside', { position: { x: 100, y: 100 } }),
      node('outside', { position: { x: 2000, y: 2000 } }),
    ];
    expect(frameDeckSlides(nodes)).toEqual([
      { title: 'Edge', caption: 'Entry points', nodeIds: ['f', 'inside'] },
    ]);
    expect(frameCaption({ oneLiner: '', description: 'Long text' })).toBe('Long text');
  });

  it('decodes base64 data URLs', () => {
    expect([...dataUrlToBytes(`data:image/png;base64,${btoa('AB')}`)]).toEqual([65, 66]);
    expect(() => dataUrlToBytes('data:image/svg+xml,<svg/>')).toThrow();
  });

  it('prints an accessible deck', () => {
    const html = buildPrintDeckHtml({
      title: 'Shop – frames',
      slides: [
        {
          title: 'Edge <1>',
          caption: 'Entry',
          imageDataUrl: 'data:image/png;base64,AAAA',
          alt: 'Part of "Shop"',
        },
        { title: 'Core', caption: '', imageDataUrl: 'javascript:alert(1)', alt: 'x' },
      ],
    });
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('<title>Shop – frames</title>');
    expect(html.match(/<h1>/g)).toHaveLength(1);
    expect(html).toContain('<h2 id="slide-1">Edge &lt;1&gt;</h2>');
    expect(html).toContain('alt="Part of &quot;Shop&quot;"');
    expect(html).toContain('<figcaption>Entry</figcaption>');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('@page { size: landscape');
  });
});
