"""Offline documentation checks for the main Bakabase repository."""

import tempfile
import unittest
from pathlib import Path

from check_docs import check


class CheckDocsTests(unittest.TestCase):
    def setUp(self):
        self.files = {
            "README.md": "[首页](https://www.bakabase.com/) [镜像官网](https://mirror.bakabase.com/) [独立备用地址](https://bakabase-mirror.pages.dev/)",
            "README-en.md": "[Home](https://www.bakabase.com/en/) [Mirror](https://mirror.bakabase.com/en/) [Independent mirror](https://bakabase-mirror.pages.dev/en/)",
        }

    def check(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name, text in self.files.items():
                (root / name).parent.mkdir(parents=True, exist_ok=True)
                (root / name).write_text(text, encoding="utf-8")
            return check(root, set(self.files))

    def test_both_homepages_must_use_https_and_match_the_readme_language(self):
        self.assertEqual([], self.check())
        self.files["README-en.md"] = self.files["README.md"]
        errors = self.check()
        self.assertTrue(any("https://www.bakabase.com/en/" in e for e in errors))
        self.assertTrue(any("https://mirror.bakabase.com/en/" in e for e in errors))
        self.files["README.md"] += "\n[guide](http://www.bakabase.com/guide/)"
        self.assertTrue(any("expected HTTPS" in e for e in self.check()))

    def test_missing_file_and_section_on_unchanged_referrers(self):
        self.files.update({
            "docs/start.html": '<a href="how%20to.md#override人工裁定">link</a>',
            "docs/how to.md": "## Override（人工裁定）\n[![alt](diagram.png)](../README.md#setup)",
            "docs/diagram.png": "image",
        })
        self.files["README.md"] += "\n## Setup"
        self.assertEqual([], self.check())
        del self.files["docs/diagram.png"]
        self.files["README.md"] = self.files["README.md"].replace("## Setup", "## Install")
        errors = self.check()
        self.assertEqual(2, len(errors))
        self.assertTrue(any("diagram.png" in e for e in errors))
        self.assertTrue(any("README.md#setup" in e for e in errors))

    def test_links_inside_code_and_comments_are_examples(self):
        self.files["docs/guide.md"] = """
An example `[example](bad.md)`<!-- <img src="gone.png"> -->
```markdown
[example](bad.md)
```
~~~html
<a href="bad.html">Example</a>
~~~
[example](https://external.invalid/)
"""
        self.assertEqual([], self.check())

    def test_case_sensitive_paths_and_html_ids(self):
        self.files["docs/guide.md"] = '[one](page.html#ok)\n[two](page.html#OK)\n[three](Page.html)'
        self.files["docs/page.html"] = '<h1 id="ok">Example</h1>'
        errors = self.check()
        self.assertEqual(2, len(errors))
        self.assertTrue(any("page.html#OK" in e for e in errors))
        self.assertTrue(any("Page.html" in e for e in errors))


if __name__ == "__main__":
    unittest.main()
