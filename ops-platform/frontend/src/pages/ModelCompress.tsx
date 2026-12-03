import { useState, useEffect, useMemo } from 'react';
import { Card, Row, Col, Button, Select, Table, Tag, Space, message, Typography, Modal, Form, Descriptions, Empty, Progress, Spin, Alert, Statistic, Tabs, Pagination, InputNumber, Switch, Slider, Divider } from 'antd';
import { ThunderboltOutlined, DeleteOutlined, PlusOutlined, CompressOutlined, ScissorOutlined, FireOutlined, DeploymentUnitOutlined, EyeOutlined, ArrowRightOutlined, RiseOutlined, FallOutlined, CheckCircleOutlined } from '@ant-design/icons';
import { fetchCompressStrategies, fetchCompressTasks, createCompressTask, deleteCompressTask, fetchCompressTask, fetchModels, fetchServers } from '../api/client';

const { Text, Title } = Typography;

const CATEGORY_META: Record<string, { icon: React.ReactNode; color: string; desc: string }> = {
  '量化': { icon: <DeploymentUnitOutlined />, color: '#1677ff', desc: '将 FP16/FP32 权重转为 INT8/INT4，减少模型体积、加速推理。包含训练后量化(PTQ)、量化感知训练(QAT)和混合精度量化。' },
  '剪枝': { icon: <ScissorOutlined />, color: '#fa8c16', desc: '移除冗余通道或权重，精简模型结构。结构化剪枝对硬件友好，无需特殊算子支持。' },
  '蒸馏': { icon: <FireOutlined />, color: '#722ed1', desc: '用大模型(教师)指导小模型(学生)训练，在大幅减小体积的同时保持精度。' },
};

export default function ModelCompress() {
  const [strategies, setStrategies] = useState<any[]>([]);
  const [tasks, setTasks] = useState<any[]>([]);
  const [models, setModels] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [form] = Form.useForm();
  const [selectedStrategy, setSelectedStrategy] = useState<any>(null);
  const [filterCategory, setFilterCategory] = useState<string>('量化');
  const [detailTask, setDetailTask] = useState<any>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [showDetail, setShowDetail] = useState(false);
  const [taskPage, setTaskPage] = useState(1);
  const [pruneRatioVal, setPruneRatioVal] = useState(0.3);
  const [finetuneVal, setFinetuneVal] = useState(false);
  const [distillDis, setDistillDis] = useState(6.0);
  const [servers, setServers] = useState<any[]>([]);
  const [selectedServer, setSelectedServer] = useState<string>('');
  const taskPageSize = 5;

  const load = () => {
    fetchCompressStrategies().then(r => setStrategies(r.strategies || [])).catch(() => {});
    fetchCompressTasks().then(r => setTasks(r.tasks || [])).catch(() => {});
    fetchModels().then(setModels).catch(() => {});
    fetchServers().then((r: any) => setServers(r.servers || [])).catch(() => {});
  };

  useEffect(() => { load(); }, []);

  const hasRunning = tasks.some((t: any) => ['running', 'pruning', 'finetuning', 'distilling', 'quantizing'].includes(t.status));
  useEffect(() => {
    if (!hasRunning) return;
    const timer = setInterval(() => {
      fetchCompressTasks().then(r => setTasks(r.tasks || [])).catch(() => {});
    }, 3000);
    return () => clearInterval(timer);
  }, [hasRunning]);

  const grouped = useMemo(() => {
    const map: Record<string, any[]> = {};
    strategies.forEach(s => { (map[s.category] ||= []).push(s); });
    return map;
  }, [strategies]);

  const filteredStrategies = useMemo(() => {
    return strategies.filter(s => s.category === filterCategory);
  }, [strategies, filterCategory]);


  const openModal = (category: string) => {
    setFilterCategory(category);
    setSelectedStrategy(null);
    form.resetFields();
    setPruneRatioVal(0.3);
    setFinetuneVal(false);
    setDistillDis(6.0);
    setShowModal(true);
  };

  const handleCreate = async () => {
    try {
      const vals = await form.validateFields();
      setLoading(true);
      let config: any = undefined;
      if (filterCategory === '剪枝') {
        config = {
          prune_ratio: pruneRatioVal,
          finetune: finetuneVal,
          finetune_data: vals.finetune_data,
          finetune_epochs: vals.finetune_epochs,
        };
      } else if (filterCategory === '蒸馏') {
        config = {
          teacher_model: vals.teacher_model,
          distill_data: vals.distill_data,
          epochs: vals.distill_epochs,
          dis: distillDis,
          batch: vals.distill_batch,
        };
      }
      const r = await createCompressTask(vals.model_name, vals.strategy_key, config, selectedServer);
      if (r.ok) {
        message.success(`任务已创建（${r.task_id}），正在后台执行，请稍后查看任务列表`);
        setShowModal(false);
        form.resetFields();
        setPruneRatioVal(0.3);
        setFinetuneVal(false);
        setDistillDis(6.0);
        load();
      } else { message.error(r.error || '创建失败'); }
    } catch { }
    setLoading(false);
  };

  const handleDelete = async (id: string) => {
    await deleteCompressTask(id);
    message.success('已删除');
    load();
  };

  const handleViewDetail = async (id: string) => {
    setDetailLoading(true);
    setShowDetail(true);
    try {
      const r = await fetchCompressTask(id);
      if (r.ok) { setDetailTask(r.task); }
      else { message.error(r.error || '获取详情失败'); }
    } catch { message.error('获取详情失败'); }
    setDetailLoading(false);
  };

  const parseTaskResult = (t: any) => {
    try { return JSON.parse(t.result || '{}'); } catch { return {}; }
  };

  const columns = [
    { title: '任务 ID', dataIndex: 'id', key: 'id', width: 110, render: (v: string) => <Text code style={{ fontSize: 11 }}>{v}</Text> },
    { title: '模型', dataIndex: 'model_name', key: 'model', width: 100 },
    { title: '策略', dataIndex: 'strategy', key: 'strategy', width: 100, render: (s: string) => {
      const st = strategies.find(x => x.key === s);
      return st ? <Tag color="blue">{st.name}</Tag> : <Tag>{s}</Tag>;
    }},
    { title: '状态', dataIndex: 'status', key: 'status', width: 80, render: (s: string) => {
      const meta: Record<string, { color: string; label: string }> = {
        'running': { color: 'processing', label: '执行中' },
        'pruning': { color: 'orange', label: '剪枝中' },
        'finetuning': { color: 'blue', label: '微调中' },
        'distilling': { color: 'purple', label: '蒸馏中' },
        'quantizing': { color: 'cyan', label: '量化中' },
        'completed': { color: 'success', label: '完成' },
        'failed': { color: 'error', label: '失败' },
      };
      const m = meta[s] || { color: 'default', label: s };
      return <Tag color={m.color}>{m.label}</Tag>;
    }},
    { title: '文件大小', key: 'size', width: 130, render: (_: any, r: any) => {
      if (!r.original_size_mb) return '-';
      return <Text style={{ fontSize: 12 }}>{r.original_size_mb}MB <ArrowRightOutlined /> <Text style={{ color: '#52c41a' }}>{r.compressed_size_mb}MB</Text></Text>;
    }},
    { title: '参数量', key: 'params', width: 140, render: (_: any, r: any) => {
      const res = parseTaskResult(r);
      if (!res.original_params) return '-';
      const orig = (res.original_params / 1e6).toFixed(2);
      const comp = (res.compressed_params / 1e6).toFixed(2);
      return <Text style={{ fontSize: 12 }}>{orig}M <ArrowRightOutlined /> <Text style={{ color: '#52c41a' }}>{comp}M</Text></Text>;
    }},
    { title: '稀疏率', key: 'sparsity', width: 80, render: (_: any, r: any) => {
      const res = parseTaskResult(r);
      if (res.sparsity == null) return '-';
      return <Progress percent={Math.round(res.sparsity * 100)} size="small" strokeColor="#fa8c16" />;
    }},
    { title: '加速比', dataIndex: 'speedup', key: 'speed', width: 70, render: (v: number) => v ? <Text style={{ color: '#3f8600' }}>{v}x</Text> : '-' },
    { title: '微调/蒸馏', key: 'ft', width: 80, render: (_: any, r: any) => {
      const res = parseTaskResult(r);
      if (res.finetuned) return <Tag color="success" style={{ fontSize: 10 }}>微调</Tag>;
      if (res.distilled) return <Tag color="purple" style={{ fontSize: 10 }}>蒸馏</Tag>;
      return <Text type="secondary">-</Text>;
    }},
    { title: '操作', key: 'action', width: 120, render: (_: any, r: any) => (
      <Space>
        <Button size="small" type="link" icon={<EyeOutlined />} onClick={() => handleViewDetail(r.id)}>报告</Button>
        <Button size="small" type="link" danger icon={<DeleteOutlined />} onClick={() => handleDelete(r.id)} />
      </Space>
    )},
  ];

  const detailResult = detailTask ? (() => { try { return JSON.parse(detailTask.result || '{}'); } catch { return {}; } })() : {};

  const detailCategory = detailTask ? (() => {
    const st = strategies.find(s => s.key === detailTask.strategy);
    return st ? st.category : '';
  })() : '';

  const renderCategoryContent = (cat: string) => {
    const meta = CATEGORY_META[cat] || { icon: <CompressOutlined />, color: '#1677ff', desc: '' };
    const catStrategies = grouped[cat] || [];
    const catTasks = tasks.filter(t => {
      const st = strategies.find(s => s.key === t.strategy);
      return st && st.category === cat;
    });

    return (
      <Space direction="vertical" style={{ width: '100%' }} size={16}>
        <Card size="small" style={{ borderLeft: `3px solid ${meta.color}` }}
          title={<Space><span style={{ color: meta.color }}>{meta.icon}</span><Text strong>{cat}策略</Text><Tag color={meta.color}>{catStrategies.length}</Tag></Space>}
          extra={<Button size="small" type="primary" icon={<PlusOutlined />} onClick={() => openModal(cat)}>新建{cat}任务</Button>}>
          <Text type="secondary" style={{ display: 'block', marginBottom: 12, fontSize: 12 }}>{meta.desc}</Text>
          <Row gutter={[12, 12]}>
            {catStrategies.map(s => (
              <Col xs={24} sm={12} lg={8} key={s.key}>
                <Card size="small" hoverable style={{ borderLeft: `2px solid ${meta.color}`, height: '100%' }}
                  onClick={() => { setFilterCategory(cat); setSelectedStrategy(s); form.setFieldsValue({ strategy_key: s.key }); setPruneRatioVal(0.3); setFinetuneVal(false); setDistillDis(6.0); setShowModal(true); }}>
                  <Space direction="vertical" size={2} style={{ width: '100%' }}>
                    <Space style={{ width: '100%', justifyContent: 'space-between' }}>
                      <Text strong style={{ fontSize: 13 }}>{s.name}</Text>
                      {s.category === '剪枝' && <Tag color="orange" style={{ fontSize: 10 }}>yolo-prune</Tag>}
                      {s.category === '蒸馏' && <Tag color="purple" style={{ fontSize: 10 }}>ultralytics</Tag>}
                    </Space>
                    <Text type="secondary" style={{ fontSize: 11 }}>{s.desc}</Text>
                    {s.category === '剪枝' && s.config?.prune_ratio && (
                      <Text type="secondary" style={{ fontSize: 10 }}>默认剪枝率: {(s.config.prune_ratio * 100).toFixed(0)}%</Text>
                    )}
                    {s.category === '蒸馏' && s.config?.teacher_model && (
                      <Text type="secondary" style={{ fontSize: 10 }}>默认教师: {s.config.teacher_model}</Text>
                    )}
                    <Space size={4} wrap>{s.pros?.map((p: string, i: number) => <Tag key={i} color="success" style={{ fontSize: 10 }}>{p}</Tag>)}</Space>
                  </Space>
                </Card>
              </Col>
            ))}
          </Row>
        </Card>

        <Card size="small" title={<Space><ThunderboltOutlined /> <Text strong>{cat}任务记录</Text><Tag color="processing">{catTasks.length} 条</Tag></Space>}>
          <Table columns={columns} dataSource={catTasks.slice((taskPage - 1) * taskPageSize, taskPage * taskPageSize).map((t, i) => ({ ...t, key: i }))} pagination={false} size="small"
            scroll={{ x: 1100 }}
            locale={{ emptyText: <Empty description={`暂无${cat}任务`} /> }} />
          {catTasks.length > taskPageSize && (
            <div style={{ textAlign: 'center', marginTop: 12 }}>
              <Pagination current={taskPage} pageSize={taskPageSize} total={catTasks.length} onChange={setTaskPage} size="small" showSizeChanger={false} />
            </div>
          )}
        </Card>
      </Space>
    );
  };

  const tabItems = [
    { key: '量化', label: <Space><DeploymentUnitOutlined /> 量化</Space>, children: renderCategoryContent('量化') },
    { key: '剪枝', label: <Space><ScissorOutlined /> 剪枝</Space>, children: renderCategoryContent('剪枝') },
    { key: '蒸馏', label: <Space><FireOutlined /> 蒸馏</Space>, children: renderCategoryContent('蒸馏') },
  ];

  return (
    <div style={{ padding: '0 4px' }}>
      <Card style={{ marginBottom: 16 }}>
        <Title level={4} style={{ marginBottom: 4 }}><CompressOutlined /> 模型压缩工具箱</Title>
        <Text type="secondary">量化 / 剪枝 / 蒸馏 — 支持 INT8/INT4 量化、结构化剪枝、知识蒸馏，在国产算力上加速推理</Text>
        <div style={{ marginTop: 8 }}>
          <Text type="secondary">执行服务器：</Text>
          <Select style={{ width: 240, marginLeft: 8 }} value={selectedServer} onChange={setSelectedServer}
            options={[{ value: '', label: '本地服务器 (本机国产算力)' }, ...servers.map((s: any) => ({ value: String(s.id), label: `${s.name} (${s.host})` }))]} />
        </div>
      </Card>

      <Tabs activeKey={filterCategory} onChange={(k) => { setFilterCategory(k); setTaskPage(1); }} items={tabItems} size="large" />

      <Modal title={`新建${filterCategory}模型压缩任务`} open={showModal} onOk={handleCreate} onCancel={() => setShowModal(false)} confirmLoading={loading} width={filterCategory === '剪枝' || filterCategory === '蒸馏' ? 560 : 520}>
        <Form form={form} layout="vertical">
          <Form.Item name="model_name" label="选择模型" rules={[{ required: true }]}>
            <Select placeholder="选择要压缩的模型">
              {models.map((m: any, i: number) => <Select.Option key={i} value={m.name}>{m.name} ({m.size_mb || '?'}MB)</Select.Option>)}
            </Select>
          </Form.Item>
          <Form.Item name="strategy_key" label={`压缩策略（${filterCategory}）`} rules={[{ required: true }]}>
            <Select placeholder="选择压缩策略" onChange={(v) => setSelectedStrategy(strategies.find(s => s.key === v))}>
              {filteredStrategies.map(s => <Select.Option key={s.key} value={s.key}>{s.name}</Select.Option>)}
            </Select>
          </Form.Item>
          {filterCategory === '剪枝' && selectedStrategy && (
            <>
              <Divider style={{ margin: '8px 0' }}><Tag color="orange">剪枝参数</Tag></Divider>
              <Form.Item label="剪枝率" tooltip="剪枝率越高模型越小，但精度损失可能更大">
                <Row gutter={8} align="middle">
                  <Col span={16}><Slider min={0.1} max={0.7} step={0.05} value={pruneRatioVal} onChange={(v: number) => setPruneRatioVal(v)} /></Col>
                  <Col span={8}><InputNumber min={10} max={70} step={5} value={Math.round(pruneRatioVal * 100)} onChange={(v: number | null) => { if (v) setPruneRatioVal(v / 100); }} style={{ width: '100%' }} addonAfter="%" /></Col>
                </Row>
              </Form.Item>
              <Divider style={{ margin: '8px 0' }}><Tag color="blue">微调选项</Tag></Divider>
              <Form.Item label="剪枝后微调" tooltip="使用Ultralytics训练器在数据集上微调恢复精度">
                <Switch checked={finetuneVal} onChange={(v: boolean) => setFinetuneVal(v)} />
              </Form.Item>
              {finetuneVal && (
                <>
                  <Form.Item name="finetune_data" label="微调数据集" initialValue="coco8.yaml" rules={[{ required: true }]}>
                    <Select>
                      <Select.Option value="coco8.yaml">coco8 (8张, 快速测试)</Select.Option>
                      <Select.Option value="coco128.yaml">coco128 (128张, 小规模)</Select.Option>
                      <Select.Option value="coco.yaml">coco2017 (完整, 耗时长)</Select.Option>
                    </Select>
                  </Form.Item>
                  <Form.Item name="finetune_epochs" label="微调轮数" initialValue={10}>
                    <InputNumber min={1} max={300} style={{ width: '100%' }} />
                  </Form.Item>
                </>
              )}
            </>
          )}
          {filterCategory === '蒸馏' && selectedStrategy && (
            <>
              <Divider style={{ margin: '8px 0' }}><Tag color="purple">蒸馏参数</Tag></Divider>
              <Form.Item name="teacher_model" label="教师模型" rules={[{ required: true }]} tooltip="大模型作为教师指导学生训练，须与学生同系列" initialValue="yolo11s.pt">
                <Select placeholder="选择教师模型">
                  <Select.Option value="yolo11s.pt">yolo11s.pt (教师 → 学生n/s)</Select.Option>
                  <Select.Option value="yolo11m.pt">yolo11m.pt (教师 → 学生s/m)</Select.Option>

                  <Select.Option value="yolov8s.pt">yolov8s.pt (教师 → 学生v8n/s)</Select.Option>
                  <Select.Option value="yolov8m.pt">yolov8m.pt (教师 → 学生v8s/m)</Select.Option>
                </Select>
              </Form.Item>
              <Form.Item name="distill_data" label="蒸馏数据集" rules={[{ required: true }]} initialValue="coco8.yaml">
                <Select>
                  <Select.Option value="coco8.yaml">coco8 (8张, 快速测试)</Select.Option>
                  <Select.Option value="coco128.yaml">coco128 (128张, 小规模)</Select.Option>
                  <Select.Option value="coco.yaml">coco2017 (完整, 耗时长)</Select.Option>
                </Select>
              </Form.Item>
              <Row gutter={8}>
                <Col span={8}>
                  <Form.Item name="distill_epochs" label="蒸馏轮数" initialValue={50}>
                    <InputNumber min={1} max={300} style={{ width: '100%' }} />
                  </Form.Item>
                </Col>
                <Col span={8}>
                  <Form.Item name="distill_batch" label="批大小" initialValue={8}>
                    <InputNumber min={1} max={64} style={{ width: '100%' }} />
                  </Form.Item>
                </Col>
                <Col span={8}>
                  <Form.Item label="蒸馏损失权重" tooltip="dis参数控制蒸馏损失占比，默认6.0">
                    <InputNumber min={0} max={20} step={0.5} value={distillDis} onChange={(v: number | null) => { if (v !== null) setDistillDis(v); }} style={{ width: '100%' }} />
                  </Form.Item>
                </Col>
              </Row>
            </>
          )}
        </Form>
      </Modal>

      <Modal title={`${detailCategory || '压缩'}结果报告 — ${detailTask?.id || ''}`} open={showDetail} onCancel={() => setShowDetail(false)}
        footer={<Button onClick={() => setShowDetail(false)}>关闭</Button>} width={960}>
        {detailLoading ? <div style={{ textAlign: 'center', padding: 40 }}><Spin size="large" /></div> :
         detailTask ? (
          <Space direction="vertical" style={{ width: '100%' }} size={16}>
            {detailTask.status === 'failed' && (
              <Alert type="error" showIcon message="压缩失败" description={detailResult.error || '未知错误'} />
            )}
            {detailTask.status === 'completed' && (
              <>
                <Card size="small" title={<Space><CompressOutlined /> <Text strong>模型压缩概览</Text></Space>}>
                  <Row gutter={[16, 16]}>
                    <Col span={6}><Statistic title="原始大小" value={detailTask.original_size_mb} suffix="MB" /></Col>
                    <Col span={6}><Statistic title="压缩后大小" value={detailTask.compressed_size_mb} suffix="MB" valueStyle={{ color: '#52c41a' }} prefix={<FallOutlined />} /></Col>
                    <Col span={6}><Statistic title="压缩率" value={(detailTask.compression_ratio * 100).toFixed(1)} suffix="%" valueStyle={{ color: '#1677ff' }} /></Col>
                    <Col span={6}><Statistic title="加速比" value={detailTask.speedup} suffix="x" valueStyle={{ color: '#3f8600' }} prefix={<RiseOutlined />} /></Col>
                  </Row>
                </Card>

                <Card size="small" title={<Space><ScissorOutlined /> <Text strong>压缩前后对比</Text></Space>}>
                  <Row gutter={[16, 12]}>
                    <Col span={12}>
                      <Descriptions size="small" column={1} bordered>
                        <Descriptions.Item label="模型文件">{detailTask.original_size_mb}MB <ArrowRightOutlined /> <Text style={{ color: '#52c41a' }}>{detailTask.compressed_size_mb}MB</Text><Tag color="green" style={{ marginLeft: 8 }}>-{((1 - detailTask.compression_ratio) * 100).toFixed(1)}%</Tag></Descriptions.Item>
                        <Descriptions.Item label="参数总量">{detailResult.original_params?.toLocaleString() || '-'} <ArrowRightOutlined /> <Text style={{ color: '#52c41a' }}>{detailResult.compressed_params?.toLocaleString() || '-'}</Text></Descriptions.Item>
                        <Descriptions.Item label="非零参数">{detailResult.original_nonzero?.toLocaleString() || '-'} <ArrowRightOutlined /> <Text style={{ color: '#52c41a' }}>{detailResult.compressed_nonzero?.toLocaleString() || '-'}</Text></Descriptions.Item>
                        <Descriptions.Item label="稀疏率"><Progress percent={Math.round((detailResult.sparsity || 0) * 100)} size="small" strokeColor="#fa8c16" style={{ width: 200 }} /></Descriptions.Item>
                      </Descriptions>
                    </Col>
                    <Col span={12}>
                      <Descriptions size="small" column={1} bordered>
                        <Descriptions.Item label="推理时间">{detailResult.orig_time_ms || 0}ms <ArrowRightOutlined /> <Text style={{ color: '#3f8600' }}>{detailResult.comp_time_ms || 0}ms</Text></Descriptions.Item>
                        <Descriptions.Item label="层数">{detailResult.layer_count || 0} 层</Descriptions.Item>
                        <Descriptions.Item label="精度(估)">{detailTask.original_acc}% <ArrowRightOutlined /> <Text style={{ color: detailTask.acc_drop > 2 ? '#cf1322' : '#3f8600' }}>{detailTask.compressed_acc}%</Text><Tag color={detailTask.acc_drop > 2 ? 'red' : 'green'} style={{ marginLeft: 8 }}>-{detailTask.acc_drop}%</Tag></Descriptions.Item>
                        <Descriptions.Item label="原始路径"><Text style={{ fontSize: 11 }} ellipsis>{detailResult.original_path || '-'}</Text></Descriptions.Item>
                      </Descriptions>
                    </Col>
                  </Row>
                </Card>

                {detailResult.distilled && (
                  <Card size="small" title={<Space><FireOutlined /> <Text strong>蒸馏信息</Text></Space>} extra={<Tag color="purple">{detailResult.distill_data} · {detailResult.distill_epochs} epochs · dis={detailResult.distill_dis}</Tag>}>
                    <Descriptions size="small" column={2}>
                      <Descriptions.Item label="教师模型"><Tag color="purple">{detailResult.teacher_model || '-'}</Tag></Descriptions.Item>
                      <Descriptions.Item label="学生模型"><Text style={{ fontSize: 12 }}>{detailTask.model_name}</Text></Descriptions.Item>
                      <Descriptions.Item label="蒸馏数据集">{detailResult.distill_data || '-'}</Descriptions.Item>
                      <Descriptions.Item label="蒸馏轮数">{detailResult.distill_epochs || '-'}</Descriptions.Item>
                      <Descriptions.Item label="蒸馏损失权重(dis)">{detailResult.distill_dis || '-'}</Descriptions.Item>
                      <Descriptions.Item label="输出模型"><Tag color="green">已保存</Tag></Descriptions.Item>
                      <Descriptions.Item label="输出目录" span={2}><Text style={{ fontSize: 11 }} ellipsis>{detailResult.distill_save_dir || '-'}</Text></Descriptions.Item>
                    </Descriptions>
                  </Card>
                )}

                {detailResult.finetuned && (
                  <Card size="small" title={<Space><FireOutlined /> <Text strong>精度变化（mAP评测）</Text></Space>} extra={<Tag color="blue">{detailResult.finetune_data} · {detailResult.finetune_epochs} epochs</Tag>}>
                    <Row gutter={[16, 16]}>
                      <Col span={12}>
                        <Card size="small" style={{ textAlign: 'center', background: '#f6ffed', border: 'none' }}>
                          <Text type="secondary" style={{ fontSize: 12 }}>原始模型</Text>
                          <div style={{ marginTop: 8 }}><Statistic title="mAP50" value={((detailResult.orig_map50 || 0) * 100).toFixed(1)} suffix="%" valueStyle={{ fontSize: 20 }} /><Text type="secondary" style={{ fontSize: 12 }}>mAP50-95: {((detailResult.orig_map5095 || 0) * 100).toFixed(1)}%</Text></div>
                        </Card>
                      </Col>
                      <Col span={12}>
                        <Card size="small" style={{ textAlign: 'center', background: '#f6ffed', border: 'none' }}>
                          <Space><Text type="secondary" style={{ fontSize: 12 }}>微调后</Text><CheckCircleOutlined style={{ color: '#52c41a' }} /></Space>
                          <div style={{ marginTop: 8 }}><Statistic title="mAP50" value={((detailResult.ft_map50 || 0) * 100).toFixed(1)} suffix="%" valueStyle={{ fontSize: 20, color: '#52c41a' }} /><Text type="secondary" style={{ fontSize: 12 }}>mAP50-95: {((detailResult.ft_map5095 || 0) * 100).toFixed(1)}%</Text></div>
                        </Card>
                      </Col>
                    </Row>
                    {detailResult.orig_map50 != null && detailResult.ft_map50 != null && (
                      <div style={{ marginTop: 16 }}>
                        <Text strong style={{ fontSize: 13 }}>精度变化:</Text>
                        <Space style={{ marginLeft: 12 }}>
                          <Tag color="blue">原始: {((detailResult.orig_map50) * 100).toFixed(1)}%</Tag>
                          <ArrowRightOutlined />
                          <Tag color="green">微调后: {((detailResult.ft_map50) * 100).toFixed(1)}%</Tag>
                          {detailResult.ft_map50 >= (detailResult.orig_map50 || 0) ? <Tag color="success" icon={<RiseOutlined />}>+{((detailResult.ft_map50 - (detailResult.orig_map50 || 0)) * 100).toFixed(1)}%</Tag> : <Tag color="error" icon={<FallOutlined />}>{((detailResult.ft_map50 - (detailResult.orig_map50 || 0)) * 100).toFixed(1)}%</Tag>}
                        </Space>
                      </div>
                    )}
                    <Row gutter={16} style={{ marginTop: 16 }}>
                      <Col span={8}><Statistic title="微调后 Precision" value={((detailResult.ft_precision || 0) * 100).toFixed(1)} suffix="%" /></Col>
                      <Col span={8}><Statistic title="微调后 Recall" value={((detailResult.ft_recall || 0) * 100).toFixed(1)} suffix="%" /></Col>
                      <Col span={8}><Statistic title="微调模型" value={detailResult.finetuned_model_path ? '已保存' : '未保存'} valueStyle={{ color: '#52c41a' }} /></Col>
                    </Row>
                  </Card>
                )}

                {detailResult.finetuned && (
                  <Card size="small" title={<Space><FireOutlined /> <Text strong>微调信息</Text></Space>}>
                    <Descriptions size="small" column={2}>
                      <Descriptions.Item label="数据集">{detailResult.finetune_data || '-'}</Descriptions.Item>
                      <Descriptions.Item label="微调轮数">{detailResult.finetune_epochs || '-'}</Descriptions.Item>
                      <Descriptions.Item label="输出目录" span={2}><Text style={{ fontSize: 11 }} ellipsis>{detailResult.finetune_save_dir || '-'}</Text></Descriptions.Item>
                      {detailResult.finetuned_model_path && <Descriptions.Item label="微调模型路径" span={2}><Text style={{ fontSize: 11 }} ellipsis>{detailResult.finetuned_model_path}</Text></Descriptions.Item>}
                    </Descriptions>
                  </Card>
                )}

                {detailResult.layer_details && detailResult.layer_details.length > 0 && (
                  <Card size="small" title={`层详情（前 ${detailResult.layer_details.length} 层）`} style={{ maxHeight: 300, overflow: 'auto' }}>
                    <Table size="small" pagination={false} dataSource={detailResult.layer_details.map((l: any, i: number) => ({ ...l, key: i }))}
                      columns={[
                        { title: '层名', dataIndex: 'layer', key: 'layer', width: 180, render: (v: string) => <Text style={{ fontSize: 11 }} code>{v}</Text> },
                        { title: '类型', dataIndex: 'type', key: 'type', width: 80, render: (v: string) => <Tag>{v}</Tag> },
                        { title: '参数数', dataIndex: 'params', key: 'params', width: 100, render: (v: number) => v?.toLocaleString() },
                        { title: '稀疏率', dataIndex: 'sparsity', key: 'sp', width: 80, render: (v: number) => <Progress percent={Math.round(v * 100)} size="small" /> },
                        { title: '数据类型', dataIndex: 'dtype', key: 'dt', width: 100, render: (v: string) => <Tag color="blue">{v}</Tag> },
                      ]}
                    />
                  </Card>
                )}
              </>
            )}
            {['running', 'pruning', 'finetuning', 'distilling', 'quantizing'].includes(detailTask.status) && (
              <Alert type="info" showIcon message={`任务正在执行中（${detailTask.status}）...`} />
            )}
          </Space>
        ) : <Empty />}
      </Modal>
    </div>
  );
}
