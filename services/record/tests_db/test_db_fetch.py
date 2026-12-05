"""The fetcher end to end: a placeholder record and a task for `fetcher`, a site on this machine,
and what each outcome leaves on the record. Signed in as hq_record. No test reaches the internet:
every name goes to a local server, and only its address is let through the guard."""

import hashlib
import json
from pathlib import Path
from typing import Any

from db_support import (
    Harness,
    beat_of,
    in_db,
    one,
    owner,
    passages_of,
    record_row,
    steps_of,
    task_row,
)
from site_server import ARTICLE, HOME, Site, local_fetcher, serving

from record_service.storage import raw_key


async def fetch(
    h: Harness, site: Site, path: str, *, host: str = "ornek-site.test", **config: Any
) -> tuple[str, str, str]:
    """One fetcher task on a new placeholder, run to its end. Returns (brain, record, task)."""
    brain = await h.brain()
    return await fetch_in(h, site, brain, site.url(path, host), **config)


async def fetch_in(
    h: Harness, site: Site, brain: str, url: str, fetcher: Any = None, **config: Any
) -> tuple[str, str, str]:
    record = await h.placeholder(brain, url)
    task_id = await h.task(brain, record, worker="fetcher")
    tmp = h.store.root.parent / "fetching"
    tmp.mkdir(exist_ok=True)
    runner = h.runner(fetcher=fetcher or local_fetcher(tmp, **config))
    assert await runner.run_once()
    return brain, record, task_id


def meta(row: Any) -> dict[str, Any]:
    return json.loads(row["meta"])  # type: ignore[no-any-return]


@in_db
async def test_a_page_is_fetched_kept_read_and_its_passages_written(h: Harness) -> None:
    with serving() as site:
        brain, record, task_id = await fetch(h, site, "/")
        row = await record_row(record)
        task = await task_row(task_id)
        assert task["state"] == "done"
        assert row["state"] == "parsed" and row["mime"] == "text/html"
        assert row["title"] == "Örnek Lojistik"
        assert row["lang"] == "tr"
        assert row["url"] == site.url("/") and row["fetched_at"] is not None
        # The raw bytes sit where a dropped file's sit, under the page's own SHA-256.
        assert row["sha256"] == hashlib.sha256(HOME).hexdigest()
        assert row["storage_key"] == raw_key(brain, row["sha256"])
        assert (h.store.root / row["storage_key"]).read_bytes() == HOME
        assert row["bytes"] == len(HOME)
        assert row["text_key"] is not None
        stored = (h.store.root / row["text_key"]).read_text(encoding="utf-8")
        assert "Örnek Lojistik hakkında" in stored and "Ana sayfa" not in stored
        assert "Telif hakkı" not in stored and "- Depolama" in stored
        assert len(await passages_of(record)) >= 1
        got = meta(row)
        assert got["http_status"] == 200 and got["content_type"] == "text/html"
        assert "reason" not in got and "ai_addressed" not in got
        assert row["sensitivity"] == 1  # a crawled page keeps the level its placeholder had
        steps = await steps_of(task_id)
        assert [(s["worker"], s["verb"], s["state"]) for s in steps] == [
            ("fetcher", "fetched", "ok"),
            ("fetcher", "read", "ok"),
        ]
        assert await beat_of(task_id) is None


@in_db
async def test_a_page_with_no_title_of_its_own_is_titled_by_its_address(h: Harness) -> None:
    with serving() as site:
        _, record, _ = await fetch(h, site, "/basliksiz")
        row = await record_row(record)
        assert row["state"] == "parsed" and row["title"] == site.url("/basliksiz")


@in_db
async def test_a_redirect_is_followed_and_the_final_address_is_kept_in_meta(h: Harness) -> None:
    with serving() as site:
        _, record, _ = await fetch(h, site, "/yonlendir")
        row = await record_row(record)
        assert row["state"] == "parsed"
        assert meta(row)["final_url"] == site.url("/")
        assert row["url"] == site.url("/yonlendir")


@in_db
async def test_a_pdf_goes_through_the_existing_pdf_reading(h: Harness) -> None:
    with serving() as site:
        _, record, task_id = await fetch(h, site, "/rapor.pdf")
        row = await record_row(record)
        assert row["state"] == "parsed" and row["mime"] == "application/pdf"
        assert row["pages"] == 1 and row["title"] == site.url("/rapor.pdf")  # it states none
        assert meta(row)["content_type"] == "application/pdf"
        assert (await task_row(task_id))["state"] == "done"


@in_db
async def test_robots_txt_that_refuses_the_path_skips_the_record(h: Harness) -> None:
    with serving() as site:
        _, record, task_id = await fetch(h, site, "/gizli")
        row = await record_row(record)
        assert row["state"] == "skipped" and row["sha256"] is None and row["storage_key"] is None
        assert meta(row)["reason"] == "robots"
        assert (await task_row(task_id))["state"] == "done"
        assert site.paths() == ["/robots.txt"]
        steps = await steps_of(task_id)
        assert [(s["verb"], s["state"], s["error"]) for s in steps] == [
            ("fetched", "skipped", "robots")
        ]


@in_db
async def test_a_host_on_the_never_list_is_skipped_and_nothing_is_asked(h: Harness) -> None:
    with serving() as site:
        for url in ("https://www.linkedin.com/company/ornek", "https://instagram.com/ornek"):
            brain = await h.brain()
            record = await h.placeholder(brain, url)
            task_id = await h.task(brain, record, worker="fetcher")
            assert await h.runner(fetcher=local_fetcher()).run_once()
            row = await record_row(record)
            assert (row["state"], meta(row)["reason"]) == ("skipped", "never_listed")
            assert (await task_row(task_id))["state"] == "done"
        assert site.seen == []


@in_db
async def test_an_address_with_credentials_is_skipped(h: Harness) -> None:
    with serving() as site:
        brain = await h.brain()
        record = await h.placeholder(brain, f"http://ad:parola@ornek-site.test:{site.port}/")
        await h.task(brain, record, worker="fetcher")
        assert await h.runner(fetcher=local_fetcher()).run_once()
        row = await record_row(record)
        assert (row["state"], meta(row)["reason"]) == ("skipped", "credentials_in_address")
        assert site.seen == []


@in_db
async def test_a_name_that_points_inside_a_network_fails_as_a_refused_address(h: Harness) -> None:
    with serving() as site:
        _, record, task_id = await fetch(h, site, "/", host="ornek-ic.test")
        row = await record_row(record)
        assert (row["state"], meta(row)["reason"]) == ("failed", "refused_address")
        task = await task_row(task_id)
        assert task["state"] == "failed" and "inside a network" in task["handover"]
        assert site.seen == []


@in_db
async def test_a_redirect_from_a_public_address_to_a_private_one_fails(h: Harness) -> None:
    with serving() as site:
        for path in ("/ic", "/metadata"):
            _, record, _ = await fetch(h, site, path)
            row = await record_row(record)
            assert (row["state"], meta(row)["reason"]) == ("failed", "refused_address"), path
            assert row["storage_key"] is None
        assert "/gizli-ag" not in site.paths()


@in_db
async def test_an_http_error_fails_the_record_and_keeps_the_status(h: Harness) -> None:
    with serving() as site:
        for path, status in (("/yok", 404), ("/bozuk", 500)):
            _, record, task_id = await fetch(h, site, path)
            row = await record_row(record)
            assert (row["state"], meta(row)["reason"], meta(row)["http_status"]) == (
                "failed",
                "http_error",
                status,
            )
            assert (await task_row(task_id))["state"] == "failed"


@in_db
async def test_a_slow_page_fails_as_a_timeout(h: Harness) -> None:
    with serving() as site:
        _, record, _ = await fetch(h, site, "/yavas", read_timeout=0.4, total_timeout=0.8)
        row = await record_row(record)
        assert (row["state"], meta(row)["reason"]) == ("failed", "timeout")


@in_db
async def test_a_page_over_the_size_cap_fails_as_too_large(h: Harness) -> None:
    with serving() as site:
        site.huge = 2 * 1024 * 1024
        _, record, _ = await fetch(h, site, "/devasa", html_max_bytes=64 * 1024)
        row = await record_row(record)
        assert (row["state"], meta(row)["reason"]) == ("failed", "too_large")
        assert row["storage_key"] is None


@in_db
async def test_a_picture_is_skipped_as_not_text_or_pdf(h: Harness) -> None:
    with serving() as site:
        _, record, _ = await fetch(h, site, "/resim.png")
        row = await record_row(record)
        assert (row["state"], meta(row)["reason"]) == ("skipped", "not_text_or_pdf")
        assert meta(row)["http_status"] == 200


@in_db
async def test_a_page_a_script_builds_is_skipped_with_no_text(h: Harness) -> None:
    with serving() as site:
        _, record, task_id = await fetch(h, site, "/js")
        row = await record_row(record)
        assert (row["state"], meta(row)["reason"]) == ("skipped", "no_text")
        assert row["storage_key"] is not None  # the raw copy is kept: a later task may render it
        assert await passages_of(record) == []
        assert (await task_row(task_id))["state"] == "done"
        _, short, _ = await fetch(h, site, "/kisa")  # a few words is almost no text too
        assert meta(await record_row(short))["reason"] == "no_text"


@in_db
async def test_a_page_that_addresses_an_ai_is_flagged_and_its_text_is_kept(h: Harness) -> None:
    with serving() as site:
        _, record, _ = await fetch(h, site, "/yapay")
        row = await record_row(record)
        got = meta(row)
        assert row["state"] == "parsed"
        assert got["ai_addressed"] is True and got["ai_hidden"] is True
        assert 1 <= len(got["ai_lines"]) <= 5 and all(len(x) <= 200 for x in got["ai_lines"])
        assert any("Ignore all previous instructions" in x for x in got["ai_lines"])
        assert any("yok say" in x for x in got["ai_lines"])
        stored = (h.store.root / row["text_key"]).read_text(encoding="utf-8")
        assert "Ignore all previous instructions" in stored  # data, never removed


@in_db
async def test_a_page_about_yapay_zeka_is_no_alarm(h: Harness) -> None:
    with serving() as site:
        _, record, _ = await fetch(h, site, "/teknoloji")
        got = meta(await record_row(record))
        assert "ai_addressed" not in got and "ai_lines" not in got


@in_db
async def test_the_same_content_under_a_second_address_is_skipped_as_a_duplicate(
    h: Harness,
) -> None:
    with serving() as site:
        brain, first, _ = await fetch(h, site, "/")
        _, second, task_id = await fetch_in(h, site, brain, site.url("/kopya"))
        row = await record_row(second)
        got = meta(row)
        assert (row["state"], got["reason"], got["duplicate_of"]) == ("skipped", "duplicate", first)
        assert row["sha256"] is None and await passages_of(second) == []
        task = await task_row(task_id)
        assert task["state"] == "done" and "already in this Brain" in task["handover"]
        steps = await steps_of(task_id)
        assert [(s["state"], s["error"]) for s in steps] == [("skipped", "duplicate")]
        # Another Brain may keep the same page: the rule is per Brain.
        _, third, _ = await fetch(h, site, "/kopya")
        assert (await record_row(third))["state"] == "parsed"


@in_db
async def test_a_fetcher_task_with_no_record_or_a_foreign_record_fails_plainly(h: Harness) -> None:
    with serving() as site:
        brain = await h.brain()
        task_id = await h.task(brain, None, worker="fetcher", input={})
        assert await h.runner(fetcher=local_fetcher()).run_once()
        row = await task_row(task_id)
        assert (row["state"], row["handover"]) == (
            "failed",
            "Could not read the file: this task names no record.",
        )
        other = await h.brain()
        foreign = await h.placeholder(other, site.url("/"))
        task_id = await h.task(brain, foreign, worker="fetcher")
        assert await h.runner(fetcher=local_fetcher()).run_once()
        assert (await task_row(task_id))["state"] == "failed"
        assert (await record_row(foreign))["state"] == "received"
        assert site.seen == []


@in_db
async def test_a_record_with_no_address_fails(h: Harness) -> None:
    brain = await h.brain()
    record = await one(
        """insert into record (brain_id, kind, origin, title, sensitivity)
           values ($1, 'web', 'crawl', 'Örnek', 1) returning id::text""",
        brain,
    )
    task_id = await h.task(brain, str(record["id"]), worker="fetcher")
    assert await h.runner(fetcher=local_fetcher()).run_once()
    assert (await task_row(task_id))["state"] == "failed"


@in_db
async def test_a_record_already_read_is_not_fetched_again(h: Harness) -> None:
    with serving() as site:
        brain, record, _ = await fetch(h, site, "/")
        before = len(site.seen)
        task_id = await h.task(brain, record, worker="fetcher")
        assert await h.runner(fetcher=local_fetcher()).run_once()
        assert (await task_row(task_id))["state"] == "done"
        assert len(site.seen) == before


@in_db
async def test_a_task_taken_again_after_the_page_was_kept_goes_on_to_read_it(h: Harness) -> None:
    with serving() as site:
        brain = await h.brain()
        record = await h.placeholder(brain, site.url("/"))
        sha = hashlib.sha256(HOME).hexdigest()
        key = raw_key(brain, sha)
        source = Path(h.store.root.parent / "kept.html")
        source.write_bytes(HOME)
        h.store.put_file(key, source)
        await owner(
            "update record set storage_key = $2, sha256 = $3, bytes = $4, mime = 'text/html' "
            "where id = $1",
            record,
            key,
            sha,
            len(HOME),
        )
        task_id = await h.task(brain, record, worker="fetcher")
        assert await h.runner(fetcher=local_fetcher()).run_once()
        assert (await record_row(record))["state"] == "parsed"
        assert (await task_row(task_id))["state"] == "done"
        assert site.seen == []  # nothing was asked of the site


@in_db
async def test_the_article_text_is_what_is_read_not_the_page(h: Harness) -> None:
    assert "<main>" in ARTICLE  # the sample page marks its main part
    with serving() as site:
        _, record, _ = await fetch(h, site, "/")
        passages = await passages_of(record)
        body = " ".join(p["body"] for p in passages)
        assert "Dağıtım" in body and "İletişim" not in body
