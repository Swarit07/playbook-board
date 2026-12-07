const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The first visible character, keeping emoji and accented letters whole. */
const firstGrapheme = (word: string) =>
  segmenter.segment(word)[Symbol.iterator]().next().value?.segment ?? "";

/**
 * Initials for an avatar: the first character of the first and last words, uppercased where the
 * script has case. One word gives one character; an empty name gives "?".
 */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0];
  if (!first) return "?";
  const last = words.length > 1 ? words[words.length - 1] : undefined;
  return (firstGrapheme(first) + (last ? firstGrapheme(last) : "")).toLocaleUpperCase();
}

/** The first `max` items to show and the rest, for a "+N" count. */
export function splitOverflow<T>(items: readonly T[], max: number) {
  return { shown: items.slice(0, max), hidden: items.slice(max) };
}
