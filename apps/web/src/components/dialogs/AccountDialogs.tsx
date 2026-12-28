import { type AuthUser, PASSWORD_MIN_LENGTH, PROFILE_LIMITS, type SessionInfo } from '@flowforge/shared';
import { KeyRound, Laptop, Loader2, LogOut, Mail, Trash2, UserRound } from 'lucide-react';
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
import { PasswordInput } from '@/components/ui/password-input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { authApi, useSessionStore } from '@/lib/session';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

function formatWhen(iso: string | null): string {
  if (!iso) return 'unknown';
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/* ---------- Account settings: profile details and password ---------- */

export type AccountSettingsTab = 'profile' | 'email' | 'password';

function ProfileForm({
  user,
  onChangeEmail,
  onDone,
}: {
  user: AuthUser;
  onChangeEmail: () => void;
  onDone: () => void;
}): React.JSX.Element {
  const [name, setName] = useState(user.name);
  const [jobTitle, setJobTitle] = useState(user.jobTitle ?? '');
  const [organization, setOrganization] = useState(user.organization ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signInMethods = [
    user.hasPassword !== false ? 'Email and password' : null,
    user.hasGoogle ? 'Google' : null,
  ].filter(Boolean);

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await authApi.updateProfile({
        name: name.trim(),
        jobTitle: jobTitle.trim(),
        organization: organization.trim(),
      });
      toast.success('Profile saved');
      onDone();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor="profile-email">Email</Label>
          <button type="button" className="text-xs text-primary hover:underline" onClick={onChangeEmail}>
            Change
          </button>
        </div>
        <Input id="profile-email" type="email" value={user.email} readOnly disabled />
        <p className="text-xs text-muted-foreground">
          {user.emailVerified ? 'Confirmed' : 'Not confirmed yet'}
          {signInMethods.length > 0 && ` · Signs in with ${signInMethods.join(' or ')}`}
          {user.createdAt &&
            ` · Member since ${new Date(user.createdAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}`}
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="profile-name">Display name</Label>
        <Input
          id="profile-name"
          autoComplete="name"
          required
          maxLength={PROFILE_LIMITS.name}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <p className="text-xs text-muted-foreground">
          Shown to collaborators and recorded as the author of what you add.
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="profile-job-title">Job title (optional)</Label>
        <Input
          id="profile-job-title"
          autoComplete="organization-title"
          maxLength={PROFILE_LIMITS.jobTitle}
          value={jobTitle}
          onChange={(event) => setJobTitle(event.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="profile-organization">Organization (optional)</Label>
        <Input
          id="profile-organization"
          autoComplete="organization"
          maxLength={PROFILE_LIMITS.organization}
          value={organization}
          onChange={(event) => setOrganization(event.target.value)}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || !name.trim()}>
          {busy && <Loader2 className="animate-spin" />} Save profile
        </Button>
      </DialogFooter>
    </form>
  );
}

function EmailForm({
  user,
  mailConfigured,
  onDone,
}: {
  user: AuthUser;
  mailConfigured: boolean;
  onDone: () => void;
}): React.JSX.Element {
  const [newEmail, setNewEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsPassword = user.hasPassword !== false;

  if (!mailConfigured) {
    return (
      <p className="text-sm text-muted-foreground">
        Your email is <span className="font-medium text-foreground">{user.email}</span>. Changing it
        needs a confirmation email, and this server cannot send emails yet.
      </p>
    );
  }

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const address = newEmail.trim().toLowerCase();
    try {
      await authApi.requestEmailChange(address, needsPassword ? password : undefined);
      toast.success('Check your new inbox', {
        description: `Click the link sent to ${address} to finish. Until then, keep using ${user.email}.`,
      });
      onDone();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="email-current">Current email</Label>
        <Input id="email-current" type="email" value={user.email} readOnly disabled />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="email-new">New email</Label>
        <Input
          id="email-new"
          type="email"
          required
          autoComplete="email"
          maxLength={254}
          value={newEmail}
          onChange={(event) => setNewEmail(event.target.value)}
        />
      </div>
      {needsPassword && (
        <div className="space-y-1.5">
          <Label htmlFor="email-password">Current password</Label>
          <PasswordInput
            id="email-password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        We email a link to the new address; your email changes only once you click it. Sheets shared
        with your current address move with you, and the current address gets a notice.
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || !newEmail.trim()}>
          {busy && <Loader2 className="animate-spin" />} Send confirmation link
        </Button>
      </DialogFooter>
    </form>
  );
}

async function emailPasswordLink(email: string): Promise<void> {
  try {
    await authApi.forgotPassword(email);
    toast.success('Check your inbox', { description: `A link to choose a password is on its way to ${email}.` });
  } catch (failure) {
    toast.error('Could not send the email', { description: errorText(failure) });
  }
}

function PasswordForm({
  user,
  mailConfigured,
  onDone,
}: {
  user: AuthUser;
  mailConfigured: boolean;
  onDone: () => void;
}): React.JSX.Element {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (user.hasPassword === false) {
    return (
      <div className="space-y-4 text-sm">
        <p className="text-muted-foreground">
          This account signs in with Google and has no password. Add one to also sign in with your
          email address.
        </p>
        {mailConfigured ? (
          <Button type="button" onClick={() => void emailPasswordLink(user.email)}>
            <KeyRound /> Email me a link to set a password
          </Button>
        ) : (
          <p className="text-muted-foreground">Password emails are not set up on this server yet.</p>
        )}
      </div>
    );
  }

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (next !== confirm) {
      setError('The two new passwords do not match.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const signedOut = await authApi.changePassword(current, next);
      toast.success('Password changed', {
        description:
          signedOut === 0
            ? undefined
            : `Signed out ${signedOut} other device${signedOut === 1 ? '' : 's'}.`,
      });
      onDone();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor="password-current">Current password</Label>
          {mailConfigured && (
            <button
              type="button"
              className="text-xs text-primary hover:underline"
              onClick={() => void emailPasswordLink(user.email)}
            >
              Forgot it?
            </button>
          )}
        </div>
        <PasswordInput
          id="password-current"
          required
          autoComplete="current-password"
          value={current}
          onChange={(event) => setCurrent(event.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="password-new">New password</Label>
        <PasswordInput
          id="password-new"
          required
          minLength={PASSWORD_MIN_LENGTH}
          autoComplete="new-password"
          value={next}
          onChange={(event) => setNext(event.target.value)}
        />
        <p className="text-xs text-muted-foreground">At least {PASSWORD_MIN_LENGTH} characters.</p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="password-confirm">Repeat the new password</Label>
        <PasswordInput
          id="password-confirm"
          required
          minLength={PASSWORD_MIN_LENGTH}
          autoComplete="new-password"
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        Your other devices are signed out once the new password is saved.
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />} Change password
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Profile details (name, job title, organization) and password, for the signed-in account. */
export function AccountSettingsDialog({
  open,
  initialTab,
  onOpenChange,
}: {
  open: boolean;
  initialTab: AccountSettingsTab;
  onOpenChange: (open: boolean) => void;
}): React.JSX.Element | null {
  const user = useSessionStore((state) => state.user);
  const mailConfigured = useSessionStore((state) => state.auth?.mailConfigured ?? false);
  const [tab, setTab] = useState<AccountSettingsTab>(initialTab);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  if (!user) {
    return null;
  }
  const close = () => onOpenChange(false);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Account settings</DialogTitle>
          <DialogDescription>Your profile details, email address and password.</DialogDescription>
        </DialogHeader>
        <Tabs value={tab} onValueChange={(value) => setTab(value as AccountSettingsTab)}>
          <TabsList>
            <TabsTrigger value="profile" className="gap-1.5">
              <UserRound className="size-3.5" aria-hidden /> Profile
            </TabsTrigger>
            <TabsTrigger value="email" className="gap-1.5">
              <Mail className="size-3.5" aria-hidden /> Email
            </TabsTrigger>
            <TabsTrigger value="password" className="gap-1.5">
              <KeyRound className="size-3.5" aria-hidden /> Password
            </TabsTrigger>
          </TabsList>
          <TabsContent value="profile">
            <ProfileForm user={user} onChangeEmail={() => setTab('email')} onDone={close} />
          </TabsContent>
          <TabsContent value="email">
            <EmailForm user={user} mailConfigured={mailConfigured} onDone={close} />
          </TabsContent>
          <TabsContent value="password">
            <PasswordForm user={user} mailConfigured={mailConfigured} onDone={close} />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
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
            {hasPassword ? (
              <PasswordInput
                id="delete-account-confirm"
                autoComplete="current-password"
                required
                value={value}
                onChange={(event) => setValue(event.target.value)}
              />
            ) : (
              <Input
                id="delete-account-confirm"
                type="email"
                autoComplete="off"
                required
                value={value}
                onChange={(event) => setValue(event.target.value)}
              />
            )}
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
