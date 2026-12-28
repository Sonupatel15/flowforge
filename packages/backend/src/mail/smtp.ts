/**
 * Minimal SMTP client (implicit TLS, AUTH LOGIN) over Web Streams. The platform supplies the TLS
 * socket — `cloudflare:sockets` on Workers, `node:tls` on Node — so the protocol code is shared.
 * Enough for transactional mail through Gmail / Google Workspace app passwords (smtp.gmail.com:465).
 */

export interface TlsSocket {
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
  close(): Promise<void> | void;
}

export type OpenTlsSocket = (host: string, port: number) => Promise<TlsSocket>;

export interface SmtpCredentials {
  host: string;
  port: number;
  username: string;
  password: string;
}

export interface MailAddress {
  email: string;
  name?: string;
}

export interface MailMessage {
  from: MailAddress;
  to: string;
  subject: string;
  text: string;
  html: string;
}

const COMMAND_TIMEOUT_MS = 15_000;
const encoder = new TextEncoder();

function base64Utf8(value: string): string {
  let binary = '';
  for (const byte of encoder.encode(value)) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

/** RFC 2047 encoded-word, so names and subjects may contain any character. */
function encodeHeader(value: string): string {
  return /^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${base64Utf8(value)}?=`;
}

function formatAddress(address: MailAddress): string {
  if (!address.name) {
    return `<${address.email}>`;
  }
  const name = encodeHeader(address.name);
  const quoted = name.startsWith('=?') ? name : `"${name.replace(/["\\]/g, '')}"`;
  return `${quoted} <${address.email}>`;
}

function wrapBase64(value: string): string {
  return base64Utf8(value).replace(/.{1,76}/g, '$&\r\n');
}

function assertHeaderSafe(value: string): void {
  if (/[\r\n]/.test(value)) {
    throw new Error('Mail header values must not contain line breaks.');
  }
}

/** Builds a multipart/alternative (plain text + HTML) message. */
export function buildMimeMessage(message: MailMessage, now = new Date()): string {
  for (const value of [message.from.email, message.from.name ?? '', message.to, message.subject]) {
    assertHeaderSafe(value);
  }
  const boundary = `ff-${crypto.randomUUID()}`;
  const domain = message.from.email.split('@')[1] ?? 'localhost';
  return [
    `From: ${formatAddress(message.from)}`,
    `To: <${message.to}>`,
    `Subject: ${encodeHeader(message.subject)}`,
    `Date: ${now.toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@${domain}>`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(message.text),
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(message.html),
    `--${boundary}--`,
    '',
  ].join('\r\n');
}

class SmtpConnection {
  private readonly reader: ReadableStreamDefaultReader<Uint8Array>;
  private readonly writer: WritableStreamDefaultWriter<Uint8Array>;
  private readonly decoder = new TextDecoder();
  private buffer = '';

  constructor(socket: TlsSocket) {
    this.reader = socket.readable.getReader();
    this.writer = socket.writable.getWriter();
  }

  /** Reads one (possibly multi-line) reply and checks its status code. */
  async expect(codes: number[], step: string): Promise<string> {
    const deadline = Date.now() + COMMAND_TIMEOUT_MS;
    for (;;) {
      const lines = this.buffer.split('\r\n');
      const lastComplete = lines.slice(0, -1).findIndex((line) => /^\d{3} /.test(line));
      if (lastComplete !== -1) {
        const reply = lines.slice(0, lastComplete + 1).join('\n');
        this.buffer = lines.slice(lastComplete + 1).join('\r\n');
        const code = Number(lines[lastComplete].slice(0, 3));
        if (!codes.includes(code)) {
          // The reply text is the server's (e.g. "535 Username and Password not accepted").
          throw new Error(`SMTP ${step} failed: ${reply.slice(0, 200)}`);
        }
        return reply;
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error(`SMTP ${step} timed out.`);
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`SMTP ${step} timed out.`)), remaining);
      });
      try {
        const chunk = await Promise.race([this.reader.read(), timeout]);
        if (chunk.done) {
          throw new Error(`SMTP connection closed during ${step}.`);
        }
        this.buffer += this.decoder.decode(chunk.value, { stream: true });
      } finally {
        if (timer !== undefined) {
          clearTimeout(timer);
        }
      }
    }
  }

  async send(line: string): Promise<void> {
    await this.writer.write(encoder.encode(`${line}\r\n`));
  }

  async command(line: string, codes: number[], step: string): Promise<string> {
    await this.send(line);
    return this.expect(codes, step);
  }

  release(): void {
    this.reader.releaseLock();
    this.writer.releaseLock();
  }
}

export async function sendSmtpMail(
  openSocket: OpenTlsSocket,
  credentials: SmtpCredentials,
  message: MailMessage,
): Promise<void> {
  const socket = await openSocket(credentials.host, credentials.port);
  const smtp = new SmtpConnection(socket);
  try {
    await smtp.expect([220], 'greeting');
    await smtp.command('EHLO flowforge', [250], 'EHLO');
    await smtp.command('AUTH LOGIN', [334], 'AUTH');
    await smtp.command(base64Utf8(credentials.username), [334], 'AUTH username');
    await smtp.command(base64Utf8(credentials.password), [235], 'AUTH password');
    await smtp.command(`MAIL FROM:<${message.from.email}>`, [250], 'MAIL FROM');
    await smtp.command(`RCPT TO:<${message.to}>`, [250, 251], 'RCPT TO');
    await smtp.command('DATA', [354], 'DATA');
    // Dot-stuffing: a line starting with "." gets a second one so it cannot end the message.
    const body = buildMimeMessage(message).replace(/\r\n\./g, '\r\n..');
    await smtp.command(`${body}\r\n.`, [250], 'message');
    await smtp.command('QUIT', [221], 'QUIT').catch(() => undefined);
  } finally {
    smtp.release();
    await Promise.resolve(socket.close()).catch(() => undefined);
  }
}
