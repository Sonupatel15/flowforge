import {
  CATEGORY_META,
  EDGE_TYPE_META,
  type EdgeType,
  type NodeCategory,
  resolveEdgeColor,
  resolveNodeColor,
} from '@flowforge/shared';
import { Check, ImagePlus, Search, Trash2 } from 'lucide-react';
import { type ChangeEvent, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { getNodeIcon, NODE_ICON_NAMES } from '@/lib/icons';
import { resizeLogoToDataUrl } from '@/lib/imageUtils';
import {
  deleteCustomLogo,
  listCustomLogos,
  saveCustomLogo,
  type SavedCustomLogo,
} from '@/lib/localDb';
import {
  isSystemDesignIcon,
  SYSTEM_DESIGN_ICON_IDS,
  SYSTEM_DESIGN_ICONS,
} from '@/lib/systemDesignIcons';
import { cn } from '@/lib/utils';

const COLOR_SWATCHES = [
  '#10b981',
  '#0ea5e9',
  '#8b5cf6',
  '#f59e0b',
  '#6366f1',
  '#ef4444',
  '#ec4899',
  '#14b8a6',
  '#84cc16',
  '#64748b',
];

function isUploadedLogo(icon: string): boolean {
  return icon.startsWith('data:image/');
}

function iconLabel(icon: string): string {
  if (isUploadedLogo(icon)) {
    return 'Custom logo';
  }
  if (isSystemDesignIcon(icon)) {
    return SYSTEM_DESIGN_ICONS[icon].label;
  }
  return icon;
}

const SWATCH_STATE_CLASSES = 'disabled:cursor-not-allowed disabled:opacity-50';

interface RoleAvatarProps {
  icon: string;
  color: string;
  className?: string;
}

export function RoleAvatar({
  icon,
  color,
  className = 'size-5',
}: RoleAvatarProps): React.JSX.Element {
  if (isUploadedLogo(icon)) {
    return <img src={icon} alt="" className="size-full rounded-lg object-cover" />;
  }
  if (isSystemDesignIcon(icon)) {
    const def = SYSTEM_DESIGN_ICONS[icon];
    return def.render({ className, style: { color }, 'aria-hidden': true });
  }
  const Icon = getNodeIcon(icon);
  return <Icon className={className} style={{ color }} aria-hidden />;
}

interface ColorPickerProps {
  category: NodeCategory;
  color: string | null;
  readOnly: boolean;
  onChange: (color: string | null) => void;
}

export function ColorPicker({
  category,
  color,
  readOnly,
  onChange,
}: ColorPickerProps): React.JSX.Element {
  const categoryColor = CATEGORY_META[category].color;
  const current = resolveNodeColor(category, color);

  return (
    <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Colour">
      <button
        type="button"
        role="radio"
        aria-checked={color === null}
        disabled={readOnly}
        title={`Automatic (from category: ${CATEGORY_META[category].label})`}
        onClick={() => onChange(null)}
        className={cn(
          'flex h-7 items-center gap-1 rounded-full border px-2 text-[11px] font-medium',
          SWATCH_STATE_CLASSES,
          color === null && 'ring-2 ring-primary ring-offset-1 ring-offset-background',
        )}
      >
        <span className="size-3 rounded-full" style={{ backgroundColor: categoryColor }} />
        Auto
      </button>
      {COLOR_SWATCHES.map((swatch) => (
        <button
          key={swatch}
          type="button"
          role="radio"
          aria-checked={color === swatch}
          aria-label={`Colour ${swatch}`}
          disabled={readOnly}
          onClick={() => onChange(swatch)}
          className={cn(
            'flex size-7 items-center justify-center rounded-full border border-black/10',
            SWATCH_STATE_CLASSES,
            color === swatch && 'ring-2 ring-primary ring-offset-1 ring-offset-background',
          )}
          style={{ backgroundColor: swatch }}
        >
          {color === swatch && <Check className="size-3.5 text-white" />}
        </button>
      ))}
      <label
        className={cn(
          'relative size-7 overflow-hidden rounded-full border',
          readOnly ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
        )}
        title="Custom colour"
        style={{ background: 'conic-gradient(red, yellow, lime, aqua, blue, magenta, red)' }}
      >
        <span className="sr-only">Custom colour</span>
        <input
          type="color"
          value={current}
          disabled={readOnly}
          onChange={(event) => onChange(event.target.value)}
          className="absolute inset-0 cursor-pointer opacity-0"
        />
      </label>
    </div>
  );
}

interface EdgeColorPickerProps {
  edgeType: EdgeType;
  color: string | null;
  readOnly: boolean;
  onChange: (color: string | null) => void;
}

export function EdgeColorPicker({
  edgeType,
  color,
  readOnly,
  onChange,
}: EdgeColorPickerProps): React.JSX.Element {
  const defaultColor = EDGE_TYPE_META[edgeType].color;
  const current = resolveEdgeColor(edgeType, color);

  return (
    <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Line colour">
      <button
        type="button"
        role="radio"
        aria-checked={color === null}
        disabled={readOnly}
        title={`Automatic (from type: ${EDGE_TYPE_META[edgeType].label})`}
        onClick={() => onChange(null)}
        className={cn(
          'flex h-7 items-center gap-1 rounded-full border px-2 text-[11px] font-medium',
          SWATCH_STATE_CLASSES,
          color === null && 'ring-2 ring-primary ring-offset-1 ring-offset-background',
        )}
      >
        <span className="size-3 rounded-full" style={{ backgroundColor: defaultColor }} />
        Auto
      </button>
      {COLOR_SWATCHES.map((swatch) => (
        <button
          key={swatch}
          type="button"
          role="radio"
          aria-checked={color === swatch}
          aria-label={`Line colour ${swatch}`}
          disabled={readOnly}
          onClick={() => onChange(swatch)}
          className={cn(
            'flex size-7 items-center justify-center rounded-full border border-black/10',
            SWATCH_STATE_CLASSES,
            color === swatch && 'ring-2 ring-primary ring-offset-1 ring-offset-background',
          )}
          style={{ backgroundColor: swatch }}
        >
          {color === swatch && <Check className="size-3.5 text-white" />}
        </button>
      ))}
      <label
        className={cn(
          'relative size-7 overflow-hidden rounded-full border',
          readOnly ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
        )}
        title="Custom line colour"
        style={{ background: 'conic-gradient(red, yellow, lime, aqua, blue, magenta, red)' }}
      >
        <span className="sr-only">Custom line colour</span>
        <input
          type="color"
          value={current}
          disabled={readOnly}
          onChange={(event) => onChange(event.target.value)}
          className="absolute inset-0 cursor-pointer opacity-0"
        />
      </label>
    </div>
  );
}

interface IconPickerProps {
  icon: string;
  color: string;
  readOnly: boolean;
  onChange: (icon: string) => void;
}

export function IconPicker({
  icon,
  color,
  readOnly,
  onChange,
}: IconPickerProps): React.JSX.Element {
  const [query, setQuery] = useState('');
  const [savedLogos, setSavedLogos] = useState<SavedCustomLogo[]>(() => listCustomLogos());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const customLogo = isUploadedLogo(icon);

  const trimmedQuery = query.trim().toLowerCase();
  const filteredSystemIcons = trimmedQuery
    ? SYSTEM_DESIGN_ICON_IDS.filter((id) => {
        const def = SYSTEM_DESIGN_ICONS[id];
        return (
          id.toLowerCase().includes(trimmedQuery) || def.label.toLowerCase().includes(trimmedQuery)
        );
      })
    : SYSTEM_DESIGN_ICON_IDS;
  const filteredIcons = trimmedQuery
    ? NODE_ICON_NAMES.filter((name) => name.toLowerCase().includes(trimmedQuery))
    : NODE_ICON_NAMES;

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    try {
      const dataUrl = await resizeLogoToDataUrl(file);
      saveCustomLogo(file.name.replace(/\.[^.]+$/, ''), dataUrl);
      setSavedLogos(listCustomLogos());
      onChange(dataUrl);
      toast.success('Custom logo uploaded & saved to My Uploads');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Logo upload failed');
    }
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" disabled={readOnly} className="w-full justify-start gap-2">
          <span className="flex size-5 shrink-0 items-center justify-center overflow-hidden rounded">
            <RoleAvatar icon={icon} color={color} className="size-4" />
          </span>
          <span className="truncate">{iconLabel(icon)}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 space-y-2.5 p-3" align="start">
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="flex-1 gap-1.5 text-xs"
            onClick={() => fileInputRef.current?.click()}
          >
            <ImagePlus className="size-3.5" /> Upload logo image
          </Button>
          {customLogo && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              title="Reset to default icon"
              aria-label="Reset logo"
              onClick={() => onChange('Circle')}
            >
              <Trash2 className="size-3.5 text-destructive" />
            </Button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            className="hidden"
            onChange={(event) => void handleFileChange(event)}
          />
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-2 size-3.5 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Search icons"
            placeholder="Search icon collection…"
            className="h-7 pl-7 text-xs"
          />
        </div>

        <div className="max-h-56 space-y-2 overflow-y-auto" role="listbox" aria-label="Icons">
          {savedLogos.length > 0 && !trimmedQuery && (
            <div>
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                My Uploaded Logos
              </div>
              <div className="grid grid-cols-6 gap-1">
                {savedLogos.map((logo) => (
                  <div key={logo.id} className="group/logo relative">
                    <button
                      type="button"
                      title={logo.name}
                      onClick={() => onChange(logo.dataUrl)}
                      className={cn(
                        'flex size-9 items-center justify-center overflow-hidden rounded-md border hover:ring-1 hover:ring-primary',
                        icon === logo.dataUrl && 'ring-2 ring-primary',
                      )}
                    >
                      <img src={logo.dataUrl} alt={logo.name} className="size-full object-cover" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${logo.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteCustomLogo(logo.id);
                        setSavedLogos(listCustomLogos());
                      }}
                      className="absolute -right-1 -top-1 hidden size-4 items-center justify-center rounded-full bg-destructive text-[9px] font-bold text-white group-focus-within/logo:flex group-hover/logo:flex"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
          {filteredSystemIcons.length > 0 && (
            <div>
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                System Design Symbols
              </div>
              <div className="grid grid-cols-7 gap-1">
                {filteredSystemIcons.map((id) => {
                  const def = SYSTEM_DESIGN_ICONS[id];
                  return (
                    <button
                      key={id}
                      type="button"
                      role="option"
                      aria-selected={id === icon}
                      title={def.label}
                      onClick={() => onChange(id)}
                      className={cn(
                        'flex size-8 items-center justify-center rounded-md hover:bg-accent',
                        id === icon && 'bg-primary/10 text-primary ring-1 ring-primary',
                      )}
                    >
                      {def.render({ className: 'size-4', style: { color: def.color } })}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {filteredIcons.length > 0 && (
            <div>
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                General Icons
              </div>
              <div className="grid grid-cols-7 gap-1">
                {filteredIcons.map((name) => {
                  const Icon = getNodeIcon(name);
                  return (
                    <button
                      key={name}
                      type="button"
                      role="option"
                      aria-selected={name === icon}
                      title={name}
                      onClick={() => onChange(name)}
                      className={cn(
                        'flex size-8 items-center justify-center rounded-md hover:bg-accent',
                        name === icon && 'bg-primary/10 text-primary ring-1 ring-primary',
                      )}
                    >
                      <Icon className="size-4" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
