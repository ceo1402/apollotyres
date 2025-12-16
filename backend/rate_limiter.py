"""
Apollo Tyres Vision System - Rate Limiting Module
=================================================

Simple rate limiting for API endpoints to protect RPI5 from overload.
Uses sliding window algorithm stored in SQLite.
"""

import time
import sqlite3
from datetime import datetime, timedelta
from typing import Optional, Tuple, Dict, Any
from functools import wraps
from fastapi import Request, HTTPException, status
from fastapi.responses import JSONResponse

from logger import setup_logger

logger = setup_logger("apollo.ratelimit")

# Default rate limits per endpoint category
RATE_LIMITS = {
    "default": {"requests": 60, "window_seconds": 60},  # 60 req/min
    "video": {"requests": 10, "window_seconds": 60},     # 10 req/min for stream endpoints
    "inspect": {"requests": 30, "window_seconds": 60},   # 30 req/min for inspection
    "calibration": {"requests": 20, "window_seconds": 60},  # 20 req/min for calibration
    "plc": {"requests": 100, "window_seconds": 60},      # 100 req/min for PLC (higher for real-time)
    "auth": {"requests": 5, "window_seconds": 60},       # 5 req/min for auth (prevent brute force)
}

# Whitelist for internal IPs (no rate limiting)
WHITELIST_IPS = [
    "127.0.0.1",
    "localhost",
    "::1",
]


class RateLimiter:
    """Rate limiter using sliding window algorithm"""
    
    def __init__(self, db_path: str):
        self.db_path = db_path
        self._init_table()
    
    def _init_table(self):
        """Initialize rate limiting table"""
        conn = sqlite3.connect(self.db_path)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS rate_limits (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                client_ip TEXT NOT NULL,
                endpoint TEXT NOT NULL,
                request_count INTEGER DEFAULT 1,
                window_start TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(client_ip, endpoint)
            )
        """)
        conn.execute("""
            CREATE INDEX IF NOT EXISTS idx_rate_limits_cleanup 
            ON rate_limits(window_start)
        """)
        conn.commit()
        conn.close()
    
    def _get_connection(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        return conn
    
    def _cleanup_old_windows(self, conn: sqlite3.Connection):
        """Remove expired rate limit windows"""
        cutoff = datetime.utcnow() - timedelta(minutes=5)
        conn.execute(
            "DELETE FROM rate_limits WHERE window_start < ?",
            (cutoff.isoformat(),)
        )
        conn.commit()
    
    def check_rate_limit(
        self, 
        client_ip: str, 
        endpoint: str,
        category: str = "default"
    ) -> Tuple[bool, Dict[str, Any]]:
        """
        Check if request is within rate limits.
        
        Args:
            client_ip: Client IP address
            endpoint: API endpoint path
            category: Rate limit category
        
        Returns:
            Tuple of (is_allowed, info_dict)
        """
        # Skip rate limiting for whitelisted IPs
        if client_ip in WHITELIST_IPS:
            return True, {"whitelisted": True}
        
        limits = RATE_LIMITS.get(category, RATE_LIMITS["default"])
        max_requests = limits["requests"]
        window_seconds = limits["window_seconds"]
        
        conn = self._get_connection()
        
        # Cleanup old windows periodically
        self._cleanup_old_windows(conn)
        
        window_start = datetime.utcnow() - timedelta(seconds=window_seconds)
        
        # Get current count
        cursor = conn.execute("""
            SELECT request_count, window_start 
            FROM rate_limits 
            WHERE client_ip = ? AND endpoint = ?
        """, (client_ip, endpoint))
        
        row = cursor.fetchone()
        
        if row is None:
            # First request for this IP/endpoint combo
            conn.execute("""
                INSERT INTO rate_limits (client_ip, endpoint, request_count, window_start)
                VALUES (?, ?, 1, ?)
            """, (client_ip, endpoint, datetime.utcnow().isoformat()))
            conn.commit()
            conn.close()
            
            return True, {
                "remaining": max_requests - 1,
                "limit": max_requests,
                "reset_seconds": window_seconds
            }
        
        row_window_start = datetime.fromisoformat(row["window_start"])
        
        if row_window_start < window_start:
            # Window expired, reset
            conn.execute("""
                UPDATE rate_limits 
                SET request_count = 1, window_start = ?
                WHERE client_ip = ? AND endpoint = ?
            """, (datetime.utcnow().isoformat(), client_ip, endpoint))
            conn.commit()
            conn.close()
            
            return True, {
                "remaining": max_requests - 1,
                "limit": max_requests,
                "reset_seconds": window_seconds
            }
        
        current_count = row["request_count"]
        
        if current_count >= max_requests:
            # Rate limit exceeded
            reset_at = row_window_start + timedelta(seconds=window_seconds)
            reset_seconds = (reset_at - datetime.utcnow()).total_seconds()
            
            conn.close()
            
            logger.warning(
                f"Rate limit exceeded for {client_ip} on {endpoint} "
                f"({current_count}/{max_requests})"
            )
            
            return False, {
                "remaining": 0,
                "limit": max_requests,
                "reset_seconds": max(0, reset_seconds),
                "retry_after": max(1, int(reset_seconds))
            }
        
        # Increment counter
        conn.execute("""
            UPDATE rate_limits 
            SET request_count = request_count + 1
            WHERE client_ip = ? AND endpoint = ?
        """, (client_ip, endpoint))
        conn.commit()
        
        reset_at = row_window_start + timedelta(seconds=window_seconds)
        reset_seconds = (reset_at - datetime.utcnow()).total_seconds()
        
        conn.close()
        
        return True, {
            "remaining": max_requests - current_count - 1,
            "limit": max_requests,
            "reset_seconds": max(0, reset_seconds)
        }
    
    def get_client_stats(self, client_ip: str) -> Dict[str, Any]:
        """Get rate limit stats for a client"""
        conn = self._get_connection()
        
        cursor = conn.execute("""
            SELECT endpoint, request_count, window_start
            FROM rate_limits
            WHERE client_ip = ?
        """, (client_ip,))
        
        stats = {}
        for row in cursor.fetchall():
            stats[row["endpoint"]] = {
                "count": row["request_count"],
                "window_start": row["window_start"]
            }
        
        conn.close()
        return stats


# Global rate limiter instance
_rate_limiter: Optional[RateLimiter] = None


def init_rate_limiter(db_path: str):
    """Initialize the global rate limiter"""
    global _rate_limiter
    _rate_limiter = RateLimiter(db_path)
    logger.info("Rate limiter initialized")


def get_rate_limiter() -> RateLimiter:
    """Get the global rate limiter instance"""
    if _rate_limiter is None:
        raise RuntimeError("Rate limiter not initialized. Call init_rate_limiter first.")
    return _rate_limiter


def get_client_ip(request: Request) -> str:
    """Extract client IP from request, handling proxies"""
    # Check X-Forwarded-For header (for reverse proxies)
    forwarded_for = request.headers.get("X-Forwarded-For")
    if forwarded_for:
        # Take the first IP in the chain
        return forwarded_for.split(",")[0].strip()
    
    # Check X-Real-IP header
    real_ip = request.headers.get("X-Real-IP")
    if real_ip:
        return real_ip
    
    # Fall back to direct client IP
    if request.client:
        return request.client.host
    
    return "unknown"


def rate_limit(category: str = "default"):
    """
    Decorator for rate limiting FastAPI endpoints.
    
    Usage:
        @app.get("/api/inspect")
        @rate_limit("inspect")
        async def inspect():
            ...
    """
    def decorator(func):
        @wraps(func)
        async def wrapper(request: Request, *args, **kwargs):
            if _rate_limiter is None:
                # Rate limiter not initialized, allow request
                return await func(request, *args, **kwargs)
            
            client_ip = get_client_ip(request)
            endpoint = request.url.path
            
            is_allowed, info = _rate_limiter.check_rate_limit(
                client_ip, endpoint, category
            )
            
            if not is_allowed:
                return JSONResponse(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    content={
                        "error": "Rate limit exceeded",
                        "detail": f"Too many requests. Try again in {info['retry_after']} seconds.",
                        "retry_after": info["retry_after"]
                    },
                    headers={
                        "Retry-After": str(info["retry_after"]),
                        "X-RateLimit-Limit": str(info["limit"]),
                        "X-RateLimit-Remaining": "0",
                        "X-RateLimit-Reset": str(int(info["reset_seconds"]))
                    }
                )
            
            # Add rate limit headers to response
            response = await func(request, *args, **kwargs)
            
            # If response is a Response object, add headers
            if hasattr(response, "headers"):
                response.headers["X-RateLimit-Limit"] = str(info["limit"])
                response.headers["X-RateLimit-Remaining"] = str(info["remaining"])
                response.headers["X-RateLimit-Reset"] = str(int(info["reset_seconds"]))
            
            return response
        
        return wrapper
    return decorator


async def rate_limit_middleware(request: Request, call_next):
    """
    Middleware for global rate limiting.
    Apply this if you want rate limiting on all endpoints.
    """
    if _rate_limiter is None:
        return await call_next(request)
    
    # Determine category based on path
    path = request.url.path
    category = "default"
    
    if "/video" in path or "/stream" in path:
        category = "video"
    elif "/inspect" in path:
        category = "inspect"
    elif "/calibration" in path:
        category = "calibration"
    elif "/plc" in path:
        category = "plc"
    elif "/auth" in path or "/login" in path:
        category = "auth"
    
    client_ip = get_client_ip(request)
    is_allowed, info = _rate_limiter.check_rate_limit(
        client_ip, path, category
    )
    
    if not is_allowed:
        return JSONResponse(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            content={
                "error": "Rate limit exceeded",
                "detail": f"Too many requests. Try again in {info['retry_after']} seconds."
            },
            headers={
                "Retry-After": str(info["retry_after"]),
                "X-RateLimit-Limit": str(info["limit"]),
                "X-RateLimit-Remaining": "0"
            }
        )
    
    response = await call_next(request)
    
    # Add rate limit headers
    response.headers["X-RateLimit-Limit"] = str(info["limit"])
    response.headers["X-RateLimit-Remaining"] = str(info["remaining"])
    response.headers["X-RateLimit-Reset"] = str(int(info["reset_seconds"]))
    
    return response
