"""The address rules: nothing inside, nothing with a password, nothing on the list. No network."""

import ipaddress

import pytest

from record_service.fetching import guard
from record_service.fetching.config import DEFAULT_NEVER
from record_service.fetching.guard import Refused

NEVER = DEFAULT_NEVER


@pytest.mark.parametrize(
    "address",
    [
        "127.0.0.1", "127.8.9.10", "0.0.0.0", "10.0.0.1", "10.255.255.255", "172.16.0.1",
        "172.31.255.255", "192.168.1.1", "169.254.1.1", "169.254.169.254", "169.254.170.2",
        "100.64.0.1", "100.100.100.200", "192.0.0.192", "198.18.0.1", "192.0.2.1",
        "224.0.0.1", "239.255.255.250", "240.0.0.1", "255.255.255.255",
        "::1", "::", "fe80::1", "fc00::1", "fd00:ec2::254", "ff02::1", "ff05::2",
        "::ffff:127.0.0.1", "::ffff:10.0.0.1", "::ffff:169.254.169.254",
        "64:ff9b::a00:1", "2002:7f00:1::1", "2001::1", "2001:db8::1", "fec0::1", "feff::1",
    ],
)  # fmt: skip
def test_an_address_inside_is_blocked(address: str) -> None:
    assert guard.blocked(ipaddress.ip_address(address)), address


@pytest.mark.parametrize(
    "address", ["93.184.216.34", "8.8.8.8", "1.1.1.1", "2606:4700:4700::1111", "2a00:1450::1"]
)
def test_an_ordinary_public_address_passes(address: str) -> None:
    assert not guard.blocked(ipaddress.ip_address(address))


def lookup_to(*addresses: str) -> guard.Resolver:
    return lambda host, port: list(addresses)


def test_a_public_name_that_points_inside_is_refused_after_the_lookup() -> None:
    with pytest.raises(Refused) as caught:
        guard.check_target("https://ornek-firma.test/", NEVER, lookup_to("10.1.2.3"))
    assert (caught.value.reason, caught.value.state) == ("refused_address", "failed")


def test_one_bad_address_among_good_ones_refuses_the_name() -> None:
    with pytest.raises(Refused):
        guard.check_target(
            "https://ornek-firma.test/", NEVER, lookup_to("93.184.216.34", "192.168.0.9")
        )


def test_a_public_name_passes_and_the_connection_goes_to_the_checked_address() -> None:
    target = guard.check_target(
        "https://Ornek-Firma.test:443/a/b?x=1#bolum", NEVER, lookup_to("93.184.216.34")
    )
    assert (target.host, target.port, target.ip) == ("ornek-firma.test", 443, "93.184.216.34")
    assert target.path == "/a/b?x=1"
    assert target.url == "https://Ornek-Firma.test:443/a/b?x=1"


@pytest.mark.parametrize(
    "address",
    [
        "http://127.0.0.1/", "http://localhost/", "http://[::1]/", "http://2130706433/",
        "http://0x7f.0.0.1/", "http://0177.0.0.1/", "http://127.1/", "http://10.0.0.5:8080/x",
        "http://169.254.169.254/latest/meta-data/", "http://[fd00:ec2::254]/",
        "http://[::ffff:127.0.0.1]/", "http://0/",
    ],
)  # fmt: skip
def test_an_address_written_as_a_number_is_refused_by_what_it_resolves_to(address: str) -> None:
    """The real lookup runs here: a number needs no network to resolve."""
    with pytest.raises(Refused) as caught:
        guard.check_target(address, NEVER)
    assert caught.value.reason == "refused_address"


@pytest.mark.parametrize(
    "address",
    ["ftp://ornek.test/", "file:///etc/passwd", "gopher://ornek.test/", "javascript:alert(1)",
     "data:text/html,x", "//ornek.test/", "ornek.test/yol", "http:///x", ""],
)  # fmt: skip
def test_only_http_and_https_are_fetched(address: str) -> None:
    with pytest.raises(Refused) as caught:
        guard.check_url(address, NEVER)
    assert (caught.value.reason, caught.value.state) == ("refused_address", "failed")


@pytest.mark.parametrize(
    "address",
    ["https://kullanici:parola@ornek.test/", "https://kullanici@ornek.test/",
     "http://:parola@ornek.test/", "https://ornek.test@evil.test/"],
)  # fmt: skip
def test_an_address_with_credentials_is_skipped(address: str) -> None:
    with pytest.raises(Refused) as caught:
        guard.check_url(address, NEVER)
    assert (caught.value.reason, caught.value.state) == ("credentials_in_address", "skipped")


@pytest.mark.parametrize(
    "address",
    ["https://linkedin.com/company/ornek", "https://www.linkedin.com/in/x",
     "https://tr.linkedin.com/", "https://LINKEDIN.COM./", "https://instagram.com/ornek",
     "https://www.instagram.com/p/x/", "http://cdn.help.instagram.com/"],
)  # fmt: skip
def test_the_hosts_on_the_never_list_and_their_subdomains_are_skipped(address: str) -> None:
    with pytest.raises(Refused) as caught:
        guard.check_url(address, NEVER)
    assert (caught.value.reason, caught.value.state) == ("never_listed", "skipped")


def test_a_host_that_only_ends_in_the_same_letters_is_not_on_the_list() -> None:
    for address in ("https://notlinkedin.com/", "https://linkedin.com.ornek.test/"):
        parts, host = guard.check_url(address, NEVER)
        assert host and parts.scheme == "https"


def test_a_name_that_does_not_resolve_is_a_failure_not_a_crash() -> None:
    def nothing(host: str, port: int) -> list[str]:
        raise OSError("no such name")

    with pytest.raises(Refused) as caught:
        guard.check_target("https://ornek-yok.test/", NEVER, nothing)
    assert (caught.value.reason, caught.value.state) == ("network_error", "failed")


@pytest.mark.parametrize("dot", ["。", "．", "｡", "."])
@pytest.mark.parametrize("name", ["linkedin.com", "www.instagram.com"])
def test_a_trailing_dot_of_any_kind_does_not_get_past_the_never_list(dot: str, name: str) -> None:
    with pytest.raises(Refused) as caught:
        guard.check_url(f"https://{name}{dot}/in/x", NEVER)
    assert (caught.value.reason, caught.value.state) == ("never_listed", "skipped")


def test_a_dot_inside_the_name_written_as_a_full_stop_is_a_dot() -> None:
    with pytest.raises(Refused) as caught:
        guard.check_url("https://linkedin。com/", NEVER)
    assert caught.value.reason == "never_listed"


@pytest.mark.parametrize(
    ("url", "path"),
    [
        ("https://ornek.test/ürünler", "/%C3%BCr%C3%BCnler"),
        ("https://ornek.test/şişe?ara=çay", "/%C5%9Fi%C5%9Fe?ara=%C3%A7ay"),
        ("https://ornek.test/a b/c", "/a%20b/c"),
        ("https://ornek.test/a%20b/%C3%BC?q=%C3%BC", "/a%20b/%C3%BC?q=%C3%BC"),
        ("https://ornek.test/yüzde%/50", "/y%C3%BCzde%25/50"),
        ("https://ornek.test/?q=a b", "/?q=a%20b"),
        ("https://ornek.test", "/"),
    ],
)  # fmt: skip
def test_the_path_and_query_are_made_ascii_and_kept_encoded_as_they_are(
    url: str, path: str
) -> None:
    target = guard.check_target(url, NEVER, lookup_to("93.184.216.34"))
    assert target.path == path
    target.path.encode("ascii")


def test_a_path_that_cannot_be_sent_is_refused_not_a_crash() -> None:
    with pytest.raises(Refused) as caught:
        guard.check_target("https://ornek.test/\ud800", NEVER, lookup_to("93.184.216.34"))
    assert (caught.value.reason, caught.value.state) == ("refused_address", "failed")


@pytest.mark.parametrize(
    "url", ["http://ornek.test:8080/", "https://ornek.test:8443/", "http://ornek.test:22/"]
)
def test_only_ports_80_and_443_are_fetched(url: str) -> None:
    with pytest.raises(Refused) as caught:
        guard.check_target(url, NEVER, lookup_to("93.184.216.34"))
    assert (caught.value.reason, caught.value.state) == ("refused_address", "failed")
    for fine in ("http://ornek.test/", "http://ornek.test:80/", "https://ornek.test:443/"):
        guard.check_target(fine, NEVER, lookup_to("93.184.216.34"))


def test_the_lookup_runs_off_the_event_loop() -> None:
    import asyncio
    import threading

    seen: list[threading.Thread] = []

    def lookup(host: str, port: int) -> list[str]:
        seen.append(threading.current_thread())
        return ["93.184.216.34"]

    async def go() -> None:
        await guard.check_target_async("https://ornek.test/", NEVER, lookup)

    asyncio.run(go())
    assert seen and seen[0] is not threading.main_thread()
