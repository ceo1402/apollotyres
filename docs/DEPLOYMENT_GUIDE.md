# Deployment Guide
## Apollo Tyres Vision QC System
### Raspberry Pi 5 Production Deployment

---

**Document Version:** 2.1.0  
**Last Updated:** December 2024  
**Target Hardware:** Raspberry Pi 5 (8GB RAM, 256GB SD)

---

## Table of Contents

1. [Hardware Setup](#1-hardware-setup)
2. [OS Installation](#2-os-installation)
3. [Network Configuration](#3-network-configuration)
4. [Software Installation](#4-software-installation)
5. [Service Configuration](#5-service-configuration)
6. [Verification](#6-verification)
7. [Maintenance](#7-maintenance)

---

## 1. Hardware Setup

### 1.1 Required Components

| Component | Specification | Purpose |
|-----------|---------------|---------|
| Raspberry Pi 5 | 8GB RAM | Main compute unit |
| microSD Card | 256GB Class 10 | OS and application storage |
| USB-C Power Supply | 5V 5A (27W) | Power (use official PSU) |
| Camera | Logitech C922 Pro | Image capture |
| Ethernet Cable | Cat6, appropriate length | PLC connection |
| Cooling | Active cooling case | 24/7 operation |

### 1.2 Physical Setup

```
┌─────────────────────────────────────────────────────────────┐
│                    RASPBERRY PI 5 CONNECTIONS               │
│                                                             │
│    ┌─────────────┐                                          │
│    │   USB-C     │◄── 5V 5A Power Supply                    │
│    │   POWER     │                                          │
│    └─────────────┘                                          │
│                                                             │
│    ┌─────────────┐                                          │
│    │   USB 3.0   │◄── Logitech C922 Pro Camera              │
│    │   (Blue)    │                                          │
│    └─────────────┘                                          │
│                                                             │
│    ┌─────────────┐                                          │
│    │   LAN       │◄── Cat6 Cable to PLC (192.168.1.100)     │
│    │   (RJ45)    │                                          │
│    └─────────────┘                                          │
│                                                             │
│    ┌─────────────┐                                          │
│    │   microSD   │◄── 256GB Card with OS                    │
│    └─────────────┘                                          │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

### 1.3 Mounting Considerations

- Mount in industrial enclosure (IP54 minimum)
- Ensure adequate ventilation for active cooling
- Position camera with clear view of tyre marking area
- Secure all cables with strain relief
- Label all connections

---

## 2. OS Installation

### 2.1 Download Raspberry Pi OS

1. Download Raspberry Pi Imager from https://www.raspberrypi.com/software/
2. Select: **Raspberry Pi OS (64-bit)** - Full version with desktop
3. Select your 256GB microSD card
4. Click the gear icon for advanced options

### 2.2 Configure in Imager (Advanced Options)

```
☑ Set hostname: apollo-vision
☑ Enable SSH (Use password authentication)
☑ Set username and password:
    Username: pi
    Password: [secure password]
☑ Configure wireless LAN: [Optional - for initial setup]
☑ Set locale settings:
    Time zone: Asia/Kolkata
    Keyboard layout: us
```

### 2.3 First Boot Setup

1. Insert microSD card into RPI5
2. Connect keyboard, mouse, monitor (for initial setup)
3. Power on
4. Complete initial setup wizard
5. Run system update:

```bash
sudo apt update && sudo apt upgrade -y
sudo reboot
```

---

## 3. Network Configuration

### 3.1 Configure Static IP

Edit network configuration:

```bash
sudo nmcli con mod "Wired connection 1" \
    ipv4.addresses 192.168.1.200/24 \
    ipv4.gateway 192.168.1.1 \
    ipv4.dns "8.8.8.8,8.8.4.4" \
    ipv4.method manual

sudo nmcli con up "Wired connection 1"
```

### 3.2 Verify Network

```bash
# Check IP address
ip addr show eth0

# Test PLC connectivity
ping -c 4 192.168.1.100
```

### 3.3 Configure Firewall (Optional)

```bash
# Allow dashboard and API ports
sudo ufw allow 3000/tcp
sudo ufw allow 8000/tcp
sudo ufw enable
```

---

## 4. Software Installation

### 4.1 Install System Dependencies

```bash
# Update package list
sudo apt update

# Install Python and build tools
sudo apt install -y python3-full python3-pip python3-venv

# Install OpenCV dependencies
sudo apt install -y libopencv-dev python3-opencv

# Install Node.js 20.x
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs

# Install Git
sudo apt install -y git
```

### 4.2 Clone Repository

```bash
cd /home/pi
git clone https://github.com/ceo1402/apollotyres.git apollo
cd apollo
```

### 4.3 Install Backend

```bash
cd /home/pi/apollo/backend

# Create virtual environment
python3 -m venv venv
source venv/bin/activate

# Install Python dependencies
pip install --upgrade pip
pip install -r requirements.txt

# Test backend starts
python main.py
# Press Ctrl+C to stop after confirming it starts
```

### 4.4 Install Frontend

```bash
cd /home/pi/apollo/frontend

# Install Node dependencies
npm install

# Build production version
npm run build
```

### 4.5 Create Required Directories

```bash
mkdir -p /home/pi/apollo/logs
mkdir -p /home/pi/apollo/backend/captures
mkdir -p /home/pi/apollo/backend/uploads/samples
mkdir -p /home/pi/apollo/backend/uploads/reference
```

---

## 5. Service Configuration

### 5.1 Run Deployment Script

```bash
cd /home/pi/apollo
sudo bash scripts/deploy.sh
```

This script will:
- Install systemd services
- Configure log rotation
- Enable auto-start on boot
- Start both services

### 5.2 Manual Service Installation (Alternative)

If the script fails, install services manually:

```bash
# Copy service files
sudo cp /home/pi/apollo/deploy/vision-backend.service /etc/systemd/system/
sudo cp /home/pi/apollo/deploy/dashboard.service /etc/systemd/system/

# Set permissions
sudo chmod 644 /etc/systemd/system/vision-backend.service
sudo chmod 644 /etc/systemd/system/dashboard.service

# Reload systemd
sudo systemctl daemon-reload

# Enable services
sudo systemctl enable vision-backend.service
sudo systemctl enable dashboard.service

# Start services
sudo systemctl start vision-backend.service
sudo systemctl start dashboard.service
```

### 5.3 Configure Log Rotation

```bash
sudo cp /home/pi/apollo/deploy/logrotate-apollo /etc/logrotate.d/apollo
```

### 5.4 Environment Variables (Optional)

Create environment file for custom settings:

```bash
sudo nano /etc/apollo-vision.env
```

Add:
```
PLC_IP_ADDRESS=192.168.1.100
PLC_SLOT=0
PLC_ENABLED=true
CAMERA_INDEX=0
LOG_LEVEL=INFO
```

Update service file to use environment:
```bash
sudo nano /etc/systemd/system/vision-backend.service
```

Add under `[Service]`:
```
EnvironmentFile=/etc/apollo-vision.env
```

---

## 6. Verification

### 6.1 Check Services

```bash
# Check backend status
sudo systemctl status vision-backend

# Check dashboard status
sudo systemctl status dashboard

# View backend logs
sudo journalctl -u vision-backend -f

# View dashboard logs
sudo journalctl -u dashboard -f
```

### 6.2 Test Endpoints

```bash
# Health check
curl http://localhost:8000/health

# Camera status
curl http://localhost:8000/api/camera/status

# PLC status
curl http://localhost:8000/api/plc/status

# Test capture
curl http://localhost:8000/api/image/capture --output test.jpg
```

### 6.3 Access Dashboard

Open browser and navigate to:
- Dashboard: `http://192.168.1.200:3000`
- API Docs: `http://192.168.1.200:8000/docs`

Default login:
- Username: `BU4Apollo`
- Password: `BU4Admin@123`

### 6.4 Verify Camera

```bash
# List video devices
ls -la /dev/video*

# Test camera in Python
python3 -c "
import cv2
cap = cv2.VideoCapture(0)
print('Camera opened:', cap.isOpened())
ret, frame = cap.read()
print('Frame captured:', ret)
if ret:
    print('Resolution:', frame.shape)
cap.release()
"
```

---

## 7. Maintenance

### 7.1 Service Commands

```bash
# Stop services
sudo systemctl stop vision-backend dashboard

# Start services
sudo systemctl start vision-backend dashboard

# Restart services
sudo systemctl restart vision-backend dashboard

# Disable auto-start
sudo systemctl disable vision-backend dashboard

# Enable auto-start
sudo systemctl enable vision-backend dashboard
```

### 7.2 Log Management

```bash
# View logs
sudo journalctl -u vision-backend --since "1 hour ago"

# View application logs
tail -f /home/pi/apollo/logs/apollo.main.log

# Clear old logs
sudo journalctl --vacuum-time=7d
```

### 7.3 Database Backup

```bash
# Backup database
cp /home/pi/apollo/backend/apollo.db /home/pi/apollo/backup/apollo_$(date +%Y%m%d).db

# Automated daily backup (add to crontab)
crontab -e
# Add line:
0 2 * * * cp /home/pi/apollo/backend/apollo.db /home/pi/apollo/backup/apollo_$(date +\%Y\%m\%d).db
```

### 7.4 System Updates

```bash
# Update OS
sudo apt update && sudo apt upgrade -y

# Update application
cd /home/pi/apollo
git pull origin main

# Reinstall dependencies if needed
cd backend && source venv/bin/activate && pip install -r requirements.txt
cd ../frontend && npm install && npm run build

# Restart services
sudo systemctl restart vision-backend dashboard
```

### 7.5 Monitoring

Create a simple monitoring script:

```bash
nano /home/pi/apollo/scripts/monitor.sh
```

```bash
#!/bin/bash
# Simple health monitor

while true; do
    # Check backend
    if ! curl -s http://localhost:8000/health > /dev/null; then
        echo "$(date): Backend down, restarting..."
        sudo systemctl restart vision-backend
    fi
    
    # Check dashboard
    if ! curl -s http://localhost:3000 > /dev/null; then
        echo "$(date): Dashboard down, restarting..."
        sudo systemctl restart dashboard
    fi
    
    sleep 60
done
```

### 7.6 Troubleshooting

| Issue | Command | Solution |
|-------|---------|----------|
| Service won't start | `journalctl -u vision-backend -n 50` | Check logs for errors |
| Camera not found | `ls /dev/video*` | Reconnect USB, check permissions |
| Permission denied | `sudo chown -R pi:pi /home/pi/apollo` | Fix file ownership |
| Port in use | `sudo lsof -i :8000` | Kill conflicting process |
| Out of disk space | `df -h` | Clean logs, old captures |

---

## Quick Reference Card

### Service Management
```bash
sudo systemctl start/stop/restart/status vision-backend
sudo systemctl start/stop/restart/status dashboard
```

### Logs
```bash
sudo journalctl -u vision-backend -f
tail -f /home/pi/apollo/logs/apollo.main.log
```

### Network
```bash
ip addr show eth0
ping 192.168.1.100
curl http://localhost:8000/health
```

### Camera
```bash
ls /dev/video*
curl http://localhost:8000/api/camera/test
```

### URLs
- Dashboard: http://192.168.1.200:3000
- API: http://192.168.1.200:8000
- API Docs: http://192.168.1.200:8000/docs

---

<p align="center">
<strong>Apollo Tyres - Quality You Can Trust</strong>
</p>
