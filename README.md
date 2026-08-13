# The Front Office

The Front Office is a private, multi-model AI command center for fantasy football. It keeps every league, roster, and conversation organized in one desktop-first workspace while remaining comfortable to use on a phone.

Choose a league, choose one model for the next message, and ask for start/sit analysis, waiver priorities, trade evaluation, dynasty strategy, draft preparation, injury context, or any other fantasy-football decision. Every chat request is grounded in that league's confirmed roster and settings and is required to use the selected provider's own native web-search tool.

## What it includes

- Multiple league workspaces with team name, league size, PPR / Half-PPR / Standard scoring, league type, lineup format, and custom instructions
- Optional NFL season and week context
- Screenshot-only roster import with vision extraction, confidence indicators, an editable review step, and explicit confirmation before the roster is used
- Separate chat history for each league, automatic chat titles, and archive / restore / delete controls
- One selected model per message, provider-specific reasoning controls, live delivery on streaming paths, and model metadata retained on every answer
- Persistent conversation context when switching providers or models inside a chat
- Search progress, citations, token usage, and clear upstream error states
- A customizable system prompt and all user-facing configuration in Settings
- Local-first persistence in IndexedDB plus JSON backup export/import
- A responsive lavender-and-gold interface set entirely in Oswald

The screenshot itself is used for roster extraction. After you review and confirm the result, the compact structured roster is attached to subsequent chat requests instead of repeatedly uploading the image to a provider.

## Supported models

| Provider | Models |
| --- | --- |
| Anthropic | Fable 5, Opus 5 |
| OpenAI | GPT-5.6 Sol, GPT-5.6 Terra, GPT-5.6 Luna, GPT-5.5 Pro, GPT-5.5 |
| xAI | Grok 4.6, Grok 4.5 |
| Google | Gemini 3.7 Flash, Gemini 3.1 Pro |
| Moonshot | Kimi K3 |
| DeepSeek | DeepSeek V4 Flash, DeepSeek V4 Pro |

Model access still depends on the provider, account, region, and API tier. A model listed in the interface can return an availability error if the corresponding provider has not enabled it for your key.

## Local setup

### Requirements

- Node.js 20.11 or newer
- npm
- At least one API key for the provider you plan to use

Clone the repository, install dependencies, and create your local environment file:

```bash
git clone <your-repository-url>
cd the-front-office
npm install
cp .env.example .env
```

On PowerShell, use `Copy-Item .env.example .env` for the final command.

The `.env` file is intentionally limited to these six server-side API-key secrets:

```dotenv
ANTHROPIC_API_KEY=
OPENAI_API_KEY=
XAI_API_KEY=
GEMINI_API_KEY=
MOONSHOT_API_KEY=
DEEPSEEK_API_KEY=
```

You may leave providers you do not use blank. Never commit `.env`; it is ignored by Git. Do not prefix any key with `VITE_`, because Vite-prefixed values are exposed to browser code.

Start the app:

```bash
npm run dev
```

Open the local address printed in the terminal (`http://localhost:3000` by default). Use Settings -> Provider status to confirm which server-side keys are available, then create a league and upload its roster screenshot.

## npm commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Express API and Vite development server |
| `npm run build` | Type-check and create the production client bundle |
| `npm run check` | Run TypeScript validation without building |
| `npm test` | Run the model-catalog, payload, roster-safety, and API health checks |
| `npm start` | Serve the production application after `npm run build` |

Run `npm run check` and `npm run build` before pushing a deployment commit.

## GitHub to Google AI Studio

1. Create a GitHub repository and push this project. Confirm that `.env` is absent and `.env.example` contains blank values.
2. Open [Google AI Studio Build mode](https://aistudio.google.com/), select **Add files (+) -> Import from GitHub**, authorize GitHub if prompted, and choose the repository and branch.
3. In the imported app, open **Settings -> Secrets**. Add the six environment-variable names shown above with their real values. AI Studio may provision `GEMINI_API_KEY` automatically; verify that its name matches the app rather than creating a browser-side key.
4. Let AI Studio install dependencies, then verify the preview, roster extraction, one chat request, citations, and the browser console.
5. Select **Publish** to deploy the full-stack app to Cloud Run. Starter-tier availability and Cloud billing requirements depend on your Google account.

Google documents both [GitHub import in Build mode](https://ai.google.dev/gemini-api/docs/aistudio-build-mode) and [AI Studio deployment options](https://ai.google.dev/gemini-api/docs/aistudio-deploying). The imported project needs the Node.js server: deploying only the generated `dist/` directory would omit the API proxy and must not be used for this app.

Repository commits remain the durable source of truth. Review AI Studio-generated changes before committing them back, and do not assume an unreviewed two-way merge is conflict-free.

## Persistence and backups

Leagues, confirmed rosters, settings, chats, archives, and the uploaded roster image are stored in browser IndexedDB. That makes the app durable across refreshes on the same origin, browser profile, and device, but it is **not** a cloud account or cross-device sync service.

Data can be lost when site storage is cleared, private-browsing sessions end, the deployment hostname changes, or a browser profile is removed. A localhost database is also separate from the deployed site's database. Use **Settings -> Export backup** before changing domains, browsers, or devices, and retain the downloaded JSON somewhere safe. Import that backup on the destination browser to restore the workspace. The backup contains fantasy-football data and chat content, but never API keys.

## Native web search policy

Research is fail-closed and provider-specific:

- Anthropic requests use Anthropic's native web-search tool.
- OpenAI requests use the Responses API web-search tool.
- xAI requests use xAI's native web-search tool.
- Gemini requests use Google Search grounding.
- Moonshot requests use Moonshot/Kimi's native web-search capability.
- DeepSeek requests use DeepSeek's native search capability.

The server does not substitute a different model, route a search through another AI provider, or call a generic third-party search API. If a selected model, account, or region does not expose its provider's native search tool, the request returns a visible provider error instead of silently producing an unsearched answer.

Provider details worth knowing:

- **GPT-5.5 Pro is non-streaming upstream.** The interface keeps the request active and displays the answer when OpenAI returns it; it cannot show token-by-token output for this model. OpenAI lists both this limitation and web-search support in the [official model documentation](https://developers.openai.com/api/docs/models/gpt-5.5-pro).
- **Gemini labels are mapped to API IDs.** `gemini-3.7-flash` is sent as `gemini-3.7-flash`, while the `gemini-3.1-pro` UI label currently maps to `gemini-3.1-pro-preview`. Update the model catalog if Google promotes or renames a preview.
- **Moonshot search access can vary.** Kimi's native web-search tool may require a particular endpoint, region, beta, or account entitlement. If it is not available for your key, Kimi requests intentionally fail rather than falling back to another search service.
- **Vision is separate from chat selection.** Roster extraction uses the vision-capable model selected in Settings. DeepSeek models in this catalog are chat-only for roster purposes.

## Security and cost

All provider calls originate from the Express server. API keys are read from the server environment, are never sent to the React client, are not written to IndexedDB, and are excluded from exported backups.

This is a personal app and does not include app-level authentication. Before sharing a deployed URL, restrict access at the hosting layer or add authentication and per-user storage. Otherwise, anyone who can reach the service could spend against the configured provider keys. Rotate a key immediately if it is ever committed, logged, or exposed.

The app deliberately favors answer quality over token economy. Each turn can include the system prompt, league settings, confirmed roster, conversation history, reasoning tokens, and a native search call. Long chats and roster-heavy prompts can therefore be expensive. Set budgets and alerts in every provider dashboard, review usage regularly, and archive or start a fresh chat when old context is no longer useful. Search, image input, and reasoning may be billed separately according to each provider's current pricing.

AI output and extracted rosters can be wrong. Confirm player names and lineup slots after every screenshot import, and verify consequential injury, waiver, and transaction decisions against cited sources and your league platform.

## Project structure

```text
.
|-- src/                 React + TypeScript client, styles, state, and IndexedDB
|-- server/              Express server and provider-specific API adapters
|-- public/              Static icons and social preview assets
|-- tests/               Automated checks
|-- index.html           Vite application shell
|-- vite.config.ts       React, Tailwind CSS, and production build config
|-- tsconfig.json        Shared TypeScript configuration
|-- .env.example         Blank six-key environment template
|-- package.json         Runtime dependencies and npm commands
`-- README.md            Project and deployment documentation
```

The server is the only trust boundary for provider credentials. The client owns the personal workspace data, while normalized server-sent events give every provider a consistent chat experience for status, text, sources, usage, completion, and errors.
