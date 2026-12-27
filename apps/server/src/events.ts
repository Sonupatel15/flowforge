import type { BoardEvent, PresenceMessage } from '@flowforge/shared';
import type { Response } from 'express';

const HEARTBEAT_MS = 25_000;

/** Keeps open Server-Sent-Event connections per board and broadcasts change notifications. */
export class EventHub {
  private readonly clients = new Map<string, Set<Response>>();

  subscribe(boardId: string, res: Response): () => void {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 3000\n\n');

    const boardClients = this.clients.get(boardId) ?? new Set<Response>();
    boardClients.add(res);
    this.clients.set(boardId, boardClients);

    const heartbeat = setInterval(() => {
      res.write(': ping\n\n');
    }, HEARTBEAT_MS);

    return () => {
      clearInterval(heartbeat);
      boardClients.delete(res);
      if (boardClients.size === 0) {
        this.clients.delete(boardId);
      }
    };
  }

  publish(event: BoardEvent): void {
    const boardClients = this.clients.get(event.boardId);
    if (!boardClients) {
      return;
    }
    const payload = `data: ${JSON.stringify(event)}\n\n`;
    for (const client of boardClients) {
      client.write(payload);
    }
  }

  /**
   * Relays live presence (cursors, viewports) to everyone on the board. It is sent as a named
   * `presence` SSE event so listeners of plain board-change messages never see it; nothing is stored.
   */
  publishPresence(message: PresenceMessage): void {
    const boardClients = this.clients.get(message.boardId);
    if (!boardClients) {
      return;
    }
    const payload = `event: presence\ndata: ${JSON.stringify(message)}\n\n`;
    for (const client of boardClients) {
      client.write(payload);
    }
  }

  connectionCount(boardId: string): number {
    return this.clients.get(boardId)?.size ?? 0;
  }
}
