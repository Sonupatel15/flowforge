import { UserRound } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useUiStore } from '@/store/uiStore';

interface NamePromptDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const ANONYMOUS_NAME = 'Anonymous';

export function NamePromptDialog({ open, onOpenChange }: NamePromptDialogProps): React.JSX.Element {
  const currentName = useUiStore((state) => state.userName);
  const hasRealName = currentName !== '' && currentName !== ANONYMOUS_NAME;
  const [name, setName] = useState(hasRealName ? currentName : '');
  const [wasOpen, setWasOpen] = useState(open);
  // Captured on open so the copy doesn't flip while the dialog animates closed after saving.
  const [isRename, setIsRename] = useState(hasRealName);

  // Re-seed the field on every open so it never shows a stale or abandoned draft.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setName(hasRealName ? currentName : '');
      setIsRename(hasRealName);
    }
  }

  function save(value: string): void {
    useUiStore.getState().setUserName(value);
    onOpenChange(false);
  }

  function handleSubmit(event: FormEvent): void {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed) {
      save(trimmed);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        // Closing without a name counts as "skip" so the prompt does not come back every visit.
        if (!nextOpen && !useUiStore.getState().userName) {
          useUiStore.getState().setUserName(ANONYMOUS_NAME);
        }
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="max-w-sm">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <div className="mb-2 flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              <UserRound className="size-5" />
            </div>
            <DialogTitle>{isRename ? 'Change your name' : 'Welcome to FlowForge'}</DialogTitle>
            <DialogDescription>
              What should we call you? Your name is shown on the roles and connections you create.
            </DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            aria-label="Your name"
            placeholder="Your name"
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => save(currentName || ANONYMOUS_NAME)}>
              {isRename ? 'Cancel' : 'Skip'}
            </Button>
            <Button type="submit" disabled={!name.trim()}>
              {isRename ? 'Save' : 'Continue'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
