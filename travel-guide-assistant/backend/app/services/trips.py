"""SQLite-backed storage for saved itineraries."""
import json
import os
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

from app.models.schemas import Itinerary, Trip


class TripVersionConflict(Exception):
    """The saved trip no longer matches the editor’s loaded version."""


class TripStore:
    def __init__(self, db_path: str | Path | None = None) -> None:
        default_path = Path(__file__).resolve().parents[2] / "data" / "trips.db"
        self.db_path = str(db_path or os.getenv("TRAVELMATE_DB_PATH") or default_path)
        self._connection: sqlite3.Connection | None = None
        if self.db_path != ":memory:":
            Path(self.db_path).parent.mkdir(parents=True, exist_ok=True)
        self._initialize()

    def _connect(self) -> sqlite3.Connection:
        if self._connection is None:
            self._connection = sqlite3.connect(self.db_path, check_same_thread=False)
            self._connection.row_factory = sqlite3.Row
        return self._connection

    def _initialize(self) -> None:
        connection = self._connect()
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS trips (
                id TEXT PRIMARY KEY,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                payload TEXT NOT NULL
            )
            """
        )
        connection.commit()

    @staticmethod
    def _now() -> datetime:
        return datetime.now(timezone.utc)

    @staticmethod
    def _to_trip(row: sqlite3.Row) -> Trip:
        payload = json.loads(row["payload"])
        return Trip(
            id=row["id"],
            created_at=datetime.fromisoformat(row["created_at"]),
            updated_at=datetime.fromisoformat(row["updated_at"]),
            **payload,
        )

    def _find_row(self, trip_id: str) -> sqlite3.Row | None:
        return self._connect().execute(
            "SELECT id, created_at, updated_at, payload FROM trips WHERE id = ?",
            (trip_id,),
        ).fetchone()

    def create(self, itinerary: Itinerary, *, idempotency_key: str | None = None) -> Trip:
        now = self._now().isoformat()
        # Keep caller keys separate from legacy random IDs. The primary key
        # deduplicates even if two retries reach different server processes.
        trip_id = f"save-{idempotency_key}" if idempotency_key else uuid4().hex
        connection = self._connect()
        with connection:
            connection.execute(
                "INSERT INTO trips (id, created_at, updated_at, payload) VALUES (?, ?, ?, ?) "
                "ON CONFLICT(id) DO NOTHING",
                (trip_id, now, now, json.dumps(itinerary.model_dump(mode="json"), ensure_ascii=False)),
            )
            row = self._find_row(trip_id)
            assert row is not None
            return self._to_trip(row)

    def list(self) -> list[Trip]:
        rows = self._connect().execute(
            "SELECT id, created_at, updated_at, payload FROM trips ORDER BY updated_at DESC, rowid DESC"
        ).fetchall()
        return [self._to_trip(row) for row in rows]

    def get(self, trip_id: str) -> Trip | None:
        row = self._find_row(trip_id)
        return self._to_trip(row) if row else None

    def update(
        self, trip_id: str, itinerary: Itinerary, *, expected_updated_at: datetime | None = None
    ) -> Trip | None:
        connection = self._connect()
        with connection:
            # Lock before reading the revision so concurrent writers cannot both pass.
            connection.execute("BEGIN IMMEDIATE")
            existing = self._find_row(trip_id)
            if existing is None:
                return None
            previous = datetime.fromisoformat(existing["updated_at"])
            if expected_updated_at is not None and expected_updated_at != previous:
                raise TripVersionConflict
            updated = Trip(
                id=trip_id,
                created_at=datetime.fromisoformat(existing["created_at"]),
                updated_at=max(self._now(), previous + timedelta(microseconds=1)),
                **itinerary.model_dump(),
            )
            connection.execute(
                "UPDATE trips SET updated_at = ?, payload = ? WHERE id = ?",
                (
                    updated.updated_at.isoformat(),
                    json.dumps(itinerary.model_dump(mode="json"), ensure_ascii=False),
                    trip_id,
                ),
            )
            return updated

    def close(self) -> None:
        if self._connection is not None:
            self._connection.close()
            self._connection = None


trip_store = TripStore()
