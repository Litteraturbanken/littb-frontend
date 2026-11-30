"""Developer tasks for the Litteraturbanken frontend migration."""

from __future__ import annotations

import json
import os
import shlex
import signal
import socket
import subprocess
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Sequence

from invoke import Collection, Context, Exit, task


ROOT = Path(__file__).resolve().parent
VISUAL_BASELINE_PATH = "nuxt/test/visual/baselines"
VISUAL_BASELINE_MANIFEST_PATH = "nuxt/test/visual/baseline-review.json"


def _default_backend_dir() -> Path:
    result = subprocess.run(
        ["git", "rev-parse", "--git-common-dir"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    if result.returncode == 0:
        common_directory = Path(result.stdout.strip())
        if not common_directory.is_absolute():
            common_directory = ROOT / common_directory
        common_directory = common_directory.resolve()
        if common_directory.name == ".git":
            return common_directory.parent.parent / "lb-backend"
    return ROOT.parent / "lb-backend"


def _environment_path(name: str, default: Path) -> Path:
    return Path(os.environ.get(name, str(default))).expanduser().resolve()


def _environment_port(name: str, default: int) -> int:
    raw = os.environ.get(name, str(default))
    try:
        port = int(raw)
    except ValueError as error:
        raise Exit(f"{name} must be an integer, got {raw!r}") from error
    if not 1 <= port <= 65535:
        raise Exit(f"{name} must be between 1 and 65535, got {port}")
    return port


def _infra_dir() -> Path:
    return _environment_path(
        "LB_INFRA_DIR",
        _default_backend_dir().parent / "lb-infra",
    )


@dataclass(frozen=True)
class Settings:
    backend_app: str
    backend_dir: Path
    backend_host: str
    backend_port: int
    nuxt_dir: Path
    nuxt_port: int

    @classmethod
    def from_environment(cls) -> "Settings":
        return cls(
            backend_app=os.environ.get("LB_BACKEND_APP", "lbapi.web:app"),
            backend_dir=_environment_path(
                "LB_BACKEND_DIR", _default_backend_dir()
            ),
            backend_host=os.environ.get("LB_BACKEND_HOST", "127.0.0.1"),
            backend_port=_environment_port("LB_BACKEND_PORT", 8000),
            nuxt_dir=_environment_path("NUXT_DIR", ROOT / "nuxt"),
            nuxt_port=_environment_port("NUXT_PORT", 3020),
        )


def _backend_python(settings: Settings) -> str:
    configured = os.environ.get("LB_BACKEND_PYTHON")
    if configured:
        return configured
    virtualenv_python = settings.backend_dir / ".venv" / "bin" / "python"
    return str(virtualenv_python) if virtualenv_python.is_file() else sys.executable


def _backend_command(settings: Settings) -> list[str]:
    return [
        _backend_python(settings),
        "-m",
        "uvicorn",
        settings.backend_app,
        "--reload",
        "--host",
        settings.backend_host,
        "--port",
        str(settings.backend_port),
    ]


def _nuxt_command(settings: Settings) -> list[str]:
    return ["yarn", "dev", "--port", str(settings.nuxt_port)]


def _nuxt_environment(settings: Settings) -> dict[str, str]:
    backend_origin = f"http://{settings.backend_host}:{settings.backend_port}"
    return {
        "LBAPI_PROXY_TARGET": backend_origin,
        "NUXT_API_BASE": f"{backend_origin}/v2",
    }


def _nuxt_node_environment(settings: Settings) -> dict[str, str]:
    version_file = settings.nuxt_dir / ".nvmrc"
    if not version_file.is_file():
        raise Exit(f"Nuxt Node version file does not exist: {version_file}")
    version = version_file.read_text().strip().removeprefix("v")
    if not version:
        raise Exit(f"Nuxt Node version file is empty: {version_file}")
    nvm_directory = Path(os.environ.get("NVM_DIR", str(Path.home() / ".nvm")))
    node_directory = nvm_directory / "versions" / "node" / f"v{version}" / "bin"
    return {
        "PATH": os.pathsep.join((str(node_directory), os.environ.get("PATH", "")))
    }


def _openapi_schema(settings: Settings) -> str:
    return os.environ.get(
        "LBAPI_OPENAPI_SCHEMA",
        f"http://{settings.backend_host}:{settings.backend_port}/v2/openapi.json",
    )


def _openapi_snapshot(settings: Settings) -> Path:
    return settings.backend_dir / "openapi" / "v2.json"


def _export_backend_openapi(context: Context, settings: Settings) -> None:
    _run(
        context,
        [_backend_python(settings), "scripts/export_v2_openapi.py"],
        settings.backend_dir,
    )


def _check_backend_openapi(context: Context, settings: Settings) -> None:
    _run(
        context,
        [_backend_python(settings), "scripts/export_v2_openapi.py", "--check"],
        settings.backend_dir,
    )


def _check_nuxt_contracts(
    context: Context,
    settings: Settings,
) -> None:
    _run(
        context,
        [
            "yarn",
            "tsc",
            "--noEmit",
            "--project",
            "tsconfig.contracts.json",
        ],
        settings.nuxt_dir,
        env=_nuxt_node_environment(settings),
    )


def _visual_review_base(repository: Path) -> tuple[str, str]:
    configured = os.environ.get("VISUAL_BASELINE_REVIEW_BASE")
    if configured:
        result = subprocess.run(
            ["git", "rev-parse", "--verify", "--quiet", f"{configured}^{{commit}}"],
            cwd=repository,
            capture_output=True,
            text=True,
            check=False,
        )
        if result.returncode != 0:
            raise Exit("VISUAL_BASELINE_REVIEW_BASE is not a valid commit")
        return result.stdout.strip(), "VISUAL_BASELINE_REVIEW_BASE"

    origin_head = subprocess.run(
        ["git", "rev-parse", "--verify", "--quiet", "origin/HEAD^{commit}"],
        cwd=repository,
        capture_output=True,
        text=True,
        check=False,
    )
    if origin_head.returncode == 0:
        merge_base = subprocess.run(
            ["git", "merge-base", "HEAD", origin_head.stdout.strip()],
            cwd=repository,
            capture_output=True,
            text=True,
            check=False,
        )
        if merge_base.returncode == 0:
            return merge_base.stdout.strip(), "merge-base with origin/HEAD"

    parent = subprocess.run(
        ["git", "rev-parse", "--verify", "--quiet", "HEAD^"],
        cwd=repository,
        capture_output=True,
        text=True,
        check=False,
    )
    if parent.returncode == 0:
        return parent.stdout.strip(), "fallback: HEAD^"

    head = subprocess.run(
        ["git", "rev-parse", "--verify", "HEAD^{commit}"],
        cwd=repository,
        capture_output=True,
        text=True,
        check=False,
    )
    if head.returncode != 0:
        raise Exit("Unable to resolve a visual-baseline review base")
    return head.stdout.strip(), "fallback: HEAD"


def _head_blob(repository: Path, relative_path: str, label: str) -> bytes:
    entry = subprocess.run(
        ["git", "ls-tree", "-z", "--full-tree", "HEAD", "--", relative_path],
        cwd=repository,
        capture_output=True,
        check=False,
    )
    records = [record for record in entry.stdout.split(b"\0") if record]
    if entry.returncode != 0 or len(records) != 1:
        raise Exit(f"The committed {label} is missing")
    try:
        metadata, encoded_path = records[0].split(b"\t", 1)
        mode, object_type, object_id = metadata.split(b" ", 2)
        path = encoded_path.decode("utf-8")
    except (UnicodeDecodeError, ValueError) as error:
        raise Exit(f"The committed {label} entry is malformed") from error
    if path != relative_path or mode != b"100644" or object_type != b"blob":
        raise Exit(f"The committed {label} must be a regular file")
    blob = subprocess.run(
        ["git", "cat-file", "blob", object_id.decode("ascii")],
        cwd=repository,
        capture_output=True,
        check=False,
    )
    if blob.returncode != 0:
        raise Exit(f"Unable to read the committed {label}")
    return blob.stdout


def _verify_visual_baselines(repository: Path = ROOT) -> None:
    root_result = subprocess.run(
        ["git", "rev-parse", "--show-toplevel"],
        cwd=repository,
        capture_output=True,
        text=True,
        check=False,
    )
    if root_result.returncode != 0:
        raise Exit("Unable to resolve the visual-baseline repository root")
    repository_root = Path(root_result.stdout.strip()).resolve()

    head_tree = subprocess.run(
        ["git", "rev-parse", f"HEAD:{VISUAL_BASELINE_PATH}"],
        cwd=repository_root,
        capture_output=True,
        text=True,
        check=False,
    )
    if head_tree.returncode != 0:
        raise Exit("The committed visual baseline tree is missing")
    head_tree_id = head_tree.stdout.strip()
    tree_type = subprocess.run(
        ["git", "cat-file", "-t", head_tree_id],
        cwd=repository_root,
        capture_output=True,
        text=True,
        check=False,
    )
    if tree_type.returncode != 0 or tree_type.stdout.strip() != "tree":
        raise Exit("The committed visual baseline path is not a tree")

    manifest_blob = _head_blob(
        repository_root,
        VISUAL_BASELINE_MANIFEST_PATH,
        "visual baseline review manifest",
    )
    try:
        manifest = json.loads(manifest_blob)
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise Exit("The visual baseline review manifest is not valid JSON") from error
    if (
        not isinstance(manifest, dict)
        or set(manifest) != {"version", "baselineTree"}
        or manifest.get("version") != 1
        or not isinstance(manifest.get("baselineTree"), str)
    ):
        raise Exit("The visual baseline review manifest has an unsupported schema")
    if manifest["baselineTree"] != head_tree_id:
        raise Exit("The committed visual baselines have not been reviewed in the manifest")

    protected_paths = [VISUAL_BASELINE_PATH, VISUAL_BASELINE_MANIFEST_PATH]
    staged_result = subprocess.run(
        ["git", "diff", "--cached", "--quiet", "HEAD", "--", *protected_paths],
        cwd=repository_root,
        check=False,
    )
    if staged_result.returncode == 1:
        raise Exit("Staged visual baseline review state differs from HEAD")
    if staged_result.returncode != 0:
        raise Exit("Unable to compare staged visual baseline review state with HEAD")

    index_flags = subprocess.run(
        ["git", "ls-files", "-v", "-z", "--", *protected_paths],
        cwd=repository_root,
        capture_output=True,
        check=False,
    )
    if index_flags.returncode != 0:
        raise Exit("Unable to inspect visual baseline index flags")
    for record in index_flags.stdout.split(b"\0"):
        if record and not record.startswith(b"H "):
            raise Exit("Visual baseline assume-unchanged and skip-worktree flags are forbidden")

    tree_result = subprocess.run(
        ["git", "ls-tree", "-r", "-z", "--full-tree", "HEAD", "--", VISUAL_BASELINE_PATH],
        cwd=repository_root,
        capture_output=True,
        check=False,
    )
    if tree_result.returncode != 0:
        raise Exit("Unable to read the committed visual baseline tree")

    head_blobs: dict[str, bytes] = {}
    for record in tree_result.stdout.split(b"\0"):
        if not record:
            continue
        try:
            metadata, encoded_path = record.split(b"\t", 1)
            mode, object_type, object_id = metadata.split(b" ", 2)
            relative_path = encoded_path.decode("utf-8")
        except (UnicodeDecodeError, ValueError) as error:
            raise Exit("The committed visual baseline tree is malformed") from error
        if object_type != b"blob" or mode == b"120000":
            raise Exit("The committed visual baseline tree contains a non-file entry")
        head_blobs[relative_path] = object_id

    baseline_root = repository_root / VISUAL_BASELINE_PATH
    for protected_path in protected_paths:
        component = repository_root
        for part in Path(protected_path).parts:
            component /= part
            if component.is_symlink():
                raise Exit("Visual baseline symlinks are forbidden")
            if not component.exists():
                break
    filesystem_files: dict[str, Path] = {}
    if baseline_root.exists():
        for path in baseline_root.rglob("*"):
            if path.is_symlink():
                raise Exit("Visual baseline symlinks are forbidden")
            if path.is_file():
                filesystem_files[path.relative_to(repository_root).as_posix()] = path

    if set(head_blobs) != set(filesystem_files):
        raise Exit("The visual baseline filesystem tree differs from HEAD")
    for relative_path, object_id in head_blobs.items():
        blob_result = subprocess.run(
            ["git", "cat-file", "blob", object_id.decode("ascii")],
            cwd=repository_root,
            capture_output=True,
            check=False,
        )
        if blob_result.returncode != 0:
            raise Exit("Unable to read a committed visual baseline blob")
        if filesystem_files[relative_path].read_bytes() != blob_result.stdout:
            raise Exit(f"Visual baseline bytes differ from HEAD: {relative_path}")

    manifest_path = repository_root / VISUAL_BASELINE_MANIFEST_PATH
    if not manifest_path.is_file() or manifest_path.read_bytes() != manifest_blob:
        raise Exit("The visual baseline review manifest differs from HEAD")

    review_base, review_source = _visual_review_base(repository_root)
    changes = subprocess.run(
        [
            "git",
            "diff",
            "--name-status",
            f"{review_base}..HEAD",
            "--",
            *protected_paths,
        ],
        cwd=repository_root,
        capture_output=True,
        text=True,
        check=False,
    )
    if changes.returncode != 0:
        raise Exit("Unable to report committed visual baseline review changes")
    print(f"Visual baseline review base: {review_base} ({review_source})")
    if changes.stdout:
        print("Committed visual baseline review changes:")
        print(changes.stdout, end="" if changes.stdout.endswith("\n") else "\n")
    else:
        print("Committed visual baseline review changes: none")


def _backend_has_v2(settings: Settings) -> bool:
    return (settings.backend_dir / "lbapi" / "v2" / "app.py").is_file()


def _require_v2_backend(settings: Settings) -> None:
    if not _backend_has_v2(settings):
        raise Exit(
            f"Backend directory {settings.backend_dir} does not contain lbapi/v2/app.py. "
            "Check out the matching v2 backend branch or set LB_BACKEND_DIR."
        )


def _run(context: Context, command: Sequence[str], directory: Path, **kwargs: object) -> None:
    if not directory.is_dir():
        raise Exit(f"Directory does not exist: {directory}")
    with context.cd(str(directory)):
        context.run(
            shlex.join(command),
            pty=sys.stdin.isatty() and sys.stdout.isatty(),
            **kwargs,
        )


def _require_file(path: Path, label: str) -> None:
    if not path.is_file():
        raise Exit(f"{label} deployment script does not exist: {path}")


def _port_is_open(host: str, port: int) -> bool:
    try:
        with socket.create_connection((host, port), timeout=0.2):
            return True
    except OSError:
        return False


def _stop_process(process: subprocess.Popen[bytes]) -> None:
    if process.poll() is not None:
        return
    try:
        os.killpg(process.pid, signal.SIGTERM)
        process.wait(timeout=5)
    except ProcessLookupError:
        return
    except subprocess.TimeoutExpired:
        os.killpg(process.pid, signal.SIGKILL)
        process.wait()


class _ShutdownRequested(Exception):
    def __init__(self, signum: int) -> None:
        self.signum = signum


def _install_shutdown_handlers() -> dict[int, object]:
    previous_handlers: dict[int, object] = {}

    def request_shutdown(signum: int, _frame: object) -> None:
        raise _ShutdownRequested(signum)

    for name in ("SIGINT", "SIGTERM", "SIGHUP"):
        signum = getattr(signal, name, None)
        if signum is not None:
            previous_handlers[signum] = signal.signal(signum, request_shutdown)
    return previous_handlers


def _restore_shutdown_handlers(previous_handlers: dict[int, object]) -> None:
    for signum, handler in previous_handlers.items():
        signal.signal(signum, handler)


def _run_development_servers(settings: Settings) -> None:
    specifications = [
        ("backend", _backend_command(settings), settings.backend_dir, {}),
        (
            "nuxt",
            _nuxt_command(settings),
            settings.nuxt_dir,
            _nuxt_environment(settings),
        ),
    ]
    processes: list[tuple[str, subprocess.Popen[bytes]]] = []
    previous_handlers = _install_shutdown_handlers()
    shutdown: _ShutdownRequested | None = None

    try:
        for name, command, directory, environment in specifications:
            if not directory.is_dir():
                raise Exit(f"Directory does not exist: {directory}")
            print(f"Starting {name}: {shlex.join(command)}", flush=True)
            process = subprocess.Popen(
                command,
                cwd=directory,
                env={**os.environ, **environment},
                start_new_session=True,
            )
            processes.append((name, process))

        while True:
            for name, process in processes:
                return_code = process.poll()
                if return_code is not None:
                    raise Exit(
                        f"{name} server exited with status {return_code}",
                        code=return_code or 1,
                    )
            time.sleep(0.25)
    except _ShutdownRequested as error:
        shutdown = error
        print(f"Stopping development servers after signal {error.signum}…", flush=True)
    except KeyboardInterrupt:
        print("Stopping development servers…", flush=True)
    finally:
        for _, process in reversed(processes):
            _stop_process(process)
        _restore_shutdown_handlers(previous_handlers)

    if shutdown is not None:
        raise Exit(
            f"Development servers stopped by signal {shutdown.signum}",
            code=128 + shutdown.signum,
        )


@task(name="backend", help={"app": "Override the ASGI app, for example package.web:app."})
def dev_backend(context: Context, app: str | None = None) -> None:
    """Run the FastAPI backend with reload enabled."""
    settings = Settings.from_environment()
    if app:
        settings = Settings(**{**settings.__dict__, "backend_app": app})
    _run(context, _backend_command(settings), settings.backend_dir)


@task(name="nuxt")
def dev_nuxt(context: Context) -> None:
    """Run the Nuxt development server."""
    settings = Settings.from_environment()
    _run(
        context,
        _nuxt_command(settings),
        settings.nuxt_dir,
        env=_nuxt_environment(settings),
    )


@task(name="all", default=True)
def dev_all(_context: Context) -> None:
    """Run the backend and Nuxt development servers together."""
    settings = Settings.from_environment()
    _require_v2_backend(settings)
    _run_development_servers(settings)


@task(name="generate", default=True)
def codegen_generate(context: Context) -> None:
    """Regenerate the TypeScript API types from the backend OpenAPI schema."""
    settings = Settings.from_environment()
    _export_backend_openapi(context, settings)
    _run(
        context,
        ["yarn", "api:generate"],
        settings.nuxt_dir,
        env={
            "LBAPI_OPENAPI_SCHEMA": str(_openapi_snapshot(settings)),
            **_nuxt_node_environment(settings),
        },
    )


@task(name="check")
def codegen_check(context: Context) -> None:
    """Check that generated TypeScript API types match the OpenAPI schema."""
    settings = Settings.from_environment()
    snapshot = _openapi_snapshot(settings)
    _check_backend_openapi(context, settings)
    _run(
        context,
        ["yarn", "api:check"],
        settings.nuxt_dir,
        env={
            "LBAPI_OPENAPI_SCHEMA": str(snapshot),
            **_nuxt_node_environment(settings),
        },
    )


@task(name="test")
def test_task(context: Context) -> None:
    """Run the Nuxt unit tests."""
    settings = Settings.from_environment()
    _run(context, ["yarn", "test:unit"], settings.nuxt_dir)


@task
def e2e(context: Context) -> None:
    """Run the focused Playwright smoke checks against the live Nuxt stack."""
    settings = Settings.from_environment()
    backend_origin = f"http://{settings.backend_host}:{settings.backend_port}"
    nuxt_origin = f"http://127.0.0.1:{settings.nuxt_port}"
    _run(
        context,
        ["yarn", "test:e2e:nuxt-live"],
        ROOT,
        env={
            "LITTB_BACKEND_ORIGIN": backend_origin,
            "LITTB_NUXT_LIVE_ORIGIN": nuxt_origin,
        },
    )


@task
def typecheck(context: Context) -> None:
    """Type-check the Nuxt application."""
    settings = Settings.from_environment()
    _run(context, ["yarn", "typecheck"], settings.nuxt_dir)


@task(name="backend")
def quality_backend(context: Context) -> None:
    """Run the backend v2 static checks and tests."""
    settings = Settings.from_environment()
    python = _backend_python(settings)
    _run(
        context,
        [python, "-m", "mypy", "--config-file", "mypy.ini", "lbapi/v2"],
        settings.backend_dir,
    )
    _run(
        context,
        [python, "-m", "ruff", "check", "lbapi/v2", "--select", "E4,E7,E9,F,S"],
        settings.backend_dir,
    )
    _run(
        context,
        [python, "-m", "pytest", "-q", "test_lbapi/v2"],
        settings.backend_dir,
    )


@task(name="contract")
def quality_contract(context: Context) -> None:
    """Run generated, compile-time, backend, and Nuxt contract checks."""
    settings = Settings.from_environment()
    python = _backend_python(settings)
    codegen_check.body(context)
    _check_nuxt_contracts(context, settings)
    _run(
        context,
        [
            python,
            "-m",
            "pytest",
            "-q",
            "test_lbapi/v2/test_work_manifest_provider.py",
            "test_lbapi/v2/test_work_manifest_api.py",
            "test_lbapi/v2/test_library_provider.py",
            "test_lbapi/v2/test_library_api.py",
        ],
        settings.backend_dir,
    )
    _run(
        context,
        ["yarn", "vitest", "run", "test/unit/library-contract.spec.ts"],
        settings.nuxt_dir,
        env=_nuxt_node_environment(settings),
    )


@task(name="frontend")
def quality_frontend(context: Context) -> None:
    """Run every blocking Nuxt policy, static, unit, build, and SSR gate."""
    settings = Settings.from_environment()
    environment = _nuxt_node_environment(settings)
    for command in (
        ["yarn", "policy:check"],
        ["yarn", "lint"],
        ["yarn", "quality:maintainability"],
        ["yarn", "quality:review:check"],
        ["yarn", "typecheck"],
        ["yarn", "test:unit"],
        ["yarn", "build"],
        ["yarn", "test:ssr"],
    ):
        _run(context, command, settings.nuxt_dir, env=environment)


@task(name="reader-editor")
def quality_reader_editor(context: Context) -> None:
    """Run the focused typed Reader and Editor contract and parity gates."""
    settings = Settings.from_environment()
    python = _backend_python(settings)
    environment = _nuxt_node_environment(settings)
    _run(
        context,
        [
            python,
            "-m",
            "pytest",
            "-q",
            "test_lbapi/v2/test_work_manifest_models.py",
            "test_lbapi/v2/test_work_manifest_provider.py",
            "test_lbapi/v2/test_work_manifest_api.py",
        ],
        settings.backend_dir,
    )
    codegen_check.body(context)
    _check_nuxt_contracts(context, settings)
    for command in (
        ["yarn", "typecheck"],
        ["yarn", "lint"],
        [
            "yarn",
            "vitest",
            "run",
            "test/unit/work-manifest-client.spec.ts",
            "test/unit/reader-source.spec.ts",
            "test/unit/editor-reader-html.spec.ts",
        ],
        [
            "yarn",
            "playwright",
            "test",
            "test/ssr/reader.spec.ts",
            "test/ssr/reader-shorthand.spec.ts",
            "test/ssr/editor-reader.spec.ts",
            "--project=ssr",
        ],
    ):
        _run(context, command, settings.nuxt_dir, env=environment)


@task(name="release")
def quality_release(context: Context) -> None:
    """Run the complete backend, contract, frontend, browser, and visual gate."""
    settings = Settings.from_environment()
    quality_backend.body(context)
    quality_contract.body(context)
    quality_frontend.body(context)
    _run(
        context,
        ["yarn", "test:e2e"],
        settings.nuxt_dir,
        env=_nuxt_node_environment(settings),
    )
    _verify_visual_baselines(ROOT)


@task(name="library")
def quality_library(context: Context) -> None:
    """Run the focused typed Library backend and Nuxt quality gates."""
    settings = Settings.from_environment()
    python = _backend_python(settings)
    node_environment = _nuxt_node_environment(settings)
    _run(
        context,
        [
            python,
            "-m",
            "pytest",
            "-q",
            "test_lbapi/v2/test_library_models.py",
            "test_lbapi/v2/test_library_provider.py",
            "test_lbapi/v2/test_library_api.py",
        ],
        settings.backend_dir,
    )
    codegen_check.body(context)
    _check_nuxt_contracts(context, settings)
    _run(
        context,
        ["yarn", "typecheck"],
        settings.nuxt_dir,
        env=node_environment,
    )
    _run(
        context,
        ["yarn", "quality:maintainability"],
        settings.nuxt_dir,
        env=node_environment,
    )
    _run(
        context,
        ["yarn", "quality:review:check"],
        settings.nuxt_dir,
        env=node_environment,
    )
    _run(
        context,
        [
            "yarn",
            "vitest",
            "run",
            "test/unit/library-contract.spec.ts",
            "test/unit/library-navigation.spec.ts",
            "test/unit/library-tooltip.spec.ts",
            "test/unit/v2-server.spec.ts",
        ],
        settings.nuxt_dir,
        env=node_environment,
    )
    _run(
        context,
        [
            "yarn",
            "playwright",
            "test",
            "test/ssr/library.spec.ts",
            "--project=ssr",
        ],
        settings.nuxt_dir,
        env=node_environment,
    )


@task
def status(_context: Context) -> None:
    """Show configured development paths, URLs, and listener status."""
    settings = Settings.from_environment()
    backend_url = f"http://{settings.backend_host}:{settings.backend_port}"
    nuxt_url = f"http://127.0.0.1:{settings.nuxt_port}"
    backend_state = "listening" if _port_is_open(settings.backend_host, settings.backend_port) else "stopped"
    nuxt_state = "listening" if _port_is_open("127.0.0.1", settings.nuxt_port) else "stopped"
    print(f"Backend: {settings.backend_dir}")
    print(f"         {backend_url} ({backend_state})")
    print(f"Backend v2: {'available' if _backend_has_v2(settings) else 'missing'}")
    print(f"OpenAPI: {_openapi_schema(settings)}")
    print(f"Nuxt:    {settings.nuxt_dir}")
    print(f"         {nuxt_url} ({nuxt_state})")


@task(
    help={
        "backend_ref": "Backend Git ref passed to its staging script.",
        "frontend_ref": "Frontend Git ref; must be origin/stage, which is deployed by default.",
    },
)
def stage(
    context: Context,
    backend_ref: str = "HEAD",
    frontend_ref: str = "",
) -> None:
    """Deploy the backend and frontend staging jobs from explicit Git refs."""
    settings = Settings.from_environment()
    backend_script = settings.backend_dir / "scripts" / "deploy-stage.sh"
    frontend_script = ROOT / "scripts" / "deploy-stage.sh"
    _require_file(backend_script, "Backend")
    _require_file(frontend_script, "Frontend")
    _run(context, [str(backend_script), backend_ref], settings.backend_dir)
    _run(context, [str(frontend_script), *([frontend_ref] if frontend_ref else [])], ROOT)


@task(
    help={
        "dry_run": "List safe staging checks without contacting services.",
        "write_probes": "Explicitly write synthetic ingestion/correlation probes.",
        "fault_test": "Optional controlled alert firing/recovery test.",
    },
)
def observability(
    context: Context,
    dry_run: bool = False,
    write_probes: bool = False,
    fault_test: str = "",
) -> None:
    """Run the unified staging observability verification harness."""
    infra_dir = _infra_dir()
    verifier = infra_dir / "scripts" / "verify_lb_observability.py"
    _require_file(verifier, "Observability verifier")
    command = [sys.executable, str(verifier)]
    if dry_run:
        command.append("--dry-run")
    if write_probes:
        command.append("--write-probes")
    if fault_test:
        command.extend(("--fault-test", fault_test))
    _run(context, command, infra_dir)


dev = Collection("dev")
dev.add_task(dev_all)
dev.add_task(dev_backend)
dev.add_task(dev_nuxt)

codegen = Collection("codegen")
codegen.add_task(codegen_generate)
codegen.add_task(codegen_check)

quality = Collection("quality")
quality.add_task(quality_backend)
quality.add_task(quality_contract)
quality.add_task(quality_frontend)
quality.add_task(quality_library)
quality.add_task(quality_reader_editor)
quality.add_task(quality_release)

ns = Collection()
ns.add_collection(dev)
ns.add_collection(codegen)
ns.add_collection(quality)
ns.add_task(e2e)
ns.add_task(test_task)
ns.add_task(typecheck)
ns.add_task(status)
ns.add_task(stage)
ns.add_task(observability)
