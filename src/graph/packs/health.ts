// [[B15]] leanCore, [[C79]] packActivationIsPresentation, [[composite-nodes#Packs]], [[C51]] formulaNaming, [[C17]] shareImpl
// Metric inputs throughout (kg, cm, years); a sex-specific equation ships as two presets, never a hidden ±sign input.

import { HrZonesNode } from "../nodeClasses";
import { placeFormulas, type Pack, type FormulaPackEntry } from "./packShared";
import { HEALTH_PACK_FORMULAS } from "./healthFormulas";

const HEALTH_BODY: FormulaPackEntry[] = [
  { type: "hf-bmi", label: "BMI", expr: "w/h^2",
    varDescriptions: { w: "Body weight (kg)", h: "Height (m)" },
    description: "Body mass index: weight w (kg) ÷ height h (m) squared. 18.5–25 is the WHO normal range.",
    keywords: "body mass index", units: { w: "kg", h: "m" } },
  { type: "hf-bsa-mosteller", label: "Body Surface Area (Mosteller)", expr: "SQRT(w*hcm/3600)",
    varDescriptions: { w: "Body weight (kg)", hcm: "Height (cm)" },
    description: "BSA in m² from weight w (kg) and height hcm (cm), by √(w·h/3600). The dosing standard.",
    keywords: "bsa dosing", units: { w: "kg", hcm: "cm" } },
  { type: "hf-bsa-dubois", label: "Body Surface Area (Du Bois)", expr: "0.007184*w^0.425*hcm^0.725",
    varDescriptions: { w: "Body weight (kg)", hcm: "Height (cm)" },
    description: "BSA in m² from weight w (kg) and height hcm (cm) by the 1916 Du Bois & Du Bois formula.",
    keywords: "bsa", units: { w: "kg", hcm: "cm" } },
  { type: "hf-ibw-devine-m", label: "Ideal Body Weight (Men, Devine)", expr: "50+2.3*(hcm/2.54-60)",
    varDescriptions: { hcm: "Height (cm)" },
    description: "Devine ideal weight (kg) for men from height hcm (cm): 50 kg + 2.3 kg per inch over 5 ft.", units: { hcm: "cm" } },
  { type: "hf-ibw-devine-w", label: "Ideal Body Weight (Women, Devine)", expr: "45.5+2.3*(hcm/2.54-60)",
    varDescriptions: { hcm: "Height (cm)" },
    description: "Devine ideal weight (kg) for women from height hcm (cm): 45.5 kg + 2.3 kg per inch over 5 ft.", units: { hcm: "cm" } },
];

const HEALTH_COMPOSITION: FormulaPackEntry[] = [
  { type: "hf-bodyfat-deurenberg-m", label: "Body Fat % (Men, Deurenberg)", expr: "1.2*bmi+0.23*age-16.2",
    varDescriptions: { bmi: "Body mass index (kg/m²)", age: "Age (years)" },
    description: "Body-fat % for men from BMI and age. Deurenberg 1991: 1.2·BMI + 0.23·age − 10.8·1 − 5.4." },
  { type: "hf-bodyfat-deurenberg-w", label: "Body Fat % (Women, Deurenberg)", expr: "1.2*bmi+0.23*age-5.4",
    varDescriptions: { bmi: "Body mass index (kg/m²)", age: "Age (years)" },
    description: "Body-fat % for women from BMI and age. Deurenberg 1991: 1.2·BMI + 0.23·age − 5.4." },
  { type: "hf-bodyfat-navy-m", label: "Body Fat % (Men, US Navy)", expr: "495/(1.0324-0.19077*LOG10(waist-neck)+0.15456*LOG10(hcm))-450",
    varDescriptions: { waist: "Waist circumference (cm)", neck: "Neck circumference (cm)", hcm: "Height (cm)" },
    description: "US Navy circumference method for men from waist, neck, and height hcm, all in cm.",
    keywords: "tape measure circumference", units: { waist: "cm", neck: "cm", hcm: "cm" } },
  { type: "hf-bodyfat-navy-w", label: "Body Fat % (Women, US Navy)", expr: "495/(1.29579-0.35004*LOG10(waist+hip-neck)+0.221*LOG10(hcm))-450",
    varDescriptions: { waist: "Waist circumference (cm)", hip: "Hip circumference (cm)", neck: "Neck circumference (cm)", hcm: "Height (cm)" },
    description: "US Navy circumference method for women from waist, hip, neck, and height hcm, all in cm.",
    keywords: "tape measure circumference", units: { waist: "cm", hip: "cm", neck: "cm", hcm: "cm" } },
];

const HEALTH_ENERGY: FormulaPackEntry[] = [
  { type: "hf-bmr-mifflin-m", label: "BMR (Men, Mifflin-St Jeor)", expr: "10*w+6.25*hcm-5*age+5",
    varDescriptions: { w: "Body weight (kg)", hcm: "Height (cm)", age: "Age (years)" },
    description: "Resting calories/day for men from weight w (kg), height hcm (cm), and age in years. Current ADA standard.",
    keywords: "basal metabolic rate calories", units: { w: "kg", hcm: "cm" } },
  { type: "hf-bmr-mifflin-w", label: "BMR (Women, Mifflin-St Jeor)", expr: "10*w+6.25*hcm-5*age-161",
    varDescriptions: { w: "Body weight (kg)", hcm: "Height (cm)", age: "Age (years)" },
    description: "Resting calories/day for women from weight w (kg), height hcm (cm), and age in years. Current ADA standard.",
    keywords: "basal metabolic rate calories", units: { w: "kg", hcm: "cm" } },
  { type: "hf-bmr-harris-m", label: "BMR (Men, Harris-Benedict)", expr: "88.362+13.397*w+4.799*hcm-5.677*age",
    varDescriptions: { w: "Body weight (kg)", hcm: "Height (cm)", age: "Age (years)" },
    description: "Resting calories/day for men by the revised 1984 Harris-Benedict equation.",
    keywords: "basal metabolic rate", units: { w: "kg", hcm: "cm" } },
  { type: "hf-bmr-harris-w", label: "BMR (Women, Harris-Benedict)", expr: "447.593+9.247*w+3.098*hcm-4.33*age",
    varDescriptions: { w: "Body weight (kg)", hcm: "Height (cm)", age: "Age (years)" },
    description: "Resting calories/day for women by the revised 1984 Harris-Benedict equation.",
    keywords: "basal metabolic rate", units: { w: "kg", hcm: "cm" } },
  { type: "hf-tdee", label: "TDEE", expr: "bmr*activity",
    varDescriptions: { bmr: "Basal metabolic rate (kcal/day)", activity: "Activity factor" },
    description: "Total daily energy expenditure: BMR × activity factor (1.2 sedentary, 1.375 light, 1.55 moderate, 1.725 hard, 1.9 athlete).",
    keywords: "total daily energy expenditure calories maintenance" },
  { type: "hf-calories-mets", label: "Calories Burned (METs)", expr: "met*w*hrs",
    varDescriptions: { met: "Activity MET value", w: "Body weight (kg)", hrs: "Duration (hr)" },
    description: "Calories burned (kcal): activity MET value × weight w (kg) × duration hrs. Running ≈ 9.8, cycling ≈ 7.5, walking ≈ 3.5.",
    keywords: "exercise energy", units: { w: "kg", hrs: "hr" } },
];

const HEALTH_CARDIO: FormulaPackEntry[] = [
  { type: "hf-maxhr-classic", label: "Max Heart Rate (220 − age)", expr: "220-age",
    varDescriptions: { age: "Age (years)" },
    description: "Traditional max-HR estimate: quick, though it tends to underestimate for older ages. See also the Tanaka preset." },
  { type: "hf-maxhr-tanaka", label: "Max Heart Rate (Tanaka)", expr: "208-0.7*age",
    varDescriptions: { age: "Age (years)" },
    description: "Tanaka 2001 max-HR regression estimate, 208 − 0.7·age." },
  { type: "hf-karvonen", label: "Target Heart Rate (Karvonen)", expr: "(hrmax-hrrest)*intensity+hrrest",
    varDescriptions: { hrmax: "Maximum heart rate (bpm)", hrrest: "Resting heart rate (bpm)", intensity: "Intensity" },
    description: "Training-zone heart rate from max and resting HR at an intensity fraction (0.5–0.85) using the heart-rate reserve method.",
    keywords: "heart rate reserve zone training" },
  { type: "hf-vo2max-cooper", label: "VO₂max (Cooper Test)", expr: "(d-504.9)/44.73",
    varDescriptions: { d: "Distance (m)" },
    description: "Aerobic capacity (ml/kg/min) from 12-minute run distance d in meters.",
    keywords: "aerobic fitness running", units: { d: "m" } },
];

const HEALTH_CLINICAL: FormulaPackEntry[] = [
  { type: "hf-crcl-cockcroft-m", label: "Creatinine Clearance (Men)", expr: "(140-age)*w/(72*scr)",
    varDescriptions: { age: "Age (years)", w: "Body weight (kg)", scr: "Serum creatinine (mg/dL)" },
    description: "Cockcroft-Gault estimate (ml/min) from age, weight w (kg), and serum creatinine scr (mg/dL).",
    keywords: "kidney renal gfr", units: { w: "kg", scr: "mg/dL" } },
  { type: "hf-crcl-cockcroft-w", label: "Creatinine Clearance (Women)", expr: "0.85*(140-age)*w/(72*scr)",
    varDescriptions: { age: "Age (years)", w: "Body weight (kg)", scr: "Serum creatinine (mg/dL)" },
    description: "Cockcroft-Gault estimate for women (ml/min): the male formula × 0.85.",
    keywords: "kidney renal gfr", units: { w: "kg", scr: "mg/dL" } },
];

export const HEALTH_FORMULAS: FormulaPackEntry[] = [
  ...HEALTH_BODY, ...HEALTH_COMPOSITION, ...HEALTH_ENERGY, ...HEALTH_CARDIO, ...HEALTH_CLINICAL,
];

export const HEALTH_PACK: Pack = {
  formulas: HEALTH_PACK_FORMULAS,
  id: "health",
  seed: "pack-health",
  group: "Everyday",
  name: "Health & Fitness",
  description: "BMI, BSA, BMR and TDEE, body fat, heart-rate zones, VO₂max, ideal weight, and creatinine clearance using metric inputs. Estimates, not medical advice.",
  builtin: true,
  defaultActive: false,
  nodes: [
    {
      path: ["Packs", "Health & Fitness"],
      entry: {
        type: "hf-zones",
        label: "Heart-Rate Zones",
        fx: ["HEARTRATEZONES"],
        description: "Outputs five training zones (Z1–Z5 low and high BPM) as a table from age or a supplied max HR, using the Karvonen method when resting HR is provided.",
        keywords: "heart rate zones training karvonen bpm z1 z2 z3 z4 z5",
        create: () => new HrZonesNode(),
      },
    },
    ...placeFormulas(["Packs", "Health & Fitness"], HEALTH_BODY),
    ...placeFormulas(["Packs", "Health & Fitness", "Body Composition"], HEALTH_COMPOSITION),
    ...placeFormulas(["Packs", "Health & Fitness", "Energy & Metabolism"], HEALTH_ENERGY),
    ...placeFormulas(["Packs", "Health & Fitness", "Heart & Cardio"], HEALTH_CARDIO),
    ...placeFormulas(["Packs", "Health & Fitness"], HEALTH_CLINICAL),
  ],
  units: [
    { id: "kcal", label: " kcal", group: "health", groupLabel: "Health" },
    { id: "bpm", label: " bpm", group: "health" },
    { id: "kgm2", label: " kg/m²", group: "health" },
  ],
};
