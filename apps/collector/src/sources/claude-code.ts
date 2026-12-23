import path from 'node:path';

import { count, text, type Source } from './source.ts';

export const claudeCode: Source = {
  name: 'claude-code',
  paths: (home) => [
    path.join(process.env.CLAUDE_CONFIG_DIR ?? path.join(home, '.claude'), 'projects'),
  ],
  markers: ['"usage"', '-title"'],
  read(record) {
    const sessionId = text(record.sessionId);
    if (!sessionId) return null;
    if (record.type === 'custom-title' && text(record.customTitle)) {
      return { kind: 'title', sessionId, title: record.customTitle, rank: 2 };
    }
    if (record.type === 'ai-title' && text(record.aiTitle)) {
      return { kind: 'title', sessionId, title: record.aiTitle, rank: 1 };
    }

    const { message } = record;
    const usage = message?.usage;
    // `<synthetic>` marks messages the tool wrote itself, without a model.
    if (record.type !== 'assistant' || !usage || !text(message.model).match(/^[a-z]/i)) return null;
    return {
      kind: 'response',
      id: `${text(message.id) || text(record.uuid)}:${text(record.requestId)}`,
      sessionId,
      at: text(record.timestamp),
      cwd: text(record.cwd),
      model: message.model,
      agent: text(record.attributionAgent) || (record.isSidechain ? 'subagent' : ''),
      skill: text(record.attributionSkill),
      tokens: {
        input: count(usage.input_tokens),
        cacheWrite: count(usage.cache_creation_input_tokens),
        cacheWriteLong: count(usage.cache_creation?.ephemeral_1h_input_tokens),
        cacheRead: count(usage.cache_read_input_tokens),
        output: count(usage.output_tokens),
      },
      priceFactor: usage.speed === 'fast' ? 2 : 1,
    };
  },
};
