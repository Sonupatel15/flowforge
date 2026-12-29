import { PanOnScrollMode } from '@xyflow/react';
import { describe, expect, it } from 'vitest';

import { flowOrder, navigableNodes, stepFlowOrder } from '@/lib/keyboardNav';
import { parseWheelMode, wheelModeFlowProps } from '@/store/canvasPrefsStore';

import { edge, lane, node } from './testFixtures';

const at = (x: number, y: number): { position: { x: number; y: number } } => ({
  position: { x, y },
});

describe('flow order (Tab navigation)', () => {
  it('follows connections from the source regardless of position', () => {
    // Drawn bottom-up, connected a -> b -> c.
    const nodes = [node('c', at(0, 0)), node('b', at(0, 200)), node('a', at(0, 400))];
    const edges = [edge('e1', 'a', 'b'), edge('e2', 'b', 'c')];
    expect(flowOrder(nodes, edges).map((n) => n.id)).toEqual(['a', 'b', 'c']);
  });

  it('puts every node after all the nodes that lead to it', () => {
    const nodes = [
      node('start', at(0, 0)),
      node('left', at(-200, 200)),
      node('right', at(200, 200)),
      node('join', at(0, 400)),
    ];
    const edges = [
      edge('e1', 'start', 'right'),
      edge('e2', 'start', 'left'),
      edge('e3', 'left', 'join'),
      edge('e4', 'right', 'join'),
    ];
    expect(flowOrder(nodes, edges).map((n) => n.id)).toEqual(['start', 'left', 'right', 'join']);
  });

  it('falls back to reading order (top-to-bottom, left-to-right) for unconnected nodes', () => {
    const nodes = [node('b', at(300, 0)), node('c', at(0, 200)), node('a', at(0, 0))];
    expect(flowOrder(nodes, []).map((n) => n.id)).toEqual(['a', 'b', 'c']);
  });

  it('skips lanes, frames and hidden nodes, and ignores their connections', () => {
    const nodes = [
      lane('lane', -50, -50),
      node('frame', { ...at(0, 0), shape: 'frame' }),
      node('hidden', { ...at(0, 50), hidden: true }),
      node('a', at(0, 100)),
      node('b', at(0, 200)),
    ];
    const edges = [edge('e1', 'hidden', 'a'), edge('e2', 'b', 'a')];
    expect(flowOrder(nodes, edges).map((n) => n.id)).toEqual(['b', 'a']);
    expect(navigableNodes(nodes).map((n) => n.id)).toEqual(['a', 'b']);
  });

  it('terminates on cycles, entering at the top-left node', () => {
    const nodes = [node('x', at(0, 200)), node('y', at(0, 0)), node('z', at(0, 400))];
    const edges = [edge('e1', 'x', 'y'), edge('e2', 'y', 'z'), edge('e3', 'z', 'x')];
    expect(flowOrder(nodes, edges).map((n) => n.id)).toEqual(['y', 'z', 'x']);
  });

  it('steps forwards and backwards with wrap-around', () => {
    const nodes = [node('a', at(0, 0)), node('b', at(0, 200)), node('c', at(0, 400))];
    const edges = [edge('e1', 'a', 'b'), edge('e2', 'b', 'c')];
    expect(stepFlowOrder(nodes, edges, null, false)?.id).toBe('a');
    expect(stepFlowOrder(nodes, edges, null, true)?.id).toBe('c');
    expect(stepFlowOrder(nodes, edges, 'a', false)?.id).toBe('b');
    expect(stepFlowOrder(nodes, edges, 'c', false)?.id).toBe('a');
    expect(stepFlowOrder(nodes, edges, 'a', true)?.id).toBe('c');
    expect(stepFlowOrder([], [], null, false)).toBeNull();
  });

  it('starts from the beginning when the selected node is not navigable', () => {
    const nodes = [lane('lane', 0, 0), node('a', at(0, 0))];
    expect(stepFlowOrder(nodes, [], 'lane', false)?.id).toBe('a');
  });
});

describe('wheel mode preference', () => {
  it('accepts the known modes and falls back to auto', () => {
    expect(parseWheelMode('trackpad')).toBe('trackpad');
    expect(parseWheelMode('mouse')).toBe('mouse');
    expect(parseWheelMode('auto')).toBe('auto');
    expect(parseWheelMode('Trackpad')).toBe('auto');
    expect(parseWheelMode(null)).toBe('auto');
    expect(parseWheelMode(undefined)).toBe('auto');
    expect(parseWheelMode(42)).toBe('auto');
  });

  it('pans with two-finger scroll in trackpad mode and zooms with the wheel otherwise', () => {
    expect(wheelModeFlowProps('trackpad')).toEqual({
      zoomOnScroll: false,
      zoomOnPinch: true,
      panOnScroll: true,
      panOnScrollMode: PanOnScrollMode.Free,
    });
    for (const mode of ['mouse', 'auto'] as const) {
      expect(wheelModeFlowProps(mode)).toMatchObject({ zoomOnScroll: true, panOnScroll: false });
    }
  });
});
