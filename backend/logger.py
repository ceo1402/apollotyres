"""
Apollo Tyres Vision System - Structured Logging Module
======================================================

Provides proper logging with:
- File rotation
- Structured JSON output option
- Different log levels
- Context-aware logging
"""

import os
import sys
import json
import logging
from logging.handlers import RotatingFileHandler, TimedRotatingFileHandler
from datetime import datetime
from typing import Optional, Dict, Any
from functools import wraps
import time

# Configuration
LOG_DIR = os.path.join(os.path.dirname(__file__), "..", "logs")
LOG_LEVEL = os.environ.get("LOG_LEVEL", "INFO").upper()
LOG_FORMAT = os.environ.get("LOG_FORMAT", "text")  # "text" or "json"
MAX_LOG_SIZE = 10 * 1024 * 1024  # 10MB
BACKUP_COUNT = 5

# Ensure log directory exists
os.makedirs(LOG_DIR, exist_ok=True)


class JSONFormatter(logging.Formatter):
    """JSON formatter for structured logging"""
    
    def format(self, record: logging.LogRecord) -> str:
        log_data = {
            "timestamp": datetime.utcnow().isoformat() + "Z",
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
            "module": record.module,
            "function": record.funcName,
            "line": record.lineno,
        }
        
        # Add exception info if present
        if record.exc_info:
            log_data["exception"] = self.formatException(record.exc_info)
        
        # Add extra fields if present
        if hasattr(record, "extra_data"):
            log_data["data"] = record.extra_data
            
        return json.dumps(log_data)


class ContextAdapter(logging.LoggerAdapter):
    """Logger adapter that adds context to log messages"""
    
    def process(self, msg, kwargs):
        extra = kwargs.get("extra", {})
        if self.extra:
            extra.update(self.extra)
        kwargs["extra"] = extra
        return msg, kwargs


def setup_logger(
    name: str,
    level: str = LOG_LEVEL,
    log_to_file: bool = True,
    log_to_console: bool = True
) -> logging.Logger:
    """
    Set up a logger with file and console handlers.
    
    Args:
        name: Logger name (typically module name)
        level: Log level (DEBUG, INFO, WARNING, ERROR, CRITICAL)
        log_to_file: Whether to log to file
        log_to_console: Whether to log to console
    
    Returns:
        Configured logger instance
    """
    logger = logging.getLogger(name)
    logger.setLevel(getattr(logging, level, logging.INFO))
    
    # Prevent duplicate handlers
    if logger.handlers:
        return logger
    
    # Console handler
    if log_to_console:
        console_handler = logging.StreamHandler(sys.stdout)
        console_handler.setLevel(logging.DEBUG)
        
        if LOG_FORMAT == "json":
            console_handler.setFormatter(JSONFormatter())
        else:
            console_handler.setFormatter(logging.Formatter(
                "%(asctime)s | %(levelname)-8s | %(name)s | %(message)s",
                datefmt="%Y-%m-%d %H:%M:%S"
            ))
        
        logger.addHandler(console_handler)
    
    # File handler with rotation
    if log_to_file:
        log_file = os.path.join(LOG_DIR, f"{name.replace('.', '_')}.log")
        file_handler = RotatingFileHandler(
            log_file,
            maxBytes=MAX_LOG_SIZE,
            backupCount=BACKUP_COUNT,
            encoding="utf-8"
        )
        file_handler.setLevel(logging.DEBUG)
        
        if LOG_FORMAT == "json":
            file_handler.setFormatter(JSONFormatter())
        else:
            file_handler.setFormatter(logging.Formatter(
                "%(asctime)s | %(levelname)-8s | %(name)s:%(funcName)s:%(lineno)d | %(message)s",
                datefmt="%Y-%m-%d %H:%M:%S"
            ))
        
        logger.addHandler(file_handler)
    
    return logger


# Pre-configured loggers for different components
def get_main_logger() -> logging.Logger:
    """Get logger for main application"""
    return setup_logger("apollo.main")


def get_camera_logger() -> logging.Logger:
    """Get logger for camera operations"""
    return setup_logger("apollo.camera")


def get_plc_logger() -> logging.Logger:
    """Get logger for PLC communication"""
    return setup_logger("apollo.plc")


def get_cv_logger() -> logging.Logger:
    """Get logger for computer vision operations"""
    return setup_logger("apollo.cv")


def get_api_logger() -> logging.Logger:
    """Get logger for API requests"""
    return setup_logger("apollo.api")


def get_db_logger() -> logging.Logger:
    """Get logger for database operations"""
    return setup_logger("apollo.db")


# Decorators for automatic logging
def log_function_call(logger: Optional[logging.Logger] = None):
    """Decorator to log function calls with timing"""
    def decorator(func):
        @wraps(func)
        def wrapper(*args, **kwargs):
            nonlocal logger
            if logger is None:
                logger = setup_logger("apollo.functions")
            
            func_name = func.__name__
            logger.debug(f"Calling {func_name}")
            
            start_time = time.time()
            try:
                result = func(*args, **kwargs)
                elapsed = (time.time() - start_time) * 1000
                logger.debug(f"{func_name} completed in {elapsed:.2f}ms")
                return result
            except Exception as e:
                elapsed = (time.time() - start_time) * 1000
                logger.error(f"{func_name} failed after {elapsed:.2f}ms: {e}", exc_info=True)
                raise
        
        return wrapper
    return decorator


def log_async_function_call(logger: Optional[logging.Logger] = None):
    """Decorator to log async function calls with timing"""
    def decorator(func):
        @wraps(func)
        async def wrapper(*args, **kwargs):
            nonlocal logger
            if logger is None:
                logger = setup_logger("apollo.functions")
            
            func_name = func.__name__
            logger.debug(f"Calling async {func_name}")
            
            start_time = time.time()
            try:
                result = await func(*args, **kwargs)
                elapsed = (time.time() - start_time) * 1000
                logger.debug(f"{func_name} completed in {elapsed:.2f}ms")
                return result
            except Exception as e:
                elapsed = (time.time() - start_time) * 1000
                logger.error(f"{func_name} failed after {elapsed:.2f}ms: {e}", exc_info=True)
                raise
        
        return wrapper
    return decorator


class LogContext:
    """Context manager for adding context to logs within a block"""
    
    def __init__(self, logger: logging.Logger, **context):
        self.logger = logger
        self.context = context
        self.adapter = None
    
    def __enter__(self):
        self.adapter = ContextAdapter(self.logger, self.context)
        return self.adapter
    
    def __exit__(self, exc_type, exc_val, exc_tb):
        if exc_type:
            self.adapter.error(f"Error in context: {exc_val}", exc_info=True)
        return False


# Utility functions
def log_inspection_result(
    logger: logging.Logger,
    tyre_id: str,
    result: str,
    details: Dict[str, Any]
):
    """Log an inspection result with structured data"""
    logger.info(
        f"Inspection {tyre_id}: {result}",
        extra={"extra_data": {"tyre_id": tyre_id, "result": result, **details}}
    )


def log_plc_communication(
    logger: logging.Logger,
    direction: str,
    message_type: str,
    data: Dict[str, Any],
    success: bool = True
):
    """Log PLC communication event"""
    level = logging.INFO if success else logging.WARNING
    logger.log(
        level,
        f"PLC {direction}: {message_type}",
        extra={"extra_data": {"direction": direction, "type": message_type, "data": data, "success": success}}
    )


def log_api_request(
    logger: logging.Logger,
    method: str,
    path: str,
    status_code: int,
    duration_ms: float,
    client_ip: Optional[str] = None
):
    """Log API request"""
    logger.info(
        f"{method} {path} -> {status_code} ({duration_ms:.2f}ms)",
        extra={"extra_data": {
            "method": method,
            "path": path,
            "status_code": status_code,
            "duration_ms": duration_ms,
            "client_ip": client_ip
        }}
    )
