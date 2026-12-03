import React, { useState, useEffect } from 'react';
import {
  Card, Row, Col, Button, InputNumber, Select, Form, Space, Statistic,
  message, Typography, Tag, Tabs, Empty, Spin, Descriptions, Alert, Input, Upload, Pagination,
  Modal, Divider,
} from 'antd';
import {
  PlayCircleOutlined, ReloadOutlined, FieldTimeOutlined,
  CheckCircleOutlined, ExperimentOutlined, FileImageOutlined,
  FileTextOutlined, FileOutlined, DatabaseOutlined, LineChartOutlined,
  PictureOutlined, CodeOutlined, EyeOutlined, FolderOutlined, UploadOutlined,
  PlusOutlined, MinusCircleOutlined, DatabaseFilled,
  ThunderboltOutlined, SettingOutlined, StopOutlined,
} from '@ant-design/icons';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from 'recharts';
import {
  submitJob, fetchJobs, fetchJobMetrics, fetchJobArtifacts, fetchJobArtifactFile,
  getJobArtifactUrl, fetchJobLogs, fetchModels, fetchDatasets, uploadDataset, createDataset,
  fetchServers, renameJob,
} from '../api/client';
import type { JobInfo, JobArtifact, JobMetricsResult, JobArtifactsResult, ModelInfo, DatasetInfo, ServiceLogResult } from '../api/types';
import { useNavigate } from 'react-router-dom';

const { Text } = Typography;

const CATEGORY_META: Record<string, { icon: React.ReactNode; label: string; color: string }> = {
  image: { icon: <FileImageOutlined />, label: '图片', color: 'blue' },
  model: { icon: <DatabaseOutlined />, label: '模型权重', color: 'green' },
  text: { icon: <FileTextOutlined />, label: '配置/文本', color: 'orange' },
  csv: { icon: <FileTextOutlined />, label: '数据文件', color: 'purple' },
  other: { icon: <FileOutlined />, label: '其他', color: 'default' },
};

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatTime(t: any): string {
  if (!t) return '';
  if (typeof t === 'number') {
    const d = new Date(t * 1000);
    return d.toLocaleTimeString('zh-CN', { hour12: false });
  }
  const s = String(t);
  return s.length > 19 ? s.slice(11, 19) : s;
}

const PRESETS = [
  { label: '快速验证', epochs: 10, batch: 8, desc: '10 epochs · 快速跑通' },
  { label: '标准训练', epochs: 50, batch: 8, desc: '50 epochs · 常规训练' },
  { label: '完整训练', epochs: 100, batch: 8, desc: '100 epochs · 充分训练' },
  { label: '深度训练', epochs: 200, batch: 4, desc: '200 epochs · 深度优化' },
];

const Training: React.FC = () => {
  console.log('[Training] component rendering...');
  const navigate = useNavigate();
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [datasets, setDatasets] = useState<DatasetInfo[]>([]);
  const [jobs, setJobs] = useState<JobInfo[]>([]);
  const [metrics, setMetrics] = useState<Record<string, any>[]>([]);
  const [selectedJob, setSelectedJob] = useState<string>('');
  const [artifacts, setArtifacts] = useState<JobArtifact[]>([]);
  const [selectedArtifact, setSelectedArtifact] = useState<JobArtifact | null>(null);
  const [artifactContent, setArtifactContent] = useState<string>('');
  const [loadingArtifact, setLoadingArtifact] = useState(false);
  const [logs, setLogs] = useState<string>('');
  const [vizTab, setVizTab] = useState('charts');
  const [jobPage, setJobPage] = useState(1);
  const [jobPageSize, setJobPageSize] = useState(5);
  const [uploading, setUploading] = useState(false);
  const [uploadAbort, setUploadAbort] = useState<AbortController | null>(null);
  const [activePreset, setActivePreset] = useState<string>('标准训练');
  const [servers, setServers] = useState<any[]>([]);
  const [selectedServer, setSelectedServer] = useState<string>('');
  const [renameJobId, setRenameJobId] = useState<string>('');
  const [renameValue, setRenameValue] = useState<string>('');
  const [renameModalOpen, setRenameModalOpen] = useState(false);

  const [dsModalOpen, setDsModalOpen] = useState(false);
  const [dsName, setDsName] = useState('');
  const [dsClasses, setDsClasses] = useState<string[]>(['person', 'car']);
  const [dsTrainDir, setDsTrainDir] = useState('');
  const [dsValDir, setDsValDir] = useState('');
  const [dsCreating, setDsCreating] = useState(false);
  const [dsResult, setDsResult] = useState<any>(null);

  useEffect(() => {
    fetchModels().then(setModels).catch(() => {});
    fetchDatasets().then(setDatasets).catch(() => {});
    fetchJobs().then(setJobs).catch(() => {});
    fetchServers().then((r: any) => setServers(r.servers || [])).catch(() => {});
  }, []);

  const refreshJobs = () => fetchJobs().then(setJobs).catch(() => {});

  const handleRename = async () => {
    const name = renameValue.trim();
    if (!name) { message.warning('请输入模型名称'); return; }
    if (!renameJobId) { message.warning('作业 ID 为空'); return; }
    try {
      const r: any = await renameJob(renameJobId, name);
      if (r && r.ok) {
        message.success('重命名成功');
        setRenameModalOpen(false);
        await refreshJobs();
        await refreshModelsAndDatasets();
      } else {
        message.error((r && (r.error || r.detail)) || '重命名失败');
      }
    } catch (e: any) {
      message.error(e?.message || '重命名失败');
    }
  };
  const refreshModelsAndDatasets = async () => {
    await Promise.all([
      fetchModels().then(setModels).catch(() => {}),
      fetchDatasets().then(setDatasets).catch(() => {}),
    ]);
  };

  const handleUploadDataset = async (file: File) => {
    if (!file.name.match(/\.(zip|tar\.gz|tgz|tar)$/i)) {
      message.error('仅支持 .zip / .tar.gz / .tar 格式');
      return false;
    }
    setUploading(true);
    const controller = new AbortController();
    setUploadAbort(controller);
    try {
      const r = await uploadDataset(file, '', controller.signal);
      if (r.ok) {
        message.success(`数据集上传成功: ${r.name} (${r.image_count || 0} 张图片)`);
        await refreshModelsAndDatasets();
      } else {
        message.error(r.error || '上传失败');
      }
    } catch (e: any) {
      if (e.name === 'AbortError' || e.code === 'ERR_CANCELED') {
        message.info('上传已取消');
      } else {
        message.error(e.message || '上传失败');
      }
    }
    setUploading(false);
    setUploadAbort(null);
    return false;
  };

  const handleCancelUpload = () => {
    if (uploadAbort) {
      uploadAbort.abort();
    }
  };

  const handleCreateDataset = async () => {
    if (!dsName.trim()) {
      message.warning('请输入数据集名称');
      return;
    }
    const validClasses = dsClasses.filter(c => c.trim());
    if (validClasses.length === 0) {
      message.warning('请至少添加一个类别');
      return;
    }
    setDsCreating(true);
    setDsResult(null);
    try {
      const r = await createDataset({
        name: dsName,
        classes: validClasses,
        train_dir: dsTrainDir,
        val_dir: dsValDir,
      });
      if (r.ok) {
        setDsResult(r);
        message.success(`数据集 "${r.name}" 创建成功！${r.num_classes} 个类别，${r.image_count} 张图片`);
        await refreshModelsAndDatasets();
        form.setFieldValue('data', r.yaml_path);
      } else {
        message.error(r.error || '创建失败');
      }
    } catch (e: any) {
      message.error(e.message || '创建失败');
    }
    setDsCreating(false);
  };

  const resetDsModal = () => {
    setDsName('');
    setDsClasses(['person', 'car']);
    setDsTrainDir('');
    setDsValDir('');
    setDsResult(null);
  };

  const handleSubmit = async () => {
    try {
      const v = await form.validateFields();
      setLoading(true);
      const r = await submitJob(v.model || 'yolov8n.pt', v.data || '', v.epochs || 50, v.batch || 8, v.imgsz || 640, v.model_name || '', v.workers ?? 8, selectedServer);
      if (r.ok && r.job_id) {
        message.success(`训练已提交: ${r.job_id}`);
        setSelectedJob(r.job_id);
        await refreshJobs();
      } else {
        message.error(r.error || '提交失败');
      }
    } catch (e: any) {
      message.error(e.message || '表单错误');
    }
    setLoading(false);
  };

  const loadJobData = async (jobId: string) => {
    setSelectedJob(jobId);
    setSelectedArtifact(null);
    setArtifactContent('');
    const [mRes, aRes, lRes] = await Promise.all([
      fetchJobMetrics(jobId).catch(() => ({ ok: false }) as JobMetricsResult),
      fetchJobArtifacts(jobId).catch(() => ({ ok: false }) as JobArtifactsResult),
      fetchJobLogs(jobId, 500).catch(() => ({ ok: false }) as ServiceLogResult),
    ]);
    if (mRes.ok && mRes.metrics) setMetrics(mRes.metrics);
    else setMetrics([]);
    if (aRes.ok && aRes.artifacts) setArtifacts(aRes.artifacts);
    else setArtifacts([]);
    if (lRes.ok && lRes.logs) setLogs(lRes.logs);
    else setLogs('');
  };

  const refreshJobData = async (jobId: string) => {
    const [jRes, mRes, aRes, lRes] = await Promise.all([
      fetchJobs().catch(() => []),
      fetchJobMetrics(jobId).catch(() => ({ ok: false }) as JobMetricsResult),
      fetchJobArtifacts(jobId).catch(() => ({ ok: false }) as JobArtifactsResult),
      fetchJobLogs(jobId, 500).catch(() => ({ ok: false }) as ServiceLogResult),
    ]);
    if (Array.isArray(jRes)) setJobs(jRes);
    if (mRes.ok && mRes.metrics) setMetrics(mRes.metrics);
    if (aRes.ok && aRes.artifacts) setArtifacts(aRes.artifacts);
    if (lRes.ok && lRes.logs) setLogs(lRes.logs);
  };

  const selectedJobStatus = jobs.find((j) => j.job_id === selectedJob)?.status;
  useEffect(() => {
    if (!selectedJob || selectedJobStatus !== 'running') return;
    const timer = setInterval(() => refreshJobData(selectedJob), 5000);
    return () => clearInterval(timer);
  }, [selectedJob, selectedJobStatus]);

  const viewArtifact = async (art: JobArtifact) => {
    setSelectedArtifact(art);
    if (art.category === 'text' || art.category === 'csv') {
      setLoadingArtifact(true);
      try {
        const r = await fetchJobArtifactFile(selectedJob, art.rel_path);
        setArtifactContent(r.ok ? (r.content || '') : `错误: ${r.error || '无法读取'}`);
      } catch (e: any) {
        setArtifactContent(`请求失败: ${e.message}`);
      }
      setLoadingArtifact(false);
    }
  };

  const runningJobs = jobs.filter((j) => j.status === 'running');
  const completedJobs = jobs.filter((j) => j.status === 'completed');

  const CHART_COLORS = ['#1677ff', '#52c41a', '#faad14', '#ff4d4f', '#722ed1', '#13c2c2'];
  const allKeys = metrics.length > 0 ? Object.keys(metrics[0]) : [];
  const trainLossKeys = allKeys.filter(k => k.startsWith('train/') && k.endsWith('_loss'));
  const valLossKeys = allKeys.filter(k => k.startsWith('val/') && k.endsWith('_loss'));
  const metricKeys = allKeys.filter(k => k.startsWith('metrics/'));
  const lrKeysRaw = allKeys.filter(k => k.startsWith('lr/'));
  const lrKeys = lrKeysRaw.filter((k, idx) => {
    for (let i = 0; i < idx; i++) {
      if (metrics.every(m => (m[k] ?? null) === (m[lrKeysRaw[i]] ?? null))) return false;
    }
    return true;
  });

  const lossData = metrics.map((m, i) => {
    const row: Record<string, any> = { epoch: i + 1 };
    [...trainLossKeys, ...valLossKeys].forEach(k => { row[k] = m[k] ?? null; });
    return row;
  });
  const mapData = metrics.map((m, i) => {
    const row: Record<string, any> = { epoch: i + 1 };
    metricKeys.forEach(k => { row[k] = m[k] ?? null; });
    return row;
  });
  const lrData = metrics.map((m, i) => {
    const row: Record<string, any> = { epoch: i + 1 };
    lrKeys.forEach(k => { row[k] = m[k] ?? null; });
    return row;
  });

  const groupedArtifacts = artifacts.reduce<Record<string, JobArtifact[]>>((acc, a) => {
    (acc[a.category] ||= []).push(a);
    return acc;
  }, {});

  const renderChartsTab = () => (
    <Space direction="vertical" style={{ width: '100%' }} size={16}>
      {metrics.length === 0 ? (
        <Empty description="暂无训练指标数据（results.csv 尚未生成）" />
      ) : (
        <>
          <Row gutter={[16, 16]}>
            <Col xs={24} lg={12}>
              <Card size="small" title={<Space><LineChartOutlined /> 训练 Loss（{trainLossKeys.length} 项）</Space>} type="inner">
                <ResponsiveContainer width="100%" height={280}>
                  <LineChart data={lossData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#444" />
                    <XAxis dataKey="epoch" label={{ value: 'Epoch', position: 'insideBottom' }} stroke="#ccc" />
                    <YAxis stroke="#ccc" />
                    <Tooltip contentStyle={{ background: '#1f1f1f', border: '1px solid #444' }} />
                    <Legend />
                    {trainLossKeys.map((k, idx) => (
                      <Line key={k} type="monotone" dataKey={k}
                        stroke={CHART_COLORS[idx % CHART_COLORS.length]}
                        name={k.replace('train/', '').replace('_loss', '')} dot={{ r: 2 }} />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </Card>
            </Col>
            <Col xs={24} lg={12}>
              <Card size="small" title={<Space><LineChartOutlined /> 验证 Loss（{valLossKeys.length} 项）</Space>} type="inner">
                <ResponsiveContainer width="100%" height={280}>
                  <LineChart data={lossData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#444" />
                    <XAxis dataKey="epoch" label={{ value: 'Epoch', position: 'insideBottom' }} stroke="#ccc" />
                    <YAxis stroke="#ccc" />
                    <Tooltip contentStyle={{ background: '#1f1f1f', border: '1px solid #444' }} />
                    <Legend />
                    {valLossKeys.map((k, idx) => (
                      <Line key={k} type="monotone" dataKey={k}
                        stroke={CHART_COLORS[idx % CHART_COLORS.length]}
                        name={k.replace('val/', '').replace('_loss', '')} dot={{ r: 2 }} />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </Card>
            </Col>
          </Row>
          <Row gutter={[16, 16]}>
            <Col xs={24} lg={12}>
              <Card size="small" title={<Space><LineChartOutlined /> 评估指标</Space>} type="inner">
                <ResponsiveContainer width="100%" height={280}>
                  <LineChart data={mapData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#444" />
                    <XAxis dataKey="epoch" label={{ value: 'Epoch', position: 'insideBottom' }} stroke="#ccc" />
                    <YAxis domain={[0, 1]} stroke="#ccc" />
                    <Tooltip contentStyle={{ background: '#1f1f1f', border: '1px solid #444' }} />
                    <Legend />
                    {metricKeys.map((k, idx) => (
                      <Line key={k} type="monotone" dataKey={k}
                        stroke={CHART_COLORS[idx % CHART_COLORS.length]}
                        name={k.replace('metrics/', '').replace('(B)', '')} dot={{ r: 2 }} />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </Card>
            </Col>
            <Col xs={24} lg={12}>
              <Card size="small" title={<Space><LineChartOutlined /> 学习率</Space>} type="inner">
                <ResponsiveContainer width="100%" height={280}>
                  <LineChart data={lrData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#444" />
                    <XAxis dataKey="epoch" label={{ value: 'Epoch', position: 'insideBottom' }} stroke="#ccc" />
                    <YAxis stroke="#ccc" />
                    <Tooltip contentStyle={{ background: '#1f1f1f', border: '1px solid #444' }} />
                    <Legend />
                    {lrKeys.map((k, idx) => (
                      <Line key={k} type="monotone" dataKey={k}
                        stroke={CHART_COLORS[idx % CHART_COLORS.length]}
                        name={k.replace('lr/', 'LR ')} dot={{ r: 2 }} />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </Card>
            </Col>
          </Row>
        </>
      )}
    </Space>
  );

  const renderArtifactsTab = () => (
    <Row gutter={[16, 16]}>
      <Col xs={24} md={8} lg={6}>
        <Card size="small" title={<Space><FolderOutlined /> 产物文件</Space>} styles={{ body: { maxHeight: 600, overflow: 'auto', padding: 8 } }}>
          {artifacts.length === 0 ? (
            <Empty description="暂无产物文件" image={Empty.PRESENTED_IMAGE_SIMPLE} />
          ) : (
            <Space direction="vertical" style={{ width: '100%' }} size={4}>
              {Object.entries(groupedArtifacts).map(([cat, items]) => (
                <div key={cat}>
                  <Text strong style={{ fontSize: 12, color: '#999' }}>
                    {CATEGORY_META[cat]?.icon} {CATEGORY_META[cat]?.label || cat} ({items.length})
                  </Text>
                  {items.map((art) => (
                    <div
                      key={art.rel_path}
                      onClick={() => viewArtifact(art)}
                      style={{
                        cursor: 'pointer', padding: '4px 8px', borderRadius: 4, margin: '2px 0',
                        background: selectedArtifact?.rel_path === art.rel_path ? '#111d2c' : 'transparent',
                        fontSize: 12,
                      }}
                    >
                      <Space size={4} style={{ width: '100%' }}>
                        {art.category === 'image' ? <PictureOutlined style={{ color: '#1677ff' }} />
                          : art.category === 'model' ? <DatabaseOutlined style={{ color: '#52c41a' }} />
                          : art.category === 'text' ? <CodeOutlined style={{ color: '#faad14' }} />
                          : <FileOutlined />}
                        <Text style={{ fontSize: 12, maxWidth: 140 }} ellipsis>{art.name}</Text>
                      </Space>
                      <Text type="secondary" style={{ fontSize: 10, display: 'block', marginLeft: 20 }}>
                        {formatSize(art.size)}
                      </Text>
                    </div>
                  ))}
                </div>
              ))}
            </Space>
          )}
        </Card>
      </Col>
      <Col xs={24} md={16} lg={18}>
        <Card size="small" title={<Space><EyeOutlined /> 文件预览</Space>} styles={{ body: { maxHeight: 600, overflow: 'auto' } }}>
          {!selectedArtifact ? (
            <Empty description="点击左侧文件查看内容" />
          ) : selectedArtifact.category === 'image' ? (
            <div style={{ textAlign: 'center' }}>
              <img
                src={getJobArtifactUrl(selectedJob, selectedArtifact.rel_path)}
                alt={selectedArtifact.name}
                style={{ maxWidth: '100%', borderRadius: 8, border: '1px solid #333' }}
              />
              <div style={{ marginTop: 8 }}>
                <Text type="secondary">{selectedArtifact.rel_path} — {formatSize(selectedArtifact.size)}</Text>
              </div>
            </div>
          ) : selectedArtifact.category === 'model' ? (
            <Space direction="vertical" style={{ width: '100%' }} size={12}>
              <Descriptions size="small" column={2}>
                <Descriptions.Item label="文件名">{selectedArtifact.name}</Descriptions.Item>
                <Descriptions.Item label="大小">{formatSize(selectedArtifact.size)}</Descriptions.Item>
                <Descriptions.Item label="路径">{selectedArtifact.rel_path}</Descriptions.Item>
                <Descriptions.Item label="修改时间">{formatTime(selectedArtifact.mtime)}</Descriptions.Item>
              </Descriptions>
              <Alert type="info" showIcon message="模型权重文件（二进制），无法直接预览内容" />
            </Space>
          ) : loadingArtifact ? (
            <Spin tip="加载中..." />
          ) : (
            <pre style={{
              background: '#1e1e1e', color: '#d4d4d4', padding: 16, borderRadius: 8,
              fontSize: 12, fontFamily: 'Consolas, monospace', overflow: 'auto',
              maxHeight: 520, border: '1px solid #333', lineHeight: 1.5, whiteSpace: 'pre-wrap',
            }}>
              {artifactContent || '(空文件)'}
            </pre>
          )}
        </Card>
      </Col>
    </Row>
  );

  const renderLogsTab = () => (
    <Card
      size="small"
      title={
        <Space>
          <CodeOutlined /> 训练日志（尾部 500 行）
          {selectedJobStatus === 'running' && (
            <Tag color="processing" icon={<ReloadOutlined spin />}>实时刷新中</Tag>
          )}
        </Space>
      }
      styles={{ body: { maxHeight: 600, overflow: 'auto' } }}
    >
      {logs ? (
        <pre style={{
          background: '#1e1e1e', color: '#d4d4d4', padding: 16, borderRadius: 8,
          fontSize: 12, fontFamily: 'Consolas, monospace', overflow: 'auto',
          maxHeight: 520, border: '1px solid #333', lineHeight: 1.5, whiteSpace: 'pre-wrap',
        }}>
          {logs}
        </pre>
      ) : (
        <Empty description="暂无日志" />
      )}
    </Card>
  );

  const yamlPreview = () => {
    const validClasses = dsClasses.filter(c => c.trim());
    const lines = [`path: <数据集绝对路径>/${dsName || 'my_dataset'}`, 'train: images/train', 'val: images/val', `nc: ${validClasses.length}`, 'names:'];
    validClasses.forEach((c, i) => lines.push(`  ${i}: ${c}`));
    return lines.join('\n');
  };

  return (
    <div style={{ padding: '0 4px' }}>
      <Card
        title={<Space><ExperimentOutlined /> YOLO 训练配置</Space>}
        extra={<Tag color="blue">国产算力训练</Tag>}
        style={{ marginBottom: 16 }}
      >
        <Form form={form} layout="vertical" initialValues={{ model: 'yolov8n.pt', epochs: 50, batch: 8, imgsz: 640, workers: 8 }}>
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
            message="小数据集（<10张图）建议 epochs≥50 才能有效学习；AMP 已关闭以避免国产算力设备梯度溢出"
          />

          <Divider orientation="left" plain style={{ fontSize: 12, color: '#888' }}>
            <ThunderboltOutlined /> 训练预设
          </Divider>
          <Space wrap style={{ marginBottom: 16 }}>
            {PRESETS.map((p) => (
              <Button
                key={p.label}
                size="small"
                type={activePreset === p.label ? 'primary' : 'default'}
                onClick={() => {
                  form.setFieldsValue({ epochs: p.epochs, batch: p.batch });
                  setActivePreset(p.label);
                }}
              >
                {p.label} <Text type="secondary" style={{ fontSize: 11 }}>({p.desc})</Text>
              </Button>
            ))}
          </Space>

          <Divider orientation="left" plain style={{ fontSize: 12, color: '#888' }}>
            <SettingOutlined /> 模型与数据
          </Divider>
          <Row gutter={16}>
            <Col xs={24} sm={12} md={8}>
              <Form.Item name="model" label="模型权重">
                <Select
                  showSearch
                  options={[
                    { label: '视觉模型 · 目标检测', options: [
                      { value: 'yolov8n.pt', label: 'YOLOv8n (nano · 6.25MB)' },
                      { value: 'yolov8s.pt', label: 'YOLOv8s (small · 21.5MB)' },
                      ...models.filter((m) => m.source !== 'trained' && !m.name.toLowerCase().includes('obb')).map((m) => ({ value: m.name, label: `${m.name} (${m.size_mb}MB)` })),
                    ]},
                    { label: '视觉模型 · 旋转目标检测 (OBB)', options: [
                      ...models.filter((m) => m.source !== 'trained' && m.name.toLowerCase().includes('obb')).map((m) => ({ value: m.name, label: `${m.name} (${m.size_mb}MB)` })),
                    ]},
                    { label: '已训练模型', options: models.filter((m) => m.source === 'trained').map((m) => ({ value: m.path, label: `${m.name} (${m.size_mb}MB)` })) },
                  ]}
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} md={10}>
              <Form.Item name="data" label="数据集">
                <Select
                  showSearch
                  allowClear
                  placeholder="选择数据集（空=默认 COCO8）"
                  options={[
                    { value: '', label: '默认 (coco8)' },
                    { label: '目标检测', options: datasets
                      .filter((d) => (d.category || '目标检测') === '目标检测')
                      .map((d) => ({ value: d.path, label: d.name })) },
                    { label: '旋转目标检测 (OBB)', options: datasets
                      .filter((d) => d.category === '旋转目标检测')
                      .map((d) => ({ value: d.path, label: d.name })) },
                    { label: '关键点检测 (Pose)', options: datasets
                      .filter((d) => d.category === '关键点检测')
                      .map((d) => ({ value: d.path, label: d.name })) },
                    { label: '实例分割 / 语义分割', options: datasets
                      .filter((d) => d.category === '实例分割' || d.category === '语义分割')
                      .map((d) => ({ value: d.path, label: d.name })) },
                    { label: '图像分类', options: datasets
                      .filter((d) => d.category === '图像分类')
                      .map((d) => ({ value: d.path, label: d.name })) },
                    { label: '深度估计', options: datasets
                      .filter((d) => d.category === '深度估计')
                      .map((d) => ({ value: d.path, label: d.name })) },
                    { label: '具身智能', options: datasets
                      .filter((d) => d.category === '具身智能')
                      .map((d) => ({ value: d.path, label: d.name })) },
                  ]}
                  dropdownRender={(menu) => (
                    <>
                      {menu}
                      <Divider style={{ margin: '4px 0' }} />
                      <Button
                        type="text"
                        icon={<PlusOutlined />}
                        block
                        onClick={() => setDsModalOpen(true)}
                        style={{ textAlign: 'left' }}
                      >
                        创建自定义数据集...
                      </Button>
                    </>
                  )}
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Form.Item label="数据集操作">
                <Space>
                  <Button icon={<PlusOutlined />} onClick={() => setDsModalOpen(true)}>自定义</Button>
                  <Upload beforeUpload={handleUploadDataset} showUploadList={false} accept=".zip,.tar.gz,.tgz,.tar" disabled={uploading}>
                    <Button icon={uploading ? <ReloadOutlined spin /> : <UploadOutlined />} disabled={uploading}>上传</Button>
                  </Upload>
                  {uploading && <Button danger icon={<StopOutlined />} onClick={handleCancelUpload}>取消</Button>}
                </Space>
              </Form.Item>
            </Col>
          </Row>

          <Divider orientation="left" plain style={{ fontSize: 12, color: '#888' }}>
            <ExperimentOutlined /> 训练参数
          </Divider>
          <Row gutter={16}>
            <Col xs={8} sm={6} md={4}>
              <Form.Item name="epochs" label="Epochs">
                <InputNumber min={1} max={500} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col xs={8} sm={6} md={4}>
              <Form.Item name="batch" label="Batch Size">
                <InputNumber min={1} max={64} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col xs={8} sm={6} md={4}>
              <Form.Item name="workers" label="Workers">
                <InputNumber min={0} max={32} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col xs={8} sm={6} md={4}>
              <Form.Item name="imgsz" label="图片尺寸">
                <InputNumber min={320} max={1280} step={32} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={6} md={8}>
              <Form.Item name="model_name" label="保存名称（可选，复制 best.pt 到 workspace/{名称}.pt）">
                <Input placeholder="my_drone_model" allowClear />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col xs={24} sm={12} md={8}>
              <Form.Item label="执行服务器">
                <Select
                  value={selectedServer}
                  onChange={setSelectedServer}
                  options={[
                    { value: '', label: '本地服务器 (本机国产算力)' },
                    ...servers.map((s: any) => ({ value: String(s.id), label: `${s.name} (${s.host})` })),
                  ]}
                />
              </Form.Item>
            </Col>
          </Row>

          <Space>
            <Button type="primary" size="large" icon={loading ? <ReloadOutlined /> : <PlayCircleOutlined />}
              loading={loading} onClick={handleSubmit}>提交训练</Button>
            <Button size="large" icon={<ReloadOutlined />} onClick={refreshJobs}>刷新作业</Button>
          </Space>
        </Form>
      </Card>

      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={24} sm={8}>
          <Card size="small" style={{ textAlign: 'center' }}>
            <Statistic title="总作业" value={jobs.length} prefix={<FieldTimeOutlined />} />
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card size="small" style={{ textAlign: 'center' }}>
            <Statistic title="运行中" value={runningJobs.length} prefix={<ReloadOutlined />} valueStyle={{ color: '#1677ff' }} />
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card size="small" style={{ textAlign: 'center' }}>
            <Statistic title="已完成" value={completedJobs.length} prefix={<CheckCircleOutlined />} valueStyle={{ color: '#52c41a' }} />
          </Card>
        </Col>
      </Row>

      <Card title={<Space><Text strong>训练作业</Text><Tag>{jobs.length} 条</Tag></Space>} size="small" style={{ marginBottom: 16 }}>
        {jobs.length === 0 ? (
          <Empty description="暂无训练作业，点击「提交训练」开始" />
        ) : (
          <>
            <Space direction="vertical" style={{ width: '100%' }}>
              {jobs.slice((jobPage - 1) * jobPageSize, jobPage * jobPageSize).map((job) => (
                <Card
                  key={job.job_id}
                  size="small"
                  style={{
                    cursor: 'pointer',
                    borderLeft: selectedJob === job.job_id ? '3px solid #1677ff' : '3px solid transparent',
                  }}
                  onClick={() => loadJobData(job.job_id)}
                  extra={<Space>
                    <Tag color={job.status === 'running' ? 'blue' : job.status === 'completed' ? 'green' : 'default'}>{job.status}</Tag>
                    {job.status === 'completed' && (
                      <Button size="small" type="link" onClick={(e) => {
                        e.stopPropagation();
                        setRenameJobId(job.job_id);
                        setRenameValue(job.model_name || '');
                        setRenameModalOpen(true);
                      }}>重命名</Button>
                    )}
                  </Space>}
                  title={<Text strong style={{ fontSize: 13 }}>{job.model_name || job.job_id}</Text>}
                >
                  <Space size="large">
                    <Text type="secondary">模型: {job.model}</Text>
                    <Text type="secondary">Epochs: {job.epochs}</Text>
                    <Text type="secondary">创建: {formatTime(job.created_at)}</Text>
                    {job.model_name && <Text type="secondary">作业ID: {job.job_id}</Text>}
                    {selectedJob === job.job_id && <Tag color="purple">已选中</Tag>}
                  </Space>
                </Card>
              ))}
            </Space>
            <div style={{ textAlign: 'right', marginTop: 12 }}>
              <Pagination
                current={jobPage}
                pageSize={jobPageSize}
                total={jobs.length}
                showSizeChanger
                showQuickJumper
                pageSizeOptions={[5, 10, 20, 50]}
                size="small"
                onChange={(page, size) => { setJobPage(page); setJobPageSize(size); }}
              />
            </div>
          </>
        )}
      </Card>

      {selectedJob && (
        <Card
          title={<Space><ExperimentOutlined /> 训练可视化 — {selectedJob}</Space>}
          extra={
            <Space>
              <Button size="small" icon={<ReloadOutlined />} onClick={() => loadJobData(selectedJob)}>刷新</Button>
              <Button size="small" type="link" onClick={() => navigate(`/jobs/${selectedJob}`)}>作业详情 →</Button>
            </Space>
          }
        >
          <Tabs
            activeKey={vizTab}
            onChange={setVizTab}
            items={[
              { key: 'charts', label: <Space><LineChartOutlined /> 指标曲线</Space>, children: renderChartsTab() },
              { key: 'artifacts', label: <Space><FolderOutlined /> 产物文件 ({artifacts.length})</Space>, children: renderArtifactsTab() },
              { key: 'logs', label: <Space><CodeOutlined /> 训练日志</Space>, children: renderLogsTab() },
            ]}
          />
        </Card>
      )}

      <Modal
        title={<Space><DatabaseFilled /> 创建自定义数据集</Space>}
        open={dsModalOpen}
        onCancel={() => { setDsModalOpen(false); resetDsModal(); }}
        width={700}
        footer={[
          <Button key="cancel" onClick={() => { setDsModalOpen(false); resetDsModal(); }}>取消</Button>,
          <Button key="create" type="primary" icon={<PlusOutlined />} loading={dsCreating} onClick={handleCreateDataset}>
            创建数据集
          </Button>,
        ]}
      >
        {dsResult ? (
          <Space direction="vertical" style={{ width: '100%' }} size={16}>
            <Alert type="success" showIcon
              message={`数据集 "${dsResult.name}" 创建成功！`}
              description={`${dsResult.num_classes} 个类别 · ${dsResult.image_count} 张图片 · data.yaml 已生成`}
            />
            <Card size="small" title="生成的 data.yaml" type="inner">
              <pre style={{ background: '#1e1e1e', color: '#d4d4d4', padding: 12, borderRadius: 6, fontSize: 12, fontFamily: 'Consolas, monospace' }}>
                {dsResult.yaml_content}
              </pre>
            </Card>
            <Space>
              <Button onClick={() => { resetDsModal(); }}>创建另一个</Button>
              <Button type="primary" onClick={() => { setDsModalOpen(false); resetDsModal(); }}>完成</Button>
            </Space>
          </Space>
        ) : (
          <Space direction="vertical" style={{ width: '100%' }} size={16}>
            <div>
              <Text strong>数据集名称</Text>
              <Input
                value={dsName}
                onChange={(e) => setDsName(e.target.value)}
                placeholder="例如: my_drone_dataset"
                style={{ marginTop: 4 }}
                addonAfter={<Text type="secondary" style={{ fontSize: 11 }}>workspace/datasets/</Text>}
              />
            </div>

            <div>
              <Space style={{ width: '100%', justifyContent: 'space-between' }}>
                <Text strong>类别名称（生成 data.yaml 的 names 字段）</Text>
                <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => setDsClasses([...dsClasses, ''])}>
              添加类别
            </Button>
              </Space>
              <Space direction="vertical" style={{ width: '100%', marginTop: 4 }} size={8}>
                {dsClasses.map((cls, idx) => (
                  <Space key={idx} style={{ width: '100%' }}>
                    <Tag color="blue">{idx}</Tag>
                    <Input
                      value={cls}
                      onChange={(e) => {
                        const next = [...dsClasses];
                        next[idx] = e.target.value;
                        setDsClasses(next);
                      }}
                      placeholder={`类别 ${idx}`}
                      style={{ width: 200 }}
                    />
                    {dsClasses.length > 1 && (
                      <Button size="small" type="text" danger icon={<MinusCircleOutlined />}
                        onClick={() => setDsClasses(dsClasses.filter((_, i) => i !== idx))} />
                    )}
                  </Space>
                ))}
              </Space>
            </div>

            <Divider style={{ margin: '4px 0' }} />
            <Text type="secondary" style={{ fontSize: 12 }}>
              可选：指定已有图片目录路径，系统会自动复制图片到数据集目录
            </Text>
            <Row gutter={16}>
              <Col span={12}>
                <Text strong style={{ fontSize: 12 }}>训练图片目录（可选）</Text>
                <Input
                  value={dsTrainDir}
                  onChange={(e) => setDsTrainDir(e.target.value)}
                  placeholder="/path/to/train/images"
                  style={{ marginTop: 4 }}
                />
              </Col>
              <Col span={12}>
                <Text strong style={{ fontSize: 12 }}>验证图片目录（可选）</Text>
                <Input
                  value={dsValDir}
                  onChange={(e) => setDsValDir(e.target.value)}
                  placeholder="/path/to/val/images"
                  style={{ marginTop: 4 }}
                />
              </Col>
            </Row>

            <Card size="small" title={<Space><CodeOutlined /> data.yaml 预览</Space>} type="inner">
              <pre style={{ background: '#1e1e1e', color: '#d4d4d4', padding: 12, borderRadius: 6, fontSize: 12, fontFamily: 'Consolas, monospace', whiteSpace: 'pre-wrap' }}>
                {yamlPreview()}
              </pre>
            </Card>
          </Space>
        )}
      </Modal>

      <Modal
        title="重命名模型"
        open={renameModalOpen}
        onCancel={() => setRenameModalOpen(false)}
        onOk={handleRename}
        okText="确定"
        cancelText="取消"
        width={520}
      >
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          {(() => {
            const job = jobs.find(j => j.job_id === renameJobId);
            if (!job) return null;
            return (
              <Card size="small" style={{ background: '#f5f5f5' }}>
                <Space direction="vertical" size={2} style={{ width: '100%' }}>
                  <Text style={{ fontSize: 12 }}><Text strong>作业 ID：</Text><Text code>{job.job_id}</Text></Text>
                  <Text style={{ fontSize: 12 }}><Text strong>训练模型：</Text>{job.model}</Text>
                  <Text style={{ fontSize: 12 }}><Text strong>当前名称：</Text>{job.model_name || <Text type="secondary">（未命名）</Text>}</Text>
                </Space>
              </Card>
            );
          })()}
          <Text type="secondary">为训练完成的模型设置一个易记的名称，方便在推理页面下拉框中区分。</Text>
          <Input
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            placeholder="输入新的模型名称，如 drone_detect_v1"
            onPressEnter={handleRename}
          />
        </Space>
      </Modal>
    </div>
  );
};

export default Training;
