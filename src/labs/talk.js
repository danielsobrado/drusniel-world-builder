import { createTalkEngine } from '@drusniel/population-simulator/talk';

export { TALK, TALK_CONFIG, TalkSession, TalkStore, graphicsObstacle, settingWords, talkNotice } from '@drusniel/population-simulator/talk';

/** The language model in a worker of its own. The library that runs it comes with that worker, so none of it loads before. */
export const startTalkEngine = () => createTalkEngine(new Worker(new URL('./talk.worker.js', import.meta.url), { type: 'module', name: 'townsperson-talk' }));
