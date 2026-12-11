# dubbltake: Game Design

This doc covers the game's design, core rules, architecture, privacy guarantees, and visual and audio direction. Read the relevant section before making a design change, and keep it up to date.

- **Code is the source of truth for exact values** (timers, multipliers, scoring tables, round caps, character limits, colours and breakpoints). Don't copy tuning tables in here.
- Every screen can be seen with made-up data on the `#mocks` page, and the UI kit on `#styleguide`.

---

## 1. Overview & Design Pillars

**What it is:** A free, open-source, peer-to-peer browser party game where friends dub over video clips together. No accounts, no install, no servers storing user content. Join via room code on desktop browsers (Chrome, Firefox) or phones (Android Chrome, iOS 16.4+ Safari/Chrome).

**Design Pillars:**

- **Funny > Good:** Built for joy and silliness with friends, not vocal accuracy or competition sweat.
- **Private by architecture:** Invite-only rooms for people who already know each other. Privacy comes from P2P architecture, not policies.
- **Fast onboarding:** Join a room and start dubbing quickly, with a brief first-visit tutorial and mic check.
- **Game-led pacing:** Shared timers keep rounds moving briskly without players stalling the room.
- **The Reveal is the peak moment:** Every phase builds toward watching the finished dub together, synchronized across everyone in the room.

---

## 2. Core Loop & Game Modes

### Core Loop

> Landing -> Lobby & setup -> [ Watch original -> Role assignment -> Dubbing -> Waiting room -> Reveal -> Voting -> Round results ] x N rounds -> Final results & awards -> back to Lobby

Each round plays one scene. Solo skips the phases that need other players: a round is Watch original -> Dubbing -> Reveal, with no role assignment, voting or round results. After all rounds finish, winners and trophies are announced and players return to the lobby (where the last game's dubs remain downloadable until the next game starts).

### Game Modes

| Mode | Status | How it plays | Voting |
| --- | --- | --- | --- |
| **Collaborate** | Playable | Players split character roles within one shared scene dub | Best player each round |
| **Solo** | Playable | One player voices every role of a scene | None yet (automated "closest to original" score planned) |
| **Versus** | Future (open source) | Each player dubs their own full copy of a scene | Best player each round |
| **Team Versus** | Future (open source) | Teams each collaborate on one dub and compete | Best team each round |

---

## 3. Core Game Rules

- **Host & lobby setup:** The room creator acts as host, choosing the mode (a new room starts in Solo, switches to Collaborate when a second player joins, and disables modes that don't fit the room's player count), scenes, how roles are handed out (Pick, where players choose their own, or Random) and whether recording is timed or untimed (untimed dubbing lasts until every dubber presses Finish). Each setting is a two-way toggle of the same width, with both choices on show, each a one-word label with an icon, and a short hint under it says what the picked choice means; Pick is the default for roles, and Recording defaults to Untimed in Solo and Timed in group modes. Settings preview live and lock when the game starts. Rooms close to new players once a game begins.
- **Host disconnection:** Because the host runs the room, if the host closes or disconnects, the game ends for everyone. (Host transfer is future work.)
- **Resilience & rejoin:** Phases advance when every connected player finishes or the phase timer expires; the game never stalls on a disconnected player. Dropped players can rejoin mid-game using their browser-held session identity and pick up where they left off.
- **Role assignment & spectators:** Every role is filled each round (a player can hold multiple roles when there are more roles than players). When there are more players than roles, extras spectate, rotating fairly so no one sits out twice before everyone has sat out once. Spectators track progress in the waiting room, watch the reveal, and vote normally.
- **Dubbing & mic handling:** Players record lines one take at a time with a brief pre-roll lead-in, and can preview the original line, replay their take, skip, or re-record. Takes are captured raw (browser auto-gain, noise suppression, and echo cancellation off) so dynamics survive, normalized on-device to calibrated mic volume and compensated for browser recording latency.
- **Voting & scoring:** One vote per player each round (no self-votes, team-votes, or voting for spectators). Points scale by placement each round (ties share the higher tier) and accumulate across rounds. End-of-game trophies recognize standout stats (e.g., most lines, longest line, fewest retakes) with a cap per player and per game.

---

## 4. Content, Scenes & Licensing

- **What a scene is:** A `.dubbl` package containing a video clip with dialogue stripped (music/SFX kept), optional source title, character roles, timed script lines, a thumbnail still, and optional rights metadata.
- **Starter pack vs. custom scenes:**
  - **Starter scenes** are curated, rights-cleared scenes hosted statically and picked from the lobby's Scene library.
  - **Custom scenes** are created locally in the desktop-only Scene Editor from a single video, trimmed to the part wanted before processing (and again in the editor if needed), via in-browser AI voice separation, transcription, and speaker clustering (or reopened from an existing `.dubbl` file). Custom scenes persist in the player's browser storage (OPFS/IndexedDB) and are never uploaded to our servers.
- **Room sharing & recommendations:** Before a game starts, all chosen scenes are synced to every player so the reveal plays immediately. Players can also browse and save custom scenes shared by others in the room (relayed via the host, content-addressed by hash so nothing downloads twice). Library shelves prioritize room player-count fit and scenes the local browser hasn't played recently. One-role (solo) scenes are only recommended to a player on their own, never to a room of two or more.
- **Licensing & copyright policy:**
  - Starter scenes must be US and UK public domain, US-only public domain (`PD-US`, published on the owner's call and accepting it may have to come down), or openly licensed (`CC0`, `CC BY`, `CC BY-SA`, `CC BY-NC`, `CC BY-NC-SA`) with a recorded attribution/rights entry. No-derivatives (`ND`) licenses are never permitted because dubs are derivative works; non-commercial (`NC`) scenes are only allowed while the project remains non-commercial.
  - Never commit media files, AI model weights, copyrighted titles, character names, or quotes to the repository.

---

## 5. Architecture & Networking

- **Host-authoritative star topology:** Every peer connects directly to the host over WebRTC. The host's browser acts as both game server and a local player client.
- **Environment-agnostic game engine:** Game state lives in `packages/shared` as a pure reducer mutated only by validated intents/actions. The host talks to peers through an abstract transport interface (`onIntent`, `broadcastState`, etc.) rather than calling WebRTC/PeerJS directly, keeping the door open for an optional server-hosted mode later without rewriting game logic.
- **Two stateless servers (zero user content):**
  - Static asset host for the web app and starter scenes.
  - Lightweight signaling server that introduces peers and keeps no room data afterwards. Today this is the PeerJS public broker; the repo's own self-hostable server in `server/` is planned to replace it.
- **Channel separation & caching:** Small real-time control/state/chat messages travel separately from large binary scene and take transfers so downloads never lag gameplay. Files are identified by content hash. Takes stream to peers during dubbing so the reveal starts with zero wait.
- **Client-side mixing & export:** Reveals mix voice takes over the scene video live in the browser. Finished dubs export locally to portable H.264/AAC MP4 files in a Web Worker, carrying a corner wordmark and scene credits.
- **Cross-browser codecs:** Desktop Chrome/Firefox, Android Chrome, and iOS 16.4+ Safari/Chrome are supported. Where Safari/WebKit lacks native Opus support, libopus runs in WebAssembly so all takes share one format.

---

## 6. Privacy & Safety

- **Zero server storage:** No accounts, emails, or tracking cookies. Display names, avatars, chat, and recordings live only in players' browsers for the session (and custom scenes stay in local browser storage).
- **Anonymous usage stats:** The official build sends anonymous events to PostHog to show where players drop off. Opt out in the settings cog. Events are listed in `packages/web/src/analytics/events.ts`.
- **Peer IP visibility:** Because connections are direct P2P without a relay, connected peers can see each other's IP addresses. The landing tutorial states this plainly so players only share room codes with people they trust.
- **Microphone discipline:** Mic access is requested once on room join/create and stays live only while recording a take, calibrating, or testing in settings, always paired with a clear recording light.
- **Input sanitization:** Player-visible text (names, chat, scene/role/script fields) is stripped of control/invisible characters, collapsed to single-line plain text, and length-bounded on input and on the host.
- **Moderation:** Private, invite-only rooms rely on social moderation by the host (who can end the game anytime).

---

## 7. Visual & Audio Direction

*(Design tokens live in `packages/web/src/theme/tokens.css`; every screen is on `#mocks` and the UI kit on `#styleguide`.)*

- **Mood & dual themes:** Chunky, playful, retro-cinema feel with two clear moods:
  - **Bright:** Colorful and energetic for social/party phases (Landing, Lobby, Role assignment, Reveal, Voting, Results, Game ended), with Cinema Red front and center.
  - **Studio dark:** Focused and low-glare for listening and recording phases (Watch original, Dubbing, Waiting room, Scene editor), with dark navy/slate surfaces, dimmed side panels, and Mint highlights.
- **Shape & button consistency:** Flat colors, thick dark outlines, rounded corners, and hard offset shadows with no blur. Text inputs are always rounded rectangles; clickable buttons are pressable pills with a hard shadow so editable fields never look like buttons. Primary actions stay clickable (rather than greyed out) when required fields are empty, guiding the player to what is missing (only blocking game start while required scene downloads are pending).
- **Color semantics:**
  - **Green (Mint):** Strong primary calls to action, active timers, progress, "your turn" highlights, and positive/saved states (e.g., in the game, saved to library).
  - **Red (Cinema Red):** Bright-theme stage/brand primary, the recording light and Record action across all screens, and negative/missing/unsaved states (always paired with the fix action, such as Save or Retry).
  - **Yellow (Butter):** Secondary highlights, votes, starter pack / "New" markers, character tags, and trophies (used sparingly).
  - **Neutral / dark chips:** Factual metadata (duration, role count).
- **Visual clarity & cinema motifs:** Consistent domain icons (e.g., crossed pencil-and-ruler always identifies custom scenes), icons/visuals over dense prose, and no hidden tooltips (controls explain themselves inline). Cinema motifs appear purposefully at key moments: ticket-stub room code, film-leader countdown, red recording light, curtain transitions, and winner marquee.
- **Typography & avatars:** Chunky display headings paired with highly readable body text (script lines are always the clearest text on screen). Avatars are layered, hand-edited SVG heads that never lip-sync or animate their mouths.
- **Motion & audio:** Short, snappy, functional motion tied to state changes and paired with short SFX. No background music. UI SFX are minimized during dubbing so microphones stay clean; players control Master, SFX, and Scene volume mixes locally.
- **Responsive frame:** Three-panel desktop layout (players, stage, chat) where side panels collapse cleanly into pop-over trays on narrower windows and bottom/side sheets on phones. The scene editor stays desktop-only.

---

## 8. Roadmap & Open Questions

**Roadmap** (see the [issue tracker](https://github.com/olliezdai13/dubbltake/issues) for what's being worked on):

- **New game modes:** Versus and Team Versus built on the existing shared engine, and an automated score that completes Solo.
- **Networking & hosting:** A self-hostable signaling server with shorter room codes and room passwords, optional relay fallback for strict NATs/VPNs, and an extensible transport for server-hosted rooms.
- **Host & room controls:** Host transfer (manual or automatic on disconnect) and kicking/moderation tools.
- **Audio & editing:** Automated "closest to original" audio scoring, per-scene voice filters, and optional larger speech models.
- **Polish & scale:** Hand-drawn avatar art set, room-wide scene recommendations, square-cropped thumbnails, public scene registry/versioning, spectator live engagement, localization, and accessibility.

**Open design questions:**

- How should scoring and UX stay fun and fair for spectators when a small-cast scene is played by a larger group?
- Which game settings (if any) should non-host players be able to request or adjust?
