import type { BoardEvent, PresenceMessage } from '@flowforge/shared';

const HEARTBEAT_MS = 25_000;
const encoder = new TextEncoder();

/**
 * Live updates for open sheets (Server-Sent Events). Node keeps them in this process
 * (MemoryEventHub); Cloudflare routes each sheet to one Durable Object that runs a MemoryEventHub,
 * so every Worker instance reaches the same listeners.
 */
export interface BoardEventBus {
  /** Opens the SSE stream for a sheet. */
  connect(boardId: string): Response | Promise<Response>;
  publish(event: BoardEvent): void | Promise<void>;
  /** Live cursors / viewports: sent as a named `presence` event, never stored. */
  publishPresence(message: PresenceMessage): void | Promise<void>;
}

type Client = ReadableStreamDefaultController<Uint8Array>;

/** Keeps open SSE connections per sheet in memory and broadcasts to them. */
export class MemoryEventHub implements BoardEventBus {
  private readonly clients = new Map<string, Set<Client>>();

  connect(boardId: string): Response {
    let controller: Client | null = null;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    const stream = new ReadableStream<Uint8Array>({
      start: (ctrl) => {
        controller = ctrl;
        const boardClients = this.clients.get(boardId) ?? new Set<Client>();
        boardClients.add(ctrl);
        this.clients.set(boardId, boardClients);
        ctrl.enqueue(encoder.encode('retry: 3000\n\n'));
        heartbeat = setInterval(() => this.write(boardId, ctrl, ': ping\n\n'), HEARTBEAT_MS);
      },
      // Called when the browser disconnects.
      cancel: () => {
        if (heartbeat !== undefined) {
          clearInterval(heartbeat);
        }
        if (controller) {
          this.remove(boardId, controller);
        }
      },
    });
    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  }

  publish(event: BoardEvent): void {
    this.broadcast(event.boardId, `data: ${JSON.stringify(event)}\n\n`);
  }

  publishPresence(message: PresenceMessage): void {
    this.broadcast(message.boardId, `event: presence\ndata: ${JSON.stringify(message)}\n\n`);
  }

  connectionCount(boardId: string): number {
    return this.clients.get(boardId)?.size ?? 0;
  }

  private broadcast(boardId: string, payload: string): void {
    for (const client of [...(this.clients.get(boardId) ?? [])]) {
      this.write(boardId, client, payload);
    }
  }

  private write(boardId: string, client: Client, payload: string): void {
    try {
      client.enqueue(encoder.encode(payload));
    } catch {
      // The stream is already closed; forget it.
      this.remove(boardId, client);
    }
  }

  private remove(boardId: string, client: Client): void {
    const boardClients = this.clients.get(boardId);
    if (!boardClients) {
      return;
    }
    boardClients.delete(client);
    if (boardClients.size === 0) {
      this.clients.delete(boardId);
    }
  }
}
