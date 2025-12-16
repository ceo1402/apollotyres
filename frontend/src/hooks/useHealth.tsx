'use client';

import { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from 'react';

// Types
interface SystemHealth {
  backend: {
    online: boolean;
    latency: number | null;
    lastCheck: Date | null;
    version?: string;
  };
  camera: {
    active: boolean;
    hasFrame: boolean;
  };
  plc: {
    connected: boolean;
    simulationMode: boolean;
    ready: boolean;
  };
  database: {
    connected: boolean;
  };
}

interface CachedState {
  lastKnownStatus: SystemHealth | null;
  lastInspectionResult: any | null;
  lastPLCStatus: any | null;
  calibrationProfile: any | null;
  stats: any | null;
  cachedAt: Date | null;
}

interface HealthContextValue {
  health: SystemHealth;
  isOnline: boolean;
  isChecking: boolean;
  cachedState: CachedState;
  checkHealth: () => Promise<void>;
  clearCache: () => void;
}

// Default values
const defaultHealth: SystemHealth = {
  backend: {
    online: false,
    latency: null,
    lastCheck: null,
  },
  camera: {
    active: false,
    hasFrame: false,
  },
  plc: {
    connected: false,
    simulationMode: false,
    ready: false,
  },
  database: {
    connected: false,
  },
};

const defaultCachedState: CachedState = {
  lastKnownStatus: null,
  lastInspectionResult: null,
  lastPLCStatus: null,
  calibrationProfile: null,
  stats: null,
  cachedAt: null,
};

// Local storage keys
const CACHE_KEY = 'apollo_cached_state';
const CACHE_EXPIRY_HOURS = 24;

// Context
const HealthContext = createContext<HealthContextValue | null>(null);

// API base URL
const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

// Provider component
export function HealthProvider({ children }: { children: ReactNode }) {
  const [health, setHealth] = useState<SystemHealth>(defaultHealth);
  const [isChecking, setIsChecking] = useState(false);
  const [cachedState, setCachedState] = useState<CachedState>(defaultCachedState);
  const checkIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const consecutiveFailures = useRef(0);
  
  // Load cached state from localStorage on mount
  useEffect(() => {
    try {
      const cached = localStorage.getItem(CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        const cachedAt = new Date(parsed.cachedAt);
        const hoursOld = (Date.now() - cachedAt.getTime()) / (1000 * 60 * 60);
        
        if (hoursOld < CACHE_EXPIRY_HOURS) {
          setCachedState({
            ...parsed,
            cachedAt,
          });
        } else {
          localStorage.removeItem(CACHE_KEY);
        }
      }
    } catch (e) {
      console.error('Failed to load cached state:', e);
    }
  }, []);
  
  // Save cached state to localStorage
  const saveToCache = useCallback((newState: Partial<CachedState>) => {
    setCachedState(prev => {
      const updated = {
        ...prev,
        ...newState,
        cachedAt: new Date(),
      };
      
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(updated));
      } catch (e) {
        console.error('Failed to save cached state:', e);
      }
      
      return updated;
    });
  }, []);
  
  // Clear cache
  const clearCache = useCallback(() => {
    setCachedState(defaultCachedState);
    localStorage.removeItem(CACHE_KEY);
  }, []);
  
  // Health check function
  const checkHealth = useCallback(async () => {
    if (isChecking) return;
    
    setIsChecking(true);
    const startTime = Date.now();
    
    try {
      // Check backend health
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      
      const response = await fetch(`${API_BASE}/health`, {
        signal: controller.signal,
      });
      
      clearTimeout(timeout);
      
      if (!response.ok) {
        throw new Error(`Health check failed: ${response.status}`);
      }
      
      const data = await response.json();
      const latency = Date.now() - startTime;
      
      const newHealth: SystemHealth = {
        backend: {
          online: true,
          latency,
          lastCheck: new Date(),
          version: data.version,
        },
        camera: {
          active: data.camera?.active || false,
          hasFrame: data.camera?.has_frame || false,
        },
        plc: {
          connected: data.plc?.connected || false,
          simulationMode: data.plc?.simulation_mode || false,
          ready: data.plc?.ready || false,
        },
        database: {
          connected: true, // If we got a response, DB is connected
        },
      };
      
      setHealth(newHealth);
      consecutiveFailures.current = 0;
      
      // Cache the successful health state
      saveToCache({ lastKnownStatus: newHealth });
      
    } catch (error) {
      consecutiveFailures.current++;
      
      setHealth(prev => ({
        ...prev,
        backend: {
          online: false,
          latency: null,
          lastCheck: new Date(),
        },
      }));
      
      // Log warning after multiple failures
      if (consecutiveFailures.current === 3) {
        console.warn('Backend appears to be offline after 3 consecutive failures');
      }
    } finally {
      setIsChecking(false);
    }
  }, [isChecking, saveToCache]);
  
  // Set up periodic health checks
  useEffect(() => {
    // Initial check
    checkHealth();
    
    // Periodic checks (every 10 seconds when online, every 30 seconds when offline)
    const setupInterval = () => {
      if (checkIntervalRef.current) {
        clearInterval(checkIntervalRef.current);
      }
      
      const interval = health.backend.online ? 10000 : 30000;
      checkIntervalRef.current = setInterval(checkHealth, interval);
    };
    
    setupInterval();
    
    return () => {
      if (checkIntervalRef.current) {
        clearInterval(checkIntervalRef.current);
      }
    };
  }, [health.backend.online, checkHealth]);
  
  const value: HealthContextValue = {
    health,
    isOnline: health.backend.online,
    isChecking,
    cachedState,
    checkHealth,
    clearCache,
  };
  
  return (
    <HealthContext.Provider value={value}>
      {children}
    </HealthContext.Provider>
  );
}

// Hook to use health context
export function useHealth(): HealthContextValue {
  const context = useContext(HealthContext);
  if (!context) {
    throw new Error('useHealth must be used within a HealthProvider');
  }
  return context;
}

// Offline banner component
export function OfflineBanner() {
  const { health, isOnline, isChecking, checkHealth, cachedState } = useHealth();
  const [dismissed, setDismissed] = useState(false);
  
  // Reset dismissed state when online status changes
  useEffect(() => {
    if (isOnline) {
      setDismissed(false);
    }
  }, [isOnline]);
  
  if (isOnline || dismissed) {
    return null;
  }
  
  const timeSinceLastCheck = health.backend.lastCheck
    ? Math.round((Date.now() - health.backend.lastCheck.getTime()) / 1000)
    : null;
  
  return (
    <div className="fixed top-0 left-0 right-0 z-50 bg-red-600 text-white px-4 py-2 shadow-lg">
      <div className="max-w-7xl mx-auto flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-2">
            <svg className="w-5 h-5 animate-pulse" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <span className="font-medium">Backend Offline</span>
          </span>
          <span className="text-red-200 text-sm">
            Unable to connect to vision system
            {timeSinceLastCheck && ` (last checked ${timeSinceLastCheck}s ago)`}
          </span>
        </div>
        
        <div className="flex items-center gap-3">
          {cachedState.cachedAt && (
            <span className="text-xs text-red-200">
              Showing cached data from {cachedState.cachedAt.toLocaleTimeString()}
            </span>
          )}
          
          <button
            onClick={() => checkHealth()}
            disabled={isChecking}
            className="px-3 py-1 bg-white/20 hover:bg-white/30 rounded text-sm font-medium transition-colors disabled:opacity-50"
          >
            {isChecking ? 'Checking...' : 'Retry'}
          </button>
          
          <button
            onClick={() => setDismissed(true)}
            className="p-1 hover:bg-white/20 rounded transition-colors"
            title="Dismiss"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}

// Connection status indicator component
export function ConnectionStatus({ compact = false }: { compact?: boolean }) {
  const { health, isOnline, isChecking } = useHealth();
  
  if (compact) {
    return (
      <div className="flex items-center gap-2">
        <span className={`w-2 h-2 rounded-full ${
          isOnline ? 'bg-green-500' : 'bg-red-500 animate-pulse'
        }`} />
        <span className="text-xs text-gray-400">
          {isOnline ? 'Connected' : 'Offline'}
        </span>
      </div>
    );
  }
  
  return (
    <div className="flex items-center gap-4 px-4 py-2 bg-[#1a1a1a] border border-[#333] rounded-lg">
      <div className="flex items-center gap-2">
        <span className={`w-2 h-2 rounded-full ${
          isOnline ? 'bg-green-500' : 'bg-red-500 animate-pulse'
        }`} />
        <span className="text-xs text-gray-400">Backend</span>
      </div>
      
      {isOnline && (
        <>
          <div className="w-px h-4 bg-[#333]" />
          
          <div className="flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${
              health.camera.active ? 'bg-green-500' : 'bg-gray-500'
            }`} />
            <span className="text-xs text-gray-400">Camera</span>
          </div>
          
          <div className="w-px h-4 bg-[#333]" />
          
          <div className="flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${
              health.plc.connected ? 'bg-green-500' : 
              health.plc.simulationMode ? 'bg-yellow-500' : 'bg-gray-500'
            }`} />
            <span className="text-xs text-gray-400">
              PLC {health.plc.simulationMode && '(Sim)'}
            </span>
          </div>
          
          {health.backend.latency && (
            <>
              <div className="w-px h-4 bg-[#333]" />
              <span className="text-xs text-gray-500">
                {health.backend.latency}ms
              </span>
            </>
          )}
        </>
      )}
      
      {isChecking && (
        <span className="text-xs text-gray-500 animate-pulse">
          Checking...
        </span>
      )}
    </div>
  );
}

// Hook for fetching with offline fallback
export function useFetchWithCache<T>(
  url: string,
  cacheKey: keyof CachedState,
  options?: {
    refreshInterval?: number;
    enabled?: boolean;
  }
): {
  data: T | null;
  error: Error | null;
  isLoading: boolean;
  isFromCache: boolean;
  refetch: () => Promise<void>;
} {
  const { isOnline, cachedState, checkHealth } = useHealth();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isFromCache, setIsFromCache] = useState(false);
  
  const fetchData = useCallback(async () => {
    if (options?.enabled === false) return;
    
    setIsLoading(true);
    setError(null);
    
    try {
      const response = await fetch(`${API_BASE}${url}`);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const result = await response.json();
      setData(result);
      setIsFromCache(false);
      
      // Update cache
      try {
        const cached = localStorage.getItem(CACHE_KEY);
        const current = cached ? JSON.parse(cached) : {};
        current[cacheKey] = result;
        current.cachedAt = new Date().toISOString();
        localStorage.setItem(CACHE_KEY, JSON.stringify(current));
      } catch (e) {
        // Ignore cache errors
      }
    } catch (e) {
      setError(e as Error);
      
      // Try to use cached data
      const cached = cachedState[cacheKey];
      if (cached) {
        setData(cached as T);
        setIsFromCache(true);
      }
    } finally {
      setIsLoading(false);
    }
  }, [url, cacheKey, cachedState, options?.enabled]);
  
  useEffect(() => {
    fetchData();
    
    if (options?.refreshInterval && options.refreshInterval > 0) {
      const interval = setInterval(fetchData, options.refreshInterval);
      return () => clearInterval(interval);
    }
  }, [fetchData, options?.refreshInterval]);
  
  return {
    data,
    error,
    isLoading,
    isFromCache,
    refetch: fetchData,
  };
}
