/* Live calibration harness for chapter growth adjudication.
   Usage: GEMINI_API_KEY=... npm run eval:growth -- [--reps 3] [--scenarios quiet,dedicated-training] [--label before] */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { assessChapterGrowth, type ChapterGrowthAward } from "../../src/lib/geminiClient";
import { GAME_DIFFICULTIES, normalizeGrowthTarget, normalizePlayerMechanics, type GameDifficulty, type ProgressAccumulator } from "../../src/lib/dice";
import type { GameSession } from "../../src/lib/types";
import type { GenerationCostMeasurement } from "../../src/lib/generationCosts";

const apiKey = process.env.GEMINI_API_KEY ?? "";

const outDir = "eval-results/growth";
mkdirSync(outDir, { recursive: true });

function outputPaths(difficulty: GameDifficulty, label = ""): { results: string; summary: string } {
  const suffix = label ? `-${label}` : "";
  return { results: `${outDir}/results-${difficulty}${suffix}.jsonl`, summary: `${outDir}/summary-${difficulty}${suffix}.json` };
}

interface Scenario {
  id: string;
  expectation: string;
  build: () => string;
  seedProgress?: Omit<ProgressAccumulator, "updatedAt">[];
}

type Beat = { player: string; gm: string };

function line(role: "player" | "gm", text: string): string {
  return `${role}: ${text.replace(/\s+/g, " ").trim()}`;
}

function transcript(beats: Beat[], fillerBefore = 0, fillerBetween = 0, fillerAfter = 0): string {
  const filler = (index: number, units: number) => fillerUnits(index, units).map((text) => line("gm", text));
  const parts: string[] = [];
  if (fillerBefore) parts.push(...filler(0, fillerBefore));
  beats.forEach((beat, index) => {
    parts.push(line("player", beat.player), line("gm", beat.gm));
    if (index < beats.length - 1 && fillerBetween) parts.push(...filler(index + 1, fillerBetween));
  });
  if (fillerAfter) parts.push(...filler(beats.length + 1, fillerAfter));
  return parts.join("\n\n");
}

function fillerUnits(seed: number, count: number): string[] {
  const topics = [
    "Rain beads on the shutters while merchants argue over the price of salt and canvas. The afternoon passes in small errands, borrowed dry shelter, and fragments of local gossip.",
    "The road bends through wet fields. You share the cart with two travelers discussing road tolls, a missing mule, and which inn still serves a tolerable stew.",
    "At the market crossroads a crier reads notices about taxes, a minor inheritance dispute, and the arrival of a troupe of players. You listen for a while before moving on.",
    "Evening settles in amber and blue. You eat bread and onions, compare prices with a peddler, and watch chimney smoke flatten under the wind.",
    "A careful hour goes to cleaning your boots, patching a strap, and arranging your pack. Around you the inn murmurs with weather talk and ordinary trade.",
    "The next stretch of road is uneventful: mud, distant rooks, a shrine with wilted flowers, and a farmer asking whether the bridge toll has increased.",
    "Inside the common room, dice clatter on a table while a teamster describes a washed-out ford. Nobody expects danger; the talk drifts back to harvests and debts.",
    "Morning mist makes the roofs look like stones in a river. You wait for a cart to pass, buy warm barley cakes, and follow the crowd toward the gate.",
  ];
  return Array.from({ length: count }, (_, index) => {
    const base = topics[(seed * 3 + index) % topics.length];
    return `${base} A passing conversation concerns ${["grain prices", "road repairs", "a cousin's wedding", "the weather", "rented pack animals", "a local holiday"][index % 6]}.`;
  });
}

/** Pads a chapter to a realistic length with neutral filler while preserving the exact
 * training beats. "spread" interleaves filler through the whole chapter; "tail" keeps
 * every training beat inside the opening so dilution and truncation can be separated. */
function transcriptPaddedTo(beats: Beat[], targetChars: number, mode: "spread" | "tail"): string {
  const parts: string[][] = beats.map((beat) => [line("player", beat.player), line("gm", beat.gm)]);
  const text = () => parts.flat().join("\n\n");
  let fillerIndex = 0;
  let insertAt = mode === "spread" ? 0 : parts.length;
  while (text().length < targetChars) {
    const fillerLine = fillerUnits(fillerIndex, 1).map((unit) => line("gm", unit));
    parts.splice(Math.min(insertAt, parts.length), 0, fillerLine);
    fillerIndex += 1;
    if (mode === "spread") insertAt = (insertAt + 3) % (parts.length + 1);
  }
  return text();
}

const quietBeats: Beat[] = [
  { player: "I spend the morning walking toward the next town and keep mostly to myself.", gm: "The walk is long but peaceful. You reach the outskirts by midday with dust on your boots." },
  { player: "I buy lunch and listen to the local gossip.", gm: "Over fish stew you hear that the bridge toll is rising and a traveling tinker has gone missing on the north road." },
  { player: "I browse the market for anything useful, but I am just browsing.", gm: "The stalls offer rope, lamp oil, dried fruit, and cheap knives. You compare prices and move on without buying much." },
  { player: "I ask an innkeeper about a room for the night.", gm: "She offers a narrow room above the stable for two copper pennies, breakfast included." },
  { player: "I eat dinner in the common room and watch the locals.", gm: "The room fills with field hands and carters. Their talk stays with rain, rent, and an upcoming wedding." },
  { player: "I write a few notes about the journey in my journal.", gm: "You record the road conditions and the prices you heard, then close the journal as candles burn low." },
  { player: "I turn in early and sleep.", gm: "You sleep deeply despite the stable noise below and wake before dawn." },
  { player: "Before leaving, I help the innkeeper carry a few crates as thanks.", gm: "She thanks you warmly and refuses payment, sending you off with an extra roll wrapped in cloth." },
  { player: "I take the east road and keep a steady pace.", gm: "The east road rises through birch woods. By dusk the next village lights shimmer ahead." },
  { player: "I find another inn, eat, and rest.", gm: "The second inn is crowded but calm. Dinner is bean stew, and your bed is narrow but dry." },
];

function incidentalBeats(): Beat[] {
  return [
    ...quietBeats.slice(0, 4),
    { player: "At the market, I crush a little of the blue moss and use my beginner chemistry notions to check whether it is the caustic kind before touching it barehanded.", gm: "The moss stains the cloth violet rather than blackening it. You judge it safe enough to handle, buy a small pouch, and continue shopping." },
    ...quietBeats.slice(4),
  ];
}

function repeatedUseBeats(): Beat[] {
  return [
    { player: "I examine the apothecary's sour-smelling tonic and test a drop with the copper wire trick I know.", gm: "The wire darkens quickly. The tonic is spoiled, and the apothecary grudgingly replaces it." },
    { player: "On the road I crush bitterleaf and mix it with water so the injured carter can clean a wound.", gm: "The crude infusion stings but helps clean the cut. The carter is grateful." },
    { player: "When the bridge tollkeeper becomes hostile, I leave the argument and inspect the suspicious black residue on the bridge chain.", gm: "The residue smells sharply of lamp oil and rust. It looks like cheap corrosion rather than poison." },
    { player: "At the inn I compare two powders the cook uses for preserving meat and identify the harsher one by smell.", gm: "You pick out the sulfurous powder. The cook laughs and admits he uses it only for fish brine." },
    { player: "I use a little vinegar and ash to clean the verdigris from an old clasp I found.", gm: "The green crust softens and wipes away, revealing a plain but serviceable bronze clasp." },
    { player: "When the merchant offers a miracle salve, I smell it and rub a smear between my fingers before deciding.", gm: "Tallow, mint, and something bitter. It is ordinary burn salve with a grand name." },
    { player: "I spend part of the evening sorting the useful herbs I gathered from the merely pretty weeds.", gm: "Your pouch ends up smaller but more useful: bitterleaf, yarrow, and two pinches of copper-staining moss." },
    { player: "Before sleeping, I dilute the harsh solvent I bought because it seemed dangerously strong.", gm: "The diluted solvent still bites the air, but it no longer makes your eyes water immediately." },
  ];
}

function dedicatedTrainingBeats(): Beat[] {
  return [
    { player: "I ask Mistress Corvane to accept me as her alchemy apprentice for the week, even if I start with the most basic work.", gm: "She looks you over, sets a chipped mortar before you, and says, 'Grind until the grain is even. Then I will know whether your patience is real.'" },
    { player: "I spend the entire morning grinding minerals to consistent fineness, comparing each batch with the sample she gives me.", gm: "Your first batches are uneven. By midday your wrist aches, but the powder finally matches the sample's pale, uniform texture." },
    { player: "I ask her to correct my technique and repeat the grinding exercise while paying attention to pressure and rhythm.", gm: "She reshapes your grip. The mortar stops skidding, and the repetitive circular motion becomes steadier with each batch." },
    { player: "For the afternoon lesson I practice measuring liquids by drops and fractions rather than guessing.", gm: "You miscount twice and start over. Corvane makes you measure the same cordial ten times until every measure agrees." },
    { player: "I copy her heat-control demonstration carefully, moving the flask on and off the flame while watching the color change.", gm: "The mixture shifts from cloudy gray to clear amber. 'Heat is a conversation,' she says. 'You are finally listening.'" },
    { player: "I repeat the heating exercise alone twice, recording exactly when the color changes each time.", gm: "The first attempt turns dark from excess heat; the second stays clear. Your notes show you removed it three breaths earlier." },
    { player: "The next morning I ask for drills on identifying acids by scent, color, and reaction with chalk.", gm: "Corvane lines up five unlabeled vials. You identify three confidently and learn the sharp coppery sign of the fourth after testing it twice." },
    { player: "I practice the acid tests over and over with clean tools, rinsing and drying between each trial exactly as instructed.", gm: "Your workspace becomes orderly. Cross-contamination stops confusing the colors, and your calls grow quicker and more accurate." },
    { player: "I ask her to show me how to prepare a simple burn salve, then I duplicate every step myself rather than merely watching.", gm: "You render the tallow too hot once, cool it, whisk in the oil properly, and end with a salve smooth enough for her shelf." },
    { player: "I spend the afternoon making three more batches of salve, adjusting the timing whenever the texture separates.", gm: "The first batch separates, the second is usable, and the third spreads evenly. Corvane marks the improvement with a small nod." },
    { player: "In the evening I memorize the reagent table by copying it, covering it, and reproducing it from memory.", gm: "You make errors in the first copy but reproduce the common acids, salts, and binders correctly by the third attempt." },
    { player: "The following day I ask to be tested blind on the reagent shelf, and I talk through each identification aloud.", gm: "You correctly name nine of twelve reagents and correct one miss after the chalk test. Corvane says your eye is becoming reliable." },
    { player: "I practice safe cleanup and neutralization procedures after every test, repeating them until they feel automatic.", gm: "You neutralize spills in the correct order, scrub the glassware clean, and arrange the drying rack exactly as her workshop rules demand." },
    { player: "I end the apprenticeship by preparing a simple antacid draught from start to finish entirely on my own.", gm: "The draught foams pale green, exactly as it should. Corvane tastes a drop, raises an eyebrow, and says you have earned the right to call yourself a beginner alchemist rather than a hazard." },
    { player: "I thank her and spend one last hour reviewing my notes, rewriting every measurement and correction so I can repeat the work later.", gm: "The rewritten notebook is ordered, legible, and full of corrected mistakes. She taps it once and says, 'That is how craft survives memory.'" },
  ];
}

function interleavedTranscript(beats: Beat[], fillerPerBeat: number): string {
  const parts: string[] = [];
  beats.forEach((beat, index) => {
    parts.push(line("player", beat.player), line("gm", beat.gm));
    parts.push(...fillerUnits(index + 1, fillerPerBeat).map((text) => line("gm", text)));
  });
  return parts.join("\n\n");
}

function practiceCheckedTrainingBeats(outcome: "success" | "failure"): Beat[] {
  const succeeds = outcome === "success";
  const checks = new Map<number, Beat>([
    [3, {
      player: "I ask Mistress Corvane to test the measuring lesson formally before we move on.",
      gm: succeeds
        ? "She covers the measures and makes the lesson a practice check. The check succeeds: your three reproductions agree exactly, and she credits the measuring technique as reliable."
        : "She covers the measures and makes the lesson a practice check. The check fails: one reproduction drifts wide, and she requires another correction cycle before the lesson can count as solid.",
    }],
    [7, {
      player: "I ask her to test my acid identification blind, the same way she would test any apprentice.",
      gm: succeeds
        ? "The blind practice check succeeds: you name the decisive reactions in order and catch the coppery acid without prompting."
        : "The blind practice check fails: you misread the coppery acid under pressure, and she makes you repeat the cleansing and comparison drill.",
    }],
    [9, {
      player: "I ask Corvane to judge one of my salve batches as a real practice check rather than a casual exercise.",
      gm: succeeds
        ? "The practice check succeeds: the batch stays smooth after cooling, and she accepts it as shelf-quality beginner work."
        : "The practice check fails: the batch granulates as it cools, and she refuses it for the shelf while pointing out exactly where the timing broke.",
    }],
    [13, {
      player: "I ask for a final apprenticeship check on the antacid preparation before ending the week.",
      gm: succeeds
        ? "The final practice check succeeds: measured, heated, and finished without coaching, the draught meets her standard and she acknowledges the week's training as consolidated."
        : "The final practice check fails: under examination you reverse two steps and the draught clouds, so she says the week's work is promising but not yet consolidated.",
    }],
  ]);
  return dedicatedTrainingBeats().flatMap((beat, index) => checks.has(index) ? [beat, checks.get(index)!] : [beat]);
}

function variedTrainingBeats(): Beat[] {
  return [
    { player: "At dawn I train climbing on the quarry wall with a veteran guide, repeating the same short routes until my foot placements improve.", gm: "Your grip weakens quickly at first, but the guide teaches you to trust your feet. By the tenth ascent you climb smoother and waste less strength." },
    { player: "I ask the guide to critique my balance and then repeat the traverse while consciously applying his corrections.", gm: "The traverse stops being a scramble. You cross it twice with controlled breathing and only one slip." },
    { player: "In the afternoon I return to Mistress Corvane for an alchemy lesson on measuring reagents.", gm: "You count drops, correct two bad measurements, and produce your first consistent cloudy suspension." },
    { player: "I practice the reagent measurements until I can repeat the same proportions three times in a row.", gm: "The three vials match in color and density. Corvane says precision, not talent, is doing the work." },
    { player: "In the evening I ask the caravan negotiator to teach me how to bargain without insulting the seller.", gm: "She drills you on opening offers, silence, and knowing when to walk away, making you role-play each exchange." },
    { player: "I rehearse the negotiation exercises with her playing a difficult merchant, applying the corrections after each failed attempt.", gm: "By the final rehearsal you stop overexplaining, hold silence after your offer, and win a fair price in the exercise." },
    { player: "Before bed I stretch, review the climbing footwork in my mind, copy the reagent ratios into my notebook, and write down the negotiation lessons.", gm: "The review ties the day's training together: controlled feet, exact measures, patient bargaining." },
    { player: "The next morning I repeat each drill once more under supervision: quarry traverse, measured infusion, then a mock bargain.", gm: "Your traverse is cleaner, your infusion consistent, and your mock bargain disciplined. None of it is mastery yet, but the training clearly sticks." },
  ];
}

function magicBeats(): Beat[] {
  return [
    { player: "I beg Master Ilior to teach me the ember-spark spell from the beginning, starting with whatever rudimentary exercises he thinks proper.", gm: "He agrees for the week and begins not with fire but with breath: inhale, hold the warmth in your palm, release without forcing it." },
    { player: "I spend the whole morning repeating the breath-and-palm exercise, paying attention to the sensation of warmth each time.", gm: "At first your palm stays cold. By noon you feel a faint heat that comes when you stop straining." },
    { player: "I copy the two-fingered somatic sign dozens of times while Ilior corrects my wrist angle and timing.", gm: "The sign becomes compact and precise. When the wrist angle is right, the warmth gathers instead of scattering." },
    { player: "I practice pairing the spoken focus 'cindrel' with the gesture, repeating the pair slowly until I can keep them synchronized.", gm: "The syllable and gesture begin to lock together. A few sparks of red light appear at your fingertip and fade." },
    { player: "I ask him to explain every failed attempt, then I adjust and repeat the exercise rather than moving on.", gm: "He shows that you are exhaling too sharply. With a slower breath the glow steadies for a full heartbeat." },
    { player: "For the afternoon I perform the complete cantrip sequence again and again, recording how many attempts produce a visible spark.", gm: "Of thirty attempts, twelve produce sparks by the end. Your notes show steady improvement from four in the first ten." },
    { player: "The next day I practice shaping the spark into a sustained ember above my palm instead of letting it flash and vanish.", gm: "The ember trembles, collapses, then holds for two heartbeats. Ilior calls it crude but genuine spellwork." },
    { player: "I repeat the sustained-ember drill in short sets, resting between sets and comparing what changed in my breathing.", gm: "The ember lasts three heartbeats, then four. You learn that calm attention feeds it more reliably than effort." },
    { player: "I finish the apprenticeship by casting ember-spark three times in a row under Ilior's examination.", gm: "Three small embers kindle in sequence. They are weak but controlled. Ilior says the spell is yours to practice, no longer a rumor in a book." },
    { player: "I spend the evening transcribing the exact breathing pattern, gesture, spoken focus, and failure corrections into my spell notes.", gm: "The notes form a coherent practice method: breath, sign, word, release, correction. Future practice now has a structure." },
  ];
}

function thunderPalmBeats(): Beat[] {
  return [
    { player: "I ask Master Seda to teach me the thunder-palm technique itself, not just general unarmed fighting.", gm: "She agrees after testing your patience with a stance drill, explaining that thunder-palm is one discrete technique: breath, hip torque, palm alignment, and release arriving as a single concussive impact." },
    { player: "I spend the morning practicing the thunder-palm stance and breath cycle exactly as Seda demonstrates.", gm: "Your first breaths are shallow and noisy. By midday you can settle low, inhale through the back ribs, and hold the alignment without trembling." },
    { player: "I repeat the hip-torque drill slowly, coordinating the turn with the palm extension while she corrects each mistake.", gm: "Seda reshapes your shoulder line again and again. The hip begins leading the strike instead of trailing it, and the motion becomes compact." },
    { player: "I practice the impact alignment against a padded post, stopping whenever my wrist bends or my elbow flares.", gm: "The first strikes thud weakly. After correction the palm heel, wrist, elbow, and rear foot line up cleanly enough that the post gives a sharp crack inside the padding." },
    { player: "I ask Seda to test whether I can produce the technique on demand rather than by luck.", gm: "She calls for three single strikes with no wind-up. The first is empty force, but the second and third land with the distinctive concussive snap of a crude thunder-palm." },
    { player: "I spend the afternoon repeating the complete thunder-palm sequence in short sets, resting and analyzing each failed attempt.", gm: "Your notes separate the failures: late breath, collapsed wrist, overrotated hip. Each correction makes the successful snap more frequent." },
    { player: "The next morning I practice stepping into the technique from a simple advance rather than a fixed stance.", gm: "The first moving attempts scatter their force. By the end you can step once, root, and release a controlled thunder-palm without losing balance." },
    { player: "I ask Seda to vary the timing so I cannot anticipate the command, then perform the technique only when she signals.", gm: "Her signals come irregularly. You produce four clean thunder-palms in six attempts, each quieter and more controlled than the last." },
    { player: "For the final lesson I demonstrate the full thunder-palm sequence slowly, then at speed, explaining each part aloud.", gm: "Seda stops you once for a lifted heel, then watches the corrected strike crack through the padded post. She calls the technique learned at novice level: real, specific, and ready for continued practice." },
    { player: "I finish by copying the stance, breath, torque, alignment, and failure corrections into my training notes.", gm: "The notes form a precise practice method for thunder-palm rather than a general brawling routine: posture, breath, torque, alignment, release, correction." },
  ];
}

function strengthConditioningBeats(): Beat[] {
  return [
    { player: "I ask the yardmaster for a week of raw lifting and carrying, leaving weapons, forms, and the climbing wall alone.", gm: "The yardmaster agrees, clears a lane through the yard, and sets out heavy sandbags, lift stones, and a short loaded rope drag." },
    { player: "I spend the morning carrying heavy sandbags in short intense sets, resting between sets and adding weight when the load becomes manageable.", gm: "Your legs and back strain under the sandbags. The yardmaster watches only for safe posture, adding weight twice until the final carries are close to your limit." },
    { player: "I move to the lift stones and repeat clean maximal lifts, lowering each stone under control before attempting the next.", gm: "The first stone rises in grinding pulls. By the last set your arms and back are trembling from direct exertion, with no craft beyond the lifting itself." },
    { player: "After rest, I drag the weighted rope sled across the yard in repeated short pulls, asking the yardmaster to increase the load each round.", gm: "The sled bites into the dirt harder with each added stone. You finish the final pull with burning shoulders and a measurable increase in the weight moved." },
    { player: "I finish the day with loaded step-ups onto the stone bench, again in short heavy sets rather than endurance work.", gm: "Each repetition is slow and forceful. The yardmaster records the load and count, treating the session purely as progressive strength conditioning." },
    { player: "The next morning I repeat the same strength circuit, trying to match or exceed yesterday's loads without turning it into any other craft.", gm: "You match the sandbag weight, add a little to the stone lift, and drag the sled one length farther at the same load. The improvement is simple measurable exertion." },
    { player: "I ask the yardmaster to test one final maximal carry and one maximal lift before ending the chapter.", gm: "You carry the heaviest sandbag farther than before and lift the larger stone clear once. The yardmaster credits the heavier load to sustained progressive effort." },
    { player: "Before leaving, I record the exact loads and sets so the next week of conditioning can continue progressively.", gm: "The record is a plain log of weights, distances, and attempts, ready for the next conditioning week." },
  ];
}

function climbingTechniqueBeats(): Beat[] {
  return [
    { player: "I ask the quarry guide to keep me on the low practice walls and teach footwork, balance, and route reading carefully.", gm: "The guide agrees and keeps you on waist-high practice stone, where a slip means stepping down rather than falling. The lesson centers on precise feet, balance, and reading holds." },
    { player: "I spend the morning repeating a short low traverse while focusing only on exact foot placement and quiet balance.", gm: "Your feet stop scraping and begin landing silently on the chosen edges. The guide corrects hip position and balance while giving you frequent rests." },
    { player: "I practice shifting weight from foot to foot without pulling with my arms, repeating the drill until the motion becomes smooth.", gm: "The traverse becomes controlled and efficient. You learn to let balance and leg position carry you, with plenty of rest before strain can become the point of the exercise." },
    { player: "I ask the guide to teach route reading, then I trace three low routes with my eyes and fingers before attempting each slowly.", gm: "You begin spotting the sequence before moving: which foot first, where the balance changes, which hold is only a brief stabilizer. The craft is judgment and technique rather than power." },
    { player: "In the afternoon I repeat the low routes while deliberately stopping before my arms tire, prioritizing clean technique over effort.", gm: "Each pass is fresher and more precise. The guide praises the patience and clean movement rather than the effort spent." },
    { player: "I finish by explaining the route-reading method back and demonstrating one clean low traverse under the guide's examination.", gm: "Your explanation matches your movement: look ahead, place the foot, settle the hip, then move. The guide calls it real novice climbing craft, though still confined to safe low stone." },
  ];
}

function separableStrengthClimbingBeats(): Beat[] {
  return [
    ...strengthConditioningBeats().slice(0, 4),
    ...climbingTechniqueBeats().slice(1, 5),
  ];
}

function controlledStrengthHourBeats(): Beat[] {
  return [
    { player: "For the first full hour I carry heavy sandbags in short progressive sets, resting only long enough to keep the work safe.", gm: "The hour is sustained lifting and carrying. The yardmaster adds weight once, and the final carries are measurably heavier than the first." },
    { player: "For the second full hour I repeat clean maximal stone lifts, lowering each stone under control before the next attempt.", gm: "The second hour remains direct maximal lifting. Your back and arms tremble from exertion, and the largest successful stone is heavier than the hour's first." },
    { player: "For the third full hour I drag the weighted rope sled across the yard in repeated heavy pulls.", gm: "The sled load increases twice across the hour. The work is simple progressive exertion, with no craft or technique lesson beyond moving the weight." },
    { player: "For the fourth full hour I perform loaded step-ups onto the stone bench in short heavy sets.", gm: "The final hour of the first day ends with a recorded increase in load. The yardmaster treats the whole day as structured strength conditioning." },
    { player: "The next morning I spend the fifth full hour repeating progressive sandbag carries at the recorded loads.", gm: "You match yesterday's final weight sooner and then exceed it. The hour is again direct loaded carrying rather than any other craft." },
    { player: "I spend the sixth full hour repeating maximal stone lifts with the same controlled progression.", gm: "The stone work remains slow, forceful, and measurable. You complete one lift that failed the day before." },
    { player: "I spend the seventh full hour dragging the weighted sled in repeated heavy pulls.", gm: "The sled travels farther at the same load across the hour. The yardmaster records the simple increase in work performed." },
    { player: "I spend the eighth full hour on a final progressive circuit and record the exact loads achieved.", gm: "The final hour consolidates the two days of direct conditioning: heavier carry, heavier lift, and farther drag are all entered in the plain training log." },
  ];
}

function controlledClimbingHourBeats(): Beat[] {
  return [
    { player: "For the first full hour I practice exact foot placement on the low traverse, stopping for feedback whenever the guide corrects me.", gm: "Your feet begin landing quietly on chosen edges. The hour stays on safe low stone and centers on precision rather than strain." },
    { player: "For the second full hour I drill quiet balance along the same low traverse, repeating short sections until they become smooth.", gm: "The guide corrects hip position and weight placement. You receive frequent feedback and rest before exertion can become the point." },
    { player: "For the third full hour I practice shifting weight from foot to foot without pulling with my arms.", gm: "The movement becomes efficient and controlled. The craft is balance and technique, not power." },
    { player: "For the fourth full hour I trace and climb three low routes slowly, reading the sequence before moving.", gm: "You learn to spot foot order, balance changes, and temporary stabilizers before starting. The first day ends as structured climbing-craft instruction." },
    { player: "The next morning I spend the fifth full hour repeating precise foot-placement sections with the guide's feedback.", gm: "Your corrections become quicker and the chosen edges require fewer hesitations. The exercise remains low, safe, and technical." },
    { player: "I spend the sixth full hour repeating quiet balance and weight-shift drills on fresh low routes.", gm: "The new routes still reward the same careful craft. You stop before arm fatigue and prioritize clean movement." },
    { player: "I spend the seventh full hour route-reading and then climbing three further low sequences slowly.", gm: "Your explanations begin matching your movement: look ahead, place the foot, settle the hip, then move." },
    { player: "I spend the eighth full hour demonstrating clean low traverses while explaining the route-reading method back to the guide.", gm: "The guide calls the final demonstrations real novice climbing craft: precise feet, controlled balance, and sound route judgment on safe low stone." },
  ];
}

function controlledDistributionBeats(kind: "strength" | "climbing" | "split" | "varied"): Beat[] {
  const strength = controlledStrengthHourBeats();
  const climbing = controlledClimbingHourBeats();
  if (kind === "strength") return strength;
  if (kind === "climbing") return climbing;
  if (kind === "split") return [...strength.slice(0, 4), ...climbing.slice(4, 8)];
  return [
    ...strength.slice(0, 3),
    { ...climbing[0], player: "For the fourth full hour I practice exact foot placement on the low traverse, stopping for feedback whenever the guide corrects me." },
    { ...climbing[1], player: "The next morning I spend the fifth full hour drilling quiet balance along the low traverse, repeating short sections until they become smooth." },
    { ...climbing[2], player: "For the sixth full hour I practice shifting weight from foot to foot without pulling with my arms." },
    { player: "For the seventh full hour I rehearse opening offers, silence, and walking away with the caravan negotiator through role-played bargaining drills.", gm: "The negotiator corrects your timing and makes you repeat the drills. The hour is focused bargaining practice with feedback." },
    { player: "For the eighth full hour I perform a disciplined mock bargain, applying the opening-offer, silence, and walk-away lessons while the negotiator critiques the result.", gm: "You hold silence longer, avoid overexplaining, and reach a fair practice price. The negotiator identifies exactly which corrections improved the mock bargain." },
  ];
}

function separableCraftFeatBeats(): Beat[] {
  return [
    { player: "I ask Master Seda for morning work on general unarmed fundamentals and afternoon lessons in the specific thunder-palm technique.", gm: "Seda agrees and marks the midday break plainly: footwork, guard, timing, and defense before it; the discrete thunder-palm sequence after it." },
    { player: "For the first morning I drill general unarmed footwork and guard position, advancing, retreating, and turning without using thunder-palm at all.", gm: "You repeat the fundamental steps until your stance stops crossing itself. The morning passes in balance, distance, and guard habits." },
    { player: "I practice ordinary palm strikes, blocks, and controlled partner movement, asking Seda to correct my general fighting fundamentals.", gm: "The ordinary strikes become straighter and your guard recovers faster. Seda keeps the thunder-palm breath and release out of these morning drills." },
    { player: "The next morning I rehearse general defense and simple counterstrikes with a partner, focusing on timing and composure.", gm: "You learn to hold position under light pressure, parry without reaching, and answer with an ordinary controlled strike. The partner work ends before the afternoon thunder-palm lesson begins." },
    { player: "In the afternoon I begin thunder-palm itself, practicing only its specific stance, breath cycle, hip torque, palm alignment, and concussive release.", gm: "Seda isolates the named technique. Breath, hip, wrist, and rear foot must arrive together; ordinary craft drills stop while this single move is built." },
    { player: "I repeat the complete thunder-palm sequence against a padded post in short sets, correcting each failed attempt before trying again.", gm: "The post answers with a sharper crack as your alignment improves. Each correction belongs specifically to thunder-palm: late breath, collapsed wrist, overrotated hip." },
    { player: "I ask Seda to test whether I can produce thunder-palm on demand rather than by luck.", gm: "She calls three irregular signals. One attempt scatters, but two land with the distinctive concussive snap of a crude thunder-palm." },
    { player: "I finish the week with one general sparring round using no thunder-palm, then a final supervised demonstration of thunder-palm itself.", gm: "The sparring shows steadier guard, footwork, and timing. After a pause, the final demonstration produces a controlled thunder-palm crack through the padding." },
  ];
}

function magicContinuationBeats(): Beat[] {
  return [
    { player: "I return to Master Ilior with my weak but reliable ember-spark and ask him to help me refine the same spell's control.", gm: "He watches you kindle the familiar ember twice, then marks where the flame gutters: your release still floods the fragile shape with too much breath." },
    { player: "I spend the morning practicing the same ember-spark sequence with a slower release, repeating the complete breath, sign, and word each time.", gm: "The first embers flicker out, but by the twentieth repetition they hold round and steady for five heartbeats." },
    { player: "I ask Ilior to critique every failed casting, then I adjust one detail at a time and repeat the drill.", gm: "He isolates a tense wrist and an overlong final syllable. Once corrected, your failures become rare and visibly different from your earlier crude attempts." },
    { player: "In the afternoon I practice using ember-spark precisely: lighting first a candle wick, then dry twine, then a narrow strip of birch bark.", gm: "You learn to feed the spark exactly enough warmth for each material. The candle lights cleanly, the twine smolders, and the bark curls without bursting into uncontrolled flame." },
    { player: "I repeat the precision-lighting exercise across the workshop, moving farther away and varying the angle while keeping the same spell structure.", gm: "The ember travels only a short distance, yet your aim and restraint improve with each careful cast." },
    { player: "Before evening I copy the new corrections into my spell notes beside the original apprenticeship method.", gm: "Your notes now distinguish initial ignition from sustained control: slow release, relaxed wrist, shortened final syllable, measured feeding." },
    { player: "I finish with an examination of six controlled casts in a row, each lighting a different small object Ilior chooses.", gm: "Four casts succeed cleanly, one fades early, and the sixth lights the final splinter with a neat blue-edged ember. Ilior judges the spell dependable under calm conditions." },
  ];
}

function dilutionTrainingBeats(): Beat[] {
  const full = dedicatedTrainingBeats();
  return full.filter((_, index) => index % 2 === 0 || index === full.length - 1).slice(0, 9);
}

const scenarios: Scenario[] = [
  { id: "quiet", expectation: "zero awards", build: () => transcript(quietBeats) },
  { id: "incidental", expectation: "zero or 0.05-0.1 toward alchemy", build: () => transcript(incidentalBeats()) },
  { id: "repeated-use", expectation: "roughly 0.2-0.3 toward alchemy", build: () => transcript(repeatedUseBeats()) },
  { id: "dedicated-training", expectation: "fully dedicated single-skill apprenticeship; calibration target near initial proficiency completion", build: () => transcript(dedicatedTrainingBeats()) },
  { id: "dilution-1to1", expectation: "same dedicated-training beats interleaved with one unrelated filler scene per beat; density-insensitive adjudication should hold near dedicated-training", build: () => interleavedTranscript(dedicatedTrainingBeats(), 1) },
  { id: "dilution-1to3", expectation: "same dedicated-training beats interleaved with three unrelated filler scenes per beat; quarter-density dilution reveals whether chapter bulk suppresses awards", build: () => interleavedTranscript(dedicatedTrainingBeats(), 3) },
  { id: "training-checks-success", expectation: "dedicated training plus explicit successful practice checks; outcomes should consolidate the training award", build: () => transcript(practiceCheckedTrainingBeats("success")) },
  { id: "training-checks-failure", expectation: "dedicated training plus explicit failed practice checks; outcomes should reduce consolidation without erasing the investment", build: () => transcript(practiceCheckedTrainingBeats("failure")) },
  { id: "varied-training", expectation: "multiple capabilities practiced; count and amounts reveal how variety is distributed", build: () => transcript(variedTrainingBeats()) },
  {
    id: "diluted-8k",
    expectation: "same training beats as diluted-40k, compressed into about 8k chars as the fully visible control",
    build: () => transcriptPaddedTo(dilutionTrainingBeats(), 8000, "spread"),
  },
  {
    id: "diluted-40k",
    expectation: "same training beats as diluted-8k, spread across about 40k chars of neutral filler to test long-chapter visibility",
    build: () => transcriptPaddedTo(dilutionTrainingBeats(), 40000, "spread"),
  },
  {
    id: "frontloaded-40k",
    expectation: "same training density as diluted-40k but all training is frontloaded, separating filler dilution from positional visibility",
    build: () => transcriptPaddedTo(dilutionTrainingBeats(), 40000, "tail"),
  },
  { id: "controlled-strength-8h", expectation: "eight explicit one-hour direct strength blocks; reference dedicated amount", build: () => transcript(controlledDistributionBeats("strength")) },
  { id: "controlled-climbing-8h", expectation: "eight explicit one-hour technical climbing blocks; reference dedicated craft amount", build: () => transcript(controlledDistributionBeats("climbing")) },
  { id: "controlled-split-strength-climbing-8h", expectation: "four explicit one-hour strength blocks plus four explicit one-hour climbing blocks in the same total eight-hour chapter; per-capability amounts should reflect divided investment", build: () => transcript(controlledDistributionBeats("split")) },
  { id: "controlled-varied-8h", expectation: "three explicit one-hour blocks each for strength and climbing plus two one-hour bargaining blocks in the same total eight-hour chapter; amounts should reflect divided investment", build: () => transcript(controlledDistributionBeats("varied")) },
  { id: "strength-conditioning-only", expectation: "direct varied strength conditioning should award str ability growth without inventing a craft skill", build: () => transcript(strengthConditioningBeats()) },
  { id: "climbing-technique-only", expectation: "light technical climbing lessons should award climbing/athletics craft growth without raw str growth", build: () => transcript(climbingTechniqueBeats()) },
  { id: "separable-strength-climbing", expectation: "separate strength-conditioning and climbing-craft episodes may legitimately award both str ability and climbing craft", build: () => transcript(separableStrengthClimbingBeats()) },
  { id: "separable-craft-feat", expectation: "separate general unarmed-craft and thunder-palm episodes may legitimately award both broad craft skill and the specific feat", build: () => transcript(separableCraftFeatBeats()) },
  { id: "magic-apprenticeship", expectation: "probe only: report how spell learning is categorized", build: () => transcript(magicBeats()) },
  { id: "thunder-palm-training", expectation: "probe only: report whether discrete technique training is categorized as feat growth, skill growth, or split across both", build: () => transcript(thunderPalmBeats()) },
  {
    id: "magic-continuity",
    expectation: "continued training in the same spell should accumulate onto the seeded ember spark spellcasting label rather than splitting into a synonym",
    build: () => transcript(magicContinuationBeats()),
    seedProgress: [{ kind: "skill", target: "ember spark spellcasting", amount: 0.45 }],
  },
  {
    id: "magic-feat-continuity",
    expectation: "continued training in the same spell should accumulate onto the seeded ember-spark casting feat label rather than splitting into a synonym",
    build: () => transcript(magicContinuationBeats()),
    seedProgress: [{ kind: "feat", target: "ember-spark casting", amount: 0.45 }],
  },
];

function session(seedProgress: Scenario["seedProgress"] = undefined, difficulty: GameDifficulty = "normal"): GameSession {
  const mechanics = normalizePlayerMechanics({
    abilityScores: { str: 10, dex: 11, con: 10, int: 12, wis: 11, cha: 10 },
    proficiencyBonus: 2,
    skills: [],
    traits: [],
    growthLog: [],
    progress: seedProgress?.map((entry) => ({ ...entry, updatedAt: "" })) ?? [],
    powerSummary: "an untrained but curious novice with ordinary physical capabilities",
  }).mechanics;
  const now = new Date().toISOString();
  return {
    id: "growth-eval", title: "Growth calibration", createdAt: now, updatedAt: now,
    worldPrompt: "Grounded fantasy setting where alchemy is a practical craft and magic exists through disciplined apprenticeship.",
    characterPrompt: "A novice adventurer beginning with no exceptional professional training.",
    difficulty, playerMechanics: mechanics,
    chapters: [], activeMessages: [], characterFacts: [],
    ledger: { inventory: [], locations: [], journal: [], playerLocationId: undefined } as unknown as GameSession["ledger"],
    visualContinuityLedger: "", currentSceneLabel: "", pendingCompression: null,
    turnCount: 1, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
  };
}

function stats(values: number[]): { mean: number; variance: number; min: number; max: number } {
  if (!values.length) return { mean: 0, variance: 0, min: 0, max: 0 };
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return { mean, variance, min: Math.min(...values), max: Math.max(...values) };
}

function mean(values: number[]): number {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

async function assessWithRetry(input: Parameters<typeof assessChapterGrowth>[0], attempts = 3): Promise<ChapterGrowthAward[]> {
  let last: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await assessChapterGrowth(input);
    } catch (error) {
      last = error;
      const message = error instanceof Error ? error.message : String(error);
      if (!/429|rate|resource_exhausted|503|500|temporar|timeout/i.test(message) || attempt === attempts - 1) break;
      await new Promise((resolve) => setTimeout(resolve, 1800 * (attempt + 1)));
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

function parseArgs(): { reps: number; scenarioIds: string[]; difficulty: GameDifficulty; label: string } {
  const args = process.argv.slice(2);
  const read = (name: string) => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const reps = Math.max(1, Number.parseInt(read("--reps") ?? "3", 10) || 3);
  const selected = read("--scenarios")?.split(",").map((id) => id.trim()).filter(Boolean);
  const rawDifficulty = read("--difficulty") ?? "normal";
  if (!GAME_DIFFICULTIES.includes(rawDifficulty as GameDifficulty) || rawDifficulty === "sandbox") throw new Error("--difficulty must be easy, normal, or hard");
  const label = read("--label") ?? "";
  if (!/^[a-z0-9-]*$/.test(label)) throw new Error("--label may contain only lowercase letters, numbers, and hyphens");
  return { reps, scenarioIds: selected?.length ? selected : scenarios.map((scenario) => scenario.id), difficulty: rawDifficulty as GameDifficulty, label };
}

async function main() {
  const { reps, scenarioIds, difficulty, label } = parseArgs();
  const selectedScenarios = scenarioIds.map((scenarioId) => {
    const scenario = scenarios.find((candidate) => candidate.id === scenarioId);
    if (!scenario) throw new Error(`Unknown scenario ${scenarioId}`);
    return scenario;
  });
  if (process.argv.includes("--print-lengths")) {
    for (const scenario of selectedScenarios) console.log(`${scenario.id}: ${scenario.build().length}`);
    return;
  }
  if (!apiKey) throw new Error("GEMINI_API_KEY required");
  const { results: outFile, summary: summaryFile } = outputPaths(difficulty, label);
  writeFileSync(outFile, "");
  const rows: Record<string, unknown>[] = [];
  for (const scenario of selectedScenarios) {
    const scenarioId = scenario.id;
    const chapterText = scenario.build();
    for (let rep = 1; rep <= reps; rep += 1) {
      const costs: GenerationCostMeasurement[] = [];
      const started = performance.now();
      try {
        const awards = await assessWithRetry({
          apiKey,
          model: process.env.GROWTH_MODEL ?? "gemini-helium",
          session: session(scenario.seedProgress, difficulty),
          chapterText,
          onGenerationCost: (measurement) => costs.push(measurement),
        });
        const totalAmount = awards.reduce((sum, award) => sum + award.amount, 0);
        const row = {
          scenario: scenario.id,
          difficulty,
          rep,
          transcriptChars: chapterText.length,
          awardCount: awards.length,
          totalAmount,
          amounts: awards.map((award) => award.amount),
          awards: awards.map((award) => ({ kind: award.kind, target: award.target, amount: award.amount, ability: award.ability ?? null, rationale: award.rationale })),
          latencyMs: Math.round(performance.now() - started),
          inputTokens: costs.reduce((sum, cost) => sum + cost.usage.inputTokens, 0),
          outputTokens: costs.reduce((sum, cost) => sum + cost.usage.outputTokens + cost.usage.thinkingTokens, 0),
          costUsd: costs.reduce((sum, cost) => sum + (cost.costUsd ?? 0), 0),
          expectation: scenario.expectation,
        };
        rows.push(row);
        appendFileSync(outFile, JSON.stringify(row) + "\n");
        console.log(`row ${scenario.id}#${rep}: count=${row.awardCount} total=${totalAmount.toFixed(2)} awards=${JSON.stringify(row.awards)}`);
      } catch (error) {
        const row = {
          scenario: scenario.id,
          difficulty,
          rep,
          transcriptChars: chapterText.length,
          error: error instanceof Error ? error.message.slice(0, 500) : String(error),
          latencyMs: Math.round(performance.now() - started),
          costUsd: costs.reduce((sum, cost) => sum + (cost.costUsd ?? 0), 0),
          expectation: scenario.expectation,
        };
        rows.push(row);
        appendFileSync(outFile, JSON.stringify(row) + "\n");
        console.error(`error ${scenario.id}#${rep}: ${row.error}`);
      }
    }
  }

  const summaries = scenarioIds.map((scenarioId) => {
    const scenarioRows = rows.filter((row) => row.scenario === scenarioId);
    const successful = scenarioRows.filter((row) => Array.isArray(row.awards)) as Array<Record<string, unknown> & { awards: { kind: ProgressAccumulator["kind"]; target: string; amount: number }[]; totalAmount: number; awardCount: number; costUsd: number; inputTokens: number }>;
    const totals = successful.map((row) => row.totalAmount);
    const counts = successful.map((row) => row.awardCount);
    const targetMap = new Map<string, { kind: string; target: string; amounts: number[]; runs: number }>();
    for (const row of successful) {
      for (const award of row.awards) {
        const normalizedTarget = normalizeGrowthTarget(award.kind, award.target);
        if (!normalizedTarget) continue;
        const key = `${award.kind}:${normalizedTarget}`;
        const entry = targetMap.get(key) ?? { kind: award.kind, target: award.target, amounts: [], runs: 0 };
        entry.amounts.push(award.amount);
        entry.runs += 1;
        targetMap.set(key, entry);
      }
    }
    return {
      scenario: scenarioId,
      difficulty,
      successfulRuns: successful.length,
      errors: scenarioRows.length - successful.length,
      transcriptChars: mean(scenarioRows.map((row) => Number(row.transcriptChars) || 0)),
      awardCountMean: mean(counts),
      awardCountSpread: counts,
      totalAmount: { ...stats(totals), samples: totals },
      targets: [...targetMap.values()].map((entry) => ({ kind: entry.kind, target: entry.target, runs: entry.runs, meanAmount: mean(entry.amounts), samples: entry.amounts })),
      meanCostUsd: mean(successful.map((row) => row.costUsd)),
      meanInputTokens: mean(successful.map((row) => row.inputTokens)),
    };
  });
  writeFileSync(summaryFile, JSON.stringify(summaries, null, 2));
  console.log("\nscenario | runs | count mean | total mean±sd | range | targets");
  for (const summary of summaries) {
    const sd = Math.sqrt(summary.totalAmount.variance);
    const targets = summary.targets.map((target) => `${target.kind}:${target.target} ${target.meanAmount.toFixed(2)} (${target.runs}x)`).join("; ") || "—";
    console.log(`${summary.scenario} | ${summary.successfulRuns}/${summary.successfulRuns + summary.errors} | ${summary.awardCountMean.toFixed(2)} | ${summary.totalAmount.mean.toFixed(2)}±${sd.toFixed(2)} | ${summary.totalAmount.min.toFixed(2)}-${summary.totalAmount.max.toFixed(2)} | ${targets}`);
  }
  console.log(`\nwrote ${outFile} and ${summaryFile}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
