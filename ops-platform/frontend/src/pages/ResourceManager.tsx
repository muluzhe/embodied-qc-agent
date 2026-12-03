import React, { useState, useEffect, useCallback } from 'react';
import {
  Card, Row, Col, Button, Table, Tag, Space, Statistic, Progress,
  message, Typography, Tooltip, Input, Tabs, Empty, Popconfirm,
} from 'antd';
import {
  DatabaseOutlined, FolderOutlined, FileOutlined, DeleteOutlined,
  ReloadOutlined, HddOutlined, InboxOutlined, AppstoreOutlined,
  CheckCircleOutlined, WarningOutlined,
} from '@ant-design/icons';
import axios from 'axios';

const { Text } = Typography;

const getProxyBase = (): string => {
  const m = window.location.pathname.match(/^\/[^/]+\/proxy\/\d+\//);
  return m ? m[0] : '/';
};
const proxyBase = getProxyBase();
const apiClient = axios.create({ baseURL: `${proxyBase}api`, timeout: 30000 });

interface DatasetItem {
  name: string;
  path: string;
  size_mb: number;
  images: number;
  labels: number;
  format: string;
  nc: number | null;
  names: any;
  has_yaml: boolean;
  train: number;
  val: number;
  train_labels: number;
  val_labels: number;
  sub_dirs: { name: string; size_mb: number; images: number; labels: number; sub_dirs: { name: string; images: number; labels: number }[] }[];
}

interface ModelItem {
  name: string;
  path: string;
  size_mb: number;
  task: string;
}

interface TrainedItem {
  name: string;
  path: string;
  size_mb: number;
  task: string;
  job_dir: string;
}

interface DiskInfo {
  total_gb: number;
  used_gb: number;
  free_gb: number;
  used_percent: number;
  workspace_gb: number;
  datasets_gb: number;
  models_gb: number;
  runs_gb: number;
  samples_gb: number;
}

const TASK_COLORS: Record<string, string> = {
  detect: 'blue', segment: 'cyan', pose: 'green', obb: 'orange', classify: 'magenta', trained: 'purple',
};
const TASK_LABELS: Record<string, string> = {
  detect: '目标检测', segment: '实例分割', pose: '姿态估计', obb: 'OBB旋转检测', classify: '图像分类', trained: '已训练',
};


const ResourceManager: React.FC = () => {
  const [disk, setDisk] = useState<DiskInfo | null>(null);
  const [datasets, setDatasets] = useState<DatasetItem[]>([]);
  const [models, setModels] = useState<ModelItem[]>([]);
  const [trained, setTrained] = useState<TrainedItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('datasets');
  const [search, setSearch] = useState('');

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [diskRes, dsRes, modelRes] = await Promise.all([
        apiClient.get('/resources/disk'),
        apiClient.get('/resources/datasets'),
        apiClient.get('/resources/models'),
      ]);
      setDisk(diskRes.data);
      setDatasets(dsRes.data.datasets || []);
      setModels(modelRes.data.models || []);
      setTrained(modelRes.data.trained || []);
    } catch (e: any) {
      message.error('加载资源信息失败: ' + e.message);
    }
    setLoading(false);
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleDeleteDataset = async (name: string) => {
    try {
      const res = await apiClient.delete(`/resources/dataset/${name}`);
      message.success(`已删除 ${name}，释放 ${res.data.freed_mb}MB`);
      fetchData();
    } catch (e: any) {
      message.error('删除失败: ' + (e.response?.data?.detail || e.message));
    }
  };

  const handleDeleteModel = async (name: string) => {
    try {
      const res = await apiClient.delete(`/resources/model/${name}`);
      message.success(`已删除 ${name}，释放 ${res.data.freed_mb}MB`);
      fetchData();
    } catch (e: any) {
      message.error('删除失败: ' + (e.response?.data?.detail || e.message));
    }
  };

  const handleDeleteTrained = async (jobDir: string, name: string) => {
    try {
      const res = await apiClient.delete(`/resources/trained/${jobDir}/${name}`);
      message.success(`已删除 ${jobDir}/${name}，释放 ${res.data.freed_mb}MB`);
      fetchData();
    } catch (e: any) {
      message.error('删除失败: ' + (e.response?.data?.detail || e.message));
    }
  };

  const formatSize = (mb: number) => {
    if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
    return `${mb.toFixed(1)} MB`;
  };

  const filteredDatasets = datasets.filter((d) =>
    d.name.toLowerCase().includes(search.toLowerCase())
  );
  const filteredModels = models.filter((m) =>
    m.name.toLowerCase().includes(search.toLowerCase())
  );

  const FORMAT_COLORS: Record<string, string> = {
    'YOLO': 'blue', 'YOLO-OBB': 'orange', 'COCO': 'green', 'classify': 'magenta', 'unknown': 'default',
  };

  const datasetColumns = [
    {
      title: '数据集名称', dataIndex: 'name', key: 'name', width: 140,
      render: (name: string) => (
        <Space>
          <DatabaseOutlined style={{ color: '#1677ff' }} />
          <Text strong>{name}</Text>
        </Space>
      ),
    },
    {
      title: '格式', dataIndex: 'format', key: 'format', width: 90,
      render: (fmt: string) => <Tag color={FORMAT_COLORS[fmt] || 'default'}>{fmt}</Tag>,
    },
    {
      title: '类别数', dataIndex: 'nc', key: 'nc', width: 70,
      render: (nc: number | null, r: DatasetItem) => {
        if (!nc) return <Text type="secondary">-</Text>;
        const names = r.names;
        const tooltip = names && typeof names === 'object'
          ? Object.entries(names).slice(0, 20).map(([k, v]) => `${k}: ${v}`).join(', ') + (Object.keys(names).length > 20 ? '...' : '')
          : '';
        return <Tooltip title={tooltip}><Tag color="blue">{nc}</Tag></Tooltip>;
      },
    },
    {
      title: '训练集', key: 'train', width: 90,
      sorter: (a: DatasetItem, b: DatasetItem) => a.train - b.train,
      render: (_: any, r: DatasetItem) => (
        <Text>{r.train > 0 ? `${r.train.toLocaleString()}图/${r.train_labels}标` : '-'}</Text>
      ),
    },
    {
      title: '验证集', key: 'val', width: 90,
      sorter: (a: DatasetItem, b: DatasetItem) => a.val - b.val,
      render: (_: any, r: DatasetItem) => (
        <Text>{r.val > 0 ? `${r.val.toLocaleString()}图/${r.val_labels}标` : '-'}</Text>
      ),
    },
    {
      title: '总图片', dataIndex: 'images', key: 'images', width: 90,
      sorter: (a: DatasetItem, b: DatasetItem) => a.images - b.images,
      render: (n: number) => <Text strong>{n.toLocaleString()}</Text>,
    },
    {
      title: '大小', dataIndex: 'size_mb', key: 'size_mb', width: 100,
      sorter: (a: DatasetItem, b: DatasetItem) => a.size_mb - b.size_mb,
      render: (mb: number) => <Text style={{ color: mb > 1024 ? '#fa541c' : '#666' }}>{formatSize(mb)}</Text>,
    },
    {
      title: 'data.yaml', dataIndex: 'has_yaml', key: 'has_yaml', width: 70,
      render: (has: boolean) => has ? <CheckCircleOutlined style={{ color: '#52c41a' }} /> : <Text type="secondary">-</Text>,
    },
    {
      title: '操作', key: 'action', width: 80,
      render: (_: any, r: DatasetItem) => (
        <Popconfirm
          title={`确认删除数据集 "${r.name}"？`}
          description={`将释放 ${formatSize(r.size_mb)} 空间`}
          onConfirm={() => handleDeleteDataset(r.name)}
          okText="删除" cancelText="取消" okButtonProps={{ danger: true }}
        >
          <Button size="small" danger icon={<DeleteOutlined />}>删除</Button>
        </Popconfirm>
      ),
    },
  ];

  const modelColumns = [
    {
      title: '模型文件', dataIndex: 'name', key: 'name',
      render: (name: string) => (
        <Space>
          <FileOutlined style={{ color: '#722ed1' }} />
          <Text strong>{name}</Text>
        </Space>
      ),
    },
    {
      title: '任务类型', dataIndex: 'task', key: 'task', width: 120,
      render: (task: string) => <Tag color={TASK_COLORS[task]}>{TASK_LABELS[task] || task}</Tag>,
    },
    {
      title: '大小', dataIndex: 'size_mb', key: 'size_mb', width: 100,
      sorter: (a: ModelItem, b: ModelItem) => a.size_mb - b.size_mb,
      render: (mb: number) => <Text>{formatSize(mb)}</Text>,
    },
    {
      title: '路径', dataIndex: 'path', key: 'path',
      render: (p: string) => <Text type="secondary" style={{ fontSize: 11 }}>{p}</Text>,
    },
    {
      title: '操作', key: 'action', width: 80,
      render: (_: any, r: ModelItem) => (
        <Popconfirm
          title={`确认删除模型 "${r.name}"？`}
          description={`将释放 ${formatSize(r.size_mb)} 空间`}
          onConfirm={() => handleDeleteModel(r.name)}
          okText="删除" cancelText="取消" okButtonProps={{ danger: true }}
        >
          <Button size="small" danger icon={<DeleteOutlined />}>删除</Button>
        </Popconfirm>
      ),
    },
  ];

  const trainedColumns = [
    {
      title: '权重文件', dataIndex: 'name', key: 'name',
      render: (name: string) => (
        <Space>
          <FileOutlined style={{ color: '#52c41a' }} />
          <Text strong>{name}</Text>
        </Space>
      ),
    },
    {
      title: '训练目录', dataIndex: 'job_dir', key: 'job_dir', width: 200,
      render: (d: string) => <Tag color="purple">{d}</Tag>,
    },
    {
      title: '大小', dataIndex: 'size_mb', key: 'size_mb', width: 100,
      render: (mb: number) => <Text>{formatSize(mb)}</Text>,
    },
    {
      title: '路径', dataIndex: 'path', key: 'path',
      render: (p: string) => <Text type="secondary" style={{ fontSize: 11 }}>{p}</Text>,
    },
    {
      title: '操作', key: 'action', width: 80,
      render: (_: any, r: TrainedItem) => (
        <Popconfirm
          title={`确认删除训练权重 "${r.name}"？`}
          onConfirm={() => handleDeleteTrained(r.job_dir, r.name)}
          okText="删除" cancelText="取消" okButtonProps={{ danger: true }}
        >
          <Button size="small" danger icon={<DeleteOutlined />}>删除</Button>
        </Popconfirm>
      ),
    },
  ];

  return (
    <div style={{ padding: '0 4px' }}>
      <Card
        title={<Space><HddOutlined /> 资源管理 — 数据集 & 模型文件</Space>}
        extra={<Button icon={<ReloadOutlined />} onClick={fetchData} loading={loading}>刷新</Button>}
        style={{ marginBottom: 16 }}
      >
        {disk && (
          <Row gutter={16}>
            <Col xs={24} sm={12} md={6}>
              <Statistic title="磁盘总容量" value={disk.total_gb} suffix="GB" prefix={<HddOutlined />} />
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Statistic title="已用" value={disk.used_gb} suffix="GB" valueStyle={{ color: disk.used_percent > 80 ? '#fa541c' : '#1677ff' }} />
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Statistic title="可用" value={disk.free_gb} suffix="GB" valueStyle={{ color: disk.free_gb < 5 ? '#f5222d' : '#52c41a' }} />
            </Col>
            <Col xs={24} sm={12} md={6}>
              <div style={{ marginTop: 8 }}>
                <Text type="secondary">使用率</Text>
                <Progress
                  percent={disk.used_percent}
                  strokeColor={disk.used_percent > 80 ? '#fa541c' : '#1677ff'}
                  format={(p) => `${p}%`}
                />
              </div>
            </Col>
          </Row>
        )}
        {disk && (
          <Row gutter={16} style={{ marginTop: 16 }}>
            <Col xs={12} sm={6}>
              <Card size="small"><Statistic title="数据集" value={disk.datasets_gb} suffix="GB" prefix={<DatabaseOutlined />} valueStyle={{ fontSize: 16 }} /></Card>
            </Col>
            <Col xs={12} sm={6}>
              <Card size="small"><Statistic title="模型文件" value={disk.models_gb} suffix="GB" prefix={<AppstoreOutlined />} valueStyle={{ fontSize: 16 }} /></Card>
            </Col>
            <Col xs={12} sm={6}>
              <Card size="small"><Statistic title="训练输出" value={disk.runs_gb} suffix="GB" prefix={<FolderOutlined />} valueStyle={{ fontSize: 16 }} /></Card>
            </Col>
            <Col xs={12} sm={6}>
              <Card size="small"><Statistic title="示例图片" value={disk.samples_gb} suffix="GB" prefix={<InboxOutlined />} valueStyle={{ fontSize: 16 }} /></Card>
            </Col>
          </Row>
        )}
      </Card>

      <Card>
        <Space style={{ marginBottom: 16, width: '100%', justifyContent: 'space-between' }}>
          <Input.Search
            placeholder="搜索名称..."
            allowClear
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ width: 300 }}
          />
          <Space>
            {disk && disk.free_gb < 5 && (
              <Tag icon={<WarningOutlined />} color="error">磁盘空间不足！仅剩 {disk.free_gb}GB</Tag>
            )}
          </Space>
        </Space>

        <Tabs
          activeKey={activeTab}
          onChange={setActiveTab}
          items={[
            {
              key: 'datasets',
              label: <span><DatabaseOutlined /> 数据集 ({datasets.length})</span>,
              children: (
                <Table
                  columns={datasetColumns}
                  dataSource={filteredDatasets.map((d) => ({ ...d, key: d.name }))}
                  pagination={false}
                  size="small"
                  scroll={{ y: 500 }}
                  loading={loading}
                  expandedRowRender={(r: DatasetItem) => (
                    <div style={{ margin: 0 }}>
                      <Row gutter={[8, 8]}>
                        {r.sub_dirs.map((s) => (
                          <Col key={s.name} span={12}>
                            <Card size="small" title={<Space><FolderOutlined /> {s.name}</Space>} style={{ marginBottom: 8 }}>
                              <Text type="secondary">图片: {s.images} | 标签: {s.labels} | 大小: {formatSize(s.size_mb)}</Text>
                              {s.sub_dirs && s.sub_dirs.length > 0 && (
                                <div style={{ marginTop: 4 }}>
                                  {s.sub_dirs.map((ss) => (
                                    <Tag key={ss.name} style={{ marginBottom: 2 }}>
                                      {ss.name}: {ss.images}图/{ss.labels}标
                                    </Tag>
                                  ))}
                                </div>
                              )}
                            </Card>
                          </Col>
                        ))}
                      </Row>
                      {r.names && typeof r.names === 'object' && (
                        <div style={{ marginTop: 8 }}>
                          <Text strong>类别名称 ({r.nc || Object.keys(r.names).length} 类):</Text>
                          <div style={{ marginTop: 4 }}>
                            {Object.entries(r.names).map(([k, v]) => (
                              <Tag key={k} color="blue" style={{ marginBottom: 4 }}>{k}: {v as string}</Tag>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                />
              ),
            },
            {
              key: 'models',
              label: <span><AppstoreOutlined /> 预置模型 ({models.length})</span>,
              children: (
                <Table
                  columns={modelColumns}
                  dataSource={filteredModels.map((m) => ({ ...m, key: m.name }))}
                  pagination={false}
                  size="small"
                  scroll={{ y: 500 }}
                  loading={loading}
                />
              ),
            },
            {
              key: 'trained',
              label: <span><CheckCircleOutlined /> 已训练模型 ({trained.length})</span>,
              children: trained.length > 0 ? (
                <Table
                  columns={trainedColumns}
                  dataSource={trained.map((t) => ({ ...t, key: `${t.job_dir}-${t.name}` }))}
                  pagination={false}
                  size="small"
                  scroll={{ y: 500 }}
                  loading={loading}
                />
              ) : (
                <Empty description="暂无已训练模型" style={{ padding: 40 }} />
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
};

export default ResourceManager;