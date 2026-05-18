const { chromium } = require('../../.external/SillyTavern/tests/node_modules/@playwright/test');
const fs = require('fs');
const path = require('path');

const outDir = path.resolve(__dirname);
const stUrl = process.env.ST_URL || 'http://127.0.0.1:8010/';
const userMessage = process.env.USER_MESSAGE || 'We entered Eldoria and found the glade.';

function writeJson(name, data) {
  fs.writeFileSync(path.join(outDir, name), JSON.stringify(data, null, 2));
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const consoleEvents = [];
  page.on('console', msg => {
    const text = msg.text();
    consoleEvents.push({ type: msg.type(), text });
  });
  page.on('pageerror', err => consoleEvents.push({ type: 'pageerror', text: String(err.stack || err.message || err) }));

  await page.goto(stUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => !!window.SillyTavern?.getContext, null, { timeout: 60000 });
  await page.waitForTimeout(12000);

  const result = await page.evaluate(async ({ userMessage }) => {
    const script = await import('/script.js');
    const openai = await import('/scripts/openai.js');
    const pm = await import('/scripts/preset-manager.js');
    const ctx = window.SillyTavern.getContext();
    const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

    await script.getCharacters();
    const charIndex = ctx.characters.findIndex(c => c.avatar === 'audit_default_Seraphina.png') >= 0
      ? ctx.characters.findIndex(c => c.avatar === 'audit_default_Seraphina.png')
      : ctx.characters.findIndex(c => c.avatar === 'default_Seraphina.png');
    if (charIndex < 0) throw new Error('Seraphina character not found');
    await script.selectCharacterById(charIndex, { switchMenu: false });
    await sleep(1500);

    const manager = pm.getPresetManager('openai');
    const option = Array.from(document.querySelectorAll('select[data-preset-manager-for="openai"] option'))
      .find(o => o.textContent === 'audit-xiajin-beta040');
    if (!option) throw new Error('audit preset option not found');
    manager.selectPreset(option.value);
    await sleep(1500);

    document.querySelector('#main_api').value = 'openai';
    script.changeMainAPI('openai');
    openai.oai_settings.chat_completion_source = openai.chat_completion_sources.CUSTOM;
    openai.oai_settings.custom_url = 'http://127.0.0.1:8020/v1';
    openai.oai_settings.custom_model = 'audit-model';
    openai.oai_settings.custom_prompt_post_processing = 'none';
    openai.oai_settings.stream_openai = false;
    openai.oai_settings.reverse_proxy = '';
    openai.oai_settings.openai_model = 'audit-model';
    script.setOnlineStatus('Valid');
    await sleep(500);

    const before = {
      selectedPreset: manager.getSelectedPresetName(),
      presetValue: option.value,
      mainApi: ctx.mainApi,
      onlineStatus: ctx.onlineStatus,
      oaiSource: openai.oai_settings.chat_completion_source,
      customUrl: openai.oai_settings.custom_url,
      customModel: openai.oai_settings.custom_model,
      promptCount: openai.oai_settings.prompts?.length,
      promptOrderProfiles: openai.oai_settings.prompt_order?.map(p => ({ character_id: p.character_id, enabled: p.order?.filter(x => x.enabled).length, total: p.order?.length })),
      character: ctx.characters[charIndex] && { name: ctx.characters[charIndex].name, avatar: ctx.characters[charIndex].avatar, chat: ctx.characters[charIndex].chat },
      chatBefore: ctx.chat.map(m => ({ name: m.name, is_user: m.is_user, is_system: m.is_system, mes: m.mes })),
    };

    const afterDataPromise = new Promise(resolve => {
      ctx.eventSource.once(ctx.eventTypes.GENERATE_AFTER_DATA, (data, dryRun) => {
        resolve({ dryRun, data: structuredClone(data) });
      });
    });

    const textarea = document.querySelector('#send_textarea');
    textarea.value = userMessage;
    textarea.dispatchEvent(new Event('input', { bubbles: true }));

    let generationError = null;
    try {
      await script.Generate('normal', {}, false);
    } catch (err) {
      generationError = String(err?.stack || err?.message || err);
    }
    const afterData = await Promise.race([
      afterDataPromise,
      sleep(2000).then(() => ({ timeout: true })),
    ]);
    await sleep(1500);

    const ctxAfter = window.SillyTavern.getContext();
    return {
      before,
      generationError,
      afterData,
      after: {
        onlineStatus: ctxAfter.onlineStatus,
        chatLen: ctxAfter.chat.length,
        chat: ctxAfter.chat.map(m => ({ name: m.name, is_user: m.is_user, is_system: m.is_system, mes: m.mes, extra: m.extra })),
        itemizedPrompts: ctxAfter.itemizedPrompts,
      },
    };
  }, { userMessage });

  writeJson('st-browser-generation-result.json', result);
  writeJson('st-browser-console.json', consoleEvents);
  await browser.close();
})();
