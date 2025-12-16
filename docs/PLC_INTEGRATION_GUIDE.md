# PLC Integration Guide
## Apollo Tyres Vision QC System
### Allen Bradley CompactLogix 5380

---

**Document Version:** 2.1.0  
**Last Updated:** December 2024  
**Target PLC:** Allen Bradley CompactLogix 5380  
**Protocol:** Ethernet/IP (CIP)  

---

## Table of Contents

1. [System Overview](#1-system-overview)
2. [Network Configuration](#2-network-configuration)
3. [Tag Definitions](#3-tag-definitions)
4. [Communication Protocol](#4-communication-protocol)
5. [Ladder Logic Examples](#5-ladder-logic-examples)
6. [Timing Specifications](#6-timing-specifications)
7. [Error Handling](#7-error-handling)
8. [Installation Checklist](#8-installation-checklist)
9. [Troubleshooting](#9-troubleshooting)

---

## 1. System Overview

### Purpose

The Vision QC System inspects paint marks on tyres after the robotic marking arm has completed stamping. It compares the actual marks detected by camera against the specification provided by the PLC.

### Workflow Diagram

```
┌────────────────────────────────────────────────────────────────────────────┐
│                        INSPECTION WORKFLOW                                  │
│                                                                            │
│   TIME ──────────────────────────────────────────────────────────────▶    │
│                                                                            │
│   ┌──────────┐   ┌──────────┐   ┌──────────┐   ┌──────────┐   ┌────────┐ │
│   │   PLC    │   │ Robotic  │   │  Vision  │   │  Vision  │   │  PLC   │ │
│   │  sends   │──▶│   Arm    │──▶│ Captures │──▶│ Analyzes │──▶│ reads  │ │
│   │   spec   │   │  stamps  │   │  image   │   │  marks   │   │ result │ │
│   └──────────┘   └──────────┘   └──────────┘   └──────────┘   └────────┘ │
│        │                              │              │              │      │
│        │         MarkingDone=1        │              │              │      │
│        │         ────────────────────▶│              │              │      │
│        │                              │              │              │      │
│        │                              │  Busy=1      │              │      │
│        │                              │──────────────▶              │      │
│        │                              │              │              │      │
│        │                              │              │  Busy=0      │      │
│        │                              │              │  Result=1/2  │      │
│        │                              │              │─────────────▶│      │
│        │                                                            │      │
│        │                              IF Result=1: CONTINUE         │      │
│        │                              IF Result=2: STOP LINE        │      │
│                                                                            │
└────────────────────────────────────────────────────────────────────────────┘
```

### Critical Notes

⚠️ **IMPORTANT: This system uses TRIGGERED CAPTURE, not continuous video.**

- Camera captures **ONE image** when `MarkingDone` rises to TRUE
- The same image is analyzed - no video streaming
- This is intentional for reliability and resource efficiency

---

## 2. Network Configuration

### Physical Connection

```
┌─────────────────────────┐                    ┌─────────────────────────┐
│     RASPBERRY PI 5      │                    │   COMPACTLOGIX 5380     │
│                         │                    │                         │
│    ┌───────────────┐    │     CAT6 CABLE    │    ┌───────────────┐    │
│    │   LAN PORT    │◄───┼────────────────────┼───▶│ ETHERNET PORT │    │
│    │  (RJ45)       │    │    (Direct or      │    │   (RJ45)      │    │
│    └───────────────┘    │     via switch)    │    └───────────────┘    │
│                         │                    │                         │
│    IP: 192.168.1.200    │                    │    IP: 192.168.1.100    │
│    Subnet: 255.255.255.0│                    │    Subnet: 255.255.255.0│
│                         │                    │                         │
└─────────────────────────┘                    └─────────────────────────┘
```

### Network Settings

| Device | IP Address | Subnet Mask | Gateway |
|--------|------------|-------------|---------|
| Raspberry Pi 5 | 192.168.1.200 | 255.255.255.0 | 192.168.1.1 |
| CompactLogix 5380 | 192.168.1.100 | 255.255.255.0 | 192.168.1.1 |

### Ethernet/IP Settings

| Parameter | Value |
|-----------|-------|
| Protocol | Ethernet/IP (CIP) |
| TCP Port | 44818 |
| Connection Type | Forward Open (Explicit) |
| Slot | 0 (default for integrated controller) |
| RPI | 10ms minimum |

### Cable Requirements

- **Type:** Cat6 or Cat6a
- **Length:** Up to 100 meters
- **Connector:** RJ45
- **Wiring:** T568B standard (both ends)

---

## 3. Tag Definitions

### 3.1 Input Tags (PLC → Vision System)

These tags are **WRITTEN by PLC** and **READ by Vision System**.

Create these tags in your RSLogix 5000 / Studio 5000 project:

```
┌────────────────────────────────────────────────────────────────────────────┐
│                         INPUT TAGS (PLC → Vision)                          │
├──────────────────────────┬──────────────┬──────────────────────────────────┤
│ Tag Name                 │ Data Type    │ Description                      │
├──────────────────────────┼──────────────┼──────────────────────────────────┤
│ VisionSystem_TyreID      │ STRING[32]   │ Tyre SKU/barcode identifier      │
│                          │              │ Example: "P215/65R16-APL-001"    │
├──────────────────────────┼──────────────┼──────────────────────────────────┤
│ VisionSystem_SolidYellow │ BOOL         │ TRUE = Solid yellow mark needed  │
│                          │              │ FALSE = No solid yellow mark     │
├──────────────────────────┼──────────────┼──────────────────────────────────┤
│ VisionSystem_SolidRed    │ BOOL         │ TRUE = Solid red mark needed     │
│                          │              │ FALSE = No solid red mark        │
├──────────────────────────┼──────────────┼──────────────────────────────────┤
│ VisionSystem_DonutYellow │ BOOL         │ TRUE = Donut yellow mark needed  │
│                          │              │ FALSE = No donut yellow mark     │
├──────────────────────────┼──────────────┼──────────────────────────────────┤
│ VisionSystem_DonutRed    │ BOOL         │ TRUE = Donut red mark needed     │
│                          │              │ FALSE = No donut red mark        │
├──────────────────────────┼──────────────┼──────────────────────────────────┤
│ VisionSystem_NoMark      │ BOOL         │ TRUE = Tyre should have NO marks │
│                          │              │ (Quality check for blank tyres)  │
├──────────────────────────┼──────────────┼──────────────────────────────────┤
│ VisionSystem_MarkingDone │ BOOL         │ *** TRIGGER SIGNAL ***           │
│                          │              │ Rising edge triggers inspection  │
│                          │              │ Set TRUE after arm completes     │
│                          │              │ Reset to FALSE after Busy=TRUE   │
├──────────────────────────┼──────────────┼──────────────────────────────────┤
│ VisionSystem_Channel     │ INT          │ Production line number (1-10)    │
│                          │              │ For multi-line deployments       │
├──────────────────────────┼──────────────┼──────────────────────────────────┤
│ VisionSystem_MarkAngle   │ REAL         │ Angular position of marks (0-360)│
│                          │              │ Degrees from reference point     │
├──────────────────────────┼──────────────┼──────────────────────────────────┤
│ VisionSystem_MarkTime    │ DINT         │ Unix timestamp of marking        │
│                          │              │ Seconds since Jan 1, 1970        │
├──────────────────────────┼──────────────┼──────────────────────────────────┤
│ VisionSystem_SystemReset │ BOOL         │ Rising edge resets vision system │
│                          │              │ Clears pending inspection        │
└──────────────────────────┴──────────────┴──────────────────────────────────┘
```

### 3.2 Output Tags (Vision System → PLC)

These tags are **WRITTEN by Vision System** and **READ by PLC**.

```
┌────────────────────────────────────────────────────────────────────────────┐
│                        OUTPUT TAGS (Vision → PLC)                          │
├──────────────────────────┬──────────────┬──────────────────────────────────┤
│ Tag Name                 │ Data Type    │ Description                      │
├──────────────────────────┼──────────────┼──────────────────────────────────┤
│ VisionSystem_Ready       │ BOOL         │ TRUE = System ready for inspect  │
│                          │              │ FALSE = Initializing or error    │
│                          │              │ *** CHECK BEFORE TRIGGERING ***  │
├──────────────────────────┼──────────────┼──────────────────────────────────┤
│ VisionSystem_Busy        │ BOOL         │ TRUE = Processing inspection     │
│                          │              │ FALSE = Idle, result is valid    │
│                          │              │ *** WAIT FOR FALSE BEFORE READ ***│
├──────────────────────────┼──────────────┼──────────────────────────────────┤
│ VisionSystem_Result      │ INT          │ Inspection result:               │
│                          │              │   0 = Pending (no result yet)    │
│                          │              │   1 = ACCEPT (pass)              │
│                          │              │   2 = REJECT (fail - STOP LINE)  │
├──────────────────────────┼──────────────┼──────────────────────────────────┤
│ VisionSystem_Accept      │ BOOL         │ TRUE when Result = 1             │
│                          │              │ Convenience for direct interlock │
├──────────────────────────┼──────────────┼──────────────────────────────────┤
│ VisionSystem_Reject      │ BOOL         │ TRUE when Result = 2             │
│                          │              │ *** USE FOR CONVEYOR STOP ***    │
├──────────────────────────┼──────────────┼──────────────────────────────────┤
│ VisionSystem_ErrorCode   │ INT          │ Error code:                      │
│                          │              │   0 = No error                   │
│                          │              │   1 = Camera error               │
│                          │              │   2 = Calibration error          │
│                          │              │   3 = Analysis error             │
│                          │              │   4 = Communication error        │
│                          │              │   5 = Timeout error              │
├──────────────────────────┼──────────────┼──────────────────────────────────┤
│ VisionSystem_Heartbeat   │ BOOL         │ Toggles every 1 second           │
│                          │              │ Monitor for communication loss   │
│                          │              │ No toggle in 3s = FAULT          │
├──────────────────────────┼──────────────┼──────────────────────────────────┤
│ VisionSystem_MarksDetected│ INT         │ Number of marks found by camera  │
│                          │              │ Compare with expected count      │
├──────────────────────────┼──────────────┼──────────────────────────────────┤
│ VisionSystem_QualityScore│ REAL         │ Overall quality score (0-100)    │
│                          │              │ Higher = better quality marks    │
└──────────────────────────┴──────────────┴──────────────────────────────────┘
```

---

## 4. Communication Protocol

### 4.1 Inspection Sequence

```
STEP 1: Check Ready
─────────────────────────────────────────────────────────────
PLC checks: VisionSystem_Ready == TRUE
If FALSE, do not proceed - system not ready

STEP 2: Set Specification
─────────────────────────────────────────────────────────────
PLC writes:
  - VisionSystem_TyreID = "TYRE-SKU-12345"
  - VisionSystem_SolidYellow = TRUE (if needed)
  - VisionSystem_SolidRed = FALSE
  - VisionSystem_DonutYellow = FALSE
  - VisionSystem_DonutRed = TRUE (if needed)
  - VisionSystem_Channel = 1
  - VisionSystem_MarkTime = CurrentTime

STEP 3: Complete Marking
─────────────────────────────────────────────────────────────
Robotic arm stamps the marks on tyre

STEP 4: Trigger Inspection
─────────────────────────────────────────────────────────────
PLC writes: VisionSystem_MarkingDone = TRUE
(Vision detects rising edge)

STEP 5: Vision Processing
─────────────────────────────────────────────────────────────
Vision sets: VisionSystem_Busy = TRUE
Vision captures ONE image
Vision analyzes marks
Vision sets: VisionSystem_Result = 1 or 2
Vision sets: VisionSystem_Busy = FALSE

STEP 6: Read Result
─────────────────────────────────────────────────────────────
PLC waits for: VisionSystem_Busy == FALSE
PLC reads: VisionSystem_Result
  If 1 (ACCEPT): Continue conveyor
  If 2 (REJECT): Stop conveyor, trigger alarm

STEP 7: Reset for Next
─────────────────────────────────────────────────────────────
PLC writes: VisionSystem_MarkingDone = FALSE
(Ready for next tyre)
```

### 4.2 State Machine

```
                    ┌─────────────┐
                    │    IDLE     │◄────────────────────────┐
                    │  Ready=1    │                         │
                    │  Busy=0     │                         │
                    │  Result=0   │                         │
                    └──────┬──────┘                         │
                           │                                │
                           │ MarkingDone rises to TRUE      │
                           ▼                                │
                    ┌─────────────┐                         │
                    │  CAPTURING  │                         │
                    │  Ready=1    │                         │
                    │  Busy=1     │                         │
                    │  Result=0   │                         │
                    └──────┬──────┘                         │
                           │                                │
                           │ Image captured                 │
                           ▼                                │
                    ┌─────────────┐                         │
                    │  ANALYZING  │                         │
                    │  Ready=1    │                         │
                    │  Busy=1     │                         │
                    │  Result=0   │                         │
                    └──────┬──────┘                         │
                           │                                │
              ┌────────────┴────────────┐                   │
              │                         │                   │
              ▼                         ▼                   │
       ┌─────────────┐           ┌─────────────┐           │
       │   ACCEPT    │           │   REJECT    │           │
       │  Ready=1    │           │  Ready=1    │           │
       │  Busy=0     │           │  Busy=0     │           │
       │  Result=1   │           │  Result=2   │           │
       └──────┬──────┘           └──────┬──────┘           │
              │                         │                   │
              │ MarkingDone=FALSE       │ MarkingDone=FALSE │
              │                         │                   │
              └─────────────────────────┴───────────────────┘
```

---

## 5. Ladder Logic Examples

### 5.1 Check System Ready Before Marking

```
// Only allow marking sequence if vision is ready
     VisionSystem_Ready    VisionSystem_Busy              AllowMarking
-----|  |-----------------|/|-------------------------(  )--
```

### 5.2 Set Specification Tags

```
// Example: Tyre needs solid yellow and donut red marks
// Execute this BEFORE MarkingDone trigger

     StartMarkingSeq                                    VisionSystem_SolidYellow
-----|  |---------------------------------------------(S)--

     StartMarkingSeq                                    VisionSystem_DonutRed
-----|  |---------------------------------------------(S)--

     StartMarkingSeq       TyreData.SKU                 
-----|  |-----------------|COP|-----------------------(VisionSystem_TyreID)--
```

### 5.3 Trigger Inspection

```
// Trigger inspection after robotic arm completes stamping
     MarkingComplete       VisionSystem_Ready           VisionSystem_MarkingDone
-----|  |-----------------|  |------------------------(S)--
```

### 5.4 Reset Trigger After Acknowledgment

```
// Reset trigger when vision system starts processing
     VisionSystem_Busy                                  VisionSystem_MarkingDone
-----|  |------------------------------------------------(R)--
```

### 5.5 Handle Accept Result

```
// Tyre passed - continue conveyor
     VisionSystem_MarkingDone                          
-----|/|--+                                            
          |                                            
          |  VisionSystem_Busy                         
          +--|/|-----------+                           
                           |                           
                           |  VisionSystem_Result      TyreAccepted
                           +--|EQU|--------------------(  )--
                                 1
```

### 5.6 Handle Reject Result - STOP CONVEYOR

```
// Tyre failed - STOP THE LINE!
     VisionSystem_MarkingDone                          
-----|/|--+                                            
          |                                            
          |  VisionSystem_Busy                         
          +--|/|-----------+                           
                           |                           
                           |  VisionSystem_Result      TyreRejected
                           +--|EQU|--------------------(  )--
                                 2

     TyreRejected                                      ConveyorStop
-----|  |---------------------------------------------(S)--

     TyreRejected                                      RejectAlarm
-----|  |---------------------------------------------(S)--
```

### 5.7 Heartbeat Monitoring

```
// Detect communication loss if heartbeat stops
     VisionSystem_Heartbeat                            HeartbeatOneShot
-----|OSR|----------------------------------------------( )--

     HeartbeatOneShot                                  HeartbeatTimer
-----|  |----------------------------------------------[RES]--

                                                       HeartbeatTimer
-------------------------------------------------------[TON]--
                                                       Timer: T4:0
                                                       Preset: 3000

     HeartbeatTimer.DN                                 VisionCommFault
-----|  |---------------------------------------------(S)--
```

### 5.8 Error Code Monitoring

```
// Alert operator on vision errors
     VisionSystem_ErrorCode                            VisionError
-----|NEQ|----------------------------------------------( )--
       0

     VisionError                                       VisionErrorAlarm
-----|  |---------------------------------------------(S)--
```

### 5.9 Clear Tags After Tyre Exits

```
// Reset specification tags for next tyre
     TyreExitedStation                                 VisionSystem_SolidYellow
-----|  |------------------------------------------------(R)--

     TyreExitedStation                                 VisionSystem_SolidRed
-----|  |------------------------------------------------(R)--

     TyreExitedStation                                 VisionSystem_DonutYellow
-----|  |------------------------------------------------(R)--

     TyreExitedStation                                 VisionSystem_DonutRed
-----|  |------------------------------------------------(R)--
```

---

## 6. Timing Specifications

### 6.1 Timing Diagram

```
Time (milliseconds)
    0       200     400     600     800    1000    1200
    |        |       |       |       |       |       |
    │                                                 
PLC sets spec tags                                    
    |═══════|                                         
            │                                         
            ▼                                         
MarkingDone _____|¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯|__________
                 │                        │           
                 │                        │           
Busy        _____|¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯|__________
                 │                        │           
                 │◄── Camera ──▶│         │           
                 │    ~200ms    │         │           
                 │              │◄─ CV ──▶│           
                 │              │ ~400ms  │           
                 │                        │           
Result      _____|________________________|¯¯¯¯¯¯¯¯¯¯
            (0)                           (1 or 2)    
                 │                        │           
                 │◄─── Total ~600ms ─────▶│           
```

### 6.2 Performance Specifications

| Phase | Duration | Description |
|-------|----------|-------------|
| Camera Warmup | ~50ms | Auto-exposure adjustment |
| Image Capture | ~150ms | Single frame acquisition |
| Image Processing | ~300-400ms | Mark detection & analysis |
| Result Write | ~10ms | Write to PLC tags |
| **Total Cycle** | **500-800ms** | End-to-end inspection |

### 6.3 Timeout Values

| Parameter | Value | Description |
|-----------|-------|-------------|
| Camera Timeout | 5 seconds | Max time for image capture |
| Analysis Timeout | 10 seconds | Max time for CV processing |
| PLC Response Timeout | 5 seconds | Max time for tag write |
| Heartbeat Period | 1 second | Toggle interval |
| Heartbeat Fault | 3 seconds | Time before fault alarm |

---

## 7. Error Handling

### 7.1 Error Codes

| Code | Name | Description | Recommended Action |
|------|------|-------------|-------------------|
| 0 | No Error | Normal operation | Continue |
| 1 | Camera Error | Cannot capture image | Check camera connection, retry |
| 2 | Calibration Error | No calibration profile | Load profile in dashboard |
| 3 | Analysis Error | CV processing failed | Retry once, then manual inspect |
| 4 | Communication Error | Internal system error | Check network, restart service |
| 5 | Timeout Error | Capture/analysis timeout | Retry, check camera focus |

### 7.2 Error Recovery Logic

```
// Automatic retry for recoverable errors
     VisionSystem_ErrorCode                            RetryableError
-----|EQU|--+                                          
       1    |                                          
            +-----------------------------------------(  )--
     VisionSystem_ErrorCode                            
-----|EQU|--+                                          
       5    |                                          

// Retry inspection once
     RetryableError        RetryCount                  DoRetry
-----|  |-----------------|LES|-----------------------(  )--
                            1

     DoRetry                                           VisionSystem_MarkingDone
-----|P|------------------------------------------------(S)--

     DoRetry                                           RetryCount
-----|  |----------------------------------------------[ADD]--
                                                         1

// Non-recoverable error - manual intervention
     VisionSystem_ErrorCode                            ManualInspectRequired
-----|EQU|--+                                          
       2    |                                          
            +-----------------------------------------(S)--
     VisionSystem_ErrorCode                            
-----|EQU|--+                                          
       3    |                                          
```

---

## 8. Installation Checklist

### 8.1 Network Setup

- [ ] Cat6 cable connected between RPI5 and PLC
- [ ] RPI5 static IP configured: 192.168.1.200
- [ ] PLC static IP configured: 192.168.1.100
- [ ] Ping test successful: `ping 192.168.1.100` from RPI5
- [ ] Firewall allows port 44818 (TCP/UDP)

### 8.2 PLC Configuration

- [ ] All INPUT tags created with correct names (case-sensitive!)
- [ ] All OUTPUT tags created with correct names
- [ ] Correct data types assigned
- [ ] Tags enabled for CIP explicit messaging
- [ ] Controller in RUN mode

### 8.3 Vision System

- [ ] Backend service running: `sudo systemctl status vision-backend`
- [ ] Camera connected and detected: `ls /dev/video*`
- [ ] Calibration profile loaded in dashboard
- [ ] Test capture successful in dashboard

### 8.4 Integration Testing

- [ ] `VisionSystem_Ready` = TRUE on startup
- [ ] Heartbeat toggles every 1 second
- [ ] Test trigger: `VisionSystem_MarkingDone` = TRUE
- [ ] `VisionSystem_Busy` goes TRUE then FALSE
- [ ] `VisionSystem_Result` shows 1 or 2
- [ ] Error handling verified (disconnect camera, check ErrorCode)

### 8.5 Production Validation

- [ ] Run 10 test tyres with known marks
- [ ] Verify ACCEPT/REJECT accuracy
- [ ] Confirm cycle time < 1 second
- [ ] Verify conveyor stop on REJECT
- [ ] 24-hour endurance test passed

---

## 9. Troubleshooting

### 9.1 Common Issues

| Symptom | Likely Cause | Solution |
|---------|--------------|----------|
| Ready = FALSE | Service not running | `sudo systemctl start vision-backend` |
| Heartbeat stuck | Network issue | Check cable, ping test |
| Result always 0 | Trigger not detected | Verify rising edge on MarkingDone |
| Unexpected REJECTs | Calibration drift | Recalibrate in dashboard |
| ErrorCode = 1 | Camera disconnect | Check USB connection |
| ErrorCode = 2 | No calibration | Load profile in dashboard |
| Slow inspection | Network congestion | Dedicated network recommended |

### 9.2 Diagnostic Commands (SSH to RPI5)

```bash
# Check service status
sudo systemctl status vision-backend

# View live logs
sudo journalctl -u vision-backend -f

# Test camera
python3 -c "import cv2; print(cv2.VideoCapture(0).isOpened())"

# Test PLC connectivity
curl http://localhost:8000/api/plc/status

# Manual capture test
curl http://localhost:8000/api/image/capture --output test.jpg
```

### 9.3 PLC Diagnostic Tags

For debugging, you can read these additional tags:

| Tag | Purpose |
|-----|---------|
| `VisionSystem_MarksDetected` | Compare with expected |
| `VisionSystem_QualityScore` | Quality metric (0-100) |
| `VisionSystem_ErrorCode` | Specific error information |

---

## Support

**Apollo Tyres BU4 Vision System Team**

- Web Dashboard: `http://192.168.1.200:3000`
- API Documentation: `http://192.168.1.200:8000/docs`
- System Logs: `/home/pi/apollo/logs/`

---

<p align="center">
<strong>Apollo Tyres - Quality You Can Trust</strong>
</p>
