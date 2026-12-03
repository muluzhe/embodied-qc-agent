import { useState, useEffect, useRef } from 'react';
import { Card, Row, Col, Button, Select, Table, Tag, Space, Divider, message, Typography, Modal, Form, Input, Empty, Statistic, Progress, Descriptions, Alert, InputNumber, Slider, Switch, Image as AntImage, Spin, Tabs, Popover, Dropdown } from 'antd';
import { EditOutlined, DeleteOutlined, PlusOutlined, ExportOutlined, TagOutlined, VideoCameraOutlined, AuditOutlined, ThunderboltOutlined, CheckCircleOutlined, WarningOutlined, BulbOutlined, FileTextOutlined, RadarChartOutlined, EyeOutlined, UploadOutlined, FolderOpenOutlined, TeamOutlined, UserDeleteOutlined, DownOutlined, MoreOutlined } from '@ant-design/icons';
import { fetchAnnotateTypes, fetchAnnotateProjects, createAnnotateProject, fetchAnnotateProject, exportAnnotate, exportYoloZip, deleteAnnotateProject, uploadAnnotateVideo, aiReviewAnnotate, batchAnnotate, qualityReportAnnotate, videoTrackAnnotate, visualizeAnnotate, fetchAnnotateItemImage, saveAnnotation, fetchAnnotateDatasets, annotateImportDataset, annotateQuickUpload, updateAnnotateClasses, updateAnnotateDescription, autoAnnotateDescribe, claimNextItem, submitAnnotateItem, reviewAnnotateItem, assignAnnotateItems, fetchAnnotateBoard, fetchAnnotateMembers, addAnnotateMember, removeAnnotateMember, fetchAnnotateSnapshot, fetchModels, autoAnnotateImages } from '../api/client';

const { Text, Title } = Typography;

export default function DataAnnotate() {
  const [types, setTypes] = useState<any[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [selectedProject, setSelectedProject] = useState<any>(null);
  const [projectDetail, setProjectDetail] = useState<any>(null);
  const [form] = Form.useForm();
  const [exportFormat, setExportFormat] = useState('coco');
  const [showImportDataset, setShowImportDataset] = useState(false);
  const [importDatasets, setImportDatasets] = useState<any[]>([]);
  const [importLoading, setImportLoading] = useState(false);
  const [selDataset, setSelDataset] = useState('');
  const [importSplit, setImportSplit] = useState('train');
  const [importMaxImages, setImportMaxImages] = useState(50);
  const [importTaskType, setImportTaskType] = useState('detection');
  const [importClasses, setImportClasses] = useState('');
  const [importing, setImporting] = useState(false);
  const [exportResult, setExportResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [exportLoading, setExportLoading] = useState(false);
  const [yoloDownloadingId, setYoloDownloadingId] = useState<string | null>(null);

  const [frameInterval, setFrameInterval] = useState(5);
  const [autoTrack, setAutoTrack] = useState(true);
  const [aiPrelabel, setAiPrelabel] = useState(true);
  const [prelabelModels, setPrelabelModels] = useState<any[]>([]);
  const [prelabelModel, setPrelabelModel] = useState('yolo11s.pt');
  const [strictness, setStrictness] = useState('normal');
  const [iouThreshold, setIouThreshold] = useState(0.5);
  const [tracker, setTracker] = useState('bytetrack');

  const [videoUploading, setVideoUploading] = useState(false);
  const [reviewResult, setReviewResult] = useState<any>(null);
  const [reviewing, setReviewing] = useState(false);
  const [batching, setBatching] = useState(false);
  const [autoAnnotating, setAutoAnnotating] = useState(false);
  const [autoAnnotateModel, setAutoAnnotateModel] = useState('yolo11n.pt');
  const [autoAnnotateConf, setAutoAnnotateConf] = useState(0.3);
  const [autoAnnotateResult, setAutoAnnotateResult] = useState<any>(null);
  const [autoAnnotateForce, setAutoAnnotateForce] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [reportResult, setReportResult] = useState<any>(null);
  const [showTrack, setShowTrack] = useState(false);
  const [trackResult, setTrackResult] = useState<any>(null);
  const [activeProjectId, setActiveProjectId] = useState<string>('');

  const [showViz, setShowViz] = useState(false);
  const [vizData, setVizData] = useState<any>(null);
  const [vizLoading, setVizLoading] = useState(false);

  const [showManual, setShowManual] = useState(false);
  const [quickUploading, setQuickUploading] = useState(false);
  const [showQuickUpload, setShowQuickUpload] = useState(false);
  const [quickTaskType, setQuickTaskType] = useState('detection');
  const [quickClasses, setQuickClasses] = useState('object');
  const [quickAutoAnnotate, setQuickAutoAnnotate] = useState(false);
  const [quickAnnotateModel, setQuickAnnotateModel] = useState('yolo11n.pt');
  const [quickAnnotateConf, setQuickAnnotateConf] = useState(0.3);
  const quickFileRef = useRef<HTMLInputElement>(null);
  const [manualItems, setManualItems] = useState<any[]>([]);
  const [manualIdx, setManualIdx] = useState(0);
  const [manualImg, setManualImg] = useState<any>(null);
  const [manualLoading, setManualLoading] = useState(false);
  const [manualBoxes, setManualBoxes] = useState<any[]>([]);
  const [manualSel, setManualSel] = useState(-1);
  const [manualClass, setManualClass] = useState(0);
  const [manualClasses, setManualClasses] = useState<string[]>([]);
  const [newClassInput, setNewClassInput] = useState('');
  const [manualSaved, setManualSaved] = useState(true);
  const [manualDescription, setManualDescription] = useState('');
  const [descLoading, setDescLoading] = useState(false);
  const [editingClass, setEditingClass] = useState(-1);
  const [editClassValue, setEditClassValue] = useState('');
  const [classExpanded, setClassExpanded] = useState(false);
  const [reviewDetailItem, setReviewDetailItem] = useState<any>(null);
  const [reviewDetailImage, setReviewDetailImage] = useState<string>('');
  const [reviewDetailLoading, setReviewDetailLoading] = useState(false);
  const [manualZoom, setManualZoom] = useState(1);
  const [manualMode, setManualMode] = useState<'box' | 'polygon' | 'point' | 'line' | 'keypoint' | 'brush' | 'classification'>('box');
  const [brushSize, setBrushSize] = useState(8);
  const [activeTab, setActiveTab] = useState('projects');
  const [polyDraft, setPolyDraft] = useState<number[]>([]);
  const [lineDraft, setLineDraft] = useState<number[]>([]);
  const [manualHistory, setManualHistory] = useState<any[][]>([]);
  const [manualHistIdx, setManualHistIdx] = useState(-1);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const magnifierRef = useRef<HTMLCanvasElement>(null);
  const [magnifierOn, setMagnifierOn] = useState(false);
  const [magnifierZoom, setMagnifierZoom] = useState(3);
  const imgDimRef = useRef<{ w: number; h: number; scale: number }>({ w: 0, h: 0, scale: 1 });
  const drawStateRef = useRef<any>({ mode: 'idle', startX: 0, startY: 0, dragOffX: 0, dragOffY: 0, handle: '' });

  const videoInputRef = useRef<HTMLInputElement>(null);

  // 协作功能 state
  const [collabMembers, setCollabMembers] = useState<any[]>([]);
  const [collabBoard, setCollabBoard] = useState<any>(null);
  const [collabSnapshot, setCollabSnapshot] = useState<any>(null);
  const [showMembers, setShowMembers] = useState(false);
  const [showBoard, setShowBoard] = useState(false);
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberRole, setNewMemberRole] = useState('annotator');
  const [wsRef] = useState({ ws: null as WebSocket | null });
  const [reviewModalItem, setReviewModalItem] = useState<any>(null);
  const [reviewAction, setReviewAction] = useState('approve');
  const [reviewNote, setReviewNote] = useState('');
  const [currentUser, setCurrentUser] = useState<string>('');

  const load = () => {
    fetchAnnotateTypes().then(r => setTypes(r.types || [])).catch(() => {});
    fetchAnnotateProjects().then(r => setProjects(r.projects || [])).catch(() => {});
  };

  useEffect(() => { load(); }, []);
  useEffect(() => {
    fetchModels().then(ms => {
      const builtIn = [
        { name: 'yolo11s.pt', display: 'YOLO11s (COCO 80类, 推荐)' },
        { name: 'yolo11n.pt', display: 'YOLO11n (轻量快速)' },
        { name: 'yolo11m.pt', display: 'YOLO11m (高精度)' },
      ];
      const trained = ms.filter((m: any) => m.name || m.display_name).map((m: any) => ({
        name: m.path || m.name,
        display: `${m.display_name || m.name} (自训练)`,
      }));
      setPrelabelModels([...builtIn, ...trained]);
    }).catch(() => {
      setPrelabelModels([
        { name: 'yolo11s.pt', display: 'YOLO11s (COCO 80类, 推荐)' },
        { name: 'yolo11n.pt', display: 'YOLO11n (轻量快速)' },
        { name: 'yolo11m.pt', display: 'YOLO11m (高精度)' },
      ]);
    });
  }, []);

  // 获取当前登录用户
  useEffect(() => {
    try {
      const token = localStorage.getItem('token') || '';
      if (token) {
        const payload = JSON.parse(atob(token.split('.')[1]));
        setCurrentUser(payload.username || '');
      }
    } catch {}
  }, []);

  // WebSocket 协作连接
  const connectWs = (pid: string) => {
    if (wsRef.ws) { wsRef.ws.close(); wsRef.ws = null; }
    try {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const wsToken = encodeURIComponent(sessionStorage.getItem('ops_auth_token') || '');
      const wsBase = (window.location.pathname.match(/^\/[^/]+\/proxy\/\d+\//) || ['/'])[0];
      const ws = new WebSocket(`${proto}://${location.host}${wsBase}ws/annotate/${pid}?token=${wsToken}`);
      ws.onmessage = (ev) => {
        try {
          const d = JSON.parse(ev.data);
          if (d.type === 'snapshot' || d.type === 'claim' || d.type === 'release' || d.type === 'submit' || d.type === 'review' || d.type === 'assign') {
            fetchAnnotateSnapshot(pid).then(r => setCollabSnapshot(r)).catch(() => {});
            if (activeProjectId === pid) {
              fetchAnnotateProject(pid).then(r => { if (r.ok) { setSelectedProject(r.project); setProjectDetail(r.items || []); } }).catch(() => {});
            }
          }
        } catch {}
      };
      wsRef.ws = ws;
    } catch {}
  };
  const disconnectWs = () => {
    if (wsRef.ws) { wsRef.ws.close(); wsRef.ws = null; }
  };
  useEffect(() => () => disconnectWs(), []);

  // 协作操作
  const handleClaim = async () => {
    if (!activeProjectId) return;
    try {
      const r = await claimNextItem(activeProjectId);
      if (r.ok && r.item) {
        const idx = manualItems.findIndex((it: any) => it.id === r.item.id);
        if (idx >= 0) {
          setManualIdx(idx);
        } else {
          setManualItems(prev => [...prev, r.item]);
          setManualIdx(manualItems.length);
        }
        message.success(`领取成功: ${r.item.image_name}`);
      } else {
        message.info(r.error || '没有可领取的任务');
      }
    } catch (e: any) { message.error('领取失败'); }
  };
  const handleSubmitItem = async () => {
    if (!manualImg?.item_id) return;
    try {
      await handleSaveManual();
      const r = await submitAnnotateItem(manualImg.item_id);
      if (r.ok) { message.success('已提交审核'); setManualSaved(true); }
      else { message.error(r.error || '提交失败'); }
    } catch (e: any) { message.error('提交失败'); }
  };
  const handleReview = async () => {
    if (!reviewModalItem?.id) return;
    try {
      const r = await reviewAnnotateItem(reviewModalItem.id, reviewAction, reviewNote);
      if (r.ok) { message.success('审核完成'); setReviewModalItem(null); setReviewNote(''); if (activeProjectId) handleView(activeProjectId); }
      else { message.error(r.error || '审核失败'); }
    } catch (e: any) { message.error('审核失败'); }
  };
  const handleAddMember = async () => {
    if (!activeProjectId || !newMemberName) return;
    try {
      const r = await addAnnotateMember(activeProjectId, newMemberName, newMemberRole);
      if (r.ok) { message.success('添加成功'); setNewMemberName(''); const mr = await fetchAnnotateMembers(activeProjectId); setCollabMembers(mr.members || []); }
      else { message.error(r.error || '添加失败'); }
    } catch (e: any) { message.error('添加失败'); }
  };
  const handleRemoveMember = async (uname: string) => {
    if (!activeProjectId) return;
    try {
      const r = await removeAnnotateMember(activeProjectId, uname);
      if (r.ok) { message.success('已移除'); const mr = await fetchAnnotateMembers(activeProjectId); setCollabMembers(mr.members || []); }
      else { message.error(r.error || '移除失败'); }
    } catch (e: any) { message.error('移除失败'); }
  };
  const handleAutoAssign = async () => {
    if (!activeProjectId) return;
    try {
      const r = await assignAnnotateItems(activeProjectId, 'auto', []);
      if (r.ok) { message.success('自动分配完成'); const br = await fetchAnnotateBoard(activeProjectId); setCollabBoard(br); }
      else { message.error(r.error || '分配失败'); }
    } catch (e: any) { message.error('分配失败'); }
  };
  const loadCollabData = async (pid: string) => {
    try {
      const [mr, br, sr] = await Promise.all([fetchAnnotateMembers(pid), fetchAnnotateBoard(pid), fetchAnnotateSnapshot(pid)]);
      setCollabMembers(mr.members || []);
      setCollabBoard(br);
      setCollabSnapshot(sr);
    } catch {}
  };

  const handleCreate = async () => {
    try {
      const vals = await form.validateFields();
      const classes = vals.classesStr.split(',').map((s: string) => s.trim()).filter(Boolean);
      const r = await createAnnotateProject(vals.name, vals.task_type, classes);
      if (r.ok) { message.success(`项目 ${r.project_id} 已创建`); setShowCreate(false); form.resetFields(); load(); }
      else { message.error(r.error || '创建失败'); }
    } catch { }
  };

  const handleView = async (id: string) => {
    const r = await fetchAnnotateProject(id);
    if (r.ok) { setSelectedProject(r.project); setProjectDetail(r.items || []); setActiveProjectId(id); setActiveTab('detail'); connectWs(id); loadCollabData(id); }
  };

  const handleExport = async () => {
    if (!selectedProject) return;
    setLoading(true);
    const r = await exportAnnotate(selectedProject.id, exportFormat);
    if (r.ok) { setExportResult(r); message.success(`导出完成：${r.count} 条标注`); }
    else { message.error(r.error || '导出失败'); }
    setLoading(false);
  };

  const handleDelete = async (id: string) => {
    await deleteAnnotateProject(id);
    message.success('已删除');
    load();
  };

  const handleSelectProject = (id: string) => {
    setActiveProjectId(id);
    const p = projects.find(x => x.id === id);
    if (p) { setSelectedProject(p); handleView(id); }
    setReviewResult(null);
  };

  const handleVideoFile = async (file: File) => {
    if (!activeProjectId) { message.warning('请先选择一个标注项目'); return; }
    setVideoUploading(true);
    try {
      const r = await uploadAnnotateVideo(activeProjectId, file, frameInterval, autoTrack, aiPrelabel, prelabelModel);
      if (r.ok) { message.success(r.message || `已提取 ${r.frames_added} 帧`); load(); handleView(activeProjectId); }
      else { message.error(r.error || '视频处理失败'); }
    } catch (e: any) { message.error(e.message || '上传失败'); }
    setVideoUploading(false);
  };

  const handleAIReview = async () => {
    if (!activeProjectId) { message.warning('请先选择一个标注项目'); return; }
    setReviewing(true);
    try {
      const r = await aiReviewAnnotate(activeProjectId, strictness, iouThreshold);
      if (r.ok) { setReviewResult(r); message.success(`审核完成：${r.reviewed} 项，通过 ${r.passed}，待修正 ${r.warning_count}`); }
      else { message.error(r.error || '审核失败'); }
    } catch (e: any) { message.error(e.message || '审核失败'); }
    setReviewing(false);
  };

  const handleBatch = async () => {
    if (!activeProjectId) { message.warning('请先选择一个标注项目'); return; }
    setBatching(true);
    try {
      const r = await batchAnnotate(activeProjectId);
      if (r.ok) { message.success(r.message); load(); handleView(activeProjectId); }
      else { message.error(r.error || '批量标注失败'); }
    } catch (e: any) { message.error(e.message || '批量标注失败'); }
    setBatching(false);
  };

const handleAutoAnnotate = async () => {
    if (!activeProjectId) { message.warning('请先选择一个标注项目'); return; }
    setAutoAnnotating(true);
    setAutoAnnotateResult(null);
    try {
      const r = await autoAnnotateImages(activeProjectId, autoAnnotateModel, autoAnnotateConf, 640, 0.45, !autoAnnotateForce);
      if (r.ok) {
        setAutoAnnotateResult(r);
        message.success(`AI自动标注完成：${r.annotated}/${r.total_images}张图片，共${r.total_boxes}个检测框`);
        if (selectedProject) {
          const updated = await fetchAnnotateProject(activeProjectId);
          if (updated.ok) {
            setSelectedProject(updated.project);
            setProjectDetail(updated.items);
          }
        }
      } else {
        message.error(r.error || 'AI自动标注失败');
      }
    } catch (e: any) {
      message.error(e.message || 'AI自动标注失败');
    } finally {
      setAutoAnnotating(false);
    }
  };
  const handleQualityReport = async () => {
    if (!activeProjectId) { message.warning('请先选择一个标注项目'); return; }
    try {
      const r = await qualityReportAnnotate(activeProjectId);
      if (r.ok) { setReportResult(r); setShowReport(true); }
      else { message.error(r.error || '报告生成失败'); }
    } catch (e: any) { message.error(e.message || '报告生成失败'); }
  };

  const handleVideoTrack = async () => {
    if (!activeProjectId) { message.warning('请先选择一个标注项目'); return; }
    try {
      const r = await videoTrackAnnotate(activeProjectId, tracker, frameInterval);
      if (r.ok) { setTrackResult(r); setShowTrack(true); }
      else { message.error(r.error || '追踪配置失败'); }
    } catch (e: any) { message.error(e.message || '追踪配置失败'); }
  };

  const handleVisualize = async () => {
    if (!activeProjectId) { message.warning('请先选择一个标注项目'); return; }
    setVizLoading(true); setShowViz(true); setVizData(null);
    try {
      const r = await visualizeAnnotate(activeProjectId);
      if (r.ok) { setVizData(r); }
      else { message.error(r.error || '可视化失败'); }
    } catch (e: any) { message.error(e.message || '可视化失败'); }
    setVizLoading(false);
  };

  const VIZ_COLORS = ['#00ff00', '#ff0000', '#0000ff', '#ffff00', '#ff00ff', '#00ffff', '#80ff00', '#ff8000', '#0080ff', '#8000ff'];

  const BOX_COLORS = ['#00ff00', '#ff0000', '#00aaff', '#ffaa00', '#ff00aa', '#00ffaa', '#aaff00', '#ff5500', '#0055ff', '#aa00ff'];

  const loadManualImage = async (idx: number, items?: any[]) => {
    const arr = items || manualItems;
    if (!arr[idx]) return;
    if (!manualSaved && manualBoxes.length > 0) {
      const ok = window.confirm('当前图片有未保存的修改，是否放弃？');
      if (!ok) return;
    }
    setManualLoading(true);
    setManualSel(-1);
    setManualSaved(true);
    setManualHistory([]);
    setManualHistIdx(-1);
    setManualZoom(1);
    try {
      const r = await fetchAnnotateItemImage(arr[idx].id);
      if (r.ok) {
        setManualImg(r);
        const anns = (r.annotations || []).map((a: any) => {
          const obj: any = { class_id: a.class_id || 0, type: a.type || 'box' };
          if (a.type === 'polygon' || a.type === 'line' || a.type === 'keypoint' || a.type === 'brush') obj.points = a.points || [];
          else if (a.type === 'point') obj.point = a.point || [0, 0];
          else { obj.bbox = a.bbox || [0, 0, 0, 0]; obj.angle = a.angle || 0; }
          if (a.attributes) obj.attributes = a.attributes;
          return obj;
        });
        setManualBoxes(anns);
        setManualHistory([anns]);
        setManualHistIdx(0);
        if (selectedProject?.task_type === 'classification') setManualMode('classification');
        else if (selectedProject?.task_type === 'segmentation') setManualMode('polygon');
        else if (selectedProject?.task_type === 'keypoint') setManualMode('keypoint');
        setManualDescription(r.description || '');
      } else {
        message.error(r.error || '加载图片失败');
      }
    } catch (e: any) {
      message.error(e.message || '加载失败');
    }
    setManualLoading(false);
  };

  const handleOpenImportDataset = async () => {
    setShowImportDataset(true);
    setImportLoading(true);
    try {
      const r = await fetchAnnotateDatasets();
      if (r.ok) {
        setImportDatasets(r.datasets || []);
        if (r.datasets && r.datasets.length > 0) {
          setSelDataset(r.datasets[0].name);
        }
      }
    } catch (e: any) {
      message.error(e.message || '获取数据集列表失败');
    }
    setImportLoading(false);
  };

  const handleImportDataset = async () => {
    if (!selDataset) {
      message.warning('请选择数据集');
      return;
    }
    setImporting(true);
    try {
      const classes = importClasses.trim() ? importClasses.split(',').map(s => s.trim()).filter(Boolean) : null;
      const r = await annotateImportDataset(selDataset, importSplit, importMaxImages, importTaskType, classes, '');
      if (r.ok) {
        message.success(`导入成功，${r.imported} 张图片，进入手动标注`);
        setShowImportDataset(false);
        const pr2 = await fetchAnnotateProjects();
        setProjects(pr2.projects || []);
        const pr = await fetchAnnotateProject(r.project_id);
        if (pr.ok) {
          setSelectedProject(pr.project);
          setProjectDetail(pr.items);
          setManualItems(pr.items);
          setManualClasses(JSON.parse(pr.project?.classes || '[]'));
          setManualIdx(0);
          setShowManual(true);
          loadManualImage(0, pr.items);
        }
      } else {
        message.error(r.error || '导入失败');
      }
    } catch (e: any) {
      message.error(e.message || '导入失败');
    }
    setImporting(false);
  };

  const handleQuickUpload = () => {
    setShowQuickUpload(true);
  };

  const onQuickFilesPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    e.target.value = '';
    setQuickUploading(true);
    try {
      const r = await annotateQuickUpload(files, '', quickTaskType, quickClasses.split(',').map(s => s.trim()).filter(Boolean));
      if (r.ok) {
        message.success(`上传成功，${r.items.length} 张图片，进入手动标注`);
        const pr2 = await fetchAnnotateProjects();
        setProjects(pr2.projects || []);
        const pr = await fetchAnnotateProject(r.project_id);
        if (pr.ok) {
          setSelectedProject(pr.project);
          setProjectDetail(pr.items);
          setManualItems(pr.items);
          setManualClasses(JSON.parse(pr.project?.classes || '[]'));
          setManualIdx(0);
          setShowManual(true);
          loadManualImage(0, pr.items);
        }
        if (quickAutoAnnotate) {
          message.loading('正在执行AI自动标注...', 0);
          try {
            const ar = await autoAnnotateImages(r.project_id, quickAnnotateModel, quickAnnotateConf, 640, 0.45, false);
            if (ar.ok) {
              message.success(`AI自动标注完成：${ar.annotated}/${ar.total_images}张图片，共${ar.total_boxes}个检测框`);
              const pr3 = await fetchAnnotateProject(r.project_id);
              if (pr3.ok) {
                setProjectDetail(pr3.items);
                setManualItems(pr3.items);
                loadManualImage(0, pr3.items);
              }
            } else {
              message.error(ar.error || 'AI自动标注失败');
            }
          } catch (ae: any) {
            message.error(ae.message || 'AI自动标注失败');
          }
        }
      } else {
        message.error(r.error || '上传失败');
      }
    } catch (err: any) {
      message.error(err.message || '上传失败');
    }
    setQuickUploading(false);
  };

  const handleManualAnnotate = (startIdx: number = 0) => {
    if (!projectDetail || projectDetail.length === 0) {
      message.warning('当前项目没有图片');
      return;
    }
    const idx = Math.max(0, Math.min(startIdx, projectDetail.length - 1));
    setManualItems(projectDetail);
    setManualIdx(idx);
    setManualClasses(JSON.parse(selectedProject?.classes || '[]'));
    setShowManual(true);
    loadManualImage(idx, projectDetail);
  };

  const pushHistory = (boxes: any[]) => {
    const newHist = manualHistory.slice(0, manualHistIdx + 1);
    newHist.push(boxes.map(b => ({ ...b, __temp: undefined })));
    setManualHistory(newHist);
    setManualHistIdx(newHist.length - 1);
    setManualSaved(false);
  };

  const handleUndo = () => {
    if (manualHistIdx <= 0) return;
    const newIdx = manualHistIdx - 1;
    setManualHistIdx(newIdx);
    setManualBoxes(manualHistory[newIdx]);
    setManualSel(-1);
    setManualSaved(false);
  };

  const handleRedo = () => {
    if (manualHistIdx >= manualHistory.length - 1) return;
    const newIdx = manualHistIdx + 1;
    setManualHistIdx(newIdx);
    setManualBoxes(manualHistory[newIdx]);
    setManualSel(-1);
    setManualSaved(false);
  };

  const drawCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas || !manualImg) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = new Image();
    img.onload = () => {
      const maxW = 1100 * manualZoom, maxH = 620 * manualZoom;
      const scale = Math.min(maxW / img.width, maxH / img.height);
      const cw = img.width * scale, ch = img.height * scale;
      canvas.width = cw;
      canvas.height = ch;
      imgDimRef.current = { w: img.width, h: img.height, scale };
      ctx.clearRect(0, 0, cw, ch);
      ctx.drawImage(img, 0, 0, cw, ch);
      const classes = JSON.parse(selectedProject?.classes || '[]');
      manualBoxes.forEach((box, i) => {
        if (box.type && box.type !== 'box') return;
        if ((box as any).__temp) {
          ctx.setLineDash([4, 4]);
        } else {
          ctx.setLineDash([]);
        }
        const [x, y, w, h] = box.bbox || [0, 0, 0, 0];
        const angle = box.angle || 0;
        const cx = x + w / 2, cy = y + h / 2;
        const sx = cx * scale, sy = cy * scale, sw = w * scale, sh = h * scale;
        const color = BOX_COLORS[box.class_id % BOX_COLORS.length];
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(angle);
        ctx.strokeStyle = color;
        ctx.lineWidth = i === manualSel ? 3 : 2;
        ctx.strokeRect(-sw / 2, -sh / 2, sw, sh);
        ctx.fillStyle = color;
        ctx.globalAlpha = (box as any).__temp ? 0.1 : 0.15;
        ctx.fillRect(-sw / 2, -sh / 2, sw, sh);
        ctx.globalAlpha = 1;
        if (!(box as any).__temp) {
          const label = `${i}:${classes[box.class_id] || 'cls_' + box.class_id}`;
          ctx.fillStyle = color;
          ctx.fillRect(-sw / 2, -sh / 2 - 16, ctx.measureText(label).width + 8, 16);
          ctx.fillStyle = '#000';
          ctx.font = '11px monospace';
          ctx.fillText(label, -sw / 2 + 4, -sh / 2 - 4);
        }
        if (i === manualSel && !(box as any).__temp) {
          const hs = 7;
          ctx.setLineDash([]);
          ctx.fillStyle = '#fff';
          ctx.strokeStyle = '#000';
          ctx.lineWidth = 1.5;
          [[-sw/2, -sh/2], [sw/2, -sh/2], [-sw/2, sh/2], [sw/2, sh/2]].forEach(([hx, hy]) => {
            ctx.fillRect(hx - hs / 2, hy - hs / 2, hs, hs);
            ctx.strokeRect(hx - hs / 2, hy - hs / 2, hs, hs);
          });
          ctx.fillStyle = '#ffff00';
          [[0, -sh/2], [sw/2, 0], [0, sh/2], [-sw/2, 0]].forEach(([hx, hy]) => {
            ctx.beginPath();
            ctx.arc(hx, hy, 4, 0, Math.PI * 2);
            ctx.fill();
          });
          ctx.strokeStyle = '#00ff00';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(0, -sh / 2);
          ctx.lineTo(0, -sh / 2 - 20);
          ctx.stroke();
          ctx.fillStyle = '#00ff00';
          ctx.beginPath();
          ctx.arc(0, -sh / 2 - 20, 6, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      });
      manualBoxes.forEach((box, i) => {
        if ((box as any).__temp) return;
        const color = BOX_COLORS[box.class_id % BOX_COLORS.length];
        const label = `${i}:${classes[box.class_id] || 'cls_' + box.class_id}`;
        ctx.strokeStyle = color;
        ctx.lineWidth = i === manualSel ? 3 : 2;
        ctx.fillStyle = color;
        ctx.font = '11px monospace';
        if (box.type === 'polygon' && box.points) {
          ctx.globalAlpha = 0.15;
          ctx.beginPath();
          box.points.forEach((p: number[], j: number) => {
            const px = p[0] * scale, py = p[1] * scale;
            if (j === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          });
          ctx.closePath();
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.stroke();
          ctx.fillStyle = color;
          ctx.fillRect(box.points[0][0] * scale, box.points[0][1] * scale - 16, ctx.measureText(label).width + 8, 16);
          ctx.fillStyle = '#000';
          ctx.fillText(label, box.points[0][0] * scale + 4, box.points[0][1] * scale - 4);
          if (i === manualSel) {
            ctx.fillStyle = '#ffff00';
            box.points.forEach((p: number[]) => {
              ctx.beginPath();
              ctx.arc(p[0] * scale, p[1] * scale, 4, 0, Math.PI * 2);
              ctx.fill();
            });
          }
        } else if (box.type === 'point' && box.point) {
          const px = box.point[0] * scale, py = box.point[1] * scale;
          ctx.beginPath();
          ctx.arc(px, py, 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#000';
          ctx.fillText(label, px + 8, py - 4);
          if (i === manualSel) {
            ctx.strokeStyle = '#ffff00';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(px, py, 10, 0, Math.PI * 2);
            ctx.stroke();
          }
        } else if (box.type === 'line' && box.points) {
          const [p1, p2] = box.points;
          ctx.beginPath();
          ctx.moveTo(p1[0] * scale, p1[1] * scale);
          ctx.lineTo(p2[0] * scale, p2[1] * scale);
          ctx.stroke();
          ctx.fillStyle = color;
          ctx.fillRect(p1[0] * scale, p1[1] * scale - 16, ctx.measureText(label).width + 8, 16);
          ctx.fillStyle = '#000';
          ctx.fillText(label, p1[0] * scale + 4, p1[1] * scale - 4);
          if (i === manualSel) {
            ctx.fillStyle = '#ffff00';
            [p1, p2].forEach((p: number[]) => {
              ctx.beginPath();
              ctx.arc(p[0] * scale, p[1] * scale, 5, 0, Math.PI * 2);
              ctx.fill();
            });
          }
        } else if (box.type === 'keypoint' && box.points) {
          ctx.fillStyle = color;
          box.points.forEach((p: number[], j: number) => {
            if (p[0] < 0 || p[1] < 0) return;
            const px = p[0] * scale, py = p[1] * scale;
            ctx.beginPath();
            ctx.arc(px, py, 4, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#000';
            ctx.fillText(`${j}`, px + 5, py - 2);
            ctx.fillStyle = color;
          });
          ctx.fillRect(box.points[0][0] * scale, box.points[0][1] * scale - 16, ctx.measureText(label).width + 8, 16);
          ctx.fillStyle = '#000';
          ctx.fillText(label, box.points[0][0] * scale + 4, box.points[0][1] * scale - 4);
        } else if (box.type === 'brush' && box.points) {
          ctx.strokeStyle = color;
          ctx.lineWidth = brushSize || 8;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.globalAlpha = 0.6;
          ctx.beginPath();
          box.points.forEach((p: number[], j: number) => {
            const px = p[0] * scale, py = p[1] * scale;
            if (j === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.stroke();
          if (box.points.length >= 3) {
            ctx.globalAlpha = 0.25;
            ctx.fillStyle = color;
            ctx.beginPath();
            box.points.forEach((p: number[], j: number) => {
              const px = p[0] * scale, py = p[1] * scale;
              if (j === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            });
            ctx.closePath();
            ctx.fill();
          }
          ctx.globalAlpha = 1;
          ctx.lineCap = 'butt';
          ctx.lineJoin = 'miter';
          const firstPt = box.points[0];
          const fx = firstPt[0] * scale, fy = firstPt[1] * scale;
          ctx.fillStyle = color;
          ctx.fillRect(fx, fy - 16, ctx.measureText(label).width + 8, 16);
          ctx.fillStyle = '#000';
          ctx.font = '11px monospace';
          ctx.fillText(label, fx + 4, fy - 4);
        }
      });
      if (manualMode === 'polygon' && polyDraft.length >= 2) {
        ctx.strokeStyle = '#00ff00';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(polyDraft[0] * scale, polyDraft[1] * scale);
        for (let j = 2; j < polyDraft.length; j += 2) {
          ctx.lineTo(polyDraft[j] * scale, polyDraft[j + 1] * scale);
        }
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#ffff00';
        for (let j = 0; j < polyDraft.length; j += 2) {
          ctx.beginPath();
          ctx.arc(polyDraft[j] * scale, polyDraft[j + 1] * scale, 4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (manualMode === 'line' && lineDraft.length >= 2) {
        ctx.strokeStyle = '#00ff00';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(lineDraft[0] * scale, lineDraft[1] * scale);
        if (lineDraft.length >= 4) ctx.lineTo(lineDraft[2] * scale, lineDraft[3] * scale);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#ffff00';
        for (let j = 0; j < lineDraft.length; j += 2) {
          ctx.beginPath();
          ctx.arc(lineDraft[j] * scale, lineDraft[j + 1] * scale, 5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.setLineDash([]);
    };
    img.src = manualImg.data_url;
  };

  useEffect(() => { drawCanvas(); }, [manualImg, manualBoxes, manualSel, manualZoom, manualMode, polyDraft, lineDraft, manualClasses]);

  const getCanvasPos = (e: React.MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const cssX = e.clientX - rect.left;
    const cssY = e.clientY - rect.top;
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = cssX * scaleX;
    const y = cssY * scaleY;
    const scale = imgDimRef.current.scale || 1;
    return { x: x / scale, y: y / scale };
  };

  const hitTestBox = (px: number, py: number) => {
    for (let i = manualBoxes.length - 1; i >= 0; i--) {
      if ((manualBoxes[i] as any).__temp) continue;
      const [x, y, w, h] = manualBoxes[i].bbox;
      const angle = manualBoxes[i].angle || 0;
      const cx = x + w / 2, cy = y + h / 2;
      const dx = px - cx, dy = py - cy;
      const lx = dx * Math.cos(-angle) - dy * Math.sin(-angle);
      const ly = dx * Math.sin(-angle) + dy * Math.cos(-angle);
      if (lx >= -w/2 && lx <= w/2 && ly >= -h/2 && ly <= h/2) return i;
    }
    return -1;
  };

  const hitTestHandle = (px: number, py: number, boxIdx: number) => {
    if (boxIdx < 0) return '';
    const scale = imgDimRef.current.scale || 1;
    const [x, y, w, h] = manualBoxes[boxIdx].bbox;
    const angle = manualBoxes[boxIdx].angle || 0;
    const cx = x + w / 2, cy = y + h / 2;
    const dx = px - cx, dy = py - cy;
    const lx = dx * Math.cos(-angle) - dy * Math.sin(-angle);
    const ly = dx * Math.sin(-angle) + dy * Math.cos(-angle);
    const tol = 10 / scale;
    if (Math.abs(lx - (-w/2)) < tol && Math.abs(ly - (-h/2)) < tol) return 'tl';
    if (Math.abs(lx - w/2) < tol && Math.abs(ly - (-h/2)) < tol) return 'tr';
    if (Math.abs(lx - (-w/2)) < tol && Math.abs(ly - h/2) < tol) return 'bl';
    if (Math.abs(lx - w/2) < tol && Math.abs(ly - h/2) < tol) return 'br';
    const rotHandleY = -h / 2 - 20 / scale;
    if (Math.abs(lx) < tol && Math.abs(ly - rotHandleY) < tol) return 'rotate';
    return '';
  };

  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    const { x, y } = getCanvasPos(e);
    if (manualMode === 'polygon') {
      if (e.detail === 2 || e.button === 2) {
        if (polyDraft.length >= 6) {
          const pts: number[][] = [];
          for (let j = 0; j < polyDraft.length; j += 2) pts.push([polyDraft[j], polyDraft[j + 1]]);
          const newBox = { type: 'polygon', class_id: manualClass, points: pts };
          const next = [...manualBoxes, newBox];
          setManualBoxes(next);
          setManualSel(next.length - 1);
          pushHistory(next);
          setPolyDraft([]);
        }
        return;
      }
      setPolyDraft([...polyDraft, x, y]);
      return;
    }
    if (manualMode === 'point') {
      const newBox = { type: 'point', class_id: manualClass, point: [x, y] };
      const next = [...manualBoxes, newBox];
      setManualBoxes(next);
      setManualSel(next.length - 1);
      pushHistory(next);
      return;
    }
    if (manualMode === 'line') {
      if (lineDraft.length === 0) {
        setLineDraft([x, y]);
      } else {
        const newBox = { type: 'line', class_id: manualClass, points: [[lineDraft[0], lineDraft[1]], [x, y]] };
        const next = [...manualBoxes, newBox];
        setManualBoxes(next);
        setManualSel(next.length - 1);
        pushHistory(next);
        setLineDraft([]);
      }
      return;
    }
    if (manualMode === 'keypoint') {
      const KP_NAMES = ['nose', 'L_eye', 'R_eye', 'L_ear', 'R_ear', 'L_shldr', 'R_shldr', 'L_elbow', 'R_elbow', 'L_wrist', 'R_wrist', 'L_hip', 'R_hip', 'L_knee', 'R_knee', 'L_ankle', 'R_ankle'];
      let sel = manualSel;
      if (sel < 0 || manualBoxes[sel]?.type !== 'keypoint') {
        const newBox = { type: 'keypoint', class_id: manualClass, points: KP_NAMES.map(() => [-1, -1]) };
        const next = [...manualBoxes, newBox];
        sel = next.length - 1;
        setManualBoxes(next);
        setManualSel(sel);
        pushHistory(next);
      }
      const next = [...manualBoxes];
      const kpIdx = (next[sel].points as number[][]).findIndex(p => p[0] < 0 || p[1] < 0);
      const idx = kpIdx >= 0 ? kpIdx : 0;
      next[sel] = { ...next[sel], points: next[sel].points.map((p: number[], j: number) => j === idx ? [x, y] : p) };
      setManualBoxes(next);
      pushHistory(next);
      return;
    }
    if (manualMode === 'brush') {
      drawStateRef.current = { mode: 'brush' };
      const newBox = { type: 'brush', class_id: manualClass, points: [[x, y]] };
      const next = [...manualBoxes, newBox];
      setManualBoxes(next);
      setManualSel(next.length - 1);
      setManualSaved(false);
      return;
    }
    const handle = hitTestHandle(x, y, manualSel);
    if (handle === 'rotate') {
      drawStateRef.current = { mode: 'rotate' };
      return;
    }
    if (handle) {
      drawStateRef.current = { mode: 'resize', handle };
      return;
    }
    const hit = hitTestBox(x, y);
    if (hit >= 0) {
      setManualSel(hit);
      const [bx, by] = manualBoxes[hit].bbox;
      drawStateRef.current = { mode: 'move', dragOffX: x - bx, dragOffY: y - by };
      return;
    }
    setManualSel(-1);
    drawStateRef.current = { mode: 'draw', startX: x, startY: y };
  };

  const handleCanvasMouseMove = (e: React.MouseEvent) => {
    const { x, y } = getCanvasPos(e);
    const ds = drawStateRef.current;
    if (ds.mode === 'draw') {
      const nx = Math.min(ds.startX, x);
      const ny = Math.min(ds.startY, y);
      const nw = Math.abs(x - ds.startX);
      const nh = Math.abs(y - ds.startY);
      const tempBoxes = manualBoxes.filter(b => !(b as any).__temp);
      tempBoxes.push({ class_id: manualClass, bbox: [nx, ny, nw, nh], __temp: true });
      setManualBoxes(tempBoxes);
    } else if (ds.mode === 'move' && manualSel >= 0) {
      const next = [...manualBoxes];
      const bw = next[manualSel].bbox[2];
      const bh = next[manualSel].bbox[3];
      let nx = x - ds.dragOffX;
      let ny = y - ds.dragOffY;
      nx = Math.max(0, Math.min(nx, imgDimRef.current.w - bw));
      ny = Math.max(0, Math.min(ny, imgDimRef.current.h - bh));
      next[manualSel] = { ...next[manualSel], bbox: [nx, ny, bw, bh] };
      setManualBoxes(next);
    } else if (ds.mode === 'resize' && manualSel >= 0) {
      const next = [...manualBoxes];
      let [bx, by, bw, bh] = next[manualSel].bbox;
      if (ds.handle === 'tl') { bw = bx + bw - x; bh = by + bh - y; bx = x; by = y; }
      else if (ds.handle === 'tr') { bw = x - bx; bh = by + bh - y; by = y; }
      else if (ds.handle === 'bl') { bw = bx + bw - x; bh = y - by; bx = x; }
      else if (ds.handle === 'br') { bw = x - bx; bh = y - by; }
      if (bw > 5 && bh > 5) {
        next[manualSel] = { ...next[manualSel], bbox: [bx, by, bw, bh] };
        setManualBoxes(next);
      }
    } else if (ds.mode === 'rotate' && manualSel >= 0) {
      const next = [...manualBoxes];
      const [bx, by, bw, bh] = next[manualSel].bbox;
      const cx = bx + bw / 2, cy = by + bh / 2;
      const angle = Math.atan2(y - cy, x - cx) + Math.PI / 2;
      next[manualSel] = { ...next[manualSel], angle };
      setManualBoxes(next);
    } else if (ds.mode === 'brush' && manualSel >= 0) {
      const next = [...manualBoxes];
      next[manualSel] = { ...next[manualSel], points: [...(next[manualSel].points || []), [x, y]] };
      setManualBoxes(next);
    }
  };

  const handleCanvasMouseUp = () => {
    const ds = drawStateRef.current;
    if (ds.mode === 'draw') {
      const realBoxes = manualBoxes.filter(b => !(b as any).__temp);
      const temp = manualBoxes.find(b => (b as any).__temp);
      if (temp && temp.bbox[2] > 5 && temp.bbox[3] > 5) {
        const newBox = { class_id: manualClass, bbox: temp.bbox };
        const next = [...realBoxes, newBox];
        setManualBoxes(next);
        setManualSel(next.length - 1);
        pushHistory(next);
      } else {
        setManualBoxes(realBoxes);
      }
    } else if (ds.mode === 'move' || ds.mode === 'resize') {
      pushHistory(manualBoxes.filter(b => !(b as any).__temp));
    } else if (ds.mode === 'brush') {
      pushHistory(manualBoxes.filter(b => !(b as any).__temp));
    }
    drawStateRef.current = { mode: 'idle' };
  };

  const handleCanvasCursor = (e: React.MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { x, y } = getCanvasPos(e);
    const handle = hitTestHandle(x, y, manualSel);
    if (handle) {
      const cursors: Record<string, string> = { tl: 'nwse-resize', tr: 'nesw-resize', bl: 'nesw-resize', br: 'nwse-resize' };
      canvas.style.cursor = cursors[handle];
    } else if (hitTestBox(x, y) >= 0) {
      canvas.style.cursor = 'move';
    } else {
      canvas.style.cursor = 'crosshair';
    }
  };

  const handleMagnifier = (e: React.MouseEvent) => {
    if (!magnifierOn) return;
    const canvas = canvasRef.current;
    const mag = magnifierRef.current;
    if (!canvas || !mag) return;
    const rect = canvas.getBoundingClientRect();
    const cssX = e.clientX - rect.left;
    const cssY = e.clientY - rect.top;
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const mx = cssX * scaleX;
    const my = cssY * scaleY;
    const magSize = 160;
    const srcSize = magSize / magnifierZoom;
    mag.width = magSize;
    mag.height = magSize;
    const ctx = mag.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, magSize, magSize);
    try {
      ctx.drawImage(canvas, mx - srcSize / 2, my - srcSize / 2, srcSize, srcSize, 0, 0, magSize, magSize);
    } catch {}
    ctx.strokeStyle = '#00ff00';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(magSize / 2, magSize / 2, 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeRect(0, 0, magSize, magSize);
    const parent = mag.parentElement;
    if (parent) {
      let px = cssX + 20, py = cssY + 20;
      if (px + magSize > rect.width) px = cssX - magSize - 20;
      if (py + magSize > rect.height) py = cssY - magSize - 20;
      parent.style.left = `${Math.max(0, px)}px`;
      parent.style.top = `${Math.max(0, py)}px`;
      parent.style.display = 'block';
    }
  };

  const handleDeleteBox = () => {
    if (manualSel < 0) return;
    const next = manualBoxes.filter((_, i) => i !== manualSel);
    setManualBoxes(next);
    setManualSel(-1);
    pushHistory(next);
  };

  const handleClearAll = () => {
    if (manualBoxes.length === 0) return;
    if (!window.confirm(`确认清除全部 ${manualBoxes.length} 个标注框？`)) return;
    setManualBoxes([]);
    setManualSel(-1);
    pushHistory([]);
  };

  const handleDuplicateBox = () => {
    if (manualSel < 0) return;
    const box = manualBoxes[manualSel];
    const dup = { class_id: box.class_id, bbox: [box.bbox[0] + 10, box.bbox[1] + 10, box.bbox[2], box.bbox[3]], angle: box.angle || 0 };
    const next = [...manualBoxes, dup];
    setManualBoxes(next);
    setManualSel(next.length - 1);
    pushHistory(next);
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (!showManual) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (manualSel >= 0) { e.preventDefault(); handleDeleteBox(); }
    } else if (e.key === 'ArrowLeft') {
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); handleUndo(); }
      else { e.preventDefault(); handleManualPrev(); }
    } else if (e.key === 'ArrowRight') {
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); handleRedo(); }
      else { e.preventDefault(); handleManualNext(); }
    } else if (e.key === 'z' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault(); handleUndo();
    } else if (e.key === 'y' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault(); handleRedo();
    } else if (e.key === 'd' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault(); handleDuplicateBox();
    }
  };

  const handleKeyDownRef = useRef(handleKeyDown);
  handleKeyDownRef.current = handleKeyDown;

  useEffect(() => {
    const handler = (e: KeyboardEvent) => handleKeyDownRef.current(e);
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const handleSaveManual = async () => {
    if (!manualImg) return;
    const anns = manualBoxes.filter(b => !(b as any).__temp).map(b => {
      const base: any = { class_id: b.class_id, type: b.type || 'box' };
      if (b.type === 'polygon') base.points = b.points;
      else if (b.type === 'point') base.point = b.point;
      else if (b.type === 'line') base.points = b.points;
      else if (b.type === 'keypoint') base.points = b.points;
      else if (b.type === 'brush') base.points = b.points;
      else { base.bbox = b.bbox; base.angle = b.angle || 0; }
      if (b.attributes) base.attributes = b.attributes;
      return base;
    });
    try {
      const r = await saveAnnotation(manualImg.item_id, anns);
      if (r.ok) {
        message.success(`已保存 ${anns.length} 个标注`);
        setManualSaved(true);
        if (activeProjectId) {
          const pr = await fetchAnnotateProject(activeProjectId);
          if (pr.ok) { setSelectedProject(pr.project); setProjectDetail(pr.items || []); }
        }
      } else {
        message.error(r.error || '保存失败');
      }
    } catch (e: any) {
      message.error(e.message || '保存失败');
    }
  };

  const handleManualPrev = () => {
    if (manualIdx > 0) { const i = manualIdx - 1; setManualIdx(i); loadManualImage(i); }
  };
  const handleManualNext = () => {
    if (manualIdx < manualItems.length - 1) { const i = manualIdx + 1; setManualIdx(i); loadManualImage(i); }
  };

  const [projectSearch, setProjectSearch] = useState('');
  const columns = [
    { title: '项目名', dataIndex: 'name', key: 'name', render: (v: string, r: any) => <a onClick={() => handleView(r.id)}>{v}</a> },
    { title: '类型', dataIndex: 'task_type', key: 'type', width: 130, render: (t: string) => {
      const tt = types.find(x => x.key === t);
      const colors: any = { detection: 'blue', obb: 'cyan', segmentation: 'green', classification: 'orange', keypoint: 'purple' };
      return tt ? <Tag color={colors[t] || 'blue'}>{tt.name}</Tag> : <Tag>{t}</Tag>;
    }},
    { title: '类别', dataIndex: 'classes', key: 'classes', render: (v: string) => {
      const cs = JSON.parse(v || '[]');
      if (cs.length <= 5) return <Space size={2} wrap>{cs.map((c: string, i: number) => <Tag key={i} style={{ marginBottom: 2, fontSize: 11 }}>{c}</Tag>)}</Space>;
      return (
        <Space size={2} wrap>
          {cs.slice(0, 5).map((c: string, i: number) => <Tag key={i} style={{ marginBottom: 2, fontSize: 11 }}>{c}</Tag>)}
          <Popover content={<div style={{ maxWidth: 400 }}><Space size={2} wrap>{cs.map((c: string, i: number) => <Tag key={i} style={{ fontSize: 11 }}>{c}</Tag>)}</Space></div>} title={`全部类别 (${cs.length})`} trigger="click" placement="bottomLeft">
            <Tag color="blue" style={{ cursor: 'pointer', fontSize: 11 }}>{cs.length - 5} 更多</Tag>
          </Popover>
        </Space>
      );
    }},
    { title: '图片', dataIndex: 'image_count', key: 'img', width: 60 },
    { title: '已标注', dataIndex: 'annotated_count', key: 'ann', width: 100, render: (v: number, r: any) => r.image_count ? <Progress percent={Math.round(v / r.image_count * 100)} size="small" format={() => `${v}/${r.image_count}`} /> : 0 },
    { title: '操作', key: 'action', width: 200, render: (_: any, r: any) => (
      <Space size="small">
        <Button size="small" type="primary" icon={<EditOutlined />} onClick={() => handleView(r.id)}>查看</Button>
        <Dropdown menu={{ items: [
          { key: 'coco', label: 'COCO JSON', onClick: () => { setSelectedProject(r); setExportFormat('coco'); setShowExport(true); setExportResult(null); } },
          { key: 'yolo', label: 'YOLO TXT', onClick: () => { setSelectedProject(r); setExportFormat('yolo'); setShowExport(true); setExportResult(null); } },
          { key: 'yolo_obb', label: 'YOLO-OBB', onClick: () => { setSelectedProject(r); setExportFormat('yolo_obb'); setShowExport(true); setExportResult(null); } },
          { key: 'dota', label: 'DOTA TXT', onClick: () => { setSelectedProject(r); setExportFormat('dota'); setShowExport(true); setExportResult(null); } },
          { key: 'coco_seg', label: 'COCO分割', onClick: () => { setSelectedProject(r); setExportFormat('coco_seg'); setShowExport(true); setExportResult(null); } },
          { key: 'png_mask', label: 'PNG掩码', onClick: () => { setSelectedProject(r); setExportFormat('png_mask'); setShowExport(true); setExportResult(null); } },
          { key: 'coco_kp', label: 'COCO关键点', onClick: () => { setSelectedProject(r); setExportFormat('coco_kp'); setShowExport(true); setExportResult(null); } },
          { key: 'csv', label: 'CSV分类', onClick: () => { setSelectedProject(r); setExportFormat('csv'); setShowExport(true); setExportResult(null); } },
          { type: 'divider' as const },
          { key: 'yolo_zip', label: 'YOLO数据集Zip下载', onClick: async () => {
            setYoloDownloadingId(r.id);
            try {
              const blob = await exportYoloZip(r.id);
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url; a.download = `yolo_${r.id}.zip`; a.click();
              URL.revokeObjectURL(url);
              message.success('YOLO 数据集已导出下载');
            } catch (e: any) { message.error(e.message || '导出失败'); }
            setYoloDownloadingId(null);
          } },
        ] }}>
          <Button size="small" icon={<ExportOutlined />} loading={yoloDownloadingId === r.id}>导出<DownOutlined /></Button>
        </Dropdown>
        <Button size="small" danger icon={<DeleteOutlined />} onClick={() => handleDelete(r.id)} />
      </Space>
    )},
  ];

  const issueTypeColor: Record<string, string> = {
    out_of_bounds: 'red', too_small: 'orange', invalid_class: 'magenta', overlap: 'volcano', missing: 'gold',
  };
  const issueTypeLabel: Record<string, string> = {
    out_of_bounds: '超出边界', too_small: '框过小', invalid_class: '类别错误', overlap: '重叠框', missing: '未标注',
  };
  const issueSuggestion: Record<string, string> = {
    out_of_bounds: '建议：调整框坐标至图片范围内',
    too_small: '建议：删除此框或重新标注更大的框',
    invalid_class: '建议：将类别ID修改为有效范围',
    overlap: '建议：删除其中一个重叠框，或合并为一个框',
    missing: '建议：为未标注图片添加标注',
  };
  const handleViewReviewDetail = async (w: any) => {
    setReviewDetailItem(w);
    setReviewDetailLoading(true);
    setReviewDetailImage('');
    try {
      const r = await fetchAnnotateItemImage(w.item_id);
      if (r.ok && r.data_url) setReviewDetailImage(r.data_url);
    } catch {}
    setReviewDetailLoading(false);
  };

  return (
    <div style={{ padding: '0 4px' }}>
      <input ref={quickFileRef} type="file" multiple accept="image/*" style={{ display: 'none' }} onChange={onQuickFilesPicked} />
      <Card style={{ marginBottom: 16 }}>
        <Title level={4} style={{ marginBottom: 4 }}><TagOutlined /> 数据标注</Title>
        <Text type="secondary">目标检测 / OBB 旋转框 / 语义分割 / 分类 — 支持 COCO / YOLO / DOTA 格式导出</Text>
      </Card>

      <Tabs activeKey={activeTab} onChange={setActiveTab} style={{ marginBottom: 16 }}>
        <Tabs.TabPane key="projects" tab={<Space><EditOutlined /> 项目管理</Space>}>
          <Row gutter={16} style={{ marginBottom: 16 }}>
        {types.map(t => {
          const icons: any = { detection: '🎯', obb: '🔄', segmentation: '🎨', classification: '📷', keypoint: '🧍' };
          return (
          <Col xs={12} sm={8} lg={4} key={t.key} style={{ marginBottom: 12 }}>
            <Card size="small" hoverable style={{ textAlign: 'center', height: '100%', cursor: 'pointer' }} onClick={() => { form.resetFields(); form.setFieldsValue({ task_type: t.key }); setShowCreate(true); }}>
              <div style={{ fontSize: 28, marginBottom: 4 }}>{icons[t.key] || '📋'}</div>
              <Text strong style={{ fontSize: 13 }}>{t.name}</Text>
              <br />
              <Text type="secondary" style={{ fontSize: 11 }}>{t.formats.join('/')}</Text>
            </Card>
          </Col>
          );
        })}
      </Row>

      <Card title={<Space><EditOutlined /> 标注项目</Space>} extra={<Space><Button type="primary" icon={<PlusOutlined />} onClick={() => setShowCreate(true)}>新建项目</Button><Button icon={<UploadOutlined />} onClick={handleQuickUpload} loading={quickUploading}>上传图片标注</Button><Button icon={<FolderOpenOutlined />} onClick={handleOpenImportDataset} loading={importLoading}>从数据集导入</Button></Space>}>
        <Space direction="vertical" style={{ width: '100%' }}>
          <Input.Search placeholder="搜索项目名或ID" value={projectSearch} onChange={e => setProjectSearch(e.target.value)} style={{ width: 300, marginBottom: 8 }} allowClear />
          <Table columns={columns} dataSource={projects.filter((p: any) => !projectSearch || p.name.toLowerCase().includes(projectSearch.toLowerCase()) || p.id.toLowerCase().includes(projectSearch.toLowerCase())).map((p, i) => ({ ...p, key: i }))} pagination={{ pageSize: 10 }} size="small" locale={{ emptyText: <Empty description="暂无标注项目" /> }} />
        </Space>
      </Card>

        </Tabs.TabPane>
        <Tabs.TabPane key="tools" tab={<Space><ThunderboltOutlined /> 辅助工具</Space>}>
      <Card size="small" style={{ marginBottom: 16 }}>
        <Space>
          <Text strong>当前标注项目：</Text>
          <Select
            value={activeProjectId || undefined}
            onChange={handleSelectProject}
            style={{ width: 300 }}
            placeholder="请选择一个标注项目"
            options={projects.map(p => ({ value: p.id, label: `${p.name} (${p.image_count}图)` }))}
          />
          {activeProjectId && <Tag color="green">已选中</Tag>}
          {!activeProjectId && <Tag color="orange">未选择</Tag>}
        </Space>
      </Card>
      <Row gutter={16} style={{ marginTop: 16 }}>
        <Col xs={24} lg={12}>
          <Card size="small" title={<Space><VideoCameraOutlined /> 视频片段标注</Space>}>
            <Space direction="vertical" style={{ width: '100%' }} size={8}>
              <Alert type="info" showIcon message="上传视频后可逐帧标注目标，支持跳帧标注和自动追踪" />
              <Form layout="vertical" size="small">
                <Form.Item label={`视频帧间隔（每 ${frameInterval} 帧标注一帧）`}>
                  <Slider min={1} max={30} value={frameInterval} onChange={setFrameInterval} marks={{ 1: '1', 5: '5', 10: '10', 30: '30' }} />
                </Form.Item>
                <Form.Item label="自动追踪相邻帧目标">
                  <Switch checked={autoTrack} onChange={setAutoTrack} />
                </Form.Item>
                <Form.Item label="模型预标注（自动检测目标）">
                  <Switch checked={aiPrelabel} onChange={setAiPrelabel} />
                </Form.Item>
                {aiPrelabel && (
                  <Form.Item label="预标注模型">
                    <Select
                      value={prelabelModel}
                      onChange={setPrelabelModel}
                      style={{ width: '100%' }}
                      options={prelabelModels.map(m => ({ value: m.name, label: m.display }))}
                      placeholder="选择用于自动检测的模型"
                    />
                  </Form.Item>
                )}
              </Form>
              <input ref={videoInputRef} type="file" accept="video/*" style={{ display: 'none' }}
                onChange={(e) => { const f = e.target.files?.[0]; if (f) handleVideoFile(f); e.target.value = ''; }} />
              <Button type="primary" icon={<VideoCameraOutlined />} block loading={videoUploading}
                onClick={() => { if (!activeProjectId) { message.warning('请先在上方选中一个标注项目'); return; } videoInputRef.current?.click(); }}>
                {videoUploading ? '正在提取帧...' : '选择视频开始标注'}
              </Button>
            </Space>
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card size="small" title={<Space><AuditOutlined /> 规则审核</Space>}>
            <Space direction="vertical" style={{ width: '100%' }} size={8}>
              <Alert type="info" showIcon message="规则检测标注质量：重叠框、超出边界、类别错误、漏标" />
              <Row gutter={8}>
                <Col span={8}><Statistic title="已审核" value={reviewResult?.reviewed || 0} suffix="项" /></Col>
                <Col span={8}><Statistic title="通过" value={reviewResult?.passed || 0} prefix={<CheckCircleOutlined />} valueStyle={{ color: '#52c41a' }} /></Col>
                <Col span={8}><Statistic title="待修正" value={reviewResult?.warning_count || 0} prefix={<WarningOutlined />} valueStyle={{ color: '#faad14' }} /></Col>
              </Row>
              <Form layout="vertical" size="small">
                <Form.Item label="审核严格度">
                  <Select value={strictness} onChange={setStrictness} options={[
                    { value: 'loose', label: '宽松 — 仅标记严重错误' },
                    { value: 'normal', label: '标准 — 标记常见错误' },
                    { value: 'strict', label: '严格 — 标记所有可疑标注' },
                  ]} />
                </Form.Item>
                <Form.Item label="IoU 阈值">
                  <InputNumber min={0.3} max={0.95} step={0.05} value={iouThreshold} onChange={(v) => setIouThreshold(v || 0.5)} style={{ width: '100%' }} />
                </Form.Item>
              </Form>
              <Button type="primary" icon={<ThunderboltOutlined />} block loading={reviewing} onClick={handleAIReview}>
                {reviewing ? '正在审核...' : '启动 AI 审核'}
              </Button>
              {reviewResult && (
                <div style={{ marginTop: 8 }}>
                  {selectedProject && (
                    <Tag color="blue" style={{ marginBottom: 4 }}>审核项目：{selectedProject.name}</Tag>
                  )}
                  {reviewResult.warnings?.length > 0 ? (
                    <Card size="small" style={{ maxHeight: 300, overflow: 'auto' }} title={<Text type="warning">审核问题 ({reviewResult.warnings.length})</Text>}>
                      {reviewResult.warnings.map((w: any, i: number) => (
                        <div key={i} style={{ marginBottom: 8, fontSize: 12, padding: 6, background: '#fafafa', borderRadius: 4, cursor: 'pointer' }} onClick={() => handleViewReviewDetail(w)}>
                          <Space>
                            <Text strong>{w.image_name}</Text>
                            <Button size="small" type="link" icon={<EyeOutlined />} style={{ padding: '0 4px', fontSize: 11 }}>查看详情</Button>
                          </Space>
                          <div style={{ marginTop: 4 }}>
                            {w.issues?.map((iss: any, j: number) => (
                              <div key={j} style={{ marginBottom: 2 }}>
                                <Tag color={issueTypeColor[iss.type] || 'default'} style={{ fontSize: 11 }}>
                                  {issueTypeLabel[iss.type] || iss.type}: {iss.detail}
                                </Tag>
                                <Text type="secondary" style={{ fontSize: 11, marginLeft: 4 }}>{issueSuggestion[iss.type] || ''}</Text>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </Card>
                  ) : (
                    <Alert type="success" showIcon message="所有标注均通过审核，未发现问题" style={{ marginTop: 8 }} />
                  )}
                </div>
              )}
            </Space>
          </Card>
        </Col>
      </Row>

      <Card size="small" style={{ marginTop: 16 }} title={<Space><ThunderboltOutlined /> AI自动标注（批量检测）</Space>}>
        <Space direction="vertical" style={{ width: '100%' }} size={8}>
          <Alert type="info" showIcon message="选择YOLO模型对项目内所有未标注图片自动检测并生成标注框，支持HBB和OBB" />
          <Row gutter={16}>
            <Col xs={24} sm={8}>
              <Form layout="vertical" size="small">
                <Form.Item label="检测模型">
                  <Select
                    value={autoAnnotateModel}
                    onChange={setAutoAnnotateModel}
                    style={{ width: '100%' }}
                    options={prelabelModels.map(m => ({ value: m.name, label: m.display }))}
                    placeholder="选择检测模型"
                  />
                </Form.Item>
              </Form>
            </Col>
            <Col xs={24} sm={8}>
              <Form layout="vertical" size="small">
                <Form.Item label={`置信度阈值 (${autoAnnotateConf.toFixed(2)})`}>
                  <Slider min={0.1} max={0.9} step={0.05} value={autoAnnotateConf} onChange={setAutoAnnotateConf} />
                </Form.Item>
              </Form>
            </Col>
            <Col xs={24} sm={8}>
              <Form layout="vertical" size="small">
                <Form.Item label="操作">
                  <Form.Item label="强制重新标注">
                  <Switch checked={autoAnnotateForce} onChange={setAutoAnnotateForce} />
                </Form.Item>
                <Button type="primary" icon={<ThunderboltOutlined />} block loading={autoAnnotating}
                    onClick={handleAutoAnnotate}
                    disabled={!activeProjectId}>
                    {autoAnnotating ? '正在自动标注...' : '开始AI自动标注'}
                  </Button>
                </Form.Item>
              </Form>
            </Col>
          </Row>
          {autoAnnotating && (
            <div style={{ textAlign: 'center', padding: 16 }}>
              <Spin tip="正在调用国产算力推理，请稍候..." />
            </div>
          )}
          {autoAnnotateResult && (
            <Card size="small" style={{ marginTop: 8 }}>
              <Row gutter={16}>
                <Col span={6}><Statistic title="总图片" value={autoAnnotateResult.total_images} /></Col>
                <Col span={6}><Statistic title="已标注" value={autoAnnotateResult.annotated} valueStyle={{ color: '#52c41a' }} /></Col>
                <Col span={6}><Statistic title="跳过" value={autoAnnotateResult.skipped} /></Col>
                <Col span={6}><Statistic title="总检测框" value={autoAnnotateResult.total_boxes} /></Col>
              </Row>
              {autoAnnotateResult.details?.length > 0 && (
                <Table size="small" style={{ marginTop: 8 }} pagination={{ pageSize: 5 }}
                  dataSource={autoAnnotateResult.details.map((d: any, i: number) => ({ ...d, key: i }))}
                  columns={[
                    { title: '图片', dataIndex: 'image', key: 'image' },
                    { title: '检测框数', dataIndex: 'boxes', key: 'boxes' },
                    { title: '标签', dataIndex: 'labels', key: 'labels', render: (v: string[]) => v?.map(l => <Tag key={l}>{l}</Tag>) },
                  ]}
                />
              )}
            </Card>
          )}
        </Space>
      </Card>

      <Card size="small" style={{ marginTop: 16 }} title={<Space><BulbOutlined /> 标注效率工具</Space>}>
        <Row gutter={16}>
          <Col xs={24} sm={8}>
            <Card size="small" hoverable>
              <Space direction="vertical" size={2}>
                <Text strong><ThunderboltOutlined /> 批量标注</Text>
                <Text type="secondary" style={{ fontSize: 12 }}>对相似图片自动复制标注</Text>
                <Button size="small" type="link" loading={batching} onClick={handleBatch}>开始批量</Button>
              </Space>
            </Card>
          </Col>
          <Col xs={24} sm={8}>
            <Card size="small" hoverable>
              <Space direction="vertical" size={2}>
                <Text strong><FileTextOutlined /> 质量报告</Text>
                <Text type="secondary" style={{ fontSize: 12 }}>生成标注质量统计报告</Text>
                <Button size="small" type="link" onClick={handleQualityReport}>生成报告</Button>
              </Space>
            </Card>
          </Col>
          <Col xs={24} sm={8}>
            <Card size="small" hoverable>
              <Space direction="vertical" size={2}>
                <Text strong><RadarChartOutlined /> 视频追踪</Text>
                <Text type="secondary" style={{ fontSize: 12 }}>SORT/ByteTrack 自动追踪</Text>
                <Button size="small" type="link" onClick={handleVideoTrack}>配置追踪</Button>
              </Space>
            </Card>
          </Col>
        </Row>
      </Card>
        </Tabs.TabPane>
        <Tabs.TabPane key="detail" tab={<Space><EyeOutlined /> 项目详情</Space>}>
      {projectDetail && selectedProject && (
        <Card title={`项目详情：${selectedProject.name}`} style={{ marginTop: 16 }}
          extra={<Space>
            <Button type="primary" icon={<EditOutlined />} onClick={() => handleManualAnnotate()}>手动标注</Button>
          </Space>}>
          <Row gutter={16} align="middle" style={{ marginBottom: 16 }}>
            <Col span={6}>
              <Space>
                <Text strong style={{ fontSize: 16 }}>{selectedProject.name}</Text>
                <Tag color="blue">{types.find(x => x.key === selectedProject.task_type)?.name || selectedProject.task_type}</Tag>
              </Space>
            </Col>
            <Col span={8}>
              <Space>
                <Text type="secondary">进度：</Text>
                <Progress percent={selectedProject.image_count ? Math.round(selectedProject.annotated_count / selectedProject.image_count * 100) : 0} style={{ width: 200 }} format={() => `${selectedProject.annotated_count}/${selectedProject.image_count}`} />
              </Space>
            </Col>
            <Col span={10} style={{ textAlign: 'right' }}>
              <Space>
                <Dropdown menu={{ items: [
                  { key: 'viz', label: '标注结果可视化', icon: <EyeOutlined />, onClick: handleVisualize },
                  { key: 'board', label: '进度看板', icon: <AuditOutlined />, onClick: () => { loadCollabData(activeProjectId); setShowBoard(true); } },
                  { key: 'members', label: '成员管理', icon: <TeamOutlined />, onClick: () => { loadCollabData(activeProjectId); setShowMembers(true); } },
                  { key: 'review', label: '规则审核', icon: <AuditOutlined />, onClick: () => setActiveTab('tools') },
                  { key: 'video', label: '视频标注', icon: <VideoCameraOutlined />, onClick: () => setActiveTab('tools') },
                ] }}>
                  <Button icon={<MoreOutlined />}>更多</Button>
                </Dropdown>
              </Space>
            </Col>
          </Row>
          {collabSnapshot && collabSnapshot.locks && collabSnapshot.locks.length > 0 && (
            <Alert type="info" style={{ marginBottom: 12 }} message={`实时协作：${collabSnapshot.locks.map((l: any) => `${l.locked_by} 正在标注 ${l.image_name}`).join('，')}`} />
          )}
          <Table size="small" dataSource={projectDetail.map((item: any, i: number) => ({ ...item, key: i }))} pagination={{ pageSize: 10 }}
            columns={[
              { title: '图片', dataIndex: 'image_name', key: 'name' },
              { title: '尺寸', key: 'size', render: (_: any, r: any) => `${r.width}×${r.height}` },
              { title: '状态', dataIndex: 'status', key: 'status', render: (s: string) => <Tag color={s === 'annotated' ? 'success' : 'default'}>{s}</Tag> },
              { title: '审核', key: 'rv', render: (_: any, r: any) => {
                const rs = r.review_status || 'pending';
                const colors: any = { pending: 'default', submitted: 'processing', approved: 'success', rejected: 'error' };
                return <Tag color={colors[rs]}>{rs}</Tag>;
              }},
              { title: '分配', key: 'as', render: (_: any, r: any) => r.assigned_to ? <Text type="secondary">{r.assigned_to}</Text> : <Tag>未分配</Tag> },
              { title: '锁定', key: 'lk', render: (_: any, r: any) => r.locked_by ? <Tag color="blue">{r.locked_by}</Tag> : null },
              { title: '标注数', key: 'ann', render: (_: any, r: any) => JSON.parse(r.annotations || '[]').length },
              { title: '操作', key: 'op', width: 140, render: (_: any, r: any) => (
                <Space size="small">
                  <Button size="small" type="link" icon={<EditOutlined />} onClick={() => handleManualAnnotate(r.key)}>标注</Button>
                  {(r.review_status === 'submitted') && <Button size="small" type="link" icon={<AuditOutlined />} onClick={() => setReviewModalItem(r)}>审核</Button>}
                </Space>
              ) },
            ]}
          />
        </Card>
      )}
        </Tabs.TabPane>
      </Tabs>

      <Modal title="新建标注项目" open={showCreate} onOk={handleCreate} onCancel={() => setShowCreate(false)} width={450}>
        <Form form={form} layout="vertical">
          <Form.Item name="name" label="项目名称" rules={[{ required: true }]}><Input placeholder="drone-detection" /></Form.Item>
          <Form.Item name="task_type" label="标注类型" rules={[{ required: true }]}>
            <Select>{types.map(t => <Select.Option key={t.key} value={t.key}>{t.name}</Select.Option>)}</Select>
          </Form.Item>
          <Form.Item name="classesStr" label="类别（逗号分隔）" rules={[{ required: true }]}><Input placeholder="plane, ship, vehicle, person" /></Form.Item>
        </Form>
      </Modal>

      <Modal title="上传图片直接标注" open={showQuickUpload} onCancel={() => setShowQuickUpload(false)} width={500}
        onOk={() => { setShowQuickUpload(false); if (quickFileRef.current) quickFileRef.current.click(); }}>
        <Form layout="vertical">
          <Form.Item label="标注类型">
            <Select value={quickTaskType} onChange={setQuickTaskType} style={{ width: '100%' }}>
              {types.map(t => <Select.Option key={t.key} value={t.key}>{t.name}</Select.Option>)}
            </Select>
          </Form.Item>
          <Form.Item label="类别（逗号分隔）">
            <Input value={quickClasses} onChange={(e) => setQuickClasses(e.target.value)} placeholder="object, car, person" />
          </Form.Item>
          <Form.Item label="上传后自动标注">
            <Space direction="vertical" style={{ width: '100%' }}>
              <Switch checked={quickAutoAnnotate} onChange={setQuickAutoAnnotate} />
              {quickAutoAnnotate && (
                <Row gutter={8}>
                  <Col span={14}>
                    <Text type="secondary" style={{ fontSize: 12 }}>检测模型</Text>
                    <Select size="small" value={quickAnnotateModel} onChange={setQuickAnnotateModel} style={{ width: '100%' }}
                      options={prelabelModels.map(m => ({ value: m.name, label: m.display }))} />
                  </Col>
                  <Col span={10}>
                    <Text type="secondary" style={{ fontSize: 12 }}>置信度: {quickAnnotateConf.toFixed(2)}</Text>
                    <Slider min={0.1} max={0.9} step={0.05} value={quickAnnotateConf} onChange={setQuickAnnotateConf} />
                  </Col>
                </Row>
              )}
            </Space>
          </Form.Item>
          <Text type="secondary">点击确定后选择图片文件</Text>
        </Form>
      </Modal>

      <Modal title={`导出标注 — ${selectedProject?.name || ''}`} open={showExport} onOk={handleExport} onCancel={() => setShowExport(false)} width={600} confirmLoading={loading}>
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          <Form layout="inline">
            <Form.Item label="导出格式">
              <Select value={exportFormat} onChange={setExportFormat} style={{ width: 200 }}
                options={[{ value: 'coco', label: 'COCO JSON' }, { value: 'yolo', label: 'YOLO TXT' }, { value: 'yolo_obb', label: 'YOLO-OBB' }, { value: 'dota', label: 'DOTA TXT' }, { value: 'coco_seg', label: 'COCO分割' }, { value: 'png_mask', label: 'PNG掩码' }, { value: 'coco_kp', label: 'COCO关键点' }, { value: 'csv', label: 'CSV分类' }]} />
            </Form.Item>
          </Form>
          {exportResult && exportResult.ok && (
            <Card size="small">
              <Descriptions size="small" column={2}>
                <Descriptions.Item label="格式"><Tag color="blue">{exportResult.format}</Tag></Descriptions.Item>
                <Descriptions.Item label="标注数">{exportResult.count}</Descriptions.Item>
                {exportResult.classes && <Descriptions.Item label="类别" span={2}>{exportResult.classes.map((c: string, i: number) => <Tag key={i}>{c}</Tag>)}</Descriptions.Item>}
              </Descriptions>
              <Divider style={{ margin: '8px 0' }} />
              <Text type="secondary" style={{ fontSize: 12 }}>导出数据预览：</Text>
              <pre style={{ background: '#1e1e1e', color: '#d4d4d4', padding: 8, borderRadius: 4, fontSize: 11, maxHeight: 200, overflow: 'auto', marginTop: 4 }}>
                {JSON.stringify(exportResult.data?.slice?.(0, 3) || exportResult.data, null, 2)}
              </pre>
            </Card>
          )}
        </Space>
      </Modal>

      <Modal title={`质量报告 — ${selectedProject?.name || ''}`} open={showReport} onCancel={() => setShowReport(false)} footer={<Button onClick={() => setShowReport(false)}>关闭</Button>} width={700}>
        {reportResult && (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <Row gutter={16}>
              <Col span={6}><Statistic title="图片总数" value={reportResult.total_images} /></Col>
              <Col span={6}><Statistic title="已标注" value={reportResult.annotated} valueStyle={{ color: '#52c41a' }} /></Col>
              <Col span={6}><Statistic title="待标注" value={reportResult.pending} valueStyle={{ color: '#faad14' }} /></Col>
              <Col span={6}><Statistic title="进度" value={reportResult.progress} suffix="%" /></Col>
            </Row>
            <Row gutter={16}>
              <Col span={8}><Statistic title="总标注数" value={reportResult.total_annotations} /></Col>
              <Col span={8}><Statistic title="平均/图" value={reportResult.avg_per_image} /></Col>
              <Col span={8}><Statistic title="范围" value={`${reportResult.min_per_image}-${reportResult.max_per_image}`} /></Col>
            </Row>
            <Card size="small" title="类别分布">
              {Object.entries(reportResult.class_distribution || {}).map(([cls, cnt]: [string, any]) => (
                <div key={cls} style={{ display: 'flex', alignItems: 'center', marginBottom: 4 }}>
                  <Tag color="blue" style={{ width: 80, textAlign: 'center' }}>{cls}</Tag>
                  <Progress percent={Math.round(cnt / reportResult.total_annotations * 100)} format={() => `${cnt} 条`} style={{ flex: 1, marginLeft: 8 }} />
                </div>
              ))}
              {Object.keys(reportResult.class_distribution || {}).length === 0 && <Empty description="暂无标注数据" />}
            </Card>
          </Space>
        )}
      </Modal>

      <Modal title={`视频追踪配置 — ${selectedProject?.name || ''}`} open={showTrack} onCancel={() => setShowTrack(false)} footer={<Button onClick={() => setShowTrack(false)}>关闭</Button>} width={600}>
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          <Form layout="vertical">
            <Form.Item label="追踪算法">
              <Select value={tracker} onChange={setTracker} options={[
                { value: 'bytetrack', label: 'ByteTrack — 高性能多目标追踪，适合密集场景' },
                { value: 'sort', label: 'SORT — 经典卡尔曼滤波追踪，适合稀疏场景' },
                { value: 'deepsort', label: 'DeepSORT — 深度特征关联追踪，适合遮挡场景' },
              ]} />
            </Form.Item>
            <Form.Item label={`帧间隔（每 ${frameInterval} 帧追踪一次）`}>
              <Slider min={1} max={30} value={frameInterval} onChange={setFrameInterval} />
            </Form.Item>
          </Form>
          {trackResult && (
            <Card size="small">
              <Descriptions size="small" column={1}>
                <Descriptions.Item label="追踪器">{trackResult.tracker}</Descriptions.Item>
                <Descriptions.Item label="说明">{trackResult.tracker_desc}</Descriptions.Item>
                <Descriptions.Item label="可用帧数">{trackResult.frame_count}</Descriptions.Item>
                <Descriptions.Item label="已标注帧">{trackResult.annotated_frames}</Descriptions.Item>
              </Descriptions>
              <Alert type="success" showIcon style={{ marginTop: 8 }} message={trackResult.message} />
            </Card>
          )}
        </Space>
      </Modal>

      <Modal title={`标注结果可视化 — ${vizData?.project_name || selectedProject?.name || ''}`}
        open={showViz} onCancel={() => setShowViz(false)} footer={<Button onClick={() => setShowViz(false)}>关闭</Button>} width={1100}>
        {vizLoading ? (
          <div style={{ textAlign: 'center', padding: 60 }}><Spin size="large" tip="正在生成标注可视化..." /></div>
        ) : vizData ? (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <Row gutter={16}>
              <Col span={6}><Statistic title="图片总数" value={vizData.total_images} /></Col>
              <Col span={6}><Statistic title="已标注" value={vizData.annotated_images} valueStyle={{ color: '#52c41a' }} /></Col>
              <Col span={6}><Statistic title="标注类型" value={vizData.task_type} /></Col>
              <Col span={6}>
                <div><Text type="secondary">类别图例</Text></div>
                <Space wrap size={4} style={{ marginTop: 4 }}>
                  {vizData.classes?.map((cls: string, i: number) => (
                    <Tag key={i} color="blue" style={{ borderLeft: `4px solid ${VIZ_COLORS[i % VIZ_COLORS.length]}` }}>{cls}</Tag>
                  ))}
                </Space>
              </Col>
            </Row>
            <Divider style={{ margin: '4px 0' }} />
            <Row gutter={[12, 12]}>
              {vizData.results?.map((item: any, i: number) => (
                <Col xs={24} sm={12} lg={8} key={i}>
                  <Card size="small" styles={{ body: { padding: 4, background: '#0d0d0d' } }}
                    title={<Space size={4}><Text style={{ fontSize: 12 }}>{item.image_name}</Text>{item.status === 'annotated' ? <Tag color="success" style={{ fontSize: 10 }}>{item.annotation_count} 标注</Tag> : <Tag style={{ fontSize: 10 }}>未标注</Tag>}</Space>}>
                    {item.data_url ? (
                      <AntImage src={item.data_url} width="100%" style={{ borderRadius: 4 }} />
                    ) : (
                      <div style={{ height: 150, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <Text type="secondary">{item.error || '图片未找到'}</Text>
                      </div>
                    )}
                  </Card>
                </Col>
              ))}
            </Row>
          </Space>
        ) : (
          <Empty description="暂无可视化数据" />
        )}
      </Modal>

      <Modal
        title={<Space><EditOutlined /> 手动标注 — {selectedProject?.name || ''} {currentUser && <Tag color="blue">{currentUser}</Tag>}</Space>}
        open={showManual}
        onCancel={() => {
          if (!manualSaved && manualBoxes.length > 0) {
            const ok = window.confirm('有未保存的修改，确定关闭？');
            if (!ok) return;
          }
          setShowManual(false);
        }}
        width={1100}
        footer={null}
      >
        {manualLoading ? (
          <div style={{ textAlign: 'center', padding: 60 }}><Spin size="large" tip="加载图片中..." /></div>
        ) : manualImg ? (
          <Space direction="vertical" style={{ width: '100%' }} size={8}>
            <Row gutter={8} align="middle">
              <Col span={12}>
                <Space>
                  <Text strong>{manualImg.image_name}</Text>
                  <Tag color="blue">{manualIdx + 1}/{manualItems.length}</Tag>
                  <Tag color={manualBoxes.filter(b => !(b as any).__temp).length > 0 ? 'success' : 'default'}>
                    {manualBoxes.filter(b => !(b as any).__temp).length} 标注
                  </Tag>
                  {!manualSaved && <Tag color="orange">未保存</Tag>}
                  {manualSaved && <Tag color="green">已保存</Tag>}
                </Space>
              </Col>
              <Col span={12} style={{ textAlign: 'right' }}>
                <Space size={4}>
                  <Select size="small" value={manualMode} onChange={(v) => { setManualMode(v); setPolyDraft([]); setLineDraft([]); }} style={{ width: 100 }}
                    options={[
                      { value: 'box', label: '矩形框' },
                      { value: 'polygon', label: '多边形' },
                      { value: 'point', label: '点标注' },
                      { value: 'line', label: '直线' },
                      { value: 'keypoint', label: '关键点' },
                      { value: 'brush', label: '画笔' },
                      { value: 'classification', label: '分类' },
                    ]} />
                  {manualMode === 'brush' && (
                    <Space size={2}>
                      <Text type="secondary" style={{ fontSize: 11 }}>粗细</Text>
                      <Slider min={1} max={50} value={brushSize} onChange={setBrushSize} style={{ width: 80 }} />
                      <Text style={{ fontSize: 11 }}>{brushSize}</Text>
                    </Space>
                  )}
                  <Button size="small" onClick={handleUndo} disabled={manualHistIdx <= 0} title="撤销 (Ctrl+Z)">↶</Button>
                  <Button size="small" onClick={handleRedo} disabled={manualHistIdx >= manualHistory.length - 1} title="重做 (Ctrl+Y)">↷</Button>
                  <Button size="small" onClick={() => setManualZoom(z => Math.max(0.5, z - 0.25))} title="缩小">−</Button>
                  <Text type="secondary" style={{ fontSize: 12 }}>{Math.round(manualZoom * 100)}%</Text>
                  <Button size="small" onClick={() => setManualZoom(z => Math.min(5, z + 0.25))} title="放大">+</Button>
                  <Button size="small" onClick={() => setManualZoom(1)} title="重置缩放">1:1</Button>
                  <Button size="small" type={magnifierOn ? 'primary' : 'default'} onClick={() => setMagnifierOn(!magnifierOn)} title="放大镜">🔍</Button>
                  {magnifierOn && <Select size="small" value={magnifierZoom} onChange={setMagnifierZoom} style={{ width: 60 }} options={[{value:2,label:'2x'},{value:3,label:'3x'},{value:5,label:'5x'},{value:8,label:'8x'}]} />}
                  <Button size="small" onClick={handleDuplicateBox} disabled={manualSel < 0} title="复制框 (Ctrl+D)">复制</Button>
                  <Button size="small" danger onClick={handleClearAll} disabled={manualBoxes.length === 0}>清空</Button>
                </Space>
              </Col>
            </Row>

            <Row gutter={12}>
              <Col span={17}>
                <div style={{ textAlign: 'center', background: '#0d0d0d', borderRadius: 8, padding: 8, minHeight: 300, position: 'relative' }}>
                  <canvas
                    ref={canvasRef}
                    onMouseDown={handleCanvasMouseDown}
                    onMouseMove={(e) => { handleCanvasMouseMove(e); handleCanvasCursor(e); handleMagnifier(e); }}
                    onMouseUp={handleCanvasMouseUp}
                    onMouseLeave={() => { handleCanvasMouseUp(); const mag = magnifierRef.current; if (mag?.parentElement) mag.parentElement.style.display = 'none'; }}
                    onWheel={(e) => { e.preventDefault(); const delta = e.deltaY > 0 ? -0.2 : 0.2; setManualZoom(z => Math.max(0.5, Math.min(5, z + delta))); }}
                    onDoubleClick={() => setManualZoom(z => z >= 2 ? 1 : z * 2)}
                    style={{ cursor: 'crosshair', borderRadius: 4, maxWidth: '100%' }}
                  />
                  {magnifierOn && (
                    <div style={{ position: 'absolute', display: 'none', pointerEvents: 'none', zIndex: 100, border: '2px solid #00ff00', borderRadius: '50%', overflow: 'hidden', boxShadow: '0 0 10px rgba(0,255,0,0.5)' }}>
                      <canvas ref={magnifierRef} />
                    </div>
                  )}
                </div>
                {manualMode === 'classification' && manualImg && (
                  <Card size="small" title="图像分类标注" type="inner" style={{ marginTop: 8 }}>
                    <Space direction="vertical" style={{ width: '100%' }}>
                      <Text type="secondary">选择当前图片的类别：</Text>
                      <Select style={{ width: '100%' }} value={manualBoxes.find(b => b.type === 'classification')?.class_id ?? -1}
                        onChange={async (v) => {
                          const next = manualBoxes.filter(b => b.type !== 'classification');
                          if (v >= 0) next.push({ type: 'classification', class_id: v });
                          setManualBoxes(next);
                          pushHistory(next);
                          const anns = next.filter(b => !(b as any).__temp).map(b => {
                            const base: any = { class_id: b.class_id, type: b.type || 'box' };
                            if (b.type === 'polygon') base.points = b.points;
                            else if (b.type === 'point') base.point = b.point;
                            else if (b.type === 'line') base.points = b.points;
                            else if (b.type === 'keypoint') base.points = b.points;
                            else if (b.type === 'brush') base.points = b.points;
                            else if (b.type === 'classification') base.type = 'classification';
                            else { base.bbox = b.bbox; base.angle = b.angle || 0; }
                            return base;
                          });
                          try {
                            const r = await saveAnnotation(manualImg.item_id, anns);
                            if (r.ok) { message.success('分类已保存'); setManualSaved(true); }
                          } catch (e: any) { message.error(e.message || '保存失败'); }
                        }}
                        options={[{ value: -1, label: '未分类' }, ...manualClasses.map((c, i) => ({ value: i, label: `${i}: ${c}` }))]}
                      />
                    </Space>
                  </Card>
                )}
                {manualSel >= 0 && manualBoxes[manualSel] && !(manualBoxes[manualSel] as any).__temp && (
                  <Card size="small" title="选中标注框" type="inner" style={{ marginTop: 8 }}>
                    <Row gutter={8} align="middle">
                      <Col span={5}>
                        <Text type="secondary" style={{ fontSize: 11 }}>{(manualBoxes[manualSel] as any).type ? '类型' : '位置'}</Text>
                        <br />
                        <Text style={{ fontSize: 12 }}>{(manualBoxes[manualSel] as any).type === 'polygon' ? '多边形' :
                          (manualBoxes[manualSel] as any).type === 'point' ? '点标注' :
                          (manualBoxes[manualSel] as any).type === 'line' ? '直线' :
                          (manualBoxes[manualSel] as any).type === 'keypoint' ? '关键点' :
                          (manualBoxes[manualSel] as any).type === 'brush' ? '画笔' :
                          `${Math.round(manualBoxes[manualSel].bbox[0])}, ${Math.round(manualBoxes[manualSel].bbox[1])}`}</Text>
                      </Col>
                      <Col span={5}>
                        <Text type="secondary" style={{ fontSize: 11 }}>{(manualBoxes[manualSel] as any).type ? '详情' : '大小'}</Text>
                        <br />
                        <Text style={{ fontSize: 12 }}>{(manualBoxes[manualSel] as any).type === 'polygon' ? `${manualBoxes[manualSel].points.length}点` :
                          (manualBoxes[manualSel] as any).type === 'point' ? `(${Math.round(manualBoxes[manualSel].point[0])},${Math.round(manualBoxes[manualSel].point[1])})` :
                          (manualBoxes[manualSel] as any).type === 'line' ? `${Math.round(Math.hypot(manualBoxes[manualSel].points[1][0]-manualBoxes[manualSel].points[0][0], manualBoxes[manualSel].points[1][1]-manualBoxes[manualSel].points[0][1]))}px` :
                          (manualBoxes[manualSel] as any).type === 'keypoint' ? `${manualBoxes[manualSel].points.filter((p:number[])=>p[0]>=0).length}/17` :
                          (manualBoxes[manualSel] as any).type === 'brush' ? `${manualBoxes[manualSel].points.length}点` :
                          `${Math.round(manualBoxes[manualSel].bbox[2])}×${Math.round(manualBoxes[manualSel].bbox[3])}`}</Text>
                      </Col>
                      <Col span={8}>
                        <Text type="secondary" style={{ fontSize: 11 }}>类别</Text>
                        <br />
                        <Select
                          value={manualBoxes[manualSel].class_id}
                          onChange={(v) => {
                            const next = [...manualBoxes];
                            next[manualSel] = { ...next[manualSel], class_id: v };
                            setManualBoxes(next);
                            pushHistory(next);
                          }}
                          size="small"
                          style={{ width: '100%' }}
                          options={manualClasses.map((c: string, i: number) => ({ value: i, label: `${i}: ${c}` }))}
                        />
                      </Col>
                      <Col span={6} style={{ textAlign: 'right' }}>
                        <Space size={4}>
                          <Button size="small" onClick={handleDuplicateBox}>复制</Button>
                          <Button size="small" danger icon={<DeleteOutlined />} onClick={handleDeleteBox}>删除</Button>
                        </Space>
                      </Col>
                    </Row>
                    <Row gutter={8} style={{ marginTop: 8 }}>
                      <Col span={24}>
                        <Text type="secondary" style={{ fontSize: 11 }}>属性标签</Text>
                        <Space size={8} style={{ marginLeft: 8 }}>
                          {[
                            { key: 'occluded', label: '遮挡' },
                            { key: 'truncated', label: '截断' },
                            { key: 'difficult', label: '难例' },
                            { key: 'group', label: '群组' },
                          ].map(({ key, label }) => (
                            <span key={key}>
                              <Switch
                                size="small"
                                checked={!!(manualBoxes[manualSel] as any).attributes?.[key]}
                                onChange={(checked) => {
                                  const next = [...manualBoxes];
                                  const attrs = { ...((next[manualSel] as any).attributes || {}) };
                                  if (checked) attrs[key] = true; else delete attrs[key];
                                next[manualSel] = { ...next[manualSel], attributes: attrs };
                                setManualBoxes(next);
                                pushHistory(next);
                              }}
                            />
                            <Text style={{ fontSize: 10, marginLeft: 2, marginRight: 4 }}>{label}</Text>
                            </span>
                          ))}
                        </Space>
                        <Text type="secondary" style={{ fontSize: 10, marginLeft: 8 }}>遮挡/截断/难例/群组</Text>
                      </Col>
                    </Row>
                  </Card>
                )}
              </Col>

              <Col span={7}>
                <Card size="small" title={<Space><Text strong style={{ fontSize: 12 }}>标注列表</Text><Tag>{manualBoxes.filter(b => !(b as any).__temp).length}</Tag></Space>}
                  styles={{ body: { maxHeight: 320, overflow: 'auto', padding: 4 } }}>
                  <Space direction="vertical" style={{ width: '100%' }} size={2}>
                    {manualBoxes.filter(b => !(b as any).__temp).map((box, i) => {
      const color = BOX_COLORS[box.class_id % BOX_COLORS.length];
                      return (
                        <div
                          key={i}
                          onClick={() => setManualSel(manualBoxes.indexOf(box))}
                          style={{
                            cursor: 'pointer', padding: '4px 8px', borderRadius: 4,
                            background: manualSel === manualBoxes.indexOf(box) ? '#e6f7ff' : 'transparent',
                            border: manualSel === manualBoxes.indexOf(box) ? '1px solid #1890ff' : '1px solid transparent',
                            borderLeft: `3px solid ${color}`,
                            fontSize: 12,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <Text style={{ fontSize: 12, flexShrink: 0 }}>#{i}</Text>
                            <Select
                              size="small"
                              value={box.class_id}
                              onChange={(v) => {
                                const realIdx = manualBoxes.indexOf(box);
                                const next = [...manualBoxes];
                                next[realIdx] = { ...next[realIdx], class_id: v };
                                setManualBoxes(next);
                                pushHistory(next);
                                setManualSaved(false);
                              }}
                              style={{ width: 90, fontSize: 11, marginLeft: 4 }}
                              options={manualClasses.map((c: string, ci: number) => ({ value: ci, label: `${ci}:${c}` }))}
                            />
                            <Text type="secondary" style={{ fontSize: 11, marginLeft: 4 }}>
                              {box.type === 'polygon' ? `多边形${box.points.length}点` :
                               box.type === 'point' ? `点(${Math.round(box.point[0])},${Math.round(box.point[1])})` :
                               box.type === 'line' ? `直线${Math.round(Math.hypot(box.points[1][0]-box.points[0][0], box.points[1][1]-box.points[0][1]))}px` :
                               box.type === 'keypoint' ? `关键点${box.points.filter((p:number[])=>p[0]>=0).length}/17` :
                               box.type === 'brush' ? `画笔${box.points.length}点` :
                               `${Math.round(box.bbox[2])}x${Math.round(box.bbox[3])}`}
                            </Text>
                          </div>
                        </div>
                      );
                    })}
                    {manualBoxes.filter(b => !(b as any).__temp).length === 0 && (
                      <Text type="secondary" style={{ fontSize: 12, padding: 8 }}>暂无标注框，在图片上拖拽创建</Text>
                    )}
                  </Space>
                </Card>

                <Card size="small" title={<Text strong style={{ fontSize: 12 }}>标签管理</Text>} style={{ marginTop: 8 }}>
                  <Select
                    value={manualClass}
                    onChange={setManualClass}
                    style={{ width: '100%', marginBottom: 6 }}
                    options={manualClasses.map((c: string, i: number) => ({ value: i, label: `${i}: ${c}` }))}
                  />
                  <Space.Compact style={{ width: '100%' }}>
                    <Input size="small" placeholder="新标签名" value={newClassInput} onChange={(e) => setNewClassInput(e.target.value)}
                      onPressEnter={async () => {
                        if (!newClassInput.trim()) return;
                        const next = [...manualClasses, newClassInput.trim()];
                        setManualClasses(next);
                        setNewClassInput('');
                        setManualClass(next.length - 1);
                        if (selectedProject) await updateAnnotateClasses(selectedProject.id, next);
                      }} />
                    <Button size="small" type="primary" onClick={async () => {
                      if (!newClassInput.trim()) return;
                      const next = [...manualClasses, newClassInput.trim()];
                      setManualClasses(next);
                      setNewClassInput('');
                      setManualClass(next.length - 1);
                      if (selectedProject) await updateAnnotateClasses(selectedProject.id, next);
                    }}>+</Button>
                  </Space.Compact>
                  <div style={{ marginTop: 6 }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, maxHeight: classExpanded ? 200 : 80, overflow: 'auto', transition: 'max-height 0.3s' }}>
                      {(classExpanded ? manualClasses : manualClasses.slice(0, 10)).map((c: string, i: number) => (
                        <Space key={i} size={2} style={{ marginBottom: 2 }}>
                          {editingClass === i ? (
                            <Space.Compact size="small">
                              <Input size="small" autoFocus value={editClassValue} style={{ width: 70, fontSize: 11 }}
                                onChange={(e) => setEditClassValue(e.target.value)}
                                onPressEnter={async () => {
                                  if (editClassValue.trim()) {
                                    const next = [...manualClasses]; next[i] = editClassValue.trim();
                                    setManualClasses(next); setEditingClass(-1);
                                    if (selectedProject) await updateAnnotateClasses(selectedProject.id, next);
                                  }
                                }}
                              />
                              <Button size="small" type="primary" onClick={async () => {
                                if (editClassValue.trim()) {
                                  const next = [...manualClasses]; next[i] = editClassValue.trim();
                                  setManualClasses(next); setEditingClass(-1);
                                  if (selectedProject) await updateAnnotateClasses(selectedProject.id, next);
                                }
                              }}>确定</Button>
                            </Space.Compact>
                          ) : (
                            <Tag color={manualClass === i ? 'green' : 'default'} style={{ cursor: 'pointer', fontSize: 11, margin: 0 }}
                              onClick={() => setManualClass(i)}
                              closable
                              onClose={(e) => { e.preventDefault(); const next = manualClasses.filter((_, idx) => idx !== i); setManualClasses(next); if (manualClass >= next.length) setManualClass(0); if (selectedProject) updateAnnotateClasses(selectedProject.id, next); }}
                            >
                              {i}:{c}
                            </Tag>
                          )}
                          {editingClass !== i && (
                            <Button size="small" type="link" style={{ padding: '0 2px', fontSize: 10 }} onClick={() => { setEditingClass(i); setEditClassValue(c); }}>编辑</Button>
                          )}
                        </Space>
                      ))}
                    </div>
                    {manualClasses.length > 10 && (
                      <div style={{ textAlign: 'center', marginTop: 4 }}>
                        <Button size="small" type="link" onClick={() => setClassExpanded(!classExpanded)}>
                          {classExpanded ? '收起' : `展开全部 (${manualClasses.length})`}
                        </Button>
                      </div>
                    )}
                  </div>
                </Card>

                <Card size="small" title={<Text strong style={{ fontSize: 12 }}>图片描述</Text>} style={{ marginTop: 8 }}>
                  <Input.TextArea
                    value={manualDescription}
                    onChange={(e) => { setManualDescription(e.target.value); setManualSaved(false); }}
                    placeholder="输入图片文本描述..."
                    autoSize={{ minRows: 3, maxRows: 6 }}
                    style={{ fontSize: 12, marginBottom: 6 }}
                  />
                  <Space size={4}>
                    <Button size="small" type="primary" loading={descLoading} onClick={async () => {
                      if (!manualItems[manualIdx]) return;
                      setDescLoading(true);
                      try {
                        const r = await autoAnnotateDescribe(manualItems[manualIdx].id);
                        if (r.ok) { setManualDescription(r.description); message.success('自动描述已生成'); }
                        else { message.error(r.error || '生成失败'); }
                      } catch (e: any) { message.error(e.message || '生成失败'); }
                      setDescLoading(false);
                    }}>自动描述</Button>
                    <Button size="small" onClick={async () => {
                      if (!manualItems[manualIdx]) return;
                      try {
                        await updateAnnotateDescription(manualItems[manualIdx].id, manualDescription);
                        message.success('描述已保存');
                      } catch (e: any) { message.error(e.message || '保存失败'); }
                    }}>保存描述</Button>
                  </Space>
                </Card>
              </Col>
            </Row>

            <Alert
              type="info"
              showIcon
              message={
                <Text style={{ fontSize: 11 }}>
                  {manualMode === 'box' && '拖拽画框 · 滚轮缩放 · 双击2x放大 · 角点缩放 · 绿色手柄旋转 · Delete删除 · Ctrl+Z撤销 · ←→翻页'}
                  {manualMode === 'polygon' && '点击添加顶点 · 双击/右键完成多边形 · 至少3个点 · Delete删除 · Ctrl+Z撤销'}
                  {manualMode === 'point' && '点击放置点标注 · 适用于计数/定位 · Delete删除 · Ctrl+Z撤销 · ←→翻页'}
                  {manualMode === 'line' && '点击两个点画直线 · 适用于车道线/边缘 · Delete删除 · Ctrl+Z撤销'}
                  {manualMode === 'keypoint' && '依次点击17个人体关键点 · 自动跳到下一个未标注点 · Delete删除'}
                  {manualMode === 'brush' && '按住鼠标拖动涂抹 · 适用于精细分割 · Delete删除 · Ctrl+Z撤销'}
                </Text>
              }
              style={{ marginTop: 4 }}
            />

            <div style={{ textAlign: 'center' }}>
              <Space wrap>
                <Button type="dashed" icon={<PlusOutlined />} onClick={handleClaim}>领取下一张</Button>
                <Button onClick={handleManualPrev} disabled={manualIdx === 0}>← 上一张</Button>
                <Button type="primary" onClick={handleSaveManual} disabled={manualSaved}>保存</Button>
                <Button onClick={async () => { await handleSaveManual(); if (manualIdx < manualItems.length - 1) handleManualNext(); }}
                  disabled={manualIdx >= manualItems.length - 1}>
                  保存并下一张 →
                </Button>
                <Button onClick={handleManualNext} disabled={manualIdx >= manualItems.length - 1}>下一张 →</Button>
                <Divider type="vertical" />
                <Space>
                  <Switch size="small" checked={autoAnnotateForce} onChange={setAutoAnnotateForce} />
                  <Text type="secondary" style={{ fontSize: 12 }}>强制重新标注</Text>
                </Space>
                <Button icon={<ThunderboltOutlined />} loading={autoAnnotating}
                  onClick={async () => {
                    if (!activeProjectId) return;
                    setAutoAnnotating(true);
                    try {
                      const r = await autoAnnotateImages(activeProjectId, autoAnnotateModel, autoAnnotateConf, 640, 0.45, !autoAnnotateForce);
                      if (r.ok) {
                        message.success(`AI标注完成：${r.annotated}/${r.total_images}张，${r.total_boxes}个框`);
                        if (activeProjectId) {
                          const pr = await fetchAnnotateProject(activeProjectId);
                          if (pr.ok) { setProjectDetail(pr.items || []); setManualItems(pr.items || []); loadManualImage(manualIdx, pr.items || []); }
                        }
                      } else { message.error(r.error || 'AI标注失败'); }
                    } catch (e: any) { message.error(e.message || 'AI标注失败'); }
                    setAutoAnnotating(false);
                  }}>AI自动标注</Button>
                <Select size="small" value={autoAnnotateModel} onChange={setAutoAnnotateModel} style={{ width: 130 }}
                  options={prelabelModels.map(m => ({ value: m.name, label: m.display }))} />
                <Text type="secondary" style={{ fontSize: 11 }}>置信度</Text>
                <Slider min={0.1} max={0.9} step={0.05} value={autoAnnotateConf} onChange={setAutoAnnotateConf} style={{ width: 80 }} />
                <Divider type="vertical" />
                <Button type="primary" danger onClick={handleSubmitItem} disabled={!manualImg?.item_id}>提交审核</Button>
                <Button icon={<ExportOutlined />} loading={exportLoading} onClick={async () => {
                  if (!activeProjectId) { message.warning('无项目信息'); return; }
                  setExportLoading(true);
                  try {
                    const blob = await exportYoloZip(activeProjectId);
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `yolo_${activeProjectId}.zip`;
                    a.click();
                    URL.revokeObjectURL(url);
                    message.success('YOLO 数据集已导出下载');
                  } catch (e: any) { message.error(e.message || '导出失败'); }
                  setExportLoading(false);
                }}>导出 YOLO</Button>
              </Space>
            </div>
          </Space>
        ) : (
          <Empty description="暂无图片" />
        )}
      </Modal>

      <Modal title="从服务器数据集导入图片" open={showImportDataset} onCancel={() => setShowImportDataset(false)} width={640}
        footer={[
          <Button key="cancel" onClick={() => setShowImportDataset(false)}>取消</Button>,
          <Button key="ok" type="primary" loading={importing} onClick={handleImportDataset}>导入并标注</Button>,
        ]}>
        {importLoading ? <div style={{ textAlign: 'center', padding: 40 }}>加载数据集列表...</div> : (
          <Form layout="vertical">
            <Form.Item label="选择数据集">
              <Select value={selDataset} onChange={setSelDataset} style={{ width: '100%' }}>
                {importDatasets.map((ds: any) => (
                  <Select.Option key={ds.name} value={ds.name}>
                    {ds.name} ({ds.total_count} 图, {ds.classes?.length || 0} 类{ds.task ? `, ${ds.task}` : ''})
                  </Select.Option>
                ))}
              </Select>
            </Form.Item>
            <Form.Item label="图片来源">
              <Select value={importSplit} onChange={setImportSplit} style={{ width: 200 }}>
                <Select.Option value="train">训练集 (train)</Select.Option>
                <Select.Option value="val">验证集 (val)</Select.Option>
              </Select>
            </Form.Item>
            <Form.Item label="最大导入数量（0=全部）">
              <InputNumber value={importMaxImages} onChange={(v) => setImportMaxImages(v || 0)} min={0} max={5000} style={{ width: 200 }} />
            </Form.Item>
            <Form.Item label="标注任务类型">
              <Select value={importTaskType} onChange={setImportTaskType} style={{ width: 300 }}>
                <Select.Option value="detection">目标检测 (HBB)</Select.Option>
                <Select.Option value="obb">旋转目标检测 (OBB)</Select.Option>
                <Select.Option value="segmentation">语义分割</Select.Option>
                <Select.Option value="classification">图像分类</Select.Option>
                <Select.Option value="keypoint">关键点检测</Select.Option>
              </Select>
            </Form.Item>
            <Form.Item label="类别名称（逗号分隔，留空则用数据集默认类别）">
              <Input value={importClasses} onChange={(e) => setImportClasses(e.target.value)} placeholder="如: person,car,bus" />
            </Form.Item>
            {selDataset && importDatasets.find((d: any) => d.name === selDataset)?.classes?.length > 0 && (
              <Alert type="info" showIcon message={`该数据集默认类别: ${importDatasets.find((d: any) => d.name === selDataset)?.classes?.join(', ')}`} />
            )}
          </Form>
        )}
      </Modal>

      <Modal title="审核标注" open={!!reviewModalItem} onCancel={() => setReviewModalItem(null)} onOk={handleReview} width={500}>
        {reviewModalItem && (
          <div>
            <Descriptions size="small" column={1} style={{ marginBottom: 12 }}>
              <Descriptions.Item label="图片">{reviewModalItem.image_name}</Descriptions.Item>
              <Descriptions.Item label="标注人">{reviewModalItem.annotated_by || '-'}</Descriptions.Item>
              <Descriptions.Item label="标注数">{JSON.parse(reviewModalItem.annotations || '[]').length}</Descriptions.Item>
            </Descriptions>
            <div style={{ marginBottom: 8 }}>
              <Button size="small" type="link" onClick={() => { if (reviewModalItem.id) handleManualAnnotate(projectDetail.findIndex((it: any) => it.id === reviewModalItem.id)); }}>查看标注</Button>
            </div>
            <Form layout="vertical">
              <Form.Item label="审核结果">
                <Select value={reviewAction} onChange={setReviewAction}>
                  <Select.Option value="approve">通过</Select.Option>
                  <Select.Option value="reject">驳回</Select.Option>
                </Select>
              </Form.Item>
              <Form.Item label="审核意见">
                <Input.TextArea value={reviewNote} onChange={e => setReviewNote(e.target.value)} placeholder="审核意见（可选）" rows={3} />
              </Form.Item>
            </Form>
          </div>
        )}
      </Modal>

      <Modal title="成员管理" open={showMembers} onCancel={() => setShowMembers(false)} footer={null} width={600}>
        <div style={{ marginBottom: 16 }}>
          <Space>
            <Input placeholder="用户名" value={newMemberName} onChange={e => setNewMemberName(e.target.value)} style={{ width: 150 }} />
            <Select value={newMemberRole} onChange={setNewMemberRole} style={{ width: 120 }}>
              <Select.Option value="annotator">标注员</Select.Option>
              <Select.Option value="reviewer">审核员</Select.Option>
            </Select>
            <Button type="primary" icon={<PlusOutlined />} onClick={handleAddMember}>添加</Button>
            <Button icon={<ThunderboltOutlined />} onClick={handleAutoAssign}>自动分配任务</Button>
          </Space>
        </div>
        <Table size="small" dataSource={collabMembers.map((m: any, i: number) => ({ ...m, key: i }))} pagination={false}
          columns={[
            { title: '用户', dataIndex: 'username', key: 'u' },
            { title: '角色', dataIndex: 'role', key: 'r', render: (r: string) => <Tag color={r === 'owner' ? 'gold' : r === 'reviewer' ? 'blue' : 'green'}>{r}</Tag> },
            { title: '操作', key: 'op', render: (_: any, r: any) => r.role !== 'owner' ? <Button size="small" type="link" danger icon={<UserDeleteOutlined />} onClick={() => handleRemoveMember(r.username)}>移除</Button> : null },
          ]}
        />
      </Modal>

      <Modal title="进度看板" open={showBoard} onCancel={() => setShowBoard(false)} footer={null} width={800}>
        {collabBoard && (
          <div>
            <Row gutter={16} style={{ marginBottom: 16 }}>
              <Col span={6}><Statistic title="总任务" value={collabBoard.total || 0} /></Col>
              <Col span={6}><Statistic title="未分配" value={collabBoard.unassigned || 0} /></Col>
            </Row>
            <Table size="small" dataSource={(collabBoard.board || []).map((b: any, i: number) => ({ ...b, key: i }))} pagination={false}
              columns={[
                { title: '成员', dataIndex: 'username', key: 'u' },
                { title: '角色', dataIndex: 'role', key: 'r', render: (r: string) => <Tag color={r === 'owner' ? 'gold' : r === 'reviewer' ? 'blue' : 'green'}>{r}</Tag> },
                { title: '待标', dataIndex: 'assigned', key: 'a' },
                { title: '已标', dataIndex: 'annotated', key: 'an' },
                { title: '已提交', dataIndex: 'submitted', key: 's' },
                { title: '已通过', dataIndex: 'approved', key: 'ap' },
                { title: '已驳回', dataIndex: 'rejected', key: 'rj' },
                { title: '已审核', dataIndex: 'reviewed', key: 'rv' },
                { title: '锁定中', dataIndex: 'locked_now', key: 'lk' },
              ]}
            />
          </div>
        )}
      </Modal>
      <Modal
        title={reviewDetailItem ? `审核详情 - ${reviewDetailItem.image_name}` : '审核详情'}
        open={!!reviewDetailItem}
        onCancel={() => setReviewDetailItem(null)}
        width={700}
        footer={[<Button key="close" onClick={() => setReviewDetailItem(null)}>关闭</Button>]}
      >
        {reviewDetailItem && (
          <div>
            {reviewDetailItem.item_id === '_summary' ? (
              <Card size="small" title="审核汇总">
                <Alert type="warning" showIcon style={{ marginBottom: 12 }} message={reviewDetailItem.image_name} />
                {reviewDetailItem.issues?.map((iss: any, j: number) => (
                  <div key={j} style={{ marginBottom: 12 }}>
                    <Tag color={issueTypeColor[iss.type] || 'default'} style={{ marginBottom: 4 }}>
                      {issueTypeLabel[iss.type] || iss.type}
                    </Tag>
                    <div style={{ fontSize: 12, color: '#666', marginBottom: 4 }}>{iss.detail}</div>
                    <div style={{ fontSize: 12, color: '#1890ff' }}>{issueSuggestion[iss.type] || '检查并修正此问题'}</div>
                  </div>
                ))}
              </Card>
            ) : (
              <Row gutter={16}>
                <Col span={14}>
                  <Card size="small" title="图片预览" styles={{ body: { background: '#0d0d0d' } }}>
                    {reviewDetailLoading ? (
                      <div style={{ textAlign: 'center', padding: 40 }}><Spin /></div>
                    ) : reviewDetailImage ? (
                      <AntImage src={reviewDetailImage} width="100%" style={{ borderRadius: 4 }} />
                    ) : (
                      <Text type="secondary">无法加载图片</Text>
                    )}
                  </Card>
                </Col>
                <Col span={10}>
                  <Card size="small" title="问题列表与修改建议">
                    {reviewDetailItem.issues?.map((iss: any, j: number) => (
                      <div key={j} style={{ marginBottom: 12 }}>
                        <Tag color={issueTypeColor[iss.type] || 'default'} style={{ marginBottom: 4 }}>
                          {issueTypeLabel[iss.type] || iss.type}
                        </Tag>
                        <div style={{ fontSize: 12, color: '#666', marginBottom: 4 }}>{iss.detail}</div>
                        <div style={{ fontSize: 12, color: '#1890ff' }}>{issueSuggestion[iss.type] || '检查并修正此问题'}</div>
                      </div>
                    ))}
                  </Card>
                </Col>
              </Row>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
