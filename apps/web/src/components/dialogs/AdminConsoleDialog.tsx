import { type AdminOverview, type AdminPlan, type AdminUser, PLAN_LIMITS } from '@flowforge/shared';
import {
  CircleAlert,
  CircleCheck,
  Copy,
  KeyRound,
  Loader2,
  LogOut,
  MailCheck,
  MoreHorizontal,
  Plus,
  Search,
  Server,
  Shield,
  ShieldOff,
  Tag,
  Trash2,
  UserCheck,
  Users,
  UserX,
  X,
} from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { adminApi } from '@/lib/adminApi';
import { authApi, useSessionStore } from '@/lib/session';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

function formatDate(iso: string | null): string {
  if (!iso) return 'never';
  return new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' });
}

function sheetLimit(maxSheets: number | null): string {
  return maxSheets === null ? 'unlimited' : String(maxSheets);
}

/* ---------- Users ---------- */

interface PendingConfirm {
  title: string;
  description: string;
  confirmLabel: string;
  run: () => Promise<void>;
}

function GrantPlanForm({
  user,
  plans,
  onGranted,
  onCancel,
}: {
  user: AdminUser;
  plans: AdminPlan[];
  onGranted: (user: AdminUser) => void;
  onCancel: () => void;
}): React.JSX.Element {
  const [planId, setPlanId] = useState(plans[0]?.id ?? '');
  const [until, setUntil] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    try {
      // End of the chosen day, in the admin's time zone.
      const expiresAt = until ? new Date(`${until}T23:59:59`).toISOString() : null;
      onGranted(await adminApi.grantPlan(user.id, { planId, expiresAt }));
      toast.success('Plan granted', { description: user.email });
    } catch (error) {
      toast.error('Could not grant the plan', { description: errorText(error) });
    } finally {
      setBusy(false);
    }
  }

  if (plans.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        No plans yet. Create one in the Plans tab first.{' '}
        <button type="button" className="text-primary hover:underline" onClick={onCancel}>
          Close
        </button>
      </p>
    );
  }
  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-wrap items-end gap-2">
      <div className="min-w-40 flex-1 space-y-1">
        <Label htmlFor={`grant-plan-${user.id}`} className="text-xs">
          Plan
        </Label>
        <NativeSelect
          id={`grant-plan-${user.id}`}
          value={planId}
          onChange={(e) => setPlanId(e.target.value)}
        >
          {plans.map((plan) => (
            <option key={plan.id} value={plan.id}>
              {plan.name} ({sheetLimit(plan.maxSheets)} sheets)
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="space-y-1">
        <Label htmlFor={`grant-until-${user.id}`} className="text-xs">
          Until (optional)
        </Label>
        <Input
          id={`grant-until-${user.id}`}
          type="date"
          value={until}
          min={new Date().toISOString().slice(0, 10)}
          onChange={(event) => setUntil(event.target.value)}
          className="h-9"
        />
      </div>
      <Button type="submit" size="sm" className="h-9" disabled={busy || !planId}>
        {busy && <Loader2 className="animate-spin" />} Grant
      </Button>
      <Button type="button" size="sm" variant="ghost" className="h-9" onClick={onCancel}>
        Cancel
      </Button>
    </form>
  );
}

function UserRow({
  user,
  plans,
  isSelf,
  onChanged,
  onConfirm,
  onResetLink,
}: {
  user: AdminUser;
  plans: AdminPlan[];
  isSelf: boolean;
  onChanged: (user: AdminUser) => void;
  onConfirm: (pending: PendingConfirm) => void;
  onResetLink: (email: string, link: string) => void;
}): React.JSX.Element {
  const [granting, setGranting] = useState(false);

  async function act(label: string, task: () => Promise<AdminUser | void>): Promise<void> {
    try {
      const updated = await task();
      if (updated) onChanged(updated);
      toast.success(label, { description: user.email });
    } catch (error) {
      toast.error('That did not work', { description: errorText(error) });
    }
  }

  async function sendReset(): Promise<void> {
    try {
      const result = await adminApi.sendPasswordReset(user.id);
      if (result.link) {
        onResetLink(user.email, result.link);
      } else {
        toast.success('Password-reset email sent', { description: user.email });
      }
    } catch (error) {
      toast.error('Could not create the reset link', { description: errorText(error) });
    }
  }

  return (
    <li className="space-y-2 py-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-medium">{user.name || user.email}</span>
            {user.isAdmin && (
              <Badge title={user.adminByConfig ? 'Listed in ADMIN_EMAILS' : undefined}>
                <Shield className="size-3" aria-hidden /> Admin
              </Badge>
            )}
            {user.disabled && (
              <Badge className="bg-destructive/10 text-destructive">Suspended</Badge>
            )}
            {!user.emailVerified && <Badge variant="outline">Unconfirmed</Badge>}
            {isSelf && <Badge variant="secondary">You</Badge>}
          </div>
          <div className="truncate text-xs text-muted-foreground">{user.email}</div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span>
              {user.sheetsOwned} / {sheetLimit(user.maxSheets)} sheets
            </span>
            <span aria-hidden>·</span>
            <span>Last active {formatDate(user.lastSeenAt)}</span>
            {user.subscriptions.map((subscription) => (
              <Badge key={subscription.id} variant="secondary" className="gap-1">
                <Tag className="size-3" aria-hidden />
                {subscription.planName}
                {subscription.currentPeriodEnd &&
                  ` until ${formatDate(subscription.currentPeriodEnd)}`}
                {subscription.provider === 'manual' ? (
                  <button
                    type="button"
                    className="ml-0.5 rounded-full hover:text-destructive"
                    aria-label={`Remove ${subscription.planName} from ${user.email}`}
                    onClick={() =>
                      onConfirm({
                        title: `Remove ${subscription.planName}?`,
                        description: `${user.email} goes back to the limits of their other plans. No sheets are deleted; if they are over the limit they just cannot add more.`,
                        confirmLabel: 'Remove plan',
                        run: () =>
                          act('Plan removed', () => adminApi.revokePlan(user.id, subscription.id)),
                      })
                    }
                  >
                    <X className="size-3" />
                  </button>
                ) : (
                  <span className="text-[10px] opacity-70">({subscription.provider})</span>
                )}
              </Badge>
            ))}
          </div>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${user.email}`}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuItem onSelect={() => setGranting(true)}>
              <Tag /> Grant a plan…
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void sendReset()}>
              <KeyRound /> Send password reset
            </DropdownMenuItem>
            {!user.emailVerified && (
              <DropdownMenuItem
                onSelect={() =>
                  void act('Email marked as confirmed', () => adminApi.verifyEmail(user.id))
                }
              >
                <MailCheck /> Mark email as confirmed
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              onSelect={() =>
                void act('Signed out everywhere', async () => {
                  await adminApi.signOutEverywhere(user.id);
                })
              }
            >
              <LogOut /> Sign out everywhere
            </DropdownMenuItem>
            {!isSelf && (
              <>
                <DropdownMenuSeparator />
                {user.role === 'admin' ? (
                  <DropdownMenuItem
                    onSelect={() =>
                      void act('Admin role removed', () =>
                        adminApi.updateUser(user.id, { role: 'user' }),
                      )
                    }
                  >
                    <ShieldOff /> Remove admin role
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem
                    onSelect={() =>
                      onConfirm({
                        title: `Make ${user.email} an admin?`,
                        description:
                          'Admins can see every account, change plans, suspend people and send password resets.',
                        confirmLabel: 'Make admin',
                        run: () =>
                          act('Now an admin', () =>
                            adminApi.updateUser(user.id, { role: 'admin' }),
                          ),
                      })
                    }
                  >
                    <Shield /> Make admin
                  </DropdownMenuItem>
                )}
                {user.disabled ? (
                  <DropdownMenuItem
                    onSelect={() =>
                      void act('Account restored', () =>
                        adminApi.updateUser(user.id, { disabled: false }),
                      )
                    }
                  >
                    <UserCheck /> Restore account
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive"
                    onSelect={() =>
                      onConfirm({
                        title: `Suspend ${user.email}?`,
                        description:
                          'They are signed out everywhere and cannot sign in until you restore the account. Their sheets are kept.',
                        confirmLabel: 'Suspend',
                        run: () =>
                          act('Account suspended', () =>
                            adminApi.updateUser(user.id, { disabled: true }),
                          ),
                      })
                    }
                  >
                    <UserX /> Suspend account
                  </DropdownMenuItem>
                )}
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {granting && (
        <GrantPlanForm
          user={user}
          plans={plans}
          onCancel={() => setGranting(false)}
          onGranted={(updated) => {
            setGranting(false);
            onChanged(updated);
          }}
        />
      )}
    </li>
  );
}

function UsersTab({ plans }: { plans: AdminPlan[] }): React.JSX.Element {
  const selfId = useSessionStore((state) => state.user?.id);
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const [resetLink, setResetLink] = useState<{ email: string; link: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const handle = window.setTimeout(() => {
      setLoadError(null);
      adminApi
        .listUsers(query)
        .then((list) => {
          if (cancelled) return;
          setUsers(list.users);
          setTotal(list.total);
        })
        .catch((error: unknown) => {
          if (!cancelled) setLoadError(errorText(error));
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [query]);

  async function loadMore(): Promise<void> {
    setLoadingMore(true);
    try {
      const list = await adminApi.listUsers(query, users?.length ?? 0);
      setUsers((current) => [...(current ?? []), ...list.users]);
      setTotal(list.total);
    } catch (error) {
      toast.error('Could not load more accounts', { description: errorText(error) });
    } finally {
      setLoadingMore(false);
    }
  }

  const replaceUser = useCallback((updated: AdminUser) => {
    setUsers(
      (current) => current?.map((user) => (user.id === updated.id ? updated : user)) ?? null,
    );
    if (updated.id === useSessionStore.getState().user?.id) {
      void authApi.refreshSession().catch(() => undefined);
    }
  }, []);

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search by email or name"
          aria-label="Search accounts"
          className="pl-8"
        />
      </div>
      {resetLink && (
        <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
          <p>
            This server cannot send email, so here is the reset link for{' '}
            <strong>{resetLink.email}</strong>. Send it to them privately; it works once. They
            choose their own password.
          </p>
          <div className="flex gap-2">
            <Input
              readOnly
              value={resetLink.link}
              className="h-8 font-mono text-[11px]"
              aria-label="Reset link"
            />
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                void navigator.clipboard
                  .writeText(resetLink.link)
                  .then(() => toast.success('Link copied'))
                  .catch(() => toast.error('Copy failed; select the link and copy it by hand.'));
              }}
            >
              <Copy /> Copy
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setResetLink(null)}
              aria-label="Hide link"
            >
              <X />
            </Button>
          </div>
        </div>
      )}
      {loadError && (
        <p role="alert" className="text-sm text-destructive">
          {loadError}
        </p>
      )}
      {users === null && !loadError && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading accounts…
        </p>
      )}
      {users && (
        <>
          <p className="text-xs text-muted-foreground">
            {total} account{total === 1 ? '' : 's'}
            {query && ' match'}
          </p>
          <ul className="divide-y">
            {users.map((user) => (
              <UserRow
                key={user.id}
                user={user}
                plans={plans}
                isSelf={user.id === selfId}
                onChanged={replaceUser}
                onConfirm={setPending}
                onResetLink={(email, link) => setResetLink({ email, link })}
              />
            ))}
          </ul>
          {users.length < total && (
            <Button
              variant="outline"
              size="sm"
              disabled={loadingMore}
              onClick={() => void loadMore()}
            >
              {loadingMore && <Loader2 className="animate-spin" />} Load more
            </Button>
          )}
        </>
      )}
      <ConfirmDialog
        open={pending !== null}
        title={pending?.title ?? ''}
        description={pending?.description ?? ''}
        confirmLabel={pending?.confirmLabel ?? 'Confirm'}
        onConfirm={() => void pending?.run()}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
      />
    </div>
  );
}

/* ---------- Plans ---------- */

interface PlanDraft {
  name: string;
  description: string;
  maxSheets: string;
  unlimited: boolean;
}

const EMPTY_DRAFT: PlanDraft = { name: '', description: '', maxSheets: '10', unlimited: false };

function draftFrom(plan: AdminPlan): PlanDraft {
  return {
    name: plan.name,
    description: plan.description,
    maxSheets: plan.maxSheets === null ? '' : String(plan.maxSheets),
    unlimited: plan.maxSheets === null,
  };
}

function PlanForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: PlanDraft;
  submitLabel: string;
  onSubmit: (input: {
    name: string;
    description: string;
    maxSheets: number | null;
  }) => Promise<void>;
  onCancel?: () => void;
}): React.JSX.Element {
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const maxSheets = Number.parseInt(draft.maxSheets, 10);
  const valid =
    draft.name.trim() !== '' &&
    (draft.unlimited || (Number.isInteger(maxSheets) && maxSheets >= 0));

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit({
        name: draft.name.trim(),
        description: draft.description.trim(),
        maxSheets: draft.unlimited ? null : maxSheets,
      });
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      className="space-y-2 rounded-lg border p-3"
    >
      <div className="grid gap-2 sm:grid-cols-[1fr_8rem]">
        <div className="space-y-1">
          <Label className="text-xs" htmlFor="plan-name">
            Name
          </Label>
          <Input
            id="plan-name"
            required
            maxLength={PLAN_LIMITS.name}
            value={draft.name}
            placeholder="e.g. Pro"
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs" htmlFor="plan-sheets">
            Max sheets
          </Label>
          <Input
            id="plan-sheets"
            type="number"
            min={0}
            max={PLAN_LIMITS.maxSheets}
            disabled={draft.unlimited}
            value={draft.unlimited ? '' : draft.maxSheets}
            placeholder={draft.unlimited ? 'Unlimited' : ''}
            onChange={(event) => setDraft({ ...draft, maxSheets: event.target.value })}
          />
        </div>
      </div>
      <div className="space-y-1">
        <Label className="text-xs" htmlFor="plan-description">
          Description (optional, only admins see it)
        </Label>
        <Input
          id="plan-description"
          maxLength={PLAN_LIMITS.description}
          value={draft.description}
          onChange={(event) => setDraft({ ...draft, description: event.target.value })}
        />
      </div>
      <label className="flex items-center gap-2 text-xs">
        <input
          type="checkbox"
          checked={draft.unlimited}
          onChange={(event) => setDraft({ ...draft, unlimited: event.target.checked })}
        />
        Unlimited sheets
      </label>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" size="sm" disabled={busy || !valid}>
          {busy && <Loader2 className="animate-spin" />} {submitLabel}
        </Button>
      </div>
    </form>
  );
}

function PlansTab({
  plans,
  overview,
  onPlansChange,
}: {
  plans: AdminPlan[];
  overview: AdminOverview | null;
  onPlansChange: (plans: AdminPlan[]) => void;
}): React.JSX.Element {
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<AdminPlan | null>(null);

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        Every account has the default plan. Grant extra plans to people in the Users tab; when
        someone has several, the most generous limit applies. Changing a plan&rsquo;s limit applies
        to everyone on it right away.
      </p>
      <ul className="space-y-2">
        <li className="rounded-lg border bg-muted/40 p-3">
          <div className="flex items-center gap-2 text-sm font-medium">
            {overview?.defaultPlan.name ?? 'Free'} <Badge variant="secondary">Default</Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            {sheetLimit(overview?.defaultPlan.maxSheets ?? null)} sheets · every signed-in account ·
            not signed in: {overview?.guestMaxSheets ?? '–'} sheets in the browser. Change these in{' '}
            <code className="text-[11px]">packages/shared/src/appConfig.ts</code> and redeploy.
          </p>
        </li>
        {plans.map((plan) =>
          editingId === plan.id ? (
            <li key={plan.id}>
              <PlanForm
                initial={draftFrom(plan)}
                submitLabel="Save plan"
                onCancel={() => setEditingId(null)}
                onSubmit={async (input) => {
                  onPlansChange(await adminApi.updatePlan(plan.id, input));
                  setEditingId(null);
                  toast.success('Plan saved');
                }}
              />
            </li>
          ) : (
            <li key={plan.id} className="flex items-start gap-3 rounded-lg border p-3">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{plan.name}</div>
                <p className="text-xs text-muted-foreground">
                  {sheetLimit(plan.maxSheets)} sheets · {plan.activeSubscribers} account
                  {plan.activeSubscribers === 1 ? '' : 's'}
                  {plan.description && ` · ${plan.description}`}
                </p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setEditingId(plan.id)}>
                Edit
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Delete ${plan.name}`}
                disabled={plan.activeSubscribers > 0}
                title={
                  plan.activeSubscribers > 0 ? 'Remove it from every account first' : undefined
                }
                onClick={() => setDeleting(plan)}
              >
                <Trash2 />
              </Button>
            </li>
          ),
        )}
      </ul>
      {creating ? (
        <PlanForm
          initial={EMPTY_DRAFT}
          submitLabel="Create plan"
          onCancel={() => setCreating(false)}
          onSubmit={async (input) => {
            onPlansChange(await adminApi.createPlan(input));
            setCreating(false);
            toast.success(`Created “${input.name}”`);
          }}
        />
      ) : (
        <Button size="sm" variant="outline" onClick={() => setCreating(true)}>
          <Plus /> New plan
        </Button>
      )}
      <ConfirmDialog
        open={deleting !== null}
        title={`Delete ${deleting?.name ?? 'plan'}?`}
        description="Nobody has this plan any more. Its history is removed too."
        confirmLabel="Delete plan"
        onConfirm={() => {
          if (!deleting) return;
          adminApi
            .deletePlan(deleting.id)
            .then((next) => {
              onPlansChange(next);
              toast.success('Plan deleted');
            })
            .catch((error: unknown) =>
              toast.error('Could not delete the plan', { description: errorText(error) }),
            );
        }}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      />
    </div>
  );
}

/* ---------- Server status ---------- */

function StatusLine({
  ok,
  children,
}: {
  ok: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <li className="flex items-start gap-2 text-sm">
      {ok ? (
        <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-label="OK" />
      ) : (
        <CircleAlert
          className="mt-0.5 size-4 shrink-0 text-amber-600"
          aria-label="Needs attention"
        />
      )}
      <div className="min-w-0">{children}</div>
    </li>
  );
}

function ServerTab({ overview }: { overview: AdminOverview | null }): React.JSX.Element {
  if (!overview) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Loading…
      </p>
    );
  }
  return (
    <ul className="space-y-3">
      <StatusLine ok={overview.mail.configured}>
        {overview.mail.configured ? (
          'Emails are on (password reset, confirmations, share invitations).'
        ) : (
          <>
            <div>Emails are off.</div>
            <p className="mt-1 break-words text-xs text-muted-foreground">
              {overview.mail.problem}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Set <code>MAIL_SENDERS</code> as a <em>Secret</em> on this Worker (Settings →
              Variables and Secrets), as JSON:{' '}
              <code>
                [{'{'}"email":"you@gmail.com","appPassword":"…","displayName":"FlowForge"{'}'}]
              </code>
              . Then redeploy. Until then, use “Send password reset” in the Users tab to get links
              you can pass on.
            </p>
          </>
        )}
      </StatusLine>
      <StatusLine ok={overview.rateLimitsEnabled}>
        Rate limits are {overview.rateLimitsEnabled ? 'on' : 'off'} (sign-in, sign-up, emails, new
        sheets).
      </StatusLine>
      <StatusLine ok>
        {overview.users} account{overview.users === 1 ? '' : 's'} · {overview.sheets} cloud sheet
        {overview.sheets === 1 ? '' : 's'}
      </StatusLine>
    </ul>
  );
}

/* ---------- Dialog ---------- */

/** Site administration: accounts, plans and server status. Opened from the account menu. */
export function AdminConsoleDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): React.JSX.Element {
  const [plans, setPlans] = useState<AdminPlan[]>([]);
  const [overview, setOverview] = useState<AdminOverview | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    Promise.all([adminApi.listPlans(), adminApi.overview()])
      .then(([planList, status]) => {
        if (cancelled) return;
        setPlans(planList);
        setOverview(status);
      })
      .catch((error: unknown) => {
        if (!cancelled)
          toast.error('Could not load the admin console', { description: errorText(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Admin console</DialogTitle>
          <DialogDescription>
            Accounts, plans and sheet limits, and the server&rsquo;s email setup.
          </DialogDescription>
        </DialogHeader>
        {open && (
          <Tabs defaultValue="users">
            <TabsList>
              <TabsTrigger value="users" className="gap-1.5">
                <Users className="size-3.5" aria-hidden /> Users
              </TabsTrigger>
              <TabsTrigger value="plans" className="gap-1.5">
                <Tag className="size-3.5" aria-hidden /> Plans
              </TabsTrigger>
              <TabsTrigger value="server" className="gap-1.5">
                <Server className="size-3.5" aria-hidden /> Server
                {overview && !overview.mail.configured && (
                  <span className="size-2 rounded-full bg-amber-500" aria-label="needs attention" />
                )}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="users">
              <UsersTab plans={plans} />
            </TabsContent>
            <TabsContent value="plans">
              <PlansTab plans={plans} overview={overview} onPlansChange={setPlans} />
            </TabsContent>
            <TabsContent value="server">
              <ServerTab overview={overview} />
            </TabsContent>
          </Tabs>
        )}
      </DialogContent>
    </Dialog>
  );
}
