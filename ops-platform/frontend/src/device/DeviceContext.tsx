/**
 * 国产算力设备上下文。
 *
 * 作用：
 *  1. 启动时自动向后端查询"当前生效设备"，实现按服务器型号自动适配页面。
 *  2. 为所有页面提供中性化的设备文案、设备类别与能力开关。
 *  3. 提供手动切换/重新识别能力（设置页调用）。
 *
 * 注意：这里不下发也不展示任何厂商与型号信息。
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { fetchDeviceInfo, refreshDevice, selectDeviceBackend } from '../api/client';
import type { DeviceCapabilities, DeviceInfoResult } from '../api/types';
import { familyDeviceLabel, familyLabel, L } from './labels';

interface DeviceContextValue {
  /** 完整设备信息（未加载完成时为 null） */
  info: DeviceInfoResult | null;
  /** 当前生效后端 key：ascend / metax / nvidia / mock */
  backend: string;
  /** 设备类别原始值（内部使用，不对外展示） */
  family: string;
  /** 设备展示名（统一为「国产算力」） */
  familyLabel: string;
  /** 设备完整展示名（统一为「国产算力」） */
  deviceLabel: string;
  /** 是否为手动指定模式 */
  manual: boolean;
  /** 环境变量锁定（部署侧硬指定，页面不可改） */
  envLocked: boolean;
  /** 功能能力开关 */
  caps: DeviceCapabilities;
  loading: boolean;
  /** 中性化文案 */
  labels: typeof L;
  reload: () => Promise<void>;
  select: (mode: 'auto' | 'manual', backend?: string) => Promise<any>;
  refresh: () => Promise<any>;
}

const DEFAULT_CAPS: DeviceCapabilities = {
  vendor_kernel_dev: false,
  vendor_offline_model: false,
  vendor_quant: false,
  monitor: true,
  train: true,
  infer: true,
  device_info: true,
};

const DeviceContext = createContext<DeviceContextValue | undefined>(undefined);

export const DeviceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [info, setInfo] = useState<DeviceInfoResult | null>(null);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchDeviceInfo();
      setInfo(data);
    } catch {
      // 后端不可用时不阻塞页面渲染，保持中性默认值
      setInfo(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const select = useCallback(async (mode: 'auto' | 'manual', backend: string = 'auto') => {
    const result = await selectDeviceBackend(mode, backend);
    await reload();
    return result;
  }, [reload]);

  const refresh = useCallback(async () => {
    const result = await refreshDevice();
    await reload();
    return result;
  }, [reload]);

  const value = useMemo<DeviceContextValue>(() => {
    const active = info?.active;
    const family = active?.family || 'none';
    return {
      info,
      backend: active?.key || 'unknown',
      family,
      familyLabel: familyLabel(family),
      deviceLabel: familyDeviceLabel(family),
      manual: (info?.selection?.mode || 'auto') === 'manual',
      envLocked: Boolean(info?.selection?.env_locked),
      caps: active?.capabilities || DEFAULT_CAPS,
      loading,
      labels: L,
      reload,
      select,
      refresh,
    };
  }, [info, loading, reload, select, refresh]);

  return <DeviceContext.Provider value={value}>{children}</DeviceContext.Provider>;
};

/**
 * 读取设备上下文。
 * 未包裹 Provider 时返回中性默认值，保证组件可独立使用。
 */
export const useDevice = (): DeviceContextValue => {
  const ctx = useContext(DeviceContext);
  if (ctx) return ctx;
  return {
    info: null,
    backend: 'unknown',
    family: 'none',
    familyLabel: L.device,
    deviceLabel: L.device,
    manual: false,
    envLocked: false,
    caps: DEFAULT_CAPS,
    loading: false,
    labels: L,
    reload: async () => {},
    select: async () => ({}),
    refresh: async () => ({}),
  };
};

export default DeviceContext;
