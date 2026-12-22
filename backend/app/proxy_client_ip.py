"""Resolve client IPs without trusting spoofable forwarding headers."""
from __future__ import annotations

import ipaddress
from typing import Iterable


def _parse_ip(value: str | None):
    if not value:
        return None
    try:
        return ipaddress.ip_address(value.strip())
    except (ValueError, AttributeError):
        return None


def _trusted_networks(values: Iterable[str]):
    networks = []
    for value in values:
        try:
            networks.append(ipaddress.ip_network(str(value).strip(), strict=False))
        except ValueError:
            # Invalid deployment configuration must never broaden trust.
            continue
    return networks


def resolve_client_ip(
    peer_ip: str | None,
    forwarded_client_ip: str | None,
    trusted_proxy_cidrs: Iterable[str] = (),
) -> str:
    """Use CF-Connecting-IP only when the immediate peer is a trusted proxy.

    With no trusted CIDRs configured, the TCP peer is always authoritative.
    Invalid peers return "unknown"; malformed forwarding headers fall back to
    the peer address. This deliberately fails closed on proxy trust.
    """
    peer = _parse_ip(peer_ip)
    if peer is None:
        return "unknown"

    networks = _trusted_networks(trusted_proxy_cidrs)
    peer_is_trusted = any(
        peer.version == network.version and peer in network
        for network in networks
    )
    if peer_is_trusted:
        forwarded = _parse_ip(forwarded_client_ip)
        if forwarded is not None:
            return str(forwarded)
    return str(peer)
