import {
  type BoardAccessInfo,
  type BoardActivity,
  SHEET_ROLES,
  type SheetRole,
} from '@flowforge/shared';
import { ChevronDown, Copy, Crown, History, Loader2, Trash2, UserPlus, Users } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { api } from '@/lib/api';
import { buildBoardUrl } from '@/lib/router';
import { useSessionStore } from '@/lib/session';
import { SHARE_PERMISSION_LABELS } from '@/lib/shareAccess';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/** One activity entry as a sentence, e.g. "edited: 2 added, 5 changed". */
function describeActivity(entry: BoardActivity): string {
  const { detail } = entry;
  const role = (value: unknown) =>
    SHARE_PERMISSION_LABELS[value as SheetRole]?.toLowerCase() ?? String(value ?? '');
  switch (entry.action) {
    case 'created':
      return 'created the sheet';
    case 'renamed':
      return `renamed it from “${detail.from ?? ''}” to “${detail.to ?? ''}”`;
    case 'edited': {
      const parts = [
        Number(detail.added) > 0 ? `${plural(Number(detail.added), 'item')} added` : null,
        Number(detail.changed) > 0 ? `${Number(detail.changed)} changed` : null,
        Number(detail.removed) > 0 ? `${Number(detail.removed)} removed` : null,
      ].filter(Boolean);
      return `edited (${parts.join(', ') || 'small changes'})`;
    }
    case 'shared':
      return `shared it with ${detail.email ?? 'someone'} (${role(detail.role)})`;
    case 'role-changed':
      return `changed ${detail.email ?? 'someone'}’s access to ${role(detail.role)}`;
    case 'unshared':
      return `removed ${detail.email ?? 'someone'}`;
    case 'left':
      return 'left the sheet';
    case 'owner-changed':
      return `made ${detail.to ?? 'someone'} the owner`;
    default:
      return entry.action;
  }
}

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** Who changed or shared this sheet, newest first. Loaded when opened. */
function SheetActivity({ boardId }: { boardId: string }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<BoardActivity[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    api
      .getActivity(boardId)
      .then((list) => {
        if (!cancelled) setEntries(list);
      })
      .catch((failure: unknown) => {
        if (!cancelled) setError(errorText(failure));
      });
    return () => {
      cancelled = true;
    };
  }, [open, boardId]);

  return (
    <section className="space-y-1.5">
      <button
        type="button"
        className="flex items-center gap-1 text-xs font-medium uppercase tracking-wide text-muted-foreground hover:text-foreground"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <History className="size-3.5" aria-hidden /> Activity
        <ChevronDown className={`size-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && error && <p className="text-sm text-destructive">{error}</p>}
      {open && !entries && !error && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading…
        </p>
      )}
      {open && entries && (
        <ul className="max-h-48 space-y-1 overflow-y-auto rounded-md border px-3 py-2 text-xs">
          {entries.length === 0 && <li className="text-muted-foreground">Nothing recorded yet.</li>}
          {entries.map((entry) => (
            <li key={entry.id} className="flex gap-2">
              <span className="shrink-0 text-muted-foreground">{formatWhen(entry.updatedAt)}</span>
              <span className="min-w-0">
                <strong className="font-medium">{entry.actor || 'Someone'}</strong>{' '}
                {describeActivity(entry)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Signed-in sharing: invite people by email with a role; the server enforces it. */
export function PeopleSharePanel({
  boardId,
  boardName,
  onClose,
}: {
  boardId: string;
  boardName: string;
  onClose: () => void;
}): React.JSX.Element {
  const user = useSessionStore((state) => state.user);
  const [info, setInfo] = useState<BoardAccessInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<SheetRole>('edit');
  const [busy, setBusy] = useState(false);
  const [transferTo, setTransferTo] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getBoardAccess(boardId)
      .then((next) => {
        if (!cancelled) setInfo(next);
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(errorText(error));
      });
    return () => {
      cancelled = true;
    };
  }, [boardId]);

  const isOwner = info?.role === 'owner';

  async function run(task: () => Promise<BoardAccessInfo | void>, success?: string): Promise<void> {
    setBusy(true);
    try {
      const next = (await task()) ?? (await api.getBoardAccess(boardId));
      setInfo(next);
      // Ownership may have moved: keep the cached role (read-only handling) in step.
      useSessionStore.getState().setRole(boardId, next.role);
      if (success) toast.success(success);
    } catch (error) {
      toast.error('Could not update sharing', { description: errorText(error) });
    } finally {
      setBusy(false);
    }
  }

  function handleInvite(event: FormEvent): void {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    if (!address) return;
    void run(async () => {
      const next = await api.addMember(boardId, { email: address, role });
      setEmail('');
      return next;
    }, `Shared with ${address}`);
  }

  async function copyLink(): Promise<void> {
    const url = `${window.location.origin}${buildBoardUrl(boardId, false)}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Link copied', { description: 'Only people you have added can open it.' });
    } catch {
      toast.info('Copy this link', { description: url, duration: 10000 });
    }
  }

  return (
    <div className="space-y-4">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Users className="size-4 text-primary" aria-hidden /> Share “{boardName}”
        </DialogTitle>
        <DialogDescription>
          People you add open this sheet after signing in with that email, and work on it with you
          live.
        </DialogDescription>
      </DialogHeader>

      {isOwner && (
        <form onSubmit={handleInvite} className="flex gap-2">
          <Input
            type="email"
            required
            placeholder="name@company.com"
            aria-label="Email address to share with"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="flex-1"
          />
          <NativeSelect
            aria-label="Access"
            value={role}
            onChange={(event) => setRole(event.target.value as SheetRole)}
            className="w-36"
          >
            {SHEET_ROLES.map((option) => (
              <option key={option} value={option}>
                {SHARE_PERMISSION_LABELS[option]}
              </option>
            ))}
          </NativeSelect>
          <Button type="submit" disabled={busy}>
            <UserPlus /> Add
          </Button>
        </form>
      )}

      <section className="space-y-1.5">
        <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          People with access
        </h3>
        {loadError && <p className="text-sm text-destructive">{loadError}</p>}
        {!info && !loadError && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Loading…
          </p>
        )}
        {info && (
          <ul className="max-h-64 divide-y overflow-y-auto rounded-md border">
            {info.owner && (
              <li className="flex items-center gap-2 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate">
                  {info.owner.name || info.owner.email}
                  {info.owner.email === user?.email && ' (you)'}
                  <span className="block truncate text-xs text-muted-foreground">{info.owner.email}</span>
                </span>
                <span className="text-xs text-muted-foreground">Owner</span>
              </li>
            )}
            {info.members.map((member) => (
              <li key={member.email} className="flex items-center gap-2 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate">
                  {member.name ?? member.email}
                  {member.email === user?.email && ' (you)'}
                  <span className="block truncate text-xs text-muted-foreground">
                    {member.name ? member.email : 'Invited · no account yet'}
                  </span>
                </span>
                {isOwner ? (
                  <NativeSelect
                    aria-label={`Access for ${member.email}`}
                    value={member.role}
                    disabled={busy}
                    onChange={(event) =>
                      void run(() =>
                        api.updateMember(boardId, member.email, event.target.value as SheetRole),
                      )
                    }
                    className="h-8 w-32 text-xs"
                  >
                    {SHEET_ROLES.map((option) => (
                      <option key={option} value={option}>
                        {SHARE_PERMISSION_LABELS[option]}
                      </option>
                    ))}
                  </NativeSelect>
                ) : (
                  <span className="text-xs text-muted-foreground">
                    {SHARE_PERMISSION_LABELS[member.role]}
                  </span>
                )}
                {isOwner && member.name !== null && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={busy}
                    aria-label={`Make ${member.email} the owner`}
                    title="Make owner"
                    onClick={() => setTransferTo(member.email)}
                  >
                    <Crown className="size-3.5" />
                  </Button>
                )}
                {isOwner && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={busy}
                    aria-label={`Remove ${member.email}`}
                    onClick={() =>
                      void run(() => api.removeMember(boardId, member.email), `Removed ${member.email}`)
                    }
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                )}
              </li>
            ))}
            {info.members.length === 0 && (
              <li className="px-3 py-2 text-xs text-muted-foreground">
                {isOwner ? 'Only you so far — add someone above.' : 'No one else yet.'}
              </li>
            )}
          </ul>
        )}
      </section>

      <SheetActivity boardId={boardId} />

      <ConfirmDialog
        open={transferTo !== null}
        title="Transfer ownership?"
        description={`${transferTo ?? ''} becomes the owner of “${boardName}” and decides who can open it. You stay on the sheet as an editor.`}
        confirmLabel="Make owner"
        onConfirm={() => {
          const target = transferTo;
          if (target) {
            void run(() => api.transferOwnership(boardId, target), `${target} now owns this sheet`);
          }
        }}
        onOpenChange={(open) => {
          if (!open) setTransferTo(null);
        }}
      />

      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>
          Done
        </Button>
        <Button type="button" variant="outline" onClick={() => void copyLink()}>
          <Copy /> Copy link
        </Button>
      </DialogFooter>
    </div>
  );
}
