import { Minus, Pause, Play, Plus, RotateCcw, Timer } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { isTimerInUse, useWorkshopTimerStore } from '@/store/workshopTimerStore';

const PRESETS = [
  { label: '5m', seconds: 5 * 60 },
  { label: '15m', seconds: 15 * 60 },
  { label: '30m', seconds: 30 * 60 },
  { label: '45m', seconds: 45 * 60 },
];

function formatTimer(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Timer controls: countdown, start / pause, reset, presets and custom minutes. */
export function WorkshopTimerPanel(): React.JSX.Element {
  const duration = useWorkshopTimerStore((state) => state.duration);
  const remaining = useWorkshopTimerStore((state) => state.remaining);
  const running = useWorkshopTimerStore((state) => state.running);
  const [customMinutes, setCustomMinutes] = useState(String(Math.round(duration / 60)));

  function selectDuration(seconds: number): void {
    useWorkshopTimerStore.getState().selectDuration(seconds);
    setCustomMinutes(String(Math.round(useWorkshopTimerStore.getState().duration / 60)));
  }

  function handleCustomSubmit(event: FormEvent): void {
    event.preventDefault();
    const mins = Number(customMinutes);
    if (!Number.isFinite(mins) || mins < 1 || mins > 300) {
      toast.error('Please enter between 1 and 300 minutes.');
      return;
    }
    const rounded = Math.round(mins);
    selectDuration(rounded * 60);
    toast.success(`Timer set to ${rounded} min`);
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Subtract 1 minute"
          onClick={() => useWorkshopTimerStore.getState().adjust(-60)}
        >
          <Minus className="size-3.5" />
        </Button>
        <div
          className={cn(
            'font-mono text-2xl font-bold tabular-nums',
            running && remaining <= 60 && 'text-destructive',
          )}
        >
          {formatTimer(remaining)}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Add 1 minute"
          onClick={() => useWorkshopTimerStore.getState().adjust(60)}
        >
          <Plus className="size-3.5" />
        </Button>
      </div>

      <div className="flex justify-center gap-1.5">
        <Button
          size="sm"
          variant={running ? 'secondary' : 'default'}
          className="flex-1 gap-1"
          onClick={() => useWorkshopTimerStore.getState().toggleRunning()}
          disabled={remaining === 0}
        >
          {running ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
          {running ? 'Pause' : 'Start'}
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => useWorkshopTimerStore.getState().reset()}
          aria-label="Reset timer"
          title="Reset timer"
        >
          <RotateCcw className="size-3.5" />
        </Button>
      </div>

      <div className="grid grid-cols-4 gap-1">
        {PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            aria-pressed={duration === p.seconds}
            onClick={() => selectDuration(p.seconds)}
            className={cn(
              'rounded border py-1 text-xs font-medium hover:bg-accent',
              duration === p.seconds && 'border-primary bg-primary/10 text-primary',
            )}
          >
            {p.label}
          </button>
        ))}
      </div>

      <form onSubmit={handleCustomSubmit} className="space-y-1 border-t pt-2.5">
        <label htmlFor="custom-timer-minutes" className="text-[11px] font-medium text-muted-foreground">
          Custom minutes (1–300)
        </label>
        <div className="flex gap-1.5">
          <Input
            id="custom-timer-minutes"
            type="number"
            min={1}
            max={300}
            value={customMinutes}
            onChange={(e) => setCustomMinutes(e.target.value)}
            className="h-8 text-xs"
            placeholder="e.g. 25"
          />
          <Button type="submit" size="sm" variant="secondary" className="h-8 shrink-0 px-3 text-xs">
            Set
          </Button>
        </div>
      </form>
    </div>
  );
}

/**
 * Countdown chip for the top bar. It only appears while the timer is in use; the timer is
 * started from the Collaborate menu.
 */
export function WorkshopTimer(): React.JSX.Element | null {
  const inUse = useWorkshopTimerStore(isTimerInUse);
  const remaining = useWorkshopTimerStore((state) => state.remaining);
  const running = useWorkshopTimerStore((state) => state.running);

  if (!inUse) return null;

  return (
    <Popover>
      <Tooltip content="Workshop & Interview Timer">
        <PopoverTrigger asChild>
          <Button
            variant={running ? 'secondary' : 'ghost'}
            size="sm"
            className={cn(
              'shrink-0 gap-1.5 px-2 font-mono text-xs',
              running && remaining <= 60 && 'text-destructive',
            )}
            aria-label={`Workshop timer: ${formatTimer(remaining)}`}
          >
            <Timer className="size-3.5" />
            <span className="hidden md:inline">{formatTimer(remaining)}</span>
          </Button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent align="end" className="w-64 p-3.5">
        <WorkshopTimerPanel />
      </PopoverContent>
    </Popover>
  );
}
