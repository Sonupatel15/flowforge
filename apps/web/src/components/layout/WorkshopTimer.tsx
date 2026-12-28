import { Minus, Pause, Play, Plus, RotateCcw, Timer } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

const DEFAULT_SECONDS = 15 * 60;

const PRESETS = [
  { label: '5m', seconds: 5 * 60 },
  { label: '15m', seconds: 15 * 60 },
  { label: '30m', seconds: 30 * 60 },
  { label: '45m', seconds: 45 * 60 },
];

function formatTime(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function WorkshopTimer(): React.JSX.Element {
  const [duration, setDuration] = useState(DEFAULT_SECONDS);
  const [remaining, setRemaining] = useState(DEFAULT_SECONDS);
  const [customMinutes, setCustomMinutes] = useState('20');
  const [running, setRunning] = useState(false);

  // Counts down against a wall-clock deadline so throttled background tabs stay accurate.
  useEffect(() => {
    if (!running) return;
    const endsAt = Date.now() + remaining * 1000;
    const id = window.setInterval(() => {
      const next = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      setRemaining(next);
      if (next === 0) {
        setRunning(false);
        toast.info('Workshop / Interview timer finished!');
      }
    }, 250);
    return () => window.clearInterval(id);
    // `remaining` is only read when (re)starting; including it would restart every tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  function selectDuration(seconds: number): void {
    const clamped = Math.max(60, Math.min(300 * 60, seconds));
    setRunning(false);
    setDuration(clamped);
    setRemaining(clamped);
    setCustomMinutes(String(Math.round(clamped / 60)));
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
    <Popover>
      <Tooltip
        content="Workshop & Interview Timer"
        description="Use presets or enter custom minutes to time System Design interviews, reviews, and workshops."
      >
        <PopoverTrigger asChild>
          <Button
            variant={running ? 'secondary' : 'ghost'}
            size="sm"
            className={cn(
              'shrink-0 gap-1.5 px-2 font-mono text-xs',
              running && remaining <= 60 && 'text-destructive',
            )}
            aria-label="Workshop timer"
          >
            <Timer className="size-3.5" />
            {/* Icon only until the timer is in use, to keep the bar short. */}
            {(running || remaining !== duration) && (
              <span className="hidden md:inline">{formatTime(remaining)}</span>
            )}
          </Button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent align="end" className="w-64 space-y-3 p-3.5">
        <div className="flex items-center justify-between">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Subtract 1 minute"
            onClick={() => setRemaining((r) => Math.max(0, r - 60))}
          >
            <Minus className="size-3.5" />
          </Button>
          <div className="font-mono text-2xl font-bold tabular-nums">{formatTime(remaining)}</div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Add 1 minute"
            onClick={() => setRemaining((r) => Math.min(300 * 60, r + 60))}
          >
            <Plus className="size-3.5" />
          </Button>
        </div>

        <div className="flex justify-center gap-1.5">
          <Button
            size="sm"
            variant={running ? 'secondary' : 'default'}
            className="flex-1 gap-1"
            onClick={() => setRunning((r) => !r)}
            disabled={remaining === 0}
          >
            {running ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
            {running ? 'Pause' : 'Start'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => selectDuration(duration)}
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
          <label
            htmlFor="custom-timer-minutes"
            className="text-[11px] font-medium text-muted-foreground"
          >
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
      </PopoverContent>
    </Popover>
  );
}
