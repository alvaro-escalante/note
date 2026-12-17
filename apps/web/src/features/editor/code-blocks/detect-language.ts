// A small, dependency-free guess at a code block's language, for blocks left
// on automatic (no language stored). Names match code-languages.ts.
// It only colours the block: nothing is written to the note, and any language
// picked in the menu (Plain text included) always wins.

type Rule = [pattern: RegExp, weight: number];

const rules: Record<string, Rule[]> = {
  Shell: [
    [
      /^\s*(?:\$ )?(?:sudo|apt(?:-get)?|brew|cd|ls|echo|export|curl|wget|ssh(?:-\w+)?|scp|rsync|git|npm|npx|pnpm|yarn|docker|systemctl|journalctl|chmod|chown|mkdir|rm|cp|mv|cat|grep|tail|tee|source|mount|umount|lsblk|blkid|tailscale|ufw|crontab|kill|pkill|ps|df|du|tar|unzip|nano|vim?)\b/m,
      3,
    ],
    [/^\s*\$ \S/m, 2],
    [/\s(?:&&|\|\|)\s|\s\|\s\w/, 1],
    [/(?:^|\s)--?[a-zA-Z][\w-]*(?:=|\s|$)/m, 1],
    [/\$\{?\w+\}?/, 1],
  ],
  Python: [
    [/^\s*def \w+\(.*\)\s*(?:->.*)?:\s*$/m, 4],
    [/^\s*(?:from [\w.]+ )?import [\w., ]+$/m, 2],
    [/^\s*(?:elif|except|class \w+.*:|with .* as \w+:)/m, 3],
    [/\bprint\(|\bself\.|\bNone\b|\bTrue\b|\bFalse\b/, 1],
  ],
  TypeScript: [
    [/^\s*(?:export )?(?:interface|type) \w+(?:<[^>]*>)? ?[={]/m, 4],
    [/\w\??: (?:string|number|boolean|unknown|void|Record<|Promise<)/, 3],
    [/\bas const\b|<\w+>\(/, 1],
  ],
  JavaScript: [
    [/^\s*(?:const|let|var) \w+ ?=/m, 2],
    [/^\s*(?:export )?(?:async )?function\*? ?\w*\(/m, 2],
    [/=>|console\.\w+\(|require\(|\bawait\b|===/, 1],
    [/^\s*import .* from ['"]/m, 2],
  ],
  JSON: [],
  HTML: [
    [/^\s*<!doctype html|<html[\s>]/im, 5],
    [
      /<\/?(?:div|span|p|a|body|head|script|style|ul|li|section|button)[\s>]/i,
      2,
    ],
  ],
  XML: [[/^\s*<\?xml/, 5]],
  CSS: [
    [/^[^{}\n]*[.#]?[\w-]+[^{}\n]*\{\s*$/m, 1],
    [/^\s*[\w-]+: [^;\n]+;\s*$/m, 2],
    [/@media|@import|:root|!important/, 2],
  ],
  SQL: [
    [
      /\b(?:select\s[\s\S]+\sfrom|insert\s+into|create\s+(?:table|index|database|user)|alter\s+table|update\s+\w+\s+set|delete\s+from|grant\s+\w+)\b/i,
      4,
    ],
    [/\bwhere\b|\bjoin\b|\border by\b/i, 1],
  ],
  YAML: [
    [/^---\s*$/m, 1],
    [/^[\w.-]+:(?: .*)?$/m, 1],
    [/^\s+- [\w"']/m, 1],
    [/^\s+[\w.-]+:(?: [^;{}\n]*)?$/m, 1],
  ],
  Dockerfile: [[/^(?:FROM \S+|RUN |COPY |WORKDIR |ENTRYPOINT |CMD \[)/m, 4]],
  Go: [[/^package \w+$|^func (?:\(\w+ \*?\w+\) )?\w+\(/m, 5]],
  Rust: [[/^\s*(?:pub )?fn \w+|\blet mut\b|impl\b.*\{|println!\(/m, 4]],
  Java: [[/\bpublic (?:static )?(?:class|void)\b|System\.out\.println/, 4]],
  PHP: [[/^<\?php/, 6]],
  Ruby: [[/^\s*(?:def \w+[^:(]*$|end$|puts |require ['"])/m, 2]],
  TOML: [[/^\[[\w.-]+\]\s*$/m, 2]],
  Nginx: [[/^\s*(?:server|location \S+|upstream \w+) ?\{|proxy_pass\s/m, 4]],
};

// A document rather than code. Front matter is followed by a blank line and a
// body, which tells it apart from a YAML file of several documents.
const frontMatter = /^---\n(?:[\w-]+:.*\n|[ \t]+.*\n)+---\n[ \t]*\n\s*\S/;
const fencedCode = /^```[\w+#.-]*[ \t]*\n[\s\S]*?^```[ \t]*$/m;
const heading = /^#{2,6} \S/m;
const link = /\[[^\]\n]+\]\([^)\s]+\)/;
// What MDX adds to Markdown: imports, exports and components.
const mdx =
  /^(?:import .+ from ['"]|export (?:const|default) |<[A-Z]\w*[\s/>])/m;

const detectDocument = (text: string): string | null => {
  if (frontMatter.test(text)) return 'MDX';
  if (!fencedCode.test(text) && !(heading.test(text) && link.test(text)))
    return null;
  // Imports inside a fence are an example, not part of the document.
  return mdx.test(text.replace(new RegExp(fencedCode, 'gm'), ''))
    ? 'MDX'
    : 'Markdown';
};

const shebang: [RegExp, string][] = [
  [/^#!.*\b(?:ba|z|da)?sh\b/, 'Shell'],
  [/^#!.*\bpython/, 'Python'],
  [/^#!.*\b(?:node|deno|bun)\b/, 'JavaScript'],
  [/^#!.*\bruby\b/, 'Ruby'],
];

export const detectLanguage = (code: string): string | null => {
  const text = code.slice(0, 5000);
  const trimmed = text.trim();
  if (trimmed.length < 4) return null;
  for (const [pattern, name] of shebang) if (pattern.test(trimmed)) return name;
  if (/^[[{]/.test(trimmed) && code.length <= 5000)
    try {
      JSON.parse(trimmed);
      return 'JSON';
    } catch {
      // Not JSON.
    }
  const document = detectDocument(trimmed);
  if (document) return document;
  let best: string | null = null;
  let bestScore = 0;
  for (const [name, list] of Object.entries(rules)) {
    let score = 0;
    for (const [pattern, weight] of list)
      if (pattern.test(text)) score += weight;
    if (name === 'TypeScript' && score) score += scoreOf('JavaScript', text);
    if (score > bestScore) {
      best = name;
      bestScore = score;
    }
  }
  // One weak hint is not enough to colour a block.
  return bestScore >= 3 ? best : null;
};

const scoreOf = (name: string, text: string) => {
  let score = 0;
  for (const [pattern, weight] of rules[name] ?? [])
    if (pattern.test(text)) score += weight;
  return score;
};
