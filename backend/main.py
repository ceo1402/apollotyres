"""
Apollo Tyres - Real-time Tyre Mark Monitoring System
FastAPI Backend with OpenCV Camera Integration + Allen Bradley PLC Communication
Target: Raspberry Pi 5 (8GB RAM, 256GB SD)
Camera: Logitech C922 Pro
PLC: Allen Bradley CompactLogix 5380 (Ethernet/IP)

Version: 2.0.0
"""

import os
import cv2
import numpy as np
import sqlite3
import json
import base64
import uuid
import time
from datetime import datetime
from threading import Thread, Lock
from typing import Optional, List, Dict, Any
from contextlib import asynccontextmanager
from pydantic import BaseModel, Field

from fastapi import FastAPI, HTTPException, UploadFile, File, Form, WebSocket, WebSocketDisconnect, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse, JSONResponse
import uvicorn

# Import PLC controller
from plc_controller import (
    PLCCommunicator, PLCMarkingInstruction, PLCTagDefinitions,
    InspectionResult as PLCInspectionResult, ErrorCode,
    init_plc_controller, shutdown_plc_controller, get_plc_controller
)

# Import new modules
from logger import (
    setup_logger, get_main_logger, get_camera_logger, get_plc_logger, 
    get_cv_logger, get_api_logger, get_db_logger, log_inspection_result,
    log_api_request
)
from migrations import init_database, check_migrations
from rate_limiter import init_rate_limiter, rate_limit_middleware, get_client_ip
from camera_capture import (
    TriggeredCameraCapture, CaptureResult, CaptureStatus,
    init_camera, get_camera, capture_image
)

# Initialize loggers
main_logger = get_main_logger()
camera_logger = get_camera_logger()
plc_logger = get_plc_logger()
cv_logger = get_cv_logger()
api_logger = get_api_logger()
db_logger = get_db_logger()

APP_VERSION = "2.1.0"

# Configuration
DATABASE_PATH = os.path.join(os.path.dirname(__file__), "apollo.db")
UPLOADS_PATH = os.path.join(os.path.dirname(__file__), "uploads")
CAPTURES_PATH = os.path.join(os.path.dirname(__file__), "captures")
CAMERA_INDEX = int(os.environ.get('CAMERA_INDEX', '0'))
FRAME_WIDTH = 1920
FRAME_HEIGHT = 1080

# PLC Configuration from environment
PLC_IP_ADDRESS = os.environ.get('PLC_IP_ADDRESS', '192.168.1.100')
PLC_SLOT = int(os.environ.get('PLC_SLOT', '0'))
PLC_ENABLED = os.environ.get('PLC_ENABLED', 'true').lower() == 'true'

# Ensure directories exist
os.makedirs(UPLOADS_PATH, exist_ok=True)
os.makedirs(os.path.join(UPLOADS_PATH, "samples"), exist_ok=True)
os.makedirs(os.path.join(UPLOADS_PATH, "reference"), exist_ok=True)
os.makedirs(CAPTURES_PATH, exist_ok=True)

# Global state - NO continuous video capture
# We use triggered single-image capture instead
last_captured_image: Optional[np.ndarray] = None  # Last captured image for dashboard display
last_capture_time: Optional[datetime] = None
image_lock = Lock()
active_calibration: Optional[Dict] = None  # Loaded active calibration profile
plc_controller: Optional[PLCCommunicator] = None  # PLC controller instance
triggered_camera: Optional[TriggeredCameraCapture] = None  # Triggered capture camera

# WebSocket connections for real-time updates
active_websockets: List[WebSocket] = []
ws_lock = Lock()


# ============== PYDANTIC MODELS ==============

class CameraCalibration(BaseModel):
    distance_from_tyre: float = 300
    angle: float = 90
    fov: float = 60
    reference_image_path: Optional[str] = None
    marked_position_x: Optional[float] = None
    marked_position_y: Optional[float] = None

class PaintMarkStandards(BaseModel):
    diameter_mm: float = 12
    diameter_tolerance_mm: float = 1.5
    circularity_threshold: float = 0.85
    fill_completeness_percent: float = 90
    color_tolerance_hue: float = 15
    color_tolerance_saturation: float = 30
    min_contrast_ratio: float = 3.0

class QualityThresholds(BaseModel):
    edge_sharpness_min: float = 0.7
    bleed_tolerance_percent: float = 5
    position_accuracy_mm: float = 2
    size_variance_percent: float = 15

class ColorRange(BaseModel):
    hue_min: int = 0
    hue_max: int = 10
    saturation_min: int = 150
    saturation_max: int = 255
    value_min: int = 100
    value_max: int = 255

class ColorCalibration(BaseModel):
    red: ColorRange = Field(default_factory=ColorRange)
    yellow: ColorRange = Field(default_factory=lambda: ColorRange(hue_min=20, hue_max=40, value_min=150))

class CalibrationProfileCreate(BaseModel):
    name: str
    description: str = "Calibration profile"

class CalibrationProfileUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    camera: Optional[CameraCalibration] = None
    paint_mark: Optional[PaintMarkStandards] = None
    quality: Optional[QualityThresholds] = None
    colors: Optional[ColorCalibration] = None
    is_active: Optional[bool] = None

class SampleAnalysisResult(BaseModel):
    circularity: float
    fill_percent: float
    edge_sharpness: float
    color_match: float
    size_variance: float
    contour_area: float
    bounding_rect: Dict[str, int]


def init_database():
    """Initialize SQLite database with required tables."""
    conn = sqlite3.connect(DATABASE_PATH)
    cursor = conn.cursor()
    
    # Users table for authentication
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            role TEXT DEFAULT 'viewer',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            last_login TIMESTAMP
        )
    """)
    
    # Tyre marks detection logs
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS detections (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            tyre_id TEXT,
            plc_instruction TEXT,
            detection_result TEXT,
            confidence REAL,
            marks_detected INTEGER,
            marks_expected INTEGER,
            defects_found TEXT,
            image_path TEXT,
            processing_time_ms REAL,
            sent_to_plc INTEGER DEFAULT 0,
            metadata TEXT
        )
    """)
    
    # System logs
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS system_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            level TEXT,
            message TEXT,
            source TEXT
        )
    """)
    
    # Session management
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS sessions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            token TEXT UNIQUE NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            expires_at TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
    """)
    
    # Calibration profiles table
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS calibration_profiles (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT,
            is_active INTEGER DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            version INTEGER DEFAULT 1,
            auto_calibrated INTEGER DEFAULT 0,
            
            -- Camera calibration
            camera_distance_from_tyre REAL DEFAULT 300,
            camera_angle REAL DEFAULT 90,
            camera_fov REAL DEFAULT 60,
            camera_reference_image_path TEXT,
            camera_marked_position_x REAL,
            camera_marked_position_y REAL,
            
            -- Paint mark standards
            paint_diameter_mm REAL DEFAULT 12,
            paint_diameter_tolerance_mm REAL DEFAULT 1.5,
            paint_circularity_threshold REAL DEFAULT 0.85,
            paint_fill_completeness_percent REAL DEFAULT 90,
            paint_color_tolerance_hue REAL DEFAULT 15,
            paint_color_tolerance_saturation REAL DEFAULT 30,
            paint_min_contrast_ratio REAL DEFAULT 3.0,
            
            -- Quality thresholds
            quality_edge_sharpness_min REAL DEFAULT 0.7,
            quality_bleed_tolerance_percent REAL DEFAULT 5,
            quality_position_accuracy_mm REAL DEFAULT 2,
            quality_size_variance_percent REAL DEFAULT 15,
            
            -- Color calibration (stored as JSON)
            color_calibration TEXT
        )
    """)
    
    # Calibration samples table
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS calibration_samples (
            id TEXT PRIMARY KEY,
            profile_id TEXT NOT NULL,
            sample_type TEXT NOT NULL,
            image_path TEXT NOT NULL,
            uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            analyzed INTEGER DEFAULT 0,
            analysis_result TEXT,
            FOREIGN KEY (profile_id) REFERENCES calibration_profiles(id) ON DELETE CASCADE
        )
    """)
    
    # PLC communication logs
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS plc_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            direction TEXT,
            message_type TEXT,
            payload TEXT,
            response TEXT,
            success INTEGER
        )
    """)
    
    # Allowed defects (sanitized incidents)
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS allowed_defects (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            defect_type TEXT NOT NULL,
            defect_value REAL,
            tolerance_adjustment REAL,
            description TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            created_by TEXT
        )
    """)
    
    # System settings
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS system_settings (
            key TEXT PRIMARY KEY,
            value TEXT,
            description TEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    
    # Insert default settings
    default_settings = [
        ('auto_delete_enabled', 'true', 'Enable automatic deletion of old data'),
        ('auto_delete_threshold_gb', '200', 'Threshold in GB to trigger auto-deletion'),
        ('auto_delete_days_to_keep', '30', 'Days of data to retain'),
        ('notification_email', '', 'Email for system notifications'),
        ('plc_timeout_seconds', '5', 'PLC communication timeout'),
        ('camera_warmup_frames', '10', 'Frames to skip on camera startup'),
        ('inspection_retry_count', '2', 'Number of inspection retries on failure'),
        ('export_format', 'csv', 'Default data export format'),
        ('log_retention_days', '90', 'Days to retain system logs'),
        ('heartbeat_timeout_seconds', '3', 'Seconds before heartbeat timeout alert'),
    ]
    
    for key, value, desc in default_settings:
        cursor.execute("""
            INSERT OR IGNORE INTO system_settings (key, value, description) VALUES (?, ?, ?)
        """, (key, value, desc))
    
    conn.commit()
    conn.close()
    log_system_event("INFO", "Database initialized with all tables", "database")


def log_system_event(level: str, message: str, source: str):
    """Log system events to database and structured logger."""
    # Log to structured logger
    logger_map = {
        "camera": camera_logger,
        "plc": plc_logger,
        "cv": cv_logger,
        "api": api_logger,
        "database": db_logger,
    }
    logger = logger_map.get(source, main_logger)
    
    level_map = {
        "DEBUG": logger.debug,
        "INFO": logger.info,
        "WARNING": logger.warning,
        "ERROR": logger.error,
        "CRITICAL": logger.critical,
    }
    log_func = level_map.get(level.upper(), logger.info)
    log_func(f"[{source}] {message}")
    
    # Also log to database
    try:
        conn = sqlite3.connect(DATABASE_PATH)
        cursor = conn.cursor()
        cursor.execute(
            "INSERT INTO system_logs (level, message, source) VALUES (?, ?, ?)",
            (level, message, source)
        )
        conn.commit()
        conn.close()
    except Exception as e:
        main_logger.error(f"Failed to log to database: {e}")


def init_triggered_camera():
    """Initialize the triggered camera capture system."""
    global triggered_camera
    triggered_camera = init_camera(
        camera_index=CAMERA_INDEX,
        frame_width=FRAME_WIDTH,
        frame_height=FRAME_HEIGHT
    )
    
    # Test camera on startup
    test_result = triggered_camera.test_camera()
    if test_result["available"]:
        log_system_event("INFO", f"Camera initialized: {test_result['actual_resolution']}", "camera")
    else:
        log_system_event("ERROR", f"Camera not available: {test_result.get('error', 'Unknown')}", "camera")
    
    return test_result


def capture_for_inspection(tyre_id: Optional[str] = None) -> CaptureResult:
    """
    Capture a single image for inspection.
    This is triggered by PLC MarkingDone signal.
    """
    global last_captured_image, last_capture_time, triggered_camera
    
    if triggered_camera is None:
        triggered_camera = get_camera()
    
    # Capture image
    result = triggered_camera.capture(save_to_disk=True, tyre_id=tyre_id)
    
    # Update last captured image for dashboard display
    if result.status == CaptureStatus.SUCCESS and result.image is not None:
        with image_lock:
            last_captured_image = result.image.copy()
            last_capture_time = result.timestamp
    
    return result


def get_last_captured_image() -> Optional[np.ndarray]:
    """Get the last captured image (for dashboard display)."""
    with image_lock:
        if last_captured_image is not None:
            return last_captured_image.copy()
    return None


def load_active_calibration():
    """Load the active calibration profile from database."""
    global active_calibration
    try:
        conn = sqlite3.connect(DATABASE_PATH)
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM calibration_profiles WHERE is_active = 1 LIMIT 1")
        row = cursor.fetchone()
        conn.close()
        if row:
            active_calibration = dict(row)
            log_system_event("INFO", f"Loaded active calibration: {row['name']}", "calibration")
        else:
            log_system_event("WARNING", "No active calibration profile found", "calibration")
    except Exception as e:
        log_system_event("ERROR", f"Failed to load calibration: {e}", "calibration")


async def broadcast_inspection_update(data: Dict[str, Any]):
    """Broadcast inspection update to all connected WebSocket clients."""
    with ws_lock:
        disconnected = []
        for ws in active_websockets:
            try:
                await ws.send_json(data)
            except Exception:
                disconnected.append(ws)
        for ws in disconnected:
            active_websockets.remove(ws)


def handle_plc_marking_done(instruction: PLCMarkingInstruction):
    """
    Callback handler when PLC signals marking is complete.
    This triggers SINGLE IMAGE CAPTURE and CV inspection pipeline.
    
    IMPORTANT: This captures ONE image, NOT continuous video.
    """
    global active_calibration
    
    log_system_event("INFO", f"PLC MarkingDone received for tyre: {instruction.tyre_id}", "plc")
    plc_logger.info(f"Processing inspection for: {instruction.tyre_id}")
    
    start_time = time.time()
    
    # === STEP 1: CAPTURE SINGLE IMAGE ===
    capture_result = capture_for_inspection(tyre_id=instruction.tyre_id)
    
    if capture_result.status != CaptureStatus.SUCCESS:
        log_system_event("ERROR", f"Image capture failed: {capture_result.error_message}", "camera")
        plc = get_plc_controller()
        plc.send_inspection_result(
            PLCInspectionResult.REJECT,
            marks_detected=0,
            quality_score=0,
            error_code=ErrorCode.CAMERA_ERROR
        )
        return
    
    frame = capture_result.image
    capture_path = capture_result.image_path
    
    plc_logger.info(f"Image captured: {capture_path} in {capture_result.capture_time_ms:.1f}ms")
    
    # === STEP 2: LOAD CALIBRATION ===
    if active_calibration is None:
        load_active_calibration()
    
    if active_calibration is None:
        log_system_event("ERROR", "No calibration profile available", "cv")
        plc = get_plc_controller()
        plc.send_inspection_result(
            PLCInspectionResult.REJECT,
            marks_detected=0,
            quality_score=0,
            error_code=ErrorCode.CALIBRATION_ERROR
        )
        return
    
    # === STEP 3: RUN CV ANALYSIS ===
    try:
        detected_marks = detect_paint_marks(frame, active_calibration)
        
        # Count detected marks by type
        actual_counts = {
            'solid_yellow': len([m for m in detected_marks if m['mark_type'] == 'solid' and m['color'] == 'yellow']),
            'solid_red': len([m for m in detected_marks if m['mark_type'] == 'solid' and m['color'] == 'red']),
            'donut_yellow': len([m for m in detected_marks if m['mark_type'] == 'donut' and m['color'] == 'yellow']),
            'donut_red': len([m for m in detected_marks if m['mark_type'] == 'donut' and m['color'] == 'red'])
        }
        
        # Get expected counts from PLC instruction (BOOL to count conversion)
        expected_counts = instruction.expected_counts
        
        # Check count match
        count_match = all(
            actual_counts[k] == expected_counts[k]
            for k in expected_counts.keys()
        )
        
        # Check quality - all marks must pass thresholds
        quality_pass = all(m['status'] == 'pass' for m in detected_marks) if detected_marks else True
        
        # Calculate quality metrics
        if detected_marks:
            avg_circularity = sum(m['circularity'] for m in detected_marks) / len(detected_marks)
            avg_fill = sum(m['fill_percent'] for m in detected_marks) / len(detected_marks)
            avg_edge = sum(m['edge_sharpness'] for m in detected_marks) / len(detected_marks)
            quality_score = (avg_circularity * 40 + avg_fill / 100 * 30 + avg_edge * 30) * 100
        else:
            quality_score = 0 if instruction.total_marks > 0 else 100
        
        # Determine overall result
        reject_reasons = []
        if not count_match:
            for k in expected_counts.keys():
                if actual_counts[k] != expected_counts[k]:
                    reject_reasons.append(f"{k}: expected {expected_counts[k]}, got {actual_counts[k]}")
        
        if not quality_pass:
            for m in detected_marks:
                if m['status'] == 'fail':
                    reject_reasons.extend([f"{m['color']} {m['mark_type']}: {d}" for d in m['defects']])
        
        overall_pass = count_match and quality_pass
        processing_time = (time.time() - start_time) * 1000
        
        # Send result to PLC
        plc = get_plc_controller()
        plc.send_inspection_result(
            PLCInspectionResult.ACCEPT if overall_pass else PLCInspectionResult.REJECT,
            marks_detected=len(detected_marks),
            quality_score=quality_score,
            error_code=ErrorCode.NO_ERROR
        )
        
        # Log to database
        conn = sqlite3.connect(DATABASE_PATH)
        cursor = conn.cursor()
        cursor.execute("""
            INSERT INTO detections (
                tyre_id, plc_instruction, detection_result, confidence,
                marks_detected, marks_expected, defects_found, image_path,
                processing_time_ms, sent_to_plc, metadata
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            instruction.tyre_id,
            json.dumps(expected_counts),
            'ACCEPT' if overall_pass else 'REJECT',
            quality_score / 100,
            len(detected_marks),
            instruction.total_marks,
            json.dumps(reject_reasons),
            capture_path,
            processing_time,
            1,
            json.dumps({
                'actual_counts': actual_counts,
                'expected_counts': expected_counts,
                'detected_marks': detected_marks,
                'count_match': count_match,
                'quality_pass': quality_pass,
                'channel': instruction.channel,
                'mark_angle': instruction.mark_angle,
                'mark_time': instruction.mark_time
            })
        ))
        conn.commit()
        conn.close()
        
        log_system_event(
            "INFO",
            f"Inspection complete: {instruction.tyre_id} - {'ACCEPT' if overall_pass else 'REJECT'}",
            "plc"
        )
        
    except Exception as e:
        log_system_event("ERROR", f"CV analysis failed: {e}", "plc")
        plc = get_plc_controller()
        plc.send_inspection_result(
            PLCInspectionResult.REJECT,
            marks_detected=0,
            quality_score=0,
            error_code=ErrorCode.ANALYSIS_ERROR
        )


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan manager."""
    global plc_controller, video_streamer
    
    main_logger.info("Starting Apollo Vision Backend v" + APP_VERSION)
    
    # Startup
    # Initialize database with migrations
    try:
        init_database()
        main_logger.info("Database initialized with migrations")
    except Exception as e:
        main_logger.error(f"Database initialization failed: {e}")
        raise
    
    # Initialize rate limiter
    init_rate_limiter(DATABASE_PATH)
    main_logger.info("Rate limiter initialized")
    
    # Initialize triggered camera capture (NOT continuous video)
    camera_test = init_triggered_camera()
    if camera_test["available"]:
        main_logger.info(f"Triggered camera capture ready: {camera_test['actual_resolution']}")
    else:
        main_logger.warning(f"Camera not available on startup: {camera_test.get('error')}")
    
    # Load calibration profile
    load_active_calibration()
    
    # Initialize PLC controller if enabled
    if PLC_ENABLED:
        plc_controller = init_plc_controller(
            ip_address=PLC_IP_ADDRESS,
            slot=PLC_SLOT,
            on_marking_done=handle_plc_marking_done
        )
        log_system_event("INFO", f"PLC controller initialized (IP: {PLC_IP_ADDRESS})", "plc")
    else:
        log_system_event("INFO", "PLC controller disabled - simulation mode", "plc")
    
    log_system_event("INFO", f"Apollo Vision Backend v{APP_VERSION} started (Triggered Capture Mode)", "system")
    main_logger.info("=" * 60)
    main_logger.info("Apollo Vision System Ready")
    main_logger.info("Mode: TRIGGERED CAPTURE (not continuous video)")
    main_logger.info("PLC triggers image capture via MarkingDone signal")
    main_logger.info("=" * 60)
    
    yield
    
    # Shutdown
    if PLC_ENABLED:
        shutdown_plc_controller()
    main_logger.info("Apollo Vision Backend stopped")
    log_system_event("INFO", "Apollo Vision Backend stopped", "system")


# FastAPI Application
app = FastAPI(
    title="Apollo Tyres Vision API",
    description="Real-time Tyre Mark Monitoring System",
    version=APP_VERSION,
    lifespan=lifespan
)

# Add rate limiting middleware
app.middleware("http")(rate_limit_middleware)

# CORS for Next.js frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000", "*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health_check():
    """Health check endpoint for system monitoring."""
    plc_status = None
    
    if PLC_ENABLED:
        plc = get_plc_controller()
        if plc:
            plc_status = {
                "connected": plc.is_connected,
                "simulation_mode": plc.is_simulation_mode,
                "ready": plc._output_state.ready if hasattr(plc, '_output_state') else False,
                "busy": plc._output_state.busy if hasattr(plc, '_output_state') else False,
            }
    
    # Check camera status
    camera = get_camera()
    camera_stats = camera.get_stats()
    
    return {
        "status": "ok",
        "timestamp": datetime.now().isoformat(),
        "version": APP_VERSION,
        "mode": "triggered_capture",
        "camera": {
            "mode": "triggered_capture",
            "available": camera_stats["total_captures"] > 0 or camera_stats["error_count"] == 0,
            "total_captures": camera_stats["total_captures"],
            "last_capture": camera_stats["last_capture"]["timestamp"] if camera_stats["last_capture"] else None,
        },
        "plc": plc_status,
        "database": {
            "connected": True,
        },
    }


@app.get("/api/status")
def system_status():
    """Get detailed system status."""
    plc_status = None
    if PLC_ENABLED:
        plc = get_plc_controller()
        if plc:
            plc_status = plc.get_status()
    
    return {
        "camera": {
            "active": camera_running,
            "resolution": f"{FRAME_WIDTH}x{FRAME_HEIGHT}",
            "fps": FPS,
            "device": "Logitech C922 Pro"
        },
        "plc": {
            "enabled": PLC_ENABLED,
            "ip_address": PLC_IP_ADDRESS,
            "slot": PLC_SLOT,
            "status": plc_status
        },
        "calibration": {
            "active_profile": active_calibration.get('name') if active_calibration else None,
            "loaded": active_calibration is not None
        },
        "database": {
            "path": DATABASE_PATH,
            "connected": os.path.exists(DATABASE_PATH)
        },
        "system": {
            "platform": "Raspberry Pi 5",
            "uptime": datetime.now().isoformat()
        }
    }


# ============== IMAGE ENDPOINTS (NOT VIDEO) ==============
# The dashboard shows the LAST CAPTURED IMAGE, not a live video feed

@app.get("/api/image/last")
def get_last_image(quality: int = 80):
    """
    Get the last captured inspection image.
    
    This is NOT a live video feed. It returns the most recent image
    captured during an inspection triggered by PLC MarkingDone signal.
    
    The dashboard should poll this endpoint to show the "current view".
    """
    image = get_last_captured_image()
    
    if image is not None:
        _, buffer = cv2.imencode('.jpg', image, [cv2.IMWRITE_JPEG_QUALITY, quality])
        return StreamingResponse(
            iter([buffer.tobytes()]),
            media_type="image/jpeg",
            headers={
                "X-Capture-Mode": "triggered",
                "X-Last-Capture": last_capture_time.isoformat() if last_capture_time else "never"
            }
        )
    
    # Return placeholder if no capture yet
    placeholder = np.zeros((480, 640, 3), dtype=np.uint8)
    cv2.putText(placeholder, "Awaiting First Capture", (120, 220), 
               cv2.FONT_HERSHEY_SIMPLEX, 1, (100, 100, 100), 2)
    cv2.putText(placeholder, "PLC trigger required", (160, 260), 
               cv2.FONT_HERSHEY_SIMPLEX, 0.7, (80, 80, 80), 1)
    _, buffer = cv2.imencode('.jpg', placeholder, [cv2.IMWRITE_JPEG_QUALITY, quality])
    return StreamingResponse(
        iter([buffer.tobytes()]),
        media_type="image/jpeg",
        headers={"X-Capture-Mode": "placeholder"}
    )


@app.get("/api/image/capture")
def manual_capture(quality: int = 90):
    """
    Manually trigger a camera capture (for testing without PLC).
    
    This is for testing/debugging only. In production, captures are
    triggered by PLC MarkingDone signal.
    """
    result = capture_for_inspection(tyre_id=f"MANUAL-{int(time.time())}")
    
    if result.status == CaptureStatus.SUCCESS and result.image is not None:
        _, buffer = cv2.imencode('.jpg', result.image, [cv2.IMWRITE_JPEG_QUALITY, quality])
        return StreamingResponse(
            iter([buffer.tobytes()]),
            media_type="image/jpeg",
            headers={
                "X-Capture-Time-Ms": str(round(result.capture_time_ms, 2)),
                "X-Image-Path": result.image_path or ""
            }
        )
    
    raise HTTPException(
        status_code=503, 
        detail=f"Capture failed: {result.error_message}"
    )


@app.get("/api/camera/status")
def camera_status():
    """Get camera status and statistics."""
    camera = get_camera()
    stats = camera.get_stats()
    
    return {
        "mode": "triggered_capture",
        "description": "Camera captures single image on PLC trigger (not continuous video)",
        **stats,
        "last_capture_time": last_capture_time.isoformat() if last_capture_time else None
    }


@app.get("/api/camera/test")
def camera_test():
    """Test camera connection and capture capability."""
    camera = get_camera()
    return camera.test_camera()


# Legacy endpoint for backwards compatibility - returns last captured image
@app.get("/api/video/stream")
def video_stream():
    """
    DEPRECATED: Returns last captured image, not a video stream.
    
    This system uses TRIGGERED CAPTURE, not continuous video.
    Use /api/image/last instead.
    """
    return get_last_image(quality=80)


@app.get("/api/video/snapshot")
def video_snapshot(quality: int = 90):
    """
    Get last captured image (legacy endpoint name).
    Redirects to /api/image/last
    """
    return get_last_image(quality=quality)


@app.get("/api/detections")
def get_detections(limit: int = 50):
    """Get recent detection logs."""
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    cursor.execute(
        "SELECT * FROM detections ORDER BY timestamp DESC LIMIT ?",
        (limit,)
    )
    rows = cursor.fetchall()
    conn.close()
    return [dict(row) for row in rows]


@app.get("/api/logs")
def get_system_logs(limit: int = 100, level: Optional[str] = None):
    """Get system logs."""
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    
    if level:
        cursor.execute(
            "SELECT * FROM system_logs WHERE level = ? ORDER BY timestamp DESC LIMIT ?",
            (level, limit)
        )
    else:
        cursor.execute(
            "SELECT * FROM system_logs ORDER BY timestamp DESC LIMIT ?",
            (limit,)
        )
    
    rows = cursor.fetchall()
    conn.close()
    return [dict(row) for row in rows]


# ============== OPENCV ANALYSIS FUNCTIONS ==============

def analyze_paint_mark(image: np.ndarray, calibration: Dict) -> Dict[str, Any]:
    """
    Analyze a paint mark image using OpenCV.
    Returns circularity, fill percent, edge sharpness, etc.
    """
    # Convert to HSV for color analysis
    hsv = cv2.cvtColor(image, cv2.COLOR_BGR2HSV)
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    
    # Get color ranges from calibration
    colors = json.loads(calibration.get('color_calibration', '{}')) if calibration.get('color_calibration') else {}
    red_range = colors.get('red', {'hue_min': 0, 'hue_max': 10, 'saturation_min': 150, 'saturation_max': 255, 'value_min': 100, 'value_max': 255})
    yellow_range = colors.get('yellow', {'hue_min': 20, 'hue_max': 40, 'saturation_min': 150, 'saturation_max': 255, 'value_min': 150, 'value_max': 255})
    
    # Create masks for red and yellow colors
    red_lower = np.array([red_range['hue_min'], red_range['saturation_min'], red_range['value_min']])
    red_upper = np.array([red_range['hue_max'], red_range['saturation_max'], red_range['value_max']])
    red_mask = cv2.inRange(hsv, red_lower, red_upper)
    
    # Also check for red in high hue range (170-180)
    red_lower2 = np.array([170, red_range['saturation_min'], red_range['value_min']])
    red_upper2 = np.array([180, red_range['saturation_max'], red_range['value_max']])
    red_mask2 = cv2.inRange(hsv, red_lower2, red_upper2)
    red_mask = cv2.bitwise_or(red_mask, red_mask2)
    
    yellow_lower = np.array([yellow_range['hue_min'], yellow_range['saturation_min'], yellow_range['value_min']])
    yellow_upper = np.array([yellow_range['hue_max'], yellow_range['saturation_max'], yellow_range['value_max']])
    yellow_mask = cv2.inRange(hsv, yellow_lower, yellow_upper)
    
    # Combine masks
    combined_mask = cv2.bitwise_or(red_mask, yellow_mask)
    
    # Apply morphological operations to clean up
    kernel = np.ones((5, 5), np.uint8)
    combined_mask = cv2.morphologyEx(combined_mask, cv2.MORPH_CLOSE, kernel)
    combined_mask = cv2.morphologyEx(combined_mask, cv2.MORPH_OPEN, kernel)
    
    # Find contours
    contours, _ = cv2.findContours(combined_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    
    if not contours:
        return {
            'circularity': 0,
            'fill_percent': 0,
            'edge_sharpness': 0,
            'color_match': 0,
            'size_variance': 100,
            'contour_area': 0,
            'bounding_rect': {'x': 0, 'y': 0, 'w': 0, 'h': 0},
            'detected_color': 'none'
        }
    
    # Get largest contour (assumed to be the paint mark)
    largest_contour = max(contours, key=cv2.contourArea)
    area = cv2.contourArea(largest_contour)
    perimeter = cv2.arcLength(largest_contour, True)
    
    # Calculate circularity: 4π × area / perimeter²
    circularity = 0
    if perimeter > 0:
        circularity = (4 * np.pi * area) / (perimeter ** 2)
        circularity = min(circularity, 1.0)  # Cap at 1.0
    
    # Bounding rectangle
    x, y, w, h = cv2.boundingRect(largest_contour)
    
    # Fill completeness: actual area vs bounding circle area
    radius = max(w, h) / 2
    expected_area = np.pi * radius ** 2
    fill_percent = (area / expected_area * 100) if expected_area > 0 else 0
    fill_percent = min(fill_percent, 100)
    
    # Edge sharpness using Laplacian variance
    roi = gray[max(0, y-5):min(gray.shape[0], y+h+5), max(0, x-5):min(gray.shape[1], x+w+5)]
    if roi.size > 0:
        laplacian = cv2.Laplacian(roi, cv2.CV_64F)
        edge_sharpness = min(laplacian.var() / 1000, 1.0)  # Normalize
    else:
        edge_sharpness = 0
    
    # Color match (how much of the detected region matches expected colors)
    roi_mask = combined_mask[y:y+h, x:x+w]
    if roi_mask.size > 0:
        color_match = np.sum(roi_mask > 0) / roi_mask.size
    else:
        color_match = 0
    
    # Determine detected color
    red_pixels = np.sum(red_mask[y:y+h, x:x+w] > 0) if red_mask[y:y+h, x:x+w].size > 0 else 0
    yellow_pixels = np.sum(yellow_mask[y:y+h, x:x+w] > 0) if yellow_mask[y:y+h, x:x+w].size > 0 else 0
    detected_color = 'red' if red_pixels > yellow_pixels else 'yellow' if yellow_pixels > 0 else 'unknown'
    
    # Size variance from expected (12mm default)
    expected_diameter_mm = calibration.get('paint_diameter_mm', 12)
    # Estimate pixel-to-mm ratio based on camera settings
    camera_distance = calibration.get('camera_distance_from_tyre', 300)
    camera_fov = calibration.get('camera_fov', 60)
    # Rough estimation: pixels per mm at the tyre surface
    image_width = image.shape[1]
    fov_rad = camera_fov * np.pi / 180
    visible_width_mm = 2 * camera_distance * np.tan(fov_rad / 2)
    pixels_per_mm = image_width / visible_width_mm if visible_width_mm > 0 else 1
    
    detected_diameter_mm = max(w, h) / pixels_per_mm
    size_variance = abs(detected_diameter_mm - expected_diameter_mm) / expected_diameter_mm * 100
    
    return {
        'circularity': round(circularity, 4),
        'fill_percent': round(fill_percent, 2),
        'edge_sharpness': round(edge_sharpness, 4),
        'color_match': round(color_match, 4),
        'size_variance': round(size_variance, 2),
        'contour_area': round(area, 2),
        'bounding_rect': {'x': int(x), 'y': int(y), 'w': int(w), 'h': int(h)},
        'detected_color': detected_color,
        'detected_diameter_mm': round(detected_diameter_mm, 2)
    }


def calculate_optimal_thresholds(accepted_features: List[Dict], rejected_features: List[Dict]) -> Dict:
    """
    Calculate optimal thresholds based on accepted and rejected samples.
    Uses statistical analysis to find decision boundaries.
    """
    if not accepted_features or not rejected_features:
        return {}
    
    # Extract feature arrays
    def extract_feature(samples, key):
        return [s.get(key, 0) for s in samples if s.get(key) is not None]
    
    acc_circularity = extract_feature(accepted_features, 'circularity')
    rej_circularity = extract_feature(rejected_features, 'circularity')
    
    acc_fill = extract_feature(accepted_features, 'fill_percent')
    rej_fill = extract_feature(rejected_features, 'fill_percent')
    
    acc_edge = extract_feature(accepted_features, 'edge_sharpness')
    rej_edge = extract_feature(rejected_features, 'edge_sharpness')
    
    acc_size_var = extract_feature(accepted_features, 'size_variance')
    rej_size_var = extract_feature(rejected_features, 'size_variance')
    
    # Calculate thresholds using midpoint between min accepted and max rejected
    def calc_threshold(accepted, rejected, higher_is_better=True):
        if not accepted or not rejected:
            return None
        if higher_is_better:
            min_acc = min(accepted)
            max_rej = max(rejected)
            # Set threshold slightly below min accepted
            return max(min_acc * 0.95, (min_acc + max_rej) / 2)
        else:
            max_acc = max(accepted)
            min_rej = min(rejected)
            # Set threshold slightly above max accepted
            return min(max_acc * 1.05, (max_acc + min_rej) / 2)
    
    thresholds = {}
    
    circ_threshold = calc_threshold(acc_circularity, rej_circularity, higher_is_better=True)
    if circ_threshold:
        thresholds['paint_circularity_threshold'] = round(circ_threshold, 3)
    
    fill_threshold = calc_threshold(acc_fill, rej_fill, higher_is_better=True)
    if fill_threshold:
        thresholds['paint_fill_completeness_percent'] = round(fill_threshold, 1)
    
    edge_threshold = calc_threshold(acc_edge, rej_edge, higher_is_better=True)
    if edge_threshold:
        thresholds['quality_edge_sharpness_min'] = round(edge_threshold, 3)
    
    size_var_threshold = calc_threshold(acc_size_var, rej_size_var, higher_is_better=False)
    if size_var_threshold:
        thresholds['quality_size_variance_percent'] = round(size_var_threshold, 1)
    
    return thresholds


# ============== CALIBRATION API ENDPOINTS ==============

def profile_row_to_dict(row) -> Dict:
    """Convert a calibration profile database row to a dictionary."""
    colors = json.loads(row['color_calibration']) if row['color_calibration'] else {
        'red': {'hue_min': 0, 'hue_max': 10, 'saturation_min': 150, 'saturation_max': 255, 'value_min': 100, 'value_max': 255},
        'yellow': {'hue_min': 20, 'hue_max': 40, 'saturation_min': 150, 'saturation_max': 255, 'value_min': 150, 'value_max': 255}
    }
    
    return {
        'id': row['id'],
        'name': row['name'],
        'description': row['description'],
        'isActive': bool(row['is_active']),
        'createdAt': row['created_at'],
        'updatedAt': row['updated_at'],
        'version': row['version'],
        'autoCalibrated': bool(row['auto_calibrated']),
        'camera': {
            'distanceFromTyre': row['camera_distance_from_tyre'],
            'angle': row['camera_angle'],
            'fov': row['camera_fov'],
            'referenceImageUrl': f"/api/calibration/image/{row['camera_reference_image_path']}" if row['camera_reference_image_path'] else None,
            'referenceImagePath': row['camera_reference_image_path'],
            'markedPosition': {'x': row['camera_marked_position_x'], 'y': row['camera_marked_position_y']} if row['camera_marked_position_x'] is not None else None
        },
        'paintMark': {
            'diameterMm': row['paint_diameter_mm'],
            'diameterToleranceMm': row['paint_diameter_tolerance_mm'],
            'circularityThreshold': row['paint_circularity_threshold'],
            'fillCompletenessPercent': row['paint_fill_completeness_percent'],
            'colorToleranceHue': row['paint_color_tolerance_hue'],
            'colorToleranceSaturation': row['paint_color_tolerance_saturation'],
            'minContrastRatio': row['paint_min_contrast_ratio']
        },
        'quality': {
            'edgeSharpnessMin': row['quality_edge_sharpness_min'],
            'bleedTolerancePercent': row['quality_bleed_tolerance_percent'],
            'positionAccuracyMm': row['quality_position_accuracy_mm'],
            'sizeVariancePercent': row['quality_size_variance_percent']
        },
        'colors': colors
    }


@app.get("/api/calibration/profiles")
def list_calibration_profiles():
    """List all calibration profiles."""
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM calibration_profiles ORDER BY updated_at DESC")
    rows = cursor.fetchall()
    conn.close()
    
    profiles = [profile_row_to_dict(row) for row in rows]
    
    # Load samples for each profile
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    
    for profile in profiles:
        cursor.execute(
            "SELECT * FROM calibration_samples WHERE profile_id = ?",
            (profile['id'],)
        )
        samples = cursor.fetchall()
        profile['samples'] = {
            'accepted': [],
            'rejected': []
        }
        for sample in samples:
            sample_dict = {
                'id': sample['id'],
                'imageUrl': f"/api/calibration/sample-image/{sample['id']}",
                'imagePath': sample['image_path'],
                'uploadedAt': sample['uploaded_at'],
                'analyzed': bool(sample['analyzed']),
                'features': json.loads(sample['analysis_result']) if sample['analysis_result'] else None
            }
            profile['samples'][sample['sample_type']].append(sample_dict)
    
    conn.close()
    return profiles


@app.get("/api/calibration/profiles/{profile_id}")
def get_calibration_profile(profile_id: str):
    """Get a specific calibration profile."""
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM calibration_profiles WHERE id = ?", (profile_id,))
    row = cursor.fetchone()
    
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Profile not found")
    
    profile = profile_row_to_dict(row)
    
    # Load samples
    cursor.execute(
        "SELECT * FROM calibration_samples WHERE profile_id = ?",
        (profile_id,)
    )
    samples = cursor.fetchall()
    profile['samples'] = {'accepted': [], 'rejected': []}
    for sample in samples:
        sample_dict = {
            'id': sample['id'],
            'imageUrl': f"/api/calibration/sample-image/{sample['id']}",
            'imagePath': sample['image_path'],
            'uploadedAt': sample['uploaded_at'],
            'analyzed': bool(sample['analyzed']),
            'features': json.loads(sample['analysis_result']) if sample['analysis_result'] else None
        }
        profile['samples'][sample['sample_type']].append(sample_dict)
    
    conn.close()
    return profile


@app.get("/api/calibration/active")
def get_active_calibration():
    """Get the currently active calibration profile."""
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM calibration_profiles WHERE is_active = 1 LIMIT 1")
    row = cursor.fetchone()
    conn.close()
    
    if not row:
        raise HTTPException(status_code=404, detail="No active calibration profile")
    
    return profile_row_to_dict(row)


@app.post("/api/calibration/profiles")
def create_calibration_profile(profile: CalibrationProfileCreate):
    """Create a new calibration profile."""
    profile_id = str(uuid.uuid4())
    now = datetime.now().isoformat()
    
    default_colors = json.dumps({
        'red': {'hue_min': 0, 'hue_max': 10, 'saturation_min': 150, 'saturation_max': 255, 'value_min': 100, 'value_max': 255},
        'yellow': {'hue_min': 20, 'hue_max': 40, 'saturation_min': 150, 'saturation_max': 255, 'value_min': 150, 'value_max': 255}
    })
    
    conn = sqlite3.connect(DATABASE_PATH)
    cursor = conn.cursor()
    
    # Check if this is the first profile
    cursor.execute("SELECT COUNT(*) FROM calibration_profiles")
    count = cursor.fetchone()[0]
    is_active = 1 if count == 0 else 0
    
    cursor.execute("""
        INSERT INTO calibration_profiles (id, name, description, is_active, created_at, updated_at, color_calibration)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    """, (profile_id, profile.name, profile.description, is_active, now, now, default_colors))
    
    conn.commit()
    conn.close()
    
    log_system_event("INFO", f"Created calibration profile: {profile.name}", "calibration")
    
    return {"id": profile_id, "name": profile.name, "isActive": bool(is_active)}


@app.put("/api/calibration/profiles/{profile_id}")
def update_calibration_profile(profile_id: str, update: CalibrationProfileUpdate):
    """Update a calibration profile."""
    conn = sqlite3.connect(DATABASE_PATH)
    cursor = conn.cursor()
    
    # Check profile exists
    cursor.execute("SELECT id FROM calibration_profiles WHERE id = ?", (profile_id,))
    if not cursor.fetchone():
        conn.close()
        raise HTTPException(status_code=404, detail="Profile not found")
    
    updates = []
    values = []
    
    if update.name is not None:
        updates.append("name = ?")
        values.append(update.name)
    
    if update.description is not None:
        updates.append("description = ?")
        values.append(update.description)
    
    if update.is_active is not None:
        if update.is_active:
            # Deactivate all other profiles first
            cursor.execute("UPDATE calibration_profiles SET is_active = 0")
        updates.append("is_active = ?")
        values.append(1 if update.is_active else 0)
    
    if update.camera is not None:
        updates.extend([
            "camera_distance_from_tyre = ?",
            "camera_angle = ?",
            "camera_fov = ?",
            "camera_marked_position_x = ?",
            "camera_marked_position_y = ?"
        ])
        values.extend([
            update.camera.distance_from_tyre,
            update.camera.angle,
            update.camera.fov,
            update.camera.marked_position_x,
            update.camera.marked_position_y
        ])
    
    if update.paint_mark is not None:
        updates.extend([
            "paint_diameter_mm = ?",
            "paint_diameter_tolerance_mm = ?",
            "paint_circularity_threshold = ?",
            "paint_fill_completeness_percent = ?",
            "paint_color_tolerance_hue = ?",
            "paint_color_tolerance_saturation = ?",
            "paint_min_contrast_ratio = ?"
        ])
        values.extend([
            update.paint_mark.diameter_mm,
            update.paint_mark.diameter_tolerance_mm,
            update.paint_mark.circularity_threshold,
            update.paint_mark.fill_completeness_percent,
            update.paint_mark.color_tolerance_hue,
            update.paint_mark.color_tolerance_saturation,
            update.paint_mark.min_contrast_ratio
        ])
    
    if update.quality is not None:
        updates.extend([
            "quality_edge_sharpness_min = ?",
            "quality_bleed_tolerance_percent = ?",
            "quality_position_accuracy_mm = ?",
            "quality_size_variance_percent = ?"
        ])
        values.extend([
            update.quality.edge_sharpness_min,
            update.quality.bleed_tolerance_percent,
            update.quality.position_accuracy_mm,
            update.quality.size_variance_percent
        ])
    
    if update.colors is not None:
        updates.append("color_calibration = ?")
        values.append(json.dumps({
            'red': update.colors.red.dict(),
            'yellow': update.colors.yellow.dict()
        }))
    
    if updates:
        updates.append("updated_at = ?")
        values.append(datetime.now().isoformat())
        updates.append("version = version + 1")
        
        values.append(profile_id)
        cursor.execute(
            f"UPDATE calibration_profiles SET {', '.join(updates)} WHERE id = ?",
            values
        )
        conn.commit()
    
    conn.close()
    log_system_event("INFO", f"Updated calibration profile: {profile_id}", "calibration")
    
    return get_calibration_profile(profile_id)


@app.delete("/api/calibration/profiles/{profile_id}")
def delete_calibration_profile(profile_id: str):
    """Delete a calibration profile."""
    conn = sqlite3.connect(DATABASE_PATH)
    cursor = conn.cursor()
    
    # Check profile exists
    cursor.execute("SELECT is_active FROM calibration_profiles WHERE id = ?", (profile_id,))
    row = cursor.fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Profile not found")
    
    was_active = row[0]
    
    # Delete associated samples
    cursor.execute("DELETE FROM calibration_samples WHERE profile_id = ?", (profile_id,))
    
    # Delete profile
    cursor.execute("DELETE FROM calibration_profiles WHERE id = ?", (profile_id,))
    
    # If this was active, activate another profile if available
    if was_active:
        cursor.execute("SELECT id FROM calibration_profiles LIMIT 1")
        next_profile = cursor.fetchone()
        if next_profile:
            cursor.execute("UPDATE calibration_profiles SET is_active = 1 WHERE id = ?", (next_profile[0],))
    
    conn.commit()
    conn.close()
    
    log_system_event("INFO", f"Deleted calibration profile: {profile_id}", "calibration")
    
    return {"status": "deleted"}


@app.post("/api/calibration/profiles/{profile_id}/reference-image")
async def upload_reference_image(profile_id: str, file: UploadFile = File(...)):
    """Upload reference image for camera calibration."""
    conn = sqlite3.connect(DATABASE_PATH)
    cursor = conn.cursor()
    
    cursor.execute("SELECT id FROM calibration_profiles WHERE id = ?", (profile_id,))
    if not cursor.fetchone():
        conn.close()
        raise HTTPException(status_code=404, detail="Profile not found")
    
    # Save file
    filename = f"{profile_id}_reference_{uuid.uuid4().hex[:8]}.jpg"
    filepath = os.path.join(UPLOADS_PATH, "reference", filename)
    
    contents = await file.read()
    with open(filepath, "wb") as f:
        f.write(contents)
    
    # Update profile
    cursor.execute(
        "UPDATE calibration_profiles SET camera_reference_image_path = ?, updated_at = ? WHERE id = ?",
        (filename, datetime.now().isoformat(), profile_id)
    )
    conn.commit()
    conn.close()
    
    log_system_event("INFO", f"Uploaded reference image for profile: {profile_id}", "calibration")
    
    return {"path": filename, "url": f"/api/calibration/image/{filename}"}


@app.get("/api/calibration/image/{filename}")
def get_calibration_image(filename: str):
    """Get a calibration reference image."""
    filepath = os.path.join(UPLOADS_PATH, "reference", filename)
    if not os.path.exists(filepath):
        raise HTTPException(status_code=404, detail="Image not found")
    
    with open(filepath, "rb") as f:
        return StreamingResponse(iter([f.read()]), media_type="image/jpeg")


@app.post("/api/calibration/profiles/{profile_id}/samples")
async def add_calibration_sample(
    profile_id: str,
    sample_type: str = Form(...),
    file: UploadFile = File(...)
):
    """Add a calibration sample image."""
    if sample_type not in ['accepted', 'rejected']:
        raise HTTPException(status_code=400, detail="sample_type must be 'accepted' or 'rejected'")
    
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    
    cursor.execute("SELECT * FROM calibration_profiles WHERE id = ?", (profile_id,))
    profile_row = cursor.fetchone()
    if not profile_row:
        conn.close()
        raise HTTPException(status_code=404, detail="Profile not found")
    
    # Save file
    sample_id = str(uuid.uuid4())
    filename = f"{profile_id}_{sample_type}_{sample_id[:8]}.jpg"
    filepath = os.path.join(UPLOADS_PATH, "samples", filename)
    
    contents = await file.read()
    with open(filepath, "wb") as f:
        f.write(contents)
    
    # Analyze the image immediately
    nparr = np.frombuffer(contents, np.uint8)
    image = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
    
    calibration_dict = dict(profile_row)
    analysis_result = analyze_paint_mark(image, calibration_dict)
    
    # Insert sample with analysis
    cursor.execute("""
        INSERT INTO calibration_samples (id, profile_id, sample_type, image_path, analyzed, analysis_result)
        VALUES (?, ?, ?, ?, 1, ?)
    """, (sample_id, profile_id, sample_type, filename, json.dumps(analysis_result)))
    
    conn.commit()
    conn.close()
    
    log_system_event("INFO", f"Added {sample_type} sample for profile: {profile_id}", "calibration")
    
    return {
        "id": sample_id,
        "type": sample_type,
        "imageUrl": f"/api/calibration/sample-image/{sample_id}",
        "analyzed": True,
        "features": analysis_result
    }


@app.get("/api/calibration/sample-image/{sample_id}")
def get_sample_image(sample_id: str):
    """Get a calibration sample image."""
    conn = sqlite3.connect(DATABASE_PATH)
    cursor = conn.cursor()
    cursor.execute("SELECT image_path FROM calibration_samples WHERE id = ?", (sample_id,))
    row = cursor.fetchone()
    conn.close()
    
    if not row:
        raise HTTPException(status_code=404, detail="Sample not found")
    
    filepath = os.path.join(UPLOADS_PATH, "samples", row[0])
    if not os.path.exists(filepath):
        raise HTTPException(status_code=404, detail="Image file not found")
    
    with open(filepath, "rb") as f:
        return StreamingResponse(iter([f.read()]), media_type="image/jpeg")


@app.delete("/api/calibration/samples/{sample_id}")
def delete_calibration_sample(sample_id: str):
    """Delete a calibration sample."""
    conn = sqlite3.connect(DATABASE_PATH)
    cursor = conn.cursor()
    
    cursor.execute("SELECT image_path FROM calibration_samples WHERE id = ?", (sample_id,))
    row = cursor.fetchone()
    
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Sample not found")
    
    # Delete file
    filepath = os.path.join(UPLOADS_PATH, "samples", row[0])
    if os.path.exists(filepath):
        os.remove(filepath)
    
    # Delete from database
    cursor.execute("DELETE FROM calibration_samples WHERE id = ?", (sample_id,))
    conn.commit()
    conn.close()
    
    return {"status": "deleted"}


@app.post("/api/calibration/profiles/{profile_id}/auto-calibrate")
def auto_calibrate_profile(profile_id: str):
    """
    Run auto-calibration using uploaded samples.
    Analyzes accepted and rejected samples to determine optimal thresholds.
    """
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    
    cursor.execute("SELECT * FROM calibration_profiles WHERE id = ?", (profile_id,))
    profile_row = cursor.fetchone()
    if not profile_row:
        conn.close()
        raise HTTPException(status_code=404, detail="Profile not found")
    
    # Get all samples
    cursor.execute(
        "SELECT * FROM calibration_samples WHERE profile_id = ? AND analyzed = 1",
        (profile_id,)
    )
    samples = cursor.fetchall()
    
    accepted_features = []
    rejected_features = []
    
    for sample in samples:
        if sample['analysis_result']:
            features = json.loads(sample['analysis_result'])
            if sample['sample_type'] == 'accepted':
                accepted_features.append(features)
            else:
                rejected_features.append(features)
    
    if len(accepted_features) < 3 or len(rejected_features) < 2:
        conn.close()
        raise HTTPException(
            status_code=400,
            detail=f"Need at least 3 accepted and 2 rejected samples. Currently: {len(accepted_features)} accepted, {len(rejected_features)} rejected"
        )
    
    # Calculate optimal thresholds
    optimal_thresholds = calculate_optimal_thresholds(accepted_features, rejected_features)
    
    if not optimal_thresholds:
        conn.close()
        raise HTTPException(status_code=500, detail="Failed to calculate optimal thresholds")
    
    # Update profile with optimal thresholds
    updates = []
    values = []
    
    for key, value in optimal_thresholds.items():
        updates.append(f"{key} = ?")
        values.append(value)
    
    updates.append("auto_calibrated = 1")
    updates.append("updated_at = ?")
    values.append(datetime.now().isoformat())
    updates.append("version = version + 1")
    values.append(profile_id)
    
    cursor.execute(
        f"UPDATE calibration_profiles SET {', '.join(updates)} WHERE id = ?",
        values
    )
    conn.commit()
    conn.close()
    
    log_system_event("INFO", f"Auto-calibrated profile: {profile_id}", "calibration")
    
    return {
        "status": "success",
        "optimized_thresholds": optimal_thresholds,
        "samples_analyzed": {
            "accepted": len(accepted_features),
            "rejected": len(rejected_features)
        }
    }


@app.post("/api/calibration/profiles/{profile_id}/activate")
def activate_profile(profile_id: str):
    """Set a profile as the active calibration profile."""
    conn = sqlite3.connect(DATABASE_PATH)
    cursor = conn.cursor()
    
    cursor.execute("SELECT id FROM calibration_profiles WHERE id = ?", (profile_id,))
    if not cursor.fetchone():
        conn.close()
        raise HTTPException(status_code=404, detail="Profile not found")
    
    # Deactivate all profiles
    cursor.execute("UPDATE calibration_profiles SET is_active = 0")
    
    # Activate requested profile
    cursor.execute("UPDATE calibration_profiles SET is_active = 1 WHERE id = ?", (profile_id,))
    
    conn.commit()
    conn.close()
    
    log_system_event("INFO", f"Activated calibration profile: {profile_id}", "calibration")
    
    return {"status": "activated", "profile_id": profile_id}


@app.post("/api/calibration/analyze-image")
async def analyze_uploaded_image(file: UploadFile = File(...)):
    """Analyze an uploaded image using current active calibration."""
    # Get active calibration
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM calibration_profiles WHERE is_active = 1 LIMIT 1")
    profile_row = cursor.fetchone()
    conn.close()
    
    if not profile_row:
        raise HTTPException(status_code=400, detail="No active calibration profile")
    
    # Read and analyze image
    contents = await file.read()
    nparr = np.frombuffer(contents, np.uint8)
    image = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
    
    if image is None:
        raise HTTPException(status_code=400, detail="Invalid image file")
    
    calibration_dict = dict(profile_row)
    result = analyze_paint_mark(image, calibration_dict)
    
    # Check against thresholds
    passed_checks = {
        'circularity': result['circularity'] >= profile_row['paint_circularity_threshold'],
        'fill_percent': result['fill_percent'] >= profile_row['paint_fill_completeness_percent'],
        'edge_sharpness': result['edge_sharpness'] >= profile_row['quality_edge_sharpness_min'],
        'size_variance': result['size_variance'] <= profile_row['quality_size_variance_percent']
    }
    
    overall_pass = all(passed_checks.values())
    
    return {
        "analysis": result,
        "checks": passed_checks,
        "overall_result": "PASS" if overall_pass else "FAIL",
        "profile_used": profile_row['name']
    }


# ============== LIVE INSPECTION API ENDPOINTS ==============

class PLCInstruction(BaseModel):
    """PLC instruction for paint marks to be applied on tyre"""
    solid_yellow: int = 0
    solid_red: int = 0
    donut_yellow: int = 0
    donut_red: int = 0
    tyre_id: Optional[str] = None


class DetectedMark(BaseModel):
    """Single detected paint mark"""
    id: str
    mark_type: str  # 'solid' or 'donut'
    color: str  # 'red' or 'yellow'
    circularity: float
    fill_percent: float
    edge_sharpness: float
    size_variance: float
    x: int
    y: int
    diameter_mm: float
    status: str  # 'pass' or 'fail'
    defects: List[str]


class InspectionRequest(BaseModel):
    """Request for tyre inspection"""
    plc_instruction: PLCInstruction
    capture_frame: bool = True  # Whether to capture from camera or use uploaded image


class InspectionResult(BaseModel):
    """Complete inspection result"""
    id: str
    timestamp: str
    plc_instruction: PLCInstruction
    detected_marks: List[DetectedMark]
    expected_counts: Dict[str, int]
    actual_counts: Dict[str, int]
    quality_metrics: Dict[str, float]
    count_match: bool
    quality_pass: bool
    overall_result: str  # 'ACCEPT' or 'REJECT'
    reject_reasons: List[str]
    processing_time_ms: float


def detect_paint_marks(image: np.ndarray, calibration: Dict) -> List[Dict]:
    """
    Detect all paint marks in an image using OpenCV.
    Returns list of detected marks with their properties.
    """
    import time
    start_time = time.time()
    
    # Convert to HSV for color detection
    hsv = cv2.cvtColor(image, cv2.COLOR_BGR2HSV)
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    
    # Get color ranges from calibration
    colors = json.loads(calibration.get('color_calibration', '{}')) if calibration.get('color_calibration') else {}
    red_range = colors.get('red', {'hue_min': 0, 'hue_max': 10, 'saturation_min': 150, 'saturation_max': 255, 'value_min': 100, 'value_max': 255})
    yellow_range = colors.get('yellow', {'hue_min': 20, 'hue_max': 40, 'saturation_min': 150, 'saturation_max': 255, 'value_min': 150, 'value_max': 255})
    
    detected_marks = []
    
    # Process each color separately
    for color_name, color_range in [('red', red_range), ('yellow', yellow_range)]:
        # Create mask for this color
        if color_name == 'red':
            # Red spans two ranges in HSV
            lower1 = np.array([color_range['hue_min'], color_range['saturation_min'], color_range['value_min']])
            upper1 = np.array([color_range['hue_max'], color_range['saturation_max'], color_range['value_max']])
            lower2 = np.array([170, color_range['saturation_min'], color_range['value_min']])
            upper2 = np.array([180, color_range['saturation_max'], color_range['value_max']])
            mask1 = cv2.inRange(hsv, lower1, upper1)
            mask2 = cv2.inRange(hsv, lower2, upper2)
            mask = cv2.bitwise_or(mask1, mask2)
        else:
            lower = np.array([color_range['hue_min'], color_range['saturation_min'], color_range['value_min']])
            upper = np.array([color_range['hue_max'], color_range['saturation_max'], color_range['value_max']])
            mask = cv2.inRange(hsv, lower, upper)
        
        # Clean up mask
        kernel = np.ones((5, 5), np.uint8)
        mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel)
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel)
        
        # Find contours
        contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        
        # Get minimum area threshold (filter out noise/very minor dots)
        min_area = calibration.get('paint_diameter_mm', 12) * 5  # Rough pixel area threshold
        
        for contour in contours:
            area = cv2.contourArea(contour)
            if area < min_area:
                continue  # Skip very small detections (noise)
            
            perimeter = cv2.arcLength(contour, True)
            
            # Calculate circularity
            circularity = 0
            if perimeter > 0:
                circularity = (4 * np.pi * area) / (perimeter ** 2)
                circularity = min(circularity, 1.0)
            
            # Get bounding rectangle
            x, y, w, h = cv2.boundingRect(contour)
            
            # Determine if solid or donut by checking fill ratio
            # Donut marks have a hole in the middle
            roi_mask = mask[y:y+h, x:x+w]
            if roi_mask.size > 0:
                fill_ratio = np.sum(roi_mask > 0) / roi_mask.size
            else:
                fill_ratio = 0
            
            # Donut typically has 30-60% fill, solid has >80%
            mark_type = 'donut' if 0.2 < fill_ratio < 0.7 else 'solid'
            fill_percent = fill_ratio * 100
            
            # Edge sharpness using Laplacian variance
            roi_gray = gray[max(0, y-5):min(gray.shape[0], y+h+5), max(0, x-5):min(gray.shape[1], x+w+5)]
            if roi_gray.size > 0:
                laplacian = cv2.Laplacian(roi_gray, cv2.CV_64F)
                edge_sharpness = min(laplacian.var() / 1000, 1.0)
            else:
                edge_sharpness = 0
            
            # Estimate diameter in mm
            camera_distance = calibration.get('camera_distance_from_tyre', 300)
            camera_fov = calibration.get('camera_fov', 60)
            image_width = image.shape[1]
            fov_rad = camera_fov * np.pi / 180
            visible_width_mm = 2 * camera_distance * np.tan(fov_rad / 2)
            pixels_per_mm = image_width / visible_width_mm if visible_width_mm > 0 else 1
            detected_diameter_mm = max(w, h) / pixels_per_mm
            
            # Size variance from expected
            expected_diameter_mm = calibration.get('paint_diameter_mm', 12)
            size_variance = abs(detected_diameter_mm - expected_diameter_mm) / expected_diameter_mm * 100
            
            # Check against thresholds
            circularity_threshold = calibration.get('paint_circularity_threshold', 0.85)
            fill_threshold = calibration.get('paint_fill_completeness_percent', 90)
            edge_threshold = calibration.get('quality_edge_sharpness_min', 0.7)
            size_threshold = calibration.get('quality_size_variance_percent', 15)
            
            defects = []
            if circularity < circularity_threshold:
                defects.append(f'Low circularity ({circularity:.2f} < {circularity_threshold})')
            if mark_type == 'solid' and fill_percent < fill_threshold:
                defects.append(f'Incomplete fill ({fill_percent:.1f}% < {fill_threshold}%)')
            if edge_sharpness < edge_threshold:
                defects.append(f'Blurry edge ({edge_sharpness:.2f} < {edge_threshold})')
            if size_variance > size_threshold:
                defects.append(f'Size variance ({size_variance:.1f}% > {size_threshold}%)')
            
            detected_marks.append({
                'id': f'mark-{uuid.uuid4().hex[:8]}',
                'mark_type': mark_type,
                'color': color_name,
                'circularity': round(circularity, 4),
                'fill_percent': round(fill_percent, 2),
                'edge_sharpness': round(edge_sharpness, 4),
                'size_variance': round(size_variance, 2),
                'x': int(x + w // 2),
                'y': int(y + h // 2),
                'diameter_mm': round(detected_diameter_mm, 2),
                'status': 'pass' if len(defects) == 0 else 'fail',
                'defects': defects
            })
    
    return detected_marks


@app.post("/api/inspect")
async def run_inspection(request: InspectionRequest):
    """
    Run a complete inspection cycle:
    1. Capture frame from camera
    2. Detect paint marks using CV
    3. Compare against PLC instruction
    4. Return accept/reject decision
    """
    import time
    start_time = time.time()
    
    # Get active calibration profile
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM calibration_profiles WHERE is_active = 1 LIMIT 1")
    profile_row = cursor.fetchone()
    
    if not profile_row:
        conn.close()
        raise HTTPException(status_code=400, detail="No active calibration profile. Please configure calibration first.")
    
    calibration = dict(profile_row)
    
    # Capture frame from camera
    global latest_frame
    with frame_lock:
        if latest_frame is not None:
            frame = latest_frame.copy()
        else:
            conn.close()
            raise HTTPException(status_code=503, detail="Camera not available")
    
    # Detect paint marks
    detected_marks = detect_paint_marks(frame, calibration)
    
    # Count detected marks by type and color
    actual_counts = {
        'solid_yellow': len([m for m in detected_marks if m['mark_type'] == 'solid' and m['color'] == 'yellow']),
        'solid_red': len([m for m in detected_marks if m['mark_type'] == 'solid' and m['color'] == 'red']),
        'donut_yellow': len([m for m in detected_marks if m['mark_type'] == 'donut' and m['color'] == 'yellow']),
        'donut_red': len([m for m in detected_marks if m['mark_type'] == 'donut' and m['color'] == 'red'])
    }
    
    expected_counts = {
        'solid_yellow': request.plc_instruction.solid_yellow,
        'solid_red': request.plc_instruction.solid_red,
        'donut_yellow': request.plc_instruction.donut_yellow,
        'donut_red': request.plc_instruction.donut_red
    }
    
    # Check count match (not geometric placement, just counts)
    count_match = all(
        actual_counts[k] == expected_counts[k]
        for k in expected_counts.keys()
    )
    
    # Check quality - all marks must pass
    quality_pass = all(m['status'] == 'pass' for m in detected_marks) if detected_marks else True
    
    # Calculate quality metrics
    if detected_marks:
        quality_metrics = {
            'avg_circularity': sum(m['circularity'] for m in detected_marks) / len(detected_marks),
            'avg_fill_percent': sum(m['fill_percent'] for m in detected_marks) / len(detected_marks),
            'avg_edge_sharpness': sum(m['edge_sharpness'] for m in detected_marks) / len(detected_marks),
            'avg_size_variance': sum(m['size_variance'] for m in detected_marks) / len(detected_marks),
            'total_defects': sum(len(m['defects']) for m in detected_marks)
        }
    else:
        quality_metrics = {
            'avg_circularity': 0,
            'avg_fill_percent': 0,
            'avg_edge_sharpness': 0,
            'avg_size_variance': 0,
            'total_defects': 0
        }
    
    # Determine overall result and reasons
    reject_reasons = []
    if not count_match:
        for k in expected_counts.keys():
            if actual_counts[k] != expected_counts[k]:
                reject_reasons.append(f"{k.replace('_', ' ').title()}: expected {expected_counts[k]}, detected {actual_counts[k]}")
    
    if not quality_pass:
        for m in detected_marks:
            if m['status'] == 'fail':
                for defect in m['defects']:
                    reject_reasons.append(f"{m['color'].title()} {m['mark_type']}: {defect}")
    
    overall_result = 'ACCEPT' if count_match and quality_pass else 'REJECT'
    
    processing_time = (time.time() - start_time) * 1000  # Convert to ms
    
    # Create inspection result
    inspection_id = f"INS-{uuid.uuid4().hex[:12]}"
    timestamp = datetime.now().isoformat()
    
    result = {
        'id': inspection_id,
        'timestamp': timestamp,
        'plc_instruction': request.plc_instruction.dict(),
        'detected_marks': detected_marks,
        'expected_counts': expected_counts,
        'actual_counts': actual_counts,
        'quality_metrics': quality_metrics,
        'count_match': count_match,
        'quality_pass': quality_pass,
        'overall_result': overall_result,
        'reject_reasons': reject_reasons,
        'processing_time_ms': round(processing_time, 2)
    }
    
    # Log to database
    cursor.execute("""
        INSERT INTO detections (
            tyre_id, plc_instruction, detection_result, confidence,
            marks_detected, marks_expected, defects_found, processing_time_ms, metadata
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        request.plc_instruction.tyre_id or inspection_id,
        json.dumps(expected_counts),
        overall_result,
        quality_metrics['avg_circularity'] if detected_marks else 0,
        len(detected_marks),
        sum(expected_counts.values()),
        json.dumps(reject_reasons),
        processing_time,
        json.dumps(result)
    ))
    
    conn.commit()
    conn.close()
    
    log_system_event("INFO", f"Inspection {inspection_id}: {overall_result}", "inspection")
    
    return result


@app.get("/api/inspect/latest")
def get_latest_inspection():
    """Get the most recent inspection result."""
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    cursor.execute("""
        SELECT * FROM detections 
        ORDER BY timestamp DESC 
        LIMIT 1
    """)
    row = cursor.fetchone()
    conn.close()
    
    if not row:
        raise HTTPException(status_code=404, detail="No inspections found")
    
    result = dict(row)
    if result.get('metadata'):
        result['full_result'] = json.loads(result['metadata'])
    return result


@app.get("/api/inspect/stats")
def get_inspection_stats(hours: int = 24):
    """Get inspection statistics for the specified time period."""
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    
    # Get stats
    cursor.execute("""
        SELECT 
            COUNT(*) as total,
            SUM(CASE WHEN detection_result = 'ACCEPT' THEN 1 ELSE 0 END) as accepted,
            SUM(CASE WHEN detection_result = 'REJECT' THEN 1 ELSE 0 END) as rejected,
            AVG(processing_time_ms) as avg_processing_time,
            AVG(confidence) as avg_confidence
        FROM detections
        WHERE timestamp >= datetime('now', '-' || ? || ' hours')
    """, (hours,))
    
    stats = dict(cursor.fetchone())
    
    # Get recent defect breakdown
    cursor.execute("""
        SELECT defects_found, COUNT(*) as count
        FROM detections
        WHERE detection_result = 'REJECT' 
        AND timestamp >= datetime('now', '-' || ? || ' hours')
        GROUP BY defects_found
        ORDER BY count DESC
        LIMIT 10
    """, (hours,))
    
    defect_breakdown = [dict(row) for row in cursor.fetchall()]
    
    conn.close()
    
    stats['defect_breakdown'] = defect_breakdown
    stats['pass_rate'] = (stats['accepted'] / stats['total'] * 100) if stats['total'] > 0 else 0
    
    return stats


# ============== PLC API ENDPOINTS ==============

class PLCSimulateRequest(BaseModel):
    """Request model for simulating PLC marking done - uses BOOL types per Allen Bradley spec"""
    tyre_id: Optional[str] = None
    solid_yellow: bool = False
    solid_red: bool = False
    donut_yellow: bool = False
    donut_red: bool = False
    channel: int = 1
    mark_angle: float = 0.0
    mark_time: int = 100


class PLCConfigUpdate(BaseModel):
    """Request model for updating PLC configuration"""
    ip_address: Optional[str] = None
    slot: Optional[int] = None


class TestModeRequest(BaseModel):
    """Request model for test mode inspection (no logging to database)"""
    solid_yellow: bool = False
    solid_red: bool = False
    donut_yellow: bool = False
    donut_red: bool = False
    channel: int = 1
    mark_angle: float = 0.0


@app.get("/api/plc/status")
def get_plc_status():
    """Get detailed PLC connection status."""
    if not PLC_ENABLED:
        return {
            "enabled": False,
            "message": "PLC integration is disabled. Set PLC_ENABLED=true to enable."
        }
    
    plc = get_plc_controller()
    if not plc:
        raise HTTPException(status_code=503, detail="PLC controller not initialized")
    
    return {
        "enabled": True,
        **plc.get_status()
    }


@app.get("/api/plc/tags")
def get_plc_tag_definitions():
    """
    Get PLC tag definitions for Allen Bradley CompactLogix 5380 configuration.
    Returns the exact tag names and types required in the PLC program.
    """
    return {
        "protocol": "Ethernet/IP (CIP)",
        "plc_model": "Allen Bradley CompactLogix 5380",
        "port": 44818,
        "input_tags": {
            "description": "Tags written by PLC, read by Vision System",
            "tags": [
                {"name": PLCTagDefinitions.TYRE_ID, "type": "STRING[32]", "description": "Current tyre identifier/SKU"},
                {"name": PLCTagDefinitions.SOLID_YELLOW, "type": "BOOL", "description": "Solid yellow mark required"},
                {"name": PLCTagDefinitions.SOLID_RED, "type": "BOOL", "description": "Solid red mark required"},
                {"name": PLCTagDefinitions.DONUT_YELLOW, "type": "BOOL", "description": "Donut yellow mark required"},
                {"name": PLCTagDefinitions.DONUT_RED, "type": "BOOL", "description": "Donut red mark required"},
                {"name": PLCTagDefinitions.MARKING_DONE, "type": "BOOL", "description": "Level-based, edge detected in Vision"},
                {"name": PLCTagDefinitions.CHANNEL, "type": "INT", "description": "Channel/Line identifier"},
                {"name": PLCTagDefinitions.MARK_ANGLE, "type": "REAL", "description": "Marking angle in degrees"},
                {"name": PLCTagDefinitions.MARK_TIME, "type": "INT", "description": "Mark time in milliseconds"}
            ]
        },
        "output_tags": {
            "description": "Tags written by Vision System, read by PLC",
            "tags": [
                {"name": PLCTagDefinitions.READY, "type": "BOOL", "description": "System ready to receive instructions"},
                {"name": PLCTagDefinitions.BUSY, "type": "BOOL", "description": "System currently processing"},
                {"name": PLCTagDefinitions.RESULT, "type": "INT", "description": "0=Pending, 1=Accept, 2=Reject"},
                {"name": PLCTagDefinitions.ERROR_CODE, "type": "INT", "description": "Error code (0=No error)"},
                {"name": PLCTagDefinitions.HEARTBEAT, "type": "BOOL", "description": "Toggle every 1 second"},
                {"name": PLCTagDefinitions.MARKS_DETECTED, "type": "INT", "description": "Total marks detected by camera"},
                {"name": PLCTagDefinitions.QUALITY_SCORE, "type": "REAL", "description": "Quality score 0-100"}
            ]
        },
        "tag_types": {
            "input": PLCTagDefinitions.get_input_tag_types(),
            "output": PLCTagDefinitions.get_output_tag_types()
        },
        "error_codes": {
            0: "No error",
            1: "Camera error",
            2: "Calibration error",
            3: "Analysis error",
            4: "Communication error",
            5: "Timeout error"
        },
        "result_codes": {
            0: "Pending",
            1: "Accept - Tyre OK",
            2: "Reject - Defect detected (STOP CONVEYOR)"
        }
    }


@app.post("/api/plc/simulate")
def simulate_plc_marking_done(request: PLCSimulateRequest):
    """
    Simulate a PLC marking done trigger for testing without actual PLC.
    This triggers the full inspection pipeline and logs to database.
    """
    plc = get_plc_controller()
    if not plc:
        raise HTTPException(status_code=503, detail="PLC controller not initialized")
    
    instruction = plc.simulate_marking_done(
        tyre_id=request.tyre_id,
        solid_yellow=request.solid_yellow,
        solid_red=request.solid_red,
        donut_yellow=request.donut_yellow,
        donut_red=request.donut_red,
        channel=request.channel,
        mark_angle=request.mark_angle,
        mark_time=request.mark_time
    )
    
    return {
        "status": "triggered",
        "instruction": instruction.to_dict(),
        "message": "Marking done simulated. Check /api/inspect/latest for result."
    }


@app.post("/api/test-mode/inspect")
async def test_mode_inspection(
    solid_yellow: bool = Form(False),
    solid_red: bool = Form(False),
    donut_yellow: bool = Form(False),
    donut_red: bool = Form(False),
    channel: int = Form(1),
    mark_angle: float = Form(0.0),
    file: UploadFile = File(...)
):
    """
    Test mode inspection - manually upload a tyre image and provide PLC values.
    Uses the same CV logic but does NOT log to SQLite database.
    Perfect for testing and calibration without polluting production data.
    """
    start_time = time.time()
    
    # Get active calibration profile
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM calibration_profiles WHERE is_active = 1 LIMIT 1")
    profile_row = cursor.fetchone()
    conn.close()
    
    if not profile_row:
        raise HTTPException(status_code=400, detail="No active calibration profile. Please configure calibration first.")
    
    calibration = dict(profile_row)
    
    # Read and decode uploaded image
    contents = await file.read()
    nparr = np.frombuffer(contents, np.uint8)
    frame = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
    
    if frame is None:
        raise HTTPException(status_code=400, detail="Invalid image file")
    
    # Build expected counts from BOOL inputs
    expected_counts = {
        'solid_yellow': 1 if solid_yellow else 0,
        'solid_red': 1 if solid_red else 0,
        'donut_yellow': 1 if donut_yellow else 0,
        'donut_red': 1 if donut_red else 0
    }
    
    # Detect paint marks using the same CV logic
    detected_marks = detect_paint_marks(frame, calibration)
    
    # Count detected marks by type and color
    actual_counts = {
        'solid_yellow': len([m for m in detected_marks if m['mark_type'] == 'solid' and m['color'] == 'yellow']),
        'solid_red': len([m for m in detected_marks if m['mark_type'] == 'solid' and m['color'] == 'red']),
        'donut_yellow': len([m for m in detected_marks if m['mark_type'] == 'donut' and m['color'] == 'yellow']),
        'donut_red': len([m for m in detected_marks if m['mark_type'] == 'donut' and m['color'] == 'red'])
    }
    
    # Check count match
    count_match = all(
        actual_counts[k] == expected_counts[k]
        for k in expected_counts.keys()
    )
    
    # Check quality - all marks must pass
    quality_pass = all(m['status'] == 'pass' for m in detected_marks) if detected_marks else True
    
    # Calculate quality metrics
    total_expected = sum(expected_counts.values())
    if detected_marks:
        quality_metrics = {
            'avg_circularity': sum(m['circularity'] for m in detected_marks) / len(detected_marks),
            'avg_fill_percent': sum(m['fill_percent'] for m in detected_marks) / len(detected_marks),
            'avg_edge_sharpness': sum(m['edge_sharpness'] for m in detected_marks) / len(detected_marks),
            'avg_size_variance': sum(m['size_variance'] for m in detected_marks) / len(detected_marks),
            'total_defects': sum(len(m['defects']) for m in detected_marks)
        }
    else:
        quality_metrics = {
            'avg_circularity': 0,
            'avg_fill_percent': 0,
            'avg_edge_sharpness': 0,
            'avg_size_variance': 0,
            'total_defects': 0
        }
    
    # Determine overall result and reasons
    reject_reasons = []
    if not count_match:
        for k in expected_counts.keys():
            if actual_counts[k] != expected_counts[k]:
                reject_reasons.append(f"{k.replace('_', ' ').title()}: expected {expected_counts[k]}, detected {actual_counts[k]}")
    
    if not quality_pass:
        for m in detected_marks:
            if m['status'] == 'fail':
                for defect in m['defects']:
                    reject_reasons.append(f"{m['color'].title()} {m['mark_type']}: {defect}")
    
    overall_result = 'ACCEPT' if count_match and quality_pass else 'REJECT'
    processing_time = (time.time() - start_time) * 1000
    
    # Calculate PLC result code
    plc_result = 1 if overall_result == 'ACCEPT' else 2
    
    return {
        'test_mode': True,
        'logged_to_db': False,
        'timestamp': datetime.now().isoformat(),
        'plc_input': {
            'solid_yellow': solid_yellow,
            'solid_red': solid_red,
            'donut_yellow': donut_yellow,
            'donut_red': donut_red,
            'channel': channel,
            'mark_angle': mark_angle
        },
        'expected_counts': expected_counts,
        'actual_counts': actual_counts,
        'detected_marks': detected_marks,
        'quality_metrics': quality_metrics,
        'count_match': count_match,
        'quality_pass': quality_pass,
        'overall_result': overall_result,
        'plc_result_code': plc_result,
        'reject_reasons': reject_reasons,
        'processing_time_ms': round(processing_time, 2),
        'calibration_profile': profile_row['name'],
        'image_dimensions': {
            'width': frame.shape[1],
            'height': frame.shape[0]
        }
    }


@app.post("/api/plc/reconnect")
def reconnect_plc():
    """Attempt to reconnect to the PLC."""
    if not PLC_ENABLED:
        raise HTTPException(status_code=400, detail="PLC integration is disabled")
    
    plc = get_plc_controller()
    if not plc:
        raise HTTPException(status_code=503, detail="PLC controller not initialized")
    
    # Disconnect and reconnect
    plc.disconnect()
    success = plc.connect()
    
    if success:
        plc.start_polling()
        return {"status": "connected", "message": "Successfully reconnected to PLC"}
    else:
        return {
            "status": "simulation_mode",
            "message": "Could not connect to PLC. Running in simulation mode."
        }


@app.get("/api/plc/logs")
def get_plc_logs(limit: int = 100):
    """Get PLC communication logs."""
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    cursor.execute("""
        SELECT * FROM plc_logs 
        ORDER BY timestamp DESC 
        LIMIT ?
    """, (limit,))
    rows = cursor.fetchall()
    conn.close()
    
    logs = []
    for row in rows:
        log = dict(row)
        if log.get('payload'):
            try:
                log['payload'] = json.loads(log['payload'])
            except:
                pass
        logs.append(log)
    
    return logs


@app.websocket("/api/ws/inspection")
async def websocket_inspection_updates(websocket: WebSocket):
    """
    WebSocket endpoint for real-time inspection updates.
    Clients will receive updates when inspections complete.
    """
    await websocket.accept()
    
    with ws_lock:
        active_websockets.append(websocket)
    
    try:
        while True:
            # Keep connection alive, receive any client messages
            data = await websocket.receive_text()
            # Echo back for now (can be extended for commands)
            await websocket.send_json({"type": "ack", "data": data})
    except WebSocketDisconnect:
        with ws_lock:
            if websocket in active_websockets:
                active_websockets.remove(websocket)


# ============== ANALYTICS API ENDPOINTS ==============

@app.get("/api/analytics/overview")
def get_analytics_overview(days: int = 7):
    """Get comprehensive analytics overview."""
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    
    # Overall stats
    cursor.execute("""
        SELECT 
            COUNT(*) as total,
            SUM(CASE WHEN detection_result = 'ACCEPT' THEN 1 ELSE 0 END) as accepted,
            SUM(CASE WHEN detection_result = 'REJECT' THEN 1 ELSE 0 END) as rejected,
            AVG(processing_time_ms) as avg_processing_time,
            AVG(confidence) as avg_confidence,
            MIN(timestamp) as first_inspection,
            MAX(timestamp) as last_inspection
        FROM detections
        WHERE timestamp >= datetime('now', '-' || ? || ' days')
    """, (days,))
    overview = dict(cursor.fetchone())
    
    # Hourly distribution (for bell curve)
    cursor.execute("""
        SELECT 
            strftime('%H', timestamp) as hour,
            COUNT(*) as count,
            SUM(CASE WHEN detection_result = 'REJECT' THEN 1 ELSE 0 END) as rejects
        FROM detections
        WHERE timestamp >= datetime('now', '-' || ? || ' days')
        GROUP BY strftime('%H', timestamp)
        ORDER BY hour
    """, (days,))
    hourly_distribution = [dict(row) for row in cursor.fetchall()]
    
    # Daily trend
    cursor.execute("""
        SELECT 
            date(timestamp) as date,
            COUNT(*) as total,
            SUM(CASE WHEN detection_result = 'ACCEPT' THEN 1 ELSE 0 END) as accepted,
            SUM(CASE WHEN detection_result = 'REJECT' THEN 1 ELSE 0 END) as rejected,
            AVG(confidence) * 100 as avg_quality
        FROM detections
        WHERE timestamp >= datetime('now', '-' || ? || ' days')
        GROUP BY date(timestamp)
        ORDER BY date DESC
    """, (days,))
    daily_trend = [dict(row) for row in cursor.fetchall()]
    
    # Quality metrics distribution (for standard deviation)
    cursor.execute("""
        SELECT confidence FROM detections
        WHERE timestamp >= datetime('now', '-' || ? || ' days')
        AND confidence IS NOT NULL
    """, (days,))
    confidences = [row['confidence'] for row in cursor.fetchall()]
    
    # Calculate statistics
    if confidences:
        mean_quality = np.mean(confidences) * 100
        std_quality = np.std(confidences) * 100
        variance_quality = np.var(confidences) * 100
    else:
        mean_quality = std_quality = variance_quality = 0
    
    # Defect type breakdown
    cursor.execute("""
        SELECT defects_found, COUNT(*) as count
        FROM detections
        WHERE detection_result = 'REJECT' 
        AND timestamp >= datetime('now', '-' || ? || ' days')
        GROUP BY defects_found
        ORDER BY count DESC
        LIMIT 20
    """, (days,))
    defect_breakdown_raw = cursor.fetchall()
    
    # Parse defect types
    defect_types = {}
    for row in defect_breakdown_raw:
        if row['defects_found']:
            try:
                defects = json.loads(row['defects_found'])
                for defect in defects:
                    # Extract defect category
                    category = defect.split(':')[0].strip() if ':' in defect else defect
                    defect_types[category] = defect_types.get(category, 0) + row['count']
            except:
                pass
    
    defect_breakdown = [{'type': k, 'count': v} for k, v in sorted(defect_types.items(), key=lambda x: x[1], reverse=True)]
    
    conn.close()
    
    return {
        'overview': overview,
        'hourly_distribution': hourly_distribution,
        'daily_trend': daily_trend,
        'quality_statistics': {
            'mean': round(mean_quality, 2),
            'std_deviation': round(std_quality, 2),
            'variance': round(variance_quality, 2),
            'sample_count': len(confidences)
        },
        'defect_breakdown': defect_breakdown,
        'pass_rate': round((overview['accepted'] / overview['total'] * 100) if overview['total'] else 0, 2)
    }


@app.get("/api/analytics/incidents")
def get_incidents(days: int = 30, page: int = 1, per_page: int = 50):
    """Get incident reports (rejected inspections)."""
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    
    offset = (page - 1) * per_page
    
    # Get total count
    cursor.execute("""
        SELECT COUNT(*) as count FROM detections
        WHERE detection_result = 'REJECT'
        AND timestamp >= datetime('now', '-' || ? || ' days')
    """, (days,))
    total = cursor.fetchone()['count']
    
    # Get incidents
    cursor.execute("""
        SELECT * FROM detections
        WHERE detection_result = 'REJECT'
        AND timestamp >= datetime('now', '-' || ? || ' days')
        ORDER BY timestamp DESC
        LIMIT ? OFFSET ?
    """, (days, per_page, offset))
    
    incidents = []
    for row in cursor.fetchall():
        incident = dict(row)
        if incident.get('defects_found'):
            try:
                incident['defects_found'] = json.loads(incident['defects_found'])
            except:
                pass
        if incident.get('metadata'):
            try:
                incident['metadata'] = json.loads(incident['metadata'])
            except:
                pass
        incidents.append(incident)
    
    conn.close()
    
    return {
        'incidents': incidents,
        'total': total,
        'page': page,
        'per_page': per_page,
        'total_pages': (total + per_page - 1) // per_page
    }


@app.post("/api/analytics/incidents/{incident_id}/sanitize")
def sanitize_incident(incident_id: int, tolerance_adjustment: float = 0.05):
    """
    Sanitize an incident by adding it to allowed defects list.
    This adjusts tolerance in calibration to accept similar defects.
    """
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    
    # Get the incident
    cursor.execute("SELECT * FROM detections WHERE id = ?", (incident_id,))
    incident = cursor.fetchone()
    
    if not incident:
        conn.close()
        raise HTTPException(status_code=404, detail="Incident not found")
    
    # Parse defect details
    defects = []
    if incident['defects_found']:
        try:
            defects = json.loads(incident['defects_found'])
        except:
            defects = [incident['defects_found']]
    
    # Add to allowed defects
    for defect in defects:
        defect_type = defect.split(':')[0].strip() if ':' in defect else 'general'
        
        cursor.execute("""
            INSERT INTO allowed_defects (defect_type, defect_value, tolerance_adjustment, description, created_by)
            VALUES (?, ?, ?, ?, ?)
        """, (defect_type, incident['confidence'], tolerance_adjustment, defect, 'BU4Apollo'))
    
    # Update the detection record
    cursor.execute("""
        UPDATE detections SET metadata = json_set(COALESCE(metadata, '{}'), '$.sanitized', 1)
        WHERE id = ?
    """, (incident_id,))
    
    conn.commit()
    conn.close()
    
    log_system_event("INFO", f"Incident {incident_id} sanitized, added to allowed defects", "analytics")
    
    return {"status": "sanitized", "defects_added": len(defects)}


@app.get("/api/analytics/allowed-defects")
def get_allowed_defects():
    """Get list of allowed/sanitized defects."""
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM allowed_defects ORDER BY created_at DESC")
    defects = [dict(row) for row in cursor.fetchall()]
    conn.close()
    return defects


@app.delete("/api/analytics/allowed-defects/{defect_id}")
def remove_allowed_defect(defect_id: int):
    """Remove a defect from allowed list."""
    conn = sqlite3.connect(DATABASE_PATH)
    cursor = conn.cursor()
    cursor.execute("DELETE FROM allowed_defects WHERE id = ?", (defect_id,))
    conn.commit()
    conn.close()
    return {"status": "removed"}


# ============== DEFECT LOG API ENDPOINTS ==============

@app.get("/api/defects/journal")
def get_defect_journal(days: int = 7, page: int = 1, per_page: int = 100):
    """Get complete defect journal with all inspection parameters."""
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    
    offset = (page - 1) * per_page
    
    # Get total
    cursor.execute("""
        SELECT COUNT(*) as count FROM detections
        WHERE timestamp >= datetime('now', '-' || ? || ' days')
    """, (days,))
    total = cursor.fetchone()['count']
    
    # Get all detections with full details
    cursor.execute("""
        SELECT * FROM detections
        WHERE timestamp >= datetime('now', '-' || ? || ' days')
        ORDER BY timestamp DESC
        LIMIT ? OFFSET ?
    """, (days, per_page, offset))
    
    journal = []
    for row in cursor.fetchall():
        entry = dict(row)
        # Parse JSON fields
        for field in ['plc_instruction', 'defects_found', 'metadata']:
            if entry.get(field):
                try:
                    entry[field] = json.loads(entry[field])
                except:
                    pass
        journal.append(entry)
    
    conn.close()
    
    return {
        'journal': journal,
        'total': total,
        'page': page,
        'per_page': per_page,
        'total_pages': (total + per_page - 1) // per_page
    }


@app.get("/api/defects/export")
def export_defect_data(days: int = 30, format: str = 'json'):
    """Export defect data for download."""
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    
    cursor.execute("""
        SELECT * FROM detections
        WHERE timestamp >= datetime('now', '-' || ? || ' days')
        ORDER BY timestamp DESC
    """, (days,))
    
    data = []
    for row in cursor.fetchall():
        entry = dict(row)
        for field in ['plc_instruction', 'defects_found', 'metadata']:
            if entry.get(field):
                try:
                    entry[field] = json.loads(entry[field])
                except:
                    pass
        data.append(entry)
    
    conn.close()
    
    if format == 'csv':
        import csv
        import io
        output = io.StringIO()
        if data:
            writer = csv.DictWriter(output, fieldnames=data[0].keys())
            writer.writeheader()
            for row in data:
                # Flatten JSON fields for CSV
                flat_row = {}
                for k, v in row.items():
                    flat_row[k] = json.dumps(v) if isinstance(v, (dict, list)) else v
                writer.writerow(flat_row)
        
        return StreamingResponse(
            iter([output.getvalue()]),
            media_type="text/csv",
            headers={"Content-Disposition": f"attachment; filename=defects_export_{datetime.now().strftime('%Y%m%d')}.csv"}
        )
    
    return JSONResponse(content=data)


# ============== SYSTEM STATUS & STORAGE API ENDPOINTS ==============

@app.get("/api/system/storage")
def get_storage_info():
    """Get storage usage information for the RPI5."""
    import shutil
    
    # Get disk usage
    total, used, free = shutil.disk_usage("/")
    
    # Convert to GB
    total_gb = total / (1024 ** 3)
    used_gb = used / (1024 ** 3)
    free_gb = free / (1024 ** 3)
    
    # Get database size
    db_size = os.path.getsize(DATABASE_PATH) / (1024 ** 2)  # MB
    
    # Get uploads folder size
    uploads_size = 0
    for dirpath, dirnames, filenames in os.walk(UPLOADS_PATH):
        for f in filenames:
            fp = os.path.join(dirpath, f)
            uploads_size += os.path.getsize(fp)
    uploads_size_mb = uploads_size / (1024 ** 2)
    
    # Get captures folder size
    captures_size = 0
    for dirpath, dirnames, filenames in os.walk(CAPTURES_PATH):
        for f in filenames:
            fp = os.path.join(dirpath, f)
            captures_size += os.path.getsize(fp)
    captures_size_mb = captures_size / (1024 ** 2)
    
    # Get logs folder size
    logs_path = os.path.join(os.path.dirname(__file__), "..", "logs")
    logs_size = 0
    if os.path.exists(logs_path):
        for dirpath, dirnames, filenames in os.walk(logs_path):
            for f in filenames:
                fp = os.path.join(dirpath, f)
                logs_size += os.path.getsize(fp)
    logs_size_mb = logs_size / (1024 ** 2)
    
    # Get record counts
    conn = sqlite3.connect(DATABASE_PATH)
    cursor = conn.cursor()
    cursor.execute("SELECT COUNT(*) FROM detections")
    detection_count = cursor.fetchone()[0]
    cursor.execute("SELECT COUNT(*) FROM system_logs")
    log_count = cursor.fetchone()[0]
    cursor.execute("SELECT MIN(timestamp), MAX(timestamp) FROM detections")
    date_range = cursor.fetchone()
    conn.close()
    
    return {
        'disk': {
            'total_gb': round(total_gb, 2),
            'used_gb': round(used_gb, 2),
            'free_gb': round(free_gb, 2),
            'usage_percent': round((used_gb / total_gb) * 100, 1),
            'target_capacity_gb': 256  # RPI5 SD card
        },
        'application': {
            'database_mb': round(db_size, 2),
            'uploads_mb': round(uploads_size_mb, 2),
            'captures_mb': round(captures_size_mb, 2),
            'logs_mb': round(logs_size_mb, 2),
            'total_app_mb': round(db_size + uploads_size_mb + captures_size_mb + logs_size_mb, 2)
        },
        'records': {
            'detections': detection_count,
            'logs': log_count,
            'date_range': {
                'oldest': date_range[0],
                'newest': date_range[1]
            }
        }
    }


@app.post("/api/system/cleanup")
def cleanup_old_data(days_to_keep: int = 30):
    """
    Clean up old data to free storage space.
    Deletes detection records and associated images older than specified days.
    """
    conn = sqlite3.connect(DATABASE_PATH)
    cursor = conn.cursor()
    
    # Get images to delete
    cursor.execute("""
        SELECT image_path FROM detections
        WHERE timestamp < datetime('now', '-' || ? || ' days')
        AND image_path IS NOT NULL
    """, (days_to_keep,))
    
    images_deleted = 0
    for row in cursor.fetchall():
        if row[0] and os.path.exists(row[0]):
            try:
                os.remove(row[0])
                images_deleted += 1
            except:
                pass
    
    # Delete old detection records
    cursor.execute("""
        DELETE FROM detections
        WHERE timestamp < datetime('now', '-' || ? || ' days')
    """, (days_to_keep,))
    records_deleted = cursor.rowcount
    
    # Delete old system logs
    cursor.execute("""
        DELETE FROM system_logs
        WHERE timestamp < datetime('now', '-' || ? || ' days')
    """, (days_to_keep,))
    logs_deleted = cursor.rowcount
    
    # Delete old PLC logs
    cursor.execute("""
        DELETE FROM plc_logs
        WHERE timestamp < datetime('now', '-' || ? || ' days')
    """, (days_to_keep,))
    plc_logs_deleted = cursor.rowcount
    
    # Vacuum database to reclaim space
    cursor.execute("VACUUM")
    
    conn.commit()
    conn.close()
    
    log_system_event("INFO", f"Cleanup completed: {records_deleted} detections, {images_deleted} images deleted", "system")
    
    return {
        'records_deleted': records_deleted,
        'images_deleted': images_deleted,
        'logs_deleted': logs_deleted,
        'plc_logs_deleted': plc_logs_deleted,
        'days_kept': days_to_keep
    }


@app.get("/api/system/status/realtime")
def get_realtime_system_status():
    """Get real-time system status including CPU, memory, and temperature."""
    import subprocess
    
    status = {
        'timestamp': datetime.now().isoformat(),
        'platform': 'Raspberry Pi 5'
    }
    
    try:
        # CPU usage
        with open('/proc/stat', 'r') as f:
            cpu_line = f.readline()
            cpu_values = cpu_line.split()[1:5]
            total = sum(int(v) for v in cpu_values)
            idle = int(cpu_values[3])
            status['cpu_usage_percent'] = round((1 - idle / total) * 100, 1)
    except:
        status['cpu_usage_percent'] = None
    
    try:
        # Memory usage
        with open('/proc/meminfo', 'r') as f:
            lines = f.readlines()
            mem_total = int(lines[0].split()[1]) / 1024  # MB
            mem_available = int(lines[2].split()[1]) / 1024  # MB
            mem_used = mem_total - mem_available
            status['memory'] = {
                'total_mb': round(mem_total, 0),
                'used_mb': round(mem_used, 0),
                'available_mb': round(mem_available, 0),
                'usage_percent': round((mem_used / mem_total) * 100, 1)
            }
    except:
        status['memory'] = None
    
    try:
        # CPU temperature (RPI specific)
        with open('/sys/class/thermal/thermal_zone0/temp', 'r') as f:
            temp = int(f.read().strip()) / 1000
            status['cpu_temperature_c'] = round(temp, 1)
    except:
        status['cpu_temperature_c'] = None
    
    # Camera status
    status['camera'] = {
        'active': camera_running,
        'has_frame': latest_frame is not None
    }
    
    # PLC status
    plc = get_plc_controller()
    if plc:
        status['plc'] = {
            'connected': plc.is_connected,
            'simulation_mode': plc.is_simulation_mode,
            'ready': plc._output_state.ready,
            'busy': plc._output_state.busy
        }
    else:
        status['plc'] = None
    
    # Database status
    try:
        conn = sqlite3.connect(DATABASE_PATH)
        cursor = conn.cursor()
        cursor.execute("SELECT COUNT(*) FROM detections WHERE timestamp >= datetime('now', '-1 hour')")
        recent_inspections = cursor.fetchone()[0]
        conn.close()
        status['recent_inspections_1h'] = recent_inspections
    except:
        status['recent_inspections_1h'] = None
    
    return status


# ============== SETTINGS API ENDPOINTS ==============

@app.get("/api/settings")
def get_all_settings():
    """Get all system settings."""
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM system_settings ORDER BY key")
    settings = {row['key']: {'value': row['value'], 'description': row['description']} for row in cursor.fetchall()}
    conn.close()
    return settings


@app.put("/api/settings/{key}")
def update_setting(key: str, value: str):
    """Update a system setting."""
    conn = sqlite3.connect(DATABASE_PATH)
    cursor = conn.cursor()
    cursor.execute("""
        UPDATE system_settings SET value = ?, updated_at = ? WHERE key = ?
    """, (value, datetime.now().isoformat(), key))
    
    if cursor.rowcount == 0:
        conn.close()
        raise HTTPException(status_code=404, detail="Setting not found")
    
    conn.commit()
    conn.close()
    
    log_system_event("INFO", f"Setting {key} updated to {value}", "settings")
    return {"key": key, "value": value}


@app.post("/api/settings/reset")
def reset_settings():
    """Reset all settings to defaults."""
    conn = sqlite3.connect(DATABASE_PATH)
    cursor = conn.cursor()
    
    default_settings = [
        ('auto_delete_enabled', 'true'),
        ('auto_delete_threshold_gb', '200'),
        ('auto_delete_days_to_keep', '30'),
        ('notification_email', ''),
        ('plc_timeout_seconds', '5'),
        ('camera_warmup_frames', '10'),
        ('inspection_retry_count', '2'),
        ('export_format', 'csv'),
        ('log_retention_days', '90'),
        ('heartbeat_timeout_seconds', '3'),
    ]
    
    for key, value in default_settings:
        cursor.execute("UPDATE system_settings SET value = ? WHERE key = ?", (value, key))
    
    conn.commit()
    conn.close()
    
    log_system_event("INFO", "Settings reset to defaults", "settings")
    return {"status": "reset"}


# ============== DATA EXPORT API ENDPOINTS ==============

@app.get("/api/export/detections")
def export_detections(days: int = 30, format: str = 'json'):
    """Export detection data."""
    return export_defect_data(days, format)


@app.get("/api/export/analytics-report")
def export_analytics_report(days: int = 7):
    """Export a comprehensive analytics report."""
    analytics = get_analytics_overview(days)
    storage = get_storage_info()
    
    report = {
        'generated_at': datetime.now().isoformat(),
        'period_days': days,
        'analytics': analytics,
        'storage': storage,
        'system': 'Apollo Tyres Vision QC System',
        'version': '1.0.0'
    }
    
    return JSONResponse(
        content=report,
        headers={"Content-Disposition": f"attachment; filename=analytics_report_{datetime.now().strftime('%Y%m%d')}.json"}
    )


if __name__ == "__main__":
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=8000,
        reload=False,  # Disable reload in production
        workers=1  # Single worker for camera access
    )
