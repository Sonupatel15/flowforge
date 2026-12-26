import { createId } from './utils';

const USER_NAME_KEY = 'flowforge:user-name';

/** Unique per browser tab, so live updates caused by this tab can be ignored. */
export const CLIENT_ID: string = createId();

export function readStoredUserName(): string {
  try {
    return localStorage.getItem(USER_NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

export function writeStoredUserName(name: string): void {
  try {
    localStorage.setItem(USER_NAME_KEY, name);
  } catch {
    // Storage can be blocked (private mode); the name then lives for this session only.
  }
}
