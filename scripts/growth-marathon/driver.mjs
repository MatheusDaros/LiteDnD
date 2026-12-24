// CDP driver for the window.litednd automation API. Plays a scripted campaign
// through the real app in a real browser: real pipeline, storage, dice, growth.
// Usage as a library: import { connect, playCampaign } from "./driver.mjs"

export async function connect(cdpPort = 29229, appUrl = process.env.LITEDND_APP_URL ?? 'http://localhost:3100/play') {
  const configuredAppUrl = appUrl;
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
    navigate: async (url = configuredAppUrl) => { await sendRaw('Page.navigate', { url }); },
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
            growthRejections: s.playerMechanics.growthRejections ?? [],
          } : null,
          lastMessageRole: s.activeMessages.length ? s.activeMessages[s.activeMessages.length - 1].role : null,
          sceneExcerpt: (() => {
            const last = [...s.activeMessages].reverse().find((m) => m.role === 'gm');
            if (last) return (last.prose ?? last.rawText ?? '').slice(-900);
            const ch = s.chapters.length ? s.chapters[s.chapters.length - 1] : null;
            return ch ? ('The chapter just ended. How it closed: ' + (ch.summary ?? '').slice(-800)) : '';
          })(),
          playerName: (s.characterFacts.find((c) => c.isPlayer) ?? {}).name ?? 'the player',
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
      // the record is rejected wholesale without a numeric storyFontScale,
      // which silently re-enables paid generation — always write a complete shape
      await evaluate(`(() => {
        const raw = localStorage.getItem('litednd:ui');
        const cfg = raw ? JSON.parse(raw) : {};
        if (typeof cfg.storyFontScale !== 'number') cfg.storyFontScale = 100;
        cfg.autoCharacterPortraits = false; cfg.autoSceneImages = false; cfg.autoNarrationSpeech = false;
        localStorage.setItem('litednd:ui', JSON.stringify(cfg));
        return true;
      })()`);
      // the running app already loaded its settings into memory — only a reload
      // makes the media-off state real. without this, probes create campaigns and
      // play turns under the previously saved (paid) media toggles
      await this.navigate(configuredAppUrl);
      await this.sleep(6000);
      await this.waitApi();
    },

    async ensureApiKey() {
      const key = await evaluate(`localStorage.getItem('litednd:apiKey')`);
      if (!key && process.env.GEMINI_API_KEY) {
        await evaluate(`localStorage.setItem('litednd:apiKey', ${JSON.stringify(process.env.GEMINI_API_KEY)})`);
        // the app read its settings at load time, before the key existed — reload
        // so every pipeline stage sees the key rather than failing sheet derivation
        // or, worse, treating media toggles from a stale settings snapshot as live
        await this.navigate(configuredAppUrl);
        await this.sleep(6000);
        await this.waitApi();
        return 'injected';
      }
      return key ? 'present' : 'missing';
    },

    // fire-and-forget action submission, then poll until the turn fully lands
    // (dice auto-confirmed — the driver is the player). returns the post-turn snapshot.
    async playTurn(action, { timeoutMs = 480000, log = () => {} } = {}) {
      const before = await this.snapshot();
      if (!before) throw new Error('no active campaign');
      if (before.compressionPending) throw new Error('compression pending — resolve before playing');
      await evaluate(`window.litednd.send(${JSON.stringify(action)})`, false);
      const start = Date.now();
      let diceConfirmed = false;
      let lastProgress = Date.now();
      let lastTurnCount = before.turnCount;
      let reloaded = false;
      while (Date.now() - start < timeoutMs) {
        await this.sleep(4000);
        const st = await this.snapshot();
        if (!st) continue;
        if (st.turnCount !== lastTurnCount) { lastTurnCount = st.turnCount; lastProgress = Date.now(); }
        if (st.diceStatus === 'awaiting-confirmation' && !diceConfirmed) {
          await evaluate('window.litednd.confirmDice()', false);
          diceConfirmed = true;
          lastProgress = Date.now();
          log('dice confirmed');
          continue;
        }
        if (st.turnCount > before.turnCount && !st.busy && !st.diceStatus) return st;
        // stalled: turn committed but the pipeline never settles — the in-memory
        // operation hung. one reload clears it; persisted state survives.
        if (!reloaded && Date.now() - lastProgress > 270000 && st.busy && !st.diceStatus) {
          reloaded = true;
          log('pipeline stalled — reloading page to clear in-memory hang');
          await this.navigate(configuredAppUrl);
          await this.sleep(6000);
          await this.waitApi();
          const after = await this.snapshot();
          if (after && after.id !== before.id) throw new Error(`stall recovery landed on a different campaign (${after?.id} vs ${before.id})`);
          if (after && after.turnCount > before.turnCount && !after.busy && !after.diceStatus) {
            // the reload abandoned whatever pipeline stage was in flight — narration may be
            // saved while ledger extraction never applied. flag it so measurement can discount.
            return { ...after, degradedMemory: true };
          }
          if (after && after.diceStatus === 'awaiting-confirmation' && !diceConfirmed) {
            await evaluate('window.litednd.confirmDice()', false);
            diceConfirmed = true;
          }
          lastProgress = Date.now();
        }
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
