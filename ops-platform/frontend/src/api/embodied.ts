/** 具身智能数据转换 API 封装 — 独立模块，不修改主 client.ts */
import axios from 'axios';

const getProxyBase = (): string => {
  const m = window.location.pathname.match(/^\/[^/]+\/proxy\/d+\//);
  return m ? m[0] : '/';
};

const proxyBase = getProxyBase();

const client = axios.create({
  baseURL: `${proxyBase}api/embodied`,
  timeout: 600000,
});

client.interceptors.request.use((config) => {
  const token = sessionStorage.getItem('ops_auth_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export interface EmbodiedFormat {
  key: string;
  name: string;
  desc: string;
  category?: string; // "base" | "special"
}

export interface EmbodiedEpisodeInfo {
  id: number;
  key: string;
  steps: number;
}

export interface EmbodiedPreviewResult {
  ok: boolean;
  source_type?: string;
  source_path?: string;
  total_episodes?: number;
  episodes?: EmbodiedEpisodeInfo[];
  error?: string;
}

export interface EmbodiedConvertResult {
  ok: boolean;
  total_episodes?: number;
  success?: number;
  failed?: number;
  total_steps?: number;
  output_path?: string;
  failed_episodes?: { id: number; error: string }[];
  elapsed?: number;
  source_type?: string;
  target_format?: string;
  error?: string;
}

export async function fetchEmbodiedFormats(): Promise<{ ok: boolean; formats: EmbodiedFormat[] }> {
  const r = await client.get('/formats');
  return r.data;
}

export async function fetchEmbodiedPresets(): Promise<{ ok: boolean; presets: Record<string, any> }> {
  const r = await client.get('/presets');
  return r.data;
}

export async function previewEmbodiedSource(
  source_type: string,
  source_path: string,
  field_mapping?: Record<string, any>,
): Promise<EmbodiedPreviewResult> {
  const r = await client.post('/preview', { source_type, source_path, field_mapping });
  return r.data;
}

export async function convertEmbodiedData(params: Record<string, any>): Promise<EmbodiedConvertResult> {
  const r = await client.post('/convert', params);
  return r.data;
}

export async function generateEmbodiedConfig(params: Record<string, any>): Promise<{ ok: boolean; yaml: string }> {
  const r = await client.post('/generate-config', params);
  return r.data;
}

export interface BrowseDirItem {
  name: string;
  path: string;
  size?: number;
}

export interface BrowseDirResult {
  ok: boolean;
  path?: string;
  parent?: string;
  dirs?: BrowseDirItem[];
  files?: BrowseDirItem[];
  error?: string;
}

export async function browseEmbodiedDir(path: string = '/'): Promise<BrowseDirResult> {
  const r = await client.get('/browse', { params: { path } });
  return r.data;
}

export interface AutoDetectFieldsResult {
  ok: boolean;
  error?: string;
  structure?: string[];
  total_datasets?: number;
  demo_keys?: string[];
  detected?: {
    action: string | null;
    state: string | null;
    cameras: Record<string, string>;
    reward: string | null;
    done: string | null;
    language: string | null;
  };
  suggested_mapping?: Record<string, any>;
}

export async function autoDetectHdf5Fields(path: string, sourceType?: string): Promise<AutoDetectFieldsResult> {
  const r = await client.get('/auto-detect', { params: { path, source_type: sourceType } });
  return r.data;
}
