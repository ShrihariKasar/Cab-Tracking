from pathlib import Path
from django.core.management.base import BaseCommand
from django.db import connection


class Command(BaseCommand):
    help = "Apply SQL migrations from core/migrations_sql"

    def handle(self, *args, **options):
        mig_dir = Path(__file__).resolve().parents[2] / "migrations_sql"
        if connection.vendor == "sqlite":
            schema_sql = (mig_dir / "sqlite_schema.sql").read_text(encoding="utf-8")
            with connection.cursor() as cur:
                for stmt in [s.strip() for s in schema_sql.split(";") if s.strip()]:
                    cur.execute(stmt)
            self.stdout.write(self.style.SUCCESS("Applied SQLite schema: sqlite_schema.sql"))
            return

        files = sorted(f for f in mig_dir.iterdir() if f.suffix == ".sql" and f.name != "sqlite_schema.sql")
        with connection.cursor() as cur:
            for f in files:
                cur.execute(f.read_text(encoding="utf-8"))
        self.stdout.write(self.style.SUCCESS(f"Applied PostgreSQL migrations: {', '.join(f.name for f in files)}"))
