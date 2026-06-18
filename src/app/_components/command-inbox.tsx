"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/trpc/react";
import {
  avatarColor,
  fmtEventTime,
  fmtFullDate,
  fmtListDate,
  initials,
} from "./format";
import { CommandPalette, type Command } from "./command-palette";
import { ComposeModal } from "./compose-modal";
import { InviteModal } from "./invite-modal";

type View = "inbox" | "search";

export function CommandInbox() {
  const utils = api.useUtils();

  const [view, setView] = useState<View>("inbox");
  const [query, setQuery] = useState("");
  const [activeQuery, setActiveQuery] = useState(""); // debounced/committed
  const [selected, setSelected] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(true);

  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // --- Data ---------------------------------------------------------------
  const inbox = api.gmail.list.useQuery(
    { limit: 25 },
    { enabled: view === "inbox", refetchOnWindowFocus: false },
  );
  const search = api.gmail.search.useQuery(
    { q: activeQuery },
    { enabled: view === "search" && activeQuery.length > 0 },
  );
  const calendar = api.calendar.events.useQuery(
    { daysBack: 1, daysAhead: 30 },
    { refetchOnWindowFocus: false },
  );

  const rows = view === "search" ? (search.data?.rows ?? []) : (inbox.data?.rows ?? []);
  const loading = view === "search" ? search.isFetching : inbox.isLoading;

  const archive = api.gmail.archive.useMutation({
    onSuccess: () => {
      void utils.gmail.list.invalidate();
      void utils.gmail.search.invalidate();
    },
  });
  const setRead = api.gmail.setRead.useMutation();

  // --- Derived ------------------------------------------------------------
  const current = rows[selected];
  const opened = openId ?? current?.id ?? null;

  // Clamp selection when the row set changes.
  useEffect(() => {
    setSelected((s) => Math.min(s, Math.max(0, rows.length - 1)));
  }, [rows.length]);

  const openThread = useCallback(
    (id: string) => {
      setOpenId(id);
      const row = rows.find((r) => r.id === id);
      if (row?.unread) {
        setRead.mutate({ id, read: true });
      }
    },
    [rows, setRead],
  );

  const archiveCurrent = useCallback(() => {
    const id = opened ?? current?.id;
    if (id) {
      archive.mutate({ id });
      if (openId === id) setOpenId(null);
    }
  }, [opened, current, archive, openId]);

  // --- Search submit ------------------------------------------------------
  const runSearch = useCallback(
    (q: string) => {
      setView("search");
      setActiveQuery(q);
      setSelected(0);
      setOpenId(null);
    },
    [],
  );

  const backToInbox = useCallback(() => {
    setView("inbox");
    setQuery("");
    setActiveQuery("");
    setOpenId(null);
    setSelected(0);
  }, []);

  // --- Keyboard shortcuts -------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const typing =
        tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement)?.isContentEditable;

      // Global: command palette
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }

      if (typing) {
        if (e.key === "Escape") (e.target as HTMLElement).blur();
        return;
      }

      switch (e.key) {
        case "j":
          e.preventDefault();
          setSelected((s) => Math.min(s + 1, rows.length - 1));
          break;
        case "k":
          e.preventDefault();
          setSelected((s) => Math.max(s - 1, 0));
          break;
        case "Enter":
          e.preventDefault();
          if (current) openThread(current.id);
          break;
        case "e":
          e.preventDefault();
          archiveCurrent();
          break;
        case "r":
          e.preventDefault();
          void utils.gmail.list.invalidate();
          void utils.calendar.events.invalidate();
          break;
        case "c":
          e.preventDefault();
          setComposeOpen(true);
          break;
        case "i":
          e.preventDefault();
          setInviteOpen(true);
          break;
        case "/":
          e.preventDefault();
          searchRef.current?.focus();
          break;
        case "Escape":
          if (openId) setOpenId(null);
          else if (view === "search") backToInbox();
          break;
        default:
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    rows.length,
    current,
    openThread,
    archiveCurrent,
    openId,
    view,
    backToInbox,
    utils,
  ]);

  // Keep selected row scrolled into view.
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(
      `[data-row="${selected}"]`,
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  // --- Command palette commands ------------------------------------------
  const commands: Command[] = useMemo(
    () => [
      { id: "compose", label: "Compose new email", hint: "C", run: () => setComposeOpen(true) },
      { id: "invite", label: "Create calendar invite", hint: "I", run: () => setInviteOpen(true) },
      { id: "inbox", label: "Go to Inbox", run: backToInbox },
      {
        id: "refresh",
        label: "Refresh inbox & calendar",
        hint: "R",
        run: () => {
          void utils.gmail.list.invalidate();
          void utils.calendar.events.invalidate();
        },
      },
      {
        id: "archive",
        label: "Archive selected thread",
        hint: "E",
        run: archiveCurrent,
      },
      {
        id: "calendar",
        label: calendarOpen ? "Hide calendar panel" : "Show calendar panel",
        run: () => setCalendarOpen((v) => !v),
      },
      {
        id: "search",
        label: "Search email…",
        hint: "/",
        run: () => setTimeout(() => searchRef.current?.focus(), 50),
      },
    ],
    [backToInbox, archiveCurrent, calendarOpen, utils],
  );

  const unreadCount = rows.filter((r) => r.unread).length;

  return (
    <div className="flex h-screen flex-col bg-[var(--color-ink)] text-[var(--color-text)]">
      {/* Top bar */}
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-[var(--color-line)] px-4">
        <div className="flex items-center gap-2">
          <div className="grid h-6 w-6 place-items-center rounded-md bg-[var(--color-accent)] text-xs font-black text-white">
            ⌘
          </div>
          <span className="text-sm font-semibold tracking-tight">
            Command Inbox
          </span>
        </div>

        <div className="relative ml-2 flex-1 max-w-xl">
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && query.trim()) runSearch(query.trim());
              if (e.key === "Escape" && view === "search") backToInbox();
            }}
            placeholder="Search email   ( / )"
            className="w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-panel)] px-3 py-1.5 text-sm outline-none placeholder:text-[var(--color-muted)] focus:border-[var(--color-accent)]"
          />
          {view === "search" && search.data && (
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-[var(--color-muted)]">
              {search.data.count} hits ·{" "}
              {search.data.source === "local-cache" ? (
                <>
                  <span className="text-[var(--color-accent)]">
                    {search.data.localMs}ms local
                  </span>
                </>
              ) : (
                "Gmail API"
              )}
            </span>
          )}
        </div>

        <button
          onClick={() => setPaletteOpen(true)}
          className="flex items-center gap-2 rounded-lg border border-[var(--color-line)] bg-[var(--color-panel)] px-2.5 py-1.5 text-xs text-[var(--color-muted)] hover:border-[var(--color-accent)]"
        >
          Commands <span className="kbd">⌘K</span>
        </button>
        <button
          onClick={() => setComposeOpen(true)}
          className="rounded-lg bg-[var(--color-accent)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
        >
          Compose
        </button>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Thread list */}
        <div className="flex w-[380px] shrink-0 flex-col border-r border-[var(--color-line)]">
          <div className="flex items-center justify-between px-4 py-2.5 text-xs text-[var(--color-muted)]">
            <span className="font-medium uppercase tracking-wider">
              {view === "search" ? `Results · "${activeQuery}"` : "Inbox"}
            </span>
            <span>{unreadCount > 0 ? `${unreadCount} unread` : `${rows.length}`}</span>
          </div>

          <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto">
            {loading && <ListSkeleton />}
            {!loading && rows.length === 0 && (
              <div className="px-4 py-10 text-center text-sm text-[var(--color-muted)]">
                {view === "search" ? "No local matches." : "Inbox is empty."}
              </div>
            )}
            {rows.map((row, i) => (
              <button
                key={row.id}
                data-row={i}
                onClick={() => {
                  setSelected(i);
                  openThread(row.id);
                }}
                className={`flex w-full gap-3 border-b border-[var(--color-line-soft)] px-4 py-3 text-left transition-colors ${
                  i === selected
                    ? "bg-[var(--color-accent-soft)]"
                    : "hover:bg-[var(--color-panel)]"
                }`}
              >
                <div
                  className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-semibold text-white"
                  style={{ background: avatarColor(row.fromName || row.from) }}
                >
                  {initials(row.fromName || row.from)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`truncate text-sm ${
                        row.unread ? "font-semibold text-white" : "text-[var(--color-text)]"
                      }`}
                    >
                      {row.fromName || row.from || "Unknown"}
                    </span>
                    <span className="shrink-0 text-[11px] text-[var(--color-muted)]">
                      {fmtListDate(row.dateMs || row.date)}
                    </span>
                  </div>
                  <div
                    className={`truncate text-[13px] ${
                      row.unread ? "text-[var(--color-text)]" : "text-[var(--color-muted)]"
                    }`}
                  >
                    {row.subject || "(no subject)"}
                  </div>
                  <div className="truncate text-xs text-[var(--color-muted)]">
                    {row.snippet}
                  </div>
                </div>
                {row.unread && (
                  <div className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--color-accent)]" />
                )}
              </button>
            ))}
          </div>

          <ShortcutBar />
        </div>

        {/* Reading pane */}
        <div className="flex min-w-0 flex-1 flex-col">
          {opened ? (
            <ThreadReader
              id={opened}
              onArchive={archiveCurrent}
              onReply={() => setComposeOpen(true)}
            />
          ) : (
            <EmptyReader />
          )}
        </div>

        {/* Calendar rail */}
        {calendarOpen && (
          <CalendarRail
            events={calendar.data ?? []}
            loading={calendar.isLoading}
            onNewInvite={() => setInviteOpen(true)}
          />
        )}
      </div>

      {/* Overlays */}
      {paletteOpen && (
        <CommandPalette commands={commands} onClose={() => setPaletteOpen(false)} />
      )}
      {composeOpen && (
        <ComposeModal
          onClose={() => setComposeOpen(false)}
          onSent={() => void utils.gmail.list.invalidate()}
        />
      )}
      {inviteOpen && (
        <InviteModal
          onClose={() => setInviteOpen(false)}
          onCreated={() => void utils.calendar.events.invalidate()}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Reading pane
// ---------------------------------------------------------------------------

function ThreadReader({
  id,
  onArchive,
  onReply,
}: {
  id: string;
  onArchive: () => void;
  onReply: () => void;
}) {
  const thread = api.gmail.thread.useQuery({ id }, { refetchOnWindowFocus: false });

  if (thread.isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-[var(--color-muted)]">
        Loading thread…
      </div>
    );
  }
  if (!thread.data) {
    return <EmptyReader />;
  }

  const t = thread.data;

  return (
    <>
      <div className="flex items-center justify-between border-b border-[var(--color-line)] px-6 py-3">
        <h1 className="truncate pr-4 text-lg font-semibold">{t.subject}</h1>
        <div className="flex shrink-0 items-center gap-2">
          <button
            onClick={onReply}
            className="rounded-md border border-[var(--color-line)] px-2.5 py-1 text-xs hover:border-[var(--color-accent)]"
          >
            Reply <span className="kbd ml-1">C</span>
          </button>
          <button
            onClick={onArchive}
            className="rounded-md border border-[var(--color-line)] px-2.5 py-1 text-xs hover:border-[var(--color-accent)]"
          >
            Archive <span className="kbd ml-1">E</span>
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {t.messages.map((m) => (
          <article
            key={m.id}
            className="animate-in rounded-xl border border-[var(--color-line)] bg-[var(--color-panel)]"
          >
            <header className="flex items-center gap-3 border-b border-[var(--color-line-soft)] px-4 py-3">
              <div
                className="grid h-9 w-9 place-items-center rounded-full text-sm font-semibold text-white"
                style={{ background: avatarColor(m.fromName) }}
              >
                {initials(m.fromName)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{m.fromName}</div>
                <div className="truncate text-xs text-[var(--color-muted)]">
                  {m.fromEmail} → {m.to}
                </div>
              </div>
              <span className="shrink-0 text-xs text-[var(--color-muted)]">
                {fmtFullDate(m.date)}
              </span>
            </header>
            <div className="px-5 py-4">
              {m.bodyHtml ? (
                <div
                  className="prose-invert max-w-none overflow-x-auto text-sm leading-relaxed [&_a]:text-[var(--color-accent)] [&_img]:max-w-full"
                  dangerouslySetInnerHTML={{ __html: m.bodyHtml }}
                />
              ) : (
                <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-[var(--color-text)]">
                  {m.bodyText || m.snippet}
                </pre>
              )}
            </div>
          </article>
        ))}
      </div>
    </>
  );
}

function EmptyReader() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
      <div className="grid h-14 w-14 place-items-center rounded-2xl border border-[var(--color-line)] text-2xl text-[var(--color-muted)]">
        ⌘
      </div>
      <p className="text-sm text-[var(--color-muted)]">
        Select a conversation — or press <span className="kbd">⌘K</span> for commands
      </p>
      <div className="text-xs text-[var(--color-muted)]">
        <span className="kbd">J</span> / <span className="kbd">K</span> navigate ·{" "}
        <span className="kbd">↵</span> open · <span className="kbd">E</span> archive ·{" "}
        <span className="kbd">C</span> compose
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Calendar rail
// ---------------------------------------------------------------------------

function CalendarRail({
  events,
  loading,
  onNewInvite,
}: {
  events: { id: string; summary: string; start: string; end: string; allDay: boolean; attendees: { email: string }[] }[];
  loading: boolean;
  onNewInvite: () => void;
}) {
  return (
    <div className="flex w-[300px] shrink-0 flex-col border-l border-[var(--color-line)]">
      <div className="flex items-center justify-between px-4 py-2.5">
        <span className="text-xs font-medium uppercase tracking-wider text-[var(--color-muted)]">
          Upcoming
        </span>
        <button
          onClick={onNewInvite}
          className="rounded-md border border-[var(--color-line)] px-2 py-0.5 text-xs hover:border-[var(--color-accent)]"
        >
          + Invite <span className="kbd ml-1">I</span>
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        {loading && (
          <div className="px-1 py-6 text-center text-xs text-[var(--color-muted)]">
            Loading…
          </div>
        )}
        {!loading && events.length === 0 && (
          <div className="px-1 py-6 text-center text-xs text-[var(--color-muted)]">
            No upcoming events.
          </div>
        )}
        {events.map((ev) => (
          <div
            key={ev.id}
            className="mb-2 rounded-lg border border-[var(--color-line-soft)] bg-[var(--color-panel)] p-3"
          >
            <div className="flex items-start gap-2">
              <div className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[var(--color-accent)]" />
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">{ev.summary}</div>
                <div className="mt-0.5 text-xs text-[var(--color-muted)]">
                  {fmtEventTime(ev.start, ev.end, ev.allDay)}
                </div>
                {ev.attendees.length > 0 && (
                  <div className="mt-1 truncate text-[11px] text-[var(--color-muted)]">
                    {ev.attendees.length} guest
                    {ev.attendees.length > 1 ? "s" : ""}
                  </div>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Small bits
// ---------------------------------------------------------------------------

function ShortcutBar() {
  return (
    <div className="flex items-center gap-2 border-t border-[var(--color-line)] px-4 py-2 text-[11px] text-[var(--color-muted)]">
      <span className="kbd">J</span>
      <span className="kbd">K</span>
      <span>move</span>
      <span className="kbd">↵</span>
      <span>open</span>
      <span className="kbd">E</span>
      <span>archive</span>
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-px">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="flex gap-3 px-4 py-3">
          <div className="h-8 w-8 shrink-0 animate-pulse rounded-full bg-[var(--color-panel-2)]" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-2/3 animate-pulse rounded bg-[var(--color-panel-2)]" />
            <div className="h-3 w-full animate-pulse rounded bg-[var(--color-panel-2)]" />
          </div>
        </div>
      ))}
    </div>
  );
}
