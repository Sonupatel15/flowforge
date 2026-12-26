import { FileCode2, Sparkles } from 'lucide-react';
import { useState } from 'react';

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
import { Textarea } from '@/components/ui/textarea';
import { importMermaidText } from '@/lib/actions';
import { modKeyLabel } from '@/lib/utils';
import { useUiStore } from '@/store/uiStore';

const SAMPLE_MERMAID = `flowchart LR
  Client[Web & Mobile Client] -->|HTTPS| CDN[Cloudflare CDN]
  CDN -->|REST / GraphQL| GW{{API Gateway}}
  GW -->|gRPC| Auth{{Auth Service}}
  GW -->|gRPC| Core{{Core API Service}}
  Core -->|Read/Write| Cache[(Redis Cache)]
  Core -->|SQL| DB[(PostgreSQL Primary)]
  Core -.->|Events| Kafka[Apache Kafka]
  Kafka -.->|Consume| Worker{{Async Worker}}`;

export function MermaidImportDialog(): React.JSX.Element {
  const open = useUiStore((state) => state.mermaidDialogOpen);
  const setOpen = useUiStore((state) => state.setMermaidDialogOpen);
  const [name, setName] = useState('System Architecture');
  const [source, setSource] = useState(SAMPLE_MERMAID);
  const [importing, setImporting] = useState(false);
  const canImport = source.trim() !== '' && !importing;

  async function handleImport(): Promise<void> {
    if (!canImport) return;
    setImporting(true);
    try {
      const ok = await importMermaidText(source, name.trim() || 'Mermaid Diagram');
      if (ok) {
        setOpen(false);
      }
    } finally {
      setImporting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileCode2 className="size-5 text-primary" />
            Mermaid to Diagram
          </DialogTitle>
          <DialogDescription>
            Paste any Mermaid <code>flowchart</code> or <code>graph</code> definition to generate an
            editable sheet with shapes and connections. Press {modKeyLabel}+Enter to generate.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1">
            <label
              htmlFor="mermaid-sheet-name"
              className="text-xs font-medium text-muted-foreground"
            >
              New sheet name
            </label>
            <Input
              id="mermaid-sheet-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleImport();
                }
              }}
              maxLength={200}
              placeholder="e.g. Payment Flow"
            />
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label htmlFor="mermaid-code" className="text-xs font-medium text-muted-foreground">
                Mermaid syntax
              </label>
              <button
                type="button"
                onClick={() => setSource(SAMPLE_MERMAID)}
                className="text-xs font-medium text-primary hover:underline"
              >
                Load System Design example
              </button>
            </div>
            <Textarea
              id="mermaid-code"
              value={source}
              onChange={(e) => setSource(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void handleImport();
                }
              }}
              rows={11}
              spellCheck={false}
              className="font-mono text-xs"
              placeholder="flowchart LR&#10;  A[Client] -->|HTTPS| B[(Database)]"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={() => void handleImport()} disabled={!canImport} className="gap-1.5">
            <Sparkles className="size-4" /> {importing ? 'Generating…' : 'Generate Sheet'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
