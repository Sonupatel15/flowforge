/**
 * Whether the browser can run the WebGL 3D view, and what went wrong when it could not start.
 * three.js needs WebGL 2; without it FlowForge shows a lighter 3D view drawn without WebGL.
 */

export type WebGLSupport = 'webgl2' | 'webgl1' | 'none';

let cached: WebGLSupport | null = null;

/** Tries to create (and then frees) a throwaway context. Cached for the page's lifetime. */
export function detectWebGL(): WebGLSupport {
  if (cached) return cached;
  if (typeof document === 'undefined') return 'none';
  let support: WebGLSupport = 'none';
  try {
    const canvas = document.createElement('canvas');
    const gl2 = canvas.getContext('webgl2');
    if (gl2) {
      support = 'webgl2';
      gl2.getExtension('WEBGL_lose_context')?.loseContext();
    } else {
      const gl1 = canvas.getContext('webgl');
      if (gl1) {
        support = 'webgl1';
        gl1.getExtension('WEBGL_lose_context')?.loseContext();
      }
    }
  } catch (error) {
    // Some browsers throw instead of returning null when WebGL is blocked.
    console.warn('[flowforge] WebGL check failed', error);
  }
  cached = support;
  return support;
}

export type View3DFailure = 'stale-code' | 'webgl' | 'other';

/**
 * Why the 3D view failed: its code file could not be downloaded (usually an older open tab after a
 * new version was deployed), WebGL is not available, or something else.
 */
export function classify3DError(error: unknown, support: WebGLSupport): View3DFailure {
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  if (
    /dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk/i.test(
      message,
    )
  ) {
    return 'stale-code';
  }
  if (support !== 'webgl2' || /webgl|context/i.test(message)) {
    return 'webgl';
  }
  return 'other';
}
