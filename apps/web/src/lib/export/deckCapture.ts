/**
 * Pure helpers for slide-deck exports (PowerPoint, frames as PDF): which items each slide shows,
 * in which order, and the printable HTML for the frames deck.
 */
import type { ConnectionEdge, RoleNode, Story } from '@flowforge/shared';

import { containerMembers } from '../containers';
import { stepSubject } from '../storySlides';
import type { SizeOf } from '../swimlanes';

/** Frames on the same 200 px band count as one row. */
const READING_ROW_HEIGHT = 200;
const CAPTION_MAX_LENGTH = 2000;

export interface DeckSlideSpec {
  title: string;
  caption: string;
  /** Items to capture for this slide (the first is the step target or frame). */
  nodeIds: string[];
}

/** Frames in reading order: top-to-bottom by row, then left-to-right (as frames are presented). */
export function framesInReadingOrder<T extends Pick<RoleNode, 'shape' | 'position'>>(
  nodes: T[],
): T[] {
  return nodes
    .filter((node) => node.shape === 'frame')
    .sort((a, b) => {
      const rowA = Math.round(a.position.y / READING_ROW_HEIGHT);
      const rowB = Math.round(b.position.y / READING_ROW_HEIGHT);
      return rowA - rowB || a.position.x - b.position.x;
    });
}

/** A frame's one-line caption: its summary, else the start of its description. */
export function frameCaption(frame: Pick<RoleNode, 'oneLiner' | 'description'>): string {
  return frame.oneLiner || frame.description.slice(0, CAPTION_MAX_LENGTH);
}

/**
 * Items a story step's slide shows: a card with its direct neighbours, or a connection with its
 * two ends. Empty when the target no longer exists.
 */
export function stepFocusNodeIds(
  step: Pick<Story['steps'][number], 'targetType' | 'targetId'>,
  nodes: Pick<RoleNode, 'id'>[],
  edges: Pick<ConnectionEdge, 'id' | 'source' | 'target'>[],
): string[] {
  const existing = new Set(nodes.map((node) => node.id));
  if (step.targetType === 'edge') {
    const edge = edges.find((candidate) => candidate.id === step.targetId);
    if (!edge || !existing.has(edge.source) || !existing.has(edge.target)) {
      return [];
    }
    return [...new Set([edge.source, edge.target])];
  }
  if (!existing.has(step.targetId)) {
    return [];
  }
  const ids = new Set([step.targetId]);
  for (const edge of edges) {
    if (edge.source === step.targetId && existing.has(edge.target)) ids.add(edge.target);
    if (edge.target === step.targetId && existing.has(edge.source)) ids.add(edge.source);
  }
  return [...ids];
}

/** One slide per story step whose target still exists. */
export function storyDeckSlides(
  story: Story,
  nodes: RoleNode[],
  edges: ConnectionEdge[],
): DeckSlideSpec[] {
  const slides: DeckSlideSpec[] = [];
  for (const [index, step] of story.steps.entries()) {
    const nodeIds = stepFocusNodeIds(step, nodes, edges);
    if (nodeIds.length === 0) continue;
    slides.push({
      title: step.title || stepSubject(step, nodes, edges) || `Step ${index + 1}`,
      caption: step.caption,
      nodeIds,
    });
  }
  return slides;
}

/** One slide per frame in reading order, each with everything inside the frame. */
export function frameDeckSlides(nodes: RoleNode[], sizeOf?: SizeOf): DeckSlideSpec[] {
  return framesInReadingOrder(nodes).map((frame) => ({
    title: frame.title || 'Untitled frame',
    caption: frameCaption(frame),
    nodeIds: [frame.id, ...containerMembers(frame, nodes, sizeOf).map((node) => node.id)],
  }));
}

/** Bytes of a base64 data URL (e.g. a captured PNG). */
export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(',');
  if (comma < 0 || !dataUrl.slice(0, comma).includes(';base64')) {
    throw new Error('Expected a base64 image.');
  }
  const binary = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface PrintDeckSlide {
  title: string;
  caption: string;
  /** PNG / JPEG data URL; anything else is replaced by a placeholder. */
  imageDataUrl: string | null;
  alt: string;
}

export interface PrintDeck {
  /** Document title and main heading (e.g. the sheet name). */
  title: string;
  slides: PrintDeckSlide[];
}

function slideImage(slide: PrintDeckSlide): string {
  if (
    !slide.imageDataUrl ||
    !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(slide.imageDataUrl)
  ) {
    return '<p class="no-image">Diagram image unavailable</p>';
  }
  return `<img src="${slide.imageDataUrl}" alt="${escapeHtml(slide.alt)}" />`;
}

/**
 * Printable deck: one landscape page per slide with the title, the image fitted to the page and
 * the caption. Accessible structure: `lang`, a document title, one h1, an h2 per slide and image
 * alt text, so a PDF saved from it keeps headings and descriptions.
 */
export function buildPrintDeckHtml(deck: PrintDeck): string {
  const total = deck.slides.length;
  const pages = deck.slides
    .map(
      (slide, index) => `<section class="page" aria-labelledby="slide-${index + 1}">
  <p class="counter">${index + 1} / ${total}</p>
  <h2 id="slide-${index + 1}">${escapeHtml(slide.title)}</h2>
  <figure>
    ${slideImage(slide)}
    ${slide.caption ? `<figcaption>${escapeHtml(slide.caption)}</figcaption>` : ''}
  </figure>
</section>`,
    )
    .join('\n');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>${escapeHtml(deck.title)}</title>
<style>
  @page { size: landscape; margin: 12mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #0f172a; }
  /* The deck title stays a real heading for screen readers and PDF tags but takes no page space. */
  h1 { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  .page { height: calc(100vh - 2px); display: flex; flex-direction: column; gap: 6px; break-after: page; page-break-after: always; }
  .page:last-child { break-after: auto; page-break-after: auto; }
  .counter { margin: 0; font-size: 11px; color: #64748b; }
  h2 { margin: 0; font-size: 24px; line-height: 1.2; }
  figure { flex: 1; min-height: 0; margin: 0; display: flex; flex-direction: column; gap: 8px; }
  figure img { flex: 1; min-height: 0; width: 100%; object-fit: contain; }
  figcaption { font-size: 14px; color: #334155; white-space: pre-line; }
  .no-image { color: #64748b; font-size: 14px; }
  @media screen { .page { max-width: 1100px; margin: 16px auto; padding: 16px; border: 1px solid #e2e8f0; border-radius: 12px; height: 80vh; } }
</style>
</head>
<body>
<h1>${escapeHtml(deck.title)}</h1>
<main>
${pages}
</main>
<script>window.addEventListener("load", function(){ setTimeout(function(){ window.print(); }, 300); });</script>
</body>
</html>`;
}
