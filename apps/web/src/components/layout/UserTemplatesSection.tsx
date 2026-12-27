import { Download, LayoutTemplate, Pencil, Plus, Trash2, Upload, Users } from 'lucide-react';
import { useRef, useState } from 'react';

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog';
import { TextPromptDialog } from '@/components/dialogs/TextPromptDialog';
import { Button } from '@/components/ui/button';
import {
  createSheetFromUserTemplate,
  deleteTemplate,
  exportTemplates,
  importTemplateFile,
  renameTemplate,
} from '@/lib/templateActions';
import { TEMPLATE_FILE_EXTENSION, type UserTemplate, useUserTemplates } from '@/lib/userTemplates';
import { usePlatformUiStore } from '@/store/platformUiStore';

/** "My & team templates": templates saved from sheets in this browser or imported from files. */
export function UserTemplatesSection(): React.JSX.Element {
  const templates = useUserTemplates();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<UserTemplate | null>(null);
  const [deleting, setDeleting] = useState<UserTemplate | null>(null);

  async function handleCreate(template: UserTemplate): Promise<void> {
    if (busyId) return;
    setBusyId(template.id);
    try {
      await createSheetFromUserTemplate(template);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section aria-label="My and team templates" className="space-y-2 border-b pb-3">
      <div className="flex items-center justify-between gap-1">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <Users className="size-3.5 text-primary" aria-hidden /> My &amp; team templates
        </h3>
        <div className="flex gap-0.5">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Save current sheet as template"
            title="Save current sheet as template"
            onClick={() => usePlatformUiStore.getState().setSaveTemplateOpen(true)}
          >
            <Plus className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Import template file (${TEMPLATE_FILE_EXTENSION})`}
            title={`Import template file (${TEMPLATE_FILE_EXTENSION})`}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="size-3.5" />
          </Button>
          {templates.length > 1 && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Export all my templates"
              title="Export all my templates"
              onClick={() => exportTemplates(templates)}
            >
              <Download className="size-3.5" />
            </Button>
          )}
        </div>
      </div>
      <p className="text-[11px] leading-snug text-muted-foreground">
        Saved in this browser. Export a template file and have teammates import it to share.
      </p>
      {templates.length === 0 ? (
        <button
          type="button"
          onClick={() => usePlatformUiStore.getState().setSaveTemplateOpen(true)}
          className="w-full rounded-lg border border-dashed p-3 text-center text-[11px] text-muted-foreground hover:border-primary/60 hover:text-foreground"
        >
          Save the current sheet as your first template
        </button>
      ) : (
        <ul className="space-y-1.5">
          {templates.map((template) => (
            <li key={template.id} className="group rounded-lg border bg-card">
              <button
                type="button"
                disabled={busyId !== null}
                aria-busy={busyId === template.id}
                onClick={() => void handleCreate(template)}
                className="flex w-full flex-col gap-1 p-2.5 text-left transition-colors hover:bg-accent/50 disabled:cursor-wait disabled:opacity-60"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-foreground">
                    <LayoutTemplate className="size-3.5 shrink-0 text-primary" aria-hidden />
                    <span className="truncate">{template.name}</span>
                  </span>
                  <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                    {template.category}
                  </span>
                </span>
                {template.description && (
                  <span className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                    {template.description}
                  </span>
                )}
                <span className="text-[10px] text-muted-foreground">
                  {template.board.nodes?.length ?? 0} items
                  {template.createdBy ? ` · by ${template.createdBy}` : ''}
                </span>
              </button>
              <div className="flex justify-end gap-0.5 border-t px-1 py-0.5">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Rename ${template.name}`}
                  title="Rename"
                  onClick={() => setRenaming(template)}
                >
                  <Pencil className="size-3" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Export ${template.name}`}
                  title={`Export (${TEMPLATE_FILE_EXTENSION})`}
                  onClick={() => exportTemplates([template])}
                >
                  <Download className="size-3" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Delete ${template.name}`}
                  title="Delete"
                  className="hover:text-destructive"
                  onClick={() => setDeleting(template)}
                >
                  <Trash2 className="size-3" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={fileInputRef}
        type="file"
        accept={`application/json,.json,${TEMPLATE_FILE_EXTENSION}`}
        className="hidden"
        aria-hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void importTemplateFile(file);
        }}
      />
      <TextPromptDialog
        open={renaming !== null}
        title="Rename template"
        label="Template name"
        initialValue={renaming?.name ?? ''}
        confirmLabel="Rename"
        onConfirm={(name) => {
          if (renaming) renameTemplate(renaming.id, name);
        }}
        onOpenChange={(open) => {
          if (!open) setRenaming(null);
        }}
      />
      <ConfirmDialog
        open={deleting !== null}
        title="Delete template?"
        description={`“${deleting?.name ?? ''}” will be removed from this browser. Sheets created from it are not affected.`}
        confirmLabel="Delete"
        onConfirm={() => {
          if (deleting) deleteTemplate(deleting);
        }}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      />
    </section>
  );
}
