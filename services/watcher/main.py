"""Entry point for the Cluster Watcher.

Run from the repo root:
    python -m services.watcher.main
"""

from __future__ import annotations

import asyncio
import logging
import signal

from services.watcher.watcher import configure_logging, run_watchers

logger = logging.getLogger("watcher")


async def _main() -> None:
    configure_logging()
    stop_event = asyncio.Event()
    loop = asyncio.get_running_loop()

    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop_event.set)
        except NotImplementedError:
            # Not available on some platforms (e.g. native Windows) — a
            # Ctrl+C there still raises KeyboardInterrupt and stops
            # asyncio.run(), just without the cooperative shutdown path.
            pass

    await run_watchers(stop_event)


def main() -> None:
    try:
        asyncio.run(_main())
    except KeyboardInterrupt:
        logger.info("watcher_interrupted")


if __name__ == "__main__":
    main()
