/** Importing files, pasted text and scenes embedded in PNG/SVG, with the import preview. */
import type { Board, CreateBoardInput } from '@flowforge/shared';
import { DEFAULT_NODE_ICON } from '@flowforge/shared';
import { toast } from 'sonner';

import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import { api } from '../api';
import {
  extractJsonText,
  formatDanglingReferences,
  hasDanglingReferences,
  parseImportFile,
  summarizeImport,
} from '../boardFile';
import { downloadText, readFileAsText } from '../download';
import { useLinkedFileStore } from '../fileAccess';
import { parsePlantUml, parseStructurizr, parseTerraform } from '../iacImport';
import { buildImportJsonSchema, IMPORT_JSON_SCHEMA_FILE_NAME } from '../importJsonSchema';
import { type ImportLayoutChoice, prepareImportedSheet } from '../importLayout';
import { parseDrawioXml } from '../infraImport';
import { remapLinkedBoards, resolveNameLinks } from '../linkedSheets';
import { parseMermaidFlowchart } from '../mermaidInterop';
import { navigateToBoard } from '../router';
import { defaultZIndexForShape } from '../utils';
import { getViewCommands } from '../viewCommands';
import { renderedSizeOf } from './editing';
import { errorMessage } from './shared';

export const DIAGRAM_FILE_PATTERN =
  /\.(json|excalidraw|drawio|xml|mmd|mermaid|tf|puml|plantuml|iuml|dsl)$/i;

/** True for images that may carry an embedded FlowForge scene (exported PNG / SVG). */
export function mayContainScene(file: File): boolean {
  return (
    /\.(png|svg)$/i.test(file.name) || file.type === 'image/png' || file.type === 'image/svg+xml'
  );
}

/** Opens the Import Preview for a PNG / SVG exported with embedded diagram data; false if none. */
export async function importSceneFromImage(file: File): Promise<boolean> {
  try {
    const { extractSceneFromFile } = await import('../sceneEmbed');
    const json = await extractSceneFromFile(file);
    if (!json) return false;
    return importBoardText(json, file.name.replace(/\.(png|svg)$/i, '.flowforge.json'));
  } catch (error) {
    toast.error('Could not read the diagram inside this image', {
      description: errorMessage(error),
    });
    return true;
  }
}

export async function importBoardFile(file: File): Promise<void> {
  try {
    if (mayContainScene(file)) {
      if (!(await importSceneFromImage(file))) {
        toast.info('This image has no embedded FlowForge diagram.', {
          description:
            'Export with “Embed editable diagram data” on, or drop the image on the canvas to place it as a picture.',
        });
      }
      return;
    }
    const text = await readFileAsText(file);
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.mmd') || lower.endsWith('.mermaid')) {
      const name = file.name.replace(/\.(mmd|mermaid)$/i, '') || 'Mermaid Diagram';
      openImportPreview([parseMermaidFlowchart(text, name)], file.name, file.size);
      return;
    }
    if (lower.endsWith('.drawio') || lower.endsWith('.xml')) {
      const name = file.name.replace(/\.(drawio|xml)$/i, '') || 'Draw.io Import';
      openImportPreview([parseDrawioXml(text, name)], file.name, file.size);
      return;
    }
    const baseName = file.name.replace(/\.[^.]+$/, '');
    if (lower.endsWith('.tf')) {
      openImportPreview([parseTerraform(text, baseName || 'Terraform')], file.name, file.size);
      return;
    }
    if (/\.(puml|plantuml|iuml)$/.test(lower)) {
      openImportPreview([parsePlantUml(text, baseName || 'PlantUML')], file.name, file.size);
      return;
    }
    if (lower.endsWith('.dsl')) {
      openImportPreview([parseStructurizr(text, baseName || 'Structurizr')], file.name, file.size);
      return;
    }
    importBoardText(text, file.name);
  } catch (error) {
    toast.error('Import failed', { description: errorMessage(error) });
  }
}

/** Shows parsed sheets in the Import Preview; nothing is created until the user confirms. */
export function openImportPreview(
  sheets: CreateBoardInput[],
  source: string,
  bytes?: number,
): void {
  if (sheets.length === 0) {
    toast.info('Nothing to import.');
    return;
  }
  useUiStore.getState().setPendingImport({ sheets, source, bytes });
}

/**
 * Parses FlowForge sheet / workbook / Excalidraw JSON text and opens the Import Preview.
 * Returns false (with an error toast) when the text cannot be parsed.
 */
export function importBoardText(text: string, filename: string): boolean {
  try {
    openImportPreview(
      parseImportFile(text, filename),
      filename,
      new TextEncoder().encode(text).length,
    );
    return true;
  } catch (error) {
    toast.error('Import failed', { description: errorMessage(error) });
    return false;
  }
}

export interface ConfirmImportOptions {
  layout: ImportLayoutChoice;
  fitContainers: boolean;
  /** `merge` adds the first sheet's content into the open sheet instead of creating sheets. */
  mode: 'new' | 'merge';
}

export const DEFAULT_CONFIRM_OPTIONS: ConfirmImportOptions = {
  layout: 'keep',
  fitContainers: false,
  mode: 'new',
};

/** Adds an imported sheet's nodes and connections into the open sheet, to the right of its content. */
function mergeIntoCurrentSheet(sheet: CreateBoardInput): number {
  const graph = useGraphStore.getState();
  const userName = useUiStore.getState().userName;
  const incoming = sheet.nodes ?? [];
  if (incoming.length === 0) return 0;
  const sizeOf = renderedSizeOf();
  const existingRight = graph.nodes.length
    ? Math.max(...graph.nodes.map((node) => node.position.x + sizeOf(node).width))
    : 0;
  const existingTop = graph.nodes.length
    ? Math.min(...graph.nodes.map((node) => node.position.y))
    : 0;
  const minX = Math.min(...incoming.map((node) => node.position?.x ?? 0));
  const minY = Math.min(...incoming.map((node) => node.position?.y ?? 0));
  const dx = graph.nodes.length ? existingRight + 160 - minX : -minX;
  const dy = graph.nodes.length ? existingTop - minY : -minY;
  const nodes = incoming.map((node) => {
    const position = node.position ?? { x: 0, y: 0 };
    const shape = node.shape ?? 'card';
    return {
      title: node.title,
      oneLiner: node.oneLiner ?? '',
      description: node.description ?? '',
      inputs: node.inputs ?? [],
      outputs: node.outputs ?? [],
      metrics: node.metrics ?? [],
      outcome: node.outcome ?? '',
      category: node.category ?? 'custom',
      color: node.color ?? null,
      icon: node.icon ?? DEFAULT_NODE_ICON,
      tags: node.tags ?? [],
      shape,
      width: node.width ?? null,
      height: node.height ?? null,
      fillStyle: node.fillStyle ?? 'solid',
      strokeStyle: node.strokeStyle ?? 'solid',
      strokeWidth: node.strokeWidth ?? 1,
      opacity: node.opacity ?? 100,
      fontFamily: node.fontFamily ?? 'sans',
      fontSize: node.fontSize ?? 'md',
      textAlign: node.textAlign ?? 'left',
      zIndex: node.zIndex ?? defaultZIndexForShape(shape),
      locked: false,
      groupId: node.groupId ?? null,
      imageUrl: node.imageUrl ?? null,
      codeLang: node.codeLang ?? null,
      tableColumns: node.tableColumns ?? [],
      reactions: {},
      reactors: {},
      sysMeta: node.sysMeta ?? null,
      customType: node.customType ?? null,
      linkedBoardId: node.linkedBoardId ?? null,
      id: node.id,
      position: { x: Math.round(position.x + dx), y: Math.round(position.y + dy) },
      createdBy: userName,
    };
  });
  const edges = (sheet.edges ?? []).map((edge, index) => ({
    id: edge.id ?? `merge-edge-${index}`,
    source: edge.source,
    target: edge.target,
    label: edge.label ?? '',
    whatFlows: edge.whatFlows ?? '',
    description: edge.description ?? '',
    outcome: edge.outcome ?? '',
    type: edge.type ?? 'custom',
    direction: edge.direction ?? 'one-way',
    style: edge.style ?? 'solid',
    color: edge.color ?? null,
    controlPoint: null,
    sourceAnchor: edge.sourceAnchor ?? null,
    targetAnchor: edge.targetAnchor ?? null,
    routing: edge.routing ?? null,
    waypoints: null,
    customType: edge.customType ?? null,
    createdBy: userName,
  }));
  const ids = graph.insertElements(nodes, edges);
  getViewCommands().focusNodes(ids);
  return ids.length;
}

/** Creates the sheets waiting in the Import Preview and reports anything that was dropped. */
/** Turns `name:` drill-down links in freshly imported sheets into real sheet ids. */
async function linkImportedSheets(created: Board[]): Promise<void> {
  if (
    !created.some((board) => board.nodes.some((node) => node.linkedBoardId?.startsWith('name:')))
  ) {
    return;
  }
  try {
    const updates = resolveNameLinks(created, await api.listBoards());
    for (const update of updates) {
      await api.updateNode(update.nodeId, { linkedBoardId: update.linkedBoardId });
    }
  } catch (error) {
    // Links by name still open the right sheet; only the id upgrade failed.
    console.warn('FlowForge: could not resolve drill-down links after import.', error);
  }
}

export async function confirmPendingImport(
  options: ConfirmImportOptions = DEFAULT_CONFIRM_OPTIONS,
): Promise<boolean> {
  const pending = useUiStore.getState().pendingImport;
  if (!pending) {
    return false;
  }
  const pendingHandle = useLinkedFileStore.getState().pendingHandle;
  try {
    const prepared = pending.sheets.map((sheet) =>
      prepareImportedSheet(sheet, { layout: options.layout, fitContainers: options.fitContainers }),
    );
    if (options.mode === 'merge') {
      const count = mergeIntoCurrentSheet(prepared[0]);
      useUiStore.getState().setPendingImport(null);
      useLinkedFileStore.getState().setPendingHandle(null);
      toast.success(`Added ${count} item${count === 1 ? '' : 's'} to this sheet`, {
        action: { label: 'Undo', onClick: () => useGraphStore.getState().undo() },
      });
      return true;
    }
    const existingNames = (await api.listBoards()).map((board) => board.name);
    const summaries = summarizeImport(prepared, existingNames);
    const sheets = remapLinkedBoards(
      prepared,
      summaries.map((summary) => summary.finalName),
    );
    let lastBoard = null;
    const createdBoards: Board[] = [];
    for (const [index, sheet] of sheets.entries()) {
      const { id: _originalId, ...input } = sheet;
      lastBoard = await api.createBoard({ ...input, name: summaries[index].finalName });
      createdBoards.push(lastBoard);
    }
    await linkImportedSheets(createdBoards);
    useUiStore.getState().setPendingImport(null);
    if (lastBoard) {
      if (pendingHandle && sheets.length === 1) {
        useLinkedFileStore.getState().link(lastBoard.id, pendingHandle);
      }
      useLinkedFileStore.getState().setPendingHandle(null);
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
          dropped > 0
            ? `${dropped} connection${dropped === 1 ? '' : 's'} dropped (missing nodes):`
            : '',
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
