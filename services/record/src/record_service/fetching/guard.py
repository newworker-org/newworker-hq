"""Which addresses may be fetched. Nothing inside, nothing with a password, nothing on the list.

The check on a host name is made on what it resolves to, after the lookup, and again on every
redirect (http.py). The connection then goes to the address that was checked, never to the name
again, so a name that answers differently the second time (DNS rebinding) cannot lead inside.
"""

import asyncio
import ipaddress
import re
import socket
from collections.abc import Callable, Collection, Sequence
from dataclasses import dataclass
from urllib.parse import SplitResult, quote, urlsplit

IP = ipaddress.IPv4Address | ipaddress.IPv6Address

_METADATA = frozenset(
    ipaddress.ip_address(a)
    for a in (
        "169.254.169.254",  # AWS, Azure, GCP, DigitalOcean and others
        "169.254.170.2",  # AWS container credentials
        "100.100.100.200",  # Alibaba
        "192.0.0.192",  # Oracle
        "fd00:ec2::254",  # AWS over IPv6
    )
)
_SITE_LOCAL = ipaddress.ip_network("fec0::/10")  # deprecated site-local, still routed inside
_EMBEDDING = (
    ipaddress.ip_network("64:ff9b::/96"),  # NAT64: the IPv4 address sits in the last 32 bits
    ipaddress.ip_network("64:ff9b:1::/48"),
)


class Refused(Exception):
    """An address we will not fetch. `reason` is the word kept on the record; `state` is how the
    record ends: "skipped" (a rule of ours) or "failed" (the address itself is unusable)."""

    def __init__(
        self,
        reason: str,
        state: str,
        words: str,
        status: int | None = None,
        detail: str | None = None,
    ) -> None:
        super().__init__(words)
        self.detail = detail
        """Short technical note kept in `meta.detail` (for example the kind of TLS failure)."""
        self.reason = reason
        self.state = state
        self.words = words
        self.status = status


def blocked(ip: IP) -> bool:
    """True for any address that is not an ordinary public one: private, loopback, link-local,
    multicast, unspecified, reserved, shared (100.64.0.0/10), documentation ranges, cloud
    metadata addresses, and an IPv4 address written inside an IPv6 one."""
    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped is not None:
            return blocked(ip.ipv4_mapped)
        if ip.sixtofour is not None:
            return True
        if ip.teredo is not None:
            return True
        for net in _EMBEDDING:
            if ip in net:
                return True
    if ip in _METADATA:
        return True
    if ip.version == 6 and ip in _SITE_LOCAL:
        return True
    return (
        not ip.is_global
        or ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_unspecified
        or ip.is_reserved
    )


Resolver = Callable[[str, int], Sequence[str]]


def resolve(host: str, port: int) -> list[str]:
    """Every address the name has, as text. Raises OSError when it has none."""
    found = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    return sorted({str(item[4][0]) for item in found})


def host_of(parts: SplitResult) -> str:
    """The host in small letters, in its ASCII (IDNA) form, with no final dot. The dots are cut
    after the encoding: IDNA reads U+3002, U+FF0E and U+FF61 as dots too, so cutting before would
    leave `linkedin.com.` past the never-list."""
    host = (parts.hostname or "").strip().lower()
    try:
        return host.encode("idna").decode("ascii").rstrip(".") if host else ""
    except UnicodeError:
        return ""


@dataclass(frozen=True, slots=True)
class Target:
    url: str
    scheme: str
    host: str
    port: int
    path: str
    ip: str
    """The address that passed the check. The connection goes here."""


def is_never(host: str, never: Sequence[str]) -> bool:
    return any(host == name or host.endswith("." + name) for name in never)


def check_url(url: str, never: Sequence[str]) -> tuple[SplitResult, str]:
    """The rules that need no lookup: a plain http or https address, no user name or password,
    not on the list. Returns the parts and the host. Raises Refused."""
    if any(c in url for c in "\r\n\t\x00") or len(url) > 4096:
        raise Refused("refused_address", "failed", "the address is not a plain address")
    try:
        parts = urlsplit(url.strip())
        _ = parts.port
    except ValueError:
        raise Refused("refused_address", "failed", "the address cannot be read") from None
    if parts.scheme not in ("http", "https"):
        raise Refused("refused_address", "failed", "only http and https addresses are fetched")
    if parts.username is not None or parts.password is not None or "@" in parts.netloc:
        raise Refused(
            "credentials_in_address", "skipped", "an address with a name or password in it"
        )
    host = host_of(parts)
    if not host:
        raise Refused("refused_address", "failed", "the address names no host")
    if is_never(host, never):
        raise Refused("never_listed", "skipped", f"{host} is on the list of hosts never fetched")
    return parts, host


def _escape(text: str, extra: str) -> str:
    """Percent-encodes what HTTP cannot carry raw (non-ASCII, spaces, controls). A `%XX` that is
    already there stays as it is; a lone `%` becomes `%25`."""
    text = re.sub(r"%(?![0-9A-Fa-f]{2})", "%25", text)
    return quote(text, safe="%" + extra)


PORTS = (80, 443)
"""The ports we fetch from (config/fetch.yaml `ports`). Any other port is refused."""


def check_target(
    url: str,
    never: Sequence[str],
    lookup: Resolver = resolve,
    allow: Callable[[IP], bool] | None = None,
    ports: Collection[int] | None = PORTS,
) -> Target:
    """check_url, then the lookup: every address the name has must be a public one. Raises
    Refused. `allow` exists for tests only: it names addresses that pass although `blocked`
    says no (a local test server). The runner never sets it. `ports` None: any port (tests)."""
    parts, host, port = _ready(url, never, ports)
    try:
        found = list(lookup(host, port))
    except OSError:
        raise Refused("network_error", "failed", f"{host} could not be found") from None
    return _judge(parts, host, port, found, allow)


async def check_target_async(
    url: str,
    never: Sequence[str],
    lookup: Resolver = resolve,
    allow: Callable[[IP], bool] | None = None,
    ports: Collection[int] | None = PORTS,
) -> Target:
    """The same as check_target, with the lookup in a thread: a slow name server must not stop
    the event loop (the beat of the lease runs on it)."""
    parts, host, port = _ready(url, never, ports)
    try:
        found = list(await asyncio.to_thread(lookup, host, port))
    except OSError:
        raise Refused("network_error", "failed", f"{host} could not be found") from None
    return _judge(parts, host, port, found, allow)


def _ready(
    url: str, never: Sequence[str], ports: Collection[int] | None
) -> tuple[SplitResult, str, int]:
    try:
        parts, host = check_url(url, never)
        port = parts.port or (443 if parts.scheme == "https" else 80)
    except Refused:
        raise
    except ValueError:  # includes UnicodeError
        raise Refused("refused_address", "failed", "the address cannot be read") from None
    if ports is not None and port not in ports:
        raise Refused("refused_address", "failed", f"port {port} is not one we fetch from")
    return parts, host, port


def _judge(
    parts: SplitResult, host: str, port: int, found: list[str], allow: Callable[[IP], bool] | None
) -> Target:
    if not found:
        raise Refused("network_error", "failed", f"{host} could not be found")
    addresses: list[IP] = []
    for text in found:
        try:
            ip = ipaddress.ip_address(text.split("%", 1)[0])
        except ValueError:
            raise Refused("refused_address", "failed", f"{host} gave a strange address") from None
        if blocked(ip) and not (allow is not None and allow(ip)):
            raise Refused(
                "refused_address", "failed", f"{host} points to an address inside a network"
            )
        addresses.append(ip)
    try:
        path = _escape(parts.path or "/", "/:@!$&'()*+,;=-._~")
        if parts.query:
            path += "?" + _escape(parts.query, "/?:@!$&'()*+,;=-._~[]")
        path.encode("ascii")
    except (UnicodeError, ValueError):
        raise Refused("refused_address", "failed", "the address cannot be sent") from None
    return Target(
        url=parts._replace(fragment="").geturl(),
        scheme=parts.scheme,
        host=host,
        port=port,
        path=path,
        ip=str(addresses[0]),
    )
