import { Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
}

/** Sends email. The reminder job depends on this interface; tests use a fake that records messages. */
export interface Mailer {
  send(email: OutgoingEmail): Promise<{ messageId: string }>;
}

export const MAILER = Symbol('MAILER');

/** How email leaves the API, read from the environment once at start-up. */
export type MailConfig =
  | { transport: 'console'; from: string }
  | {
      transport: 'smtp';
      from: string;
      host: string;
      port: number;
      secure: boolean;
      user?: string;
      password?: string;
    };

const DEFAULT_FROM = 'InvoiceDesk <reminders@invoicedesk.localhost>';

/**
 * SMTP_HOST picks SMTP (SMTP_PORT, default 587; SMTP_SECURE=true for port 465; SMTP_USER and SMTP_PASSWORD
 * when the server needs them). Without SMTP_HOST, emails are written to the API log, which is the default
 * for local development. A free test inbox such as Ethereal or a local Mailpit works through SMTP.
 */
export function loadMailConfig(env: NodeJS.ProcessEnv = process.env): MailConfig {
  const from = env.MAIL_FROM?.trim() || DEFAULT_FROM;
  const host = env.SMTP_HOST?.trim();
  if (!host) return { transport: 'console', from };
  const port = env.SMTP_PORT ? Number(env.SMTP_PORT) : 587;
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('SMTP_PORT must be a port number from 1 to 65535.');
  if (env.SMTP_SECURE && !['true', 'false'].includes(env.SMTP_SECURE))
    throw new Error('SMTP_SECURE must be true or false.');
  if (Boolean(env.SMTP_USER) !== Boolean(env.SMTP_PASSWORD))
    throw new Error('Set both SMTP_USER and SMTP_PASSWORD, or neither.');
  return {
    transport: 'smtp',
    from,
    host,
    port,
    secure: env.SMTP_SECURE === 'true',
    ...(env.SMTP_USER ? { user: env.SMTP_USER, password: env.SMTP_PASSWORD } : {}),
  };
}

/** Writes each email to the log instead of sending it. */
export class ConsoleMailer implements Mailer {
  private readonly logger = new Logger('Mail');
  private seq = 0;

  constructor(private readonly from: string) {}

  async send(email: OutgoingEmail): Promise<{ messageId: string }> {
    const messageId = `console-${Date.now()}-${++this.seq}`;
    this.logger.log(`From: ${this.from}\nTo: ${email.to}\nSubject: ${email.subject}\n\n${email.text}`);
    return { messageId };
  }
}

/** Sends through an SMTP server with nodemailer. */
export class SmtpMailer implements Mailer {
  private readonly transporter: Transporter;

  constructor(private readonly config: Extract<MailConfig, { transport: 'smtp' }>) {
    this.transporter = createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      ...(config.user ? { auth: { user: config.user, pass: config.password } } : {}),
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }

  async send(email: OutgoingEmail): Promise<{ messageId: string }> {
    const info = await this.transporter.sendMail({ from: this.config.from, ...email });
    return { messageId: String(info.messageId) };
  }
}

export function createMailer(config: MailConfig): Mailer {
  return config.transport === 'smtp' ? new SmtpMailer(config) : new ConsoleMailer(config.from);
}
