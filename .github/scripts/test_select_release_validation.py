import unittest

from select_release_validation import select_scope


class ReleaseValidationTests(unittest.TestCase):
    def test_workflow_or_manual_run_exercises_all_platforms(self):
        self.assertEqual(select_scope(None), "full")
        self.assertEqual(select_scope(["docker/Dockerfile", ".github/workflows/_build.yml"]), "full")

    def test_local_compose_changes_do_not_package_the_app(self):
        paths = ["docker/source.sh", "docker/test-source-wrapper.py", "docs/docker-installation.md"]
        self.assertEqual(select_scope(paths), "compose")

    def test_image_inputs_and_new_docker_files_exercise_both_container_platforms(self):
        for path in ("docker/Dockerfile", "docker/global.json", "docker/smoke-test.py", "docker/new-input"):
            with self.subTest(path=path):
                self.assertEqual(select_scope(["docker/compose.yaml", path]), "containers")
