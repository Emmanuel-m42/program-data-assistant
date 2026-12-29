import json

from program_data_assistant import db
from program_data_assistant.overview import views
from program_data_assistant.tools import VIEWS, Toolbox


def test_views_export_matches_get_view_and_is_current():
    with db.connect_reader() as conn:
        data = views(conn)
    assert set(data["views"]) == set(VIEWS)
    daily = data["views"]["v_daily_doors"]
    r = Toolbox().run("get_view", {"view": "v_daily_doors"})
    assert daily["columns"] == r.columns
    assert daily["rows"] == json.loads(json.dumps(r.rows, default=str))
    assert {d["id"] for d in data["documents"]} >= {"qc-rules#gaps", "program-plan#pace-and-projection"}
    # The copy the web app ships (uv run pda-views) is the same as the database's.
    shipped = json.loads((db.REPO / "web" / "src" / "lib" / "demo" / "views.json").read_text())
    assert shipped == json.loads(json.dumps(data)), "views.json is behind the database: run `uv run pda-views`"
