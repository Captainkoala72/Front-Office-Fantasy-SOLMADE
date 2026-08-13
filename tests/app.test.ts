import assert from "node:assert/strict";
import test from "node:test";
import { MODEL_CATALOG } from "../server/catalog.js";
import { createApp } from "../server/index.js";
import { validateChatRequest } from "../server/validation.js";
import { MODELS } from "../src/models.js";

const validRequest = {
  model: "gpt-5.6-sol",
  effort: "high",
  systemPrompt: "Give careful fantasy football advice.",
  league: {
    id: "league-test",
    name: "Test League",
    teamName: "Test Team",
    teamCount: 12,
    scoring: "PPR",
    leagueType: "Redraft",
    format: "1QB",
    specialInstructions: "",
    season: 2026,
    week: 1,
  },
  roster: {
    confirmedAt: new Date().toISOString(),
    players: [
      { name: "Test Player", position: "WR", nflTeam: "BUF", slot: "FLEX" },
    ],
  },
  messages: [{ role: "user", content: "Who should I start?" }],
};

test("catalog exposes every requested model and current API aliases", () => {
  assert.equal(Object.keys(MODEL_CATALOG).length, 14);
  assert.equal(MODEL_CATALOG["gemini-3.1-pro"].apiModel, "gemini-3.1-pro-preview");
  assert.deepEqual(MODEL_CATALOG["gpt-5.5-pro"].efforts, ["medium", "high", "xhigh"]);
  for (const clientModel of MODELS) {
    const serverModel = MODEL_CATALOG[clientModel.id as keyof typeof MODEL_CATALOG];
    assert.ok(serverModel, `missing server model ${clientModel.id}`);
    assert.equal(clientModel.apiModelId, serverModel.apiModel);
    assert.deepEqual(clientModel.efforts, [...serverModel.efforts]);
  }
});

test("frontend chat payload normalizes league settings and confirmed roster", () => {
  const parsed = validateChatRequest(validRequest);
  assert.equal(parsed.league.scoring, "ppr");
  assert.equal(parsed.league.leagueType, "redraft");
  assert.equal(parsed.league.week, "1");
  assert.equal(parsed.roster?.data.players[0]?.rosterSlot, "FLEX");
});

test("unconfirmed roster extraction is never added to model context", () => {
  const request = structuredClone(validRequest);
  delete (request.roster as { confirmedAt?: string }).confirmedAt;
  assert.equal(validateChatRequest(request).roster, undefined);
});

test("status endpoint is healthy without exposing secret values", async () => {
  const server = createApp().listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const response = await fetch(`http://127.0.0.1:${address.port}/api/status`);
    assert.equal(response.status, 200);
    const body = await response.json() as Record<string, unknown>;
    assert.equal(body.ok, true);
    assert.equal(JSON.stringify(body).includes("API_KEY="), false);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
