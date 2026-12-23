import { claudeCode } from './claude-code.ts';
import { codex } from './codex.ts';
import type { Source } from './source.ts';

/** To support another tool, write a reader next to these and add it here. */
export const SOURCES: Source[] = [claudeCode, codex];
