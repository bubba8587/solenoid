// [[B15]] leanCore, [[C79]] packActivationIsPresentation; tree/specs/computation/distribution-pack.md
import { DistributionPlanNode, LocationBoardNode, PlanChangesNode } from "../nodeClasses";
import { NEXT_RELEASE } from "../release";
import type { Pack } from "./packShared";

// Catalog type strings must not change: saves key on them.
const PATH = ["Packs", "Distribution Planning"];

export const DISTRIBUTION_PACK: Pack = {
  id: "distribution",
  seed: "pack-distribution",
  name: "Distribution Planning",
  description: "Gets every location what it needs on time. Give it a table of your locations and how many of each item they get, and it shows what's on site, what to send, and what to order, with a board of every location at a glance.",
  builtin: true,
  defaultActive: false,
  group: "Analysis",
  nodes: [
    { path: PATH, entry: {
      type: "dist-plan", added: NEXT_RELEASE, label: "Distribution Plan",
      description: "Works out where every item for every location is: on site, on the way, ready to send, or still to order. You get the day to send and order each thing by, and if there isn't enough stock to go around, the location that needs it soonest gets it.",
      create: () => new DistributionPlanNode(),
      keywords: "distribution allocation allocate stock locations sites stores branches openings rollout construction jobsite supply delivery schedule shipments kit needs requirements demand shipping order list warehouse logistics on time",
    } },
    { path: PATH, entry: {
      type: "dist-board", added: NEXT_RELEASE, label: "Location Board",
      description: "Draws a grid of your locations and their items, so you can see which locations have everything and what the rest are missing. A check means it's all there, and a number is how many are still missing.",
      create: () => new LocationBoardNode(), parity: false,
      keywords: "distribution status board matrix grid heatmap tracker checklist readiness locations sites stores openings missing items chart",
    } },
    { path: PATH, entry: {
      type: "dist-changes", added: NEXT_RELEASE, label: "Plan Changes",
      description: "Compares two distribution plans and tells you what's different, such as what happens to every other location when one opens earlier. You get a table and a summary you can send.",
      create: () => new PlanChangesNode(),
      keywords: "distribution compare difference diff what if scenario impact move date earlier later delay new location report summary before after side effect",
    } },
  ],
};
