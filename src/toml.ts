// A tiny TOML subset: comments, `key = value` (strings, integers, booleans, single-line arrays),
// `[table]` and `[[array of tables]]`. Enough for devlog's config and seed files; not a general parser.

export type TomlValue = string | number | boolean | TomlValue[] | { [key: string]: TomlValue };
export type TomlTable = { [key: string]: TomlValue };

export function parseToml(text: string): TomlTable {
  const root: TomlTable = {};
  let current: TomlTable = root;
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = stripComment(raw).trim();
    if (!line) return;
    let m = line.match(/^\[\[\s*([\w.-]+)\s*\]\]$/);
    if (m) {
      const list = (root[m[1]] ??= []) as TomlValue[];
      current = {};
      list.push(current);
      return;
    }
    m = line.match(/^\[\s*([\w.-]+)\s*\]$/);
    if (m) {
      current = (root[m[1]] ??= {}) as TomlTable;
      return;
    }
    m = line.match(/^([\w-]+|"[^"]*")\s*=\s*(.+)$/);
    if (!m) throw new Error(`TOML line ${i + 1}: cannot parse ${JSON.stringify(raw)}`);
    const key = m[1].startsWith('"') ? m[1].slice(1, -1) : m[1];
    const [value, rest] = parseValue(m[2].trim(), i + 1);
    if (rest.trim()) throw new Error(`TOML line ${i + 1}: unexpected ${JSON.stringify(rest)}`);
    current[key] = value;
  });
  return root;
}

function stripComment(line: string): string {
  let inString = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "\\" && inString) i++;
    else if (c === '"') inString = !inString;
    else if (c === "#" && !inString) return line.slice(0, i);
  }
  return line;
}

function parseValue(s: string, line: number): [TomlValue, string] {
  if (s.startsWith('"')) {
    let out = "";
    for (let i = 1; i < s.length; i++) {
      const c = s[i];
      if (c === "\\") {
        const n = s[++i];
        out += ({ n: "\n", t: "\t", '"': '"', "\\": "\\" } as Record<string, string>)[n] ?? n;
      } else if (c === '"') return [out, s.slice(i + 1)];
      else out += c;
    }
    throw new Error(`TOML line ${line}: unterminated string`);
  }
  if (s.startsWith("[")) {
    const items: TomlValue[] = [];
    let rest = s.slice(1).trim();
    while (!rest.startsWith("]")) {
      const [v, r] = parseValue(rest, line);
      items.push(v);
      rest = r.trim().replace(/^,/, "").trim();
      if (!rest) throw new Error(`TOML line ${line}: unterminated array`);
    }
    return [items, rest.slice(1)];
  }
  const m = s.match(/^(true|false|-?\d+)(.*)$/);
  if (!m) throw new Error(`TOML line ${line}: unsupported value ${JSON.stringify(s)}`);
  return [m[1] === "true" ? true : m[1] === "false" ? false : Number(m[1]), m[2]];
}

export function tomlValue(value: unknown): string {
  if (typeof value === "boolean" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return `[${value.map(tomlValue).join(", ")}]`;
  return JSON.stringify(String(value)); // JSON string escapes are valid TOML basic strings
}
