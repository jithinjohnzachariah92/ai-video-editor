import tempfile
import unittest
from pathlib import Path

from ave.playbook import FILES, TEMPLATES, init_playbook, read_playbook


class PlaybookTests(unittest.TestCase):
    def test_templates_exist_for_every_file(self):
        for name in FILES:
            self.assertTrue((TEMPLATES / name).exists(), name)

    def test_init_creates_missing_files_and_never_overwrites(self):
        with tempfile.TemporaryDirectory() as d:
            folder = Path(d) / "playbook"
            folder.mkdir()
            (folder / "shorts.md").write_text("# mine\n- keep this")
            created = init_playbook(folder)
            self.assertEqual(sorted(p.name for p in created), ["house_style.md", "long_form.md"])
            self.assertEqual((folder / "shorts.md").read_text(), "# mine\n- keep this")
            self.assertEqual(init_playbook(folder), [])
            self.assertIn("keep this", read_playbook(folder))

    def test_no_playbook_reads_empty(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertEqual(read_playbook(Path(d) / "none"), "")


if __name__ == "__main__":
    unittest.main()
