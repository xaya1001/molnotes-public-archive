from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


CHECK = Path(__file__).resolve().parents[1] / "scripts/check-scripts-and-workflows.py"
SHA = "a" * 40


class StaticCheckTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.git("init", "--quiet")

    def git(self, *args):
        subprocess.run(["git", *args], cwd=self.root, check=True)

    def write(self, name, source, *, tracked=True):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(source, encoding="utf-8")
        if tracked:
            self.git("add", "--", name)

    def check_repo(self, expected):
        result = subprocess.run(
            [sys.executable, CHECK], cwd=self.root, text=True, capture_output=True
        )
        self.assertEqual(result.returncode, expected, result.stdout + result.stderr)

    def test_push_paths_ignore_fails_but_pull_request_paths_ignore_passes(self):
        path = ".github/workflows/check.yml"
        for event, expected in [("pull_request", 0), ("push", 1)]:
            with self.subTest(event=event):
                self.write(path, f"""\
on:
  {event}:
    paths-ignore: ['docs/**']
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - run: echo Ready
""")
                self.check_repo(expected)

    def test_external_actions_and_reusable_workflows_require_a_full_sha(self):
        path = ".github/workflows/check.yaml"
        workflow = """\
on: [push]
jobs:
  reuse:
    uses: example/actions/.github/workflows/example.yml@{workflow_ref}
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: example/action@{action_ref}
      - uses: ./example-action
      - uses: docker://example/image:v1
"""
        cases = [(SHA, SHA, 0), ("main", SHA, 1), (SHA, SHA[:-1], 1)]
        for workflow_ref, action_ref, expected in cases:
            with self.subTest(workflow_ref=workflow_ref, action_ref=action_ref):
                self.write(
                    path, workflow.format(workflow_ref=workflow_ref, action_ref=action_ref)
                )
                self.check_repo(expected)

    def test_tracked_extensionless_shell_script_uses_its_shebang(self):
        path = ".githooks/sample hook"
        source = '#!/usr/bin/env bash\nitems=(one)\nprintf "%s\\n" "${items[0]}"\n'
        self.write(path, source + "if\n", tracked=False)
        self.check_repo(0)
        self.git("add", "--", path)
        self.check_repo(1)
        self.write(path, source)
        self.check_repo(0)
