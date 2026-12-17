export type MeasurementKind = "height" | "weight";
export type MeasurementSystem = "metric" | "imperial";

const numberPattern = String.raw`(\d+(?:\.\d+)?)`;
const plainNumber = new RegExp(`^${numberPattern}$`);

function numeric(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[″“”]/g, "\"")
    .replace(/\s+/g, " ");
}

function parseHeightSegment(segment: string, fallbackSystem: MeasurementSystem): number | undefined {
  const text = normalizeText(segment);
  const bare = text.match(plainNumber)?.[1];
  if (bare) {
    const amount = numeric(bare);
    return amount === undefined ? undefined : fallbackSystem === "metric" ? amount : amount * 2.54;
  }

  const centimeters = text.match(new RegExp(`^${numberPattern}\\s*(?:cm|centimeter|centimeters)$`));
  if (centimeters) return numeric(centimeters[1]);

  const meters = text.match(new RegExp(`^${numberPattern}\\s*(?:m|meter|meters)$`));
  if (meters) {
    const amount = numeric(meters[1]);
    return amount === undefined ? undefined : amount * 100;
  }

  const feetInches = text.match(new RegExp(`^${numberPattern}\\s*(?:ft|feet|foot|')(?:\\s*${numberPattern}\\s*(?:in|inch|inches|"|'')?)?$`));
  if (feetInches) {
    const feet = numeric(feetInches[1]) ?? 0;
    const inches = numeric(feetInches[2]) ?? 0;
    return feet * 30.48 + inches * 2.54;
  }

  const inchesOnly = text.match(new RegExp(`^${numberPattern}\\s*(?:in|inch|inches|"|'')$`));
  if (inchesOnly) {
    const inches = numeric(inchesOnly[1]);
    return inches === undefined ? undefined : inches * 2.54;
  }

  return undefined;
}

function parseWeightSegment(segment: string, fallbackSystem: MeasurementSystem): number | undefined {
  const text = normalizeText(segment);
  const bare = text.match(plainNumber)?.[1];
  if (bare) {
    const amount = numeric(bare);
    return amount === undefined ? undefined : fallbackSystem === "metric" ? amount : amount * 0.45359237;
  }

  const kilograms = text.match(new RegExp(`^${numberPattern}\\s*(?:kg|kgs|kilogram|kilograms)$`));
  if (kilograms) return numeric(kilograms[1]);

  const grams = text.match(new RegExp(`^${numberPattern}\\s*(?:g|gram|grams)$`));
  if (grams) {
    const amount = numeric(grams[1]);
    return amount === undefined ? undefined : amount / 1000;
  }

  const pounds = text.match(new RegExp(`^${numberPattern}\\s*(?:lb|lbs|pound|pounds)$`));
  if (pounds) {
    const amount = numeric(pounds[1]);
    return amount === undefined ? undefined : amount * 0.45359237;
  }

  return undefined;
}

function segmentUsesSystem(kind: MeasurementKind, segment: string, system: MeasurementSystem): boolean {
  const text = normalizeText(segment);
  if (kind === "height") {
    return system === "metric"
      ? /\b(?:cm|centimeter|centimeters|m|meter|meters)\b/.test(text)
      : /\b(?:ft|feet|foot|in|inch|inches)\b|['"]/.test(text);
  }
  return system === "metric"
    ? /\b(?:kg|kgs|kilogram|kilograms|g|gram|grams)\b/.test(text)
    : /\b(?:lb|lbs|pound|pounds)\b/.test(text);
}

export function parseMeasurement(kind: MeasurementKind, value: string, fallbackSystem: MeasurementSystem): number | undefined {
  const segments = value.split("/").map((segment) => segment.trim()).filter(Boolean);
  let firstParsed: number | undefined;
  for (const segment of segments.length ? segments : [value]) {
    const parsed = kind === "height" ? parseHeightSegment(segment, fallbackSystem) : parseWeightSegment(segment, fallbackSystem);
    if (parsed === undefined) continue;
    if (segmentUsesSystem(kind, segment, fallbackSystem)) return parsed;
    if (firstParsed === undefined) firstParsed = parsed;
  }
  return firstParsed;
}

function formatAmount(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function formatMeasurement(kind: MeasurementKind, canonicalValue: number, system: MeasurementSystem): string {
  if (kind === "height") {
    if (system === "metric") return `${formatAmount(canonicalValue)} cm`;
    const totalInches = Math.max(0, Math.round(canonicalValue / 2.54));
    const feet = Math.floor(totalInches / 12);
    const inches = totalInches % 12;
    return inches ? `${feet} ft ${inches} in` : `${feet} ft`;
  }
  if (system === "metric") return `${formatAmount(canonicalValue)} kg`;
  return `${formatAmount(canonicalValue / 0.45359237)} lb`;
}

export function convertMeasurementValue(kind: MeasurementKind, value: string, fromSystem: MeasurementSystem, toSystem: MeasurementSystem): string {
  const trimmed = value.trim();
  if (!trimmed || fromSystem === toSystem) return value;
  const parsed = parseMeasurement(kind, trimmed, fromSystem);
  return parsed === undefined ? value : formatMeasurement(kind, parsed, toSystem);
}

export function normalizeMeasurementValue(kind: MeasurementKind, value: string, system: MeasurementSystem): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const parsed = parseMeasurement(kind, trimmed, system);
  return parsed === undefined ? value : formatMeasurement(kind, parsed, system);
}

export function canonicalMeasurementKey(kind: MeasurementKind, value: string, system: MeasurementSystem): string {
  const parsed = parseMeasurement(kind, value, system);
  if (parsed === undefined) return normalizeText(value);
  const quantum = kind === "height" ? 0.5 : 0.1;
  return (Math.round(parsed / quantum) * quantum).toFixed(2);
}
