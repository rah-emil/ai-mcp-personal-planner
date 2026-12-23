import { createReadStream, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

import { costOf } from './pricing.ts';
import { createProjectResolver } from './project.ts';
import type { Source } from './sources/source.ts';
import type { Store } from './store.ts';

interface LogFile {
  file: string;
  size: number;
  created: number;
}

/**
 * Oldest first: a resumed session starts with a copy of the original, and the
 * copied answers must stay with the session that produced them.
 */
function logFiles(target: string): LogFile[] {
  const stats = statSync(target, { throwIfNoEntry: false });
  if (!stats) return [];
  const files = stats.isFile()
    ? [target]
    : readdirSync(target, { withFileTypes: true, recursive: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith('.jsonl'))
        .map((entry) => path.join(entry.parentPath, entry.name));
  return files
    .flatMap((file) => {
      const info = statSync(file, { throwIfNoEntry: false });
      return info ? [{ file, size: info.size, created: info.birthtimeMs }] : [];
    })
    .sort((a, b) => a.created - b.created);
}

/** Complete lines from `offset` on, each with the position right after it. */
async function* linesFrom(file: string, offset: number): AsyncGenerator<[Buffer, number]> {
  let rest: Buffer[] = [];
  let position = offset;
  for await (const chunk of createReadStream(file, { start: offset, highWaterMark: 1 << 20 })) {
    let start = 0;
    for (let end = chunk.indexOf(10); end !== -1; end = chunk.indexOf(10, start)) {
      const tail = chunk.subarray(start, end);
      const line = rest.length > 0 ? Buffer.concat([...rest, tail]) : tail;
      rest = [];
      position += line.length + 1;
      yield [line, position];
      start = end + 1;
    }
    if (start < chunk.length) rest.push(chunk.subarray(start));
  }
}

/** Reads what was added to the logs since the last run. */
export async function scan(store: Store, sources: Source[], home: string): Promise<void> {
  const projectOf = createProjectResolver(home);
  for (const source of sources) {
    for (const target of source.paths(home)) {
      for (const { file, size } of logFiles(target)) {
        let { offset, context } = store.position(file);
        // A shorter file was rewritten: start over, known answers are not counted again.
        if (size < offset) [offset, context] = [0, {}];
        if (size === offset) continue;

        const found: NonNullable<ReturnType<Source['read']>>[] = [];
        for await (const [line, position] of linesFrom(file, offset)) {
          offset = position;
          if (!source.markers.some((marker) => line.includes(marker))) continue;
          let item: ReturnType<Source['read']>;
          try {
            item = source.read(JSON.parse(line.toString('utf8')), context);
          } catch {
            continue;
          }
          if (item) found.push(item);
        }

        store.transaction(() => {
          for (const item of found) {
            if (item.kind === 'title') {
              store.addTitle(source.name, item);
            } else if (/^\d{4}-\d\d-\d\dT\d\d:/.test(item.at)) {
              const { input, cacheWrite, cacheRead, output } = item.tokens;
              store.addResponse({
                id: item.id,
                source: source.name,
                sessionId: item.sessionId,
                hour: `${item.at.slice(0, 13)}:00`,
                project: projectOf(item.cwd),
                model: item.model,
                agent: item.agent,
                skill: item.skill,
                input,
                cacheWrite,
                cacheRead,
                output,
                cost: costOf(item.model, item.tokens, item.priceFactor),
              });
            }
          }
          store.savePosition(file, offset, context);
        });
      }
    }
  }
}
