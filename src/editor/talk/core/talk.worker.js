import { MLCEngine } from '@mlc-ai/web-llm';

/** One model, off the main thread, for `createTalkEngine`: `load` it, then ask for a `reply` at a time. */
const post = (kind, value) => globalThis.postMessage({ kind, value });

const engine = new MLCEngine({ initProgressCallback: ({ progress }) => post('part', progress) });

const tasks = {
  load: ({ id }) => engine.reload(id),
  async reply({ messages, maxTokens, temperature }) {
    const chunks = await engine.chat.completions.create({
      messages, temperature, max_tokens: maxTokens, stream: true, extra_body: { enable_thinking: false },
    });
    let text = '', cutOff = false;
    for await (const { choices: [choice] } of chunks) {
      if (!choice) continue;
      text += choice.delta.content ?? '';
      cutOff = choice.finish_reason === 'length';
      post('part', text);
    }
    return { text, cutOff };
  },
};

globalThis.onmessage = async ({ data: { kind, value } }) => {
  try {
    post('done', await tasks[kind](value));
  } catch (error) {
    post('failed', String(error?.message ?? error));
  }
};
