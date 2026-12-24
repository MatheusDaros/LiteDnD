// Overnight growth marathon runner. Plays the scenario through the real app
// via window.litednd, measuring growth after every chapter compression.
// Resumable: results stream to JSONL, so a crash loses nothing.
//
// usage: node scripts/growth-marathon/run.mjs [--world-seed name] [--resume-existing]
import { connect } from './driver.mjs';
import { adaptAction, initPlayerAgent, playerAgentActive } from './player-agent.mjs';
import { MARATHON } from './scenario.mjs';
import { mkdirSync, writeFileSync, appendFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const here = dirname(fileURLToPath(import.meta.url));
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const outDir = join(here, 'results', stamp);
mkdirSync(outDir, { recursive: true });
const jsonl = join(outDir, 'turns.jsonl');
const log = (...a) => { console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a); };
const record = (entry) => appendFileSync(jsonl, JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n');

const mechanicsDiff = (before, after) => {
  if (!before || !after) return null;
  const abilities = {};
  for (const key of Object.keys(after.abilityScores ?? {})) {
    const delta = (after.abilityScores[key] ?? 0) - (before.abilityScores?.[key] ?? 0);
    if (delta) abilities[key] = { before: before.abilityScores[key], after: after.abilityScores[key] };
  }
  return {
    abilities,
    skillsBefore: before.skills?.length ?? 0, skillsAfter: after.skills?.length ?? 0,
    newSkills: (after.skills ?? []).filter((sk) => !(before.skills ?? []).some((b) => b.label === sk.label)).map((sk) => sk.label),
    traitsBefore: before.traits?.length ?? 0, traitsAfter: after.traits?.length ?? 0,
    newTraits: (after.traits ?? []).filter((t) => !(before.traits ?? []).includes(t)),
    proficiencyBonus: { before: before.proficiencyBonus, after: after.proficiencyBonus },
    growthLogNew: (after.growthLog ?? []).slice(before.growthLog?.length ?? 0),
    progressSnapshot: after.progress,
  };
};

const api = await connect();
await api.disableMedia();
const APP_URL = process.env.LITEDND_APP_URL ?? 'http://localhost:3100/play';
await api.ensureApiKey();
await api.navigate(APP_URL);
await api.sleep(5000);
try {
  await api.waitApi(20000);
} catch {
  console.error('window.litednd never appeared at ' + APP_URL);
  console.error('the marathon needs a production build: npm run build && npx next start -p 3100');
  console.error('or point LITEDND_APP_URL at whatever server is running the app.');
  process.exit(1);
}
// disableMedia writes localStorage — reload so the app re-reads it
await api.navigate(APP_URL);
await api.sleep(5000);
await api.waitApi();

log('creating campaign…');
const opening = await api.createCampaign({ world: MARATHON.world, character: MARATHON.character, difficulty: MARATHON.difficulty, log });
log('campaign live:', opening.id.slice(0, 8), 'initial abilities:', JSON.stringify(opening.mechanics?.abilityScores));
  try {
    const browserKey = await api.evaluate(`localStorage.getItem('litednd:apiKey') ?? ''`);
    initPlayerAgent(typeof browserKey === 'string' ? browserKey : '');
  } catch { /* fall through to the warning */ }
  if (!playerAgentActive()) log('WARNING: player agent has no Gemini key — scripted actions go in verbatim, expect fiction divergence');
writeFileSync(join(outDir, 'campaign.json'), JSON.stringify({ world: MARATHON.world, character: MARATHON.character, difficulty: MARATHON.difficulty, opening }, null, 2));
record({ type: 'campaign-created', mechanics: opening.mechanics });

let lastMechanics = opening.mechanics;
for (const arc of MARATHON.arcs) {
  log(`=== ${arc.name} ===`);
  record({ type: 'arc-start', arc: arc.name });
  for (const [index, action] of arc.actions.entries()) {
    // the narrator proposes chapter breaks at natural scene ends — honor them mid-arc
    // instead of skipping the rest of the arc's training
    const pre = await api.snapshot();
    if (pre?.compressionPending) {
      log(' narrator proposed a chapter break mid-arc — compressing first');
      try {
        const post = await api.compressChapter({ log });
        const diff = mechanicsDiff(lastMechanics, post.mechanics);
        record({ type: 'chapter-compressed', arc: arc.name + ' (mid-arc)', chapter: post.chapterCount, chapterTitles: post.chapters.map((c) => c.title), diff, mechanics: post.mechanics });
        log(` chapter ${post.chapterCount} compressed mid-arc. growth entries: +${(diff?.growthLogNew ?? []).length}`);
        for (const entry of diff?.growthLogNew ?? []) log(`  growth: ${entry.kind} ${entry.target} ${entry.before} → ${entry.after} — ${entry.rationale}`);
        lastMechanics = post.mechanics;
      } catch (err) {
        record({ type: 'compression-error', arc: arc.name, error: String(err).slice(0, 400) });
        log(' MID-ARC COMPRESSION ERROR:', String(err).slice(0, 160));
      }
    }
    // adapt the scripted intent to the live scene — fixed text teleports past
    // cliffhangers and trains nothing coherent when the fiction diverges
    const sceneNow = await api.snapshot();
    const typed = await adaptAction({ intent: action, sceneExcerpt: sceneNow?.sceneExcerpt ?? '', characterName: sceneNow?.playerName ?? 'the player' });
    try {
      const st = await api.playTurn(typed, { log: (m) => log(' ', m) });
      record({ type: 'turn', arc: arc.name, index, action, typed, turnCount: st.turnCount, mechanics: st.mechanics, ...(st.degradedMemory ? { degradedMemory: true } : {}) });
      if (index % 5 === 4) log(` turn ${st.turnCount} done (${index + 1}/${arc.actions.length} in arc)`);
    } catch (err) {
      record({ type: 'turn-error', arc: arc.name, index, action, error: String(err).slice(0, 400) });
      log(' TURN ERROR:', String(err).slice(0, 160));
      // recovery mirrors the UI: reload clears in-memory hangs, then an unconfirmed
      // roll is cancelled, a committed one retried through the normal confirm path
      try {
        await api.navigate(APP_URL);
        await api.sleep(5000);
        await api.waitApi();
        const cur = await api.snapshot();
        if (cur?.diceStatus === 'awaiting-confirmation') {
          await api.evaluate('window.litednd.cancelDice()', false);
          log(' unconfirmed roll cancelled');
        } else if (cur?.diceStatus) {
          await api.evaluate('window.litednd.confirmDice()', false);
          log(' committed roll retried via confirm path');
        }
        await api.sleep(2000);
      } catch { /* recovery best-effort */ }
    }
  }
  if (arc.compressAfter) {
    log(' compressing chapter…');
    try {
      const post = await api.compressChapter({ log });
      const diff = mechanicsDiff(lastMechanics, post.mechanics);
      record({ type: 'chapter-compressed', arc: arc.name, chapter: post.chapterCount, chapterTitles: post.chapters.map((c) => c.title), diff, mechanics: post.mechanics });
      log(` chapter ${post.chapterCount} compressed. growth entries: +${(diff?.growthLogNew ?? []).length}, new skills: ${diff?.newSkills?.join(', ') || 'none'}, ability deltas: ${JSON.stringify(diff?.abilities ?? {})}`);
      for (const entry of diff?.growthLogNew ?? []) log(`  growth: ${entry.kind} ${entry.target} ${entry.before} → ${entry.after} — ${entry.rationale}`);
      log('  accumulators:', JSON.stringify(post.mechanics?.progress));
      lastMechanics = post.mechanics;
    } catch (err) {
      record({ type: 'compression-error', arc: arc.name, error: String(err).slice(0, 400) });
      log(' COMPRESSION ERROR:', String(err).slice(0, 160));
    }
  }
}

const final = await api.snapshot();
writeFileSync(join(outDir, 'final-state.json'), JSON.stringify(final, null, 2));
record({ type: 'marathon-complete', mechanics: final?.mechanics });
log('=== MARATHON COMPLETE ===');
log('final abilities:', JSON.stringify(final?.mechanics?.abilityScores));
log('skills:', JSON.stringify(final?.mechanics?.skills?.map((s) => s.label)));
log('traits:', JSON.stringify(final?.mechanics?.traits));
log('growthLog entries:', final?.mechanics?.growthLog?.length);
log('results in', outDir);
process.exit(0);
