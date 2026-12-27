import { EDGE_TYPE_META, type EdgeType } from '@flowforge/shared';

/**
 * Connection colours by type, with an optional colour-blind-safe palette based on Okabe & Ito
 * ("Color Universal Design"). Its pure yellow is darkened so lines stay visible on light canvases.
 * A colour picked by hand on a connection always wins over the type colour.
 */

const OKABE_ITO = {
  orange: '#E69F00',
  skyBlue: '#56B4E9',
  bluishGreen: '#009E73',
  yellow: '#B89B00',
  blue: '#0072B2',
  vermillion: '#D55E00',
  reddishPurple: '#CC79A7',
  grey: '#8C8C8C',
} as const;

export const COLOR_BLIND_EDGE_COLORS: Record<EdgeType, string> = {
  http: OKABE_ITO.blue,
  grpc: OKABE_ITO.skyBlue,
  'async-event': OKABE_ITO.orange,
  'data-flow': OKABE_ITO.bluishGreen,
  cache: OKABE_ITO.reddishPurple,
  replication: OKABE_ITO.yellow,
  auth: OKABE_ITO.vermillion,
  'planned-work': OKABE_ITO.blue,
  escalation: OKABE_ITO.vermillion,
  feedback: OKABE_ITO.orange,
  bug: OKABE_ITO.reddishPurple,
  revenue: OKABE_ITO.bluishGreen,
  custom: OKABE_ITO.grey,
};

const FALLBACK_EDGE_COLOR = '#94a3b8';

export function edgeTypeColor(type: EdgeType, colorBlindSafe: boolean): string {
  if (colorBlindSafe) {
    return COLOR_BLIND_EDGE_COLORS[type] ?? OKABE_ITO.grey;
  }
  return EDGE_TYPE_META[type]?.color ?? FALLBACK_EDGE_COLOR;
}

/** The colour a connection is drawn with: its own colour, else its type's colour. */
export function displayEdgeColor(
  type: EdgeType,
  override: string | null | undefined,
  colorBlindSafe: boolean,
): string {
  if (override) {
    return override;
  }
  return edgeTypeColor(type, colorBlindSafe);
}
