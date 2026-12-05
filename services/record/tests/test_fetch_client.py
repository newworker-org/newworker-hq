"""The fetcher against a site on this machine: the fetch itself, redirects, robots, pace, size,
time, and what is kept. The guard is real; only the local server's address is let through."""

import asyncio
import hashlib
import socket
import time
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

import pytest
from site_server import Site, local_fetcher, serving

from record_service.fetching.client import Fetched, Fetcher
from record_service.fetching.config import DEFAULT_USER_AGENT, FetchConfig
from record_service.fetching.guard import Refused


def run(test: Callable[[Site], Awaitable[None]]) -> None:
    async def main(site: Site) -> None:
        await test(site)

    with serving() as site:
        asyncio.run(main(site))


async def refused(fetcher: Fetcher, url: str) -> Refused:
    with pytest.raises(Refused) as caught:
        got = await fetcher.fetch(url)
        got.path.unlink(missing_ok=True)
    return caught.value


def test_a_page_comes_back_with_its_bytes_hash_type_and_status(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        got = await local_fetcher(tmp_path).fetch(site.url("/hakkimizda"))
        try:
            data = got.path.read_bytes()
            assert (got.status, got.mime, got.redirects) == (200, "text/html", 0)
            assert got.size == len(data) and got.sha256 == hashlib.sha256(data).hexdigest()
            assert "Örnek Gıda".encode() in data
        finally:
            got.path.unlink(missing_ok=True)

    run(go)


def test_it_names_newworker_sends_no_cookie_and_keeps_none(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        fetcher = local_fetcher(tmp_path)
        for path in ("/cerez", "/"):
            (await fetcher.fetch(site.url(path))).path.unlink()
        pages = [s for s in site.seen if s.path != "/robots.txt"]
        assert len(pages) == 2
        for seen in site.seen:
            assert seen.headers["user-agent"] == DEFAULT_USER_AGENT
            assert "newworker" in seen.headers["user-agent"]
            assert "https://newworker.site" in seen.headers["user-agent"]
            assert "cookie" not in seen.headers and "authorization" not in seen.headers
            assert seen.headers["accept-encoding"] == "identity"

    run(go)


def test_a_redirect_is_followed_and_the_final_address_is_named(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        got = await local_fetcher(tmp_path).fetch(site.url("/yonlendir"))
        got.path.unlink()
        assert got.url == site.url("/") and got.redirects == 1

    run(go)


def test_more_than_five_redirects_end_as_a_failure(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        gone = await refused(local_fetcher(tmp_path), site.url("/dongu"))
        assert (gone.reason, gone.state) == ("too_many_redirects", "failed")
        assert site.paths().count("/dongu") == 6  # the first, and five redirects

    run(go)


def test_a_redirect_from_a_public_name_to_a_name_that_points_inside_is_refused(
    tmp_path: Path,
) -> None:
    async def go(site: Site) -> None:
        gone = await refused(local_fetcher(tmp_path), site.url("/ic"))
        assert (gone.reason, gone.state) == ("refused_address", "failed")
        assert "gizli-ag" not in " ".join(site.paths())  # nothing was asked of it

    run(go)


def test_a_redirect_to_the_cloud_metadata_address_is_refused(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        gone = await refused(local_fetcher(tmp_path), site.url("/metadata"))
        assert (gone.reason, gone.state) == ("refused_address", "failed")

    run(go)


def test_a_redirect_to_a_file_address_is_refused(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        gone = await refused(local_fetcher(tmp_path), site.url("/dosya"))
        assert (gone.reason, gone.state) == ("refused_address", "failed")

    run(go)


def test_a_name_that_points_inside_is_refused_before_any_connection(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        fetcher = local_fetcher(tmp_path)
        gone = await refused(fetcher, site.url("/", host="ornek-ic.test"))
        assert (gone.reason, gone.state) == ("refused_address", "failed")
        assert site.seen == [] and fetcher.requests == []

    run(go)


def test_the_real_guard_refuses_this_machine_without_the_test_door(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        strict = Fetcher(FetchConfig(host_pause=0), tmp_dir=tmp_path)
        gone = await refused(strict, f"http://127.0.0.1:{site.port}/")
        assert (gone.reason, gone.state) == ("refused_address", "failed")
        gone = await refused(strict, f"http://localhost:{site.port}/")
        assert gone.reason == "refused_address"
        assert site.seen == []

    run(go)


def test_the_never_list_and_credentials_stop_before_any_lookup(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        fetcher = local_fetcher(tmp_path)
        for url, reason in (
            ("https://www.linkedin.com/company/ornek", "never_listed"),
            ("https://instagram.com/ornek", "never_listed"),
            (f"http://kullanici:parola@ornek-site.test:{site.port}/", "credentials_in_address"),
        ):
            gone = await refused(fetcher, url)
            assert (gone.reason, gone.state) == (reason, "skipped")
        assert site.seen == []

    run(go)


def test_robots_txt_that_forbids_a_path_skips_it_and_the_page_is_never_asked_for(
    tmp_path: Path,
) -> None:
    async def go(site: Site) -> None:
        fetcher = local_fetcher(tmp_path)
        for path in ("/gizli", "/ozel"):
            gone = await refused(fetcher, site.url(path))
            assert (gone.reason, gone.state) == ("robots", "skipped")
        assert site.paths() == ["/robots.txt"]
        (await fetcher.fetch(site.url("/"))).path.unlink()  # the rest of the site is open

    run(go)


def test_robots_txt_is_fetched_once_per_host_and_kept(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        fetcher = local_fetcher(tmp_path)
        for path in ("/", "/hakkimizda", "/kisa"):
            (await fetcher.fetch(site.url(path))).path.unlink()
        assert site.paths().count("/robots.txt") == 1
        (await fetcher.fetch(site.url("/", host="ornek-baska.test"))).path.unlink()
        assert site.paths().count("/robots.txt") == 2  # another host has its own

    run(go)


def test_robots_txt_is_asked_again_after_it_is_kept_long_enough(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        now = [1000.0]
        fetcher = Fetcher(
            FetchConfig(host_pause=0, robots_keep=60),
            lookup=local_fetcher().__dict__["_lookup"],
            allow=local_fetcher().__dict__["_allow"],
            clock=lambda: now[0],
            tmp_dir=tmp_path,
        )
        (await fetcher.fetch(site.url("/"))).path.unlink()
        now[0] += 30
        (await fetcher.fetch(site.url("/"))).path.unlink()
        assert site.paths().count("/robots.txt") == 1
        now[0] += 60
        (await fetcher.fetch(site.url("/"))).path.unlink()
        assert site.paths().count("/robots.txt") == 2

    run(go)


def test_no_robots_txt_means_nothing_is_forbidden(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        site.robots = (404, b"yok")
        (await local_fetcher(tmp_path).fetch(site.url("/gizli"))).path.unlink()

    run(go)


def test_a_robots_txt_that_cannot_be_had_forbids_everything(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        site.robots = (503, b"bakimda")
        gone = await refused(local_fetcher(tmp_path), site.url("/"))
        assert (gone.reason, gone.state) == ("robots", "skipped")
        assert site.paths() == ["/robots.txt"]

    run(go)


def test_a_redirect_to_a_host_that_forbids_it_is_skipped(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        # Each host has its own robots.txt; here every name is the same server, so the rule
        # that stops /ozel stops it on the second host too.
        site.robots = (200, b"User-agent: *\nDisallow: /\n")
        gone = await refused(local_fetcher(tmp_path), site.url("/yonlendir"))
        assert gone.reason == "robots"

    run(go)


def test_the_pace_one_request_per_host_every_n_seconds_and_hosts_do_not_wait_on_each_other(
    tmp_path: Path,
) -> None:
    async def go(site: Site) -> None:
        now = [100.0]
        waited: list[float] = []

        async def sleep(seconds: float) -> None:
            waited.append(round(seconds, 3))
            now[0] += seconds

        base = local_fetcher()
        fetcher = Fetcher(
            FetchConfig(host_pause=2.0),
            lookup=base.__dict__["_lookup"],
            allow=base.__dict__["_allow"],
            clock=lambda: now[0],
            sleep=sleep,
            tmp_dir=tmp_path,
        )
        (await fetcher.fetch(site.url("/"))).path.unlink()  # robots.txt, then the page
        assert waited == [2.0]
        now[0] += 0.5
        (await fetcher.fetch(site.url("/kisa"))).path.unlink()
        assert waited == [2.0, 1.5]
        (await fetcher.fetch(site.url("/", host="ornek-baska.test"))).path.unlink()
        assert waited == [2.0, 1.5, 2.0]  # its own robots.txt, then its page: one wait between

    run(go)


def test_pace_holds_when_requests_run_together(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        fetcher = local_fetcher(tmp_path, host_pause=0.3)
        stamps: list[float] = []
        loop = asyncio.get_running_loop()
        original = fetcher._get

        def stamped(*args: Any) -> Any:
            stamps.append(loop.time())
            return original(*args)

        fetcher._get = stamped  # type: ignore[method-assign,assignment]
        got = await asyncio.gather(
            *(fetcher.fetch(site.url(p)) for p in ("/", "/kisa", "/yok")), return_exceptions=True
        )
        for item in got:
            if isinstance(item, Fetched):
                item.path.unlink()
        gaps = [b - a for a, b in zip(stamps, stamps[1:], strict=False)]
        assert len(stamps) >= 4 and all(gap >= 0.25 for gap in gaps), gaps

    run(go)


def test_a_page_larger_than_its_cap_is_stopped_while_it_comes(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        site.huge = 3 * 1024 * 1024
        fetcher = local_fetcher(tmp_path, html_max_bytes=100 * 1024)
        gone = await refused(fetcher, site.url("/devasa"))
        assert (gone.reason, gone.state, gone.status) == ("too_large", "failed", 200)
        gone = await refused(fetcher, site.url("/devasa-uzun"))  # it says so in its header
        assert gone.reason == "too_large"
        assert list(tmp_path.iterdir()) == []  # nothing is left on the disk

    run(go)


def test_a_pdf_has_its_own_larger_cap(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        small = local_fetcher(tmp_path, html_max_bytes=1024, pdf_max_bytes=1024 * 1024)
        got = await small.fetch(site.url("/rapor.pdf"))
        got.path.unlink()
        assert got.mime == "application/pdf"
        tight = local_fetcher(tmp_path, html_max_bytes=1024 * 1024, pdf_max_bytes=1024)
        assert (await refused(tight, site.url("/rapor.pdf"))).reason == "too_large"

    run(go)


def test_a_slow_page_ends_as_a_timeout(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        fetcher = local_fetcher(tmp_path, read_timeout=0.5, total_timeout=1.0)
        gone = await refused(fetcher, site.url("/yavas"))
        assert (gone.reason, gone.state) == ("timeout", "failed")
        assert list(tmp_path.iterdir()) == []

    run(go)


def test_http_errors_end_as_failures_with_their_status(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        fetcher = local_fetcher(tmp_path)
        for path, status in (("/yok", 404), ("/bozuk", 500)):
            gone = await refused(fetcher, site.url(path))
            assert (gone.reason, gone.state, gone.status) == ("http_error", "failed", status)

    run(go)


def test_a_picture_is_not_text_or_a_pdf_and_is_skipped(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        fetcher = local_fetcher(tmp_path)
        for path in ("/resim.png", "/ikili"):  # one says it is a picture, one says nothing
            gone = await refused(fetcher, site.url(path))
            assert (gone.reason, gone.state) == ("not_text_or_pdf", "skipped")
        assert list(tmp_path.iterdir()) == []

    run(go)


def test_a_name_that_is_not_found_is_a_failure(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        def nothing(host: str, port: int) -> list[str]:
            raise OSError("no such name")

        fetcher = Fetcher(FetchConfig(host_pause=0), lookup=nothing, tmp_dir=tmp_path)
        gone = await refused(fetcher, "http://ornek-yok.test/")
        assert (gone.reason, gone.state) == ("network_error", "failed")

    run(go)


# ---------- the total time, also against a server that drips ----------


def test_a_page_that_drips_its_header_lines_stops_at_the_total_time(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        fetcher = local_fetcher(tmp_path, read_timeout=1.0, total_timeout=2.0)
        began = time.monotonic()
        gone = await refused(fetcher, site.url("/damla-baslik"))
        assert (gone.reason, gone.state) == ("timeout", "failed")
        assert time.monotonic() - began < 5
        assert list(tmp_path.iterdir()) == []

    run(go)


def test_a_page_that_drips_its_body_a_byte_at_a_time_stops_at_the_total_time(
    tmp_path: Path,
) -> None:
    async def go(site: Site) -> None:
        fetcher = local_fetcher(tmp_path, read_timeout=1.0, total_timeout=2.0)
        began = time.monotonic()
        gone = await refused(fetcher, site.url("/damla-govde"))
        assert (gone.reason, gone.state) == ("timeout", "failed")
        assert time.monotonic() - began < 5
        assert list(tmp_path.iterdir()) == []

    run(go)


# ---------- addresses that are not ASCII ----------


def test_a_path_with_turkish_letters_or_a_space_is_sent_percent_encoded(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        fetcher = local_fetcher(tmp_path)
        for url, sent in (
            (site.url("/ürünler"), "/%C3%BCr%C3%BCnler"),
            (site.url("/a b"), "/a%20b"),
            (site.url("/%C3%BCr%C3%BCnler"), "/%C3%BCr%C3%BCnler"),
        ):
            (await fetcher.fetch(url)).path.unlink()
            assert sent in site.paths()
            site.seen.clear()

    run(go)


# ---------- a host that is down is not a robots.txt we could not read ----------


def test_a_closed_port_ends_as_a_network_error_not_robots(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            shut = probe.getsockname()[1]
        gone = await refused(local_fetcher(tmp_path), f"http://ornek-site.test:{shut}/")
        assert (gone.reason, gone.state) == ("network_error", "failed")

    run(go)


def test_a_robots_txt_that_never_answers_ends_as_a_timeout_not_robots(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        site.robots_delay = 3.0
        fetcher = local_fetcher(tmp_path, read_timeout=0.5, total_timeout=1.0)
        gone = await refused(fetcher, site.url("/"))
        assert (gone.reason, gone.state) == ("timeout", "failed")
        assert site.paths() == ["/robots.txt"]

    run(go)


def test_a_robots_txt_server_error_still_means_robots(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        site.robots = (500, b"hata")
        gone = await refused(local_fetcher(tmp_path), site.url("/"))
        assert (gone.reason, gone.state) == ("robots", "skipped")

    run(go)


def test_a_bad_certificate_ends_as_a_network_error_with_the_detail(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        gone = await refused(local_fetcher(tmp_path), site.url("/"))
        assert (gone.reason, gone.state) == ("network_error", "failed")
        assert gone.detail is not None and gone.detail.startswith("tls:")
        assert site.seen == []

    (tmp_path / "tls").mkdir()
    with serving(tmp_path / "tls") as site:
        asyncio.run(go(site))


# ---------- what is on the other end ----------


def test_a_page_labelled_html_that_is_a_zip_or_an_office_file_is_skipped(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        gone = await refused(local_fetcher(tmp_path), site.url("/zip-ama-html"))
        assert (gone.reason, gone.state) == ("not_text_or_pdf", "skipped")
        assert list(tmp_path.iterdir()) == []

    run(go)


def test_a_pdf_labelled_html_is_taken_as_a_pdf_and_a_false_pdf_is_skipped(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        fetcher = local_fetcher(tmp_path)
        got = await fetcher.fetch(site.url("/pdf-ama-html"))
        got.path.unlink()
        assert got.mime == "application/pdf"
        gone = await refused(fetcher, site.url("/pdf-degil"))
        assert (gone.reason, gone.state) == ("not_text_or_pdf", "skipped")

    run(go)


def test_an_encoded_answer_is_skipped_and_identity_is_what_we_ask_for(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        gone = await refused(local_fetcher(tmp_path), site.url("/kodlu"))
        assert (gone.reason, gone.state) == ("encoded", "skipped")
        assert site.seen[-1].headers["accept-encoding"] == "identity"

    run(go)


# ---------- the port ----------


def test_another_port_is_refused_without_the_test_door(tmp_path: Path) -> None:
    async def go(site: Site) -> None:
        fetcher = Fetcher(FetchConfig(host_pause=0), lookup=lambda h, p: ["93.184.216.34"])
        gone = await refused(fetcher, "http://ornek-site.test:8080/")
        assert (gone.reason, gone.state) == ("refused_address", "failed")

    run(go)


# ---------- a fetch that is cancelled ----------


def test_a_cancelled_fetch_leaves_no_file_and_keeps_the_host_turn_until_it_ends(
    tmp_path: Path,
) -> None:
    async def go(site: Site) -> None:
        fetcher = local_fetcher(tmp_path, read_timeout=5.0, total_timeout=20.0)
        job = asyncio.ensure_future(fetcher.fetch(site.url("/damla-govde")))
        for _ in range(100):
            await asyncio.sleep(0.05)
            if any(p.startswith("/damla-govde") for p in site.paths()) and list(tmp_path.iterdir()):
                break
        assert list(tmp_path.iterdir()), "the body should be coming by now"
        job.cancel()
        began = time.monotonic()
        with pytest.raises(asyncio.CancelledError):
            await job
        assert time.monotonic() - began < 3  # the thread was cut, not waited out
        assert list(tmp_path.iterdir()) == []
        lock = fetcher._host_lock["ornek-site.test"]
        assert not lock.locked()  # the turn is let go only once the thread ended

    run(go)
