import unittest

from app.product_images import normalize_product_image_url, normalize_product_images


class ProductImageNormalizationTests(unittest.TestCase):
    def test_extracts_markdown_wrapped_localhost_image(self):
        value = "![Mutton](http://localhost:8000/uploads/mutton.jpg)"
        self.assertEqual(
            normalize_product_image_url(value),
            "https://api.ammahomepickles.in/uploads/mutton.jpg",
        )

    def test_rewrites_loopback_upload_urls_to_configured_api(self):
        self.assertEqual(
            normalize_product_image_url(
                "http://127.0.0.1:8000/uploads/item.webp",
                "https://api.example.test",
            ),
            "https://api.example.test/uploads/item.webp",
        )

    def test_preserves_cloudinary_and_site_relative_assets(self):
        cloudinary = "https://res.cloudinary.com/example/image/upload/item.jpg"
        self.assertEqual(normalize_product_image_url(cloudinary), cloudinary)
        self.assertEqual(normalize_product_image_url("/logo.jpg"), "/logo.jpg")

    def test_normalizes_legacy_single_image_and_deduplicates(self):
        values = normalize_product_images([
            "![Pickle](http://localhost:8000/uploads/pickle.jpg)",
            "https://api.ammahomepickles.in/uploads/pickle.jpg",
            None,
            "",
        ])
        self.assertEqual(values, ["https://api.ammahomepickles.in/uploads/pickle.jpg"])

    def test_rejects_non_url_values(self):
        self.assertIsNone(normalize_product_image_url("not-an-image"))
        self.assertIsNone(normalize_product_image_url("http://untrusted.example/image.jpg"))
        self.assertEqual(normalize_product_images(None), [])


if __name__ == "__main__":
    unittest.main()
