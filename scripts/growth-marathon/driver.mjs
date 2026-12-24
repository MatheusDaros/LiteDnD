// CDP driver for the window.litednd automation API. Plays a scripted campaign
// through the real app in a real browser: real pipeline, storage, dice, growth.
// Usage as a library: import { connect, playCampaign } from "./driver.mjs"

export async function connect(cdpPort = 29229) {
  const list = await (await fetch(`http://localhost:${cdpPort}/json`)).json();
  const page = list.find((t) => t.type === 'page' && t.url.includes('localhost'));
  if (!page) throw new Error('no localhost page target in the browser');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const sendRaw = (method, params = {}) => new Promise((resolve) => {
    const mid = ++id;
    pending.set(mid, resolve);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
  };
  await new Promise((r) => { ws.onopen = r; });

  const evaluate = async (expression, awaitPromise = true) => {
    const r = await sendRaw('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
    if (r.exceptionDetails) throw new Error('evaluate: ' + JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).slice(0, 500));
    return r.result?.value;
  };

  const api = {
    evaluate,
    navigate: async (url) => { await sendRaw('Page.navigate', { url }); },
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),

    async snapshot() {
      const raw = await evaluate(`JSON.stringify((() => {
        const s = window.litednd?.readState();
        if (!s) return null;
        return {
          id: s.id, turnCount: s.turnCount, chapterCount: s.chapters.length,
          chapters: s.chapters.map((c) => ({ number: c.chapterNumber, title: c.title, summary: c.summary })),
          busy: window.litednd.isBusy(),
          diceStatus: s.pendingDiceCheck ? s.pendingDiceCheck.status : null,
          compressionPending: !!s.pendingCompression,
          dialogueActive: !!s.activeDialogue,
          mechanics: s.playerMechanics ? {
            abilityScores: s.playerMechanics.abilityScores,
            proficiencyBonus: s.playerMechanics.proficiencyBonus,
            skills: s.playerMechanics.skills,
            traits: s.playerMechanics.traits,
            progress: s.playerMechanics.progress,
            growthLog: s.playerMechanics.growthLog,
          } : null,
          lastMessageRole: s.activeMessages.length ? s.activeMessages[s.activeMessages.length - 1].role : null,
        };
      })())`);
      return raw ? JSON.parse(raw) : null;
    },

    async waitApi(timeoutMs = 30000) {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        const type = await evaluate('typeof window.litednd').catch(() => 'err');
        if (type === 'object') return true;
        await this.sleep(1000);
      }
      throw new Error('window.litednd never appeared');
    },

    async disableMedia() {
      await evaluate(`(() => {
        const raw = localStorage.getItem('litednd:ui');
        const cfg = raw ? JSON.parse(raw) : {};
        cfg.autoCharacterPortraits = false; cfg.autoSceneImages = false; cfg.autoNarrationSpeech = false;
        localStorage.setItem('litednd:ui', JSON.stringify(cfg));
        return true;
      })()`);
    },

    // fire-and-forget action submission, then poll until the turn fully lands
    // (dice auto-confirmed — the driver is the player). returns the post-turn snapshot.
    async playTurn(action, { timeoutMs = 240000, log = () => {} } = {}) {
      const before = await this.snapshot();
      if (!before) throw new Error('no active campaign');
      if (before.compressionPending) throw new Error('compression pending — resolve before playing');
      await evaluate(`window.litednd.send(${JSON.stringify(action)})`, false);
      const start = Date.now();
      let diceConfirmed = false;
      while (Date.now() - start < timeoutMs) {
        await this.sleep(4000);
        const st = await this.snapshot();
        if (!st) continue;
        if (st.diceStatus === 'awaiting-confirmation' && !diceConfirmed) {
          await evaluate('window.litednd.confirmDice()', false);
          diceConfirmed = true;
          log('dice confirmed');
          continue;
        }
        if (st.turnCount > before.turnCount && !st.busy && !st.diceStatus) return st;
      }
      throw new Error(`turn timeout after ${timeoutMs / 1000}s: ${action.slice(0, 60)}`);
    },

    async compressChapter({ timeoutMs = 240000, log = () => {} } = {}) {
      const before = await this.snapshot();
      if (!before) throw new Error('no active campaign');
      if (!before.compressionPending) {
        await evaluate('window.litednd.proposeCompression()', false);
        await this.sleep(1500);
      }
      await evaluate('window.litednd.compress()', false);
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        await this.sleep(4000);
        const st = await this.snapshot();
        if (st && st.chapterCount > before.chapterCount && !st.busy) return st;
      }
      throw new Error('compression timeout');
    },

    async createCampaign({ world, character, difficulty = 'normal', log = () => {} }) {
      await this.waitApi();
      await evaluate('window.litednd.newStory()', false);
      await this.sleep(1200);
      log('deriving sheet…');
      const sheet = await evaluate(`window.litednd.deriveSheet({worldPrompt: ${JSON.stringify(world)}, characterPrompt: ${JSON.stringify(character)}, properties: {}, difficulty: ${JSON.stringify(difficulty)}})`);
      if (!sheet?.mechanics) throw new Error('sheet derivation failed: ' + JSON.stringify(sheet).slice(0, 300));
      log('beginning campaign…');
      await evaluate(`window.litednd.begin(${JSON.stringify(world)}, ${JSON.stringify(character)}, {}, undefined, undefined, {difficulty: ${JSON.stringify(difficulty)}, sheet: ${JSON.stringify(sheet)}})`, false);
      const start = Date.now();
      while (Date.now() - start < 240000) {
        await this.sleep(5000);
        const st = await this.snapshot();
        if (st && st.turnCount >= 1 && !st.busy) return st;
      }
      throw new Error('opening narration timeout');
    },
  };
  return api;
}
