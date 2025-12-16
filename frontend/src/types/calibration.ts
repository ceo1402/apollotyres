export interface CameraCalibration {
  distanceFromTyre: number; // mm
  angle: number; // degrees
  fov: number; // degrees
  referenceImageUrl: string | null;
  markedPosition: { x: number; y: number } | null; // position on reference image (0-1 normalized)
}

export interface PaintMarkStandards {
  diameterMm: number; // default 12mm
  diameterToleranceMm: number; // +/- tolerance
  circularityThreshold: number; // 0-1, how round (1 = perfect circle)
  fillCompletenessPercent: number; // minimum fill %
  colorToleranceHue: number; // HSV hue tolerance
  colorToleranceSaturation: number;
  minContrastRatio: number;
}

export interface QualityThresholds {
  edgeSharpnessMin: number; // 0-1
  bleedTolerancePercent: number; // max allowed bleed %
  positionAccuracyMm: number; // max deviation from expected position
  sizeVariancePercent: number; // max size deviation %
}

export interface ColorRange {
  hueMin: number;
  hueMax: number;
  saturationMin: number;
  saturationMax: number;
  valueMin: number;
  valueMax: number;
}

export interface ColorCalibration {
  red: ColorRange;
  yellow: ColorRange;
}

export interface CalibrationSample {
  id: string;
  imageUrl: string;
  type: 'accepted' | 'rejected';
  uploadedAt: Date;
  analyzed: boolean;
  features?: {
    circularity: number;
    fillPercent: number;
    edgeSharpness: number;
    colorMatch: number;
    sizeVariance: number;
  };
}

export interface CalibrationProfile {
  id: string;
  name: string;
  description: string;
  createdAt: Date;
  updatedAt: Date;
  isActive: boolean;
  camera: CameraCalibration;
  paintMark: PaintMarkStandards;
  quality: QualityThresholds;
  colors: ColorCalibration;
  samples: {
    accepted: CalibrationSample[];
    rejected: CalibrationSample[];
  };
  autoCalibrated: boolean;
  version: number;
}

export interface CalibrationProfileSummary {
  id: string;
  name: string;
  isActive: boolean;
}

export interface CalibrationState {
  currentProfile: CalibrationProfile | null;
  profiles: CalibrationProfileSummary[];
  isDirty: boolean;
  isCalibrating: boolean;
  calibrationProgress: number;
  lastSaved: Date | null;
}

// Default values
export const DEFAULT_CAMERA_CALIBRATION: CameraCalibration = {
  distanceFromTyre: 300,
  angle: 90,
  fov: 60,
  referenceImageUrl: null,
  markedPosition: null,
};

export const DEFAULT_PAINT_MARK_STANDARDS: PaintMarkStandards = {
  diameterMm: 12,
  diameterToleranceMm: 1.5,
  circularityThreshold: 0.85,
  fillCompletenessPercent: 90,
  colorToleranceHue: 15,
  colorToleranceSaturation: 30,
  minContrastRatio: 3.0,
};

export const DEFAULT_QUALITY_THRESHOLDS: QualityThresholds = {
  edgeSharpnessMin: 0.7,
  bleedTolerancePercent: 5,
  positionAccuracyMm: 2,
  sizeVariancePercent: 15,
};

export const DEFAULT_COLOR_CALIBRATION: ColorCalibration = {
  red: {
    hueMin: 0,
    hueMax: 10,
    saturationMin: 150,
    saturationMax: 255,
    valueMin: 100,
    valueMax: 255,
  },
  yellow: {
    hueMin: 20,
    hueMax: 40,
    saturationMin: 150,
    saturationMax: 255,
    valueMin: 150,
    valueMax: 255,
  },
};

export function createDefaultProfile(name: string = 'Default'): CalibrationProfile {
  const now = new Date();
  return {
    id: crypto.randomUUID(),
    name,
    description: 'Default calibration profile',
    createdAt: now,
    updatedAt: now,
    isActive: true,
    camera: { ...DEFAULT_CAMERA_CALIBRATION },
    paintMark: { ...DEFAULT_PAINT_MARK_STANDARDS },
    quality: { ...DEFAULT_QUALITY_THRESHOLDS },
    colors: { ...DEFAULT_COLOR_CALIBRATION },
    samples: {
      accepted: [],
      rejected: [],
    },
    autoCalibrated: false,
    version: 1,
  };
}
