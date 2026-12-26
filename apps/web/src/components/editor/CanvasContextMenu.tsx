import { motion } from 'framer-motion';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { cn } from '@/lib/utils';

export interface ContextMenuItem {
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  destructive?: boolean;
  shortcut?: string;
}

interface CanvasContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}

const VIEWPORT_MARGIN = 8;

export function CanvasContextMenu({
  x,
  y,
  items,
  onClose,
}: CanvasContextMenuProps): React.JSX.Element {
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: x, top: y });

  // Keep the menu fully on screen when opened near the right or bottom edge.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) {
      return;
    }
    const { width, height } = menu.getBoundingClientRect();
    setPosition({
      left: Math.max(VIEWPORT_MARGIN, Math.min(x, window.innerWidth - width - VIEWPORT_MARGIN)),
      top: Math.max(VIEWPORT_MARGIN, Math.min(y, window.innerHeight - height - VIEWPORT_MARGIN)),
    });
  }, [x, y, items.length]);

  useEffect(() => {
    menuRef.current?.querySelector<HTMLButtonElement>('button')?.focus();

    function handlePointerDown(event: PointerEvent): void {
      if (!menuRef.current?.contains(event.target as Node)) {
        onClose();
      }
    }
    function moveFocus(delta: number | 'first' | 'last'): void {
      const buttons = Array.from(
        menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [],
      );
      if (buttons.length === 0) {
        return;
      }
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
      let next = 0;
      if (delta === 'last') {
        next = buttons.length - 1;
      } else if (typeof delta === 'number') {
        next = (current + delta + buttons.length) % buttons.length;
      }
      buttons[next]?.focus();
    }
    // Capture phase, so arrow keys and Escape don't also nudge or deselect nodes on the canvas.
    function handleKeyDown(event: KeyboardEvent): void {
      const actions: Record<string, () => void> = {
        Escape: onClose,
        Tab: onClose,
        ArrowDown: () => moveFocus(1),
        ArrowUp: () => moveFocus(-1),
        Home: () => moveFocus('first'),
        End: () => moveFocus('last'),
      };
      const action = actions[event.key];
      if (action) {
        event.preventDefault();
        event.stopPropagation();
        action();
      }
    }
    function handleViewportChange(): void {
      onClose();
    }
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('wheel', handleViewportChange, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('wheel', handleViewportChange);
    };
  }, [onClose]);

  return (
    <motion.div
      ref={menuRef}
      role="menu"
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.12 }}
      className="fixed z-50 min-w-[200px] origin-top-left rounded-lg border bg-popover p-1 text-popover-foreground shadow-xl"
      style={position}
      onContextMenu={(event) => event.preventDefault()}
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          className={cn(
            'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent',
            item.destructive && 'text-destructive',
          )}
          onClick={() => {
            item.onSelect();
            onClose();
          }}
        >
          <item.icon className="size-4" aria-hidden />
          <span className="flex-1">{item.label}</span>
          {item.shortcut && <span className="text-xs text-muted-foreground">{item.shortcut}</span>}
        </button>
      ))}
    </motion.div>
  );
}
