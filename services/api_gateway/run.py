"""Entry point for the API Gateway.

Run from the repo root:
    python -m services.api_gateway.run
"""

from __future__ import annotations

import os

import uvicorn


def main() -> None:
    uvicorn.run(
        "services.api_gateway.main:app",
        host="0.0.0.0",
        port=int(os.environ.get("PORT", "8000")),
        reload=True,
        access_log=False,  # replaced by our own JSON request-logging middleware
    )


if __name__ == "__main__":
    main()
