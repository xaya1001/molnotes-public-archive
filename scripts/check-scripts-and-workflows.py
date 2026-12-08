"""Run fast static checks on tracked scripts and GitHub Actions workflows."""

import os
from pathlib import Path
import re
from shutil import which
from subprocess import check_output, run
import sys

try:
    import yaml
except ModuleNotFoundError:
    sys.exit("PyYAML is required. Install it for this Python interpreter.")


SHELL_SHEBANG = re.compile(
    rb"#![ \t]*(?:\S*/)?(?:env[ \t]+(?:-S[ \t]+)?)?(sh|bash)(?:\s|$)"
)
WORKFLOWS = Path(".github/workflows")
PINNED_USES = re.compile(r"[^@]+@[0-9a-fA-F]{40}")


def shell_for(path):
    if path.suffix not in ("", ".sh"):
        return None
    with path.open("rb") as script:
        shebang = SHELL_SHEBANG.match(script.readline(256))
    if shebang:
        return shebang[1].decode("ascii")
    return "sh" if path.suffix == ".sh" else None


def workflow_errors(path):
    try:
        workflow = yaml.load(path.read_bytes(), Loader=yaml.BaseLoader)
    except yaml.YAMLError as error:
        yield f"{path}: {error}"
        return
    if not isinstance(workflow, dict):
        yield f"{path}: expected a workflow mapping"
        return

    events = workflow.get("on")
    push = events.get("push") if isinstance(events, dict) else None
    if isinstance(push, dict) and "paths-ignore" in push:
        yield f"{path}: on.push.paths-ignore is forbidden"

    for job in workflow.get("jobs", {}).values():
        for entry in [job, *job.get("steps", [])]:
            if "uses" not in entry:
                continue
            uses = entry["uses"]
            if isinstance(uses, str) and (
                uses.startswith(("./", "docker://")) or PINNED_USES.fullmatch(uses)
            ):
                continue
            yield f"{path}: external uses must pin a 40-character commit SHA: {uses}"


def main():
    ruff = which("ruff") or which(str(Path.home() / ".local/bin/ruff"))
    if not ruff:
        sys.exit("Ruff is required. Install it on PATH or in ~/.local/bin.")
    if not which("shellcheck"):
        sys.exit("ShellCheck is required. Install it on PATH.")
    tracked = check_output(["git", "ls-files", "-z"]).split(b"\0")
    python_files = []
    shell_files = {"sh": [], "bash": []}
    errors = []
    for name in filter(None, tracked):
        path = Path(os.fsdecode(name))
        if path.is_symlink() or not path.is_file():
            continue
        if path.suffix == ".py":
            python_files.append(path)
        elif path.parent == WORKFLOWS and path.suffix in (".yml", ".yaml"):
            errors.extend(workflow_errors(path))
        elif shell := shell_for(path):
            shell_files[shell].append(path)

    if errors:
        print("\n".join(errors), file=sys.stderr)
    results = []
    if python_files:
        rules = "E9,F63,F7,F82,F401,F841,F402"
        args = [ruff, "check", "--isolated", "--no-cache", "--select", rules]
        results.append(run([*args, "--", *python_files]).returncode)
    for shell, paths in shell_files.items():
        if paths:
            results.extend(run([shell, "-n", "--", path]).returncode for path in paths)
            args = ["shellcheck", "-S", "error", "-s", shell]
            results.append(run([*args, "--", *paths]).returncode)
    return int(bool(errors or any(results)))


if __name__ == "__main__":
    sys.exit(main())
