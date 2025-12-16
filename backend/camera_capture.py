"""
Apollo Tyres Vision System - Triggered Camera Capture Module
============================================================

Provides on-demand single image capture (NOT continuous video):
- Triggered capture on PLC MarkingDone signal
- Camera warmup with frame discard
- High-quality single frame capture
- Resource-efficient for 24/7 RPI5 operation
- Last captured image storage for dashboard display

Design Philosophy:
- Camera is NOT running continuously
- Camera opens, captures, closes on each trigger
- Minimizes CPU/memory usage for 24/7 operation
- Last captured image shown in dashboard (not live feed)
"""

import os
import cv2
import numpy as np
import time
from datetime import datetime
from threading import Lock, Thread
from typing import Optional, Tuple, Dict, Any
from dataclasses import dataclass
from enum import Enum

from logger import setup_logger

logger = setup_logger("apollo.camera")

# Configuration
CAMERA_INDEX = int(os.environ.get('CAMERA_INDEX', '0'))
FRAME_WIDTH = 1920
FRAME_HEIGHT = 1080
WARMUP_FRAMES = 5  # Frames to discard for camera warmup
CAPTURE_TIMEOUT_SECONDS = 10
CAPTURES_DIR = os.path.join(os.path.dirname(__file__), "captures")

# Ensure captures directory exists
os.makedirs(CAPTURES_DIR, exist_ok=True)


class CaptureStatus(Enum):
    """Status of capture operation"""
    SUCCESS = "success"
    CAMERA_ERROR = "camera_error"
    TIMEOUT = "timeout"
    NO_FRAME = "no_frame"


@dataclass
class CaptureResult:
    """Result of a single image capture"""
    status: CaptureStatus
    image: Optional[np.ndarray]
    image_path: Optional[str]
    timestamp: datetime
    capture_time_ms: float
    resolution: Tuple[int, int]
    error_message: Optional[str] = None
    
    def to_dict(self) -> Dict[str, Any]:
        return {
            "status": self.status.value,
            "image_path": self.image_path,
            "timestamp": self.timestamp.isoformat(),
            "capture_time_ms": round(self.capture_time_ms, 2),
            "resolution": f"{self.resolution[0]}x{self.resolution[1]}",
            "error_message": self.error_message
        }


class TriggeredCameraCapture:
    """
    On-demand camera capture system.
    
    This class manages single-shot image capture triggered by PLC signals.
    The camera is NOT kept open continuously - it opens, captures, and closes
    for each inspection cycle. This is intentional for:
    
    1. Resource efficiency on RPI5 (CPU, memory, heat)
    2. Camera longevity (not running 24/7)
    3. Consistent image quality (fresh capture each time)
    4. Reduced failure modes (no stale frames)
    """
    
    def __init__(
        self,
        camera_index: int = CAMERA_INDEX,
        frame_width: int = FRAME_WIDTH,
        frame_height: int = FRAME_HEIGHT,
        warmup_frames: int = WARMUP_FRAMES
    ):
        self.camera_index = camera_index
        self.frame_width = frame_width
        self.frame_height = frame_height
        self.warmup_frames = warmup_frames
        
        self._lock = Lock()
        self._last_capture: Optional[CaptureResult] = None
        self._capture_count = 0
        self._error_count = 0
        
        logger.info(
            f"TriggeredCameraCapture initialized: "
            f"camera={camera_index}, resolution={frame_width}x{frame_height}"
        )
    
    def capture(self, save_to_disk: bool = True, tyre_id: Optional[str] = None) -> CaptureResult:
        """
        Capture a single image from the camera.
        
        This is the main capture method called when PLC triggers MarkingDone.
        
        Args:
            save_to_disk: Whether to save captured image to disk
            tyre_id: Optional tyre identifier for filename
        
        Returns:
            CaptureResult with image data and metadata
        """
        with self._lock:
            start_time = time.time()
            timestamp = datetime.now()
            
            logger.info(f"Starting capture for tyre: {tyre_id or 'unknown'}")
            
            # Open camera
            cap = cv2.VideoCapture(self.camera_index)
            
            if not cap.isOpened():
                logger.error(f"Failed to open camera {self.camera_index}")
                self._error_count += 1
                return CaptureResult(
                    status=CaptureStatus.CAMERA_ERROR,
                    image=None,
                    image_path=None,
                    timestamp=timestamp,
                    capture_time_ms=(time.time() - start_time) * 1000,
                    resolution=(0, 0),
                    error_message="Failed to open camera"
                )
            
            try:
                # Configure camera
                cap.set(cv2.CAP_PROP_FRAME_WIDTH, self.frame_width)
                cap.set(cv2.CAP_PROP_FRAME_HEIGHT, self.frame_height)
                cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)  # Minimize buffer for fresh frames
                
                # Warmup: discard initial frames (auto-exposure, white balance)
                for i in range(self.warmup_frames):
                    ret, _ = cap.read()
                    if not ret:
                        logger.warning(f"Warmup frame {i+1} failed")
                
                # Capture the actual frame
                ret, frame = cap.read()
                
                if not ret or frame is None:
                    logger.error("Failed to capture frame")
                    self._error_count += 1
                    return CaptureResult(
                        status=CaptureStatus.NO_FRAME,
                        image=None,
                        image_path=None,
                        timestamp=timestamp,
                        capture_time_ms=(time.time() - start_time) * 1000,
                        resolution=(0, 0),
                        error_message="Camera returned no frame"
                    )
                
                # Get actual resolution
                actual_height, actual_width = frame.shape[:2]
                
                # Save to disk if requested
                image_path = None
                if save_to_disk:
                    filename = self._generate_filename(timestamp, tyre_id)
                    image_path = os.path.join(CAPTURES_DIR, filename)
                    cv2.imwrite(image_path, frame, [cv2.IMWRITE_JPEG_QUALITY, 95])
                    logger.info(f"Image saved: {image_path}")
                
                capture_time_ms = (time.time() - start_time) * 1000
                self._capture_count += 1
                
                result = CaptureResult(
                    status=CaptureStatus.SUCCESS,
                    image=frame,
                    image_path=image_path,
                    timestamp=timestamp,
                    capture_time_ms=capture_time_ms,
                    resolution=(actual_width, actual_height)
                )
                
                self._last_capture = result
                
                logger.info(
                    f"Capture successful: {actual_width}x{actual_height}, "
                    f"{capture_time_ms:.1f}ms"
                )
                
                return result
                
            finally:
                # Always release camera
                cap.release()
                logger.debug("Camera released")
    
    def get_last_capture(self) -> Optional[CaptureResult]:
        """Get the last captured image result."""
        return self._last_capture
    
    def get_last_image(self) -> Optional[np.ndarray]:
        """Get the last captured image as numpy array."""
        if self._last_capture and self._last_capture.image is not None:
            return self._last_capture.image.copy()
        return None
    
    def get_last_image_jpeg(self, quality: int = 80) -> Optional[bytes]:
        """Get the last captured image as JPEG bytes."""
        if self._last_capture and self._last_capture.image is not None:
            _, buffer = cv2.imencode(
                '.jpg', 
                self._last_capture.image, 
                [cv2.IMWRITE_JPEG_QUALITY, quality]
            )
            return buffer.tobytes()
        return None
    
    def get_stats(self) -> Dict[str, Any]:
        """Get capture statistics."""
        return {
            "camera_index": self.camera_index,
            "resolution": f"{self.frame_width}x{self.frame_height}",
            "warmup_frames": self.warmup_frames,
            "total_captures": self._capture_count,
            "error_count": self._error_count,
            "success_rate": (
                round((self._capture_count / (self._capture_count + self._error_count)) * 100, 1)
                if (self._capture_count + self._error_count) > 0 else 0
            ),
            "last_capture": self._last_capture.to_dict() if self._last_capture else None
        }
    
    def test_camera(self) -> Dict[str, Any]:
        """
        Test camera connection and capture capability.
        Returns diagnostic information.
        """
        logger.info("Running camera test...")
        
        result = {
            "camera_index": self.camera_index,
            "available": False,
            "resolution_supported": False,
            "actual_resolution": None,
            "capture_test": False,
            "error": None
        }
        
        try:
            cap = cv2.VideoCapture(self.camera_index)
            
            if not cap.isOpened():
                result["error"] = "Cannot open camera"
                return result
            
            result["available"] = True
            
            # Set resolution
            cap.set(cv2.CAP_PROP_FRAME_WIDTH, self.frame_width)
            cap.set(cv2.CAP_PROP_FRAME_HEIGHT, self.frame_height)
            
            # Read a test frame
            ret, frame = cap.read()
            
            if ret and frame is not None:
                actual_h, actual_w = frame.shape[:2]
                result["actual_resolution"] = f"{actual_w}x{actual_h}"
                result["resolution_supported"] = (
                    actual_w == self.frame_width and actual_h == self.frame_height
                )
                result["capture_test"] = True
            else:
                result["error"] = "Failed to capture test frame"
            
            cap.release()
            
        except Exception as e:
            result["error"] = str(e)
            logger.error(f"Camera test failed: {e}")
        
        logger.info(f"Camera test result: {result}")
        return result
    
    def _generate_filename(self, timestamp: datetime, tyre_id: Optional[str] = None) -> str:
        """Generate filename for captured image."""
        date_str = timestamp.strftime("%Y%m%d_%H%M%S_%f")[:-3]  # milliseconds
        if tyre_id:
            # Sanitize tyre_id for filename
            safe_tyre_id = "".join(c if c.isalnum() or c in '-_' else '_' for c in tyre_id)
            return f"capture_{date_str}_{safe_tyre_id}.jpg"
        return f"capture_{date_str}.jpg"
    
    def cleanup_old_captures(self, keep_days: int = 7) -> int:
        """
        Remove captures older than keep_days.
        Returns number of files deleted.
        """
        import glob
        from datetime import timedelta
        
        cutoff = datetime.now() - timedelta(days=keep_days)
        deleted = 0
        
        for filepath in glob.glob(os.path.join(CAPTURES_DIR, "capture_*.jpg")):
            try:
                # Extract timestamp from filename
                filename = os.path.basename(filepath)
                date_str = filename.replace("capture_", "").split("_")[0]
                file_date = datetime.strptime(date_str, "%Y%m%d")
                
                if file_date < cutoff:
                    os.remove(filepath)
                    deleted += 1
            except (ValueError, OSError) as e:
                logger.warning(f"Failed to process {filepath}: {e}")
        
        if deleted > 0:
            logger.info(f"Cleaned up {deleted} old capture files")
        
        return deleted


# Global camera instance
_camera_instance: Optional[TriggeredCameraCapture] = None


def init_camera(
    camera_index: int = CAMERA_INDEX,
    frame_width: int = FRAME_WIDTH,
    frame_height: int = FRAME_HEIGHT
) -> TriggeredCameraCapture:
    """Initialize the global camera instance."""
    global _camera_instance
    _camera_instance = TriggeredCameraCapture(
        camera_index=camera_index,
        frame_width=frame_width,
        frame_height=frame_height
    )
    return _camera_instance


def get_camera() -> TriggeredCameraCapture:
    """Get the global camera instance."""
    global _camera_instance
    if _camera_instance is None:
        _camera_instance = TriggeredCameraCapture()
    return _camera_instance


def capture_image(save_to_disk: bool = True, tyre_id: Optional[str] = None) -> CaptureResult:
    """Convenience function to capture an image."""
    return get_camera().capture(save_to_disk=save_to_disk, tyre_id=tyre_id)
