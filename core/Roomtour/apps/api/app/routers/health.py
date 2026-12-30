"""Health check. The web app calls this on its first screen."""

from fastapi import APIRouter

router = APIRouter()


@router.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "roomtour3d-api"}
