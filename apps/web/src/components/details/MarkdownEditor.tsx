import { Bold, Eye, Heading3, List, ListOrdered, Pencil, Pilcrow, Quote } from 'lucide-react';
import { lazy, Suspense, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

// The markdown renderer (~350 kB with its parser) is only loaded when a preview is shown.
const ReactMarkdown = lazy(() => import('react-markdown'));

interface MarkdownEditorProps {
  id: string;
  label: string;
  value: string;
  readOnly: boolean;
  placeholder: string;
  onChange: (value: string) => void;
}

function numberLines(text: string): string {
  let counter = 0;
  return text
    .split('\n')
    .map((line) => {
      if (!line.trim()) {
        return line;
      }
      counter += 1;
      return `${counter}. ${line.replace(/^\d+\.\s+/, '')}`;
    })
    .join('\n');
}

export function MarkdownEditor({
  id,
  label,
  value,
  readOnly,
  placeholder,
  onChange,
}: MarkdownEditorProps): React.JSX.Element {
  const [mode, setMode] = useState<'write' | 'preview'>(value ? 'preview' : 'write');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const showPreview = readOnly || mode === 'preview';

  function insertFormat(
    kind: 'paragraph' | 'bullets' | 'numbered' | 'heading' | 'bold' | 'quote',
  ): void {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const selected = value.slice(start, end);
    const prefixNewline = start > 0 && value[start - 1] !== '\n' ? '\n' : '';

    let replacement = '';
    switch (kind) {
      case 'paragraph':
        replacement = `${prefixNewline}\n${selected || 'Write a paragraph summary here…'}`;
        break;
      case 'bullets':
        replacement = selected
          ? selected
              .split('\n')
              .map((line) => (line.trim() ? `- ${line.replace(/^[-*]\s+/, '')}` : line))
              .join('\n')
          : `${prefixNewline}- Point 1\n- Point 2`;
        break;
      case 'numbered':
        replacement = selected
          ? numberLines(selected)
          : `${prefixNewline}1. First step\n2. Second step`;
        break;
      case 'heading':
        replacement = `${prefixNewline}### ${selected || 'Section title'}`;
        break;
      case 'bold':
        replacement = `**${selected || 'highlighted text'}**`;
        break;
      case 'quote':
        replacement = `${prefixNewline}> ${selected || 'Key value or takeaway'}`;
        break;
    }

    const next = value.slice(0, start) + replacement + value.slice(end);
    onChange(next);
    const caret = start + replacement.length;
    window.requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(caret, caret);
    });
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label
          htmlFor={showPreview ? undefined : id}
          className="text-xs font-medium uppercase tracking-wide text-muted-foreground"
        >
          {label}
        </label>
        {!readOnly && (
          <div
            className="flex rounded-md bg-muted p-0.5 text-xs"
            role="tablist"
            aria-label="Description mode"
          >
            {(['write', 'preview'] as const).map((option) => (
              <button
                key={option}
                type="button"
                role="tab"
                aria-selected={mode === option}
                onClick={() => setMode(option)}
                className={cn(
                  'flex items-center gap-1 rounded px-2 py-0.5 font-medium capitalize text-muted-foreground',
                  mode === option && 'bg-background text-foreground shadow-sm',
                )}
              >
                {option === 'write' ? <Pencil className="size-3" /> : <Eye className="size-3" />}
                {option}
              </button>
            ))}
          </div>
        )}
      </div>

      {!showPreview && !readOnly && (
        <div
          className="flex flex-wrap items-center gap-0.5 rounded-md border bg-muted/40 p-1"
          role="toolbar"
          aria-label="Text formatting"
        >
          <Tooltip content="Paragraph">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-6"
              aria-label="Insert paragraph"
              onClick={() => insertFormat('paragraph')}
            >
              <Pilcrow className="size-3.5" />
            </Button>
          </Tooltip>
          <Tooltip content="Bullet points">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-6"
              aria-label="Insert bullet points"
              onClick={() => insertFormat('bullets')}
            >
              <List className="size-3.5" />
            </Button>
          </Tooltip>
          <Tooltip content="Numbered list">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-6"
              aria-label="Insert numbered list"
              onClick={() => insertFormat('numbered')}
            >
              <ListOrdered className="size-3.5" />
            </Button>
          </Tooltip>
          <Tooltip content="Heading">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-6"
              aria-label="Insert heading"
              onClick={() => insertFormat('heading')}
            >
              <Heading3 className="size-3.5" />
            </Button>
          </Tooltip>
          <Tooltip content="Bold (Ctrl+B)">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-6"
              aria-label="Bold text"
              onClick={() => insertFormat('bold')}
            >
              <Bold className="size-3.5" />
            </Button>
          </Tooltip>
          <Tooltip content="Value / Callout quote">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-6"
              aria-label="Insert callout quote"
              onClick={() => insertFormat('quote')}
            >
              <Quote className="size-3.5" />
            </Button>
          </Tooltip>
        </div>
      )}

      {showPreview ? (
        <div
          id={id}
          className="markdown-body min-h-[84px] break-words rounded-md border bg-muted/30 px-3 py-2"
          title={readOnly ? undefined : 'Double-click to edit'}
          onDoubleClick={() => {
            if (readOnly) {
              return;
            }
            setMode('write');
            window.requestAnimationFrame(() => textareaRef.current?.focus());
          }}
        >
          {value ? (
            <Suspense fallback={<p className="whitespace-pre-wrap">{value}</p>}>
              <ReactMarkdown>{value}</ReactMarkdown>
            </Suspense>
          ) : (
            <p className="italic text-muted-foreground">No description yet.</p>
          )}
        </div>
      ) : (
        <Textarea
          ref={textareaRef}
          id={id}
          value={value}
          rows={6}
          maxLength={20000}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'b') {
              event.preventDefault();
              insertFormat('bold');
            }
          }}
          className="font-mono text-xs leading-relaxed"
        />
      )}
    </div>
  );
}
