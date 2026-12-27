import { LayoutTemplate } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { isLocalStorageMode } from '@/lib/api';
import { saveCurrentSheetAsTemplate } from '@/lib/templateActions';
import { DEFAULT_TEMPLATE_CATEGORY } from '@/lib/userTemplates';
import { useGraphStore } from '@/store/graphStore';
import { usePlatformUiStore } from '@/store/platformUiStore';

/** "Save as template" for the current sheet. */
export function SaveTemplateDialog(): React.JSX.Element {
  const open = usePlatformUiStore((state) => state.saveTemplateOpen);
  const setOpen = usePlatformUiStore((state) => state.setSaveTemplateOpen);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-md">
        {open && <SaveTemplateForm onClose={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function SaveTemplateForm({ onClose }: { onClose: () => void }): React.JSX.Element {
  const boardName = useGraphStore((state) => state.boardName);
  const boardDescription = useGraphStore((state) => state.boardDescription);
  const [name, setName] = useState(boardName);
  const [description, setDescription] = useState(boardDescription);
  const [category, setCategory] = useState(DEFAULT_TEMPLATE_CATEGORY);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      const saved = await saveCurrentSheetAsTemplate({ name: name.trim(), description, category });
      if (saved) onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <LayoutTemplate className="size-4 text-primary" aria-hidden /> Save sheet as template
        </DialogTitle>
        <DialogDescription>
          Keeps the diagram, stories, drawings, custom types and health rules (not comments or
          reactions). Templates are stored in this browser
          {isLocalStorageMode() ? '' : ', not on the server'}; export them to share with your team.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-1.5">
        <Label htmlFor="template-name">Name</Label>
        <Input
          id="template-name"
          autoFocus
          required
          maxLength={120}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="template-description">Description</Label>
        <Textarea
          id="template-description"
          rows={3}
          maxLength={1000}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="template-category">Category (optional)</Label>
        <Input
          id="template-category"
          maxLength={60}
          value={category}
          placeholder={DEFAULT_TEMPLATE_CATEGORY}
          onChange={(event) => setCategory(event.target.value)}
        />
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving || !name.trim()}>
          Save template
        </Button>
      </DialogFooter>
    </form>
  );
}
