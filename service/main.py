"""
Aify OpenClaw — Main FastAPI Application

Orchestrator that manages the OpenClaw Node.js gateway as a sub-container.
Provides health/status endpoints and container management.
"""

import json
import logging
import sys
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from service.config import get_config
from service.routers import health, api, containers as containers_router


def _setup_logging(config):
    level = getattr(logging, config.log_level.upper(), logging.INFO)
    if config.log_format == "json":
        fmt = '{"time":"%(asctime)s","level":"%(levelname)s","logger":"%(name)s","msg":"%(message)s"}'
    else:
        fmt = "%(asctime)s %(levelname)s %(name)s: %(message)s"
    logging.basicConfig(level=level, format=fmt, stream=sys.stdout, force=True)


logger = logging.getLogger(__name__)


def _sync_openclaw_config(config):
    """
    Copy OpenClaw config files from /data/openclaw-config (bind-mounted from host)
    into the openclaw-config-vol named volume using a temporary busybox container.
    This makes the config available to the gateway sub-container.
    """
    import io
    import tarfile
    import docker

    src_dir = Path(config.data_dir) / "openclaw-config"
    volume_name = "openclaw-config-vol"

    if not src_dir.exists():
        logger.warning(f"OpenClaw config dir not found at {src_dir}")
        return

    config_files = list(src_dir.rglob("*"))
    files = [f for f in config_files if f.is_file()]
    if not files:
        logger.warning(f"No config files found in {src_dir}")
        return

    # Create a tar archive of all config files
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as tar:
        for f in files:
            rel = f.relative_to(src_dir)
            tar.add(str(f), arcname=rel.as_posix())
    buf.seek(0)

    try:
        client = docker.from_env()

        # Ensure volume exists
        try:
            client.volumes.get(volume_name)
        except docker.errors.NotFound:
            client.volumes.create(volume_name)

        # Use busybox to copy files into the volume
        container = client.containers.run(
            "busybox:latest",
            command="sleep 30",
            volumes={volume_name: {"bind": "/config", "mode": "rw"}},
            remove=False,
            detach=True,
        )
        container.put_archive("/config", buf)
        # Set directory perms to 755, file perms to 644
        # OpenClaw blocks world-writable (777) plugin dirs for security
        container.exec_run("sh -c 'find /config -type d -exec chmod 755 {} + && find /config -type f -exec chmod 644 {} +'")
        # Set ownership to UID 1000 (openclaw user in gateway container)
        container.exec_run("chown -R 1000:1000 /config")
        container.stop(timeout=2)
        container.remove(force=True)
        logger.info(f"Synced {len(files)} config files to volume '{volume_name}'")
    except Exception as e:
        logger.error(f"Failed to sync config to volume: {e}")


@asynccontextmanager
async def lifespan(app: FastAPI):
    config = get_config()
    _setup_logging(config)
    logger.info(f"Starting {config.name} v{config.version}")

    # --- STARTUP ---
    # Sync OpenClaw config files into named volume for the gateway sub-container
    _sync_openclaw_config(config)

    container_manager = None
    json_path = Path(config.config_dir) / "service.json"
    if json_path.exists():
        try:
            with open(json_path) as f:
                config_data = json.load(f)
        except json.JSONDecodeError as e:
            logger.error(f"Invalid JSON in {json_path}: {e}")
            config_data = {}

        if config_data.get("containers", {}).get("definitions"):
            from service.containers.manager import ContainerManager, load_container_definitions
            try:
                definitions, defaults = load_container_definitions(config_data)
                container_manager = ContainerManager(definitions, defaults)
                app.state.container_manager = container_manager
                await container_manager.start_background_tasks()
                logger.info(f"Container manager: {len(definitions)} containers defined")
            except Exception as e:
                logger.error(f"Container manager init failed: {e}")

    yield

    # --- SHUTDOWN ---
    if container_manager:
        await container_manager.shutdown()
    logger.info(f"Shutting down {config.name}")


def create_app() -> FastAPI:
    config = get_config()

    app = FastAPI(
        title=config.name,
        version=config.version,
        description=config.description,
        lifespan=lifespan,
        docs_url="/docs",
        redoc_url="/redoc",
    )

    # CORS
    origins = config.cors_origins
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=("*" not in origins),
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(health.router)
    app.include_router(api.router, prefix="/api/v1")
    app.include_router(containers_router.router)

    return app


app = create_app()
