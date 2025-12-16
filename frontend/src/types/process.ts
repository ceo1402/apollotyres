export type DotType = 'circular-yellow' | 'circular-red' | 'donut-yellow' | 'donut-red' | 'none';

export interface PLCInstruction {
  id: string;
  timestamp: Date;
  dots: DotType[];
  tyreId: string;
}

export interface InspectionResult {
  id: string;
  tyreId: string;
  instructionId: string;
  passed: boolean;
  defects: string[];
  confidence: number;
  timestamp: Date;
}

export type ProcessStage = 
  | 'idle'
  | 'tyre-incoming'
  | 'plc-detection'
  | 'instruction-sent'
  | 'stamping'
  | 'inspection'
  | 'result-pass'
  | 'result-fail'
  | 'tyre-proceeding'
  | 'tyre-stopped';

export interface ProcessState {
  stage: ProcessStage;
  currentTyre: string | null;
  currentInstruction: PLCInstruction | null;
  inspectionResult: InspectionResult | null;
  conveyorRunning: boolean;
  alertActive: boolean;
}

export interface LogEntry {
  id: string;
  timestamp: Date;
  type: 'info' | 'success' | 'warning' | 'error' | 'plc' | 'iot';
  message: string;
  data?: Record<string, unknown>;
}
