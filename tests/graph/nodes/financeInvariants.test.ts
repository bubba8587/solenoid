// [[B11]] maximalMerge, [[shared-kernels#Finance kernels]]
import { describe, it, expect } from "vitest";
import { dated } from "../datedInputs";
import { solDate } from "../../../src/graph/dateValue";
import {
  BondPricingNode, DiscountSecurityNode, DurationNode, CouponNode, AccruedInterestNode,
  PaymentBreakdownNode,
} from "../../../src/graph/nodes/finance";
import { coreFunction } from "../coreFunction";
import { compileEvaluator } from "../../../src/graph/excelFormula";
import { parseDateToSerial } from "../../../src/graph/nodes/date";

const d = (s: string) => parseDateToSerial(s);
const accrintM = (issue: number, settle: number, ...a: number[]) => coreFunction("ACCRINTM")!(solDate(issue), solDate(settle), ...a) as number;
const settle = d("2024-01-15"), maturity = d("2029-01-15");

describe("answers read off Excel", () => {
  it("ODDFPRICE / ODDFYIELD — the first coupon accrues from ISSUE across quasi periods", () => {
    // =ODDFPRICE(DATE(2024,1,25),DATE(2031,1,1),DATE(2023,11,11),DATE(2024,7,1),0.0575,0.06,100,2,0)
    const args = dated({ settle: [d("2024-01-25")], maturity: [d("2031-01-01")], issue: [d("2023-11-11")], firstcoupon: [d("2024-07-01")], rate: [0.0575], redemption: [100], frequency: [2] });
    expect(new BondPricingNode({ op: "oddfprice" }).data({ ...args, yld: [0.06] }).result as number)
      .toBeCloseTo(98.5737779, 6);
    // =ODDFYIELD(DATE(2024,1,25),DATE(2031,1,1),DATE(2023,11,11),DATE(2024,7,1),0.0575,98,100,2,0)
    expect(new BondPricingNode({ op: "oddfyield" }).data({ ...args, pr: [98] }).result as number)
      .toBeCloseTo(0.061035365, 8);
  });
  it("ODDLPRICE / ODDLYIELD — the odd-last period discounts with SIMPLE interest", () => {
    // =ODDLPRICE(DATE(2024,2,7),DATE(2024,6,15),DATE(2023,10,15),0.0375,0.0405,100,2,0)
    const args = dated({ settle: [d("2024-02-07")], maturity: [d("2024-06-15")], lastinterest: [d("2023-10-15")], rate: [0.0375], redemption: [100], frequency: [2] });
    expect(new BondPricingNode({ op: "oddlprice" }).data({ ...args, yld: [0.0405] }).result as number)
      .toBeCloseTo(99.87828601, 7);
    // =ODDLYIELD(DATE(2024,2,7),DATE(2024,6,15),DATE(2023,10,15),0.0375,99.8,100,2,0)
    expect(new BondPricingNode({ op: "oddlyield" }).data({ ...args, pr: [99.8] }).result as number)
      .toBeCloseTo(0.042712116, 8);
  });
  it("ACCRINT per basis — E is 360/freq for actual/360, actual only for actual/actual", () => {
    // =ACCRINT(DATE(2023,7,15),DATE(2024,1,15),DATE(2024,1,15),0.06,1000,2,basis)
    const acc = (basis: number) => new AccruedInterestNode().data(dated({
      issue: [d("2023-07-15")], settle: [d("2024-01-15")], rate: [0.06], par: [1000], frequency: [2], basis: [basis],
    })).result as number;
    expect(acc(0)).toBeCloseTo(30, 9);
    expect(acc(1)).toBeCloseTo(30, 9);
    expect(acc(2)).toBeCloseTo(30.66666667, 7);
  });
  it("ACCRINT accrues period by period on first_interest's schedule, as Excel's answers do", () => {
    const f = (s: string) => compileEvaluator(s)!({}) as number;
    // Excel's answers (fixtures/functions/ACCRINT.json): issue to settlement across a part period on actual/actual,
    // calc_method FALSE before the first coupon (negative), and a settlement past the first coupon.
    expect(f("ACCRINT(DATE(2017,1,1), DATE(2017,12,1), DATE(2017,4,1), 0.33, 3000, 4, 1)")).toBeCloseTo(241.12362637362637, 9);
    expect(f("ACCRINT(DATE(2017,1,1), DATE(2017,12,1), DATE(2017,4,1), 0.33, 3000, 4, 1, FALSE)")).toBeCloseTo(-253.8763736263736, 9);
    expect(f("ACCRINT(DATE(2021,6,1), DATE(2021,12,1), DATE(2022,3,1), 0.025, 5000, 2, 1)")).toBeCloseTo(93.23770491803279, 9);
    expect(f("ACCRINT(DATE(2020,1,1), DATE(2020,7,1), DATE(2021,1,1), 0.025, 5000, 2, 2)")).toBeCloseTo(126.38888888888889, 9);
  });
  const vdb = (cost: number, salvage: number, life: number, start: number, end: number, factor: number) =>
    coreFunction("VDB")!(cost, salvage, life, start, end, factor) as number;
  it("VDB matches Excel, fractional periods included", () => {
    expect(vdb(10000, 1000, 5, 0, 2, 2)!).toBeCloseTo(6400, 9);
    expect(vdb(10000, 1000, 5, 2, 5, 2)!).toBeCloseTo(2600, 9);
    expect(vdb(10000, 1000, 5, 0.5, 2.5, 2)!).toBeCloseTo(5120, 9);
  });
  it("MDURATION matches real Excel — Microsoft's published 5.7355689 is a doc typo", () => {
    // =MDURATION(DATE(2008,1,1),DATE(2016,1,1),0.08,0.09,2,1) = 5.735669814 in real Excel.
    expect(new DurationNode({ op: "mduration" }).data(dated({
      settle: [d("2008-01-01")], maturity: [d("2016-01-01")], coupon: [0.08], yld: [0.09], frequency: [2], basis: [1],
    })).result as number).toBeCloseTo(5.735669814, 7);
  });
  it("the COUP* family matches Excel when settlement lands ON a coupon date", () => {
    // Settle 15-Jan-2024, maturity 15-Jan-2029, semiannual, basis 0 (all six confirmed).
    const coup = (op: "coupdaybs" | "coupdays" | "coupdaysnc" | "coupnum" | "couppcd" | "coupncd") =>
      new CouponNode({ op }).data(dated({ settle: [settle], maturity: [maturity], frequency: [2], basis: [0] })).result as number;
    expect(coup("coupdaybs")).toBe(0);
    expect(coup("coupdays")).toBeCloseTo(180, 9);
    expect(coup("coupdaysnc")).toBeCloseTo(180, 9);
    expect(coup("coupnum")).toBe(10);
    expect(coup("couppcd")).toEqual(solDate(settle));
    expect(coup("coupncd")).toEqual(solDate(d("2024-07-15")));
  });
});



describe("ODDFPRICE ↔ ODDFYIELD and ODDLPRICE ↔ ODDLYIELD are inverses", () => {
  it("odd-FIRST price/yield round-trip", () => {
    const args = dated({ settle: [d("2024-01-25")], maturity: [d("2031-01-01")], issue: [d("2023-11-11")], firstcoupon: [d("2024-07-01")], rate: [0.0575], redemption: [100], frequency: [2] });
    const price = new BondPricingNode({ op: "oddfprice" }).data({ ...args, yld: [0.06] }).result as number;
    const yld = new BondPricingNode({ op: "oddfyield" }).data({ ...args, pr: [price] }).result as number;
    expect(yld).toBeCloseTo(0.06, 5);
  });
  it("odd-LAST price/yield round-trip", () => {
    const args = dated({ settle: [d("2024-02-07")], maturity: [d("2024-06-15")], lastinterest: [d("2023-10-15")], rate: [0.0375], redemption: [100], frequency: [2] });
    const price = new BondPricingNode({ op: "oddlprice" }).data({ ...args, yld: [0.0405] }).result as number;
    const yld = new BondPricingNode({ op: "oddlyield" }).data({ ...args, pr: [price] }).result as number;
    expect(yld).toBeCloseTo(0.0405, 5);
  });
});

describe("DURATION / MDURATION relationship", () => {
  const dur = (op: "duration" | "mduration", basis = 0) =>
    new DurationNode({ op }).data(dated({ settle: [settle], maturity: [maturity], coupon: [0.06], yld: [0.065], frequency: [2], basis: [basis] })).result as number;
  it("modified duration = Macaulay / (1 + y/freq), and is strictly smaller", () => {
    const mac = dur("duration"), mod = dur("mduration");
    expect(mod).toBeCloseTo(mac / (1 + 0.065 / 2), 6);
    expect(mac).toBeGreaterThan(0);
    expect(mac).toBeLessThan(5); // shorter than the 5-year maturity
  });
  it("matches Microsoft's documented DURATION example", () => {
    // =DURATION(DATE(2018,7,1), DATE(2048,1,1), 0.08, 0.09, 2, 1) = 10.9191453.
    const v = new DurationNode({ op: "duration" }).data(dated({
      settle: [d("2018-07-01")], maturity: [d("2048-01-01")],
      coupon: [0.08], yld: [0.09], frequency: [2], basis: [1],
    })).result as number;
    expect(v).toBeCloseTo(10.9191453, 7);
  });

  // One remaining coupon: Macaulay duration is exactly DSC/E/freq.
  describe("the basis input is applied to the first-period fraction", () => {
    const s = d("2023-02-15"), m = d("2023-07-01"); // mid-period settlement, one coupon left
    const durB = (basis: number) => new DurationNode({ op: "duration" })
      .data(dated({ settle: [s], maturity: [m], coupon: [0.06], yld: [0.05], frequency: [2], basis: [basis] })).result as number;
    const coupB = (op: "coupdaybs" | "coupdays", basis: number) => new CouponNode({ op })
      .data(dated({ settle: [s], maturity: [m], frequency: [2], basis: [basis] })).result as number;
    for (const basis of [0, 1, 2, 3, 4]) {
      it(`basis ${basis}: duration = (COUPDAYS - COUPDAYBS) / COUPDAYS / freq`, () => {
        expect(durB(basis)).toBeCloseTo((coupB("coupdays", basis) - coupB("coupdaybs", basis)) / coupB("coupdays", basis) / 2, 12);
      });
    }
    it("30/360 (basis 0) and actual/365 (basis 3) disagree, so the basis really reaches the math", () => {
      expect(durB(0)).not.toBeCloseTo(durB(3), 6);
    });
  });
});

describe("ACCRINTM = par·rate·A/D (Excel's documented closed form)", () => {
  const issue = d("2023-07-15"), mat = d("2024-01-15");
  it("30/360 accrues over A=180, D=360 → par·rate·½", () => {
    expect(accrintM(issue, mat, 0.06, 1000, 0)).toBeCloseTo(1000 * 0.06 * 180 / 360, 9);
  });
  it("actual/360 (basis 2) counts real days (184)", () => {
    expect(accrintM(issue, mat, 0.06, 1000, 2)).toBeCloseTo(1000 * 0.06 * 184 / 360, 9);
  });
  it("scales linearly with the accrual span", () => {
    const half = accrintM(issue, mat, 0.06, 1000, 0) as number;
    const full = accrintM(issue, d("2024-07-15"), 0.06, 1000, 0) as number; // a full 30/360 year
    expect(full).toBeCloseTo(2 * half, 9);
  });
});

describe("VDB depreciation is total-conserving and additive", () => {
  it("over the whole life it depreciates exactly cost − salvage", () => {
    expect(coreFunction("VDB")!(10000, 1000, 5, 0, 5, 2)).toBeCloseTo(9000, 6);
  });
});

describe("ONE Discount Security card: the op table drives the sockets", () => {
  it("a switch keeps the inputs both ops share (cables and literals stay), drops the rest, and orders the sockets per the new op", () => {
    const node = new DiscountSecurityNode({ op: "disc" });
    expect(Object.keys(node.inputs)).toEqual(["settle", "maturity", "pr", "redemption", "basis"]);
    const kept = node.inputs.pr;
    expect(node.keysDroppedBySwitch("received").sort()).toEqual(["pr", "redemption"]);
    node.setOp("received");
    expect(Object.keys(node.inputs)).toEqual(["settle", "maturity", "investment", "discount", "basis"]);
    node.setOp("yieldmat");
    expect(Object.keys(node.inputs)).toEqual(["settle", "maturity", "issue", "rate", "pr", "basis"]);
    expect(node.inputs.pr).not.toBe(kept); // it left and came back — a fresh socket
  });
  it("every op reads only its own inputs: a blank on a socket the op does not show is not a blank answer", () => {
    const settle = d("2024-01-15"), maturity = d("2024-07-15");
    const n = new DiscountSecurityNode({ op: "pricedisc" });
    expect(typeof n.data(dated({ settle: [settle], maturity: [maturity], pr: [null as unknown as number] })).result).toBe("number");
    expect(n.data(dated({ settle: [settle], maturity: [maturity], discount: [null as unknown as number] })).result).toBeNull();
  });
});

describe("ONE Accrued Interest card: frequency is the periodic form's socket", () => {
  it("switching to At maturity drops the periodic inputs (and nothing else); switching back restores them in place", () => {
    const node = new AccruedInterestNode();
    const periodic = ["issue", "firstinterest", "settle", "rate", "par", "frequency", "basis", "calcmethod"];
    expect(Object.keys(node.inputs)).toEqual(periodic);
    expect(node.keysDroppedBySwitch("maturity")).toEqual(["firstinterest", "frequency", "calcmethod"]);
    node.setOp("maturity");
    expect(Object.keys(node.inputs)).toEqual(["issue", "settle", "rate", "par", "basis"]);
    expect(node.keysDroppedBySwitch("periodic")).toEqual([]);
    node.setOp("periodic");
    expect(Object.keys(node.inputs)).toEqual(periodic);
  });
  it("Periodic is ACCRINT, first interest date and calc_method included ([[D73]] nodeCoversFormula)", () => {
    const f = (s: string) => compileEvaluator(s)!({}) as number;
    const card = (o: Record<string, unknown[]>) => new AccruedInterestNode().data(dated({
      issue: [d("2017-01-01")], settle: [d("2017-04-01")], rate: [0.33], par: [3000], frequency: [4], basis: [1], ...o,
    })).result as number;
    expect(card({ firstinterest: [d("2017-12-01")] })).toBeCloseTo(f("ACCRINT(DATE(2017,1,1), DATE(2017,12,1), DATE(2017,4,1), 0.33, 3000, 4, 1)"), 12);
    expect(card({ firstinterest: [d("2017-12-01")], calcmethod: [false] }))
      .toBeCloseTo(f("ACCRINT(DATE(2017,1,1), DATE(2017,12,1), DATE(2017,4,1), 0.33, 3000, 4, 1, FALSE)"), 12);
    expect(card({})).toBeCloseTo(f("ACCRINT(DATE(2017,1,1), , DATE(2017,4,1), 0.33, 3000, 4, 1)"), 12);
  });
  it("At maturity is ACCRINTM", () => {
    const issue = d("2023-07-15"), settle = d("2024-01-15");
    const viaNode = new AccruedInterestNode({ op: "maturity" }).data(dated({ issue: [issue], settle: [settle], rate: [0.06], par: [1000], basis: [0] })).result;
    expect(viaNode).toBeCloseTo(accrintM(issue, settle, 0.06, 1000, 0) as number, 12);
  });
});

describe("ONE Payment Breakdown card: Span drives the socket reshape", () => {
  it("One period ↔ Range keeps the shared rate/nper/pv (cables and literals), swaps per/fv for start/end", () => {
    const node = new PaymentBreakdownNode({ op: "ipmt" });
    expect(Object.keys(node.inputs)).toEqual(["rate", "per", "nper", "pv", "fv"]);
    const keptRate = node.inputs.rate, keptNper = node.inputs.nper, keptPv = node.inputs.pv;
    // Share flip stays within the pair — no socket change.
    expect(node.keysDroppedBySwitch("ppmt")).toEqual([]);
    // Span flip to the Range pair drops per/fv, adds start/end.
    expect(node.keysDroppedBySwitch("cumipmt").sort()).toEqual(["fv", "per"]);
    node.setOp("cumipmt");
    expect(Object.keys(node.inputs)).toEqual(["rate", "nper", "pv", "start", "end"]);
    expect(node.inputs.rate).toBe(keptRate); // shared sockets are the SAME objects (cables ride along)
    expect(node.inputs.nper).toBe(keptNper);
    expect(node.inputs.pv).toBe(keptPv);
    node.setOp("ipmt");
    expect(Object.keys(node.inputs)).toEqual(["rate", "per", "nper", "pv", "fv"]);
  });
});

describe("ONE Bond Pricing card: the odd-coupon dates are their own sockets", () => {
  it("PRICE shows yield not price; the odd-first ops add issue + first coupon; the odd-last ops swap in last interest", () => {
    const node = new BondPricingNode();
    expect(Object.keys(node.inputs)).toEqual(["settle", "maturity", "rate", "yld", "redemption", "frequency", "basis"]);
    node.setOp("oddfyield");
    expect(Object.keys(node.inputs)).toEqual(["settle", "maturity", "issue", "firstcoupon", "rate", "pr", "redemption", "frequency", "basis"]);
    expect(node.keysDroppedBySwitch("oddlyield").sort()).toEqual(["firstcoupon", "issue"]);
    node.setOp("oddlyield");
    expect(Object.keys(node.inputs)).toEqual(["settle", "maturity", "lastinterest", "rate", "pr", "redemption", "frequency", "basis"]);
  });
});

describe("odd-coupon date order", () => {
  it("ODD* dates out of Excel's order are #DOMAIN!, not a throw ([[C24]] arraySemantics)", () => {
    const first = { settle: [d("2024-01-25")], maturity: [d("2031-01-01")], rate: [0.0575], redemption: [100], frequency: [2], yld: [0.06] };
    // issue after the first coupon
    expect(new BondPricingNode({ op: "oddfprice" }).data(dated({ ...first, issue: [d("2024-08-01")], firstcoupon: [d("2024-07-01")] })).result).toMatchObject({ code: "#DOMAIN!" });
    // settlement on or after the first coupon
    expect(new BondPricingNode({ op: "oddfprice" }).data(dated({ ...first, issue: [d("2023-11-11")], firstcoupon: [d("2024-01-01")] })).result).toMatchObject({ code: "#DOMAIN!" });
    // settlement before the last interest date
    expect(new BondPricingNode({ op: "oddlprice" }).data(dated({ settle: [d("2023-09-01")], maturity: [d("2024-06-15")], lastinterest: [d("2023-10-15")], rate: [0.0375], redemption: [100], frequency: [2], yld: [0.0405] })).result)
      .toMatchObject({ code: "#DOMAIN!", message: "ODDLPRICE needs maturity after settlement, and settlement after the last interest date" });
  });
});
