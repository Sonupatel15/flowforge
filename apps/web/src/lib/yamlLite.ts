/**
 * A small YAML reader for the subset infrastructure files use (Kubernetes manifests,
 * CloudFormation templates): block maps and lists, "- key: value" list items, quoted and plain
 * scalars, flow lists/maps on one line, and "|" / ">" block text. Anchors, aliases, multi-line
 * flow collections and complex keys are not supported. Tags such as `!Ref Name` are kept as plain
 * strings ("!Ref Name") so callers can still find the references.
 */

export type YamlValue =
  string | number | boolean | null | YamlValue[] | { [key: string]: YamlValue };

interface Line {
  indent: number;
  text: string;
  /** The raw line without comment stripping, for block scalars. */
  raw: string;
}

function stripComment(line: string): string {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quote) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let current = '';
  for (const char of text) {
    if (quote) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '[' || char === '{') {
      depth++;
    } else if (char === ']' || char === '}') {
      depth--;
    } else if (char === ',' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  if (current.trim()) parts.push(current);
  return parts.map((part) => part.trim());
}

const KEY_PATTERN = /^("(?:[^"\\]|\\.)*"|'[^']*'|[^\s"'#][^:]*?)\s*:(?:\s+(.*))?$/;

function unquote(text: string): string {
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) {
    return text.slice(1, -1).replace(/\\"/g, '"').replace(/\\n/g, '\n');
  }
  if (text.length >= 2 && text.startsWith("'") && text.endsWith("'")) {
    return text.slice(1, -1).replace(/''/g, "'");
  }
  return text;
}

export function parseScalar(raw: string): YamlValue {
  const text = raw.trim();
  if (text.startsWith('[') && text.endsWith(']')) {
    return splitTopLevel(text.slice(1, -1)).map(parseScalar);
  }
  if (text.startsWith('{') && text.endsWith('}')) {
    const result: Record<string, YamlValue> = {};
    for (const part of splitTopLevel(text.slice(1, -1))) {
      const match = /^("[^"]*"|'[^']*'|[^:]+?)\s*:\s*(.*)$/.exec(part);
      if (match) result[unquote(match[1].trim())] = parseScalar(match[2]);
    }
    return result;
  }
  if (text.startsWith('"') || text.startsWith("'")) return unquote(text);
  if (text === '' || text === '~' || text === 'null') return null;
  if (text === 'true') return true;
  if (text === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(text)) return Number(text);
  return text;
}

class Reader {
  private index = 0;

  constructor(private readonly lines: Line[]) {}

  parse(): YamlValue {
    if (this.lines.length === 0) return null;
    return this.parseBlock(this.lines[0].indent);
  }

  private peek(): Line | undefined {
    return this.lines[this.index];
  }

  private parseBlock(indent: number): YamlValue {
    const line = this.peek();
    if (!line) return null;
    if (line.text === '-' || line.text.startsWith('- ')) return this.parseList(indent);
    return this.parseMap(indent);
  }

  private parseNested(parentIndent: number, allowSameIndentList: boolean): YamlValue {
    const next = this.peek();
    if (!next) return null;
    const isList = next.text === '-' || next.text.startsWith('- ');
    if (
      next.indent > parentIndent ||
      (allowSameIndentList && next.indent === parentIndent && isList)
    ) {
      return this.parseBlock(next.indent);
    }
    return null;
  }

  private parseBlockScalar(parentIndent: number, folded: boolean): string {
    const collected: string[] = [];
    let blockIndent: number | null = null;
    while (this.peek() && (this.peek() as Line).indent > parentIndent) {
      const line = this.peek() as Line;
      blockIndent ??= line.indent;
      collected.push(line.raw.slice(blockIndent));
      this.index++;
    }
    return collected.join(folded ? ' ' : '\n');
  }

  private parseList(indent: number): YamlValue[] {
    const items: YamlValue[] = [];
    while (this.peek()) {
      const line = this.peek() as Line;
      if (line.indent !== indent || !(line.text === '-' || line.text.startsWith('- '))) break;
      const rest = line.text.slice(1).trimStart();
      if (rest === '') {
        this.index++;
        items.push(this.parseNested(indent, false));
      } else if (KEY_PATTERN.test(rest) && !rest.startsWith('{') && !rest.startsWith('[')) {
        // "- key: value": the item is a map whose keys line up with "key".
        const offset = line.text.length - rest.length;
        this.lines[this.index] = { indent: indent + offset, text: rest, raw: line.raw };
        items.push(this.parseMap(indent + offset));
      } else {
        this.index++;
        items.push(parseScalar(rest));
      }
    }
    return items;
  }

  private parseMap(indent: number): Record<string, YamlValue> {
    const result: Record<string, YamlValue> = {};
    while (this.peek()) {
      const line = this.peek() as Line;
      if (line.indent < indent) break;
      if (line.indent > indent) {
        // Unexpected deeper line: skip it rather than fail on files we only partly understand.
        this.index++;
        continue;
      }
      if (line.text === '-' || line.text.startsWith('- ')) break;
      const match = KEY_PATTERN.exec(line.text);
      this.index++;
      if (!match) continue;
      const key = unquote(match[1].trim());
      const rest = (match[2] ?? '').trim();
      if (rest === '') {
        result[key] = this.parseNested(indent, true);
      } else if (/^[|>][+-]?\d*$/.test(rest)) {
        result[key] = this.parseBlockScalar(indent, rest.startsWith('>'));
      } else {
        result[key] = parseScalar(rest);
      }
    }
    return result;
  }
}

/** Parses one YAML document. */
export function parseYaml(text: string): YamlValue {
  const lines: Line[] = [];
  for (const raw of text.split(/\r?\n/)) {
    if (/^\s*(---|\.\.\.)\s*$/.test(raw)) continue;
    const stripped = stripComment(raw).replace(/\s+$/, '');
    if (!stripped.trim() || stripped.trimStart().startsWith('%')) continue;
    const indent = stripped.length - stripped.trimStart().length;
    lines.push({ indent, text: stripped.trim(), raw });
  }
  return new Reader(lines).parse();
}

/** Parses a multi-document YAML stream ("---" separated). Empty documents are dropped. */
export function parseYamlDocuments(text: string): YamlValue[] {
  return text
    .split(/^---[^\n]*$/m)
    .map((doc) => parseYaml(doc))
    .filter((doc) => doc !== null);
}

export function isYamlMap(value: YamlValue | undefined): value is { [key: string]: YamlValue } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
