import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Card, Button, Select, Modal, Table, Row, Col, Space, message, Tag, Statistic, Empty, Slider, InputNumber, Progress, Tabs, Tooltip } from 'antd';
import { ThunderboltOutlined, ClockCircleOutlined, ReloadOutlined, PlayCircleOutlined, ExperimentOutlined, CrownOutlined, CameraOutlined } from '@ant-design/icons';

const API = (window as any).__API_BASE__ || '';

interface Box { x1: number; y1: number; x2: number; y2: number; label?: string; }
interface AiDet { bbox: number[]; corners?: number[][]; angle?: number; label: string; confidence: number; }
interface HistoryRow {
  id: number; player_name: string; image_id: string; difficulty: string;
  human_count: number; ai_count: number; matched_count: number;
  human_missed: number; ai_missed: number; avg_iou: number;
  human_time_s: number; ai_time_ms: number; efficiency_gain: number; winner: string;
  human_screenshot?: string; ai_screenshot?: string; confusion_matrix?: string;
  created_at: number;
}

export default function AnnotatePK() {
  const [datasets, setDatasets] = useState<any[]>([]);
  const [selDataset, setSelDataset] = useState<string>('');
  const [selDatasetTask, setSelDatasetTask] = useState<string>('');
  const [models, setModels] = useState<any[]>([]);
  const [selModel, setSelModel] = useState<string>('mock');
  const [images, setImages] = useState<any[]>([]);
  const [selImgId, setSelImgId] = useState<string>('');
  const [imgData, setImgData] = useState<string>('');
  const [imgSize, setImgSize] = useState({ w: 400, h: 400 });
  const [countdown, setCountdown] = useState(30);
  const [pkActive, setPkActive] = useState(false);
  const [humanBoxes, setHumanBoxes] = useState<Box[]>([]);
  const [humanLabels, setHumanLabels] = useState<string[]>([]);
  const [aiDets, setAiDets] = useState<AiDet[]>([]);
  const [aiTimeMs, setAiTimeMs] = useState(0);
  const [aiMode, setAiMode] = useState<string>('');
  const [aiDone, setAiDone] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [confThreshold, setConfThreshold] = useState(0.25);
  const [trainModalOpen, setTrainModalOpen] = useState(false);
  const [trainEpochs, setTrainEpochs] = useState(50);
  const [trainBatch, setTrainBatch] = useState(8);
  const [trainLoading, setTrainLoading] = useState(false);
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchResult, setBatchResult] = useState<any>(null);
  const [historyDetail, setHistoryDetail] = useState<HistoryRow | null>(null);

  const [labelText, setLabelText] = useState<string>('car');

  const leftCanvasRef = useRef<HTMLCanvasElement>(null);
  const rightCanvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const drawingRef = useRef(false);
  const startPtRef = useRef<{ x: number; y: number } | null>(null);
  const timerRef = useRef<any>(null);
  const humanBoxesRef = useRef<Box[]>([]);
  const humanLabelsRef = useRef<string[]>([]);
  const aiDetsRef = useRef<AiDet[]>([]);
  const aiDoneRef = useRef(false);
  const aiTimeMsRef = useRef(0);

  useEffect(() => {
    fetch(`${API}/api/annotate-pk/datasets`).then(r => r.json()).then(d => {
      if (d.ok && d.datasets.length) {
        setDatasets(d.datasets);
        const first = d.datasets.find((x: any) => x.task === 'obb') || d.datasets[0];
        setSelDataset(first.id);
        setSelDatasetTask(first.task);
      }
    });
    loadHistory();
  }, []);

  useEffect(() => {
    if (!selDataset) return;
    const ds = datasets.find(d => d.id === selDataset);
    setSelDatasetTask(ds?.task || '');
    fetch(`${API}/api/annotate-pk/models?dataset=${selDataset}`).then(r => r.json()).then(d => {
      if (d.ok) {
        setModels(d.models);
        const trained = d.models.find((m: any) => m.trained && m.type !== 'mock');
        const first = trained || d.models[0];
        if (first) setSelModel(first.id);
      }
    });
    fetch(`${API}/api/annotate-pk/images?dataset=${selDataset}`).then(r => r.json()).then(d => {
      if (d.ok) { setImages(d.images); if (d.images[0]) setSelImgId(d.images[0].id); }
    });
  }, [selDataset]);

  const loadHistory = () => {
    fetch(`${API}/api/annotate-pk/history?limit=20`).then(r => r.json()).then(d => {
      if (d.ok) setHistory(d.history);
    });
  };

  useEffect(() => {
    if (!selImgId) return;
    fetch(`${API}/api/annotate-pk/image/${selImgId}?dataset=${selDataset}`).then(r => r.json()).then(d => {
      if (d.ok) {
        setImgData(d.image);
        const img = new Image();
        img.onload = () => { imgRef.current = img; setImgSize({ w: img.width, h: img.height }); drawBoth(); };
        img.src = d.image;
      }
    });
  }, [selImgId]);

  useEffect(() => { humanBoxesRef.current = humanBoxes; }, [humanBoxes]);
  useEffect(() => { humanLabelsRef.current = humanLabels; }, [humanLabels]);
  useEffect(() => { aiDetsRef.current = aiDets; }, [aiDets]);
  useEffect(() => { aiDoneRef.current = aiDone; }, [aiDone]);
  useEffect(() => { aiTimeMsRef.current = aiTimeMs; }, [aiTimeMs]);

  const drawBoth = useCallback(() => { drawLeft(); drawRight(); }, []);

  const drawRotatedBox = (ctx: CanvasRenderingContext2D, corners: number[][], color: string, fillAlpha: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    corners.forEach((c, i) => { if (i === 0) ctx.moveTo(c[0], c[1]); else ctx.lineTo(c[0], c[1]); });
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = color.replace(')', `,${fillAlpha})`).replace('rgb', 'rgba');
    ctx.fill();
  };

  const drawLeft = useCallback((tempBox?: Box) => {
    const canvas = leftCanvasRef.current;
    if (!canvas || !imgRef.current) return;
    const ctx = canvas.getContext('2d')!;
    const cw = canvas.width, ch = canvas.height;
    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(imgRef.current, 0, 0, cw, ch);
    humanBoxes.forEach((b, idx) => {
      ctx.strokeStyle = '#1890ff';
      ctx.lineWidth = 2;
      ctx.strokeRect(b.x1, b.y1, b.x2 - b.x1, b.y2 - b.y1);
      ctx.fillStyle = 'rgba(24,144,255,0.12)';
      ctx.fillRect(b.x1, b.y1, b.x2 - b.x1, b.y2 - b.y1);
      ctx.fillStyle = '#1890ff';
      ctx.font = '12px sans-serif';
      ctx.fillText(`#${idx + 1} ${b.label || ''}`, b.x1 + 2, b.y1 + 12);
    });
    if (tempBox) {
      ctx.strokeStyle = '#1890ff';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(tempBox.x1, tempBox.y1, tempBox.x2 - tempBox.x1, tempBox.y2 - tempBox.y1);
      ctx.setLineDash([]);
    }
  }, [humanBoxes]);

  const drawRight = useCallback(() => {
    const canvas = rightCanvasRef.current;
    if (!canvas || !imgRef.current) return;
    const ctx = canvas.getContext('2d')!;
    const cw = canvas.width, ch = canvas.height;
    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(imgRef.current, 0, 0, cw, ch);
    aiDets.forEach((d) => {
      if (d.corners && d.corners.length >= 4) {
        drawRotatedBox(ctx, d.corners, 'rgb(114,46,209)', 0.12);
        const cx = d.corners.reduce((s, c) => s + c[0], 0) / d.corners.length;
        const cy = d.corners.reduce((s, c) => s + c[1], 0) / d.corners.length;
        ctx.fillStyle = '#722ed1';
        ctx.font = '11px sans-serif';
        ctx.fillText(`${d.label} ${(d.confidence * 100).toFixed(0)}%`, cx - 30, cy);
      } else {
        const [x1, y1, x2, y2] = d.bbox;
        ctx.strokeStyle = '#722ed1';
        ctx.lineWidth = 2;
        ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
        ctx.fillStyle = 'rgba(114,46,209,0.12)';
        ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
        ctx.fillStyle = '#722ed1';
        ctx.font = '11px sans-serif';
        ctx.fillText(`${d.label} ${(d.confidence * 100).toFixed(0)}%`, x1 + 2, y1 + 12);
      }
    });
  }, [aiDets]);

  useEffect(() => { drawLeft(); }, [humanBoxes, drawLeft]);
  useEffect(() => { drawRight(); }, [aiDets, drawRight]);

  const getPos = (e: React.MouseEvent) => {
    const canvas = leftCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return { x: (e.clientX - rect.left) * scaleX, y: (e.clientY - rect.top) * scaleY };
  };

  const onMouseDown = (e: React.MouseEvent) => {
    if (!pkActive) { message.warning('请先点击「开始PK」'); return; }
    drawingRef.current = true;
    startPtRef.current = getPos(e);
  };

  const onMouseMove = (e: React.MouseEvent) => {
    if (!drawingRef.current || !startPtRef.current) return;
    const p = getPos(e);
    const s = startPtRef.current;
    drawLeft({ x1: Math.min(s.x, p.x), y1: Math.min(s.y, p.y), x2: Math.max(s.x, p.x), y2: Math.max(s.y, p.y) });
  };

  const onMouseUp = (e: React.MouseEvent) => {
    if (!drawingRef.current || !startPtRef.current) return;
    const p = getPos(e);
    const s = startPtRef.current;
    const box: Box = { x1: Math.min(s.x, p.x), y1: Math.min(s.y, p.y), x2: Math.max(s.x, p.x), y2: Math.max(s.y, p.y) };
    if (box.x2 - box.x1 > 5 && box.y2 - box.y1 > 5) {
      setHumanBoxes(prev => [...prev, box]);
      setHumanLabels(prev => [...prev, labelText]);
    }
    drawingRef.current = false;
    startPtRef.current = null;
  };

  const triggerAI = async () => {
    if (!imgData) return;
    setLoading(true);
    try {
      const fd = new FormData();
      fd.append('image', imgData);
      fd.append('model_name', selModel);
      fd.append('conf_threshold', String(confThreshold));
      const resp = await fetch(`${API}/api/annotate-pk/ai-detect`, { method: 'POST', body: fd });
      const d = await resp.json();
      if (d.ok) {
        const all = d.detections;
        for (let i = 0; i < all.length; i++) {
          setTimeout(() => setAiDets(prev => [...prev, all[i]]), i * 80);
        }
        setAiTimeMs(d.inference_time_ms);
        setAiMode(d.mode);
        setAiDone(true);
        const modeLabel = d.mode === 'real' ? '真实推理' : '模拟检测';
        message.success(`AI标注完成（${modeLabel}）：${all.length}个目标，耗时${d.inference_time_ms.toFixed(0)}ms`);
      } else { message.error(`AI标注失败：${d.error}`); }
    } catch (e) { message.error('AI标注请求失败'); }
    setLoading(false);
  };

  const startPK = () => {
    if (!imgData) { message.warning('请先选择图片'); return; }
    setHumanBoxes([]); setHumanLabels([]); setAiDets([]); setAiDone(false); setAiTimeMs(0); setResult(null);
    setCountdown(30); setPkActive(true);
    message.info('PK开始！左侧拖拽鼠标画框标注目标');
    timerRef.current = setInterval(() => {
      setCountdown(prev => {
        if (prev <= 1) { clearInterval(timerRef.current); endPK(); return 0; }
        if (prev === 28 && !aiDoneRef.current) { triggerAI(); }
        return prev - 1;
      });
    }, 1000);
  };

  const canvasToBase64 = (canvas: HTMLCanvasElement | null) => {
    if (!canvas) return '';
    try { return canvas.toDataURL('image/jpeg', 0.7); } catch { return ''; }
  };

  const endPK = async () => {
    setPkActive(false);
    const human = humanBoxesRef.current.map(b => [b.x1, b.y1, b.x2, b.y2]);
    const ai = aiDetsRef.current.map(d => d.bbox);
    const aiLabels = aiDetsRef.current.map(d => d.label);
    const aiPolys = aiDetsRef.current.map(d => d.corners || null);
    const tMs = aiTimeMsRef.current;
    const humanShot = canvasToBase64(leftCanvasRef.current);
    const aiShot = canvasToBase64(rightCanvasRef.current);
    try {
      const resp = await fetch(`${API}/api/annotate-pk/compare`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          human_boxes: human, ai_boxes: ai,
          human_labels: humanLabelsRef.current, ai_labels: aiLabels,
          ai_polys: aiPolys, human_time_s: 30, ai_time_ms: tMs,
        }),
      });
      const d = await resp.json();
      if (d.ok) {
        setResult({ comparison: d.comparison, report: d.report });
        fetch(`${API}/api/annotate-pk/submit`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            player_name: '访客', image_id: selImgId,
            difficulty: images.find(x => x.id === selImgId)?.difficulty || 'easy',
            comparison: d.comparison, report: d.report,
            human_time_s: 30, ai_time_ms: tMs,
            human_screenshot: humanShot, ai_screenshot: aiShot,
          }),
        }).then(() => loadHistory());
      }
    } catch (e) { message.error('对比失败'); }
  };

  const clearBoxes = () => { setHumanBoxes([]); setHumanLabels([]); drawLeft(); };
  const undoBox = () => { setHumanBoxes(prev => prev.slice(0, -1)); setHumanLabels(prev => prev.slice(0, -1)); };

  const submitTrain = async () => {
    setTrainLoading(true);
    try {
      const resp = await fetch(`${API}/api/annotate-pk/train`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dataset: selDataset, model: selModel === 'mock' ? 'yolo26n-obb.pt' : selModel,
          epochs: trainEpochs, batch: trainBatch, model_name: `${selDataset}-finetune`,
        }),
      });
      const d = await resp.json();
      if (d.ok) {
        message.success(`训练已提交，作业ID: ${d.job_id}。训练完成后刷新模型列表即可选择。`);
        setTrainModalOpen(false);
      } else { message.error(`训练提交失败：${d.error}`); }
    } catch (e) { message.error('训练请求失败'); }
    setTrainLoading(false);
  };

  const runBatchEval = async () => {
    setBatchLoading(true);
    setBatchModalOpen(true);
    try {
      const resp = await fetch(`${API}/api/annotate-pk/batch-eval`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataset: selDataset, model_name: selModel, conf_threshold: confThreshold, max_count: 50 }),
      });
      const d = await resp.json();
      if (d.ok) { setBatchResult(d); message.success(`批量评估完成：${d.total_images}张图，共${d.total_detections}个目标`); }
      else { message.error(`批量评估失败：${d.error}`); }
    } catch (e) { message.error('批量评估请求失败'); }
    setBatchLoading(false);
  };

  const fmtTime = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  const historyCols = [
    { title: '局', dataIndex: 'id', key: 'id', width: 50 },
    { title: '图片', dataIndex: 'image_id', key: 'img', width: 120, ellipsis: true },
    { title: '你', dataIndex: 'human_count', key: 'h', width: 50 },
    { title: 'AI', dataIndex: 'ai_count', key: 'a', width: 50 },
    { title: '重合度', key: 'iou', width: 70, render: (_: any, r: HistoryRow) => `${(r.avg_iou * 100).toFixed(0)}%` },
    { title: '效率', dataIndex: 'efficiency_gain', key: 'eff', width: 60, render: (v: number) => `${v}x` },
    { title: '结果', dataIndex: 'winner', key: 'w', width: 70, render: (v: string) => <Tag color={v === 'AI' ? 'purple' : v === '人类' ? 'blue' : 'green'}>{v}</Tag> },
    { title: '操作', key: 'act', width: 70, render: (_: any, r: HistoryRow) => <Button size="small" type="link" icon={<CameraOutlined />} onClick={() => setHistoryDetail(r)}>回看</Button> },
  ];

  const confusionData = result?.comparison?.confusion_matrix
    ? Object.entries(result.comparison.confusion_matrix).flatMap(([hLabel, aMap]: [string, any]) =>
        Object.entries(aMap).map(([aLabel, count]) => ({ key: `${hLabel}-${aLabel}`, human: hLabel, ai: aLabel, count }))
      ).filter((x: any) => x.count > 0)
    : [];

  const matchedCols = [
    { title: '#', key: 'idx', width: 40, render: (_: any, __: any, i: number) => i + 1 },
    { title: '你的标签', dataIndex: 'human_label', key: 'hl', width: 90 },
    { title: 'AI标签', dataIndex: 'ai_label', key: 'al', width: 90, render: (v: string, r: any) => <Tag color={r.label_correct ? 'green' : 'red'}>{v}</Tag> },
    { title: 'IoU', dataIndex: 'iou', key: 'iou', width: 70, render: (v: number) => <Progress percent={v * 100} size="small" format={() => `${(v * 100).toFixed(0)}%`} /> },
    { title: '类别正确', dataIndex: 'label_correct', key: 'lc', width: 80, render: (v: boolean) => <Tag color={v ? 'success' : 'error'}>{v ? '正确' : '错误'}</Tag> },
  ];

  return (
    <div style={{ padding: 16 }}>
      <Card title={<Space><ThunderboltOutlined /> 人机标注PK台 {pkActive && <Tag color="red" icon={<ClockCircleOutlined />}>{fmtTime(countdown)}</Tag>}</Space>}
        extra={<Space wrap>
          <Select value={selDataset} onChange={setSelDataset} style={{ width: 220 }} placeholder="选择数据集"
            options={Object.entries(datasets.reduce<Record<string, any[]>>((acc, d) => {
              const k = d.task_cn || d.task || '其他'; (acc[k] ||= []).push(d); return acc;
            }, {})).map(([taskCn, dsList]) => ({
              label: <span style={{ fontWeight: 600 }}>{taskCn} ({dsList.length})</span>,
              options: dsList.map(d => ({ value: d.id, label: <Space size={4}><span>{d.name}</span><Tag style={{ fontSize: 10, margin: 0, padding: '0 4px' }} color={d.trained ? 'green' : 'default'}>{d.trained ? '已训练' : '未训练'}</Tag><span style={{ color: '#999', fontSize: 11 }}>{d.count}张</span></Space> })),
            }))}
            showSearch optionFilterProp="label" />
          <Select value={selModel} onChange={setSelModel} style={{ width: 200 }} placeholder="选择模型"
            options={Object.entries(models.reduce<Record<string, any[]>>((acc, m) => {
              const k = m.type_cn || m.type || '其他'; (acc[k] ||= []).push(m); return acc;
            }, {})).map(([typeCn, mList]) => ({
              label: <span style={{ fontWeight: 600 }}>{typeCn} ({mList.length})</span>,
              options: mList.map(m => ({ value: m.id, label: <Space size={4}><span>{m.name}</span>{m.type !== 'mock' && <Tag style={{ fontSize: 10, margin: 0, padding: '0 4px' }} color={m.trained ? 'green' : 'blue'}>{m.trained ? '已训练' : '预训练'}</Tag>}{m.size_kb > 0 && <span style={{ color: '#999', fontSize: 11 }}>{(m.size_kb / 1024).toFixed(1)}MB</span>}</Space> })),
            }))}
            showSearch optionFilterProp="label" />
          <Select value={selImgId} onChange={setSelImgId} style={{ width: 150 }}
            options={images.map(i => ({ value: i.id, label: `${i.name} (${i.difficulty})` }))} />
          <Tooltip title={`置信度阈值: ${confThreshold.toFixed(3)}`}>
            <div style={{ width: 120 }}>
              <Slider min={0.001} max={0.5} step={0.001} value={confThreshold} onChange={setConfThreshold}
                tooltip={{ formatter: (v: any) => Number(v).toFixed(3) }} />
            </div>
          </Tooltip>
          <Button type="primary" icon={<PlayCircleOutlined />} onClick={startPK} disabled={pkActive}>开始PK</Button>
          <Button icon={<ExperimentOutlined />} onClick={runBatchEval} loading={batchLoading}>批量评估</Button>
          <Button icon={<CrownOutlined />} onClick={() => setTrainModalOpen(true)}>训练新模型</Button>
          <Button icon={<ReloadOutlined />} onClick={loadHistory}>刷新</Button>
        </Space>}>
        <Row gutter={16}>
          <Col span={12}>
            <Card size="small" title={<span style={{ color: '#1890ff' }}>你（人工标注）</span>}
              extra={<Space>
                <Select size="small" value={labelText} onChange={setLabelText} style={{ width: 90 }}
                  options={['car', 'truck', 'bus', 'van', 'feright_car', 'person'].map(l => ({ value: l, label: l }))} />
                <Button size="small" onClick={undoBox} disabled={!pkActive || humanBoxes.length === 0}>撤销</Button>
                <Button size="small" onClick={clearBoxes} disabled={!pkActive || humanBoxes.length === 0}>清除</Button>
              </Space>}>
              <canvas ref={leftCanvasRef} width={imgSize.w} height={imgSize.h}
                style={{ width: '100%', cursor: pkActive ? 'crosshair' : 'default', border: '1px solid #d9d9d9' }}
                onMouseDown={onMouseDown} onMouseMove={onMouseMove} onMouseUp={onMouseUp} onMouseLeave={onMouseUp} />
              <div style={{ marginTop: 8, textAlign: 'center' }}>
                <Tag color="blue">已标注：{humanBoxes.length}个</Tag>
                {pkActive && <Tag color="orange">拖拽画框，标签：{labelText}</Tag>}
              </div>
            </Card>
          </Col>
          <Col span={12}>
            <Card size="small" title={<span style={{ color: '#722ed1' }}>AI（自动标注）</span>}
              extra={aiDone ? <Space><Tag color={aiMode === 'real' ? 'green' : 'orange'}>{aiMode === 'real' ? '真实推理' : '模拟'}</Tag><Tag color="purple">耗时 {aiTimeMs.toFixed(0)}ms</Tag></Space> : null}>
              <canvas ref={rightCanvasRef} width={imgSize.w} height={imgSize.h}
                style={{ width: '100%', border: '1px solid #d9d9d9' }} />
              <div style={{ marginTop: 8, textAlign: 'center' }}>
                <Tag color="purple">已标注：{aiDets.length}个</Tag>
                {loading && <Tag color="processing">AI推理中...</Tag>}
                {!aiDone && !loading && pkActive && <Tag color="default">等待AI自动标注</Tag>}
                {aiDets.some(d => d.corners) && <Tag color="cyan">OBB旋转框</Tag>}
              </div>
            </Card>
          </Col>
        </Row>
      </Card>

      <Card title="PK历史" size="small" style={{ marginTop: 16 }}>
        {history.length > 0 ? <Table dataSource={history} columns={historyCols} rowKey="id" pagination={{ pageSize: 8 }} size="small" /> : <Empty description="暂无PK记录" />}
      </Card>

      <Modal title="PK结果对比" open={!!result} onCancel={() => setResult(null)} width={800}
        footer={[<Button key="again" type="primary" onClick={() => { setResult(null); startPK(); }}>再来一局</Button>, <Button key="close" onClick={() => setResult(null)}>关闭</Button>]}>
        {result && <>
          <Row gutter={16}>
            <Col span={6}><Card size="small"><Statistic title="你标注" value={result.comparison.human_total} /></Card></Col>
            <Col span={6}><Card size="small"><Statistic title="AI标注" value={result.comparison.ai_total} valueStyle={{ color: '#722ed1' }} /></Card></Col>
            <Col span={6}><Card size="small"><Statistic title="匹配数" value={result.comparison.matched_count} valueStyle={{ color: '#52c41a' }} /></Card></Col>
            <Col span={6}><Card size="small"><Statistic title="平均IoU" value={`${(result.comparison.avg_iou * 100).toFixed(1)}%`} /></Card></Col>
          </Row>
          <Tabs style={{ marginTop: 12 }} items={[
            { key: 'overview', label: '总览', children: <>
              <Row gutter={16}>
                <Col span={6}><Statistic title="AI效率" value={`${result.report.time_ratio}x`} valueStyle={{ color: '#722ed1' }} /></Col>
                <Col span={6}><Statistic title="AI召回率" value={`${result.report.ai_recall}%`} /></Col>
                <Col span={6}><Statistic title="你的召回率" value={`${result.report.human_recall}%`} /></Col>
                <Col span={6}><Statistic title="类别准确率" value={`${(result.comparison.label_accuracy * 100).toFixed(1)}%`} /></Col>
              </Row>
              <div style={{ marginTop: 12, textAlign: 'center', padding: 12, background: '#f6ffed', borderRadius: 8 }}>
                <ThunderboltOutlined style={{ color: '#52c41a', fontSize: 20 }} />
                <span style={{ fontSize: 16, marginLeft: 8 }}>结论：AI辅助可提升 <b style={{ color: '#722ed1' }}>{result.report.efficiency_gain}倍</b> 效率，<Tag color={result.report.winner === 'AI' ? 'purple' : 'green'}>{result.report.winner}</Tag></span>
              </div>
            </> },
            { key: 'matched', label: `逐框对比 (${result.comparison.matched_count})`, children: <Table dataSource={result.comparison.matched} columns={matchedCols} rowKey="ai_idx" size="small" pagination={{ pageSize: 6 }} /> },
            { key: 'confusion', label: '混淆矩阵', children: confusionData.length > 0 ? <Table dataSource={confusionData} columns={[
              { title: '你的标签', dataIndex: 'human', key: 'h' }, { title: 'AI标签', dataIndex: 'ai', key: 'a', render: (v: string, r: any) => <Tag color={r.human === r.ai ? 'success' : 'error'}>{v}</Tag> }, { title: '数量', dataIndex: 'count', key: 'c' },
            ]} rowKey="key" size="small" pagination={false} /> : <Empty description="无混淆数据" /> },
            { key: 'missed', label: `漏检/误检`, children: <>
              <Row gutter={16}>
                <Col span={12}><Card size="small" title={<span style={{ color: '#cf1322' }}>AI漏检（你标了AI没标）</span>}><Statistic value={result.comparison.ai_missed} valueStyle={{ color: '#cf1322' }} />{result.comparison.ai_missed_boxes?.map((b: number[], i: number) => <Tag key={i} color="red" style={{ margin: 4 }}>{`[${b[0]},${b[1]},${b[2]},${b[3]}]`}</Tag>)}</Card></Col>
                <Col span={12}><Card size="small" title={<span style={{ color: '#fa8c16' }}>AI误检（AI标了你没标）</span>}><Statistic value={result.comparison.human_missed} valueStyle={{ color: '#fa8c16' }} />{result.comparison.human_missed_boxes?.map((b: number[], i: number) => <Tag key={i} color="orange" style={{ margin: 4 }}>{`[${b[0]},${b[1]},${b[2]},${b[3]}]`}</Tag>)}</Card></Col>
              </Row>
            </> },
          ]} />
        </>}
      </Modal>

      <Modal title="训练新模型" open={trainModalOpen} onCancel={() => setTrainModalOpen(false)} onOk={submitTrain} confirmLoading={trainLoading} width={500}>
        <Space direction="vertical" style={{ width: '100%' }}>
          <div>数据集：<Tag color="blue">{selDataset}</Tag> 任务类型：<Tag color="cyan">{selDatasetTask}</Tag></div>
          <div>基础模型：<Tag color="purple">{selModel === 'mock' ? 'yolo26n-obb.pt' : selModel}</Tag></div>
          <Row gutter={16}>
            <Col span={12}><div style={{ marginBottom: 4 }}>训练轮数 (Epochs)</div><InputNumber min={1} max={300} value={trainEpochs} onChange={v => setTrainEpochs(v || 50)} style={{ width: '100%' }} /></Col>
            <Col span={12}><div style={{ marginBottom: 4 }}>批次大小 (Batch)</div><InputNumber min={1} max={64} value={trainBatch} onChange={v => setTrainBatch(v || 8)} style={{ width: '100%' }} /></Col>
          </Row>
          <div style={{ color: '#999', fontSize: 12 }}>训练完成后，在模型下拉列表刷新即可选择 {selDataset}-finetune.pt 进行标注。</div>
        </Space>
      </Modal>

      <Modal title="批量评估结果" open={batchModalOpen} onCancel={() => setBatchModalOpen(false)} width={700} footer={[<Button key="close" onClick={() => setBatchModalOpen(false)}>关闭</Button>]}>
        {batchLoading ? <div style={{ textAlign: 'center', padding: 40 }}>批量评估中...</div> : batchResult && <>
          <Row gutter={16}>
            <Col span={6}><Statistic title="评估图片" value={batchResult.total_images} /></Col>
            <Col span={6}><Statistic title="总检测数" value={batchResult.total_detections} /></Col>
            <Col span={6}><Statistic title="平均耗时" value={`${batchResult.avg_time_ms}ms`} /></Col>
            <Col span={6}><Statistic title="平均目标/图" value={batchResult.avg_dets_per_img} /></Col>
          </Row>
          {batchResult.label_distribution && <Card size="small" title="类别分布" style={{ marginTop: 12 }}>{Object.entries(batchResult.label_distribution).map(([l, c]) => <Tag key={l} color="purple" style={{ margin: 4 }}>{l}: {c as number}</Tag>)}</Card>}
          <Table style={{ marginTop: 12 }} dataSource={batchResult.results} rowKey="image_id" size="small" pagination={{ pageSize: 8 }}
            columns={[{ title: '图片', dataIndex: 'name', key: 'n' }, { title: '检测数', dataIndex: 'count', key: 'c' }, { title: '耗时(ms)', dataIndex: 'time_ms', key: 't' }]} />
        </>}
      </Modal>

      <Modal title="历史回看" open={!!historyDetail} onCancel={() => setHistoryDetail(null)} width={700} footer={[<Button key="close" onClick={() => setHistoryDetail(null)}>关闭</Button>]}>
        {historyDetail && <>
          <Row gutter={16}>
            <Col span={12}><Card size="small" title="人工标注"><img src={historyDetail.human_screenshot} style={{ width: '100%' }} alt="human" /></Card></Col>
            <Col span={12}><Card size="small" title="AI标注"><img src={historyDetail.ai_screenshot} style={{ width: '100%' }} alt="ai" /></Card></Col>
          </Row>
        </>}
      </Modal>
    </div>
  );
}
