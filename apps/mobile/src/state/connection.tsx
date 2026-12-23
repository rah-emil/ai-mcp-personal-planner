import { createContext, use, useEffect, useState, type ReactNode } from 'react';

import { forgetDevice } from '@/api/push';
import { loadConnection, storeConnection, type Connection } from '@/api/server';

interface ConnectionState {
  /** `undefined` until the Keychain has been read. */
  connection: Connection | null | undefined;
  setConnection: (connection: Connection | null) => Promise<void>;
}

const ConnectionContext = createContext<ConnectionState | null>(null);

export function ConnectionProvider({ children }: { children: ReactNode }) {
  const [connection, setValue] = useState<Connection | null>();

  useEffect(() => {
    loadConnection().then(setValue, () => setValue(null));
  }, []);

  const setConnection = async (next: Connection | null) => {
    // Best effort: a server that is already gone must not block the change.
    if (connection && connection.url !== next?.url) void forgetDevice(connection).catch(() => {});
    await storeConnection(next);
    setValue(next);
  };
  return <ConnectionContext value={{ connection, setConnection }}>{children}</ConnectionContext>;
}

export function useConnection(): ConnectionState {
  const state = use(ConnectionContext);
  if (!state) throw new Error('useConnection must be used inside ConnectionProvider');
  return state;
}
