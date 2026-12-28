import { MailWarning, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  authApi,
  AuthRequestError,
  useNeedsEmailConfirmation,
  useSessionStore,
} from '@/lib/session';

const DISMISSED_KEY = 'flowforge:emailBannerDismissed';

/** Sends the confirmation email again. */
export function ResendConfirmationButton({
  size = 'sm',
  variant = 'default',
}: {
  size?: 'sm' | 'default';
  variant?: 'default' | 'outline' | 'secondary';
}): React.JSX.Element {
  const email = useSessionStore((state) => state.user?.email ?? '');
  const [sending, setSending] = useState(false);

  async function resend(): Promise<void> {
    setSending(true);
    try {
      await authApi.resendVerification();
      toast.success('Confirmation email sent', {
        description: `Open the link sent to ${email}. It works for 24 hours.`,
      });
    } catch (error) {
      toast.error(error instanceof AuthRequestError ? error.message : 'Could not send the email.');
    } finally {
      setSending(false);
    }
  }

  return (
    <Button size={size} variant={variant} disabled={sending} onClick={() => void resend()}>
      {sending ? 'Sending…' : 'Resend confirmation email'}
    </Button>
  );
}

/** Thin bar above the app until the signed-in person confirms their email. */
export function EmailConfirmationBanner(): React.JSX.Element | null {
  const needsConfirmation = useNeedsEmailConfirmation();
  const email = useSessionStore((state) => state.user?.email ?? '');
  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem(DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });

  if (!needsConfirmation || dismissed) {
    return null;
  }

  function dismiss(): void {
    setDismissed(true);
    try {
      sessionStorage.setItem(DISMISSED_KEY, '1');
    } catch {
      // Storage blocked: it shows again on the next page load.
    }
  }

  return (
    <div
      role="status"
      className="flex items-center gap-3 border-b border-amber-300/60 bg-amber-50 px-4 py-1.5 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-100"
    >
      <MailWarning className="size-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 truncate">
        Confirm your email <strong>{email}</strong> to open sheets other people share with you.
      </span>
      <ResendConfirmationButton variant="outline" />
      <Button size="icon" variant="ghost" className="size-7" aria-label="Hide" onClick={dismiss}>
        <X className="size-4" />
      </Button>
    </div>
  );
}
