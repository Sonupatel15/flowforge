import { type BoardEventBus, MemoryEventHub } from '@flowforge/backend';
import type { BoardEvent, PresenceMessage } from '@flowforge/shared';

const ROOM_ORIGIN = 'https://board-room';

/**
 * One Durable Object per sheet holds that sheet's live-update connections, so a change saved
 * through any Worker instance reaches everyone who has the sheet open.
 */
export class BoardRoom implements DurableObject {
  private readonly hub = new MemoryEventHub();

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const boardId = url.searchParams.get('board') ?? '';
    switch (url.pathname) {
      case '/connect':
        return this.hub.connect(boardId);
      case '/publish':
        this.hub.publish((await request.json()) as BoardEvent);
        return new Response(null, { status: 204 });
      case '/presence':
        this.hub.publishPresence((await request.json()) as PresenceMessage);
        return new Response(null, { status: 204 });
      default:
        return new Response('Not found', { status: 404 });
    }
  }
}

/** BoardEventBus that forwards to the sheet's BoardRoom. */
export class DurableObjectEventBus implements BoardEventBus {
  private readonly rooms: DurableObjectNamespace;

  constructor(rooms: DurableObjectNamespace) {
    this.rooms = rooms;
  }

  private room(boardId: string): DurableObjectStub {
    return this.rooms.get(this.rooms.idFromName(boardId));
  }

  private url(path: string, boardId: string): string {
    return `${ROOM_ORIGIN}${path}?board=${encodeURIComponent(boardId)}`;
  }

  connect(boardId: string): Promise<Response> {
    return this.room(boardId).fetch(this.url('/connect', boardId));
  }

  async publish(event: BoardEvent): Promise<void> {
    await this.room(event.boardId).fetch(this.url('/publish', event.boardId), {
      method: 'POST',
      body: JSON.stringify(event),
    });
  }

  async publishPresence(message: PresenceMessage): Promise<void> {
    await this.room(message.boardId).fetch(this.url('/presence', message.boardId), {
      method: 'POST',
      body: JSON.stringify(message),
    });
  }
}
