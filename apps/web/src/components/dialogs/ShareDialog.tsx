import { Copy, Info, Link, LogIn } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { toast } from 'sonner';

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
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { useSheetAccess } from '@/hooks/useSheetAccess';
import { copyShareLink } from '@/lib/actions';
import { isLocalStorageMode } from '@/lib/api';
import { useSessionStore } from '@/lib/session';
import {
  EXPIRY_PRESET_LABELS,
  EXPIRY_PRESETS,
  expiryFromPreset,
  type ExpiryPreset,
  FALLBACK_SHARE_DEFAULT,
  readShareDefault,
  SHARE_PERMISSION_HINTS,
  SHARE_PERMISSION_LABELS,
  SHARE_PERMISSIONS,
  type SharePermission,
  writeShareDefault,
} from '@/lib/shareAccess';
import { useGraphStore } from '@/store/graphStore';
import { usePlatformUiStore } from '@/store/platformUiStore';

import { PeopleSharePanel } from './PeopleSharePanel';

function storedDefault(boardId: string | null): {
  permission: SharePermission;
  expiry: ExpiryPreset;
} {
  if (!boardId) return FALLBACK_SHARE_DEFAULT;
  try {
    return readShareDefault(window.localStorage, boardId);
  } catch {
    return FALLBACK_SHARE_DEFAULT;
  }
}

/** Share link with a permission (view / comment / edit) and an expiry date. */
export function ShareDialog({ readOnly }: { readOnly: boolean }): React.JSX.Element {
  const open = usePlatformUiStore((state) => state.shareDialogOpen);
  const setOpen = usePlatformUiStore((state) => state.setShareDialogOpen);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-lg">
        {open && <ShareDialogContent readOnly={readOnly} onClose={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  );
}

/** Signed in with cloud sheets: share with people. Otherwise: a link (as before). */
function ShareDialogContent({
  readOnly,
  onClose,
}: {
  readOnly: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const boardId = useGraphStore((state) => state.boardId);
  const boardName = useGraphStore((state) => state.boardName);
  const signedIn = useSessionStore((state) => state.user !== null);
  if (signedIn && !isLocalStorageMode() && boardId) {
    return <PeopleSharePanel boardId={boardId} boardName={boardName} onClose={onClose} />;
  }
  return <ShareDialogBody readOnly={readOnly} onClose={onClose} />;
}

function ShareDialogBody({
  readOnly,
  onClose,
}: {
  readOnly: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const boardId = useGraphStore((state) => state.boardId);
  const boardName = useGraphStore((state) => state.boardName);
  const access = useSheetAccess();
  // People who can't edit can pass on at most what they have themselves.
  const allowed = SHARE_PERMISSIONS.filter((permission) => {
    if (!readOnly) return true;
    if (permission === 'edit') return false;
    return permission === 'view' || access.canComment;
  });
  const initial = storedDefault(boardId);
  const [permission, setPermission] = useState<SharePermission>(
    allowed.includes(initial.permission) ? initial.permission : allowed[0],
  );
  const [expiry, setExpiry] = useState<ExpiryPreset>(initial.expiry);
  const [customDate, setCustomDate] = useState('');
  const [saveAsDefault, setSaveAsDefault] = useState(false);
  const [busy, setBusy] = useState(false);
  const staticMode = isLocalStorageMode();
  const authEnabled = useSessionStore((state) => Boolean(state.auth?.enabled && !state.user));

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    let expiresAt: string | null;
    try {
      expiresAt = expiryFromPreset(expiry, new Date(), customDate);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Invalid expiry date');
      return;
    }
    if (saveAsDefault && boardId) {
      try {
        writeShareDefault(window.localStorage, boardId, { permission, expiry });
      } catch (error) {
        console.warn('Could not save the sharing default', error);
      }
    }
    setBusy(true);
    try {
      const url = await copyShareLink({ permission, expiresAt });
      if (url) onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Link className="size-4 text-primary" aria-hidden /> Share “{boardName}”
        </DialogTitle>
        <DialogDescription>
          Choose what people who open the link can do, and when it stops working.
        </DialogDescription>
      </DialogHeader>

      {authEnabled && (
        <div className="flex items-center gap-3 rounded-md border border-primary/30 bg-primary/5 p-2.5 text-sm">
          <p className="flex-1">
            <span className="font-medium">Work on it together?</span>{' '}
            <span className="text-muted-foreground">
              Sign in to invite people by email and edit live with them.
            </span>
          </p>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              onClose();
              useSessionStore.getState().openDialog('sign-in');
            }}
          >
            <LogIn /> Sign in
          </Button>
        </div>
      )}

      <fieldset className="space-y-2">
        <legend className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Permission
        </legend>
        {allowed.map((option) => (
          <label
            key={option}
            className="flex cursor-pointer items-start gap-2 rounded-md border p-2.5 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5"
          >
            <input
              type="radio"
              name="share-permission"
              value={option}
              checked={permission === option}
              onChange={() => setPermission(option)}
              className="mt-0.5"
            />
            <span>
              <span className="font-medium">{SHARE_PERMISSION_LABELS[option]}</span>
              <span className="block text-xs text-muted-foreground">
                {SHARE_PERMISSION_HINTS[option]}
              </span>
            </span>
          </label>
        ))}
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="share-expiry">Link expires</Label>
          <NativeSelect
            id="share-expiry"
            value={expiry}
            onChange={(event) => setExpiry(event.target.value as ExpiryPreset)}
          >
            {EXPIRY_PRESETS.map((preset) => (
              <option key={preset} value={preset}>
                {EXPIRY_PRESET_LABELS[preset]}
              </option>
            ))}
          </NativeSelect>
        </div>
        {expiry === 'custom' && (
          <div className="space-y-1.5">
            <Label htmlFor="share-expiry-date">Expiry date</Label>
            <Input
              id="share-expiry-date"
              type="date"
              required
              value={customDate}
              onChange={(event) => setCustomDate(event.target.value)}
            />
          </div>
        )}
      </div>

      {!readOnly && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={saveAsDefault}
            onChange={(event) => setSaveAsDefault(event.target.checked)}
          />
          Use these settings as this sheet’s default
        </label>
      )}

      <div className="flex gap-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        {staticMode ? (
          <p>
            This deployment has no server: the link contains the whole sheet, and the permission and
            expiry are enforced by FlowForge in the recipient’s browser. Someone technical could
            alter the link to remove them, so don’t rely on this for sensitive content.
          </p>
        ) : (
          <p>
            This server has no accounts: the permission and expiry travel in the link and are
            enforced by the app, not by the server. Anyone who edits the URL can bypass them.
          </p>
        )}
      </div>

      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || !boardId}>
          <Copy /> Copy link
        </Button>
      </DialogFooter>
    </form>
  );
}
