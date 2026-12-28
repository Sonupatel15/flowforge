import { createSmtpMailer, type OpenTlsSocket, parseMailSenders } from '@flowforge/backend';
import { describe, expect, it } from 'vitest';

/** A fake SMTP server: answers each command with the next scripted reply and records commands. */
function fakeSmtpServer(options: { rejectPasswordFor?: string } = {}) {
  const sessions: Array<{ host: string; port: number; commands: string[] }> = [];
  const open: OpenTlsSocket = async (host, port) => {
    const session = { host, port, commands: [] as string[] };
    sessions.push(session);
    const encoder = new TextEncoder();
    let push: (text: string) => void = () => undefined;
    const readable = new ReadableStream<Uint8Array>({
      start(controller) {
        push = (text) => controller.enqueue(encoder.encode(text));
        push('220 smtp.test ESMTP ready\r\n');
      },
    });
    let username = '';
    let inData = false;
    let dataBuffer = '';
    const writable = new WritableStream<Uint8Array>({
      write(chunk) {
        const text = new TextDecoder().decode(chunk);
        if (inData) {
          dataBuffer += text;
          if (dataBuffer.endsWith('\r\n.\r\n')) {
            inData = false;
            session.commands.push(`[message]${dataBuffer}`);
            push('250 OK queued\r\n');
          }
          return;
        }
        const line = text.replace(/\r\n$/, '');
        session.commands.push(line);
        if (line.startsWith('EHLO')) push('250-smtp.test\r\n250-AUTH LOGIN PLAIN\r\n250 SIZE 1000\r\n');
        else if (line === 'AUTH LOGIN') push('334 VXNlcm5hbWU6\r\n');
        else if (!username && session.commands.at(-2) === 'AUTH LOGIN') {
          username = atob(line);
          push('334 UGFzc3dvcmQ6\r\n');
        } else if (username && session.commands.at(-3) === 'AUTH LOGIN') {
          if (username === options.rejectPasswordFor) push('535 5.7.8 Username and Password not accepted\r\n');
          else push('235 2.7.0 Accepted\r\n');
        } else if (line.startsWith('MAIL FROM') || line.startsWith('RCPT TO')) push('250 OK\r\n');
        else if (line === 'DATA') {
          inData = true;
          push('354 Go ahead\r\n');
        } else if (line === 'QUIT') push('221 Bye\r\n');
      },
    });
    return { readable, writable, close: () => undefined };
  };
  return { open, sessions };
}

const MESSAGE = { to: 'ada@example.com', subject: 'Reset your password ✓', text: 'Hi\n.\nBye', html: '<p>Hi</p>' };

describe('MAIL_SENDERS', () => {
  it('parses senders and strips the spaces Google shows in app passwords', () => {
    const senders = parseMailSenders(
      '[{ "email": "a@example.org", "appPassword": "abcd efgh ijkl mnop", "displayName": "FlowForge" }]',
    );
    expect(senders).toEqual([{ email: 'a@example.org', appPassword: 'abcdefghijklmnop', displayName: 'FlowForge' }]);
    expect(parseMailSenders(undefined)).toEqual([]);
    expect(() => parseMailSenders('{nope')).toThrow(/not valid JSON/);
    expect(() => parseMailSenders('[{"email":"x"}]')).toThrow(/MAIL_SENDERS must be/);
  });
});

describe('SMTP mailer', () => {
  it('authenticates and sends a MIME message', async () => {
    const server = fakeSmtpServer();
    const mailer = createSmtpMailer(
      {
        senders: [{ email: 'sender@example.org', appPassword: 'secret', displayName: 'FlowForge' }],
        smtpHost: 'smtp.gmail.com',
        smtpPort: 465,
      },
      server.open,
    );
    await mailer?.send(MESSAGE);
    const [session] = server.sessions;
    expect(session).toMatchObject({ host: 'smtp.gmail.com', port: 465 });
    expect(session.commands).toContain('MAIL FROM:<sender@example.org>');
    expect(session.commands).toContain('RCPT TO:<ada@example.com>');
    const message = session.commands.find((command) => command.startsWith('[message]')) ?? '';
    expect(message).toContain('From: "FlowForge" <sender@example.org>');
    expect(message).toContain('Subject: =?UTF-8?B?');
    expect(message).toContain('multipart/alternative');
  });

  it('falls back to the next sender when one is refused', async () => {
    const server = fakeSmtpServer({ rejectPasswordFor: 'first@example.org' });
    const mailer = createSmtpMailer(
      {
        senders: [
          { email: 'first@example.org', appPassword: 'bad' },
          { email: 'second@example.org', appPassword: 'good' },
        ],
        smtpHost: 'smtp.gmail.com',
        smtpPort: 465,
      },
      server.open,
    );
    // Whichever sender is tried first, the message goes out through the working one.
    await mailer?.send(MESSAGE);
    const delivered = server.sessions.filter((session) =>
      session.commands.some((command) => command.startsWith('[message]')),
    );
    expect(delivered).toHaveLength(1);
    expect(delivered[0].commands).toContain('MAIL FROM:<second@example.org>');
  });

  it('is off without senders', () => {
    expect(createSmtpMailer({ senders: [], smtpHost: 'x', smtpPort: 465 }, fakeSmtpServer().open)).toBeNull();
  });
});
