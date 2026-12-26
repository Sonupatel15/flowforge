import type { RoleNode } from '@flowforge/shared';
import { resolveNodeColor } from '@flowforge/shared';
import { motion } from 'framer-motion';
import { Crosshair, PanelRightOpen, X } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { getNodeIcon } from '@/lib/icons';
import { useUiStore } from '@/store/uiStore';

interface FloatingRoleCardProps {
  role: RoleNode;
  onClose: () => void;
}

const MAX_CHIPS = 4;

function ChipRow({ label, items }: { label: string; items: string[] }): React.JSX.Element | null {
  if (items.length === 0) {
    return null;
  }
  return (
    <div>
      <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </div>
      <div className="flex flex-wrap gap-1">
        {items.slice(0, MAX_CHIPS).map((item, index) => (
          <Badge key={`${index}-${item}`} variant="secondary" className="max-w-full truncate">
            {item}
          </Badge>
        ))}
        {items.length > MAX_CHIPS && <Badge variant="outline">+{items.length - MAX_CHIPS}</Badge>}
      </div>
    </div>
  );
}

export function FloatingRoleCard({ role, onClose }: FloatingRoleCardProps): React.JSX.Element {
  const color = resolveNodeColor(role.category, role.color);
  const Icon = getNodeIcon(role.icon);
  const isFocused = useUiStore(
    (state) => state.focus?.mode === 'neighbors' && state.focus.nodeId === role.id,
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 12, scale: 0.98 }}
      transition={{ duration: 0.2 }}
      className="absolute left-4 top-4 z-10 max-h-[calc(100%-6rem)] w-80 max-w-[calc(100%-2rem)] space-y-3 overflow-y-auto rounded-xl border bg-card/95 p-4 shadow-xl backdrop-blur"
      role="dialog"
      aria-label={`${role.title} details`}
    >
      <div className="flex items-start gap-3">
        <div
          className="flex size-9 shrink-0 items-center justify-center rounded-lg"
          style={{ backgroundColor: `${color}22`, color }}
        >
          <Icon className="size-5" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="break-words font-semibold leading-tight">{role.title}</h3>
          {role.oneLiner && (
            <p className="mt-0.5 break-words text-xs text-muted-foreground">{role.oneLiner}</p>
          )}
        </div>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close card">
          <X />
        </Button>
      </div>
      {role.outcome && (
        <p className="break-words rounded-md bg-muted px-2.5 py-1.5 text-xs">
          <span className="font-semibold">Outcome: </span>
          {role.outcome}
        </p>
      )}
      <ChipRow label="Inputs" items={role.inputs} />
      <ChipRow label="Outputs" items={role.outputs} />
      <div className="flex gap-2 pt-1">
        <Button
          size="sm"
          variant={isFocused ? 'default' : 'outline'}
          aria-pressed={isFocused}
          onClick={() =>
            useUiStore
              .getState()
              .setFocus(isFocused ? null : { mode: 'neighbors', nodeId: role.id })
          }
        >
          <Crosshair /> {isFocused ? 'Clear focus' : 'Focus'}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => useUiStore.getState().setDetailsOpen(true)}
        >
          <PanelRightOpen /> Open details
        </Button>
      </div>
    </motion.div>
  );
}
