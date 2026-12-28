/**
 * Three-way merge for one text field edited by two people at once.
 *
 * `base` is what the saving client last saw, `mine` is what it saves now, `theirs` is what the
 * database holds (someone else saved in between). Each side's change is reduced to one splice of
 * `base` (common prefix/suffix trimmed). When the two splices do not overlap both are kept, so two
 * people typing in different parts of a description both keep their words. When they overlap the
 * saving client's text wins, which is what happened for every edit before merging existed.
 */

interface Splice {
  start: number;
  end: number;
  text: string;
}

function spliceFrom(base: string, edited: string): Splice {
  const max = Math.min(base.length, edited.length);
  let prefix = 0;
  while (prefix < max && base[prefix] === edited[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < max - prefix &&
    base[base.length - 1 - suffix] === edited[edited.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  return {
    start: prefix,
    end: base.length - suffix,
    text: edited.slice(prefix, edited.length - suffix),
  };
}

export interface TextMergeResult {
  text: string;
  /** False when the edits overlapped and `mine` simply replaced `theirs`. */
  merged: boolean;
}

export function mergeText(base: string, mine: string, theirs: string): TextMergeResult {
  if (theirs === base || theirs === mine) {
    return { text: mine, merged: true };
  }
  if (mine === base) {
    return { text: theirs, merged: true };
  }
  const a = spliceFrom(base, theirs);
  const b = spliceFrom(base, mine);
  // Touching at a single point is only safe when neither side is a pure insertion there.
  const samePointInsert = a.start === b.start && (a.start === a.end || b.start === b.end);
  const overlaps = a.start < b.end && b.start < a.end;
  if (overlaps || samePointInsert) {
    return { text: mine, merged: false };
  }
  const [first, second] = a.start < b.start ? [a, b] : [b, a];
  return {
    text:
      base.slice(0, first.start) +
      first.text +
      base.slice(first.end, second.start) +
      second.text +
      base.slice(second.end),
    merged: true,
  };
}
