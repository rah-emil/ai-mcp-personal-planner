/**
 * Turns a project name into the key agents look it up by:
 * `AI MCP: Personal Planner` -> `ai-mcp-personal-planner`.
 * Letters of any alphabet are kept, so Cyrillic names work too.
 */
export function projectKey(name: string): string {
  return name
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .slice(0, 64)
    .replace(/^-+|-+$/g, '');
}
