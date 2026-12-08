import { useState, useEffect, useCallback, useRef } from 'react';
import { fetchSiteSettings } from '../api/endpoints';
import type { SiteSettingsResponse } from '../types/api';

export function useSiteSettings(enabled = true) {
  const [settings, setSettings] = useState<SiteSettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestSequence = useRef(0);
  const activeRequests = useRef(0);

  const checkSettings = useCallback(async () => {
    const sequence = ++requestSequence.current;
    activeRequests.current += 1;
    try {
      const res = await fetchSiteSettings();
      if (sequence !== requestSequence.current) return;
      setSettings(res);
      setError(null);
    } catch (err: any) {
      if (sequence !== requestSequence.current) return;
      setError(err.message || 'Không thể kết nối máy chủ');
    } finally {
      activeRequests.current -= 1;
      if (sequence === requestSequence.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    checkSettings();
    const interval = setInterval(() => {if (activeRequests.current === 0) void checkSettings();}, 10000);
    return () => {requestSequence.current += 1;clearInterval(interval);};
  }, [checkSettings, enabled]);

  return {
    settings,
    isMaintenance: Boolean(settings?.maintenance_active),
    maintenanceMessage: settings?.maintenance?.message || 'Hệ thống đang bảo trì để nâng cấp máy chủ.',
    loading,
    error,
    isBackendOffline: Boolean(error) || (settings === null && !loading),
    retry: checkSettings,
  };
}
