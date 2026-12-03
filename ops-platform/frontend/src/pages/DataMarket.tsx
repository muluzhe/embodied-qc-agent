import { useState, useEffect, useMemo, useRef } from 'react';
import { Card, Row, Col, Button, Select, Table, Tag, Space, Divider, message, Typography, Input, Statistic, Modal, Descriptions, Rate, Tooltip, Checkbox, Collapse, Pagination, Empty, Badge, Progress, Alert } from 'antd';
import { ShopOutlined, DatabaseOutlined, SearchOutlined, ImportOutlined, FileTextOutlined, DownloadOutlined, CrownOutlined, FilterOutlined, AppstoreOutlined, UnorderedListOutlined, CheckSquareOutlined, StopOutlined, FolderOpenOutlined, StarOutlined, BarChartOutlined, ReloadOutlined } from '@ant-design/icons';
import { fetchMarketDatasets, fetchMarketCategories, importDataset, fetchImportProgress, fetchImportedDatasets, fetchDatasets, fetchDatasetStats } from '../api/client';
import type { DatasetInfo, DatasetStats } from '../api/types';
import { BarChart, Bar, CartesianGrid, XAxis, YAxis, Tooltip as RTooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend } from 'recharts';

const STATS_COLORS = ['#1677ff', '#52c41a', '#faad14', '#f5222d', '#722ed1', '#13c2c2', '#eb2f96', '#fa8c16', '#a0d911', '#2f54eb'];

const { Text, Title } = Typography;

function formatNum(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return `${n}`;
}

function formatETA(seconds: number): string {
  if (!seconds || seconds <= 0) return '';
  if (seconds < 60) return `${Math.round(seconds)}秒`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}分${Math.round(seconds % 60)}秒`;
  return `${Math.floor(seconds / 3600)}小时${Math.floor((seconds % 3600) / 60)}分`;
}

export default function DataMarket() {
  const [datasets, setDatasets] = useState<any[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [imported, setImported] = useState<any[]>([]);
  const [category, setCategory] = useState('');
  const [keyword, setKeyword] = useState('');
  const [selectedDs, setSelectedDs] = useState<any>(null);
  const [showDetail, setShowDetail] = useState(false);
  const [loading, setLoading] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [sortBy, setSortBy] = useState<'downloads' | 'rating' | 'size' | 'name'>('downloads');

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [filterCollapsed, setFilterCollapsed] = useState(false);
  const [showImported, setShowImported] = useState(true);
  const [showStats, setShowStats] = useState(true);
  const [diffFilter, setDiffFilter] = useState<string[]>([]);
  const [minRating, setMinRating] = useState(0);
  const [importProgress, setImportProgress] = useState<Record<string, any>>({});
  const progressTimer = useRef<any>(null);
  // 本地数据集统计（每类样本分布可视化）
  const [localDatasets, setLocalDatasets] = useState<DatasetInfo[]>([]);
  const [statsDsId, setStatsDsId] = useState<string>('');
  const [statsData, setStatsData] = useState<DatasetStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [showLocalStats, setShowLocalStats] = useState(true);

  const loadLocalStats = (dsId: string) => {
    setStatsDsId(dsId);
    setStatsData(null);
    if (!dsId) return;
    setStatsLoading(true);
    fetchDatasetStats(dsId)
      .then(setStatsData)
      .catch(() => setStatsData({ ok: false, id: dsId, error: '加载失败' }))
      .finally(() => setStatsLoading(false));
  };

  const load = () => {
    fetchMarketDatasets(category, keyword).then(r => setDatasets(r.datasets || [])).catch(() => {});
    fetchMarketCategories().then(r => setCategories(r.categories || [])).catch(() => {});
    fetchImportedDatasets().then(r => setImported(r.datasets || [])).catch(() => {});
    fetchDatasets().then((ds) => {
      setLocalDatasets(ds);
      // 默认选中第一个本地数据集
      setStatsDsId((prev) => prev || (ds.length > 0 ? ds[0].id : ''));
      if (ds.length > 0) {
        fetchDatasetStats(ds[0].id).then(setStatsData).catch(() => {});
      }
    }).catch(() => {});
  };

  useEffect(() => {
    load();
    fetchImportProgress().then((r: any) => {
      if (r && r.progress) {
        setImportProgress(r.progress);
        const active = Object.entries(r.progress).filter(([, v]: any) => v && v.status && ['downloading', 'extracting', 'converting', 'starting'].includes(v.status));
        if (active.length > 0) {
          const [id] = active[0];
          pollProgress(id);
        }
      }
    }).catch(() => {});
  }, [category, keyword]);

  const pollProgress = (dsId: string) => {
    if (progressTimer.current) clearInterval(progressTimer.current);
    progressTimer.current = setInterval(async () => {
      try {
        const r = await fetchImportProgress(dsId);
        setImportProgress(prev => ({ ...prev, [dsId]: r }));
        if (r.status === 'completed' || r.status === 'failed') {
          if (progressTimer.current) clearInterval(progressTimer.current);
          if (r.status === 'completed') {
            message.success(r.message || '下载完成');
            load();
          } else {
            message.error(r.message || '下载失败');
          }
        }
      } catch {}
    }, 2000);
  };

  const handleImport = async (ds: any) => {
    const r = await importDataset(ds.id);
    if (r.ok) {
      message.info(`已开始下载 ${ds.name}，请勿重复导入`);
      pollProgress(ds.id);
    } else {
      message.error(r.error || '导入失败');
    }
  };

  const handleBatchImport = async () => {
    if (selectedIds.size === 0) { message.warning('请先勾选要批量导入的数据集'); return; }
    setLoading(true);
    let ok = 0;
    for (const id of selectedIds) {
      const r = await importDataset(id);
      if (r.ok) ok++;
    }
    message.success(`批量导入完成: ${ok}/${selectedIds.size} 成功`);
    setSelectedIds(new Set());
    load();
    setLoading(false);
  };

  const toggleSelect = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelectedIds(next);
  };

  const handleSelectAll = () => {
    if (selectedIds.size === pagedDatasets.length) {
      const next = new Set(selectedIds);
      pagedDatasets.forEach(ds => next.delete(ds.id));
      setSelectedIds(next);
    } else {
      const next = new Set(selectedIds);
      pagedDatasets.forEach(ds => next.add(ds.id));
      setSelectedIds(next);
    }
  };

  const sortedDatasets = useMemo(() => {
    let result = [...datasets];
    if (diffFilter.length > 0) {
      result = result.filter(d => diffFilter.includes(d.difficulty));
    }
    if (minRating > 0) {
      result = result.filter(d => (d.rating || 0) >= minRating);
    }
    result.sort((a, b) => {
      if (sortBy === 'downloads') return (b.downloads || 0) - (a.downloads || 0);
      if (sortBy === 'rating') return (b.rating || 0) - (a.rating || 0);
      if (sortBy === 'size') return (a.size_gb || 0) - (b.size_gb || 0);
      return a.name.localeCompare(b.name);
    });
    return result;
  }, [datasets, sortBy, diffFilter, minRating]);

  const pagedDatasets = sortedDatasets.slice((page - 1) * pageSize, page * pageSize);

  const totalImages = datasets.reduce((s, d) => s + d.image_count, 0);
  const totalDownloads = datasets.reduce((s, d) => s + (d.downloads || 0), 0);
  const formatSize = (gb: number) => gb < 1 ? `${(gb * 1024).toFixed(0)}MB` : gb < 1024 ? `${gb}GB` : `${(gb / 1024).toFixed(1)}TB`;

  const diffColors: Record<string, string> = { '入门': 'green', '进阶': 'orange', '高阶': 'red' };

  const categoryColor = (cat: string): string => {
    const c = cat || '';
    if (/图像|视觉|检测|分割|分类|人脸|OCR|关键点|姿态/.test(c)) return 'blue';
    if (/文本|NLP|语言|情感|翻译|问答|摘要|命名实体/.test(c)) return 'green';
    if (/多模态|图文|VQA|视觉语言|跨模态/.test(c)) return 'purple';
    if (/音频|语音|声学/.test(c)) return 'cyan';
    if (/视频|时序|跟踪/.test(c)) return 'magenta';
    return 'default';
  };

  const tagColor = (tag: string): string => {
    const t = tag || '';
    if (/COCO|YOLO|DOTA|VOC|ImageNet|CIFAR|MNIST|VisDrone|OpenImages|Objects365/.test(t)) return 'geekblue';
    if (/检测|HBB|OBB|旋转/.test(t)) return 'blue';
    if (/分类|cls/.test(t)) return 'green';
    if (/分割|seg|mask/.test(t)) return 'orange';
    if (/文本|NLP|语言/.test(t)) return 'lime';
    if (/多模态|图文|VQA/.test(t)) return 'purple';
    return 'default';
  };
  const allDifficulties = ['入门', '进阶', '高阶'];

  const filterSidebar = (
    <Card size="small" title={<Space><FilterOutlined /> 筛选</Space>}
      extra={<Button size="small" type="link" onClick={() => { setCategory(''); setDiffFilter([]); setMinRating(0); setKeyword(''); }}>重置</Button>}>
      <Collapse defaultActiveKey={['cat', 'diff', 'rate']} ghost items={[
        {
          key: 'cat',
          label: <Space><DatabaseOutlined /> <Text strong>类别</Text></Space>,
          children: (
            <Space direction="vertical" size={4} style={{ width: '100%' }}>
              <Button size="small" block type={category === '' ? 'primary' : 'default'} onClick={() => setCategory('')}>全部</Button>
              {categories.map(c => (
                <Button key={c} size="small" block type={category === c ? 'primary' : 'default'} onClick={() => setCategory(c)} style={{ textAlign: 'left' }}>{c}</Button>
              ))}
            </Space>
          ),
        },
        {
          key: 'diff',
          label: <Space><StarOutlined /> <Text strong>难度</Text></Space>,
          children: (
            <Checkbox.Group value={diffFilter} onChange={v => setDiffFilter(v as string[])} style={{ width: '100%' }}>
              <Space direction="vertical" size={4}>
                {allDifficulties.map(d => (
                  <Checkbox key={d} value={d}><Tag color={diffColors[d]}>{d}</Tag></Checkbox>
                ))}
              </Space>
            </Checkbox.Group>
          ),
        },
        {
          key: 'rate',
          label: <Space><CrownOutlined /> <Text strong>最低评分</Text></Space>,
          children: (
            <Space direction="vertical" size={4} style={{ width: '100%' }}>
              {[0, 3, 4, 4.5].map(r => (
                <Button key={r} size="small" block type={minRating === r ? 'primary' : 'default'} onClick={() => setMinRating(r)} style={{ textAlign: 'left' }}>
                  {r === 0 ? '全部' : <><Rate disabled allowHalf value={r} style={{ fontSize: 10 }} /> {r}+</>}
                </Button>
              ))}
            </Space>
          ),
        },
      ]} />
    </Card>
  );

  const dsCard = (ds: any) => (
    <Card size="small" hoverable style={{ height: '100%', border: selectedIds.has(ds.id) ? '2px solid #1677ff' : undefined, position: 'relative' }}
      actions={[
        <Button type="link" size="small" icon={<FileTextOutlined />} onClick={() => { setSelectedDs(ds); setShowDetail(true); }}>详情</Button>,
        <Button type="link" size="small" icon={<ImportOutlined />} loading={loading} onClick={() => handleImport(ds)}>导入</Button>,
      ]}>
      <Space direction="vertical" size={4} style={{ width: '100%' }}>
        <Space style={{ width: '100%', justifyContent: 'space-between' }}>
          <Checkbox checked={selectedIds.has(ds.id)} onChange={() => toggleSelect(ds.id)} />
          <Tag color={diffColors[ds.difficulty] || 'default'}>{ds.difficulty}</Tag>
          {ds.downloads > 50000 && <Tooltip title="热门数据集"><CrownOutlined style={{ color: '#faad14' }} /></Tooltip>}
        </Space>
        <Text strong>{ds.name}</Text>
        <Text type="secondary" style={{ fontSize: 12, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{ds.desc}</Text>
        <Divider style={{ margin: '4px 0' }} />
        <Space size={4} wrap>
          <Tag color={categoryColor(ds.category)}>{ds.category}</Tag>
          <Tag color={tagColor(ds.format)}>{ds.format}</Tag>
          {ds.local_exists === false
            ? <Tag color="geekblue" style={{ fontSize: 10 }}>云端可导入</Tag>
            : <Tag color="success" style={{ fontSize: 10 }}>本地已导入</Tag>}
          {ds.tags.slice(0, 2).map((t: string, i: number) => <Tag key={i} color={tagColor(t)} style={{ fontSize: 10 }}>{t}</Tag>)}
        </Space>
        <Space size={12} style={{ fontSize: 11 }}>
          <Text type="secondary">{formatNum(ds.image_count)} 图</Text>
          <Text type="secondary">{ds.classes} 类</Text>
          <Text type="secondary">{formatSize(ds.size_gb)}</Text>
        </Space>
        <Space style={{ width: '100%', justifyContent: 'space-between' }}>
          <Space size={4}>
            <Rate disabled allowHalf value={ds.rating || 0} style={{ fontSize: 11 }} />
            <Text type="secondary" style={{ fontSize: 10 }}>{ds.rating?.toFixed(1)}</Text>
          </Space>
          <Text type="secondary" style={{ fontSize: 10 }}>{formatNum(ds.downloads || 0)} 下载</Text>
        </Space>
        {ds.versions && ds.versions.length > 1 && (
          <Tag color="purple" style={{ fontSize: 10 }}>{ds.versions.length} 个版本可选</Tag>
        )}
      </Space>
    </Card>
  );

  const dsListItem = (ds: any) => (
    <Card size="small" style={{ marginBottom: 8, border: selectedIds.has(ds.id) ? '2px solid #1677ff' : undefined }}>
      <Row align="middle" gutter={12}>
        <Col flex="auto">
          <Space>
            <Checkbox checked={selectedIds.has(ds.id)} onChange={() => toggleSelect(ds.id)} />
            <Tag color={diffColors[ds.difficulty] || 'default'}>{ds.difficulty}</Tag>
            <Text strong>{ds.name}</Text>
            <Tag color={categoryColor(ds.category)}>{ds.category}</Tag>
            <Text type="secondary" style={{ fontSize: 12 }}>{ds.desc}</Text>
          </Space>
        </Col>
        <Col><Text type="secondary" style={{ fontSize: 11 }}>{formatNum(ds.image_count)} 图 / {ds.classes} 类 / {formatSize(ds.size_gb)}</Text></Col>
        <Col><Rate disabled allowHalf value={ds.rating || 0} style={{ fontSize: 10 }} /></Col>
        <Col><Text type="secondary" style={{ fontSize: 11 }}>{formatNum(ds.downloads || 0)} 下载</Text></Col>
        <Col>
          <Space size={4}>
            <Button size="small" type="link" icon={<FileTextOutlined />} onClick={() => { setSelectedDs(ds); setShowDetail(true); }}>详情</Button>
            <Button size="small" type="link" icon={<ImportOutlined />} loading={loading} onClick={() => handleImport(ds)}>导入</Button>
          </Space>
        </Col>
      </Row>
    </Card>
  );

  return (
    <div style={{ padding: '0 4px' }}>
      <Card style={{ marginBottom: 16 }}>
        <Row align="middle" justify="space-between">
          <Col>
            <Title level={4} style={{ marginBottom: 4 }}><ShopOutlined /> 数据集广场</Title>
            <Text type="secondary">千个开源数据集 — COCO / DOTA / VisDrone / ImageNet / OpenImages / Objects365 等，支持多版本管理、批量导入</Text>
          </Col>
          <Col>
            <Space>
              <Button size="small" icon={filterCollapsed ? <FilterOutlined /> : <StopOutlined />} onClick={() => setFilterCollapsed(!filterCollapsed)}>
                {filterCollapsed ? '展开筛选' : '收起筛选'}
              </Button>
              <Button.Group>
                <Button size="small" type={viewMode === 'grid' ? 'primary' : 'default'} icon={<AppstoreOutlined />} onClick={() => setViewMode('grid')} />
                <Button size="small" type={viewMode === 'list' ? 'primary' : 'default'} icon={<UnorderedListOutlined />} onClick={() => setViewMode('list')} />
              </Button.Group>
            </Space>
          </Col>
        </Row>
      </Card>

      <Collapse activeKey={showStats ? ['stats'] : []} onChange={k => setShowStats(k.includes('stats'))} style={{ marginBottom: 16 }} items={[{
        key: 'stats',
        label: <Space><DatabaseOutlined /> 统计概览</Space>,
        children: (
          <Row gutter={16}>
            <Col xs={12} sm={6}><Statistic title="数据集总数" value={datasets.length} prefix={<DatabaseOutlined />} /></Col>
            <Col xs={12} sm={6}><Statistic title="图片总数" value={formatNum(totalImages)} suffix="张" /></Col>
            <Col xs={12} sm={6}><Statistic title="总下载" value={formatNum(totalDownloads)} prefix={<DownloadOutlined />} /></Col>
            <Col xs={12} sm={6}><Statistic title="已导入" value={imported.length} prefix={<ImportOutlined />} /></Col>
          </Row>
        ),
      }]} />

      <Collapse activeKey={showLocalStats ? ['lstats'] : []} onChange={k => setShowLocalStats(k.includes('lstats'))} style={{ marginBottom: 16 }} items={[{
        key: 'lstats',
        label: <Space><BarChartOutlined /> 本地数据集统计 — 每类样本分布 / 训练验证划分可视化</Space>,
        children: (
          <Space direction="vertical" style={{ width: '100%' }} size="small">
            <Space wrap>
              <Select
                style={{ minWidth: 280 }}
                placeholder="选择本地数据集"
                value={statsDsId || undefined}
                onChange={loadLocalStats}
                options={localDatasets.map((d) => ({ value: d.id, label: d.name }))}
              />
              <Button size="small" icon={<ReloadOutlined />} loading={statsLoading}
                disabled={!statsDsId} onClick={() => loadLocalStats(statsDsId)}>刷新统计</Button>
              {localDatasets.length === 0 && (
                <Text type="secondary">暂无本地数据集：请先从上方数据市场导入，或在「数据转换」页上传</Text>
              )}
            </Space>
            {statsData === null ? (
              localDatasets.length > 0 ? <Text type="secondary">选择数据集后展示每类标注数量分布与训练/验证划分统计</Text> : null
            ) : !statsData.ok ? (
              <Alert type="warning" showIcon message="统计加载失败" description={statsData.error || '请确认数据集目录含 data.yaml 与 labels 标注'} />
            ) : (
              <>
                <Row gutter={16}>
                  <Col xs={12} sm={6}><Statistic title="图片总数" value={statsData.total_images || 0} suffix="张" /></Col>
                  <Col xs={12} sm={6}><Statistic title="标注实例" value={formatNum(statsData.total_instances || 0)} /></Col>
                  <Col xs={12} sm={6}><Statistic title="类别数" value={statsData.class_count || 0} /></Col>
                  <Col xs={12} sm={6}>
                    <Space wrap size={4}>
                      {(statsData.splits || []).map((s) => (
                        <Tag key={s.split} color={s.split === 'train' ? 'blue' : s.split === 'val' ? 'green' : 'orange'}>
                          {s.split === 'train' ? '训练' : s.split === 'val' ? '验证' : '测试'}: {s.images} 图 / {s.instances} 例
                        </Tag>
                      ))}
                    </Space>
                  </Col>
                </Row>
                {(statsData.classes || []).length > 0 ? (
                  <Row gutter={16}>
                    <Col xs={24} lg={14}>
                      <Text type="secondary">每类标注实例数量分布</Text>
                      <div style={{ width: '100%', height: 240 }}>
                        <ResponsiveContainer>
                          <BarChart data={statsData.classes} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" />
                            <XAxis dataKey="name" fontSize={11} angle={-15} textAnchor="end" height={50} interval={0} />
                            <YAxis allowDecimals={false} fontSize={12} />
                            <RTooltip />
                            <Bar dataKey="count" name="标注实例数" fill="#1677ff" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </Col>
                    <Col xs={24} lg={10}>
                      <Text type="secondary">类别占比</Text>
                      <div style={{ width: '100%', height: 240 }}>
                        <ResponsiveContainer>
                          <PieChart>
                            <Pie data={statsData.classes} dataKey="count" nameKey="name" cx="50%" cy="50%" outerRadius={80}>
                              {statsData.classes!.map((_, i) => <Cell key={i} fill={STATS_COLORS[i % STATS_COLORS.length]} />)}
                            </Pie>
                            <RTooltip />
                            <Legend fontSize={11} />
                          </PieChart>
                        </ResponsiveContainer>
                      </div>
                    </Col>
                  </Row>
                ) : (
                  <Alert type="info" showIcon message="该数据集暂无标注文件（labels/*.txt），仅统计了图片数量" />
                )}
              </>
            )}
          </Space>
        ),
      }]} />

      <Row gutter={16}>
        {!filterCollapsed && (
          <Col xs={24} sm={6} lg={5} xl={4} style={{ marginBottom: 16 }}>
            {filterSidebar}
          </Col>
        )}
        <Col xs={24} sm={filterCollapsed ? 24 : 18} lg={filterCollapsed ? 24 : 19} xl={filterCollapsed ? 24 : 20}>
          <Card size="small" style={{ marginBottom: 16 }}>
            <Row align="middle" justify="space-between">
              <Col>
                <Space wrap>
                  <Input placeholder="搜索数据集..." value={keyword} onChange={e => { setKeyword(e.target.value); setPage(1); }} style={{ width: 220 }} prefix={<SearchOutlined />} allowClear />
                  <Select value={sortBy} onChange={v => setSortBy(v as any)} style={{ width: 140 }}
                    options={[
                      { value: 'downloads', label: '按下载量排序' },
                      { value: 'rating', label: '按评分排序' },
                      { value: 'size', label: '按大小排序' },
                      { value: 'name', label: '按名称排序' },
                    ]} />
                  <Select value={pageSize} onChange={v => { setPageSize(v); setPage(1); }} style={{ width: 100 }}
                    options={[8, 12, 16, 20, 24].map(n => ({ value: n, label: `${n} / 页` }))} />
                </Space>
              </Col>
              <Col>
                <Space>
                  <Button size="small" icon={<CheckSquareOutlined />} onClick={handleSelectAll}>
                    {selectedIds.size === pagedDatasets.length && pagedDatasets.length > 0 ? '取消全选' : '全选本页'}
                  </Button>
                  <Badge count={selectedIds.size} size="small">
                    <Button size="small" type="primary" icon={<DownloadOutlined />} loading={loading} onClick={handleBatchImport} disabled={selectedIds.size === 0}>
                      批量导入
                    </Button>
                  </Badge>
                </Space>
              </Col>
            </Row>
          </Card>

          {pagedDatasets.length === 0 ? (
            <Card><Empty description="未找到匹配的数据集" /></Card>
          ) : viewMode === 'grid' ? (
            <Row gutter={[16, 16]}>
              {pagedDatasets.map(ds => (
                <Col xs={24} sm={12} lg={8} xl={6} key={ds.id}>{dsCard(ds)}</Col>
              ))}
            </Row>
          ) : (
            <div>{pagedDatasets.map(ds => <div key={ds.id}>{dsListItem(ds)}</div>)}</div>
          )}

          <div style={{ textAlign: 'center', marginTop: 16, marginBottom: 16 }}>
            <Pagination
              current={page}
              pageSize={pageSize}
              total={sortedDatasets.length}
              onChange={p => setPage(p)}
              onShowSizeChange={(_, s) => { setPageSize(s); setPage(1); }}
              showSizeChanger={false}
              showQuickJumper
              showTotal={(t, range) => `${range[0]}-${range[1]} / 共 ${t} 个数据集`}
            />
          </div>
        </Col>
      </Row>

      {Object.entries(importProgress).filter(([, v]) => v && v.status && v.status !== 'idle').length > 0 && (
        <Card title={<Space><DownloadOutlined /> 下载进度</Space>} style={{ marginTop: 16 }}>
          {Object.entries(importProgress).filter(([, v]) => v && v.status && v.status !== 'idle').map(([id, v]: [string, any]) => (
            <div key={id} style={{ marginBottom: 12 }}>
              <Space style={{ width: '100%', justifyContent: 'space-between' }}>
                <Text strong>{id}</Text>
                <Tag color={v.status === 'completed' ? 'success' : v.status === 'failed' ? 'error' : 'processing'}>
                  {v.status === 'downloading' ? `下载中 (${v.phase || ''})` : v.status === 'extracting' ? '解压中' : v.status === 'converting' ? '格式转换中' : v.status === 'completed' ? '完成' : v.status === 'failed' ? '失败' : v.status}
                </Tag>
              </Space>
              {v.status === 'downloading' && (
                <>
                  <Progress percent={v.progress || 0} size="small" status="active"
                    format={() => `${v.progress || 0}%`} />
                  <div style={{ fontSize: 11, color: '#888', marginTop: 2 }}>
                    {v.downloaded_mb ? `${v.downloaded_mb} / ${v.total_mb || '?'} 张图片` : v.message}
                    {v.eta_seconds > 0 && v.status === 'downloading' && ` · 剩余 ${formatETA(v.eta_seconds)}`}
                    {v.speed_kbps > 0 && v.downloaded_mb && ` · ${v.speed_kbps} 张/秒`}
                  </div>
                </>
              )}
              {v.status === 'completed' && <Text type="success" style={{ fontSize: 12 }}>{v.message}</Text>}
              {v.status === 'failed' && <Text type="danger" style={{ fontSize: 12 }}>{v.message}</Text>}
              {(v.status === 'extracting' || v.status === 'converting' || v.status === 'starting') && (
                <>
                  <Progress percent={v.progress || 0} size="small" status="active"
                    format={() => `${v.progress || 0}%`} />
                  <div style={{ fontSize: 11, color: '#888', marginTop: 2 }}>
                    {v.message}
                    {v.eta_seconds > 0 && ` · 剩余 ${formatETA(v.eta_seconds)}`}
                  </div>
                </>
              )}
            </div>
          ))}
        </Card>
      )}

      <Collapse activeKey={showImported ? ['imp'] : []} onChange={k => setShowImported(k.includes('imp'))} style={{ marginTop: 16 }} items={[{
        key: 'imp',
        label: <Space><FolderOpenOutlined /> 私有数据集（已导入 {imported.length}）</Space>,
        children: imported.length > 0 ? (
          <Table size="small" dataSource={imported.map((d, i) => ({ ...d, key: i }))} pagination={{ pageSize: 5 }}
            columns={[
              { title: '导入 ID', dataIndex: 'id', key: 'id', render: (v: string) => <Text code>{v}</Text> },
              { title: '数据集', dataIndex: 'name', key: 'name' },
              { title: '来源', dataIndex: 'source', key: 'source', render: (s: string) => <Tag>{s}</Tag> },
              { title: '本地路径', dataIndex: 'local_path', key: 'path', render: (p: string) => <Text style={{ fontSize: 11 }} type="secondary">{p}</Text> },
              { title: '状态', dataIndex: 'status', key: 'status', render: (s: string) => <Tag color="success">{s}</Tag> },
            ]}
          />
        ) : <Empty description="暂无私有数据集" />,
      }]} />

      <Modal title={selectedDs?.name} open={showDetail} onCancel={() => setShowDetail(false)} footer={null} width={640}>
        {selectedDs && (
          <Descriptions column={2} bordered size="small">
            <Descriptions.Item label="类别" span={2}><Tag color="blue">{selectedDs.category}</Tag></Descriptions.Item>
            <Descriptions.Item label="描述" span={2}>{selectedDs.desc}</Descriptions.Item>
            <Descriptions.Item label="图片数">{selectedDs.image_count.toLocaleString()}</Descriptions.Item>
            <Descriptions.Item label="标注数">{selectedDs.annotation_count.toLocaleString()}</Descriptions.Item>
            <Descriptions.Item label="类别数">{selectedDs.classes}</Descriptions.Item>
            <Descriptions.Item label="大小">{formatSize(selectedDs.size_gb)}</Descriptions.Item>
            <Descriptions.Item label="格式"><Tag>{selectedDs.format}</Tag></Descriptions.Item>
            <Descriptions.Item label="来源">{selectedDs.source}</Descriptions.Item>
            <Descriptions.Item label="评分" span={2}><Rate disabled allowHalf value={selectedDs.rating || 0} /> <Text type="secondary">{selectedDs.rating?.toFixed(1)} ({(selectedDs.downloads || 0).toLocaleString()} 次下载)</Text></Descriptions.Item>
            <Descriptions.Item label="标签" span={2}>{selectedDs.tags.map((t: string, i: number) => <Tag key={i}>{t}</Tag>)}</Descriptions.Item>
            <Descriptions.Item label="许可证" span={2}>{selectedDs.license}</Descriptions.Item>
            {selectedDs.versions && selectedDs.versions.length > 0 && (
              <Descriptions.Item label="版本" span={2}>
                <Space direction="vertical" size={2}>
                  {selectedDs.versions.map((v: any, i: number) => (
                    <Space key={i}>
                      <Tag color="purple">{v.tag}</Tag>
                      <Text type="secondary" style={{ fontSize: 12 }}>{v.desc}</Text>
                      <Text type="secondary" style={{ fontSize: 11 }}>{formatSize(v.size_gb)}</Text>
                    </Space>
                  ))}
                </Space>
              </Descriptions.Item>
            )}
            {selectedDs.url && <Descriptions.Item label="下载地址" span={2}>
              <Space align="center" size={8}>
                <Typography.Text copyable={{ text: selectedDs.url }} style={{ fontSize: 12, color: '#1677ff', wordBreak: 'break-all' }}>
                  {selectedDs.url}
                </Typography.Text>
                <Button type="link" size="small" href={selectedDs.url} target="_blank" style={{ padding: 0, flexShrink: 0 }}>打开</Button>
              </Space>
            </Descriptions.Item>}
          </Descriptions>
        )}
      </Modal>
    </div>
  );
}
