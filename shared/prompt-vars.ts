export type PromptVarKind = 'text' | 'select' | 'textarea';

export interface PromptVariable {
  name: string;
  kind: PromptVarKind;
  defaultValue: string;
  options?: string[];
}

const PLACEHOLDER_RE = /\{\{([^{}]+)\}\}/g;
const NAME_AND_REST_RE = /^\s*([\p{L}\p{N}_.-]+)\s*(.*)$/u;

function parsePlaceholderBody(rawBody: string): PromptVariable | null {
  const match = NAME_AND_REST_RE.exec(rawBody);
  if (!match) {
    return null;
  }

  const name = match[1];
  if (!name) {
    return null;
  }

  const rest = (match[2] ?? '').trim();
  if (rest.length === 0) {
    return { name, kind: 'text', defaultValue: '' };
  }

  if (rest.startsWith('=')) {
    return {
      name,
      kind: 'text',
      defaultValue: rest.slice(1).trim(),
    };
  }

  if (rest === ':textarea') {
    return { name, kind: 'textarea', defaultValue: '' };
  }

  if (rest.startsWith('|')) {
    const options = rest
      .slice(1)
      .split('|')
      .map((opt) => opt.trim())
      .filter((opt) => opt.length > 0);

    if (options.length === 0) {
      return null;
    }

    return {
      name,
      kind: 'select',
      defaultValue: options[0] ?? '',
      options,
    };
  }

  return null;
}

/**
 * Extracts template variables in order of first appearance, deduplicating by name.
 * Supported syntaxes: {{name}}, {{name=default}}, {{name|opt1|opt2}}, {{name:textarea}}.
 */
export function extractPromptVars(template: string): PromptVariable[] {
  const seen = new Map<string, PromptVariable>();

  for (const match of template.matchAll(PLACEHOLDER_RE)) {
    const rawBody = match[1];
    if (rawBody === undefined) {
      continue;
    }
    const parsed = parsePlaceholderBody(rawBody);
    if (!parsed || seen.has(parsed.name)) {
      continue;
    }
    seen.set(parsed.name, parsed);
  }

  return [...seen.values()];
}

/**
 * Renders a prompt template in a single pass without double interpolation.
 * Omitted values fall back to the first definition's defaultValue.
 */
export function renderPromptTemplate(
  template: string,
  values: Record<string, string | undefined> = {}
): string {
  const canonical = new Map<string, PromptVariable>();
  for (const variable of extractPromptVars(template)) {
    canonical.set(variable.name, variable);
  }

  return template.replace(PLACEHOLDER_RE, (fullMatch, rawBody: string) => {
    const parsed = parsePlaceholderBody(rawBody);
    if (!parsed) {
      return fullMatch;
    }

    if (Object.hasOwn(values, parsed.name)) {
      const provided = values[parsed.name];
      if (provided !== undefined) {
        return provided;
      }
    }

    const def = canonical.get(parsed.name) ?? parsed;
    return def.defaultValue;
  });
}
