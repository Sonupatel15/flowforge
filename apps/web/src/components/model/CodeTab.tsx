import { AlertCircle, Check, Copy, Download, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { applyCodeChanges, hasCodeChanges, summarizeCodeChanges } from '@/lib/actions/codePane';
import {
  type CodeChanges,
  type CodeParseResult,
  diffCode,
  graphToCode,
} from '@/lib/codeSync/flowCode';
import { downloadText } from '@/lib/download';
import type { LayoutDirection } from '@/lib/layout';
import { cn, slugify } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';

const PARSE_DELAY_MS = 600;
const DIRECTIONS: LayoutDirection[] = ['TB', 'LR'];

/**
 * The open sheet as Mermaid-flowchart code, editable in both directions. While the editor is
 * neither focused nor edited it follows the canvas; edits are parsed after a short pause and
 * applied (as one undo step) with Apply, or automatically when auto-apply is on.
 */
export function CodeTab({ readOnly }: { readOnly: boolean }): React.JSX.Element {
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  const boardLocked = useGraphStore((state) => state.boardLocked);
  const boardName = useGraphStore((state) => state.boardName);
  const boardId = useGraphStore((state) => state.boardId);
  const [direction, setDirection] = useState<LayoutDirection>('TB');
  const generated = useMemo(() => graphToCode(nodes, edges, direction), [nodes, edges, direction]);
  const [text, setText] = useState(generated.code);
  const [dirty, setDirty] = useState(false);
  const [focused, setFocused] = useState(false);
  const [parse, setParse] = useState<CodeParseResult | null>(null);
  const [autoApply, setAutoApply] = useState(false);
  // Alias → node id of the code the text was generated from; diffCode resolves edits with it.
  const aliasRef = useRef(generated.aliasToId);
  const autoApplyRef = useRef(autoApply);
  autoApplyRef.current = autoApply;
  const gutterRef = useRef<HTMLDivElement>(null);
  const disabled = readOnly || boardLocked;

  // Edits made on another sheet do not carry over.
  useEffect(() => {
    setDirty(false);
  }, [boardId]);

  // Follow the canvas while nobody is editing the code.
  useEffect(() => {
    if (dirty || focused) return;
    setText(generated.code);
    aliasRef.current = generated.aliasToId;
    setParse(null);
  }, [generated, dirty, focused]);

  function resetToCanvas(): void {
    const state = useGraphStore.getState();
    const view = graphToCode(state.nodes, state.edges, direction);
    setText(view.code);
    aliasRef.current = view.aliasToId;
    setDirty(false);
    setParse(null);
  }

  /**
   * Applies parsed changes. A manual apply shows the canvas's code afterwards; an automatic one
   * keeps the text being typed and points its new aliases at the nodes created for them.
   */
  function applyChanges(changes: CodeChanges, keepText: boolean, currentText: string): void {
    const result = applyCodeChanges(changes);
    if (!result) return;
    if (!keepText) {
      resetToCanvas();
      return;
    }
    const removed = new Set(result.removedNodeIds);
    const aliases: Record<string, string> = {};
    for (const [alias, id] of Object.entries({ ...aliasRef.current, ...result.createdIds })) {
      if (!removed.has(id)) aliases[alias] = id;
    }
    aliasRef.current = aliases;
    const state = useGraphStore.getState();
    const remaining = diffCode(currentText, state.nodes, state.edges, aliases);
    setParse(remaining);
    if (remaining.errors.length === 0 && !hasCodeChanges(remaining.changes)) setDirty(false);
  }

  // Parse edits after a pause in typing.
  useEffect(() => {
    if (!dirty) return;
    const timer = window.setTimeout(() => {
      const state = useGraphStore.getState();
      const result = diffCode(text, state.nodes, state.edges, aliasRef.current);
      setParse(result);
      const canAutoApply =
        autoApplyRef.current && result.errors.length === 0 && hasCodeChanges(result.changes);
      if (canAutoApply && !disabled) applyChanges(result.changes, true, text);
    }, PARSE_DELAY_MS);
    return () => window.clearTimeout(timer);
    // Only text edits trigger a parse (and an auto-apply), never canvas changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, dirty]);

  function handleApply(): void {
    if (disabled) return;
    // Re-read against the canvas as it is now; it may have changed since the last parse.
    const state = useGraphStore.getState();
    const result = diffCode(text, state.nodes, state.edges, aliasRef.current);
    if (result.errors.length > 0) {
      setParse(result);
      return;
    }
    applyChanges(result.changes, false, text);
  }

  async function copyCode(): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Code copied');
    } catch (error) {
      console.warn('Copying the sheet code failed', error);
      toast.error('Could not copy the code');
    }
  }

  const lineCount = text.split('\n').length;
  const errorLines = new Set(parse?.errors.map((error) => error.line) ?? []);
  const pending = parse && parse.errors.length === 0 && hasCodeChanges(parse.changes);

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-md bg-muted p-0.5" role="radiogroup" aria-label="Direction">
          {DIRECTIONS.map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={direction === value}
              disabled={dirty}
              title={dirty ? 'Apply or discard your edits first' : undefined}
              className={cn(
                'rounded px-2 py-0.5 text-xs font-medium text-muted-foreground disabled:opacity-50',
                direction === value && 'bg-background text-foreground shadow-sm',
              )}
              onClick={() => setDirection(value)}
            >
              {value === 'TB' ? 'Top → bottom' : 'Left → right'}
            </button>
          ))}
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          className="ml-auto"
          aria-label="Copy code"
          title="Copy code"
          onClick={() => void copyCode()}
        >
          <Copy />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Download as .mmd"
          title="Download as .mmd"
          onClick={() => downloadText(text, `${slugify(boardName)}.mmd`, 'text/plain')}
        >
          <Download />
        </Button>
      </div>

      {disabled && (
        <p className="rounded-md border bg-muted/30 px-2.5 py-1.5 text-xs text-muted-foreground">
          {boardLocked && !readOnly
            ? 'This sheet is locked; unlock it to edit it from code.'
            : 'View only: the code follows the canvas.'}
        </p>
      )}

      <div className="flex min-h-[240px] flex-1 overflow-hidden rounded-md border bg-background font-mono text-xs leading-5">
        <div
          ref={gutterRef}
          aria-hidden
          className="shrink-0 select-none overflow-hidden border-r bg-muted/40 py-2 text-right text-muted-foreground"
        >
          {Array.from({ length: lineCount }, (_, index) => (
            <div
              key={index}
              className={cn(
                'px-2',
                errorLines.has(index + 1) && 'bg-destructive/15 text-destructive',
              )}
            >
              {index + 1}
            </div>
          ))}
        </div>
        <textarea
          aria-label="Sheet as code"
          spellCheck={false}
          wrap="off"
          value={text}
          readOnly={disabled}
          className="min-w-0 flex-1 resize-none whitespace-pre bg-transparent px-2 py-2 outline-none read-only:text-muted-foreground"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onScroll={(event) => {
            if (gutterRef.current) gutterRef.current.scrollTop = event.currentTarget.scrollTop;
          }}
          onChange={(event) => {
            setText(event.target.value);
            setDirty(true);
          }}
        />
      </div>

      {parse && parse.errors.length > 0 && (
        <ul className="max-h-32 space-y-0.5 overflow-y-auto rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
          {parse.errors.map((error, index) => (
            <li key={`${error.line}-${index}`} className="flex gap-1.5">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>
                Line {error.line}: {error.message}
              </span>
            </li>
          ))}
          <li className="pt-1 text-[11px] text-muted-foreground">
            Nothing is applied until the errors are fixed.
          </li>
        </ul>
      )}

      {dirty && parse && parse.errors.length === 0 && (
        <div className="flex items-center gap-2 rounded-md border bg-muted/30 px-2.5 py-1.5 text-xs">
          <Check className="size-3.5 shrink-0 text-primary" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{summarizeCodeChanges(parse.changes)}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
          <Switch checked={autoApply} disabled={disabled} onCheckedChange={setAutoApply} />
          Auto-apply
        </label>
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto"
          disabled={!dirty}
          onClick={resetToCanvas}
        >
          <Undo2 /> Discard
        </Button>
        <Button size="sm" disabled={disabled || !pending} onClick={handleApply}>
          Apply
        </Button>
      </div>
    </div>
  );
}
