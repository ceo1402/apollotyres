"""
Allen Bradley CompactLogix 5380 PLC Communication Module
========================================================

This module handles all communication with the Allen Bradley CompactLogix 5380 PLC
using Ethernet/IP (CIP Protocol) via pycomm3 library.

PLC Engineer Configuration Requirements:
-----------------------------------------
The PLC must expose the following tags over Ethernet/IP:

INPUT TAGS (PLC → RPI5 IoT System):
-----------------------------------
Tag Name                         Type        Description
------------------------------------------------------------------------
VisionSystem_TyreID              STRING[32]  Current tyre identifier/SKU
VisionSystem_SolidYellow         BOOL        Solid yellow mark required
VisionSystem_SolidRed            BOOL        Solid red mark required
VisionSystem_DonutYellow         BOOL        Donut yellow mark required
VisionSystem_DonutRed            BOOL        Donut red mark required
VisionSystem_MarkingDone         BOOL        Level-based, edge detected in Vision
VisionSystem_Channel             INT         Channel/Line identifier
VisionSystem_MarkAngle           REAL        Marking angle in degrees
VisionSystem_MarkTime            INT         Mark time in milliseconds

OUTPUT TAGS (RPI5 IoT System → PLC):
------------------------------------
Tag Name                         Type        Description
------------------------------------------------------------------------
VisionSystem_Ready               BOOL        System is ready to receive instructions
VisionSystem_Busy                BOOL        System is currently processing
VisionSystem_Result              INT         0=Pending, 1=Accept, 2=Reject
VisionSystem_ErrorCode           INT         Error code (0=No error)
VisionSystem_Heartbeat           BOOL        Toggle every 1 second
VisionSystem_MarksDetected       INT         Total marks detected by camera
VisionSystem_QualityScore        REAL        Overall quality score (0-100)

Connection Settings:
--------------------
- Protocol: Ethernet/IP (CIP)
- Port: 44818 (default)
- Slot: 0 (default for CompactLogix)
- Connection: Forward Open (explicit messaging)

Usage:
------
1. Configure PLC_IP_ADDRESS environment variable or use default
2. Create tags in CompactLogix with exact names as specified above
3. Ensure network connectivity between RPI5 and PLC
4. The system will auto-connect and poll for trigger signals
"""

import os
import time
import logging
import sqlite3
import json
from threading import Thread, Lock, Event
from typing import Optional, Dict, Any, Callable
from dataclasses import dataclass, asdict
from datetime import datetime
from enum import IntEnum

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# PLC Configuration
PLC_IP_ADDRESS = os.environ.get('PLC_IP_ADDRESS', '192.168.1.100')
PLC_SLOT = int(os.environ.get('PLC_SLOT', '0'))
PLC_POLL_INTERVAL_MS = int(os.environ.get('PLC_POLL_INTERVAL_MS', '100'))

# Database path
DATABASE_PATH = os.path.join(os.path.dirname(__file__), "apollo.db")


class InspectionResult(IntEnum):
    """Inspection result codes sent to PLC"""
    PENDING = 0
    ACCEPT = 1
    REJECT = 2


class ErrorCode(IntEnum):
    """Error codes sent to PLC"""
    NO_ERROR = 0
    CAMERA_ERROR = 1
    CALIBRATION_ERROR = 2
    ANALYSIS_ERROR = 3
    COMMUNICATION_ERROR = 4
    TIMEOUT_ERROR = 5


@dataclass
class PLCMarkingInstruction:
    """Marking instruction received from PLC"""
    tyre_id: str
    solid_yellow: bool  # Changed to BOOL per Allen Bradley spec
    solid_red: bool     # Changed to BOOL per Allen Bradley spec
    donut_yellow: bool  # Changed to BOOL per Allen Bradley spec
    donut_red: bool     # Changed to BOOL per Allen Bradley spec
    channel: int        # Added: Channel/Line identifier
    mark_angle: float   # Added: Marking angle in degrees
    mark_time: int      # Added: Mark time in milliseconds
    timestamp: str
    
    @property
    def total_marks(self) -> int:
        return sum([
            1 if self.solid_yellow else 0,
            1 if self.solid_red else 0,
            1 if self.donut_yellow else 0,
            1 if self.donut_red else 0
        ])
    
    @property
    def expected_counts(self) -> Dict[str, int]:
        return {
            'solid_yellow': 1 if self.solid_yellow else 0,
            'solid_red': 1 if self.solid_red else 0,
            'donut_yellow': 1 if self.donut_yellow else 0,
            'donut_red': 1 if self.donut_red else 0
        }
    
    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class PLCOutputState:
    """Current state of output tags to PLC"""
    ready: bool = False
    busy: bool = False
    result: int = 0  # InspectionResult
    error_code: int = 0  # ErrorCode
    heartbeat: bool = False
    marks_detected: int = 0
    quality_score: float = 0.0


class PLCTagDefinitions:
    """
    PLC Tag name definitions for Allen Bradley CompactLogix 5380
    These are the exact tag names that must be created in the PLC program
    """
    # Input tags (PLC → IoT System)
    TYRE_ID = "VisionSystem_TyreID"              # STRING[32]
    SOLID_YELLOW = "VisionSystem_SolidYellow"    # BOOL
    SOLID_RED = "VisionSystem_SolidRed"          # BOOL
    DONUT_YELLOW = "VisionSystem_DonutYellow"    # BOOL
    DONUT_RED = "VisionSystem_DonutRed"          # BOOL
    MARKING_DONE = "VisionSystem_MarkingDone"    # BOOL (level-based, edge detected)
    CHANNEL = "VisionSystem_Channel"             # INT
    MARK_ANGLE = "VisionSystem_MarkAngle"        # REAL
    MARK_TIME = "VisionSystem_MarkTime"          # INT
    SYSTEM_RESET = "VisionSystem_SystemReset"    # BOOL (reset signal from PLC)
    
    # Output tags (IoT System → PLC)
    READY = "VisionSystem_Ready"                 # BOOL
    BUSY = "VisionSystem_Busy"                   # BOOL
    RESULT = "VisionSystem_Result"               # INT (0=Pending, 1=Accept, 2=Reject)
    ERROR_CODE = "VisionSystem_ErrorCode"        # INT
    HEARTBEAT = "VisionSystem_Heartbeat"         # BOOL (toggle every 1 second)
    MARKS_DETECTED = "VisionSystem_MarksDetected"  # INT
    QUALITY_SCORE = "VisionSystem_QualityScore"  # REAL
    
    @classmethod
    def get_all_input_tags(cls) -> list:
        """Get list of all input tag names for batch reading"""
        return [
            cls.TYRE_ID,
            cls.SOLID_YELLOW,
            cls.SOLID_RED,
            cls.DONUT_YELLOW,
            cls.DONUT_RED,
            cls.MARKING_DONE,
            cls.CHANNEL,
            cls.MARK_ANGLE,
            cls.MARK_TIME,
            cls.SYSTEM_RESET
        ]
    
    @classmethod
    def get_all_output_tags(cls) -> list:
        """Get list of all output tag names for batch writing"""
        return [
            cls.READY,
            cls.BUSY,
            cls.RESULT,
            cls.ERROR_CODE,
            cls.HEARTBEAT,
            cls.MARKS_DETECTED,
            cls.QUALITY_SCORE
        ]
    
    @classmethod
    def get_input_tag_types(cls) -> Dict[str, str]:
        """Get tag names with their data types for documentation"""
        return {
            cls.TYRE_ID: "STRING[32]",
            cls.SOLID_YELLOW: "BOOL",
            cls.SOLID_RED: "BOOL",
            cls.DONUT_YELLOW: "BOOL",
            cls.DONUT_RED: "BOOL",
            cls.MARKING_DONE: "BOOL",
            cls.CHANNEL: "INT",
            cls.MARK_ANGLE: "REAL",
            cls.MARK_TIME: "INT",
            cls.SYSTEM_RESET: "BOOL"
        }
    
    @classmethod
    def get_output_tag_types(cls) -> Dict[str, str]:
        """Get output tag names with their data types for documentation"""
        return {
            cls.READY: "BOOL",
            cls.BUSY: "BOOL",
            cls.RESULT: "INT",
            cls.ERROR_CODE: "INT",
            cls.HEARTBEAT: "BOOL",
            cls.MARKS_DETECTED: "INT",
            cls.QUALITY_SCORE: "REAL"
        }


class PLCCommunicator:
    """
    Handles real-time communication with Allen Bradley CompactLogix 5380 PLC
    Uses pycomm3 library for Ethernet/IP (CIP) protocol communication
    """
    
    def __init__(
        self,
        ip_address: str = PLC_IP_ADDRESS,
        slot: int = PLC_SLOT,
        on_marking_done: Optional[Callable[[PLCMarkingInstruction], None]] = None
    ):
        self.ip_address = ip_address
        self.slot = slot
        self.on_marking_done = on_marking_done
        
        # Connection state
        self._connected = False
        self._plc = None
        self._lock = Lock()
        
        # Polling thread
        self._polling_thread: Optional[Thread] = None
        self._stop_event = Event()
        self._poll_interval = PLC_POLL_INTERVAL_MS / 1000.0  # Convert to seconds
        
        # State tracking
        self._output_state = PLCOutputState()
        self._last_trigger_state = False
        self._last_marking_done_state = False
        self._heartbeat_counter = 0
        
        # Current instruction being processed
        self._current_instruction: Optional[PLCMarkingInstruction] = None
        
        # Simulation mode flag (when PLC not connected)
        self._simulation_mode = False
        
    @property
    def is_connected(self) -> bool:
        return self._connected
    
    @property
    def is_simulation_mode(self) -> bool:
        return self._simulation_mode
    
    @property
    def current_instruction(self) -> Optional[PLCMarkingInstruction]:
        return self._current_instruction
    
    def connect(self) -> bool:
        """
        Establish connection to PLC using pycomm3
        Returns True if connected, False if failed (will use simulation mode)
        """
        try:
            from pycomm3 import LogixDriver
            
            logger.info(f"Connecting to PLC at {self.ip_address}, slot {self.slot}...")
            
            self._plc = LogixDriver(self.ip_address, slot=self.slot)
            self._plc.open()
            
            # Verify connection by reading a tag
            result = self._plc.read(PLCTagDefinitions.READY)
            if result.error:
                raise Exception(f"Failed to read tag: {result.error}")
            
            self._connected = True
            self._simulation_mode = False
            logger.info("Successfully connected to PLC")
            
            # Set initial ready state
            self._set_ready(True)
            
            self._log_plc_event("connect", "Connected to PLC", {"ip": self.ip_address})
            return True
            
        except ImportError:
            logger.warning("pycomm3 not installed. Running in simulation mode.")
            self._simulation_mode = True
            self._connected = False
            return False
            
        except Exception as e:
            logger.warning(f"Failed to connect to PLC: {e}. Running in simulation mode.")
            self._simulation_mode = True
            self._connected = False
            self._log_plc_event("connect_error", str(e), {"ip": self.ip_address})
            return False
    
    def disconnect(self):
        """Disconnect from PLC"""
        self._stop_polling()
        
        with self._lock:
            if self._plc:
                try:
                    # Set system as not ready before disconnecting
                    self._set_ready(False)
                    self._plc.close()
                except Exception as e:
                    logger.error(f"Error closing PLC connection: {e}")
                finally:
                    self._plc = None
                    self._connected = False
        
        logger.info("Disconnected from PLC")
        self._log_plc_event("disconnect", "Disconnected from PLC", {})
    
    def start_polling(self):
        """Start background polling thread"""
        if self._polling_thread and self._polling_thread.is_alive():
            logger.warning("Polling thread already running")
            return
        
        self._stop_event.clear()
        self._polling_thread = Thread(target=self._polling_loop, daemon=True)
        self._polling_thread.start()
        logger.info("Started PLC polling thread")
    
    def _stop_polling(self):
        """Stop background polling thread"""
        self._stop_event.set()
        if self._polling_thread:
            self._polling_thread.join(timeout=2.0)
            self._polling_thread = None
        logger.info("Stopped PLC polling thread")
    
    def _polling_loop(self):
        """Main polling loop - runs in background thread"""
        heartbeat_interval = 1.0  # 1 second heartbeat
        last_heartbeat = time.time()
        
        while not self._stop_event.is_set():
            try:
                # Update heartbeat
                current_time = time.time()
                if current_time - last_heartbeat >= heartbeat_interval:
                    self._toggle_heartbeat()
                    last_heartbeat = current_time
                
                if self._connected and self._plc:
                    self._poll_plc_tags()
                elif self._simulation_mode:
                    # In simulation mode, just maintain heartbeat
                    pass
                
            except Exception as e:
                logger.error(f"Error in polling loop: {e}")
                self._log_plc_event("poll_error", str(e), {})
                
                # Try to reconnect
                if not self._simulation_mode:
                    self._connected = False
                    time.sleep(5)  # Wait before reconnect attempt
                    self.connect()
            
            time.sleep(self._poll_interval)
    
    def _poll_plc_tags(self):
        """Poll all input tags from PLC"""
        with self._lock:
            if not self._plc:
                return
            
            try:
                # Read all input tags in one batch for efficiency
                tags_to_read = PLCTagDefinitions.get_all_input_tags()
                results = self._plc.read(*tags_to_read)
                
                # Parse results into a dict
                tag_values = {}
                for result in results:
                    if not result.error:
                        tag_values[result.tag] = result.value
                    else:
                        logger.warning(f"Error reading tag {result.tag}: {result.error}")
                
                # Check for marking done trigger (rising edge)
                marking_done = tag_values.get(PLCTagDefinitions.MARKING_DONE, False)
                if marking_done and not self._last_marking_done_state:
                    self._handle_marking_done_trigger(tag_values)
                self._last_marking_done_state = marking_done
                
                # Check for system reset
                system_reset = tag_values.get(PLCTagDefinitions.SYSTEM_RESET, False)
                if system_reset:
                    self._handle_system_reset()
                
            except Exception as e:
                logger.error(f"Error polling PLC tags: {e}")
                raise
    
    def _handle_marking_done_trigger(self, tag_values: Dict[str, Any]):
        """Handle rising edge of MarkingDone signal from PLC"""
        logger.info("Received MarkingDone trigger from PLC")
        
        # Extract instruction data with new BOOL-based mark flags
        instruction = PLCMarkingInstruction(
            tyre_id=str(tag_values.get(PLCTagDefinitions.TYRE_ID, f"TYRE-{int(time.time())}")),
            solid_yellow=bool(tag_values.get(PLCTagDefinitions.SOLID_YELLOW, False)),
            solid_red=bool(tag_values.get(PLCTagDefinitions.SOLID_RED, False)),
            donut_yellow=bool(tag_values.get(PLCTagDefinitions.DONUT_YELLOW, False)),
            donut_red=bool(tag_values.get(PLCTagDefinitions.DONUT_RED, False)),
            channel=int(tag_values.get(PLCTagDefinitions.CHANNEL, 0)),
            mark_angle=float(tag_values.get(PLCTagDefinitions.MARK_ANGLE, 0.0)),
            mark_time=int(tag_values.get(PLCTagDefinitions.MARK_TIME, 0)),
            timestamp=datetime.now().isoformat()
        )
        
        self._current_instruction = instruction
        
        # Set busy state
        self._set_busy(True)
        self._set_result(InspectionResult.PENDING)
        
        # Log the instruction
        self._log_plc_event("marking_done", "Received marking instruction", instruction.to_dict())
        
        # Call callback if registered
        if self.on_marking_done:
            try:
                self.on_marking_done(instruction)
            except Exception as e:
                logger.error(f"Error in marking_done callback: {e}")
                self._set_error(ErrorCode.ANALYSIS_ERROR)
    
    def _handle_system_reset(self):
        """Handle system reset signal from PLC"""
        logger.info("Received system reset from PLC")
        
        self._current_instruction = None
        self._set_busy(False)
        self._set_result(InspectionResult.PENDING)
        self._set_error(ErrorCode.NO_ERROR)
        self._output_state.marks_detected = 0
        self._output_state.quality_score = 0.0
        
        self._log_plc_event("reset", "System reset received", {})
    
    def _toggle_heartbeat(self):
        """Toggle heartbeat signal"""
        self._output_state.heartbeat = not self._output_state.heartbeat
        self._write_tag(PLCTagDefinitions.HEARTBEAT, self._output_state.heartbeat)
    
    def _set_ready(self, ready: bool):
        """Set ready state"""
        self._output_state.ready = ready
        self._write_tag(PLCTagDefinitions.READY, ready)
    
    def _set_busy(self, busy: bool):
        """Set busy state"""
        self._output_state.busy = busy
        self._write_tag(PLCTagDefinitions.BUSY, busy)
    
    def _set_result(self, result: InspectionResult):
        """Set inspection result"""
        self._output_state.result = result.value
        self._write_tag(PLCTagDefinitions.RESULT, result.value)
    
    def _set_error(self, error: ErrorCode):
        """Set error code"""
        self._output_state.error_code = error.value
        self._write_tag(PLCTagDefinitions.ERROR_CODE, error.value)
    
    def _write_tag(self, tag_name: str, value: Any):
        """Write a single tag to PLC"""
        if not self._connected or not self._plc:
            return
        
        try:
            with self._lock:
                result = self._plc.write((tag_name, value))
                if result.error:
                    logger.warning(f"Error writing tag {tag_name}: {result.error}")
        except Exception as e:
            logger.error(f"Exception writing tag {tag_name}: {e}")
    
    def send_inspection_result(
        self,
        result: InspectionResult,
        marks_detected: int = 0,
        quality_score: float = 0.0,
        error_code: ErrorCode = ErrorCode.NO_ERROR
    ):
        """
        Send inspection result back to PLC
        This is called after CV analysis is complete
        """
        logger.info(f"Sending inspection result to PLC: {result.name}, marks={marks_detected}, quality={quality_score:.1f}")
        
        # Update output state
        self._output_state.result = result.value
        self._output_state.marks_detected = marks_detected
        self._output_state.quality_score = quality_score
        self._output_state.error_code = error_code.value
        self._output_state.busy = False
        
        # Write all output tags
        if self._connected and self._plc:
            with self._lock:
                try:
                    writes = [
                        (PLCTagDefinitions.RESULT, result.value),
                        (PLCTagDefinitions.MARKS_DETECTED, marks_detected),
                        (PLCTagDefinitions.QUALITY_SCORE, quality_score),
                        (PLCTagDefinitions.ERROR_CODE, error_code.value),
                        (PLCTagDefinitions.BUSY, False)
                    ]
                    results = self._plc.write(*writes)
                    
                    for r in results:
                        if r.error:
                            logger.warning(f"Error writing tag {r.tag}: {r.error}")
                            
                except Exception as e:
                    logger.error(f"Error sending result to PLC: {e}")
        
        # Log the event
        self._log_plc_event(
            "result_sent",
            f"Inspection result: {result.name}",
            {
                "result": result.name,
                "marks_detected": marks_detected,
                "quality_score": quality_score,
                "error_code": error_code.name
            }
        )
        
        # Clear current instruction
        self._current_instruction = None
    
    def get_status(self) -> Dict[str, Any]:
        """Get current PLC communication status"""
        return {
            "connected": self._connected,
            "simulation_mode": self._simulation_mode,
            "ip_address": self.ip_address,
            "slot": self.slot,
            "output_state": {
                "ready": self._output_state.ready,
                "busy": self._output_state.busy,
                "result": self._output_state.result,
                "error_code": self._output_state.error_code,
                "heartbeat": self._output_state.heartbeat,
                "marks_detected": self._output_state.marks_detected,
                "quality_score": self._output_state.quality_score
            },
            "current_instruction": self._current_instruction.to_dict() if self._current_instruction else None
        }
    
    def _log_plc_event(self, event_type: str, message: str, data: Dict[str, Any]):
        """Log PLC communication event to database"""
        try:
            conn = sqlite3.connect(DATABASE_PATH)
            cursor = conn.cursor()
            cursor.execute("""
                INSERT INTO plc_logs (direction, message_type, payload, success)
                VALUES (?, ?, ?, ?)
            """, (
                "in" if event_type in ["marking_done", "reset", "connect"] else "out",
                event_type,
                json.dumps(data),
                1
            ))
            conn.commit()
            conn.close()
        except Exception as e:
            logger.error(f"Error logging PLC event: {e}")
    
    # Simulation mode methods
    def simulate_marking_done(
        self,
        tyre_id: str = None,
        solid_yellow: bool = False,
        solid_red: bool = False,
        donut_yellow: bool = False,
        donut_red: bool = False,
        channel: int = 1,
        mark_angle: float = 0.0,
        mark_time: int = 100
    ) -> PLCMarkingInstruction:
        """
        Simulate a marking done trigger (for testing without PLC)
        Returns the generated instruction
        """
        if tyre_id is None:
            tyre_id = f"TYRE-{int(time.time())}"
        
        instruction = PLCMarkingInstruction(
            tyre_id=tyre_id,
            solid_yellow=solid_yellow,
            solid_red=solid_red,
            donut_yellow=donut_yellow,
            donut_red=donut_red,
            channel=channel,
            mark_angle=mark_angle,
            mark_time=mark_time,
            timestamp=datetime.now().isoformat()
        )
        
        self._current_instruction = instruction
        self._output_state.busy = True
        self._output_state.result = InspectionResult.PENDING.value
        
        logger.info(f"Simulated marking done: {instruction}")
        self._log_plc_event("marking_done_simulated", "Simulated marking instruction", instruction.to_dict())
        
        # Call callback if registered
        if self.on_marking_done:
            try:
                self.on_marking_done(instruction)
            except Exception as e:
                logger.error(f"Error in marking_done callback: {e}")
        
        return instruction


# Singleton instance for global access
_plc_instance: Optional[PLCCommunicator] = None


def get_plc_controller() -> PLCCommunicator:
    """Get or create the global PLC controller instance"""
    global _plc_instance
    if _plc_instance is None:
        _plc_instance = PLCCommunicator()
    return _plc_instance


def init_plc_controller(
    ip_address: str = PLC_IP_ADDRESS,
    slot: int = PLC_SLOT,
    on_marking_done: Optional[Callable[[PLCMarkingInstruction], None]] = None
) -> PLCCommunicator:
    """Initialize and connect the PLC controller"""
    global _plc_instance
    
    _plc_instance = PLCCommunicator(
        ip_address=ip_address,
        slot=slot,
        on_marking_done=on_marking_done
    )
    
    _plc_instance.connect()
    _plc_instance.start_polling()
    
    return _plc_instance


def shutdown_plc_controller():
    """Shutdown the PLC controller"""
    global _plc_instance
    if _plc_instance:
        _plc_instance.disconnect()
        _plc_instance = None


# ============================================
# PLC TAG CONFIGURATION DOCUMENTATION
# ============================================
"""
=============================================================================
ALLEN BRADLEY COMPACTLOGIX 5380 - TAG CONFIGURATION GUIDE
=============================================================================

This document provides the exact tag configuration required for integration
with the Apollo Tyres Vision System running on Raspberry Pi 5.

NETWORK CONFIGURATION:
----------------------
- PLC IP Address: Configure in PLC or set PLC_IP_ADDRESS environment variable
- Default: 192.168.1.100
- Port: 44818 (Ethernet/IP default)
- Protocol: CIP over Ethernet/IP

TAGS TO CREATE IN STUDIO 5000:
-----------------------------

1. INPUT TAGS (PLC → Vision System):
   These tags are written by the PLC program and read by the Vision System.

   VisionSystem_TyreID            STRING[32]
   - Current tyre serial number or SKU identifier
   - Set before setting MarkingDone

   VisionSystem_SolidYellow       BOOL
   - TRUE if solid yellow mark is to be stamped

   VisionSystem_SolidRed          BOOL
   - TRUE if solid red mark is to be stamped

   VisionSystem_DonutYellow       BOOL
   - TRUE if donut/ring yellow mark is to be stamped

   VisionSystem_DonutRed          BOOL
   - TRUE if donut/ring red mark is to be stamped

   VisionSystem_MarkingDone       BOOL
   - Level-based signal, edge detected by Vision System
   - Set to 1 after robotic arm completes marking
   - Vision system detects rising edge and starts inspection
   - Reset to 0 after Vision System sets Busy=1

   VisionSystem_Channel           INT
   - Channel/Line identifier (1-10)
   - Used to identify production line

   VisionSystem_MarkAngle         REAL
   - Marking angle in degrees (0-360)
   - Indicates angular position of mark on tyre

   VisionSystem_MarkTime          INT
   - Mark time in milliseconds
   - Time taken for robotic arm to complete marking

2. OUTPUT TAGS (Vision System → PLC):
   These tags are written by the Vision System and read by the PLC program.

   VisionSystem_Ready             BOOL
   - 1 = Vision system is ready to receive instructions
   - 0 = Vision system is not ready (initializing or error)

   VisionSystem_Busy              BOOL
   - 1 = Vision system is currently processing
   - 0 = Vision system is idle, result is valid

   VisionSystem_Result            INT
   - 0 = Pending (processing or no result)
   - 1 = ACCEPT (tyre passes inspection)
   - 2 = REJECT (tyre fails inspection - STOP CONVEYOR)

   VisionSystem_ErrorCode         INT
   - 0 = No error
   - 1 = Camera error
   - 2 = Calibration error
   - 3 = Analysis error
   - 4 = Communication error
   - 5 = Timeout error

   VisionSystem_Heartbeat         BOOL
   - Toggles every 1 second
   - Use to detect communication loss
   - If no toggle in 3 seconds, communication is lost

   VisionSystem_MarksDetected     INT
   - Total number of paint marks detected by camera

   VisionSystem_QualityScore      REAL
   - Overall quality score (0.0 - 100.0)
   - Higher is better

LADDER LOGIC EXAMPLE:
--------------------

// Rung 1: Check vision system ready before starting marking
XIC  VisionSystem_Ready
XIO  VisionSystem_Busy
OTE  StartMarkingAllowed

// Rung 2: After marking complete, trigger vision inspection
AFI  (After marking sequence complete)
OTE  VisionSystem_MarkingDone

// Rung 4: Check inspection result - ACCEPT
XIC  VisionSystem_MarkingDone
XIO  VisionSystem_Busy
EQU  VisionSystem_Result  1
OTE  TyreAccepted

// Rung 5: Check inspection result - REJECT (STOP CONVEYOR!)
XIC  VisionSystem_MarkingDone
XIO  VisionSystem_Busy
EQU  VisionSystem_Result  2
OTE  TyreRejected
OTE  ConveyorStop

// Rung 6: Heartbeat monitoring
TON  HeartbeatTimer  T4:0  3000ms
XIC  VisionSystem_Heartbeat
RES  T4:0
XIC  T4:0/DN
OTE  VisionSystemCommLoss

// Rung 7: Reset marking done after vision busy
XIC  VisionSystem_Busy
OTU  VisionSystem_MarkingDone

TIMING DIAGRAM:
--------------
PLC:      |--Set Marking Data--|--Set MarkingDone=1--|----Wait----|--Check Result--|
Vision:   |-------Idle---------|--Capture & Analyze--|--Send Res--|-----Idle-------|
Busy:     |__________|¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯|____________|
Result:   |____0_____|__________0___________|__1 or 2__|____________|

TROUBLESHOOTING:
---------------
1. No connection:
   - Verify network cable connection
   - Check IP address configuration
   - Ensure no firewall blocking port 44818
   - Verify PLC is in RUN mode

2. Tags not updating:
   - Verify tag names match exactly (case-sensitive)
   - Check tag data types match specification
   - Ensure tags have appropriate access permissions

3. Heartbeat not toggling:
   - Vision system may have crashed - check logs
   - Network connectivity issue
   - Restart vision system service

CONTACT:
--------
For support, contact Apollo Tyres BU4 Vision System Team
=============================================================================
"""


if __name__ == "__main__":
    # Test the PLC controller
    import argparse
    
    parser = argparse.ArgumentParser(description="PLC Controller Test")
    parser.add_argument("--ip", default=PLC_IP_ADDRESS, help="PLC IP address")
    parser.add_argument("--simulate", action="store_true", help="Run in simulation mode")
    args = parser.parse_args()
    
    def on_marking_done(instruction: PLCMarkingInstruction):
        print(f"\n=== MARKING DONE ===")
        print(f"Tyre ID: {instruction.tyre_id}")
        print(f"Marks: SY={instruction.solid_yellow}, SR={instruction.solid_red}, "
              f"DY={instruction.donut_yellow}, DR={instruction.donut_red}")
        print(f"Total: {instruction.total_marks}")
        
        # Simulate inspection result (in real system, this comes from CV analysis)
        import random
        result = InspectionResult.ACCEPT if random.random() > 0.2 else InspectionResult.REJECT
        marks_detected = instruction.total_marks if result == InspectionResult.ACCEPT else max(0, instruction.total_marks - 1)
        quality_score = random.uniform(85, 100) if result == InspectionResult.ACCEPT else random.uniform(50, 75)
        
        time.sleep(0.5)  # Simulate processing time
        
        plc = get_plc_controller()
        plc.send_inspection_result(result, marks_detected, quality_score)
        print(f"Result: {result.name}, Quality: {quality_score:.1f}")
    
    # Initialize controller
    plc = init_plc_controller(
        ip_address=args.ip,
        on_marking_done=on_marking_done
    )
    
    print(f"\nPLC Controller Status:")
    print(json.dumps(plc.get_status(), indent=2))
    
    if args.simulate or plc.is_simulation_mode:
        print("\n=== SIMULATION MODE ===")
        print("Simulating marking instructions...")
        
        for i in range(3):
            time.sleep(2)
            plc.simulate_marking_done(
                solid_yellow=random.randint(0, 2),
                solid_red=random.randint(0, 2),
                donut_yellow=random.randint(0, 1),
                donut_red=random.randint(0, 1)
            )
    else:
        print("\n=== CONNECTED TO PLC ===")
        print("Waiting for MarkingDone triggers from PLC...")
        print("Press Ctrl+C to exit")
        
        try:
            while True:
                time.sleep(1)
        except KeyboardInterrupt:
            pass
    
    shutdown_plc_controller()
    print("\nPLC Controller stopped")
