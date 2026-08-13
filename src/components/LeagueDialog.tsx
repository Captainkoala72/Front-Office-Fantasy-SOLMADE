"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FileJson,
  ImagePlus,
  LoaderCircle,
  Plus,
  RotateCcw,
  Table2,
  Trash2,
  Upload,
} from "lucide-react";
import { createLeague, makeId, normalizeRosterPlayers } from "../data";
import { getModel, MODELS } from "../models";
import type { League, RosterPlayer } from "../types";
import { Dialog } from "./ui";

type EditorTab = "details" | "roster";
type ReviewMode = "table" | "json";

const INPUT_ACCEPT = "image/png,image/jpeg,image/webp";
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const cleanLeagueForApi = (league: League) => ({
  name: league.name,
  teamName: league.teamName,
  teamCount: league.teamCount,
  scoring: league.scoring,
  leagueType: league.leagueType,
  format: league.format,
  specialInstructions: league.specialInstructions,
  season: league.seasonEnabled ? league.season : undefined,
  week: league.seasonEnabled ? league.week : undefined,
});

function playerForJson(player: RosterPlayer) {
  return {
    name: player.name,
    position: player.position,
    nflTeam: player.nflTeam,
    slot: player.slot,
    ...(player.status ? { status: player.status } : {}),
  };
}

export function LeagueDialog({
  open,
  initialLeague,
  extractionModelId,
  onClose,
  onSave,
  onRequestDelete,
}: {
  open: boolean;
  initialLeague?: League;
  extractionModelId: string;
  onClose: () => void;
  onSave: (league: League) => void;
  onRequestDelete?: (league: League) => void;
}) {
  const [draft, setDraft] = useState<League>(() => initialLeague ? structuredClone(initialLeague) : createLeague());
  const [tab, setTab] = useState<EditorTab>(initialLeague?.name ? "details" : "details");
  const [reviewMode, setReviewMode] = useState<ReviewMode>("table");
  const [jsonDraft, setJsonDraft] = useState(() => JSON.stringify((initialLeague?.roster?.players ?? []).map(playerForJson), null, 2));
  const [jsonError, setJsonError] = useState("");
  const [formError, setFormError] = useState("");
  const [extractError, setExtractError] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const extractionModel = getModel(extractionModelId);

  const isNew = !initialLeague;
  const rosterConfirmed = Boolean(draft.roster?.confirmedAt);
  const playerCount = draft.roster?.players.length ?? 0;
  const positionSummary = useMemo(() => {
    const counts = (draft.roster?.players ?? []).reduce<Record<string, number>>((all, player) => {
      const position = player.position.trim().toUpperCase() || "?";
      all[position] = (all[position] ?? 0) + 1;
      return all;
    }, {});
    return Object.entries(counts).map(([position, count]) => `${count} ${position}`).join(" · ");
  }, [draft.roster?.players]);

  const update = <K extends keyof League>(key: K, value: League[K]) => {
    setDraft((current) => ({ ...current, [key]: value, updatedAt: new Date().toISOString() }));
  };

  const updatePlayer = (id: string, field: keyof RosterPlayer, value: string) => {
    setDraft((current) => {
      if (!current.roster) return current;
      const players = current.roster.players.map((player) => player.id === id ? { ...player, [field]: value } : player);
      return {
        ...current,
        roster: { ...current.roster, players, confirmedAt: undefined },
        updatedAt: new Date().toISOString(),
      };
    });
  };

  const setPlayers = (players: RosterPlayer[]) => {
    setDraft((current) => current.roster ? {
      ...current,
      roster: { ...current.roster, players, confirmedAt: undefined },
      updatedAt: new Date().toISOString(),
    } : current);
    setJsonDraft(JSON.stringify(players.map(playerForJson), null, 2));
  };

  const extractRoster = async (imageDataUrl: string, imageName: string) => {
    setExtracting(true);
    setExtractError("");
    setDraft((current) => ({
      ...current,
      roster: { imageDataUrl, imageName, players: [], extractedAt: undefined, confirmedAt: undefined },
    }));
    try {
      const response = await fetch("/api/roster/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageDataUrl,
          model: extractionModel.id,
          effort: extractionModel.efforts.includes("high") ? "high" : extractionModel.efforts[0],
          league: cleanLeagueForApi(draft),
        }),
      });
      const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
      if (!response.ok) {
        const nestedError = payload.error && typeof payload.error === "object" ? payload.error as Record<string, unknown> : undefined;
        throw new Error(String(nestedError?.message || payload.error || payload.message || "The roster could not be read."));
      }
      const nestedRoster = payload.roster && typeof payload.roster === "object" ? payload.roster as Record<string, unknown> : undefined;
      const nestedData = payload.data && typeof payload.data === "object" ? payload.data as Record<string, unknown> : undefined;
      const players = normalizeRosterPlayers(payload.players ?? nestedRoster?.players ?? nestedData?.players ?? payload.roster);
      const rawText = String(payload.rawText ?? nestedRoster?.rawText ?? nestedData?.rawText ?? "");
      setDraft((current) => ({
        ...current,
        roster: {
          imageDataUrl,
          imageName,
          players,
          rawText,
          extractedAt: new Date().toISOString(),
        },
        updatedAt: new Date().toISOString(),
      }));
      setJsonDraft(JSON.stringify(players.map(playerForJson), null, 2));
      if (!players.length) setExtractError("No players were found. You can add them manually below or try a clearer screenshot.");
    } catch (error) {
      setExtractError(error instanceof Error ? error.message : "The roster could not be read.");
    } finally {
      setExtracting(false);
    }
  };

  const handleFile = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setExtractError("Choose a PNG, JPEG, or WebP roster screenshot.");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setExtractError("That image is over 5 MB. Crop or compress it, then try again.");
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setExtractError("The selected image could not be opened.");
    reader.onload = () => void extractRoster(String(reader.result), file.name);
    reader.readAsDataURL(file);
  };

  const applyJson = () => {
    try {
      const parsed = JSON.parse(jsonDraft) as unknown;
      if (!Array.isArray(parsed)) throw new Error("Use a JSON array with one object per player.");
      setPlayers(normalizeRosterPlayers(parsed));
      setJsonError("");
      setReviewMode("table");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "Invalid JSON.");
    }
  };

  const confirmRoster = () => {
    setDraft((current) => current.roster ? {
      ...current,
      roster: { ...current.roster, confirmedAt: new Date().toISOString() },
      updatedAt: new Date().toISOString(),
    } : current);
  };

  const submit = () => {
    if (!draft.name.trim() || !draft.teamName.trim()) {
      setFormError("Add both a league name and your fantasy team name.");
      setTab("details");
      return;
    }
    if (draft.teamCount < 2 || draft.teamCount > 32) {
      setFormError("League size must be between 2 and 32 teams.");
      setTab("details");
      return;
    }
    onSave({ ...draft, name: draft.name.trim(), teamName: draft.teamName.trim(), updatedAt: new Date().toISOString() });
  };

  return (
    <Dialog
      open={open}
      title={isNew ? "Add a fantasy league" : `Edit ${draft.name}`}
      eyebrow={isNew ? "New team workspace" : "League settings"}
      onClose={onClose}
      size="large"
      footer={
        <div className="spread-footer">
          <div>
            {!isNew && onRequestDelete && (
              <button className="button button-text-danger" type="button" onClick={() => onRequestDelete(draft)}>
                <Trash2 size={15} /> Delete league
              </button>
            )}
          </div>
          <div className="button-row">
            <button className="button button-ghost" type="button" onClick={onClose}>Cancel</button>
            <button className="button button-primary" type="button" onClick={submit}>
              {isNew ? "Create league" : "Save changes"}
            </button>
          </div>
        </div>
      }
    >
      <div className="dialog-tabs" role="tablist" aria-label="League editor sections">
        <button type="button" className={tab === "details" ? "active" : ""} onClick={() => setTab("details")} role="tab" aria-selected={tab === "details"}>League details</button>
        <button type="button" className={tab === "roster" ? "active" : ""} onClick={() => setTab("roster")} role="tab" aria-selected={tab === "roster"}>
          Roster screenshot
          {rosterConfirmed && <CheckCircle2 size={14} aria-label="Roster confirmed" />}
        </button>
      </div>

      {tab === "details" ? (
        <div className="form-section">
          <div className="field-grid field-grid-2">
            <label className="field">
              <span>League name</span>
              <input autoFocus value={draft.name} onChange={(event) => update("name", event.target.value)} placeholder="Sunday Night Syndicate" />
            </label>
            <label className="field">
              <span>Your team name</span>
              <input value={draft.teamName} onChange={(event) => update("teamName", event.target.value)} placeholder="Fourth & Lavender" />
            </label>
          </div>
          <div className="field-grid field-grid-4">
            <label className="field">
              <span>Teams</span>
              <input type="number" min={2} max={32} value={draft.teamCount} onChange={(event) => update("teamCount", Number(event.target.value))} />
            </label>
            <label className="field">
              <span>Scoring</span>
              <select value={draft.scoring} onChange={(event) => update("scoring", event.target.value as League["scoring"])}>
                <option>PPR</option><option>Half-PPR</option><option value="Standard">No PPR</option>
              </select>
            </label>
            <label className="field">
              <span>League type</span>
              <select value={draft.leagueType} onChange={(event) => update("leagueType", event.target.value as League["leagueType"])}>
                <option>Redraft</option><option>Keeper</option><option>Dynasty</option><option>Best Ball</option>
              </select>
            </label>
            <label className="field">
              <span>Format</span>
              <select value={draft.format} onChange={(event) => update("format", event.target.value as League["format"])}>
                <option>1QB</option><option>Superflex</option><option>2QB</option><option>TE Premium</option><option>IDP</option><option>Custom</option>
              </select>
            </label>
          </div>
          <label className="field">
            <span>Special league instructions <small>Optional</small></span>
            <textarea rows={4} value={draft.specialInstructions} onChange={(event) => update("specialInstructions", event.target.value)} placeholder="Example: 6-point passing TDs, two flex spots, $200 FAAB, keep up to three players…" />
            <small>These rules are attached to every message in this league.</small>
          </label>
          <div className="season-panel">
            <label className="switch-line">
              <input type="checkbox" checked={draft.seasonEnabled} onChange={(event) => update("seasonEnabled", event.target.checked)} />
              <span className="switch" aria-hidden="true"><span /></span>
              <span><strong>Pin NFL season and week</strong><small>Optional context for historical, draft, or in-season advice.</small></span>
            </label>
            {draft.seasonEnabled && (
              <div className="season-fields">
                <label className="field"><span>Season</span><input type="number" min={2000} max={2100} value={draft.season ?? ""} onChange={(event) => update("season", Number(event.target.value))} /></label>
                <label className="field"><span>NFL week</span><input type="number" min={1} max={25} value={draft.week ?? ""} onChange={(event) => update("week", event.target.value ? Number(event.target.value) : undefined)} placeholder="1–25" /></label>
              </div>
            )}
          </div>
          {formError && <p className="inline-error"><AlertCircle size={15} />{formError}</p>}
          <button className="roster-nudge" type="button" onClick={() => setTab("roster")}>
            <span className="roster-nudge-icon"><ImagePlus size={20} /></span>
            <span><strong>{draft.roster ? "Review your saved roster" : "Add your roster screenshot"}</strong><small>The AI gives better advice when it knows every player on your team.</small></span>
            <span aria-hidden="true">→</span>
          </button>
        </div>
      ) : (
        <div className="roster-section">
          {!draft.roster ? (
            <button
              className={`upload-zone ${dragging ? "dragging" : ""}`}
              type="button"
              onClick={() => inputRef.current?.click()}
              onDragEnter={(event) => { event.preventDefault(); setDragging(true); }}
              onDragOver={(event) => event.preventDefault()}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => { event.preventDefault(); setDragging(false); handleFile(event.dataTransfer.files[0]); }}
            >
              <span className="upload-icon"><Upload size={25} /></span>
              <strong>Drop in your roster screenshot</strong>
              <span>or click to choose an image · PNG, JPEG, or WebP · 5 MB max</span>
              <small>For best results, include player names, positions, and lineup slots in one clear image.</small>
            </button>
          ) : (
            <>
              <div className="roster-preview-bar">
                <img src={draft.roster.imageDataUrl} alt="Uploaded fantasy roster" />
                <div>
                  <strong>{draft.roster.imageName}</strong>
                  <span>{extracting ? "Reading the lineup…" : rosterConfirmed ? `${playerCount} players · roster confirmed` : `${playerCount} players · review required`}</span>
                  {positionSummary && <small>{positionSummary}</small>}
                </div>
                <button className="button button-ghost button-small" type="button" onClick={() => inputRef.current?.click()} disabled={extracting}>
                  <RotateCcw size={14} /> Replace
                </button>
              </div>

              {extracting ? (
                <div className="extracting-state">
                  <LoaderCircle size={29} className="spin" />
                  <strong>{extractionModel.displayName} is reading your roster</strong>
                  <span>Identifying names, positions, NFL teams, and lineup slots…</span>
                </div>
              ) : (
                <>
                  <div className="review-heading">
                    <div>
                      <p className="eyebrow">Extraction review</p>
                      <h3>Check every player before saving</h3>
                    </div>
                    <div className="segmented-control" aria-label="Roster editor format">
                      <button type="button" className={reviewMode === "table" ? "active" : ""} onClick={() => setReviewMode("table")}><Table2 size={14} /> Table</button>
                      <button type="button" className={reviewMode === "json" ? "active" : ""} onClick={() => { setJsonDraft(JSON.stringify((draft.roster?.players ?? []).map(playerForJson), null, 2)); setReviewMode("json"); }}><FileJson size={14} /> JSON</button>
                    </div>
                  </div>

                  {reviewMode === "table" ? (
                    <div className="roster-table-wrap">
                      <table className="roster-table">
                        <thead><tr><th>Player</th><th>Pos</th><th>NFL</th><th>Roster slot</th><th><span className="sr-only">Remove</span></th></tr></thead>
                        <tbody>
                          {(draft.roster?.players ?? []).map((player) => (
                            <tr key={player.id}>
                              <td><input aria-label="Player name" value={player.name} onChange={(event) => updatePlayer(player.id, "name", event.target.value)} /></td>
                              <td><input aria-label={`${player.name} position`} value={player.position} onChange={(event) => updatePlayer(player.id, "position", event.target.value)} /></td>
                              <td><input aria-label={`${player.name} NFL team`} value={player.nflTeam} onChange={(event) => updatePlayer(player.id, "nflTeam", event.target.value)} /></td>
                              <td><input aria-label={`${player.name} roster slot`} value={player.slot} onChange={(event) => updatePlayer(player.id, "slot", event.target.value)} /></td>
                              <td><button type="button" className="table-action" onClick={() => setPlayers((draft.roster?.players ?? []).filter((item) => item.id !== player.id))} aria-label={`Remove ${player.name}`}><Trash2 size={14} /></button></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {!playerCount && <p className="table-empty">No players yet. Add them manually or replace the screenshot.</p>}
                      <button className="button button-dashed" type="button" onClick={() => setPlayers([...(draft.roster?.players ?? []), { id: makeId("player"), name: "", position: "", nflTeam: "", slot: "Bench" }])}>
                        <Plus size={15} /> Add player
                      </button>
                    </div>
                  ) : (
                    <div className="json-editor">
                      <textarea value={jsonDraft} onChange={(event) => setJsonDraft(event.target.value)} spellCheck={false} aria-label="Editable roster JSON" />
                      {jsonError && <p className="inline-error"><AlertCircle size={14} />{jsonError}</p>}
                      <div className="json-actions"><span>Use an array of player objects.</span><button className="button button-secondary button-small" type="button" onClick={applyJson}>Apply JSON</button></div>
                    </div>
                  )}

                  <div className={`confirm-roster-bar ${rosterConfirmed ? "confirmed" : ""}`}>
                    <span>{rosterConfirmed ? <CheckCircle2 size={19} /> : <AlertCircle size={19} />}</span>
                    <div><strong>{rosterConfirmed ? "Roster confirmed" : "Does this roster look right?"}</strong><small>{rosterConfirmed ? "It will be included as structured context in every new message." : "Fix any extraction mistakes, then confirm the lineup."}</small></div>
                    {!rosterConfirmed && <button className="button button-primary button-small" type="button" onClick={confirmRoster} disabled={!playerCount}>Confirm roster</button>}
                  </div>
                </>
              )}
            </>
          )}
          <input ref={inputRef} className="sr-only" type="file" accept={INPUT_ACCEPT} onChange={(event) => handleFile(event.target.files?.[0])} />
          {extractError && <p className="inline-error"><AlertCircle size={15} />{extractError}</p>}
          <p className="privacy-note">Your screenshot and corrected roster stay in this browser's private local storage. The image is sent only to your configured extraction provider when you upload it.</p>
        </div>
      )}
    </Dialog>
  );
}
