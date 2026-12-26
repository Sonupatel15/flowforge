import { describe, expect, it } from 'vitest';

import { resolveNodeColor } from '../constants.js';
import { CreateEdgeInputSchema, CreateNodeInputSchema, UpdateNodeInputSchema } from '../schemas.js';

describe('shared schemas', () => {
  it('requires a node title', () => {
    expect(CreateNodeInputSchema.safeParse({ title: '' }).success).toBe(false);
    expect(CreateNodeInputSchema.safeParse({ title: 'Sales' }).success).toBe(true);
  });

  it('rejects unknown categories and bad colours', () => {
    expect(UpdateNodeInputSchema.safeParse({ category: 'marketing' }).success).toBe(false);
    expect(UpdateNodeInputSchema.safeParse({ color: 'red' }).success).toBe(false);
    expect(UpdateNodeInputSchema.safeParse({ color: '#ff0000' }).success).toBe(true);
  });

  it('requires edge endpoints', () => {
    expect(CreateEdgeInputSchema.safeParse({ source: 'a' }).success).toBe(false);
    expect(CreateEdgeInputSchema.safeParse({ source: 'a', target: 'b' }).success).toBe(true);
  });

  it('resolves colours from category unless overridden', () => {
    expect(resolveNodeColor('revenue', null)).toBe('#10b981');
    expect(resolveNodeColor('revenue', '#123456')).toBe('#123456');
  });
});
