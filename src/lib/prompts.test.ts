import { describe, expect, it } from "vitest";
import { DIALOGUE_SYSTEM_PROMPT, DICE_GATE_INSTRUCTIONS, WORLD_SIMULATION_SYSTEM_PROMPT, buildDialogueContext, buildDicePlanningPrompt, buildNarrationContext, chapterDecisionContext, withPlayerWords } from "./prompts";
import { createEmptyCampaignLedger, type GameSession, type JournalEntry } from "./types";

function journal(partial: Partial<JournalEntry> & Pick<JournalEntry, "id" | "text" | "turnNumber" | "importance">): JournalEntry {
  return {
    kind: "event", provenance: "observed", actorIds: [], witnessIds: [], informedIds: [],
    tags: [], aboutEntryIds: [], status: "active", supersedes: [], createdAt: "", ...partial,
  };
}

function fixture(): GameSession {
  return {
    id: "s", title: "Fog", createdAt: "", updatedAt: "", worldPrompt: "Harbor", characterPrompt: "Courier", difficulty: "normal",
    chapters: [], activeMessages: [], visualContinuityLedger: "", currentSceneLabel: "The blue door", pendingCompression: null,
    turnCount: 20, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
    characterFacts: [
      { id: "pc", name: "Courier", isPlayer: true, knownFacts: [], ignorantOf: [], presentInScene: true, locationId: "loc_door" },
      { id: "mara", name: "Mara Vale", knownFacts: [], ignorantOf: [], presentInScene: true, locationId: "loc_door" },
      { id: "sal", name: "Sal", knownFacts: [], ignorantOf: [], presentInScene: false, locationId: "loc_market" },
    ],
    ledger: {
      ...createEmptyCampaignLedger(),
      locations: [
        { id: "loc_door", label: "Blue door", firstTurn: 1, updatedTurn: 1 },
        { id: "loc_market", label: "Market", firstTurn: 1, updatedTurn: 1 },
      ],
      playerLocationId: "loc_door",
      inventory: [
        { id: "item_key", name: "brass key", quantity: 1, holder: { type: "player" }, firstTurn: 1, updatedTurn: 1 },
        { id: "item_broom", name: "broom", quantity: 1, holder: { type: "location", locationId: "loc_market" }, firstTurn: 1, updatedTurn: 1 },
      ],
      journal: [
        journal({ id: "joke", kind: "joke", text: "Mara and Courier coined the spoon of destiny joke.", turnNumber: 2, importance: 4, witnessIds: ["pc", "mara"], tags: ["spoon", "internal joke"] }),
        journal({ id: "whisper", kind: "dialogue", text: "Courier whispered the door code beside the blue door.", turnNumber: 18, importance: 4, witnessIds: ["pc"], locationId: "loc_door", tags: ["door code"] }),
        journal({ id: "rumor", text: "Sal claimed the magistrate is a ghost.", turnNumber: 10, importance: 3, provenance: "rumor", actorIds: ["sal"], informedIds: ["pc"], tags: ["magistrate"] }),
        journal({ id: "offscreen", text: "The magistrate secretly left the city.", turnNumber: 12, importance: 4, provenance: "world", actorIds: [], witnessIds: [], informedIds: [], tags: ["magistrate"] }),
      ],
    },
  };
}

it("keeps the dialogue action-format instruction exact", () => {
  expect(DIALOGUE_SYSTEM_PROMPT).toContain("ACTIONS: narration, sounds and gestures inside a line go in their own sentences wrapped in single asterisks, like *She glances at the stairs.*; the words after the speaker's name are only what they say aloud.");
});

it("writes NPC thoughts in most turns where a present NPC has something at stake", () => {
  expect(WORLD_SIMULATION_SYSTEM_PROMPT).toContain("Write one in most turns where an NPC who matters reacts to the player character or to what is happening around them: when someone who matters to them does something that touches them, when a choice costs them something, or when a memory or a voice from their past presses in. Skip it only when no NPC present has anything at stake in the moment. A turn has at most two.");
});

it("voices the player's dialogue intent in third person with their name", () => {
  expect(DIALOGUE_SYSTEM_PROMPT).toContain(`Begin every response with one 'YOU:' line voicing the player's intent in third person with the player character's name, never 'I' or 'you': their actual spoken words in quotes or a brief visible action, faithfully translated, such as 'YOU: Harry tells her, "It should hold for an hour at least."'`);
});

it("allows participants to voice one private thought during dialogue", () => {
  expect(DIALOGUE_SYSTEM_PROMPT).toContain('THOUGHTS: like a film or anime that lets us hear a character think, you may put a participant\'s private thought in hidden tags right after the line where it happens: <thought character="Exact name">Their inner voice, in the first person.</thought> Write one in most exchanges where a participant who matters reacts to what the player character says or does: when it touches them, costs them something, or stirs a memory. At most one per exchange. A thought may hold what they would never say aloud; their spoken lines still follow the knowledge gate. Suggested actions draw only on what the player character has seen and heard, never on a thought.');
});

it("encourages small social impacts for memories of player-character interactions", async () => {
  const { buildLedgerExtractionPrompt } = await import("./prompts");
  const prompt = buildLedgerExtractionPrompt(fixture(), "Mara offers the player a hand.", "I thank Mara.");
  expect(prompt).toContain("Scale: 0.01–0.05 for routine moments such as walking beside them, small talk, a greeting or goodnight, or another step of something already credited; up to 0.1 for ordinary help, thanks or apology; 0.1–0.5 only for a very meaningful act, sized by what it costs or risks; physical contact and closeness (a steadying hand, sharing a cloak, an embrace) move warmth rather than trust, 0.1–0.5 in proportion to its intimacy when first offered; one character's total across a scene passes 1 only for a heroic or deeply intimate act, and ±2 is the ceiling for a single defining act;");
  expect(prompt).toContain("hostility is never positive merely for being honest; losses follow the same ladder: a curt word or a small broken promise −0.01 to −0.1, rudeness or a wounding remark −0.1 to −0.3, public humiliation or breaking a real trust −0.3 to −0.8, and past −1 only for a defining betrayal such as selling their secret or abandoning them to harm;");
  expect(prompt).toContain("Most memories where the player speaks to, helps, protects, shields, refuses, deceives, thanks or apologizes to a character shift that character's feelings at least a little, so give them socialImpact, even if only 0.01–0.05.");
  expect(prompt).toContain("Credit an ongoing act in full once: each further step of the same escort, shelter or shared cover gets at most 0.05 unless it costs, risks or reveals something new to the target; shielding them from a new danger is a new act, sized in full.");
  expect(prompt).toContain("use empty targets when no relational shift.");
  expect(prompt).toContain("Size it against where the target already stands (their playerRelationship tier): the closer they already are, the less routine courtesy moves them — a greeting, small talk or another step together adds 0 or 0.01 at tier 2 and above — while a thoughtful, personal gesture (a flower, a remembered detail, a gift chosen for them) still lands at its full value at any tier.");
  expect(prompt).toContain("socialImpact:{targets:[{id,trust?,warmth?,respectFear?}]");
  expect(prompt).not.toContain("socialImpact?:");
});

it("gives detailed NPCs their current relationship tier in extraction state, but not the player", async () => {
  const { buildLedgerExtractionPrompt } = await import("./prompts");
  const prompt = buildLedgerExtractionPrompt(fixture(), "Mara offers the player a flower.", "I give Mara a flower.");
  const heading = "## Current Canonical Ledger\n";
  const start = prompt.indexOf(heading) + heading.length;
  const end = prompt.indexOf("\n\n## Latest Player Input\n", start);
  const state = JSON.parse(prompt.slice(start, end)) as {
    characters: Array<{ id: string; playerRelationship?: string }>;
  };
  const mara = state.characters.find(({ id }) => id === "mara");
  const player = state.characters.find(({ id }) => id === "pc");
  const sal = state.characters.find(({ id }) => id === "sal");
  expect(mara?.playerRelationship).toContain("tier");
  expect(player).not.toHaveProperty("playerRelationship");
  expect(sal).not.toHaveProperty("playerRelationship");
});

it("keeps companions together under shared cover and checks whether they stay unnoticed", () => {
  const companionRule = "Companions who have been moving with the player character, especially under shared cover such as a cloak, a disguise or a spell, keep moving with them unless the player says they separate.";
  const checkRule = "When the character moves while hiding from someone who could notice them, the risk is being noticed, so the check is whether they stay unnoticed rather than whether they reach the place; a physical obstacle such as a hard climb stays its own risk. Companions sharing their cover move with them unless the player says they separate.";
  expect(WORLD_SIMULATION_SYSTEM_PROMPT).toContain(companionRule);
  expect(DICE_GATE_INSTRUCTIONS.requires_check).toContain(checkRule);
  expect(buildDicePlanningPrompt(fixture(), "I move unseen toward the stairs.", { secret: false, savingThrow: false, passive: false })).toContain(checkRule);
});

describe("narration ledger context", () => {
  it("always includes player inventory and current location hard constraints", () => {
    const prompt = buildNarrationContext(fixture(), "I look at the sky.", false);
    expect(prompt).toContain("brass key");
    expect(prompt).toContain("Blue door");
    expect(prompt).not.toContain("broom");
  });

  it("puts narration voice before compressed chapters and per-turn ledger context", () => {
    const session = fixture();
    session.worldFitNote = "A courier's coat would draw attention here.";
    const prompt = buildNarrationContext(session, "I look at the sky.", false);
    const positions = [
      prompt.indexOf("## World Settings"),
      prompt.indexOf("## Character Setup"),
      prompt.indexOf("## Character World-fit Caution"),
      prompt.indexOf("VOICE:"),
      prompt.indexOf("## Permanent Compressed Chapters"),
      prompt.indexOf("## Canonical Ledger Hard State"),
    ];
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((left, right) => left - right));

    const dialogueContext = buildDialogueContext(session, "I ask Mara to wait.", { participantIds: ["mara"] });
    const dialoguePrompt = `${DIALOGUE_SYSTEM_PROMPT}\n\n${dialogueContext}`;
    expect(dialoguePrompt.indexOf("VOICE:")).toBeLessThan(dialoguePrompt.indexOf("## Conversation so far"));
  });

  it("retrieves an old internal joke with its participants as factual signposts for GM judgment", () => {
    const prompt = buildNarrationContext(fixture(), "I mention the spoon of destiny.", false);
    expect(prompt).toContain("spoon of destiny joke");
    // no algebraic accessibility partitions — the memoryIndex carries participant ids as
    // evidence and the GM judges who knows what
    expect(prompt).not.toContain("accessibleMemories");
    expect(prompt).toContain("You are the judge of what each character knows");
    const jokeIdx = prompt.indexOf("spoon of destiny joke");
    expect(prompt.slice(Math.max(0, jokeIdx - 400), jokeIdx + 400)).toContain("witnessIds");
  });

  it("carries the no-leak judgment instruction for characters who could not know a secret", () => {
    const prompt = buildNarrationContext(fixture(), "I use the door code.", false);
    expect(prompt).toContain("whispered the door code");
    expect(prompt).toContain("secrets must not leak through characters who cannot know them");
  });

  it("labels rumor separately from objective GM-only world truth", () => {
    const prompt = buildNarrationContext(fixture(), "What does the magistrate want?", false);
    expect(prompt).toContain('"provenance":"rumor"');
    expect(prompt).toContain("Testimony and rumor entries are claims, not verified facts");
    expect(prompt).toContain("The magistrate secretly left the city");
  });
});

describe("GM transcript context", () => {
  it("removes vector footers from the chapter and missed-message transcripts", () => {
    const session = fixture();
    const message = (id: string, turnNumber: number, prose: string) => ({
      id, role: "gm" as const, turnNumber,
      rawText: `<gm_tick>private plan</gm_tick>${prose}\n---\nPOSSIBLE VECTORS:\n1. Courier checks the map`,
      prose, dialogue: true, createdAt: "",
    });
    session.activeMessages = [
      message("opening", 1, "Mara opens the gate."),
      message("price", 2, "Mara says “Ninety gold.”"),
    ];
    session.activeDialogue = {
      participantIds: ["mara"], startedAtTurn: 1, volatility: "calm", exchangesSinceExtraction: 0,
      absences: { mara: [{ after: "opening", until: "price" }] },
    };

    const prompt = buildNarrationContext(session, "I agree.", false);
    expect(prompt).toContain("## Active Chapter Transcript");
    expect(prompt).toContain("<gm_tick>private plan</gm_tick>Mara opens the gate.");
    expect(prompt).toContain("## Said while someone was away");
    expect(prompt).toContain("Mara says “Ninety gold.”");
    expect(prompt).not.toContain("POSSIBLE VECTORS");
  });

  it("removes vector footers from the conversation transcript", () => {
    const session = fixture();
    session.activeMessages = [{
      id: "exchange", role: "gm", turnNumber: 1, dialogue: true,
      rawText: "Mara says “Ninety gold.”\n---\nPOSSIBLE VECTORS:\n1. Courier pays",
      prose: "Mara says “Ninety gold.”", createdAt: "",
    }];

    const prompt = buildDialogueContext(session, "I ask why.", { participantIds: ["mara"] });
    expect(prompt).toContain("Mara says “Ninety gold.”");
    expect(prompt).not.toContain("POSSIBLE VECTORS");
  });

  it("places normalized, deduplicated suggestions from the last two GM turns after both transcripts", () => {
    const gm = (id: string, turnNumber: number, vectors: string[]) => ({
      id, role: "gm" as const, turnNumber, dialogue: true, vectors,
      rawText: `${id} happened.`, prose: `${id} happened.`, createdAt: "",
    });
    const session = fixture();
    session.activeMessages = [
      gm("old", 1, ["Mara leaves"]),
      gm("recent-one", 2, ["Mara opens the gate", "Mara draws her wand and fires at Carrow"]),
      { ...gm("recent-two", 3, ["Mara draws her wand", "Mara hides", "Mara opens the gate"]), vectorKinds: [null, "talk", "danger"] },
    ];
    const expected = [
      "## Suggestions Already Offered",
      "The player saw these suggestions on the last two turns:",
      "- Mara opens the gate",
      "- Mara draws her wand",
      "- Mara hides",
      "Do not offer any of them again, or the same action in other words, unless this turn gave a new reason for it.",
    ].join("\n");
    const narration = buildNarrationContext(session, "I ask Mara to wait.", false);
    const dialogue = buildDialogueContext(session, "I ask Mara to wait.", { participantIds: ["mara"] });

    expect(narration).toContain(expected);
    expect(narration).not.toContain("[talk]");
    expect(narration).not.toContain("[danger]");
    expect(narration.indexOf("## Suggestions Already Offered")).toBeGreaterThan(narration.indexOf("## Active Chapter Transcript"));
    expect(narration).not.toContain("- Mara leaves");
    expect(dialogue).toContain(expected);
    expect(dialogue.indexOf("## Suggestions Already Offered")).toBeGreaterThan(dialogue.indexOf("## Conversation so far"));
    expect(dialogue).not.toContain("- Mara leaves");
  });

  it("omits recent suggestions when no GM message has vectors", () => {
    const session = fixture();
    session.activeMessages = [
      { id: "one", role: "gm", turnNumber: 1, rawText: "One.", prose: "One.", createdAt: "" },
      { id: "two", role: "gm", turnNumber: 2, dialogue: true, rawText: "Two.", prose: "Two.", createdAt: "" },
    ];

    expect(buildNarrationContext(session, "I wait.", false)).not.toContain("## Suggestions Already Offered");
    expect(buildDialogueContext(session, "I wait.", { participantIds: ["mara"] })).not.toContain("## Suggestions Already Offered");
  });

  it("keeps suggestions from two vector-bearing turns across a vector-free closing beat", () => {
    const gm = (id: string, turnNumber: number, vectors: string[]) => ({
      id, role: "gm" as const, turnNumber, vectors,
      rawText: `${id} happened.`, prose: `${id} happened.`, createdAt: "",
    });
    const session = fixture();
    session.activeMessages = [
      gm("turn-one", 1, ["Mara opens the gate"]),
      gm("turn-two", 2, ["Mara hides"]),
      { id: "closing-beat", role: "gm", turnNumber: 2, rawText: "Mara leaves the room.", prose: "Mara leaves the room.", createdAt: "" },
    ];

    const prompt = buildNarrationContext(session, "I wait.", false);
    expect(prompt).toContain([
      "## Suggestions Already Offered",
      "The player saw these suggestions on the last two turns:",
      "- Mara opens the gate",
      "- Mara hides",
      "Do not offer any of them again, or the same action in other words, unless this turn gave a new reason for it.",
    ].join("\n"));
  });
});


it("requires verbatim recall of exact remembered phrases without leaking them to unaware characters", () => {
  const prompt = buildNarrationContext(fixture(), "I mention the spoon of destiny.", false);
  expect(prompt).toContain("include that exact wording verbatim at least once");
  expect(prompt).toContain("never substitute a vague allusion or paraphrase");
  expect(prompt).toContain("state the exact item names and quantities in natural phrasing");
});


it("feeds the complete chapter text to growth adjudication", async () => {
  const { buildChapterGrowthPrompt } = await import("./prompts");
  const chapterText = `CHAPTER_START ${"travel narrative with training interspersed ".repeat(1200)} CHAPTER_END_BEYOND_OLD_CAP`;
  const prompt = buildChapterGrowthPrompt(fixture(), chapterText);
  expect(prompt).toContain("CHAPTER_START");
  expect(prompt).toContain("CHAPTER_END_BEYOND_OLD_CAP");
  expect(prompt).toContain(chapterText);
});

it("keeps extraction input compact instead of resending the whole chapter transcript", async () => {
  const { buildLedgerExtractionPrompt } = await import("./prompts");
  const session = fixture();
  session.activeMessages = [
    { id: "old", role: "gm", turnNumber: 1, rawText: "An old smuggler cipher must not be repeated.", prose: "An old smuggler cipher must not be repeated.", createdAt: "" },
    { id: "new", role: "gm", turnNumber: 2, rawText: "Mara hands over the brass key.", prose: "Mara hands over the brass key.", createdAt: "" },
  ];
  const prompt = buildLedgerExtractionPrompt(session, "Mara hands over the brass key.", "I accept it");
  expect(prompt).toContain("Mara hands over the brass key.");
  expect(prompt).toContain("Current Canonical Ledger");
  expect(prompt).toContain('A character the story has not named yet gets a lowercase description as their name, such as "the chandler" or "the hooded woman", never a job or title written as if it were a name. When the story reveals their name, update that same character\'s name instead of adding a new character.');
  expect(prompt).not.toContain("old smuggler cipher");
  // budget covers ledger instructions + schema + fixture state incl. the social-impact classification contract; agenda fields added ~150 chars of schema
  // raised 10500 → 11200 for the social-impact contract → 11500 for the inventory
  // state/new-money/coinage rules — each sentence there pins a failure observed in live play
  // → 12100 for contextual magnitude judgment guidance + socialImpact visibility in the
  // journal slice — the model cannot judge repetition against history it cannot see
  // → 12250 so a recorded death lasts until its cause of return is named
  // → 12400 so the two sides of a bargain are recorded together (tradeId)
  // → 14617 for slower relationship pacing and the loss-impact ladder
  expect(prompt.length).toBeLessThan(14617);
});

it("leaves starting relationships to the dedicated inference call", async () => {
  const { buildLedgerExtractionPrompt } = await import("./prompts");
  const session = fixture();
  expect(buildLedgerExtractionPrompt(session, "Ari meets Mara.", "I enter the tavern."))
    .not.toContain("Opening turn: for each named character");
});


it("keeps the opening goal and recent aftermath in chapter decision context", async () => {
  const session = fixture();
  session.activeMessages = [
    { id: "p1", role: "player", turnNumber: 1, rawText: "I carry the sealed token east.", prose: "I carry the sealed token east.", createdAt: "" },
    { id: "g1", role: "gm", turnNumber: 1, rawText: "<gm_tick>private</gm_tick>The road stretches on.", prose: "", createdAt: "" },
    { id: "p2", role: "player", turnNumber: 2, rawText: "I continue.", prose: "I continue.", createdAt: "" },
  ];
  expect(chapterDecisionContext(session, 10, 20)).toContain("[...middle of active chapter omitted");
  const compact = chapterDecisionContext({ ...session, activeMessages: session.activeMessages.slice(0, 2) });
  expect(compact).toContain("turn 1 player: I carry the sealed token east.");
  expect(compact).toContain("turn 1 gm: The road stretches on.");
  expect(compact).not.toContain("gm_tick");
});

it("keeps canonical inventory and durable memories available to chapter compression", async () => {
  const { buildChapterCompressionPrompt } = await import("./prompts");
  const session = fixture();
  session.activeMessages = [{ id: "new", role: "gm", turnNumber: 20, rawText: "Courier opens the blue door.", prose: "Courier opens the blue door.", createdAt: "" }];
  const prompt = buildChapterCompressionPrompt(session);
  expect(prompt).toContain("Canonical Ledger Hard State");
  expect(prompt).toContain("brass key");
  expect(prompt).toContain("Retrieved Journal Memories");
});


it("prioritizes carried inventory over unrelated stored items when the prompt budget is capped", () => {
  const session = fixture();
  session.ledger.inventory = [
    ...Array.from({ length: 79 }, (_, index) => ({
      id: `stored_${index}`, name: `stored crate ${index}`, quantity: 1,
      holder: { type: "location" as const, locationId: "loc_market" }, firstTurn: 1, updatedTurn: 1,
    })),
    { id: "late_key", name: "late brass key", quantity: 1, holder: { type: "player" as const }, firstTurn: 1, updatedTurn: 1 },
  ];
  const prompt = buildNarrationContext(session, "I wait.", false);
  expect(prompt).toContain("late brass key");
  expect(prompt).not.toContain("stored crate 78");
});




it("never truncates player-carried inventory out of the hard-state prompt", () => {
  const session = fixture();
  session.ledger.inventory = Array.from({ length: 95 }, (_, index) => ({
    id: `carried_${index}`, name: `carried token ${index}`, quantity: 1,
    holder: { type: "player" as const }, firstTurn: 1, updatedTurn: 1,
  }));
  const prompt = buildNarrationContext(session, "I wait.", false);
  expect(prompt).toContain("carried token 0");
  expect(prompt).toContain("carried token 94");
});

it("bounds long active transcripts while preserving the latest turn context", async () => {
  const session = fixture();
  session.activeMessages = Array.from({ length: 40 }, (_, index) => ({
    id: `turn_${index}`, role: "gm" as const, turnNumber: index + 1,
    rawText: `TURN_${index} ` + "dense scene detail ".repeat(80),
    prose: `TURN_${index}`, createdAt: "",
  }));
  const prompt = buildNarrationContext(session, "I continue.", false);
  expect(prompt).toContain("older active-turn messages omitted");
  expect(prompt).toContain("TURN_39");
  expect(prompt).not.toContain("TURN_0 ");
  const transcript = prompt.slice(prompt.indexOf("## Active Chapter Transcript"), prompt.indexOf("## Player Input"));
  expect(transcript.length).toBeLessThan(21000);
});


it("keeps the full active transcript available to chapter compression", async () => {
  const { buildChapterCompressionPrompt } = await import("./prompts");
  const session = fixture();
  session.activeMessages = Array.from({ length: 40 }, (_, index) => ({
    id: `turn_${index}`, role: "gm" as const, turnNumber: index + 1,
    rawText: `TURN_${index} ` + "dense scene detail ".repeat(80),
    prose: `TURN_${index}`, createdAt: "",
  }));
  const prompt = buildChapterCompressionPrompt(session);
  expect(prompt).toContain("TURN_0 ");
  expect(prompt).toContain("TURN_39 ");
});


it("keeps long message endings intact for chapter compression", async () => {
  const { buildChapterCompressionPrompt } = await import("./prompts");
  const session = fixture();
  session.activeMessages = [{
    id: "long", role: "gm", turnNumber: 1,
    rawText: "beginning " + "middle detail ".repeat(400) + "ENDING_ONLY_DETAIL",
    prose: "long", createdAt: "",
  }];
  expect(buildChapterCompressionPrompt(session)).toContain("ENDING_ONLY_DETAIL");
});

it("makes off-screen character facts available when GM Chat asks about that character", async () => {
  const { buildGmChatPrompt } = await import("./prompts");
  const session = fixture();
  const mara = session.characterFacts.find(({ id }) => id === "mara");
  if (!mara) throw new Error("missing Mara");
  mara.presentInScene = false;
  mara.locationId = "loc_market";
  mara.knownFacts = ["Mara hides spare cipher keys under the market fountain."];
  const prompt = buildGmChatPrompt(session, "Where would Mara hide the cipher key?");
  expect(prompt).toContain("market fountain");
});


it("preserves both ends of an overlong recent message in narration context", () => {
  const session = fixture();
  session.activeMessages = [{
    id: "long", role: "gm", turnNumber: 1,
    rawText: "BEGINNING_DETAIL " + "middle detail ".repeat(400) + "ENDING_DETAIL",
    prose: "long", createdAt: "",
  }];
  const prompt = buildNarrationContext(session, "I continue.", false);
  expect(prompt).toContain("BEGINNING_DETAIL");
  expect(prompt).toContain("ENDING_DETAIL");
  expect(prompt).toContain("middle of this message truncated");
});


describe("encounter pace", () => {
  const inDanger = (ended?: true): GameSession => ({ ...fixture(), activeMessages: [{ id: "g1", role: "gm", turnNumber: 1, rawText: "x", prose: "x", createdAt: "", danger: { title: "Wolves", status: "Circling", ended } }] });

  it("reaches conversations and danger only", () => {
    expect(buildDialogueContext(fixture(), "I nod", { participantIds: [] })).toContain("## Pace");
    expect(buildNarrationContext(inDanger(), "I swing", false)).toContain("## Pace");
    expect(buildNarrationContext(fixture(), "I punch him", false, { mayStartDanger: true })).toContain("## Pace");
    for (const prompt of [
      buildNarrationContext(fixture(), "I look at the sky", false),
      buildNarrationContext(fixture(), "", true),
      buildNarrationContext(inDanger(true), "I catch my breath", false),
      WORLD_SIMULATION_SYSTEM_PROMPT, DIALOGUE_SYSTEM_PROMPT,
    ]) expect(prompt).not.toContain("## Pace");
  });
});

describe("dialogue participant context", () => {
  const participantIds = (session: GameSession, ids = ["mara", "sal"]) => {
    const prompt = buildDialogueContext(session, "I greet them.", { participantIds: ids });
    const participantsJson = prompt.split("## Participants (character cards and agendas are binding)\n")[1].split("\n")[0];
    return (JSON.parse(participantsJson) as { id: string }[]).map(({ id }) => id);
  };

  it("omits an absent speaker when another participant is present", () => {
    expect(participantIds(fixture())).toEqual(["mara"]);
  });

  it("keeps the original list when every participant is marked absent", () => {
    const session = fixture();
    session.characterFacts[1].presentInScene = false;
    expect(participantIds(session)).toEqual(["mara", "sal"]);
  });

  it("keeps a participant whose scene presence is unknown", () => {
    const session = fixture();
    delete session.characterFacts[1].presentInScene;
    expect(participantIds(session)).toEqual(["mara"]);
  });

  it("keeps a present participant despite a stale location id", () => {
    const session = fixture();
    session.characterFacts[1].locationId = "loc_market";
    expect(participantIds(session, ["mara"])).toEqual(["mara"]);
  });
});

describe("dice gate input", () => {
  it("includes world description and character capabilities so impossible-in-world actions can be refused", async () => {
    const { buildDiceGateInput } = await import("./prompts");
    const s = fixture();
    s.worldPrompt = "Gritty medieval city. No magic exists — none.";
    s.playerMechanics = {
      abilityScores: { str: 10, dex: 12, con: 10, int: 10, wis: 10, cha: 10 },
      proficiencyBonus: 2, skills: [], feats: [], growthLog: [], progress: [],
      powerSummary: "a capable but ordinary burglar",
    };
    const input = JSON.parse(buildDiceGateInput(s, "I cast a fireball."));
    expect(input.world).toContain("No magic exists");
    expect(input.characterCapabilities).toContain("ordinary burglar");
  });

  it("truncates very long world prompts to bound gate cost", async () => {
    const { buildDiceGateInput } = await import("./prompts");
    const s = fixture();
    s.worldPrompt = "x".repeat(6000);
    const input = JSON.parse(buildDiceGateInput(s, "I wait."));
    expect(input.world.length).toBeLessThanOrEqual(4000);
  });
});


describe("world mechanics in play", () => {
  it("renders selected pressures as binding canon and omits the block when none are selected", () => {
    const pressure = { id: "pressure-1", name: "Masquerade", trigger: "when vampire nature risks exposure", mechanics: "exposure brings hunters; cover-ups cost influence" };
    const withPressure = buildNarrationContext(fixture(), "I feed in the alley.", false, { systemPressures: [pressure] });
    expect(withPressure).toContain("World Mechanics In Play");
    expect(withPressure).toContain("Masquerade");
    expect(withPressure).toContain("exposure brings hunters");
    const without = buildNarrationContext(fixture(), "I feed in the alley.", false);
    expect(without).not.toContain("World Mechanics In Play");
    expect(without).not.toContain("Masquerade");
  });
});

describe("facts the GM must not lose", () => {
  it("places the exact hidden-thought instructions after speech markup", () => {
    const speechEnd = WORLD_SIMULATION_SYSTEM_PROMPT.indexOf("</SPEECH_TAGS>");
    const thoughtsStart = WORLD_SIMULATION_SYSTEM_PROMPT.indexOf("<THOUGHT_TAGS>");
    expect(thoughtsStart).toBeGreaterThan(speechEnd);
    expect(WORLD_SIMULATION_SYSTEM_PROMPT.slice(thoughtsStart, WORLD_SIMULATION_SYSTEM_PROMPT.indexOf("</THOUGHT_TAGS>") + "</THOUGHT_TAGS>".length)).toBe(`<THOUGHT_TAGS>
Like a film or anime that lets us hear a character think at a turning point, you may write an NPC's thought in hidden tags at the exact point in the prose where it happens:
<thought character="Exact name">Their inner voice, in the first person.</thought>
Write one in most turns where an NPC who matters reacts to the player character or to what is happening around them: when someone who matters to them does something that touches them, when a choice costs them something, or when a memory or a voice from their past presses in. Skip it only when no NPC present has anything at stake in the moment. A turn has at most two. A thought is one or two sentences and names what they keep from everyone: how they truly feel about the people in the scene, not only about the danger, or the pull between what they want and what they were taught or owe. It stays true to their character card, agenda and history. It names only people, places and events the story or their card has already established. Thoughts belong to the NPCs; the player character's mind belongs to the player. The player never sees these tags: the prose around them shows only what others could perceive, so the thought deepens the scene without changing what anyone in it sees or knows. Suggested actions draw only on what the player character has seen and heard, never on a thought.
</THOUGHT_TAGS>`);
  });

  it("treats a dead player's words as a wish, and a living one's as the action", () => {
    const session = fixture();
    expect(buildNarrationContext(session, "I lunge", false)).toContain("Execute only the action declared");
    session.characterFacts[0].healthState = "dead";
    const context = buildNarrationContext(session, "I lunge", false);
    expect(context).toContain("Courier is dead, so these words are a wish");
    expect(context).not.toContain("Execute only the action declared");
  });

  it("requires named single-verb world vectors and preserves the specified example", () => {
    expect(WORLD_SIMULATION_SYSTEM_PROMPT).toContain("1. [The player character's name, one verb in the present tense, and what that one action is aimed at, without scripted PC dialogue]");
    expect(WORLD_SIMULATION_SYSTEM_PROMPT).toContain("2. [Name, verb, aim]\n3. [Name, verb, aim]\n4. [Optional fourth: name, verb, aim]");
    expect(WORLD_SIMULATION_SYSTEM_PROMPT).toContain('Each vector is a single action written as the player character\'s name followed by one verb in the present tense and what it acts on, such as "Mara asks the clerk who signed the pass". Never offer alternatives joined by "or", whether actions or things, such as "stuns or disarms" or "a locking or silencing charm"; pick one. One action only: write "Mara takes the pass", never "Mara takes the pass and leaves". Each vector answers what this turn changed; a routine option such as checking a map or listening at a door appears only when this turn gave a new reason for it.');
    expect(WORLD_SIMULATION_SYSTEM_PROMPT).toContain('For the player character Mara and the player input "I show the clerk my pass":');
    expect(WORLD_SIMULATION_SYSTEM_PROMPT).toContain("1. Mara names the person who signed it\n2. Mara turns the question back on the clerk\n3. Mara takes back the pass and leaves");
  });

  it("requires named single-verb dialogue vectors", () => {
    expect(DIALOGUE_SYSTEM_PROMPT).toContain('Each is one short sentence: the player character\'s name, one verb in the present tense, and what they say, ask or offer, such as "Mara asks who paid her". Never offer alternatives joined by "or". One action only: never "Mara thanks her and asks who paid her". Make the three pull in different directions, built only from what the player character knows.');
    expect(DIALOGUE_SYSTEM_PROMPT).not.toContain("one short first-person sentence");
  });

  it("keeps a dead player character silent in a conversation", () => {
    const session = fixture();
    expect(buildDialogueContext(session, "I greet her", { participantIds: [] })).toContain("## Player intent");
    session.characterFacts[0].healthState = "dead";
    const context = buildDialogueContext(session, "I greet her", { participantIds: [] });
    expect(context).toContain("Courier is dead, so these words are a wish");
    expect(context).not.toContain("## Player intent");
  });

  it("tells story turns and dice plans what someone was away for, during the talk and after it", () => {
    const line = (id: string, prose: string) => ({ id, role: "gm" as const, turnNumber: 20, rawText: prose, prose, dialogue: true, createdAt: "" });
    const session: GameSession = { ...fixture(), activeMessages: [line("m1", "Welcome."), line("m2", "Ninety gold."), line("m3", "Sal is back.")] };
    const gate = { secret: false, savingThrow: false, passive: false };
    const missed = '[{"name":"Sal","didNotHear":["gm: Ninety gold."]}]';
    const absences = { sal: [{ after: "m1", until: "m2" }] };
    const talking: GameSession = { ...session, activeDialogue: { participantIds: ["sal"], startedAtTurn: 1, volatility: "calm", exchangesSinceExtraction: 0, absences } };
    const over: GameSession = { ...session, storyBlocks: [{ id: "b", kind: "talk", people: ["sal"], ended: true, absences }] };
    for (const state of [talking, over]) {
      expect(buildNarrationContext(state, "What was the price?", false)).toContain(missed);
      expect(buildDicePlanningPrompt(state, "What was the price?", gate)).toContain(missed);
    }
    const stillAway: GameSession = { ...over, storyBlocks: [{ ...over.storyBlocks![0], absences: { sal: [{ after: "m1" }] } }] };
    expect(buildNarrationContext(stillAway, "Go on", false)).toContain('"didNotHear":["gm: Ninety gold.","gm: Sal is back."]');
    expect(buildNarrationContext(session, "Go on", false)).not.toContain("didNotHear");
    expect(buildDicePlanningPrompt(session, "Go on", gate)).not.toContain("saidWhileAway");
  });

  it("keeps what the player typed beside its rewrite, and adds nothing when they match", () => {
    expect(withPlayerWords("Rook whispers to her.", 'I offer ninety crowns, password "marigold"')).toContain('ninety crowns, password "marigold"');
    expect(withPlayerWords("Rook whispers to her.", "I offer a distraction to help Mara escape.")).toContain(
      "Use them for exactly what is said, asked, offered or named. A reason or purpose they give shapes what the character visibly does and how, so the scene shows it. Private thoughts in them stay private, and results they claim are only what the character hopes for.",
    );
    expect(withPlayerWords("I wave.", " I wave. ")).toBe("I wave.");
    expect(withPlayerWords("I wave.")).toBe("I wave.");
  });

  it("calls for an opening while unseen and makes failures close that opening", () => {
    const prompt = buildDicePlanningPrompt(fixture(), "Stay still beneath the cloak.", {
      secret: false, savingThrow: false, passive: false,
    });
    expect(prompt).toContain("'opening': the target is helpless or already willing, or the action depends on not being noticed");
    expect(prompt).toContain("Keeping still while unseen counts exactly as much as moving while unseen.");
    expect(prompt).toContain("Being unnoticed does not help actions that need the listener's attention");
    expect(prompt.indexOf("- CHANGE:")).toBeGreaterThan(prompt.indexOf("- STAKES:"));
    expect(DICE_GATE_INSTRUCTIONS.requires_check).toContain("Using, reading or consulting something the character carries or controls is false");
    expect(DICE_GATE_INSTRUCTIONS.requires_check).toContain("Hiding, moving or handing over things when nobody who would object can see is false.");
    expect(WORLD_SIMULATION_SYSTEM_PROMPT).toContain("Every vector fits the scene as the prose leaves it: anyone it addresses is still present and reachable.");
    expect(WORLD_SIMULATION_SYSTEM_PROMPT).toContain('deceiving them is fine when the vector says it is a lie or a bluff.');
    expect(WORLD_SIMULATION_SYSTEM_PROMPT).toContain("End a vector with the tag [talk] when taking it would open a back-and-forth conversation with someone the player character is not already talking with, or with [danger] when it knowingly steps into immediate harm, such as attacking or provoking someone able to fight back. At most one tag per vector; most vectors have none.");
    expect(DIALOGUE_SYSTEM_PROMPT).toContain("End a vector with [talk] when it brings someone new into this conversation, or with [danger] when it knowingly steps into immediate harm; most vectors have none.");
  });

  it("repeats the wounds of those present beside the action, never of those elsewhere or in an opening", () => {
    const session = fixture();
    session.characterFacts[1].conditions = ["dead"];
    session.characterFacts[2].conditions = ["broken leg"];
    const bodies = buildNarrationContext(session, "I kneel", false).split("## Bodies Right Now")[1];
    expect(bodies).toContain("Mara Vale");
    expect(bodies).not.toContain("broken leg");
    expect(buildNarrationContext(session, "I kneel", true)).not.toContain("## Bodies Right Now");
    expect(buildNarrationContext(fixture(), "I kneel", false)).not.toContain("## Bodies Right Now");
  });
});

it("includes the dice-planning outcome briefs exactly once", () => {
  const prompt = buildDicePlanningPrompt(fixture(), "I climb the wall.", {
    secret: false, savingThrow: false, passive: false,
  });
  expect(prompt.split("- outcomes: write all five briefs regardless")).toHaveLength(2);
});
