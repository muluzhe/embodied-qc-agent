// Ops Platform 后端 /api 接口类型定义

export interface NpuDevice {
  /** 设备展示名（中性，不含厂商型号），由后端下发 */
  display_name?: string;
  /** 兼容字段：默认已脱敏为展示名 */
  name: string;
  index: number;
  health: string;
  utilization: number;
  memory_used_mb: number;
  memory_total_mb: number;
  temperature_c: number;
  power_w: number;
  bus_id: string;
  chip_id: number;
  is_mock?: boolean;
  mock_warning?: string;
}

export interface NpuAlert {
  chip: number;
  level: string;
  msg: string;
}

export interface NpuHealth {
  ok: boolean;
  alerts: NpuAlert[];
  mode: string;
  family?: string;
}

export interface MonitorThresholds {
  temp_warn_c: number;
  power_warn_w: number;
  mem_warn_pct: number;
}

export interface NpuProcess {
  pid: number;
  name: string;
  chip_id: number;
  memory_mb: number;
  utilization: number;
}

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, any>;
}

export interface McpCallResult {
  ok: boolean;
  result?: string;
  error?: string;
}

export interface CompatCheckResult {
  op: string;
  chips: string[];
  results?: Record<string, { pass: boolean; diff?: string }>;
  note?: string;
}

export interface OpCompileResult {
  ok: boolean;
  project?: string;
  chip?: string;
  compiled_path?: string;
  file_size?: number;
  error?: string;
  message?: string;
  syntax_ok?: boolean;
  error_lines?: any[];
}

export interface OpProfileEvent {
  name: string;
  duration_us: number;
}

export interface OpProfileResult {
  ok: boolean;
  project?: string;
  shape?: number[];
  avg_kernel_us?: number;
  bandwidth_gbs?: number;
  total_npu_events?: number;
  top_npu_events?: OpProfileEvent[];
  cpu_events?: OpProfileEvent[];
  error?: string;
}

export interface OpRunResult {
  ok: boolean;
  project?: string;
  shape?: number[];
  max_diff?: number;
  passed?: boolean;
  error?: string;
}

export interface OpSuggestResult {
  ok: boolean;
  suggestions?: string[];
  avg_kernel_us?: number;
  bandwidth_gbs?: number;
  error?: string;
}

export interface OpPresetInfo {
  name: string;
  category: string;
  description: string;
}

export interface OpPresetsResult {
  ok: boolean;
  presets?: Record<string, OpPresetInfo>;
  error?: string;
}

export interface OpPresetCodeResult {
  ok: boolean;
  key?: string;
  code?: string;
  info?: OpPresetInfo;
  error?: string;
}

export interface OpSuggestionItem {
  title: string;
  detail: string;
  expected_gain: string;
  difficulty: string;
}

export interface OpAnalyzeResult {
  ok: boolean;
  operator_type?: string;
  type_scores?: Record<string, number>;
  severity?: string;
  code_stats?: {
    lines: number;
    functions: number;
    classes: number;
    loops: number;
    nested_loops: number;
  };
  loops?: { type: string; line: number; is_nested: boolean }[];
  memory_patterns?: { pattern: string; issue: string; impact: string }[];
  data_types?: string[];
  parallel_opportunities?: { opportunity: string; suggestion: string; priority: string }[];
  redundant_computation?: string[];
  suggestions?: Record<string, OpSuggestionItem[]>;
  total_suggestions?: number;
  error?: string;
}

export interface OpAnalyzeCannResult {
  ok: boolean;
  language?: string;
  op_category?: string;
  severity?: string;
  total_suggestions?: number;
  code_stats?: {
    lines: number;
    includes: number;
    functions: number;
    classes: number;
    template_params: number;
  };
  structure?: {
    has_includes: boolean;
    has_namespace: boolean;
    has_kernel_class: boolean;
    has_compute: boolean;
  };
  ascend_c_apis?: { api: string; desc: string }[];
  api_count?: number;
  tiling?: { has_tiling: boolean; has_tiling_key: boolean; has_block_calc: boolean; score: number };
  data_movement?: { pattern: string; stage: string; efficiency: string }[];
  parallel_strategy?: { strategy: string; desc: string }[];
  suggestions?: Record<string, OpSuggestionItem[]>;
  error?: string;
}

export interface OpCheckResult {
  ok: boolean;
  status?: string;
  passed?: boolean;
  score?: number;
  summary?: string;
  layers?: { layer: string; status: string; message: string }[];
  issues?: { level: string; layer: string; line: number; title: string; reason: string; suggestion: string }[];
  total_issues?: number;
  numeric?: {
    executed: boolean;
    shape_match?: boolean;
    max_diff?: number | null;
    has_nan?: boolean;
    has_inf?: boolean;
    passed_numeric?: boolean;
    runtime_ms?: number;
    reason?: string;
    suggestion?: string;
    error?: string;
  };
  recommendation?: string;
  error?: string;
}

export interface OpBenchmarkPoint {
  shape: number[];
  elements: number;
  avg_ms: number;
  min_ms: number;
  max_ms: number;
  fps: number;
  bandwidth_gbs: number;
  tflops: number;
  arithmetic_intensity?: number;
  ok: boolean;
  error?: string;
  chips?: Record<string, OpBenchmarkPoint & { speedup?: number; estimated?: boolean; chip?: string }>;
}

export interface OpRooflinePoint {
  shape: string;
  ai: number;
  tflops: number;
  bandwidth_gbs: number;
}

export interface OpRoofline {
  peak_bandwidth_gbs: number;
  peak_tflops_fp16: number;
  knee_ai: number;
  points: OpRooflinePoint[];
}

export interface OpChipSpec {
  name: string;
  peak_tflops_fp16: number;
  peak_bandwidth_gbs: number;
  hbm_gb: number;
  ai_core_count: number;
}

export interface OpBenchmarkResult {
  ok: boolean;
  project?: string;
  runs_per_shape?: number;
  op_type?: string;
  results?: OpBenchmarkPoint[];
  summary?: {
    shapes_tested: number;
    fastest_shape: number[];
    max_bandwidth: number;
    max_tflops: number;
    size_scaling: number;
    op_type?: string;
  };
  roofline?: OpRoofline;
  chip_specs?: Record<string, OpChipSpec>;
  error?: string;
}

export interface OpOptimizeDiffLine {
  type: 'header' | 'removed' | 'added' | 'context';
  line?: number;
  content: string;
}

export interface OpOptimizationItem {
  type: string;
  title: string;
  description: string;
  original: string;
  optimized: string;
  expected_gain: string;
}

export interface OpOptimizeResult {
  ok: boolean;
  original_code?: string;
  optimized_code?: string;
  changed?: boolean;
  optimizations?: OpOptimizationItem[];
  diff?: any[];
  op_type?: string;
  error?: string;
}

export interface OpRegisterResult {
  ok: boolean;
  op_name?: string;
  soc_version?: string;
  inputs?: { index: number; name: string; dtype: string; format: string }[];
  outputs?: { index: number; name: string; dtype: string; format: string }[];
  files?: {
    info: string;
    pytorch_binding: string;
    register_script: string;
    cmake: string;
  };
  project_tree?: string;
  error?: string;
}

export interface OpUploadFileInfo {
  name: string;
  is_entry: boolean;
  lines?: number;
}

export interface OpUploadResult {
  ok: boolean;
  filename?: string;
  files?: OpUploadFileInfo[];
  entry_code?: string;
  entry_file?: string;
  error?: string;
}

export interface OpBatchFileResult {
  file: string;
  language: string;
  lines: number;
  severity: string;
  check: OpCheckResult;
  analyze: OpAnalyzeResult | OpAnalyzeCannResult | null;
  optimize?: any;
  summary: {
    critical: number;
    medium: number;
    normal: number;
    passed: number;
    fixable?: boolean;
  };
}

export interface OpBatchAnalyzeResult {
  ok: boolean;
  package_name?: string;
  mode?: string;
  total_files?: number;
  results?: OpBatchFileResult[];
  overall_summary?: {
    total_issues: number;
    critical: number;
    medium: number;
    normal: number;
    passed: number;
    overall_score: number;
    recommendation: string;
  };
  error?: string;
}

// ========== 自研算子开发流程类型 ==========

export interface CannFlowStep {
  step: number;
  title: string;
  desc: string;
  checklist: string[];
  commands: string[];
}

export interface CannFlowResult {
  ok: boolean;
  flow?: CannFlowStep[];
  error?: string;
}

export interface CannSampleFileInfo {
  path: string;
  code: string;
}

export interface CannSampleInfo {
  name: string;
  category: string;
  difficulty: string;
  desc: string;
  files: string[];
}

export interface CannSampleDetail {
  ok: boolean;
  key?: string;
  name?: string;
  category?: string;
  difficulty?: string;
  desc?: string;
  files?: CannSampleFileInfo[];
  test_code?: string;
  error?: string;
}

export interface CannRepoInfo {
  name: string;
  url: string;
  desc: string;
  branch: string;
}

export interface CannPrInfo {
  id: string;
  title: string;
  description: string;
  source_branch: string;
  target_branch: string;
  status: string;
  linked_op: string;
  linked_issue: string;
  author: string;
  created_at: string;
  updated_at: string;
}

export interface CannIssueInfo {
  id: string;
  title: string;
  description: string;
  type: string;
  priority: string;
  status: string;
  linked_op: string;
  linked_pr: string;
  author: string;
  created_at: string;
  updated_at: string;
}

export interface GraspPoint {
  x: number;
  y: number;
  angle_deg: number;
  w: number;
  h: number;
  type: string;
}

export interface YoloBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  conf: number;
  cls: number;
  label: string;
  obb?: number[][];
  area_ratio?: number;
  defect_level?: string;
  grasp?: GraspPoint;
}

export interface YoloKeypoints {
  points: number[][];
  conf: number[];
}

export interface YoloClassifyItem {
  label: string;
  conf: number;
}

export interface YoloClassify {
  top1: string;
  top1_conf: number;
  top5: YoloClassifyItem[];
}

export interface YoloInferResult {
  ok: boolean;
  num_boxes?: number;
  boxes?: YoloBox[];
  keypoints?: YoloKeypoints[];
  skeleton?: number[][];
  kpt_names?: string[];
  masks?: number[][][];
  classify?: YoloClassify;
  inference_ms?: number;
  speed?: Record<string, number>;
  image_size?: number[];
  model?: string;
  device?: string;
  is_obb?: boolean;
  is_pose?: boolean;
  is_seg?: boolean;
  is_cls?: boolean;
  defect_level?: string;
  image_name?: string;
  record_id?: number | null;
  error?: string;
}

export interface YoloBatchItem {
  image: string;
  num_boxes: number;
  boxes: YoloBox[];
  inference_ms: number;
  image_size: number[];
  vis_data_url: string;
  defect_level?: string;
}

export interface YoloBatchResult {
  ok: boolean;
  num_images?: number;
  total_boxes?: number;
  avg_inference_ms?: number;
  results?: YoloBatchItem[];
  model?: string;
  device?: string;
  is_obb?: boolean;
  conf?: number;
  imgsz?: number;
  record_ids?: (number | null)[];
  error?: string;
}

export interface InferenceRecord {
  id: number;
  ts: number;
  time: string;
  source: string;
  image_name: string;
  model: string;
  device: string;
  num_boxes: number;
  defect_level: string;
  inference_ms: number;
  conf: number;
  imgsz: number;
  boxes: YoloBox[];
  grasps: GraspPoint[];
}

export interface DatasetStats {
  ok: boolean;
  id: string;
  yaml_path?: string;
  names?: Record<string, string>;
  splits?: { split: string; images: number; instances: number }[];
  classes?: { name: string; count: number }[];
  total_images?: number;
  total_instances?: number;
  class_count?: number;
  error?: string;
}

export interface ModelCompareItem {
  model: string;
  ok: boolean;
  map50?: number;
  map5095?: number;
  precision?: number;
  recall?: number;
  val_time_s?: number;
  params_M?: number;
  size_mb?: number;
  task?: string;
  device?: string;
  error?: string;
}

export interface ModelCompareResult {
  ok: boolean;
  results?: ModelCompareItem[];
  recommendation?: {
    best_model: string;
    best_map50: number;
    reason: string;
    fastest_model: string;
    fastest_time_s: number;
    smallest_model: string;
    smallest_size_mb: number;
  } | null;
  data_yaml?: string;
  imgsz?: number;
  conf?: number;
  error?: string;
}

export interface YoloSample {
  name: string;
  description: string;
  data_url: string;
}

export interface YoloAnalyzeResult {
  ok: boolean;
  image_type?: string;
  type_label?: string;
  recommended_model?: string;
  recommended_conf?: number;
  model_desc?: string;
  score?: number;
  scores?: Record<string, number>;
  reasons?: string[];
  features?: Record<string, number>;
  error?: string;
}

export interface YoloBenchmarkResult {
  ok: boolean;
  runs?: number;
  avg_ms?: number;
  min_ms?: number;
  max_ms?: number;
  fps?: number;
  device?: string;
  model?: string;
  imgsz?: number;
  error?: string;
}

export interface JobInfo {
  job_id: string;
  status: string;
  model?: string;
  data?: string;
  epochs?: number;
  batch?: number;
  imgsz?: number;
  created_at?: string;
  started_at?: string;
  finished_at?: string;
  pid?: number;
  save_dir?: string;
  model_name?: string;
  error?: string;
}

export interface JobMetricsResult {
  ok: boolean;
  job_id?: string;
  epochs?: number;
  metrics?: Record<string, any>[];
  error?: string;
}

export interface JobArtifact {
  name: string;
  rel_path: string;
  size: number;
  category: string;
  mtime: string;
}

export interface JobArtifactsResult {
  ok: boolean;
  job_id?: string;
  save_dir?: string;
  artifacts?: JobArtifact[];
  error?: string;
}

export interface JobArtifactFileResult {
  ok: boolean;
  job_id?: string;
  rel_path?: string;
  category?: string;
  size?: number;
  content?: string;
  error?: string;
}

export interface ModelInfo {
  id: string;
  name: string;
  path: string;
  size_mb: number;
  task: string;
  ready: boolean;
  source?: string;
  job_id?: string;
}

export interface DatasetInfo {
  id: string;
  name: string;
  path: string;
  category?: string;
  task?: string;
}

export interface DatasetUploadResult {
  ok: boolean;
  name?: string;
  yaml_path?: string;
  image_count?: number;
  dest_dir?: string;
  error?: string;
}

export interface SystemMetrics {
  cpu_percent: number;
  cpu_count: number;
  mem_total_gb: number;
  mem_used_gb: number;
  mem_percent: number;
  disk_total_gb: number;
  disk_used_gb: number;
  disk_percent: number;
}

export interface ServiceLogResult {
  ok: boolean;
  logs: string;
  total_lines?: number;
  service?: string;
}

// ========== 文件传输 ==========
export interface TransferItem {
  name: string;
  path: string;
  is_dir: boolean;
  size: number;
  modified: number;
}

export interface TransferBrowseResult {
  ok: boolean;
  path?: string;
  parent?: string;
  items?: TransferItem[];
  root?: string;
  error?: string;
}

export interface TransferCheckResult {
  ok: boolean;
  target?: string;
  exists?: { name: string; path: string; size: number; modified: number }[];
  missing?: string[];
}

export interface TransferUploadResult {
  ok: boolean;
  filename?: string;
  size?: number;
  path?: string;
  count?: number;
  files?: { filename: string; size: number; path: string }[];
  error?: string;
}

export interface TransferTestSourceResult {
  ok: boolean;
  available?: boolean;
  http_code?: number | string;
  size_bytes?: number;
  speed_mbps?: number;
  speed_bps?: number;
  time_total_s?: number;
  latency_ms?: number;
  error?: string;
}

export interface TransferSource {
  name: string;
  url: string;
  desc: string;
  type: string;
}

export interface ChipInfo {
  name: string;
  series: string;
  cann: string;
  role: string;
  precision: string[];
  hbm: string;
  status: 'current' | 'target' | 'legacy' | 'supported';
  note: string;
}

/**
 * 算子兼容项。型号列由后端下发，键名随设备型号动态变化，
 * 因此用索引签名承载，前端不硬编码任何型号名。
 */
export interface OpCompat {
  op: string;
  category: string;
  note: string;
  /** 其余键为型号名 -> 支持程度 */
  [chip: string]: string;
}

export interface CompatMatrixResult {
  ok: boolean;
  /** 该矩阵是否适用于当前设备（不适用时返回 false） */
  applicable?: boolean;
  family?: string;
  family_label?: string;
  note?: string;
  chips: ChipInfo[];
  op_compat: OpCompat[];
}

export interface ConvertSampleResult {
  ok: boolean;
  sample: {
    images: { id: number; file_name: string; width: number; height: number }[];
    annotations: { id: number; image_id: number; category_id: number; bbox: number[]; area: number; iscrowd: number }[];
    categories: { id: number; name: string }[];
  };
}

export interface YoloPreset {
  label: string;
  conf: number;
  iou: number;
  imgsz: number;
}

export interface YoloSeries {
  label: string;
  prefix: string;
  sizes: string[];
  tasks: string[];
  obb_sizes: string[];
}

export interface YoloPresetsResult {
  ok: boolean;
  presets: YoloPreset[];
  series: YoloSeries[];
}

// ========== 国产算力设备抽象（自动识别与切换） ==========

/** 设备能力开关：驱动前端按设备类型裁剪功能入口 */
export interface DeviceCapabilities {
  /** 自研算子语言编译/剖析链路 */
  vendor_kernel_dev: boolean;
  /** 设备专有离线模型（OM/ATC）转换与部署 */
  vendor_offline_model: boolean;
  /** 设备专有量化压缩工具 */
  vendor_quant: boolean;
  monitor: boolean;
  train: boolean;
  infer: boolean;
  device_info: boolean;
}

/** 单个后端的中性化描述（不含厂商型号） */
export interface DeviceBackendDesc {
  key: string;
  family: string;
  family_label: string;
  label: string;
  /** 选项区分提示（中性，如「本机已检测 · 工具链 3.7.1.5」） */
  hint?: string;
  transport?: string;
  tool?: string;
  tool_version?: string;
  toolkit_version?: string;
  driver_version?: string;
  torch_binding?: string;
  torch_ready?: boolean;
  torch_device?: string;
  available?: boolean;
  active?: boolean;
  device_count?: number;
  memory_total_mb?: number;
  capabilities?: DeviceCapabilities;
  mode_label?: string;
}

export interface DeviceSelection {
  mode: 'auto' | 'manual' | string;
  backend: string;
  env_locked?: boolean;
  env_value?: string;
  updated_at?: number;
  updated_by?: string;
}

export interface DeviceInfoResult {
  ok: boolean;
  active: DeviceBackendDesc;
  detected: DeviceBackendDesc[];
  selection: DeviceSelection;
  supported: DeviceBackendDesc[];
  ts?: number;
}

export interface DeviceCapabilitiesResult {
  ok: boolean;
  backend: string;
  family: string;
  family_label: string;
  label: string;
  capabilities: DeviceCapabilities;
}