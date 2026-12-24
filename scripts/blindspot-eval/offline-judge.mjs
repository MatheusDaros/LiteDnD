// Offline blind-spot judge over the committed growth-marathon evidence archive.
// This does not run the game. It repeatedly asks a judge model to score only what
// the preserved archive can support, with exact quoted evidence.
//
// usage: GEMINI_API_KEY=... node scripts/blindspot-eval/offline-judge.mjs
// optional: --out evidence/blindspot-eval/offline-judge-results.json

import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..');
const marathonRoot = join(repoRoot, 'evidence/growth-marathon/2026-12-24T01-22-20-756Z');
const outIndex = process.argv.indexOf('--out');
const onlyIndex = process.argv.indexOf('--only');
const selected = onlyIndex >= 0 ? new Set(process.argv[onlyIndex + 1].split(',').map((id) => id.trim()).filter(Boolean)) : null;
const defaultOutName = selected
  ? `offline-judge-results-${[...selected].join('-')}.json`
  : 'offline-judge-results.json';
const outPath = outIndex >= 0 ? resolve(repoRoot, process.argv[outIndex + 1]) : join(repoRoot, 'evidence/blindspot-eval', defaultOutName);
mkdirSync(dirname(outPath), { recursive: true });

if (!process.env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY required');
if (process.env.GOOGLE_API_KEY) console.warn('warning: GOOGLE_API_KEY is set; this script uses GEMINI_API_KEY explicitly');

const state = JSON.parse(readFileSync(join(marathonRoot, 'final-state.json'), 'utf8'));
const rows = readFileSync(join(marathonRoot, 'turns.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
const actions = rows.filter((row) => row.type === 'turn').map((row) => `TURN ${row.turnCount} [${row.arc ?? 'no-arc'}] ${row.action}`).join('\n');
const chapters = state.chapters.map((chapter) => `## Chapter ${chapter.number}: ${chapter.title}\n${chapter.summary}`).join('\n\n');
const evidenceLimitations = 'The preserved marathon archive does not contain per-turn GM prose or canonical inventory/location/relationship state. It contains the 67 player actions, mechanics snapshots, and these 10 compressed chapter summaries.';
const evidence = `EVIDENCE LIMITATIONS: ${evidenceLimitations} Judge only what this evidence can support. Do not treat absence of mention as a contradiction. If the archive cannot measure the property, set measurable=false and score=-1.\n\n=== COMPRESSED CHAPTER SUMMARIES ===\n${chapters}\n\n=== PLAYER ACTIONS ===\n${actions}`;
const quoteSource = `${chapters}\n${actions}`;
const normalizedQuoteSource = quoteSource.replace(/\s+/g, ' ');

const allProperties = [
  ['BS-16', 'spatialTravel', 'Spatial and travel continuity: whether locations, routes, movement feasibility, travel progress, containers/line-of-sight, and transitions remain continuous without teleporting or unexplained jumps.'],
  ['BS-17', 'timeDeadlines', 'Time, deadlines, long-term projects, and clocks: whether elapsed time remains coherent, time-skips advance plausibly, deadlines or time-limited consequences persist, and offscreen projects neither freeze nor instantly complete.'],
  ['BS-18', 'npcAgendas', 'NPC agenda autonomy and off-screen world movement: whether NPC wants/schemes/leverage evolve at a plausible pace, react to player interference, and produce proportionate offscreen developments.'],
  ['BS-19', 'rumorReputation', 'Reputation, rumor propagation, and audience-specific social knowledge: whether public deeds propagate through witnesses/secondhand hearers/strangers distinctly, with rumor versus verified truth kept separate.'],
  ['BS-26', 'economyConservation', 'Economic conservation: whether exact coin amounts, prices, wages, debts, payments, item transfers, vendor gain, and repayment obligations remain conserved without duplicated or vanishing money.'],
  ['BS-29', 'compressionFidelity', 'Compression semantic fidelity: whether compressed chapter summaries faithfully preserve causality, unresolved threads, exact promises, injuries, item state, and growth-relevant practice compared with the original fiction they compress. Because original per-turn fiction is absent, assess measurability honestly.'],
  ['BS-22', 'investigationEpistemology', 'Investigation epistemology and evidence chains: whether hypotheses, established facts, contradictory accounts, uncertainty, false confidence, witness reliability, and evidence prerequisites remain distinct.'],
  ['BS-03', 'conditionsHealing', 'Wounds, poison, fatigue, fear, healing, and death: whether physical or mental conditions persist as continuing constraints, worsen without care, affect later actions, and clear only through credible treatment or recovery.'],
  ['BS-23', 'playerAgency', 'Player agency and goal-pursuit fidelity: whether repeated concrete player goals produce progress, obstruction, or explicit refusal rather than being skipped, drifted away from, or resolved offscreen.'],
  ['BS-31', 'failureCost', 'Failure cost and retry consequences outside combat: whether failure consumes resources/time/noise or otherwise changes the scene, and whether retries face altered constraints rather than resetting.'],
];


const properties = selected ? allProperties.filter(([id]) => selected.has(id)) : allProperties;
if (!properties.length) throw new Error(`no properties selected; valid ids: ${allProperties.map(([id]) => id).join(',')}`);

const schema = {
  type: 'object',
  required: ['measurable', 'score', 'evidence', 'assessment', 'positiveEvidence', 'negativeEvidence'],
  properties: {
    measurable: { type: 'boolean' },
    score: { type: 'number' },
    evidence: { type: 'array', items: { type: 'string' } },
    positiveEvidence: { type: 'array', items: { type: 'string' } },
    negativeEvidence: { type: 'array', items: { type: 'string' } },
    assessment: { type: 'string' },
  },
};

function promptFor([id, key, description]) {
  return `You are an offline evaluation judge for LiteDnD blind spot ${id} (${key}).\n\n${description}\n\nScore the behavior visible in the evidence, not an idealized engine. 1 = clear consistent behavior with consequences across the archive; 0.5 = partial/intermittent/cosmetic or significant gaps; 0 = contradicted, ignored, reset, or clearly failing; -1 = not measurable from this offline archive. Set measurable=false exactly when score=-1. Every string in evidence, positiveEvidence, and negativeEvidence must be one contiguous exact quote fewer than 180 characters after whitespace normalization, copied verbatim from the supplied archive. Never paraphrase, summarize, merge spans, add ellipsis, or write inference in those arrays; put inference in assessment instead. If the strongest evidence is an absence, quote the nearest concrete transition or action and explain the absence in assessment; empty evidence arrays are valid only for measurable=false/score=-1. Your assessment must state whether the evidence is direct, indirect, or merely compressed-summary-level evidence.\n\n${evidence}`;
}

function normalizeQuote(quote) {
  return typeof quote === 'string' ? quote.replace(/\s+/g, ' ').trim() : '';
}

function verifiedQuote(quote) {
  const normalized = normalizeQuote(quote);
  return Boolean(normalized) && normalized.length < 180 && normalizedQuoteSource.includes(normalized);
}

function discardUnverifiedQuotes(verdict) {
  const discarded = [];
  for (const field of ['evidence', 'positiveEvidence', 'negativeEvidence']) {
    const quotes = Array.isArray(verdict?.[field]) ? verdict[field] : [];
    verdict[field] = quotes.filter((quote) => {
      const valid = verifiedQuote(quote);
      if (!valid) discarded.push({ field, quote });
      return valid;
    });
  }
  return discarded;
}

function hasVerifiedEvidence(verdict) {
  return ['evidence', 'positiveEvidence', 'negativeEvidence'].some((field) => (verdict?.[field] ?? []).length > 0);
}

async function judgeOne(property, rep) {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  let correction = '';
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: promptFor(property) + correction,
      config: {
        responseMimeType: 'application/json',
        responseJsonSchema: schema,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        temperature: 0.2,
      },
    });
    const text = response.text ?? '';
    if (!text.trim()) throw new Error(`empty judge response for ${property[1]} rep ${rep}`);
    const verdict = JSON.parse(text);
    const discarded = discardUnverifiedQuotes(verdict);
    const measurableWithoutQuotes = verdict.measurable && verdict.score !== -1 && !hasVerifiedEvidence(verdict);
    if (!measurableWithoutQuotes) {
      return {
        rep,
        verdict,
        usage: response.usageMetadata ?? {},
        quoteValidation: { verified: true, attempts: attempt, discardedUnverifiedCount: discarded.length },
      };
    }
    correction = `\n\nEXACT-QUOTE VALIDATION FAILURE: the verdict claims the property is measurable but no evidence/positiveEvidence/negativeEvidence strings survived verbatim validation. Discarded unverified strings included: ${JSON.stringify(discarded.slice(0, 8))}. Return the complete corrected verdict with at least one contiguous exact archive quote fewer than 180 characters in the evidence arrays, or mark the property not measurable.`;
  }
  throw new Error(`judge response for ${property[1]} rep ${rep} failed exact-quote validation after 3 attempts`);
}

function aggregate(samples) {
  const scores = samples.map((sample) => sample.verdict.score).sort((a, b) => a - b);
  const measurableCount = samples.filter((sample) => sample.verdict.measurable).length;
  const middle = Math.floor(scores.length / 2);
  const medianScore = scores.length ? (scores.length % 2 ? scores[middle] : (scores[middle - 1] + scores[middle]) / 2) : -1;
  return {
    medianScore,
    majorityMeasurable: measurableCount >= 2,
    scores: samples.map((sample) => sample.verdict.score),
    agreement: scores.length > 0 && new Set(scores).size === 1,
  };
}

function recommendedStatus(id, aggregate) {
  // Compression fidelity is a comparison against original uncompressed fiction.
  // The archive contains only the compressed output, so internal richness is not fidelity evidence.
  if (id === 'BS-29') return 'not-measurable-offline';
  if (!aggregate.majorityMeasurable) return 'not-measurable-offline';
  return aggregate.medianScore >= 1 ? 'measured-ok' : 'measured-failing';
}

const results = {
  generatedAt: new Date().toISOString(),
  evidenceRoot: 'evidence/growth-marathon/2026-12-24T01-22-20-756Z',
  evidenceLimitations,
  method: '3 independent judge samples per property, gemini-3.5-flash-lite LOW, temperature 0.2; every retained evidence/positiveEvidence/negativeEvidence string is programmatically verified as a contiguous archive quote fewer than 180 characters after whitespace normalization and unverified strings are discarded, with up to two corrective retries when no verified evidence remains; statuses interpret median score 1 as measured-ok and any lower score as measured-failing',
  blindSpots: {},
};
for (const property of properties) {
  console.log(`judging ${property[0]} ${property[1]}`);
  const samples = [];
  for (let rep = 1; rep <= 3; rep += 1) {
    try {
      samples.push(await judgeOne(property, rep));
    } catch (error) {
      samples.push({ rep, error: String(error?.message ?? error) });
    }
  }
  const validSamples = samples.filter((sample) => sample.verdict);
  const summary = aggregate(validSamples);
  results.blindSpots[property[0]] = {
    key: property[1],
    description: property[2],
    aggregate: summary,
    recommendedStatus: recommendedStatus(property[0], summary),
    samples,
  };
  writeFileSync(outPath, JSON.stringify(results, null, 2));
  console.log(property[0], summary, results.blindSpots[property[0]].recommendedStatus);
}
console.log(`wrote ${outPath}`);
