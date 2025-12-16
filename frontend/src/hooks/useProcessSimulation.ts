'use client';

import { useState, useCallback } from 'react';
import { ProcessState, ProcessStage, PLCInstruction, InspectionResult, LogEntry, DotType } from '@/types/process';

const generateId = () => Math.random().toString(36).substring(2, 9);

// API Base URL
const API_BASE = 'http://localhost:8000';

export function useProcessSimulation() {
  const [state, setState] = useState<ProcessState>({
    stage: 'idle',
    currentTyre: null,
    currentInstruction: null,
    inspectionResult: null,
    conveyorRunning: false,
    alertActive: false,
  });

  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [stats, setStats] = useState({
    totalInspected: 0,
    passed: 0,
    failed: 0,
    uptime: 100,
  });

  const addLog = useCallback((type: LogEntry['type'], message: string, data?: Record<string, unknown>) => {
    const entry: LogEntry = {
      id: generateId(),
      timestamp: new Date(),
      type,
      message,
      data,
    };
    setLogs(prev => [entry, ...prev].slice(0, 50));
  }, []);

  const setStage = useCallback((stage: ProcessStage) => {
    setState(prev => ({ ...prev, stage }));
  }, []);

  // Convert DotType array to BOOL flags for backend API
  const dotsToFlags = (dots: DotType[]) => {
    return {
      solid_yellow: dots.some(d => d === 'circular-yellow'),
      solid_red: dots.some(d => d === 'circular-red'),
      donut_yellow: dots.some(d => d === 'donut-yellow'),
      donut_red: dots.some(d => d === 'donut-red'),
    };
  };

  const startProcess = useCallback(async (dots: DotType[]) => {
    const tyreId = `TYR-${generateId().toUpperCase()}`;
    const instruction: PLCInstruction = {
      id: generateId(),
      timestamp: new Date(),
      dots,
      tyreId,
    };

    setState(prev => ({
      ...prev,
      stage: 'tyre-incoming',
      currentTyre: tyreId,
      currentInstruction: instruction,
      conveyorRunning: true,
      alertActive: false,
      inspectionResult: null,
    }));

    addLog('info', `New tyre ${tyreId} entering conveyor`, { tyreId });

    // Simulate process stages
    setTimeout(() => {
      setStage('plc-detection');
      addLog('plc', `PLC detected tyre ${tyreId}`, { tyreId });
    }, 2000);

    setTimeout(() => {
      setStage('instruction-sent');
      addLog('plc', `Instruction sent to robotic arm`, { 
        dots: instruction.dots,
        tyreId 
      });
    }, 3500);

    setTimeout(() => {
      setStage('stamping');
      addLog('info', `Robotic arm stamping dots: ${dots.filter(d => d !== 'none').join(', ')}`, { dots });
    }, 4500);

    setTimeout(() => {
      setStage('inspection');
      addLog('iot', `IoT camera capturing image for ML inspection`, { tyreId });
    }, 7000);

    // Call real backend API for inspection
    setTimeout(async () => {
      try {
        const flags = dotsToFlags(dots);
        
        // Call the PLC simulate endpoint which triggers the real CV pipeline
        const response = await fetch(`${API_BASE}/api/plc/simulate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tyre_id: tyreId,
            solid_yellow: flags.solid_yellow,
            solid_red: flags.solid_red,
            donut_yellow: flags.donut_yellow,
            donut_red: flags.donut_red,
            channel: 1,
            mark_angle: 0,
            mark_time: 100
          })
        });

        if (!response.ok) {
          throw new Error('Failed to run inspection');
        }

        // Wait a bit for the backend to process
        await new Promise(resolve => setTimeout(resolve, 1000));

        // Fetch the latest inspection result
        const resultResponse = await fetch(`${API_BASE}/api/inspect/latest`);
        let passed = Math.random() > 0.15; // Default fallback
        let defects: string[] = [];
        let confidence = 0.95;

        if (resultResponse.ok) {
          const data = await resultResponse.json();
          if (data.full_result) {
            passed = data.full_result.overall_result === 'ACCEPT';
            defects = data.full_result.reject_reasons || [];
            confidence = data.full_result.quality_metrics?.avg_circularity || 0.95;
          }
        }

        const result: InspectionResult = {
          id: generateId(),
          tyreId,
          instructionId: instruction.id,
          passed,
          defects,
          confidence,
          timestamp: new Date(),
        };

        setState(prev => ({
          ...prev,
          stage: passed ? 'result-pass' : 'result-fail',
          inspectionResult: result,
          alertActive: !passed,
        }));

        setStats(prev => ({
          ...prev,
          totalInspected: prev.totalInspected + 1,
          passed: passed ? prev.passed + 1 : prev.passed,
          failed: passed ? prev.failed : prev.failed + 1,
        }));

        if (passed) {
          addLog('success', `✓ Inspection PASSED - Confidence: ${(confidence * 100).toFixed(1)}%`, { result });
        } else {
          addLog('error', `✗ Inspection FAILED - Defects: ${defects.join(', ')}`, { result });
        }
      } catch (error) {
        // Fallback to simulation if backend is not available
        addLog('warning', `Backend unavailable, using simulation mode`, { error: String(error) });
        
        const passed = Math.random() > 0.15;
        const result: InspectionResult = {
          id: generateId(),
          tyreId,
          instructionId: instruction.id,
          passed,
          defects: passed ? [] : ['Circularity deviation detected', 'Surface finish irregular'],
          confidence: passed ? 0.94 + Math.random() * 0.05 : 0.65 + Math.random() * 0.2,
          timestamp: new Date(),
        };

        setState(prev => ({
          ...prev,
          stage: passed ? 'result-pass' : 'result-fail',
          inspectionResult: result,
          alertActive: !passed,
        }));

        setStats(prev => ({
          ...prev,
          totalInspected: prev.totalInspected + 1,
          passed: passed ? prev.passed + 1 : prev.passed,
          failed: passed ? prev.failed : prev.failed + 1,
        }));

        if (passed) {
          addLog('success', `✓ Inspection PASSED (Simulated) - Confidence: ${(result.confidence * 100).toFixed(1)}%`, { result });
        } else {
          addLog('error', `✗ Inspection FAILED (Simulated) - Defects: ${result.defects.join(', ')}`, { result });
        }
      }
    }, 9000);
  }, [addLog, setStage]);

  const proceedTyre = useCallback(() => {
    if (state.stage === 'result-pass') {
      setStage('tyre-proceeding');
      addLog('info', `Tyre ${state.currentTyre} proceeding on conveyor`);
      
      setTimeout(() => {
        setState(prev => ({
          ...prev,
          stage: 'idle',
          currentTyre: null,
          currentInstruction: null,
          conveyorRunning: false,
        }));
        addLog('info', 'Process complete. Ready for next tyre.');
      }, 3000);
    }
  }, [state.stage, state.currentTyre, addLog, setStage]);

  const clearAlert = useCallback(() => {
    if (state.stage === 'result-fail') {
      setState(prev => ({ ...prev, alertActive: false }));
      addLog('warning', `Alert cleared for tyre ${state.currentTyre}. Manual inspection required.`);
      
      setTimeout(() => {
        setStage('tyre-proceeding');
        addLog('info', `Tyre ${state.currentTyre} removed from line`);
        
        setTimeout(() => {
          setState(prev => ({
            ...prev,
            stage: 'idle',
            currentTyre: null,
            currentInstruction: null,
            conveyorRunning: false,
          }));
          addLog('info', 'Line cleared. Ready for next tyre.');
        }, 3000);
      }, 1000);
    }
  }, [state.stage, state.currentTyre, addLog, setStage]);

  const reset = useCallback(() => {
    setState({
      stage: 'idle',
      currentTyre: null,
      currentInstruction: null,
      inspectionResult: null,
      conveyorRunning: false,
      alertActive: false,
    });
    addLog('info', 'System reset');
  }, [addLog]);

  return {
    state,
    logs,
    stats,
    startProcess,
    proceedTyre,
    clearAlert,
    reset,
  };
}
