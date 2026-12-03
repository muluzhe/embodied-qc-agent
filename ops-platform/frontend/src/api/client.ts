import axios from 'axios';
import type { NpuDevice, NpuHealth, NpuProcess, McpTool, McpCallResult, OpCompileResult, OpProfileResult, OpRunResult, OpSuggestResult, OpPresetsResult, OpPresetCodeResult, OpAnalyzeResult, OpAnalyzeCannResult, OpCheckResult, OpBenchmarkResult, OpOptimizeResult, OpUploadResult, OpBatchAnalyzeResult, CannFlowResult, CannSampleDetail, CannPrInfo, CannIssueInfo, YoloInferResult, YoloBenchmarkResult, YoloBatchResult, InferenceRecord, ModelCompareResult, DatasetStats, YoloSample, YoloAnalyzeResult, JobInfo, JobMetricsResult, JobArtifactsResult, JobArtifactFileResult, ModelInfo, DatasetInfo, DatasetUploadResult, SystemMetrics, ServiceLogResult, DeviceInfoResult, DeviceCapabilitiesResult } from './types';

const getProxyBase = (): string => {
  const m = window.location.pathname.match(/^\/[^/]+\/proxy\/\d+\//);
  return m ? m[0] : '/';
};

const proxyBase = getProxyBase();

const client = axios.create({
  baseURL: `${proxyBase}api`,
  timeout: 300000,
});

client.interceptors.request.use((config) => {
  const token = sessionStorage.getItem('ops_auth_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

client.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      const url = error.config?.url ?? '';
      if (!url.includes('/auth/login')) {
        sessionStorage.removeItem('ops_auth_token');
        sessionStorage.removeItem('ops_auth_username');
        sessionStorage.removeItem('ops_auth_role');
        sessionStorage.removeItem('ops_auth_level');
        sessionStorage.removeItem('ops_auth_display');

        if (!window.location.pathname.endsWith('/login')) {
          window.location.href = `${proxyBase}login`;
        }
      }
    }
    if (error.response?.status === 403) {
      const detail = error.response?.data?.detail || '权限不足';
      import('antd').then(({ message }) => message.error(detail));
    } else if (!error.response) {
      import('antd').then(({ message }) => message.error('网络异常，请检查连接后重试'));
    } else if (error.response.status >= 500) {
      const detail = error.response?.data?.detail || '服务器内部错误';
      import('antd').then(({ message }) => message.error(detail));
    }
    return Promise.reject(error);
  },
);

export async function fetchNpuStatus(chip: number = -1): Promise<NpuDevice[]> {
  const resp = await client.get<NpuDevice[]>('/npu/status', { params: { chip } });
  return resp.data;
}

export async function fetchNpuProcesses(chip: number = -1): Promise<NpuProcess[]> {
  const resp = await client.get<NpuProcess[]>('/npu/processes', { params: { chip } });
  return resp.data;
}

export async function fetchNpuHealth(): Promise<NpuHealth> {
  const resp = await client.get<NpuHealth>('/npu/health');
  return resp.data;
}

export async function fetchNpuHistory(metric: string = 'utilization', minutes: number = 60, chip: number = -1): Promise<any> {
  const resp = await client.get('/npu/history', { params: { metric, minutes, chip } });
  return resp.data;
}

export async function fetchMonitorThresholds(): Promise<any> {
  const resp = await client.get('/monitor/thresholds');
  return resp.data;
}

export async function updateMonitorThresholds(thresholds: Record<string, number>): Promise<any> {
  const resp = await client.put('/monitor/thresholds', thresholds);
  return resp.data;
}

export async function fetchNpuCompute(): Promise<any> {
  const resp = await client.get('/npu/compute');
  return resp.data;
}

export async function fetchActiveTasks(): Promise<any> {
  const resp = await client.get('/monitor/active-tasks');
  return resp.data;
}

export async function fetchRecentTasks(limit: number = 20): Promise<any> {
  const resp = await client.get('/monitor/recent-tasks', { params: { limit } });
  return resp.data;
}

export async function fetchTaskSnapshots(taskId: string, limit: number = 100): Promise<any> {
  const resp = await client.get(`/monitor/task/${taskId}/snapshots`, { params: { limit } });
  return resp.data;
}

export async function fetchMcpTools(): Promise<McpTool[]> {
  const resp = await client.get<McpTool[]>('/mcp/tools');
  return resp.data;
}

export async function callMcpTool(name: string, args: Record<string, any>): Promise<McpCallResult> {
  const resp = await client.post<McpCallResult>('/mcp/call', args, { params: { name } });
  return resp.data;
}

export async function opCompile(project: string, chip: string = '', shape: number[] = [], serverId: string = ''): Promise<OpCompileResult> {
  const resp = await client.post<OpCompileResult>('/op/compile', null, { params: { project, chip, shape: shape.length ? JSON.stringify(shape) : '', server_id: serverId }, timeout: 90000 });
  return resp.data;
}

export async function opProfile(project: string, shape: number[], serverId: string = ''): Promise<OpProfileResult> {
  const resp = await client.post<OpProfileResult>('/op/profile', { project, shape, server_id: serverId }, { timeout: 120000 });
  return resp.data;
}

export async function opRun(project: string, shape: number[], serverId: string = ''): Promise<OpRunResult> {
  const resp = await client.post<OpRunResult>('/op/run', { project, shape, server_id: serverId }, { timeout: 90000 });
  return resp.data;
}

export async function opCannCompile(code: string, chip: string = '', serverId: string = ''): Promise<OpCompileResult> {
  const resp = await client.post<OpCompileResult>('/op/cann-compile', { code, chip, server_id: serverId }, { timeout: 60000 });
  return resp.data;
}

export async function opCannProfile(code: string, shape: number[], serverId: string = ''): Promise<OpProfileResult> {
  const resp = await client.post<OpProfileResult>('/op/cann-profile', { code, shape, server_id: serverId }, { timeout: 60000 });
  return resp.data;
}

export async function opCannRun(code: string, shape: number[], serverId: string = ''): Promise<OpRunResult> {
  const resp = await client.post<OpRunResult>('/op/cann-run', { code, shape, server_id: serverId }, { timeout: 60000 });
  return resp.data;
}

export async function generateTiling(shape: number[], chip: string = '', opType: string = 'elementwise', serverId: string = ''): Promise<any> {
  const resp = await client.post('/op/generate-tiling', { shape, chip, op_type: opType, server_id: serverId }, { timeout: 30000 });
  return resp.data;
}

export async function registerCann(code: string, chip: string = '', opName: string = '', serverId: string = ''): Promise<any> {
  const resp = await client.post('/op/register-cann', { code, chip, op_name: opName, server_id: serverId }, { timeout: 30000 });
  return resp.data;
}

export async function listProjects(serverId: string = ''): Promise<any> {
  const resp = await client.get('/op/projects', { params: { server_id: serverId } });
  return resp.data;
}

export async function createProject(opName: string, chip: string = '', code: string = '', serverId: string = ''): Promise<any> {
  const resp = await client.post('/op/projects/create', { op_name: opName, chip, code, server_id: serverId }, { timeout: 30000 });
  return resp.data;
}

export async function getProjectFiles(opName: string, serverId: string = ''): Promise<any> {
  const resp = await client.get(`/op/projects/${opName}/files`, { params: { server_id: serverId } });
  return resp.data;
}

export async function saveProjectFile(opName: string, filepath: string, content: string, serverId: string = ''): Promise<any> {
  const resp = await client.post(`/op/projects/${opName}/save`, { filepath, content, server_id: serverId });
  return resp.data;
}

export async function deleteProject(opName: string, serverId: string = ''): Promise<any> {
  const resp = await client.delete(`/op/projects/${opName}`, { params: { server_id: serverId } });
  return resp.data;
}

export async function opSuggest(avgKernelUs: number, bandwidthGbs: number, serverId: string = ''): Promise<OpSuggestResult> {
  const resp = await client.post<OpSuggestResult>('/op/suggest', { avg_kernel_us: avgKernelUs, bandwidth_gbs: bandwidthGbs, server_id: serverId });
  return resp.data;
}

export async function fetchOpPresets(serverId: string = ''): Promise<OpPresetsResult> {
  const resp = await client.get<OpPresetsResult>('/op/presets', { params: { server_id: serverId } });
  return resp.data;
}


export async function fetchOpPresetCode(key: string, serverId: string = ''): Promise<OpPresetCodeResult> {
  const resp = await client.get<OpPresetCodeResult>(`/op/preset/${key}`, { params: { server_id: serverId } });
  return resp.data;
}

export async function opAnalyze(code: string, serverId: string = ''): Promise<OpAnalyzeResult> {
  const resp = await client.post<OpAnalyzeResult>('/op/analyze', { code, server_id: serverId }, { timeout: 30000 });
  return resp.data;
}

export async function opAnalyzeCann(code: string): Promise<OpAnalyzeCannResult> {
  const resp = await client.post<OpAnalyzeCannResult>('/op/analyze-cann', { code }, { timeout: 30000 });
  return resp.data;
}

export async function opCheck(code: string, serverId: string = ''): Promise<OpCheckResult> {
  const resp = await client.post<OpCheckResult>('/op/check', { code, server_id: serverId }, { timeout: 60000 });
  return resp.data;
}

export async function opOptimize(code: string, serverId: string = ''): Promise<OpOptimizeResult> {
  const resp = await client.post<OpOptimizeResult>('/op/optimize', { code, server_id: serverId }, { timeout: 30000 });
  return resp.data;
}

export async function opBenchmark(
  project: string,
  shapes?: number[][],
  runs: number = 10,
  code?: string,
  compareChips: boolean = false,
  serverId: string = '',
): Promise<OpBenchmarkResult> {
  const resp = await client.post<OpBenchmarkResult>(
    '/op/benchmark',
    { project, shapes, runs, code, compare_chips: compareChips, server_id: serverId },
    { timeout: 180000 },
  );
  return resp.data;
}

export async function opUpload(file: File): Promise<OpUploadResult> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const fileData = reader.result as string;
        const resp = await client.post<OpUploadResult>(
          '/op/upload',
          { file_data: fileData, filename: file.name },
          { timeout: 30000 },
        );
        resolve(resp.data);
      } catch (e) {
        reject(e);
      }
    };
    reader.onerror = () => reject(new Error('file read failed'));
    reader.readAsDataURL(file);
  });
}

export async function uploadAndAnalyze(file: File, mode: string = 'pytorch'): Promise<OpBatchAnalyzeResult> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('mode', mode);
  const resp = await client.post<OpBatchAnalyzeResult>('/op/upload-analyze', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 180000,
  });
  return resp.data;
}

export async function uploadAndFix(file: File, mode: string = 'pytorch'): Promise<Blob> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('mode', mode);
  const resp = await client.post('/op/upload-fix', formData, {
    responseType: 'blob',
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 180000,
  });
  return resp.data;
}

// ========== 自研算子开发流程 API ==========

export async function fetchCannFlow(): Promise<CannFlowResult> {
  const resp = await client.get<CannFlowResult>('/op/cann-flow');
  return resp.data;
}

export async function fetchCannSamples(): Promise<{ ok: boolean; samples?: Record<string, any> }> {
  const resp = await client.get('/op/cann-samples');
  return resp.data;
}

export async function fetchCannSampleDetail(key: string): Promise<CannSampleDetail> {
  const resp = await client.get<CannSampleDetail>(`/op/cann-samples/${key}`);
  return resp.data;
}

export async function fetchCannRepos(): Promise<{ ok: boolean; repos?: Record<string, any> }> {
  const resp = await client.get('/op/cann-repos');
  return resp.data;
}

export async function fetchPrs(status: string = ''): Promise<CannPrInfo[]> {
  const resp = await client.get<CannPrInfo[]>('/op/prs', { params: { status } });
  return resp.data;
}

export async function createPr(data: {
  title: string; description?: string; source_branch?: string;
  target_branch?: string; linked_op?: string; linked_issue?: string;
}): Promise<{ ok: boolean; pr_id?: string; error?: string }> {
  const resp = await client.post('/op/prs/create', data);
  return resp.data;
}

export async function updatePrStatus(prId: string, status: string): Promise<{ ok: boolean; error?: string }> {
  const resp = await client.post(`/op/prs/${prId}/status`, { status });
  return resp.data;
}

export async function fetchIssues(status: string = '', type: string = ''): Promise<CannIssueInfo[]> {
  const resp = await client.get<CannIssueInfo[]>('/op/issues', { params: { status, type } });
  return resp.data;
}

export async function createIssue(data: {
  title: string; description?: string; type?: string;
  priority?: string; linked_op?: string;
}): Promise<{ ok: boolean; issue_id?: string; error?: string }> {
  const resp = await client.post('/op/issues/create', data);
  return resp.data;
}

export async function updateIssueStatus(issueId: string, status: string): Promise<{ ok: boolean; error?: string }> {
  const resp = await client.post(`/op/issues/${issueId}/status`, { status });
  return resp.data;
}

export async function yoloInfer(imageSource: string = 'random', conf: number = 0.25, imgsz: number = 640, model: string = '', iou: number = 0.45, serverId: string = ''): Promise<YoloInferResult> {
  const resp = await client.post<YoloInferResult>('/yolo/infer', { image_source: imageSource, conf, imgsz, model, iou, server_id: serverId }, { timeout: 120000 });
  return resp.data;
}

export async function yoloBenchmark(runs: number = 10, imgsz: number = 640, model: string = '', serverId: string = ''): Promise<YoloBenchmarkResult> {
  const resp = await client.post<YoloBenchmarkResult>('/yolo/benchmark', { runs, imgsz, model, server_id: serverId }, { timeout: 120000 });
  return resp.data;
}

export async function yoloVal(model: string = '', dataYaml: string = '', imgsz: number = 640, conf: number = 0.25, serverId: string = ''): Promise<any> {
  const resp = await client.post('/yolo/val', { model, data_yaml: dataYaml, imgsz, conf, server_id: serverId }, { timeout: 180000 });
  return resp.data;
}

export async function yoloInferReal(model: string = '', conf: number = 0.25, imgsz: number = 640, maxImages: number = 10, serverId: string = ''): Promise<any> {
  const resp = await client.post('/yolo/infer_real', { model, conf, imgsz, max_images: maxImages, server_id: serverId }, { timeout: 120000 });
  return resp.data;
}

export async function yoloInferBatch(files: File[], conf: number = 0.25, imgsz: number = 640, model: string = '', iou: number = 0.45, maxCount: number = 20, serverId: string = ''): Promise<YoloBatchResult> {
  const formData = new FormData();
  files.forEach((f) => formData.append('files', f));
  formData.append('conf', String(conf));
  formData.append('imgsz', String(imgsz));
  if (model) formData.append('model', model);
  formData.append('iou', String(iou));
  formData.append('max_count', String(maxCount));
  if (serverId) formData.append('server_id', serverId);
  const resp = await client.post<YoloBatchResult>('/yolo/infer/batch', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 300000,
  });
  return resp.data;
}

export async function fetchInferenceRecords(limit: number = 100, source: string = ''): Promise<{ ok: boolean; records: InferenceRecord[]; total: number }> {
  const resp = await client.get<{ ok: boolean; records: InferenceRecord[]; total: number }>('/inference/records', { params: { limit, source } });
  return resp.data;
}

export async function yoloCompare(models: string[], dataYaml: string = '', imgsz: number = 640, conf: number = 0.25, serverId: string = ''): Promise<ModelCompareResult> {
  const resp = await client.post<ModelCompareResult>('/yolo/compare', { models, data_yaml: dataYaml, imgsz, conf, server_id: serverId }, { timeout: 600000 });
  return resp.data;
}

export async function fetchDatasetStats(dsId: string): Promise<DatasetStats> {
  const resp = await client.get<DatasetStats>(`/datasets/${encodeURIComponent(dsId)}/stats`, { timeout: 60000 });
  return resp.data;
}

export async function downloadInferenceExport(fmt: 'csv' | 'xlsx' | 'json'): Promise<void> {
  await downloadReport(`/export/inference?fmt=${fmt}`, `inference_results.${fmt}`);
}

export async function yoloSimVerify(model: string, conf: number = 0.25, imgsz: number = 640, maxImages: number = 10, benchRuns: number = 5, serverId: string = ''): Promise<any> {
  const resp = await client.post('/yolo/sim-verify', { model, conf, imgsz, max_images: maxImages, bench_runs: benchRuns, server_id: serverId }, { timeout: 30000 });
  return resp.data;
}

export async function yoloTrain(epochs: number = 50, imgsz: number = 640, batch: number = 8, serverId: string = ''): Promise<any> {
  const resp = await client.post('/yolo/train', { epochs, imgsz, batch, server_id: serverId }, { timeout: 600000 });
  return resp.data;
}

export async function yoloSimVerifyStatus(taskId: string): Promise<any> {
  const resp = await client.get(`/yolo/sim-verify-status/${taskId}`, { timeout: 10000 });
  return resp.data;
}

export async function fetchYoloSamples(): Promise<YoloSample[]> {
  const resp = await client.get<{ ok: boolean; samples: YoloSample[] }>('/yolo/samples', { timeout: 30000 });
  return resp.data.samples || [];
}

export async function analyzeYoloImage(imageSource: string): Promise<YoloAnalyzeResult> {
  const resp = await client.post<YoloAnalyzeResult>('/yolo/analyze', { image_source: imageSource }, { timeout: 30000 });
  return resp.data;
}

export async function fetchJobs(status: string = '', keyword: string = ''): Promise<JobInfo[]> {
  const resp = await client.get<JobInfo[]>('/jobs', { params: { status, keyword } });
  return resp.data;
}

export async function fetchJobDetail(jobId: string): Promise<{ ok: boolean; job?: JobInfo }> {
  const resp = await client.get(`/jobs/${jobId}`);
  return resp.data;
}

export async function submitJob(model: string, data: string, epochs: number, batch: number, imgsz: number, modelName: string = '', workers: number = 8, serverId: string = ''): Promise<{ ok: boolean; job_id?: string; error?: string }> {
  const resp = await client.post('/jobs/submit', { model, data, epochs, batch, imgsz, model_name: modelName, workers, server_id: serverId }, { timeout: 30000 });
  return resp.data;
}

export async function cancelJob(jobId: string): Promise<{ ok: boolean; error?: string }> {
  const resp = await client.post(`/jobs/${jobId}/cancel`);
  return resp.data;
}

export async function renameJob(jobId: string, modelName: string): Promise<{ ok: boolean; error?: string }> {
  const resp = await client.post(`/jobs/${jobId}/rename`, { model_name: modelName });
  return resp.data;
}

export async function fetchJobLogs(jobId: string, tail: number = 200): Promise<ServiceLogResult> {
  const resp = await client.get<ServiceLogResult>(`/jobs/${jobId}/logs`, { params: { tail } });
  return resp.data;
}

export async function fetchJobMetrics(jobId: string): Promise<JobMetricsResult> {
  const resp = await client.get<JobMetricsResult>(`/jobs/${jobId}/metrics`);
  return resp.data;
}

export async function fetchJobArtifacts(jobId: string): Promise<JobArtifactsResult> {
  const resp = await client.get<JobArtifactsResult>(`/jobs/${jobId}/artifacts`);
  return resp.data;
}

export async function fetchJobArtifactFile(jobId: string, path: string): Promise<JobArtifactFileResult> {
  const resp = await client.get<JobArtifactFileResult>(`/jobs/${jobId}/artifacts/file`, { params: { path } });
  return resp.data;
}

export function getJobArtifactUrl(jobId: string, path: string): string {
  return `${proxyBase}api/jobs/${jobId}/artifacts/file?path=${encodeURIComponent(path)}`;
}

export async function fetchModels(): Promise<ModelInfo[]> {
  const resp = await client.get<ModelInfo[]>('/models');
  return resp.data;
}

export async function fetchDatasets(): Promise<DatasetInfo[]> {
  const resp = await client.get<DatasetInfo[]>('/datasets');
  return resp.data;
}

export async function uploadDataset(file: File, datasetName: string = '', signal?: AbortSignal): Promise<DatasetUploadResult> {
  const formData = new FormData();
  formData.append('file', file);
  if (datasetName) formData.append('dataset_name', datasetName);
  const resp = await client.post<DatasetUploadResult>('/datasets/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 120000,
    signal: signal,
  });
  return resp.data;
}

export async function createDataset(data: { name: string; classes: string[]; train_dir?: string; val_dir?: string }): Promise<any> {
  const resp = await client.post('/datasets/create', data);
  return resp.data;
}

export async function fetchSystemMetrics(): Promise<SystemMetrics> {
  const resp = await client.get<SystemMetrics>('/system');
  return resp.data;
}

export async function fetchSystemEnv(): Promise<any> {
  const resp = await client.get('/system/env');
  return resp.data;
}

export async function fetchServiceLogs(service: string, tail: number = 200): Promise<ServiceLogResult> {
  const resp = await client.get<ServiceLogResult>(`/logs/${service}`, { params: { tail } });
  return resp.data;
}

// ========== 模型压缩 ==========
export async function fetchCompressStrategies() {
  return (await client.get('/compress/strategies')).data;
}
export async function fetchCompressTasks() {
  return (await client.get('/compress/tasks')).data;
}
export async function createCompressTask(model_name: string, strategy_key: string, config?: any, server_id: string = '') {
  return (await client.post('/compress/create', { model_name, strategy_key, config, server_id })).data;
}
export async function deleteCompressTask(task_id: string) {
  return (await client.delete(`/compress/${task_id}`)).data;
}
export async function fetchCompressTask(task_id: string) {
  return (await client.get(`/compress/${task_id}`)).data;
}

// ========== 模型部署 ==========
export async function fetchDeployTypes() {
  return (await client.get('/deploy/types')).data;
}
export async function fetchDeployFormats() {
  return (await client.get('/deploy/formats')).data;
}
export async function fetchDeployServices() {
  return (await client.get('/deploy/services')).data;
}
export async function createDeployService(name: string, model_name: string, deploy_type: string, config?: any) {
  return (await client.post('/deploy/create', { name, model_name, deploy_type, config })).data;
}
export async function stopDeployService(service_id: string) {
  return (await client.post(`/deploy/${service_id}/stop`)).data;
}
export async function deleteDeployService(service_id: string) {
  return (await client.delete(`/deploy/${service_id}`)).data;
}
export async function fetchConvertTasks() {
  return (await client.get('/deploy/convert-tasks')).data;
}
export async function createConvertTask(model_name: string, format_key: string, config?: any) {
  return (await client.post('/deploy/convert', { model_name, format_key, config })).data;
}

// ========== 数据标注 ==========
export async function fetchAnnotateTypes() {
  return (await client.get('/annotate/types')).data;
}
export async function fetchAnnotateProjects() {
  return (await client.get('/annotate/projects')).data;
}
export async function createAnnotateProject(name: string, task_type: string, classes: string[]) {
  return (await client.post('/annotate/create', { name, task_type, classes })).data;
}
export async function fetchAnnotateProject(project_id: string) {
  return (await client.get(`/annotate/${project_id}`)).data;
}
export async function addAnnotateImage(project_id: string, image_name: string, width: number, height: number) {
  return (await client.post(`/annotate/${project_id}/image`, { image_name, width, height })).data;
}
export async function saveAnnotation(item_id: string, annotations: any[]) {
  return (await client.post(`/annotate/item/${item_id}`, { annotations })).data;
}
export async function exportAnnotate(project_id: string, format: string) {
  return (await client.post(`/annotate/${project_id}/export`, { format })).data;
}
export async function exportYoloZip(project_id: string) {
  const resp = await client.get(`/annotate/${project_id}/export-yolo`, { responseType: 'blob', timeout: 60000 });
  return resp.data;
}
export async function deleteAnnotateProject(project_id: string) {
  return (await client.delete(`/annotate/${project_id}`)).data;
}
export async function uploadAnnotateVideo(project_id: string, file: File, frame_interval: number, auto_track: boolean, ai_prelabel: boolean, model_name: string = 'yolo11s.pt') {
  const fd = new FormData();
  fd.append('file', file);
  return (await client.post(`/annotate/${project_id}/video`, fd, {
    params: { frame_interval, auto_track, ai_prelabel, model_name },
    timeout: 300000,
  })).data;
}
export async function aiReviewAnnotate(project_id: string, strictness: string, iou_threshold: number) {
  return (await client.post(`/annotate/${project_id}/ai-review`, { strictness, iou_threshold })).data;
}
export async function batchAnnotate(project_id: string) {
  return (await client.post(`/annotate/${project_id}/batch`)).data;
}
export async function autoAnnotateImages(project_id: string, model_name: string, conf: number, imgsz: number, iou: number, only_pending: boolean = true) {
  return (await client.post(`/annotate/${project_id}/auto-annotate`, { model_name, conf, imgsz, iou, only_pending })).data;
}
export async function qualityReportAnnotate(project_id: string) {
  return (await client.get(`/annotate/${project_id}/quality-report`)).data;
}
export async function videoTrackAnnotate(project_id: string, tracker: string, frame_interval: number) {
  return (await client.post(`/annotate/${project_id}/track`, { tracker, frame_interval })).data;
}
export async function visualizeAnnotate(project_id: string) {
  return (await client.get(`/annotate/${project_id}/visualize`, { timeout: 60000 })).data;
}

export async function fetchAnnotateItemImage(item_id: string) {
  return (await client.get(`/annotate/item/${item_id}/image`, { timeout: 30000 })).data;
}

export async function annotateQuickUpload(files: File[], name: string, task_type: string, classes: string[]) {
  const fd = new FormData();
  for (const f of files) fd.append('files', f);
  fd.append('name', name);
  fd.append('task_type', task_type);
  fd.append('classes', JSON.stringify(classes));
  return (await client.post('/annotate/quick-upload', fd, { timeout: 120000 })).data;
}

export async function fetchAnnotateDatasets() {
  return (await client.get('/annotate/datasets')).data;
}
export async function annotateImportDataset(dataset_name: string, split: string, max_images: number, task_type: string, classes: string[] | null, project_name: string) {
  return (await client.post('/annotate/import-dataset', { dataset_name, split, max_images, task_type, classes, project_name }, { timeout: 120000 })).data;
}

export async function updateAnnotateDescription(item_id: string, description: string) {
  return (await client.post(`/annotate/item/${item_id}/description`, { description })).data;
}
export async function autoAnnotateDescribe(item_id: string) {
  return (await client.post(`/annotate/item/${item_id}/auto-describe`)).data;
}

export async function updateAnnotateClasses(project_id: string, classes: string[]) {
  return (await client.post(`/annotate/${project_id}/classes`, { classes })).data;
}

// ========== 数据标注协作 ==========
export async function claimNextItem(project_id: string) {
  return (await client.post(`/annotate/${project_id}/claim`)).data;
}
export async function releaseItemLock(item_id: string) {
  return (await client.post(`/annotate/item/${item_id}/release`)).data;
}
export async function submitAnnotateItem(item_id: string) {
  return (await client.post(`/annotate/item/${item_id}/submit`)).data;
}
export async function reviewAnnotateItem(item_id: string, action: string, note: string = '') {
  return (await client.post(`/annotate/item/${item_id}/review`, { action, note })).data;
}
export async function assignAnnotateItems(project_id: string, mode: string, targets: string[] = []) {
  return (await client.post(`/annotate/${project_id}/assign`, { mode, targets })).data;
}
export async function fetchAnnotateBoard(project_id: string) {
  return (await client.get(`/annotate/${project_id}/board`)).data;
}
export async function fetchAnnotateMembers(project_id: string) {
  return (await client.get(`/annotate/${project_id}/members`)).data;
}
export async function setAnnotateMembers(project_id: string, members: { username: string; role: string }[]) {
  return (await client.post(`/annotate/${project_id}/members`, { members })).data;
}
export async function addAnnotateMember(project_id: string, username: string, role: string = 'annotator') {
  return (await client.post(`/annotate/${project_id}/members/add`, { username, role })).data;
}
export async function removeAnnotateMember(project_id: string, username: string) {
  return (await client.post(`/annotate/${project_id}/members/remove`, { username })).data;
}
export async function fetchAnnotateSnapshot(project_id: string) {
  return (await client.get(`/annotate/${project_id}/snapshot`)).data;
}

// ========== 数据转换 ==========
export async function fetchConvertTypes() {
  return (await client.get('/convert/types')).data;
}
export async function fetchLabelFormats() {
  return (await client.get('/convert/label-formats')).data;
}
export async function fetchImageFormats() {
  return (await client.get('/convert/image-formats')).data;
}
export async function fetchAugmentStrategies() {
  return (await client.get('/convert/augment-strategies')).data;
}
export async function convertLabels(src_format: string, dst_format: string, data: any, classes?: string[]) {
  return (await client.post('/convert/labels', { src_format, dst_format, data, classes })).data;
}
export async function convertDatasetLabels(dataset_name: string, src_format: string, dst_format: string, split: string = 'train') {
  return (await client.post('/convert/dataset-labels', { dataset_name, src_format, dst_format, split }, { timeout: 120000 })).data;
}
export async function fetchConvertDatasets(): Promise<any> {
  return (await client.get('/convert/datasets')).data;
}
export async function fetchConvertOutputFile(task_id: string, file_path: string): Promise<any> {
  return (await client.get('/convert/output-file', { params: { task_id, file_path } })).data;
}
export async function convertImages(src_format: string, dst_format: string, file_count?: number, config?: any) {
  return (await client.post('/convert/images', { src_format, dst_format, file_count, config })).data;
}
export async function augmentData(strategies: string[], image_count?: number, config?: any) {
  return (await client.post('/convert/augment', { strategies, image_count, config })).data;
}
export async function fetchConvertOutput(task_id: string) {
  return (await client.get(`/convert/output/${task_id}`)).data;
}
export async function downloadConvertOutput(task_id: string) {
  const resp = await client.get(`/convert/download/${task_id}`, { responseType: 'blob', timeout: 120000 });
  return resp.data;
}

export async function splitDataset(total_count: number, train_ratio: number, val_ratio: number, test_ratio: number, config?: any) {
  return (await client.post('/convert/split', { total_count, train_ratio, val_ratio, test_ratio, config })).data;
}
export async function fetchConvertDataTasks() {
  return (await client.get('/convert/tasks')).data;
}
export async function visualizeConvert(type: string, params: any = {}) {
  return (await client.post('/convert/visualize', { type, ...params }, { timeout: 60000 })).data;
}

// ========== 数据市场 ==========
export async function fetchMarketDatasets(category?: string, keyword?: string) {
  return (await client.get('/market/datasets', { params: { category, keyword } })).data;
}
export async function fetchMarketDataset(dataset_id: string) {
  return (await client.get(`/market/dataset/${dataset_id}`)).data;
}
export async function fetchMarketCategories() {
  return (await client.get('/market/categories')).data;
}
export async function importDataset(dataset_id: string) {
  return (await client.post('/market/import', { dataset_id })).data;
}
export async function fetchImportProgress(dataset_id?: string) {
  return (await client.get('/market/import/progress', { params: dataset_id ? { dataset_id } : {} })).data;
}
export async function fetchImportedDatasets() {
  return (await client.get('/market/imported')).data;
}

// ===================== 任务大厅 =====================
export async function fetchTasks(params?: { status?: string; task_type?: string; category?: string; keyword?: string; sort?: string }) {
  return (await client.get('/tasks', { params })).data;
}
export async function fetchTaskTypes() {
  return (await client.get('/tasks/types')).data;
}
export async function fetchTaskStats() {
  return (await client.get('/tasks/stats')).data;
}
export async function fetchTask(taskId: string) {
  return (await client.get(`/tasks/${taskId}`)).data;
}
export async function createTask(data: { title: string; desc?: string; task_type?: string; category?: string; budget?: number; total_items?: number; deadline?: number; reward_per_item?: number; difficulty?: string; tags?: string[] }) {
  return (await client.post('/tasks/create', data)).data;
}
export async function assignTask(taskId: string, assignee?: string) {
  return (await client.post(`/tasks/${taskId}/assign`, { assignee })).data;
}
export async function submitTask(taskId: string, result_data?: string, item_count?: number) {
  return (await client.post(`/tasks/${taskId}/submit`, { result_data, item_count })).data;
}
export async function reviewTask(taskId: string, passed: boolean, comment?: string, rating?: number) {
  return (await client.post(`/tasks/${taskId}/review`, { passed, comment, rating })).data;
}
export async function fetchTaskSubmissions(taskId: string) {
  return (await client.get(`/tasks/${taskId}/submissions`)).data;
}
export async function seedSampleTasks() {
  return (await client.post('/tasks/seed')).data;
}
export async function fetchTaskModules() {
  return (await client.get('/tasks/modules')).data;
}

// ========== 文件传输 ==========
import type { TransferBrowseResult, TransferCheckResult, TransferUploadResult, TransferTestSourceResult, TransferSource } from './types';

export async function transferBrowse(path: string = ''): Promise<TransferBrowseResult> {
  return (await client.get('/transfer/browse', { params: { path } })).data;
}

export async function transferCheck(path: string, files: string[]): Promise<TransferCheckResult> {
  return (await client.post('/transfer/check', { path, files })).data;
}

export async function transferUpload(file: File, targetPath: string = ''): Promise<TransferUploadResult> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('target_path', targetPath);
  return (await client.post('/transfer/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }, timeout: 300000,
  })).data;
}

export async function transferUploadMultiple(files: File[], targetPath: string = ''): Promise<TransferUploadResult> {
  const formData = new FormData();
  for (const f of files) formData.append('files', f);
  formData.append('target_path', targetPath);
  return (await client.post('/transfer/upload-multiple', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }, timeout: 600000,
  })).data;
}

export function getTransferDownloadUrl(path: string): string {
  return `${proxyBase}api/transfer/download?path=${encodeURIComponent(path)}`;
}

export function getTransferPreviewUrl(path: string): string {
  return `${proxyBase}api/transfer/preview?path=${encodeURIComponent(path)}`;
}

export async function transferRemoteDownload(url: string, targetPath: string, filename: string = ''): Promise<TransferUploadResult> {
  return (await client.post('/transfer/remote-download', { url, target_path: targetPath, filename }, { timeout: 600000 })).data;
}

export async function transferTestSource(url: string): Promise<TransferTestSourceResult> {
  return (await client.post('/transfer/test-source', { url }, { timeout: 40000 })).data;
}

export async function transferMkdir(path: string) {
  return (await client.post('/transfer/mkdir', { path })).data;
}

export async function transferDelete(path: string) {
  return (await client.post('/transfer/delete', { path })).data;
}

export async function transferPreview(path: string) {
  return (await client.get('/transfer/preview', { params: { path } })).data;
}

export async function fetchTransferSources(): Promise<{ ok: boolean; sources: TransferSource[] }> {
  return (await client.get('/transfer/sources')).data;
}

// ========== 动态配置（消除前端硬编码） ==========
import type { CompatMatrixResult, ConvertSampleResult, YoloPresetsResult } from './types';

export async function fetchCompatMatrix(): Promise<CompatMatrixResult> {
  return (await client.get('/compat/matrix')).data;
}

export async function fetchConvertSample(): Promise<ConvertSampleResult> {
  return (await client.get('/convert/sample')).data;
}

export async function fetchYoloPresets(): Promise<YoloPresetsResult> {
  return (await client.get('/models/yolo-presets')).data;
}

// ========== 多服务器管理 ==========
export async function fetchServers() {
  return (await client.get('/servers')).data;
}
export async function createServer(data: { name: string; host: string; port?: number; username?: string; auth_type?: string; password?: string; key_content?: string; role?: string; tags?: string[] }) {
  return (await client.post('/servers', data)).data;
}
export async function fetchServer(serverId: string) {
  return (await client.get(`/servers/${serverId}`)).data;
}
export async function updateServer(serverId: string, data: any) {
  return (await client.put(`/servers/${serverId}`, data)).data;
}
export async function deleteServer(serverId: string) {
  return (await client.delete(`/servers/${serverId}`)).data;
}
export async function testServerConnection(serverId: string) {
  return (await client.post(`/servers/${serverId}/test`)).data;
}
export async function execServerCommand(serverId: string, command: string, timeout?: number) {
  return (await client.post(`/servers/${serverId}/exec`, { command, timeout }, { timeout: 120000 })).data;
}
export async function listServerFiles(serverId: string, path: string) {
  return (await client.get(`/servers/${serverId}/files`, { params: { path } })).data;
}
export async function deployToServer(serverId: string, options: { sync_backend?: boolean; sync_frontend?: boolean; restart?: boolean }) {
  return (await client.post(`/servers/${serverId}/deploy`, options, { timeout: 300000 })).data;
}
export async function fetchServerStatus(serverId: string) {
  return (await client.get(`/servers/${serverId}/status`)).data;
}
export async function fetchServerTasks(serverId: string) {
  return (await client.get(`/servers/${serverId}/tasks`)).data;
}
export async function batchExecServers(serverIds: string[], command: string, timeout?: number) {
  return (await client.post('/servers/batch/exec', { server_ids: serverIds, command, timeout }, { timeout: 180000 })).data;
}
export async function batchUploadToServers(serverIds: string[], localPath: string, remotePath: string) {
  return (await client.post('/servers/batch/upload', { server_ids: serverIds, local_path: localPath, remote_path: remotePath }, { timeout: 300000 })).data;
}
export async function batchDeployServers(serverIds: string[], options: { sync_backend?: boolean; sync_frontend?: boolean; restart?: boolean }) {
  return (await client.post('/servers/batch/deploy', { server_ids: serverIds, ...options }, { timeout: 600000 })).data;
}

// ========== 报表导出 ==========
export async function downloadReport(url: string, filename: string) {
  const resp = await client.get(url, { responseType: 'blob' });
  const blobUrl = window.URL.createObjectURL(resp.data as Blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(blobUrl);
}

// ========== 国产算力设备识别与切换 ==========

/** 当前设备后端信息 + 自动识别结果 + 切换模式（中性化，不含厂商型号） */
export async function fetchDeviceInfo(): Promise<DeviceInfoResult> {
  const resp = await client.get<DeviceInfoResult>('/device/info', { timeout: 20000 });
  return resp.data;
}

/** 可选的设备后端列表 */
export async function fetchDeviceBackends(): Promise<any> {
  const resp = await client.get('/device/backends');
  return resp.data;
}

/** 当前设备能力开关（用于按设备类型裁剪前端功能） */
export async function fetchDeviceCapabilities(): Promise<DeviceCapabilitiesResult> {
  const resp = await client.get<DeviceCapabilitiesResult>('/device/capabilities');
  return resp.data;
}

/** 手动切换设备后端：mode='auto' 恢复自动识别，mode='manual' 指定后端 */
export async function selectDeviceBackend(mode: 'auto' | 'manual', backend: string = 'auto'): Promise<any> {
  const resp = await client.post('/device/select', { mode, backend }, { timeout: 30000 });
  return resp.data;
}

/** 重新探测本机国产算力（人工触发重新识别） */
export async function refreshDevice(): Promise<any> {
  const resp = await client.post('/device/refresh', {}, { timeout: 60000 });
  return resp.data;
}

export default client;