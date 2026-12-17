import { describe, expect, it } from "vitest";
import { SAMPLE_SETUP_EXAMPLE_COUNT, SETUP_EXAMPLE_POOLS, sampleSetupExamples } from "./setupExamples";

describe("setup example pools", () => {
  it("provides about two hundred unique examples across world and character setup", () => {
    const all = [...SETUP_EXAMPLE_POOLS.world, ...SETUP_EXAMPLE_POOLS.character];
    expect(SETUP_EXAMPLE_POOLS.world).toHaveLength(100);
    expect(SETUP_EXAMPLE_POOLS.character).toHaveLength(100);
    expect(new Set(all).size).toBe(200);
    expect(all.some((example) => example.includes("FFVII") || example.includes("Bowser"))).toBe(false);
  });

  it("samples three unique examples from the requested kind", () => {
    for (const kind of ["world", "character"] as const) {
      const sample = sampleSetupExamples(kind);
      expect(sample).toHaveLength(SAMPLE_SETUP_EXAMPLE_COUNT);
      expect(new Set(sample).size).toBe(SAMPLE_SETUP_EXAMPLE_COUNT);
      expect(sample.every((example) => SETUP_EXAMPLE_POOLS[kind].includes(example))).toBe(true);
    }
  });
});
