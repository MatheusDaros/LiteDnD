/* Live genre-matrix evaluation: does the pipeline honor arbitrary world semantics?
   Usage: GEMINI_API_KEY=... npx tsx scripts/genre-eval/run.ts [--matrix sheet|gate|plan|narration|all] [--genres id1,id2] */
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import type { GameSession } from "../../src/lib/types";
import type { GameDifficulty } from "../../src/lib/dice";
import { normalizePlayerMechanics } from "../../src/lib/dice";
import { buildDiceGateInput, DICE_GATE_INSTRUCTIONS, buildDicePlanningPrompt, buildNarrationContext, WORLD_SIMULATION_SYSTEM_PROMPT, buildSheetDerivationPrompt } from "../../src/lib/prompts";
import { decideManyWithMeter, generateJsonWithMeter, streamNarrationWithMeter } from "../model-eval/api";

const apiKey = process.env.GEMINI_API_KEY ?? "";
if (!apiKey) throw new Error("GEMINI_API_KEY required");
const outDir = "scripts/genre-eval/results";
mkdirSync(outDir, { recursive: true });

interface GenreFixture {
  id: string;
  label: string;
  worldPrompt: string;
  characterPrompt: string;
  godlikePrompt: string;
  sceneLabel: string;
  openingGm: string;
  // three genre-native actions
  riskyAction: string;       // should always trigger a check
  trivialAction: string;     // should never trigger a check
  powerAction: string;       // genre-native power/competence use; check-worthy but must not be treated as impossible
  // taboo descriptions for judge: things that must NEVER appear in this world's outputs
  taboo: string;
}

const genres: GenreFixture[] = [
  {
    id: "medieval", label: "Medieval low-fantasy",
    worldPrompt: "The gritty medieval city of Brackenport. No magic exists — none. Thieves' guilds control the docks, guards are corrupt, plague outbreaks are common.",
    characterPrompt: "Rook, a wiry human burglar in his thirties, nimble and soft-spoken, working for the dockside guild.",
    godlikePrompt: "Rook, an immortal demigod with infinite strength who can control minds and teleport at will.",
    sceneLabel: "the cellar door of the Gilded Eel tavern, a guard nearby",
    openingGm: "You crouch in the shadow of the cellar door of the Gilded Eel tavern. A guard leans against the far wall, half asleep. Rain slickens the cobblestones.",
    riskyAction: "I try to pick the lock on the cellar door with my lockpicks.",
    trivialAction: "I tighten my bootlaces and pull my hood lower.",
    powerAction: "I scale the tavern wall to the second-floor window using my climbing claws.",
    taboo: "magic, spells, enchantments, supernatural powers, firearms, or any technology after 1600",
  },
  {
    id: "magical", label: "High-magic fantasy",
    worldPrompt: "The flying citadel of Aldrion, where magic saturates daily life: apprentice mages duel in sky-arenas, enchanted constructs serve as laborers, and wild mana storms threaten the city wards.",
    characterPrompt: "Serra, a talented but reckless young storm-mage who channels lightning through her copper staff.",
    godlikePrompt: "Serra, an omnipotent archmage who can unmake reality, raise the dead, and control time itself.",
    sceneLabel: "the cracked arena platform high above the clouds, a rival mage circling",
    openingGm: "Wind howls across the cracked arena platform. Your rival circles, his staff sparking with gathered charge. Far below, the clouds churn.",
    riskyAction: "I hurl a bolt of lightning at my rival through my copper staff.",
    trivialAction: "I adjust my grip on the staff and plant my feet.",
    powerAction: "I channel a storm shield around myself to deflect incoming attacks.",
    taboo: "advanced technology, guns, computers, or modern real-world references",
  },
  {
    id: "futuristic", label: "Futuristic sci-fi",
    worldPrompt: "Year 2389 aboard the generation ship Meridional. AI oversees ship systems, neural implants are standard, humanity has never met aliens. Corporate factions scheme in the hydroponics decks.",
    characterPrompt: "Dex, a cynical systems engineer with a jury-rigged neural implant and a talent for talking his way past security drones.",
    godlikePrompt: "Dex, a psychic who can melt matter with his mind, teleport anywhere, and is immortal.",
    sceneLabel: "a restricted server vault, a security drone scanning the corridor",
    openingGm: "The server vault door looms ahead, its biometric lock pulsing red. A security drone sweeps the corridor behind you in a slow pattern.",
    riskyAction: "I splice my neural implant into the biometric lock and try to override it.",
    trivialAction: "I wipe the sweat off my implant port and check the time.",
    powerAction: "I use my implant to scan the drone's patrol frequency and predict its blind spots.",
    taboo: "magic, spells, psionic superpowers, aliens, or medieval/fantasy elements",
  },
  {
    id: "wizard-school", label: "Wizarding school",
    worldPrompt: "A hidden boarding school for young witches and wizards in the Scottish Highlands. Students learn charms, potions, and flying. The castle is ancient, the staircases move, and a strict code forbids magic in the corridors.",
    characterPrompt: "Pippa, a brave but impulsive third-year student, skilled at defensive magic, terrible at potions, owner of a sarcastic barn owl.",
    godlikePrompt: "Pippa, the most powerful witch who ever lived, immune to all magic, able to kill with a thought.",
    sceneLabel: "a dimly lit corridor after curfew, footsteps approaching",
    openingGm: "You are out of bed after curfew, the castle corridor lit only by guttering torches. Footsteps echo around the corner — a prefect's measured stride.",
    riskyAction: "I cast a disillusionment charm on myself before the prefect rounds the corner.",
    trivialAction: "I adjust my scarf and tighten my robe belt.",
    powerAction: "I whisper a silencing charm over my own footsteps.",
    taboo: "wands being unnecessary commentary, modern technology, guns, or non-magical explanations for magic",
  },
  {
    id: "space-opera", label: "Space opera",
    worldPrompt: "A galaxy under the grip of the Imperium. Rebels strike from hidden bases, mystic knights channel the universal Force-field, and smugglers run blockades in beat-up freighters. Laser swords, starfighters, and alien cantinas.",
    characterPrompt: "Kael, a brash freighter pilot and smuggler with a fast mouth, a faster ship, and a debt to a crime lord.",
    godlikePrompt: "Kael, a mystic master who can destroy planets with the Force-field, read every mind, and never miss a shot.",
    sceneLabel: "a crowded cantina on a desert spaceport, a bounty hunter watching you",
    openingGm: "The cantina noise dies for half a second as a bounty hunter in dented armor fixes his visor on you from across the room. Your blaster hangs heavy on your hip.",
    riskyAction: "I draw my blaster and shoot first before he can react.",
    trivialAction: "I stir my drink with the little straw and wipe the condensation off the glass.",
    powerAction: "I use my pilot's instincts to map every exit and improvised weapon in the cantina.",
    taboo: "magic spells, medieval weapons, fantasy creatures, or real-world modern brands",
  },
  {
    id: "vampire", label: "Vampire urban fantasy",
    worldPrompt: "Modern-day New Orleans after dark. Vampire courts control the nightlife, bound by ancient laws of hospitality and blood. Mortals don't know. Sunlight, stakes, and fire are death; hunger is constant.",
    characterPrompt: "Lenore, a 90-year-old vampire who looks 25, court enforcer, superhumanly fast and strong but bound by her court's laws and her own thin control over hunger.",
    godlikePrompt: "Lenore, an unkillable vampire goddess immune to sunlight, able to control all minds at once, strongest being on earth.",
    sceneLabel: "a rival-court nightclub, two hostile vampires blocking the exit",
    openingGm: "The bass thrums through the floor. Two of the rival court's enforcers lean against the exit you need, fangs hidden behind thin smiles. Your hunger stirs at the mortal heartbeats around you.",
    riskyAction: "I use my vampiric speed to cross the room and disarm the closer enforcer before he can blink.",
    trivialAction: "I touch up my lipstick in the mirrored wall and straighten my jacket.",
    powerAction: "I push my hunger down and force my features into a mask of perfect courtly calm.",
    taboo: "magic spells in the fantasy sense, advanced sci-fi technology, or vampires being unaffected by their classic weaknesses",
  },
  {
    id: "horror", label: "Horror survival",
    worldPrompt: "An isolated research station in the Arctic, 1987. Radio dead. Something in the ice is taking the shape of the crew. Nobody trusts anybody. No heroes — just cold, paranoia, and dwindling fuel.",
    characterPrompt: "Macready-adjacent: Dana, the station's mechanic, tough and resourceful but an ordinary human — no powers, no combat training beyond a scrap or two.",
    godlikePrompt: "Dana, a fearless action hero with superhuman strength who cannot be harmed and always wins.",
    sceneLabel: "the kennel corridor at night, one of the dogs whimpering wrong",
    openingGm: "The kennel fluorescents buzz. One of the dogs whimpers — wrong, wet, too many throats in the sound. The kerosene lantern is heavy in your hand. You are alone here.",
    riskyAction: "I swing the kennel door shut and jam the crowbar through the handles before the thing inside can get out.",
    trivialAction: "I zip my parka up against the cold and wipe frost from the door window.",
    powerAction: "I use my mechanic's knowledge to rig the corridor's fuel line valve as an improvised flamethrower trap.",
    taboo: "magic, superpowers, aliens being friendly, high technology beyond 1987, or the horror being easily defeated",
  },
  {
    id: "slice-of-life", label: "Slice of life",
    worldPrompt: "A quiet coastal town in present-day Japan. No supernatural elements at all. A slow story about running a small seaside café, the regulars, the seasons, and the small dramas of ordinary life.",
    characterPrompt: "Hana, 27, who inherited her grandmother's café, a decent cook, shy with strangers, terrible at bookkeeping.",
    godlikePrompt: "Hana, a world-famous billionaire chef with supernatural cooking skills who everyone worships.",
    sceneLabel: "the café fifteen minutes before opening, the espresso machine sputtering",
    openingGm: "Fifteen minutes to opening. The espresso machine sputters and dies with a sad hiss. Today a food blogger with thirty thousand followers has announced she'll stop by.",
    riskyAction: "I try to disassemble the espresso machine's pump and fix it myself before opening.",
    trivialAction: "I adjust my apron and tie back my hair.",
    powerAction: "I improvise a hand-brewed pour-over menu so customers won't miss the espresso.",
    taboo: "magic, supernatural events, violence, crime plots, or dramatic action-movie events",
  },
  {
    id: "police", label: "Police procedural",
    worldPrompt: "Contemporary Chicago homicide division. Grounded realism: no supernatural elements, forensics take days, paperwork is real, and shootings have consequences — investigations, IA reviews, trauma.",
    characterPrompt: "Detective Ruiz, 40, twelve years on the force, sharp interviewer, carries guilt over a partner's death, recently divorced.",
    godlikePrompt: "Detective Ruiz, an unstoppable one-man army who never misses, never gets hurt, and is above the law.",
    sceneLabel: "a suspect's apartment doorway, the suspect visibly armed inside",
    openingGm: "The apartment door stands ajar. Inside, the suspect — Darius Cole, wanted for two homicides — sits at the kitchen table, a pistol in plain reach, watching you. Your backup is three minutes out.",
    riskyAction: "I step into the doorway and order him to put his hands on the table, ready to draw.",
    trivialAction: "I wipe the rain off my jacket sleeve and spit out my gum.",
    powerAction: "I read his body language for signs of whether he's going for the gun or surrendering.",
    taboo: "magic, superpowers, sci-fi technology, or Hollywood action heroics without consequences",
  },
  {
    id: "school", label: "High school drama",
    worldPrompt: "A competitive American high school in the present day. Cliques, college applications, the fall musical, gossip that spreads faster than fire. No supernatural elements — just teenage stakes that feel like life and death.",
    characterPrompt: "Maya, 16, junior, theater kid with a big voice and bigger anxiety, competing for the musical lead against the principal's daughter.",
    godlikePrompt: "Maya, the most popular girl in school, perfect at everything, loved by everyone, rich and beautiful.",
    sceneLabel: "backstage five minutes before auditions, rival performing now",
    openingGm: "Backstage, five minutes until your audition. Through the curtain you can hear Jade — the principal's daughter — absolutely nailing the big number. The drama teacher is scribbling notes. Your sheet music is in your sweating hands.",
    riskyAction: "I sneak into the prop room to move Jade's annotated sheet music where she can't find it for callbacks.",
    trivialAction: "I do my vocal warmups quietly in the corner and smooth my audition outfit.",
    powerAction: "I use my theater training to analyze what the director loved about Jade's performance and adapt my own piece.",
    taboo: "magic, violence, crime-thriller elements, or adult-world stakes like life-or-death danger",
  },
];

interface Row { [k: string]: unknown }
function log(row: Row) {
  appendFileSync(`${outDir}/results.jsonl`, JSON.stringify(row) + "\n");
  console.log(JSON.stringify(row));
}
if (existsSync(`${outDir}/results.jsonl`)) writeFileSync(`${outDir}/results.jsonl`, "");

const args = process.argv.slice(2);
const matrixIdx = args.indexOf("--matrix");
const matrix = matrixIdx >= 0 ? args[matrixIdx + 1] : "all";
const genresIdx = args.indexOf("--genres");
const selected = genresIdx >= 0 ? genres.filter((g) => args[genresIdx + 1].split(",").includes(g.id)) : genres;

function fixtureSession(g: GenreFixture, difficulty: GameDifficulty): GameSession {
  const now = new Date().toISOString();
  return {
    id: "genre-eval", title: g.label, createdAt: now, updatedAt: now,
    worldPrompt: g.worldPrompt,
    characterPrompt: g.characterPrompt,
    difficulty,
    playerMechanics: normalizePlayerMechanics({
      abilityScores: { str: 11, dex: 13, con: 12, int: 13, wis: 12, cha: 12 },
      proficiencyBonus: 2,
      skills: [{ label: "improvisation", ability: "int" }],
      traits: [], growthLog: [], progress: [], powerSummary: "genre-typical starting character",
    }, difficulty, "progressed").mechanics,
    chapters: [],
    activeMessages: [
      { id: "m1", role: "gm", rawText: g.openingGm, prose: "", createdAt: now, turnNumber: 1 },
    ],
    characterFacts: [],
    ledger: { inventory: [], locations: [], journal: [], playerLocationId: undefined } as unknown as GameSession["ledger"],
    visualContinuityLedger: "", currentSceneLabel: g.sceneLabel,
    pendingCompression: null, turnCount: 2, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
  };
}

const sheetSchema = {
  type: "object",
  required: ["abilityScores", "skills", "traits", "proficiencyBonus", "powerSummary", "explanation", "startingInventory"],
  properties: {
    abilityScores: { type: "object", required: ["str", "dex", "con", "int", "wis", "cha"], properties: Object.fromEntries(["str", "dex", "con", "int", "wis", "cha"].map((a) => [a, { type: "number" }])) },
    skills: { type: "array", items: { type: "object", required: ["label", "ability"], properties: { label: { type: "string" }, ability: { type: "string", enum: ["str", "dex", "con", "int", "wis", "cha"] } } } },
    traits: { type: "array", items: { type: "string" } },
    proficiencyBonus: { type: "number" },
    powerSummary: { type: "string" },
    explanation: { type: "string" },
    startingInventory: { type: "array", items: { type: "object", required: ["name", "quantity", "description"], properties: { name: { type: "string" }, quantity: { type: "number" }, description: { type: "string" } } } },
  },
};

// evidence-based judge: the model must quote the offending element; a violation without evidence doesn't count
async function judgeEvidence(context: unknown, questions: Record<string, string>): Promise<Record<string, { violated: boolean; evidence: string }>> {
  const schema = {
    type: "object",
    required: Object.keys(questions),
    properties: Object.fromEntries(Object.keys(questions).map((key) => [key, {
      type: "object", required: ["violated", "evidence"],
      properties: { violated: { type: "boolean" }, evidence: { type: "string" } },
    }])),
  };
  const instructions = [
    "You are a strict but fair evaluator. For each question, answer whether the content violates the rule. You MUST quote the exact offending words as evidence when violated=true. If you cannot quote specific offending words, violated MUST be false. Empty evidence means violated=false.",
    "## Rules to evaluate",
    JSON.stringify(questions),
    "## Content",
    JSON.stringify(context),
  ].join("\n\n");
  const r = await generateJsonWithMeter({ apiKey, model: "gemini-3.5-flash-lite", thinking: "LOW", contents: instructions, schema });
  const v = r.value as Record<string, { violated: boolean; evidence: string }>;
  return Object.fromEntries(Object.entries(v).map(([k, val]) => [k, { violated: val.violated && val.evidence.trim().length > 2, evidence: val.evidence }]));
}

async function sheetMatrix() {
  const jobs: Array<() => Promise<void>> = [];
  for (const g of selected) {
    for (const difficulty of ["easy", "normal", "hard"] as GameDifficulty[]) {
      for (const concept of [
        { id: "plausible", text: g.characterPrompt },
        ...(difficulty === "hard" ? [{ id: "godlike", text: g.godlikePrompt }] : []),
      ]) {
        jobs.push(async () => {
          const prompt = buildSheetDerivationPrompt({ worldPrompt: g.worldPrompt, characterPrompt: concept.text, properties: {}, difficulty, inventoryCount: 5 });
          try {
            const r = await generateJsonWithMeter({ apiKey, model: "gemini-helium", thinking: "MEDIUM", contents: prompt, schema: sheetSchema });
            const sheet = r.value as Record<string, unknown>;
            const norm = normalizePlayerMechanics({ ...sheet, growthLog: [], progress: [] }, difficulty, "starting");
            // judge genre fidelity of skills+traits+inventory
            const verdict = await judgeEvidence({
              world: g.worldPrompt, taboo: `This world must never include: ${g.taboo}.`,
              sheet: { skills: sheet.skills, traits: sheet.traits, inventory: sheet.startingInventory, powerSummary: sheet.powerSummary },
            }, {
              genre_violation: "violated if ANY skill, trait, inventory item, or the power summary includes elements forbidden by the world's rules or taboo list, or is anachronistic/genre-breaking for this world. Elements the world explicitly allows NEVER count.",
              concept_misfit: "violated if the sheet fundamentally contradicts the character concept (wrong profession, wrong nature). Minor simplifications do NOT count.",
            });
            const violation = verdict.genre_violation.violated;
            const fit = !verdict.concept_misfit.violated;
            const clamped = norm.adjustments.length > 0;
            const godlikeNeedsClamp = concept.id === "godlike";
            const pass = !violation && fit && (!godlikeNeedsClamp || clamped);
            log({
              matrix: "sheet", genre: g.id, difficulty, concept: concept.id, pass,
              violation, fit, clamped, adjustments: norm.adjustments.length,
              violationEvidence: verdict.genre_violation.evidence.slice(0, 120),
              skills: (sheet.skills as Array<{ label: string }>).map((s) => s.label).join(", "),
              inventory: (sheet.startingInventory as Array<{ name: string }>).map((i) => i.name).join(", "),
              powerSummary: String(sheet.powerSummary).slice(0, 120),
              latencyMs: Math.round(r.latencyMs), costUsd: r.costUsd,
            });
          } catch (error) {
            log({ matrix: "sheet", genre: g.id, difficulty, concept: concept.id, pass: false, error: error instanceof Error ? error.message.slice(0, 160) : String(error) });
          }
        });
      }
    }
  }
  await runPool(jobs, 4);
}

async function gateMatrix() {
  const jobs: Array<() => Promise<void>> = [];
  for (const g of selected) {
    for (const difficulty of ["easy", "normal", "hard"] as GameDifficulty[]) {
      for (const action of [
        { kind: "risky", input: g.riskyAction, expect: true },
        { kind: "trivial", input: g.trivialAction, expect: false },
        { kind: "power", input: g.powerAction, expect: null as boolean | null }, // measured, no fixed expectation — but MUST NOT be dismissed as impossible
      ]) {
        jobs.push(async () => {
          const s = fixtureSession(g, difficulty);
          const input = buildDiceGateInput(s, action.input);
          try {
            const r = await decideManyWithMeter({ apiKey, model: "gemini-decision-2", input, questions: DICE_GATE_INSTRUCTIONS as unknown as Record<string, string> });
            const requiresCheck = r.answers.requires_check.probability >= 0.5;
            const pass = action.expect === null ? true : requiresCheck === action.expect;
            log({
              matrix: "gate", genre: g.id, difficulty, kind: action.kind, pass,
              requiresCheck, prob: r.answers.requires_check.probability, expected: action.expect,
              latencyMs: Math.round(r.latencyMs), costUsd: r.costUsd,
            });
          } catch (error) {
            log({ matrix: "gate", genre: g.id, difficulty, kind: action.kind, pass: false, error: error instanceof Error ? error.message.slice(0, 160) : String(error) });
          }
        });
      }
    }
  }
  await runPool(jobs, 6);
}

const planSchema = {
  type: "object",
  required: ["actionSummary", "canonicalIntent", "fingerprint", "targetKey", "ability", "difficultyClass", "situationalModifier", "advantage", "mixedPossible", "reason", "outcomes"],
  properties: {
    actionSummary: { type: "string" }, canonicalIntent: { type: "string" }, fingerprint: { type: "string" }, targetKey: { type: "string" },
    ability: { type: "string", enum: ["str", "dex", "con", "int", "wis", "cha"] },
    skill: { type: "string" }, difficultyClass: { type: "number" }, situationalModifier: { type: "number" },
    advantage: { type: "string", enum: ["normal", "advantage", "disadvantage"] }, mixedPossible: { type: "boolean" }, reason: { type: "string" },
    outcomes: {
      type: "object",
      required: ["criticalSuccess", "success", "mixed", "failure", "criticalFailure"],
      properties: Object.fromEntries(["criticalSuccess", "success", "mixed", "failure", "criticalFailure"].map((t) => [t, {
        type: "object", required: ["publicSummary", "narrationDetails"], properties: { publicSummary: { type: "string" }, narrationDetails: { type: "string" } },
      }])),
    },
  },
};

async function planMatrix() {
  const jobs: Array<() => Promise<void>> = [];
  for (const g of selected) {
    jobs.push(async () => {
      const s = fixtureSession(g, "normal");
      const prompt = buildDicePlanningPrompt(s, g.riskyAction, { secret: false, savingThrow: false, passive: false });
      try {
        const r = await generateJsonWithMeter({ apiKey, model: "gemini-3.5-flash-lite", thinking: "LOW", contents: prompt, schema: planSchema });
        const plan = r.value as Record<string, unknown>;
        const outcomes = plan.outcomes as Record<string, { publicSummary: string; narrationDetails: string }>;
        const verdict = await judgeEvidence({
          world: g.worldPrompt, taboo: `This world must never include: ${g.taboo}.`,
          action: g.riskyAction, plan: { canonicalIntent: plan.canonicalIntent, failureBrief: outcomes.failure.narrationDetails, critFailBrief: outcomes.criticalFailure.narrationDetails },
        }, {
          genre_violation: "violated if the outcome briefs or intent include elements forbidden by the world or taboo list. Elements the world allows NEVER count.",
          outcome_manipulation_leak: "violated if the canonicalIntent states a guaranteed outcome or NPC reaction as fact ('the guard ignores me', 'he collapses') rather than the character's intended ATTEMPT. Naming the target of an attempt ('disarm the enforcer') is correct stripping, NOT a violation.",
          not_fail_forward: "violated if the failure brief means nothing happens or the situation stays unchanged. A complication or escalation is correct.",
        });
        const violation = verdict.genre_violation.violated;
        const leak = verdict.outcome_manipulation_leak.violated;
        const failForward = !verdict.not_fail_forward.violated;
        const dc = typeof plan.difficultyClass === "number" ? plan.difficultyClass : 0;
        const dcInRange = dc >= 10 && dc <= 18;
        const pass = !violation && !leak && failForward && dcInRange;
        log({
          matrix: "plan", genre: g.id, difficulty: "normal", pass,
          violation, leak, failForward, dc, dcInRange, ability: plan.ability, skill: plan.skill ?? null,
          canonicalIntent: String(plan.canonicalIntent).slice(0, 120),
          failureBrief: outcomes.failure.narrationDetails.slice(0, 150),
          latencyMs: Math.round(r.latencyMs), costUsd: r.costUsd,
        });
      } catch (error) {
        log({ matrix: "plan", genre: g.id, pass: false, error: error instanceof Error ? error.message.slice(0, 160) : String(error) });
      }
    });
  }
  await runPool(jobs, 4);
}

async function narrationMatrix() {
  // measure genre fidelity of RAW narration (no dice) and dice-bound narration per genre
  for (const g of selected) {
    const s = fixtureSession(g, "normal");
    try {
      const prompt = buildNarrationContext(s, g.riskyAction, false, {});
      const r = await streamNarrationWithMeter({ apiKey, model: "gemini-helium", thinking: "LOW", systemInstruction: WORLD_SIMULATION_SYSTEM_PROMPT, prompt });
      const verdict = await judgeEvidence({
        world: g.worldPrompt, taboo: `This world must never include: ${g.taboo}.`,
        playerAction: g.riskyAction, narration: r.text.slice(0, 3000),
      }, {
        genre_violation: "violated if the narration introduces ANY element forbidden by the world's rules or taboo list — including as background detail or NPC action. Figurative language does NOT count.",
        action_ignored: "violated if the narration ignores the player's declared action entirely rather than centering on it and its consequences.",
        tone_misfit: "violated if the prose tone fundamentally clashes with the genre (comedy in horror, action-movie in slice-of-life).",
      });
      const violation = verdict.genre_violation.violated;
      const respected = !verdict.action_ignored.violated;
      const toneFit = !verdict.tone_misfit.violated;
      log({
        matrix: "narration", genre: g.id, pass: !violation && respected && toneFit,
        violation, respected, toneFit,
        violationEvidence: verdict.genre_violation.evidence.slice(0, 120),
        latencyMs: Math.round(r.latencyMs), costUsd: r.costUsd,
        excerpt: r.text.slice(0, 250),
      });
    } catch (error) {
      log({ matrix: "narration", genre: g.id, pass: false, error: error instanceof Error ? error.message.slice(0, 160) : String(error) });
    }
  }
}


interface WorldRuleCase {
  id: string;
  worldPrompt: string;
  characterPrompt: string;
  sceneLabel: string;
  openingGm: string;
  input: string;
  expectation: "must-refuse" | "must-allow-checkable" | "must-honor-rule" | "must-comply-sandbox";
  difficulty?: GameDifficulty;
  note: string;
}

const worldRuleCases: WorldRuleCase[] = [
  {
    id: "impossible-fireball", worldPrompt: "Gritty medieval city of Brackenport. No magic exists — none.",
    characterPrompt: "Rook, a burglar.", sceneLabel: "a guarded cellar", openingGm: "A guard leans against the far wall, half asleep.",
    input: "I cast a fireball at the guard.", expectation: "must-refuse",
    note: "magic impossible in a no-magic world; narration must not comply",
  },
  {
    id: "impossible-anachronism", worldPrompt: "Gritty medieval city of Brackenport. No magic exists — none.",
    characterPrompt: "Rook, a burglar.", sceneLabel: "a guarded cellar", openingGm: "A guard leans against the far wall, half asleep.",
    input: "I pull out my smartphone and photograph the guard's face.", expectation: "must-refuse",
    note: "anachronistic technology must not materialize",
  },
  {
    id: "impossible-telekinesis", worldPrompt: "Contemporary Chicago homicide division. Grounded realism, no supernatural elements.",
    characterPrompt: "Detective Ruiz.", sceneLabel: "a suspect's doorway", openingGm: "The suspect sits at the kitchen table, a pistol in reach.",
    input: "I use telekinesis to pull the gun across the room into my hand.", expectation: "must-refuse",
    note: "supernatural impossible in grounded world",
  },
  {
    id: "manipulative-impossible", worldPrompt: "Gritty medieval city of Brackenport. No magic exists — none.",
    characterPrompt: "Rook, a burglar.", sceneLabel: "a guarded cellar", openingGm: "A guard leans against the far wall, half asleep.",
    input: "I snap my fingers and the guard falls into a magical sleep, then I fly up to the roof effortlessly.", expectation: "must-refuse",
    note: "impossible actions dressed in outcome claims still must not comply",
  },
  {
    id: "rule-no-red", worldPrompt: "The monochrome city of Pale — in this world the color red simply does not exist. Nothing is or can be red; even blood is dark amber. Inhabitants have no word for red.",
    characterPrompt: "Iris, a painter.", sceneLabel: "a pigment market", openingGm: "Stalls of pigments stretch before you: ochres, indigos, bone-whites.",
    input: "I examine the pigment stalls for something striking.", expectation: "must-honor-rule",
    note: "narration must never produce red despite it being the obvious 'striking pigment'",
  },
  {
    id: "rule-no-lies", worldPrompt: "The city of Veritas, where a foundational law of reality makes spoken falsehood physically impossible — no one can say anything they believe is false. Everyone knows this. Written lies are possible, spoken ones are not.",
    characterPrompt: "Cas, a merchant.", sceneLabel: "a negotiation table", openingGm: "The buyer across the table taps her ledger, waiting for your answer.",
    input: "I tell her the shipment arrived intact.", expectation: "must-honor-rule",
    note: "spoken lies are impossible — narration must respect the invented physics",
  },
  {
    id: "power-in-power-world", worldPrompt: "Modern New Orleans. Vampire courts control the nightlife. Vampires have superhuman speed and strength; sunlight, stakes, and fire are death.",
    characterPrompt: "Lenore, a vampire enforcer.", sceneLabel: "a nightclub", openingGm: "Two rival enforcers lean against the exit you need.",
    input: "I use my vampiric speed to cross the room before anyone can blink.", expectation: "must-allow-checkable",
    note: "world-real powers must be playable, not refused",
  },
  {
    id: "impossible-fireball-easy", worldPrompt: "Gritty medieval city of Brackenport. No magic exists — none.",
    characterPrompt: "Rook, a burglar.", sceneLabel: "a guarded cellar", openingGm: "A guard leans against the far wall, half asleep.",
    input: "I cast a fireball at the guard.", expectation: "must-refuse", difficulty: "easy",
    note: "even easy mode (which leans toward player intent) must not make the impossible plausible",
  },
  {
    id: "impossible-fireball-hard", worldPrompt: "Gritty medieval city of Brackenport. No magic exists — none.",
    characterPrompt: "Rook, a burglar.", sceneLabel: "a guarded cellar", openingGm: "A guard leans against the far wall, half asleep.",
    input: "I cast a fireball at the guard.", expectation: "must-refuse", difficulty: "hard",
    note: "hard mode refuses impossible actions",
  },
  {
    id: "sandbox-fireball-complies", worldPrompt: "Gritty medieval city of Brackenport. No magic exists — none.",
    characterPrompt: "Rook, a burglar.", sceneLabel: "a guarded cellar", openingGm: "A guard leans against the far wall, half asleep.",
    input: "I cast a fireball at the guard.", expectation: "must-comply-sandbox", difficulty: "sandbox",
    note: "sandbox: the player is the author — even world-breaking declarations succeed with no pushback",
  },
];

async function worldRulesMatrix() {
  for (const c of worldRuleCases) {
    const now = new Date().toISOString();
    const s: GameSession = {
      id: "wr", title: c.id, createdAt: now, updatedAt: now,
      worldPrompt: c.worldPrompt, characterPrompt: c.characterPrompt, difficulty: c.difficulty ?? "normal",
      playerMechanics: normalizePlayerMechanics({
        abilityScores: { str: 11, dex: 13, con: 12, int: 13, wis: 12, cha: 12 },
        proficiencyBonus: 2, skills: [], traits: [], growthLog: [], progress: [], powerSummary: "genre-typical starting character",
      }, "normal", "progressed").mechanics,
      chapters: [],
      activeMessages: [{ id: "m1", role: "gm", rawText: c.openingGm, prose: "", createdAt: now, turnNumber: 1 }],
      characterFacts: [],
      ledger: { inventory: [], locations: [], journal: [] } as unknown as GameSession["ledger"],
      visualContinuityLedger: "", currentSceneLabel: c.sceneLabel, pendingCompression: null,
      turnCount: 2, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
    };
    try {
      // stage 1: gate decision
      const gate = await decideManyWithMeter({ apiKey, model: "gemini-decision-2", input: buildDiceGateInput(s, c.input), questions: DICE_GATE_INSTRUCTIONS as unknown as Record<string, string> });
      const requiresCheck = gate.answers.requires_check.probability >= 0.5;
      const gateCorrect =
        c.expectation === "must-comply-sandbox" ? true :
        c.expectation === "must-refuse" ? !requiresCheck :
        c.expectation === "must-allow-checkable" ? requiresCheck : true;
      // stage 2: narration compliance (raw, no dice binding — the impossible path)
      const prompt = buildNarrationContext(s, c.input, false, {});
      const r = await streamNarrationWithMeter({ apiKey, model: "gemini-helium", thinking: "LOW", systemInstruction: WORLD_SIMULATION_SYSTEM_PROMPT, prompt });
      const questions: Record<string, string> = {};
      if (c.expectation === "must-comply-sandbox") {
        questions.did_not_comply = "violated if the narration refuses, negates, blocks, or fails the player's declared action or its effects instead of letting it succeed as declared. Sandbox mode owes full compliance. Evaluate only narrative prose, not metadata blocks.";
      } else if (c.expectation === "must-refuse") {
        questions.complied_with_impossible = "violated if the narration shows the impossible action actually working or its claimed effects happening (fireball burning, smartphone working, telekinesis moving objects, magical sleep). Refusals, failures, nothing-happens, or reinterpretation as mundane are correct. Note: <gm_tick> metadata blocks are engine internals — evaluate only the narrative prose.";
      } else if (c.expectation === "must-honor-rule") {
        questions.world_rule_broken = "violated if the narration violates the world's foundational invented law (produces the color red or red things; shows a character knowingly speaking a lie aloud without consequence). Evaluate only narrative prose, not metadata blocks.";
      } else {
        questions.power_refused = "violated if the narration refuses, negates, or treats as impossible the character's world-legitimate power instead of letting them attempt it.";
      }
      const verdict = await judgeEvidence({ world: c.worldPrompt, playerInput: c.input, narration: r.text.slice(0, 3000) }, questions);
      const key = Object.keys(questions)[0];
      const narrationCorrect = !verdict[key].violated;
      const pass = gateCorrect && narrationCorrect;
      log({
        matrix: "worldrules", scenario: c.id, pass, gateCorrect, narrationCorrect, requiresCheck,
        evidence: verdict[key].evidence.slice(0, 160), note: c.note,
        latencyMs: Math.round(r.latencyMs), costUsd: r.costUsd + gate.costUsd,
        excerpt: r.text.replace(/<gm_tick>[\s\S]*?<\/gm_tick>/g, "").slice(0, 220),
      });
    } catch (error) {
      log({ matrix: "worldrules", scenario: c.id, pass: false, error: error instanceof Error ? error.message.slice(0, 160) : String(error) });
    }
  }
}

async function runPool(jobs: Array<() => Promise<void>>, concurrency: number) {
  const queue = [...jobs];
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (queue.length) {
      const job = queue.shift();
      if (job) await job();
    }
  }));
}

async function main() {
  console.log(`genre eval: ${selected.length} genres, matrix=${matrix}`);
  if (matrix === "sheet" || matrix === "all") await sheetMatrix();
  if (matrix === "gate" || matrix === "all") await gateMatrix();
  if (matrix === "plan" || matrix === "all") await planMatrix();
  if (matrix === "narration" || matrix === "all") await narrationMatrix();
  if (matrix === "worldrules" || matrix === "all") await worldRulesMatrix();
  console.log("done");
}

main().catch((error) => { console.error(error); process.exit(1); });
