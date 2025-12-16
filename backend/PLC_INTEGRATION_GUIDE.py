"""
================================================================================
APOLLO TYRES VISION SYSTEM - PLC INTEGRATION DOCUMENTATION
================================================================================
For: Allen Bradley CompactLogix 5380
Protocol: Ethernet/IP (CIP)
Version: 2.0.0
Last Updated: December 2024

================================================================================
SYSTEM OVERVIEW
================================================================================

This document describes the communication protocol between the Apollo Tyres
Vision Inspection System (running on Raspberry Pi 5) and the Allen Bradley
CompactLogix 5380 PLC.

WORKFLOW:
---------
1. PLC sets marking specification tags (TyreID, SolidYellow, SolidRed, etc.)
2. Robotic arm completes stamping operation
3. PLC sets VisionSystem_MarkingDone = TRUE (rising edge triggers inspection)
4. Vision System captures SINGLE IMAGE (not video)
5. Vision System analyzes marks against PLC specification
6. Vision System sets VisionSystem_Result (1=Accept, 2=Reject)
7. PLC reads result and continues/pauses conveyor accordingly
8. Vision System resets VisionSystem_Result to 0 (Pending)

CRITICAL: The vision system captures ONE image per trigger, NOT continuous video.

================================================================================
NETWORK CONFIGURATION
================================================================================

Default Settings:
- Vision System IP: 192.168.1.200 (RPI5)
- PLC IP: 192.168.1.100 (configurable via PLC_IP_ADDRESS env var)
- Port: 44818 (Ethernet/IP default)
- Slot: 0 (default for CompactLogix integrated controller)

Firewall Requirements:
- TCP/UDP port 44818 must be open between PLC and RPI5
- TCP port 8000 for web dashboard (optional)

================================================================================
PLC TAG DEFINITIONS - CREATE THESE IN STUDIO 5000
================================================================================

------------------------------------------------------------------------------
INPUT TAGS (PLC → Vision System)
These tags are WRITTEN by PLC, READ by Vision System
------------------------------------------------------------------------------

Tag Name                        Data Type    Description
------------------------------------------------------------------------------
VisionSystem_TyreID             STRING[32]   Tyre SKU/identifier
                                             Set before MarkingDone trigger
                                             Example: "P215/65R16-APOLLO-001"

VisionSystem_SolidYellow        BOOL         TRUE = Solid yellow mark expected
                                             FALSE = No solid yellow mark

VisionSystem_SolidRed           BOOL         TRUE = Solid red mark expected
                                             FALSE = No solid red mark

VisionSystem_DonutYellow        BOOL         TRUE = Donut yellow mark expected
                                             FALSE = No donut yellow mark

VisionSystem_DonutRed           BOOL         TRUE = Donut red mark expected
                                             FALSE = No donut red mark

VisionSystem_NoMark             BOOL         TRUE = No marks expected (blank tyre)
                                             FALSE = Marks are expected
                                             Use for tyres that should have NO marks

VisionSystem_MarkingDone        BOOL         TRIGGER SIGNAL
                                             Set TRUE after robotic arm completes
                                             Vision detects RISING EDGE
                                             Reset to FALSE after VisionSystem_Busy=TRUE

VisionSystem_Channel            INT          Production line/channel number (1-10)
                                             Used for multi-line deployments

VisionSystem_MarkAngle          REAL         Angular position of marks in degrees
                                             0-360, used for rotational reference

VisionSystem_MarkTime           DINT         Timestamp when marking completed
                                             Unix timestamp (seconds since epoch)

VisionSystem_SystemReset        BOOL         Set TRUE to reset vision system
                                             Clears any pending inspection
                                             Auto-clears after acknowledgment


------------------------------------------------------------------------------
OUTPUT TAGS (Vision System → PLC)
These tags are WRITTEN by Vision System, READ by PLC
------------------------------------------------------------------------------

Tag Name                        Data Type    Description
------------------------------------------------------------------------------
VisionSystem_Ready              BOOL         TRUE = System ready for inspection
                                             FALSE = System initializing or error
                                             Check this before setting MarkingDone

VisionSystem_Busy               BOOL         TRUE = Currently processing inspection
                                             FALSE = Idle, result is valid
                                             *** WAIT FOR THIS TO BE FALSE ***

VisionSystem_Result             INT          Inspection result code:
                                             0 = Pending (processing or no result)
                                             1 = ACCEPT (tyre passed inspection)
                                             2 = REJECT (tyre failed - STOP LINE)

VisionSystem_Accept             BOOL         TRUE when Result=1 (convenience tag)
                                             Use for direct interlock if preferred

VisionSystem_Reject             BOOL         TRUE when Result=2 (convenience tag)
                                             *** TRIGGER CONVEYOR STOP ***

VisionSystem_ErrorCode          INT          Error codes:
                                             0 = No error
                                             1 = Camera error (cannot capture)
                                             2 = Calibration error (no profile)
                                             3 = Analysis error (CV failed)
                                             4 = Communication error (internal)
                                             5 = Timeout error (capture timeout)

VisionSystem_Heartbeat          BOOL         Toggles every 1 second
                                             Monitor for communication loss
                                             If no toggle in 3 seconds = FAULT

VisionSystem_MarksDetected      INT          Number of marks found by camera
                                             Compare with expected count

VisionSystem_QualityScore       REAL         Overall quality score (0.0 - 100.0)
                                             Higher = better quality marks


================================================================================
LADDER LOGIC EXAMPLES (RSLogix 5000 / Studio 5000)
================================================================================

// =============================================================================
// RUNG 1: CHECK VISION SYSTEM READY BEFORE STARTING MARKING SEQUENCE
// =============================================================================
// Only allow marking to start if vision system is ready and not busy

     VisionSystem_Ready    VisionSystem_Busy              MarkingAllowed
-----|  |-----------------|/|-------------------------(  )--


// =============================================================================
// RUNG 2: SET MARKING SPECIFICATION BEFORE TRIGGER
// =============================================================================
// This is done in your marking setup routine before the arm starts
// Example: Set for a tyre that needs solid yellow and solid red marks

     StartMarkingSeq                                    VisionSystem_SolidYellow
-----|  |---------------------------------------------(S)--

     StartMarkingSeq                                    VisionSystem_SolidRed
-----|  |---------------------------------------------(S)--

     StartMarkingSeq       TyreData.SKU                 VisionSystem_TyreID
-----|  |-----------------|MOV|-------------------------( )--


// =============================================================================
// RUNG 3: TRIGGER VISION INSPECTION AFTER MARKING COMPLETE
// =============================================================================
// Set MarkingDone TRUE after robotic arm has finished stamping
// The vision system detects the rising edge

     MarkingComplete       VisionSystem_Ready           VisionSystem_MarkingDone
-----|  |-----------------|  |------------------------(S)--


// =============================================================================
// RUNG 4: WAIT FOR VISION SYSTEM TO ACKNOWLEDGE (Reset MarkingDone)
// =============================================================================
// Reset the trigger after vision system starts processing

     VisionSystem_Busy     VisionSystem_MarkingDone
-----|  |-----------------(R)--


// =============================================================================
// RUNG 5: CHECK FOR ACCEPT RESULT
// =============================================================================
// Tyre passed inspection - continue conveyor

     VisionSystem_MarkingDone                          
-----|/|--+                                            
          |                                            
          |  VisionSystem_Busy                         TyreAccepted
          +--|/|-----------+                           
                           |                           
                           |  VisionSystem_Result      
                           +--|EQU|-----(  )--         
                                 1                     


// =============================================================================
// RUNG 6: CHECK FOR REJECT RESULT - STOP CONVEYOR!
// =============================================================================
// Tyre failed inspection - STOP THE LINE

     VisionSystem_MarkingDone                          
-----|/|--+                                            
          |                                            
          |  VisionSystem_Busy                         
          +--|/|-----------+                           
                           |                           
                           |  VisionSystem_Result      TyreRejected
                           +--|EQU|-----(  )--         
                                 2                     

     TyreRejected                                      ConveyorStop
-----|  |---------------------------------------------(S)--

     TyreRejected                                      AlarmHorn
-----|  |---------------------------------------------(S)--


// =============================================================================
// RUNG 7: HEARTBEAT MONITORING - DETECT COMMUNICATION LOSS
// =============================================================================
// Use a timer to detect if heartbeat stops toggling

     VisionSystem_Heartbeat                            HeartbeatOneShot
-----|P|------------------------------------------------(  )--

     HeartbeatOneShot                                  HeartbeatTimer.RES
-----|  |-----------------------------------------------(  )--

                                                       HeartbeatTimer
------------------------------------------------[TON]--
                                                 Timer: T4:0
                                                 Preset: 3000 (3 seconds)

     HeartbeatTimer.DN                                 VisionCommFault
-----|  |---------------------------------------------(S)--


// =============================================================================
// RUNG 8: ERROR CODE MONITORING
// =============================================================================
// Check for vision system errors

     VisionSystem_ErrorCode                            VisionError
-----|NEQ|----------------------------------------------( )--
       0


// =============================================================================
// RUNG 9: RESET SEQUENCE AFTER TYRE PASSES
// =============================================================================
// Clear specification tags for next tyre

     TyreAccepted          TyreExitedStation           VisionSystem_SolidYellow
-----|  |-----------------|  |------------------------(R)--

     TyreAccepted          TyreExitedStation           VisionSystem_SolidRed
-----|  |-----------------|  |------------------------(R)--

     TyreAccepted          TyreExitedStation           VisionSystem_DonutYellow
-----|  |-----------------|  |------------------------(R)--

     TyreAccepted          TyreExitedStation           VisionSystem_DonutRed
-----|  |-----------------|  |------------------------(R)--


================================================================================
TIMING DIAGRAM
================================================================================

Time →
      0s      1s      2s      3s      4s      5s      6s      7s
      |       |       |       |       |       |       |       |

PLC sets spec tags (TyreID, SolidYellow=1, etc.)
      |=======|
              ↓
PLC: MarkingDone
      ________|¯¯¯¯¯¯¯|________________________________________
                      ↓
Vision: Busy
      ______________|¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯|____________________
                    ↓
Vision: Captures single image
                    |==|
                       ↓
Vision: Analyzes marks vs spec
                       |========|
                               ↓
Vision: Result (1=Accept or 2=Reject)
      _______________________|¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯
                              ↓
PLC reads result, continues or stops conveyor


TYPICAL CYCLE TIME:
- Image capture: ~200ms
- Analysis: ~300-500ms
- Total inspection time: ~500-800ms


================================================================================
ERROR HANDLING
================================================================================

Error Code | Meaning                | PLC Action
-----------|------------------------|------------------------------------------
    0      | No error               | Normal operation
    1      | Camera error           | Check camera connection, retry
    2      | Calibration error      | Notify operator, load calibration
    3      | Analysis error         | Retry once, then manual inspection
    4      | Communication error    | Check network, restart if needed
    5      | Timeout error          | Retry capture, check camera focus

RECOMMENDED PLC RESPONSE TO ERRORS:
- For codes 1, 5: Retry inspection once (reset and re-trigger)
- For codes 2, 3: Stop for manual inspection
- For code 4: Check network, may need system restart


================================================================================
INSTALLATION CHECKLIST
================================================================================

□ 1. Network Configuration
   □ Verify PLC IP address (default: 192.168.1.100)
   □ Verify RPI5 IP address (default: 192.168.1.200)
   □ Test ping connectivity between PLC and RPI5
   □ Ensure port 44818 is not blocked

□ 2. PLC Tag Setup
   □ Create all input tags with exact names (case-sensitive)
   □ Create all output tags with exact names
   □ Set appropriate data types as specified
   □ Enable CIP explicit messaging on Ethernet port

□ 3. Vision System Configuration
   □ Set PLC_IP_ADDRESS environment variable if not default
   □ Verify camera is connected and functional
   □ Load calibration profile in web dashboard
   □ Test capture in web dashboard

□ 4. Integration Testing
   □ Verify VisionSystem_Ready = TRUE on startup
   □ Test heartbeat toggle (should toggle every 1 second)
   □ Trigger test inspection, verify Busy goes TRUE then FALSE
   □ Verify Result tag updates correctly
   □ Test error conditions (disconnect camera, etc.)

□ 5. Production Validation
   □ Run 10 test tyres with known marks
   □ Verify Accept/Reject accuracy
   □ Confirm cycle time meets requirements
   □ Document any adjustments needed


================================================================================
TROUBLESHOOTING
================================================================================

SYMPTOM: VisionSystem_Ready stays FALSE
CAUSE: Vision system not started or camera error
FIX: Check RPI5 is running, verify camera connection

SYMPTOM: Heartbeat not toggling
CAUSE: Network issue or vision system crashed
FIX: Check network connection, restart vision service

SYMPTOM: Result always 0 (Pending)
CAUSE: MarkingDone trigger not detected
FIX: Verify rising edge, check Busy tag response

SYMPTOM: Unexpected REJECT results
CAUSE: Calibration mismatch or poor lighting
FIX: Recalibrate system, check camera focus, verify lighting

SYMPTOM: Slow inspection time (>2 seconds)
CAUSE: Camera warmup or network latency
FIX: Check camera settings, reduce network traffic


================================================================================
SUPPORT CONTACTS
================================================================================

Apollo Tyres BU4 Vision System Team
- Technical Support: [Contact Information]
- System Documentation: http://[RPI5-IP]:3000/docs

================================================================================
"""

# This file is documentation only - no executable code
if __name__ == "__main__":
    print("This is a documentation file for PLC engineers.")
    print("See the content above for integration instructions.")
