import "server-only";

import { createDatabase, type Database } from "@shelby/db/site";
import { readEnv } from "./env";

// Один пул на процесс; в `next dev` модули перезагружаются, поэтому пул живёт в globalThis.
const holder = globalThis as unknown as { shelbyDatabase?: Database };

export function getDatabase(): Database {
  holder.shelbyDatabase ??= createDatabase(readEnv().databaseUrl);
  return holder.shelbyDatabase;
}

export const getDb = () => getDatabase().db;
