/**
 * "Alice ×2, Bob and 3 earlier votes" — who added a reaction. Votes cast before names were
 * recorded have a count but no name, so they are summarised at the end.
 */
export function describeReactors(count: number, names: readonly string[] = []): string {
  const tally = new Map<string, number>();
  for (const name of names) {
    tally.set(name, (tally.get(name) ?? 0) + 1);
  }
  const parts = [...tally.entries()].map(([name, times]) =>
    times > 1 ? `${name} ×${times}` : name,
  );
  const unnamed = Math.max(0, count - names.length);
  if (unnamed > 0) {
    parts.push(`${unnamed} earlier vote${unnamed === 1 ? '' : 's'}`);
  }
  if (parts.length === 0) {
    return 'No one yet';
  }
  if (parts.length === 1) {
    return parts[0];
  }
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}
