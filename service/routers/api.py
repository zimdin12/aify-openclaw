"""
OpenClaw API Router — status and dependency checks.
"""

import logging

import httpx
from fastapi import APIRouter, Request

from service.config import get_config

router = APIRouter(tags=["api"])
logger = logging.getLogger(__name__)


@router.get("/")
async def root():
    return {
        "service": "openclaw-agentified",
        "description": "AI assistant gateway orchestrator",
    }


@router.get("/dependencies")
async def check_dependencies():
    """Check connectivity to external services (llamacpp-router, openmemory)."""
    config = get_config()
    deps = config.custom.get("external_dependencies", {})
    results = {}

    async with httpx.AsyncClient(timeout=5.0) as client:
        for name, url in deps.items():
            try:
                resp = await client.get(url)
                results[name] = {
                    "url": url,
                    "status": "ok" if resp.status_code == 200 else f"http_{resp.status_code}",
                }
            except Exception as e:
                results[name] = {"url": url, "status": f"error: {e}"}

    all_ok = all(r["status"] == "ok" for r in results.values())
    return {"all_ok": all_ok, "dependencies": results}
