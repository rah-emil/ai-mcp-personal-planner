import path from 'node:path';

import { count, text, type Source } from './source.ts';

export const codex: Source = {
  name: 'codex',
  paths: (home) => {
    const root = process.env.CODEX_HOME ?? path.join(home, '.codex');
    return ['sessions', 'archived_sessions', 'session_index.jsonl'].map((name) =>
      path.join(root, name),
    );
  },
  markers: ['"token_usage_record"', '"turn_context"', '"session_meta"', '"thread_name"'],
  read(record, context) {
    if (text(record.thread_name) && text(record.id)) {
      return { kind: 'title', sessionId: record.id, title: record.thread_name, rank: 1 };
    }
    const payload = record.payload;
    if (!payload) return null;

    // The session, folder and model come in separate records before the usage they apply to.
    if (record.type === 'session_meta') {
      context.sessionId = text(payload.id);
      context.cwd = text(payload.cwd);
      const subagent = payload.source?.subagent;
      context.agent = subagent ? text(subagent) || text(subagent.other) || 'subagent' : '';
    }
    if (record.type === 'turn_context') {
      context.cwd = text(payload.cwd) || context.cwd;
      context.model = text(payload.model) || context.model;
    }
    const { usage } = payload;
    if (record.type !== 'token_usage_record' || !usage || !context.model) return null;

    const cacheRead = count(usage.cached_input_tokens);
    const cacheWrite = count(usage.cache_write_input_tokens);
    return {
      kind: 'response',
      id: text(payload.response_id) || `${text(payload.turn_id)}:${text(record.timestamp)}`,
      sessionId: context.sessionId || text(payload.session_id),
      at: text(record.timestamp),
      cwd: context.cwd ?? '',
      model: context.model,
      agent: context.agent ?? '',
      skill: '',
      tokens: {
        // Here `input_tokens` is the whole prompt, cache included.
        input: Math.max(0, count(usage.input_tokens) - cacheRead - cacheWrite),
        cacheWrite,
        cacheWriteLong: 0,
        cacheRead,
        output: count(usage.output_tokens),
      },
      priceFactor: 1,
    };
  },
};
