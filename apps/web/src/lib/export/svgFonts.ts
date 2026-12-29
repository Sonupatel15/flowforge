import type { RoleNode } from '@flowforge/shared';

/**
 * Font stacks for exported SVGs. They mirror the app's CSS (.font-hand, .font-script,
 * .font-editorial, .font-code in index.css and Tailwind's sans stack) and always end in a
 * generic family, so viewers without the web fonts still pick a sensible face.
 */
export const SVG_FONT_STACKS: Record<RoleNode['fontFamily'], string> = {
  sans: "Inter, 'Segoe UI', Roboto, Arial, sans-serif",
  serif: "Georgia, 'Times New Roman', Cambria, serif",
  mono: "'JetBrains Mono', ui-monospace, Menlo, Consolas, 'Courier New', monospace",
  hand: "'Patrick Hand', 'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive, sans-serif",
  script: "Caveat, 'Segoe Script', 'Bradley Hand', cursive, sans-serif",
};

/** Web fonts the app loads from Google Fonts (index.html), as css2 `family=` values. */
const WEB_FONTS: Array<{ family: string; query: string }> = [
  { family: 'Caveat', query: 'Caveat:wght@500;700' },
  { family: 'JetBrains Mono', query: 'JetBrains+Mono:wght@400;600' },
  { family: 'Patrick Hand', query: 'Patrick+Hand' },
];

const GOOGLE_FONTS_CSS = 'https://fonts.googleapis.com/css2';

/** Values of every font-family attribute in `svgContent` (still XML-escaped). */
function usedFontFamilies(svgContent: string): string[] {
  return [...svgContent.matchAll(/font-family="([^"]*)"/g)].map((match) => match[1]);
}

/**
 * `<defs><style>` that imports the web fonts referenced by `svgContent`'s font-family
 * attributes, or '' when none are used. Viewers load the fonts when they open the file;
 * nothing is fetched at export time.
 */
export function webFontStyleDefs(svgContent: string): string {
  const stacks = usedFontFamilies(svgContent);
  const queries = WEB_FONTS.filter((font) =>
    stacks.some((stack) => stack.includes(font.family)),
  ).map((font) => `family=${font.query}`);
  if (queries.length === 0) return '';
  // `&` must be escaped because the style text is XML character data.
  const url = `${GOOGLE_FONTS_CSS}?${[...queries, 'display=swap'].join('&amp;')}`;
  return `<defs><style type="text/css">@import url('${url}');</style></defs>`;
}
