"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/trpc/react";

export function ComposeModal({
  onClose,
  onSent,
  defaultTo = "",
  defaultSubject = "",
}: {
  onClose: () => void;
  onSent?: () => void;
  defaultTo?: string;
  defaultSubject?: string;
}) {
  const [to, setTo] = useState(defaultTo);
  const [subject, setSubject] = useState(defaultSubject);
  const [body, setBody] = useState("");
  const toRef = useRef<HTMLInputElement>(null);

  const send = api.gmail.send.useMutation({
    onSuccess: () => {
      onSent?.();
      onClose();
    },
  });

  useEffect(() => {
    toRef.current?.focus();
  }, []);

  const submit = () => {
    if (!to.trim()) return;
    send.mutate({ to: to.trim(), subject, body });
  };

  return (
    <ModalShell title="New message" onClose={onClose}>
      <Field label="To">
        <input
          ref={toRef}
          value={to}
          onChange={(e) => setTo(e.target.value)}
          placeholder="friend@corsair.dev"
          className={inputCls}
        />
      </Field>
      <Field label="Subject">
        <input
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Subject"
          className={inputCls}
        />
      </Field>
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") submit();
        }}
        placeholder="Write your message…   (⌘↵ to send)"
        rows={8}
        className="w-full resize-none rounded-lg border border-[var(--color-line)] bg-[var(--color-panel-2)] px-3 py-2 text-sm outline-none placeholder:text-[var(--color-muted)] focus:border-[var(--color-accent)]"
      />

      {send.error && (
        <p className="text-xs text-red-400">{send.error.message}</p>
      )}

      <div className="flex items-center justify-between pt-1">
        <span className="text-[11px] text-[var(--color-muted)]">
          Sent via Gmail · Corsair
        </span>
        <div className="flex gap-2">
          <button onClick={onClose} className={btnGhost}>
            Cancel
          </button>
          <button
            onClick={submit}
            disabled={send.isPending || !to.trim()}
            className={btnPrimary}
          >
            {send.isPending ? "Sending…" : "Send"}
            <span className="kbd ml-2">⌘↵</span>
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

// --- shared modal primitives (used by compose + invite) --------------------

export function ModalShell({
  title,
  children,
  onClose,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-[10vh]"
      onClick={onClose}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div
        className="animate-in w-full max-w-xl rounded-xl border border-[var(--color-line)] bg-[var(--color-panel)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-[var(--color-line)] px-5 py-3 text-sm font-semibold">
          {title}
        </div>
        <div className="space-y-3 p-5">{children}</div>
      </div>
    </div>
  );
}

export function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex items-center gap-3">
      <span className="w-16 shrink-0 text-xs text-[var(--color-muted)]">
        {label}
      </span>
      <div className="flex-1">{children}</div>
    </label>
  );
}

export const inputCls =
  "w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-panel-2)] px-3 py-2 text-sm outline-none placeholder:text-[var(--color-muted)] focus:border-[var(--color-accent)]";
export const btnGhost =
  "rounded-lg border border-[var(--color-line)] px-3 py-1.5 text-xs hover:border-[var(--color-accent)]";
export const btnPrimary =
  "flex items-center rounded-lg bg-[var(--color-accent)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40";
