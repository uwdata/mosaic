from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING, Any

from mosaic_widget import MosaicWidget

if TYPE_CHECKING:
    import pytest


def test_preagg_returns_stable_reference(monkeypatch: pytest.MonkeyPatch) -> None:
    widget = MosaicWidget()
    sent: list[dict[str, Any]] = []
    monkeypatch.setattr(
        widget, "send", lambda content, buffers=None: sent.append(content)
    )
    request: Any = {"type": "preagg", "sql": "SELECT 42 AS answer", "uuid": "1"}

    widget._handle_custom_msg(request, [])
    widget._handle_custom_msg(request, [])

    first, second = sent
    catalog, schema, table = first["reference"]
    assert (catalog, schema) == ("memory", "mosaic")
    assert second["reference"] == first["reference"]
    assert datetime.fromisoformat(first["createdAt"]).tzinfo is not None
    assert widget.con.execute(f'SELECT answer FROM mosaic."{table}"').fetchall() == [
        (42,)
    ]


def test_preagg_in_database_named_mosaic(monkeypatch: pytest.MonkeyPatch) -> None:
    widget = MosaicWidget()
    sent: list[dict[str, Any]] = []
    monkeypatch.setattr(
        widget, "send", lambda content, buffers=None: sent.append(content)
    )
    request: Any = {"type": "preagg", "sql": "SELECT 7 AS answer", "uuid": "1"}

    widget.con.execute("ATTACH ':memory:' AS mosaic")
    try:
        widget._handle_custom_msg(request, [])
    finally:
        widget.con.execute("DETACH mosaic")

    assert sent[0]["reference"][:2] == ["memory", "mosaic"]


def test_preagg_in_configured_schema(monkeypatch: pytest.MonkeyPatch) -> None:
    widget = MosaicWidget(preagg_schema="custom")
    sent: list[dict[str, Any]] = []
    monkeypatch.setattr(
        widget, "send", lambda content, buffers=None: sent.append(content)
    )
    request: Any = {"type": "preagg", "sql": "SELECT 7 AS answer", "uuid": "1"}

    widget._handle_custom_msg(request, [])

    catalog, schema, table = sent[0]["reference"]
    assert (catalog, schema) == ("memory", "custom")
    assert widget.con.execute(f'SELECT answer FROM custom."{table}"').fetchall() == [
        (7,)
    ]
