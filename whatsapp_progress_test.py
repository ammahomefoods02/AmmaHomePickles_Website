import ast
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

source = Path("backend/app/main.py").read_text(encoding="utf-8-sig")
tree = ast.parse(source)
node = next(
    n for n in tree.body
    if isinstance(n, ast.FunctionDef)
    and n.name == "send_order_confirmation_whatsapp"
)
function_source = ast.get_source_segment(source, node)

class WhatsAppProgressTests(unittest.TestCase):
    def make_function(self):
        namespace = {
            "base64": __import__("base64"),
            "whatsapp_confirmation_image": Mock(return_value=b"image"),
            "whatsapp_order_confirmation_caption": Mock(return_value="Order"),
            "order_id_pdf": Mock(return_value=b"order-pdf"),
            "invoice_pdf": Mock(return_value=b"invoice-pdf"),
            "send_evolution_document": Mock(return_value=True),
            "_evolution_go_request": Mock(return_value=True),
            "now": Mock(return_value="test-time"),
            "db": Mock(),
        }
        exec(compile(function_source, "<whatsapp-function>", "exec"), namespace)
        return namespace

    def test_image_is_skipped_when_already_recorded(self):
        ns = self.make_function()
        order = {
            "_id": "order-1", "phone": "123",
            "whatsapp_confirmation_image_sent": True,
        }
        ns["send_evolution_document"].side_effect = [False]
        result = ns["send_order_confirmation_whatsapp"](order)
        self.assertFalse(result)
        ns["_evolution_go_request"].assert_not_called()
        ns["send_evolution_document"].assert_called_once()

    def test_failed_order_pdf_retry_skips_successful_image(self):
        ns = self.make_function()
        order = {"_id": "order-1", "phone": "123"}
        ns["send_evolution_document"].side_effect = [False, True, True]
        first = ns["send_order_confirmation_whatsapp"](order)
        self.assertFalse(first)
        self.assertTrue(order["whatsapp_confirmation_image_sent"])

        ns["send_evolution_document"].side_effect = [True, True]
        second = ns["send_order_confirmation_whatsapp"](order)
        self.assertTrue(second)
        self.assertEqual(ns["_evolution_go_request"].call_count, 1)
        self.assertTrue(order["whatsapp_order_pdf_sent"])
        self.assertTrue(order["whatsapp_invoice_pdf_sent"])
        self.assertTrue(order["whatsapp_confirmation_sent"])

    def test_completed_confirmation_is_not_sent_again(self):
        ns = self.make_function()
        order = {
            "_id": "order-1", "phone": "123",
            "whatsapp_confirmation_sent": True,
        }
        self.assertTrue(ns["send_order_confirmation_whatsapp"](order))
        ns["_evolution_go_request"].assert_not_called()
        ns["send_evolution_document"].assert_not_called()

if __name__ == "__main__":
    unittest.main(verbosity=2)
