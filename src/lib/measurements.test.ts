import { describe, expect, it } from "vitest";
import { canonicalMeasurementKey, canonicalNumericMeasurementKey, formatMeasurement, normalizeMeasurementValue, parseMeasurement, type MeasurementKind, type MeasurementSystem } from "./measurements";

const convert = (kind: MeasurementKind, value: string, from: MeasurementSystem, to: MeasurementSystem) =>
  formatMeasurement(kind, parseMeasurement(kind, value, from)!, to);

describe("measurement units", () => {
  it("parses metric and imperial height formats including dual-unit AI output", () => {
    expect(parseMeasurement("height", "178 cm", "metric")).toBeCloseTo(178);
    expect(parseMeasurement("height", "1.78 m", "metric")).toBeCloseTo(178);
    expect(parseMeasurement("height", "5 ft 10 in", "imperial")).toBeCloseTo(177.8);
    expect(parseMeasurement("height", "5'10\"", "imperial")).toBeCloseTo(177.8);
    expect(parseMeasurement("height", "70 in", "imperial")).toBeCloseTo(177.8);
    expect(parseMeasurement("height", "5 ft 10 in / 178 cm", "metric")).toBeCloseTo(178);
    expect(parseMeasurement("height", "5'10/178cm", "metric")).toBeCloseTo(178);
    expect(parseMeasurement("height", "5'10/178cm", "imperial")).toBeCloseTo(177.8);
    expect(normalizeMeasurementValue("height", "5'10 1/2/179cm", "imperial")).toBe("5 ft 10.5 in");
    expect(normalizeMeasurementValue("height", "5'10 1/2/179cm", "metric")).toBe("179 cm");
  });

  it("parses metric and imperial weight formats including dual-unit AI output", () => {
    expect(parseMeasurement("weight", "73 kg", "metric")).toBeCloseTo(73);
    expect(parseMeasurement("weight", "160 lb", "imperial")).toBeCloseTo(72.5748);
    expect(parseMeasurement("weight", "160 lbs / 73 kg", "metric")).toBeCloseTo(73);
    expect(parseMeasurement("weight", "73kg / 160lb", "imperial")).toBeCloseTo(72.5748);
  });

  it("converts measurements between metric and imperial display units", () => {
    expect(convert("height", "178 cm", "metric", "imperial")).toBe("5 ft 10.1 in");
    expect(convert("height", "5 ft 10 in", "imperial", "metric")).toBe("177.8 cm");
    expect(convert("weight", "73 kg", "metric", "imperial")).toBe("160.9 lb");
    expect(convert("weight", "160 lb", "imperial", "metric")).toBe("72.6 kg");
  });

  it("normalizes AI-provided dual units into the selected system", () => {
    expect(normalizeMeasurementValue("height", "5 ft 6 in / 168 cm", "metric")).toBe("168 cm");
    expect(normalizeMeasurementValue("height", "5'10\" (178 cm)", "metric")).toBe("178 cm");
    expect(normalizeMeasurementValue("height", "5'10\" (178 cm)", "imperial")).toBe("5 ft 10 in");
    expect(normalizeMeasurementValue("height", "185 (6 ft)", "metric")).toBe("185 cm");
    expect(normalizeMeasurementValue("height", "190 (6 ft)", "metric")).toBe("190 cm");
    expect(normalizeMeasurementValue("height", "72 (6 ft)", "metric")).toBe("182.9 cm");
    expect(normalizeMeasurementValue("height", "185 (6 ft)", "imperial")).toBe("6 ft");
    expect(normalizeMeasurementValue("height", "185 (185 cm)", "imperial")).toBe("6 ft 0.8 in");
    expect(normalizeMeasurementValue("height", "5 ft 6 in / 168 cm", "imperial")).toBe("5 ft 6 in");
    expect(normalizeMeasurementValue("weight", "145 lb / 66 kg", "metric")).toBe("66 kg");
    expect(normalizeMeasurementValue("weight", "145 lb / 66 kg", "imperial")).toBe("145 lb");
    expect(normalizeMeasurementValue("weight", "80 (80 kg)", "imperial")).toBe("176.4 lb");
    expect(normalizeMeasurementValue("weight", "150 (68 kg)", "metric")).toBe("68 kg");
  });

  it("uses the current system for bare numbers and preserves unrecognized text", () => {
    expect(convert("height", "70", "imperial", "metric")).toBe("177.8 cm");
    expect(convert("weight", "70", "metric", "imperial")).toBe("154.3 lb");
    expect(normalizeMeasurementValue("height", "towering", "metric")).toBe("towering");
    expect(formatMeasurement("height", 182.88, "imperial")).toBe("6 ft");
  });

  it("parses fractional inches without treating the fraction as a unit separator", () => {
    expect(parseMeasurement("height", "3/4 in", "imperial")).toBeCloseTo(1.905);
    expect(parseMeasurement("height", "5 ft 3/4 in", "imperial")).toBeCloseTo(154.305);
    expect(normalizeMeasurementValue("height", "5' 7/8\"", "imperial")).toBe("5 ft 0.9 in");
    expect(convert("height", "3/4 in", "imperial", "metric")).toBe("1.9 cm");
    expect(convert("height", "1 cm", "metric", "imperial")).toBe("0.4 in");
    expect(parseMeasurement("height", "5 ft 3/4 in / 178 cm", "imperial")).toBeCloseTo(154.305);
  });

  it("keeps equivalent measurements stable across display-unit round trips", () => {
    expect(canonicalMeasurementKey("height", "178 cm", "metric")).toBe(canonicalMeasurementKey("height", "5 ft 10 in", "imperial"));
    expect(canonicalMeasurementKey("height", "5 ft 11 in", "imperial")).toBe(canonicalMeasurementKey("height", "180.3 cm", "metric"));
    expect(canonicalMeasurementKey("weight", "73 kg", "metric")).toBe(canonicalMeasurementKey("weight", "160.9 lb", "imperial"));
    expect(canonicalNumericMeasurementKey("height", 178.2)).toBe("178.00");
    expect(canonicalNumericMeasurementKey("weight", 73.04)).toBe("73.00");
  });
});
