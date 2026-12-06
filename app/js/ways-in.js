// "Ways in": one-line nudges shown at the top of an open stack of takes (takes.js).
// Each is a different angle on the same words, not a suggestion of words. They are
// picked at random, never the same one twice running, from the lists that suit the
// kind of writing.

const ANY = [
  'Say it as a question.',
  'Say the opposite and see if it is truer.',
  'Name the object in the room.',
  'Say it the way you would to a friend, out loud.',
  'Cut it to half as many words.',
  'Swap the general word for a specific one.',
  'Start from the last word and work back.',
  'What would you never say here? Try that.',
  'Put a time of day in it.',
  'Put a place name in it.',
  'Say what happened just before this.',
  'Say it with no adjectives.',
  'Use a sense other than sight.',
  'Make it smaller: one moment, one detail.',
  'Say what you are afraid it means.',
  'Give it to someone else to say.',
];

const VERSE = [
  'Say it from the other person’s side.',
  'Show the feeling without naming it.',
  'End on a different vowel sound.',
  'Move the strongest word to the end.',
  'Take one syllable out.',
  'Add a syllable and feel where the stress lands.',
  'Use a word a child would use.',
  'Turn the statement into an image.',
  'Make it something you could do with your hands.',
  'Borrow a word from a trade: kitchen, garage, church, sea.',
  'Say it as if it already happened.',
  'Say it as if it has not happened yet.',
  'Let the weather say it.',
  'Break the rhyme on purpose.',
];

const PROSE = [
  'Start the sentence with the verb’s subject, plainly.',
  'Split it into two sentences.',
  'Join it to the sentence before.',
  'Say only what a camera would see.',
  'Replace the abstract noun with an example.',
  'Say it as the person who disagrees.',
  'Lead with the consequence, not the cause.',
  'Take out the hedge.',
];

const SCRIPT = [
  'Have them avoid the subject entirely.',
  'Say it in three words.',
  'Answer with a question.',
  'Let an action say it and cut the line.',
  'Have them say the opposite of what they mean.',
  'Make them interrupt themselves.',
  'What would this character never admit? Go near it.',
  'Give the line to the other person in the scene.',
];

export function waysInFor(kind) {
  if (kind?.script) return [...SCRIPT, ...ANY];
  if (kind?.prose) return [...PROSE, ...ANY];
  return [...VERSE, ...ANY];
}

/** A picker for one open stack: each call gives a way in that differs from the last. */
export function wayInPicker(kind) {
  const list = waysInFor(kind);
  let last = -1;
  return () => {
    let index = Math.floor(Math.random() * list.length);
    if (index === last) index = (index + 1) % list.length;
    last = index;
    return list[index];
  };
}
