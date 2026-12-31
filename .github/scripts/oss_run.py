#!/usr/bin/env python3
"""Run an upload/transfer command with a per-attempt wall-clock timeout and fresh-socket retries.

Cross-border uploads from GitHub-hosted runners to regional OSS or GitHub Releases
typically finish in 15–60 seconds, but occasionally land on a blackholed or severely
throttled TCP path where ossutil64 (which has no socket read/write timeout flag in
v1.7.16) stalls for 30–60+ minutes. Killing the entire process group after a bounded
deadline and retrying opens a fresh TCP connection that normally succeeds immediately.
"""

from __future__ import annotations

import argparse
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import time


DEFAULT_TIMEOUT_SECONDS = 150.0
DEFAULT_ATTEMPTS = 3
DEFAULT_BACKOFF_SECONDS = 3.0
DEFAULT_CHECKPOINT_DIR = ".ossutil_checkpoint"
OSS_MULTIPART_ARGS = (
    "--bigfile-threshold=1048576",
    "--part-size=1048576",
    "--parallel=16",
    "--jobs=4",
)


def enrich_ossutil_command(command: list[str]) -> list[str]:
    """Enable 1 MB x 16-stream multipart transfers for local->OSS ossutil cp uploads.

    ossutil 1.7.16 defaults --bigfile-threshold to 100 MB, forcing 40-95 MB APKs/installers
    onto a single trans-Pacific TCP stream that collapses to ~15-25 KB/s under packet loss.
    """
    if len(command) < 3 or not Path(command[0]).name.startswith("ossutil") or command[1] != "cp":
        return command
    if any(arg.startswith(("--bigfile-threshold", "--part-size", "--parallel")) for arg in command[2:]):
        return command
    positional = [arg for arg in command[2:] if not arg.startswith("-")]
    # Only inject multipart concurrency when uploading from local disk to oss://
    if len(positional) >= 2 and not positional[0].startswith("oss://") and positional[-1].startswith("oss://"):
        return [*command, *OSS_MULTIPART_ARGS]
    return command


def kill_process_group(proc: subprocess.Popen) -> None:
    if proc.poll() is not None:
        return
    if os.name != "nt":
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    else:
        proc.kill()
    try:
        proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait()


def run_bounded(
    command: list[str],
    *,
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
    attempts: int = DEFAULT_ATTEMPTS,
    backoff: float = DEFAULT_BACKOFF_SECONDS,
    checkpoint_dir: Path | None = Path(DEFAULT_CHECKPOINT_DIR),
    label: str | None = None,
    sleep_fn=time.sleep,
) -> int:
    if not command:
        raise ValueError("No command supplied to oss_run.py")
    if timeout <= 0:
        raise ValueError("timeout must be positive")
    if attempts < 1:
        raise ValueError("attempts must be at least 1")

    effective_command = enrich_ossutil_command(command)
    desc = label or " ".join(command[:3])
    last_code = 1

    for attempt in range(1, attempts + 1):
        started = time.monotonic()
        popen_kwargs = {}
        if os.name != "nt":
            popen_kwargs["start_new_session"] = True

        proc = subprocess.Popen(effective_command, **popen_kwargs)
        try:
            returncode = proc.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            elapsed = time.monotonic() - started
            kill_process_group(proc)
            # Keep .ossutil_checkpoint on timeout so completed 1 MB multipart chunks
            # are resumed on the next attempt instead of restarting from 0%.
            last_code = 124
            if attempt < attempts:
                print(
                    f"::warning::[{desc}] timed out after {elapsed:.1f}s "
                    f"(limit {timeout:.0f}s) on attempt {attempt}/{attempts}; "
                    f"terminated stalled transfer and resuming with fresh connections...",
                    file=sys.stderr,
                    flush=True,
                )
                sleep_fn(backoff * attempt)
                continue
            print(
                f"::error::[{desc}] timed out after {elapsed:.1f}s on final attempt {attempt}/{attempts}",
                file=sys.stderr,
                flush=True,
            )
            return last_code

        elapsed = time.monotonic() - started
        if returncode == 0:
            print(f"[{desc}] succeeded on attempt {attempt}/{attempts} in {elapsed:.1f}s", flush=True)
            return 0

        # Clear potentially invalid UploadId state after an explicit non-zero error.
        if checkpoint_dir is not None and checkpoint_dir.exists():
            shutil.rmtree(checkpoint_dir, ignore_errors=True)
        last_code = returncode
        if attempt < attempts:
            print(
                f"::warning::[{desc}] exited with code {returncode} after {elapsed:.1f}s "
                f"on attempt {attempt}/{attempts}; retrying...",
                file=sys.stderr,
                flush=True,
            )
            sleep_fn(backoff * attempt)
        else:
            print(
                f"::error::[{desc}] failed with exit code {returncode} on final attempt {attempt}/{attempts}",
                file=sys.stderr,
                flush=True,
            )

    return last_code


def main(argv: list[str] | None = None) -> int:
    raw = list(sys.argv[1:] if argv is None else argv)
    if "--" in raw:
        sep = raw.index("--")
        opt_args, command = raw[:sep], raw[sep + 1 :]
    else:
        parser_err = "Separate oss_run.py options from the target command with '--'."
        print(f"::error::{parser_err}", file=sys.stderr)
        return 2

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--timeout", type=float, default=DEFAULT_TIMEOUT_SECONDS,
                        help="Max wall-clock seconds per attempt before killing and retrying")
    parser.add_argument("--attempts", type=int, default=DEFAULT_ATTEMPTS,
                        help="Maximum number of attempts")
    parser.add_argument("--backoff", type=float, default=DEFAULT_BACKOFF_SECONDS,
                        help="Base sleep seconds between retries")
    parser.add_argument("--checkpoint-dir", default=DEFAULT_CHECKPOINT_DIR,
                        help="ossutil checkpoint directory cleared before retries (empty to disable)")
    parser.add_argument("--label", default=None,
                        help="Human-readable label for log messages")
    args = parser.parse_args(opt_args)

    checkpoint = Path(args.checkpoint_dir) if args.checkpoint_dir else None
    return run_bounded(
        command,
        timeout=args.timeout,
        attempts=args.attempts,
        backoff=args.backoff,
        checkpoint_dir=checkpoint,
        label=args.label,
    )


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError) as error:
        print(f"::error::oss_run failed: {error}", file=sys.stderr)
        sys.exit(1)
