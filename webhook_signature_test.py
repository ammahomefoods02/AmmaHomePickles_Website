import ast
import hashlib
import hmac
import unittest
from pathlib import Path

from fastapi import HTTPException

SOURCE = Path("backend/app/main.py").read_text(encoding="utf-8-sig")
TREE = ast.parse(SOURCE)

HELPER_NAME = "verify_razorpay_webhook_signature"
HELPER = next(
    node for node in TREE.body
    if isinstance(node, ast.FunctionDef) and node.name == HELPER_NAME
)

namespace = {
    "HTTPException": HTTPException,
    "hmac": hmac,
    "hashlib": hashlib,
}
exec(compile(ast.Module(body=[HELPER], type_ignores=[]), "backend/app/main.py", "exec"), namespace)
verify_signature = namespace[HELPER_NAME]


class WebhookSignatureTests(unittest.TestCase):
    def setUp(self):
        self.body = b'{"event":"payment.captured"}'
        self.secret = "local-test-secret-not-for-production"
        self.valid_signature = hmac.new(
            self.secret.encode(),
            self.body,
            hashlib.sha256,
        ).hexdigest()

    def test_missing_secret_returns_503(self):
        with self.assertRaises(HTTPException) as ctx:
            verify_signature(self.body, self.valid_signature, "")
        self.assertEqual(ctx.exception.status_code, 503)

    def test_missing_signature_returns_401(self):
        with self.assertRaises(HTTPException) as ctx:
            verify_signature(self.body, None, self.secret)
        self.assertEqual(ctx.exception.status_code, 401)

    def test_invalid_signature_returns_401(self):
        with self.assertRaises(HTTPException) as ctx:
            verify_signature(self.body, "invalid", self.secret)
        self.assertEqual(ctx.exception.status_code, 401)

    def test_valid_signature_passes(self):
        self.assertIsNone(
            verify_signature(self.body, self.valid_signature, self.secret)
        )

    def test_changed_body_fails(self):
        with self.assertRaises(HTTPException) as ctx:
            verify_signature(
                self.body + b" ",
                self.valid_signature,
                self.secret,
            )
        self.assertEqual(ctx.exception.status_code, 401)


if __name__ == "__main__":
    unittest.main(verbosity=2)
