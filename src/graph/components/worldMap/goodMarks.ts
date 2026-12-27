// [[C100]] chartIsAValue: the marks of what the ground gives, one a good (`GOODS`, `world/mod.rs`), as `findMarks.ts` has the
// finds': in a box ten across, and on the map inside a disc, so the two are never taken for each other.
export const GOOD_MARKS: Readonly<Record<string, string>> = {
  Salt: "M-3.4 0L0 -3.4L3.4 0L0 3.4ZM-3.4 0H3.4M0 -3.4V3.4",
  Iron: "M-3.6 2.4L-2.2 -1.4H2.2L3.6 2.4ZM-1.2 -1.4L-.6 -3.2H.6L1.2 -1.4",
  Copper: "M-3.6 2.8H3.6L2.2 -.4H-2.2ZM-1.6 -.4L-.8 -3H.8L1.6 -.4",
  Silver: "M0 -3.4A3.4 3.4 0 1 0 .01 -3.4ZM0 -1.4A1.4 1.4 0 1 0 .01 -1.4Z",
  Gold: "M0 -3.4A3.4 3.4 0 1 0 .01 -3.4ZM0 -1.8V1.8M-1.8 0H1.8",
  Gems: "M-3.6 -1L-1.8 -3.2H1.8L3.6 -1L0 3.6ZM-3.6 -1H3.6",
  Marble: "M-3 -3.2H3M-3 3.2H3M-1.9 -3.2V3.2M0 -3.2V3.2M1.9 -3.2V3.2",
  Timber: "M0 -3.8L3 1.4H-3ZM0 1.4V3.8",
  Furs: "M0 3.4C-3.6 3.4 -2.6 -.6 0 -.6S3.6 3.4 0 3.4ZM-2.9 -1.4V-1.5M-1 -3.1V-3.2M1 -3.1V-3.2M2.9 -1.4V-1.5",
  Horses: "M-2.6 3.4C-3.6 -4.4 3.6 -4.4 2.6 3.4M-3.6 3.4H-1.6M1.6 3.4H3.6",
  Wool: "M-2.4 1.8A2 2 0 0 1 -2 -1.8A2.2 2.2 0 0 1 2 -1.8A2 2 0 0 1 2.4 1.8ZM-1.2 1.8V3.6M1.2 1.8V3.6",
  Wine: "M-2.4 -3.4H2.4C2.4 .2 1.6 .8 0 .8S-2.4 .2 -2.4 -3.4ZM0 .8V3.4M-1.8 3.4H1.8",
  Spices: "M0 3.6C-3.4 1.4 -2.4 -2 0 -3.6C2.4 -2 3.4 1.4 0 3.6ZM0 3.6V-1",
  Dyes: "M0 -3.6C2.4 -.6 3 .4 3 1.2A3 2.6 0 0 1 -3 1.2C-3 .4 -2.4 -.6 0 -3.6Z",
  Amber: "M-2.4 2.8L-3.2 -.6L0 -3.4L3.2 -.6L2.4 2.8ZM-.4 -.4L.8 .8",
  Ivory: "M-3.6 -3Q-3.4 3 3.6 3.2Q-.4 1 -1.4 -3.4Z",
  Incense: "M-3 .6H3Q2.8 3.6 0 3.6Q-2.8 3.6 -3 .6ZM0 .2Q-1.8 -1 0 -2.1T0 -4",
  Fish: "M-3.8 0Q-1 -2.8 1.8 -.4L3.8 -2V2L1.8 .4Q-1 2.8 -3.8 0Z",
};
const PLAIN = "M-2 0A2 2 0 1 0 2 0A2 2 0 1 0 -2 0";
export const goodMark = (name: string): string => GOOD_MARKS[name] ?? PLAIN;
