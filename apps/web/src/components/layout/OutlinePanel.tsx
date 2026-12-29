import type { RoleNode } from '@flowforge/shared';
import { ChevronDown, ChevronRight, ListTree, Lock, Unlock, X } from 'lucide-react';
import { type KeyboardEvent, useMemo, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { revealEdge, revealNode } from '@/lib/actions';
import { containerMembers, isContainer } from '@/lib/cost';
import { nodeTypeLabel } from '@/lib/customTypes';
import { cn } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

interface TreeItem {
  key: string;
  label: string;
  hint: string;
  level: number;
  target: { type: 'node' | 'edge'; id: string };
  locked?: boolean;
  children: TreeItem[];
}

/**
 * A screen-reader friendly outline of the sheet (WAI-ARIA tree): swimlanes and frames with the
 * components inside them, each component with its outgoing connections. Arrow keys move,
 * Right/Left expand and collapse, Home/End jump, Enter shows the item on the canvas.
 */
export function OutlinePanel({ readOnly = false }: { readOnly?: boolean }): React.JSX.Element | null {
  const open = useUiStore((state) => state.outlineOpen);
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  const customNodeTypes = useGraphStore((state) => state.customNodeTypes);
  const selectedNodeIds = useGraphStore((state) => state.selection.nodeIds);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const treeRef = useRef<HTMLUListElement>(null);

  const tree = useMemo((): TreeItem[] => {
    const titles = new Map(nodes.map((node) => [node.id, node.title]));
    const nodeItem = (node: RoleNode, level: number): TreeItem => ({
      key: `node:${node.id}`,
      label: node.title || 'Untitled',
      hint: nodeTypeLabel(node, customNodeTypes),
      level,
      target: { type: 'node', id: node.id },
      locked: Boolean(node.locked),
      children: edges
        .filter((edge) => edge.source === node.id)
        .map((edge) => ({
          key: `edge:${edge.id}`,
          label: `→ ${titles.get(edge.target) ?? 'Unknown'}`,
          hint: [edge.label, edge.whatFlows].filter(Boolean).join(' · ') || 'connection',
          level: level + 1,
          target: { type: 'edge' as const, id: edge.id },
          children: [],
        })),
    });
    const containers = nodes.filter(isContainer);
    const placed = new Set<string>();
    const result: TreeItem[] = containers.map((container) => {
      const members = containerMembers(container, nodes).filter((node) => !placed.has(node.id));
      for (const member of members) placed.add(member.id);
      return {
        key: `node:${container.id}`,
        label: container.title || 'Untitled',
        hint:
          container.shape === 'lane'
            ? `Swimlane · ${members.length} items`
            : `Frame · ${members.length} items`,
        level: 1,
        target: { type: 'node', id: container.id },
        locked: Boolean(container.locked),
        children: members.map((member) => nodeItem(member, 2)),
      };
    });
    for (const node of nodes) {
      if (!isContainer(node) && !placed.has(node.id)) result.push(nodeItem(node, 1));
    }
    return result;
  }, [nodes, edges, customNodeTypes]);

  const visible = useMemo(() => {
    const list: Array<TreeItem & { parentKey: string | null }> = [];
    const walk = (items: TreeItem[], parentKey: string | null): void => {
      for (const item of items) {
        list.push({ ...item, parentKey });
        if (item.children.length > 0 && !collapsed.has(item.key)) walk(item.children, item.key);
      }
    };
    walk(tree, null);
    return list;
  }, [tree, collapsed]);

  if (!open) {
    return null;
  }

  const currentKey =
    activeKey && visible.some((item) => item.key === activeKey)
      ? activeKey
      : (visible.find((item) => selectedNodeIds.includes(item.target.id))?.key ?? visible[0]?.key);

  function focusItem(key: string | undefined): void {
    if (!key) return;
    setActiveKey(key);
    window.requestAnimationFrame(() => {
      treeRef.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus();
    });
  }

  function activate(item: TreeItem): void {
    if (item.target.type === 'node') revealNode(item.target.id);
    else revealEdge(item.target.id);
  }

  function toggle(key: string, expand?: boolean): void {
    setCollapsed((current) => {
      const next = new Set(current);
      const shouldExpand = expand ?? next.has(key);
      if (shouldExpand) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLUListElement>): void {
    const index = visible.findIndex((item) => item.key === currentKey);
    const item = visible[index];
    if (!item) return;
    const hasChildren = item.children.length > 0;
    const isExpanded = hasChildren && !collapsed.has(item.key);
    let handled = true;
    switch (event.key) {
      case 'ArrowDown':
        focusItem(visible[index + 1]?.key);
        break;
      case 'ArrowUp':
        focusItem(visible[index - 1]?.key);
        break;
      case 'Home':
        focusItem(visible[0]?.key);
        break;
      case 'End':
        focusItem(visible[visible.length - 1]?.key);
        break;
      case 'ArrowRight':
        if (hasChildren && !isExpanded) toggle(item.key, true);
        else if (isExpanded) focusItem(visible[index + 1]?.key);
        break;
      case 'ArrowLeft':
        if (isExpanded) toggle(item.key, false);
        else focusItem(item.parentKey ?? undefined);
        break;
      case 'Enter':
      case ' ':
        activate(item);
        break;
      default:
        handled = false;
    }
    if (handled) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  return (
    <aside
      aria-label="Sheet outline"
      className="absolute bottom-3 left-3 top-3 z-20 flex w-72 flex-col rounded-xl border bg-card/95 shadow-lg backdrop-blur"
    >
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <ListTree className="size-4 text-primary" aria-hidden />
        <h2 className="text-sm font-semibold">Outline</h2>
        <span className="text-xs text-muted-foreground">({nodes.length} items)</span>
        <Button
          variant="ghost"
          size="icon-sm"
          className="ml-auto"
          aria-label="Close outline"
          onClick={() => useUiStore.getState().setOutlineOpen(false)}
        >
          <X />
        </Button>
      </div>
      <p className="border-b px-3 py-1.5 text-[11px] text-muted-foreground">
        ↑ ↓ move · → ← expand/collapse · Enter shows it on the canvas. On the canvas, Alt + arrows
        moves between nodes.
      </p>
      {visible.length === 0 ? (
        <p className="p-4 text-center text-xs text-muted-foreground">This sheet is empty.</p>
      ) : (
        <ul
          ref={treeRef}
          role="tree"
          aria-label="Sheet contents"
          className="min-h-0 flex-1 overflow-y-auto p-1.5"
          onKeyDown={handleKeyDown}
        >
          {visible.map((item) => {
            const hasChildren = item.children.length > 0;
            const isExpanded = hasChildren && !collapsed.has(item.key);
            const isSelected = selectedNodeIds.includes(item.target.id);
            return (
              <li
                key={item.key}
                role="treeitem"
                data-key={item.key}
                aria-level={item.level}
                aria-expanded={hasChildren ? isExpanded : undefined}
                aria-selected={isSelected}
                tabIndex={item.key === currentKey ? 0 : -1}
                onFocus={() => setActiveKey(item.key)}
                onClick={() => {
                  setActiveKey(item.key);
                  activate(item);
                }}
                className={cn(
                  'group/item flex cursor-pointer items-center gap-1 rounded-md py-1 pr-2 text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
                  isSelected && 'bg-primary/10 text-primary',
                )}
                style={{ paddingLeft: `${(item.level - 1) * 14 + 4}px` }}
              >
                {hasChildren ? (
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-hidden
                    className="flex size-4 shrink-0 items-center justify-center rounded hover:bg-muted"
                    onClick={(event) => {
                      event.stopPropagation();
                      toggle(item.key);
                    }}
                  >
                    {isExpanded ? (
                      <ChevronDown className="size-3" />
                    ) : (
                      <ChevronRight className="size-3" />
                    )}
                  </button>
                ) : (
                  <span className="size-4 shrink-0" />
                )}
                <span className="min-w-0 flex-1 truncate font-medium">{item.label}</span>
                <span className="max-w-[45%] truncate text-[10px] text-muted-foreground">
                  {item.hint}
                </span>
                {item.target.type === 'node' && (!readOnly || item.locked) && (
                  <button
                    type="button"
                    tabIndex={-1}
                    disabled={readOnly}
                    aria-label={item.locked ? `Unlock ${item.label}` : `Lock ${item.label}`}
                    title={item.locked ? 'Unlock' : 'Lock (no moving or editing)'}
                    className={cn(
                      'flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground',
                      !item.locked && 'opacity-0 group-hover/item:opacity-100',
                    )}
                    onClick={(event) => {
                      event.stopPropagation();
                      useGraphStore.getState().toggleLockNodes([item.target.id]);
                    }}
                  >
                    {item.locked ? <Lock className="size-3" /> : <Unlock className="size-3" />}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
