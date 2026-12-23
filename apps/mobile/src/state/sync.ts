import type { SQLiteDatabase } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { exchangeChanges, isWrongToken } from '@/api/server';
import { syncDatabase } from '@/db/sync';

import { useConnection } from './connection';

export interface SyncStatus {
  syncedAt: Date | null;
  /** Why the last attempt failed. Nothing is lost: changes wait on the phone. */
  problem: 'offline' | 'token' | null;
}

/**
 * Keeps the phone and the server the same: on start, on return to the app and
 * every minute while it is open. Call `sync` after a change or on request;
 * it resolves to `false` if the attempt failed.
 */
export function useSync(db: SQLiteDatabase, onChange: () => Promise<void>) {
  const { connection } = useConnection();
  const [status, setStatus] = useState<SyncStatus>({ syncedAt: null, problem: null });
  const queue = useRef<{ running: Promise<boolean>; next: Promise<boolean> | null }>({
    running: Promise.resolve(true),
    next: null,
  });

  const sync = useCallback((): Promise<boolean> => {
    if (!connection) return Promise.resolve(true);
    const run = async () => {
      try {
        const changed = await syncDatabase(db, (request) => exchangeChanges(connection, request));
        if (changed) await onChange();
        setStatus({ syncedAt: new Date(), problem: null });
        return true;
      } catch (error) {
        const problem = isWrongToken(error) ? 'token' : 'offline';
        setStatus(({ syncedAt }) => ({ syncedAt, problem }));
        return false;
      }
    };
    // One at a time. A change made during a run may have missed it, so one more follows.
    const { current } = queue;
    current.next ??= current.running.then(() => {
      current.next = null;
      current.running = run();
      return current.running;
    });
    return current.next;
  }, [connection, db, onChange]);

  useEffect(() => {
    const whenActive = () => {
      if (AppState.currentState === 'active') void sync();
    };
    void sync();
    const timer = setInterval(whenActive, 60_000);
    const subscription = AppState.addEventListener('change', whenActive);
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [sync]);

  return { sync, status: connection ? status : null };
}
