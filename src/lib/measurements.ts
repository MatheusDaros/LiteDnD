export type MeasurementKind = "height" | "weight";
export type MeasurementSystem = "metric" | "imperial";

const numberPattern = String.raw`(\d+\/\d+|\d+(?:\.\d+)?(?:\s+\d+\/\d+)?)`;
const plainNumber = new RegExp(`^${numberPattern}$`);

function numeric(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const mixed = value.match(/^(\d+(?:\.\d+)?)\s+(\d+)\/(\d+)$/);
  if (mixed) {
    const denominator = Number(mixed[3]);
    return denominator ? Number(mixed[1]) + Number(mixed[2]) / denominator : undefined;
  }
  const fraction = value.match(/^(\d+)\/(\d+)$/);
  if (fraction) {
    const denominator = Number(fraction[2]);
    return denominator ? Number(fraction[1]) / denominator : undefined;
  }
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
      ? /(?:cm|centimeter|centimeters|m|meter|meters)$/.test(text)
      : /(?:ft|feet|foot|in|inch|inches|''|['"])$/.test(text) || text.includes("'") || text.includes("\"");
  }
  return system === "metric"
    ? /(?:kg|kgs|kilogram|kilograms|g|gram|grams)$/.test(text)
    : /(?:lb|lbs|pound|pounds)$/.test(text);
}

function splitAtPositions(value: string, positions: number[]): string[] {
  const segments: string[] = [];
  let start = 0;
  for (const position of positions) {
    segments.push(value.slice(start, position));
    start = position + 1;
  }
  segments.push(value.slice(start));
  return segments.map((segment) => segment.trim()).filter(Boolean);
}

function measurementAmount(segment: string): number | undefined {
  return numeric(normalizeText(segment).match(new RegExp(numberPattern))?.[1]);
}

function measurementInSystem(kind: MeasurementKind, canonicalValue: number, system: MeasurementSystem): number {
  if (kind === "height") return system === "metric" ? canonicalValue : canonicalValue / 2.54;
  return system === "metric" ? canonicalValue : canonicalValue / 0.45359237;
}

function sameMeasurementAmount(left: number, right: number): boolean {
  return Math.abs(left - right) <= 0.01;
}

function analyzeMeasurementSegments(kind: MeasurementKind, segments: string[], fallbackSystem: MeasurementSystem): {
  result: number | undefined;
  parsedCount: number;
  targetCount: number;
} {
  const entries: { parsed: number; amount: number | undefined; bare: boolean }[] = [];
  let targetParsed: number | undefined;
  let targetCount = 0;
  for (const segment of segments) {
    const parsed = kind === "height"
      ? parseHeightSegment(segment, fallbackSystem)
      : parseWeightSegment(segment, fallbackSystem);
    if (parsed === undefined) continue;
    entries.push({ parsed, amount: measurementAmount(segment), bare: plainNumber.test(normalizeText(segment)) });
    if (segmentUsesSystem(kind, segment, fallbackSystem)) {
      targetCount += 1;
      if (targetParsed === undefined) targetParsed = parsed;
    }
  }
  const firstParsed = entries[0]?.parsed;
  let result = targetParsed ?? firstParsed;
  const firstEntry = entries[0];
  const repeatedExplicit = firstEntry?.bare && firstEntry.amount !== undefined
    ? entries.find((entry) => !entry.bare && (
      entry.amount === firstEntry.amount
      || sameMeasurementAmount(firstEntry.amount!, measurementInSystem(kind, entry.parsed, "metric"))
      || sameMeasurementAmount(firstEntry.amount!, measurementInSystem(kind, entry.parsed, "imperial"))
    ))
    : undefined;
  if (targetParsed === undefined && repeatedExplicit) result = repeatedExplicit.parsed;
  return { result, parsedCount: entries.length, targetCount };
}

export function parseMeasurement(kind: MeasurementKind, value: string, fallbackSystem: MeasurementSystem): number | undefined {
  const measurementText = value.replace(/\(([^()\d]*\d[^()]*)\)/g, " / $1");
  const baseSplits: number[] = [];
  const ambiguousSplits: number[] = [];
  for (let index = 0; index < measurementText.length; index += 1) {
    if (measurementText[index] !== "/") continue;
    const fractional = /\d/.test(measurementText[index - 1] ?? "") && /\d/.test(measurementText[index + 1] ?? "");
    (fractional ? ambiguousSplits : baseSplits).push(index);
  }

  let best: { result: number; parsedCount: number; targetCount: number; splitCount: number } | undefined;
  const combinations = ambiguousSplits.length <= 8 ? 1 << ambiguousSplits.length : 1;
  for (let mask = 0; mask < combinations; mask += 1) {
    const positions = [...baseSplits];
    for (let index = 0; index < ambiguousSplits.length; index += 1) {
      if (mask & (1 << index)) positions.push(ambiguousSplits[index]);
    }
    positions.sort((left, right) => left - right);
    const segments = splitAtPositions(measurementText, positions);
    const analysis = analyzeMeasurementSegments(kind, segments.length ? segments : [measurementText], fallbackSystem);
    if (analysis.result === undefined) continue;
    const candidate = { ...analysis, result: analysis.result, splitCount: positions.length };
    if (!best
      || candidate.splitCount < best.splitCount
      || (candidate.splitCount === best.splitCount && candidate.targetCount > best.targetCount)
      || (candidate.splitCount === best.splitCount && candidate.targetCount === best.targetCount && candidate.parsedCount > best.parsedCount)) {
      best = candidate;
    }
  }
  return best?.result;
}

function formatAmount(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function formatMeasurement(kind: MeasurementKind, canonicalValue: number, system: MeasurementSystem): string {
  if (kind === "height") {
    if (system === "metric") return `${formatAmount(canonicalValue)} cm`;
    const totalTenthInches = Math.max(0, Math.round((canonicalValue / 2.54) * 10));
    const feet = Math.floor(totalTenthInches / 120);
    const inchTenths = totalTenthInches % 120;
    if (!feet) return `${formatAmount(inchTenths / 10)} in`;
    return inchTenths ? `${feet} ft ${formatAmount(inchTenths / 10)} in` : `${feet} ft`;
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

export function canonicalNumericMeasurementKey(kind: MeasurementKind, canonicalValue: number): string {
  const quantum = kind === "height" ? 0.5 : 0.1;
  return (Math.round(canonicalValue / quantum) * quantum).toFixed(2);
}

export function canonicalMeasurementKey(kind: MeasurementKind, value: string, system: MeasurementSystem): string {
  const parsed = parseMeasurement(kind, value, system);
  if (parsed === undefined) return normalizeText(value);
  return canonicalNumericMeasurementKey(kind, parsed);
}
