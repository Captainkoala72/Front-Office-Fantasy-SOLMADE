"use client";

import { useEffect, type PropsWithChildren, type ReactNode } from "react";
import { Check, ChevronDown, Globe2, X } from "lucide-react";
import { getModel, getProvider, MODELS, PROVIDERS } from "../models";
import type { ProviderId, ReasoningEffort } from "../types";

export function Dialog({
  open,
  title,
  eyebrow,
  children,
  onClose,
  size = "medium",
  footer,
}: PropsWithChildren<{
  open: boolean;
  title: string;
  eyebrow?: string;
  onClose: () => void;
  size?: "small" | "medium" | "large";
  footer?: ReactNode;
}>) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    document.body.classList.add("dialog-open");
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.classList.remove("dialog-open");
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className={`dialog-card dialog-${size}`} role="dialog" aria-modal="true" aria-labelledby="dialog-title">
        <header className="dialog-header">
          <div>
            {eyebrow && <p className="eyebrow">{eyebrow}</p>}
            <h2 id="dialog-title">{title}</h2>
          </div>
          <button className="icon-button" type="button" onClick={onClose} aria-label="Close dialog">
            <X size={19} />
          </button>
        </header>
        <div className="dialog-body">{children}</div>
        {footer && <footer className="dialog-footer">{footer}</footer>}
      </section>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Delete",
  destructive = true,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      title={title}
      onClose={onClose}
      size="small"
      footer={
        <>
          <button className="button button-ghost" type="button" onClick={onClose}>Cancel</button>
          <button className={`button ${destructive ? "button-danger" : "button-primary"}`} type="button" onClick={onConfirm}>
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className="confirm-copy">{description}</p>
    </Dialog>
  );
}

export function ProviderMark({ provider, size = "normal" }: { provider: ProviderId; size?: "small" | "normal" }) {
  const info = getProvider(provider);
  return (
    <span className={`provider-mark provider-mark-${size}`} style={{ "--provider-color": info.accent } as React.CSSProperties} aria-hidden="true">
      {info.name.slice(0, 1)}
    </span>
  );
}

export function ModelControls({
  modelId,
  effort,
  onModelChange,
  onEffortChange,
  compact = false,
}: {
  modelId: string;
  effort: ReasoningEffort;
  onModelChange: (modelId: string) => void;
  onEffortChange: (effort: ReasoningEffort) => void;
  compact?: boolean;
}) {
  const selected = getModel(modelId);
  return (
    <div className={`model-controls ${compact ? "model-controls-compact" : ""}`}>
      <label className="select-wrap model-select">
        <span className="sr-only">AI model</span>
        <ProviderMark provider={selected.provider} size="small" />
        <select value={selected.id} onChange={(event) => onModelChange(event.target.value)} aria-label="AI model">
          {PROVIDERS.map((provider) => (
            <optgroup label={provider.name} key={provider.id}>
              {MODELS.filter((model) => model.provider === provider.id).map((model) => (
                <option value={model.id} key={model.id}>{model.displayName}</option>
              ))}
            </optgroup>
          ))}
        </select>
        <ChevronDown size={14} className="select-chevron" />
      </label>
      <label className="select-wrap effort-select">
        <span className="sr-only">Reasoning effort</span>
        <select value={effort} onChange={(event) => onEffortChange(event.target.value as ReasoningEffort)} aria-label="Reasoning effort">
          {selected.efforts.map((value) => <option value={value} key={value}>{value} reasoning</option>)}
        </select>
        <ChevronDown size={14} className="select-chevron" />
      </label>
      {!compact && (
        <span className="native-search-chip" title={`${getProvider(selected.provider).name} native web search is required for every request`}>
          <Globe2 size={13} /> Native search
        </span>
      )}
    </div>
  );
}

export function Toast({ message, kind = "success" }: { message: string; kind?: "success" | "error" }) {
  return (
    <div className={`toast toast-${kind}`} role="status">
      <span className="toast-icon">{kind === "success" ? <Check size={15} /> : <X size={15} />}</span>
      {message}
    </div>
  );
}
