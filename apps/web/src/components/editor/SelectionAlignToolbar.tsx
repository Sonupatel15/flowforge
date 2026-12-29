import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  Scaling,
  StretchHorizontal,
  StretchVertical,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/tooltip';
import { handleToolbarKeyDown } from '@/lib/a11y';
import { alignSelection, distributeSelection, makeSameSize } from '@/lib/actions';

interface SelectionAlignToolbarProps {
  selectedNodeCount: number;
}

/** Align, distribute and same-size buttons shown while two or more roles are selected. */
export function SelectionAlignToolbar({
  selectedNodeCount,
}: SelectionAlignToolbarProps): React.JSX.Element {
  return (
    <div
      role="toolbar"
      aria-label="Align and distribute selected roles"
      onKeyDown={handleToolbarKeyDown}
      className="pointer-events-auto absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-xl border bg-card/95 p-1 shadow-md backdrop-blur"
    >
      <span className="px-2 text-[11px] font-semibold text-muted-foreground">
        {selectedNodeCount} selected
      </span>
      <div className="mx-0.5 h-5 w-px bg-border" />
      <Tooltip content="Align left">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Align left"
          onClick={() => alignSelection('left')}
        >
          <AlignStartVertical className="size-4" />
        </Button>
      </Tooltip>
      <Tooltip content="Align horizontal center">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Align horizontal center"
          onClick={() => alignSelection('center')}
        >
          <AlignCenterVertical className="size-4" />
        </Button>
      </Tooltip>
      <Tooltip content="Align right">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Align right"
          onClick={() => alignSelection('right')}
        >
          <AlignEndVertical className="size-4" />
        </Button>
      </Tooltip>
      <div className="mx-0.5 h-5 w-px bg-border" />
      <Tooltip content="Align top">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Align top"
          onClick={() => alignSelection('top')}
        >
          <AlignStartHorizontal className="size-4" />
        </Button>
      </Tooltip>
      <Tooltip content="Align vertical middle">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Align vertical middle"
          onClick={() => alignSelection('middle')}
        >
          <AlignCenterHorizontal className="size-4" />
        </Button>
      </Tooltip>
      <Tooltip content="Align bottom">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Align bottom"
          onClick={() => alignSelection('bottom')}
        >
          <AlignEndHorizontal className="size-4" />
        </Button>
      </Tooltip>
      {selectedNodeCount >= 3 && (
        <>
          <div className="mx-0.5 h-5 w-px bg-border" />
          <Tooltip content="Distribute horizontally">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Distribute horizontally"
              onClick={() => distributeSelection('horizontal')}
            >
              <AlignHorizontalSpaceAround className="size-4" />
            </Button>
          </Tooltip>
          <Tooltip content="Distribute vertically">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Distribute vertically"
              onClick={() => distributeSelection('vertical')}
            >
              <AlignVerticalSpaceAround className="size-4" />
            </Button>
          </Tooltip>
        </>
      )}
      <div className="mx-0.5 h-5 w-px bg-border" />
      <Tooltip content="Same width (match the widest)">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Make same width"
          onClick={() => makeSameSize('width')}
        >
          <StretchHorizontal className="size-4" />
        </Button>
      </Tooltip>
      <Tooltip content="Same height (match the tallest)">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Make same height"
          onClick={() => makeSameSize('height')}
        >
          <StretchVertical className="size-4" />
        </Button>
      </Tooltip>
      <Tooltip content="Same size (match the largest)">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Make same size"
          onClick={() => makeSameSize('both')}
        >
          <Scaling className="size-4" />
        </Button>
      </Tooltip>
    </div>
  );
}
