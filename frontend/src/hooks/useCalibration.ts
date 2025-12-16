'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import {
  CalibrationState,
  CalibrationProfile,
  CalibrationProfileSummary,
  CameraCalibration,
  PaintMarkStandards,
  QualityThresholds,
  ColorCalibration,
  createDefaultProfile,
} from '@/types/calibration';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

// Helper to convert API response to frontend format
function apiProfileToFrontend(apiProfile: any): CalibrationProfile {
  return {
    id: apiProfile.id,
    name: apiProfile.name,
    description: apiProfile.description,
    createdAt: new Date(apiProfile.createdAt),
    updatedAt: new Date(apiProfile.updatedAt),
    isActive: apiProfile.isActive,
    version: apiProfile.version,
    autoCalibrated: apiProfile.autoCalibrated,
    camera: {
      distanceFromTyre: apiProfile.camera.distanceFromTyre,
      angle: apiProfile.camera.angle,
      fov: apiProfile.camera.fov,
      referenceImageUrl: apiProfile.camera.referenceImageUrl,
      markedPosition: apiProfile.camera.markedPosition,
    },
    paintMark: {
      diameterMm: apiProfile.paintMark.diameterMm,
      diameterToleranceMm: apiProfile.paintMark.diameterToleranceMm,
      circularityThreshold: apiProfile.paintMark.circularityThreshold,
      fillCompletenessPercent: apiProfile.paintMark.fillCompletenessPercent,
      colorToleranceHue: apiProfile.paintMark.colorToleranceHue,
      colorToleranceSaturation: apiProfile.paintMark.colorToleranceSaturation,
      minContrastRatio: apiProfile.paintMark.minContrastRatio,
    },
    quality: {
      edgeSharpnessMin: apiProfile.quality.edgeSharpnessMin,
      bleedTolerancePercent: apiProfile.quality.bleedTolerancePercent,
      positionAccuracyMm: apiProfile.quality.positionAccuracyMm,
      sizeVariancePercent: apiProfile.quality.sizeVariancePercent,
    },
    colors: apiProfile.colors,
    samples: {
      accepted: (apiProfile.samples?.accepted || []).map((s: any) => ({
        id: s.id,
        imageUrl: `${API_BASE}${s.imageUrl}`,
        type: 'accepted' as const,
        uploadedAt: new Date(s.uploadedAt),
        analyzed: s.analyzed,
        features: s.features,
      })),
      rejected: (apiProfile.samples?.rejected || []).map((s: any) => ({
        id: s.id,
        imageUrl: `${API_BASE}${s.imageUrl}`,
        type: 'rejected' as const,
        uploadedAt: new Date(s.uploadedAt),
        analyzed: s.analyzed,
        features: s.features,
      })),
    },
  };
}

export function useCalibration() {
  const [state, setState] = useState<CalibrationState>({
    currentProfile: null,
    profiles: [],
    isDirty: false,
    isCalibrating: false,
    calibrationProgress: 0,
    lastSaved: null,
  });
  
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const debounceTimer = useRef<NodeJS.Timeout | null>(null);

  // Load profiles from API on mount
  useEffect(() => {
    loadProfiles();
  }, []);

  const loadProfiles = async () => {
    try {
      setIsLoading(true);
      setError(null);
      
      const response = await fetch(`${API_BASE}/api/calibration/profiles`);
      
      if (!response.ok) {
        throw new Error('Failed to load calibration profiles');
      }
      
      const apiProfiles = await response.json();
      
      if (apiProfiles.length === 0) {
        // Create default profile if none exist
        const createResponse = await fetch(`${API_BASE}/api/calibration/profiles`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Default', description: 'Default calibration profile' }),
        });
        
        if (createResponse.ok) {
          const newProfile = await createResponse.json();
          const fullProfile = await fetch(`${API_BASE}/api/calibration/profiles/${newProfile.id}`);
          const profileData = await fullProfile.json();
          const profile = apiProfileToFrontend(profileData);
          
          setState(prev => ({
            ...prev,
            profiles: [{ id: profile.id, name: profile.name, isActive: true }],
            currentProfile: profile,
          }));
        }
      } else {
        const profiles = apiProfiles.map(apiProfileToFrontend);
        const activeProfile = profiles.find((p: CalibrationProfile) => p.isActive) || profiles[0];
        
        setState(prev => ({
          ...prev,
          profiles: profiles.map((p: CalibrationProfile) => ({ id: p.id, name: p.name, isActive: p.isActive })),
          currentProfile: activeProfile,
        }));
      }
    } catch (err) {
      console.error('Failed to load profiles:', err);
      setError(err instanceof Error ? err.message : 'Failed to load profiles');
      
      // Fallback to local default
      const defaultProfile = createDefaultProfile();
      setState(prev => ({
        ...prev,
        profiles: [{ id: defaultProfile.id, name: defaultProfile.name, isActive: true }],
        currentProfile: defaultProfile,
      }));
    } finally {
      setIsLoading(false);
    }
  };

  // Update camera calibration (local state, mark dirty)
  const updateCamera = useCallback((camera: Partial<CameraCalibration>) => {
    setState(prev => {
      if (!prev.currentProfile) return prev;
      const updated = {
        ...prev.currentProfile,
        camera: { ...prev.currentProfile.camera, ...camera },
        updatedAt: new Date(),
      };
      return {
        ...prev,
        currentProfile: updated,
        isDirty: true,
      };
    });
  }, []);

  // Update paint mark standards
  const updatePaintMark = useCallback((paintMark: Partial<PaintMarkStandards>) => {
    setState(prev => {
      if (!prev.currentProfile) return prev;
      const updated = {
        ...prev.currentProfile,
        paintMark: { ...prev.currentProfile.paintMark, ...paintMark },
        updatedAt: new Date(),
      };
      return {
        ...prev,
        currentProfile: updated,
        isDirty: true,
      };
    });
  }, []);

  // Update quality thresholds
  const updateQuality = useCallback((quality: Partial<QualityThresholds>) => {
    setState(prev => {
      if (!prev.currentProfile) return prev;
      const updated = {
        ...prev.currentProfile,
        quality: { ...prev.currentProfile.quality, ...quality },
        updatedAt: new Date(),
      };
      return {
        ...prev,
        currentProfile: updated,
        isDirty: true,
      };
    });
  }, []);

  // Update color calibration
  const updateColors = useCallback((colors: Partial<ColorCalibration>) => {
    setState(prev => {
      if (!prev.currentProfile) return prev;
      const updated = {
        ...prev.currentProfile,
        colors: { ...prev.currentProfile.colors, ...colors },
        updatedAt: new Date(),
      };
      return {
        ...prev,
        currentProfile: updated,
        isDirty: true,
      };
    });
  }, []);

  // Add calibration sample - uploads to backend
  const addSample = useCallback(async (imageDataUrl: string, type: 'accepted' | 'rejected') => {
    if (!state.currentProfile) return null;
    
    try {
      // Convert base64 to blob
      const response = await fetch(imageDataUrl);
      const blob = await response.blob();
      
      const formData = new FormData();
      formData.append('file', blob, `sample_${Date.now()}.jpg`);
      formData.append('sample_type', type);
      
      const uploadResponse = await fetch(
        `${API_BASE}/api/calibration/profiles/${state.currentProfile.id}/samples`,
        {
          method: 'POST',
          body: formData,
        }
      );
      
      if (!uploadResponse.ok) {
        throw new Error('Failed to upload sample');
      }
      
      const result = await uploadResponse.json();
      
      // Update local state with the new sample
      setState(prev => {
        if (!prev.currentProfile) return prev;
        
        const newSample = {
          id: result.id,
          imageUrl: `${API_BASE}${result.imageUrl}`,
          type,
          uploadedAt: new Date(),
          analyzed: result.analyzed,
          features: result.features,
        };
        
        return {
          ...prev,
          currentProfile: {
            ...prev.currentProfile,
            samples: {
              ...prev.currentProfile.samples,
              [type]: [...prev.currentProfile.samples[type], newSample],
            },
          },
        };
      });
      
      return result.id;
    } catch (err) {
      console.error('Failed to add sample:', err);
      setError('Failed to upload sample');
      return null;
    }
  }, [state.currentProfile]);

  // Remove sample from backend
  const removeSample = useCallback(async (sampleId: string, type: 'accepted' | 'rejected') => {
    try {
      const response = await fetch(`${API_BASE}/api/calibration/samples/${sampleId}`, {
        method: 'DELETE',
      });
      
      if (!response.ok) {
        throw new Error('Failed to delete sample');
      }
      
      setState(prev => {
        if (!prev.currentProfile) return prev;
        return {
          ...prev,
          currentProfile: {
            ...prev.currentProfile,
            samples: {
              ...prev.currentProfile.samples,
              [type]: prev.currentProfile.samples[type].filter(s => s.id !== sampleId),
            },
          },
        };
      });
    } catch (err) {
      console.error('Failed to remove sample:', err);
      setError('Failed to delete sample');
    }
  }, []);

  // Auto-calibrate using backend ML analysis
  const autoCalibrate = useCallback(async () => {
    if (!state.currentProfile) return;
    
    setState(prev => ({ ...prev, isCalibrating: true, calibrationProgress: 0 }));
    
    try {
      // Progress simulation while backend works
      const progressInterval = setInterval(() => {
        setState(prev => ({
          ...prev,
          calibrationProgress: Math.min(prev.calibrationProgress + 10, 90),
        }));
      }, 200);
      
      const response = await fetch(
        `${API_BASE}/api/calibration/profiles/${state.currentProfile.id}/auto-calibrate`,
        { method: 'POST' }
      );
      
      clearInterval(progressInterval);
      
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || 'Auto-calibration failed');
      }
      
      const result = await response.json();
      
      setState(prev => ({ ...prev, calibrationProgress: 100 }));
      
      // Reload the profile to get updated values
      const profileResponse = await fetch(
        `${API_BASE}/api/calibration/profiles/${state.currentProfile!.id}`
      );
      
      if (profileResponse.ok) {
        const updatedProfile = await profileResponse.json();
        setState(prev => ({
          ...prev,
          currentProfile: apiProfileToFrontend(updatedProfile),
          isCalibrating: false,
          calibrationProgress: 0,
          isDirty: false,
        }));
      }
      
      return result;
    } catch (err) {
      console.error('Auto-calibration failed:', err);
      setError(err instanceof Error ? err.message : 'Auto-calibration failed');
      setState(prev => ({ ...prev, isCalibrating: false, calibrationProgress: 0 }));
      throw err;
    }
  }, [state.currentProfile]);

  // Save current profile to backend
  const saveProfile = useCallback(async () => {
    if (!state.currentProfile || !state.isDirty) return;
    
    try {
      const profile = state.currentProfile;
      
      const updatePayload = {
        name: profile.name,
        description: profile.description,
        camera: {
          distance_from_tyre: profile.camera.distanceFromTyre,
          angle: profile.camera.angle,
          fov: profile.camera.fov,
          marked_position_x: profile.camera.markedPosition?.x ?? null,
          marked_position_y: profile.camera.markedPosition?.y ?? null,
        },
        paint_mark: {
          diameter_mm: profile.paintMark.diameterMm,
          diameter_tolerance_mm: profile.paintMark.diameterToleranceMm,
          circularity_threshold: profile.paintMark.circularityThreshold,
          fill_completeness_percent: profile.paintMark.fillCompletenessPercent,
          color_tolerance_hue: profile.paintMark.colorToleranceHue,
          color_tolerance_saturation: profile.paintMark.colorToleranceSaturation,
          min_contrast_ratio: profile.paintMark.minContrastRatio,
        },
        quality: {
          edge_sharpness_min: profile.quality.edgeSharpnessMin,
          bleed_tolerance_percent: profile.quality.bleedTolerancePercent,
          position_accuracy_mm: profile.quality.positionAccuracyMm,
          size_variance_percent: profile.quality.sizeVariancePercent,
        },
        colors: {
          red: {
            hue_min: profile.colors.red.hueMin,
            hue_max: profile.colors.red.hueMax,
            saturation_min: profile.colors.red.saturationMin,
            saturation_max: profile.colors.red.saturationMax,
            value_min: profile.colors.red.valueMin,
            value_max: profile.colors.red.valueMax,
          },
          yellow: {
            hue_min: profile.colors.yellow.hueMin,
            hue_max: profile.colors.yellow.hueMax,
            saturation_min: profile.colors.yellow.saturationMin,
            saturation_max: profile.colors.yellow.saturationMax,
            value_min: profile.colors.yellow.valueMin,
            value_max: profile.colors.yellow.valueMax,
          },
        },
      };
      
      const response = await fetch(`${API_BASE}/api/calibration/profiles/${profile.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatePayload),
      });
      
      if (!response.ok) {
        throw new Error('Failed to save profile');
      }
      
      setState(prev => ({
        ...prev,
        isDirty: false,
        lastSaved: new Date(),
      }));
      
    } catch (err) {
      console.error('Failed to save profile:', err);
      setError('Failed to save calibration profile');
      throw err;
    }
  }, [state.currentProfile, state.isDirty]);

  // Create new profile
  const createProfile = useCallback(async (name: string) => {
    try {
      const response = await fetch(`${API_BASE}/api/calibration/profiles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description: `${name} calibration profile` }),
      });
      
      if (!response.ok) {
        throw new Error('Failed to create profile');
      }
      
      const newProfile = await response.json();
      
      // Reload profiles
      await loadProfiles();
      
      // Switch to new profile
      await switchProfile(newProfile.id);
      
    } catch (err) {
      console.error('Failed to create profile:', err);
      setError('Failed to create profile');
    }
  }, []);

  // Switch profile
  const switchProfile = useCallback(async (profileId: string) => {
    try {
      // Activate on backend
      await fetch(`${API_BASE}/api/calibration/profiles/${profileId}/activate`, {
        method: 'POST',
      });
      
      // Load the full profile
      const response = await fetch(`${API_BASE}/api/calibration/profiles/${profileId}`);
      
      if (!response.ok) {
        throw new Error('Failed to load profile');
      }
      
      const profileData = await response.json();
      const profile = apiProfileToFrontend(profileData);
      
      setState(prev => ({
        ...prev,
        currentProfile: profile,
        profiles: prev.profiles.map(p => ({
          ...p,
          isActive: p.id === profileId,
        })),
        isDirty: false,
      }));
      
    } catch (err) {
      console.error('Failed to switch profile:', err);
      setError('Failed to switch profile');
    }
  }, []);

  // Delete profile
  const deleteProfile = useCallback(async (profileId: string) => {
    try {
      const response = await fetch(`${API_BASE}/api/calibration/profiles/${profileId}`, {
        method: 'DELETE',
      });
      
      if (!response.ok) {
        throw new Error('Failed to delete profile');
      }
      
      // Reload profiles
      await loadProfiles();
      
    } catch (err) {
      console.error('Failed to delete profile:', err);
      setError('Failed to delete profile');
    }
  }, []);

  // Reset to defaults
  const resetToDefaults = useCallback(() => {
    setState(prev => {
      if (!prev.currentProfile) return prev;
      const defaults = createDefaultProfile(prev.currentProfile.name);
      return {
        ...prev,
        currentProfile: {
          ...prev.currentProfile,
          camera: defaults.camera,
          paintMark: defaults.paintMark,
          quality: defaults.quality,
          colors: defaults.colors,
        },
        isDirty: true,
      };
    });
  }, []);

  // Upload reference image
  const uploadReferenceImage = useCallback(async (imageDataUrl: string) => {
    if (!state.currentProfile) return null;
    
    try {
      const response = await fetch(imageDataUrl);
      const blob = await response.blob();
      
      const formData = new FormData();
      formData.append('file', blob, `reference_${Date.now()}.jpg`);
      
      const uploadResponse = await fetch(
        `${API_BASE}/api/calibration/profiles/${state.currentProfile.id}/reference-image`,
        {
          method: 'POST',
          body: formData,
        }
      );
      
      if (!uploadResponse.ok) {
        throw new Error('Failed to upload reference image');
      }
      
      const result = await uploadResponse.json();
      
      setState(prev => {
        if (!prev.currentProfile) return prev;
        return {
          ...prev,
          currentProfile: {
            ...prev.currentProfile,
            camera: {
              ...prev.currentProfile.camera,
              referenceImageUrl: `${API_BASE}${result.url}`,
            },
          },
          isDirty: true,
        };
      });
      
      return result.url;
    } catch (err) {
      console.error('Failed to upload reference image:', err);
      setError('Failed to upload reference image');
      return null;
    }
  }, [state.currentProfile]);

  return {
    state,
    isLoading,
    error,
    updateCamera,
    updatePaintMark,
    updateQuality,
    updateColors,
    addSample,
    removeSample,
    autoCalibrate,
    saveProfile,
    createProfile,
    switchProfile,
    deleteProfile,
    resetToDefaults,
    uploadReferenceImage,
    loadProfiles,
  };
}
