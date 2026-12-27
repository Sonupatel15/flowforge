import {
  EDGE_DIRECTIONS,
  EDGE_STYLES,
  EDGE_TYPES,
  FILL_STYLES,
  FONT_FAMILIES,
  FONT_SIZES,
  NODE_CATEGORIES,
  NODE_SHAPES,
  STROKE_STYLES,
  TEXT_ALIGNS,
} from '@flowforge/shared';
import { describe, expect, it } from 'vitest';

import { buildAgentExampleWorkbook, buildAgentInstructionsMarkdown } from '@/lib/agentInstructions';
import { parseImportFile } from '@/lib/boardFile';
import { NODE_ICON_NAMES } from '@/lib/icons';
import { SYSTEM_DESIGN_ICON_IDS } from '@/lib/systemDesignIcons';

describe('AI agent instructions', () => {
  it('example workbook passes the real importer with every reference intact', () => {
    const sheets = parseImportFile(JSON.stringify(buildAgentExampleWorkbook()), 'example.json');
    expect(sheets).toHaveLength(2);

    for (const sheet of sheets) {
      const nodeIds = new Set((sheet.nodes ?? []).map((node) => node.id));
      const edgeIds = new Set((sheet.edges ?? []).map((edge) => edge.id));
      expect(nodeIds.size).toBe(sheet.nodes?.length);

      for (const edge of sheet.edges ?? []) {
        expect(nodeIds.has(edge.source)).toBe(true);
        expect(nodeIds.has(edge.target)).toBe(true);
      }
      for (const step of (sheet.stories ?? []).flatMap((story) => story.steps)) {
        const ids = step.targetType === 'node' ? nodeIds : edgeIds;
        expect(ids.has(step.targetId)).toBe(true);
      }
      for (const comment of sheet.comments ?? []) {
        if (comment.targetType === 'node') expect(nodeIds.has(comment.targetId ?? '')).toBe(true);
        if (comment.targetType === 'edge') expect(edgeIds.has(comment.targetId ?? '')).toBe(true);
      }
    }
  });

  it('example covers every node shape used for system design and org flows', () => {
    const shapes = new Set(
      buildAgentExampleWorkbook().boards.flatMap((board) =>
        (board.nodes ?? []).map((n) => n.shape),
      ),
    );
    for (const shape of [
      'card',
      'rectangle',
      'hexagon',
      'cylinder',
      'frame',
      'table',
      'code',
      'sticky',
    ]) {
      expect(shapes.has(shape as (typeof NODE_SHAPES)[number])).toBe(true);
    }
  });

  it('example uses only icons the app can render', () => {
    const known = new Set([...NODE_ICON_NAMES, ...SYSTEM_DESIGN_ICON_IDS]);
    for (const board of buildAgentExampleWorkbook().boards) {
      for (const node of board.nodes ?? []) {
        expect(known.has(node.icon ?? 'Circle')).toBe(true);
      }
    }
  });

  it('markdown documents every enum value, icon, and the embedded example', () => {
    const md = buildAgentInstructionsMarkdown();
    const enums = [
      ...NODE_CATEGORIES,
      ...NODE_SHAPES,
      ...EDGE_TYPES,
      ...EDGE_DIRECTIONS,
      ...EDGE_STYLES,
      ...FILL_STYLES,
      ...STROKE_STYLES,
      ...FONT_FAMILIES,
      ...FONT_SIZES,
      ...TEXT_ALIGNS,
      ...SYSTEM_DESIGN_ICON_IDS,
      ...NODE_ICON_NAMES,
    ];
    for (const value of enums) {
      expect(md).toContain(`\`${value}\``);
    }
    expect(md).toContain('"format": "flowforge-workbook"');

    const fence = md.indexOf('## 15.');
    const start = md.indexOf('```json\n', fence) + '```json\n'.length;
    const embedded = md.slice(start, md.indexOf('\n```', start));
    expect(parseImportFile(embedded)).toHaveLength(2);
  });
});
