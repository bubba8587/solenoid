// [[B15]] leanCore, [[C79]] packActivationIsPresentation, [[composite-nodes#Packs]], [[C51]] formulaNaming, [[C17]] shareImpl
// Angles are in degrees at every socket (each formula converts to radians itself); distances in meters.

import { SolarPositionNode, SunriseSunsetNode, MoonPhaseNode } from "../nodeClasses";
import { placeFormulas, type Pack, type FormulaPackEntry } from "./packShared";
import { EARTHSKY_PACK_FORMULAS } from "./earthskyFormulas";

const EARTH_FORMULAS: FormulaPackEntry[] = [
  { type: "es-haversine", label: "Great-Circle Distance", expr:
      "2*6371.0088*ASIN(SQRT(SIN((lat2-lat1)*PI()/360)^2+COS(lat1*PI()/180)*COS(lat2*PI()/180)*SIN((lon2-lon1)*PI()/360)^2))",
    description: "Shortest distance in km between two latitude/longitude points in degrees using the haversine formula on the mean-radius sphere.",
    keywords: "haversine gps distance nautical flight",
    varDescriptions: { lat1: "Start latitude (°)", lon1: "Start longitude (°)", lat2: "End latitude (°)", lon2: "End longitude (°)" } },
  { type: "es-bearing", label: "Initial Bearing", expr:
      "MOD(DEGREES(ATAN2(COS(lat1*PI()/180)*SIN(lat2*PI()/180)-SIN(lat1*PI()/180)*COS(lat2*PI()/180)*COS((lon2-lon1)*PI()/180),SIN((lon2-lon1)*PI()/180)*COS(lat2*PI()/180)))+360,360)",
    description: "Initial compass bearing in degrees from north for a great-circle leg from point 1 to point 2, with coordinates in degrees.",
    keywords: "azimuth heading course navigation",
    varDescriptions: { lat1: "Start latitude (°)", lon1: "Start longitude (°)", lat2: "End latitude (°)", lon2: "End longitude (°)" } },
  { type: "es-gravity", label: "Gravity at Latitude", expr:
      "9.780327*(1+0.0053024*SIN(lat*PI()/180)^2-0.0000058*SIN(2*lat*PI()/180)^2)-0.000003086*h",
    description: "Local gravity in m/s² from the 1980 International Gravity Formula at latitude lat (°) with free-air correction for altitude h in meters.",
    keywords: "igf wgs84 gravitational acceleration",
    varDescriptions: { lat: "Latitude (°)", h: "Altitude (m)" },
    units: { h: "m" } },
  { type: "es-horizon", label: "Distance to Horizon", expr: "SQRT(2*6371008.8*h)/1000",
    description: "Geometric distance to the horizon in km from eye height h in meters above the surface, without atmospheric refraction.",
    keywords: "visibility sea level lookout",
    varDescriptions: { h: "Eye height (m)" },
    units: { h: "m" } },
];

const ORBIT_FORMULAS: FormulaPackEntry[] = [
  { type: "es-escape-velocity", label: "Escape Velocity", expr: "SQRT(2*G*m/r)", constants: { G: "G" },
    description: "Escape speed v = √(2GM/r) from radius r (m) around mass m (kg). Earth surface is about 11.2 km/s.",
    keywords: "rocket delta v",
    varDescriptions: { m: "Body mass (kg)", r: "Distance from center (m)" },
    units: { m: "kg", r: "m" } },
  { type: "es-orbital-velocity", label: "Circular Orbital Velocity", expr: "SQRT(G*m/r)", constants: { G: "G" },
    description: "Circular orbital speed v = √(GM/r) at radius r (m) around mass m (kg). Low Earth orbit is about 7.8 km/s.",
    keywords: "satellite leo",
    varDescriptions: { m: "Central mass (kg)", r: "Orbit radius (m)" },
    units: { m: "kg", r: "m" } },
  { type: "es-orbital-period", label: "Orbital Period (Kepler)", expr: "2*PI()*SQRT(r^3/(G*m))", constants: { G: "G" },
    description: "Orbital period T = 2π√(a³/GM) in seconds for semi-major axis r (m) around mass m (kg).",
    keywords: "kepler third law satellite year",
    varDescriptions: { r: "Semi-major axis (m)", m: "Central mass (kg)" },
    units: { m: "kg", r: "m" } },
  { type: "es-schwarzschild", label: "Schwarzschild Radius", expr: "2*G*m/c^2", constants: { G: "G", c: "c" },
    description: "Event-horizon radius r = 2GM/c² of mass m (kg). The Sun's is about 3 km.",
    keywords: "black hole relativity",
    varDescriptions: { m: "Mass (kg)" },
    units: { m: "kg" } },
];

export const EARTHSKY_FORMULAS: FormulaPackEntry[] = [...EARTH_FORMULAS, ...ORBIT_FORMULAS];

export const EARTHSKY_PACK: Pack = {
  formulas: EARTHSKY_PACK_FORMULAS,
  id: "earthsky",
  seed: "pack-earthsky",
  tags: ["physics-constant"],
  group: "Science & Engineering",
  name: "Earth & Sky",
  description: "Great-circle distance and bearing, gravity by latitude, horizon, Kepler orbits, escape velocity, NOAA sun position and rise/set, and moon phase.",
  builtin: true,
  defaultActive: false,
  nodes: [
    ...placeFormulas(["Packs", "Earth & Sky"], EARTH_FORMULAS),
    {
      path: ["Packs", "Earth & Sky"],
      entry: {
        type: "es-sun-position",
        label: "Sun Position",
        description: "Solar elevation, azimuth, and declination for a UTC date and time at a latitude/longitude using the geometric NOAA solar calculator without refraction.",
        keywords: "solar elevation azimuth altitude noaa panel shadow",
        create: () => new SolarPositionNode(),
      },
    },
    {
      path: ["Packs", "Earth & Sky"],
      entry: {
        type: "es-sunrise-sunset",
        label: "Sunrise / Sunset",
        fx: ["SUNRISE", "SUNSET", "DAYLENGTH"],
        description: "Sunrise and sunset times (UTC) and day length for a date and latitude/longitude using the NOAA formulation with standard refraction. Blank during polar day or night.",
        keywords: "dawn dusk daylight noaa golden hour",
        create: () => new SunriseSunsetNode(),
      },
    },
    {
      path: ["Packs", "Earth & Sky"],
      entry: {
        type: "es-moon-phase",
        label: "Moon Phase",
        description: "Lunar phase (0 new to 0.5 full), age in days, and illuminated fraction for a date using a mean-synodic approximation accurate to about half a day.",
        keywords: "lunar full new moon crescent illumination",
        create: () => new MoonPhaseNode(),
      },
    },
    ...placeFormulas(["Packs", "Earth & Sky", "Orbits"], ORBIT_FORMULAS),
  ],
};
