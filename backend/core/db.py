import re
from typing import Any, Optional
from django.db import connection


def _adapt_sql(sql: str) -> str:
    if connection.vendor != "sqlite":
        return sql
    s = re.sub(r"::(text|jsonb|int|integer|uuid|boolean)", "", sql, flags=re.IGNORECASE)
    s = re.sub(r"\bNOW\(\)", "CURRENT_TIMESTAMP", s, flags=re.IGNORECASE)
    s = re.sub(r"\bGREATEST\(", "MAX(", s, flags=re.IGNORECASE)
    s = re.sub(
        r"eta_time\s*\+\s*\(%s\s*\*\s*INTERVAL\s*'1 minute'\)",
        "datetime(eta_time, '+' || %s || ' minutes')",
        s,
        flags=re.IGNORECASE,
    )
    return s


def _dict_rows(cursor) -> list[dict[str, Any]]:
    if not cursor.description:
        return []
    cols = [c[0] for c in cursor.description]
    return [dict(zip(cols, row)) for row in cursor.fetchall()]


def fetch_all(sql: str, params: Optional[list[Any]] = None) -> list[dict[str, Any]]:
    with connection.cursor() as cur:
        cur.execute(_adapt_sql(sql), params or [])
        return _dict_rows(cur)


def fetch_one(sql: str, params: Optional[list[Any]] = None) -> Optional[dict[str, Any]]:
    rows = fetch_all(sql, params)
    return rows[0] if rows else None


def execute(sql: str, params: Optional[list[Any]] = None) -> int:
    with connection.cursor() as cur:
        cur.execute(_adapt_sql(sql), params or [])
        return cur.rowcount
