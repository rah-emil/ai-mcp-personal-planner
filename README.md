# AI MCP Personal Planner

A personal planner that your AI agents can write to. Any agent that speaks MCP publishes tasks with priorities and context, whether it is Claude, ChatGPT, Codex or Gemini; you plan them on your iPhone by day, week, month or Eisenhower matrix.

It is self-hosted and designed to run entirely on the Cloudflare free plan. You own the data, and there is no shared server.

> **Status: early.** The app works offline and syncs with your server. Agents write tasks there over MCP, and the server collects token usage and can send push notifications. See the [roadmap](#roadmap).

## What works now

- **Waiting for you**: tasks where an agent needs your decision come first
- **In review**: work your agents have finished, with the result and its link; accept it with one tap
- **Today**: carried over, planned, undated and completed tasks
- **Calendar**: week list and month grid
- **Work window**: how many hours you have on each day, 7 on weekdays until you change it. Every task can say how much of your own time it takes, so agents see on which day a task still fits
- **Public holidays**: choose your country, and its holidays become days off that are marked in the calendar. Agents see them and plan no work there. Data comes from [Nager.Date](https://date.nager.at), which is free for private and non-profit use
- **Repeating tasks**: daily, on weekdays, on chosen days every N weeks, or monthly, also several times a day with a counter such as `2 of 3`
- **Eisenhower matrix**: every task with a date; quadrants follow priority and deadline, with manual overrides
- **Income rating**: `$` to `$$$$` shows how close a task brings you to income, and sorts tasks inside a quadrant
- **Projects**: a project filter on every view
- Jira-style priorities, statuses, task context and a log on every task
- **ChatGPT and Claude**: connect them once and manage your tasks from a chat; see [how](#chatgpt)
- **MCP server**: agents find, add and update tasks, ask you questions and read your replies. They cannot delete anything
- **Usage**: where your AI tokens go, by day, project, session, model, agent and skill, with marks to see whether a change helped
- English and Russian, light and dark

## Run it

You need macOS with Xcode, CocoaPods, Node.js 22.18 or later, and pnpm.

```bash
git clone https://github.com/rah-emil/ai-mcp-personal-planner.git
cd ai-mcp-personal-planner
pnpm install
pnpm ios
```

The first build takes several minutes. On an empty planner, tap **Load sample tasks** to look around.

### On your iPhone

1. Copy `apps/mobile/.env.example` to `apps/mobile/.env`, then set your own bundle ID and Apple team ID.
2. Connect the iPhone and turn on Developer Mode (Settings → Privacy & Security).
3. Build the app and install it. This takes several minutes the first time:

   ```bash
   pnpm ios:device
   ```

This is a Release build: everything it needs is on the iPhone, so it works without your computer and without a network.

If the build says that no profile was found, let Xcode create one. Sign in under Xcode → Settings → Accounts, open the project with the command below, choose your iPhone and press Run once. After that, use `pnpm ios:device` again.

```bash
open apps/mobile/ios/Planner.xcworkspace
```

If Xcode cannot sign in to your account, create a development profile for the bundle ID and your iPhone at [developer.apple.com](https://developer.apple.com/account/resources/profiles/list), download and open it, then put its name in `APPLE_PROFILE` in `apps/mobile/.env`.

**Updating.** Update [your server](#deploy-your-own-server) first: an older server refuses changes from a newer app. Then get the latest code and install over the old app. Your tasks stay on the iPhone. Do not delete the app first: that removes whatever has not been synced.

```bash
git pull && pnpm install && pnpm ios:device
```

**Signing again.** The app stops opening when its signature expires; install it again in the same way before that. Your tasks stay.

- Free Apple ID: every 7 days.
- Paid Apple Developer Program: within a year. The profile and the certificate each have an end date, and the earlier one counts. Both are listed at [developer.apple.com](https://developer.apple.com/account/resources/certificates/list), so add a task for it to your planner.

## Deploy your own server

The server is one Cloudflare Worker with a D1 database. You need a domain in your Cloudflare account.

1. Create the database and note its ID:

   ```bash
   pnpm --filter @planner/worker exec wrangler d1 create planner
   ```

2. In your fork, create the GitHub environment `production` (Settings → Environments) and allow deployments from `master` only.
3. Add its **secrets**. Do not use variables: GitHub shows them in the logs, which everyone can read in a public repository.
   - `CLOUDFLARE_ACCOUNT_ID`, `D1_DATABASE_ID`, and `PLANNER_DOMAIN`, for example `planner.example.com`
   - `CLOUDFLARE_API_TOKEN`: create an [account API token](https://dash.cloudflare.com/?to=/:account/api-tokens) from the **Edit Cloudflare Workers** template (its Workers KV permission is needed for the [sign-in](#chatgpt)), add D1: Edit, and limit it to your account and zone
   - `APP_TOKEN` for the app and `AGENT_TOKEN` for agents. Use a different value for each:

   ```bash
   openssl rand -hex 32
   ```

4. Run the **Deploy** workflow. After that, every push to `master` that passes CI is deployed: migrations first, then the Worker.

Open `https://planner.example.com/health` to check it. In the app, open **Usage** and enter the address and `APP_TOKEN`.

## Connect your agents

Save the address and `AGENT_TOKEN` on your computer. If you already use the [collector](#token-usage), skip this step:

```bash
pnpm collect setup https://planner.example.com
```

Then add the planner to Claude Code, Codex and Gemini CLI, whichever are installed:

```bash
pnpm collect connect
```

Any other MCP client works too, if it supports Streamable HTTP and custom headers: the address is `https://planner.example.com/mcp`, the header is `Authorization: Bearer <AGENT_TOKEN>`.

### ChatGPT

With the planner connected, ChatGPT becomes a personal manager for your tasks: ask what is on today, or tell it what to add, plan or move. It signs in through a page of your own server.

1. Copy `AGENT_TOKEN`. If you use the collector, this puts it on the clipboard on a Mac:

   ```bash
   jq -j .token ~/.planner-collector/config.json | pbcopy
   ```

2. In ChatGPT on the web, open [Plugins](https://chatgpt.com/plugins), press plus and choose **Add custom MCP server**.
3. Enter a name and `https://planner.example.com/mcp`, and choose **OAuth**. No client ID or secret is needed.
4. The planner's page opens. Check that the access goes to `chatgpt.com`, paste `AGENT_TOKEN` and press **Allow**.
5. Press **Create as a plugin** and install it.
6. In a chat, type `@`, pick the planner and write, for example:

   - What is on my plan today, and what waits for me?
   - Add a call with the accountant on Friday at 15:00, high priority.
   - Move everything I did not finish yesterday to tomorrow.

Paste `AGENT_TOKEN` only on the page of your own server, never into a chat. ChatGPT does not see it: it gets its own access, which can read, add and change tasks but not delete them, and which ends after 90 days without use. To cut it off at once, change `AGENT_TOKEN`; this also cuts off all other agents until they get the new one. Whether ChatGPT may change tasks or only read them can depend on your plan.

### Claude on the web, on the phone and in the cloud

`pnpm collect connect` covers Claude Code on your computer. To have the planner in every Claude chat and cloud session too, add it to your Claude account once:

1. Copy `AGENT_TOKEN` as for [ChatGPT](#chatgpt).
2. Open [Connectors](https://claude.ai/customize/connectors), press **+ Add** and choose **Add custom connector**.
3. Enter a name and `https://planner.example.com/mcp`, and choose **OAuth**. If you are asked how Claude identifies itself, choose **Automatic registration (DCR)**.
4. The planner's page opens. Check that the access goes to `claude.ai`, paste `AGENT_TOKEN` and press **Allow**.

Claude gets the same kind of access as ChatGPT. On Team and Enterprise plans an owner of the organization adds the connector. Claude Code on your computer does not show the planner twice: it keeps the connection it already has for the same address.

Other apps that support MCP with OAuth 2.1 connect the same way.

### Rules for agents

The server gives every agent the same rules: when to add a task, how to avoid duplicates, when to ask you. To make agents think of the planner more often, add this to their rules file (`CLAUDE.md`, `AGENTS.md` or `GEMINI.md`), or to your personal instructions in the settings of ChatGPT or Claude:

```markdown
Use the `planner` MCP server for work that outlives the conversation or needs me: a decision, a review, a follow-up.
When you start on a project, look there for its open tasks and my replies.
```

## Push notifications

Optional. The server sends them straight to Apple, so no other service sees the text. You get one when an agent:

- needs your decision or has work to review, at any priority
- creates a task or adds a message to one, from medium priority up

If you do not respond, one reminder comes after 3 hours, then a list every morning at 9. There are no reminders at night.

Apple allows push only with a paid Apple Developer team. You do not need to publish the app: a build installed from your own Mac is enough.

1. In your Apple Developer account, open [Keys](https://developer.apple.com/account/resources/authkeys/list) and create a key with **Apple Push Notifications service**. Choose the **Sandbox** environment, and **Topic Specific** with your bundle ID so that the key cannot reach other apps of the team. The bundle ID appears there once it is registered, for example by the first build on your iPhone.
2. Add three more **secrets** to the `production` environment, then run **Deploy** again:
   - `APNS_KEY`: the full text of the `.p8` file. Apple lets you download it only once
   - `APNS_KEY_ID`: the ID of the key
   - `APNS_TEAM_ID`: your team ID
3. Set `APP_PUSH=1` in `apps/mobile/.env`, then install the app again:

   ```bash
   pnpm ios:device
   ```

4. In the app, open **Usage**, then the server settings. Turn notifications on and send a test.

## Token usage

A small collector on your computer reads the logs your agents already write. It sends token counts and the names of projects, sessions, models, agents and skills. Message text never leaves the computer.

See your last 14 days without a server:

```bash
pnpm collect report
```

Connect it to your server; it asks for `AGENT_TOKEN`:

```bash
pnpm collect setup https://planner.example.com
```

Then send usage every 15 minutes:

```bash
pnpm collect install
```

| Tool | Supported |
| --- | --- |
| Claude Code | ✅ |
| Codex | ✅ |
| Others | Add a reader in `apps/collector/src/sources` |

Amounts are what the tokens would cost at API list prices. On a subscription you do not pay them, but they make models and kinds of tokens comparable. Cloud sessions are not counted, because they leave no logs on your computer.

## Roadmap

1. ✅ App with local storage
2. ✅ Cloudflare Worker, D1, deployment from GitHub Actions, token usage and push delivery
3. ✅ Offline-first sync
4. ✅ MCP server for agents
5. ✅ Release build on a device

The full design is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (in Russian).

## Development

| Command | What it does |
| --- | --- |
| `pnpm mobile` | Start Metro for an installed build |
| `pnpm server` | Run the server on localhost; copy `apps/worker/.dev.vars.example` to `.dev.vars` first |
| `pnpm typecheck` | Check types in every package |
| `pnpm lint` | Lint the app |
| `pnpm test` | Run the unit tests |

Never commit keys, domains or account IDs. Every personal value comes from an ignored `.env` file or from GitHub Environments.

## License

[MIT](LICENSE)
