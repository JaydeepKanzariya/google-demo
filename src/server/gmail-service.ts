import "server-only";
import { corsair } from "./corsair";

/**
 * The Corsair tenant this app operates as. A single connected Gmail +
 * Google Calendar account lives under this tenant (see corsair_accounts).
 */
export const TENANT = "dev";

export const gmailClient = () => (corsair.withTenant(TENANT) as any).gmail;
export const calendarClient = () =>
  (corsair.withTenant(TENANT) as any).googlecalendar;

// ---------------------------------------------------------------------------
// Types surfaced to the frontend
// ---------------------------------------------------------------------------

/** Minimal thread row served instantly from the local Corsair cache. */
export type ThreadListItem = {
  id: string;
  snippet: string;
  /** ISO timestamp the thread was cached locally (best-effort sort key). */
  cachedAt: string;
};

/** A single parsed message inside a hydrated thread. */
export type ParsedMessage = {
  id: string;
  threadId: string;
  from: string;
  fromName: string;
  fromEmail: string;
  to: string;
  subject: string;
  date: string;
  snippet: string;
  bodyText: string;
  bodyHtml: string;
  labelIds: string[];
  unread: boolean;
};

export type HydratedThread = {
  id: string;
  subject: string;
  messages: ParsedMessage[];
  labelIds: string[];
  unread: boolean;
};

// ---------------------------------------------------------------------------
// Header / body parsing for Gmail's payload format
// ---------------------------------------------------------------------------

type GmailPart = {
  mimeType?: string;
  filename?: string;
  body?: { data?: string; size?: number };
  headers?: { name?: string; value?: string }[];
  parts?: GmailPart[];
};

function header(headers: GmailPart["headers"], name: string): string {
  const h = headers?.find(
    (x) => x.name?.toLowerCase() === name.toLowerCase(),
  );
  return h?.value ?? "";
}

function decodeB64Url(data: string): string {
  // Gmail uses URL-safe base64.
  const normalized = data.replace(/-/g, "+").replace(/_/g, "/");
  try {
    return Buffer.from(normalized, "base64").toString("utf8");
  } catch {
    return "";
  }
}

/** Walk the MIME tree collecting the first text/plain and text/html bodies. */
function extractBodies(payload?: GmailPart): { text: string; html: string } {
  let text = "";
  let html = "";

  const walk = (part?: GmailPart) => {
    if (!part) return;
    const mime = part.mimeType ?? "";
    if (mime === "text/plain" && part.body?.data && !text) {
      text = decodeB64Url(part.body.data);
    } else if (mime === "text/html" && part.body?.data && !html) {
      html = decodeB64Url(part.body.data);
    }
    part.parts?.forEach(walk);
    // Fallback: a non-multipart message stores its body at the top level.
    if (!text && !html && part.body?.data && !part.parts) {
      const decoded = decodeB64Url(part.body.data);
      if (mime.includes("html")) html = decoded;
      else text = decoded;
    }
  };

  walk(payload);
  return { text, html };
}

/** Split "Display Name <email@host>" into its parts. */
function parseFrom(raw: string): { name: string; email: string } {
  const match = /^(.*?)\s*<([^>]+)>$/.exec(raw.trim());
  if (match) {
    return { name: match[1]!.replace(/(^"|"$)/g, "").trim(), email: match[2]! };
  }
  return { name: raw.trim(), email: raw.trim() };
}

export function parseThread(raw: any): HydratedThread {
  const rawMessages: any[] = raw.messages ?? [];
  const messages: ParsedMessage[] = rawMessages.map((m) => {
    const headers = m.payload?.headers as GmailPart["headers"];
    const fromRaw = header(headers, "From");
    const { name, email } = parseFrom(fromRaw);
    const { text, html } = extractBodies(m.payload);
    const labelIds: string[] = m.labelIds ?? [];
    return {
      id: m.id,
      threadId: m.threadId ?? raw.id,
      from: fromRaw,
      fromName: name || email,
      fromEmail: email,
      to: header(headers, "To"),
      subject: header(headers, "Subject"),
      date: header(headers, "Date"),
      snippet: m.snippet ?? "",
      bodyText: text,
      bodyHtml: html,
      labelIds,
      unread: labelIds.includes("UNREAD"),
    };
  });

  const last = messages[messages.length - 1];
  const allLabels = Array.from(
    new Set(messages.flatMap((m) => m.labelIds)),
  );
  return {
    id: raw.id,
    subject: messages[0]?.subject || last?.subject || "(no subject)",
    messages,
    labelIds: allLabels,
    unread: allLabels.includes("UNREAD"),
  };
}

// ---------------------------------------------------------------------------
// RFC822 encoding for sending mail through Gmail
// ---------------------------------------------------------------------------

export function buildRawEmail(opts: {
  to: string;
  subject: string;
  body: string;
  from?: string;
  inReplyTo?: string;
  references?: string;
}): string {
  const lines = [
    `To: ${opts.to}`,
    opts.from ? `From: ${opts.from}` : null,
    `Subject: ${opts.subject}`,
    opts.inReplyTo ? `In-Reply-To: ${opts.inReplyTo}` : null,
    opts.references ? `References: ${opts.references}` : null,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "",
    opts.body,
  ].filter(Boolean);
  const message = lines.join("\r\n");
  return Buffer.from(message, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}
