import { Boxes, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { parseDockerCompose, parseOpenApiJson } from '@/lib/infraImport';
import { navigateToBoard } from '@/lib/router';
import { useUiStore } from '@/store/uiStore';

const SAMPLE_COMPOSE = `services:
  nginx:
    image: nginx:alpine
    depends_on:
      - api
  api:
    image: node:20
    depends_on:
      - postgres
      - redis
      - kafka
  worker:
    image: node:20
    depends_on:
      - kafka
      - postgres
  postgres:
    image: postgres:16
  redis:
    image: redis:7
  kafka:
    image: confluentinc/cp-kafka:7.6`;

const SAMPLE_OPENAPI = `{
  "openapi": "3.0.0",
  "info": { "title": "Commerce API" },
  "paths": {
    "/users": { "get": { "tags": ["Users"] }, "post": { "tags": ["Users"] } },
    "/orders": { "get": { "tags": ["Orders"] }, "post": { "tags": ["Orders"] } },
    "/payments/charge": { "post": { "tags": ["Payments"] } }
  }
}`;

export function InfraImportDialog(): React.JSX.Element {
  const open = useUiStore((state) => state.infraImportOpen);
  const setOpen = useUiStore((state) => state.setInfraImportOpen);
  const [mode, setMode] = useState<'compose' | 'openapi'>('compose');
  const [composeText, setComposeText] = useState(SAMPLE_COMPOSE);
  const [openApiText, setOpenApiText] = useState(SAMPLE_OPENAPI);
  const [generating, setGenerating] = useState(false);
  const activeText = mode === 'compose' ? composeText : openApiText;
  const canGenerate = activeText.trim() !== '' && !generating;

  async function handleGenerate(): Promise<void> {
    if (!canGenerate) return;
    setGenerating(true);
    try {
      const payload =
        mode === 'compose' ? parseDockerCompose(composeText) : parseOpenApiJson(openApiText);
      const board = await api.createBoard(payload);
      navigateToBoard(board.id);
      toast.success(`Generated “${board.name}”`, {
        description: `${board.nodes.length} components, ${board.edges.length} connections`,
      });
      setOpen(false);
    } catch (error) {
      toast.error('Import failed', {
        description: error instanceof Error ? error.message : 'Invalid input',
      });
    } finally {
      setGenerating(false);
    }
  }

  function handleTextareaKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void handleGenerate();
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Boxes className="size-5 text-primary" />
            Import from Infrastructure (Docker Compose / OpenAPI)
          </DialogTitle>
          <DialogDescription>
            Paste a <code>docker-compose.yml</code> or OpenAPI JSON spec to auto-generate a
            connected architecture diagram.
          </DialogDescription>
        </DialogHeader>

        <Tabs value={mode} onValueChange={(v) => setMode(v as 'compose' | 'openapi')}>
          <TabsList className="w-full">
            <TabsTrigger value="compose" className="flex-1">
              docker-compose.yml
            </TabsTrigger>
            <TabsTrigger value="openapi" className="flex-1">
              OpenAPI / Swagger JSON
            </TabsTrigger>
          </TabsList>
          <TabsContent value="compose" className="pt-2">
            <Textarea
              value={composeText}
              onChange={(e) => setComposeText(e.target.value)}
              onKeyDown={handleTextareaKeyDown}
              aria-label="docker-compose.yml contents"
              spellCheck={false}
              rows={12}
              className="font-mono text-xs"
            />
          </TabsContent>
          <TabsContent value="openapi" className="pt-2">
            <Textarea
              value={openApiText}
              onChange={(e) => setOpenApiText(e.target.value)}
              onKeyDown={handleTextareaKeyDown}
              aria-label="OpenAPI JSON contents"
              spellCheck={false}
              rows={12}
              className="font-mono text-xs"
            />
          </TabsContent>
        </Tabs>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={() => void handleGenerate()} disabled={!canGenerate} className="gap-1.5">
            <Sparkles className="size-4" /> {generating ? 'Generating…' : 'Generate Diagram'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
