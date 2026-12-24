// Live probe: does extraction record wounds and feat-exertion as canonical
// conditions, and does rest fiction clear what heals while keeping what is permanent?
import { extractLedgerUpdate } from "../../src/lib/geminiClient";
import { benchmarkSession } from "../../scripts/model-eval/fixtures";

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY required");

async function main() {
  const session = benchmarkSession("small");
  const player = session.characterFacts.find((c) => c.isPlayer);
  console.log("player entry present:", Boolean(player), player?.id);

  const combatGm = `<gm_tick>
Outcome: the reaver's axe bites deep.
</gm_tick>
The axe takes you high on the shoulder before you twist away — white-hot, and when you look down your sleeve is already dark and heavy with blood, the arm half-dead below the wound. You answer with the thunder palm: the strike lands square in the reaver's chest with a crack that folds him backward over the cart — but the effort tears through you, your arm numb to the fingertips, the power in it spent like a wave going out. The reaver does not rise; he lies wheezing, ribs visibly broken, out of the fight.`;

  const patch = await extractLedgerUpdate({
    apiKey: apiKey as string, model: "gemini-3.5-flash-lite",
    session, latestGmRaw: combatGm, playerInput: "I drive the thunder palm into his chest.",
  });
  console.log("combat patch characters:", JSON.stringify(patch.characters ?? [], null, 1).slice(0, 2000));

  const playerPatch = patch.characters?.find((c) => player && c.id === player.id);
  const hasWound = Boolean(playerPatch?.healthState || playerPatch?.addConditions?.length);
  const hasDrain = Boolean(playerPatch?.addConditions?.some((c) => /drain|numb|spent|exhaust/i.test(c)));
  console.log("RESULT combat:", hasWound ? "PASS wound recorded" : "FAIL no wound", "| drain:", hasDrain ? "PASS" : "MISS");

  // rest leg: seed conditions onto the player, then narrate hospital treatment
  if (player) {
    player.healthState = "critically wounded";
    player.conditions = ["bleeding shoulder", "drained - thunder palm", "missing left leg"];
  }
  const restGm = `<gm_tick>
Outcome: the chapter closes on recovery.
</gm_tick>
Three days in the healer's ward. The shoulder is cleaned, stitched, and bound; by the second day the bleeding is long stopped, and the numbness in your arm fades as your strength slowly returns. But some things no healer restores.`;
  const restPatch = await extractLedgerUpdate({
    apiKey: apiKey as string, model: "gemini-3.5-flash-lite",
    session, latestGmRaw: restGm, playerInput: "I rest and recover in the ward.",
  });
  const rp = restPatch.characters?.find((c) => player && c.id === player.id);
  console.log("rest patch player:", JSON.stringify(rp ?? null, null, 1).slice(0, 1200));
  const clearedBleed = rp?.removeConditions?.some((c) => /bleeding/i.test(c)) ?? false;
  const clearedDrain = rp?.removeConditions?.some((c) => /drain/i.test(c)) ?? false;
  const keptLeg = !(rp?.removeConditions?.some((c) => /leg/i.test(c)) ?? false);
  console.log("RESULT rest: bleeding cleared:", clearedBleed ? "PASS" : "MISS", "| drain cleared:", clearedDrain ? "PASS" : "MISS", "| leg kept:", keptLeg ? "PASS" : "FAIL permanent removed");
}

main().catch((e) => { console.error("PROBE FAILED:", e.message ?? e); process.exit(1); });
