import unittest
from app.home_content import DEFAULT_HOME_CONTENT, normalize_home_content


class HomeContentTests(unittest.TestCase):
    def test_defaults_match_home_contract(self):
        value = normalize_home_content(DEFAULT_HOME_CONTENT)
        self.assertTrue(value["enabled"])
        self.assertEqual(value["new_arrivals_title"], "Just Arrived")
        self.assertEqual(value["slides"][0]["target_path"], "/pickles")

    def test_rejects_external_navigation(self):
        payload = {**DEFAULT_HOME_CONTENT, "slides": [{**DEFAULT_HOME_CONTENT["slides"][0], "target_path": "//evil.example"}]}
        with self.assertRaises(ValueError):
            normalize_home_content(payload)

    def test_rejects_non_https_image(self):
        payload = {**DEFAULT_HOME_CONTENT, "slides": [{**DEFAULT_HOME_CONTENT["slides"][0], "image_url": "http://example.com/banner.jpg"}]}
        with self.assertRaises(ValueError):
            normalize_home_content(payload)

    def test_limits_slide_count(self):
        payload = {**DEFAULT_HOME_CONTENT, "slides": DEFAULT_HOME_CONTENT["slides"] * 13}
        with self.assertRaises(ValueError):
            normalize_home_content(payload)

    def test_bounds_text_fields(self):
        payload = {**DEFAULT_HOME_CONTENT, "new_arrivals_title": "A" * 80}
        with self.assertRaises(ValueError):
            normalize_home_content(payload)


if __name__ == "__main__":
    unittest.main()
