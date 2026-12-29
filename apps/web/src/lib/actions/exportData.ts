/**
 * Data exports: JSON (download, Save as, linked file), Excalidraw, Mermaid, draw.io, reports and
 * code models (Structurizr DSL, C4-PlantUML, sequence diagrams).
 */
import { toast } from 'sonner';

import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import { type AltText, describeDiagram } from '../altText';
import { api } from '../api';
import { type BoardExportSource, buildBoardExport, buildWorkbookExport } from '../boardFile';
import { downloadText } from '../download';
import { buildDrawioExport } from '../drawioExport';
import { buildExcalidrawExport } from '../excalidrawInterop';
import {
  canOpenLocalFiles,
  ensureWritePermission,
  openLocalFile,
  saveTextFile,
  useLinkedFileStore,
  writeToHandle,
} from '../fileAccess';
import { formatAnalysisMarkdown } from '../flowAnalysis';
import { buildMermaidExport, parseMermaidFlowchart } from '../mermaidInterop';
import { writeAndPrint } from '../printWindow';
import { navigateToBoard } from '../router';
import { modKeyLabel, slugify } from '../utils';
import { getViewCommands } from '../viewCommands';
import { importBoardFile } from './importing';
import { errorMessage } from './shared';

/* ---------- Import / export / share ---------- */

/** The open sheet with every exportable field except tab colour and folder (from the sheet list). */
export function sheetSourceFromState(): BoardExportSource {
  const state = useGraphStore.getState();
  return {
    id: state.boardId ?? undefined,
    name: state.boardName,
    description: state.boardDescription,
    tabColor: null,
    folder: null,
    locked: state.boardLocked,
    stories: state.stories,
    comments: state.comments,
    freehandStrokes: state.freehandStrokes,
    customNodeTypes: state.customNodeTypes,
    customEdgeTypes: state.customEdgeTypes,
    healthRules: state.healthRules,
    perspectives: state.perspectives,
    decisions: state.decisions,
    tagStyles: state.tagStyles,
    draftOf: state.draftOf,
    nodes: state.nodes,
    edges: state.edges,
  };
}

/** The open sheet with every exportable field (tab colour and folder come from the sheet list). */
export async function currentSheetSource(): Promise<BoardExportSource> {
  const source = sheetSourceFromState();
  let summary: { tabColor?: string | null; folder?: string | null } | undefined;
  try {
    summary = (await api.listBoards()).find((board) => board.id === source.id);
  } catch {
    // Tab colour and folder are optional extras; export the rest.
  }
  return { ...source, tabColor: summary?.tabColor ?? null, folder: summary?.folder ?? null };
}

/** Quick export of the whole sheet as lossless, pretty-printed JSON (the Export menu item). */
export async function exportBoardJson(): Promise<void> {
  const file = buildBoardExport(await currentSheetSource());
  downloadText(
    JSON.stringify(file, null, 2),
    `${slugify(file.board.name)}.flowforge.json`,
    'application/json',
  );
  toast.success('Sheet exported as JSON');
}

export interface SaveJsonOptions {
  fileName: string;
  text: string;
  /** Ask where to save (Chrome / Edge); falls back to a download elsewhere. */
  pickLocation: boolean;
  /** Link the saved file to this sheet so Ctrl+S writes back to it. */
  linkToSheet: boolean;
}

/** Saves prepared JSON text; returns false when the person cancelled the file dialog. */
export async function saveJsonFile(options: SaveJsonOptions): Promise<boolean> {
  try {
    const result = await saveTextFile(
      options.text,
      options.fileName,
      'application/json',
      options.pickLocation,
    );
    if (!result) {
      return false;
    }
    const boardId = useGraphStore.getState().boardId;
    if (result.handle && options.linkToSheet && boardId) {
      useLinkedFileStore.getState().link(boardId, result.handle);
      toast.success(`Saved ${result.name}`, {
        description: `Linked to this sheet — ${modKeyLabel}+S saves back to the same file.`,
      });
    } else {
      toast.success(result.handle ? `Saved ${result.name}` : `Downloaded ${result.name}`, {
        description: result.handle ? undefined : 'Saved to your browser’s download folder.',
      });
    }
    return true;
  } catch (error) {
    toast.error('Could not save the file', { description: errorMessage(error) });
    return false;
  }
}

/** Ctrl+S: writes the open sheet back to its linked file, or opens the JSON save dialog. */
export async function saveToLinkedFile(): Promise<void> {
  const linked = useLinkedFileStore.getState();
  const { boardId } = useGraphStore.getState();
  if (!linked.handle || linked.boardId !== boardId) {
    useUiStore.getState().setJsonExportOpen(true);
    return;
  }
  try {
    if (!(await ensureWritePermission(linked.handle))) {
      toast.error(`No permission to save to ${linked.handle.name}`, {
        description: 'Allow editing when the browser asks, or use Save as… to pick a file.',
      });
      return;
    }
    const file = buildBoardExport(await currentSheetSource());
    await writeToHandle(linked.handle, JSON.stringify(file, null, 2));
    useLinkedFileStore.getState().markSaved();
    toast.success(`Saved to ${linked.handle.name}`);
  } catch (error) {
    toast.error(`Could not save to ${linked.handle.name}`, { description: errorMessage(error) });
  }
}

/** Opens a local .flowforge.json file; after import, its sheet is linked to the file for Ctrl+S. */
export async function openLocalJsonFile(): Promise<void> {
  if (!canOpenLocalFiles()) {
    toast.info('Opening linked files needs Chrome or Edge — use Import instead.');
    return;
  }
  try {
    const opened = await openLocalFile();
    if (!opened) return;
    useLinkedFileStore.getState().setPendingHandle(opened.handle);
    await importBoardFile(opened.file);
  } catch (error) {
    toast.error('Could not open the file', { description: errorMessage(error) });
  }
}

export async function exportWorkbookJson(): Promise<void> {
  try {
    const boards = await api.listFullBoards();
    const workbook = buildWorkbookExport(boards);
    downloadText(
      JSON.stringify(workbook, null, 2),
      `flowforge-workbook-${boards.length}-sheets.flowforge-workbook.json`,
      'application/json',
    );
    toast.success(
      `Exported all ${boards.length} sheet${boards.length === 1 ? '' : 's'} as workbook`,
    );
  } catch (error) {
    toast.error('Workbook export failed', { description: errorMessage(error) });
  }
}

export function exportBoardExcalidraw(): void {
  const state = useGraphStore.getState();
  const sketchMode = useUiStore.getState().sketchMode;
  const excalidraw = buildExcalidrawExport(
    {
      name: state.boardName,
      nodes: state.nodes,
      edges: state.edges,
      freehandStrokes: state.freehandStrokes,
    },
    { roughness: sketchMode ? 2 : 1, defaultRouting: useUiStore.getState().edgeRouting },
  );
  downloadText(
    JSON.stringify(excalidraw, null, 2),
    `${slugify(state.boardName)}.excalidraw`,
    'application/json',
  );
  toast.success('Exported as Excalidraw (.excalidraw)');
}

export function exportBoardMermaid(): void {
  const state = useGraphStore.getState();
  const code = buildMermaidExport(state.nodes, state.edges);
  downloadText(code, `${slugify(state.boardName)}.mmd`, 'text/plain;charset=utf-8');
  toast.success('Exported Mermaid flowchart (.mmd)');
}

export function exportBoardDrawio(): void {
  const state = useGraphStore.getState();
  const xml = buildDrawioExport(
    {
      name: state.boardName,
      nodes: state.nodes,
      edges: state.edges,
      freehandStrokes: state.freehandStrokes,
    },
    { defaultRouting: useUiStore.getState().edgeRouting },
  );
  downloadText(xml, `${slugify(state.boardName)}.drawio`, 'application/xml;charset=utf-8');
  toast.success('Exported Draw.io diagram (.drawio)');
}

export async function importMermaidText(text: string, sheetName: string): Promise<boolean> {
  try {
    const input = parseMermaidFlowchart(text, sheetName);
    const board = await api.createBoard(input);
    navigateToBoard(board.id);
    toast.success(`Generated “${board.name}” from Mermaid`, {
      description: `${board.nodes.length} nodes, ${board.edges.length} connections`,
    });
    return true;
  } catch (error) {
    toast.error('Mermaid import failed', { description: errorMessage(error) });
    return false;
  }
}

/**
 * A clean full-diagram picture for reports: the live 2D canvas when it is mounted, otherwise a
 * native SVG drawn from the sheet data (e.g. in the 3D view).
 */
async function captureReportDiagram(): Promise<string | null> {
  const { theme } = useUiStore.getState().exportPrefs;
  const captured = await getViewCommands().capturePngDataUrl?.({
    scope: 'diagram',
    scale: 2,
    theme,
  });
  if (captured) {
    return captured;
  }
  const state = useGraphStore.getState();
  if (state.nodes.length === 0) {
    return null;
  }
  const { renderBoardToSvg } = await import('../nativeSvgExport');
  const { svg } = renderBoardToSvg(state, { theme: theme === 'dark' ? 'dark' : 'light' });
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Alt text for the open sheet's diagram (reports, image files). */
export function sheetAltText(nodeIds?: string[]): AltText {
  const state = useGraphStore.getState();
  return describeDiagram({
    name: state.boardName,
    nodes: state.nodes,
    edges: state.edges,
    stories: state.stories,
    nodeIds,
  });
}

export async function exportBoardHtml(): Promise<void> {
  const state = useGraphStore.getState();
  const { buildStandaloneHtmlReport } = await import('../exportReport');
  const diagramDataUrl = await captureReportDiagram();
  const html = buildStandaloneHtmlReport(
    {
      name: state.boardName,
      description: state.boardDescription,
      nodes: state.nodes,
      edges: state.edges,
      stories: state.stories,
      comments: state.comments,
    },
    diagramDataUrl,
    { diagramAlt: sheetAltText().description },
  );
  downloadText(html, `${slugify(state.boardName)}-report.html`, 'text/html;charset=utf-8');
  toast.success('Exported standalone interactive HTML report');
}

export async function exportBoardPdf(): Promise<void> {
  const state = useGraphStore.getState();
  const { buildStandaloneHtmlReport } = await import('../exportReport');
  const diagramDataUrl = await captureReportDiagram();
  const html = buildStandaloneHtmlReport(
    {
      name: state.boardName,
      description: state.boardDescription,
      nodes: state.nodes,
      edges: state.edges,
      stories: state.stories,
      comments: state.comments,
    },
    diagramDataUrl,
    { autoPrint: true, diagramAlt: sheetAltText().description },
  );
  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    downloadText(html, `${slugify(state.boardName)}-print.html`, 'text/html;charset=utf-8');
    toast.info(
      'Pop-up blocked — downloaded printable HTML instead (open and press Ctrl+P → Save as PDF).',
    );
    return;
  }
  writeAndPrint(printWindow, html);
}

export function exportBoardMarkdown(): void {
  const state = useGraphStore.getState();
  const md = formatAnalysisMarkdown(state.boardName, state.nodes, state.edges);
  downloadText(md, `${slugify(state.boardName)}-report.md`, 'text/markdown;charset=utf-8');
  toast.success('Exported Markdown report');
}

export async function exportBoardCsv(): Promise<void> {
  const state = useGraphStore.getState();
  let csv: string;
  try {
    const { buildBoardCsv } = await import('../exportReport');
    csv = buildBoardCsv(state.nodes, state.edges);
  } catch (error) {
    toast.error('CSV export failed', { description: errorMessage(error) });
    return;
  }
  downloadText(csv, `${slugify(state.boardName)}-roles-io.csv`, 'text/csv;charset=utf-8');
  toast.success('Exported CSV spreadsheet');
}

/** File names the canvas and Import accept as diagrams (not as pictures). */

/* ---------- Code & models ---------- */

/** Every sheet as one Structurizr workspace (.dsl); the open sheet uses its live, unsaved state. */
export async function exportStructurizrWorkspace(): Promise<void> {
  try {
    const state = useGraphStore.getState();
    const boards = await api.listFullBoards();
    if (boards.length === 0) {
      toast.info('There are no sheets to export yet.');
      return;
    }
    const { buildStructurizrDsl } = await import('../interop/c4Export');
    const dsl = buildStructurizrDsl(
      boards.map((board) =>
        board.id === state.boardId
          ? {
              name: state.boardName,
              description: state.boardDescription,
              nodes: state.nodes,
              edges: state.edges,
            }
          : {
              name: board.name,
              description: board.description,
              nodes: board.nodes,
              edges: board.edges,
            },
      ),
    );
    const fileName = boards.length === 1 ? slugify(boards[0].name) : 'flowforge-workspace';
    downloadText(dsl, `${fileName}.dsl`, 'text/plain;charset=utf-8');
    toast.success('Exported Structurizr workspace (.dsl)', {
      description: `${boards.length} sheet${boards.length === 1 ? '' : 's'} as C4 model views.`,
    });
  } catch (error) {
    toast.error('Structurizr export failed', { description: errorMessage(error) });
  }
}

/** The open sheet as a C4-PlantUML diagram (.puml). */
export async function exportC4PlantUml(): Promise<void> {
  try {
    const state = useGraphStore.getState();
    const { buildC4PlantUml } = await import('../interop/c4Export');
    const code = buildC4PlantUml({ name: state.boardName, nodes: state.nodes, edges: state.edges });
    downloadText(code, `${slugify(state.boardName)}.puml`, 'text/plain;charset=utf-8');
    toast.success('Exported C4-PlantUML diagram (.puml)');
  } catch (error) {
    toast.error('C4-PlantUML export failed', { description: errorMessage(error) });
  }
}

export type SequenceFlavor = 'mermaid' | 'plantuml';

/** A story as a sequence diagram: Mermaid (.mmd) or PlantUML (.puml). */
export async function exportStorySequence(storyId: string, flavor: SequenceFlavor): Promise<void> {
  const state = useGraphStore.getState();
  const story = state.stories.find((candidate) => candidate.id === storyId);
  if (!story || story.steps.length === 0) {
    toast.info('Pick a story with at least one step to export a sequence diagram.');
    return;
  }
  try {
    const { storyToMermaidSequence, storyToPlantUmlSequence } = await import(
      '../interop/sequenceExport'
    );
    const isMermaid = flavor === 'mermaid';
    const code = isMermaid
      ? storyToMermaidSequence(story, state.nodes, state.edges)
      : storyToPlantUmlSequence(story, state.nodes, state.edges);
    const extension = isMermaid ? 'mmd' : 'puml';
    downloadText(
      code,
      `${slugify(state.boardName)}-${slugify(story.name)}.${extension}`,
      'text/plain;charset=utf-8',
    );
    toast.success(
      `Exported “${story.name}” as a ${isMermaid ? 'Mermaid' : 'PlantUML'} sequence diagram (.${extension})`,
    );
  } catch (error) {
    toast.error('Sequence diagram export failed', { description: errorMessage(error) });
  }
}
