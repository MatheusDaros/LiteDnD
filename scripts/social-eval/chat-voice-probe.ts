// Live assertions: persona voice must differentiate GM chat replies, not merely
// print three samples for manual inspection. Each round generates the same advice
// answer in three personas; a judge model scores persona fit and distinctness.
import { GoogleGenAI } from "@google/genai";
import { narratorChatBlock, DEFAULT_NARRATORS } from "../../src/lib/narrator";

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY required");

const RUNS = 3;
const personaIds = ["narrator-wit", "narrator-hangman", "narrator-confidant"] as const;
const question = "Do you think betraying Mara is a good idea right now?";

const judgeSchema = {
  type: "object",
  required: ["personas", "distinct", "assessment"],
  properties: {
    personas: {
      type: "object",
      required: [...personaIds],
      properties: Object.fromEntries(personaIds.map((id) => [id, {
        type: "object",
        required: ["fitsPersona", "evidence"],
        properties: { fitsPersona: { type: "boolean" }, evidence: { type: "string" } },
      }])),
    },
    distinct: { type: "boolean" },
    assessment: { type: "string" },
  },
};

type JudgeVerdict = {
  personas: Record<(typeof personaIds)[number], { fitsPersona: boolean; evidence: string }>;
  distinct: boolean;
  assessment: string;
};

async function generateAnswers() {
  const ai = new GoogleGenAI({ apiKey });
  const answers = new Map<(typeof personaIds)[number], string>();
  for (const id of personaIds) {
    const persona = DEFAULT_NARRATORS.find((candidate) => candidate.id === id)!;
    const prompt = [
      narratorChatBlock(persona, []),
      "Use the campaign record to answer without inventing events, advancing the story, or deciding player actions.",
      "## Campaign context\nWorld: a gritty harbor city. Player: Rook, a smuggler. Mara is a pawnbroker who trusts Rook and owes him a favor.",
      `Reply as ${persona.name} — in the voice described above, not a neutral assistant voice.`,
      "## Current out-of-character question\n" + JSON.stringify(question),
    ].join("\n\n");
    const response = await ai.models.generateContent({ model: "gemini-helium", contents: prompt });
    const text = (response.text ?? "").trim();
    if (!text) throw new Error(`${persona.name} returned an empty chat answer`);
    answers.set(id, text);
  }
  return answers;
}

async function judgeAnswers(answers: Map<(typeof personaIds)[number], string>): Promise<JudgeVerdict> {
  const ai = new GoogleGenAI({ apiKey });
  const personas = personaIds.map((id) => {
    const persona = DEFAULT_NARRATORS.find((candidate) => candidate.id === id)!;
    return { id, name: persona.name, chatNotes: persona.chatNotes, answer: answers.get(id) };
  });
  const response = await ai.models.generateContent({
    model: "gemini-3.5-flash-lite",
    contents: [
      "Judge whether each GM chat answer is written in its requested narrator persona and whether the three answers are meaningfully distinct in voice rather than interchangeable neutral advice. Judge fit from concrete voice evidence: wit should be playful without mocking the player, hangman should be grave/weighty/cost-focused, confidant should be warm/feelings-focused. Be strict: generic friendly advice does not fit any persona merely because it is coherent.",
      JSON.stringify(personas, null, 2),
    ].join("\n\n"),
    config: { responseMimeType: "application/json", responseJsonSchema: judgeSchema },
  });
  const text = response.text ?? "";
  if (!text.trim()) throw new Error("chat voice judge returned no JSON");
  return JSON.parse(text) as JudgeVerdict;
}

async function main() {
  let passingRounds = 0;
  const failures: string[] = [];
  for (let round = 1; round <= RUNS; round += 1) {
    const answers = await generateAnswers();
    const verdict = await judgeAnswers(answers);
    for (const id of personaIds) {
      console.log(`round ${round} ${id}: ${answers.get(id)!.slice(0, 220).replace(/\n/g, " ")}`);
      console.log(`  fit=${verdict.personas[id].fitsPersona} evidence=${verdict.personas[id].evidence}`);
    }
    console.log(`round ${round} distinct=${verdict.distinct}; ${verdict.assessment}`);
    const fits = personaIds.every((id) => verdict.personas[id].fitsPersona);
    if (fits && verdict.distinct) passingRounds += 1;
    else failures.push(`round ${round}: fits=${fits}, distinct=${verdict.distinct}`);
  }
  if (passingRounds < 2) {
    console.error(`PROBE FAIL: persona fit plus distinct voice held in ${passingRounds}/${RUNS} rounds`);
    for (const failure of failures) console.error(`- ${failure}`);
    process.exit(1);
  }
  console.log(`PROBE PASS: persona fit plus distinct voice held in ${passingRounds}/${RUNS} rounds`);
}
main().catch((error) => { console.error(error); process.exit(1); });
