/** `darkElf` as people say it: dark elf. */
const inWords = (id) => id.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => values[key]);

const lines = (texts) => texts.filter(Boolean).map((text) => `- ${text}`).join('\n');

/**
 * What somebody would tell of themselves, one plain sentence to a fact. Only the fields named here are read, since a record can
 * hold what its person keeps secret, such as a plot.
 * @param {object} person `simulatedPerson`
 * @param {Record<string, string>} regards `prompt.regard` of config/talk.yaml
 * @returns {string[]}
 */
export function personFacts(person, regards) {
  const { name, age, sex, ancestry, town, profession, role, workplace, mood, household = [], hooks, introduction, greeting, regard } = person;
  return [
    `Your name is ${name}.`,
    age && `You are ${age} years old.`,
    sex && `You are ${sex}.`,
    ancestry && `Your people: ${inWords(ancestry)}.`,
    town && `You live in ${town}.`,
    profession ? `Your trade: ${profession}.` : role && `Your place in town: ${role}.`,
    workplace && `You work at ${workplace}.`,
    household.length > 0 && `You share your home with ${household.map((other) => `${other.name} (${other.age})`).join(', ')}.`,
    mood && `Your mood: ${mood}.`,
    ...(hooks ?? []).map((hook) => `On your mind: ${hook}.`),
    introduction && `How you introduce yourself: ${introduction}`,
    greeting && `You have just greeted the traveller: ${greeting}`,
    regards[regard],
  ].filter(Boolean);
}

/**
 * The messages for one answer. They hold the person's recorded facts, what was said in this conversation, and nothing else.
 * @param {object} options
 * @param {object} options.person
 * @param {{ role: 'user' | 'assistant', content: string }[]} options.history
 * @param {string} options.said
 * @param {object} options.config config/talk.yaml
 */
export function talkMessages({ person, history, said, config: { prompt, conversation } }) {
  const system = [
    fill(prompt.opening, { name: person.name, town: person.town ?? 'their home town', date: person.date }),
    prompt.factsHeading, lines(personFacts(person, prompt.regard)),
    prompt.rulesHeading, lines(prompt.rules),
  ].join('\n');
  return [{ role: 'system', content: system }, ...history.slice(-conversation.history), { role: 'user', content: said }];
}
