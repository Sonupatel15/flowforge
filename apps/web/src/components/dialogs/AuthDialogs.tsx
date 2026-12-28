import { PASSWORD_MIN_LENGTH } from '@flowforge/shared';
import { KeyRound, Loader2, LogIn } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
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
import { useResolvedTheme } from '@/hooks/useTheme';
import { authApi, useSessionStore } from '@/lib/session';

/* ---------- Google Identity Services (loaded only when the server has a client id) ---------- */

interface GoogleIdentity {
  accounts: {
    id: {
      initialize: (options: {
        client_id: string;
        callback: (response: { credential: string }) => void;
        ux_mode?: 'popup';
      }) => void;
      renderButton: (element: HTMLElement, options: Record<string, unknown>) => void;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleIdentity;
  }
}

const GOOGLE_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
let googleScript: Promise<GoogleIdentity> | null = null;

function loadGoogleIdentity(): Promise<GoogleIdentity> {
  if (window.google) return Promise.resolve(window.google);
  googleScript ??= new Promise<GoogleIdentity>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GOOGLE_SCRIPT_URL;
    script.async = true;
    script.onload = () => (window.google ? resolve(window.google) : reject(new Error('missing')));
    script.onerror = () => {
      googleScript = null;
      reject(new Error('Could not load Google sign-in.'));
    };
    document.head.appendChild(script);
  });
  return googleScript;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

function GoogleSignInButton({ clientId }: { clientId: string }): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null);
  const theme = useResolvedTheme();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadGoogleIdentity()
      .then((google) => {
        const container = containerRef.current;
        if (cancelled || !container) return;
        google.accounts.id.initialize({
          client_id: clientId,
          ux_mode: 'popup',
          callback: (response) => {
            authApi.signInWithGoogle(response.credential).catch((error: unknown) => {
              toast.error('Google sign-in failed', { description: errorText(error) });
            });
          },
        });
        container.replaceChildren();
        google.accounts.id.renderButton(container, {
          type: 'standard',
          theme: theme === 'dark' ? 'filled_black' : 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'rectangular',
          width: Math.min(360, container.clientWidth || 360),
        });
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [clientId, theme]);

  if (failed) {
    return (
      <p className="text-center text-xs text-muted-foreground">
        Google sign-in could not load (blocked or offline). Use email instead.
      </p>
    );
  }
  return <div ref={containerRef} className="flex min-h-10 w-full justify-center" />;
}

/* ---------- Sign in / create account / forgot password ---------- */

type Mode = 'sign-in' | 'sign-up' | 'forgot';

function SignInForm({ onDone }: { onDone: () => void }): React.JSX.Element {
  const auth = useSessionStore((state) => state.auth);
  const [mode, setMode] = useState<Mode>('sign-in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Without email, a reset link can only come from the server's administrator (pnpm admin reset-link).
  const canEmailReset = auth?.mailConfigured ?? false;

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === 'sign-in') {
        await authApi.signIn(email, password);
      } else if (mode === 'sign-up') {
        await authApi.signUp(email, password, name.trim());
      } else {
        await authApi.forgotPassword(email);
        toast.success('Check your inbox', {
          description: `If ${email} has an account, a reset link is on its way.`,
        });
        onDone();
      }
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  const titles: Record<Mode, string> = {
    'sign-in': 'Sign in',
    'sign-up': 'Create your account',
    forgot: 'Reset your password',
  };

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <LogIn className="size-4 text-primary" aria-hidden /> {titles[mode]}
        </DialogTitle>
        <DialogDescription>
          {mode === 'forgot' &&
            (canEmailReset
              ? 'Enter your email and we will send you a link to choose a new password.'
              : 'This server cannot send emails. Ask its administrator for a password-reset link; it lets you choose a new password.')}
          {mode !== 'forgot' && 'Keep your sheets in your account and share them with collaborators.'}
        </DialogDescription>
      </DialogHeader>

      {mode !== 'forgot' && auth?.googleClientId && (
        <>
          <GoogleSignInButton clientId={auth.googleClientId} />
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="h-px flex-1 bg-border" /> or with email <span className="h-px flex-1 bg-border" />
          </div>
        </>
      )}

      {mode === 'sign-up' && (
        <div className="space-y-1.5">
          <Label htmlFor="auth-name">Name</Label>
          <Input
            id="auth-name"
            autoComplete="name"
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
      )}
      {(mode !== 'forgot' || canEmailReset) && (
        <div className="space-y-1.5">
          <Label htmlFor="auth-email">Email</Label>
          <Input
            id="auth-email"
            type="email"
            required
            autoComplete="email"
            autoFocus
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>
      )}
      {mode !== 'forgot' && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="auth-password">Password</Label>
            {mode === 'sign-in' && (
              <button
                type="button"
                className="text-xs text-primary hover:underline"
                onClick={() => {
                  setError(null);
                  setMode('forgot');
                }}
              >
                Forgot password?
              </button>
            )}
          </div>
          <PasswordInput
            id="auth-password"
            required
            minLength={mode === 'sign-up' ? PASSWORD_MIN_LENGTH : 1}
            autoComplete={mode === 'sign-up' ? 'new-password' : 'current-password'}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {(mode !== 'forgot' || canEmailReset) && (
        <Button type="submit" className="w-full" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />}
          {mode === 'sign-in' && 'Sign in'}
          {mode === 'sign-up' && 'Create account'}
          {mode === 'forgot' && 'Send reset link'}
        </Button>
      )}

      <p className="text-center text-xs text-muted-foreground">
        {mode === 'sign-in' ? 'New here? ' : 'Already have an account? '}
        <button
          type="button"
          className="font-medium text-primary hover:underline"
          onClick={() => {
            setError(null);
            setMode(mode === 'sign-in' ? 'sign-up' : 'sign-in');
          }}
        >
          {mode === 'sign-in' ? 'Create an account' : 'Sign in'}
        </button>
      </p>
    </form>
  );
}

/* ---------- Choose a new password (from the emailed link) ---------- */

function ResetPasswordForm({ token }: { token: string }): React.JSX.Element {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (password !== confirm) {
      setError('The two passwords do not match.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await authApi.resetPassword(token, password);
    } catch (caught) {
      setError(errorText(caught));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <KeyRound className="size-4 text-primary" aria-hidden /> Choose a new password
        </DialogTitle>
        <DialogDescription>You will be signed in once it is saved.</DialogDescription>
      </DialogHeader>
      <div className="space-y-1.5">
        <Label htmlFor="reset-password">New password</Label>
        <PasswordInput
          id="reset-password"
          required
          autoFocus
          minLength={PASSWORD_MIN_LENGTH}
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="reset-confirm">Repeat it</Label>
        <PasswordInput
          id="reset-confirm"
          required
          minLength={PASSWORD_MIN_LENGTH}
          autoComplete="new-password"
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button type="submit" className="w-full" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />} Save password
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Sign-in and reset dialogs, plus the notices for links that land back in the app. */
export function AuthDialogs(): React.JSX.Element | null {
  const dialog = useSessionStore((state) => state.dialog);
  const resetToken = useSessionStore((state) => state.resetToken);
  const enabled = useSessionStore((state) => state.auth?.enabled ?? false);
  const openDialog = useSessionStore((state) => state.openDialog);

  useEffect(() => {
    const url = new URL(window.location.href);
    const verified = url.searchParams.get('verified');
    if (verified === '1') {
      toast.success('Email confirmed', { description: 'Sheets shared with you are now available.' });
    } else if (verified === '0') {
      toast.error('That confirmation link is invalid or has expired.');
    }
    const emailChanged = url.searchParams.get('email-changed');
    if (emailChanged === '1') {
      toast.success('Email changed', { description: 'Sign in with your new address from now on.' });
    } else if (emailChanged === '0') {
      toast.error('Your email was not changed', {
        description: 'The link is invalid or has expired, or another account now uses that address.',
      });
    }
    if (verified !== null || emailChanged !== null || url.searchParams.has('reset')) {
      url.searchParams.delete('verified');
      url.searchParams.delete('email-changed');
      url.searchParams.delete('reset');
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, []);

  if (!enabled) {
    return null;
  }
  return (
    <Dialog open={dialog !== null} onOpenChange={(open) => openDialog(open ? dialog : null)}>
      <DialogContent className="max-w-sm">
        {dialog === 'sign-in' && <SignInForm onDone={() => openDialog(null)} />}
        {dialog === 'reset' && resetToken && <ResetPasswordForm token={resetToken} />}
      </DialogContent>
    </Dialog>
  );
}
