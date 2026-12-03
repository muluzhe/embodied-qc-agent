import React, { useState, useEffect, useMemo } from 'react';
import { Card, Table, Tag, Typography, Space, Button, Drawer, Descriptions, Statistic, Row, Col, message, Input, Select, Segmented, Alert } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ReloadOutlined, DatabaseOutlined, CheckCircleOutlined, SearchOutlined, DownloadOutlined, ExperimentOutlined, TrophyOutlined } from '@ant-design/icons';
import { fetchModels, fetchDatasets, yoloCompare } from '../api/client';
import type { ModelInfo, DatasetInfo, ModelCompareResult } from '../api/types';

const { Text, Title } = Typography;

const Models: React.FC = () => {
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<ModelInfo | null>(null);
  const [searchKey, setSearchKey] = useState('');
  const [taskFilter, setTaskFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [statsCollapsed, setStatsCollapsed] = useState(false);
  // 多模型对比选型
  const [datasets, setDatasets] = useState<DatasetInfo[]>([]);
  const [compareModels, setCompareModels] = useState<string[]>([]);
  const [compareDataset, setCompareDataset] = useState<string>('');
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareRes, setCompareRes] = useState<ModelCompareResult | null>(null);

  const load = () => {
    setLoading(true);
    fetchModels().then(setModels).catch((e) => message.error(`加载失败: ${e}`)).finally(() => setLoading(false));
  };

  useEffect(() => { load(); fetchDatasets().then(setDatasets).catch(() => {}); }, []);

  const detectModels = useMemo(() => models.filter((m) => m.task === 'detect'), [models]);

  const handleCompare = async () => {
    if (compareModels.length < 2) {
      message.warning('请至少选择 2 个模型进行对比');
      return;
    }
    setCompareLoading(true);
    setCompareRes(null);
    try {
      const r = await yoloCompare(compareModels, compareDataset);
      setCompareRes(r);
      if (r.ok) message.success('模型对比完成');
      else message.error(r.error || '对比失败');
    } catch (e: any) {
      message.error(`对比请求失败: ${e.message}`);
    }
    setCompareLoading(false);
  };

  const taskTypes = useMemo(() => {
    const s = new Set(models.map((m) => m.task || 'unknown'));
    return Array.from(s);
  }, [models]);

  const filteredModels = useMemo(() => {
    return models.filter((m) => {
      if (searchKey && !m.name.toLowerCase().includes(searchKey.toLowerCase())) return false;
      if (taskFilter && (m.task || 'unknown') !== taskFilter) return false;
      if (statusFilter === 'ready' && !m.ready) return false;
      if (statusFilter === 'not_ready' && m.ready) return false;
      return true;
    });
  }, [models, searchKey, taskFilter, statusFilter]);

  const publicModels = useMemo(() => filteredModels.filter((m) => m.source !== 'trained'), [filteredModels]);
  const privateModels = useMemo(() => filteredModels.filter((m) => m.source === 'trained'), [filteredModels]);

  const handleExport = () => {
    const header = 'name,task,size_mb,ready,path\n';
    const content = header + filteredModels.map((m) => `${m.name},${m.task || 'unknown'},${m.size_mb},${m.ready},${m.path}`).join('\n');
    const blob = new Blob([content], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `models_${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    message.success('已导出 CSV');
  };

  const columns: ColumnsType<ModelInfo> = [
    { title: '模型名称', dataIndex: 'name', key: 'name', sorter: (a, b) => a.name.localeCompare(b.name), render: (v) => <Space><DatabaseOutlined /><Text strong>{v}</Text></Space> },
    { title: '任务类型', dataIndex: 'task', key: 'task', filters: taskTypes.map((t) => ({ text: t, value: t })), onFilter: (v, r) => (r.task || 'unknown') === v, render: (v) => <Tag color="blue">{v || 'unknown'}</Tag> },
    { title: '大小', dataIndex: 'size_mb', key: 'size_mb', sorter: (a, b) => a.size_mb - b.size_mb, render: (v) => <Text>{v} MB</Text> },
    { title: '状态', dataIndex: 'ready', key: 'ready', render: (v) => v ? <Tag color="green">就绪</Tag> : <Tag color="red">未就绪</Tag> },
    { title: '路径', dataIndex: 'path', key: 'path', ellipsis: true, render: (v) => <Text type="secondary" style={{ fontSize: 12 }}>{v}</Text> },
    { title: '操作', key: 'action', width: 80, render: (_, r) => <Button size="small" type="link" onClick={() => setSelected(r)}>详情</Button> },
  ];

  return (
    <div style={{ padding: '0 4px' }}>
      <Card size="small" style={{ marginBottom: 16 }}
        title={<Space><DatabaseOutlined /> 统计概览</Space>}
        extra={<Button size="small" type="link" onClick={() => setStatsCollapsed(!statsCollapsed)}>{statsCollapsed ? '展开' : '折叠'}</Button>}
      >
        {!statsCollapsed && (
          <Row gutter={16}>
            <Col xs={12} sm={6}><Statistic title="模型总数" value={models.length} prefix={<DatabaseOutlined />} /></Col>
            <Col xs={12} sm={6}><Statistic title="就绪模型" value={models.filter((m) => m.ready).length} prefix={<CheckCircleOutlined />} valueStyle={{ color: '#52c41a' }} /></Col>
            <Col xs={12} sm={6}><Statistic title="总大小" value={models.reduce((s, m) => s + m.size_mb, 0).toFixed(2)} suffix="MB" /></Col>
            <Col xs={12} sm={6}><Statistic title="任务类型数" value={taskTypes.length} /></Col>
          </Row>
        )}
      </Card>

      <Card title={<Space><ExperimentOutlined /> 多模型对比选型 — 同一验证集对比 mAP / 精确率 / 召回率 / 参数量</Space>}
        size="small" style={{ marginBottom: 16 }}
        extra={<Button size="small" type="primary" icon={<ExperimentOutlined />}
          loading={compareLoading} disabled={compareModels.length < 2} onClick={handleCompare}>
          运行对比（{compareModels.length}）
        </Button>}
      >
        <Space wrap style={{ marginBottom: 12 }}>
          <Select
            mode="multiple"
            placeholder="选择 2~6 个检测模型进行对比"
            style={{ minWidth: 360 }}
            value={compareModels}
            onChange={setCompareModels}
            optionLabelProp="label"
            options={detectModels.map((m) => ({ value: m.path || m.name, label: `${m.name} (${m.size_mb}MB)` }))}
          />
          <Select
            placeholder="验证集（空=自动匹配）"
            style={{ width: 240 }}
            allowClear
            value={compareDataset || undefined}
            onChange={(v) => setCompareDataset(v || '')}
            options={[
              { value: '', label: '自动匹配（按模型类别）' },
              ...datasets.map((d) => ({ value: d.path, label: d.name })),
            ]}
          />
        </Space>
        {compareRes === null ? (
          <Text type="secondary">选择多个模型后点击「运行对比」：在同一验证集上依次执行 model.val()，对比 mAP50 / mAP50-95 / 精确率 / 召回率 / 参数量 / 体积 / 验证耗时，并给出选型推荐。</Text>
        ) : !compareRes.ok ? (
          <Alert type="error" showIcon message="对比失败" description={compareRes.error} />
        ) : (
          <Space direction="vertical" style={{ width: '100%' }} size="small">
            {compareRes.recommendation && (
              <Alert type="success" showIcon icon={<TrophyOutlined />}
                message={<Space wrap>
                  <span>推荐选型: <Tag color="green">{compareRes.recommendation.best_model}</Tag></span>
                  <Text type="secondary">{compareRes.recommendation.reason}</Text>
                  <Text type="secondary">· 最快: {compareRes.recommendation.fastest_model}（{compareRes.recommendation.fastest_time_s}s）</Text>
                  <Text type="secondary">· 最小: {compareRes.recommendation.smallest_model}（{compareRes.recommendation.smallest_size_mb}MB）</Text>
                </Space>}
              />
            )}
            <Table size="small" pagination={false}
              dataSource={(compareRes.results || []).map((r, i) => ({ ...r, key: i }))}
              columns={[
                { title: '模型', dataIndex: 'model', key: 'model',
                  render: (v: string, r: any) => <Space>
                    <Text strong>{v}</Text>
                    {compareRes.recommendation?.best_model === v && <Tag color="green">推荐</Tag>}
                    {!r.ok && <Tag color="red">失败</Tag>}
                  </Space> },
                { title: 'mAP50', dataIndex: 'map50', key: 'map50', sorter: (a: any, b: any) => (a.map50 ?? 0) - (b.map50 ?? 0),
                  render: (v: number, r: any) => r.ok ? <Text strong style={{ color: '#1677ff' }}>{typeof v === 'number' ? v.toFixed(4) : '—'}</Text> : '—' },
                { title: 'mAP50-95', dataIndex: 'map5095', key: 'map5095', sorter: (a: any, b: any) => (a.map5095 ?? 0) - (b.map5095 ?? 0),
                  render: (v: number, r: any) => r.ok ? (typeof v === 'number' ? v.toFixed(4) : '—') : '—' },
                { title: '精确率', dataIndex: 'precision', key: 'precision',
                  render: (v: number, r: any) => r.ok ? (typeof v === 'number' ? v.toFixed(4) : '—') : '—' },
                { title: '召回率', dataIndex: 'recall', key: 'recall',
                  render: (v: number, r: any) => r.ok ? (typeof v === 'number' ? v.toFixed(4) : '—') : '—' },
                { title: '参数量', dataIndex: 'params_M', key: 'params_M',
                  render: (v: number) => v ? `${v}M` : '—' },
                { title: '体积', dataIndex: 'size_mb', key: 'size_mb',
                  render: (v: number) => v ? `${v}MB` : '—' },
                { title: '验证耗时', dataIndex: 'val_time_s', key: 'val_time_s',
                  render: (v: number, r: any) => r.ok ? `${v}s` : '—' },
                { title: '错误', dataIndex: 'error', key: 'error', ellipsis: true,
                  render: (v: string) => v ? <Text type="danger" style={{ fontSize: 12 }}>{v}</Text> : '' },
              ]}
            />
          </Space>
        )}
      </Card>

      <Card title={<Space><DatabaseOutlined /> 模型库（{filteredModels.length} / {models.length} 个模型 · 公开 {publicModels.length} / 私有 {privateModels.length}）</Space>}
        extra={<Space>
          <Button size="small" icon={<DownloadOutlined />} onClick={handleExport}>导出</Button>
          <Button icon={<ReloadOutlined />} onClick={load} loading={loading}>刷新</Button>
        </Space>}>
        <Space style={{ marginBottom: 12 }} wrap>
          <Input placeholder="搜索模型名称" allowClear prefix={<SearchOutlined />}
            style={{ width: 200 }} value={searchKey} onChange={(e) => setSearchKey(e.target.value)} />
          <Select placeholder="任务类型" allowClear style={{ width: 140 }}
            value={taskFilter || undefined} onChange={(v) => setTaskFilter(v || '')}
            options={taskTypes.map((t) => ({ value: t, label: t }))} />
          <Segmented value={statusFilter || 'all'} onChange={(v) => setStatusFilter(v === 'all' ? '' : v as string)}
            options={[{ value: 'all', label: '全部' }, { value: 'ready', label: '就绪' }, { value: 'not_ready', label: '未就绪' }]} />
        </Space>
        <Title level={5}>公开模型（{publicModels.length}）</Title>
        <Table columns={columns} dataSource={publicModels} rowKey="id" loading={loading}
          size="small"
          pagination={{
            pageSize: 10,
            showSizeChanger: true,
            showQuickJumper: true,
            pageSizeOptions: [10, 20, 50, 100],
            showTotal: (total) => `共 ${total} 条`,
          }}
        />
        <Title level={5} style={{ marginTop: 24 }}>私有模型（{privateModels.length}）</Title>
        <Table columns={columns} dataSource={privateModels} rowKey="id" loading={loading}
          size="small"
          pagination={{
            pageSize: 10,
            showSizeChanger: true,
            showQuickJumper: true,
            pageSizeOptions: [10, 20, 50, 100],
            showTotal: (total) => `共 ${total} 条`,
          }}
        />
      </Card>
      <Drawer open={!!selected} onClose={() => setSelected(null)} title={selected?.name} width={500}>
        {selected && (
          <Descriptions column={1} bordered size="small">
            <Descriptions.Item label="ID">{selected.id}</Descriptions.Item>
            <Descriptions.Item label="名称">{selected.name}</Descriptions.Item>
            <Descriptions.Item label="路径">{selected.path}</Descriptions.Item>
            <Descriptions.Item label="大小">{selected.size_mb} MB</Descriptions.Item>
            <Descriptions.Item label="任务类型"><Tag color="blue">{selected.task || 'unknown'}</Tag></Descriptions.Item>
            <Descriptions.Item label="状态">{selected.ready ? <Tag color="green">就绪</Tag> : <Tag color="red">未就绪</Tag>}</Descriptions.Item>
          </Descriptions>
        )}
      </Drawer>
    </div>
  );
};

export default Models;
