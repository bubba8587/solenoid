// [[C51]] formulaNaming
// Lab units throughout: grams, moles, liters, kelvin where absolute.

import { ElementNode, MolarMassNode } from "../nodeClasses";
import { placeFormulas, type Pack, type FormulaPackEntry } from "./packShared";
import { CHEMISTRY_PACK_FORMULAS } from "./chemistryFormulas";

const CHEM_AMOUNTS: FormulaPackEntry[] = [
  { type: "ch-moles-mass", label: "Moles ↔ Mass", expr: "n = m / mm", equation: true,
    description: "Solves n = m/mm for whichever variable is left open: moles from mass, mass from moles, or molar mass from both.",
    keywords: "amount substance stoichiometry grams moles molar",
    varDescriptions: { n: "Amount (mol)", m: "Mass (g)", mm: "Molar mass (g/mol)" } },
  { type: "ch-molarity", label: "Molarity", expr: "n/v",
    description: "Concentration in mol/L: moles n divided by volume v in liters.",
    keywords: "concentration molar",
    varDescriptions: { n: "Amount (mol)", v: "Volume (L)" }, units: { n: "mol", v: "L" } },
  { type: "ch-dilution", label: "Dilution (C₂)", expr: "c1*v1/v2",
    description: "Concentration after dilution, C₁V₁ = C₂V₂ solved for C₂. Any consistent units.",
    keywords: "c1v1 stock solution",
    varDescriptions: { c1: "Stock concentration", v1: "Stock volume", v2: "Final volume" } },
  { type: "ch-percent-yield", label: "Percent Yield", expr: "actual/theoretical*100",
    description: "Reaction yield as a percentage: actual divided by theoretical amount, times 100.",
    varDescriptions: { actual: "Actual yield", theoretical: "Theoretical yield" } },
];

const CHEM_EQUILIBRIA: FormulaPackEntry[] = [
  { type: "ch-ph", label: "pH ↔ [H⁺]", expr: "ph = -LOG10(h)", equation: true,
    description: "Solves pH = −log₁₀[H⁺] in either direction: provide h (mol/L) for pH, or ph for concentration.",
    keywords: "acid base hydrogen concentration",
    varDescriptions: { ph: "pH", h: "[H⁺] (mol/L)" } },
  { type: "ch-nernst", label: "Nernst Equation", expr: "e0-R*tk/(z*F)*LN(q)", constants: { R: "rgas", F: "faraday" },
    description: "Cell potential E = E° − RT/zF·ln Q off standard conditions: standard potential e0 (V), temperature tk (K), electrons z, and reaction quotient q.",
    keywords: "electrochemistry cell potential redox",
    varDescriptions: { e0: "Standard potential E° (V)", tk: "Temperature (K)", z: "Electrons transferred", q: "Reaction quotient Q" }, units: { tk: "K" } },
  { type: "ch-arrhenius", label: "Arrhenius Rate", expr: "a*EXP(-ea/(R*tk))", constants: { R: "rgas" },
    description: "Rate constant k = A·e^(−Ea/RT) from pre-exponential factor a, activation energy ea (J/mol), and temperature tk (K).",
    keywords: "kinetics activation energy",
    varDescriptions: { a: "Pre-exponential factor A", ea: "Activation energy (J/mol)", tk: "Temperature (K)" }, units: { tk: "K" } },
  { type: "ch-gibbs", label: "Gibbs Free Energy", expr: "dh-tk*ds",
    description: "ΔG = ΔH − TΔS from enthalpy dh (J/mol), temperature tk (K), and entropy ds (J/mol·K). Negative values indicate a spontaneous process.",
    keywords: "thermodynamics spontaneous",
    varDescriptions: { dh: "Enthalpy change ΔH (J/mol)", tk: "Temperature (K)", ds: "Entropy change ΔS (J/(mol·K))" }, units: { tk: "K" } },
  { type: "ch-beer-lambert", label: "Beer–Lambert Absorbance", expr: "eps*b*conc",
    description: "Absorbance A = εbc from molar absorptivity eps (L/mol·cm), path length b (cm), and concentration conc (mol/L).",
    keywords: "spectroscopy absorbance cuvette",
    varDescriptions: { eps: "Molar absorptivity (L/(mol·cm))", b: "Path length (cm)", conc: "Concentration (mol/L)" }, units: { b: "cm" } },
  { type: "ch-half-life", label: "Decay Remaining", expr: "n0*0.5^(t/thalf)",
    description: "Amount remaining N = N₀·(½)^(t/t½) after elapsed time t with half-life thalf in the same time units.",
    keywords: "radioactive exponential decay",
    varDescriptions: { n0: "Initial amount", t: "Elapsed time", thalf: "Half-life" } },
  { type: "ch-decay-constant", label: "Decay Constant", expr: "LN(2)/thalf",
    description: "Decay constant λ = ln 2 / t½ from a half-life, in the same time unit.",
    keywords: "radioactive lambda",
    varDescriptions: { thalf: "Half-life" } },
];

export const CHEMISTRY_FORMULAS: FormulaPackEntry[] = [...CHEM_AMOUNTS, ...CHEM_EQUILIBRIA];

export const CHEMISTRY_PACK: Pack = {
  formulas: CHEMISTRY_PACK_FORMULAS,
  id: "chemistry",
  seed: "pack-chemistry",
  tags: ["physics-constant"],
  group: "Science & Engineering",
  name: "Chemistry Basics",
  description: "Periodic table, molar mass including hydrates, moles, molarity, dilution, pH, Nernst, Arrhenius, Gibbs, Beer–Lambert, and decay.",
  builtin: true,
  defaultActive: false,
  nodes: [
    {
      path: ["Packs", "Chemistry"],
      entry: {
        type: "ch-element", updated: "1.6",
        label: "Element",
        description: "Periodic-table lookup by symbol, name, or atomic number, returning IUPAC standard atomic weight (g/mol) and atomic number.",
        keywords: "periodic table atomic weight number symbol",
        create: () => new ElementNode(),
      },
    },
    {
      path: ["Packs", "Chemistry"],
      entry: {
        type: "ch-molar-mass",
        label: "Molar Mass",
        description: "Molecular weight in g/mol of a chemical formula, supporting parentheses and hydrates such as Ca(OH)2 and CuSO4·5H2O.",
        keywords: "molecular weight formula weight mw",
        create: () => new MolarMassNode(),
      },
    },
    ...placeFormulas(["Packs", "Chemistry"], CHEM_AMOUNTS),
    ...placeFormulas(["Packs", "Chemistry", "Equilibria & Kinetics"], CHEM_EQUILIBRIA),
  ],
  units: [
    { id: "mol", label: " mol", group: "chemistry", groupLabel: "Chemistry" },
    { id: "mmol", label: " mmol", group: "chemistry" },
    { id: "gmol", label: " g/mol", group: "chemistry" },
    { id: "molL", label: " mol/L", group: "chemistry" },
  ],
};
