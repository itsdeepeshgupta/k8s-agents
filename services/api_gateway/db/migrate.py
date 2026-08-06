"""Applies schema.sql to the database at DATABASE_URL.

Usage:
    python -m services.api_gateway.db.migrate
"""

import asyncio
import os
from pathlib import Path

import asyncpg

DATABASE_URL = os.environ.get(
    "DATABASE_URL", "postgresql://sre:devpassword@localhost:5432/k8s_sre"
)
SCHEMA_PATH = Path(__file__).parent / "schema.sql"


async def migrate() -> None:
    schema_sql = SCHEMA_PATH.read_text(encoding="utf-8")
    conn = await asyncpg.connect(DATABASE_URL)
    try:
        await conn.execute(schema_sql)
    finally:
        await conn.close()
    print(f"Applied {SCHEMA_PATH.name} to {DATABASE_URL}")


if __name__ == "__main__":
    asyncio.run(migrate())
