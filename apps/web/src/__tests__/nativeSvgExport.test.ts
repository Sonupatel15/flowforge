import { NODE_SHAPES } from '@flowforge/shared';
import { describe, expect, it } from 'vitest';

import { escapeXml, renderBoardToSvg } from '@/lib/nativeSvgExport';

import { edge, lane, node } from './testFixtures';

/** `d` attributes of the connection paths (the only paths that carry an arrow marker). */
function edgePaths(svg: string): string[] {
  return [...svg.matchAll(/<path d="([^"]+)"[^>]*marker-end=/g)].map((match) => match[1]);
}

function edgePathTags(svg: string): string[] {
  return [...svg.matchAll(/<path [^>]*marker-end=[^>]*\/>/g)].map((match) => match[0]);
}

describe('escapeXml', () => {
  it('escapes markup characters and drops characters XML cannot hold', () => {
    expect(escapeXml(`<a & "b" 'c'>`)).toBe('&lt;a &amp; &quot;b&quot; &apos;c&apos;&gt;');
    expect(escapeXml('ok\u0001')).toBe('ok');
  });
});

describe('renderBoardToSvg', () => {
  it('draws every shape with native elements only', () => {
    const nodes = NODE_SHAPES.map((shape, index) =>
      node(`n-${shape}`, {
        shape,
        title: `${shape} node`,
        oneLiner: 'A short description of what it does',
        position: { x: (index % 4) * 420, y: Math.floor(index / 4) * 320 },
        width: null,
        height: null,
        description: shape === 'code' ? '{\n  "event": "order.created"\n}' : '',
        imageUrl: shape === 'image' ? 'data:image/png;base64,AAAA' : null,
      }),
    );
    const { svg } = renderBoardToSvg({
      nodes,
      edges: [edge('e1', 'n-card', 'n-diamond', { label: 'calls', whatFlows: 'orders' })],
      freehandStrokes: [
        {
          id: 's1',
          color: '#ef4444',
          width: 3,
          opacity: 1,
          highlighter: false,
          points: [
            [0, 0],
            [20, 30],
            [40, 10],
          ],
        },
      ],
    });

    expect(svg.startsWith('<?xml')).toBe(true);
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).not.toMatch(/foreignObject/i);
    expect(svg).toContain('<polygon');
    expect(svg).toContain('<ellipse');
    expect(svg).toContain('<image');
    // Every ampersand is part of an entity, so the document stays well-formed XML.
    expect(svg).not.toMatch(/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;)/);
  });

  it('fits the bounding box of all nodes plus padding and moves it to the origin', () => {
    const { svg, width, height } = renderBoardToSvg(
      {
        nodes: [
          node('a', { position: { x: 100, y: 50 }, width: 200, height: 100 }),
          node('b', { position: { x: 400, y: 300 }, width: 100, height: 60 }),
        ],
        edges: [],
      },
      { padding: 20 },
    );

    expect(width).toBe(440);
    expect(height).toBe(350);
    expect(svg).toContain('viewBox="0 0 440 350"');
    expect(svg).toContain('<rect x="20" y="20" width="200" height="100"');
    expect(svg).toContain('<rect x="320" y="270" width="100" height="60"');
  });

  it('includes freehand strokes in the bounds unless they are turned off', () => {
    const board = {
      nodes: [node('a', { position: { x: 0, y: 0 }, width: 100, height: 100 })],
      edges: [],
      freehandStrokes: [
        {
          id: 's1',
          color: '#111111',
          width: 4,
          opacity: 1,
          highlighter: false,
          points: [
            [0, 0],
            [300, 0],
          ] as Array<[number, number]>,
        },
      ],
    };
    // Points span 0..300 and the 4px pen adds 2px on each side.
    expect(renderBoardToSvg(board, { padding: 0 }).width).toBe(304);
    expect(renderBoardToSvg(board, { padding: 0, includeStrokes: false }).width).toBe(100);
  });

  it('uses sizes from sizeOf when given', () => {
    const { width, height } = renderBoardToSvg(
      { nodes: [node('a', { width: null, height: null })], edges: [] },
      { padding: 10 },
      () => ({ width: 333, height: 77 }),
    );
    expect(width).toBe(353);
    expect(height).toBe(97);
  });

  it('escapes titles, labels and the document title', () => {
    const { svg } = renderBoardToSvg(
      {
        nodes: [
          node('a', { title: '<A & "B">', width: 400 }),
          node('b', { position: { x: 600, y: 0 } }),
        ],
        edges: [edge('e1', 'a', 'b', { label: 'x < y & z' })],
      },
      { title: 'Sheet <1> & "2"' },
    );

    expect(svg).toContain('&lt;A &amp; &quot;B&quot;&gt;');
    expect(svg).toContain('x &lt; y &amp; z');
    expect(svg).toContain('<title>Sheet &lt;1&gt; &amp; &quot;2&quot;</title>');
    expect(svg).not.toContain('<A &');
  });

  it('adds a start arrow only to two-way connections', () => {
    const nodes = [node('a'), node('b', { position: { x: 500, y: 0 } })];
    const twoWay = renderBoardToSvg({
      nodes,
      edges: [edge('e1', 'a', 'b', { direction: 'two-way' })],
    });
    const oneWay = renderBoardToSvg({ nodes, edges: [edge('e1', 'a', 'b')] });

    expect(edgePathTags(twoWay.svg)[0]).toContain('marker-start="url(#ff-arrow-start-3b82f6)"');
    expect(edgePathTags(twoWay.svg)[0]).toContain('marker-end="url(#ff-arrow-end-3b82f6)"');
    expect(twoWay.svg).toContain('<marker id="ff-arrow-start-3b82f6"');
    expect(edgePathTags(oneWay.svg)[0]).not.toContain('marker-start');
  });

  it('colours connections by type unless they have their own colour', () => {
    const nodes = [node('a'), node('b', { position: { x: 500, y: 0 } })];
    const { svg } = renderBoardToSvg({
      nodes,
      edges: [
        edge('e1', 'a', 'b', { type: 'async-event' }),
        edge('e2', 'b', 'a', { color: '#123456' }),
      ],
    });
    const tags = edgePathTags(svg);
    expect(tags[0]).toContain('stroke="#f59e0b"');
    expect(tags[1]).toContain('stroke="#123456"');
  });

  it('maps connection styles to dash patterns', () => {
    const nodes = [node('a'), node('b', { position: { x: 500, y: 0 } })];
    const { svg } = renderBoardToSvg({
      nodes,
      edges: [
        edge('solid', 'a', 'b'),
        edge('dashed', 'a', 'b', { style: 'dashed' }),
        edge('dotted', 'a', 'b', { style: 'dotted' }),
        edge('animated', 'a', 'b', { style: 'animated' }),
      ],
    });
    const tags = edgePathTags(svg);

    expect(tags[0]).not.toContain('stroke-dasharray');
    expect(tags[1]).toContain('stroke-dasharray="7 5"');
    expect(tags[2]).toContain('stroke-dasharray="2 5"');
    expect(tags[3]).toContain('stroke-dasharray="7 5"');
  });

  it('starts a connection from a diamond on the diamond outline, not its bounding box', () => {
    const { svg } = renderBoardToSvg(
      {
        nodes: [
          node('d', { shape: 'diamond', position: { x: 0, y: 0 }, width: 168, height: 148 }),
          node('r', { position: { x: 400, y: 260 } }),
        ],
        edges: [edge('e1', 'd', 'r', { routing: 'straight' })],
      },
      { padding: 48 },
    );
    const [d] = edgePaths(svg);
    const [x, y] = d.split(' ').slice(1, 3).map(Number);
    const center = { x: 48 + 84, y: 48 + 74 };

    const outline = Math.abs(x - center.x) / 84 + Math.abs(y - center.y) / 74;
    expect(outline).toBeCloseTo(1, 2);
    // Strictly inside the bounding box corner region, so it is not a box intersection.
    expect(x).toBeLessThan(48 + 168);
    expect(y).toBeLessThan(48 + 148);
  });

  it('routes through waypoints and puts the label on the line', () => {
    const { svg } = renderBoardToSvg(
      {
        nodes: [node('a'), node('b', { position: { x: 600, y: 0 } })],
        edges: [edge('e1', 'a', 'b', { label: 'via', waypoints: [{ x: 300, y: 400 }] })],
      },
      { padding: 0 },
    );
    const [d] = edgePaths(svg);
    expect(d).toContain('L 300 400');
    expect(svg).toContain('>via</tspan>');
  });

  it('draws lanes behind connections and other nodes', () => {
    const { svg } = renderBoardToSvg({
      nodes: [
        node('card', { title: 'Front card', position: { x: 40, y: 40 } }),
        { ...lane('lane', 0, 0), title: 'Back lane', zIndex: 0 },
        node('other', { position: { x: 600, y: 40 } }),
      ],
      edges: [edge('e1', 'card', 'other')],
    });
    const laneAt = svg.indexOf('Back lane');
    const edgeAt = svg.indexOf('marker-end=');
    const cardAt = svg.indexOf('Front card');
    expect(laneAt).toBeGreaterThan(-1);
    expect(laneAt).toBeLessThan(edgeAt);
    expect(edgeAt).toBeLessThan(cardAt);
  });

  it('wraps long titles to two lines with an ellipsis', () => {
    const { svg } = renderBoardToSvg({
      nodes: [
        node('a', {
          width: 200,
          title:
            'An extremely long title that keeps going well past what two lines can hold in the box',
        }),
      ],
      edges: [],
    });
    const titleText = svg.match(/<text[^>]*font-weight="600"[^>]*>(.*?)<\/text>/)?.[1] ?? '';
    const lines = [...titleText.matchAll(/<tspan[^>]*>(.*?)<\/tspan>/g)].map((match) => match[1]);
    expect(lines).toHaveLength(2);
    expect(lines[1].endsWith('\u2026')).toBe(true);
  });

  it('renders an empty board as a small placeholder', () => {
    const result = renderBoardToSvg({ nodes: [], edges: [] });
    expect(result.width).toBe(320);
    expect(result.height).toBe(200);
    expect(result.svg).toContain('Empty sheet');
    expect(result.svg).toContain('viewBox="0 0 320 200"');
  });

  it('embeds the scene as escaped metadata when asked', () => {
    const scene = JSON.stringify({ title: '<b> & "c"' });
    const { svg } = renderBoardToSvg({ nodes: [node('a')], edges: [] }, { embedScene: scene });
    expect(svg).toContain(
      '<metadata data-flowforge-scene="{&quot;title&quot;:&quot;&lt;b&gt; &amp; \\&quot;c\\&quot;&quot;}"/>',
    );
    expect(renderBoardToSvg({ nodes: [node('a')], edges: [] }).svg).not.toContain('<metadata');
  });

  it('follows the theme and background options', () => {
    const board = { nodes: [node('a')], edges: [] };
    expect(renderBoardToSvg(board).svg).toContain('fill="#f5f7fa"');
    expect(renderBoardToSvg(board, { theme: 'dark' }).svg).toContain('fill="#0c0f17"');
    const transparent = renderBoardToSvg(board, { background: null }).svg;
    expect(transparent).not.toContain('fill="#f5f7fa"');
  });

  describe('icons', () => {
    /** Nested <svg> elements (icon glyphs) inside the document's root <svg>. */
    function nestedSvgs(svg: string): string[] {
      return [...svg.matchAll(/<svg x="[^>]*>.*?<\/svg>/g)].map((match) => match[0]);
    }

    it('draws a lucide icon as a nested 24x24 svg tinted with the node colour', () => {
      const { svg } = renderBoardToSvg({
        nodes: [node('a', { icon: 'Database', color: '#123456' })],
        edges: [],
      });
      const [glyph] = nestedSvgs(svg);
      expect(glyph).toBeDefined();
      expect(glyph).toContain('viewBox="0 0 24 24"');
      expect(glyph).toContain('stroke="#123456"');
      expect(glyph).toContain('fill="none"');
      expect(glyph).toMatch(/<ellipse [^>]*\/>/);
      expect(glyph).toMatch(/<path d="[^"]+"\/>/);
      expect(svg).not.toMatch(/foreignObject/i);
    });

    it('draws a system-design icon from its own paths', () => {
      const { svg } = renderBoardToSvg({
        nodes: [node('a', { icon: 'sd:load-balancer', color: '#06b6d4' })],
        edges: [],
      });
      const [glyph] = nestedSvgs(svg);
      expect(glyph).toContain('stroke-width="1.8"');
      expect(glyph).toContain('<circle cx="5" cy="12" r="2.5"/>');
    });

    it('keeps fill="currentColor" glyph parts tinted via the color attribute', () => {
      const { svg } = renderBoardToSvg({
        nodes: [node('a', { icon: 'sd:api-gateway', color: '#0284c7' })],
        edges: [],
      });
      const [glyph] = nestedSvgs(svg);
      expect(glyph).toContain('color="#0284c7"');
      expect(glyph).toContain('fill="currentColor"');
    });

    it('draws an uploaded data: URL logo as an image', () => {
      const logo = 'data:image/png;base64,AAAA';
      const { svg } = renderBoardToSvg({ nodes: [node('a', { icon: logo })], edges: [] });
      expect(svg).toMatch(
        /<image [^>]*href="data:image\/png;base64,AAAA"[^>]*preserveAspectRatio="xMidYMid meet"/,
      );
      expect(nestedSvgs(svg)).toHaveLength(0);
    });

    it("falls back to the title's initial for unknown icon names", () => {
      const { svg } = renderBoardToSvg({
        nodes: [node('a', { title: 'billing', icon: 'NotARealIcon' })],
        edges: [],
      });
      expect(nestedSvgs(svg)).toHaveLength(0);
      expect(svg).toMatch(/<text[^>]*font-weight="700"[^>]*><tspan[^>]*>B<\/tspan><\/text>/);
    });

    it('treats an unknown sd: id as unknown too', () => {
      const { svg } = renderBoardToSvg({
        nodes: [node('a', { title: 'x', icon: 'sd:nope' })],
        edges: [],
      });
      expect(nestedSvgs(svg)).toHaveLength(0);
    });
  });

  describe('fonts', () => {
    function styleOf(svg: string): string {
      return svg.match(/<style[^>]*>(.*?)<\/style>/)?.[1] ?? '';
    }

    it('imports only the web fonts the text uses', () => {
      const { svg } = renderBoardToSvg({
        nodes: [node('a', { fontFamily: 'hand' })],
        edges: [],
      });
      const style = styleOf(svg);
      expect(style).toContain("@import url('https://fonts.googleapis.com/css2?family=Patrick+Hand");
      expect(style).not.toContain('Caveat');
      expect(style).not.toContain('JetBrains');
      // The URL's `&` is escaped so the document stays well-formed XML.
      expect(style).toContain('&amp;display=swap');
      expect(svg).not.toMatch(/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;)/);
    });

    it('combines several web fonts into one import', () => {
      const { svg } = renderBoardToSvg({
        nodes: [
          node('a', { fontFamily: 'script' }),
          node('b', { shape: 'table', position: { x: 400, y: 0 } }),
        ],
        edges: [],
      });
      const style = styleOf(svg);
      expect(style).toContain('family=Caveat:wght@500;700');
      expect(style).toContain('family=JetBrains+Mono:wght@400;600');
      expect(style).not.toContain('Patrick');
    });

    it('adds no style when only system fonts are used', () => {
      const { svg } = renderBoardToSvg({ nodes: [node('a', { icon: 'Nope' })], edges: [] });
      expect(svg).not.toContain('<style');
    });

    it('leaves the fonts out when embedFonts is false', () => {
      const { svg } = renderBoardToSvg(
        { nodes: [node('a', { fontFamily: 'hand' })], edges: [] },
        { embedFonts: false },
      );
      expect(svg).not.toContain('<style');
      expect(svg).not.toContain('fonts.googleapis.com');
    });

    it('ends every font-family list with a generic family', () => {
      const nodes = (['sans', 'serif', 'mono', 'hand', 'script'] as const).map((fontFamily, i) =>
        node(`n-${fontFamily}`, { fontFamily, position: { x: i * 300, y: 0 } }),
      );
      const { svg } = renderBoardToSvg({ nodes, edges: [] });
      const stacks = [...svg.matchAll(/font-family="([^"]*)"/g)].map((match) => match[1]);
      expect(stacks.length).toBeGreaterThan(0);
      for (const stack of stacks) {
        expect(stack).toMatch(/(sans-serif|serif|monospace|cursive)$/);
      }
    });
  });

  it('is deterministic', () => {
    const board = {
      nodes: [node('a'), node('b', { shape: 'hexagon', position: { x: 400, y: 100 } })],
      edges: [edge('e1', 'a', 'b', { direction: 'two-way', label: 'sync' })],
    };
    expect(renderBoardToSvg(board).svg).toBe(renderBoardToSvg(board).svg);
  });
});
