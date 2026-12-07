import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadCases, runCase, specDirectory, supportedStandards } from "./spec-runner.js";

// Every case of the conformance tests of the standard (tests/conformance/spec, copied from Adisoreq/FormuLang/tests
// by scripts/sync-conformance.mjs; the revision is in tests/conformance/spec/REVISION).

/**
 * Cases that disagree with the algorithm of the standard itself (docs/conformance.md, "Known deviations"), the same
 * as in FormuLang.NET. They must keep failing: when the standard is fixed and the case passes, remove it here.
 */
const knownDeviations: Readonly<Record<string, string>> = {
  "stock.context.005":
    "the result of the strategy is { }, an Object without signal: an OPERATION_ERROR of the iteration " +
    "(docs/standards/stock/README.md, Strategy Context; the same rule as stock.strategy.002)",
  "units.arithmetic.010":
    "30cm * 2m expects 60cm^2, but the algorithm of MUL converts 2m to the matching factor cm (200cm), so the result " +
    "is 6000cm^2 (0.6 m^2, the same area as 2m * 30cm) (docs/standards/units/README.md#multiplication-and-division)",
};

const cases = loadCases();

describe("Conformance tests of the standard", () => {
  it("loads every file", () => {
    expect(existsSync(join(specDirectory, "REVISION"))).toBe(true);
    expect(cases.some((c) => c.file.startsWith("core/"))).toBe(true);
    expect(cases.some((c) => c.file.startsWith("stock/"))).toBe(true);
    expect(cases.some((c) => c.file.startsWith("algebra/"))).toBe(true);
    expect(cases.some((c) => c.file.startsWith("units/"))).toBe(true);
  });

  it.each(cases.map((c) => [c.id, c] as const))("%s", (id, testCase) => {
    // A case that requires a standard the library does not implement is skipped (it passes trivially)
    if (testCase.standards.some((s) => !supportedStandards.has(s))) return;
    const problems = runCase(testCase);
    const reason = knownDeviations[id];
    if (reason !== undefined) {
      expect(problems.length, `${id} passes now: remove it from the known deviations (${reason}).`).toBeGreaterThan(0);
      return;
    }
    expect(problems, `${id} (${testCase.file})\nFormula:\n${testCase.formula}`).toEqual([]);
  });
});
