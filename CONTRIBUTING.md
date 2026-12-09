# Contributing to dubbltake

Thanks for wanting to help! Bug reports, ideas, code, art and sound are all welcome.

## Before you start

- **Bugs and ideas:** open an issue. For a bug, say which browser and device you were on and what happened, step by step.
- **Bigger changes:** open an issue to talk it through before writing a lot of code, especially for anything that changes how the game plays. [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md) explains the design and the reasoning behind it.
- **Security problems:** please don't open a public issue. See [SECURITY.md](SECURITY.md).

## Setting up

Follow [Getting started](README.md#getting-started) in the README. You'll need Node.js 22 or later. Two browser tabs are enough to play a game against yourself, and the `#mocks` page shows every screen without playing at all.

## Making a change

1. Fork the repo and create a branch off `main`.
2. Make your change, keeping it focused on one thing.
3. Check it:
   ```bash
   npm run typecheck
   npm test
   npm run lint -w packages/web
   ```
   CI runs these same checks, plus `npm run build`, on every pull request, and they must pass before it can merge.
4. For UI changes, look at the affected screens on `#mocks` at both desktop and phone widths.
5. Open a pull request against `main` describing what changed and why. Screenshots help for anything visual.

## Ground rules

These keep the game private, playable everywhere, and safe to publish.

- **Privacy:** user content (recordings, scenes, names, chat) never goes to or is stored on a server. Servers may only serve static files and introduce peers. The exception is anonymous usage stats: add events to `analytics/events.ts`, and never include anything that identifies a player.
- **Host-authoritative state:** game state changes only through the pure reducer in `packages/shared`. Clients send intents and the host broadcasts the result.
- **Keep `packages/shared` environment-agnostic:** no DOM, WebRTC or PeerJS calls there. Go through the transport interfaces instead. It's imported as TypeScript source and must pass the web app's stricter `tsconfig`.
- **Browsers:** desktop Chrome and Firefox, Android Chrome, and iOS 16.4+ Safari and Chrome. Feature-detect gaps rather than sniffing user agents. The scene editor is desktop-only.
- **Video quality limits** live in `packages/shared/src/video-quality.ts` and nowhere else.
- **Avatar part ids** in `packages/shared/src/avatar.ts` are append-only: never rename or remove one, or saved avatars break.
- **Styling:** plain CSS with the custom-property tokens in `packages/web/src/theme/tokens.css`. No CSS or component frameworks.
- **Tests:** add or update unit tests for logic changes. Pure logic (the reducer, scoring, models behind screens) is kept separate from components so it's easy to test.

## Media and copyright

This matters a lot for a game about dubbing films:

- **Never commit media or model files:** no video, audio or ML model weights. Scenes are hosted separately from the code.
- **Never put copyrighted titles, character names or quotes** in code, tests, mocks, docs, commit messages or pull requests. Make up neutral names for examples and test data.
- **Starter scenes** must come with a rights record and be public domain or under CC0, CC BY, CC BY-SA, CC BY-NC or CC BY-NC-SA. No-derivatives (ND) licences can never be used, because a dub is a derivative work.
- **Sounds and art** you contribute must be your own work or under a licence that allows redistribution (CC0 or similar). Note the source.

## Writing

User-facing text is short, friendly and plain. Prefer showing over explaining: icons and clear labels instead of tooltips and long help text.

## License

By contributing, you agree that your contributions are released under the project's [MIT License](LICENSE).

Everyone taking part is expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).
