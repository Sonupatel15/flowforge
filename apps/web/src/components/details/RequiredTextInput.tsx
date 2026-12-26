import { useEffect, useRef, useState } from 'react';

import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

interface RequiredTextInputProps {
  id: string;
  value: string;
  readOnly: boolean;
  className?: string;
  ariaLabel: string;
  onChange: (value: string) => void;
}

/**
 * Text input that never saves an empty value (e.g. titles): empty drafts revert on blur.
 * Enter commits and leaves the field; Escape restores the value from before editing.
 */
export function RequiredTextInput({
  id,
  value,
  readOnly,
  className,
  ariaLabel,
  onChange,
}: RequiredTextInputProps): React.JSX.Element {
  const [draft, setDraft] = useState(value);
  const [isFocused, setIsFocused] = useState(false);
  const valueOnFocusRef = useRef(value);

  useEffect(() => {
    if (!isFocused) {
      setDraft(value);
    }
  }, [value, isFocused]);

  return (
    <Input
      id={id}
      aria-label={ariaLabel}
      value={draft}
      readOnly={readOnly}
      maxLength={200}
      aria-invalid={draft.trim() === ''}
      className={cn(draft.trim() === '' && 'border-destructive', className)}
      onFocus={() => {
        valueOnFocusRef.current = value;
        setIsFocused(true);
      }}
      onKeyDown={(event) => {
        if (readOnly || event.nativeEvent.isComposing) {
          return;
        }
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          if (valueOnFocusRef.current !== value) {
            onChange(valueOnFocusRef.current);
          }
          setDraft(valueOnFocusRef.current);
          event.currentTarget.blur();
        }
      }}
      onBlur={() => {
        setIsFocused(false);
        setDraft(value);
      }}
      onChange={(event) => {
        setDraft(event.target.value);
        const trimmed = event.target.value.trim();
        if (trimmed) {
          onChange(event.target.value);
        }
      }}
    />
  );
}
