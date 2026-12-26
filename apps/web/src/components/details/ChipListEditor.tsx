import { Plus, X } from 'lucide-react';
import { type KeyboardEvent, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import { appendListItem, MAX_LIST_ITEM_LENGTH, MAX_LIST_ITEMS } from './listItems';

interface ChipListEditorProps {
  label: string;
  items: string[];
  placeholder: string;
  readOnly: boolean;
  onChange: (items: string[]) => void;
}

export function ChipListEditor({
  label,
  items,
  placeholder,
  readOnly,
  onChange,
}: ChipListEditorProps): React.JSX.Element {
  const [draft, setDraft] = useState('');
  const isFull = items.length >= MAX_LIST_ITEMS;

  function addDraft(): void {
    // Pasted comma/newline separated text becomes one chip per entry.
    let next = items;
    for (const part of draft.split(/[,\n]/)) {
      next = appendListItem(next, part) ?? next;
    }
    if (next !== items) {
      onChange(next);
    }
    setDraft('');
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      addDraft();
    } else if (event.key === 'Backspace' && draft === '' && items.length > 0) {
      onChange(items.slice(0, -1));
    }
  }

  return (
    <div className="space-y-2">
      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {label} <span className="font-normal normal-case">({items.length})</span>
      </div>
      <ul className="flex flex-wrap gap-1.5" aria-label={label}>
        {items.length === 0 && (
          <li className="text-xs italic text-muted-foreground">Nothing listed yet.</li>
        )}
        {items.map((item) => (
          <li key={item} className="max-w-full">
            <Badge variant="secondary" className="max-w-full py-1 pl-2.5 text-xs">
              <span className="min-w-0 break-words">{item}</span>
              {!readOnly && (
                <button
                  type="button"
                  className="ml-0.5 shrink-0 rounded-full p-0.5 hover:bg-background/70"
                  aria-label={`Remove ${item}`}
                  onClick={() => onChange(items.filter((candidate) => candidate !== item))}
                >
                  <X className="size-3" />
                </button>
              )}
            </Badge>
          </li>
        ))}
      </ul>
      {!readOnly && (
        <div className="flex gap-2">
          <Input
            value={draft}
            maxLength={MAX_LIST_ITEM_LENGTH}
            placeholder={isFull ? `Limit of ${MAX_LIST_ITEMS} reached` : placeholder}
            aria-label={`Add to ${label}`}
            disabled={isFull}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={handleKeyDown}
            className="h-8"
          />
          <Button variant="outline" size="sm" onClick={addDraft} disabled={isFull || !draft.trim()}>
            <Plus /> Add
          </Button>
        </div>
      )}
    </div>
  );
}
