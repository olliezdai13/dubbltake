# Avatar parts

A player's avatar is a cartoon head built from six parts: face shape, skin tone, hair, hair colour, eyes and mouth. The shapes are the SVG files in `parts/`, one file per part, drawn by hand. The app layers them; nothing is drawn in code. Edit a file, reload, and the change shows everywhere. Review edits on `/#styleguide`, in the Avatars section.

## Canvas

Every file is `viewBox="0 0 120 120"`, with coordinates in that canvas directly: no `transform` on the groups, so a number in a file means the same as on `parts/_guide.svg`. Keep everything at least 2 units inside the canvas, including the shadow, which is drawn 4 units right and down. `_guide.svg` shows the core face, the shared cranium, the eye line, each shape's chin and the hair rules below; it's a drawing aid and the app ignores it.

In the app, an avatar has no tile behind it. Its box shows a 96-unit window of the canvas, x 12 to 108 and y 20 to 116 (the blue box on `_guide.svg`), so the head fills the box from the top of the head to the chin. Tall hair, like a bun, snakes or a beanie's pom-pom, rises a little above the box. Keep the chin and its shadow inside the window.

## Groups

The app reads named top-level groups by id and drops every `id` attribute (many avatars share a page). So don't rely on ids inside a part: no gradients, masks or `<use>` that point at an id.

| Folder | Groups | Notes |
|---|---|---|
| `face/` | `face` | Every shape inside has `class="face skin"`. Fill only; the app adds the outline. |
| `hair/` | `back`, `front`, optional `fringe` | `back` is drawn behind the face (long hair, bun, pigtails, snakes), `front` over it. Either can be empty, but both must be there. `fringe` is hair that goes over the eyes; see Layers. |
| `eyes/` | `eyes` | |
| `mouth/` | `mouth` | |

Draw order is a fixed ladder, bottom to top:

1. Shadow (hair `back`, face, hair `front` and `fringe`, all in Ink)
2. Hair `back`
3. Face outline, then face fill
4. Eyes with `data-slot="under-hair"` (Eye patch: the hair goes over its strap)
5. Hair `front`
6. Eyes (the default slot)
7. Hair `fringe` (Bangs' tips, the Beanie and Bandana bands, the whole Bowl cut)
8. Eyes with `data-slot="over-all"` (Specs and Shades: worn on the face, so over a fringe too)
9. Mouth

### Layers

A part says *what* its shapes are, never a number, and the ladder decides the rest, so two parts never fight over who's on top.

- **Eyes** pick a slot with `data-slot` on the `eyes` group: `under-hair`, `over-all`, or nothing for the default. An unknown value draws as the default.
- **Hair** can add a `fringe` group for the shapes that should cover the eyes: strands falling over the brows, or a hat's band. Only put what has to cover the eyes in it; hair without a `fringe` draws in one piece.
- **Mouths** have one slot, on top.

A new kind of overlap gets a new named slot at a fixed rung, added in `registry.ts` and here.

## The core face

Every avatar draws `face/_core.svg` first, then the chosen shape on top. Both are drawn twice, first filled and stroked in Ink with a width of 8 (half of it shows outside the fill, so the line reads 4 wide, like the hair's `stroke-width="4"`), then filled with the skin tone, so together they read as one outlined head. A shape can only add to the core: where the core pokes out of a shape, the joined outline gets a bump, so widen the shape, never shrink the core. Eyes and mouths fit inside the core, so they never stick out of any face. **No ears**: they read as bumps and crash into the hair.

## One shared cranium

The eye line is y 64. Above it, every face file draws the same top of the head: half an ellipse centred at (60, 64), 32 across and 38 up, so the top of the head is at y 26 and the sides at x 28 and 92. Below the eye line, each shape draws its own jaw (chins: core 100, Oval 108, Square 109). Because the top is shared, every hair is drawn once and fits every shape.

Hair rules, all on `_guide.svg`:

- The hair edge sits 2 to 6 units outside the cranium outline, from one side to the other, so no forehead or skull edge shows beside or above it (except where a style shows skin on purpose, like Bald and Mohawk).
- At the sides, hair comes down to about y 50 to 56 at x 28 and 92 (sideburns), so it hugs the head instead of sitting on it like a lid.
- Between x 38 and 82, hair stays above y 56. Eyes are drawn over hair, so a fringe can reach the brows without hiding them.
- Hair that falls past the cheeks can come in over the face edge to x 32 and 88.
- Long hair can reach down to about y 114, with clumped tips rather than a flat cut, so its shadow stays inside the canvas. Join the two sides behind the face (Long, Curly) so the neck gap shows under the chin.
- Check every new hair on all three shapes in the styleguide's "Hair on every face shape" grid, with "Show guides" on.

## Colour classes

Recolourable shapes are marked with a class and keep a default fill, so they look right in an editor:

- `class="skin"`: filled with the skin tone (the face, and the eyelids in Sleepy eyes).
- `class="hair"`: filled with the hair colour.
- `class="hair-stroke"`: stroked with the hair colour.

Everything else keeps its own colours. Editors such as Figma may drop `class` attributes on export, so check they're still there after editing. In the shadow, every fill and stroke becomes Ink, except `fill="none"`, so open lines stay open.

## Ids are append-only

Each file's name is its id (`hair/bowl-cut.svg` is `bowl-cut`). The ids are listed in `packages/shared/src/avatar.ts` and go over the network and into saved settings, so **never rename or remove an id**. Only add new ones to the end of a list.

## Adding a part

1. Draw it on the 120 canvas with the groups above, and save it in the right folder as `<id>.svg` (kebab-case).
2. Add the id to the end of its list in `packages/shared/src/avatar.ts`.
3. Add its display name in `catalog.ts`. A new skin tone or hair colour also needs a token in `theme/tokens.css`.
4. Run the tests: they check every id has a file with the right groups, and every file has an id.

A missing file or group never crashes the app: it logs a warning in development and draws the default part instead.
