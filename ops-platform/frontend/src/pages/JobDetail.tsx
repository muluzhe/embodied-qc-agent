import React, { useState, useEffect } from 'react';
import {
  Card, Tag, Typography, Space, Button, Descriptions, message, Spin,
  Row, Col, Tabs, Empty, Alert,
} from 'antd';
import {
  ReloadOutlined, ArrowLeftOutlined, StopOutlined, LineChartOutlined,
  FolderOutlined, CodeOutlined, FileImageOutlined, FileTextOutlined,
  FileOutlined, DatabaseOutlined, PictureOutlined, EyeOutlined,
} from '@ant-design/icons';
import { useParams, useNavigate } from 'react-router-dom';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from 'recharts';
import {
  fetchJobDetail, fetchJobLogs, fetchJobMetrics, fetchJobArtifacts,
  fetchJobArtifactFile, getJobArtifactUrl, cancelJob,
} from '../api/client';
import type { JobInfo, JobArtifact, JobMetricsResult, JobArtifactsResult, ServiceLogResult } from '../api/types';

const { Text } = Typography;

const CATEGORY_META: Record<string, { icon: React.ReactNode; label: string }> = {
  image: { icon: <FileImageOutlined />, label: '图片' },
  model: { icon: <DatabaseOutlined />, label: '模型权重' },
  text: { icon: <FileTextOutlined />, label: '配置/文本' },
  csv: { icon: <FileTextOutlined />, label: '数据文件' },
  other: { icon: <FileOutlined />, label: '其他' },
};

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const JobDetail: React.FC = () => {
  const { jobId } = useParams<{ jobId: string }>();
  const navigate = useNavigate();
  const [job, setJob] = useState<JobInfo | null>(null);
  const [logs, setLogs] = useState('');
  const [metrics, setMetrics] = useState<Record<string, any>[]>([]);
  const [artifacts, setArtifacts] = useState<JobArtifact[]>([]);
  const [selectedArtifact, setSelectedArtifact] = useState<JobArtifact | null>(null);
  const [artifactContent, setArtifactContent] = useState('');
  const [loadingArtifact, setLoadingArtifact] = useState(false);
  const [loading, setLoading] = useState(true);
  const [vizTab, setVizTab] = useState('charts');

  const load = async () => {
    if (!jobId) return;
    const [dr, lr, mr, ar] = await Promise.all([
      fetchJobDetail(jobId).catch(() => ({ ok: false }) as any),
      fetchJobLogs(jobId, 500).catch(() => ({ ok: false }) as ServiceLogResult),
      fetchJobMetrics(jobId).catch(() => ({ ok: false }) as JobMetricsResult),
      fetchJobArtifacts(jobId).catch(() => ({ ok: false }) as JobArtifactsResult),
    ]);
    if (dr.ok && dr.job) setJob(dr.job);
    if (lr.ok && lr.logs) setLogs(lr.logs);
    if (mr.ok && mr.metrics) setMetrics(mr.metrics);
    if (ar.ok && ar.artifacts) setArtifacts(ar.artifacts);
    setLoading(false);
  };

  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);

  const viewArtifact = async (art: JobArtifact) => {
    setSelectedArtifact(art);
    if (art.category === 'text' || art.category === 'csv') {
      setLoadingArtifact(true);
      try {
        const r = await fetchJobArtifactFile(jobId || '', art.rel_path);
        setArtifactContent(r.ok ? (r.content || '') : `错误: ${r.error || '无法读取'}`);
      } catch (e: any) {
        setArtifactContent(`请求失败: ${e.message}`);
      }
      setLoadingArtifact(false);
    }
  };

  const handleCancel = async () => {
    if (!jobId) return;
    const r = await cancelJob(jobId);
    if (r.ok) { message.success('已取消'); load(); } else { message.error(r.error || '失败'); }
  };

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

  if (loading && !job) return <Spin style={{ display: 'block', paddingTop: 100 }} />;

  const renderChartsTab = () => (
    <Space direction="vertical" style={{ width: '100%' }} size={16}>
      {metrics.length === 0 ? (
        <Empty description="暂无训练指标数据" />
      ) : (
        <>
          <Row gutter={[16, 16]}>
            <Col xs={24} lg={12}>
              <Card size="small" title={<Space><LineChartOutlined /> 训练 Loss（{trainLossKeys.length} 项）</Space>} type="inner">
                <ResponsiveContainer width="100%" height={260}>
                  <LineChart data={lossData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#444" />
                    <XAxis dataKey="epoch" stroke="#ccc" /><YAxis stroke="#ccc" />
                    <Tooltip contentStyle={{ background: '#1f1f1f', border: '1px solid #444' }} /><Legend />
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
                <ResponsiveContainer width="100%" height={260}>
                  <LineChart data={lossData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#444" />
                    <XAxis dataKey="epoch" stroke="#ccc" /><YAxis stroke="#ccc" />
                    <Tooltip contentStyle={{ background: '#1f1f1f', border: '1px solid #444' }} /><Legend />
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
                <ResponsiveContainer width="100%" height={260}>
                  <LineChart data={mapData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#444" />
                    <XAxis dataKey="epoch" stroke="#ccc" /><YAxis domain={[0, 1]} stroke="#ccc" />
                    <Tooltip contentStyle={{ background: '#1f1f1f', border: '1px solid #444' }} /><Legend />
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
                <ResponsiveContainer width="100%" height={260}>
                  <LineChart data={lrData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#444" />
                    <XAxis dataKey="epoch" stroke="#ccc" /><YAxis stroke="#ccc" />
                    <Tooltip contentStyle={{ background: '#1f1f1f', border: '1px solid #444' }} /><Legend />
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
        <Card size="small" title={<Space><FolderOutlined /> 产物文件 ({artifacts.length})</Space>} styles={{ body: { maxHeight: 600, overflow: 'auto', padding: 8 } }}>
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
                src={getJobArtifactUrl(jobId || '', selectedArtifact.rel_path)}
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
                <Descriptions.Item label="修改时间">{selectedArtifact.mtime?.slice(0, 19)}</Descriptions.Item>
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
          {job?.status === 'running' && <Tag color="processing" icon={<ReloadOutlined spin />}>实时刷新中</Tag>}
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

  return (
    <div style={{ padding: '0 4px' }}>
      <Card title={<Space><ArrowLeftOutlined /> 作业详情: {jobId}</Space>}
        extra={<Space><Button icon={<ReloadOutlined />} onClick={load}>刷新</Button>
          {job?.status === 'running' && <Button danger icon={<StopOutlined />} onClick={handleCancel}>取消作业</Button>}
          <Button onClick={() => navigate('/jobs')}>返回列表</Button></Space>}>
        {job && (
          <Descriptions column={3} bordered size="small">
            <Descriptions.Item label="状态"><Tag color={job.status === 'running' ? 'blue' : job.status === 'completed' ? 'green' : 'default'}>{job.status}</Tag></Descriptions.Item>
            <Descriptions.Item label="模型">{job.model}</Descriptions.Item>
            <Descriptions.Item label="Epochs">{job.epochs}</Descriptions.Item>
            <Descriptions.Item label="Batch">{job.batch}</Descriptions.Item>
            <Descriptions.Item label="Img Size">{job.imgsz}</Descriptions.Item>
            <Descriptions.Item label="PID">{job.pid}</Descriptions.Item>
            <Descriptions.Item label="创建时间">{job.created_at?.slice(0, 19)}</Descriptions.Item>
            <Descriptions.Item label="开始时间">{job.started_at?.slice(0, 19)}</Descriptions.Item>
            <Descriptions.Item label="完成时间">{job.finished_at?.slice(0, 19)}</Descriptions.Item>
            {job.error && <Descriptions.Item label="错误" span={3}><Text type="danger">{job.error}</Text></Descriptions.Item>}
          </Descriptions>
        )}
      </Card>

      <Card style={{ marginTop: 16 }}>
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
    </div>
  );
};

export default JobDetail;
