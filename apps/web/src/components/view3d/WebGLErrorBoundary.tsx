import { Box } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { useUiStore } from '@/store/uiStore';

interface WebGLErrorBoundaryProps {
  children: ReactNode;
}

interface WebGLErrorBoundaryState {
  hasError: boolean;
}

/** The 3D view needs WebGL. If the browser cannot create a context, show a friendly fallback. */
export class WebGLErrorBoundary extends Component<
  WebGLErrorBoundaryProps,
  WebGLErrorBoundaryState
> {
  override state: WebGLErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): WebGLErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.warn('[flowforge] 3D view failed to start:', error.message, info.componentStack);
  }

  override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return (
      <div className="flex h-full items-center justify-center p-8">
        <div className="flex max-w-md flex-col items-center gap-3 text-center">
          <Box className="size-8 text-muted-foreground" aria-hidden />
          <h2 className="text-lg font-semibold">The 3D view could not start</h2>
          <p className="text-sm text-muted-foreground">
            Your browser could not create a WebGL context. Enable hardware acceleration in the
            browser settings, or keep using the 2D view.
          </p>
          <Button onClick={() => useUiStore.getState().setViewMode('2d')}>Back to 2D</Button>
        </div>
      </div>
    );
  }
}
