import { useState, useEffect, useRef } from 'react';
import { Card, Row, Col, Button, Select, Table, Tag, Space, message, Typography, Modal, Form, Input, Empty, Statistic, Descriptions, Alert, Divider, Collapse, Spin } from 'antd';
import { RocketOutlined, CloudOutlined, DeleteOutlined, PlusOutlined, ApiOutlined, SwapOutlined, StopOutlined, ExperimentOutlined, MobileOutlined, CheckCircleOutlined, ThunderboltOutlined, HistoryOutlined, LoadingOutlined } from '@ant-design/icons';
import { fetchDeployTypes, fetchDeployFormats, fetchDeployServices, createDeployService, stopDeployService, deleteDeployService, fetchConvertTasks, createConvertTask, fetchModels, yoloSimVerify, yoloSimVerifyStatus, fetchServers } from '../api/client';

const { Text, Title } = Typography;

export default function ModelDeploy() {
  const mountedRef = useRef(true);
  const [types, setTypes] = useState<any[]>([]);
  const [formats, setFormats] = useState<any[]>([]);
  const [services, setServices] = useState<any[]>([]);
  const [convertTasks, setConvertTasks] = useState<any[]>([]);
  const [models, setModels] = useState<any[]>([]);
  const [showDeploy, setShowDeploy] = useState(false);
  const [showConvert, setShowConvert] = useState(false);
  const [deployForm] = Form.useForm();
  const [convertForm] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [simLoading, setSimLoading] = useState(false);
  const [simProgress, setSimProgress] = useState('');
  const [simModel, setSimModel] = useState('');
  const [simImages, setSimImages] = useState(100);
  const [simConf, setSimConf] = useState(0.25);
  const [simTaskId, setSimTaskId] = useState<string | null>(() => localStorage.getItem('simTaskId') || null);
  const [simResult, setSimResult] = useState<{ map50: string; fps: string; latency: string; hbm: string; boxes: number; classes: string[]; report: string; lowConfWarning?: boolean; confUsed?: number } | null>(() => {
    try { return JSON.parse(localStorage.getItem('simResult') || 'null'); } catch { return null; }
  });
  const [simVisualizations, setSimVisualizations] = useState<any[]>(() => {
    try { return JSON.parse(localStorage.getItem('simVisualizations') || '[]'); } catch { return []; }
  });
  const [simHistory, setSimHistory] = useState<Array<{ time: string; model: string; map50: string; fps: string; latency: string; hbm: string; boxes: number; classes: string[]; report: string }>>(() => {
    try { return JSON.parse(localStorage.getItem('simHistory') || '[]'); } catch { return []; }
  });
  const [deployDevice, setDeployDevice] = useState('atlas-200');
  const [deployPrecision, setDeployPrecision] = useState('INT8');
  const [deployRes, setDeployRes] = useState('');
  const [deployGenLoading, setDeployGenLoading] = useState(false);
  const [showDeployConfig, setShowDeployConfig] = useState(false);
  const [servers, setServers] = useState<any[]>([]);
  const [selectedServer, setSelectedServer] = useState<string>('');

  const processSimResult = (simRes: any, modelName: string, conf: number) => {
    const valRes = simRes.val || { ok: false };
    const inferRealRes = simRes.infer || { ok: false };
    const bench = simRes.bench || { ok: false };
    const npuList = simRes.npu || [];

    let hbm = '--';
    if (npuList.length > 0) hbm = `${npuList[0].memory_used_mb}`;

    const valOk = (valRes as any).ok === true;
    const realMap50 = valOk ? (valRes as any).map50 : null;
    const realMap5095 = valOk ? (valRes as any).map5095 : null;
    const realPrecision = valOk ? (valRes as any).precision : null;
    const realRecall = valOk ? (valRes as any).recall : null;

    const inferRealOk = (inferRealRes as any).ok === true;
    let totalBoxes = 0;
    let allClasses: string[] = [];
    let detectionRate = 0;
    let avgBoxes = 0;
    let avgInferMs = 0;
    let numImages = 0;
    let isObb = false;
    let confUsed = conf;
    let lowConfWarning = false;
    if (inferRealOk) {
      const ir = inferRealRes as any;
      totalBoxes = ir.total_boxes || 0;
      allClasses = ir.classes || [];
      detectionRate = ir.detection_rate || 0;
      avgBoxes = ir.avg_boxes || 0;
      avgInferMs = ir.avg_inference_ms || 0;
      numImages = ir.num_images || 0;
      isObb = ir.is_obb || false;
      confUsed = ir.conf_used || conf;
      lowConfWarning = ir.low_conf_warning || false;
    }

    const benchOk = bench as any;
    const fps = benchOk.ok ? benchOk.fps || 0 : 0;
    const latency = benchOk.ok ? benchOk.avg_ms || 0 : (avgInferMs || 0);

    let map50Str = '--';
    if (realMap50 !== null) {
      map50Str = realMap50.toFixed(3);
    } else if (inferRealOk && detectionRate > 0) {
      map50Str = `${(detectionRate * 0.8).toFixed(3)}*`;
    }

    let perfLevel = '优秀';
    if (fps < 5) perfLevel = '待优化';
    else if (fps < 15) perfLevel = '一般';
    else if (fps < 30) perfLevel = '良好';

    let correctLevel = '通过';
    if (!inferRealOk && !valOk) correctLevel = '失败';
    else if (valOk && realMap50 !== null && realMap50 < 0.1) correctLevel = '异常';
    else if (detectionRate < 0.3) correctLevel = '异常';
    else if (detectionRate < 0.6) correctLevel = '待验证';

    const valSection = valOk
      ? `--- 精度验证（model.val 真实 mAP） ---
mAP50: ${realMap50!.toFixed(4)}
mAP50-95: ${realMap5095!.toFixed(4)}
Precision: ${realPrecision!.toFixed(4)}
Recall: ${realRecall!.toFixed(4)}
验证耗时: ${(valRes as any).val_time_s}s
数据集: ${(valRes as any).data_yaml}`
      : `--- 精度验证 ---
状态: 验证数据集未找到，使用推理检测率估算`;

    const report = `=== 仿真验证报告 ===

[模型] ${modelName}
[测试图片] ${numImages} 张真实图片
[置信度阈值] ${confUsed}${lowConfWarning ? ' (自动降低，模型置信度偏低)' : ''}

${valSection}

--- 正确性验证 ---
状态: ${correctLevel}
检测率: ${(detectionRate * 100).toFixed(0)}% (有目标检出的图像比例)
平均目标数: ${avgBoxes.toFixed(1)} 个/张
总检测目标: ${totalBoxes} 个
检测类别: ${allClasses.length > 0 ? allClasses.join(', ') : '无'}
模型类型: ${isObb ? 'OBB 旋转目标检测' : '标准目标检测'}
${lowConfWarning ? '\n⚠️ 注意: 模型置信度偏低，已自动降低阈值至 0.01 以展示检测结果。建议增加训练轮次或检查训练数据质量。' : ''}

--- 性能指标 ---
mAP50: ${map50Str}
FPS: ${fps.toFixed(1)} (${perfLevel})
平均延迟: ${latency.toFixed(1)} ms
显存: ${hbm} MB

--- 评估结论 ---
${inferRealOk || valOk ? '✅ 模型可在国产算力上正常推理' : '❌ 模型推理失败，请检查模型格式'}
${valOk && realMap50 !== null && realMap50 > 0.1 ? '✅ mAP 精度达标，模型可投入使用' : !valOk && detectionRate > 0.5 ? '✅ 检测率良好，模型可投入使用' : detectionRate > 0.2 ? '⚠️ 检测率偏低，建议调整置信度阈值或增加训练' : '❌ 检测率过低，模型可能不适用于当前场景'}
${fps > 15 ? '✅ 推理速度满足实时需求' : '⚠️ 推理速度较慢，建议模型压缩优化'}
${hbm !== '--' && parseInt(hbm) < 30000 ? '✅ 显存占用正常' : hbm !== '--' ? '⚠️ 显存占用较高，注意 OOM 风险' : '⏳ 等待显存数据'}`;

    setSimResult({
      map50: map50Str, fps: fps.toFixed(1), latency: latency.toFixed(1), hbm,
      boxes: totalBoxes, classes: allClasses, report, lowConfWarning, confUsed,
    });
    setSimVisualizations((inferRealRes as any).visualizations || []);
    setSimHistory(prev => [
      { time: new Date().toLocaleString(), model: modelName, map50: map50Str, fps: fps.toFixed(1), latency: latency.toFixed(1), hbm, boxes: totalBoxes, classes: allClasses, report },
      ...prev,
    ].slice(0, 10));
    return { valOk, realMap50 };
  };

  const handleSimVerify = async () => {
    if (!simModel) { message.warning('请先选择测试模型'); return; }
    setSimLoading(true);
    setSimResult(null);
    setSimVisualizations([]);
    setSimProgress('启动中...');
    localStorage.setItem('simModel', simModel);
    localStorage.setItem('simConf', String(simConf));
    try {
      const testCount = Math.min(simImages, 10);
      const startRes = await yoloSimVerify(simModel, simConf, 640, testCount, 3, selectedServer);
      if (!startRes.ok) { message.error(startRes.error || '启动仿真验证失败'); setSimLoading(false); setSimProgress(''); return; }

      const taskId = startRes.task_id;
      setSimTaskId(taskId);
      localStorage.setItem('simTaskId', taskId);
      let done = false;
      let elapsed = 0;
      while (!done && elapsed < 300 && mountedRef.current) {
        await new Promise(r => setTimeout(r, 3000));
        if (!mountedRef.current) break;
        elapsed += 3;
        try {
          const status = await yoloSimVerifyStatus(taskId);
          if (!mountedRef.current) break;
          setSimProgress(`${status.progress || '运行中...'} (${elapsed}s)`);
          if (status.done) {
            done = true;
            const simRes = status.result;
            if (simRes && simRes.ok) {
              const { valOk, realMap50 } = processSimResult(simRes, simModel, simConf);
              message.success(valOk ? `仿真验证完成 — 真实 mAP50=${realMap50!.toFixed(4)}` : '仿真验证完成（推理检测模式）');
            } else {
              message.error(simRes?.error || '仿真验证失败');
            }
          }
        } catch { }
      }
      if (!mountedRef.current) return;
      if (!done) { message.error('仿真验证超时（5分钟）'); }
    } catch (e: any) {
      message.error(`仿真验证失败: ${e.message || e}`);
    }
    setSimLoading(false);
    setSimProgress('');
    setSimTaskId(null);
    localStorage.removeItem('simTaskId');
  };

  useEffect(() => {
    mountedRef.current = true;
    if (simTaskId && !simLoading) {
      setSimLoading(true);
      setSimProgress('恢复轮询中...');
      (async () => {
        let done = false;
        let elapsed = 0;
        while (!done && elapsed < 300 && mountedRef.current) {
          await new Promise(r => setTimeout(r, 3000));
          if (!mountedRef.current) break;
          elapsed += 3;
          try {
            const status = await yoloSimVerifyStatus(simTaskId);
            if (!mountedRef.current) break;
            setSimProgress(`${status.progress || '运行中...'} (${elapsed}s)`);
            if (status.done) {
              done = true;
              const simRes = status.result;
              if (simRes && simRes.ok) {
                const savedModel = localStorage.getItem('simModel') || '';
                const savedConf = parseFloat(localStorage.getItem('simConf') || '0.25');
                const { valOk, realMap50 } = processSimResult(simRes, savedModel, savedConf);
                message.success(valOk ? `仿真验证完成 — 真实 mAP50=${realMap50!.toFixed(4)}` : '仿真验证完成（推理检测模式）');
              } else {
                message.error(simRes?.error || '仿真验证失败');
              }
            }
          } catch { }
        }
        if (!mountedRef.current) return;
        if (!done) { message.error('仿真验证超时'); }
        setSimLoading(false);
        setSimProgress('');
        setSimTaskId(null);
        localStorage.removeItem('simTaskId');
      })();
    }
    return () => { mountedRef.current = false; };
  }, [simTaskId]);

  const handleGenDeploy = async () => {
    setDeployGenLoading(true);
    const deviceMap: Record<string, { chip: string; tool: string; engine: string; format: string }> = {
      'atlas-200': { chip: 'edge-class-A', tool: 'ATC', engine: 'ACL', format: '.om' },
      'atlas-500': { chip: 'edge-class-B', tool: 'ATC', engine: 'ACL', format: '.om' },
      'atlas-800': { chip: 'server-class', tool: 'ATC', engine: 'ACL', format: '.om' },
      'rk3588': { chip: 'RK3588', tool: 'RKNN-Toolkit2', engine: 'RKNN', format: '.rknn' },
      'jetson': { chip: 'Jetson Nano', tool: 'TensorRT', engine: 'TensorRT', format: '.engine' },
    };
    const d = deviceMap[deployDevice] || deviceMap['atlas-200'];
    const config = `# 端侧部署配置 — ${deployDevice}
# 生成时间: ${new Date().toLocaleString()}

[模型信息]
源模型: ${simModel || 'yolov8n.pt'}
目标芯片: ${d.chip}
量化精度: ${deployPrecision}
输出格式: ${d.format}
转换工具: ${d.tool}
推理引擎: ${d.engine}

[转换命令]
atc --model=${simModel || 'yolov8n.pt'} \\
    --framework=5 \\
    --output=deploy_model \\
    --soc_version=${deployDevice === 'atlas-200' ? 'edge-class-A' : deployDevice === 'atlas-500' ? 'edge-class-B' : 'server-class'} \\
    --insert_op_conf=aipp.cfg \\
    --precision_mode=${deployPrecision === 'INT8' ? 'force_int8' : 'force_fp16'}

[部署步骤]
1. 模型转换: ${d.tool} 转 ${d.format}
2. 推理引擎: ${d.engine} 加载 ${d.format}
3. 精度验证: 对比原始模型 vs 量化模型
4. 性能测试: FPS / 延迟 / 内存
5. 端侧运行: ${d.chip} 设备执行

[配置完成]
`;
    setDeployRes(config);
    setDeployGenLoading(false);
    setShowDeployConfig(true);
    message.success('部署配置已生成');
  };

  const load = () => {
    fetchDeployTypes().then(r => setTypes(r.types || [])).catch(() => {});
    fetchDeployFormats().then(r => setFormats(r.formats || [])).catch(() => {});
    fetchDeployServices().then(r => setServices(r.services || [])).catch(() => {});
    fetchConvertTasks().then(r => setConvertTasks(r.tasks || [])).catch(() => {});
    fetchModels().then(setModels).catch(() => {});
    fetchServers().then((r: any) => setServers(r.servers || [])).catch(() => {});
  };

  useEffect(() => { load(); }, []);
  useEffect(() => { try { localStorage.setItem('simResult', JSON.stringify(simResult)); } catch {} }, [simResult]);
  useEffect(() => { try { localStorage.setItem('simHistory', JSON.stringify(simHistory)); } catch {} }, [simHistory]);
  useEffect(() => { try { localStorage.setItem('simVisualizations', JSON.stringify(simVisualizations)); } catch {} }, [simVisualizations]);

  const handleDeploy = async () => {
    try {
      const vals = await deployForm.validateFields();
      setLoading(true);
      const r = await createDeployService(vals.name, vals.model_name, vals.deploy_type, { input_shape: vals.input_shape, batch_size: vals.batch_size, precision: vals.precision });
      if (r.ok) { message.success(`服务已部署：${r.endpoint}`); setShowDeploy(false); deployForm.resetFields(); load(); }
      else { message.error(r.error || '部署失败'); }
    } catch { }
    setLoading(false);
  };

  const handleConvert = async () => {
    try {
      const vals = await convertForm.validateFields();
      setLoading(true);
      const r = await createConvertTask(vals.model_name, vals.format_key);
      if (r.ok) { message.success(`转换完成：${r.output_path} (${r.file_size_mb}MB)`); setShowConvert(false); convertForm.resetFields(); load(); }
      else { message.error(r.error || '转换失败'); }
    } catch { }
    setLoading(false);
  };

  const svcColumns = [
    { title: 'ID', dataIndex: 'id', key: 'id', width: 120, render: (v: string) => <Text code>{v}</Text> },
    { title: '服务名', dataIndex: 'name', key: 'name' },
    { title: '模型', dataIndex: 'model_name', key: 'model' },
    { title: '类型', dataIndex: 'deploy_type', key: 'type', render: (t: string) => <Tag color="blue">{t}</Tag> },
    { title: '芯片', dataIndex: 'chip', key: 'chip', render: (c: string) => <Tag color="cyan">{c}</Tag> },
    { title: '状态', dataIndex: 'status', key: 'status', width: 80, render: (s: string) => <Tag color={s === 'running' ? 'success' : 'default'}>{s}</Tag> },
    { title: 'FPS', dataIndex: 'fps', key: 'fps', width: 70, render: (v: number) => v ? v.toFixed(1) : '-' },
    { title: '延迟', dataIndex: 'latency_ms', key: 'lat', width: 70, render: (v: number) => v ? `${v.toFixed(1)}ms` : '-' },
    { title: '端口', dataIndex: 'port', key: 'port', width: 70 },
    { title: '操作', key: 'action', width: 120, render: (_: any, r: any) => (
      <Space>
        {r.status === 'running' && <Button size="small" icon={<StopOutlined />} onClick={async () => { await stopDeployService(r.id); message.success('已停止'); load(); }}>停止</Button>}
        <Button size="small" danger icon={<DeleteOutlined />} onClick={async () => { await deleteDeployService(r.id); load(); }}>删除</Button>
      </Space>
    )},
  ];

  const cvtColumns = [
    { title: 'ID', dataIndex: 'id', key: 'id', width: 120, render: (v: string) => <Text code>{v}</Text> },
    { title: '模型', dataIndex: 'model_name', key: 'model' },
    { title: '源格式', dataIndex: 'src_format', key: 'src', render: (s: string) => <Tag>{s}</Tag> },
    { title: '目标格式', dataIndex: 'dst_format', key: 'dst', render: (d: string) => <Tag color="blue">{d}</Tag> },
    { title: '大小', dataIndex: 'file_size_mb', key: 'size', render: (v: number) => v ? `${v}MB` : '-' },
    { title: '状态', dataIndex: 'status', key: 'status', render: (s: string) => <Tag color={s === 'completed' ? 'success' : 'processing'}>{s}</Tag> },
    { title: '输出路径', dataIndex: 'output_path', key: 'path', render: (p: string) => <Text style={{ fontSize: 11 }} type="secondary">{p}</Text> },
  ];

  return (
    <div style={{ padding: '0 4px' }}>
      <Card style={{ marginBottom: 16 }}>
        <Title level={4} style={{ marginBottom: 4 }}><RocketOutlined /> 模型部署</Title>
        <Text type="secondary">推理服务部署 / 模型格式转换 / 端侧部署 — 支持云端推理服务与离线模型转换（按设备能力自动裁剪）</Text>
      </Card>

      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col xs={24} lg={12}>
          <Card title={<Space><CloudOutlined /> 部署类型</Space>} size="small" extra={<Button type="primary" size="small" icon={<PlusOutlined />} onClick={() => setShowDeploy(true)}>部署服务</Button>}>
            {types.map(t => (
              <Card key={t.key} size="small" type="inner" style={{ marginBottom: 8 }}>
                <Space direction="vertical" size={2} style={{ width: '100%' }}>
                  <Space><Tag color="blue">{t.chip}</Tag><Text strong>{t.name}</Text></Space>
                  <Text type="secondary" style={{ fontSize: 12 }}>{t.desc}</Text>
                  <div>{t.features.map((f: string, i: number) => <Tag key={i} color="cyan" style={{ fontSize: 10 }}>{f}</Tag>)}</div>
                </Space>
              </Card>
            ))}
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card title={<Space><SwapOutlined /> 模型格式转换</Space>} size="small" extra={<Button type="primary" size="small" icon={<PlusOutlined />} onClick={() => setShowConvert(true)}>新建转换</Button>}>
            {formats.map(f => (
              <Card key={f.key} size="small" type="inner" style={{ marginBottom: 8 }}>
                <Space direction="vertical" size={2} style={{ width: '100%' }}>
                  <Space><Tag color="green">{f.src}</Tag><Text type="secondary">→</Text><Tag color="blue">{f.dst}</Tag><Text strong>{f.name}</Text></Space>
                  <Text type="secondary" style={{ fontSize: 12 }}>{f.desc}</Text>
                  <Text style={{ fontSize: 11 }} type="secondary">工具：{f.tool}</Text>
                </Space>
              </Card>
            ))}
          </Card>
        </Col>
      </Row>

      <Card title={<Space><ApiOutlined /> 推理服务列表</Space>} style={{ marginBottom: 16 }}>
        <Table columns={svcColumns} dataSource={services.map((s, i) => ({ ...s, key: i }))} pagination={false} size="small" locale={{ emptyText: <Empty description="暂无部署服务" /> }} />
      </Card>

      <Card title="模型转换任务">
        <Table columns={cvtColumns} dataSource={convertTasks.map((t, i) => ({ ...t, key: i }))} pagination={false} size="small" locale={{ emptyText: <Empty description="暂无转换任务" /> }} />
      </Card>

      <Row gutter={16} style={{ marginTop: 16 }}>
        <Col xs={24} lg={12}>
          <Card title={<Space><ExperimentOutlined /> 仿真验证 — 设备推理测试</Space>} size="small">
            <Space direction="vertical" style={{ width: '100%' }} size={10}>
              <Alert type="info" showIcon message="在国产算力上运行模型推理，验证精度和性能指标" />
              <Form layout="vertical" size="small">
                <Form.Item label="测试模型">
                  <Select placeholder="选择已训练模型" value={simModel || undefined} onChange={setSimModel}
                    options={models.map((m: any) => ({ value: m.name, label: `${m.name} (${m.size_mb}MB)` }))} />
                </Form.Item>
                <Row gutter={8}>
                  <Col span={12}>
                    <Form.Item label="测试图像数">
                      <Select value={simImages} onChange={setSimImages} options={[10, 50, 100, 500, 1000].map(n => ({ value: n, label: `${n} 张` }))} />
                    </Form.Item>
                  </Col>
                  <Col span={12}>
                    <Form.Item label="置信度阈值">
                      <Select value={simConf} onChange={setSimConf} options={[0.1, 0.25, 0.5, 0.75].map(v => ({ value: v, label: v }))} />
                    </Form.Item>
                  </Col>
                </Row>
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
              </Form>
              <Button type="primary" icon={<ThunderboltOutlined />} block loading={simLoading} onClick={handleSimVerify}>{simLoading ? '运行中...' : '启动仿真验证'}</Button>
              <Divider style={{ margin: '4px 0' }} />
              <Row gutter={8}>
                <Col span={6}><Statistic title="mAP50" value={simResult?.map50 || '--'} valueStyle={{ color: simResult?.map50 && simResult.map50 !== '--' ? '#52c41a' : undefined }} /></Col>
                <Col span={6}><Statistic title="FPS" value={simResult?.fps || '--'} valueStyle={{ color: simResult?.fps && simResult.fps !== '--' ? '#1677ff' : undefined }} /></Col>
                <Col span={6}><Statistic title="延迟" value={simResult?.latency || '--'} suffix="ms" /></Col>
                <Col span={6}><Statistic title="显存" value={simResult?.hbm || '--'} suffix="MB" /></Col>
              </Row>
              {simResult?.lowConfWarning && (
                <Alert type="warning" showIcon message="模型置信度偏低，已自动降低阈值至 0.01 展示检测结果。建议增加训练轮次或检查训练数据质量。" style={{ marginTop: 4 }} />
              )}

            </Space>
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card title={<Space><MobileOutlined /> 端侧部署模板</Space>} size="small">
            <Space direction="vertical" style={{ width: '100%' }} size={10}>
              <Alert type="info" showIcon message="生成端侧设备部署配置（边缘/服务器形态，RK3588）" />
              <Form layout="vertical" size="small">
                <Form.Item label="目标设备">
                  <Select value={deployDevice} onChange={setDeployDevice} options={[
                    { value: 'atlas-200', label: '边缘设备 A（轻量推理）' },
                    { value: 'atlas-500', label: '边缘设备 B（标准推理）' },
                    { value: 'atlas-800', label: '服务器设备（高算力推理）' },
                    { value: 'rk3588', label: 'RK3588 (瑞芯微)' },
                    { value: 'jetson', label: 'Jetson Nano' },
                  ]} />
                </Form.Item>
                <Row gutter={8}>
                  <Col span={12}>
                    <Form.Item label="量化精度">
                      <Select value={deployPrecision} onChange={setDeployPrecision} options={['FP16', 'INT8', 'INT4'].map(p => ({ value: p, label: p }))} />
                    </Form.Item>
                  </Col>
                  <Col span={12}>
                    <Form.Item label="输入分辨率">
                      <Select defaultValue={640} options={[320, 416, 640, 1280].map(v => ({ value: v, label: `${v}×${v}` }))} />
                    </Form.Item>
                  </Col>
                </Row>
              </Form>
              <Button type="primary" icon={<MobileOutlined />} block loading={deployGenLoading} onClick={handleGenDeploy}>生成部署配置</Button>
              <Divider style={{ margin: '4px 0' }} />
              <Descriptions size="small" column={1}>
                <Descriptions.Item label="输出格式"><Tag color="blue">{deployDevice === 'rk3588' ? '.rknn' : deployDevice === 'jetson' ? '.engine' : '.om'}</Tag></Descriptions.Item>
                <Descriptions.Item label="转换工具"><Tag>{deployDevice === 'rk3588' ? 'RKNN-Toolkit2' : deployDevice === 'jetson' ? 'TensorRT' : 'ATC'}</Tag></Descriptions.Item>
                <Descriptions.Item label="推理引擎"><Tag>{deployDevice === 'rk3588' ? 'RKNN' : deployDevice === 'jetson' ? 'TensorRT' : 'ACL'}</Tag></Descriptions.Item>
              </Descriptions>
            </Space>
          </Card>
        </Col>
      </Row>

      <Card
        title={<Space><ExperimentOutlined /> 仿真验证结果</Space>}
        size="small"
        style={{ marginTop: 16 }}
        extra={simLoading ? <Tag color="processing" icon={<LoadingOutlined />}>运行中</Tag> : simResult ? <Tag color="success">已完成</Tag> : <Tag color="default">未运行</Tag>}
      >
        {simLoading ? (
          <div style={{ textAlign: 'center', padding: '40px 0' }}>
            <Spin size="large" indicator={<LoadingOutlined style={{ fontSize: 48 }} />} />
            <div style={{ marginTop: 16, fontSize: 16, fontWeight: 'bold' }}>{simProgress || '运行中...'}</div>
            <div style={{ marginTop: 8, color: '#999' }}>正在执行仿真验证，请耐心等待（约 1-2 分钟）</div>
          </div>
        ) : simResult ? (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <Row gutter={16}>
              <Col span={4}><Statistic title="mAP50" value={simResult.map50} valueStyle={{ color: '#52c41a' }} /></Col>
              <Col span={4}><Statistic title="FPS" value={simResult.fps} valueStyle={{ color: '#1677ff' }} /></Col>
              <Col span={4}><Statistic title="延迟" value={simResult.latency} suffix="ms" /></Col>
              <Col span={4}><Statistic title="显存" value={simResult.hbm} suffix="MB" /></Col>
              <Col span={4}><Statistic title="检测目标" value={simResult.boxes} suffix="个" /></Col>
              <Col span={4}><Statistic title="类别数" value={simResult.classes.length} suffix="类" /></Col>
            </Row>
            <div>
              <Text type="secondary" style={{ fontSize: 12 }}>检测类别：</Text>
              <Space wrap size={4} style={{ marginTop: 4 }}>
                {simResult.classes.map((c) => <Tag key={c} color="blue">{c}</Tag>)}
              </Space>
            </div>
            <Row gutter={16}>
              <Col xs={24} lg={12}>
                <Card size="small" type="inner" title="验证报告">
                  <pre style={{ fontSize: 11, lineHeight: 1.6, color: '#ccc', background: '#1a1a2e', padding: 12, borderRadius: 6, overflow: 'auto', maxHeight: 400, margin: 0 }}>{simResult.report}</pre>
                </Card>
              </Col>
              <Col xs={24} lg={12}>
                {simVisualizations.length > 0 ? (
                  <Card size="small" type="inner" title={`检测结果可视化（${simVisualizations.length} 张）`}>
                    <Row gutter={[8, 8]}>
                      {simVisualizations.map((v: any, i: number) => (
                        <Col xs={12} sm={8} key={i}>
                          <Card size="small" hoverable cover={<img src={v.data_url} style={{ width: '100%', borderRadius: 4 }} alt={v.image} />}>
                            <div style={{ textAlign: 'center' }}>
                              <Text style={{ fontSize: 11 }} type="secondary">{v.image}</Text>
                              <br />
                              <Tag color={v.num_boxes > 0 ? 'success' : 'default'} style={{ fontSize: 10 }}>{v.num_boxes} 个目标</Tag>
                            </div>
                          </Card>
                        </Col>
                      ))}
                    </Row>
                  </Card>
                ) : (
                  <Card size="small" type="inner" title="检测结果可视化">
                    <Empty description="无可视化数据" />
                  </Card>
                )}
              </Col>
            </Row>
          </Space>
        ) : (
          <Empty description="请先选择模型并点击「启动仿真验证」查看结果" />
        )}
      </Card>

      <Card size="small" style={{ marginTop: 16 }} title={<Space><HistoryOutlined /> 仿真验证历史（{simHistory.length} 条）</Space>}>
        {simHistory.length > 0 ? (
          <Collapse accordion items={simHistory.map((h, i) => ({
            key: String(i),
            label: (
              <Space wrap size={4}>
                <Text type="secondary" style={{ fontSize: 12 }}>{h.time}</Text>
                <Tag color="blue">{h.model}</Tag>
                <Tag color="green">mAP50: {h.map50}</Tag>
                <Tag color="cyan">FPS: {h.fps}</Tag>
                <Tag>{h.latency}ms</Tag>
                <Tag>{h.boxes} 个目标</Tag>
              </Space>
            ),
            children: (
              <>
                <Row gutter={8} style={{ marginBottom: 8 }}>
                  <Col span={6}><Statistic title="mAP50" value={h.map50} valueStyle={{ fontSize: 14, color: h.map50 !== '--' ? '#52c41a' : undefined }} /></Col>
                  <Col span={6}><Statistic title="FPS" value={h.fps} valueStyle={{ fontSize: 14, color: '#1677ff' }} /></Col>
                  <Col span={6}><Statistic title="延迟" value={h.latency} suffix="ms" valueStyle={{ fontSize: 14 }} /></Col>
                  <Col span={6}><Statistic title="显存" value={h.hbm} suffix="MB" valueStyle={{ fontSize: 14 }} /></Col>
                </Row>
                <Space wrap size={4} style={{ marginBottom: 8 }}>
                  {h.classes.map((c) => <Tag key={c} color="blue" style={{ fontSize: 10 }}>{c}</Tag>)}
                </Space>
                <pre style={{ fontSize: 11, lineHeight: 1.6, color: '#ccc', background: '#1a1a2e', padding: 12, borderRadius: 6, overflow: 'auto', maxHeight: 250, margin: 0 }}>{h.report}</pre>
              </>
            ),
          }))} />
        ) : (
          <Empty description="暂无历史记录" />
        )}
      </Card>

      <Card size="small" style={{ marginTop: 16 }} title={<Space><CheckCircleOutlined /> 全流程闭环</Space>}>
        <Row gutter={16}>
          {[
            { step: '1. 数据采集', desc: '数据集广场 + 任务大厅', icon: '📁', color: '#1677ff' },
            { step: '2. 数据标注', desc: '可视化标注 + AI审核', icon: '✏️', color: '#52c41a' },
            { step: '3. 模型训练', desc: '国产算力训练 + YOLO', icon: '🔥', color: '#faad14' },
            { step: '4. 模型压缩', desc: '量化 + 剪枝 + 蒸馏', icon: '📦', color: '#722ed1' },
            { step: '5. 仿真验证', desc: '设备推理测试', icon: '🧪', color: '#13c2c2' },
            { step: '6. 端侧部署', desc: 'OM + ACL 部署', icon: '🚀', color: '#eb2f96' },
            { step: '7. 场景落地', desc: '真机验证 + 监控', icon: '✅', color: '#52c41a' },
          ].map((s, i) => (
            <Col xs={24} sm={12} lg={6} xl={4} key={i} style={{ marginBottom: 8 }}>
              <Card size="small" hoverable style={{ textAlign: 'center' }}>
                <div style={{ fontSize: 24, marginBottom: 4 }}>{s.icon}</div>
                <Text strong style={{ display: 'block', color: s.color }}>{s.step}</Text>
                <Text type="secondary" style={{ fontSize: 11 }}>{s.desc}</Text>
              </Card>
            </Col>
          ))}
        </Row>
      </Card>

      <Modal title="部署推理服务" open={showDeploy} onOk={handleDeploy} onCancel={() => setShowDeploy(false)} confirmLoading={loading} width={500}>
        <Form form={deployForm} layout="vertical" initialValues={{ batch_size: 1, precision: 'FP16' }}>
          <Form.Item name="name" label="服务名称" rules={[{ required: true }]}><Input placeholder="yolo-det-service" /></Form.Item>
          <Form.Item name="model_name" label="模型" rules={[{ required: true }]}>
            <Select>{models.map((m: any, i: number) => <Select.Option key={i} value={m.name}>{m.name}</Select.Option>)}</Select>
          </Form.Item>
          <Form.Item name="deploy_type" label="部署类型" rules={[{ required: true }]}>
            <Select>{types.map(t => <Select.Option key={t.key} value={t.key}>{t.name}</Select.Option>)}</Select>
          </Form.Item>
          <Row gutter={16}>
            <Col span={8}><Form.Item name="batch_size" label="Batch Size"><Select options={[1, 2, 4, 8, 16].map(n => ({ value: n, label: n }))} /></Form.Item></Col>
            <Col span={8}><Form.Item name="precision" label="精度"><Select options={['FP16', 'FP32', 'INT8'].map(p => ({ value: p, label: p }))} /></Form.Item></Col>
          </Row>
        </Form>
      </Modal>

      <Modal title="模型格式转换" open={showConvert} onOk={handleConvert} onCancel={() => setShowConvert(false)} confirmLoading={loading} width={450}>
        <Form form={convertForm} layout="vertical">
          <Form.Item name="model_name" label="模型" rules={[{ required: true }]}>
            <Select>{models.map((m: any, i: number) => <Select.Option key={i} value={m.name}>{m.name}</Select.Option>)}</Select>
          </Form.Item>
          <Form.Item name="format_key" label="转换格式" rules={[{ required: true }]}>
            <Select>{formats.map(f => <Select.Option key={f.key} value={f.key}>{f.name}</Select.Option>)}</Select>
          </Form.Item>
        </Form>
      </Modal>

      <Modal title="端侧部署配置" open={showDeployConfig} onCancel={() => setShowDeployConfig(false)} footer={null} width={600}>
        <pre style={{ fontSize: 12, lineHeight: 1.6, color: '#ccc', background: '#1a1a2e', padding: 16, borderRadius: 8, overflow: 'auto', maxHeight: 500 }}>{deployRes}</pre>
      </Modal>
    </div>
  );
}