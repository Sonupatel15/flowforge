import { AlertTriangle, Download, RefreshCw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { buildWorkbookExport } from '@/lib/boardFile';
import { downloadText } from '@/lib/download';
import { localDb } from '@/lib/localDb';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
  backupError: string | null;
}

export class AppErrorBoundary extends Component<Props, State> {
  override state: State = { error: null, backupError: null };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('FlowForge unhandled error:', error, info.componentStack);
  }

  private async handleEmergencyBackup(): Promise<void> {
    this.setState({ backupError: null });
    try {
      const boards = await localDb.listFullBoards();
      const workbook = buildWorkbookExport(boards);
      downloadText(
        JSON.stringify(workbook, null, 2),
        `flowforge-emergency-backup-${Date.now()}.flowforge-workbook.json`,
        'application/json',
      );
    } catch (error) {
      console.error('FlowForge emergency backup failed:', error);
      this.setState({
        backupError: error instanceof Error ? error.message : 'Backup failed.',
      });
    }
  }

  override render(): ReactNode {
    if (!this.state.error) {
      return this.props.children;
    }

    return (
      <div className="flex h-full min-h-screen items-center justify-center bg-background p-6 text-foreground">
        <div className="w-full max-w-md space-y-4 rounded-2xl border bg-card p-6 text-center shadow-lg">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <AlertTriangle className="size-6" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-semibold">Something went wrong</h1>
            <p className="text-xs text-muted-foreground">
              Your sheets are safely stored in your browser. You can reload the app or download a
              backup of all your sheets right now.
            </p>
          </div>
          <pre className="max-h-28 overflow-auto rounded-lg bg-muted p-2.5 text-left text-[11px] text-muted-foreground">
            {this.state.error.message}
          </pre>
          {this.state.backupError && (
            <p role="alert" className="text-xs text-destructive">
              Backup failed: {this.state.backupError}
            </p>
          )}
          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={() => window.location.reload()} className="gap-1.5">
              <RefreshCw className="size-4" /> Reload App
            </Button>
            <Button
              variant="outline"
              onClick={() => void this.handleEmergencyBackup()}
              className="gap-1.5"
            >
              <Download className="size-4" /> Backup All Sheets
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
