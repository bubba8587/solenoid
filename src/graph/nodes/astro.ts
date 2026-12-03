// [[composite-nodes#Packs]], [[C44]] dateSerials

import { GraphNode } from "../graphModel";
import { nodeOnCore } from "../nodeOnCore";
import { numIn, numOut, dateIn, dateOut, dateComboIn, numListOut, type Quantity } from "./shared";
import type { UnitCell } from "../unitValue";

type Answer = Quantity | (number | UnitCell | SolError | null)[];
import type { SolError } from "../errorValue";

export class SolarPositionNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    when: "Read as UTC.",
  };

  label: string;
  literals: Record<string, number> = { lat: 0, lon: 0 };
  cachedElevation: Answer = null;
  cachedAzimuth: Answer = null;
  cachedDeclination: Answer = null;
  unitAware = true;
  width = 220;
  height = 230;

  constructor(init?: { label?: string }) {
    super("SolarPosition");
    this.label = init?.label ?? "Sun Position";
    // Element-wise: a list of times answers a position each (the sun's path through a day).
    this.addInput("when", dateComboIn("Date & time"));
    this.addInput("lat", numIn("Latitude °"));
    this.addInput("lon", numIn("Longitude °"));
    this.addOutput("elevation", numListOut("Elevation"));
    this.addOutput("azimuth", numListOut("Azimuth"));
    this.addOutput("declination", numListOut("Declination"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { elevation: Answer; azimuth: Answer; declination: Answer };
  }
}

export class SunriseSunsetNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    sunrise: "In UTC.",
    sunset: "In UTC.",
  };

  label: string;
  literals: Record<string, number> = { lat: 0, lon: 0 };
  cachedSunrise: number | SolError | null = null;
  cachedSunset: number | SolError | null = null;
  cachedDayLength: Quantity = null;
  unitAware = true;
  width = 220;
  height = 220;

  constructor(init?: { label?: string }) {
    super("SunriseSunset");
    this.label = init?.label ?? "Sunrise / Sunset";
    this.addInput("when", dateIn("Date"));
    this.addInput("lat", numIn("Latitude °"));
    this.addInput("lon", numIn("Longitude °"));
    this.addOutput("sunrise", dateOut("Sunrise"));
    this.addOutput("sunset", dateOut("Sunset"));
    this.addOutput("daylength", numOut("Day length"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { sunrise: number | SolError | null; sunset: number | SolError | null; daylength: Quantity };
  }
}

export class MoonPhaseNode extends GraphNode {
  label: string;
  cachedPhase: number | SolError | null = null;
  cachedAge: Quantity = null;
  cachedIllumination: number | SolError | null = null;
  width = 210;
  height = 200;

  constructor(init?: { label?: string }) {
    super("MoonPhase");
    this.label = init?.label ?? "Moon Phase";
    this.addInput("when", dateIn("Date"));
    this.addOutput("phase", numOut("Phase 0–1"));
    this.addOutput("age", numOut("Age"));
    this.addOutput("illumination", numOut("Illuminated"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { phase: number | SolError | null; age: Quantity; illumination: number | SolError | null };
  }
}
