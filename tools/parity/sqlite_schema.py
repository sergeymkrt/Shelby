"""Схема SQLite, которую создают миграции Alembic старого бота: для снимка бэкапа (packages/db/src/sqlite-schema.ts).

Бэкап старого бота — файл SQLite с той же схемой (включая alembic_version), какая бы БД ни работала.
Новый бот создаёт файл по этим DDL и переносит строки из MySQL в том же порядке таблиц (metadata.sorted_tables).

Запуск — из копии старого бота без .env (как python_fixtures.py):

    cd <папка> && python -X utf8 <этот файл> <коммит> > packages/db/src/sqlite-schema.ts
"""

import asyncio
import json
import sqlite3
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, ".")

from database import Database  # noqa: E402
from database.schema import metadata  # noqa: E402


async def build(path: Path) -> None:
    db = Database(str(path))
    await db.connect()
    try:
        await db.migrate()
    finally:
        await db.close()


def main() -> None:
    source = sys.argv[1] if len(sys.argv) > 1 else "?"
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "schema.db"
        asyncio.run(build(path))
        conn = sqlite3.connect(path)
        try:
            ddl = [row[0] for row in conn.execute(
                "SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid"
            )]
            revision = conn.execute("SELECT version_num FROM alembic_version").fetchone()[0]
        finally:
            conn.close()
    tables = [
        {
            "name": t.name,
            "columns": [c.name for c in t.columns],
            "autoincrement": "id" in t.c and t.c.id.autoincrement is True,
        }
        for t in metadata.sorted_tables
    ]
    out = sys.stdout
    out.write("// Сгенерировано tools/parity/sqlite_schema.py из medicine-bot " + source + ". Не править руками.\n")
    out.write("/** Схема SQLite после миграций Alembic старого бота: снимок бэкапа создаётся по ней. */\n\n")
    out.write(f"export const SQLITE_REVISION = {json.dumps(revision)};\n\n")
    out.write("/** CREATE TABLE / CREATE INDEX в порядке создания. */\n")
    out.write("export const SQLITE_DDL: readonly string[] = " + json.dumps(ddl, ensure_ascii=False, indent=2) + ";\n\n")
    out.write("/** Таблицы в порядке зависимостей (metadata.sorted_tables): колонки и есть ли автоинкремент id. */\n")
    out.write(
        "export const SQLITE_TABLES: readonly { name: string; columns: readonly string[]; autoincrement: boolean }[] = "
        + json.dumps(tables, ensure_ascii=False, indent=2)
        + ";\n"
    )


if __name__ == "__main__":
    main()
