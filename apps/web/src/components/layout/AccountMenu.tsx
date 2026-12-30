import {
  CloudUpload,
  KeyRound,
  LogIn,
  LogOut,
  Mail,
  MailWarning,
  MonitorSmartphone,
  Shield,
  Trash2,
  UserRound,
} from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { toast } from 'sonner';

import {
  AccountSettingsDialog,
  type AccountSettingsTab,
  DeleteAccountDialog,
  DevicesDialog,
} from '@/components/dialogs/AccountDialogs';
import { NamePromptDialog } from '@/components/dialogs/NamePromptDialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip } from '@/components/ui/tooltip';
import { api } from '@/lib/api';
import { authApi, useSessionStore } from '@/lib/session';
import { useUiStore } from '@/store/uiStore';

const AdminConsoleDialog = lazy(() =>
  import('@/components/dialogs/AdminConsoleDialog').then((m) => ({ default: m.AdminConsoleDialog })),
);

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

/** Account controls: "Sign in" when the server has accounts, else the local display name. */
export function AccountMenu({ readOnly }: { readOnly: boolean }): React.JSX.Element | null {
  const auth = useSessionStore((state) => state.auth);
  const user = useSessionStore((state) => state.user);
  const userName = useUiStore((state) => state.userName);
  const [nameDialogOpen, setNameDialogOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<AccountSettingsTab | null>(null);
  const [uploading, setUploading] = useState(false);
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [adminOpened, setAdminOpened] = useState(false);

  if (user) {
    const plan = auth?.plan;
    const needsConfirmation = !user.emailVerified && Boolean(auth?.mailConfigured);
    const initial = (user.name || user.email).trim().charAt(0).toUpperCase();

    async function uploadBrowserSheets(): Promise<void> {
      setUploading(true);
      try {
        const { copied, total, limitMessage } = await api.uploadLocalBoards();
        if (total === 0) {
          toast.info('There are no sheets saved in this browser.');
          return;
        }
        if (limitMessage) {
          toast.warning(`Copied ${copied} of ${total} sheets`, { description: limitMessage });
          if (copied === 0) {
            return;
          }
        } else {
          toast.success(`Copied ${copied} sheet${copied === 1 ? '' : 's'} to your account`);
        }
        window.location.replace('/');
      } catch (error) {
        toast.error('Could not copy the sheets', { description: errorText(error) });
      } finally {
        setUploading(false);
      }
    }

    return (
      <>
        <DropdownMenu
          onOpenChange={(open) => {
            // Keeps the sheet count and plan current (sheets created or deleted since start-up).
            if (open) void authApi.refreshSession().catch(() => undefined);
          }}
        >
          <Tooltip content={`Signed in as ${user.name || user.email}`} description={user.email}>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                className="relative size-8 shrink-0 rounded-full"
                aria-label={`Account: ${user.email}`}
              >
                <span className="flex size-7 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                  {initial}
                </span>
                {needsConfirmation && (
                  <span className="absolute right-0 top-0 size-2.5 rounded-full border-2 border-background bg-amber-500" />
                )}
              </Button>
            </DropdownMenuTrigger>
          </Tooltip>
          <DropdownMenuContent align="end" className="w-72">
            <DropdownMenuLabel className="space-y-0.5">
              <div className="truncate">{user.name || user.email}</div>
              <div className="truncate text-xs font-normal text-muted-foreground">{user.email}</div>
              {plan && (
                <div className="text-xs font-normal text-muted-foreground">
                  {plan.names.join(' + ')} plan · {plan.sheetsOwned}
                  {plan.maxSheets === null ? ' sheets' : ` of ${plan.maxSheets} sheets`}
                </div>
              )}
            </DropdownMenuLabel>
            {needsConfirmation && (
              <DropdownMenuItem
                onSelect={() => {
                  authApi
                    .resendVerification()
                    .then(() => toast.success('Confirmation email sent', { description: user.email }))
                    .catch((error: unknown) =>
                      toast.error('Could not send the email', { description: errorText(error) }),
                    );
                }}
                className="items-start text-amber-700 dark:text-amber-300"
              >
                <MailWarning className="mt-0.5" />
                <span>
                  Confirm your email
                  <span className="block text-[11px] text-muted-foreground">
                    Needed to open sheets shared with you. Click to resend the link.
                  </span>
                </span>
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setSettingsTab('profile')}>
              <UserRound /> Profile…
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setSettingsTab('email')}>
              <Mail /> Change email…
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setSettingsTab('password')}>
              <KeyRound /> {user.hasPassword === false ? 'Add a password…' : 'Change password…'}
            </DropdownMenuItem>
            <DropdownMenuItem disabled={uploading} onSelect={() => void uploadBrowserSheets()}>
              <CloudUpload /> Copy sheets from this browser to my account
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setDevicesOpen(true)}>
              <MonitorSmartphone /> Signed-in devices…
            </DropdownMenuItem>
            {user.isAdmin && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={() => {
                    setAdminOpened(true);
                    setAdminOpen(true);
                  }}
                >
                  <Shield /> Admin console…
                </DropdownMenuItem>
              </>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void authApi.signOut()}>
              <LogOut /> Sign out
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => setDeleteOpen(true)}
              className="text-destructive focus:text-destructive"
            >
              <Trash2 /> Delete account…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <DevicesDialog open={devicesOpen} onOpenChange={setDevicesOpen} />
        {adminOpened && (
          <Suspense fallback={null}>
            <AdminConsoleDialog open={adminOpen} onOpenChange={setAdminOpen} />
          </Suspense>
        )}
        <DeleteAccountDialog
          open={deleteOpen}
          hasPassword={user.hasPassword !== false}
          onOpenChange={setDeleteOpen}
        />
        <AccountSettingsDialog
          open={settingsTab !== null}
          initialTab={settingsTab ?? 'profile'}
          onOpenChange={(open) => {
            if (!open) setSettingsTab(null);
          }}
        />
      </>
    );
  }

  if (auth?.enabled) {
    return (
      <Tooltip
        content="Sign in"
        description="Save sheets to your account and share them with collaborators."
      >
        <Button
          size="sm"
          className="h-8 shrink-0 gap-1.5 px-2.5"
          onClick={() => useSessionStore.getState().openDialog('sign-in')}
        >
          <LogIn className="size-4" />
          <span className="hidden md:inline">Sign in</span>
        </Button>
      </Tooltip>
    );
  }

  if (readOnly) {
    return null;
  }
  return (
    <>
      <Tooltip
        content={userName ? `Signed in as ${userName}` : 'Set your display name'}
        description="Your name is recorded as the author on nodes and comments you create."
      >
        <Button
          variant="ghost"
          size="sm"
          className="h-8 max-w-[130px] shrink-0 gap-1.5 px-2"
          onClick={() => setNameDialogOpen(true)}
          aria-label="Change your name"
        >
          <UserRound className="size-4 shrink-0" />
          <span className="hidden truncate 2xl:inline">{userName || 'Set name'}</span>
        </Button>
      </Tooltip>
      <NamePromptDialog open={nameDialogOpen} onOpenChange={setNameDialogOpen} />
    </>
  );
}
