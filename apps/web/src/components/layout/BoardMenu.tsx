import type { BoardSummary } from '@flowforge/shared';
import {
  ChevronDown,
  LayoutGrid,
  LayoutTemplate,
  Pencil,
  Plus,
  Share2,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog';
import { TextPromptDialog } from '@/components/dialogs/TextPromptDialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { createBoard, deleteCurrentBoard, renameBoard } from '@/lib/actions';
import { api } from '@/lib/api';
import { navigateToBoard } from '@/lib/router';
import { removeSharedCopy } from '@/lib/sharedCopies';
import { useGraphStore } from '@/store/graphStore';
import { usePlatformUiStore } from '@/store/platformUiStore';

interface BoardMenuProps {
  readOnly: boolean;
}

type OpenDialog = 'create' | 'rename' | 'delete' | null;

export function BoardMenu({ readOnly }: BoardMenuProps): React.JSX.Element {
  const boardId = useGraphStore((state) => state.boardId);
  const boardName = useGraphStore((state) => state.boardName);
  const isSharedCopy = usePlatformUiStore((state) =>
    boardId ? state.sheetGrants[boardId] !== undefined : false,
  );
  const [boards, setBoards] = useState<BoardSummary[] | null>(null);
  const [openDialog, setOpenDialog] = useState<OpenDialog>(null);
  // Snapshot of the name for the delete prompt so it doesn't change while the dialog closes.
  const [deleteName, setDeleteName] = useState('');

  async function refreshBoards(): Promise<void> {
    try {
      setBoards(await api.listBoards());
    } catch (error) {
      setBoards((current) => current ?? []);
      toast.error('Could not load sheets', {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  }

  return (
    <>
      <DropdownMenu onOpenChange={(open) => open && void refreshBoards()}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            className="max-w-[160px] gap-1.5 px-2.5 font-semibold xl:max-w-[240px]"
            aria-label="Choose sheet"
          >
            <LayoutGrid className="text-muted-foreground" />
            <span className="truncate">{boardName || 'Sheets'}</span>
            <ChevronDown className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-72">
          <DropdownMenuLabel>Sheets</DropdownMenuLabel>
          {boards === null && <DropdownMenuItem disabled>Loading sheets…</DropdownMenuItem>}
          {(boards ?? []).map((board) => (
            <DropdownMenuCheckItem
              key={board.id}
              checked={board.id === boardId}
              onSelect={() => navigateToBoard(board.id, { readOnly })}
            >
              <span className="flex-1 truncate">{board.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {board.nodeCount} {board.nodeCount === 1 ? 'node' : 'nodes'}
              </span>
            </DropdownMenuCheckItem>
          ))}
          {readOnly && boardId && isSharedCopy && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                destructive
                onSelect={() => {
                  removeSharedCopy(boardId).catch((error: unknown) => {
                    toast.error('Could not remove the shared copy', {
                      description: error instanceof Error ? error.message : undefined,
                    });
                  });
                }}
              >
                <Trash2 /> Remove this shared copy
              </DropdownMenuItem>
            </>
          )}
          {!readOnly && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setOpenDialog('create')}>
                <Plus /> New sheet…
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setOpenDialog('rename')} disabled={!boardId}>
                <Pencil /> Rename sheet…
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => usePlatformUiStore.getState().setShareDialogOpen(true)}
                disabled={!boardId}
              >
                <Share2 /> Share &amp; default permission…
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => usePlatformUiStore.getState().setSaveTemplateOpen(true)}
                disabled={!boardId}
              >
                <LayoutTemplate /> Save as template…
              </DropdownMenuItem>
              <DropdownMenuItem
                destructive
                onSelect={() => {
                  setDeleteName(boardName);
                  setOpenDialog('delete');
                }}
                disabled={!boardId || (boards !== null && boards.length <= 1)}
              >
                <Trash2 /> Delete sheet…
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <TextPromptDialog
        open={openDialog === 'create'}
        title="New sheet"
        description="Sheets let you keep separate diagrams, e.g. “Org Overview” and “Revenue Loss Flow”."
        label="Sheet name"
        confirmLabel="Create sheet"
        onConfirm={(name) => void createBoard(name)}
        onOpenChange={(open) => setOpenDialog(open ? 'create' : null)}
      />
      <TextPromptDialog
        open={openDialog === 'rename'}
        title="Rename sheet"
        label="Sheet name"
        initialValue={boardName}
        confirmLabel="Rename"
        onConfirm={(name) => void renameBoard(name)}
        onOpenChange={(open) => setOpenDialog(open ? 'rename' : null)}
      />
      <ConfirmDialog
        open={openDialog === 'delete'}
        title={`Delete “${deleteName}”?`}
        description="All nodes, connections and stories on this sheet will be removed for everyone. This cannot be undone."
        confirmLabel="Delete sheet"
        onConfirm={() => void deleteCurrentBoard()}
        onOpenChange={(open) => setOpenDialog(open ? 'delete' : null)}
      />
    </>
  );
}
