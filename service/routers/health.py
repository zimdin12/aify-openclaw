"""
Health and service info endpoints.
"""

from fastapi import APIRouter, Request
from service.config import get_config

router = APIRouter(tags=["health"])


@router.get("/health")
async def health():
    return {"status": "healthy"}


@router.get("/ready")
async def ready(request: Request):
    checks = {}
    manager = getattr(request.app.state, "container_manager", None)
    if manager is not None:
        checks["container_manager"] = "initialized"
        checks["docker"] = "connected" if manager.docker else "unavailable"
        # Check if gateway sub-container is running
        from service.containers.models import ContainerStatus
        gw = manager.states.get("gateway")
        if gw:
            checks["gateway"] = gw.status.value
    return {"status": "ready", "checks": checks}


@router.get("/info")
async def info(request: Request):
    config = get_config()
    host = request.headers.get("host", f"localhost:{config.port}")
    base = f"http://{host}"

    response = {
        "name": config.name,
        "version": config.version,
        "description": config.description,
        "endpoints": {
            "api": f"{base}/api/v1",
            "docs": f"{base}/docs",
            "health": f"{base}/health",
            "ready": f"{base}/ready",
        },
        "external_dependencies": config.custom.get("external_dependencies", {}),
    }

    manager = getattr(request.app.state, "container_manager", None)
    if manager is not None:
        response["endpoints"]["containers"] = f"{base}/api/v1/containers"
        response["containers"] = manager.list_containers()
        response["groups"] = manager.get_groups()

    return response
