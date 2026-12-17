"use client";

import { formatMeasurement, parseMeasurement, type MeasurementKind, type MeasurementSystem } from "@/lib/measurements";

const units: Record<MeasurementKind, Record<MeasurementSystem, string>> = {
  height: { metric: "cm", imperial: "ft/in" },
  weight: { metric: "kg", imperial: "lb" },
};

const atomicUnits: Record<MeasurementKind, Record<MeasurementSystem, string>> = {
  height: { metric: "cm", imperial: "in" },
  weight: { metric: "kg", imperial: "lb" },
};

function stripUnit(value: string, unit: string): string {
  const suffix = ` ${unit}`;
  return value.endsWith(suffix) ? value.slice(0, -suffix.length).trim() : value.trim();
}

function singleInputValue(kind: MeasurementKind, value: string, system: MeasurementSystem): string {
  const unit = atomicUnits[kind][system];
  if (value.endsWith(` ${unit}`)) return stripUnit(value, unit);
  const parsed = parseMeasurement(kind, value, system);
  if (parsed === undefined) return value;
  return stripUnit(formatMeasurement(kind, parsed, system), unit);
}

function numericMeasurement(text: string, unit: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  return /^[\d.]+$/.test(trimmed) ? `${trimmed} ${unit}` : trimmed;
}

function imperialHeightParts(value: string): { feet: string; inches: string } {
  const trimmed = value.trim();
  const feetInches = trimmed.match(/^(\S+)\s*ft(?:\s+(\S+)\s*in)?$/i);
  if (feetInches) return { feet: feetInches[1] ?? "", inches: feetInches[2] ?? "" };
  const inchesOnly = trimmed.match(/^(\S+)\s*in$/i);
  if (inchesOnly) return { feet: "", inches: inchesOnly[1] ?? "" };
  return { feet: trimmed, inches: "" };
}

function imperialHeightValue(feet: string, inches: string): string {
  const foot = feet.trim();
  const inch = inches.trim();
  if (foot && inch) return `${foot} ft ${inch} in`;
  if (foot) return `${foot} ft`;
  if (inch) return `${inch} in`;
  return "";
}

export function MeasurementInput({ kind, label, value, system, disabled, onValueChange, onSystemChange }: {
  kind: MeasurementKind;
  label: string;
  value: string;
  system: MeasurementSystem;
  disabled: boolean;
  onValueChange: (value: string) => void;
  onSystemChange: (system: MeasurementSystem) => void;
}) {
  const heightImperial = kind === "height" && system === "imperial";
  const parts = imperialHeightParts(value);
  const unit = atomicUnits[kind][system];

  function updateSingle(text: string) {
    onValueChange(numericMeasurement(text, unit));
  }

  function updateHeightPart(part: "feet" | "inches", text: string) {
    onValueChange(imperialHeightValue(part === "feet" ? text : parts.feet, part === "inches" ? text : parts.inches));
  }

  return (
    <div className="flex items-stretch gap-1.5">
      {heightImperial ? <div className="grid min-w-0 flex-1 grid-cols-2 gap-1.5">
        <input aria-label={`${label} feet`} className="field block w-full min-w-0 px-2.5! py-2! text-sm" inputMode="decimal" placeholder="5"
          value={parts.feet} disabled={disabled} onChange={(event) => updateHeightPart("feet", event.target.value)} />
        <input aria-label={`${label} inches`} className="field block w-full min-w-0 px-2.5! py-2! text-sm" inputMode="decimal" placeholder="10"
          value={parts.inches} disabled={disabled} onChange={(event) => updateHeightPart("inches", event.target.value)} />
      </div> : <input aria-label={label} className="field block min-w-0 flex-1 px-2.5! py-2! text-sm" inputMode="decimal"
        placeholder={kind === "height" ? "178" : system === "metric" ? "73" : "160"}
        value={singleInputValue(kind, value, system)} disabled={disabled} onChange={(event) => updateSingle(event.target.value)} />}
      <select aria-label={`${label} unit`} className="field w-[4.9rem] shrink-0 px-2! py-2! text-sm" value={system} disabled={disabled}
        onChange={(event) => onSystemChange(event.target.value as MeasurementSystem)}>
        <option value="metric">{units[kind].metric}</option>
        <option value="imperial">{units[kind].imperial}</option>
      </select>
    </div>
  );
}
