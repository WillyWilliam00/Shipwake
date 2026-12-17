/** "a, b,, c" -> ["a", "b", "c"]: keywords and technologies typed as one line. */
export const csv = (text: string) =>
  text
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
