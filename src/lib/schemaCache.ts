/**
 * Keeps what Object Explorer loaded for a distant server on this PC, so it shows at once next time while the
 * current version loads. Holds database, schema, table and column names, never rows or connection strings.
 */
const PREFIX = "localzerosql.schema.";

function read(connectionId: string): Record<string, unknown> {
  try {
    return JSON.parse(window.localStorage.getItem(PREFIX + connectionId) ?? "{}");
  } catch {
    return {};
  }
}

/** Shows the remembered value first, if there is one, then the server's. Without `remember`, just loads. */
export async function loadRemembered<T>(
  remember: boolean,
  connectionId: string,
  key: string,
  load: () => Promise<T>,
  show: (value: T, isRemembered: boolean) => void
): Promise<void> {
  const remembered = remember ? (read(connectionId)[key] as T | undefined) : undefined;
  if (remembered !== undefined) show(remembered, true);

  const current = await load();
  show(current, false);
  if (remember) {
    try {
      window.localStorage.setItem(
        PREFIX + connectionId,
        JSON.stringify({ ...read(connectionId), [key]: current })
      );
    } catch {
      // Storage is full or blocked: the next session loads from the server as usual
    }
  }
}

export function forgetSchema(connectionId: string): void {
  try {
    window.localStorage.removeItem(PREFIX + connectionId);
  } catch {
    // Ignore storage access restrictions
  }
}
