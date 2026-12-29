import type { TagStyle } from '@flowforge/shared';
import { FILL_STYLES, NODE_SHAPE_META, STROKE_STYLES } from '@flowforge/shared';
import { ArrowDown, ArrowUp, Download, Paintbrush, Plus, Trash2, Upload, X } from 'lucide-react';
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { applyTagStylesToSheet, exportTagStyleTheme, saveTagStyles } from '@/lib/actions/decisions';
import { readFileAsText } from '@/lib/download';
import { NODE_ICON_NAMES } from '@/lib/icons';
import {
  duplicateTags,
  parseTagStyles,
  serializeTagStyles,
  STYLABLE_SHAPES,
  validateTagStyles,
} from '@/lib/model/tagStyles';
import { cn } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';

const DEFAULT_STYLE_COLOR = '#3b82f6';
const TAG_LIST_ID = 'tag-style-tags';

type View = 'list' | 'json';

/** Drops fields set to undefined so the style stays minimal (and its JSON tidy). */
function withPatch(style: TagStyle, patch: Partial<TagStyle>): TagStyle {
  const next: Record<string, unknown> = { ...style, ...patch };
  for (const key of Object.keys(next)) {
    if (next[key] === undefined) delete next[key];
  }
  return next as TagStyle;
}

/**
 * Tag-based style theme of the sheet: nodes carrying a tag get its colour, shape, icon, fill and
 * stroke. Edited as a list or as JSON, saved with the sheet, shared as a theme file.
 */
export function TagStylesTab({ readOnly }: { readOnly: boolean }): React.JSX.Element {
  const savedStyles = useGraphStore((state) => state.tagStyles);
  const boardLocked = useGraphStore((state) => state.boardLocked);
  const nodes = useGraphStore((state) => state.nodes);
  const [draft, setDraft] = useState<TagStyle[]>(savedStyles);
  const [dirty, setDirty] = useState(false);
  const [view, setView] = useState<View>('list');
  const [jsonText, setJsonText] = useState('');
  const [jsonErrors, setJsonErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Show the saved styles (another sheet, or saved elsewhere) unless there are unsaved edits.
  useEffect(() => {
    if (dirty) return;
    setDraft(savedStyles);
    setJsonText(serializeTagStyles(savedStyles));
    setJsonErrors([]);
  }, [savedStyles, dirty]);

  const sheetTags = useMemo(
    () => [...new Set(nodes.flatMap((node) => node.tags))].sort((a, b) => a.localeCompare(b)),
    [nodes],
  );
  const duplicates = duplicateTags(draft);

  function replaceDraft(next: TagStyle[]): void {
    setDraft(next);
    setJsonText(serializeTagStyles(next));
    setJsonErrors([]);
    setDirty(true);
  }

  function updateStyle(index: number, patch: Partial<TagStyle>): void {
    replaceDraft(draft.map((style, i) => (i === index ? withPatch(style, patch) : style)));
  }

  function moveStyle(index: number, offset: number): void {
    const target = index + offset;
    if (target < 0 || target >= draft.length) return;
    const next = [...draft];
    [next[index], next[target]] = [next[target] as TagStyle, next[index] as TagStyle];
    replaceDraft(next);
  }

  function handleJsonChange(value: string): void {
    setJsonText(value);
    setDirty(true);
    const result = parseTagStyles(value);
    if (result.ok) {
      setDraft(result.styles);
      setJsonErrors([]);
    } else {
      setJsonErrors(result.errors);
    }
  }

  /** The draft when it is valid; otherwise shows why (toast) and returns null. */
  function validDraft(): TagStyle[] | null {
    if (view === 'json' && jsonErrors.length > 0) {
      toast.error('Fix the JSON errors first');
      return null;
    }
    const result = validateTagStyles(draft);
    if (!result.ok) {
      toast.error('Some tag styles are invalid', { description: result.errors.join('\n') });
      return null;
    }
    return result.styles;
  }

  async function handleSave(): Promise<void> {
    const styles = validDraft();
    if (!styles) return;
    setSaving(true);
    const saved = await saveTagStyles(styles);
    setSaving(false);
    if (saved) {
      setDirty(false);
      toast.success('Tag styles saved');
    }
  }

  function handleApply(): void {
    const styles = validDraft();
    if (styles) applyTagStylesToSheet(styles);
  }

  function handleExport(): void {
    const styles = validDraft();
    if (styles) exportTagStyleTheme(styles);
  }

  async function handleImport(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const result = parseTagStyles(await readFileAsText(file));
      if (!result.ok) {
        toast.error('Not a valid tag style theme', { description: result.errors.join('\n') });
        return;
      }
      replaceDraft(result.styles);
      toast.success(`Imported ${result.styles.length} tag styles`, {
        description: 'Save to keep them with the sheet.',
      });
    } catch (error) {
      console.warn('Reading the tag style theme failed', error);
      toast.error('Could not read the file');
    }
  }

  function switchView(next: View): void {
    if (next === 'list' && jsonErrors.length > 0) {
      toast.error('Fix the JSON errors first');
      return;
    }
    if (next === 'json') setJsonText(serializeTagStyles(draft));
    setView(next);
  }

  return (
    <div className="space-y-3 p-3">
      <div className="flex items-center gap-2">
        <div className="flex rounded-md bg-muted p-0.5" role="radiogroup" aria-label="Editor">
          {(['list', 'json'] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={view === value}
              className={cn(
                'rounded px-2 py-0.5 text-xs font-medium text-muted-foreground',
                view === value && 'bg-background text-foreground shadow-sm',
              )}
              onClick={() => switchView(value)}
            >
              {value === 'list' ? 'List' : 'JSON'}
            </button>
          ))}
        </div>
        {!readOnly && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="ml-auto"
            aria-label="Import theme file"
            title="Import theme (.json)"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          className={cn(readOnly && 'ml-auto')}
          aria-label="Export theme file"
          title="Export theme (.json)"
          onClick={handleExport}
        >
          <Download />
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(event) => void handleImport(event)}
        />
      </div>

      {view === 'json' ? (
        <div className="space-y-1.5">
          <Textarea
            aria-label="Tag styles as JSON"
            spellCheck={false}
            value={jsonText}
            readOnly={readOnly}
            rows={16}
            className="font-mono text-xs"
            onChange={(event) => handleJsonChange(event.target.value)}
          />
          {jsonErrors.length > 0 && (
            <ul className="space-y-0.5 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
              {jsonErrors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <TagStyleList
          styles={draft}
          readOnly={readOnly}
          onChange={updateStyle}
          onMove={moveStyle}
          onRemove={(index) => replaceDraft(draft.filter((_, i) => i !== index))}
        />
      )}

      {duplicates.length > 0 && (
        <p className="text-xs text-amber-700 dark:text-amber-300">
          Used more than once (only the first applies): {duplicates.join(', ')}
        </p>
      )}
      <datalist id={TAG_LIST_ID}>
        {sheetTags.map((tag) => (
          <option key={tag} value={tag} />
        ))}
      </datalist>

      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2">
          {view === 'list' && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => replaceDraft([...draft, { tag: '' }])}
            >
              <Plus /> Add style
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={boardLocked || draft.length === 0}
            title={boardLocked ? 'The sheet is locked' : 'Restyle nodes carrying these tags'}
            onClick={handleApply}
          >
            <Paintbrush /> Apply to sheet
          </Button>
          <Button
            size="sm"
            className="ml-auto"
            disabled={!dirty || saving}
            onClick={() => void handleSave()}
          >
            Save
          </Button>
        </div>
      )}
    </div>
  );
}

function TagStyleList({
  styles,
  readOnly,
  onChange,
  onMove,
  onRemove,
}: {
  styles: TagStyle[];
  readOnly: boolean;
  onChange: (index: number, patch: Partial<TagStyle>) => void;
  onMove: (index: number, offset: number) => void;
  onRemove: (index: number) => void;
}): React.JSX.Element {
  if (styles.length === 0) {
    return (
      <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
        No tag styles yet. Give every node tagged, say, “external” the same colour and shape.
      </p>
    );
  }
  return (
    <ol className="space-y-2">
      {styles.map((style, index) => (
        <li key={index} className="space-y-1.5 rounded-lg border bg-muted/20 p-2">
          <div className="flex items-center gap-1">
            <Input
              aria-label="Tag"
              list={TAG_LIST_ID}
              value={style.tag}
              readOnly={readOnly}
              placeholder="tag"
              maxLength={200}
              className="h-7 flex-1 text-xs"
              onChange={(event) => onChange(index, { tag: event.target.value })}
            />
            {typeof style.color === 'string' ? (
              <span className="flex items-center">
                <input
                  type="color"
                  aria-label="Colour"
                  value={style.color}
                  disabled={readOnly}
                  className="h-7 w-8 cursor-pointer rounded border bg-transparent p-0.5"
                  onChange={(event) => onChange(index, { color: event.target.value })}
                />
                {!readOnly && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Keep the node colour"
                    title="Keep the node colour"
                    onClick={() => onChange(index, { color: undefined })}
                  >
                    <X />
                  </Button>
                )}
              </span>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-[11px]"
                disabled={readOnly}
                onClick={() => onChange(index, { color: DEFAULT_STYLE_COLOR })}
              >
                {style.color === null ? 'Default colour' : '+ Colour'}
              </Button>
            )}
            {!readOnly && (
              <>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Move up"
                  disabled={index === 0}
                  onClick={() => onMove(index, -1)}
                >
                  <ArrowUp />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Move down"
                  disabled={index === styles.length - 1}
                  onClick={() => onMove(index, 1)}
                >
                  <ArrowDown />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Remove style"
                  className="text-destructive hover:text-destructive"
                  onClick={() => onRemove(index)}
                >
                  <Trash2 />
                </Button>
              </>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <StyleSelect
              label="Shape"
              value={style.shape}
              options={STYLABLE_SHAPES.map((shape) => ({
                value: shape,
                label: NODE_SHAPE_META[shape].label,
              }))}
              disabled={readOnly}
              onChange={(value) => onChange(index, { shape: value as TagStyle['shape'] })}
            />
            <StyleSelect
              label="Icon"
              value={style.icon}
              options={NODE_ICON_NAMES.map((name) => ({ value: name, label: name }))}
              disabled={readOnly}
              onChange={(value) => onChange(index, { icon: value })}
            />
            <StyleSelect
              label="Fill"
              value={style.fillStyle}
              options={FILL_STYLES.map((fill) => ({ value: fill, label: fill }))}
              disabled={readOnly}
              onChange={(value) => onChange(index, { fillStyle: value as TagStyle['fillStyle'] })}
            />
            <StyleSelect
              label="Stroke"
              value={style.strokeStyle}
              options={STROKE_STYLES.map((stroke) => ({ value: stroke, label: stroke }))}
              disabled={readOnly}
              onChange={(value) =>
                onChange(index, { strokeStyle: value as TagStyle['strokeStyle'] })
              }
            />
          </div>
        </li>
      ))}
    </ol>
  );
}

/** A select whose empty option means "keep what the node has". */
function StyleSelect({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: string | undefined;
  options: Array<{ value: string; label: string }>;
  disabled: boolean;
  onChange: (value: string | undefined) => void;
}): React.JSX.Element {
  return (
    <NativeSelect
      aria-label={label}
      value={value ?? ''}
      disabled={disabled}
      className="h-7 text-[11px]"
      onChange={(event) => onChange(event.target.value || undefined)}
    >
      <option value="">{label}: keep</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {label}: {option.label}
        </option>
      ))}
    </NativeSelect>
  );
}
