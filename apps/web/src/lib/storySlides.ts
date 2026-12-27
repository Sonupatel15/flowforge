import type { ConnectionEdge, RoleNode, StoryStep } from '@flowforge/shared';

/** Auto-play duration used when a step has no `durationSec`. */
export const DEFAULT_STEP_DURATION_SEC = 8;
export const MIN_STEP_DURATION_SEC = 1;
export const MAX_STEP_DURATION_SEC = 600;
export const STEP_NOTES_MAX = 4000;

/** How long a step stays on screen during auto-play, in milliseconds (clamped to 1–600 s). */
export function stepDurationMs(step: Pick<StoryStep, 'durationSec'>): number {
  const seconds = step.durationSec ?? DEFAULT_STEP_DURATION_SEC;
  if (!Number.isFinite(seconds)) {
    return DEFAULT_STEP_DURATION_SEC * 1000;
  }
  const clamped = Math.min(MAX_STEP_DURATION_SEC, Math.max(MIN_STEP_DURATION_SEC, seconds));
  return Math.round(clamped) * 1000;
}

/** Parses the editor's duration field: empty clears it, anything else is clamped to a whole 1–600. */
export function parseDurationInput(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return undefined;
  }
  return Math.min(MAX_STEP_DURATION_SEC, Math.max(MIN_STEP_DURATION_SEC, Math.round(parsed)));
}

/** Human-readable name of a step's target, e.g. "API" or "Web → API · REST". */
export function stepSubject(
  step: Pick<StoryStep, 'targetType' | 'targetId'>,
  nodes: Pick<RoleNode, 'id' | 'title'>[],
  edges: Pick<ConnectionEdge, 'id' | 'source' | 'target' | 'label'>[],
): string {
  if (step.targetType === 'node') {
    return nodes.find((node) => node.id === step.targetId)?.title ?? '';
  }
  const edge = edges.find((candidate) => candidate.id === step.targetId);
  if (!edge) {
    return '';
  }
  const from = nodes.find((node) => node.id === edge.source)?.title ?? '?';
  const to = nodes.find((node) => node.id === edge.target)?.title ?? '?';
  return `${from} → ${to}${edge.label ? ` · ${edge.label}` : ''}`;
}

/** Default title for a step recorded by clicking a card or connection. */
export function defaultStepTitle(
  step: Pick<StoryStep, 'targetType' | 'targetId'>,
  nodes: Pick<RoleNode, 'id' | 'title'>[],
  edges: Pick<ConnectionEdge, 'id' | 'source' | 'target' | 'label'>[],
): string {
  if (step.targetType === 'node') {
    return stepSubject(step, nodes, edges);
  }
  const label = edges.find((edge) => edge.id === step.targetId)?.label?.trim();
  return label || stepSubject(step, nodes, edges);
}

export interface StorySlide {
  title: string;
  subject: string;
  caption: string;
  notes: string;
  /** PNG/JPEG data URL of the diagram focused on this step, or null when capture failed. */
  imageDataUrl: string | null;
}

export interface StoryDeck {
  storyName: string;
  boardName: string;
  /** Overview image for the title slide. */
  overviewDataUrl: string | null;
  slides: StorySlide[];
}

export type StoryDeckFormat = 'print' | 'slides';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Only embed data-URL images; anything else is dropped so the file stays self-contained and safe. */
function safeImage(dataUrl: string | null, alt: string): string {
  if (!dataUrl || !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(dataUrl)) {
    return '<div class="no-image">Diagram image unavailable</div>';
  }
  return `<img src="${dataUrl}" alt="${escapeHtml(alt)}" />`;
}

function renderSlide(slide: StorySlide, index: number, total: number): string {
  const heading = slide.title || slide.subject || `Step ${index + 1}`;
  const subject =
    slide.subject && slide.subject !== heading
      ? `<p class="subject">${escapeHtml(slide.subject)}</p>`
      : '';
  const caption = slide.caption ? `<p class="caption">${escapeHtml(slide.caption)}</p>` : '';
  const notes = slide.notes
    ? `<aside class="notes" aria-label="Speaker notes">${escapeHtml(slide.notes)}</aside>`
    : '';
  return `<section class="slide" aria-label="Step ${index + 1} of ${total}">
  <header><span class="step">Step ${index + 1} of ${total}</span>${subject}</header>
  <h2>${escapeHtml(heading)}</h2>
  ${caption}
  <div class="figure">${safeImage(slide.imageDataUrl, heading)}</div>
  ${notes}
</section>`;
}

const SLIDESHOW_SCRIPT = `
(function () {
  var slides = Array.prototype.slice.call(document.querySelectorAll('.slide'));
  var counter = document.getElementById('counter');
  var index = 0;
  function show(next) {
    index = Math.max(0, Math.min(slides.length - 1, next));
    slides.forEach(function (slide, i) { slide.hidden = i !== index; });
    counter.textContent = (index + 1) + ' / ' + slides.length;
  }
  document.getElementById('prev').addEventListener('click', function () { show(index - 1); });
  document.getElementById('next').addEventListener('click', function () { show(index + 1); });
  document.getElementById('notes-toggle').addEventListener('click', function () {
    document.body.classList.toggle('show-notes');
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown' || event.key === 'PageDown' || event.key === ' ') {
      event.preventDefault(); show(index + 1);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp' || event.key === 'PageUp') {
      event.preventDefault(); show(index - 1);
    } else if (event.key === 'Home') {
      show(0);
    } else if (event.key === 'End') {
      show(slides.length - 1);
    } else if (event.key === 'n' || event.key === 'N') {
      document.body.classList.toggle('show-notes');
    }
  });
  show(0);
})();`;

const BASE_STYLES = `
* { box-sizing: border-box; }
body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #0f172a; background: #f8fafc; }
.slide { display: flex; flex-direction: column; gap: 8px; padding: 40px 56px; background: #fff; }
.slide header { display: flex; justify-content: space-between; gap: 16px; font-size: 13px; color: #64748b; }
.slide .step { font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #4f46e5; }
.slide .subject { margin: 0; }
.slide h1 { margin: 0; font-size: 40px; line-height: 1.15; }
.slide h2 { margin: 0; font-size: 30px; line-height: 1.2; }
.slide .caption { margin: 0; font-size: 18px; color: #334155; white-space: pre-line; }
.slide .figure { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background: #f1f5f9; }
.slide .figure img { max-width: 100%; max-height: 100%; object-fit: contain; }
.no-image { color: #64748b; font-size: 14px; padding: 24px; }
.notes { display: none; white-space: pre-line; font-size: 14px; color: #334155; background: #fef9c3; border-radius: 8px; padding: 10px 14px; }
`;

const PRINT_STYLES = `
@page { size: landscape; margin: 0; }
.slide { width: 100vw; height: 100vh; page-break-after: always; break-after: page; }
.slide:last-child { page-break-after: auto; break-after: auto; }
@media screen { .slide { height: auto; min-height: 90vh; margin: 16px auto; max-width: 1200px; box-shadow: 0 2px 10px rgba(15,23,42,0.1); } }
`;

const SLIDESHOW_STYLES = `
html, body { height: 100%; }
.slide { position: fixed; inset: 0 0 56px 0; }
.slide[hidden] { display: none; }
.show-notes .notes { display: block; max-height: 25vh; overflow-y: auto; }
nav { position: fixed; left: 0; right: 0; bottom: 0; height: 56px; display: flex; align-items: center; justify-content: center; gap: 12px; background: #fff; border-top: 1px solid #e2e8f0; font-size: 14px; color: #475569; }
nav button { font: inherit; padding: 6px 14px; border-radius: 8px; border: 1px solid #cbd5e1; background: #fff; cursor: pointer; }
nav button:focus-visible { outline: 2px solid #4f46e5; outline-offset: 2px; }
`;

/**
 * Builds a self-contained HTML document with a title slide plus one slide per step.
 * `print` lays every slide out as a landscape page and opens the print dialog (Save as PDF);
 * `slides` shows one slide at a time with arrow-key navigation and a speaker-notes toggle (N).
 */
export function buildStoryDeckHtml(deck: StoryDeck, format: StoryDeckFormat): string {
  const total = deck.slides.length;
  const titleSlide = `<section class="slide" aria-label="Title">
  <header><span class="step">${escapeHtml(deck.boardName)}</span><span>${total} step${total === 1 ? '' : 's'}</span></header>
  <h1>${escapeHtml(deck.storyName)}</h1>
  <div class="figure">${safeImage(deck.overviewDataUrl, `${deck.storyName} overview`)}</div>
</section>`;
  const body = [
    titleSlide,
    ...deck.slides.map((slide, index) => renderSlide(slide, index, total)),
  ].join('\n');
  const title = escapeHtml(`${deck.storyName} – ${deck.boardName}`);
  if (format === 'print') {
    return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title}</title><style>${BASE_STYLES}${PRINT_STYLES}</style></head>
<body>
${body}
<script>window.addEventListener("load", function () { setTimeout(function () { window.print(); }, 300); });</script>
</body></html>`;
  }
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title}</title><style>${BASE_STYLES}${SLIDESHOW_STYLES}</style></head>
<body>
${body}
<nav aria-label="Slide navigation">
  <button type="button" id="prev" aria-label="Previous slide">&larr; Prev</button>
  <span id="counter" aria-live="polite"></span>
  <button type="button" id="next" aria-label="Next slide">Next &rarr;</button>
  <button type="button" id="notes-toggle" title="Show or hide speaker notes (N)">Notes</button>
</nav>
<script>${SLIDESHOW_SCRIPT}</script>
</body></html>`;
}
