# Apollo Tyres Vision QC System

<p align="center">
  <strong>AI-Powered Real-Time Tyre Mark Inspection System</strong>
</p>

Production-ready vision quality control system designed for Apollo Tyres manufacturing lines. Integrates with Allen Bradley CompactLogix 5380 PLC via Ethernet/IP for automated tyre mark verification.

---

## 🎯 System Overview

This system inspects paint marks on tyres to ensure they match the specification sent by the PLC. It uses computer vision (OpenCV) to detect and analyze circular and donut-shaped marks in red and yellow colors.

### How It Works

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           INSPECTION WORKFLOW                                │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  ┌─────────┐    ┌─────────────┐    ┌──────────┐    ┌─────────────────────┐ │
│  │   PLC   │───▶│ Marking Arm │───▶│  Camera  │───▶│  Vision Analysis    │ │
│  │  Spec   │    │   Stamps    │    │ Captures │    │  Compare vs Spec    │ │
│  └─────────┘    └─────────────┘    └──────────┘    └──────────┬──────────┘ │
│       │                                                        │            │
│       │         ┌──────────────────────────────────────────────┘            │
│       │         │                                                           │
│       │         ▼                                                           │
│       │    ┌─────────┐     ┌─────────────┐     ┌─────────────────────────┐ │
│       │    │ ACCEPT  │────▶│  Continue   │     │  Result sent to PLC     │ │
│       │    │   or    │     │  Conveyor   │     │  (1=Accept, 2=Reject)   │ │
│       │    │ REJECT  │────▶│  STOP Line  │     └─────────────────────────┘ │
│       │    └─────────┘     └─────────────────────────────────────────────┘ │
│       │                                                                     │
└───────┴─────────────────────────────────────────────────────────────────────┘
```

### Key Features

- ✅ **Triggered Capture** - Single image capture per inspection (NOT continuous video)
- ✅ **PLC Integration** - Allen Bradley CompactLogix 5380 via Ethernet/IP
- ✅ **Real-time Analysis** - OpenCV-based mark detection in <500ms
- ✅ **Quality Metrics** - Circularity, fill completeness, edge sharpness
- ✅ **Web Dashboard** - Next.js frontend for monitoring and configuration
- ✅ **24/7 Operation** - Optimized for Raspberry Pi 5 (8GB RAM)

---

## 🖥️ Hardware Requirements

| Component | Specification |
|-----------|---------------|
| **Computer** | Raspberry Pi 5 (8GB RAM) |
| **Storage** | 256GB microSD (Class 10 or better) |
| **Camera** | Logitech C922 Pro (1920x1080) |
| **PLC** | Allen Bradley CompactLogix 5380 |
| **Network** | Cat6 Ethernet cable (RPI5 LAN port to PLC) |
| **Power** | 5V 5A USB-C power supply |

### Network Architecture

```
┌──────────────────┐         Cat6 Cable         ┌──────────────────┐
│                  │◄──────────────────────────▶│                  │
│  Raspberry Pi 5  │                            │  CompactLogix    │
│  192.168.1.200   │       Ethernet/IP          │  5380 PLC        │
│  Port: 8000      │       Port: 44818          │  192.168.1.100   │
│                  │                            │                  │
└──────────────────┘                            └──────────────────┘
```

---

## 📦 Quick Start

### 1. Clone Repository

```bash
git clone https://github.com/ceo1402/apollotyres.git
cd apollotyres
```

### 2. Backend Setup

```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
python main.py
```

### 3. Frontend Setup

```bash
cd frontend
npm install
npm run build
npm start
```

### 4. Deploy to RPI5

```bash
sudo ./scripts/deploy.sh
```

---

## 🔧 PLC Integration Guide

### 📋 For PLC Engineers

**Complete documentation:** [`docs/PLC_INTEGRATION_GUIDE.md`](docs/PLC_INTEGRATION_GUIDE.md)

### Network Setup (Cat6 Ethernet)

1. Connect Cat6 cable from **RPI5 LAN port** to **PLC Ethernet port**
2. Configure static IPs:
   - RPI5: `192.168.1.200`
   - PLC: `192.168.1.100`
3. Verify connectivity: `ping 192.168.1.100`

### PLC Tags to Create in Studio 5000

#### INPUT TAGS (PLC writes → Vision reads)

| Tag Name | Data Type | Description |
|----------|-----------|-------------|
| `VisionSystem_TyreID` | STRING[32] | Tyre SKU/identifier |
| `VisionSystem_SolidYellow` | BOOL | Solid yellow mark expected |
| `VisionSystem_SolidRed` | BOOL | Solid red mark expected |
| `VisionSystem_DonutYellow` | BOOL | Donut yellow mark expected |
| `VisionSystem_DonutRed` | BOOL | Donut red mark expected |
| `VisionSystem_MarkingDone` | BOOL | **TRIGGER** - Rising edge starts inspection |
| `VisionSystem_Channel` | INT | Production line number (1-10) |
| `VisionSystem_MarkAngle` | REAL | Marking angle in degrees |
| `VisionSystem_MarkTime` | DINT | Unix timestamp |

#### OUTPUT TAGS (Vision writes → PLC reads)

| Tag Name | Data Type | Description |
|----------|-----------|-------------|
| `VisionSystem_Ready` | BOOL | System ready for inspection |
| `VisionSystem_Busy` | BOOL | Currently processing (wait for FALSE) |
| `VisionSystem_Result` | INT | **0**=Pending, **1**=ACCEPT, **2**=REJECT |
| `VisionSystem_Accept` | BOOL | TRUE when Result=1 |
| `VisionSystem_Reject` | BOOL | TRUE when Result=2 (**STOP LINE**) |
| `VisionSystem_ErrorCode` | INT | Error code (0=No error) |
| `VisionSystem_Heartbeat` | BOOL | Toggles every 1 second |
| `VisionSystem_MarksDetected` | INT | Number of marks found |
| `VisionSystem_QualityScore` | REAL | Quality score 0-100 |

### Typical PLC Sequence

```
1. Check VisionSystem_Ready = TRUE
2. Set specification tags (TyreID, SolidYellow, etc.)
3. Robotic arm completes stamping
4. Set VisionSystem_MarkingDone = TRUE
5. Wait for VisionSystem_Busy = FALSE
6. Read VisionSystem_Result:
   - If 1 (ACCEPT): Continue conveyor
   - If 2 (REJECT): STOP conveyor, trigger alarm
7. Reset VisionSystem_MarkingDone = FALSE
```

### Ladder Logic Example

```
// TRIGGER INSPECTION AFTER MARKING
     MarkingComplete   VisionSystem_Ready        VisionSystem_MarkingDone
-----|  |--------------|  |----------------------(S)--

// CHECK RESULT - ACCEPT
     VisionSystem_Busy                           
-----|/|---------------+
                       |  VisionSystem_Result    TyreAccepted
                       +--|EQU|------------------( )--
                            1

// CHECK RESULT - REJECT (STOP LINE!)
     VisionSystem_Busy                           
-----|/|---------------+
                       |  VisionSystem_Result    ConveyorStop
                       +--|EQU|------------------(S)--
                            2
```

---

## 📊 Web Dashboard

**URL:** `http://[RPI5-IP]:3000`

| Page | Purpose |
|------|---------|
| **Monitor** | View last captured image, PLC status, results |
| **Calibration** | Configure camera, paint standards, thresholds |
| **Analytics** | Pass/fail rates, quality trends, defect breakdown |
| **Settings** | System config, PLC connection, maintenance |

**Default Login:**
- Username: `BU4Apollo`
- Password: `BU4Admin@123`

---

## 📁 Project Structure

```
apollotyres/
├── backend/
│   ├── main.py                 # FastAPI application
│   ├── camera_capture.py       # Triggered capture (NOT video)
│   ├── plc_controller.py       # Allen Bradley Ethernet/IP
│   ├── logger.py               # Structured logging
│   ├── migrations.py           # Database schema management
│   ├── rate_limiter.py         # API protection
│   ├── PLC_INTEGRATION_GUIDE.py # PLC documentation
│   └── requirements.txt
│
├── frontend/
│   ├── src/app/                # Next.js pages
│   ├── src/components/         # React components
│   └── src/hooks/              # Custom hooks (health, calibration)
│
├── docs/
│   └── PLC_INTEGRATION_GUIDE.md
│
├── scripts/
│   ├── deploy.sh               # RPI5 deployment
│   └── health-check.sh
│
├── deploy/
│   ├── vision-backend.service
│   └── dashboard.service
│
└── logs/                       # Rotating log files
```

---

## 🔍 API Reference

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/health` | GET | System health check |
| `/api/image/last` | GET | Last captured inspection image |
| `/api/image/capture` | GET | Manual test capture |
| `/api/camera/status` | GET | Camera statistics |
| `/api/camera/test` | GET | Test camera connection |
| `/api/plc/status` | GET | PLC connection status |
| `/api/plc/simulate` | POST | Simulate PLC trigger (testing) |
| `/api/inspect/latest` | GET | Latest inspection result |
| `/api/detections` | GET | Detection history |
| `/api/calibration/profiles` | GET | Calibration profiles |

---

## 🚨 Error Codes

| Code | Meaning | PLC Action |
|------|---------|------------|
| 0 | No error | Normal operation |
| 1 | Camera error | Retry, check camera |
| 2 | Calibration error | Load profile, notify operator |
| 3 | Analysis error | Retry once, then manual inspect |
| 4 | Communication error | Check network |
| 5 | Timeout error | Retry, check camera focus |

---

## 📈 Performance Specs

| Metric | Value |
|--------|-------|
| **Inspection time** | 500-800ms total |
| **Image capture** | ~200ms |
| **CV analysis** | ~300-500ms |
| **CPU usage (idle)** | ~5% |
| **CPU usage (active)** | ~25% |
| **Memory usage** | ~150MB |
| **Storage per image** | ~500KB |

---

## 🛠️ Troubleshooting

### Service Commands

```bash
# Check status
sudo systemctl status vision-backend
sudo systemctl status dashboard

# View logs
sudo journalctl -u vision-backend -f

# Restart
sudo systemctl restart vision-backend
```

### Common Issues

| Issue | Solution |
|-------|----------|
| VisionSystem_Ready = FALSE | Check service is running |
| Heartbeat not toggling | Check network, restart service |
| Result always 0 | Verify MarkingDone rising edge |
| Unexpected REJECTs | Recalibrate, check lighting |

---

## 📄 License

Proprietary - Apollo Tyres Ltd. Internal Use Only.

---

## 📞 Support

**Apollo Tyres BU4 Vision System Team**

- Dashboard Docs: `http://[RPI5-IP]:3000`
- API Docs: `http://[RPI5-IP]:8000/docs`
- Logs: `/home/pi/apollo/logs/`

---

<p align="center">
  <strong>Apollo Tyres - Quality You Can Trust</strong><br>
  <em>Version 2.1.0 | December 2024</em>
</p>
