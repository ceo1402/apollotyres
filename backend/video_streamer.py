"""
Apollo Tyres Vision System - Adaptive Video Streaming Module
============================================================

Provides efficient video streaming with:
- Adaptive JPEG quality based on bandwidth
- Resolution scaling
- Frame rate control
- Bandwidth estimation
"""

import cv2
import time
import numpy as np
from typing import Optional, Dict, Any, Generator, Tuple
from dataclasses import dataclass, field
from collections import deque
from threading import Lock
from enum import Enum

from logger import setup_logger

logger = setup_logger("apollo.video")


class Resolution(Enum):
    """Available video resolutions"""
    P480 = (640, 480)
    P720 = (1280, 720)
    P1080 = (1920, 1080)
    
    @classmethod
    def from_string(cls, s: str) -> "Resolution":
        mapping = {
            "480p": cls.P480,
            "720p": cls.P720,
            "1080p": cls.P1080
        }
        return mapping.get(s.lower(), cls.P720)


@dataclass
class StreamSettings:
    """Video stream settings"""
    quality: int = 80  # JPEG quality 1-100
    target_fps: int = 15
    resolution: Resolution = Resolution.P720
    adaptive_quality: bool = True
    min_quality: int = 30
    max_quality: int = 95
    target_frame_size_kb: int = 50  # Target frame size for quality adjustment


@dataclass
class ClientStats:
    """Per-client streaming statistics"""
    client_id: str
    frames_sent: int = 0
    bytes_sent: int = 0
    start_time: float = field(default_factory=time.time)
    frame_times: deque = field(default_factory=lambda: deque(maxlen=30))
    frame_sizes: deque = field(default_factory=lambda: deque(maxlen=30))
    current_quality: int = 80
    current_fps: int = 15
    
    @property
    def avg_fps(self) -> float:
        if len(self.frame_times) < 2:
            return 0
        time_span = self.frame_times[-1] - self.frame_times[0]
        if time_span <= 0:
            return 0
        return (len(self.frame_times) - 1) / time_span
    
    @property
    def avg_frame_size_kb(self) -> float:
        if not self.frame_sizes:
            return 0
        return sum(self.frame_sizes) / len(self.frame_sizes) / 1024
    
    @property
    def bandwidth_kbps(self) -> float:
        return self.avg_fps * self.avg_frame_size_kb * 8


class AdaptiveVideoStreamer:
    """
    Adaptive video streaming with quality and resolution control.
    Adjusts stream quality based on estimated bandwidth.
    """
    
    def __init__(self, settings: Optional[StreamSettings] = None):
        self.settings = settings or StreamSettings()
        self.clients: Dict[str, ClientStats] = {}
        self._lock = Lock()
        self._last_frame: Optional[np.ndarray] = None
        self._last_frame_time: float = 0
    
    def register_client(self, client_id: str) -> ClientStats:
        """Register a new streaming client"""
        with self._lock:
            if client_id not in self.clients:
                self.clients[client_id] = ClientStats(
                    client_id=client_id,
                    current_quality=self.settings.quality,
                    current_fps=self.settings.target_fps
                )
                logger.info(f"Registered streaming client: {client_id}")
            return self.clients[client_id]
    
    def unregister_client(self, client_id: str):
        """Unregister a streaming client"""
        with self._lock:
            if client_id in self.clients:
                stats = self.clients.pop(client_id)
                logger.info(
                    f"Unregistered client {client_id}: "
                    f"{stats.frames_sent} frames, {stats.bytes_sent/1024:.1f}KB total"
                )
    
    def update_frame(self, frame: np.ndarray):
        """Update the latest frame"""
        self._last_frame = frame
        self._last_frame_time = time.time()
    
    def encode_frame(
        self, 
        frame: np.ndarray, 
        quality: int, 
        resolution: Optional[Resolution] = None
    ) -> Tuple[bytes, int]:
        """
        Encode frame to JPEG with specified quality and resolution.
        
        Returns:
            Tuple of (jpeg_bytes, original_frame_size)
        """
        original_size = frame.shape[0] * frame.shape[1] * frame.shape[2]
        
        # Resize if needed
        if resolution and resolution != Resolution.P1080:
            target_w, target_h = resolution.value
            current_h, current_w = frame.shape[:2]
            
            if current_w != target_w or current_h != target_h:
                frame = cv2.resize(frame, (target_w, target_h), interpolation=cv2.INTER_AREA)
        
        # Encode to JPEG
        encode_params = [cv2.IMWRITE_JPEG_QUALITY, quality]
        _, jpeg = cv2.imencode('.jpg', frame, encode_params)
        
        return jpeg.tobytes(), original_size
    
    def _adjust_quality(self, client: ClientStats) -> int:
        """Adjust quality based on frame sizes"""
        if not self.settings.adaptive_quality:
            return client.current_quality
        
        if len(client.frame_sizes) < 5:
            return client.current_quality
        
        avg_size_kb = client.avg_frame_size_kb
        target_kb = self.settings.target_frame_size_kb
        
        # Adjust quality based on frame size
        if avg_size_kb > target_kb * 1.5:
            # Frames too large, reduce quality
            new_quality = max(
                self.settings.min_quality,
                client.current_quality - 5
            )
        elif avg_size_kb < target_kb * 0.5:
            # Frames too small, increase quality
            new_quality = min(
                self.settings.max_quality,
                client.current_quality + 3
            )
        else:
            new_quality = client.current_quality
        
        if new_quality != client.current_quality:
            logger.debug(
                f"Client {client.client_id}: quality {client.current_quality} -> {new_quality} "
                f"(avg frame: {avg_size_kb:.1f}KB)"
            )
            client.current_quality = new_quality
        
        return new_quality
    
    def generate_stream(
        self, 
        client_id: str,
        get_frame_func: callable
    ) -> Generator[bytes, None, None]:
        """
        Generate MJPEG stream for a client.
        
        Args:
            client_id: Unique client identifier
            get_frame_func: Callable that returns current frame
        
        Yields:
            MJPEG frame data
        """
        client = self.register_client(client_id)
        frame_interval = 1.0 / self.settings.target_fps
        last_frame_time = 0
        
        try:
            while True:
                current_time = time.time()
                
                # Rate limiting
                if current_time - last_frame_time < frame_interval:
                    time.sleep(0.01)
                    continue
                
                # Get frame
                frame = get_frame_func()
                if frame is None:
                    time.sleep(0.1)
                    continue
                
                # Adjust quality adaptively
                quality = self._adjust_quality(client)
                
                # Encode frame
                jpeg_bytes, _ = self.encode_frame(
                    frame, 
                    quality, 
                    self.settings.resolution
                )
                
                # Update stats
                client.frames_sent += 1
                client.bytes_sent += len(jpeg_bytes)
                client.frame_times.append(current_time)
                client.frame_sizes.append(len(jpeg_bytes))
                
                last_frame_time = current_time
                
                # Yield MJPEG frame
                yield (
                    b'--frame\r\n'
                    b'Content-Type: image/jpeg\r\n'
                    b'Content-Length: ' + str(len(jpeg_bytes)).encode() + b'\r\n'
                    b'\r\n' + jpeg_bytes + b'\r\n'
                )
                
        finally:
            self.unregister_client(client_id)
    
    def get_single_frame(
        self, 
        frame: np.ndarray,
        quality: Optional[int] = None,
        resolution: Optional[str] = None
    ) -> bytes:
        """
        Get a single encoded frame.
        
        Args:
            frame: Input frame
            quality: JPEG quality (uses default if None)
            resolution: Resolution string (480p, 720p, 1080p)
        
        Returns:
            JPEG encoded bytes
        """
        q = quality if quality is not None else self.settings.quality
        res = Resolution.from_string(resolution) if resolution else self.settings.resolution
        
        jpeg_bytes, _ = self.encode_frame(frame, q, res)
        return jpeg_bytes
    
    def get_stream_stats(self) -> Dict[str, Any]:
        """Get statistics for all active streams"""
        with self._lock:
            stats = {
                "active_clients": len(self.clients),
                "settings": {
                    "quality": self.settings.quality,
                    "target_fps": self.settings.target_fps,
                    "resolution": f"{self.settings.resolution.value[0]}x{self.settings.resolution.value[1]}",
                    "adaptive_quality": self.settings.adaptive_quality
                },
                "clients": {}
            }
            
            for client_id, client in self.clients.items():
                stats["clients"][client_id] = {
                    "frames_sent": client.frames_sent,
                    "bytes_sent_kb": client.bytes_sent / 1024,
                    "avg_fps": round(client.avg_fps, 1),
                    "avg_frame_size_kb": round(client.avg_frame_size_kb, 1),
                    "bandwidth_kbps": round(client.bandwidth_kbps, 1),
                    "current_quality": client.current_quality,
                    "uptime_seconds": round(time.time() - client.start_time, 1)
                }
            
            return stats
    
    def update_settings(
        self,
        quality: Optional[int] = None,
        target_fps: Optional[int] = None,
        resolution: Optional[str] = None,
        adaptive_quality: Optional[bool] = None
    ):
        """Update stream settings"""
        if quality is not None:
            self.settings.quality = max(1, min(100, quality))
        if target_fps is not None:
            self.settings.target_fps = max(1, min(60, target_fps))
        if resolution is not None:
            self.settings.resolution = Resolution.from_string(resolution)
        if adaptive_quality is not None:
            self.settings.adaptive_quality = adaptive_quality
        
        logger.info(f"Updated stream settings: {self.settings}")


# Global streamer instance
_video_streamer: Optional[AdaptiveVideoStreamer] = None


def init_video_streamer(settings: Optional[StreamSettings] = None) -> AdaptiveVideoStreamer:
    """Initialize the global video streamer"""
    global _video_streamer
    _video_streamer = AdaptiveVideoStreamer(settings)
    logger.info("Video streamer initialized")
    return _video_streamer


def get_video_streamer() -> AdaptiveVideoStreamer:
    """Get the global video streamer instance"""
    global _video_streamer
    if _video_streamer is None:
        _video_streamer = AdaptiveVideoStreamer()
    return _video_streamer
