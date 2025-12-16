'use client';

import { useRef, useEffect, useState } from 'react';
import { OrbitControls, Environment, Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ProcessStage, DotType } from '@/types/process';

interface ProcessSceneProps {
  stage: ProcessStage;
  dots: DotType[];
}

// Conveyor Belt
function ConveyorBelt({ running }: { running: boolean }) {
  const [offset, setOffset] = useState(0);

  useFrame((_, delta) => {
    if (running) {
      setOffset(o => (o + delta * 0.5) % 1);
    }
  });

  return (
    <group position={[0, 0, 0]}>
      {/* Main belt surface */}
      <mesh position={[0, 0.1, 0]} receiveShadow>
        <boxGeometry args={[12, 0.1, 1.8]} />
        <meshStandardMaterial color="#333" metalness={0.3} roughness={0.8} />
      </mesh>
      
      {/* Belt lines (animated) */}
      {Array.from({ length: 30 }).map((_, i) => (
        <mesh 
          key={i} 
          position={[-7 + ((i * 0.5 + offset * 0.5) % 15), 0.16, 0]}
        >
          <boxGeometry args={[0.05, 0.02, 1.7]} />
          <meshStandardMaterial color="#222" />
        </mesh>
      ))}
      
      {/* Side rails */}
      <mesh position={[0, 0.25, 0.95]}>
        <boxGeometry args={[12, 0.2, 0.1]} />
        <meshStandardMaterial color="#e31837" metalness={0.5} roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.25, -0.95]}>
        <boxGeometry args={[12, 0.2, 0.1]} />
        <meshStandardMaterial color="#e31837" metalness={0.5} roughness={0.5} />
      </mesh>
      
      {/* Support legs */}
      {[-5, -2.5, 0, 2.5, 5].map((x) => (
        <group key={x}>
          <mesh position={[x, -0.25, 0.7]}>
            <boxGeometry args={[0.15, 0.6, 0.15]} />
            <meshStandardMaterial color="#444" metalness={0.6} />
          </mesh>
          <mesh position={[x, -0.25, -0.7]}>
            <boxGeometry args={[0.15, 0.6, 0.15]} />
            <meshStandardMaterial color="#444" metalness={0.6} />
          </mesh>
        </group>
      ))}
      
      {/* Rollers */}
      {[-5.5, -3, -0.5, 2, 4.5].map((x, i) => (
        <mesh key={i} position={[x, 0.05, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.08, 0.08, 1.9, 16]} />
          <meshStandardMaterial color="#555" metalness={0.7} roughness={0.3} />
        </mesh>
      ))}
    </group>
  );
}

// Tyre Component - Flat tyre lying on conveyor with dots on top face
function Tyre({ position, showDots, dots }: { position: [number, number, number]; showDots: boolean; dots: DotType[] }) {
  // Dot positions on TOP of the tyre (flat face facing up)
  const dotPositions: [number, number, number][] = [
    [-0.2, 0.12, -0.2],
    [0.2, 0.12, -0.2],
    [-0.2, 0.12, 0.2],
    [0.2, 0.12, 0.2],
  ];

  return (
    <group position={position}>
      {/* Flat tyre - lying horizontally on conveyor */}
      {/* Outer tyre ring */}
      <mesh rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
        <torusGeometry args={[0.45, 0.15, 24, 48]} />
        <meshStandardMaterial color="#1a1a1a" roughness={0.95} />
      </mesh>
      
      {/* Tyre sidewall - top face (where dots go) */}
      <mesh position={[0, 0.1, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <ringGeometry args={[0.15, 0.58, 48]} />
        <meshStandardMaterial color="#222222" roughness={0.9} side={THREE.DoubleSide} />
      </mesh>
      
      {/* Tyre sidewall - bottom face */}
      <mesh position={[0, -0.1, 0]} rotation={[Math.PI / 2, 0, 0]} receiveShadow>
        <ringGeometry args={[0.15, 0.58, 48]} />
        <meshStandardMaterial color="#222222" roughness={0.9} side={THREE.DoubleSide} />
      </mesh>
      
      {/* Inner rim */}
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.15, 0.03, 16, 32]} />
        <meshStandardMaterial color="#444" metalness={0.8} roughness={0.3} />
      </mesh>
      
      {/* Tread pattern lines */}
      {Array.from({ length: 24 }).map((_, i) => {
        const angle = (i / 24) * Math.PI * 2;
        const x = Math.cos(angle) * 0.45;
        const z = Math.sin(angle) * 0.45;
        return (
          <mesh key={i} position={[x, 0, z]} rotation={[0, -angle, Math.PI / 2]}>
            <boxGeometry args={[0.02, 0.3, 0.02]} />
            <meshStandardMaterial color="#111" />
          </mesh>
        );
      })}
      
      {/* Dot markers on TOP of tyre face */}
      {showDots && (
        <group>
          {dots.slice(0, 4).map((dot, i) => {
            if (dot === 'none') return null;
            const isYellow = dot.includes('yellow');
            const isDonut = dot.includes('donut');
            const color = isYellow ? '#FFD700' : '#e31837';
            
            return (
              <group key={i} position={dotPositions[i]}>
                {/* Main dot - facing UP */}
                <mesh rotation={[-Math.PI / 2, 0, 0]}>
                  <circleGeometry args={[0.05, 32]} />
                  <meshStandardMaterial 
                    color={color} 
                    emissive={color} 
                    emissiveIntensity={0.8}
                    side={THREE.DoubleSide}
                  />
                </mesh>
                {/* Donut hole */}
                {isDonut && (
                  <mesh position={[0, 0.001, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                    <circleGeometry args={[0.02, 32]} />
                    <meshStandardMaterial color="#222" side={THREE.DoubleSide} />
                  </mesh>
                )}
              </group>
            );
          })}
        </group>
      )}
    </group>
  );
}

// Robotic Arm
function RoboticArm({ stamping, position }: { stamping: boolean; position: [number, number, number] }) {
  const [armY, setArmY] = useState(0);
  const [stampPhase, setStampPhase] = useState(0);

  useFrame((_, delta) => {
    if (stamping) {
      setStampPhase(p => {
        const newP = p + delta * 2;
        if (newP > Math.PI * 2) return 0;
        return newP;
      });
      setArmY(Math.sin(stampPhase) * 0.4);
    } else {
      setArmY(y => THREE.MathUtils.lerp(y, 0, delta * 5));
      setStampPhase(0);
    }
  });

  return (
    <group position={position}>
      {/* Base pillar */}
      <mesh position={[0, 1, -0.8]} castShadow>
        <boxGeometry args={[0.4, 2, 0.4]} />
        <meshStandardMaterial color="#444" metalness={0.7} roughness={0.3} />
      </mesh>
      
      {/* Top mount */}
      <mesh position={[0, 2.1, -0.8]}>
        <boxGeometry args={[0.6, 0.2, 0.6]} />
        <meshStandardMaterial color="#333" metalness={0.6} />
      </mesh>
      
      {/* Horizontal arm */}
      <group position={[0, 2 - armY * 0.3, 0]}>
        <mesh position={[0, 0, -0.4]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.08, 0.08, 0.8, 16]} />
          <meshStandardMaterial color="#e31837" metalness={0.5} roughness={0.4} />
        </mesh>
      </group>
      
      {/* Vertical stamp arm */}
      <group position={[0, 1.5 - armY, 0]}>
        <mesh castShadow>
          <cylinderGeometry args={[0.06, 0.06, 1, 16]} />
          <meshStandardMaterial color="#666" metalness={0.7} roughness={0.3} />
        </mesh>
        
        {/* Stamp head */}
        <mesh position={[0, -0.55, 0]} castShadow>
          <cylinderGeometry args={[0.15, 0.12, 0.15, 32]} />
          <meshStandardMaterial 
            color="#e31837" 
            metalness={0.6} 
            roughness={0.4}
            emissive={stamping ? "#e31837" : "#000"}
            emissiveIntensity={stamping ? 0.5 : 0}
          />
        </mesh>
      </group>
      
      {/* Bottom support */}
      <mesh position={[0, 0.15, 0]}>
        <cylinderGeometry args={[0.2, 0.25, 0.3, 32]} />
        <meshStandardMaterial color="#333" metalness={0.5} />
      </mesh>
    </group>
  );
}

// CCTV Camera
function CCTVCamera({ position, active }: { position: [number, number, number]; active: boolean }) {
  return (
    <group position={position}>
      <mesh position={[0, 0.5, 0]}>
        <cylinderGeometry args={[0.03, 0.03, 1, 8]} />
        <meshStandardMaterial color="#444" metalness={0.6} />
      </mesh>
      <mesh position={[0, 0, 0]} rotation={[0.3, 0, 0]}>
        <boxGeometry args={[0.2, 0.15, 0.3]} />
        <meshStandardMaterial color="#222" metalness={0.5} roughness={0.5} />
      </mesh>
      <mesh position={[0, -0.02, 0.18]} rotation={[0.3, 0, 0]}>
        <cylinderGeometry args={[0.05, 0.06, 0.08, 32]} />
        <meshStandardMaterial 
          color={active ? "#00ff00" : "#111"}
          emissive={active ? "#00ff00" : "#000"}
          emissiveIntensity={active ? 2 : 0}
          metalness={0.8}
        />
      </mesh>
      <mesh position={[0.07, 0.05, 0.15]}>
        <sphereGeometry args={[0.015, 16, 16]} />
        <meshStandardMaterial 
          color={active ? "#00ff00" : "#330000"}
          emissive={active ? "#00ff00" : "#000"}
          emissiveIntensity={active ? 3 : 0}
        />
      </mesh>
    </group>
  );
}

// PLC Box
function PLCBox({ position, active }: { position: [number, number, number]; active: boolean }) {
  return (
    <group position={position}>
      <mesh castShadow>
        <boxGeometry args={[0.6, 1, 0.4]} />
        <meshStandardMaterial color="#2a4a6a" metalness={0.3} roughness={0.7} />
      </mesh>
      <mesh position={[0, 0, 0.21]}>
        <boxGeometry args={[0.5, 0.9, 0.02]} />
        <meshStandardMaterial color="#3a5a7a" metalness={0.4} roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.3, 0.23]}>
        <boxGeometry args={[0.35, 0.08, 0.01]} />
        <meshStandardMaterial color="#cc0000" />
      </mesh>
      <mesh position={[-0.15, -0.2, 0.22]}>
        <sphereGeometry args={[0.025, 16, 16]} />
        <meshStandardMaterial color="#00ff00" emissive="#00ff00" emissiveIntensity={0.5} />
      </mesh>
      <mesh position={[0, -0.2, 0.22]}>
        <sphereGeometry args={[0.025, 16, 16]} />
        <meshStandardMaterial 
          color={active ? "#ffff00" : "#333300"}
          emissive={active ? "#ffff00" : "#000"}
          emissiveIntensity={active ? 2 : 0}
        />
      </mesh>
      <mesh position={[0.15, -0.2, 0.22]}>
        <sphereGeometry args={[0.025, 16, 16]} />
        <meshStandardMaterial color="#333" />
      </mesh>
    </group>
  );
}

// Sensor Gate
function SensorGate({ position, active }: { position: [number, number, number]; active: boolean }) {
  return (
    <group position={position}>
      <mesh position={[0, 0.4, 0.9]}>
        <boxGeometry args={[0.1, 0.8, 0.1]} />
        <meshStandardMaterial color="#444" metalness={0.6} />
      </mesh>
      <mesh position={[0, 0.4, -0.9]}>
        <boxGeometry args={[0.1, 0.8, 0.1]} />
        <meshStandardMaterial color="#444" metalness={0.6} />
      </mesh>
      <mesh position={[0, 0.5, 0.85]}>
        <boxGeometry args={[0.08, 0.12, 0.08]} />
        <meshStandardMaterial 
          color={active ? "#00ff00" : "#222"}
          emissive={active ? "#00ff00" : "#000"}
          emissiveIntensity={active ? 1.5 : 0}
        />
      </mesh>
      <mesh position={[0, 0.5, -0.85]}>
        <boxGeometry args={[0.08, 0.12, 0.08]} />
        <meshStandardMaterial 
          color={active ? "#00ff00" : "#222"}
          emissive={active ? "#00ff00" : "#000"}
          emissiveIntensity={active ? 1.5 : 0}
        />
      </mesh>
      {active && (
        <mesh position={[0, 0.5, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.005, 0.005, 1.6, 8]} />
          <meshBasicMaterial color="#00ff00" transparent opacity={0.6} />
        </mesh>
      )}
    </group>
  );
}

// Status Tower Light
function StatusLight({ position, status }: { position: [number, number, number]; status: 'idle' | 'working' | 'pass' | 'fail' }) {
  return (
    <group position={position}>
      <mesh position={[0, 0.75, 0]}>
        <cylinderGeometry args={[0.04, 0.04, 1.5, 8]} />
        <meshStandardMaterial color="#333" metalness={0.6} />
      </mesh>
      <mesh position={[0, 1.6, 0]}>
        <cylinderGeometry args={[0.08, 0.08, 0.15, 16]} />
        <meshStandardMaterial 
          color="#ff0000"
          emissive="#ff0000"
          emissiveIntensity={status === 'fail' ? 2 : 0.1}
          transparent
          opacity={status === 'fail' ? 1 : 0.5}
        />
      </mesh>
      <mesh position={[0, 1.4, 0]}>
        <cylinderGeometry args={[0.08, 0.08, 0.15, 16]} />
        <meshStandardMaterial 
          color="#ffff00"
          emissive="#ffff00"
          emissiveIntensity={status === 'working' ? 2 : 0.1}
          transparent
          opacity={status === 'working' ? 1 : 0.5}
        />
      </mesh>
      <mesh position={[0, 1.2, 0]}>
        <cylinderGeometry args={[0.08, 0.08, 0.15, 16]} />
        <meshStandardMaterial 
          color="#00ff00"
          emissive="#00ff00"
          emissiveIntensity={status === 'pass' || status === 'idle' ? 2 : 0.1}
          transparent
          opacity={status === 'pass' || status === 'idle' ? 1 : 0.5}
        />
      </mesh>
    </group>
  );
}

// Safety Enclosure
function SafetyEnclosure() {
  return (
    <group>
      <mesh position={[0, 1.5, -2]} receiveShadow>
        <boxGeometry args={[14, 3, 0.1]} />
        <meshStandardMaterial color="#1a1a2e" metalness={0.2} roughness={0.8} />
      </mesh>
      <mesh position={[-7, 1.5, 0]} rotation={[0, Math.PI / 2, 0]} receiveShadow>
        <boxGeometry args={[4, 3, 0.1]} />
        <meshStandardMaterial color="#1a1a2e" metalness={0.2} roughness={0.8} />
      </mesh>
      <mesh position={[7, 1.5, 0]} rotation={[0, Math.PI / 2, 0]} receiveShadow>
        <boxGeometry args={[4, 3, 0.1]} />
        <meshStandardMaterial color="#1a1a2e" metalness={0.2} roughness={0.8} />
      </mesh>
      <mesh position={[0, -0.55, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[16, 6]} />
        <meshStandardMaterial color="#2a2a2a" metalness={0.1} roughness={0.9} />
      </mesh>
      <mesh position={[0, -0.54, 1.5]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[14, 0.1]} />
        <meshStandardMaterial color="#ffcc00" emissive="#ffcc00" emissiveIntensity={0.3} />
      </mesh>
    </group>
  );
}

// 3D Label
function Label3D({ text, position, color = '#ffffff', visible = true }: { 
  text: string; 
  position: [number, number, number]; 
  color?: string;
  visible?: boolean;
}) {
  if (!visible) return null;
  
  return (
    <Html position={position} center distanceFactor={10} zIndexRange={[0, 0]}>
      <div 
        className="px-3 py-2 rounded-lg text-sm font-bold whitespace-nowrap pointer-events-none select-none"
        style={{ 
          background: 'rgba(0,0,0,0.8)', 
          border: `2px solid ${color}`,
          color: color,
          boxShadow: `0 0 20px ${color}66`,
        }}
      >
        {text}
      </div>
    </Html>
  );
}

// MAIN SCENE
export default function ProcessScene({ stage, dots }: ProcessSceneProps) {
  const [tyreX, setTyreX] = useState(-6);
  const [showDots, setShowDots] = useState(false);
  
  const isConveyorRunning = ['tyre-incoming', 'plc-detection', 'instruction-sent', 'tyre-proceeding'].includes(stage);
  const isStamping = stage === 'stamping';
  const isInspecting = stage === 'inspection';
  const isPLCActive = ['plc-detection', 'instruction-sent'].includes(stage);
  const isSensorActive = ['tyre-incoming', 'plc-detection'].includes(stage) && tyreX > -4 && tyreX < -2;
  
  const statusLight = stage === 'result-fail' ? 'fail' 
    : stage === 'result-pass' ? 'pass'
    : ['stamping', 'inspection'].includes(stage) ? 'working'
    : 'idle';

  useEffect(() => {
    if (stage === 'idle') {
      setTyreX(-6);
      setShowDots(false);
    }
  }, [stage]);

  useFrame((_, delta) => {
    const speed = delta * 2;

    switch (stage) {
      case 'tyre-incoming':
        if (tyreX < -3) setTyreX(x => Math.min(x + speed, -3));
        break;
      case 'plc-detection':
        if (tyreX < -1.5) setTyreX(x => Math.min(x + speed * 0.3, -1.5));
        break;
      case 'instruction-sent':
        if (tyreX < 0) setTyreX(x => Math.min(x + speed * 0.8, 0));
        break;
      case 'stamping':
        setTyreX(0);
        if (!showDots) setTimeout(() => setShowDots(true), 1500);
        break;
      case 'inspection':
      case 'result-pass':
      case 'result-fail':
        setTyreX(0);
        setShowDots(true);
        break;
      case 'tyre-proceeding':
        setShowDots(true);
        if (tyreX < 6) setTyreX(x => Math.min(x + speed * 1.5, 6));
        break;
    }
  });

  return (
    <>
      <ambientLight intensity={0.4} />
      <directionalLight position={[5, 10, 5]} intensity={1} castShadow shadow-mapSize={[2048, 2048]} />
      <pointLight position={[-5, 5, 3]} intensity={0.3} />
      <pointLight position={[5, 5, 3]} intensity={0.3} />
      
      {stage === 'result-fail' && <pointLight position={[0, 3, 0]} intensity={3} color="#ff0000" />}
      {stage === 'result-pass' && <pointLight position={[0, 3, 0]} intensity={2} color="#00ff00" />}
      {isInspecting && <pointLight position={[2, 2, 0]} intensity={2} color="#00ffff" />}

      <SafetyEnclosure />
      <ConveyorBelt running={isConveyorRunning} />
      <Tyre position={[tyreX, 0.55, 0]} showDots={showDots} dots={dots} />
      <SensorGate position={[-3, 0, 0]} active={isSensorActive} />
      <RoboticArm stamping={isStamping} position={[0, 0, 0]} />
      <CCTVCamera position={[2, 1.8, -1.2]} active={isInspecting} />
      <CCTVCamera position={[-1, 1.8, -1.2]} active={isInspecting} />
      <PLCBox position={[4, 0.5, -1.5]} active={isPLCActive} />
      <StatusLight position={[5, 0, -1]} status={statusLight} />
      
      <Label3D text="→ Tyre Entering" position={[tyreX, 1.5, 0]} color="#3b82f6" visible={stage === 'tyre-incoming'} />
      <Label3D text="📡 PLC Sensor Triggered" position={[-3, 1.5, 0]} color="#8b5cf6" visible={stage === 'plc-detection'} />
      <Label3D text="📤 Allen Bradley → Robotic Arm" position={[2, 2, -1]} color="#a855f7" visible={stage === 'instruction-sent'} />
      <Label3D text="🔨 Stamping Dots" position={[0, 2.5, 0]} color="#f59e0b" visible={stage === 'stamping'} />
      <Label3D text="📷 Vision ML Inspection" position={[0.5, 2.5, -0.5]} color="#06b6d4" visible={stage === 'inspection'} />
      <Label3D text="✓ QUALITY PASSED" position={[0, 2, 0]} color="#22c55e" visible={stage === 'result-pass'} />
      <Label3D text="✗ DEFECT - REJECTED" position={[0, 2, 0]} color="#ef4444" visible={stage === 'result-fail'} />
      <Label3D text="→ Proceeding" position={[tyreX, 1.5, 0]} color="#22c55e" visible={stage === 'tyre-proceeding'} />
      <Label3D text="Allen Bradley PLC" position={[4, 1.3, -1.2]} color="#666666" />
      
      <Environment preset="warehouse" />
      
      <OrbitControls 
        enablePan={true}
        enableZoom={true}
        enableRotate={true}
        minDistance={4}
        maxDistance={18}
        minPolarAngle={0.3}
        maxPolarAngle={Math.PI / 2.1}
        target={[0, 0.5, 0]}
        rotateSpeed={0.5}
        zoomSpeed={0.7}
        panSpeed={0.5}
      />
    </>
  );
}
