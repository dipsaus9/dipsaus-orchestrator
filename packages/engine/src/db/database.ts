// The central state database (0007): open `<state>/dipo.db`, migrate it to the binary's head, and
// hand each office a handle bound to its `office_id`.

import type { Clock, OfficeId } from "@dipsaus-orchestrator/contract";

import {
  openReadOnlySqlite,
  openSqlite,
  type OpenSqliteOptions,
  type SqliteConnection,
} from "../platform/sqlite";

import { migrate, type MigrateResult, type Migration, refuseBeforeSquash } from "./migrations";
import { OfficeHandle } from "./office";
import { MIGRATIONS } from "./schema";

export interface OpenStateDatabaseOptions extends OpenSqliteOptions {
  readonly clock: Clock;
  /** The binary version, recorded with each applied migration. */
  readonly engineVersion: string;
  /** Replaces the compiled-in migrations, for tests. */
  readonly migrations?: readonly Migration[];
}

export interface StateDatabase {
  /** The one connection; software-level code (office list, migrations) uses it directly. */
  readonly connection: SqliteConnection;
  readonly migration: MigrateResult;
  /** A handle for one office's engine instance. */
  office(officeId: OfficeId): OfficeHandle;
  /**
   * A handle for one office on the second, read-only connection (0007, 0025), opened at the first
   * call: what the chat's tool handlers read through, so none of them can write.
   */
  readOffice(officeId: OfficeId): OfficeHandle;
  close(): void;
  /**
   * The daemon's exit close (DIPO-87), run on every exit path that reaches the daemon's final
   * cleanup, a clean stop or not: checkpoint (TRUNCATE), then close, leaving no `-wal` or `-shm`
   * file. Never throws; a failure is logged at warn on the database logger.
   */
  shutdown(): void;
}

/**
 * Opens and migrates the state database. Throws when the file cannot be used: network
 * filesystem, a database from before the squash (refused before it is opened, so nothing is
 * written next to it), a newer schema, an edited migration or a failed step.
 */
export async function openStateDatabase(options: OpenStateDatabaseOptions): Promise<StateDatabase> {
  refuseBeforeSquash(options.stateDir);
  const connection = await openSqlite(options);
  try {
    const migration = await migrate(connection, {
      migrations: options.migrations ?? MIGRATIONS,
      clock: options.clock,
      logger: options.logger,
      engineVersion: options.engineVersion,
    });
    let reader: SqliteConnection | null = null;
    const closeReader = (): void => {
      reader?.shutdown(options.logger);
      reader = null;
    };
    return {
      connection,
      migration,
      office: (officeId) => new OfficeHandle(connection, officeId),
      readOffice: (officeId) => {
        reader ??= openReadOnlySqlite(connection.path);
        return new OfficeHandle(reader, officeId);
      },
      close: () => {
        closeReader();
        connection.close();
      },
      shutdown: () => {
        closeReader();
        connection.shutdown(options.logger);
      },
    };
  } catch (error) {
    connection.close();
    throw error;
  }
}
