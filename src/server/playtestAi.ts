import { calculateGenerationCostUsd, canonicalModel, fixedGenerationCostUsd, generationUsageFromInteraction, generationUsageFromMetadata, zeroGenerationUsage } from "../lib/generationCosts";

export type AiTarget = { url: string; model: string };

const priced = (model: string) => calculateGenerationCostUsd(model, zeroGenerationUsage()) !== undefined || fixedGenerationCostUsd(model) !== undefined;

/** The Vertex address for a call the game makes, or undefined for anything else. Only models with a known price pass, so the daily limit holds. */
export function vertexTarget(path: string[], body: unknown, project: string, stream: boolean): AiTarget | undefined {
  const [version, resource, ...rest] = path;
  if (version !== "v1beta" && version !== "v1") return undefined;
  const home = `projects/${project}/locations/global`;
  if (resource === "models" && rest.length === 1) {
    const call = /^([a-z0-9.-]+):(generateContent|streamGenerateContent)$/.exec(rest[0]);
    if (!call || !priced(call[1])) return undefined;
    return { model: call[1], url: `https://aiplatform.googleapis.com/v1/${home}/publishers/google/models/${call[1]}:${call[2]}${stream ? "?alt=sse" : ""}` };
  }
  if ((resource === "decisions" || resource === "interactions") && !rest.length) {
    const named = typeof body === "object" && body && "model" in body && typeof body.model === "string" ? canonicalModel(body.model) : "";
    return priced(named) ? { model: named, url: `https://aiplatform.googleapis.com/v1beta1/${home}/${resource}` } : undefined;
  }
  return undefined;
}

function jsonParts(reply: string): Array<Record<string, unknown>> {
  const parse = (text: string) => { try { return [JSON.parse(text) as Record<string, unknown>]; } catch { return []; } };
  const lines = reply.split(/\r?\n/).filter((line) => line.startsWith("data:"));
  return lines.length ? lines.flatMap((line) => parse(line.slice(5))) : parse(reply);
}

export function cachedContentTokenCountFromReply(reply: string): number | undefined {
  for (const part of jsonParts(reply).reverse()) {
    const metadata = part.usageMetadata;
    if (typeof metadata !== "object" || metadata === null) continue;
    const count = (metadata as { cachedContentTokenCount?: unknown }).cachedContentTokenCount;
    if (typeof count === "number" && Number.isSafeInteger(count) && count >= 0) return count;
  }
  return undefined;
}

/** What a finished reply cost. undefined means Google did not say, which is not the same as free. */
export function replyCostUsd(model: string, reply: string): number | undefined {
  const fixed = fixedGenerationCostUsd(model);
  if (fixed !== undefined) return fixed;
  const parts = jsonParts(reply);
  const metadata = parts.findLast(({ usageMetadata }) => usageMetadata)?.usageMetadata;
  if (metadata) return calculateGenerationCostUsd(model, generationUsageFromMetadata(metadata));
  const usage = parts.findLast(({ usage }) => usage)?.usage;
  return usage ? calculateGenerationCostUsd(model, generationUsageFromInteraction(usage)) : undefined;
}
