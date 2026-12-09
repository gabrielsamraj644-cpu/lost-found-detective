/**
 * Text utilities for the matching engine.
 *
 * Everything here is deterministic and side-effect free so it can be unit
 * tested without a network call or an API key. The vision model enriches the
 * input, but the decision logic stays inspectable.
 */

const STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "but", "if", "of", "at", "on", "in", "to",
  "for", "with", "from", "by", "is", "are", "was", "were", "be", "been",
  "it", "its", "this", "that", "these", "those", "my", "mine", "i", "me",
  "we", "our", "you", "your", "he", "she", "they", "them", "his", "her",
  "there", "here", "some", "any", "very", "just", "also", "has", "have",
  "had", "do", "does", "did", "not", "no", "so", "up", "down", "out", "about",
  "near", "around", "today", "yesterday", "tomorrow", "morning", "evening",
]);

/** Groups of words that should be treated as the same thing. */
const SYNONYM_GROUPS: string[][] = [
  ["phone", "mobile", "cellphone", "smartphone", "handset", "iphone", "android"],
  ["laptop", "notebook", "macbook", "computer", "chromebook"],
  ["bag", "backpack", "rucksack", "knapsack", "satchel", "haversack"],
  ["wallet", "purse", "billfold", "cardholder"],
  ["id", "identity", "card", "badge", "lanyard", "pass"],
  ["glasses", "spectacles", "eyewear", "sunglasses", "goggles"],
  ["keys", "keychain", "keyring", "keyfob"],
  ["bottle", "flask", "thermos", "tumbler"],
  ["umbrella", "parasol"],
  ["jacket", "coat", "hoodie", "sweater", "cardigan"],
  ["shoes", "sneakers", "trainers", "footwear", "sandals"],
  ["charger", "adapter", "cable", "powerbank"],
  ["earphones", "earbuds", "headphones", "airpods", "headset"],
  ["watch", "smartwatch", "wristwatch", "band"],
  ["book", "textbook", "novel", "notebook", "journal", "diary"],
  ["calculator", "calc"],
  ["helmet", "cap", "hat"],
  ["pen", "pencil", "marker", "stylus"],
];

const SYNONYM_INDEX = (() => {
  const map = new Map<string, string>();
  const labels = new Map<string, string>();
  SYNONYM_GROUPS.forEach((group, groupIndex) => {
    const key = `g${groupIndex}`;
    labels.set(key, group[0] ?? key);
    for (const word of group) map.set(word, key);
  });
  return { index: map, labels };
})();

/** Turn an internal synonym-group id back into a word a human can read. */
export function readableToken(token: string): string {
  return SYNONYM_INDEX.labels.get(token) ?? token;
}

const COLOR_WORDS: Record<string, string> = {
  black: "black", ebony: "black", charcoal: "black", jet: "black",
  white: "white", ivory: "white", cream: "white", offwhite: "white",
  grey: "grey", gray: "grey", silver: "silver", metallic: "silver",
  red: "red", maroon: "red", burgundy: "red", crimson: "red", scarlet: "red",
  orange: "orange", amber: "orange", peach: "orange",
  yellow: "yellow", mustard: "yellow", golden: "gold", gold: "gold",
  green: "green", olive: "green", emerald: "green", teal: "green",
  blue: "blue", navy: "blue", azure: "blue", cyan: "blue", turquoise: "blue",
  purple: "purple", violet: "purple", lavender: "purple", indigo: "purple",
  pink: "pink", magenta: "pink", rose: "pink",
  brown: "brown", tan: "brown", beige: "brown", khaki: "brown", chocolate: "brown",
  multicolour: "multi", multicolor: "multi", rainbow: "multi",
};

/** Split text into normalised, stopword-free content tokens. */
export function tokenize(text: string): string[] {
  if (!text) return [];
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/[\s-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 2 && !STOPWORDS.has(t));
}

/** Map a token to its synonym group, if it belongs to one. */
export function canonicalToken(token: string): string {
  const direct = SYNONYM_INDEX.index.get(token);
  if (direct) return direct;

  // Simple plural handling: try the singular form before giving up.
  const candidates: string[] = [];
  if (token.endsWith("es") && token.length > 4) candidates.push(token.slice(0, -2));
  if (token.endsWith("s") && token.length > 3) candidates.push(token.slice(0, -1));
  for (const candidate of candidates) {
    const group = SYNONYM_INDEX.index.get(candidate);
    if (group) return group;
  }
  return candidates[0] ?? token;
}

/** Token set with synonyms collapsed. */
export function canonicalSet(texts: Array<string | null | undefined>): Set<string> {
  const set = new Set<string>();
  for (const text of texts) {
    if (!text) continue;
    for (const token of tokenize(text)) set.add(canonicalToken(token));
  }
  return set;
}

/** Normalise a colour word into a family, or null when it is not a colour. */
export function colorFamily(word: string): string | null {
  const key = word.toLowerCase().replace(/[^a-z]/g, "");
  return COLOR_WORDS[key] ?? null;
}

/** Colour families present across a list of free-text colour values. */
export function colorFamilies(values: string[]): Set<string> {
  const out = new Set<string>();
  for (const value of values) {
    for (const part of value.toLowerCase().split(/[^a-z]+/)) {
      const family = colorFamily(part);
      if (family) out.add(family);
    }
  }
  return out;
}

/** Jaccard similarity of two sets, 0..1. */
export function jaccard<T>(a: Set<T>, b: Set<T>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let shared = 0;
  for (const value of a) if (b.has(value)) shared += 1;
  return shared / (a.size + b.size - shared);
}

/** Dice coefficient — gentler than Jaccard when one side is much larger. */
export function dice<T>(a: Set<T>, b: Set<T>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const value of a) if (b.has(value)) shared += 1;
  return (2 * shared) / (a.size + b.size);
}

/** Normalised Levenshtein similarity, 0..1. */
export function stringSimilarity(a: string, b: string): number {
  const s = a.toLowerCase().trim();
  const t = b.toLowerCase().trim();
  if (!s || !t) return 0;
  if (s === t) return 1;
  const rows = s.length + 1;
  const cols = t.length + 1;
  let previous = new Array<number>(cols);
  for (let j = 0; j < cols; j += 1) previous[j] = j;
  for (let i = 1; i < rows; i += 1) {
    const current = new Array<number>(cols);
    current[0] = i;
    for (let j = 1; j < cols; j += 1) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      current[j] = Math.min(
        (previous[j] ?? 0) + 1,
        (current[j - 1] ?? 0) + 1,
        (previous[j - 1] ?? 0) + cost,
      );
    }
    previous = current;
  }
  const distance = previous[cols - 1] ?? Math.max(s.length, t.length);
  return 1 - distance / Math.max(s.length, t.length);
}

/**
 * Location similarity, 0..1.
 *
 * Exact matches score 1. A shared building/area prefix (e.g. "Library, 2nd
 * floor" vs "Library, ground floor") scores 0.7, and fuzzy text similarity
 * handles typos in free-text locations.
 */
export function locationSimilarity(a: string, b: string): number {
  const left = a.toLowerCase().trim();
  const right = b.toLowerCase().trim();
  if (!left || !right) return 0;
  if (left === right) return 1;

  const leftHead = left.split(/[,;-]/)[0]?.trim() ?? left;
  const rightHead = right.split(/[,;-]/)[0]?.trim() ?? right;
  if (leftHead.length > 3 && leftHead === rightHead) return 0.7;

  const leftTokens = canonicalSet([left]);
  const rightTokens = canonicalSet([right]);
  const overlap = jaccard(leftTokens, rightTokens);
  return Math.max(overlap * 0.9, stringSimilarity(left, right) * 0.6);
}

/** Hours between two ISO timestamps, always non-negative. */
export function hoursBetween(a: string, b: string): number {
  const first = Date.parse(a);
  const second = Date.parse(b);
  if (Number.isNaN(first) || Number.isNaN(second)) return Number.POSITIVE_INFINITY;
  return Math.abs(first - second) / 3_600_000;
}

/**
 * Time similarity, 0..1.
 *
 * A found item usually appears shortly after it was lost, so the gap is
 * measured in hours and decays smoothly. Items reported more than a week
 * apart still score a little, because reports are often filed late.
 */
export function timeSimilarity(a: string, b: string): number {
  const hours = hoursBetween(a, b);
  if (!Number.isFinite(hours)) return 0;
  if (hours <= 6) return 1;
  if (hours <= 24) return 0.92;
  if (hours <= 72) return 0.8;
  if (hours <= 168) return 0.6;
  if (hours <= 336) return 0.4;
  return 0.2;
}
