import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";

export function collection() {
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations")
    .filter((f) => f.endsWith(".sql"))
    .sort())
    db.exec(readFileSync("migrations/" + file, "utf8"));
  return db;
}

// Minimal D1 adapter for isolated handler tests. Keep batch order and rollback.
export function databaseBinding(db) {
  return {
    prepare(sql) {
      const statement = db.prepare(sql);
      const bind = (...args) => ({
        bind,
        first: async () => statement.get(...args) ?? null,
        run: async () => ({ meta: statement.run(...args), results: [] }),
        all: async () => ({ results: statement.all(...args) }),
        execute: () =>
          statement.columns().length
            ? { results: statement.all(...args) }
            : { meta: statement.run(...args), results: [] },
      });
      return bind();
    },
    async batch(statements) {
      db.exec("BEGIN");
      try {
        const results = statements.map((statement) => statement.execute());
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
