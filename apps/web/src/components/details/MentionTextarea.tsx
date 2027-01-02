import { useRef, useState } from 'react';

import { Textarea } from '@/components/ui/textarea';
import {
  activeMentionQuery,
  applyMention,
  type MentionQuery,
  suggestMentionNames,
} from '@/lib/mentions';
import { colorForName } from '@/lib/presence';
import { cn } from '@/lib/utils';

interface MentionTextareaProps {
  value: string;
  onChange: (value: string) => void;
  knownNames: readonly string[];
  placeholder?: string;
  ariaLabel: string;
  maxLength?: number;
  rows?: number;
  /** Ctrl/Cmd+Enter. */
  onSubmitShortcut?: () => void;
  /** Focus the field when it appears (e.g. a reply box opened by a button). */
  autoFocus?: boolean;
}

/** A textarea that suggests names after `@` (↑/↓ to choose, Enter or Tab to insert, Esc to close). */
export function MentionTextarea({
  value,
  onChange,
  knownNames,
  placeholder,
  ariaLabel,
  maxLength,
  rows = 2,
  onSubmitShortcut,
  autoFocus = false,
}: MentionTextareaProps): React.JSX.Element {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [mention, setMention] = useState<MentionQuery | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const suggestions = mention ? suggestMentionNames(knownNames, mention.query) : [];
  const open = suggestions.length > 0;

  function refreshMention(text: string, caret: number): void {
    setMention(activeMentionQuery(text, caret));
    setActiveIndex(0);
  }

  function insert(name: string): void {
    const element = textareaRef.current;
    if (!mention || !element) {
      return;
    }
    const caret = element.selectionStart ?? value.length;
    const next = applyMention(value, mention, caret, name);
    onChange(next.text);
    setMention(null);
    requestAnimationFrame(() => {
      element.focus();
      element.setSelectionRange(next.caret, next.caret);
    });
  }

  return (
    <div className="relative">
      <Textarea
        ref={textareaRef}
        value={value}
        aria-label={ariaLabel}
        autoFocus={autoFocus}
        aria-autocomplete="list"
        aria-expanded={open}
        rows={rows}
        maxLength={maxLength}
        placeholder={placeholder}
        onChange={(event) => {
          onChange(event.target.value);
          refreshMention(
            event.target.value,
            event.target.selectionStart ?? event.target.value.length,
          );
        }}
        onClick={(event) =>
          refreshMention(event.currentTarget.value, event.currentTarget.selectionStart ?? 0)
        }
        onBlur={() => setMention(null)}
        onKeyDown={(event) => {
          if (open) {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              const step = event.key === 'ArrowDown' ? 1 : -1;
              setActiveIndex((index) => (index + step + suggestions.length) % suggestions.length);
              return;
            }
            if (
              (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) ||
              event.key === 'Tab'
            ) {
              event.preventDefault();
              insert(suggestions[activeIndex] ?? suggestions[0]);
              return;
            }
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              setMention(null);
              return;
            }
          }
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && onSubmitShortcut) {
            event.preventDefault();
            onSubmitShortcut();
          }
        }}
        className="text-xs"
      />
      {open && (
        <ul
          role="listbox"
          aria-label="Mention someone"
          className="absolute left-0 right-0 top-full z-50 mt-1 max-h-48 overflow-y-auto rounded-md border bg-popover p-1 text-xs shadow-lg"
        >
          {suggestions.map((name, index) => (
            <li key={name} role="option" aria-selected={index === activeIndex}>
              <button
                type="button"
                // Keep focus in the textarea so the caret position is still known.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => insert(name)}
                className={cn(
                  'flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-accent',
                  index === activeIndex && 'bg-accent',
                )}
              >
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: colorForName(name) }}
                />
                <span className="truncate">{name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
