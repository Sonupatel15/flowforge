import { modKeyLabel } from './utils';

export interface ShortcutDescription {
  keys: string[];
  description: string;
  group: 'General' | 'Editing' | 'View' | 'Presentation';
}

export const SHORTCUTS: ShortcutDescription[] = [
  { keys: ['?'], description: 'Show this help', group: 'General' },
  { keys: [`${modKeyLabel}`, 'K'], description: 'Command palette', group: 'General' },
  { keys: ['/'], description: 'Search roles', group: 'General' },
  { keys: ['Esc'], description: 'Exit the current tool, then clear selection and focus', group: 'General' },
  { keys: ['V'], description: 'Select & freeform move tool', group: 'Editing' },
  { keys: ['H'], description: 'Hand / Pan canvas tool', group: 'View' },
  { keys: ['C'], description: 'Connect roles (click source then target)', group: 'Editing' },
  { keys: ['N'], description: 'Add a role', group: 'Editing' },
  {
    keys: ['Double-click'],
    description: 'Add a role on the canvas / rename a role title',
    group: 'Editing',
  },
  { keys: ['Del'], description: 'Delete selection', group: 'Editing' },
  { keys: [`${modKeyLabel}`, 'C'], description: 'Copy selected roles', group: 'Editing' },
  { keys: [`${modKeyLabel}`, 'X'], description: 'Cut selected roles', group: 'Editing' },
  {
    keys: [`${modKeyLabel}`, 'V'],
    description: 'Paste roles, or paste a screenshot as an image',
    group: 'Editing',
  },
  { keys: [`${modKeyLabel}`, 'D'], description: 'Duplicate selected roles', group: 'Editing' },
  { keys: [`${modKeyLabel}`, 'G'], description: 'Group selected roles', group: 'Editing' },
  { keys: ['Arrows'], description: 'Nudge selection (hold Shift for 16px)', group: 'Editing' },
  { keys: ['Alt', 'Arrows'], description: 'Move to the nearest node in that direction', group: 'View' },
  { keys: ['Enter'], description: 'Open details of the selection', group: 'View' },
  { keys: ['Alt', 'O'], description: 'Outline (screen-reader friendly list of the sheet)', group: 'View' },
  { keys: ['D'], description: 'Pen & highlighter (draw annotations)', group: 'Editing' },
  { keys: ['E'], description: 'Eraser for drawings', group: 'Editing' },
  { keys: ['Shift', 'Draw'], description: 'Draw a straight line', group: 'Editing' },
  { keys: [`${modKeyLabel}`, 'Z'], description: 'Undo', group: 'Editing' },
  { keys: [`${modKeyLabel}`, 'Y'], description: 'Redo', group: 'Editing' },
  { keys: ['Shift', 'Drag'], description: 'Box-select several items', group: 'Editing' },
  { keys: ['Space', 'Drag'], description: 'Pan the canvas with any tool', group: 'View' },
  { keys: ['K'], description: 'Laser pointer', group: 'View' },
  { keys: ['Alt', 'Z'], description: 'Zen mode', group: 'View' },
  { keys: ['Alt', 'D'], description: 'Show or hide the details panel', group: 'View' },
  { keys: ['L'], description: 'Auto-layout top-down', group: 'View' },
  { keys: ['Shift', 'L'], description: 'Auto-layout left-right', group: 'View' },
  { keys: ['Alt', 'L'], description: 'Pack into a screen-shaped rectangle', group: 'View' },
  { keys: ['Alt', 'Shift', 'L'], description: 'Pack into a square', group: 'View' },
  { keys: ['Alt', 'T'], description: 'Tidy up onto the grid', group: 'View' },
  { keys: ['F'], description: 'Fit everything in view', group: 'View' },
  { keys: ['G'], description: 'Switch between 2D and 3D', group: 'View' },
  { keys: ['P'], description: 'Present the first story', group: 'Presentation' },
  { keys: ['→', 'Space'], description: 'Next step', group: 'Presentation' },
  { keys: ['←'], description: 'Previous step', group: 'Presentation' },
  { keys: ['Esc'], description: 'Stop presenting', group: 'Presentation' },
];
