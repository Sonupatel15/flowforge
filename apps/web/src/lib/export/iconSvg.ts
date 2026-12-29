import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { NODE_ICONS } from '../icons';
import { SYSTEM_DESIGN_ICONS, type SystemDesignIconDef } from '../systemDesignIcons';

/** Children of an icon's 24x24 root <svg>, plus the stroke width the root used. */
export interface IconGlyph {
  markup: string;
  strokeWidth: number;
}

const LUCIDE_STROKE_WIDTH = 2;
const SYSTEM_DESIGN_STROKE_WIDTH = 1.8;

const glyphCache = new Map<string, IconGlyph | null>();

/**
 * Vector glyph for a node icon name, resolved like RoleAvatar does: `sd:` system-design icons,
 * then the curated lucide set. Unknown names (and data: URLs) return null. The markup draws
 * with `currentColor`, so callers set `stroke` and `color` on the wrapping <svg>.
 */
export function iconGlyph(name: string): IconGlyph | null {
  const cached = glyphCache.get(name);
  if (cached !== undefined) return cached;
  const glyph = renderGlyph(name);
  glyphCache.set(name, glyph);
  return glyph;
}

function renderGlyph(name: string): IconGlyph | null {
  if (name.startsWith('sd:')) {
    const def: SystemDesignIconDef | undefined = SYSTEM_DESIGN_ICONS[name];
    return def ? glyphFrom(def.render({}), SYSTEM_DESIGN_STROKE_WIDTH) : null;
  }
  if (Object.hasOwn(NODE_ICONS, name)) {
    return glyphFrom(createElement(NODE_ICONS[name]), LUCIDE_STROKE_WIDTH);
  }
  return null;
}

/** Renders the icon once and keeps only the root <svg>'s children (lucide does not expose its path data). */
function glyphFrom(element: ReactElement, strokeWidth: number): IconGlyph | null {
  const match = /^<svg[^>]*>([\s\S]*)<\/svg>$/.exec(renderToStaticMarkup(element).trim());
  if (!match || !match[1]) return null;
  // React closes empty elements explicitly; self-closing tags keep the export compact.
  const markup = match[1].replace(/<([a-zA-Z]+)([^<>]*)><\/\1>/g, '<$1$2/>');
  return { markup, strokeWidth };
}
