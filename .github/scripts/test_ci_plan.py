"""Regression cases for PR selection, including dependencies outside their suite."""

import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import ci_plan as ci


class CiPlanTests(unittest.TestCase):
    def test_documentation_and_checker_edits_only_run_docs(self):
        for path in ("docs/guide.md", "docs/art/screen.svg", "README.md", "README-en.md",
                     ".github/scripts/check_docs.py", ".github/scripts/test_check_docs.py"):
            with self.subTest(path=path):
                self.assertEqual([ci.DOCS], ci.plan([path])["jobs"])
        self.assertEqual([], ci.plan(["src/apps/mobile/app/lib/app.dart", "docker/compose.sh"])["jobs"])

    def test_docs_are_additive_in_mixed_prs_and_included_in_manual_full_runs(self):
        self.assertCountEqual([ci.QUALITY, ci.DOCS], ci.plan(["src/web/example.test.ts", "docs/a.md"])["jobs"])
        self.assertIn(ci.DOCS, ci.plan()["jobs"])

    def test_mixed_frontend_and_userscript_changes_keep_the_browser_prerequisites(self):
        result = ci.plan(["src/web/src/components/Button.tsx", "src/scripts/baka-monkey/src/requests.ts"])
        self.assertCountEqual([ci.WEB, ci.QUALITY, ci.USERSCRIPT, ci.HOST, ci.BROWSER], result["jobs"])
        self.assertEqual(["static", "1/4", "2/4", "3/4", "4/4"], result["web_lanes"])

    def test_web_test_only_and_independent_smoke_suites(self):
        for path, expected in [
            ("src/web/src/components/button.test.tsx", [ci.QUALITY]),
            ("src/tests/federation-smoke/datasync.py", [ci.HOST, ci.PROTOCOL]),
            ("src/tests/federation-browser-smoke/run.py", [ci.HOST, ci.WEB, ci.BROWSER]),
            ("src/tests/upgrade-tests/test_release_contract.py", [ci.WEB, ci.PUBLISH]),
        ]:
            with self.subTest(path=path):
                self.assertCountEqual(expected, ci.plan([path])["jobs"])

    def test_linked_module_fixtures_select_their_consumers(self):
        result = ci.plan([ci.ACQUISITION_TEMPLATES + "example.csv"])
        self.assertEqual(["Bakabase.Modules.Acquisition.Tests"], result["module_projects"])
        self.assertIn(ci.QUALITY, result["jobs"])
        result = ci.plan(["src/tests/Bakabase.Modules.ThirdParty.Tests/Fixtures/Bilibili/account.json"])
        self.assertCountEqual([ci.MAIN_BUILD, ci.MAIN, ci.MODULES], result["jobs"])

    def test_package_inputs_and_backend_sources_consumed_by_vitest(self):
        result = ci.plan([".github/workflows/_deploy.yml", "src/tests/Bakabase.Tests/WorkflowTriggerMetadataTests.cs"])
        self.assertCountEqual([ci.MAIN_BUILD, ci.MAIN, ci.WEB, ci.PUBLISH, ci.QUALITY], result["jobs"])
        self.assertEqual(["backend-contracts"], result["web_lanes"])
        result = ci.plan(["src/apps/Bakabase.Service/Components/ServerData/ServerSetup.html"])
        self.assertIn(ci.PROTOCOL, result["jobs"])
        self.assertEqual(["backend-contracts"], result["web_lanes"])

    def test_unknown_and_ci_changes_match_an_explicit_full_dispatch(self):
        full = ci.plan()
        self.assertCountEqual(ci.FULL | {ci.MAIN_BUILD, ci.HOST, ci.WEB}, full["jobs"])
        for path in ("global.json", ".github/scripts/ci_plan.py", ".github/workflows/ci.yml", "new-system/config"):
            with self.subTest(path=path):
                self.assertEqual(full, ci.plan(["docs/guide.md", path]))

    def test_manual_platform_and_package_jobs_have_only_their_own_prerequisites(self):
        self.assertEqual([ci.WEB], ci.plan(suite="platforms")["jobs"])
        self.assertEqual([], ci.plan(suite="packages")["jobs"])
        self.assertNotIn(ci.DOCS, ci.plan(["src/plugins/Bakabase.Plugins.Core/SteamPlugin.cs"])["jobs"])
        self.assertIn(ci.MAIN, ci.plan(["src/plugins/Bakabase.Plugins.Core/SteamPlugin.cs"])["jobs"])
        self.assertCountEqual([ci.MODULES, ci.WEB, ci.PUBLISH],
                              ci.plan(["plugins/Bakabase.Plugins.External/media/MediaPlugin.cs"])["jobs"])
        self.assertIn(ci.USERSCRIPT, ci.plan(["plugins/Bakabase.Plugins.External/media/userscript.js"])["jobs"])
        runtime = ci.plan(["plugins/runtime/media/Integration.cs"])
        self.assertIn(ci.MAIN, runtime["jobs"])
        self.assertIn("Bakabase.Modules.PluginHost.Tests", runtime["module_projects"])

    def test_rename_uses_both_paths_and_preserves_newlines(self):
        with tempfile.TemporaryDirectory() as temp:
            repo = Path(temp)
            def git(*args):
                subprocess.run(["git", *args], cwd=repo, check=True, capture_output=True)
            git("init", "--quiet")
            git("config", "user.name", "Test")
            git("config", "user.email", "test@example.com")
            git("config", "commit.gpgsign", "false")
            (repo / "docs").mkdir()
            old = repo / "docs/old"
            old.write_text("moved")
            git("add", ".")
            git("commit", "-qm", "base")
            new = repo / "new\npath"
            old.rename(new)
            git("add", "-A")
            git("commit", "-qm", "move")
            run = subprocess.run
            with patch.object(ci.subprocess, "run", side_effect=lambda *a, **kw: run(*a, cwd=repo, **kw)):
                self.assertCountEqual(["docs/old", "new\npath"], ci.changed_paths())


if __name__ == "__main__":
    unittest.main()
