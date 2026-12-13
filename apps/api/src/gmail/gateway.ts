export type GmailAttachmentRef = {
  attachmentId: string;
  filename: string;
  mimeType: string;
};

export type GmailMessageView = {
  id: string;
  from: string;
  subject: string;
  text?: string;
  attachments: GmailAttachmentRef[];
};

export type GmailAccount = {
  refreshToken: string;
  email: string;
  googleSub: string;
};

export interface GmailGateway {
  exchangeServerCode(code: string): Promise<GmailAccount>;
  revoke(refreshToken: string): Promise<void>;
  searchMessages(refreshToken: string, query: string): Promise<string[]>;
  listHistory(refreshToken: string, startHistoryId: string): Promise<{ historyId: string; messageIds: string[] }>;
  getMessage(refreshToken: string, id: string): Promise<GmailMessageView>;
  getAttachment(refreshToken: string, messageId: string, attachmentId: string): Promise<Buffer>;
  watch(refreshToken: string, topic: string): Promise<{ historyId: string; expirationMs: string }>;
}
