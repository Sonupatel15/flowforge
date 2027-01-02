import { APP_CONFIG } from '@flowforge/shared';
import { Download, WifiOff } from 'lucide-react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/tooltip';
import { isLocalStorageMode } from '@/lib/api';
import { promptInstall, useCanInstall, useOnline } from '@/lib/pwa';

/** Turned on or off in APP_CONFIG.features (packages/shared/src/appConfig.ts). */
const SHOW_INSTALL_APP: boolean = APP_CONFIG.features.showInstallApp;

/**
 * Offline badge and an "Install app" button when the browser offers installation and the
 * button is enabled in APP_CONFIG.features.showInstallApp.
 */
export function AppConnectivity(): React.JSX.Element | null {
  const online = useOnline();
  const canInstall = useCanInstall() && SHOW_INSTALL_APP;

  if (online && !canInstall) return null;

  async function handleInstall(): Promise<void> {
    try {
      const accepted = await promptInstall();
      if (accepted) toast.success('FlowForge installed — open it from your apps or desktop');
    } catch (error) {
      toast.error('Could not install the app', {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  }

  return (
    <>
      {!online && (
        <Tooltip
          content="You are offline"
          description={
            isLocalStorageMode()
              ? 'Everything keeps working: sheets are saved in this browser.'
              : 'Your edits are kept in this browser and sync to the server when you reconnect.'
          }
        >
          <Badge
            variant="secondary"
            className="shrink-0 gap-1 border-amber-400 text-amber-700 dark:text-amber-300"
            role="status"
          >
            <WifiOff className="size-3" aria-hidden /> Offline
          </Badge>
        </Tooltip>
      )}
      {canInstall && (
        <Tooltip
          content="Install app"
          description="Install FlowForge so it opens in its own window and works offline."
        >
          <Button
            variant="outline"
            size="sm"
            className="shrink-0 gap-1.5 px-2.5 text-xs"
            onClick={() => void handleInstall()}
          >
            <Download className="size-3.5" />
            <span className="hidden xl:inline">Install app</span>
          </Button>
        </Tooltip>
      )}
    </>
  );
}
