import { z } from "zod";
import { createTRPCRouter, publicProcedure } from "@/server/api/trpc";
import { conn } from "@/server/db";
import {
  gmailClient,
  parseThread,
  buildRawEmail,
  TENANT,
} from "@/server/gmail-service";

/**
 * Lightweight inbox row used by the thread list. Built from the locally
 * cached snippet plus a hydrated header fetch for sender/subject.
 */
export type InboxRow = {
  id: string;
  snippet: string;
  from: string;
  fromName: string;
  subject: string;
  date: string;
  dateMs: number;
  unread: boolean;
  labelIds: string[];
};

/**
 * In-process cache of hydrated inbox rows. The first paint pays the Gmail
 * header fetch; every subsequent list/search/open of the same thread is
 * served from memory, so the UI feels instant after warm-up. Survives across
 * requests for the life of the server process.
 */
const rowCache = new Map<string, InboxRow>();

async function hydrateRow(id: string): Promise<InboxRow | null> {
  const cached = rowCache.get(id);
  if (cached) return cached;
  try {
    const gmail = gmailClient();
    const raw = await gmail.api.threads.get({ id, format: "metadata" });
    const parsed = parseThread(raw);
    const first = parsed.messages[0];
    const last = parsed.messages[parsed.messages.length - 1] ?? first;
    const dateMs = last?.date ? Date.parse(last.date) : 0;
    const row: InboxRow = {
      id: parsed.id,
      snippet: last?.snippet ?? first?.snippet ?? "",
      from: last?.from ?? "",
      fromName: last?.fromName ?? "",
      subject: parsed.subject,
      date: last?.date ?? "",
      dateMs: Number.isNaN(dateMs) ? 0 : dateMs,
      unread: parsed.unread,
      labelIds: parsed.labelIds,
    };
    rowCache.set(id, row);
    return row;
  } catch {
    return null;
  }
}

async function hydrateMany(ids: string[]): Promise<InboxRow[]> {
  const rows = await Promise.all(ids.map(hydrateRow));
  return rows
    .filter((r): r is InboxRow => r !== null)
    .sort((a, b) => b.dateMs - a.dateMs);
}

export const gmailRouter = createTRPCRouter({
  /**
   * Instant local list of thread ids from the Corsair cache, then hydrate
   * the visible page's headers. The id list comes from local Postgres — no
   * Gmail round-trip — which is what keeps this snappy.
   */
  list: publicProcedure
    .input(
      z.object({
        limit: z.number().min(1).max(50).default(25),
      }),
    )
    .query(async ({ input }) => {
      const gmail = gmailClient();
      const cached: any[] = await gmail.db.threads.list({ limit: input.limit });
      const ids = cached.map((c) => c.data?.id ?? c.entity_id).filter(Boolean);
      const rows = await hydrateMany(ids);
      return { rows, source: "local-cache" as const };
    }),

  /**
   * Fast local search over the snippets Corsair has cached in Postgres.
   * Because every email Corsair touches is mirrored locally, this is a single
   * indexed `ILIKE` over JSONB — typically a few milliseconds, no Gmail call.
   *
   * If the local cache is sparse for a term, we transparently fall back to the
   * Gmail search API so results still feel complete, and label the source.
   */
  search: publicProcedure
    .input(z.object({ q: z.string().min(1) }))
    .query(async ({ input }) => {
      const started = Date.now();
      const pattern = `%${input.q.replace(/[%_]/g, (m) => `\\${m}`)}%`;

      // 1) Instant local search over the cached snippets.
      const localRows = await conn<{ entity_id: string }[]>`
        select e.entity_id
        from corsair_entities e
        join corsair_accounts a on a.id = e.account_id
        where e.entity_type = 'threads'
          and a.tenant_id = ${TENANT}
          and e.data->>'snippet' ILIKE ${pattern}
        order by e.created_at desc
        limit 30`;
      const localMs = Date.now() - started;

      let ids = localRows.map((r) => r.entity_id);
      let source: "local-cache" | "gmail-api" = "local-cache";

      // 2) Fallback to live Gmail search when the local cache has little/nothing.
      if (ids.length < 3) {
        try {
          const gmail = gmailClient();
          const res: any = await gmail.api.threads.list({
            q: input.q,
            maxResults: 20,
          });
          const apiIds: string[] = (res.threads ?? [])
            .map((t: any) => t.id)
            .filter(Boolean);
          if (apiIds.length > ids.length) {
            ids = apiIds;
            source = "gmail-api";
          }
        } catch {
          // keep local results
        }
      }

      const rows = await hydrateMany(ids.slice(0, 12));
      return {
        rows,
        tookMs: Date.now() - started,
        localMs,
        source,
        count: rows.length,
      };
    }),

  /** Fully hydrate one thread (all messages, decoded bodies) for the reader. */
  thread: publicProcedure
    .input(z.object({ id: z.string() }))
    .query(async ({ input }) => {
      const gmail = gmailClient();
      const raw = await gmail.api.threads.get({ id: input.id, format: "full" });
      return parseThread(raw);
    }),

  /** Archive a thread by removing the INBOX label. */
  archive: publicProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ input }) => {
      const gmail = gmailClient();
      await gmail.api.threads.modify({
        id: input.id,
        removeLabelIds: ["INBOX"],
      });
      // Drop from cache so it disappears from the inbox on next list.
      rowCache.delete(input.id);
      return { ok: true };
    }),

  /** Toggle read state by adding/removing the UNREAD label. */
  setRead: publicProcedure
    .input(z.object({ id: z.string(), read: z.boolean() }))
    .mutation(async ({ input }) => {
      const gmail = gmailClient();
      await gmail.api.threads.modify({
        id: input.id,
        addLabelIds: input.read ? [] : ["UNREAD"],
        removeLabelIds: input.read ? ["UNREAD"] : [],
      });
      // Keep the cached row's unread flag in sync.
      const cached = rowCache.get(input.id);
      if (cached) {
        rowCache.set(input.id, { ...cached, unread: !input.read });
      }
      return { ok: true };
    }),

  /** Compose & send a new message (or a reply when threadId is provided). */
  send: publicProcedure
    .input(
      z.object({
        to: z.string().min(1),
        subject: z.string(),
        body: z.string(),
        threadId: z.string().optional(),
      }),
    )
    .mutation(async ({ input }) => {
      const gmail = gmailClient();
      const raw = buildRawEmail({
        to: input.to,
        subject: input.subject,
        body: input.body,
      });
      const res = await gmail.api.messages.send({
        raw,
        ...(input.threadId ? { threadId: input.threadId } : {}),
      });
      return { ok: true, id: res?.id ?? null };
    }),
});
