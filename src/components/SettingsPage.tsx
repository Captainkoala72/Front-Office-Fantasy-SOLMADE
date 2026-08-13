"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Database,
  Download,
  FileJson,
  Globe2,
  HardDrive,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  Menu,
  RefreshCw,
  RotateCcw,
  Settings2,
  ShieldCheck,
  Upload,
  XCircle,
} from "lucide-react";
import { DEFAULT_SYSTEM_PROMPT } from "../data";
import { getModel, MODELS, PROVIDERS } from "../models";
import type { AppData, AppSettings, ProviderConnections, ProviderId, ReasoningEffort } from "../types";
import { ModelControls, ProviderMark } from "./ui";

const emptyConnections = (): ProviderConnections => Object.fromEntries(
  PROVIDERS.map((provider) => [provider.id, { configured: false }]),
) as ProviderConnections;

function parseConnections(payload: unknown): ProviderConnections {
  const connections = emptyConnections();
  if (!payload || typeof payload !== "object") return connections;
  const root = payload as Record<string, unknown>;
  const values = root.providers && typeof root.providers === "object"
    ? root.providers as Record<string, unknown>
    : root.configured && typeof root.configured === "object"
      ? root.configured as Record<string, unknown>
      : root;
  PROVIDERS.forEach((provider) => {
    const raw = values[provider.id] ?? values[provider.envName] ?? values[`${provider.id}Configured`];
    if (typeof raw === "boolean") connections[provider.id] = { configured: raw };
    else if (raw && typeof raw === "object") {
      const item = raw as Record<string, unknown>;
      connections[provider.id] = {
        configured: Boolean(item.configured ?? item.connected ?? item.available ?? item.hasKey),
        message: item.message ? String(item.message) : undefined,
      };
    }
  });
  return connections;
}

export function SettingsPage({
  settings,
  data,
  onOpenMenu,
  onSettingsChange,
  onExport,
  onImport,
  onReset,
}: {
  settings: AppSettings;
  data: AppData;
  onOpenMenu: () => void;
  onSettingsChange: (settings: AppSettings) => void;
  onExport: () => void;
  onImport: (file: File) => void;
  onReset: () => void;
}) {
  const [connections, setConnections] = useState<ProviderConnections>(emptyConnections);
  const [checking, setChecking] = useState(true);
  const [statusError, setStatusError] = useState("");
  const importRef = useRef<HTMLInputElement>(null);

  const refreshStatus = useCallback(async () => {
    setChecking(true);
    setStatusError("");
    try {
      const response = await fetch("/api/status", { headers: { Accept: "application/json" } });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error("The server status endpoint did not respond.");
      setConnections(parseConnections(payload));
    } catch (error) {
      setConnections(emptyConnections());
      setStatusError(error instanceof Error ? error.message : "Could not check provider status.");
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => { void refreshStatus(); }, [refreshStatus]);

  const changeModel = (modelId: string) => {
    const model = getModel(modelId);
    onSettingsChange({
      ...settings,
      defaultModelId: model.id,
      defaultEffort: model.efforts.includes(settings.defaultEffort) ? settings.defaultEffort : model.efforts[0],
    });
  };

  const chatCount = data.chats.length;
  const rosterCount = data.leagues.filter((league) => league.roster).length;

  return (
    <main className="main-panel settings-panel">
      <header className="settings-topbar">
        <div className="settings-title">
          <button className="mobile-menu-button" type="button" onClick={onOpenMenu} aria-label="Open navigation"><Menu size={20} /></button>
          <div><p>Workspace</p><h1>Settings</h1></div>
        </div>
        <span className="autosave-state"><CheckCircle2 size={14} /> Changes save automatically</span>
      </header>

      <div className="settings-scroll">
        <div className="settings-intro">
          <p className="eyebrow">Your control room</p>
          <h2>Model behavior, providers, and private data.</h2>
          <p>These defaults apply to new chats. You can still switch models and reasoning effort before any individual message.</p>
        </div>

        <section className="settings-card">
          <header className="settings-card-heading">
            <span className="settings-icon"><Bot size={19} /></span>
            <div><h3>Assistant instructions</h3><p>The master system prompt attached to every league and conversation.</p></div>
            <button className="button button-ghost button-small" type="button" onClick={() => onSettingsChange({ ...settings, systemPrompt: DEFAULT_SYSTEM_PROMPT })}><RotateCcw size={13} /> Restore default</button>
          </header>
          <label className="field system-prompt-field">
            <span>Global system instructions</span>
            <textarea value={settings.systemPrompt} onChange={(event) => onSettingsChange({ ...settings, systemPrompt: event.target.value })} spellCheck={true} rows={11} />
            <small>{settings.systemPrompt.length.toLocaleString()} characters · League details and confirmed roster data are appended separately at request time.</small>
          </label>
        </section>

        <section className="settings-card">
          <header className="settings-card-heading">
            <span className="settings-icon"><Settings2 size={19} /></span>
            <div><h3>Model defaults</h3><p>Choose the starting model for new conversations and image extraction.</p></div>
          </header>
          <div className="model-defaults-grid">
            <div className="setting-block">
              <label>New chat model</label>
              <ModelControls
                modelId={settings.defaultModelId}
                effort={settings.defaultEffort}
                onModelChange={changeModel}
                onEffortChange={(effort: ReasoningEffort) => onSettingsChange({ ...settings, defaultEffort: effort })}
              />
              <p>Each sent message records its exact provider, model, and reasoning level.</p>
            </div>
            <div className="setting-block">
              <label htmlFor="extraction-model">Roster extraction model</label>
              <div className="select-with-icon">
                <ProviderMark provider={getModel(settings.extractionModelId).provider} size="small" />
                <select id="extraction-model" value={settings.extractionModelId} onChange={(event) => onSettingsChange({ ...settings, extractionModelId: event.target.value })}>
                  {MODELS.filter((model) => model.supportsVision).map((model) => <option key={model.id} value={model.id}>{model.displayName}</option>)}
                </select>
              </div>
              <p>This vision-capable model converts roster screenshots into editable structured data.</p>
            </div>
          </div>
        </section>

        <section className="settings-card">
          <header className="settings-card-heading">
            <span className="settings-icon"><KeyRound size={19} /></span>
            <div><h3>Provider connections</h3><p>API keys remain server-side and are never stored in this browser.</p></div>
            <button className="button button-ghost button-small" type="button" onClick={() => void refreshStatus()} disabled={checking}><RefreshCw size={13} className={checking ? "spin" : ""} /> Check again</button>
          </header>
          <div className="secret-callout">
            <LockKeyhole size={17} />
            <p><strong>Configure keys in your deployment environment.</strong> Your <code>.env</code> should contain API keys only. This page reports whether each key is available to the server; it never reveals or edits the secret itself.</p>
          </div>
          <div className="provider-grid">
            {PROVIDERS.map((provider) => {
              const status = connections[provider.id];
              return (
                <div className={`provider-status ${status.configured ? "connected" : "missing"}`} key={provider.id}>
                  <ProviderMark provider={provider.id} />
                  <div><strong>{provider.name}</strong><code>{provider.envName}</code></div>
                  <span>{checking ? <LoaderCircle size={14} className="spin" /> : status.configured ? <><CheckCircle2 size={13} /> Ready</> : <><XCircle size={13} /> Missing</>}</span>
                </div>
              );
            })}
          </div>
          {statusError && <p className="inline-error status-error"><AlertCircle size={14} />{statusError}</p>}
          <div className="native-search-note"><Globe2 size={16} /><span><strong>Strict native search</strong><small>Chat requests use only the selected provider's own web-search capability. There is no silent fallback to a different provider.</small></span></div>
        </section>

        <section className="settings-card data-card">
          <header className="settings-card-heading">
            <span className="settings-icon"><Database size={19} /></span>
            <div><h3>Workspace data</h3><p>Back up or move your leagues, rosters, instructions, and chat history.</p></div>
          </header>
          <div className="local-data-callout">
            <HardDrive size={21} />
            <div><strong>Saved in this browser on this device</strong><p>Your workspace uses IndexedDB—not an account or cloud database. Export a backup before clearing browser data or moving to another device.</p></div>
          </div>
          <div className="data-stats">
            <span><strong>{data.leagues.length}</strong> leagues</span>
            <span><strong>{chatCount}</strong> chats</span>
            <span><strong>{rosterCount}</strong> roster images</span>
          </div>
          <div className="data-actions-grid">
            <button type="button" onClick={onExport}><span><Download size={18} /></span><div><strong>Export backup</strong><small>Download one portable JSON file</small></div></button>
            <button type="button" onClick={() => importRef.current?.click()}><span><Upload size={18} /></span><div><strong>Import backup</strong><small>Replace this workspace from JSON</small></div></button>
            <button className="danger-data-action" type="button" onClick={onReset}><span><RefreshCw size={18} /></span><div><strong>Reset workspace</strong><small>Erase all local leagues and chats</small></div></button>
          </div>
          <input
            ref={importRef}
            className="sr-only"
            type="file"
            accept="application/json,.json"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onImport(file);
              event.target.value = "";
            }}
          />
          <p className="backup-detail"><FileJson size={13} /> Backups include uploaded roster images as data URLs and may be larger than a typical JSON file.</p>
        </section>

        <div className="settings-security-footer"><ShieldCheck size={17} /><span><strong>Privacy boundary</strong> · Prompts, league context, and roster data leave the browser only when sent to the AI provider you selected.</span></div>
      </div>
    </main>
  );
}
