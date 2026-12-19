import type { KiboId } from "../kibo-catalog.ts";

// Keep the search independent of its output. Every 1-minute recommendation
// at fc04ea9 paired this support with a destruction character.
export const referenceSupport = "luruka";

// Only include kibos that help characters or the party beyond direct damage,
// damage over time and stance damage. Kibo-only buffs do not qualify.
// Initial shortlist: recommendations at fc04ea9, with open slots filled
// by the best team median relative to the leader for that main and duration
// across 2,081 recorded trials. Two main and four support choices allow at
// most 24 distinct assignments per pair.
export const partyCandidates: Readonly<
  Record<
    string,
    {
      destruction: string;
      main: readonly [KiboId, KiboId];
      support: readonly [KiboId, KiboId, KiboId, KiboId];
    }
  >
> = {
  "minamoto-chiyo": {
    main: ["kibo-500220", "radiva"],
    support: ["black-white-wuan", "cloneck", "dying-light-starmie", "radiva"],
    destruction: "cathbelle",
  },
  morwyn: {
    main: ["kibo-500070", "radiva"],
    support: ["radiva", "cloneck", "dream-nine-tail", "froglemi"],
    destruction: "faridah",
  },
  peipei: {
    main: ["kibo-500056", "kibo-500070"],
    support: ["dream-nine-tail", "black-white-wuan", "radiva", "cloneck"],
    destruction: "nono",
  },
  rubina: {
    main: ["dragblaze", "radiva"],
    support: ["radiva", "dream-nine-tail", "dying-light-starmie", "lulunefi"],
    destruction: "faridah",
  },
  shalle: {
    main: ["kibo-500933", "radiva"],
    support: ["trango", "radiva", "black-white-wuan", "cloneck"],
    destruction: "faridah",
  },
  symphoria: {
    main: ["radiva", "kibo-500070"],
    support: ["kibo-500056", "cloneck", "radiva", "black-white-wuan"],
    destruction: "faridah",
  },
  terara: {
    main: ["dragblaze", "morphore"],
    support: ["cloneck", "dream-nine-tail", "black-white-wuan", "kibo-500056"],
    destruction: "abby",
  },
  "tushan-xiaoyu": {
    main: ["kibo-500056", "radiva"],
    support: ["radiva", "cloneck", "black-white-wuan", "kibo-500056"],
    destruction: "faridah",
  },
};
