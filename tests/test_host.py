import io
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "helper"))
import host  # noqa: E402


class FramingTest(unittest.TestCase):
    def test_round_trip(self):
        msg = {"type": "info", "title": "月が綺麗ですね"}
        self.assertEqual(host.read_message(io.BytesIO(host.encode_message(msg))), msg)

    def test_eof_returns_none(self):
        self.assertIsNone(host.read_message(io.BytesIO(b"")))


class FilenameTest(unittest.TestCase):
    def test_slashes_and_colons(self):
        self.assertEqual(host.safe_filename("AC/DC: Live"), "AC-DC- Live")

    def test_leading_dots(self):
        self.assertEqual(host.safe_filename("..hidden"), "hidden")

    def test_empty(self):
        self.assertEqual(host.safe_filename("   "), "untitled")

    def test_long_names_cut_on_a_character(self):
        name = host.safe_filename("あ" * 100)
        self.assertLessEqual(len(name.encode("utf-8")), 200)
        self.assertTrue(set(name) == {"あ"})

    def test_unique_path(self):
        with tempfile.TemporaryDirectory() as d:
            open(os.path.join(d, "song.mp3"), "w").close()
            open(os.path.join(d, "song 2.mp3"), "w").close()
            self.assertEqual(host.unique_path(d, "song"), os.path.join(d, "song 3.mp3"))


if __name__ == "__main__":
    unittest.main()
