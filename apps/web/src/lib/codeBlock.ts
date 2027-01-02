/**
 * Code / SQL / JSON blocks: the languages offered for the badge, the box colours, and the text
 * colours that stay readable on any box colour.
 */

export const CODE_LANGUAGES: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'json', label: 'JSON' },
  { value: 'sql', label: 'SQL' },
  { value: 'yaml', label: 'YAML' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'python', label: 'Python' },
  { value: 'java', label: 'Java' },
  { value: 'go', label: 'Go' },
  { value: 'bash', label: 'Shell' },
  { value: 'html', label: 'HTML' },
  { value: 'graphql', label: 'GraphQL' },
  { value: 'text', label: 'Plain text' },
];

/** Badge text for a block's language (unknown values are shown as typed). */
export function codeLanguageLabel(codeLang: string | null | undefined): string {
  const value = (codeLang || 'json').toLowerCase();
  return CODE_LANGUAGES.find((language) => language.value === value)?.label ?? value.toUpperCase();
}

export const CODE_BLOCK_COLORS: ReadonlyArray<{ hex: string; label: string }> = [
  { hex: '#020617', label: 'Midnight' },
  { hex: '#1e293b', label: 'Slate' },
  { hex: '#0c4a6e', label: 'Ocean' },
  { hex: '#14532d', label: 'Forest' },
  { hex: '#4c1d95', label: 'Plum' },
  { hex: '#7f1d1d', label: 'Wine' },
  { hex: '#f8fafc', label: 'Paper' },
  { hex: '#fef9c3', label: 'Butter' },
  { hex: '#e0f2fe', label: 'Sky' },
];

/** Colour the Code Block stencil is created with; such blocks keep the original dark look. */
const STENCIL_DEFAULT_COLOR = '#475569';

export interface CodeBlockColors {
  background: string;
  header: string;
  border: string;
  divider: string;
  title: string;
  code: string;
  placeholder: string;
  badgeBackground: string;
  badgeText: string;
}

/** The original look: near-black box, green code, sky-blue badge. */
const MIDNIGHT: CodeBlockColors = {
  background: '#020617',
  header: '#0f172a',
  border: '#47556988',
  divider: '#1e293b',
  title: '#f1f5f9',
  code: '#6ee7b7',
  placeholder: '#64748b',
  badgeBackground: '#1e293b',
  badgeText: '#38bdf8',
};

function parseHex(hex: string): [number, number, number] | null {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) return null;
  const value = parseInt(match[1], 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function relativeLuminance(hex: string): number {
  const rgb = parseHex(hex);
  if (!rgb) return 0;
  const [r, g, b] = rgb.map((channel) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Mixes `hex` with white (amount > 0) or black (amount < 0). */
function shade(hex: string, amount: number): string {
  const rgb = parseHex(hex);
  if (!rgb) return hex;
  const target = amount > 0 ? 255 : 0;
  const weight = Math.abs(amount);
  return `#${rgb
    .map((channel) =>
      Math.round(channel + (target - channel) * weight)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

/**
 * Colours for a code block whose box colour is `color`. No colour (or the stencil's default)
 * keeps the original dark look; light boxes get dark text and dark boxes light text.
 */
export function codeBlockColors(color: string | null | undefined): CodeBlockColors {
  if (!color || color.toLowerCase() === STENCIL_DEFAULT_COLOR || !parseHex(color)) {
    return MIDNIGHT;
  }
  if (color.toLowerCase() === MIDNIGHT.background) {
    return MIDNIGHT;
  }
  const light = relativeLuminance(color) > 0.35;
  if (light) {
    return {
      background: color,
      header: shade(color, -0.06),
      border: shade(color, -0.25),
      divider: shade(color, -0.12),
      title: '#0f172a',
      code: '#1e293b',
      placeholder: '#64748b',
      badgeBackground: shade(color, -0.12),
      badgeText: '#0f172a',
    };
  }
  return {
    background: color,
    header: shade(color, 0.08),
    border: shade(color, 0.25),
    divider: shade(color, 0.15),
    title: '#f8fafc',
    code: '#e2e8f0',
    placeholder: '#94a3b8',
    badgeBackground: shade(color, 0.18),
    badgeText: '#f8fafc',
  };
}
