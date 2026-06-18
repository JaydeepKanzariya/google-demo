import { z } from "zod";
import { createTRPCRouter, publicProcedure } from "@/server/api/trpc";
import { calendarClient } from "@/server/gmail-service";

export type CalEvent = {
  id: string;
  summary: string;
  description: string;
  location: string;
  start: string;
  end: string;
  allDay: boolean;
  attendees: { email: string; responseStatus?: string }[];
  htmlLink: string;
};

function mapEvent(e: any): CalEvent {
  const start = e.start?.dateTime ?? e.start?.date ?? "";
  const end = e.end?.dateTime ?? e.end?.date ?? "";
  return {
    id: e.id,
    summary: e.summary ?? "(no title)",
    description: e.description ?? "",
    location: e.location ?? "",
    start,
    end,
    allDay: !e.start?.dateTime,
    attendees: (e.attendees ?? []).map((a: any) => ({
      email: a.email,
      responseStatus: a.responseStatus,
    })),
    htmlLink: e.htmlLink ?? "",
  };
}

export const calendarRouter = createTRPCRouter({
  /** Upcoming events from the primary calendar. */
  events: publicProcedure
    .input(
      z.object({
        daysBack: z.number().default(1),
        daysAhead: z.number().default(30),
      }),
    )
    .query(async ({ input }) => {
      const cal = calendarClient();
      const now = Date.now();
      const res = await cal.api.events.getMany({
        calendarId: "primary",
        timeMin: new Date(now - input.daysBack * 864e5).toISOString(),
        timeMax: new Date(now + input.daysAhead * 864e5).toISOString(),
        singleEvents: true,
        orderBy: "startTime",
        maxResults: 50,
      });
      const items: any[] = res.items ?? [];
      return items.map(mapEvent);
    }),

  /** Create an event and email invites to attendees. */
  createInvite: publicProcedure
    .input(
      z.object({
        summary: z.string().min(1),
        description: z.string().optional(),
        location: z.string().optional(),
        start: z.string(), // ISO datetime
        end: z.string(), // ISO datetime
        attendees: z.array(z.string().email()).default([]),
      }),
    )
    .mutation(async ({ input }) => {
      const cal = calendarClient();
      const tz =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const res = await cal.api.events.create({
        calendarId: "primary",
        sendUpdates: "all",
        event: {
          summary: input.summary,
          description: input.description,
          location: input.location,
          start: { dateTime: input.start, timeZone: tz },
          end: { dateTime: input.end, timeZone: tz },
          attendees: input.attendees.map((email) => ({ email })),
        },
      });
      return { ok: true, id: res?.id ?? null, htmlLink: res?.htmlLink ?? null };
    }),
});
