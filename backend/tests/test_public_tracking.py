import unittest
from datetime import datetime, timezone

from app.public_tracking import public_tracking_payload


class PublicTrackingTests(unittest.TestCase):
    def test_excludes_customer_and_internal_order_fields(self):
        result = public_tracking_payload({
            "_id": "mongo-id",
            "order_number": "AHF-20261222-ABC123",
            "status": "shipped",
            "customer_name": "Private Customer",
            "phone": "9999999999",
            "email": "private@example.com",
            "shipping": {"address": "Private address", "phone": "9999999999"},
            "total": 1500,
            "payment_method": "razorpay",
            "payment_id": "pay_secret",
            "shipment_id": "internal-shipment-id",
            "status_history": [
                {"status": "confirmed", "at": datetime(2026, 12, 21, tzinfo=timezone.utc), "source": "admin", "note": "private note"},
                {"status": "shipped", "at": datetime(2026, 12, 22, tzinfo=timezone.utc), "actor_email": "private@example.com"},
            ],
        })
        self.assertEqual(result["order_number"], "AHF-20261222-ABC123")
        self.assertEqual([item["status"] for item in result["status_history"]], ["confirmed", "shipped"])
        for field in ("_id", "customer_name", "phone", "email", "shipping", "total", "payment_method", "payment_id", "shipment_id"):
            self.assertNotIn(field, result)
        self.assertNotIn("source", result["status_history"][0])
        self.assertNotIn("note", result["status_history"][0])

    def test_rejects_non_https_tracking_urls(self):
        result = public_tracking_payload({"tracking_url": "javascript:alert(1)"})
        self.assertNotIn("tracking_url", result)

    def test_accepts_https_tracking_url(self):
        url = "https://tracking.example.test/parcel/123"
        self.assertEqual(public_tracking_payload({"tracking_url": url})["tracking_url"], url)


if __name__ == "__main__":
    unittest.main()
