<p align="center">
  <img src="packages/web/public/og-image.png" alt="dubbltake.io: grab friends and dub over your favorite clips!" width="640">
</p>

<p align="center">
  <a href="https://dubbltake.io"><strong>Play now at dubbltake.io</strong></a>
</p>

dubbltake is a free party game for dubbing over movie scenes with friends, right in the browser. Someone hosts a room, everyone joins with a code, you split up the characters, record your lines, then watch the finished dub together and vote for the best performance.

There are no accounts and nothing to install. Everything you record goes straight from your browser to your friends' over WebRTC and is never stored on a server.

## How it works

<p align="center">
  <img src="docs/images/overview.gif" alt="Picking scenes from the Scene library, with players' votes on each scene" width="800">
  <br>
  <sub>Scenes shown: <em>Tears of Steel</em> (CC) Blender Foundation | mango.blender.org, CC BY 3.0; <em>Your Name Here</em> (ca. 1960), public domain, from the Prelinger Archives.</sub>
</p>

1. **Host or join** a room with a short code. Works on desktop Chrome and Firefox, Android Chrome, and iPhone (iOS 16.4+).
2. **Pick scenes** from the starter pack, or bring your own made in the built-in scene editor.
3. **Watch the original**, then the room assigns roles by vote or at random.
4. **Dub your lines** against the video, one take at a time, re-recording as much as you like.
5. **The reveal:** everyone watches the finished dub together, in sync.
6. **Vote** for the round's best dubber. After the last round, trophies are handed out and every dub can be downloaded as an MP4.

## Privacy

Privacy comes from how the game is built, not from a policy:

- The host's browser runs the game. Players connect to it directly (peer to peer), and recordings, chat, names and scenes only ever travel between players.
- The only servers involved serve the website and the starter scenes, and introduce players to the host. None of them see or store anything players make.
- There are no accounts or tracking cookies.
- The official site collects anonymous usage stats (no names, voices, chat or your own scenes). Turn them off in the settings cog. The full list is in [`analytics/events.ts`](packages/web/src/analytics/events.ts).
- Because connections are direct, players in a room can see each other's IP addresses. Only share room codes with people you trust.

## Getting started

You need [Node.js](https://nodejs.org) 22 or later.

```bash
git clone https://github.com/olliezdai13/dubbltake.git
cd dubbltake
npm install
npm run dev
```

Then open http://localhost:5173. To try a round on your own, host a room: it starts in Solo. Other modes need at least two players, so open the app in two tabs: host a room in one and join it with the code in the other. Keeping both tabs visible side by side works best, as a hidden tab pauses its animations and sound.

To see your own usage events in PostHog while developing, put `VITE_POSTHOG_KEY` in `packages/web/.env.development.local`. Events from dev carry `env=development`.

You don't need any scene files to get going. In development, starter scenes come through the dev server at `/dev-scenes`, which uses the live scenes from `scenes.dubbltake.io`. If you build a starter pack of your own (see [Starter scenes](#starter-scenes)), it serves that instead. The dev server says which one it's using when it starts.

### Scripts

Run from the repo root:

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the web app with hot reload |
| `npm test` | Run all unit tests (Vitest) |
| `npm run typecheck` | Typecheck every package |
| `npm run build` | Typecheck, then build the site into `packages/web/dist` |
| `npm run lint -w packages/web` | Lint the web app (oxlint) |
| `npm run scenes:build -- <list.json>` | Build a starter pack from `.dubbl` files |
| `npm run scenes:upload -- [--dry-run]` | Upload a built starter pack (maintainers) |

## Project layout

```
packages/
  shared/   Game logic with no browser dependencies: state, reducer, phases,
            scoring, the scene format, P2P protocol and file transfer.
            Imported as TypeScript source, with no build step.
  web/      The React app: screens, audio recording and playback, PeerJS
            networking, the scene editor and the scene library.
server/     A self-hostable signaling server (in progress, not used yet)
docs/       Design and architecture
.github/    CI workflow, issue and pull request templates
```

The game is host-authoritative. The host's browser holds the state in a pure reducer, players send intents, and the host broadcasts the result. `packages/shared` never touches the DOM or WebRTC directly, only a small transport interface. [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md) covers the design and architecture.

## Development tools

These pages run in any build, from the URL hash:

| Page | What it's for |
| --- | --- |
| `#editor` | The scene editor (desktop only), also linked from the landing page |
| `#mocks` | Every game screen with made-up data at several widths, with no network. The quickest way to check a layout change |
| `#styleguide` | The UI kit, transitions and sound effects |
| `#autodebug` | Step-by-step view of the automatic scene maker. Outdated: kept for reference until that work is revisited |

In dev builds only, adding `?lib=<name>` to the URL gives that tab its own scene library, so two tabs on one machine can test sharing scenes as two different players.

## Making scenes

A scene is a single `.dubbl` file: a video clip, its dialogue and background audio as separate tracks, the characters, and the timed script. Open the scene editor from the landing page, drop in a video and trim it to the part you want: only that part is processed and saved. It separates the voices, transcribes them and groups the lines by speaker, all in your browser. The first run downloads about 380 MB of models, which the browser keeps. Then check the lines on the timeline, adjust them (or trim the scene further) and export.

Custom scenes stay in your browser's own storage, and are shared with the other players in a room when you play them.

## Starter scenes

The starter pack is hosted as static files: `catalog/v1.json` plus every scene file at `files/<sha256>`. To build one, list `.dubbl` files in a JSON file kept outside the repo:

```json
{ "scenes": ["harbour.dubbl", { "file": "lighthouse.dubbl", "addedAt": "2026-11-25" }] }
```

Then run `npm run scenes:build -- path/to/list.json`. It checks every scene with the game's own code, refuses any without a rights record, and writes the result to `.starter-pack/` (git-ignored), which the dev server plays straight away. Delete that folder to go back to the live scenes.

`npm run scenes:upload` publishes the build to the official scenes host on Cloudflare R2, using your `npx wrangler login`. The bucket and public URL can be changed with `SCENES_BUCKET` and `SCENES_URL`.

Every starter scene must be public domain or under an open licence that allows derivatives (CC0, CC BY, CC BY-SA, CC BY-NC or CC BY-NC-SA), with its source and credit recorded in the editor's Rights panel.

## Deploying

The site is plain static files, so it can be hosted almost anywhere. The official site runs on Cloudflare Workers static assets: `wrangler.jsonc` points at `packages/web/dist`, and Cloudflare builds with `npm run build` and deploys with `npx wrangler deploy`.

If you host it yourself:

- **Headers:** serve the site with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: credentialless`. The scene editor's models need them for WebAssembly threads. `packages/web/public/_headers` sets them, along with caching rules, on Cloudflare and Netlify.
- **Scenes:** set `VITE_SCENES_URL` at build time to point at your own scenes host. It must allow cross-origin `GET` and `HEAD` requests.
- **Analytics:** set `VITE_POSTHOG_KEY` (and `VITE_POSTHOG_HOST`, default PostHog EU) at build time to send usage stats to your own PostHog project. Without a key, nothing is sent. The official site sets them as Cloudflare build variables.
- **HTTPS:** browsers only allow the microphone on HTTPS pages (or localhost), so test on phones through a deployed preview rather than your LAN address.

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first, especially the rules on media and copyright: the repo never holds video, audio or model files, and code, tests and docs never use real film titles, characters or quotes.

## License

The code is released under the [MIT License](LICENSE). Scenes are not part of the code and each carries its own licence and credits.
