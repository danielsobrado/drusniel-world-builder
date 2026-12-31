const THOUGHTS = /<think>[\s\S]*?(<\/think>|$)/g;
const WHOLE_SENTENCES = /^[\s\S]*[.!?…]["'”’)]*/;

/**
 * A model's text as somebody says it: without its thinking, and ended at the last whole sentence where the limit cut it off.
 * @param {string} text
 * @param {{ cutOff?: boolean }} [options]
 */
export function tidyReply(text, { cutOff = false } = {}) {
  const said = text.replace(THOUGHTS, '').trim();
  if (!cutOff || !said) return said;
  return said.match(WHOLE_SENTENCES)?.[0] ?? `${said}…`;
}
