// Closed vocabulary for a 4- to 6-year-old group.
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

function syl(id) {
  const base = id.toLowerCase();
  return { id: base, tokens: [base, `${base}${base.slice(-1)}`] };
}

function word(display, extra = []) {
  const plain = tokenize(display)[0] || display.toLowerCase();
  const extras = extra.flatMap((item) => tokenize(item));
  return { id: display, tokens: [...new Set([plain, ...extras])] };
}

export const SYLLABLES3 = [
  "pan", "sol", "mar", "sal", "luz", "pez",
  "col", "mes", "pie", "oso", "uva", "ave",
  "rio", "las", "los", "con", "una", "fin",
  "gol", "tal", "ven", "tos", "cal", "mal",
].map(syl);

export const SYLLABLES = [
  "ma", "me", "mi", "mo", "mu",
  "pa", "pe", "pi", "po", "pu",
  "ta", "te", "ti", "to", "tu",
  "sa", "se", "si", "so", "su",
  "la", "le", "li", "lo", "lu",
  "na", "ne", "ni", "no", "nu",
  "ca", "co", "cu",
  "da", "de", "di", "do", "du",
  "ba", "be", "bi", "bo", "bu",
  "fa", "fe", "fi", "fo", "fu",
  "ga", "go", "gu",
  "ja", "je", "ji", "jo", "ju",
].map(syl);

const ma = SYLLABLES.find((entry) => entry.id === "ma");
if (ma) ma.tokens.push("mas", "mah");

export const WORDS = [
  word("sol"), word("pan"), word("mar"), word("uva"), word("oso"),
  word("pez"), word("sal"), word("luz"), word("pie"), word("río"),
  word("ave"),
  word("casa"), word("mesa"), word("cama"), word("gato"), word("luna"),
  word("boca"), word("mano"), word("nido"), word("sopa"), word("vaca"),
  word("pato"), word("rana"), word("lobo"), word("nube"), word("vaso"),
  word("pera"), word("mamá", ["mama", "mami"]), word("papá", ["papa", "papi"]),
  word("nene"), word("nena"), word("flor"), word("agua"), word("auto"),
  word("perro"), word("silla"), word("leche"), word("playa"), word("cielo"),
  word("niño", ["nino", "nené"]), word("niña", ["nina"]),
  word("árbol", ["arbol"]), word("limón", ["limon"]), word("fuego"),
  word("tigre"), word("ratón", ["raton"]),
];

export const MODES = ["numbers", "letters", "mixed", "syllables", "syllables3", "words"];

export function letterCount(id) {
  return tokenize(id).join("").length;
}

export function poolFor(mode, maxLetters = 5) {
  if (mode === "numbers") return NUMBERS;
  if (mode === "letters") return LETTERS;
  if (mode === "mixed") return [...NUMBERS, ...LETTERS];
  if (mode === "syllables") return SYLLABLES;
  if (mode === "syllables3") return SYLLABLES3;
  return WORDS.filter((entry) => letterCount(entry.id) <= maxLetters);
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
