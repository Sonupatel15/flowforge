/** Limits for role input/output/tag/metric lists, matching the shared schema's `textList`. */
export const MAX_LIST_ITEM_LENGTH = 200;
export const MAX_LIST_ITEMS = 100;

/** Returns the list with `item` appended, or null if it is empty, a duplicate or the list is full. */
export function appendListItem(list: string[], item: string): string[] | null {
  const value = item.trim().slice(0, MAX_LIST_ITEM_LENGTH).trim();
  if (!value || list.includes(value) || list.length >= MAX_LIST_ITEMS) {
    return null;
  }
  return [...list, value];
}
