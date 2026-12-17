// A small POSIX shell tokenizer for the guards: enough to find the simple commands in what an agent runs
// (pipelines, lists, subshells, command substitutions, heredocs, quotes), not a full shell parser. Anything it cannot
// see through (variables, aliases, scripts written to a file and run later) is a known limit of the guards.

/** One simple command: its words after quote removal, its redirections and the text it reads on stdin. */
export interface Segment {
  words: string[];
  redirects: { op: string; target: string }[];
  /** Heredoc bodies and here-strings. */
  stdin: string[];
}

export interface ParsedShell {
  segments: Segment[];
  /** The source of every `$(…)` and `` `…` `` command substitution, to be analysed as commands of their own. */
  substitutions: string[];
}

/** Marks a word that contained a command substitution: its value is unknown. */
const SUBSTITUTION = "$(…)";

const OPERATOR_CHARS = new Set([";", "&", "|", "\n", "(", ")"]);

/** The index just after the `)` that closes the `$(` whose content starts at `start`. */
function closingParen(src: string, start: number): number {
  let depth = 1;
  let i = start;
  while (i < src.length) {
    const c = src[i];
    if (c === "\\") i += 2;
    else if (c === "'") i = src.indexOf("'", i + 1) === -1 ? src.length : src.indexOf("'", i + 1) + 1;
    else if (c === '"') {
      i++;
      while (i < src.length && src[i] !== '"') i += src[i] === "\\" ? 2 : 1;
      i++;
    } else {
      if (c === "(") depth++;
      if (c === ")" && --depth === 0) return i + 1;
      i++;
    }
  }
  return src.length;
}

function closingBacktick(src: string, start: number): number {
  let i = start;
  while (i < src.length && src[i] !== "`") i += src[i] === "\\" ? 2 : 1;
  return Math.min(i + 1, src.length);
}

export function parseShell(src: string): ParsedShell {
  const segments: Segment[] = [];
  const substitutions: string[] = [];
  let segment: Segment = { words: [], redirects: [], stdin: [] };
  let word: string | null = null;
  let pendingRedirect: string | null = null;
  const pendingHeredocs: { delimiter: string; stripTabs: boolean; segment: Segment }[] = [];

  const endWord = () => {
    if (word === null) return;
    if (pendingRedirect !== null) {
      if (pendingRedirect.startsWith("<<") && pendingRedirect !== "<<<") {
        pendingHeredocs.push({ delimiter: word, stripTabs: pendingRedirect === "<<-", segment });
      } else if (pendingRedirect === "<<<") {
        segment.stdin.push(word);
      }
      segment.redirects.push({ op: pendingRedirect, target: word });
      pendingRedirect = null;
    } else {
      segment.words.push(word);
    }
    word = null;
  };
  const endSegment = () => {
    endWord();
    if (segment.words.length > 0 || segment.redirects.length > 0) segments.push(segment);
    segment = { words: [], redirects: [], stdin: [] };
  };
  const readHeredocs = (from: number): number => {
    let i = from;
    for (const heredoc of pendingHeredocs) {
      const body: string[] = [];
      while (i < src.length) {
        const end = src.indexOf("\n", i);
        const line = src.slice(i, end === -1 ? src.length : end);
        i = end === -1 ? src.length : end + 1;
        if ((heredoc.stripTabs ? line.replace(/^\t+/, "") : line) === heredoc.delimiter) break;
        body.push(line);
      }
      heredoc.segment.stdin.push(body.join("\n"));
    }
    pendingHeredocs.length = 0;
    return i;
  };

  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "\\") {
      if (src[i + 1] === "\n") i += 2;
      else {
        word = (word ?? "") + (src[i + 1] ?? "");
        i += 2;
      }
    } else if (c === "'") {
      const end = src.indexOf("'", i + 1);
      word = (word ?? "") + src.slice(i + 1, end === -1 ? src.length : end);
      i = end === -1 ? src.length : end + 1;
    } else if (c === "$" && src[i + 1] === "'") {
      let j = i + 2;
      let text = "";
      while (j < src.length && src[j] !== "'") {
        text += src[j] === "\\" ? (src[++j] ?? "") : src[j];
        j++;
      }
      word = (word ?? "") + text;
      i = j + 1;
    } else if (c === '"') {
      let j = i + 1;
      let text = "";
      while (j < src.length && src[j] !== '"') {
        if (src[j] === "\\" && '"\\$`\n'.includes(src[j + 1] ?? "")) {
          if (src[j + 1] !== "\n") text += src[j + 1];
          j += 2;
        } else if (src[j] === "$" && src[j + 1] === "(") {
          const end = closingParen(src, j + 2);
          substitutions.push(src.slice(j + 2, end - 1));
          text += SUBSTITUTION;
          j = end;
        } else if (src[j] === "`") {
          const end = closingBacktick(src, j + 1);
          substitutions.push(src.slice(j + 1, end - 1));
          text += SUBSTITUTION;
          j = end;
        } else {
          text += src[j];
          j++;
        }
      }
      word = (word ?? "") + text;
      i = j + 1;
    } else if (c === "$" && src[i + 1] === "(") {
      const end = closingParen(src, i + 2);
      substitutions.push(src.slice(i + 2, end - 1));
      word = (word ?? "") + SUBSTITUTION;
      i = end;
    } else if (c === "`") {
      const end = closingBacktick(src, i + 1);
      substitutions.push(src.slice(i + 1, end - 1));
      word = (word ?? "") + SUBSTITUTION;
      i = end;
    } else if (c === "#" && word === null) {
      const end = src.indexOf("\n", i);
      i = end === -1 ? src.length : end;
    } else if (c === " " || c === "\t") {
      endWord();
      i++;
    } else if (c === "<" || c === ">") {
      // A word made only of digits right before the operator is a file descriptor (2>file).
      if (word !== null && /^\d+$/.test(word)) word = null;
      else if (word === "&") word = null;
      endWord();
      let op = "";
      while (i < src.length && "<>&|-".includes(src[i]) && op.length < 3) {
        if (src[i] === "-" && op !== "<<") break;
        op += src[i];
        i++;
      }
      // `>&2`, `2>&1`: duplicating a descriptor, not a file.
      if (/&$/.test(op) && /^\d/.test(src.slice(i))) {
        const fd = /^\d+-?/.exec(src.slice(i))![0];
        i += fd.length;
        continue;
      }
      pendingRedirect = op;
    } else if (OPERATOR_CHARS.has(c)) {
      if (c === "&" && src[i + 1] === ">") {
        endWord();
        i++;
        continue;
      }
      endSegment();
      i++;
      if (c === "\n" && pendingHeredocs.length > 0) i = readHeredocs(i);
    } else {
      word = (word ?? "") + c;
      i++;
    }
  }
  endSegment();
  return { segments, substitutions };
}
