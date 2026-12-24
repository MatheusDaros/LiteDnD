// Multi-world growth probe runner: short focused campaigns, one world each.
// Measures whether chapter-growth adjudication adapts to the world's idiom.
// Usage: node probe.mjs [world-key ...]   (default: all worlds, sequentially)
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect } from './driver.mjs';
import { adaptAction, initPlayerAgent, playerAgentActive } from './player-agent.mjs';
import { WORLD_PROBES } from './world-probes.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const dir = join(here, 'results', `probes-${stamp}`);
mkdirSync(dir, { recursive: true });

const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);
const wanted = process.argv.slice(2);
const probes = wanted.length ? WORLD_PROBES.filter((w) => wanted.includes(w.key)) : WORLD_PROBES;
if (!probes.length) { console.error('no matching world keys; available:', WORLD_PROBES.map((w) => w.key).join(', ')); process.exit(1); }

async function main() {
  const api = await connect();
  await api.navigate();
  await api.waitApi();
  await api.disableMedia();
  await api.ensureApiKey();
  const summary = [];

  for (const probe of probes) {
    const file = join(dir, `${probe.key}.jsonl`);
    const record = (obj) => appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), ...obj }) + '\n');
    log(`=== world: ${probe.key} ===`);
    try {
      const browserKey = await api.evaluate(`localStorage.getItem('litednd:apiKey') ?? ''`);
      initPlayerAgent(typeof browserKey === 'string' ? browserKey : '');
      if (!playerAgentActive()) log(' WARNING: player agent inactive — verbatim scripted actions');

      const opening = await api.createCampaign({ world: probe.world, character: probe.character, difficulty: probe.difficulty, log });
      record({ type: 'campaign-created', world: probe.key, id: opening.id, abilities: opening.mechanics?.abilityScores });
      log(` campaign live, abilities: ${JSON.stringify(opening.mechanics?.abilityScores)}`);

      for (let i = 0; i < probe.actions.length; i++) {
        const pre = await api.snapshot();
        if (pre?.compressionPending) {
          log(' narrator proposed early chapter break — compressing');
          const post = await api.compressChapter({ log });
          record({ type: 'chapter-compressed', early: true, chapter: post.chapterCount, mechanics: post.mechanics });
        }
        const sceneNow = await api.snapshot();
        const typed = await adaptAction({ intent: probe.actions[i], sceneExcerpt: sceneNow?.sceneExcerpt ?? '', characterName: sceneNow?.playerName ?? 'the player' });
        const st = await api.playTurn(typed, { log: (m) => log(' ', m) });
        record({ type: 'turn', index: i, action: probe.actions[i], typed, turnCount: st.turnCount, mechanics: st.mechanics });
        log(` turn ${st.turnCount}/${probe.actions.length} done`);
      }

      // final compression + measurement
      const post = await api.compressChapter({ log });
      const finalSnap = await api.snapshot();
      record({ type: 'final-compression', chapter: post.chapterCount, mechanics: post.mechanics });
      const m = finalSnap?.mechanics ?? {};
      const verdict = {
        world: probe.key,
        turns: finalSnap?.turnCount,
        chapters: finalSnap?.chapterCount,
        abilities: m.abilityScores,
        skills: (m.skills ?? []).map((s) => s?.name ?? s),
        traits: (m.traits ?? []).map((t) => t?.name ?? t),
        accumulators: m.progress,
        growthLog: (m.growthLog ?? []).map((e) => ({ kind: e.kind, target: e.target, before: e.before, after: e.after, rationale: e.rationale })),
        rejections: m.growthRejections ?? [],
      };
      record({ type: 'verdict', ...verdict });
      summary.push(verdict);
      log(` ${probe.key} done. growth completions: ${verdict.growthLog.length}, accumulators: ${JSON.stringify(verdict.accumulators)}`);
    } catch (err) {
      record({ type: 'fatal', error: String(err).slice(0, 500) });
      log(` ${probe.key} FATAL:`, String(err).slice(0, 200));
      summary.push({ world: probe.key, fatal: String(err).slice(0, 300) });
      // recover browser state for the next probe
      try { await api.navigate(); await api.waitApi(); } catch { /* next probe will retry */ }
    }
  }

  writeFileSync(join(dir, 'summary.json'), JSON.stringify(summary, null, 2));
  const failures = summary.filter((v) => v.fatal).length;
  log('ALL PROBES DONE — summary at', join(dir, 'summary.json'), failures ? `(${failures}/${summary.length} worlds FAILED)` : '(all worlds completed)');
  process.exit(failures ? 1 : 0);
}

main().catch((err) => { console.error('probe runner failed:', err); process.exit(1); });
