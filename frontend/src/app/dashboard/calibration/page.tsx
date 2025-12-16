'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import Sidebar from '@/components/ui/Sidebar';
import { useCalibration } from '@/hooks/useCalibration';

// Slider component
function Slider({ 
  label, 
  value, 
  onChange, 
  min, 
  max, 
  step = 1, 
  unit = '',
  description 
}: { 
  label: string; 
  value: number; 
  onChange: (v: number) => void; 
  min: number; 
  max: number; 
  step?: number;
  unit?: string;
  description?: string;
}) {
  return (
    <div className="space-y-2">
      <div className="flex justify-between items-center">
        <label className="text-sm text-gray-300">{label}</label>
        <span className="text-sm font-mono text-[#e31837]">{value.toFixed(step < 1 ? 2 : 0)}{unit}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer slider-apollo"
      />
      {description && <p className="text-xs text-gray-500">{description}</p>}
    </div>
  );
}

// Number input component
function NumberInput({ 
  label, 
  value, 
  onChange, 
  min, 
  max, 
  step = 1, 
  unit = '' 
}: { 
  label: string; 
  value: number; 
  onChange: (v: number) => void; 
  min: number; 
  max: number; 
  step?: number;
  unit?: string;
}) {
  return (
    <div className="space-y-1">
      <label className="text-sm text-gray-300">{label}</label>
      <div className="flex items-center gap-2">
        <input
          type="number"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(parseFloat(e.target.value) || min)}
          className="flex-1 px-3 py-2 bg-[#0a0a0a] border border-gray-700 rounded-lg text-white text-sm focus:outline-none focus:border-[#e31837]"
        />
        {unit && <span className="text-sm text-gray-500">{unit}</span>}
      </div>
    </div>
  );
}

// Image upload with marker
function ImageMarker({ 
  imageUrl, 
  markedPosition, 
  onImageUpload, 
  onMarkPosition,
  onClearImage 
}: {
  imageUrl: string | null;
  markedPosition: { x: number; y: number } | null;
  onImageUpload: (url: string) => void;
  onMarkPosition: (pos: { x: number; y: number }) => void;
  onClearImage: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        onImageUpload(event.target?.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!containerRef.current || !imageUrl) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    onMarkPosition({ x, y });
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <label className="text-sm text-gray-300">Reference Image</label>
        {imageUrl && (
          <button
            onClick={onClearImage}
            className="text-xs text-red-400 hover:text-red-300"
          >
            Clear
          </button>
        )}
      </div>
      
      {!imageUrl ? (
        <div
          onClick={() => inputRef.current?.click()}
          className="border-2 border-dashed border-gray-700 rounded-xl p-8 text-center cursor-pointer hover:border-[#e31837]/50 transition-colors"
        >
          <svg className="w-12 h-12 mx-auto text-gray-600 mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
          <p className="text-gray-400 text-sm">Upload station front view</p>
          <p className="text-gray-600 text-xs mt-1">Click to select image</p>
        </div>
      ) : (
        <div
          ref={containerRef}
          onClick={handleClick}
          className="relative rounded-xl overflow-hidden cursor-crosshair border border-gray-700"
        >
          <img src={imageUrl} alt="Reference" className="w-full h-auto" />
          {markedPosition && (
            <>
              {/* Crosshair */}
              <div
                className="absolute w-8 h-8 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
                style={{ left: `${markedPosition.x * 100}%`, top: `${markedPosition.y * 100}%` }}
              >
                <div className="absolute inset-0 border-2 border-[#e31837] rounded-full animate-ping opacity-50" />
                <div className="absolute inset-0 border-2 border-[#e31837] rounded-full" />
                <div className="absolute top-1/2 left-0 w-full h-0.5 bg-[#e31837] -translate-y-1/2" />
                <div className="absolute top-0 left-1/2 w-0.5 h-full bg-[#e31837] -translate-x-1/2" />
              </div>
              {/* Label */}
              <div
                className="absolute bg-[#e31837] text-white text-xs px-2 py-1 rounded pointer-events-none whitespace-nowrap"
                style={{ left: `${markedPosition.x * 100}%`, top: `${markedPosition.y * 100 + 5}%` }}
              >
                Camera Position
              </div>
            </>
          )}
          <div className="absolute bottom-2 left-2 bg-black/70 text-xs text-gray-300 px-2 py-1 rounded">
            Click to mark camera location
          </div>
        </div>
      )}
      
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
      />
    </div>
  );
}

// Sample gallery component
function SampleGallery({
  title,
  samples,
  onAdd,
  onRemove,
  type
}: {
  title: string;
  samples: Array<{ id: string; imageUrl: string; analyzed: boolean; features?: Record<string, number> }>;
  onAdd: (url: string) => void;
  onRemove: (id: string) => void;
  type: 'accepted' | 'rejected';
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const borderColor = type === 'accepted' ? 'border-green-500' : 'border-red-500';
  const bgColor = type === 'accepted' ? 'bg-green-500/10' : 'bg-red-500/10';

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files) {
      Array.from(files).forEach(file => {
        const reader = new FileReader();
        reader.onload = (event) => {
          onAdd(event.target?.result as string);
        };
        reader.readAsDataURL(file);
      });
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-medium text-gray-300">{title}</h4>
        <span className="text-xs text-gray-500">{samples.length} samples</span>
      </div>
      
      <div className="grid grid-cols-3 gap-2">
        {samples.map((sample) => (
          <div
            key={sample.id}
            className={`relative aspect-square rounded-lg overflow-hidden border-2 ${borderColor} ${bgColor} group`}
          >
            <img src={sample.imageUrl} alt="Sample" className="w-full h-full object-cover" />
            {sample.analyzed && (
              <div className="absolute top-1 left-1 bg-green-500 text-white text-[10px] px-1 rounded">
                ✓
              </div>
            )}
            <button
              onClick={() => onRemove(sample.id)}
              className="absolute top-1 right-1 w-5 h-5 bg-red-500 text-white rounded-full opacity-0 group-hover:opacity-100 transition-opacity text-xs"
            >
              ×
            </button>
            {sample.features && (
              <div className="absolute bottom-0 left-0 right-0 bg-black/80 p-1 text-[9px] text-gray-300">
                <div>Circ: {(sample.features.circularity * 100).toFixed(0)}%</div>
              </div>
            )}
          </div>
        ))}
        
        {/* Add button */}
        <div
          onClick={() => inputRef.current?.click()}
          className={`aspect-square rounded-lg border-2 border-dashed ${borderColor} ${bgColor} flex items-center justify-center cursor-pointer hover:opacity-80 transition-opacity`}
        >
          <svg className="w-8 h-8 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
          </svg>
        </div>
      </div>
      
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleFileChange}
        className="hidden"
      />
    </div>
  );
}

// Profile selector
function ProfileSelector({
  profiles,
  currentId,
  onSelect,
  onCreate,
  onDelete
}: {
  profiles: Array<{ id: string; name: string; isActive: boolean }>;
  currentId: string | null;
  onSelect: (id: string) => void;
  onCreate: (name: string) => void;
  onDelete: (id: string) => void;
}) {
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');

  const handleCreate = () => {
    if (newName.trim()) {
      onCreate(newName.trim());
      setNewName('');
      setShowCreate(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <label className="text-sm text-gray-300">Calibration Profile</label>
        <button
          onClick={() => setShowCreate(true)}
          className="text-xs text-[#e31837] hover:text-[#ff4d6a]"
        >
          + New
        </button>
      </div>
      
      {showCreate && (
        <div className="flex gap-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Profile name..."
            className="flex-1 px-3 py-2 bg-[#0a0a0a] border border-gray-700 rounded-lg text-white text-sm focus:outline-none focus:border-[#e31837]"
            autoFocus
          />
          <button onClick={handleCreate} className="px-3 py-2 bg-[#e31837] text-white rounded-lg text-sm">
            Create
          </button>
          <button onClick={() => setShowCreate(false)} className="px-3 py-2 bg-gray-700 text-white rounded-lg text-sm">
            Cancel
          </button>
        </div>
      )}
      
      <div className="space-y-1">
        {profiles.map((profile) => (
          <div
            key={profile.id}
            className={`flex items-center justify-between px-3 py-2 rounded-lg cursor-pointer transition-colors ${
              profile.id === currentId
                ? 'bg-[#e31837]/20 border border-[#e31837]/50'
                : 'bg-[#0a0a0a] border border-gray-800 hover:border-gray-700'
            }`}
            onClick={() => onSelect(profile.id)}
          >
            <div className="flex items-center gap-2">
              <div className={`w-2 h-2 rounded-full ${profile.id === currentId ? 'bg-[#e31837]' : 'bg-gray-600'}`} />
              <span className="text-sm text-white">{profile.name}</span>
            </div>
            {profiles.length > 1 && (
              <button
                onClick={(e) => { e.stopPropagation(); onDelete(profile.id); }}
                className="text-gray-500 hover:text-red-500 text-xs"
              >
                Delete
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// Main calibration page
export default function CalibrationPage() {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [activeTab, setActiveTab] = useState<'camera' | 'paint' | 'quality' | 'samples'>('camera');
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  
  const {
    state,
    isLoading,
    error,
    updateCamera,
    updatePaintMark,
    updateQuality,
    addSample,
    removeSample,
    autoCalibrate,
    saveProfile,
    createProfile,
    switchProfile,
    deleteProfile,
    resetToDefaults,
    uploadReferenceImage,
  } = useCalibration();

  useEffect(() => {
    setMounted(true);
    const isAuth = sessionStorage.getItem('apollo_auth');
    if (!isAuth) {
      router.push('/');
    }
  }, [router]);

  const handleLogout = () => {
    sessionStorage.removeItem('apollo_auth');
    sessionStorage.removeItem('apollo_user');
    router.push('/');
  };

  const handleSave = async () => {
    setIsSaving(true);
    setSaveError(null);
    try {
      await saveProfile();
    } catch (err) {
      setSaveError('Failed to save profile');
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddSample = async (url: string, type: 'accepted' | 'rejected') => {
    await addSample(url, type);
  };

  const handleRemoveSample = async (id: string, type: 'accepted' | 'rejected') => {
    await removeSample(id, type);
  };

  const handleAutoCalibrate = async () => {
    try {
      await autoCalibrate();
    } catch (err) {
      // Error already handled in hook
    }
  };

  // Show loading spinner while fetching from API
  if (!mounted || isLoading) {
    return (
      <div className="flex h-screen bg-[#0a0a0a] items-center justify-center">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-[#e31837] border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-gray-400">Loading calibration data...</p>
        </div>
      </div>
    );
  }

  if (!state.currentProfile) {
    return (
      <div className="flex h-screen bg-[#0a0a0a] items-center justify-center">
        <div className="text-center">
          <p className="text-red-400 mb-4">Failed to load calibration profile</p>
          <p className="text-gray-500 text-sm">{error}</p>
        </div>
      </div>
    );
  }

  const profile = state.currentProfile;
  const canAutoCalibrate = profile.samples.accepted.length >= 3 && profile.samples.rejected.length >= 2;

  const tabs = [
    { id: 'camera', label: 'Camera Setup', icon: '📷' },
    { id: 'paint', label: 'Paint Standards', icon: '🎨' },
    { id: 'quality', label: 'Quality Thresholds', icon: '✓' },
    { id: 'samples', label: 'Sample Calibration', icon: '🔬' },
  ];

  return (
    <div className="flex h-screen bg-[#0a0a0a] overflow-hidden">
      <Sidebar onLogout={handleLogout} />

      <main className="flex-1 flex flex-col overflow-hidden">
        {/* Header */}
        <header className="h-14 border-b border-gray-800 flex items-center justify-between px-6 bg-[#0f0f0f]">
          <div>
            <h1 className="text-white font-semibold">System Calibration</h1>
            <p className="text-xs text-gray-500">Configure vision parameters for accurate defect detection</p>
          </div>
          <div className="flex items-center gap-3">
            {state.isDirty && (
              <span className="text-xs text-yellow-500">● Unsaved changes</span>
            )}
            {saveError && (
              <span className="text-xs text-red-500">{saveError}</span>
            )}
            <button
              onClick={resetToDefaults}
              className="px-3 py-1.5 text-xs bg-gray-800 text-gray-400 rounded-lg hover:bg-gray-700 hover:text-white transition-colors"
            >
              Reset Defaults
            </button>
            <button
              onClick={handleSave}
              disabled={!state.isDirty || isSaving}
              className="px-4 py-1.5 text-sm bg-[#e31837] text-white rounded-lg hover:bg-[#c41530] transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
            >
              {isSaving && <span className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />}
              {isSaving ? 'Saving...' : 'Save Profile'}
            </button>
          </div>
        </header>

        {/* Content */}
        <div className="flex-1 p-6 overflow-y-auto">
          <div className="max-w-6xl mx-auto">
            {/* Profile Selector */}
            <div className="mb-6">
              <ProfileSelector
                profiles={state.profiles}
                currentId={profile.id}
                onSelect={switchProfile}
                onCreate={createProfile}
                onDelete={deleteProfile}
              />
            </div>

            {/* Tabs */}
            <div className="flex gap-2 mb-6">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id as typeof activeTab)}
                  className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                    activeTab === tab.id
                      ? 'bg-[#e31837] text-white'
                      : 'bg-[#1a1a1a] text-gray-400 hover:text-white'
                  }`}
                >
                  {tab.icon} {tab.label}
                </button>
              ))}
            </div>

            {/* Tab Content */}
            <div className="bg-[#1a1a1a] rounded-xl border border-gray-800 p-6">
              {/* Camera Setup Tab */}
              {activeTab === 'camera' && (
                <div className="grid grid-cols-2 gap-8">
                  <div className="space-y-6">
                    <h3 className="text-lg font-semibold text-white mb-4">Camera Position</h3>
                    
                    <ImageMarker
                      imageUrl={profile.camera.referenceImageUrl}
                      markedPosition={profile.camera.markedPosition}
                      onImageUpload={(url) => updateCamera({ referenceImageUrl: url })}
                      onMarkPosition={(pos) => updateCamera({ markedPosition: pos })}
                      onClearImage={() => updateCamera({ referenceImageUrl: null, markedPosition: null })}
                    />
                  </div>
                  
                  <div className="space-y-6">
                    <h3 className="text-lg font-semibold text-white mb-4">Camera Parameters</h3>
                    
                    <Slider
                      label="Distance from Tyre"
                      value={profile.camera.distanceFromTyre}
                      onChange={(v) => updateCamera({ distanceFromTyre: v })}
                      min={100}
                      max={1000}
                      step={10}
                      unit="mm"
                      description="Vertical distance from camera lens to tyre surface"
                    />
                    
                    <Slider
                      label="Camera Angle"
                      value={profile.camera.angle}
                      onChange={(v) => updateCamera({ angle: v })}
                      min={45}
                      max={90}
                      step={1}
                      unit="°"
                      description="Angle of camera relative to tyre surface (90° = perpendicular)"
                    />
                    
                    <Slider
                      label="Field of View"
                      value={profile.camera.fov}
                      onChange={(v) => updateCamera({ fov: v })}
                      min={30}
                      max={120}
                      step={1}
                      unit="°"
                      description="Camera lens field of view"
                    />
                    
                    <div className="p-4 bg-[#0a0a0a] rounded-lg">
                      <p className="text-xs text-gray-400 mb-2">Calculated Coverage</p>
                      <p className="text-lg font-mono text-[#e31837]">
                        {(2 * profile.camera.distanceFromTyre * Math.tan((profile.camera.fov / 2) * Math.PI / 180)).toFixed(0)}mm
                      </p>
                      <p className="text-xs text-gray-500">Approximate area visible at tyre surface</p>
                    </div>
                  </div>
                </div>
              )}

              {/* Paint Standards Tab */}
              {activeTab === 'paint' && (
                <div className="grid grid-cols-2 gap-8">
                  <div className="space-y-6">
                    <h3 className="text-lg font-semibold text-white mb-4">Mark Dimensions</h3>
                    
                    <NumberInput
                      label="Paint Mark Diameter"
                      value={profile.paintMark.diameterMm}
                      onChange={(v) => updatePaintMark({ diameterMm: v })}
                      min={5}
                      max={30}
                      step={0.5}
                      unit="mm"
                    />
                    
                    <NumberInput
                      label="Diameter Tolerance"
                      value={profile.paintMark.diameterToleranceMm}
                      onChange={(v) => updatePaintMark({ diameterToleranceMm: v })}
                      min={0.5}
                      max={5}
                      step={0.1}
                      unit="± mm"
                    />
                    
                    <Slider
                      label="Minimum Contrast Ratio"
                      value={profile.paintMark.minContrastRatio}
                      onChange={(v) => updatePaintMark({ minContrastRatio: v })}
                      min={1}
                      max={10}
                      step={0.1}
                      description="Minimum contrast between paint and tyre surface"
                    />
                  </div>
                  
                  <div className="space-y-6">
                    <h3 className="text-lg font-semibold text-white mb-4">Shape & Fill</h3>
                    
                    <Slider
                      label="Circularity Threshold"
                      value={profile.paintMark.circularityThreshold}
                      onChange={(v) => updatePaintMark({ circularityThreshold: v })}
                      min={0.5}
                      max={1}
                      step={0.01}
                      description="1.0 = perfect circle, lower = more tolerant of oval shapes"
                    />
                    
                    <Slider
                      label="Fill Completeness"
                      value={profile.paintMark.fillCompletenessPercent}
                      onChange={(v) => updatePaintMark({ fillCompletenessPercent: v })}
                      min={50}
                      max={100}
                      step={1}
                      unit="%"
                      description="Minimum paint coverage within mark boundary"
                    />
                    
                    <Slider
                      label="Color Hue Tolerance"
                      value={profile.paintMark.colorToleranceHue}
                      onChange={(v) => updatePaintMark({ colorToleranceHue: v })}
                      min={5}
                      max={30}
                      step={1}
                      description="Allowable hue deviation from expected color"
                    />
                  </div>
                </div>
              )}

              {/* Quality Thresholds Tab */}
              {activeTab === 'quality' && (
                <div className="grid grid-cols-2 gap-8">
                  <div className="space-y-6">
                    <h3 className="text-lg font-semibold text-white mb-4">Edge & Surface</h3>
                    
                    <Slider
                      label="Edge Sharpness Minimum"
                      value={profile.quality.edgeSharpnessMin}
                      onChange={(v) => updateQuality({ edgeSharpnessMin: v })}
                      min={0.3}
                      max={1}
                      step={0.01}
                      description="Minimum edge definition quality (1.0 = very sharp)"
                    />
                    
                    <Slider
                      label="Bleed Tolerance"
                      value={profile.quality.bleedTolerancePercent}
                      onChange={(v) => updateQuality({ bleedTolerancePercent: v })}
                      min={0}
                      max={20}
                      step={0.5}
                      unit="%"
                      description="Maximum allowed paint bleed outside boundary"
                    />
                  </div>
                  
                  <div className="space-y-6">
                    <h3 className="text-lg font-semibold text-white mb-4">Position & Size</h3>
                    
                    <NumberInput
                      label="Position Accuracy"
                      value={profile.quality.positionAccuracyMm}
                      onChange={(v) => updateQuality({ positionAccuracyMm: v })}
                      min={0.5}
                      max={10}
                      step={0.5}
                      unit="± mm"
                    />
                    
                    <Slider
                      label="Size Variance Tolerance"
                      value={profile.quality.sizeVariancePercent}
                      onChange={(v) => updateQuality({ sizeVariancePercent: v })}
                      min={5}
                      max={30}
                      step={1}
                      unit="%"
                      description="Maximum deviation from expected size"
                    />
                    
                    {profile.autoCalibrated && (
                      <div className="p-4 bg-green-500/10 border border-green-500/30 rounded-lg">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-green-500">✓</span>
                          <span className="text-sm text-green-400">Auto-Calibrated</span>
                        </div>
                        <p className="text-xs text-gray-400">
                          Thresholds optimized from {profile.samples.accepted.length + profile.samples.rejected.length} samples
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Sample Calibration Tab */}
              {activeTab === 'samples' && (
                <div className="space-y-8">
                  <div className="grid grid-cols-2 gap-8">
                    <SampleGallery
                      title="✓ Accepted Samples"
                      samples={profile.samples.accepted}
                      type="accepted"
                      onAdd={(url) => handleAddSample(url, 'accepted')}
                      onRemove={(id) => handleRemoveSample(id, 'accepted')}
                    />
                    
                    <SampleGallery
                      title="✗ Rejected Samples"
                      samples={profile.samples.rejected}
                      type="rejected"
                      onAdd={(url) => handleAddSample(url, 'rejected')}
                      onRemove={(id) => handleRemoveSample(id, 'rejected')}
                    />
                  </div>
                  
                  {/* Auto-calibration */}
                  <div className="border-t border-gray-800 pt-6">
                    <div className="flex items-center justify-between mb-4">
                      <div>
                        <h3 className="text-lg font-semibold text-white">Auto-Calibration</h3>
                        <p className="text-sm text-gray-400">
                          Analyze samples using OpenCV to automatically optimize thresholds
                        </p>
                      </div>
                      <button
                        onClick={handleAutoCalibrate}
                        disabled={!canAutoCalibrate || state.isCalibrating}
                        className="px-6 py-2 bg-gradient-to-r from-[#e31837] to-[#ff6b35] text-white rounded-lg font-medium hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {state.isCalibrating ? 'Analyzing...' : 'Run Auto-Calibration'}
                      </button>
                    </div>
                    
                    {!canAutoCalibrate && (
                      <div className="p-4 bg-yellow-500/10 border border-yellow-500/30 rounded-lg">
                        <p className="text-sm text-yellow-400">
                          ⚠️ Need at least 3 accepted and 2 rejected samples for auto-calibration
                        </p>
                        <p className="text-xs text-gray-400 mt-1">
                          Currently: {profile.samples.accepted.length} accepted, {profile.samples.rejected.length} rejected
                        </p>
                      </div>
                    )}
                    
                    {state.isCalibrating && (
                      <div className="space-y-2">
                        <div className="h-2 bg-gray-800 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-[#e31837] to-[#ff6b35] transition-all duration-300"
                            style={{ width: `${state.calibrationProgress}%` }}
                          />
                        </div>
                        <p className="text-xs text-gray-400 text-center">
                          Analyzing samples with OpenCV... {state.calibrationProgress.toFixed(0)}%
                        </p>
                      </div>
                    )}
                    
                    {error && (
                      <div className="mt-4 p-4 bg-red-500/10 border border-red-500/30 rounded-lg">
                        <p className="text-sm text-red-400">⚠️ {error}</p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Profile Info */}
            <div className="mt-6 flex items-center justify-between text-xs text-gray-500">
              <span>Profile Version: {profile.version}</span>
              <span>Last Updated: {new Date(profile.updatedAt).toLocaleString()}</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
