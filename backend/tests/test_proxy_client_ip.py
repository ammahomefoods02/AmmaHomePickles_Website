import unittest

from app.proxy_client_ip import resolve_client_ip


class ProxyClientIPTests(unittest.TestCase):
    def test_untrusted_peer_cannot_spoof_cloudflare_header(self):
        self.assertEqual(
            resolve_client_ip("198.51.100.10", "203.0.113.25", []),
            "198.51.100.10",
        )

    def test_trusted_proxy_can_supply_valid_client_ip(self):
        self.assertEqual(
            resolve_client_ip(
                "173.245.48.10",
                "203.0.113.25",
                ["173.245.48.0/20"],
            ),
            "203.0.113.25",
        )

    def test_untrusted_peer_ignores_forwarded_header_even_with_other_trusted_range(self):
        self.assertEqual(
            resolve_client_ip(
                "198.51.100.10",
                "203.0.113.25",
                ["173.245.48.0/20"],
            ),
            "198.51.100.10",
        )

    def test_invalid_forwarded_header_falls_back_to_peer(self):
        self.assertEqual(
            resolve_client_ip(
                "173.245.48.10",
                "not-an-ip",
                ["173.245.48.0/20"],
            ),
            "173.245.48.10",
        )

    def test_invalid_cidr_does_not_expand_trust(self):
        self.assertEqual(
            resolve_client_ip(
                "198.51.100.10",
                "203.0.113.25",
                ["not-a-cidr"],
            ),
            "198.51.100.10",
        )

    def test_invalid_peer_is_unknown(self):
        self.assertEqual(resolve_client_ip("not-an-ip", "203.0.113.25", ["0.0.0.0/0"]), "unknown")


if __name__ == "__main__":
    unittest.main()
