/**
 * Made-up scenes for the mocks: roles and script lines only. Their media is
 * a placeholder drawn in the browser (placeholder-media.ts).
 */

import { mockScene, type MockScene } from "./mock-game"

/** Three roles, short lines: the everyday case. */
export const DINER = mockScene({
  hashChar: "a",
  id: "diner-standoff",
  title: "The Diner Standoff",
  durationMs: 36_000,
  roles: { waitress: "Waitress", detective: "Detective", stranger: "Stranger" },
  lines: [
    { role: "waitress", startMs: 1_500, endMs: 3_400, line: "Coffee? It's fresh. Ish." },
    { role: "detective", startMs: 4_000, endMs: 6_800, line: "Black. Like the night. Like my soul." },
    { role: "waitress", startMs: 7_200, endMs: 8_600, line: "So, decaf." },
    { role: "stranger", startMs: 9_500, endMs: 12_400, line: "Nobody leaves this diner until the pie is found." },
    { role: "detective", startMs: 13_000, endMs: 15_200, line: "Which pie?" },
    { role: "stranger", startMs: 15_800, endMs: 18_900, line: "You know which pie." },
    { role: "waitress", startMs: 19_600, endMs: 22_300, line: "Hon, there are eleven pies. It's a diner." },
    { role: "detective", startMs: 23_000, endMs: 26_400, line: "Then we have eleven suspects." },
    { role: "stranger", startMs: 27_200, endMs: 30_000, line: "Twelve. Counting you." },
    { role: "waitress", startMs: 31_000, endMs: 34_500, line: "I'm getting the manager." },
  ],
})

/** Long role names and long script lines, and one player gets two roles. */
export const SPACE_TEA = mockScene({
  hashChar: "b",
  id: "space-tea-party",
  title: "A Perfectly Ordinary Tea Party Aboard the Starship Marmalade",
  durationMs: 48_000,
  roles: {
    captain: "Captain Bartholomew Fizzlewick the Third",
    narrator: "The Narrator (who is definitely not lying)",
    robot: "KETTLE-9000",
    mum: "Mum",
  },
  lines: [
    {
      role: "narrator",
      startMs: 1_000,
      endMs: 7_500,
      line: "It was teatime aboard the Starship Marmalade, and absolutely nothing had gone wrong, which was a first for a Tuesday, and possibly for the whole of recorded history.",
    },
    { role: "captain", startMs: 8_000, endMs: 11_500, line: "Kettle! Report! And mind the good china this time, it was my grandmother's grandmother's." },
    { role: "robot", startMs: 12_000, endMs: 13_600, line: "BEEP. WATER: HOT." },
    { role: "mum", startMs: 14_200, endMs: 18_000, line: "Has anyone seen the biscuits? I put them right here next to the warp core." },
    { role: "captain", startMs: 18_600, endMs: 22_800, line: "Mum, please, not on the bridge! We are in the middle of a very important negotiation with the Duke of Andromeda." },
    { role: "narrator", startMs: 23_500, endMs: 27_000, line: "There was no Duke of Andromeda. There had never been a Duke of Andromeda." },
    { role: "robot", startMs: 27_800, endMs: 31_500, line: "CORRECTION. WATER: VERY HOT. SUGGEST STANDING FURTHER AWAY. MUCH FURTHER." },
    { role: "mum", startMs: 32_200, endMs: 36_000, line: "Found them! Oh. They're asteroids. Well, they look like custard creams." },
    { role: "captain", startMs: 36_800, endMs: 41_000, line: "Nobody eat the asteroids. That is an order. That is a direct order, Mum." },
    { role: "narrator", startMs: 41_800, endMs: 46_500, line: "Somebody ate the asteroids." },
  ],
})

/** Two roles, a quiet one. */
export const LIGHTHOUSE = mockScene({
  hashChar: "c",
  id: "lighthouse-midnight",
  title: "Lighthouse at Midnight",
  durationMs: 28_000,
  roles: { keeper: "Keeper", gull: "Gull" },
  lines: [
    { role: "keeper", startMs: 2_000, endMs: 5_000, line: "Another storm. Another night alone." },
    { role: "gull", startMs: 6_000, endMs: 7_000, line: "Caw." },
    { role: "keeper", startMs: 8_000, endMs: 11_000, line: "Mostly alone." },
    { role: "gull", startMs: 12_000, endMs: 15_500, line: "Caw caw. Chips?" },
    { role: "keeper", startMs: 16_500, endMs: 20_500, line: "You can talk?" },
    { role: "gull", startMs: 21_500, endMs: 26_000, line: "Only about chips." },
  ],
})

/** Five roles, for big rooms. */
export const PARLIAMENT = mockScene({
  hashChar: "d",
  id: "penguin-parliament",
  title: "Penguin Parliament",
  durationMs: 40_000,
  roles: { speaker: "The Speaker", pm: "Prime Minister", opposition: "Leader of the Opposition", backbencher: "Backbencher", seal: "A Seal" },
  lines: [
    { role: "speaker", startMs: 1_000, endMs: 3_500, line: "Order! Order! Order in the colony!" },
    { role: "pm", startMs: 4_000, endMs: 8_000, line: "This government will deliver more fish than any government before it." },
    { role: "opposition", startMs: 8_800, endMs: 12_000, line: "You said that last winter. We got one sardine." },
    { role: "backbencher", startMs: 12_600, endMs: 14_000, line: "Hear, hear!" },
    { role: "pm", startMs: 14_600, endMs: 17_500, line: "It was a very large sardine." },
    { role: "seal", startMs: 18_500, endMs: 21_000, line: "Hello. I am also here." },
    { role: "speaker", startMs: 21_800, endMs: 24_500, line: "The chair recognises... the seal?" },
    { role: "opposition", startMs: 25_200, endMs: 29_000, line: "Point of order: the seal is eating the backbenchers." },
    { role: "backbencher", startMs: 29_800, endMs: 31_000, line: "Hear, he-" },
    { role: "speaker", startMs: 32_000, endMs: 38_000, line: "Recess! Recess! Everybody waddle!" },
  ],
})

/** Three roles with an extra long title. */
export const SITCOM = mockScene({
  hashChar: "e",
  id: "ye-olde-sitcom",
  title: "Ye Olde Sitcom: Season Four, Episode Twelve, The One Where the Castle Floods",
  durationMs: 32_000,
  roles: { king: "King", jester: "Jester", knight: "Sir Reginald" },
  lines: [
    { role: "king", startMs: 1_500, endMs: 4_500, line: "Why is the throne room wet?" },
    { role: "jester", startMs: 5_000, endMs: 8_000, line: "Moat-ivation, your majesty." },
    { role: "knight", startMs: 8_600, endMs: 12_000, line: "I may have left the drawbridge open. And the bath running." },
    { role: "king", startMs: 12_600, endMs: 15_000, line: "For how long?" },
    { role: "knight", startMs: 15_600, endMs: 17_000, line: "A fortnight." },
    { role: "jester", startMs: 18_000, endMs: 22_000, line: "Good news, sire: the castle now has a swimming pool." },
    { role: "king", startMs: 22_800, endMs: 28_000, line: "Guards! Seize the jester! Carefully, the floor is slippery!" },
  ],
})

export const ALL_SCENES: readonly MockScene[] = [DINER, SPACE_TEA, LIGHTHOUSE, PARLIAMENT, SITCOM]

export function mockSceneByHash(sceneHash: string): MockScene | undefined {
  return ALL_SCENES.find((s) => s.selected.sceneHash === sceneHash)
}
