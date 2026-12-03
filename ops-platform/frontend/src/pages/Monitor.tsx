import React, { useEffect, useState, useCallback } from 'react';
import { Alert, Button, Card, Col, Progress, Row, Space, Statistic, Table, Tag, Typography, Tabs, Empty, Collapse, Modal, Form, InputNumber, Select, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ReloadOutlined, ThunderboltOutlined, HistoryOutlined } from '@ant-design/icons';
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { fetchNpuStatus, fetchNpuHealth, fetchNpuProcesses, fetchNpuHistory, fetchActiveTasks, fetchRecentTasks, fetchMonitorThresholds, updateMonitorThresholds, downloadReport } from '../api/client';
import { isAdmin, can } from '../api/auth';
import type { NpuDevice, NpuHealth, NpuProcess } from '../api/types';
import { useDevice } from '../device/DeviceContext';
import { DeviceHeaderBar } from '../device/DeviceSwitch';
import { L } from '../device/labels';

interface HistoryPoint {
  ts: number;
  chip: number;
  value: number;
}

const Monitor: React.FC = () => {
  // 设备文案与类别由设备上下文统一提供，页面不出现任何厂商与型号
  const { deviceLabel } = useDevice();
  const [gpus, setGpus] = useState<NpuDevice[]>([]);
  const [health, setHealth] = useState<NpuHealth | null>(null);
  const [procs, setProcs] = useState<NpuProcess[]>([]);
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<Record<string, HistoryPoint[]>>({});
  const [activeTasks, setActiveTasks] = useState<any[]>([]);
  const [recentTasks, setRecentTasks] = useState<any[]>([]);
  const [groupPages, setGroupPages] = useState<Record<string, number>>({});
  const PAGE_SIZE = 2;
  const [thOpen, setThOpen] = useState(false);
  const [thForm] = Form.useForm();
  const [compareMetric, setCompareMetric] = useState('utilization');
  const [compareData, setCompareData] = useState<any[]>([]);
  const admin = isAdmin();
  const [canConfig, setCanConfig] = useState(false);
  const CHIP_COLORS = ['#1677ff', '#52c41a', '#faad14', '#eb2f96', '#722ed1', '#13c2c2', '#ff4d4f', '#a0d911'];

  const reload = useCallback(() => {
    setLoading(true);
    Promise.all([
      fetchNpuStatus(-1).catch(() => [] as NpuDevice[]),
      fetchNpuHealth().catch(() => null),
      fetchNpuProcesses(-1).catch(() => [] as NpuProcess[]),
    ]).then(([g, h, p]) => {
      setGpus(g);
      setHealth(h);
      setProcs(p);
    }).finally(() => setLoading(false));
  }, []);

  const loadHistory = useCallback(() => {
    const metrics = ['utilization', 'temperature', 'power', 'memory'];
    metrics.forEach((m) => {
      fetchNpuHistory(m, 60).then((data: any) => {
        setHistory((prev) => ({ ...prev, [m]: data.points || [] }));
      }).catch(() => {});
    });
  }, []);

  const loadTasks = useCallback(() => {
    fetchActiveTasks().then((data: any) => setActiveTasks(data.tasks || [])).catch(() => {});
    fetchRecentTasks(20).then((data: any) => setRecentTasks(data.tasks || [])).catch(() => {});
  }, []);

  const openThresholds = useCallback(async () => {
    try {
      const data = await fetchMonitorThresholds();
      thForm.setFieldsValue(data.thresholds || {});
      setThOpen(true);
    } catch { message.error('阈值加载失败'); }
  }, [thForm]);

  const saveThresholds = useCallback(async () => {
    try {
      const values = await thForm.validateFields();
      await updateMonitorThresholds(values);
      message.success('告警阈值已保存');
      setThOpen(false);
      reload();
    } catch { /* 校验失败或请求失败，静默 */ }
  }, [thForm, reload]);

  useEffect(() => {
    reload();
    loadHistory();
    loadTasks();
    const t = setInterval(reload, 5000);
    const t2 = setInterval(loadHistory, 15000);
    const t3 = setInterval(loadTasks, 3000);
    return () => { clearInterval(t); clearInterval(t2); clearInterval(t3); };
  }, [reload, loadHistory, loadTasks]);

  // 多卡历史趋势对比：按每张卡分别拉取并把同一时间戳对齐为多序列
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const chips = gpus.map((g) => (g.chip_id ?? g.index));
      if (!chips.length) { setCompareData([]); return; }
      const results = await Promise.all(
        chips.map((c) => fetchNpuHistory(compareMetric, 60, c).catch(() => ({ points: [] }))),
      );
      if (cancelled) return;
      const byTs = new Map<number, any>();
      results.forEach((r: any, i: number) => {
        (r.points || []).forEach((p: any) => {
          const key = Math.round(p.ts);
          const row = byTs.get(key) || { ts: p.ts };
          row[`chip_${chips[i]}`] = p.value;
          byTs.set(key, row);
        });
      });
      const rows = Array.from(byTs.values())
        .sort((a, b) => a.ts - b.ts)
        .map((r) => ({ ...r, time: new Date(r.ts * 1000).toLocaleTimeString() }));
      setCompareData(rows);
    };
    run();
    const t = setInterval(run, 15000);
    return () => { cancelled = true; clearInterval(t); };
  }, [compareMetric, gpus.length]);

  // 按权限点决定是否展示"告警阈值"配置入口
  useEffect(() => { can('monitor:config').then(setCanConfig).catch(() => setCanConfig(false)); }, []);

  const avgUtil = gpus.length ? (gpus.reduce((s, g) => s + g.utilization, 0) / gpus.length).toFixed(1) : '0';
  const totalHbmUsed = gpus.reduce((s, g) => s + g.memory_used_mb, 0);
  const totalHbmTotal = gpus.reduce((s, g) => s + g.memory_total_mb, 0);
  const maxTemp = gpus.length ? Math.max(...gpus.map((g) => g.temperature_c)) : 0;
  const totalPower = gpus.reduce((s, g) => s + g.power_w, 0);

  const gpuColumns: ColumnsType<NpuDevice> = [
    {
      title: L.device, dataIndex: 'index', key: 'index',
      // 统一展示中性名称（国产算力 #N），不展示厂商型号
      render: (i, r: any) => r.display_name || `${L.device} #${i}`,
    },
    {
      title: '健康', dataIndex: 'health', key: 'health',
      render: (h) => <Tag color={h === 'OK' ? 'success' : 'error'}>{h}</Tag>,
    },
    {
      title: `${L.utilShort}(%)`, dataIndex: 'utilization', key: 'utilization',
      render: (u) => <Progress percent={Number(u)} size="small" />,
    },
    {
      title: `${L.memory}(MB)`, key: 'mem',
      render: (_, r) => `${r.memory_used_mb} / ${r.memory_total_mb}`,
    },
    { title: '温度(℃)', dataIndex: 'temperature_c', key: 'temp' },
    { title: '功耗(W)', dataIndex: 'power_w', key: 'power', render: (p) => p.toFixed(1) },
    { title: '总线地址', dataIndex: 'bus_id', key: 'bus' },
  ];

  const procColumns: ColumnsType<NpuProcess> = [
    { title: 'PID', dataIndex: 'pid', key: 'pid' },
    { title: '进程名', dataIndex: 'name', key: 'name' },
    { title: L.device, dataIndex: 'chip_id', key: 'chip' },
    { title: `${L.memory}(MB)`, dataIndex: 'memory_mb', key: 'mem' },
  ];

  const typeColor = (t: string) => {
    if (t?.includes('算子')) return '#1677ff';
    if (t?.includes('训练') || t?.includes('作业')) return '#faad14';
    if (t?.includes('压缩')) return '#722ed1';
    if (t?.includes('部署')) return '#eb2f96';
    if (t?.includes('标注') || t?.includes('审核')) return '#13c2c2';
    if (t?.includes('转换') || t?.includes('增强') || t?.includes('图像')) return '#52c41a';
    return '#8c8c8c';
  };

  const renderTaskCard = (t: any, isRunning: boolean) => {
    const snap = t.latest_snapshot || {};
    const color = typeColor(t.task_type);
    const snaps = t.snapshots || [];
    const chartData = snaps.map((s: any) => ({
      time: new Date(s.ts * 1000).toLocaleTimeString(),
      cpu: s.cpu_percent || 0,
      npu: s.npu_util || 0,
      mem: s.mem_percent || 0,
      hbm: s.npu_hbm_used_mb || 0,
    }));

    return (
      <Card size="small" style={{ borderLeft: `3px solid ${color}` }}>
        <Space direction="vertical" size={6} style={{ width: '100%' }}>
          <Space wrap>
            <Tag color={color}>{t.task_type}</Tag>
            <Typography.Text strong>{t.name}</Typography.Text>
            {isRunning ? <Tag color="processing">运行中</Tag> : <Tag color="success">已完成</Tag>}
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t.duration_sec != null ? `${t.duration_sec.toFixed(1)}s` : ''}
            </Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 11 }}>
              {new Date(t.started_at * 1000).toLocaleString()}
            </Typography.Text>
          </Space>
          <Row gutter={16}>
            <Col span={12}>
              <Typography.Text type="secondary" style={{ fontSize: 11 }}>CPU 利用率</Typography.Text>
              <Progress percent={Math.round(snap.cpu_percent || 0)} size="small" status={isRunning ? 'active' : 'normal'} />
            </Col>
            <Col span={12}>
              <Typography.Text type="secondary" style={{ fontSize: 11 }}>算力利用率</Typography.Text>
              <Progress percent={Math.round(snap.npu_util || 0)} size="small" status={isRunning ? 'active' : 'normal'} strokeColor="#722ed1" />
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={8}>
              <Statistic title="内存使用" value={snap.mem_used_mb ? `${(snap.mem_used_mb / 1024).toFixed(1)}GB` : '-'}
                suffix={snap.mem_percent ? `(${snap.mem_percent.toFixed(0)}%)` : ''} valueStyle={{ fontSize: 14 }} />
            </Col>
            <Col span={8}>
              <Statistic title="显存" value={snap.npu_hbm_used_mb ? `${(snap.npu_hbm_used_mb / 1024).toFixed(1)}GB` : '-'}
                suffix={snap.npu_hbm_total_mb ? `/ ${(snap.npu_hbm_total_mb / 1024).toFixed(0)}GB` : ''} valueStyle={{ fontSize: 14 }} />
            </Col>
            <Col span={8}>
              <Statistic title="温度 / 功耗"
                value={snap.npu_temp ? `${snap.npu_temp}°C` : '-'}
                suffix={snap.npu_power_w ? ` ${snap.npu_power_w.toFixed(1)}W` : ''} valueStyle={{ fontSize: 14 }} />
            </Col>
          </Row>
          {chartData.length >= 1 && (
            <Card size="small" type="inner" title={`资源监控曲线（${chartData.length} 个采样点）`} style={{ marginTop: 4 }}>
              <ResponsiveContainer width="100%" height={160}>
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="time" fontSize={9} />
                  <YAxis fontSize={10} />
                  <Tooltip />
                  <Legend />
                  <Line type="monotone" dataKey="cpu" name="CPU%" stroke="#1677ff" dot={chartData.length <= 1} strokeWidth={1.5} />
                  <Line type="monotone" dataKey="npu" name="利用率%" stroke="#722ed1" dot={chartData.length <= 1} strokeWidth={1.5} />
                  <Line type="monotone" dataKey="mem" name="内存%" stroke="#52c41a" dot={chartData.length <= 1} strokeWidth={1.5} />
                </LineChart>
              </ResponsiveContainer>
            </Card>
          )}
        </Space>
      </Card>
    );
  };

  const completedTasks = recentTasks.filter(t => t.status !== 'running');

  const groupByType = (tasks: any[]) => {
    const groups: Record<string, any[]> = {};
    tasks.forEach(t => { (groups[t.task_type] ||= []).push(t); });
    return groups;
  };

  const renderGroupedTasks = (tasks: any[], isRunning: boolean) => {
    if (tasks.length === 0) return <Empty description={isRunning ? "当前无运行中的任务" : "暂无历史任务"} />;
    const groups = groupByType(tasks);
    const typeKeys = Object.keys(groups).sort();
    const collapsePanels = typeKeys.map(typeKey => {
      const color = typeColor(typeKey);
      const items = groups[typeKey];
      const pageKey = `${isRunning ? 'r' : 'h'}_${typeKey}`;
      const currentPage = groupPages[pageKey] || 0;
      const totalPages = Math.ceil(items.length / PAGE_SIZE);
      const startIdx = currentPage * PAGE_SIZE;
      const pageItems = items.slice(startIdx, startIdx + PAGE_SIZE);
      return {
        key: typeKey,
        label: <Space>
          <Tag color={color}>{typeKey}</Tag>
          <Typography.Text strong>{typeKey}</Typography.Text>
          <Tag color="default">{items.length} 个任务</Tag>
        </Space>,
        children: (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <Row gutter={[12, 12]}>
              {pageItems.map((t: any) => (
                <Col xs={24} lg={12} key={t.task_id}>{renderTaskCard(t, isRunning)}</Col>
              ))}
            </Row>
            {totalPages > 1 && (
              <Row justify="space-between" align="middle">
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  第 {currentPage + 1} / {totalPages} 页（共 {items.length} 个任务）
                </Typography.Text>
                <Space>
                  <Button
                    size="small"
                    disabled={currentPage === 0}
                    onClick={() => setGroupPages(prev => ({ ...prev, [pageKey]: currentPage - 1 }))}
                  >上一页</Button>
                  <Button
                    size="small"
                    disabled={currentPage >= totalPages - 1}
                    onClick={() => setGroupPages(prev => ({ ...prev, [pageKey]: currentPage + 1 }))}
                  >下一页</Button>
                </Space>
              </Row>
            )}
          </Space>
        ),
      };
    });
    return <Collapse defaultActiveKey={typeKeys} items={collapsePanels} />;
  };

  const tabItems = [
    {
      key: 'running',
      label: <Space><ThunderboltOutlined /> 运行中 ({activeTasks.length})</Space>,
      children: renderGroupedTasks(activeTasks, true),
    },
    {
      key: 'completed',
      label: <Space><HistoryOutlined /> 历史任务 ({completedTasks.length})</Space>,
      children: renderGroupedTasks(completedTasks, false),
    },
  ];

  return (
    <div>
      <Row justify="space-between" align="middle" style={{ marginBottom: 16 }}>
        <Typography.Title level={4} style={{ margin: 0 }}>{deviceLabel}实时监控</Typography.Title>
        <Space>
          {/* 设备识别状态 + 一键切换（自动识别 / 手动指定） */}
          <DeviceHeaderBar onDone={() => { reload(); loadHistory(); loadTasks(); }} />
          {canConfig && <Button onClick={openThresholds}>告警阈值</Button>}
          {admin && <Button onClick={() => downloadReport('/export/monitor?fmt=xlsx&minutes=1440', 'monitor.xlsx').then(() => message.success('导出成功')).catch(() => message.error('导出失败'))}>导出监控</Button>}
          <Button icon={<ReloadOutlined />} onClick={() => { reload(); loadHistory(); loadTasks(); }} loading={loading}>刷新</Button>
        </Space>
      </Row>

      <Card title={<Space><ThunderboltOutlined /> 任务监控</Space>} style={{ marginBottom: 16 }}
        extra={<Tag color={activeTasks.length > 0 ? 'processing' : 'default'}>{activeTasks.length} 运行中 / {completedTasks.length} 历史</Tag>}>
        <Tabs defaultActiveKey="running" items={tabItems} />
      </Card>

      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={12} sm={8} lg={5} xl={4}><Card><Statistic title={`${L.device}数量`} value={gpus.length} /></Card></Col>
        <Col xs={12} sm={8} lg={5} xl={4}><Card><Statistic title={`平均${L.utilShort}`} value={avgUtil} suffix="%" /></Card></Col>
        <Col xs={12} sm={8} lg={5} xl={4}><Card><Statistic title={`${L.memory}使用`} value={`${(totalHbmUsed / 1024).toFixed(1)} / ${(totalHbmTotal / 1024).toFixed(0)} GB`} /></Card></Col>
        <Col xs={12} sm={8} lg={5} xl={4}><Card><Statistic title="最高温度" value={maxTemp} suffix="℃" /></Card></Col>
        <Col xs={12} sm={8} lg={5} xl={4}><Card><Statistic title="总功耗" value={totalPower.toFixed(1)} suffix="W" /></Card></Col>
      </Row>

      {gpus.length > 0 && (
        <Card size="small" title={`${L.memory}使用详情`} style={{ marginBottom: 16 }}>
          <Row gutter={16}>
            {gpus.map((g, i) => {
              const pct = g.memory_total_mb > 0 ? (g.memory_used_mb / g.memory_total_mb * 100) : 0;
              const grade = pct > 90 ? 'exception' : pct > 70 ? 'active' : 'success';
              return (
                <Col xs={24} sm={12} lg={8} xl={6} key={i}>
                  <div style={{ marginBottom: 8 }}>
                    <Typography.Text strong>{L.device} #{g.chip_id ?? i}</Typography.Text>
                    <Typography.Text type="secondary" style={{ fontSize: 12, marginLeft: 8 }}>
                      {(g.memory_used_mb / 1024).toFixed(1)} / {(g.memory_total_mb / 1024).toFixed(0)} GB
                    </Typography.Text>
                    <Progress percent={Math.round(pct)} status={grade as any} size="small" />
                  </div>
                </Col>
              );
            })}
          </Row>
        </Card>
      )}

      {health && !health.ok && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message={`检测到 ${health.alerts.length} 个异常`}
          description={health.alerts.map((a, i) => (
            <div key={i}>{L.device} #{a.chip}: {a.msg}</div>
          ))}
        />
      )}

      {health && health.ok && (
        <Alert type="success" showIcon style={{ marginBottom: 16 }} message={`所有${L.device}运行正常`} />
      )}

      <Card title={`${L.device}列表`} style={{ marginBottom: 16 }}>
        <Table
          columns={gpuColumns}
          dataSource={gpus}
          rowKey="index"
          loading={loading}
          pagination={false}
        />
      </Card>

      <Card title={`${L.device}进程`} style={{ marginBottom: 16 }}>
        {procs.length ? (
          <Table columns={procColumns} dataSource={procs} rowKey="pid" pagination={false} />
        ) : (
          <Typography.Text type="secondary">无运行进程</Typography.Text>
        )}
      </Card>

      <Row gutter={16}>
        <Col xs={24} lg={12}>
          <Card title="利用率 (%) — 近 60 分钟" style={{ marginBottom: 16 }}>
            <ResponsiveContainer width="100%" height={200}>
              <LineChart data={history.utilization?.map((p) => ({ ts: new Date(p.ts * 1000).toLocaleTimeString(), value: p.value })) || []}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="ts" fontSize={10} />
                <YAxis />
                <Tooltip />
                <Line type="monotone" dataKey="value" stroke="#1677ff" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card title="温度 (℃) — 近 60 分钟" style={{ marginBottom: 16 }}>
            <ResponsiveContainer width="100%" height={200}>
              <LineChart data={history.temperature?.map((p) => ({ ts: new Date(p.ts * 1000).toLocaleTimeString(), value: p.value })) || []}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="ts" fontSize={10} />
                <YAxis />
                <Tooltip />
                <Line type="monotone" dataKey="value" stroke="#ff4d4f" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card title="功耗 (W) — 近 60 分钟" style={{ marginBottom: 16 }}>
            <ResponsiveContainer width="100%" height={200}>
              <LineChart data={history.power?.map((p) => ({ ts: new Date(p.ts * 1000).toLocaleTimeString(), value: p.value })) || []}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="ts" fontSize={10} />
                <YAxis />
                <Tooltip />
                <Line type="monotone" dataKey="value" stroke="#52c41a" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card title="HBM (MB) — 近 60 分钟">
            <ResponsiveContainer width="100%" height={200}>
              <LineChart data={history.memory?.map((p) => ({ ts: new Date(p.ts * 1000).toLocaleTimeString(), value: p.value })) || []}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="ts" fontSize={10} />
                <YAxis />
                <Tooltip />
                <Line type="monotone" dataKey="value" stroke="#722ed1" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </Card>
        </Col>
      </Row>

      <Card title={`${L.device}利用率 / 显存对比`} style={{ marginBottom: 16 }}>
        {gpus.length ? (
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={gpus.map((g, i) => ({
              name: `${L.device} #${g.chip_id ?? i}`,
              util: g.utilization,
              mem: g.memory_total_mb ? Number(((g.memory_used_mb / g.memory_total_mb) * 100).toFixed(1)) : 0,
            }))}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="name" fontSize={10} />
              <YAxis />
              <Tooltip />
              <Legend />
              <Bar dataKey="util" name="利用率%" fill="#1677ff" />
              <Bar dataKey="mem" name="显存占用%" fill="#722ed1" />
            </BarChart>
          </ResponsiveContainer>
        ) : <Empty description="暂无设备数据" />}
      </Card>

      <Card
        title={<Space>多卡历史趋势对比<Select size="small" value={compareMetric} onChange={setCompareMetric} style={{ width: 140 }}
          options={[
            { value: 'utilization', label: '利用率 %' },
            { value: 'temperature', label: '温度 ℃' },
            { value: 'power', label: '功耗 W' },
            { value: 'memory', label: '显存 MB' },
          ]} /></Space>}
        style={{ marginBottom: 16 }}
      >
        {compareData.length ? (
          <ResponsiveContainer width="100%" height={240}>
            <LineChart data={compareData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="time" fontSize={10} />
              <YAxis />
              <Tooltip />
              <Legend />
              {gpus.map((g, i) => {
                const c = g.chip_id ?? g.index;
                return <Line key={c} type="monotone" dataKey={`chip_${c}`} name={`${L.device} #${c}`}
                  stroke={CHIP_COLORS[i % CHIP_COLORS.length]} dot={false} strokeWidth={1.5} />;
              })}
            </LineChart>
          </ResponsiveContainer>
        ) : <Empty description="暂无历史数据" />}
      </Card>

      <Modal title="告警阈值设置" open={thOpen} onOk={saveThresholds} onCancel={() => setThOpen(false)} okText="保存" cancelText="取消">
        <Form form={thForm} layout="vertical">
          <Form.Item name="temp_warn_c" label="温度告警阈值 (℃)"><InputNumber min={0} max={200} style={{ width: '100%' }} /></Form.Item>
          <Form.Item name="power_warn_w" label="功耗告警阈值 (W，0 表示不启用)"><InputNumber min={0} max={10000} style={{ width: '100%' }} /></Form.Item>
          <Form.Item name="mem_warn_pct" label="显存占用告警阈值 (%)"><InputNumber min={0} max={100} style={{ width: '100%' }} /></Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default Monitor;
