import React, { useState, useMemo } from 'react';
import {
  Card, Row, Col, Button, Slider, InputNumber, Statistic, Table, Tag, Space,
  Divider, message, Typography, Upload, Empty, Select, Input, Alert, Image as AntImage,
  Progress, Tooltip as AntTooltip, Tabs, Modal,
} from 'antd';
import {
  EyeOutlined, ThunderboltOutlined, ReloadOutlined,
  CheckCircleOutlined, ClockCircleOutlined, InboxOutlined, PictureOutlined, ScanOutlined,
  DownloadOutlined, HistoryOutlined, SettingOutlined, FileTextOutlined,
} from '@ant-design/icons';
import {
  BarChart, Bar, CartesianGrid, XAxis, YAxis, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, Legend,
} from 'recharts';
import {
  yoloInfer, yoloBenchmark, fetchModels, fetchYoloSamples, analyzeYoloImage, fetchYoloPresets, fetchServers,
  yoloInferBatch, fetchInferenceRecords, downloadInferenceExport,
} from '../api/client';
import type { YoloInferResult, YoloBenchmarkResult, YoloBox, ModelInfo, YoloSample, YoloAnalyzeResult, YoloPreset, YoloBatchResult, InferenceRecord } from '../api/types';
import { useNavigate } from 'react-router-dom';

const { Text } = Typography;

const COLORS = ['#1677ff', '#52c41a', '#faad14', '#f5222d', '#722ed1', '#13c2c2', '#eb2f96', '#fa8c16'];
const boxColor = (cls: number) => COLORS[Math.abs(cls) % COLORS.length];
const levelColor = (lv?: string) =>
  lv === '严重' ? 'red' : lv === '中度' ? 'orange' : lv === '轻度' ? 'gold' : 'green';

const YoloDemo: React.FC = () => {
  const navigate = useNavigate();
  const [conf, setConf] = useState(0.25);
  const [iou, setIou] = useState(0.45);
  const [imgsz, setImgsz] = useState(640);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [loading, setLoading] = useState('');
  const [inferRes, setInferRes] = useState<YoloInferResult | null>(null);
  const [benchRes, setBenchRes] = useState<YoloBenchmarkResult | null>(null);
  const [imageData, setImageData] = useState<string>('');
  const [imageDims, setImageDims] = useState<[number, number]>([640, 640]);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [selectedModel, setSelectedModel] = useState<string>('yolov8n.pt');
  const [servers, setServers] = useState<any[]>([]);
  const [selectedServer, setSelectedServer] = useState<string>('');
  const [userSelectedModel, setUserSelectedModel] = useState(false);
  const [samples, setSamples] = useState<YoloSample[]>([]);
  const [analyzeRes, setAnalyzeRes] = useState<YoloAnalyzeResult | null>(null);
  const [inferHistory, setInferHistory] = useState<{ time: string; model: string; boxes: number; ms: number; img: string }[]>([]);
  const [benchHistory, setBenchHistory] = useState<{ time: string; model: string; avgMs: number; fps: number; minMs: number; maxMs: number }[]>([]);
  const [boxLineWidth, setBoxLineWidth] = useState(0);
  const [showLabels, setShowLabels] = useState(true);
  const [activeTab, setActiveTab] = useState('detect');
  const [batchFiles, setBatchFiles] = useState<File[]>([]);
  const [batchRes, setBatchRes] = useState<YoloBatchResult | null>(null);
  const [serverRecords, setServerRecords] = useState<InferenceRecord[]>([]);
  const [showGrasp, setShowGrasp] = useState(true);
  const [presets, setPresets] = useState<YoloPreset[]>([
    { label: '通用检测', conf: 0.25, iou: 0.45, imgsz: 640 },
    { label: '高精度', conf: 0.5, iou: 0.5, imgsz: 640 },
    { label: '宽松检测', conf: 0.1, iou: 0.3, imgsz: 640 },
    { label: '大图高清', conf: 0.25, iou: 0.45, imgsz: 1280 },
    { label: '航拍 OBB', conf: 0.05, iou: 0.5, imgsz: 640 },
  ]);
  React.useEffect(() => {
    fetchModels().then(setModels).catch(() => {});
    fetchYoloSamples().then(setSamples).catch(() => {});
    fetchYoloPresets().then((r) => {
      if (r.ok && r.presets?.length > 0) setPresets(r.presets);
    }).catch(() => {});
    fetchServers().then((r: any) => setServers(r.servers || [])).catch(() => {});
  }, []);

  const handleInfer = async () => {
    setLoading('infer');
    setInferRes(null);
    try {
      const source = imageData || 'random';
      const r = await yoloInfer(source, conf, imgsz, selectedModel, iou, selectedServer);
      setInferRes(r);
      if (r.ok) {
        message.success(`推理完成：${r.num_boxes} 个目标，${r.inference_ms}ms`);
        setInferHistory((prev) => [{
          time: new Date().toLocaleTimeString(),
          model: selectedModel,
          boxes: r.num_boxes || 0,
          ms: r.inference_ms || 0,
          img: imageData ? 'uploaded' : 'random',
        }, ...prev].slice(0, 5));
      } else {
        message.error('推理失败');
      }
    } catch (e: any) {
      setInferRes({ ok: false, error: e.message });
      message.error('推理请求失败');
    }
    setLoading('');
  };

  const handleBenchmark = async () => {
    setLoading('bench');
    setBenchRes(null);
    try {
      const r = await yoloBenchmark(10, imgsz, selectedModel, selectedServer);
      setBenchRes(r);
      if (r.ok) {
        message.success(`基准测试完成：${r.fps} FPS`);
        setBenchHistory((prev) => [{
          time: new Date().toLocaleTimeString(),
          model: selectedModel,
          avgMs: r.avg_ms || 0,
          fps: r.fps || 0,
          minMs: r.min_ms || 0,
          maxMs: r.max_ms || 0,
        }, ...prev].slice(0, 5));
      }
    } catch (e: any) {
      setBenchRes({ ok: false, error: e.message });
      message.error('基准测试失败');
    }
    setLoading('');
  };

  const handleUpload = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      if (!userSelectedModel) {
        const targetModel = getTabModel(activeTab);
        if (targetModel) {
          setSelectedModel(targetModel);
          if (activeTab === 'obb') setConf(0.05);
          else if (activeTab === 'cls') setConf(0.5);
          else setConf(0.25);
        }
      }
      setImageData(dataUrl);
      const img = new Image();
      img.onload = () => setImageDims([img.width, img.height]);
      img.src = dataUrl;
      if (activeTab === 'detect') {
        autoAnalyze(dataUrl);
      }
    };
    reader.readAsDataURL(file);
    return false;
  };

  // ── 批量推理（多图上传 → 逐图检测结果 + 缺陷等级 + 抓取位姿）──
  const handleBatchUpload = (file: File) => {
    setBatchFiles((prev) => [...prev, file].slice(0, 20));
    return false;
  };

  const handleBatchInfer = async () => {
    if (batchFiles.length === 0) return;
    setLoading('batch');
    setBatchRes(null);
    try {
      const r = await yoloInferBatch(batchFiles, conf, imgsz, selectedModel, iou, 20, selectedServer);
      setBatchRes(r);
      if (r.ok) {
        message.success(`批量推理完成：${r.num_images} 张图片，共 ${r.total_boxes} 个目标`);
        loadServerRecords();
      } else {
        message.error(r.error || '批量推理失败');
      }
    } catch (e: any) {
      setBatchRes({ ok: false, error: e.message });
      message.error('批量推理请求失败');
    }
    setLoading('');
  };

  const loadServerRecords = async () => {
    try {
      const r = await fetchInferenceRecords(20);
      if (r.ok) setServerRecords(r.records || []);
    } catch { /* 忽略 */ }
  };

  React.useEffect(() => { loadServerRecords(); }, []);

  const handleBatchExport = (format: 'json' | 'csv') => {
    if (!batchRes?.ok || !batchRes.results) return;
    const rows = batchRes.results.flatMap((item) =>
      (item.boxes || []).map((b, i) => ({
        image: item.image, idx: i + 1, label: b.label, conf: b.conf, cls: b.cls,
        x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2,
        area_ratio: b.area_ratio ?? '', defect_level: b.defect_level ?? '',
        grasp_x: b.grasp?.x ?? '', grasp_y: b.grasp?.y ?? '', grasp_angle: b.grasp?.angle_deg ?? '',
        inference_ms: item.inference_ms, image_level: item.defect_level ?? '',
      })));
    let content: string;
    let mime: string;
    if (format === 'json') {
      content = JSON.stringify({ model: batchRes.model, conf: batchRes.conf, imgsz: batchRes.imgsz, avg_inference_ms: batchRes.avg_inference_ms, results: batchRes.results }, null, 2);
      mime = 'application/json';
    } else {
      const header = 'image,idx,label,conf,cls,x1,y1,x2,y2,area_ratio,defect_level,grasp_x,grasp_y,grasp_angle,inference_ms,image_level\n';
      content = header + rows.map((d) =>
        `${d.image},${d.idx},${d.label},${d.conf},${d.cls},${d.x1},${d.y1},${d.x2},${d.y2},${d.area_ratio},${d.defect_level},${d.grasp_x},${d.grasp_y},${d.grasp_angle},${d.inference_ms},${d.image_level}`).join('\n');
      mime = 'text/csv';
    }
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `yolo_batch_${Date.now()}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
    message.success(`已导出批量结果 ${format.toUpperCase()}`);
  };

  const handleServerExport = async (fmt: 'csv' | 'xlsx' | 'json') => {
    try {
      await downloadInferenceExport(fmt);
      message.success(`已导出推理记录 ${fmt.toUpperCase()}`);
    } catch {
      message.error('导出失败');
    }
  };

  const tabTaskMap: Record<string, string> = {
    detect: 'detect',
    seg: 'segment',
    pose: 'pose',
    obb: 'obb',
    cls: 'classify',
  };
  const getTabModel = (tab: string) => {
    const task = tabTaskMap[tab];
    const found = models.find((m) => m.task === task && m.source !== 'trained');
    return found?.name || '';
  };

  const handleSample = (sample: YoloSample) => {
    if (!userSelectedModel) {
      const targetModel = getTabModel(activeTab);
      if (targetModel) {
        setSelectedModel(targetModel);
        if (activeTab === 'obb') setConf(0.05);
        else if (activeTab === 'cls') setConf(0.5);
        else setConf(0.25);
      }
    }
    setImageData(sample.data_url);
    setInferRes(null);
    const img = new Image();
    img.onload = () => setImageDims([img.width, img.height]);
    img.src = sample.data_url;
    if (activeTab === 'detect') {
      autoAnalyze(sample.data_url);
    }
    message.info(`已加载示例: ${sample.name}`);
  };

  const autoAnalyze = async (dataUrl: string) => {
    setAnalyzeRes(null);
    setLoading('analyze');
    try {
      const r = await analyzeYoloImage(dataUrl);
      setAnalyzeRes(r);
      if (r.ok && r.recommended_model && !userSelectedModel) {
        setSelectedModel(r.recommended_model);
        setConf(r.recommended_conf || 0.25);
        message.success(`图片识别: ${r.type_label} → 自动切换 ${r.recommended_model}`);
      }
    } catch {
      message.warning('图片格式分析失败，使用当前模型');
    }
    setLoading('');
  };

  const isObbModel = selectedModel.toLowerCase().includes('obb');

  const handleModelChange = (model: string) => {
    setSelectedModel(model);
    setUserSelectedModel(true);
    if (model.toLowerCase().includes('obb') && conf > 0.1) {
      setConf(0.05);
      message.info('OBB 模型置信度已自动调整为 0.05');
    }
  };

  const allBoxes = inferRes?.boxes || [];
  const filteredBoxes = useMemo(() => {
    const keyword = categoryFilter.trim().toLowerCase();
    return allBoxes.filter((b) =>
      b.conf >= conf && (keyword === '' || b.label.toLowerCase().includes(keyword))
    );
  }, [allBoxes, conf, categoryFilter]);

  const classCounts = useMemo(() => {
    const counts = new Map<string, number>();
    filteredBoxes.forEach((d) => { counts.set(d.label, (counts.get(d.label) ?? 0) + 1); });
    return Array.from(counts, ([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  }, [filteredBoxes]);

  const boxColumns = [
    { title: '#', dataIndex: 'idx', key: 'idx', width: 50, render: (i: number) => i + 1 },
    { title: '类别', dataIndex: 'label', key: 'label', render: (l: string, r: any) => (
      <Space>
        <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: boxColor(r.cls), marginRight: 6 }} />
        <Tag color={boxColor(r.cls)}>{l}</Tag>
      </Space>
    )},
    { title: '置信度', dataIndex: 'conf', key: 'conf', sorter: (a: any, b: any) => a.conf - b.conf, render: (v: number) => <Text strong>{(v * 100).toFixed(1)}%</Text> },
    { title: '缺陷等级', dataIndex: 'defect_level', key: 'defect_level', width: 90,
      render: (lv: string, r: any) => <AntTooltip title={`面积占比 ${((r.area_ratio ?? 0) * 100).toFixed(1)}% · 置信度 ${(r.conf * 100).toFixed(0)}%`}>
        <Tag color={levelColor(lv)}>{lv || '—'}</Tag>
      </AntTooltip> },
    { title: '抓取位姿', key: 'grasp', width: 150, render: (_: any, r: YoloBox) => r.grasp ? (
      <Text type="secondary" style={{ fontSize: 11 }}>
        ({r.grasp.x}, {r.grasp.y}) · {r.grasp.angle_deg}°
      </Text>
    ) : <Text type="secondary">—</Text> },
    { title: '坐标', key: 'coords', render: (_: any, r: YoloBox) =>
      r.obb && r.obb.length >= 4 ? (
        <Text type="secondary" style={{ fontSize: 11 }}>
          ({r.obb[0][0]},{r.obb[0][1]})→({r.obb[1][0]},{r.obb[1][1]})→({r.obb[2][0]},{r.obb[2][1]})→({r.obb[3][0]},{r.obb[3][1]})
        </Text>
      ) : (
        <Text type="secondary" style={{ fontSize: 12 }}>{r.x1},{r.y1} → {r.x2},{r.y2}</Text>
      )
    },
  ];

  const confStats = useMemo(() => {
    if (filteredBoxes.length === 0) return null;
    const confs = filteredBoxes.map((b) => b.conf);
    return {
      avg: confs.reduce((a, b) => a + b, 0) / confs.length,
      min: Math.min(...confs),
      max: Math.max(...confs),
      high: confs.filter((c) => c >= 0.7).length,
      mid: confs.filter((c) => c >= 0.4 && c < 0.7).length,
      low: confs.filter((c) => c < 0.4).length,
    };
  }, [filteredBoxes]);

  const [showPreview, setShowPreview] = useState(false);
  const [previewContent, setPreviewContent] = useState('');
  const [previewFormat, setPreviewFormat] = useState<'json' | 'csv'>('json');

  const handlePreview = (format: 'json' | 'csv') => {
    if (!inferRes?.ok || filteredBoxes.length === 0) return;
    const data = filteredBoxes.map((b, i) => ({
      idx: i + 1, label: b.label, conf: b.conf, cls: b.cls,
      x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2,
      obb: b.obb || null,
    }));
    let content: string;
    if (format === 'json') {
      content = JSON.stringify({ model: selectedModel, conf, iou, imgsz, inference_ms: inferRes.inference_ms, boxes: data }, null, 2);
    } else {
      const header = 'idx,label,conf,cls,x1,y1,x2,y2\n';
      content = header + data.map((d) => `${d.idx},${d.label},${d.conf},${d.cls},${d.x1},${d.y1},${d.x2},${d.y2}`).join('\n');
    }
    setPreviewContent(content);
    setPreviewFormat(format);
    setShowPreview(true);
  };

  const handleExport = (format: 'json' | 'csv') => {
    if (!inferRes?.ok || filteredBoxes.length === 0) return;
    const data = filteredBoxes.map((b, i) => ({
      idx: i + 1, label: b.label, conf: b.conf, cls: b.cls,
      x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2,
      obb: b.obb || null,
    }));
    let content: string;
    let mime: string;
    if (format === 'json') {
      content = JSON.stringify({ model: selectedModel, conf, iou, imgsz, inference_ms: inferRes.inference_ms, boxes: data }, null, 2);
      mime = 'application/json';
    } else {
      const header = 'idx,label,conf,cls,x1,y1,x2,y2\n';
      content = header + data.map((d) => `${d.idx},${d.label},${d.conf},${d.cls},${d.x1},${d.y1},${d.x2},${d.y2}`).join('\n');
      mime = 'text/csv';
    }
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `yolo_result_${Date.now()}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
    message.success(`已导出 ${format.toUpperCase()} 文件`);
  };

  const handlePreset = (preset: YoloPreset) => {
    setConf(preset.conf);
    setIou(preset.iou);
    setImgsz(preset.imgsz);
    message.info(`已应用预设: ${preset.label}`);
  };

  const displayImg = imageData || '';
  const inferW = inferRes?.image_size?.[0] || imgsz;
  const inferH = inferRes?.image_size?.[1] || imgsz;
  const strokeWidth = boxLineWidth > 0 ? boxLineWidth : (imageDims[0] ? Math.max(2, imageDims[0] / 400) : 2);
  const labelFontSize = imageDims[0] ? Math.max(14, imageDims[0] / 45) : 14;

  const selectedModelInfo = models.find((m) => m.path === selectedModel || m.name === selectedModel);
  const selectedModelLabel = selectedModelInfo?.name || selectedModel;

  return (
    <div style={{ padding: '0 4px' }}>
      <Card title={<Space><EyeOutlined /> YOLO 目标检测 — 国产算力推理</Space>} style={{ marginBottom: 16 }}>
        <Row gutter={16} align="middle">
          <Col xs={24} sm={8} md={5}>
            <Text type="secondary">模型选择</Text>
            <Select
              style={{ width: '100%', marginTop: 4 }} value={selectedModel} onChange={handleModelChange}
              showSearch
              filterOption={(input, option) => (option?.label as string)?.toLowerCase().includes(input.toLowerCase())}
              options={[
                ...(models.filter((m) => m.task === 'detect' && m.source !== 'trained').length > 0 ? [{
                  label: '🎯 目标检测',
                  options: models
                    .filter((m) => m.task === 'detect' && m.source !== 'trained')
                    .map((m) => ({ value: m.name, label: `${m.name} (${m.size_mb}MB)` })),
                }] : []),
                ...(models.filter((m) => m.task === 'segment' && m.source !== 'trained').length > 0 ? [{
                  label: '✂️ 实例分割',
                  options: models
                    .filter((m) => m.task === 'segment' && m.source !== 'trained')
                    .map((m) => ({ value: m.name, label: `${m.name} (${m.size_mb}MB)` })),
                }] : []),
                ...(models.filter((m) => m.task === 'pose' && m.source !== 'trained').length > 0 ? [{
                  label: '🧍 姿态估计',
                  options: models
                    .filter((m) => m.task === 'pose' && m.source !== 'trained')
                    .map((m) => ({ value: m.name, label: `${m.name} (${m.size_mb}MB)` })),
                }] : []),
                ...(models.filter((m) => m.task === 'obb' && m.source !== 'trained').length > 0 ? [{
                  label: '🔄 OBB旋转检测',
                  options: models
                    .filter((m) => m.task === 'obb' && m.source !== 'trained')
                    .map((m) => ({ value: m.name, label: `${m.name} (${m.size_mb}MB)` })),
                }] : []),
                ...(models.filter((m) => m.task === 'classify' && m.source !== 'trained').length > 0 ? [{
                  label: '📊 图像分类',
                  options: models
                    .filter((m) => m.task === 'classify' && m.source !== 'trained')
                    .map((m) => ({ value: m.name, label: `${m.name} (${m.size_mb}MB)` })),
                }] : []),
                ...(models.filter((m) => m.source === 'trained').length > 0 ? [{
                  label: '🏆 已训练模型',
                  options: models
                    .filter((m) => m.source === 'trained')
                    .map((m) => ({ value: m.path, label: `${m.name} (${m.size_mb}MB)` })),
                }] : []),
              ]}
            />
          </Col>
          <Col xs={12} sm={6} md={4}>
            <Text type="secondary">检测阈值: {(conf * 100).toFixed(0)}%</Text>
            <Slider min={0.05} max={0.95} step={0.05} value={conf} onChange={setConf}
              marks={{ 0.25: '0.25', 0.5: '0.5', 0.75: '0.75' }} />
          </Col>
          <Col xs={12} sm={6} md={4}>
            <Text type="secondary">IoU: {iou.toFixed(2)}</Text>
            <Slider min={0.1} max={0.9} step={0.05} value={iou} onChange={setIou} />
          </Col>
          <Col xs={12} sm={6} md={2}>
            <Text type="secondary">推理尺寸</Text>
            <InputNumber value={imgsz} onChange={(v) => setImgsz(v || 640)}
              min={320} max={1280} step={32} style={{ width: '100%', marginTop: 4 }} />
          </Col>
          <Col xs={24} sm={6} md={4}>
            <Text type="secondary">类别过滤</Text>
            <Input style={{ marginTop: 4 }} placeholder="如 person" allowClear
              value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} />
          </Col>
          <Col xs={12} sm={6} md={6}>
            <Text type="secondary">设备调用方式</Text>
            <Select
              style={{ width: '100%', marginTop: 4 }}
              value={selectedServer}
              onChange={setSelectedServer}
              options={[
                { value: '', label: '直连本机国产算力（无网络开销）' },
                ...servers.map((s: any) => ({ value: String(s.id), label: `SSH远程调用: ${s.name} (${s.host})` })),
              ]}
            />
            {servers.length === 0 && (
              <Button size="small" type="link" style={{ padding: 0, marginTop: 2, fontSize: 11 }}
                onClick={() => navigate('/servers')}>+ 添加远程设备服务器</Button>
            )}
          </Col>
          <Col xs={24} sm={6} md={4}>
            <Space style={{ marginTop: 22 }} wrap>
              <Button type="primary" icon={loading === 'infer' ? <ReloadOutlined /> : <EyeOutlined />}
                loading={loading === 'infer'} onClick={handleInfer}>开始推理</Button>
              <Button icon={loading === 'bench' ? <ReloadOutlined /> : <ThunderboltOutlined />}
                loading={loading === 'bench'} onClick={handleBenchmark}>基准</Button>
            </Space>
          </Col>
        </Row>
        <Space style={{ marginTop: 8 }} wrap>
          <Text type="secondary"><SettingOutlined /> 预设:</Text>
          {presets.map((p) => (
            <Button key={p.label} size="small" onClick={() => handlePreset(p)}>{p.label}</Button>
          ))}
          <Divider type="vertical" />
          <AntTooltip title="检测框线宽 (0=自适应)">
            <Text type="secondary">线宽:</Text>
            <InputNumber size="small" min={0} max={10} value={boxLineWidth} onChange={(v) => setBoxLineWidth(v || 0)} style={{ width: 60, marginLeft: 4 }} />
          </AntTooltip>
          <AntTooltip title="显示/隐藏标签">
            <Button size="small" type={showLabels ? 'primary' : 'default'} onClick={() => setShowLabels(!showLabels)}>标签</Button>
          </AntTooltip>
          <AntTooltip title="显示/隐藏抓取点位（分拣/抓取场景：中心点 + 旋转角）">
            <Button size="small" type={showGrasp ? 'primary' : 'default'} onClick={() => setShowGrasp(!showGrasp)}>抓取点</Button>
          </AntTooltip>
        </Space>
        <Divider style={{ margin: '12px 0' }} />
        <Row gutter={16}>
          <Col xs={24} md={19}>
            {samples.length > 0 && (
              <div>
                <Text type="secondary"><PictureOutlined /> 示例图片（按视觉任务分类，点击测试）</Text>
                <Tabs
                  activeKey={activeTab}
                  onChange={(k) => {
                    setActiveTab(k);
                    const targetModel = getTabModel(k);
                    if (targetModel) {
                      setSelectedModel(targetModel);
                      if (k === 'obb') setConf(0.05);
                      else if (k === 'cls') setConf(0.5);
                      else setConf(0.25);
                    }
                  }}
                  style={{ marginTop: 8 }}
                  items={[
                    { key: 'detect', label: '🎯 目标检测', children: (
                      <Space wrap align="start">
                        {samples.filter((s) => ['detect_1.jpg', 'detect_2.jpg', 'detect_3.jpg', 'detect_4.jpg', 'detect_5.jpg', 'detect_6.jpg', 'bus.jpg'].includes(s.name)).map((s) => (
                          <div key={s.name} onClick={() => handleSample(s)} style={{ cursor: 'pointer', display: 'inline-block', textAlign: 'center', border: '2px solid #e8e8e8', borderRadius: 8, padding: 4, transition: 'border-color 0.2s', width: 150 }} onMouseEnter={(e) => { e.currentTarget.style.borderColor = '#1677ff'; }} onMouseLeave={(e) => { e.currentTarget.style.borderColor = '#e8e8e8'; }}>
                            <AntImage src={s.data_url} width={130} height={98} style={{ objectFit: 'cover', borderRadius: 4 }} preview={false} />
                            <div style={{ fontSize: 13, marginTop: 4, color: '#666' }}>{s.name}</div>
                          </div>
                        ))}
                      </Space>
                    )},
                    { key: 'seg', label: '✂️ 实例分割', children: (
                      <Space wrap align="start">
                        {samples.filter((s) => ['seg_1.jpg', 'seg_2.jpg', 'seg_3.jpg', 'seg_4.jpg', 'seg_5.jpg', 'seg_6.jpg'].includes(s.name)).map((s) => (
                          <div key={s.name} onClick={() => handleSample(s)} style={{ cursor: 'pointer', display: 'inline-block', textAlign: 'center', border: '2px solid #e8e8e8', borderRadius: 8, padding: 4, transition: 'border-color 0.2s', width: 150 }} onMouseEnter={(e) => { e.currentTarget.style.borderColor = '#1677ff'; }} onMouseLeave={(e) => { e.currentTarget.style.borderColor = '#e8e8e8'; }}>
                            <AntImage src={s.data_url} width={130} height={98} style={{ objectFit: 'cover', borderRadius: 4 }} preview={false} />
                            <div style={{ fontSize: 13, marginTop: 4, color: '#666' }}>{s.name}</div>
                          </div>
                        ))}
                      </Space>
                    )},
                    { key: 'pose', label: '🧍 姿态估计', children: (
                      <Space wrap align="start">
                        {samples.filter((s) => ['pose_1.jpg', 'pose_2.jpg', 'pose_3.jpg', 'pose_4.jpg', 'pose_5.jpg', 'pose_6.jpg', 'zidane.jpg'].includes(s.name)).map((s) => (
                          <div key={s.name} onClick={() => handleSample(s)} style={{ cursor: 'pointer', display: 'inline-block', textAlign: 'center', border: '2px solid #e8e8e8', borderRadius: 8, padding: 4, transition: 'border-color 0.2s', width: 150 }} onMouseEnter={(e) => { e.currentTarget.style.borderColor = '#1677ff'; }} onMouseLeave={(e) => { e.currentTarget.style.borderColor = '#e8e8e8'; }}>
                            <AntImage src={s.data_url} width={130} height={98} style={{ objectFit: 'cover', borderRadius: 4 }} preview={false} />
                            <div style={{ fontSize: 13, marginTop: 4, color: '#666' }}>{s.name}</div>
                          </div>
                        ))}
                      </Space>
                    )},
                    { key: 'obb', label: '🔄 OBB旋转检测', children: (
                      <Space wrap align="start">
                        {samples.filter((s) => ['obb_1.jpg', 'obb_2.jpg', 'obb_3.jpg', 'obb_4.jpg', 'obb_5.jpg', 'obb_6.jpg'].includes(s.name)).map((s) => (
                          <div key={s.name} onClick={() => handleSample(s)} style={{ cursor: 'pointer', display: 'inline-block', textAlign: 'center', border: '2px solid #e8e8e8', borderRadius: 8, padding: 4, transition: 'border-color 0.2s', width: 150 }} onMouseEnter={(e) => { e.currentTarget.style.borderColor = '#1677ff'; }} onMouseLeave={(e) => { e.currentTarget.style.borderColor = '#e8e8e8'; }}>
                            <AntImage src={s.data_url} width={130} height={98} style={{ objectFit: 'cover', borderRadius: 4 }} preview={false} />
                            <div style={{ fontSize: 13, marginTop: 4, color: '#666' }}>{s.name}</div>
                          </div>
                        ))}
                      </Space>
                    )},
                    { key: 'cls', label: '📊 图像分类', children: (
                      <Space wrap align="start">
                        {samples.filter((s) => ['cls_1.jpg', 'cls_2.jpg', 'cls_3.jpg', 'cls_4.jpg', 'cls_5.jpg', 'cls_6.jpg'].includes(s.name)).map((s) => (
                          <div key={s.name} onClick={() => handleSample(s)} style={{ cursor: 'pointer', display: 'inline-block', textAlign: 'center', border: '2px solid #e8e8e8', borderRadius: 8, padding: 4, transition: 'border-color 0.2s', width: 150 }} onMouseEnter={(e) => { e.currentTarget.style.borderColor = '#1677ff'; }} onMouseLeave={(e) => { e.currentTarget.style.borderColor = '#e8e8e8'; }}>
                            <AntImage src={s.data_url} width={130} height={98} style={{ objectFit: 'cover', borderRadius: 4 }} preview={false} />
                            <div style={{ fontSize: 13, marginTop: 4, color: '#666' }}>{s.name}</div>
                          </div>
                        ))}
                      </Space>
                    )},
                  ]}
                />
                <Alert type="info" showIcon banner
                  message={isObbModel
                    ? 'OBB 旋转框模型：DOTA 15 类航拍检测（plane/ship/vehicle/helicopter 等）。置信度建议 0.05，请上传航拍俯视图或使用示例图片测试。'
                    : '选择模型后点击示例图片或上传自己的图片进行推理。不同任务类型需要选择对应的模型。'}
                  style={{ marginTop: 8 }}
                />
              </div>
            )}
          </Col>
          <Col xs={24} md={5}>
            <Upload.Dragger accept="image/*" showUploadList={false} beforeUpload={handleUpload}
              style={{ padding: 8, minHeight: 280, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
              <p className="ant-upload-drag-icon"><InboxOutlined /></p>
              <p className="ant-upload-text">点击或拖拽图片到此处上传</p>
              <p className="ant-upload-hint">支持 JPG / PNG 格式 · 不上传则使用随机图片</p>
            </Upload.Dragger>
          </Col>
        </Row>
      </Card>

      {analyzeRes && analyzeRes.ok && (
        <Card
          title={<Space><ScanOutlined /> 图片格式自动识别</Space>}
          size="small" style={{ marginBottom: 16 }}
        >
          <Row gutter={16} align="middle">
            <Col xs={24} sm={6} md={4}>
              <Statistic title="识别类型" value={analyzeRes.type_label || ''}
                prefix={<PictureOutlined />} valueStyle={{ color: '#1677ff', fontSize: 16 }} />
            </Col>
            <Col xs={24} sm={6} md={4}>
              <Statistic title="识别可信度" value={(analyzeRes.score || 0) * 100} suffix="%" precision={0}
                valueStyle={{ color: '#52c41a' }} />
            </Col>
            <Col xs={24} sm={6} md={4}>
              <Statistic title="推荐检测阈值" value={((analyzeRes as any).recommended_conf || 0.25) * 100} suffix="%" precision={0}
                valueStyle={{ color: '#1677ff' }} />
            </Col>
            <Col xs={24} sm={12} md={8}>
              <Space direction="vertical" size="small">
                <Text strong>推荐模型: </Text>
                <Tag color="blue">{analyzeRes.recommended_model}</Tag>
                <Text type="secondary" style={{ fontSize: 12 }}>{analyzeRes.model_desc}</Text>
              </Space>
            </Col>
            <Col xs={24} sm={12} md={8}>
              <Space direction="vertical" size="small">
                <Text strong>识别依据:</Text>
                {analyzeRes.reasons?.map((r, i) => (
                  <Text key={i} type="secondary" style={{ fontSize: 12, display: 'block' }}>· {r}</Text>
                ))}
              </Space>
            </Col>
          </Row>
          {analyzeRes.features && (
            <Divider style={{ margin: '8px 0' }} />
          )}
          {analyzeRes.features && (
            <Space wrap size="small">
              {Object.entries(analyzeRes.features).map(([k, v]) => (
                <Tag key={k} style={{ fontSize: 11 }}>{k}: {v}</Tag>
              ))}
            </Space>
          )}
        </Card>
      )}

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={14}>
          <Card title="检测可视化" size="small" style={{ minHeight: 400 }}>
            <div style={{ position: 'relative', textAlign: 'center', minHeight: 300 }}>
              {loading === 'infer' ? (
                <div style={{ paddingTop: 120 }}><ReloadOutlined spin style={{ fontSize: 32 }} /><p>推理中...</p></div>
              ) : displayImg ? (
                <div style={{ position: 'relative', display: 'inline-block' }}>
                  <img src={displayImg} alt="detect" style={{ maxWidth: '100%', maxHeight: 400 }} />
                  <svg style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
                    viewBox={`0 0 ${imageDims[0]} ${imageDims[1]}`} preserveAspectRatio="xMidYMid meet">
                    {filteredBoxes.map((b, i) => {
                      const scaleX = imageDims[0] / inferW;
                      const scaleY = imageDims[1] / inferH;
                      const color = boxColor(b.cls);
                      const obbPoints = b.obb && b.obb.length >= 4
                        ? b.obb.map((pt) => `${pt[0] * scaleX},${pt[1] * scaleY}`).join(' ')
                        : null;
                      const labelX = b.obb && b.obb.length >= 4
                        ? Math.min(...b.obb.map((pt) => pt[0])) * scaleX + strokeWidth
                        : b.x1 * scaleX + strokeWidth;
                      const labelY = b.obb && b.obb.length >= 4
                        ? Math.min(...b.obb.map((pt) => pt[1])) * scaleY - strokeWidth * 2
                        : b.y1 * scaleY - strokeWidth * 2;
                      return (
                        <g key={i}>
                          {obbPoints ? (
                            <polygon
                              points={obbPoints}
                              fill="none" stroke={color} strokeWidth={strokeWidth}
                            />
                          ) : (
                            <rect
                              x={b.x1 * scaleX} y={b.y1 * scaleY}
                              width={(b.x2 - b.x1) * scaleX} height={(b.y2 - b.y1) * scaleY}
                              fill="none" stroke={color} strokeWidth={strokeWidth}
                            />
                          )}
                          {showLabels && (
                          <text
                            x={labelX} y={Math.max(labelFontSize, labelY)}
                            fill={color} stroke="#000" strokeWidth={strokeWidth / 2} paintOrder="stroke"
                            fontSize={labelFontSize} fontWeight="bold"
                          >{b.label} {(b.conf * 100).toFixed(0)}%</text>
                          )}
                        </g>
                      );
                    })}
                    {inferRes?.is_pose && inferRes?.keypoints && inferRes.keypoints.map((kp, personIdx) => {
                      const scaleX = imageDims[0] / inferW;
                      const scaleY = imageDims[1] / inferH;
                      const kptColor = COLORS[personIdx % COLORS.length];
                      const skeleton = inferRes.skeleton || [];
                      const ptRadius = Math.max(3, strokeWidth * 1.2);
                      return (
                        <g key={`pose-${personIdx}`}>
                          {skeleton.map(([a, b], si) => {
                            const pa = kp.points[a];
                            const pb = kp.points[b];
                            if (!pa || !pb) return null;
                            const ca = kp.conf[a] ?? 1;
                            const cb = kp.conf[b] ?? 1;
                            if (ca < 0.3 || cb < 0.3) return null;
                            return (
                              <line
                                key={`skel-${personIdx}-${si}`}
                                x1={pa[0] * scaleX} y1={pa[1] * scaleY}
                                x2={pb[0] * scaleX} y2={pb[1] * scaleY}
                                stroke={kptColor} strokeWidth={strokeWidth * 0.8}
                                strokeLinecap="round"
                              />
                            );
                          })}
                          {kp.points.map((pt, pi) => {
                            const c = kp.conf[pi] ?? 1;
                            if (c < 0.3) return null;
                            return (
                              <circle
                                key={`kpt-${personIdx}-${pi}`}
                                cx={pt[0] * scaleX} cy={pt[1] * scaleY}
                                r={ptRadius}
                                fill={kptColor} stroke="#fff" strokeWidth={strokeWidth * 0.4}
                              />
                            );
                          })}
                        </g>
                      );
                    })}
                    {inferRes?.is_seg && inferRes?.masks && inferRes.masks.map((maskPoints, mi) => {
                      const scaleX = imageDims[0] / inferW;
                      const scaleY = imageDims[1] / inferH;
                      const color = boxColor(mi);
                      if (!maskPoints || maskPoints.length < 3) return null;
                      const points = maskPoints.map((pt) => `${pt[0] * scaleX},${pt[1] * scaleY}`).join(' ');
                      return (
                        <polygon
                          key={`mask-${mi}`}
                          points={points}
                          fill={color} fillOpacity={0.35}
                          stroke={color} strokeWidth={strokeWidth * 0.5}
                        />
                      );
                    })}
                    {showGrasp && !inferRes?.is_pose && !inferRes?.is_seg && !inferRes?.is_cls && filteredBoxes.map((b, i) => {
                      if (!b.grasp) return null;
                      const scaleX = imageDims[0] / inferW;
                      const scaleY = imageDims[1] / inferH;
                      const gx = b.grasp.x * scaleX;
                      const gy = b.grasp.y * scaleY;
                      const r = Math.max(6, strokeWidth * 2.5);
                      const angleRad = (b.grasp.angle_deg * Math.PI) / 180;
                      const len = Math.max(r * 1.6, Math.min(b.grasp.w, b.grasp.h) * scaleX * 0.5);
                      return (
                        <g key={`grasp-${i}`}>
                          <circle cx={gx} cy={gy} r={r} fill="none" stroke="#13c2c2" strokeWidth={strokeWidth * 0.9} />
                          <line x1={gx - r * 1.4} y1={gy} x2={gx + r * 1.4} y2={gy} stroke="#13c2c2" strokeWidth={strokeWidth * 0.7} />
                          <line x1={gx} y1={gy - r * 1.4} x2={gx} y2={gy + r * 1.4} stroke="#13c2c2" strokeWidth={strokeWidth * 0.7} />
                          <line x1={gx} y1={gy} x2={gx + Math.cos(angleRad) * len} y2={gy + Math.sin(angleRad) * len}
                            stroke="#eb2f96" strokeWidth={strokeWidth * 0.9} strokeLinecap="round" />
                          {showLabels && (
                            <text x={gx + r + 2} y={gy - r - 2} fill="#13c2c2" stroke="#000" strokeWidth={strokeWidth / 3}
                              paintOrder="stroke" fontSize={labelFontSize * 0.8} fontWeight="bold">
                              G({b.grasp.x},{b.grasp.y},{b.grasp.angle_deg}°)
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                </div>
              ) : (
                <Empty description="点击「开始推理」使用随机图片测试，或上传图片" style={{ paddingTop: 80 }} />
              )}
            </div>
          </Card>
        </Col>

        <Col xs={24} lg={10}>
          <Card title="推理结果" size="small" style={{ minHeight: 400 }}>
            {inferRes === null ? (
              <Empty description="尚未执行推理" style={{ paddingTop: 80 }} />
            ) : inferRes.ok ? (
              <Space direction="vertical" style={{ width: '100%' }} size="middle">
                <Row gutter={16}>
                  <Col span={6}>
                    <Statistic title="推理耗时" value={inferRes.inference_ms || 0} suffix="ms"
                      prefix={<ClockCircleOutlined />} valueStyle={{ color: '#1677ff' }} />
                  </Col>
                  <Col span={6}>
                    <Statistic title="检测目标" value={filteredBoxes.length}
                      prefix={<CheckCircleOutlined />} />
                  </Col>
                  <Col span={6}>
                    <Statistic title="原始检测" value={inferRes.num_boxes || 0} />
                  </Col>
                  <Col span={6}>
                    <Statistic title="设备" value={inferRes.device || 'npu:0'} />
                  </Col>
                </Row>
                {inferRes.model && (
                  <Space wrap>
                    <Tag color="blue">模型: {selectedModelLabel}</Tag>
                    {selectedModelLabel !== inferRes.model && <Tag color="cyan">文件: {inferRes.model}</Tag>}
                    <Tag color={selectedServer ? 'geekblue' : 'green'}>
                      {selectedServer
                        ? `SSH远程: ${servers.find((s: any) => String(s.id) === selectedServer)?.name || selectedServer} (${servers.find((s: any) => String(s.id) === selectedServer)?.host || ''})`
                        : '直连本机国产算力'}
                    </Tag>
                    <Tag color="purple">尺寸: {inferRes.image_size?.join('×')}</Tag>
                    {inferRes.defect_level && (
                      <AntTooltip title="按置信度与缺陷面积占比自动判定：严重(≥70% 且面积≥10%) / 中度(≥45%) / 轻度(其余) / 合格(无检出)">
                        <Tag color={levelColor(inferRes.defect_level)}>缺陷等级: {inferRes.defect_level}</Tag>
                      </AntTooltip>
                    )}
                    {inferRes.is_obb && <Tag color="orange">OBB 旋转框</Tag>}
                    {inferRes.is_pose && <Tag color="green">姿态估计 · {inferRes.keypoints?.length || 0} 人</Tag>}
                    {inferRes.is_seg && <Tag color="cyan">实例分割 · {inferRes.masks?.length || 0} 掩码</Tag>}
                    {inferRes.is_cls && <Tag color="magenta">图像分类</Tag>}
                  </Space>
                )}
                <Divider style={{ margin: '4px 0' }} />
                {filteredBoxes.length > 0 ? (
                  <Table size="small" dataSource={filteredBoxes.map((b, i) => ({ ...b, idx: i, key: i }))}
                    columns={boxColumns} pagination={{ pageSize: 6 }} scroll={{ y: 160 }} />
                ) : inferRes.is_cls ? (
                  <Text type="secondary">图像分类任务，结果见下方分类卡片</Text>
                ) : (
                  <Text type="secondary">未检测到目标（置信度阈值过高或无匹配类别）</Text>
                )}
                {inferRes.is_cls && inferRes.classify && (
                  <Card size="small" title="分类结果" style={{ marginTop: 4 }}>
                    <Row gutter={8}>
                      <Col span={10}>
                        <Statistic title="Top1" value={inferRes.classify.top1}
                          valueStyle={{ color: '#1677ff', fontSize: 14 }}
                          suffix={`(${(inferRes.classify.top1_conf * 100).toFixed(1)}%)`} />
                      </Col>
                      <Col span={14}>
                        <Text strong>Top5:</Text>
                        <div style={{ marginTop: 4 }}>
                          {inferRes.classify.top5.map((c, i) => (
                            <Tag key={i} color={i === 0 ? 'blue' : 'default'} style={{ marginTop: 2 }}>
                              {c.label} {(c.conf * 100).toFixed(1)}%
                            </Tag>
                          ))}
                        </div>
                      </Col>
                    </Row>
                  </Card>
                )}
                {inferRes.speed && (
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    预处理: {inferRes.speed.preprocess?.toFixed(1)}ms · 
                    推理: {inferRes.speed.inference?.toFixed(1)}ms · 
                    后处理: {inferRes.speed.postprocess?.toFixed(1)}ms
                  </Text>
                )}
                {filteredBoxes.length > 0 && (
                  <Space wrap>
                    <Button size="small" icon={<FileTextOutlined />} onClick={() => handlePreview('json')}>查看 JSON</Button>
                    <Button size="small" icon={<FileTextOutlined />} onClick={() => handlePreview('csv')}>查看 CSV</Button>
                    <Button size="small" icon={<DownloadOutlined />} onClick={() => handleExport('json')}>导出 JSON</Button>
                    <Button size="small" icon={<DownloadOutlined />} onClick={() => handleExport('csv')}>导出 CSV</Button>
                  </Space>
                )}
                {confStats && (
                  <Card size="small" title="置信度分布" style={{ marginTop: 4 }}>
                    <Row gutter={8}>
                      <Col span={8}><Statistic title="平均" value={(confStats.avg * 100).toFixed(1)} suffix="%" valueStyle={{ color: '#1677ff', fontSize: 14 }} /></Col>
                      <Col span={8}><Statistic title="最高" value={(confStats.max * 100).toFixed(1)} suffix="%" valueStyle={{ color: '#52c41a', fontSize: 14 }} /></Col>
                      <Col span={8}><Statistic title="最低" value={(confStats.min * 100).toFixed(1)} suffix="%" valueStyle={{ color: '#faad14', fontSize: 14 }} /></Col>
                    </Row>
                    <div style={{ marginTop: 8 }}>
                      <Progress percent={confStats.high / filteredBoxes.length * 100} size="small" strokeColor="#52c41a" format={() => `高(≥70%): ${confStats.high}`} />
                      <Progress percent={confStats.mid / filteredBoxes.length * 100} size="small" strokeColor="#1677ff" format={() => `中(40-70%): ${confStats.mid}`} />
                      <Progress percent={confStats.low / filteredBoxes.length * 100} size="small" strokeColor="#faad14" format={() => `低(<40%): ${confStats.low}`} />
                    </div>
                  </Card>
                )}
              </Space>
            ) : (
              <Alert type="error" showIcon message="推理失败" description={inferRes.error} />
            )}
          </Card>
        </Col>
      </Row>

      <Card title={<Space><InboxOutlined /> 批量推理 — 多图上传 · 缺陷等级 · 抓取位姿</Space>}
        size="small" style={{ marginTop: 16 }}
        extra={<Space>
          <Upload multiple accept="image/*" showUploadList={false} beforeUpload={handleBatchUpload}>
            <Button size="small" icon={<InboxOutlined />}>添加图片（{batchFiles.length}/20）</Button>
          </Upload>
          {batchFiles.length > 0 && (
            <>
              <Button size="small" onClick={() => { setBatchFiles([]); setBatchRes(null); }}>清空</Button>
              <Button size="small" type="primary" icon={<EyeOutlined />}
                loading={loading === 'batch'} disabled={batchFiles.length === 0} onClick={handleBatchInfer}>
                批量推理（{batchFiles.length} 张）
              </Button>
            </>
          )}
        </Space>}
      >
        <Row gutter={16}>
          <Col xs={24} md={8}>
            <Upload.Dragger multiple accept="image/*" showUploadList={false} beforeUpload={handleBatchUpload}
              style={{ padding: 8, minHeight: 200, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
              <p className="ant-upload-drag-icon"><InboxOutlined /></p>
              <p className="ant-upload-text">点击或拖拽多张图片到此处</p>
              <p className="ant-upload-hint">支持 JPG / PNG · 最多 20 张 · 复用当前模型与阈值（{selectedModelLabel} · conf {conf}）</p>
            </Upload.Dragger>
            {batchFiles.length > 0 && (
              <div style={{ marginTop: 8 }}>
                <Text type="secondary" style={{ fontSize: 12 }}>待推理图片：</Text>
                <Space wrap size={4} style={{ marginTop: 4 }}>
                  {batchFiles.map((f, i) => (
                    <Tag key={i} closable onClose={() => setBatchFiles((prev) => prev.filter((_, j) => j !== i))}>
                      {f.name.length > 18 ? f.name.slice(0, 16) + '…' : f.name}
                    </Tag>
                  ))}
                </Space>
              </div>
            )}
          </Col>
          <Col xs={24} md={16}>
            {batchRes === null ? (
              <Empty description="添加多张图片后点击「批量推理」，逐图输出检测框、缺陷等级与抓取位姿" style={{ paddingTop: 40 }} />
            ) : !batchRes.ok ? (
              <Alert type="error" showIcon message="批量推理失败" description={batchRes.error} />
            ) : (
              <Space direction="vertical" style={{ width: '100%' }} size="small">
                <Row gutter={16}>
                  <Col span={6}><Statistic title="图片数" value={batchRes.num_images || 0} /></Col>
                  <Col span={6}><Statistic title="检出目标" value={batchRes.total_boxes || 0} valueStyle={{ color: '#1677ff' }} /></Col>
                  <Col span={6}><Statistic title="平均耗时" value={batchRes.avg_inference_ms || 0} suffix="ms" /></Col>
                  <Col span={6}><Statistic title="设备" value={batchRes.device || ''} valueStyle={{ fontSize: 14 }} /></Col>
                </Row>
                <Table size="small"
                  dataSource={(batchRes.results || []).map((r, i) => ({ ...r, key: i }))}
                  pagination={{ pageSize: 5 }}
                  scroll={{ x: 700 }}
                  columns={[
                    { title: '可视化', key: 'vis', width: 130, render: (_: any, r: any) => r.vis_data_url
                      ? <AntImage src={r.vis_data_url} width={110} height={82} style={{ objectFit: 'cover', borderRadius: 4 }} />
                      : <Text type="secondary">—</Text> },
                    { title: '图片', dataIndex: 'image', key: 'image', ellipsis: true },
                    { title: '目标数', dataIndex: 'num_boxes', key: 'num_boxes', width: 80,
                      render: (n: number) => <Tag color={n > 0 ? 'green' : 'default'}>{n}</Tag> },
                    { title: '缺陷等级', dataIndex: 'defect_level', key: 'defect_level', width: 95,
                      render: (lv: string) => <Tag color={levelColor(lv)}>{lv || '—'}</Tag> },
                    { title: '耗时', dataIndex: 'inference_ms', key: 'inference_ms', width: 85,
                      render: (ms: number) => <Text style={{ color: '#1677ff' }}>{ms}ms</Text> },
                    { title: '抓取点位', key: 'grasps', width: 150, render: (_: any, r: any) => {
                      const gs = (r.boxes || []).map((b: any) => b.grasp).filter(Boolean).slice(0, 2);
                      return gs.length > 0
                        ? <Text type="secondary" style={{ fontSize: 11 }}>{gs.map((g: any) => `(${g.x},${g.y}) ${g.angle_deg}°`).join(' · ')}</Text>
                        : <Text type="secondary">—</Text>;
                    } },
                  ]}
                  expandable={{
                    expandedRowRender: (r: any) => (
                      <Table size="small" pagination={false} dataSource={(r.boxes || []).map((b: any, i: number) => ({ ...b, idx: i, key: i }))}
                        columns={boxColumns} />
                    ),
                  }}
                />
                <Space wrap>
                  <Button size="small" icon={<DownloadOutlined />} onClick={() => handleBatchExport('json')}>导出批量 JSON</Button>
                  <Button size="small" icon={<DownloadOutlined />} onClick={() => handleBatchExport('csv')}>导出批量 CSV</Button>
                  <AntTooltip title="导出平台内全部推理记录（含单张与批量，服务端生成）">
                    <Button size="small" icon={<FileTextOutlined />} onClick={() => handleServerExport('xlsx')}>导出记录 Excel</Button>
                  </AntTooltip>
                </Space>
              </Space>
            )}
          </Col>
        </Row>
      </Card>

      {inferRes?.ok && filteredBoxes.length > 0 && (
        <Card title="类别统计" size="small" style={{ marginTop: 16 }}>
          <Row gutter={16}>
            <Col xs={24} lg={14}>
              <div style={{ width: '100%', height: 240 }}>
                <ResponsiveContainer>
                  <BarChart data={classCounts} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="name" fontSize={12} />
                    <YAxis allowDecimals={false} fontSize={12} />
                    <Tooltip />
                    <Bar dataKey="count" name="数量" fill="#1677ff" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Col>
            <Col xs={24} lg={10}>
              <div style={{ width: '100%', height: 240 }}>
                <ResponsiveContainer>
                  <PieChart>
                    <Pie data={classCounts} dataKey="count" nameKey="name" cx="50%" cy="50%" outerRadius={80} label={(e: any) => e.name}>
                      {classCounts.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                    </Pie>
                    <Tooltip />
                    <Legend fontSize={11} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </Col>
          </Row>
        </Card>
      )}

      {benchRes !== null && (
        <Card title={<Space><ThunderboltOutlined /> 性能基准</Space>} size="small" style={{ marginTop: 16 }}>
          {benchRes.ok ? (
            <Row gutter={16}>
              <Col xs={12} sm={6}>
                <Statistic title="平均耗时" value={benchRes.avg_ms || 0} suffix="ms" valueStyle={{ color: '#1677ff' }} />
              </Col>
              <Col xs={12} sm={6}>
                <Statistic title="FPS" value={benchRes.fps || 0} suffix="帧/秒" valueStyle={{ color: '#52c41a' }} />
              </Col>
              <Col xs={12} sm={6}>
                <Statistic title="最小耗时" value={benchRes.min_ms || 0} suffix="ms" />
              </Col>
              <Col xs={12} sm={6}>
                <Statistic title="最大耗时" value={benchRes.max_ms || 0} suffix="ms" />
              </Col>
            </Row>
          ) : (
            <Text type="danger">基准测试失败: {benchRes.error}</Text>
          )}
        </Card>
      )}

      {(inferHistory.length > 0 || benchHistory.length > 0 || serverRecords.length > 0) && (
        <Card title={<Space><HistoryOutlined /> 历史记录</Space>} size="small" style={{ marginTop: 16 }}
          extra={<Space>
            <Button size="small" icon={<ReloadOutlined />} onClick={loadServerRecords}>刷新记录</Button>
            <Button size="small" icon={<DownloadOutlined />} onClick={() => handleServerExport('csv')}>导出 CSV</Button>
            <Button size="small" icon={<DownloadOutlined />} onClick={() => handleServerExport('xlsx')}>导出 Excel</Button>
            <Button size="small" icon={<DownloadOutlined />} onClick={() => handleServerExport('json')}>导出 JSON</Button>
          </Space>}
        >
          <Tabs
            items={[
              {
                key: 'infer',
                label: `推理历史 (${inferHistory.length})`,
                children: inferHistory.length > 0 ? (
                  <Table size="small" pagination={false} dataSource={inferHistory.map((h, i) => ({ ...h, key: i }))}
                    columns={[
                      { title: '时间', dataIndex: 'time', key: 'time', width: 100 },
                      { title: '模型', dataIndex: 'model', key: 'model', render: (m: string) => <Tag color="blue">{m}</Tag> },
                      { title: '目标数', dataIndex: 'boxes', key: 'boxes', render: (n: number) => <Tag color={n > 0 ? 'green' : 'default'}>{n}</Tag> },
                      { title: '耗时', dataIndex: 'ms', key: 'ms', render: (ms: number) => <Text style={{ color: '#1677ff' }}>{ms}ms</Text> },
                      { title: '图片来源', dataIndex: 'img', key: 'img', render: (s: string) => <Tag>{s}</Tag> },
                    ]}
                  />
                ) : <Empty description="暂无推理历史" />,
              },
              {
                key: 'bench',
                label: `基准历史 (${benchHistory.length})`,
                children: benchHistory.length > 0 ? (
                  <Table size="small" pagination={false} dataSource={benchHistory.map((h, i) => ({ ...h, key: i }))}
                    columns={[
                      { title: '时间', dataIndex: 'time', key: 'time', width: 100 },
                      { title: '模型', dataIndex: 'model', key: 'model', render: (m: string) => <Tag color="purple">{m}</Tag> },
                      { title: '平均耗时', dataIndex: 'avgMs', key: 'avgMs', render: (ms: number) => <Text style={{ color: '#722ed1' }}>{ms}ms</Text> },
                      { title: 'FPS', dataIndex: 'fps', key: 'fps', render: (f: number) => <Tag color="green">{f}</Tag> },
                      { title: '最小耗时', dataIndex: 'minMs', key: 'minMs', render: (ms: number) => <Text>{ms}ms</Text> },
                      { title: '最大耗时', dataIndex: 'maxMs', key: 'maxMs', render: (ms: number) => <Text>{ms}ms</Text> },
                    ]}
                  />
                ) : <Empty description="暂无基准历史" />,
              },
              {
                key: 'records',
                label: `推理记录 · 服务端 (${serverRecords.length})`,
                children: serverRecords.length > 0 ? (
                  <Table size="small" pagination={{ pageSize: 5 }} dataSource={serverRecords.map((r) => ({ ...r, key: r.id }))}
                    columns={[
                      { title: '时间', dataIndex: 'time', key: 'time', width: 150 },
                      { title: '图片', dataIndex: 'image_name', key: 'image_name', ellipsis: true,
                        render: (v: string) => <Text style={{ fontSize: 12 }}>{v || '—'}</Text> },
                      { title: '来源', dataIndex: 'source', key: 'source', width: 80,
                        render: (s: string) => <Tag color={s === 'batch' ? 'geekblue' : 'blue'}>{s === 'batch' ? '批量' : '单张'}</Tag> },
                      { title: '模型', dataIndex: 'model', key: 'model', ellipsis: true,
                        render: (m: string) => <Tag color="purple">{m}</Tag> },
                      { title: '目标数', dataIndex: 'num_boxes', key: 'num_boxes', width: 75,
                        render: (n: number) => <Tag color={n > 0 ? 'green' : 'default'}>{n}</Tag> },
                      { title: '缺陷等级', dataIndex: 'defect_level', key: 'defect_level', width: 90,
                        render: (lv: string) => <Tag color={levelColor(lv)}>{lv || '—'}</Tag> },
                      { title: '耗时', dataIndex: 'inference_ms', key: 'inference_ms', width: 80,
                        render: (ms: number) => <Text style={{ color: '#1677ff' }}>{ms}ms</Text> },
                    ]}
                  />
                ) : <Empty description="暂无服务端推理记录（执行单张或批量推理后自动保存）" />,
              },
            ]}
          />
        </Card>
      )}
      <Modal
        title={previewFormat === 'json' ? 'JSON 预览' : 'CSV 预览'}
        open={showPreview}
        onCancel={() => setShowPreview(false)}
        width={700}
        footer={[
          <Button key="close" onClick={() => setShowPreview(false)}>关闭</Button>,
          <Button key="download" type="primary" icon={<DownloadOutlined />} onClick={() => { handleExport(previewFormat); setShowPreview(false); }}>导出下载</Button>,
        ]}
      >
        <pre style={{ background: '#1e1e1e', color: '#d4d4d4', padding: 16, borderRadius: 6, fontSize: 12, lineHeight: 1.5, maxHeight: 500, overflow: 'auto', whiteSpace: 'pre-wrap' }}>
          {previewContent}
        </pre>
      </Modal>
    </div>
  );
};

export default YoloDemo;
