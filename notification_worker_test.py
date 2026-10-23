import ast
import contextlib
import io
import unittest
from pathlib import Path

SOURCE = Path("backend/app/main.py").read_text(encoding="utf-8-sig")
TREE = ast.parse(SOURCE)

FUNCTION_NAME = "_process_notification_job"
FUNCTION = next(
    node for node in TREE.body
    if isinstance(node, ast.FunctionDef) and node.name == FUNCTION_NAME
)

namespace = {}
exec(
    compile(
        ast.Module(body=[FUNCTION], type_ignores=[]),
        "backend/app/main.py",
        "exec",
    ),
    namespace,
)
process_job = namespace[FUNCTION_NAME]


class NotificationJobTests(unittest.TestCase):
    def test_unsupported_job_type_returns_false(self):
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            result = process_job({"type": "unsupported_test_type", "payload": {}})

        self.assertFalse(result)
        self.assertIn("unsupported job type", output.getvalue())

    def test_missing_job_type_returns_false(self):
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            result = process_job({"payload": {}})

        self.assertFalse(result)
        self.assertIn("unsupported job type", output.getvalue())


if __name__ == "__main__":
    unittest.main(verbosity=2)
