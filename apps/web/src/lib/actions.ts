import type {
  CreateBoardInput,
  CreateCommentInput,
  CustomEdgeType,
  CustomNodeType,
  HealthRule,
  Position,
  Story,
} from '@flowforge/shared';
import { NODE_SHAPE_META } from '@flowforge/shared';
import { toast } from 'sonner';

import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import {
  AGENT_EXAMPLE_FILE_NAME,
  AGENT_INSTRUCTIONS_FILE_BASENAME,
  buildAgentExampleWorkbook,
  buildAgentInstructionsMarkdown,
} from './agentInstructions';
import { api, isLocalStorageMode } from './api';
import {
  buildBoardExport,
  buildWorkbookExport,
  extractJsonText,
  formatDanglingReferences,
  hasDanglingReferences,
  parseImportFile,
  summarizeImport,
} from './boardFile';
import { mergeTypes, syncElementsToTypes } from './customTypes';
import { downloadText, readFileAsText } from './download';
import { buildDrawioExport } from './drawioExport';
import { buildExcalidrawExport } from './excalidrawInterop';
import { buildBoardCsv, buildStandaloneHtmlReport } from './exportReport';
import {
  buildCyclePreviewStory,
  formatAnalysisMarkdown,
  type PreviewCyclePreset,
} from './flowAnalysis';
import { parsePlantUml, parseStructurizr, parseTerraform } from './iacImport';
import { buildImportJsonSchema, IMPORT_JSON_SCHEMA_FILE_NAME } from './importJsonSchema';
import { parseDrawioXml } from './infraImport';
import { type NavDirection, nearestNodeInDirection } from './keyboardNav';
import {
  type AlignMode,
  computeAlignedPositions,
  computeAutoLayout,
  computeDistributedPositions,
  type DistributeAxis,
  type LayoutDirection,
} from './layout';
import { buildMermaidExport, parseMermaidFlowchart } from './mermaidInterop';
import { buildBoardUrl, navigateHome, navigateToBoard } from './router';
import { buildCompressedShareUrl } from './shareUrl';
import {
  defaultSizeOf,
  fitLanes,
  isLane,
  laneForNode,
  nextLanePlacement,
  type SizeOf,
} from './swimlanes';
import type { ArchitectureTemplate, StencilItem } from './systemDesignLibrary';
import { createId, defaultZIndexForShape, slugify } from './utils';
import { getViewCommands, type PngExportOptions } from './viewCommands';

const LAYOUT_ANIMATION_MS = 500;
const LANE_COLORS = ['#64748b', '#0ea5e9', '#10b981', '#f59e0b', '#8b5cf6', '#ef4444'];

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

/* ---------- Editing ---------- */

export function addNode(position = getViewCommands().getNewNodePosition()): void {
  const { userName } = useUiStore.getState();
  const node = useGraphStore.getState().addNode({ position, createdBy: userName });
  if (node) {
    useUiStore.getState().setDetailsOpen(true);
  }
}

export function addStencilNode(
  stencil: StencilItem,
  position: Position = getViewCommands().getNewNodePosition(),
): void {
  const { userName } = useUiStore.getState();
  const node = useGraphStore.getState().addNode({
    title: stencil.label,
    oneLiner: stencil.subtitle,
    category: stencil.category,
    shape: stencil.shape,
    icon: stencil.icon,
    color: stencil.color,
    width: stencil.width ?? null,
    height: stencil.height ?? null,
    fillStyle: stencil.fillStyle ?? 'solid',
    strokeStyle: stencil.strokeStyle ?? 'solid',
    inputs: stencil.inputs ?? [],
    outputs: stencil.outputs ?? [],
    tags: stencil.tags ?? [],
    zIndex: defaultZIndexForShape(stencil.shape),
    position,
    createdBy: userName,
  });
  if (node) {
    useUiStore.getState().setDetailsOpen(true);
  }
}

/** Sizes as rendered in the 2D view, falling back to stored / default sizes. */
/** Node sizes as rendered on the canvas, falling back to stored / default sizes. */
export function renderedSizeOf(): SizeOf {
  const sizes = getViewCommands().getNodeSizes();
  return (node) => sizes.get(node.id) ?? defaultSizeOf(node);
}

/** Adds a swimlane: stacked under the existing lanes (same x and width) or at the view centre. */
export function addSwimlane(): void {
  const graph = useGraphStore.getState();
  const { userName } = useUiStore.getState();
  const laneCount = graph.nodes.filter(isLane).length;
  const placement = nextLanePlacement(
    graph.nodes,
    getViewCommands().getNewNodePosition(),
    renderedSizeOf(),
  );
  const node = graph.addNode({
    title: `Actor ${laneCount + 1}`,
    shape: 'lane',
    category: 'custom',
    icon: 'Users',
    color: LANE_COLORS[laneCount % LANE_COLORS.length],
    fillStyle: 'tinted',
    width: placement.width,
    height: NODE_SHAPE_META.lane.defaultHeight,
    position: placement.position,
    createdBy: userName,
  });
  if (node) {
    useUiStore.getState().setDetailsOpen(true);
  }
}

/**
 * Grows swimlanes to fit their nodes and keeps stacked lanes aligned (shared width, touching,
 * members shifting with their lane). With `shrink`, lanes are also trimmed to their contents.
 */
export function fitSwimlanes(options: { shrink?: boolean } = {}): void {
  const graph = useGraphStore.getState();
  if (!graph.nodes.some(isLane)) return;
  const result = fitLanes(graph.nodes, renderedSizeOf(), options);
  for (const [id, size] of Object.entries(result.sizes)) {
    graph.updateNode(id, size, 'fit-lanes');
  }
  if (Object.keys(result.positions).length > 0) {
    graph.moveNodes(result.positions);
  }
}

export function copySelection(): void {
  const count = useGraphStore.getState().copySelection();
  if (count > 0) {
    toast.success(`Copied ${count} item${count === 1 ? '' : 's'}`);
  }
}

export function pasteSelection(): void {
  const count = useGraphStore.getState().pasteClipboard(useUiStore.getState().userName);
  if (count > 0) {
    toast.success(`Pasted ${count} item${count === 1 ? '' : 's'}`);
  }
}

export function cutSelection(): void {
  const count = useGraphStore.getState().copySelection();
  if (count === 0) {
    return;
  }
  deleteSelection();
  toast.success(`Cut ${count} item${count === 1 ? '' : 's'}`);
}

/** RoleNodeSchema allows image data URLs up to 1.5 MB; stay safely below it. */
const IMAGE_MAX_DATA_URL_LENGTH = 1_400_000;
const IMAGE_MAX_SIDE_PX = 1600;
const IMAGE_NODE_WIDTH = 320;
const IMAGE_FALLBACK_SIZE = { width: 800, height: 600 };

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('This image format could not be read.'));
    };
    image.src = url;
  });
}

/** Scales an image down and re-encodes it so it fits the saved size limit. */
async function imageFileToDataUrl(
  file: File,
): Promise<{ dataUrl: string; width: number; height: number }> {
  const image = await loadImage(file);
  // SVGs without intrinsic size report 0×0.
  const naturalWidth = image.naturalWidth || IMAGE_FALLBACK_SIZE.width;
  const naturalHeight = image.naturalHeight || IMAGE_FALLBACK_SIZE.height;
  const scale = Math.min(1, IMAGE_MAX_SIDE_PX / Math.max(naturalWidth, naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(naturalHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Your browser could not process this image.');
  }
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  let dataUrl = canvas.toDataURL('image/png');
  if (dataUrl.length > IMAGE_MAX_DATA_URL_LENGTH) {
    // JPEG has no transparency, so flatten onto white first.
    context.globalCompositeOperation = 'destination-over';
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (const quality of [0.9, 0.8, 0.65, 0.5]) {
      dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (dataUrl.length <= IMAGE_MAX_DATA_URL_LENGTH) {
        break;
      }
    }
  }
  if (dataUrl.length > IMAGE_MAX_DATA_URL_LENGTH) {
    throw new Error('This image is too large to place on the canvas.');
  }
  return { dataUrl, width: naturalWidth, height: naturalHeight };
}

/** Adds an image node centred on `center` (flow coordinates), or near the middle of the view. */
export async function addImageNodeFromFile(file: File, center?: Position): Promise<void> {
  try {
    const image = await imageFileToDataUrl(file);
    const width = IMAGE_NODE_WIDTH;
    const height = Math.round(Math.min(640, Math.max(80, (width * image.height) / image.width)));
    const position = center
      ? { x: Math.round(center.x - width / 2), y: Math.round(center.y - height / 2) }
      : getViewCommands().getNewNodePosition();
    const node = useGraphStore.getState().addNode({
      title: file.name.replace(/\.[^.]+$/, '') || 'Image',
      shape: 'image',
      imageUrl: image.dataUrl,
      width,
      height,
      position,
      createdBy: useUiStore.getState().userName,
    });
    if (node) {
      toast.success('Image added to the canvas');
    }
  } catch (error) {
    toast.error('Could not add the image', { description: errorMessage(error) });
  }
}

export function duplicateSelection(): void {
  const { selection, duplicateNodes } = useGraphStore.getState();
  if (selection.nodeIds.length === 0) {
    return;
  }
  duplicateNodes(selection.nodeIds, useUiStore.getState().userName);
}

export function deleteSelection(): void {
  const { selection, deleteSelection: removeSelected } = useGraphStore.getState();
  const count = selection.nodeIds.length + selection.edgeIds.length;
  if (count === 0) {
    return;
  }
  removeSelected();
  const focus = useUiStore.getState().focus;
  if (focus && selection.nodeIds.includes(focus.nodeId)) {
    useUiStore.getState().setFocus(null);
  }
  toast(`Deleted ${count} item${count === 1 ? '' : 's'}`, {
    action: { label: 'Undo', onClick: () => useGraphStore.getState().undo() },
  });
}

export function runAutoLayout(direction: LayoutDirection): void {
  const { nodes, edges, moveNodes } = useGraphStore.getState();
  if (nodes.length === 0) {
    return;
  }
  const commands = getViewCommands();
  const positions = computeAutoLayout(nodes, edges, direction, commands.getNodeSizes());

  document.body.classList.add('flowforge-layout-animating');
  moveNodes(positions);
  window.setTimeout(() => {
    document.body.classList.remove('flowforge-layout-animating');
    getViewCommands().fitView();
  }, LAYOUT_ANIMATION_MS);
}

export function alignSelection(mode: AlignMode): void {
  const { nodes, selection, moveNodes } = useGraphStore.getState();
  const selected = nodes.filter((node) => selection.nodeIds.includes(node.id));
  if (selected.length < 2) {
    return;
  }
  const positions = computeAlignedPositions(selected, mode, getViewCommands().getNodeSizes());
  moveNodes(positions);
}

export function distributeSelection(axis: DistributeAxis): void {
  const { nodes, selection, moveNodes } = useGraphStore.getState();
  const selected = nodes.filter((node) => selection.nodeIds.includes(node.id));
  if (selected.length < 3) {
    return;
  }
  const positions = computeDistributedPositions(selected, axis, getViewCommands().getNodeSizes());
  moveNodes(positions);
}

/** Selects a node and moves the camera to it (used by search and connection lists). */
export function revealNode(nodeId: string): void {
  useGraphStore.getState().selectNode(nodeId);
  useUiStore.getState().setDetailsOpen(true);
  getViewCommands().focusNodes([nodeId]);
}

const ANNOUNCER_ID = 'flowforge-announcer';

/** Reads a short message to screen readers through the app's polite live region. */
export function announce(message: string): void {
  const region = document.getElementById(ANNOUNCER_ID);
  if (region) {
    region.textContent = message;
  }
}

/** Keyboard navigation: selects the nearest node in a direction and brings it into view. */
export function selectNodeInDirection(direction: NavDirection): void {
  const { nodes, edges, selection, selectNode } = useGraphStore.getState();
  const next = nearestNodeInDirection(
    nodes,
    selection.nodeIds[0] ?? null,
    direction,
    renderedSizeOf(),
  );
  if (!next) {
    announce(`Nothing further ${direction}.`);
    return;
  }
  selectNode(next.id);
  getViewCommands().focusNodes([next.id]);
  const outgoing = edges.filter((edge) => edge.source === next.id).length;
  const incoming = edges.filter((edge) => edge.target === next.id).length;
  const lane = laneForNode(next, nodes);
  announce(
    `${next.title}. ${next.oneLiner ? `${next.oneLiner}. ` : ''}${lane ? `In ${lane.title}. ` : ''}${incoming} incoming, ${outgoing} outgoing connections.`,
  );
}

export function revealEdge(edgeId: string): void {
  const edge = useGraphStore.getState().edges.find((candidate) => candidate.id === edgeId);
  if (!edge) {
    return;
  }
  useGraphStore.getState().selectEdge(edgeId);
  useUiStore.getState().setDetailsOpen(true);
  getViewCommands().focusNodes([edge.source, edge.target]);
}

/* ---------- Boards ---------- */

export async function createBoard(name: string): Promise<void> {
  try {
    const board = await api.createBoard({ name });
    navigateToBoard(board.id);
    toast.success(`Created “${board.name}”`);
  } catch (error) {
    toast.error('Could not create the sheet', { description: errorMessage(error) });
  }
}

export async function createBoardFromTemplate(template: ArchitectureTemplate): Promise<void> {
  try {
    const payload = template.build();
    const existingNames = new Set((await api.listBoards()).map((b) => b.name));
    let name = payload.name;
    let suffix = 2;
    while (existingNames.has(name)) {
      name = `${payload.name} (${suffix++})`;
    }
    const board = await api.createBoard({ ...payload, name });
    navigateToBoard(board.id);
    toast.success(`Created sheet from “${template.name}”`);
  } catch (error) {
    toast.error('Could not create sheet from template', { description: errorMessage(error) });
  }
}

export async function duplicateBoardById(boardId: string): Promise<void> {
  try {
    const copy = await api.duplicateBoard(boardId);
    navigateToBoard(copy.id);
    toast.success(`Duplicated as “${copy.name}”`);
  } catch (error) {
    toast.error('Could not duplicate sheet', { description: errorMessage(error) });
  }
}

export async function renameBoardById(boardId: string, name: string): Promise<void> {
  try {
    const board = await api.updateBoard(boardId, { name });
    if (useGraphStore.getState().boardId === boardId) {
      useGraphStore.getState().setBoardMeta({ name: board.name });
    }
    toast.success('Sheet renamed');
  } catch (error) {
    toast.error('Could not rename sheet', { description: errorMessage(error) });
  }
}

export async function deleteBoardById(boardId: string): Promise<void> {
  try {
    await api.deleteBoard(boardId);
    toast.success('Sheet deleted');
    if (useGraphStore.getState().boardId === boardId) {
      navigateHome();
    }
  } catch (error) {
    toast.error('Could not delete sheet', { description: errorMessage(error) });
  }
}

export async function renameBoard(name: string): Promise<void> {
  const { boardId, setBoardMeta } = useGraphStore.getState();
  if (!boardId) {
    return;
  }
  try {
    const board = await api.updateBoard(boardId, { name });
    setBoardMeta({ name: board.name });
    toast.success('Board renamed');
  } catch (error) {
    toast.error('Could not rename the board', { description: errorMessage(error) });
  }
}

export async function updateBoardDescription(description: string): Promise<void> {
  const { boardId, setBoardMeta } = useGraphStore.getState();
  if (!boardId) {
    return;
  }
  setBoardMeta({ description });
  try {
    await api.updateBoard(boardId, { description });
  } catch (error) {
    toast.error('Could not save the description', { description: errorMessage(error) });
  }
}

export async function deleteCurrentBoard(): Promise<void> {
  const { boardId, boardName } = useGraphStore.getState();
  if (!boardId) {
    return;
  }
  try {
    await api.deleteBoard(boardId);
    toast.success(`Deleted “${boardName}”`);
    navigateHome();
  } catch (error) {
    toast.error('Could not delete the board', { description: errorMessage(error) });
  }
}

export async function saveStories(stories: Story[]): Promise<boolean> {
  const { boardId, setStories } = useGraphStore.getState();
  if (!boardId) {
    return false;
  }
  try {
    const board = await api.updateBoard(boardId, { stories });
    setStories(board.stories);
    toast.success('Stories saved');
    return true;
  } catch (error) {
    toast.error('Could not save the stories', { description: errorMessage(error) });
    return false;
  }
}

/* ---------- Import / export / share ---------- */

export function exportBoardJson(): void {
  const state = useGraphStore.getState();
  const file = buildBoardExport({
    name: state.boardName,
    description: state.boardDescription,
    stories: state.stories,
    comments: state.comments,
    nodes: state.nodes,
    edges: state.edges,
  });
  downloadText(
    JSON.stringify(file, null, 2),
    `${slugify(state.boardName)}.flowforge.json`,
    'application/json',
  );
  toast.success('Sheet exported as JSON');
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
    toast.success(`Exported all ${boards.length} sheet${boards.length === 1 ? '' : 's'} as workbook`);
  } catch (error) {
    toast.error('Workbook export failed', { description: errorMessage(error) });
  }
}

export function exportBoardExcalidraw(): void {
  const state = useGraphStore.getState();
  const sketchMode = useUiStore.getState().sketchMode;
  const excalidraw = buildExcalidrawExport(
    { name: state.boardName, nodes: state.nodes, edges: state.edges },
    { roughness: sketchMode ? 2 : 1 },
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
  const xml = buildDrawioExport({
    name: state.boardName,
    nodes: state.nodes,
    edges: state.edges,
  });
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

export async function exportBoardHtml(): Promise<void> {
  const state = useGraphStore.getState();
  const diagramDataUrl = (await getViewCommands().capturePngDataUrl?.()) ?? null;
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
  );
  downloadText(html, `${slugify(state.boardName)}-report.html`, 'text/html;charset=utf-8');
  toast.success('Exported standalone interactive HTML report');
}

export async function exportBoardPdf(): Promise<void> {
  const state = useGraphStore.getState();
  const diagramDataUrl = (await getViewCommands().capturePngDataUrl?.()) ?? null;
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
    { autoPrint: true },
  );
  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    downloadText(html, `${slugify(state.boardName)}-print.html`, 'text/html;charset=utf-8');
    toast.info('Pop-up blocked — downloaded printable HTML instead (open and press Ctrl+P → Save as PDF).');
    return;
  }
  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
}

export function exportBoardMarkdown(): void {
  const state = useGraphStore.getState();
  const md = formatAnalysisMarkdown(state.boardName, state.nodes, state.edges);
  downloadText(md, `${slugify(state.boardName)}-report.md`, 'text/markdown;charset=utf-8');
  toast.success('Exported Markdown report');
}

export function exportBoardCsv(): void {
  const state = useGraphStore.getState();
  const csv = buildBoardCsv(state.nodes, state.edges);
  downloadText(csv, `${slugify(state.boardName)}-roles-io.csv`, 'text/csv;charset=utf-8');
  toast.success('Exported CSV spreadsheet');
}

export async function importBoardFile(file: File): Promise<void> {
  try {
    const text = await readFileAsText(file);
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.mmd') || lower.endsWith('.mermaid')) {
      const name = file.name.replace(/\.(mmd|mermaid)$/i, '') || 'Mermaid Diagram';
      openImportPreview([parseMermaidFlowchart(text, name)], file.name);
      return;
    }
    if (lower.endsWith('.drawio') || lower.endsWith('.xml')) {
      const name = file.name.replace(/\.(drawio|xml)$/i, '') || 'Draw.io Import';
      openImportPreview([parseDrawioXml(text, name)], file.name);
      return;
    }
    const baseName = file.name.replace(/\.[^.]+$/, '');
    if (lower.endsWith('.tf')) {
      openImportPreview([parseTerraform(text, baseName || 'Terraform')], file.name);
      return;
    }
    if (/\.(puml|plantuml|iuml)$/.test(lower)) {
      openImportPreview([parsePlantUml(text, baseName || 'PlantUML')], file.name);
      return;
    }
    if (lower.endsWith('.dsl')) {
      openImportPreview([parseStructurizr(text, baseName || 'Structurizr')], file.name);
      return;
    }
    importBoardText(text, file.name);
  } catch (error) {
    toast.error('Import failed', { description: errorMessage(error) });
  }
}

/** Shows parsed sheets in the Import Preview; nothing is created until the user confirms. */
export function openImportPreview(sheets: CreateBoardInput[], source: string): void {
  if (sheets.length === 0) {
    toast.info('Nothing to import.');
    return;
  }
  useUiStore.getState().setPendingImport({ sheets, source });
}

/**
 * Parses FlowForge sheet / workbook / Excalidraw JSON text and opens the Import Preview.
 * Returns false (with an error toast) when the text cannot be parsed.
 */
export function importBoardText(text: string, filename: string): boolean {
  try {
    openImportPreview(parseImportFile(text, filename), filename);
    return true;
  } catch (error) {
    toast.error('Import failed', { description: errorMessage(error) });
    return false;
  }
}

/** Creates the sheets waiting in the Import Preview and reports anything that was dropped. */
export async function confirmPendingImport(): Promise<boolean> {
  const pending = useUiStore.getState().pendingImport;
  if (!pending) {
    return false;
  }
  try {
    const existingNames = (await api.listBoards()).map((board) => board.name);
    const summaries = summarizeImport(pending.sheets, existingNames);
    let lastBoard = null;
    for (const [index, sheet] of pending.sheets.entries()) {
      lastBoard = await api.createBoard({ ...sheet, name: summaries[index].finalName });
    }
    useUiStore.getState().setPendingImport(null);
    if (lastBoard) {
      navigateToBoard(lastBoard.id);
    }
    const problems = summaries.map((summary) => summary.report).filter(hasDanglingReferences);
    const dropped = problems.reduce((sum, report) => sum + report.droppedEdges.length, 0);
    const title =
      pending.sheets.length === 1 && lastBoard
        ? `Imported “${lastBoard.name}”`
        : `Imported ${pending.sheets.length} sheets`;
    const counts =
      pending.sheets.length === 1 && lastBoard
        ? `${lastBoard.nodes.length} nodes, ${lastBoard.edges.length} connections`
        : '';
    if (problems.length > 0) {
      toast.warning(title, {
        description: [
          counts,
          dropped > 0 ? `${dropped} connection${dropped === 1 ? '' : 's'} dropped (missing nodes):` : '',
          formatDanglingReferences(problems),
        ]
          .filter(Boolean)
          .join('\n'),
        descriptionClassName: 'whitespace-pre-line',
        duration: 20000,
      });
    } else {
      toast.success(title, counts ? { description: counts } : undefined);
    }
    return true;
  } catch (error) {
    toast.error('Import failed', { description: errorMessage(error) });
    return false;
  }
}

/** Imports an AI agent's reply (or any pasted text) that contains a FlowForge JSON document. */
export function importPastedJson(text: string): boolean {
  let json: string;
  try {
    json = extractJsonText(text);
  } catch (error) {
    toast.error('Import failed', { description: errorMessage(error) });
    return false;
  }
  return importBoardText(json, 'Pasted JSON');
}

export function downloadImportJsonSchema(): void {
  downloadText(
    JSON.stringify(buildImportJsonSchema(), null, 2),
    IMPORT_JSON_SCHEMA_FILE_NAME,
    'application/schema+json',
  );
  toast.success('Downloaded flowforge.schema.json', {
    description: 'Validate agent-generated files against it before importing.',
  });
}

export async function exportImage(
  format: 'png' | 'svg',
  options?: PngExportOptions,
): Promise<void> {
  const commands = getViewCommands();
  try {
    if (format === 'png') {
      await commands.exportPng(options);
      return;
    }
    if (!commands.exportSvg) {
      toast.info('SVG export is available in the 2D view.');
      return;
    }
    await commands.exportSvg({ transparent: options?.transparent });
  } catch (error) {
    toast.error('Export failed', { description: errorMessage(error) });
  }
}

export async function copyCanvasPngToClipboard(): Promise<void> {
  try {
    const dataUrl = await getViewCommands().capturePngDataUrl?.();
    if (!dataUrl) {
      toast.error('Could not capture canvas PNG');
      return;
    }
    const blob = await (await fetch(dataUrl)).blob();
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      toast.success('Copied high-res PNG to clipboard — paste in Slack, Notion, or Docs!');
    } else {
      toast.info('Clipboard image copy is not supported in this browser — use Export PNG instead.');
    }
  } catch (error) {
    toast.error('Copy as PNG failed', { description: errorMessage(error) });
  }
}

export async function exportAllSheetsPdf(): Promise<void> {
  try {
    const boards = await api.listFullBoards();
    const sections = boards
      .map(
        (b, i) => `
      <div class="${i > 0 ? 'page-break' : ''}">
        <h1>${i + 1}. ${b.name}</h1>
        ${b.description ? `<p>${b.description}</p>` : ''}
        <p><strong>${b.nodes.length}</strong> components · <strong>${b.edges.length}</strong> connections</p>
        <ul>
          ${b.nodes.map((n) => `<li><strong>${n.title}</strong>${n.oneLiner ? ` — ${n.oneLiner}` : ''}</li>`).join('')}
        </ul>
      </div>`,
      )
      .join('\n');

    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>FlowForge Multi-Sheet Workbook</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; padding: 32px; color: #0f172a; line-height: 1.5; }
  h1 { border-bottom: 2px solid #e2e8f0; padding-bottom: 8px; }
  .page-break { page-break-before: always; margin-top: 32px; }
</style></head><body>${sections}
<script>window.addEventListener("load", function(){ setTimeout(function(){ window.print(); }, 200); });</script>
</body></html>`;

    const win = window.open('', '_blank');
    if (!win) {
      downloadText(html, 'flowforge-all-sheets-print.html', 'text/html;charset=utf-8');
      toast.info('Downloaded multi-sheet printable HTML (open and press Ctrl+P → Save as PDF).');
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
  } catch (error) {
    toast.error('Multi-sheet PDF export failed', { description: errorMessage(error) });
  }
}

export async function recordWalkthroughVideo(): Promise<void> {
  if (!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === 'undefined') {
    toast.error('Screen/tab recording is not supported in this browser.');
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: 30 },
      audio: false,
    });
    const chunks: BlobPart[] = [];
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(chunks, { type: 'video/webm' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${slugify(useGraphStore.getState().boardName)}-walkthrough.webm`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Walkthrough video saved (.webm)');
    };
    stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (recorder.state !== 'inactive') recorder.stop();
    });
    recorder.start();
    toast.info('Recording walkthrough… Click "Stop sharing" in your browser bar to save the .webm video.');
  } catch {
    toast.info('Recording cancelled.');
  }
}

export async function copyShareLink(): Promise<void> {
  const state = useGraphStore.getState();
  if (!state.boardId) {
    return;
  }
  let url: string;
  if (isLocalStorageMode()) {
    const summary = (await api.listBoards()).find((board) => board.id === state.boardId);
    url = await buildCompressedShareUrl({
      name: state.boardName,
      description: state.boardDescription,
      tabColor: summary?.tabColor ?? null,
      folder: summary?.folder ?? null,
      stories: state.stories,
      comments: state.comments,
      freehandStrokes: state.freehandStrokes,
      customNodeTypes: state.customNodeTypes,
      customEdgeTypes: state.customEdgeTypes,
      healthRules: state.healthRules,
      nodes: state.nodes.map(({ boardId: _b, updatedAt: _u, ...rest }) => rest),
      edges: state.edges.map(({ boardId: _b, updatedAt: _u, ...rest }) => rest),
    });
  } else {
    url = `${window.location.origin}${buildBoardUrl(state.boardId, true)}`;
  }
  try {
    await navigator.clipboard.writeText(url);
    toast.success(
      isLocalStorageMode()
        ? 'Shareable link copied (contains the full diagram)'
        : 'View-only link copied',
      { description: url.slice(0, 90) + (url.length > 90 ? '…' : '') },
    );
  } catch {
    toast.info('Copy this share link', { description: url.slice(0, 120), duration: 10000 });
  }
}

/* ---------- AI agent instructions (Platform Guide) ---------- */

export function downloadAgentInstructions(extension: 'md' | 'txt'): void {
  const mimeType = extension === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8';
  downloadText(buildAgentInstructionsMarkdown(), `${AGENT_INSTRUCTIONS_FILE_BASENAME}.${extension}`, mimeType);
  toast.success('Downloaded AI agent instructions', {
    description: 'Give it to your AI agent, then import the file it returns.',
  });
}

export async function copyAgentInstructions(): Promise<void> {
  try {
    await navigator.clipboard.writeText(buildAgentInstructionsMarkdown());
    toast.success('AI agent instructions copied — paste them into your AI agent');
  } catch (error) {
    toast.error('Could not copy to clipboard — use Download instead', {
      description: errorMessage(error),
    });
  }
}

export function downloadAgentExampleWorkbook(): void {
  downloadText(
    JSON.stringify(buildAgentExampleWorkbook(), null, 2),
    AGENT_EXAMPLE_FILE_NAME,
    'application/json',
  );
  toast.success('Downloaded example workbook', {
    description: 'Import it via Export → Import to see every supported feature.',
  });
}

/* ---------- Sheet custom types & health rules ---------- */

/**
 * Saves the sheet's custom node / connection types and re-applies them to the nodes and
 * edges that use them (colour, icon, base category); elements of deleted types are detached.
 */
export async function saveCustomTypes(
  nodeTypes: CustomNodeType[],
  edgeTypes: CustomEdgeType[],
): Promise<boolean> {
  const state = useGraphStore.getState();
  if (!state.boardId) return false;
  try {
    const board = await api.updateBoard(state.boardId, {
      customNodeTypes: nodeTypes,
      customEdgeTypes: edgeTypes,
    });
    const graph = useGraphStore.getState();
    graph.setCustomTypes({
      nodeTypes: board.customNodeTypes ?? nodeTypes,
      edgeTypes: board.customEdgeTypes ?? edgeTypes,
    });
    const patches = syncElementsToTypes(graph.nodes, graph.edges, nodeTypes, edgeTypes);
    for (const { id, patch } of patches.nodes) graph.updateNode(id, patch, 'custom-types');
    for (const { id, patch } of patches.edges) graph.updateEdge(id, patch, 'custom-types');
    return true;
  } catch (error) {
    toast.error('Could not save custom types', { description: errorMessage(error) });
    return false;
  }
}

/** Adds this sheet's custom types to every other sheet (existing ids there are kept). */
export async function copyCustomTypesToAllSheets(): Promise<void> {
  const { boardId, customNodeTypes, customEdgeTypes } = useGraphStore.getState();
  if (!boardId) return;
  try {
    const boards = (await api.listFullBoards()).filter((board) => board.id !== boardId);
    for (const board of boards) {
      await api.updateBoard(board.id, {
        customNodeTypes: mergeTypes(board.customNodeTypes ?? [], customNodeTypes),
        customEdgeTypes: mergeTypes(board.customEdgeTypes ?? [], customEdgeTypes),
      });
    }
    toast.success(`Custom types copied to ${boards.length} other sheet${boards.length === 1 ? '' : 's'}`);
  } catch (error) {
    toast.error('Could not copy custom types', { description: errorMessage(error) });
  }
}

/** Merges another sheet's custom types into this sheet. */
export async function importCustomTypesFromSheet(sourceBoardId: string): Promise<void> {
  try {
    const source = await api.getBoard(sourceBoardId);
    const { customNodeTypes, customEdgeTypes } = useGraphStore.getState();
    const ok = await saveCustomTypes(
      mergeTypes(customNodeTypes, source.customNodeTypes ?? []),
      mergeTypes(customEdgeTypes, source.customEdgeTypes ?? []),
    );
    if (ok) toast.success(`Added custom types from “${source.name}”`);
  } catch (error) {
    toast.error('Could not load custom types', { description: errorMessage(error) });
  }
}

export async function saveHealthRules(rules: HealthRule[]): Promise<boolean> {
  const { boardId } = useGraphStore.getState();
  if (!boardId) return false;
  try {
    const board = await api.updateBoard(boardId, { healthRules: rules });
    useGraphStore.getState().setHealthRules(board.healthRules ?? rules);
    return true;
  } catch (error) {
    toast.error('Could not save health rules', { description: errorMessage(error) });
    return false;
  }
}

/* ---------- Comments (available to editors, viewers & reviewers) ---------- */

export async function addBoardComment(input: CreateCommentInput): Promise<boolean> {
  const { boardId, setComments } = useGraphStore.getState();
  if (!boardId) {
    return false;
  }
  try {
    const created = await api.addComment(boardId, input);
    setComments([...useGraphStore.getState().comments, created]);
    toast.success('Comment added');
    return true;
  } catch (error) {
    toast.error('Could not add comment', { description: errorMessage(error) });
    return false;
  }
}

export async function toggleResolveComment(commentId: string, resolved: boolean): Promise<void> {
  const { boardId, setComments } = useGraphStore.getState();
  if (!boardId) {
    return;
  }
  try {
    const updated = await api.updateComment(boardId, commentId, { resolved });
    setComments(
      useGraphStore.getState().comments.map((c) => (c.id === commentId ? updated : c)),
    );
  } catch (error) {
    toast.error('Could not update comment', { description: errorMessage(error) });
  }
}

export async function deleteBoardComment(commentId: string): Promise<void> {
  const { boardId, setComments } = useGraphStore.getState();
  if (!boardId) {
    return;
  }
  try {
    await api.deleteComment(boardId, commentId);
    setComments(useGraphStore.getState().comments.filter((c) => c.id !== commentId));
    toast.success('Comment deleted');
  } catch (error) {
    toast.error('Could not delete comment', { description: errorMessage(error) });
  }
}

/* ---------- Presentation ---------- */

export function startPresentation(storyId?: string): void {
  const { stories } = useGraphStore.getState();
  const story = storyId ? stories.find((candidate) => candidate.id === storyId) : stories[0];
  if (!story || story.steps.length === 0) {
    useUiStore.getState().setStoryEditorOpen(true);
    toast.info('Add a story with at least one step to start presenting.');
    return;
  }
  useGraphStore.getState().clearSelection();
  useUiStore.getState().startPresentation(story.id);
  document.documentElement.requestFullscreen?.().catch(() => {
    // Fullscreen can be refused (e.g. inside an iframe); presenting still works.
  });
}

export function startCyclePreview(preset: PreviewCyclePreset, startNodeId?: string): void {
  const { nodes, edges } = useGraphStore.getState();
  const story = buildCyclePreviewStory(nodes, edges, preset, startNodeId);
  if (story.steps.length === 0) {
    toast.info('No matching roles or connections found for this cycle yet.');
    return;
  }
  useGraphStore.getState().clearSelection();
  useUiStore.getState().startPresentation(story.id, story);
  document.documentElement.requestFullscreen?.().catch(() => {
    // Fullscreen can be refused; presenting still works.
  });
}

export function stopPresentation(): void {
  useUiStore.getState().stopPresentation();
  if (document.fullscreenElement) {
    void document.exitFullscreen().catch(() => undefined);
  }
}

/** Saves the generated cycle preview being presented as a new, editable story and opens the editor. */
export async function savePreviewAsStory(): Promise<boolean> {
  const customStory = useUiStore.getState().presentation?.customStory;
  if (!customStory) {
    return false;
  }
  const { stories } = useGraphStore.getState();
  const story: Story = {
    id: createId(),
    name: customStory.name.slice(0, 200),
    steps: customStory.steps.map((step) => ({ ...step, id: createId() })),
  };
  const saved = await saveStories([...stories, story]);
  if (saved) {
    stopPresentation();
    useUiStore.getState().setStoryEditorOpen(true);
  }
  return saved;
}
