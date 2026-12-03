import client from './client';

// ============================================================
// 类型定义
// ============================================================

export interface VLAProject {
  id: string;
  name: string;
  data_dir: string;
  data_format: string;
  total_frames: number;
  fps: number;
  duration: number;
  time_source: string;
  has_timestamp: boolean;
  visual_sources: VisualSource[];
  main_source: string;
  status: string;
  created_at: number;
  updated_at: number;
  sub_episode_count?: number;
  sub_episodes?: SubEpisode[];
  last_frame?: number;
}

export interface VisualSource {
  name: string;
  type: string;  // 'image_folder' | 'h5_image' | 'video'
  path: string;
  abs_path?: string;
  frame_count: number;
  file_list?: string[];
  file_paths?: string[];  // 完整图片路径数组（image_folder 类型）
  thumbnail?: string;
  selected?: boolean;
  dataset?: string;          // h5_image: 当前 dataset 路径
  dataset_template?: string; // h5_image: 模板，如 data/{demo}/obs/cam
}

export interface SubEpisode {
  id: string;
  project_id: string;
  sub_id: number;
  demo_id?: string;
  start_frame: number;
  end_frame: number;
  start_time: number | null;
  end_time: number | null;
  prompt_en: string;
  prompt_zh: string;
  involved_hand: string;
  note: string;
}

export interface TimeInfo {
  has_timestamp: boolean;
  time_source: string;
  fps: number;
  total_frames: number;
  duration: number;
  frame_times: Record<string, (number | null)[]>;
  aligned_indices: Record<string, number[]>;
  main_source: string;
}

// ============================================================
// API 函数
// ============================================================

// 格式检测
export async function detectFormat(data_dir: string) {
  return (await client.post('/vla/detect-format', { data_dir })).data;
}

// 扫描视觉源
export async function scanVisualSources(data_dir: string, format?: string) {
  return (await client.post('/vla/scan-sources', { data_dir, format })).data;
}

// 处理时间戳
export async function processTimestamps(data_dir: string, sources: VisualSource[], format: string) {
  return (await client.post('/vla/process-timestamps', { data_dir, sources, format })).data;
}

// 获取帧图片
export async function getFrame(source: VisualSource, frame_idx: number, data_dir: string) {
  return (await client.post('/vla/get-frame', { source, frame_idx, data_dir })).data;
}

// 批量获取帧图片
export async function getFrameBatch(sources: VisualSource[], frame_idx: number, data_dir: string) {
  return (await client.post('/vla/get-frame-batch', { sources, frame_idx, data_dir })).data;
}

// 视频连续抽帧窗口（播放时预抽，比逐帧抽快得多；scale_width>0 输出缩放后小图）
export async function getVideoBurst(sources: VisualSource[], start_frame: number, count: number, data_dir: string, scale_width = 0) {
  return (await client.post('/vla/video-burst', { sources, start_frame, count, data_dir, scale_width })).data;
}

// 获取 H5 信息
export async function getH5Info(data_dir: string) {
  return (await client.post('/vla/h5-info', { data_dir })).data;
}

// 项目管理
export async function fetchVLAProjects() {
  return (await client.get('/vla/projects')).data;
}

export async function createVLAProject(
  name: string, data_dir: string, data_format: string,
  total_frames: number, fps: number, duration: number,
  time_source: string, has_timestamp: boolean,
  visual_sources: VisualSource[], main_source: string
) {
  return (await client.post('/vla/create', {
    name, data_dir, data_format, total_frames, fps, duration,
    time_source, has_timestamp, visual_sources, main_source
  })).data;
}

export async function fetchVLAProject(project_id: string) {
  return (await client.get(`/vla/${project_id}`)).data;
}

export async function deleteVLAProject(project_id: string) {
  return (await client.delete(`/vla/${project_id}`)).data;
}

// 从数据集目录中的 vla_annotation.json 同步标注（幂等）
export async function syncVLAAnnotations(project_id: string) {
  return (await client.post(`/vla/${project_id}/sync`)).data;
}

// 子任务
export async function addSubEpisode(
  project_id: string, start_frame: number, end_frame: number,
  start_time?: number, end_time?: number,
  prompt_en?: string, prompt_zh?: string,
  involved_hand?: string, note?: string,
  demo_id?: string
) {
  return (await client.post(`/vla/${project_id}/sub`, {
    start_frame, end_frame, start_time, end_time,
    prompt_en, prompt_zh, involved_hand, note, demo_id
  })).data;
}

export async function updateSubEpisode(sub_id: string, updates: Partial<SubEpisode>) {
  return (await client.put(`/vla/sub/${sub_id}`, updates)).data;
}

export async function deleteSubEpisode(sub_id: string) {
  return (await client.delete(`/vla/sub/${sub_id}`)).data;
}

// 进度保存
export async function saveProgress(project_id: string, last_frame: number) {
  return (await client.post(`/vla/${project_id}/progress`, { last_frame })).data;
}

// 导出（preview=true 仅返回内容不写盘）
export async function exportVLAProject(project_id: string, preview = false) {
  return (await client.post(`/vla/${project_id}/export`, { preview })).data;
}

// 数据切分
export async function splitVLAData(json_path: string, output_dir: string) {
  return (await client.post('/vla/split', { json_path, output_dir }, { timeout: 300000 })).data;
}

// 浏览服务器目录
export async function browseDirs(path?: string) {
  return (await client.post('/vla/browse-dirs', { path: path || '' })).data;
}

// 上传数据集 zip
export async function uploadVLAData(file: File, onProgress?: (pct: number) => void) {
  const formData = new FormData();
  formData.append('file', file);
  return (await client.post('/vla/upload-data', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 600000,
    onUploadProgress: (e: any) => {
      if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100));
    },
  })).data;
}
