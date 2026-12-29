/** Masters (reusable linked components): create, select, reset and detach instances. */
import type { RoleNode } from '@flowforge/shared';
import { toast } from 'sonner';

import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import { instancesOf, masterPatch, resolveMasterId } from '../masters';
import { getViewCommands } from '../viewCommands';
import { renderedSizeOf } from './editing';

/** Space between a master (or the last instance) and a new instance placed to its right. */
const INSTANCE_GAP = 48;

function findNode(nodeId: string): RoleNode | undefined {
  return useGraphStore.getState().nodes.find((node) => node.id === nodeId);
}

function label(node: RoleNode): string {
  return node.title || 'Untitled';
}

/**
 * Adds a linked copy (instance) of `masterId` to the right of it and selects it. When `masterId`
 * is itself an instance, the copy links to the same master, so links never chain. Returns the new
 * node id, or null when nothing was added.
 */
export function createInstance(masterId: string): string | null {
  const graph = useGraphStore.getState();
  const master = findNode(resolveMasterId(graph.nodes, masterId));
  if (!master) {
    toast.error('Could not create an instance — the master is no longer on this sheet.');
    return null;
  }
  const size = renderedSizeOf()(master);
  // insertElements assigns the real id, sheet and timestamp.
  const ids = graph.insertElements(
    [
      {
        ...structuredClone(master),
        id: 'instance',
        position: {
          x: Math.round(master.position.x + size.width + INSTANCE_GAP),
          y: master.position.y,
        },
        masterId: master.id,
        locked: false,
        hidden: false,
        groupId: null,
        modelId: null,
        reactions: {},
        reactors: {},
        createdBy: useUiStore.getState().userName,
      },
    ],
    [],
  );
  return ids[0] ?? null;
}

/**
 * Turns a node into a master by giving it its first instance. Nothing is stored on the master:
 * a node is a master while instances point at it.
 */
export function makeMaster(nodeId: string): void {
  const graph = useGraphStore.getState();
  const master = findNode(resolveMasterId(graph.nodes, nodeId));
  if (!master) return;
  const hadInstances = instancesOf(graph.nodes, master.id).length > 0;
  if (createInstance(master.id) === null) return;
  if (hadInstances) {
    toast.success(`Added another instance of “${label(master)}”`);
    return;
  }
  toast.success(`“${label(master)}” is now a master`, {
    description:
      'Its look and text are mirrored by its instances. Edit the master to update them all.',
  });
}

/** Unlinks an instance from its master; it keeps its current look. */
export function detachInstance(nodeId: string): void {
  const node = findNode(nodeId);
  if (!node?.masterId) return;
  if (node.locked) {
    toast.info('Unlock the item before detaching it from its master.');
    return;
  }
  useGraphStore.getState().updateNode(nodeId, { masterId: null });
  toast(`Detached “${label(node)}” from its master`, {
    action: { label: 'Undo', onClick: () => useGraphStore.getState().undo() },
  });
}

/** Selects every instance of a master (or of the master of the given instance). */
export function selectInstances(nodeId: string): void {
  const graph = useGraphStore.getState();
  const masterId = resolveMasterId(graph.nodes, nodeId);
  const instanceIds = instancesOf(graph.nodes, masterId).map((node) => node.id);
  if (instanceIds.length === 0) {
    toast.info('This item has no instances on this sheet.');
    return;
  }
  graph.setSelection({ nodeIds: instanceIds, edgeIds: [] });
  getViewCommands().focusNodes(instanceIds);
  toast(`Selected ${instanceIds.length} instance${instanceIds.length === 1 ? '' : 's'}`);
}

/** Re-applies the master's look and text to an instance (undoing local changes to them). */
export function resetInstance(nodeId: string): void {
  const node = findNode(nodeId);
  if (!node?.masterId) return;
  const master = findNode(node.masterId);
  if (!master) {
    toast.error('The master of this item is no longer on this sheet.');
    return;
  }
  if (node.locked) {
    toast.info('Unlock the item before resetting it to its master.');
    return;
  }
  const patch = masterPatch(master, node);
  if (Object.keys(patch).length === 0) {
    toast.info('Already matches its master.');
    return;
  }
  useGraphStore.getState().updateNode(nodeId, patch);
}
