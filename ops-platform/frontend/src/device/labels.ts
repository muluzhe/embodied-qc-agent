/**
 * 统一的中性化展示文案。
 *
 * 约束（对外展示口径）：
 *   1. 不出现具体厂商与型号（不出现某品牌芯片名、某型号显卡名）。
 *   2. 不区分设备类别，统一使用「国产算力」表述（不出现 NPU / GPU / 国产算力等分类词）。
 *   3. 所有面向用户的硬件名词都从这里取，便于统一维护与替换。
 */

export const L = {
  /** 硬件统一称谓 */
  device: '国产算力',
  /** 列表/表格中的简称 */
  deviceShort: '国产算力',
  /** 设备编号，如 国产算力 #0 */
  deviceNo: (i: number | string) => `国产算力 #${i}`,
  /** 设备数量单位 */
  deviceUnit: '张',

  /** 显存 */
  memory: '显存',
  memoryFull: '显存使用',
  memoryUnit: 'MB',

  /** 算力/利用率 */
  util: '算力利用率',
  utilShort: '利用率',
  /** 峰值算力 */
  peakCompute: '峰值算力',

  /** 温度与功耗 */
  temp: '温度',
  power: '功耗',

  /** 底层工具链（不写厂商名，仅展示版本号） */
  toolkit: '底层工具链',
  toolkitVersion: '工具链版本',
  driver: '驱动版本',

  /** 设备健康 */
  health: '健康状态',
  healthOk: '运行正常',
  healthAlert: '异常',

  /** 监控页 */
  monitorTitle: '国产算力监控',
  monitorSubtitle: '实时国产算力状态与任务监控',

  /** 设备识别 */
  backendAuto: '自动识别',
  backendManual: '手动指定',
  recognize: '重新识别',
  switchDevice: '切换设备',

  /** 设备能力不支持时的中性提示 */
  unsupported: '当前设备不支持该功能',
} as const;

/**
 * 设备类别展示名。
 * 按对外口径统一返回「国产算力」，不再暴露设备类别差异。
 */
export const familyLabel = (_family?: string): string => L.device;

/** 设备类别 + 设备名，统一为「国产算力」 */
export const familyDeviceLabel = (_family?: string): string => L.device;

export default L;
