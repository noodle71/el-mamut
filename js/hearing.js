// Closed vocabulary for a 4- and 5-year-old group.
// The recognizer must match a whole word: "tres" is not the letter E.

export const NUMBERS = [
  { id: "1", tokens: ["1", "uno", "una", "un"] },
  { id: "2", tokens: ["2", "dos"] },
  { id: "3", tokens: ["3", "tres"] },
  { id: "4", tokens: ["4", "cuatro"] },
  { id: "5", tokens: ["5", "cinco"] },
];

export const LETTERS = [
  { id: "A", tokens: ["a", "ah", "ha"] },
  { id: "E", tokens: ["e", "eh"] },
  // Spanish I sounds like the word "y"; engines often write y, hi, or ii.
  { id: "I", tokens: ["i", "ih", "ii", "y", "hi", "ye"] },
  { id: "O", tokens: ["o", "oh"] },
  { id: "U", tokens: ["u", "uh"] },
];

export const POOL = [...NUMBERS, ...LETTERS];

export function poolFor(withLetters) {
  return withLetters ? POOL : NUMBERS;
}

export function tokenize(text) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function matches(entry, tokens) {
  return tokens.some((token) => entry.tokens.includes(token));
}

// "correct" saves the group, "wrong" calls the mammoth, "ignore" keeps waiting.
export function judge(transcript, target, pool) {
  const tokens = tokenize(transcript);
  if (tokens.length === 0) return "ignore";
  if (matches(target, tokens)) return "correct";
  if (pool.some((entry) => entry.id !== target.id && matches(entry, tokens))) {
    return "wrong";
  }
  return "ignore";
}
