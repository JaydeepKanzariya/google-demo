# Command Inbox

A keyboard-first command center for **Gmail** and **Google Calendar**, built on
[Corsair](https://corsair.dev). Submission for the **Command Inbox: Corsair Hackathon**.

> The problem: Gmail and Calendar bury common actions behind clicks and tabs.
> Command Inbox collapses email + calendar into one fast, keyboard-driven
> surface — read, search, archive, compose, and send calendar invites without
> ever leaving the keyboard.

## The workflow improvement

1. **Everything on one screen.** A three-pane command center — thread list,
   reading pane, and a live calendar rail — so email and schedule sit side by
   side instead of in separate tabs.
2. **Keyboard-first, Superhuman-style.** Navigate and act without the mouse:
   `J`/`K` to move, `↵` to open, `E` to archive, `C` to compose, `I` to create
   a calendar invite, `R` to refresh, `/` to search.
3. **A ⌘K command palette** that exposes every action with fuzzy search and
   inline shortcut hints.
4. **Lightning-fast local search.** Because Corsair mirrors every email it
   touches into our Postgres, search runs as a single indexed `ILIKE` over the
   local cache — typically **single-digit milliseconds**, no Gmail round-trip.
   When the cache is sparse for a term, it transparently falls back to the live
   Gmail search API and labels the source honestly in the UI.

## Tech stack

- **Next.js 15** (App Router, Turbopack) + **React 19**
- **tRPC v11** for end-to-end typesafe API
- **Drizzle ORM** + **Postgres** (Corsair's cache lives here too)
- **Tailwind CSS v4**
- **Corsair** (`corsair`, `@corsair-dev/gmail`, `@corsair-dev/googlecalendar`)

## How Corsair is used

Corsair is the entire integration layer — there is no hand-rolled Google OAuth
or API plumbing.

- **`createCorsair({ plugins: [gmail(), googlecalendar()], multiTenancy: true })`**
  in [`src/server/corsair.ts`](src/server/corsair.ts) wires both integrations to
  one Postgres database with a tenant-scoped, encrypted token store (KEK).
- **`corsair.withTenant("dev").gmail.api.*`** — live Gmail calls:
  `threads.list`, `threads.get`, `threads.modify` (archive / mark-read),
  `messages.send`.
- **`corsair.withTenant("dev").googlecalendar.api.*`** — `events.getMany` and
  `events.create` (which emails invites to attendees via `sendUpdates: "all"`).
- **`gmail.db.*` + Corsair's local cache** — Corsair persists every thread it
  sees into `corsair_entities`. We query that cache directly with Postgres
  `ILIKE` for instant local search.
- **`processWebhook(corsair, …)`** — the webhook endpoint at
  [`src/app/api/webhooks/route.ts`](src/app/api/webhooks/route.ts) is wired to
  receive realtime Gmail/Calendar events through Corsair (Ngrok-tunnelable).

### Corsair features used

| Feature | Where |
| --- | --- |
| Gmail integration | `gmail.api.threads.{list,get,modify}`, `gmail.api.messages.send` |
| Google Calendar integration | `calendar.api.events.{getMany,create}` |
| Multi-tenancy + encrypted token store (KEK) | `src/server/corsair.ts` |
| Local entity cache | `gmail.db.threads`, raw SQL over `corsair_entities` |
| Webhooks | `processWebhook` in `src/app/api/webhooks/route.ts` |

## Bonus tasks

- ✅ **Keyboard shortcuts** — `J K ↵ E R C I /` for every common action.
- ✅ **Command palette** — ⌘K, fuzzy-searchable, with shortcut hints.
- ✅ **Fast local search** — sub-second `ILIKE` over Corsair's local cache,
  with a live Gmail-API fallback and an honest source/latency badge.
- ✅ **Realtime webhooks** — Corsair webhook endpoint wired for live Gmail /
  Calendar events (Ngrok optional for local tunneling).
- ⏳ **Agent chat via Corsair MCP / priority triage** — scaffolded for; the AI
  layer is intentionally pluggable (see "Where AI drops in" below).

## Architecture

```
src/
  app/
    _components/
      command-inbox.tsx   # 3-pane shell, keyboard nav, state
      command-palette.tsx # ⌘K palette
      compose-modal.tsx    # send email
      invite-modal.tsx     # create calendar invite
      format.ts            # date/avatar helpers
    api/webhooks/route.ts  # Corsair realtime webhooks
    page.tsx
  server/
    corsair.ts             # Corsair client (Gmail + Calendar + multitenancy)
    gmail-service.ts       # header parsing, MIME body decode, RFC822 encoder
    api/routers/
      gmail.ts             # list / search / thread / archive / setRead / send
      calendar.ts          # events / createInvite
```

### Where AI drops in (next step)

The search procedure already isolates "find relevant threads"; a triage field
(`priority`) on `InboxRow` plus a cheap LLM pass over subject+snippet would light
up an "Important" view. An agent-chat panel can call the same tRPC mutations
(`gmail.send`, `calendar.createInvite`) the UI uses — or Corsair's MCP — to act
on natural-language commands like *"invite friend@corsair.dev at 9 AM Thursday."*

## Running locally

```bash
# 1. Postgres (Docker helper provided)
./start-database.sh

# 2. Env
cp .env.example .env
#   DATABASE_URL=postgresql://postgres:password@localhost:5432/google-demo
#   CORSAIR_KEK=<32-byte base64 key>

# 3. Connect Gmail + Calendar through Corsair (see Corsair setup videos),
#    then run migrations and start
npm install
npm run db:push
npm run dev
```

Open http://localhost:3000. Press `⌘K` for the command palette, `/` to search.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `J` / `K` | Move selection down / up |
| `↵` | Open selected thread |
| `E` | Archive |
| `C` | Compose |
| `I` | New calendar invite |
| `R` | Refresh inbox + calendar |
| `/` | Focus search |
| `⌘K` / `Ctrl K` | Command palette |
| `Esc` | Close reader / palette / back to inbox |

---

Built with **Corsair** · *Builder Mode On | MacBook Giveaway Hackathon*
