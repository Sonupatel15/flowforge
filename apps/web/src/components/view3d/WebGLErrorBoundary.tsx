import { Box, RefreshCw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import type { ResolvedTheme } from '@/hooks/useTheme';
import { classify3DError, detectWebGL, type View3DFailure } from '@/lib/webgl';
import { useUiStore } from '@/store/uiStore';

import { Lite3DView } from './Lite3DView';

interface WebGLErrorBoundaryProps {
  children: ReactNode;
  theme: ResolvedTheme;
}

interface WebGLErrorBoundaryState {
  failure: View3DFailure | null;
  message: string;
  /** The person chose the lightweight view after an unexpected error. */
  useLite: boolean;
}

/**
 * Keeps the 3D view working when the WebGL view cannot start: without WebGL it switches to the
 * lightweight 3D view, after a new deploy it offers a reload (the open tab asked for an old code
 * file), and for anything else it shows the actual error with ways to carry on.
 */
export class WebGLErrorBoundary extends Component<
  WebGLErrorBoundaryProps,
  WebGLErrorBoundaryState
> {
  override state: WebGLErrorBoundaryState = { failure: null, message: '', useLite: false };

  static getDerivedStateFromError(error: unknown): Partial<WebGLErrorBoundaryState> {
    return {
      failure: classify3DError(error, detectWebGL()),
      message: error instanceof Error ? error.message : String(error),
    };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.warn('[flowforge] 3D view failed to start:', error.message, info.componentStack);
  }

  override render(): ReactNode {
    const { failure, message, useLite } = this.state;
    if (!failure) {
      return this.props.children;
    }
    if (failure === 'webgl' || useLite) {
      return (
        <Lite3DView
          theme={this.props.theme}
          reason={
            failure === 'webgl'
              ? 'the full 3D view could not start WebGL here. Turning on hardware acceleration in the browser settings brings it back.'
              : 'the full 3D view hit an error, so this simpler view is shown.'
          }
        />
      );
    }
    const stale = failure === 'stale-code';
    return (
      <div className="flex h-full items-center justify-center p-8">
        <div className="flex max-w-md flex-col items-center gap-3 text-center" role="alert">
          <Box className="size-8 text-muted-foreground" aria-hidden />
          <h2 className="text-lg font-semibold">
            {stale ? 'A newer version of FlowForge is available' : 'The 3D view could not start'}
          </h2>
          <p className="text-sm text-muted-foreground">
            {stale
              ? 'This tab was opened before the latest update, so the 3D view could not be loaded. Reload the page to use it (your sheets are saved).'
              : `Something went wrong while starting the 3D view: ${message}`}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {stale ? (
              <Button onClick={() => window.location.reload()}>
                <RefreshCw /> Reload
              </Button>
            ) : (
              <>
                <Button onClick={() => this.setState({ failure: null, message: '' })}>
                  <RefreshCw /> Try again
                </Button>
                <Button variant="outline" onClick={() => this.setState({ useLite: true })}>
                  Use lightweight 3D
                </Button>
              </>
            )}
            <Button variant="ghost" onClick={() => useUiStore.getState().setViewMode('2d')}>
              Back to 2D
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
