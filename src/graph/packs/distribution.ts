// [[B15]] leanCore, [[C79]] packActivationIsPresentation; tree/specs/computation/distribution-pack.md
import { DistributionPlanNode, LocationBoardNode, LocationNeedsNode } from "../nodeClasses";
import { NEXT_RELEASE } from "../release";
import type { Pack } from "./packShared";

// Catalog type strings must not change: saves key on them.
const PATH = ["Packs", "Distribution Planning"];

export const DISTRIBUTION_PACK: Pack = {
  id: "distribution",
  seed: "pack-distribution",
  name: "Distribution Planning",
  description: "Gets every location what it needs on time. Tell it your locations and what each one gets, and it shows what's on site, what to send, and what to order, with a board of every location at a glance.",
  builtin: true,
  defaultActive: false,
  group: "Analysis",
  nodes: [
    { path: PATH, entry: {
      type: "dist-plan", added: NEXT_RELEASE, label: "Distribution Plan",
      description: "Works out where every item for every location is: on site, on the way, ready to send, or still to order. You get the day to send and order each thing by, and if there isn't enough stock to go around, the location that needs it soonest gets it.",
      create: () => new DistributionPlanNode(),
      keywords: "distribution allocation allocate stock locations sites stores branches openings rollout construction jobsite supply delivery schedule shipments shipping order list warehouse logistics on time",
    } },
    { path: PATH, entry: {
      type: "dist-board", added: NEXT_RELEASE, label: "Location Board",
      description: "Draws a grid of your locations and their items, so you can see which locations have everything and what the rest are missing. A check means it's all there, and a number is how many are still missing.",
      create: () => new LocationBoardNode(), parity: false,
      keywords: "distribution status board matrix grid heatmap tracker checklist readiness locations sites stores openings missing items chart",
    } },
    { path: PATH, entry: {
      type: "dist-location-needs", added: NEXT_RELEASE, label: "Location Needs",
      description: "Lists what every location needs, from your locations and the standard kit each one gets. Some items can go only to one type of location, or to one location by name.",
      create: () => new LocationNeedsNode(),
      keywords: "distribution kit kitting standard package bill of materials bom explode requirements demand per site store opening rollout cross join",
    } },
  ],
};
