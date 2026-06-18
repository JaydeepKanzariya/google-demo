"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/trpc/react";
import { defaultStart, plusHour } from "./format";
import {
  ModalShell,
  Field,
  inputCls,
  btnGhost,
  btnPrimary,
} from "./compose-modal";

export function InviteModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated?: () => void;
}) {
  const [summary, setSummary] = useState("");
  const [attendees, setAttendees] = useState("");
  const [start, setStart] = useState(defaultStart());
  const [end, setEnd] = useState(plusHour(defaultStart()));
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const titleRef = useRef<HTMLInputElement>(null);

  const create = api.calendar.createInvite.useMutation({
    onSuccess: () => {
      onCreated?.();
      onClose();
    },
  });

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  const submit = () => {
    if (!summary.trim()) return;
    const emails = attendees
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter((s) => s.includes("@"));
    create.mutate({
      summary: summary.trim(),
      description: description.trim() || undefined,
      location: location.trim() || undefined,
      start: new Date(start).toISOString(),
      end: new Date(end).toISOString(),
      attendees: emails,
    });
  };

  return (
    <ModalShell title="New calendar invite" onClose={onClose}>
      <Field label="Title">
        <input
          ref={titleRef}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          placeholder="Sync with the team"
          className={inputCls}
        />
      </Field>
      <Field label="Guests">
        <input
          value={attendees}
          onChange={(e) => setAttendees(e.target.value)}
          placeholder="friend@corsair.dev, other@x.com"
          className={inputCls}
        />
      </Field>
      <div className="flex gap-3">
        <Field label="Start">
          <input
            type="datetime-local"
            value={start}
            onChange={(e) => {
              setStart(e.target.value);
              setEnd(plusHour(e.target.value));
            }}
            className={inputCls}
          />
        </Field>
        <Field label="End">
          <input
            type="datetime-local"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
            className={inputCls}
          />
        </Field>
      </div>
      <Field label="Location">
        <input
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          placeholder="Google Meet / Office"
          className={inputCls}
        />
      </Field>
      <textarea
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="Agenda / notes…"
        rows={3}
        className="w-full resize-none rounded-lg border border-[var(--color-line)] bg-[var(--color-panel-2)] px-3 py-2 text-sm outline-none placeholder:text-[var(--color-muted)] focus:border-[var(--color-accent)]"
      />

      {create.error && (
        <p className="text-xs text-red-400">{create.error.message}</p>
      )}

      <div className="flex items-center justify-between pt-1">
        <span className="text-[11px] text-[var(--color-muted)]">
          Invites emailed to guests · Corsair
        </span>
        <div className="flex gap-2">
          <button onClick={onClose} className={btnGhost}>
            Cancel
          </button>
          <button
            onClick={submit}
            disabled={create.isPending || !summary.trim()}
            className={btnPrimary}
          >
            {create.isPending ? "Creating…" : "Send invite"}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
