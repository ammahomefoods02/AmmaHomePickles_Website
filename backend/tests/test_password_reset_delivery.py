import unittest
from app.password_reset_delivery import issue_password_reset_otp, PasswordResetEmailDeliveryError


class FakeInsertResult:
    def __init__(self, inserted_id):
        self.inserted_id = inserted_id


class FakeOtpCollection:
    def __init__(self):
        self.records = []
        self.next_id = 1

    def insert_one(self, record):
        item = dict(record)
        item["_id"] = self.next_id
        self.next_id += 1
        self.records.append(item)
        return FakeInsertResult(item["_id"])

    def delete_one(self, query):
        before = len(self.records)
        self.records = [item for item in self.records if item.get("_id") != query["_id"]]
        return type("DeleteResult", (), {"deleted_count": before - len(self.records)})()

    def delete_many(self, query):
        excluded = query["_id"]["$ne"]
        before = len(self.records)
        self.records = [item for item in self.records if not (item.get("email") == query["email"] and item.get("_id") != excluded)]
        return type("DeleteResult", (), {"deleted_count": before - len(self.records)})()


class PasswordResetDeliveryTests(unittest.TestCase):
    def setUp(self):
        self.collection = FakeOtpCollection()
        self.collection.insert_one({"email": "customer@example.com", "otp_hash": "old", "used": False})
        self.record = {"email": "customer@example.com", "otp_hash": "new", "used": False}

    def test_email_failure_removes_only_new_otp_and_preserves_previous(self):
        with self.assertRaises(PasswordResetEmailDeliveryError):
            issue_password_reset_otp(self.collection, self.record, lambda: False)
        self.assertEqual([item["otp_hash"] for item in self.collection.records], ["old"])

    def test_email_success_retires_old_otp_and_keeps_new_one(self):
        result = issue_password_reset_otp(self.collection, self.record, lambda: True)
        self.assertTrue(result["email"])
        self.assertEqual([item["otp_hash"] for item in self.collection.records], ["new"])

    def test_supplementary_failures_do_not_invalidate_email_otp(self):
        result = issue_password_reset_otp(self.collection, self.record, lambda: True, [lambda: False, lambda: (_ for _ in ()).throw(RuntimeError())])
        self.assertEqual(result["supplementary"], [False, False])
        self.assertEqual([item["otp_hash"] for item in self.collection.records], ["new"])

    def test_missing_email_configuration_preserves_503_status(self):
        def unavailable():
            error = RuntimeError("missing config")
            error.status_code = 503
            raise error
        with self.assertRaises(PasswordResetEmailDeliveryError) as caught:
            issue_password_reset_otp(self.collection, self.record, unavailable)
        self.assertEqual(caught.exception.status_code, 503)
        self.assertEqual([item["otp_hash"] for item in self.collection.records], ["old"])


if __name__ == "__main__":
    unittest.main()
