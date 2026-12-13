import { OAuth2Client } from 'google-auth-library';
import { google, type gmail_v1 } from 'googleapis';

import type { GmailAccount, GmailGateway, GmailMessageView } from './gateway';

export class GoogleGmailClient implements GmailGateway {
  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
  ) {}

  async exchangeServerCode(code: string): Promise<GmailAccount> {
    const auth = this.auth();
    const { tokens } = await auth.getToken(code);
    if (!tokens.refresh_token) {
      throw new Error('Google did not return a refresh token. Disconnect the app in the Google account and connect again.');
    }
    auth.setCredentials(tokens);
    const gmail = google.gmail({ version: 'v1', auth });
    const profile = await gmail.users.getProfile({ userId: 'me' });
    const email = profile.data.emailAddress ?? '';
    if (!email) throw new Error('Gmail profile did not include an email address.');
    return {
      refreshToken: tokens.refresh_token,
      email,
      googleSub: readSub(tokens.id_token) ?? email,
    };
  }

  async revoke(refreshToken: string): Promise<void> {
    await this.auth().revokeToken(refreshToken);
  }

  async searchMessages(refreshToken: string, query: string): Promise<string[]> {
    const gmail = this.gmail(refreshToken);
    const listed = await gmail.users.messages.list({ userId: 'me', q: query, maxResults: 25 });
    return (listed.data.messages ?? []).map((message) => message.id).filter((id): id is string => Boolean(id));
  }

  async listHistory(refreshToken: string, startHistoryId: string): Promise<{ historyId: string; messageIds: string[] }> {
    const gmail = this.gmail(refreshToken);
    const listed = await gmail.users.history.list({
      userId: 'me',
      startHistoryId,
      historyTypes: ['messageAdded'],
    });
    const ids = new Set<string>();
    for (const record of listed.data.history ?? []) {
      for (const added of record.messagesAdded ?? []) {
        const id = added.message?.id;
        if (id) ids.add(id);
      }
    }
    return { historyId: listed.data.historyId ?? startHistoryId, messageIds: [...ids] };
  }

  async getMessage(refreshToken: string, id: string): Promise<GmailMessageView> {
    const gmail = this.gmail(refreshToken);
    const message = await gmail.users.messages.get({ userId: 'me', id, format: 'full' });
    const headers = message.data.payload?.headers ?? [];
    return {
      id,
      from: header(headers, 'From'),
      subject: header(headers, 'Subject'),
      text: [collectText(message.data.payload), message.data.snippet ?? ''].filter(Boolean).join('\n'),
      attachments: collectAttachments(message.data.payload),
    };
  }

  async getAttachment(refreshToken: string, messageId: string, attachmentId: string): Promise<Buffer> {
    const gmail = this.gmail(refreshToken);
    const attachment = await gmail.users.messages.attachments.get({ userId: 'me', messageId, id: attachmentId });
    const data = attachment.data.data ?? '';
    return Buffer.from(data, 'base64url');
  }

  async watch(refreshToken: string, topic: string): Promise<{ historyId: string; expirationMs: string }> {
    const gmail = this.gmail(refreshToken);
    const watched = await gmail.users.watch({
      userId: 'me',
      requestBody: { topicName: topic, labelIds: ['INBOX'] },
    });
    return {
      historyId: watched.data.historyId ?? '',
      expirationMs: watched.data.expiration ?? '',
    };
  }

  private auth(refreshToken?: string): OAuth2Client {
    const client = new OAuth2Client(this.clientId, this.clientSecret);
    if (refreshToken) client.setCredentials({ refresh_token: refreshToken });
    return client;
  }

  private gmail(refreshToken: string): gmail_v1.Gmail {
    return google.gmail({ version: 'v1', auth: this.auth(refreshToken) });
  }
}

function header(headers: Array<{ name?: string | null; value?: string | null }>, name: string): string {
  return headers.find((item) => item.name?.toLowerCase() === name.toLowerCase())?.value ?? '';
}

function collectText(part: gmail_v1.Schema$MessagePart | undefined): string {
  if (!part) return '';
  const chunks: string[] = [];
  if ((part.mimeType === 'text/plain' || part.mimeType === 'text/html') && part.body?.data) {
    chunks.push(Buffer.from(part.body.data, 'base64url').toString('utf8'));
  }
  for (const child of part.parts ?? []) chunks.push(collectText(child));
  return chunks.join('\n');
}

function collectAttachments(part: gmail_v1.Schema$MessagePart | undefined): GmailMessageView['attachments'] {
  if (!part) return [];
  const found: GmailMessageView['attachments'] = [];
  const filename = part.filename ?? '';
  const mimeType = part.mimeType ?? '';
  const attachmentId = part.body?.attachmentId;
  if (attachmentId && (mimeType === 'application/pdf' || filename.toLowerCase().endsWith('.pdf'))) {
    found.push({ attachmentId, filename, mimeType });
  }
  for (const child of part.parts ?? []) {
    found.push(...collectAttachments(child));
  }
  return found;
}

function readSub(idToken: string | null | undefined): string | null {
  if (!idToken) return null;
  const parts = idToken.split('.');
  const payload = parts[1];
  if (!payload) return null;
  try {
    const json = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { sub?: string };
    return json.sub ?? null;
  } catch {
    return null;
  }
}
