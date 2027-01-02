/**
 * Image exports: PNG/SVG/JPEG, clipboard copy, multi-sheet PDF, native SVG, slide decks
 * (PowerPoint, frames as PDF), version-diff images and video recording.
 */
import { toast } from 'sonner';

import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';
import { type CompareState, useViewAidsStore } from '@/store/viewAidsStore';

import {
  addAltTextToSvgDataUrl,
  type AltText,
  describeDiagram,
  describeVersionDiff,
  toPngText,
} from '../altText';
import { api } from '../api';
import { buildBoardExport, formatBytes } from '../boardFile';
import { carriedNodeIds, containerMembers } from '../containers';
import { downloadDataUrl, downloadText } from '../download';
import {
  buildPrintDeckHtml,
  dataUrlToBytes,
  type DeckSlideSpec,
  frameDeckSlides,
  storyDeckSlides,
} from '../export/deckCapture';
import { dataUrlByteLength } from '../export/sizeEstimate';
import { writeAndPrint } from '../printWindow';
import { escapeHtml, slugify } from '../utils';
import { diffGraphs } from '../versionDiff';
import {
  type CapturedImage,
  getViewCommands,
  type ImageFormat,
  type PngExportOptions,
} from '../viewCommands';
import { renderedSizeOf } from './editing';
import { currentSheetSource, sheetAltText } from './exportData';
import { errorMessage } from './shared';

const IMAGE_EXTENSIONS: Record<ImageFormat, string> = {
  png: 'png',
  svg: 'svg',
  jpeg: 'jpg',
  webp: 'webp',
};

/** The export options saved in the Export dialog, with per-call overrides. */
export function imageExportOptions(overrides: PngExportOptions = {}): PngExportOptions {
  const prefs = useUiStore.getState().exportPrefs;
  return {
    scope: prefs.scope,
    scale: prefs.scale,
    transparent: prefs.transparent,
    padding: prefs.padding,
    showGrid: prefs.showGrid,
    background: prefs.background,
    showBadges: prefs.showBadges,
    theme: prefs.theme,
    embedScene: prefs.embedScene,
    ...overrides,
  };
}

function scopeLabel(scope: PngExportOptions['scope']): string {
  if (scope === 'viewport') return 'current screen';
  if (scope === 'selection') return 'selection';
  return 'entire diagram';
}

/** Scene JSON (the current sheet, or just the exported items) for embedding into an image. */
async function scenePayload(options: PngExportOptions): Promise<string | null> {
  if (!options.embedScene) return null;
  const { encodeScene } = await import('../sceneEmbed');
  const nodeIds =
    options.scope === 'selection'
      ? (options.nodeIds ?? useGraphStore.getState().selection.nodeIds)
      : undefined;
  const file = buildBoardExport(await currentSheetSource(), { nodeIds });
  return encodeScene(JSON.stringify(file));
}

/** Alt text for what an export with these options shows (the selection, or the whole sheet). */
export function exportAltText(options: PngExportOptions = imageExportOptions()): AltText {
  if (options.scope !== 'selection') {
    return sheetAltText();
  }
  const graph = useGraphStore.getState();
  const picked = options.nodeIds ?? graph.selection.nodeIds;
  if (picked.length === 0) {
    return sheetAltText();
  }
  // A selected frame or lane brings the items inside it, as in the capture.
  return sheetAltText([...picked, ...carriedNodeIds(picked, graph.nodes, renderedSizeOf())]);
}

/** Stores the title and description as PNG `tEXt` chunks ("Title", "Description"). */
async function embedPngAltText(dataUrl: string, alt: AltText): Promise<string> {
  const { embedPngTextInDataUrl } = await import('../sceneEmbed');
  const withTitle = embedPngTextInDataUrl(dataUrl, 'Title', toPngText(alt.title));
  return embedPngTextInDataUrl(withTitle, 'Description', toPngText(alt.description));
}

/**
 * Renders an image with the given options (2D view), embedding the scene when asked. PNG and SVG
 * files also carry alt text (PNG text chunks; SVG <title>/<desc>).
 */
export async function renderImage(
  format: ImageFormat,
  options: PngExportOptions,
): Promise<CapturedImage | null> {
  const commands = getViewCommands();
  if (!commands.captureImage) {
    return null;
  }
  const image = await commands.captureImage(format, options);
  if (format !== 'png' && format !== 'svg') {
    return image;
  }
  let dataUrl = image.dataUrl;
  const payload = await scenePayload(options);
  if (payload) {
    const { embedSceneInPngDataUrl, embedSceneInSvgDataUrl } = await import('../sceneEmbed');
    dataUrl =
      format === 'png'
        ? embedSceneInPngDataUrl(dataUrl, payload)
        : embedSceneInSvgDataUrl(dataUrl, payload);
  }
  // After the scene, so <title> ends up as the SVG's first child.
  const alt = exportAltText(options);
  dataUrl =
    format === 'png' ? await embedPngAltText(dataUrl, alt) : addAltTextToSvgDataUrl(dataUrl, alt);
  return { ...image, dataUrl };
}

const SCOPE_FILE_SUFFIX: Record<NonNullable<PngExportOptions['scope']>, string> = {
  diagram: '',
  viewport: '-screen',
  selection: '-selection',
};

export async function exportImage(format: ImageFormat, options?: PngExportOptions): Promise<void> {
  const resolved = imageExportOptions(options);
  const commands = getViewCommands();
  try {
    if (!commands.captureImage) {
      if (format === 'png') {
        await commands.exportPng(resolved);
        return;
      }
      toast.info(`${format.toUpperCase()} export is available in the 2D view.`);
      return;
    }
    if (resolved.scope === 'selection' && !resolved.nodeIds?.length) {
      if (useGraphStore.getState().selection.nodeIds.length === 0) {
        toast.info('Select one or more items to export the selection.');
        return;
      }
    }
    const image = await renderImage(format, resolved);
    if (!image) return;
    const suffix = SCOPE_FILE_SUFFIX[resolved.scope ?? 'diagram'];
    downloadDataUrl(
      image.dataUrl,
      `${slugify(useGraphStore.getState().boardName)}${suffix}.${IMAGE_EXTENSIONS[format]}`,
    );
    toast.success(`Exported ${scopeLabel(resolved.scope)} as ${format.toUpperCase()}`, {
      description: `${image.width} × ${image.height} px · ${formatBytes(dataUrlByteLength(image.dataUrl))}${
        image.downscaled ? ' · scale reduced to fit browser limits' : ''
      }`,
    });
  } catch (error) {
    toast.error('Export failed', { description: errorMessage(error) });
  }
}

/** Copies a PNG to the clipboard using the saved export settings (scope, scale, transparency). */
/** Renders the PNG for a clipboard copy as a Blob. */
async function capturePngBlob(options: PngExportOptions): Promise<Blob> {
  const commands = getViewCommands();
  const dataUrl = commands.captureImage
    ? (await commands.captureImage('png', options)).dataUrl
    : await commands.capturePngDataUrl?.(options);
  if (!dataUrl) {
    throw new Error('Could not capture the canvas.');
  }
  // Decoded in place: fetch(dataUrl) is blocked by the site's Content-Security-Policy
  // (connect-src 'self'), which is why copying failed while downloading worked.
  return new Blob([dataUrlToBytes(dataUrl) as BlobPart], { type: 'image/png' });
}

export async function copyCanvasPngToClipboard(options?: PngExportOptions): Promise<void> {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    toast.info('Clipboard image copy is not supported in this browser — use Export PNG instead.');
    return;
  }
  const resolved = imageExportOptions({ embedScene: false, ...options });
  if (
    resolved.scope === 'selection' &&
    !resolved.nodeIds?.length &&
    useGraphStore.getState().selection.nodeIds.length === 0
  ) {
    resolved.scope = 'diagram';
  }
  // The clipboard write starts right away (inside the click) with the image still rendering:
  // Safari refuses writes that start after an await, and Chrome needs the page focused.
  const blobPromise = capturePngBlob(resolved);
  blobPromise.catch(() => undefined);
  try {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobPromise })]);
    } catch (writeError) {
      // A failed render is the real error; otherwise retry for browsers that want a ready Blob.
      const blob = await blobPromise;
      console.warn('Clipboard write with a pending image failed; retrying with the image', writeError);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    }
    toast.success(`Copied ${scopeLabel(resolved.scope)} as PNG — paste in Slack, Notion, or Docs!`);
  } catch (error) {
    toast.error('Copy as PNG failed', {
      description:
        error instanceof DOMException && error.name === 'NotAllowedError'
          ? 'The browser blocked clipboard access. Click the page and try again, or use Download PNG.'
          : errorMessage(error),
    });
  }
}

/** Exports one frame or swimlane (with everything inside it) as an image. */
export async function exportContainerImage(
  containerId: string,
  format: ImageFormat,
): Promise<void> {
  const { nodes } = useGraphStore.getState();
  const container = nodes.find((node) => node.id === containerId);
  if (!container) return;
  const members = containerMembers(container, nodes, renderedSizeOf());
  await exportImage(format, {
    scope: 'selection',
    nodeIds: [container.id, ...members.map((node) => node.id)],
  });
}

/* ---------- Slide decks: PowerPoint and frames as PDF ---------- */

const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
/** Slide pictures are captured at 2× for sharp text on projectors without huge files. */
const DECK_SCALE = 2;

type ToastId = string | number;

interface CapturedSlide {
  spec: DeckSlideSpec;
  image: CapturedImage;
}

let deckExportRunning = false;

function downloadBytes(bytes: Uint8Array, fileName: string, mimeType: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeType }));
  downloadDataUrl(url, fileName);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Runs one deck export at a time with a progress toast. `task` starts synchronously, so it can
 * still open a pop-up window before its first await (pop-up blockers need the click).
 */
async function runDeckExport(
  label: string,
  task: (toastId: ToastId) => Promise<void>,
): Promise<void> {
  if (deckExportRunning) {
    toast.info('A slide export is already running.');
    return;
  }
  if (!getViewCommands().captureImage) {
    toast.info(`${label} export is available in the 2D view.`);
    return;
  }
  deckExportRunning = true;
  const toastId = toast.loading(`Preparing ${label}…`);
  try {
    await task(toastId);
  } catch (error) {
    toast.error(`${label} export failed`, { id: toastId, description: errorMessage(error) });
  } finally {
    deckExportRunning = false;
  }
}

/** One PNG per slide showing only that slide's items (saved theme; never transparent). */
async function captureDeckSlides(
  specs: DeckSlideSpec[],
  toastId: ToastId,
): Promise<CapturedSlide[]> {
  const capture = getViewCommands().captureImage;
  if (!capture) {
    throw new Error('Slide pictures can only be captured in the 2D view.');
  }
  const slides: CapturedSlide[] = [];
  for (const [index, spec] of specs.entries()) {
    toast.loading('Capturing slides…', {
      id: toastId,
      description: `Slide ${index + 1} of ${specs.length}: ${spec.title}`,
    });
    const image = await capture(
      'png',
      imageExportOptions({
        scope: 'selection',
        nodeIds: spec.nodeIds,
        scale: DECK_SCALE,
        transparent: false,
        embedScene: false,
      }),
    );
    slides.push({ spec, image });
  }
  return slides;
}

async function exportDeckPptx(
  specs: DeckSlideSpec[],
  deck: { title: string; fileName: string; what: string },
): Promise<void> {
  await runDeckExport('PowerPoint', async (toastId) => {
    const slides = await captureDeckSlides(specs, toastId);
    toast.loading('Building PowerPoint…', { id: toastId, description: undefined });
    const { buildPptx } = await import('../export/pptxExport');
    const bytes = buildPptx(
      slides.map(({ spec, image }) => ({
        title: spec.title,
        caption: spec.caption || undefined,
        image: { png: dataUrlToBytes(image.dataUrl), width: image.width, height: image.height },
      })),
      { title: deck.title, author: useUiStore.getState().userName || undefined },
    );
    downloadBytes(bytes, deck.fileName, PPTX_MIME);
    toast.success(`Exported ${deck.what} as PowerPoint`, {
      id: toastId,
      description: `${slides.length} slide${slides.length === 1 ? '' : 's'} · ${formatBytes(bytes.length)}`,
    });
  });
}

/** One PowerPoint slide per story step: the step's card with its neighbours, or its connection. */
export async function exportStoryPptx(storyId: string): Promise<void> {
  const { stories, nodes, edges, boardName } = useGraphStore.getState();
  const story = stories.find((candidate) => candidate.id === storyId);
  if (!story) {
    toast.info('That story no longer exists.');
    return;
  }
  const specs = storyDeckSlides(story, nodes, edges);
  if (specs.length === 0) {
    toast.info('This story has no steps that match the current sheet.');
    return;
  }
  await exportDeckPptx(specs, {
    title: story.name,
    fileName: `${slugify(boardName)}-${slugify(story.name)}.pptx`,
    what: `“${story.name}”`,
  });
}

/** One PowerPoint slide per frame, in reading order (as frames are presented). */
export async function exportFramesPptx(): Promise<void> {
  const { nodes, boardName } = useGraphStore.getState();
  const specs = frameDeckSlides(nodes, renderedSizeOf());
  if (specs.length === 0) {
    toast.info('Add frames to export them as slides.');
    return;
  }
  await exportDeckPptx(specs, {
    title: boardName,
    fileName: `${slugify(boardName)}-frames.pptx`,
    what: 'frames',
  });
}

/**
 * Frames as a landscape deck, one page per frame (title, picture, caption), in a print window so
 * the person can save it as PDF. Headings and alt text keep the PDF accessible.
 */
export async function exportFramesPdf(): Promise<void> {
  const { nodes, edges, boardName } = useGraphStore.getState();
  const specs = frameDeckSlides(nodes, renderedSizeOf());
  if (specs.length === 0) {
    toast.info('Add frames to export them as a PDF deck.');
    return;
  }
  await runDeckExport('Frames PDF', async (toastId) => {
    // Opened before the first await, while the click still counts for the pop-up blocker.
    const printWindow = window.open('', '_blank');
    printWindow?.document.write('<p style="font-family:sans-serif">Preparing frames PDF…</p>');
    let slides: CapturedSlide[];
    try {
      slides = await captureDeckSlides(specs, toastId);
    } catch (error) {
      printWindow?.close();
      throw error;
    }
    const html = buildPrintDeckHtml({
      title: `${boardName} – frames`,
      slides: slides.map(({ spec, image }) => ({
        title: spec.title,
        caption: spec.caption,
        imageDataUrl: image.dataUrl,
        alt: describeDiagram({ name: spec.title, nodes, edges, nodeIds: spec.nodeIds }).description,
      })),
    });
    if (!printWindow || printWindow.closed) {
      downloadText(html, `${slugify(boardName)}-frames-print.html`, 'text/html;charset=utf-8');
      toast.info('Pop-up blocked — downloaded printable HTML instead.', {
        id: toastId,
        description: 'Open it and press Ctrl+P → Save as PDF.',
      });
      return;
    }
    writeAndPrint(printWindow, html);
    toast.success(`Frames deck ready (${slides.length} page${slides.length === 1 ? '' : 's'})`, {
      id: toastId,
      description: 'Choose “Save as PDF” in the print dialog.',
    });
  });
}

/* ---------- Version diff image ---------- */


function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/**
 * Downloads a PNG of the diagram with the compare overlay for `compare` (green added, red removed,
 * amber moved, blue changed), then restores whatever compare state was active before.
 */
export async function exportVersionDiffImage(compare: CompareState): Promise<void> {
  const capture = getViewCommands().captureImage;
  if (!capture) {
    toast.info('Diff images are available in the 2D view.');
    return;
  }
  const graph = useGraphStore.getState();
  const base = graph.versions.find((version) => version.id === compare.baseVersionId);
  const target =
    compare.target === 'current'
      ? { name: 'Current sheet', nodes: graph.nodes, edges: graph.edges }
      : graph.versions.find((version) => version.id === compare.target);
  if (!base || !target) {
    toast.error('Could not export the diff image', {
      description: 'One of the compared versions no longer exists.',
    });
    return;
  }
  const previous = useViewAidsStore.getState().compare;
  useViewAidsStore.getState().startCompare(compare);
  try {
    // Let the overlay render before the capture.
    await nextFrame();
    const options: PngExportOptions = {
      ...imageExportOptions({ scope: 'diagram', embedScene: false }),
      includeDiffOverlay: true,
    };
    const image = await capture('png', options);
    const diff = diffGraphs(base, target);
    const alt = describeVersionDiff(graph.boardName, base.name, target.name, diff.counts);
    const dataUrl = await embedPngAltText(image.dataUrl, alt);
    downloadDataUrl(dataUrl, `${slugify(graph.boardName)}-diff.png`);
    toast.success('Exported version diff image', {
      description: `${base.name} → ${target.name} · ${image.width} × ${image.height} px`,
    });
  } catch (error) {
    toast.error('Diff image export failed', { description: errorMessage(error) });
  } finally {
    if (previous) {
      useViewAidsStore.getState().startCompare(previous);
    } else {
      useViewAidsStore.getState().stopCompare();
    }
  }
}

export async function exportAllSheetsPdf(): Promise<void> {
  try {
    const boards = await api.listFullBoards();
    const { renderBoardToSvg } = await import('../nativeSvgExport');
    const sections = boards
      .map((b, i) => {
        const diagram =
          b.nodes.length > 0
            ? renderBoardToSvg(b, { theme: 'light', background: '#ffffff', title: b.name }).svg
            : '';
        return `
      <section class="${i > 0 ? 'page-break' : ''}">
        <h1>${i + 1}. ${escapeHtml(b.name)}</h1>
        ${b.description ? `<p>${escapeHtml(b.description)}</p>` : ''}
        <p class="meta"><strong>${b.nodes.length}</strong> components · <strong>${b.edges.length}</strong> connections</p>
        ${diagram ? `<div class="diagram">${diagram}</div>` : ''}
        <ul>
          ${b.nodes
            .filter((n) => n.shape !== 'lane' && n.shape !== 'frame')
            .map(
              (n) =>
                `<li><strong>${escapeHtml(n.title)}</strong>${n.oneLiner ? ` — ${escapeHtml(n.oneLiner)}` : ''}</li>`,
            )
            .join('')}
        </ul>
      </section>`;
      })
      .join('\n');

    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>FlowForge Multi-Sheet Workbook</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; padding: 32px; color: #0f172a; line-height: 1.5; }
  h1 { border-bottom: 2px solid #e2e8f0; padding-bottom: 8px; }
  .meta { color: #475569; }
  .diagram { margin: 16px 0; border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px; break-inside: avoid; }
  .diagram svg { width: 100%; height: auto; max-height: 75vh; display: block; }
  ul { columns: 2; font-size: 13px; }
  .page-break { page-break-before: always; margin-top: 32px; }
</style></head><body>${sections}
<script>window.addEventListener("load", function(){ setTimeout(function(){ window.print(); }, 300); });</script>
</body></html>`;

    const win = window.open('', '_blank');
    if (!win) {
      downloadText(html, 'flowforge-all-sheets-print.html', 'text/html;charset=utf-8');
      toast.info('Downloaded multi-sheet printable HTML (open and press Ctrl+P → Save as PDF).');
      return;
    }
    writeAndPrint(win, html);
  } catch (error) {
    toast.error('Multi-sheet PDF export failed', { description: errorMessage(error) });
  }
}

/** Downloads the sheet as a native SVG (no HTML inside) for PowerPoint, Figma and GitHub. */
export async function exportNativeSvg(): Promise<void> {
  try {
    const state = useGraphStore.getState();
    const prefs = useUiStore.getState().exportPrefs;
    const { renderBoardToSvg } = await import('../nativeSvgExport');
    const payload = prefs.embedScene
      ? await scenePayload({ embedScene: true, scope: 'diagram' })
      : null;
    const { svg, width, height } = renderBoardToSvg(
      state,
      {
        theme: prefs.theme === 'dark' ? 'dark' : 'light',
        padding: prefs.padding,
        background: prefs.transparent ? null : undefined,
        title: state.boardName,
        description: sheetAltText().description,
        embedScene: payload,
      },
      renderedSizeOf(),
    );
    downloadText(svg, `${slugify(state.boardName)}-native.svg`, 'image/svg+xml;charset=utf-8');
    toast.success('Exported native SVG', {
      description: `${width} × ${height} px · opens in PowerPoint, Figma, Illustrator and GitHub`,
    });
  } catch (error) {
    toast.error('Native SVG export failed', { description: errorMessage(error) });
  }
}

export async function recordWalkthroughVideo(): Promise<void> {
  if (!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === 'undefined') {
    toast.error('Screen/tab recording is not supported in this browser.');
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: 30 },
      audio: false,
    });
    const chunks: BlobPart[] = [];
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(chunks, { type: 'video/webm' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${slugify(useGraphStore.getState().boardName)}-walkthrough.webm`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Walkthrough video saved (.webm)');
    };
    stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (recorder.state !== 'inactive') recorder.stop();
    });
    recorder.start();
    toast.info(
      'Recording walkthrough… Click "Stop sharing" in your browser bar to save the .webm video.',
    );
  } catch {
    toast.info('Recording cancelled.');
  }
}

/** Everything a sheet holds, in the shape used to create a sheet (share links, templates). */
