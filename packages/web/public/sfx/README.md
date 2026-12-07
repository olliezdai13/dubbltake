# Sound effects

Drop a file here named after a slot to replace its placeholder. For example, `curtain.mp3` replaces the curtain sound. Each slot looks for `<slot>.mp3`, then `<slot>.ogg`. A slot with no file plays a simple sound synthesized in the browser (`src/sfx/synth.ts`).

| Slot | Plays when |
|---|---|
| `join` | A player joins the room |
| `click` | Button presses |
| `clack` | Lobby settings toggles, scene actions and opening "+ Add scene": a short, dry studio switch |
| `vote-land` | A vote lands on a card |
| `score-tick` | Each step of a score counting up |
| `countdown-tick` | Each number of the film-leader countdown |
| `projector-rattle` | Under the film-leader countdown (about 3s; it gets cut off at the scene start) |
| `curtain` | Curtains closing, and again when they open |
| `drumroll` | Before the winner is revealed |
| `fanfare` | The winner pops up |
| `whoosh` | Screen swaps, wipes and splash cards |

Keep them short, and trim the silence at the start so they land on the motion. Only add files you have the rights to ship (CC0 or similar), and note the source in this README. The slots, with descriptions, are listed and playable on the `#styleguide` page.

Sounds never play while the game is in quiet mode (dubbing and recording), so the mic doesn't pick them up.
