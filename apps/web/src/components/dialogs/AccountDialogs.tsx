import type { SessionInfo } from '@flowforge/shared';
import { Laptop, Loader2, LogOut, Trash2 } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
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
import { authApi, useSessionStore } from '@/lib/session';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

function formatWhen(iso: string | null): string {
  if (!iso) return 'unknown';
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** Browsers and devices signed in to this account, with sign-out per device or everywhere else. */
export function DevicesDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): React.JSX.Element {
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setSessions(null);
    setLoadError(null);
    authApi
      .listSessions()
      .then((list) => {
        if (!cancelled) setSessions(list);
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(errorText(error));
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  async function signOutDevice(session: SessionInfo): Promise<void> {
    if (session.current) {
      await authApi.signOut();
      return;
    }
    setBusy(true);
    try {
      await authApi.signOutDevice(session.id);
      setSessions((list) => list?.filter((item) => item.id !== session.id) ?? null);
      toast.success(`Signed out ${session.device}`);
    } catch (error) {
      toast.error('Could not sign out that device', { description: errorText(error) });
    } finally {
      setBusy(false);
    }
  }

  async function signOutOthers(): Promise<void> {
    setBusy(true);
    try {
      const removed = await authApi.signOutOtherDevices();
      setSessions((list) => list?.filter((item) => item.current) ?? null);
      toast.success(
        removed === 0
          ? 'No other devices were signed in'
          : `Signed out ${removed} other device${removed === 1 ? '' : 's'}`,
      );
    } catch (error) {
      toast.error('Could not sign out the other devices', { description: errorText(error) });
    } finally {
      setBusy(false);
    }
  }

  const others = sessions?.filter((session) => !session.current).length ?? 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Signed-in devices</DialogTitle>
          <DialogDescription>
            Every browser where you are signed in. Sign out any you do not recognise.
          </DialogDescription>
        </DialogHeader>
        {loadError && <p className="text-sm text-destructive">{loadError}</p>}
        {!sessions && !loadError && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Loading…
          </p>
        )}
        {sessions && (
          <ul className="max-h-72 divide-y overflow-y-auto rounded-md border">
            {sessions.map((session) => (
              <li key={session.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <Laptop className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {session.device}
                    {session.current && (
                      <span className="ml-1.5 text-xs font-normal text-primary">This device</span>
                    )}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    Last active {formatWhen(session.lastSeenAt)} · signed in{' '}
                    {formatWhen(session.createdAt)}
                  </span>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => void signOutDevice(session)}
                >
                  Sign out
                </Button>
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button
            variant="outline"
            disabled={busy || others === 0}
            onClick={() => void signOutOthers()}
          >
            <LogOut /> Sign out everywhere else
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Permanently deletes the account and the sheets it owns, after confirming. */
export function DeleteAccountDialog({
  open,
  hasPassword,
  onOpenChange,
}: {
  open: boolean;
  /** False for Google-only accounts, which confirm by typing their email. */
  hasPassword: boolean;
  onOpenChange: (open: boolean) => void;
}): React.JSX.Element {
  const email = useSessionStore((state) => state.user?.email ?? '');
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setValue('');
      setError(null);
    }
  }, [open]);

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await authApi.deleteAccount(
        hasPassword ? { password: value } : { confirmEmail: value.trim().toLowerCase() },
      );
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <Trash2 className="size-4" aria-hidden /> Delete account
            </DialogTitle>
            <DialogDescription>
              This permanently deletes your account, every sheet you own (for everyone they are
              shared with) and your access to sheets shared with you. Sheets kept in this browser
              are not affected. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="delete-account-confirm">
              {hasPassword ? 'Your password' : `Type ${email} to confirm`}
            </Label>
            <Input
              id="delete-account-confirm"
              type={hasPassword ? 'password' : 'email'}
              autoComplete={hasPassword ? 'current-password' : 'off'}
              required
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={busy || !value}>
              {busy ? 'Deleting…' : 'Delete my account'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
