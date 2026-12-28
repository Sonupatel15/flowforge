import { Duplex } from 'node:stream';
import tls from 'node:tls';

import type { OpenTlsSocket } from '@flowforge/backend';

/** TLS socket for the shared SMTP client, as Web Streams (what Cloudflare's connect() returns). */
export const openNodeTlsSocket: OpenTlsSocket = (host, port) =>
  new Promise((resolve, reject) => {
    const socket = tls.connect({ host, port, servername: host }, () => {
      socket.off('error', reject);
      const { readable, writable } = Duplex.toWeb(socket);
      resolve({
        readable: readable as ReadableStream<Uint8Array>,
        writable: writable as WritableStream<Uint8Array>,
        close: () => {
          socket.end();
        },
      });
    });
    socket.once('error', reject);
  });
