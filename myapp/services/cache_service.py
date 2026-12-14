"""Optional Redis cache lifecycle and best-effort forecast cache operations."""

import json
import logging
from typing import Any

from redis.asyncio import Redis
from redis.exceptions import RedisError


logger = logging.getLogger(__name__)
FORECAST_CACHE_TTL_SECONDS = 1800


async def initialize_redis(redis_url: str) -> Redis | None:
    """Create and verify the shared Redis client; disable caching if unavailable."""
    client = None
    try:
        client = Redis.from_url(redis_url, decode_responses=True)
        await client.ping()
    except (RedisError, ValueError, TypeError) as exc:
        logger.warning(
            "Redis is unavailable; forecast caching is disabled (%s).",
            type(exc).__name__,
        )
        if client is not None:
            await close_redis(client)
        return None

    logger.info("Redis forecast cache initialized.")
    return client


async def close_redis(client: Redis | None) -> None:
    """Close the shared Redis connection pool during application shutdown."""
    if client is None:
        return
    try:
        await client.aclose()
    except RedisError as exc:
        logger.warning(
            "Could not cleanly close the Redis connection (%s).",
            type(exc).__name__,
        )


def forecast_cache_key(latitude: float, longitude: float) -> str:
    """Build a stable cache key that groups negligible coordinate differences."""
    return f"weather:forecast:{latitude:.4f}:{longitude:.4f}"


async def get_cached_forecast(
    client: Redis | None,
    key: str,
) -> dict[str, Any] | None:
    """Return a parsed cached response, treating Redis failures as cache misses."""
    if client is None:
        return None
    try:
        cached_value = await client.get(key)
        if cached_value is None:
            return None
        response = json.loads(cached_value)
        if not isinstance(response, dict):
            raise ValueError("Cached forecast must be a JSON object.")
        return response
    except (RedisError, ValueError, TypeError) as exc:
        logger.warning(
            "Could not read forecast from Redis cache (%s).",
            type(exc).__name__,
        )
        return None


async def set_cached_forecast(
    client: Redis | None,
    key: str,
    response: dict[str, Any],
) -> None:
    """Cache a response for 30 minutes without failing the forecast request."""
    if client is None:
        return
    try:
        await client.set(
            key,
            json.dumps(response, allow_nan=False),
            ex=FORECAST_CACHE_TTL_SECONDS,
        )
    except (RedisError, ValueError, TypeError) as exc:
        logger.warning(
            "Could not write forecast to Redis cache (%s).",
            type(exc).__name__,
        )
