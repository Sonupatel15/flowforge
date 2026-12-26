import { Keyboard } from 'lucide-react';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Kbd } from '@/components/ui/kbd';
import { type ShortcutDescription, SHORTCUTS } from '@/lib/shortcuts';
import { useUiStore } from '@/store/uiStore';

const GROUPS: Array<ShortcutDescription['group']> = ['General', 'Editing', 'View', 'Presentation'];

export function HelpDialog(): React.JSX.Element {
  const open = useUiStore((state) => state.helpOpen);
  const setHelpOpen = useUiStore((state) => state.setHelpOpen);

  return (
    <Dialog open={open} onOpenChange={setHelpOpen}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Keyboard className="size-5" /> Keyboard shortcuts
          </DialogTitle>
          <DialogDescription>Work faster without reaching for the mouse.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-6 sm:grid-cols-2">
          {GROUPS.map((group) => (
            <section key={group} className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {group}
              </h3>
              <ul className="space-y-1.5">
                {SHORTCUTS.filter((shortcut) => shortcut.group === group).map((shortcut) => (
                  <li
                    key={`${group}-${shortcut.description}`}
                    className="flex items-center justify-between gap-3 text-sm"
                  >
                    <span>{shortcut.description}</span>
                    <span className="flex shrink-0 gap-1">
                      {shortcut.keys.map((key) => (
                        <Kbd key={key}>{key}</Kbd>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
