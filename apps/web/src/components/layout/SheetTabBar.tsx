import type { BoardSummary } from '@flowforge/shared';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  FilePlus2,
  Folder,
  FolderInput,
  FolderMinus,
  History,
  LayoutTemplate,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { type DragEvent, useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog';
import { TextPromptDialog } from '@/components/dialogs/TextPromptDialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip } from '@/components/ui/tooltip';
import {
  createBoard,
  createBoardFromTemplate,
  deleteBoardById,
  duplicateBoardById,
  renameBoardById,
} from '@/lib/actions';
import { api } from '@/lib/api';
import { BOARDS_CHANGED_EVENT, localDb } from '@/lib/localDb';
import { navigateToBoard } from '@/lib/router';
import { ARCHITECTURE_TEMPLATES } from '@/lib/systemDesignLibrary';
import { createSheetFromUserTemplate } from '@/lib/templateActions';
import { useUserTemplates } from '@/lib/userTemplates';
import { cn, nextSheetName } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

const TAB_COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#a855f7'];
const SHEET_DRAG_MIME = 'application/x-flowforge-sheet';
/** Folder filter value for sheets that are not in any folder. */
const NO_FOLDER = '__none__';
/** Above this many sheets the tab bar shows a quick sheet search. */
const SHEET_SEARCH_THRESHOLD = 8;
/** localStorage key holding the names of collapsed folder groups. */
const COLLAPSED_FOLDERS_KEY = 'flowforge.sheetFolders.collapsed';

/** A loose sheet tab, or a folder chip with the sheets inside it (in tab order). */
type TabSegment =
  | { kind: 'sheet'; sheet: BoardSummary }
  | { kind: 'folder'; folder: string; sheets: BoardSummary[] };

/** Groups sheets by folder; each folder group sits where its first sheet is in the tab order. */
function groupSheetsByFolder(sheets: BoardSummary[]): TabSegment[] {
  const segments: TabSegment[] = [];
  const groups = new Map<string, BoardSummary[]>();
  for (const sheet of sheets) {
    if (!sheet.folder) {
      segments.push({ kind: 'sheet', sheet });
      continue;
    }
    let group = groups.get(sheet.folder);
    if (!group) {
      group = [];
      groups.set(sheet.folder, group);
      segments.push({ kind: 'folder', folder: sheet.folder, sheets: group });
    }
    group.push(sheet);
  }
  return segments;
}

function readCollapsedFolders(): Set<string> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(COLLAPSED_FOLDERS_KEY) ?? '[]');
    return new Set(
      Array.isArray(parsed)
        ? parsed.filter((name): name is string => typeof name === 'string')
        : [],
    );
  } catch (error) {
    console.warn('Ignoring unreadable collapsed-folder state', error);
    return new Set();
  }
}

function writeCollapsedFolders(folders: Set<string>): void {
  try {
    window.localStorage.setItem(COLLAPSED_FOLDERS_KEY, JSON.stringify([...folders]));
  } catch (error) {
    console.warn('Could not save collapsed-folder state', error);
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface SheetTabBarProps {
  readOnly: boolean;
}

export function SheetTabBar({ readOnly }: SheetTabBarProps): React.JSX.Element {
  const activeBoardId = useGraphStore((state) => state.boardId);
  const activeBoardName = useGraphStore((state) => state.boardName);
  const [sheets, setSheets] = useState<BoardSummary[]>([]);
  const [storageBytes, setStorageBytes] = useState<number>(0);
  const [draggedSheetId, setDraggedSheetId] = useState<string | null>(null);
  // Targets are kept after close so dialog text doesn't blank out during the exit animation.
  const [renameTarget, setRenameTarget] = useState<BoardSummary | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<BoardSummary | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [folderTarget, setFolderTarget] = useState<BoardSummary | null>(null);
  const [folderOpen, setFolderOpen] = useState(false);
  const [folderFilter, setFolderFilter] = useState<string | null>(null);
  const [sheetQuery, setSheetQuery] = useState('');
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(readCollapsedFolders);
  const userTemplates = useUserTemplates();
  const activeTabRef = useRef<HTMLDivElement>(null);

  const refreshSheets = useCallback(async (): Promise<void> => {
    try {
      const list = await api.listBoards();
      setSheets(list);
      setStorageBytes(await localDb.getStorageUsageBytes());
    } catch (error) {
      console.warn('Could not refresh the sheet list', error);
    }
  }, []);

  function openRename(sheet: BoardSummary): void {
    setRenameTarget(sheet);
    setRenameOpen(true);
  }

  function openDelete(sheet: BoardSummary): void {
    setDeleteTarget(sheet);
    setDeleteOpen(true);
  }

  async function setTabColor(sheetId: string, tabColor: string | null): Promise<void> {
    try {
      await api.updateBoard(sheetId, { tabColor });
      await refreshSheets();
    } catch (error) {
      toast.error('Could not change the tab color', {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  }

  function openMoveToFolder(sheet: BoardSummary): void {
    setFolderTarget(sheet);
    setFolderOpen(true);
  }

  async function setSheetFolder(sheetId: string, folder: string | null): Promise<void> {
    try {
      await api.updateBoard(sheetId, { folder });
      await refreshSheets();
    } catch (error) {
      toast.error('Could not move the sheet', {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  }

  function toggleFolderCollapsed(folder: string): void {
    setCollapsedFolders((current) => {
      const next = new Set(current);
      if (next.has(folder)) next.delete(folder);
      else next.add(folder);
      writeCollapsedFolders(next);
      return next;
    });
  }

  function handleTabDrop(event: DragEvent<HTMLDivElement>, targetId: string): void {
    event.preventDefault();
    if (!draggedSheetId || draggedSheetId === targetId) return;
    const ids = sheets.map((s) => s.id);
    const fromIdx = ids.indexOf(draggedSheetId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, draggedSheetId);
    setDraggedSheetId(null);
    const byId = new Map(sheets.map((sheet) => [sheet.id, sheet]));
    setSheets(ids.flatMap((id) => byId.get(id) ?? []));
    void localDb.reorderBoards(ids);
  }

  useEffect(() => {
    void refreshSheets();
    const handleChanged = (): void => {
      void refreshSheets();
    };
    window.addEventListener(BOARDS_CHANGED_EVENT, handleChanged);
    return () => window.removeEventListener(BOARDS_CHANGED_EVENT, handleChanged);
  }, [refreshSheets, activeBoardId, activeBoardName]);

  const activeSheetLoaded = sheets.some((sheet) => sheet.id === activeBoardId);
  const folders = [...new Set(sheets.flatMap((sheet) => (sheet.folder ? [sheet.folder] : [])))].sort(
    (a, b) => a.localeCompare(b),
  );
  const query = sheetQuery.trim().toLowerCase();
  const visibleSheets = sheets.filter((sheet) => {
    if (folderFilter === NO_FOLDER && sheet.folder) return false;
    if (folderFilter && folderFilter !== NO_FOLDER && sheet.folder !== folderFilter) return false;
    return !query || sheet.name.toLowerCase().includes(query);
  });
  // Folder groups only when every sheet is shown; a folder filter already shows one group.
  const segments: TabSegment[] = folderFilter
    ? visibleSheets.map((sheet) => ({ kind: 'sheet', sheet }))
    : groupSheetsByFolder(visibleSheets);
  useEffect(() => {
    activeTabRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeBoardId, activeSheetLoaded]);

  async function handleQuickCreate(): Promise<void> {
    if (creating) return;
    setCreating(true);
    try {
      await createBoard(nextSheetName(sheets.map((sheet) => sheet.name)));
    } finally {
      setCreating(false);
    }
  }

  function renderTab(sheet: BoardSummary): React.JSX.Element {
    const isActive = sheet.id === activeBoardId;
    return (
      <div
        key={sheet.id}
        ref={isActive ? activeTabRef : undefined}
        draggable={!readOnly}
        onDragStart={(e) => {
          // Firefox only starts a drag when data is set.
          e.dataTransfer.setData(SHEET_DRAG_MIME, sheet.id);
          e.dataTransfer.effectAllowed = 'move';
          setDraggedSheetId(sheet.id);
        }}
        onDragOver={(e) => {
          if (!readOnly && draggedSheetId && draggedSheetId !== sheet.id) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
          }
        }}
        onDrop={(e) => handleTabDrop(e, sheet.id)}
        onDragEnd={() => setDraggedSheetId(null)}
        className={cn(
          'group flex shrink-0 items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors',
          isActive
            ? 'border-primary/40 bg-primary/10 text-primary'
            : 'border-transparent bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground',
          draggedSheetId === sheet.id && 'opacity-50',
        )}
      >
        {sheet.tabColor && (
          <span
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: sheet.tabColor }}
          />
        )}
        <button
          type="button"
          onClick={() => navigateToBoard(sheet.id, { readOnly })}
          onDoubleClick={() => {
            if (!readOnly) openRename(sheet);
          }}
          title={
            (sheet.folder ? `${sheet.folder} / ` : '') +
            (readOnly ? sheet.name : `${sheet.name} (double-click to rename, drag to reorder)`) +
            (sheet.locked ? ' — locked' : '')
          }
          className="max-w-[160px] truncate text-left"
        >
          {sheet.name}
        </button>
        {sheet.locked && <Lock className="size-3 shrink-0 opacity-70" aria-label="Locked" />}
        <span className="text-[10px] opacity-60">{sheet.nodeCount}</span>
        {!readOnly && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={`Options for ${sheet.name}`}
                className="ml-0.5 rounded p-0.5 opacity-60 hover:bg-background/80 hover:opacity-100"
              >
                <MoreHorizontal className="size-3" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="top" className="w-48">
              <DropdownMenuItem onSelect={() => openRename(sheet)}>
                <Pencil /> Rename sheet
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void duplicateBoardById(sheet.id)}>
                <Copy /> Duplicate sheet
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => openMoveToFolder(sheet)}>
                <FolderInput /> {sheet.folder ? 'Move to another folder…' : 'Move to folder…'}
              </DropdownMenuItem>
              {sheet.folder && (
                <DropdownMenuItem onSelect={() => void setSheetFolder(sheet.id, null)}>
                  <FolderMinus /> Remove from “{sheet.folder}”
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <div className="px-2 py-1.5">
                <div className="mb-1 text-[10px] font-semibold uppercase text-muted-foreground">
                  Tab color
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-pressed={!sheet.tabColor}
                    onClick={() => void setTabColor(sheet.id, null)}
                    className={cn(
                      'rounded border px-1 text-[10px] text-muted-foreground hover:bg-accent',
                      !sheet.tabColor && 'border-primary text-foreground',
                    )}
                  >
                    None
                  </button>
                  {TAB_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Tab color ${hex}`}
                      aria-pressed={sheet.tabColor === hex}
                      onClick={() => void setTabColor(sheet.id, hex)}
                      className={cn(
                        'size-4 rounded-full border border-black/15 transition-transform hover:scale-125',
                        sheet.tabColor === hex &&
                          'ring-2 ring-ring ring-offset-1 ring-offset-popover',
                      )}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                destructive
                disabled={sheets.length <= 1}
                onSelect={() => openDelete(sheet)}
              >
                <Trash2 /> Delete sheet
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    );
  }

  function renderFolderGroup(folder: string, groupSheets: BoardSummary[]): React.JSX.Element {
    const holdsActive = groupSheets.some((sheet) => sheet.id === activeBoardId);
    // The open sheet's folder and folders with search matches always stay open.
    const expanded = holdsActive || query !== '' || !collapsedFolders.has(folder);
    return (
      <div
        key={`folder:${folder}`}
        role="group"
        aria-label={`Folder ${folder}`}
        className="flex shrink-0 items-center gap-1 rounded-md border border-dashed p-0.5"
      >
        <button
          type="button"
          aria-expanded={expanded}
          disabled={holdsActive}
          onClick={() => toggleFolderCollapsed(folder)}
          title={
            holdsActive
              ? `${folder} — holds the open sheet, so it stays expanded`
              : `${expanded ? 'Collapse' : 'Expand'} folder ${folder}`
          }
          className="flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-default disabled:hover:bg-transparent"
        >
          {expanded ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
          <Folder className="size-3.5" aria-hidden />
          <span className="max-w-[120px] truncate">{folder}</span>
          <span className="text-[10px] opacity-60">{groupSheets.length}</span>
        </button>
        {expanded && groupSheets.map(renderTab)}
      </div>
    );
  }

  return (
    <>
      <footer
        aria-label="Workspace sheets"
        className="flex h-10 shrink-0 items-center gap-1 border-t bg-background px-2"
      >
        {folders.length > 0 && (
          <DropdownMenu>
            <Tooltip content="Filter sheets by folder">
              <DropdownMenuTrigger asChild>
                <Button
                  variant={folderFilter ? 'secondary' : 'ghost'}
                  size="sm"
                  className="h-7 shrink-0 gap-1 px-2 text-xs"
                  aria-label="Filter sheets by folder"
                >
                  <Folder className="size-3.5" />
                  <span className="max-w-[100px] truncate">
                    {folderFilter === NO_FOLDER ? 'No folder' : (folderFilter ?? 'All')}
                  </span>
                </Button>
              </DropdownMenuTrigger>
            </Tooltip>
            <DropdownMenuContent align="start" side="top" className="w-52">
              <DropdownMenuItem onSelect={() => setFolderFilter(null)}>All sheets</DropdownMenuItem>
              <DropdownMenuSeparator />
              {folders.map((folder) => (
                <DropdownMenuItem key={folder} onSelect={() => setFolderFilter(folder)}>
                  <Folder /> <span className="truncate">{folder}</span>
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem onSelect={() => setFolderFilter(NO_FOLDER)}>
                <FolderMinus /> Not in a folder
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {sheets.length > SHEET_SEARCH_THRESHOLD && (
          <label className="flex h-7 shrink-0 items-center gap-1 rounded-md border bg-muted/40 px-1.5 text-xs">
            <Search className="size-3 text-muted-foreground" aria-hidden />
            <input
              value={sheetQuery}
              onChange={(event) => setSheetQuery(event.target.value)}
              placeholder="Find sheet"
              aria-label="Find sheet"
              className="w-24 bg-transparent outline-none"
            />
          </label>
        )}
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-1">
          {visibleSheets.length === 0 && (
            <span className="px-2 text-xs text-muted-foreground">No sheets match.</span>
          )}
          {segments.map((segment) =>
            segment.kind === 'sheet'
              ? renderTab(segment.sheet)
              : renderFolderGroup(segment.folder, segment.sheets),
          )}
        </div>

        {!readOnly && (
          <div className="flex shrink-0 items-center gap-1 border-l pl-2">
            <Tooltip content="Add new blank sheet">
              <Button
                variant="ghost"
                size="sm"
                className="h-7 gap-1 px-2 text-xs"
                disabled={creating}
                onClick={() => void handleQuickCreate()}
              >
                <Plus className="size-3.5" /> New Sheet
              </Button>
            </Tooltip>

            <DropdownMenu>
              <Tooltip content="New sheet from System Design template">
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="New sheet from template">
                    <LayoutTemplate className="size-3.5" />
                  </Button>
                </DropdownMenuTrigger>
              </Tooltip>
              <DropdownMenuContent align="end" side="top" className="w-64">
                <DropdownMenuLabel>New Sheet from Template</DropdownMenuLabel>
                {userTemplates.map((tpl) => (
                  <DropdownMenuItem
                    key={tpl.id}
                    onSelect={() => void createSheetFromUserTemplate(tpl)}
                  >
                    <FilePlus2 />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{tpl.name}</div>
                      <div className="truncate text-[10px] text-muted-foreground">
                        {tpl.category} · my &amp; team
                      </div>
                    </div>
                  </DropdownMenuItem>
                ))}
                {ARCHITECTURE_TEMPLATES.map((tpl) => (
                  <DropdownMenuItem key={tpl.id} onSelect={() => void createBoardFromTemplate(tpl)}>
                    <FilePlus2 />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{tpl.name}</div>
                      <div className="truncate text-[10px] text-muted-foreground">
                        {tpl.category}
                      </div>
                    </div>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}

        <div className="hidden shrink-0 items-center gap-2 pl-2 text-[11px] text-muted-foreground sm:flex">
          {!readOnly && (
            <Tooltip content="Sheet Version History & Checkpoints">
              <Button
                variant="ghost"
                size="sm"
                className="h-7 gap-1 px-2 text-xs text-muted-foreground"
                onClick={() => useUiStore.getState().setVersionHistoryOpen(true)}
              >
                <History className="size-3.5" /> History
              </Button>
            </Tooltip>
          )}
          <span className="size-1.5 rounded-full bg-emerald-500" />
          <span>
            {sheets.length} sheet{sheets.length === 1 ? '' : 's'} · {formatBytes(storageBytes)}
          </span>
        </div>
      </footer>

      <TextPromptDialog
        open={renameOpen}
        title="Rename sheet"
        label="Sheet name"
        initialValue={renameTarget?.name ?? ''}
        confirmLabel="Rename"
        onConfirm={(name) => {
          if (renameTarget) void renameBoardById(renameTarget.id, name);
        }}
        onOpenChange={setRenameOpen}
      />
      <TextPromptDialog
        open={folderOpen}
        title="Move sheet to folder"
        description={folders.length > 0 ? `Existing folders: ${folders.join(', ')}` : 'Type a new folder name.'}
        label="Folder name"
        initialValue={folderTarget?.folder ?? ''}
        confirmLabel="Move"
        onConfirm={(folder) => {
          if (folderTarget) void setSheetFolder(folderTarget.id, folder.slice(0, 80));
        }}
        onOpenChange={setFolderOpen}
      />
      <ConfirmDialog
        open={deleteOpen}
        title={`Delete “${deleteTarget?.name ?? ''}”?`}
        description="All nodes, connections, and notes on this sheet will be permanently removed."
        confirmLabel="Delete sheet"
        onConfirm={() => {
          if (deleteTarget) void deleteBoardById(deleteTarget.id);
        }}
        onOpenChange={setDeleteOpen}
      />
    </>
  );
}
