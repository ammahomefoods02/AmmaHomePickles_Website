import ast
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from unittest.mock import Mock

from pymongo.errors import DuplicateKeyError

SOURCE = Path("backend/app/main.py").read_text(encoding="utf-8-sig")
TREE = ast.parse(SOURCE)

FUNCTION = next(
    node for node in TREE.body
    if isinstance(node, ast.FunctionDef) and node.name == "enqueue_job"
)

class NotificationQueueTests(unittest.TestCase):
    def setUp(self):
        self.collection = Mock()
        self.db = Mock()
        self.db.notification_jobs = self.collection
        self.namespace = {
            "db": self.db,
            "now": datetime.now,
            "timedelta": timedelta,
            "__import__": __import__,
        }
        exec(
            compile(
                ast.Module(body=[FUNCTION], type_ignores=[]),
                "backend/app/main.py",
                "exec",
            ),
            self.namespace,
        )
        self.enqueue = self.namespace["enqueue_job"]

    def test_new_job_is_inserted(self):
        self.assertTrue(
            self.enqueue("order_confirmation", {"order_id": "123"},
                         dedupe_key="order-confirmation:123")
        )
        self.collection.insert_one.assert_called_once()
        document = self.collection.insert_one.call_args.args[0]
        self.assertEqual(document["type"], "order_confirmation")
        self.assertEqual(document["payload"], {"order_id": "123"})
        self.assertEqual(document["dedupe_key"], "order-confirmation:123")

    def test_matching_duplicate_returns_true(self):
        self.collection.insert_one.side_effect = DuplicateKeyError("duplicate")
        self.collection.find_one.return_value = {
            "type": "order_confirmation",
            "payload": {"order_id": "123"},
            "dedupe_key": "order-confirmation:123",
        }
        self.assertTrue(
            self.enqueue("order_confirmation", {"order_id": "123"},
                         dedupe_key="order-confirmation:123")
        )

    def test_conflicting_duplicate_returns_false(self):
        self.collection.insert_one.side_effect = DuplicateKeyError("duplicate")
        self.collection.find_one.return_value = {
            "type": "order_confirmation",
            "payload": {"order_id": "123", "email_kind": "order_confirmation"},
            "dedupe_key": "order-confirmation:123",
        }
        self.assertFalse(
            self.enqueue("order_confirmation", {"order_id": "123",
                                                 "email_kind": "payment_confirmation"},
                         dedupe_key="order-confirmation:123")
        )

    def test_duplicate_without_dedupe_key_returns_false(self):
        self.collection.insert_one.side_effect = DuplicateKeyError("duplicate")
        self.assertFalse(self.enqueue("order_confirmation", {"order_id": "123"}))
        self.collection.find_one.assert_not_called()


if __name__ == "__main__":
    unittest.main(verbosity=2)
