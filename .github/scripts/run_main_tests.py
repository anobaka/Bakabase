#!/usr/bin/env python3
"""Run prebuilt Bakabase.Tests slices in isolated parallel processes."""

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time


ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DLL = ROOT / "src/tests/Bakabase.Tests/bin/Debug/net9.0/Bakabase.Tests.dll"

# Ordered decision list partitioning every test FQN (including future tests) into
# exact disjoint slices. Each entry compiles to pure '&'-joined FullyQualifiedName
# predicates excluding all earlier prefixes, avoiding '|' precedence pitfalls and
# isolating process-wide [DoNotParallelize] locks across separate OS processes.
SLICE_RULES = (
    ("data-sync", "Bakabase.Tests.DataSync.Convergence.DataSyncConvergenceTests."),
    ("data-sync", "Bakabase.Tests.DataSync.Convergence."),
    ("data-sync", "Bakabase.Tests.DataSync.Apply."),
    ("data-sync", "Bakabase.Tests.DataSync."),
    ("acquisition-artifacts", "Bakabase.Tests.AcquisitionReplanTests."),
    ("acquisition-artifacts", "Bakabase.Tests.AcquisitionRecoveryTests."),
    ("acquisition-artifacts", "Bakabase.Tests.Artifacts."),
    ("acquisition-artifacts", "Bakabase.Tests.Acquisition"),
    ("federation-cloud-workflow", "Bakabase.Tests.Federation."),
    ("federation-cloud-workflow", "Bakabase.Tests.RemoteAccess."),
    ("federation-cloud-workflow", "Bakabase.Tests.Cloud"),
    ("federation-cloud-workflow", "Workflow"),
    ("federation-cloud-workflow", "PostParser"),
    ("federation-cloud-workflow", "Bakabase.Tests.PathMark"),
    ("other", "Bakabase.Tests.Resource"),
    ("other", "Bakabase.Tests.ExHentai"),
    ("other", "Bakabase.Tests.ArchiveFormat"),
    ("other", "Bakabase.Tests.Collection"),
    ("other", None),
)


@dataclass(frozen=True)
class SliceSpec:
    group: str
    index: int
    label: str
    clauses: tuple[tuple[str, str], ...]

    @property
    def filter_expression(self) -> str:
        return "&".join(f"FullyQualifiedName{op}{value}" for op, value in self.clauses)


@dataclass(frozen=True)
class SliceResult:
    spec: SliceSpec
    returncode: int
    elapsed: float
    log: Path
    error: str = ""


def build_slices(rules=SLICE_RULES) -> dict[str, list[SliceSpec]]:
    if not rules or rules[-1][1] is not None:
        raise ValueError("SLICE_RULES must end with a catch-all (group, None) entry")
    seen_needles = set()
    excluded: list[str] = []
    grouped: dict[str, list[SliceSpec]] = {}
    for pos, (group, needle) in enumerate(rules):
        if needle is None and pos != len(rules) - 1:
            raise ValueError("Only the final rule in SLICE_RULES may be a catch-all")
        if needle is not None:
            if not needle or any(ch in needle for ch in "&|()=!~"):
                raise ValueError(f"Invalid filter needle: {needle!r}")
            if needle in seen_needles:
                raise ValueError(f"Duplicate filter needle: {needle!r}")
            seen_needles.add(needle)
        clauses = [("!~", prev) for prev in excluded]
        if needle is not None:
            clauses.append(("~", needle))
            excluded.append(needle)
        bucket = grouped.setdefault(group, [])
        label = needle.removeprefix("Bakabase.Tests.").strip(".") if needle else "remaining"
        bucket.append(SliceSpec(group=group, index=len(bucket), label=label, clauses=tuple(clauses)))
    return grouped


SLICES_BY_GROUP = build_slices()
GROUPS = tuple(SLICES_BY_GROUP.keys())


def matches_clauses(fqn: str, clauses: tuple[tuple[str, str], ...]) -> bool:
    return all((value in fqn) if op == "~" else (value not in fqn) for op, value in clauses)


def make_temp_root() -> tuple[Path, bool]:
    # Under with-scratch.sh, TMPDIR is already a private short directory near the
    # macOS Unix-socket length ceiling, so place s0..sN directly inside it.
    if os.environ.get("BAKABASE_SCRATCH_RUN_DIR"):
        return Path(tempfile.gettempdir()), False
    return Path(tempfile.mkdtemp(prefix="bt")), True


def run_slice(spec: SliceSpec, dll: Path, results_directory: Path, temp_root: Path) -> SliceResult:
    slice_name = f"slice-{spec.index}-{spec.label.replace('.', '_')}"
    directory = results_directory / slice_name
    log = directory / "test.log"
    slice_tmp = temp_root / f"s{spec.index}"
    started = time.monotonic()
    try:
        directory.mkdir(parents=True, exist_ok=True)
        slice_tmp.mkdir(parents=True, exist_ok=True)
        slice_tmp_str = str(slice_tmp) + os.sep
        env = os.environ.copy()
        env["TMPDIR"] = slice_tmp_str
        env["TMP"] = slice_tmp_str
        env["TEMP"] = slice_tmp_str
        env.pop("BAKABASE_TEST_FIXTURE_ROOT", None)

        command = [
            "dotnet", str(dll),
            "--minimum-expected-tests", "1",
            "--no-ansi", "--no-progress",
            "--report-trx",
            "--results-directory", str(directory),
        ]
        if spec.filter_expression:
            command.extend(["--filter", spec.filter_expression])

        with log.open("w", encoding="utf-8") as output:
            completed = subprocess.run(
                command, cwd=ROOT, env=env, stdout=output, stderr=subprocess.STDOUT, check=False
            )
        if completed.returncode == 0:
            shutil.rmtree(slice_tmp, ignore_errors=True)
        return SliceResult(spec, completed.returncode, time.monotonic() - started, log)
    except OSError as error:
        return SliceResult(spec, 1, time.monotonic() - started, log, str(error))


def run(group: str, results_directory: Path, dll: Path = DEFAULT_DLL, workers: int = 4) -> int:
    if workers < 1:
        raise ValueError("workers must be positive")
    if group not in SLICES_BY_GROUP:
        raise ValueError(f"Unknown main test group {group!r}; expected one of {GROUPS}")
    dll = dll.resolve()
    if not dll.is_file():
        raise FileNotFoundError(f"Compiled test assembly not found: {dll}")
    results_directory = results_directory.resolve()
    specs = SLICES_BY_GROUP[group]

    temp_root, owns_temp_root = make_temp_root()
    results: list[SliceResult] = []
    print(f"Running {len(specs)} '{group}' slices from {dll.name} with {workers} workers", flush=True)
    try:
        with ThreadPoolExecutor(max_workers=min(workers, len(specs))) as pool:
            pending = {
                pool.submit(run_slice, spec, dll, results_directory, temp_root): spec
                for spec in specs
            }
            for future in as_completed(pending):
                spec = pending[future]
                try:
                    result = future.result()
                except Exception as error:
                    fallback_log = results_directory / f"slice-{spec.index}" / "test.log"
                    result = SliceResult(spec, 1, 0.0, fallback_log, str(error))
                results.append(result)
                status = "PASS" if result.returncode == 0 else "FAIL"
                print(
                    f"{status} {spec.group}[{spec.index}:{spec.label}]: "
                    f"{result.elapsed:.1f} s, exit {result.returncode}; log: {result.log}",
                    flush=True,
                )
                if result.returncode:
                    print(f"::group::{spec.group}[{spec.index}:{spec.label}] failure output", flush=True)
                    if result.error:
                        print(result.error, flush=True)
                    if result.log.is_file():
                        print(result.log.read_text(encoding="utf-8", errors="replace"), flush=True)
                    print("::endgroup::", flush=True)
    finally:
        failures = sorted(
            f"{r.spec.group}[{r.spec.index}:{r.spec.label}]" for r in results if r.returncode
        )
        if owns_temp_root and not failures:
            shutil.rmtree(temp_root, ignore_errors=True)

    print(
        f"Main shard '{group}' results: {len(results) - len(failures)} passed, {len(failures)} failed",
        flush=True,
    )
    for failed in failures:
        print(f"::error::Test slice failed: {failed}", file=sys.stderr)
    return 1 if failures else 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--group", choices=GROUPS, required=True)
    parser.add_argument("--results-directory", type=Path, required=True)
    parser.add_argument("--dll", type=Path, default=DEFAULT_DLL)
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    return run(args.group, args.results_directory, args.dll, args.workers)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError) as error:
        print(f"::error::Unable to run main test slices: {error}", file=sys.stderr)
        sys.exit(1)
