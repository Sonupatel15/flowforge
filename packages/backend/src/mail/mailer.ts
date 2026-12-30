import { z } from 'zod';

import { type MailMessage, type OpenTlsSocket, sendSmtpMail } from './smtp.js';

/**
 * Outgoing mail (password reset, email verification) through one or more SMTP senders.
 *
 * Configured with the MAIL_SENDERS secret — a JSON array, e.g.
 *   [{ "email": "a@example.org", "appPassword": "xxxx", "displayName": "FlowForge" }, …]
 * Each email is sent from a randomly chosen sender, falling back to the next one if it fails, so
 * several accounts share the load (Gmail limits messages per account per day).
 */

const SenderSchema = z.object({
  email: z.string().trim().email(),
  appPassword: z.string().min(1),
  displayName: z.string().trim().max(80).optional(),
});

export type MailSender = z.infer<typeof SenderSchema>;

export interface Mailer {
  send(message: Omit<MailMessage, 'from'>): Promise<void>;
}

export interface MailerConfig {
  senders: MailSender[];
  smtpHost: string;
  smtpPort: number;
}

export const DEFAULT_SMTP_HOST = 'smtp.gmail.com';
export const DEFAULT_SMTP_PORT = 465;
export const DEFAULT_DISPLAY_NAME = 'FlowForge';

/**
 * Parses MAIL_SENDERS. Returns [] when unset; throws with a clear message when malformed.
 * Also accepts a single sender object (no [ ]) and a value pasted with an extra layer of quotes.
 */
export function parseMailSenders(raw: string | undefined): MailSender[] {
  if (!raw || !raw.trim()) {
    return [];
  }
  let value: unknown;
  try {
    value = JSON.parse(raw);
    if (typeof value === 'string') {
      value = JSON.parse(value);
    }
  } catch {
    throw new Error(
      'MAIL_SENDERS is not valid JSON (expected an array of senders). Check for curly quotes or a missing bracket.',
    );
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    value = [value];
  }
  const parsed = z.array(SenderSchema).min(1).safeParse(value);
  if (!parsed.success) {
    // Field paths and messages only (e.g. "0.appPassword: Required"); never the values.
    const issue = parsed.error.issues[0];
    const where = issue ? ` Problem at "${issue.path.join('.') || '(root)'}": ${issue.message}.` : '';
    throw new Error(
      `MAIL_SENDERS must be a JSON array of { "email", "appPassword", "displayName" } objects.${where}`,
    );
  }
  // Google shows app passwords in groups of four ("abcd efgh …"); the spaces are not part of it.
  return parsed.data.map((sender) => ({ ...sender, appPassword: sender.appPassword.replace(/\s+/g, '') }));
}

export function createSmtpMailer(config: MailerConfig, openSocket: OpenTlsSocket): Mailer | null {
  if (config.senders.length === 0) {
    return null;
  }
  return {
    async send(message) {
      const start = Math.floor(Math.random() * config.senders.length);
      const failures: string[] = [];
      for (let offset = 0; offset < config.senders.length; offset += 1) {
        const sender = config.senders[(start + offset) % config.senders.length];
        try {
          await sendSmtpMail(
            openSocket,
            {
              host: config.smtpHost,
              port: config.smtpPort,
              username: sender.email,
              password: sender.appPassword,
            },
            { ...message, from: { email: sender.email, name: sender.displayName || DEFAULT_DISPLAY_NAME } },
          );
          return;
        } catch (error) {
          // Never log the password; the sender address and the server's reply are enough.
          const reason = error instanceof Error ? error.message : String(error);
          failures.push(`${sender.email}: ${reason}`);
          console.warn(`[flowforge] Sending mail via ${sender.email} failed: ${reason}`);
        }
      }
      throw new Error(`Could not send the email (${failures.length} sender(s) failed).`);
    },
  };
}

/* ---------- Message templates ---------- */

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function actionEmail(options: {
  heading: string;
  intro: string;
  action: string;
  url: string;
  footer: string;
}): { text: string; html: string } {
  const url = escapeHtml(options.url);
  return {
    text: `${options.heading}\n\n${options.intro}\n\n${options.action}: ${options.url}\n\n${options.footer}\n`,
    html: `<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:Segoe UI,Arial,sans-serif;color:#18181b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" style="max-width:480px;background:#ffffff;border-radius:12px;padding:28px" cellpadding="0" cellspacing="0">
<tr><td style="font-size:18px;font-weight:700;padding-bottom:12px">${escapeHtml(options.heading)}</td></tr>
<tr><td style="font-size:14px;line-height:1.6;padding-bottom:20px">${escapeHtml(options.intro)}</td></tr>
<tr><td style="padding-bottom:20px"><a href="${url}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;font-weight:600;padding:10px 18px;border-radius:8px">${escapeHtml(options.action)}</a></td></tr>
<tr><td style="font-size:12px;line-height:1.5;color:#71717a">${escapeHtml(options.footer)}<br><br>${url}</td></tr>
</table></td></tr></table></body></html>`,
  };
}

export function passwordResetEmail(to: string, url: string): Omit<MailMessage, 'from'> {
  return {
    to,
    subject: 'Reset your FlowForge password',
    ...actionEmail({
      heading: 'Reset your password',
      intro: 'Someone (hopefully you) asked to reset the password of your FlowForge account. The link works once, for 1 hour.',
      action: 'Choose a new password',
      url,
      footer: 'If you did not ask for this, ignore this email — your password stays the same.',
    }),
  };
}

/** Security notice after the password was changed or reset; `url` is the app's home page. */
export function passwordChangedEmail(to: string, url: string): Omit<MailMessage, 'from'> {
  return {
    to,
    subject: 'Your FlowForge password was changed',
    ...actionEmail({
      heading: 'Your password was changed',
      intro: 'The password of your FlowForge account was just changed, and your other devices were signed out.',
      action: 'Open FlowForge',
      url,
      footer: 'If this was not you, use “Forgot password” on the sign-in screen right away to choose a new password.',
    }),
  };
}

/** Sent to the new address; the account moves to it only once the link is clicked. */
export function confirmEmailChangeMessage(to: string, url: string): Omit<MailMessage, 'from'> {
  return {
    to,
    subject: 'Confirm your new email for FlowForge',
    ...actionEmail({
      heading: 'Confirm your new email',
      intro: 'Someone (hopefully you) asked to use this address for their FlowForge account. The link works once, for 24 hours.',
      action: 'Use this email',
      url,
      footer: 'If you did not ask for this, ignore this email — nothing changes.',
    }),
  };
}

/** Security notice to the old address after the account moved to `newEmail`. */
export function emailChangedNotice(to: string, newEmail: string, url: string): Omit<MailMessage, 'from'> {
  return {
    to,
    subject: 'Your FlowForge email was changed',
    ...actionEmail({
      heading: 'Your email was changed',
      intro: `Your FlowForge account now uses ${newEmail}. Sign in with that address from now on; sheets shared with this address moved with it.`,
      action: 'Open FlowForge',
      url,
      footer: 'If this was not you, contact the administrator of this FlowForge site right away.',
    }),
  };
}

export function verifyEmailMessage(to: string, url: string): Omit<MailMessage, 'from'> {
  return {
    to,
    subject: 'Confirm your email for FlowForge',
    ...actionEmail({
      heading: 'Confirm your email',
      intro: 'Confirm this address to open the sheets people share with you on FlowForge. The link works for 24 hours.',
      action: 'Confirm email',
      url,
      footer: 'If you did not create a FlowForge account, ignore this email.',
    }),
  };
}

const ROLE_WORDS: Record<string, string> = {
  view: 'view',
  comment: 'view and comment on',
  edit: 'edit',
};

export function sheetSharedEmail(options: {
  to: string;
  sharedBy: string;
  sheetName: string;
  role: string;
  url: string;
  hasAccount: boolean;
}): Omit<MailMessage, 'from'> {
  const can = ROLE_WORDS[options.role] ?? 'open';
  return {
    to: options.to,
    subject: `${options.sharedBy} shared “${options.sheetName}” with you`,
    ...actionEmail({
      heading: `“${options.sheetName}” was shared with you`,
      intro: `${options.sharedBy} invited you to ${can} this sheet on FlowForge. ${
        options.hasAccount
          ? 'Sign in with this email address to open it.'
          : 'Create a free account with this email address (or continue with Google) to open it.'
      }`,
      action: 'Open the sheet',
      url: options.url,
      footer: 'You received this because someone shared a FlowForge sheet with this address.',
    }),
  };
}
