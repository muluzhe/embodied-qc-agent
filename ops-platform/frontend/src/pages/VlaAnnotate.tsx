import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Card, Row, Col, Button, Select, Table, Tag, Space, Divider, message,
  Typography, Modal, Form, Input, Slider, Spin, Empty,
  Statistic, Checkbox, Steps, Alert, Upload, Tree, Progress, Switch,
} from 'antd';
import {
  FolderOpenOutlined, ExportOutlined, DeleteOutlined, PlusOutlined,
  ScissorOutlined, SaveOutlined, PlayCircleOutlined,
  PauseCircleOutlined, LeftOutlined, RightOutlined,
  CheckCircleOutlined, CameraOutlined, UploadOutlined, DownloadOutlined,
  StepBackwardOutlined, StepForwardOutlined, AudioOutlined,
} from '@ant-design/icons';
import {
  fetchVLAProjects, createVLAProject, fetchVLAProject, deleteVLAProject,
  syncVLAAnnotations,
  detectFormat, scanVisualSources, processTimestamps, getFrameBatch,
  getVideoBurst,
  addSubEpisode, deleteSubEpisode, exportVLAProject, saveProgress,
  splitVLAData, browseDirs, uploadVLAData,
  type VLAProject, type VisualSource, type SubEpisode, type TimeInfo,
} from '../api/vla';

const { Text, Title } = Typography;

// ============================================================
// 主组件
// ============================================================

const VlaAnnotate: React.FC = () => {
  // --- 项目管理状态 ---
  const [projects, setProjects] = useState<VLAProject[]>([]);
  const [currentProject, setCurrentProject] = useState<VLAProject | null>(null);
  const [loading, setLoading] = useState(false);

  // --- 数据打开状态 ---
  const [dataDir, setDataDir] = useState('');
  const [detectedFormat, setDetectedFormat] = useState<any>(null);
  const [selectedFormat, setSelectedFormat] = useState('auto');
  const [visualSources, setVisualSources] = useState<VisualSource[]>([]);
  const [timeInfo, setTimeInfo] = useState<TimeInfo | null>(null);
  const [step, setStep] = useState(-1); // -1=项目列表, 0=选目录, 1=选视觉源, 2=标注

  // --- Demo 分段（RoboMimic 多 demo） ---
  const [demos, setDemos] = useState<{id: string; frame_count: number}[]>([]);
  const [currentDemo, setCurrentDemo] = useState<string>('');

  // --- 标注状态 ---
  const [currentFrame, setCurrentFrame] = useState(0);
  const [totalFrames, setTotalFrames] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [frameImages, setFrameImages] = useState<Record<string, string>>({});
  const [frameLoading, setFrameLoading] = useState(false);

  // --- 动作片段标注 ---
  const [markStart, setMarkStart] = useState<number | null>(null);
  const [markEnd, setMarkEnd] = useState<number | null>(null);
  const [subEpisodes, setSubEpisodes] = useState<SubEpisode[]>([]);
  const [subForm] = Form.useForm();

  // --- 弹窗 ---
  const [showSplit, setShowSplit] = useState(false);
  const [splitPath, setSplitPath] = useState('');

  // --- 导出 JSON：先预览，再确认写文件或下载 ---
  const [exportOpen, setExportOpen] = useState(false);
  const [exportInfo, setExportInfo] = useState<any>(null);
  const [exportJson, setExportJson] = useState('');
  const [exporting, setExporting] = useState(false); // 正在写入数据集目录

  // --- 目录浏览 ---
  const [showDirBrowser, setShowDirBrowser] = useState(false);
  const [dirTreeData, setDirTreeData] = useState<any[]>([]);
  const [currentDir, setCurrentDir] = useState('');
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);

  // --- Refs ---
  const containerRef = useRef<HTMLDivElement>(null);
  const playTimerRef = useRef<any>(null);
  const frameCacheRef = useRef<Map<string, string>>(new Map()); // key=`${srcName}:${frameIdx}` → image_path
  const playFrameRef = useRef(0); // 播放时避免 re-render 延迟
  const preloadRef = useRef<Set<string>>(new Set()); // 已预加载的帧
  const dataDirRef = useRef('');
  const [playSpeed, setPlaySpeed] = useState(1); // 播放速度倍率

  // --- 动作字幕开关 ---
  const [showCaption, setShowCaption] = useState(true);

  // ============================================================
  // 加载项目列表
  // ============================================================
  const loadProjects = useCallback(async () => {
    try {
      const r = await fetchVLAProjects();
      if (r.ok) setProjects(r.projects || []);
    } catch { }
  }, []);

  useEffect(() => { loadProjects(); }, [loadProjects]);

  // ============================================================
  // 目录浏览
  // ============================================================
  const openDirBrowser = async (path?: string) => {
    const target = path || currentDir || '';
    try {
      const r = await browseDirs(target);
      if (r.ok) {
        setCurrentDir(r.current);
        setDirTreeData(r.dirs.map((d: any) => ({ title: d.name, key: d.path, isLeaf: false })));
        setShowDirBrowser(true);
      } else {
        message.error(r.error || '无法浏览目录');
      }
    } catch (e: any) {
      message.error(`浏览失败: ${e.message}`);
    }
  };

  const handleDirSelect = (key: string) => {
    setDataDir(key);
    setShowDirBrowser(false);
    message.info(`已选择: ${key}`);
  };

  const handleUpload = async (file: File) => {
    setUploadProgress(0);
    try {
      const r = await uploadVLAData(file, (pct) => setUploadProgress(pct));
      if (r.ok) {
        message.success(r.message || '上传成功');
        setDataDir(r.data_dir);
        setUploadProgress(null);
        // 自动检测格式
        setLoading(true);
        const fr = await detectFormat(r.data_dir);
        setDetectedFormat(fr);
        if (fr.format !== 'unknown') {
          setSelectedFormat(fr.format);
          await handleScanSources(r.data_dir, fr.format);
        }
        setLoading(false);
      } else {
        message.error(r.error || '上传失败');
        setUploadProgress(null);
      }
    } catch (e: any) {
      message.error(`上传失败: ${e.message}`);
      setUploadProgress(null);
    }
    return false; // 阻止 antd 自动上传
  };

  // ============================================================
  // 1. 打开数据 & 格式检测
  // ============================================================
  const handleDetectFormat = async () => {
    if (!dataDir.trim()) { message.warning('请输入数据目录路径'); return; }
    setLoading(true);
    try {
      const r = await detectFormat(dataDir);
      setDetectedFormat(r);
      if (r.format !== 'unknown') {
        setSelectedFormat(r.format);
        message.success(`检测到格式: ${r.format} (${r.confidence})`);
        // 自动扫描视觉源
        await handleScanSources(dataDir, r.format);
      } else {
        message.warning('无法自动判断格式，请手动选择');
      }
    } catch (e: any) {
      message.error(`检测失败: ${e.message}`);
    }
    setLoading(false);
  };

  // ============================================================
  // 2. 扫描视觉源
  // ============================================================
  const handleScanSources = async (dir: string, fmt: string) => {
    setLoading(true);
    try {
      const r = await scanVisualSources(dir, fmt);
      if (r.ok && r.sources) {
        const srcs = r.sources.map((s: VisualSource) => ({ ...s, selected: true }));
        setVisualSources(srcs);
        // 存储 demo 列表
        const demoList = r.demos || [];
        setDemos(demoList);
        if (demoList.length > 0) {
          setCurrentDemo(demoList[0].id);
          message.info(`发现 ${srcs.length} 个视觉源，${demoList.length} 个 demo`);
        } else {
          message.info(`发现 ${srcs.length} 个视觉源`);
        }
        // 处理时间戳
        const tr = await processTimestamps(dir, srcs, fmt);
        if (tr.ok) {
          setTimeInfo(tr);
          // 多 demo 时用第一个 demo 的帧数
          setTotalFrames(demoList.length > 0 ? demoList[0].frame_count : (tr.total_frames || 0));
        }
        setStep(1);
      }
    } catch (e: any) {
      message.error(`扫描失败: ${e.message}`);
    }
    setLoading(false);
  };

  // ============================================================
  // 3. 加载帧图片（优化：image_folder 直接用 file_paths，跳过 API 调用）
  // ============================================================
  const loadFrame = useCallback(async (frameIdx: number) => {
    if (!currentProject && !dataDir) return;
    const dir = currentProject?.data_dir || dataDir;
    // 统一以 state 中的 visualSources 为准（打开刷新/demo 切换后即时生效）
    const srcs = visualSources.filter(s => s.selected);
    if (srcs.length === 0) return;

    const imgs: Record<string, string> = {};
    const needApi: VisualSource[] = [];

    // 第一遍：image_folder 直接从 file_paths 取路径（无需 API）
    for (const src of srcs) {
      const cacheKey = `${src.name}:${frameIdx}`;
      const cached = frameCacheRef.current.get(cacheKey);
      if (cached) {
        imgs[src.name] = cached;
        continue;
      }
      if (src.type === 'image_folder' && src.file_paths && src.file_paths.length > 0) {
        if (frameIdx < src.file_paths.length) {
          const path = src.file_paths[frameIdx];
          imgs[src.name] = path;
          frameCacheRef.current.set(cacheKey, path);
        }
      } else if (src.type === 'h5_image' && src.frame_count > 0) {
        needApi.push(src); // h5 直接抽当前帧
      }
      // video 源：不在此逐帧请求，交给 ensureVideoWindow 窗口预抽（连续解码更快）
    }

    // 立即显示 image_folder 图片（不等视频/h5 抽帧）
    setFrameImages(imgs);
    preloadFrames(frameIdx, srcs, 5);

    // 第二遍：h5_image 通过 API 加载（异步，不阻塞图片显示）
    if (needApi.length > 0) {
      setFrameLoading(true);
      try {
        const r = await getFrameBatch(needApi, frameIdx, dir);
        if (r.ok && r.frames) {
          const apiImgs: Record<string, string> = {};
          for (const [name, info] of Object.entries(r.frames)) {
            if ((info as any).ok) {
              apiImgs[name] = (info as any).image_path;
              frameCacheRef.current.set(`${name}:${frameIdx}`, (info as any).image_path);
            }
          }
          if (Object.keys(apiImgs).length > 0) {
            setFrameImages(prev => ({ ...prev, ...apiImgs }));
          }
        }
      } catch { }
      setFrameLoading(false);
    }
    // 视频源预热窗口（当前帧也会落在窗口内，随窗口返回显示）
    ensureVideoWindow(frameIdx);
  }, [currentProject, dataDir, visualSources]);

  // 预加载相邻帧（count=向前预加载的帧数）
  const preloadFrames = (frameIdx: number, srcs: VisualSource[], count = 3) => {
    const preloadRange: number[] = [];
    for (let i = 1; i <= count; i++) preloadRange.push(frameIdx + i);
    preloadRange.push(frameIdx - 1);

    // image_folder: 用 Image 对象触发浏览器预加载
    for (const pf of preloadRange) {
      for (const src of srcs) {
        if (src.type !== 'image_folder' || !src.file_paths) continue;
        if (pf < 0 || pf >= src.file_paths.length) continue;
        const key = `${src.name}:${pf}`;
        if (preloadRef.current.has(key)) continue;
        preloadRef.current.add(key);
        const path = src.file_paths[pf];
        frameCacheRef.current.set(key, path);
        const img = new Image();
        img.src = `/api/vla/image?path=${encodeURIComponent(path)}&max_width=480`;
      }
    }

    // h5_image: 通过 API 预加载（限 3 帧；video 抽帧贵，只在播放到当前帧时抽，不提前预载）
    const apiSrcs = srcs.filter(s => s.type === 'h5_image' && s.frame_count > 0);
    if (apiSrcs.length > 0) {
      const apiRange = preloadRange.filter(pf => pf >= 0 && pf < totalFrames).slice(0, 3);
      for (const pf of apiRange) {
        const allCached = apiSrcs.every(s => frameCacheRef.current.has(`${s.name}:${pf}`));
        if (allCached) continue;
        getFrameBatch(apiSrcs, pf, dataDirRef.current).then(r => {
          if (r.ok && r.frames) {
            for (const [name, info] of Object.entries(r.frames)) {
              if ((info as any).ok) {
                frameCacheRef.current.set(`${name}:${pf}`, (info as any).image_path);
              }
            }
          }
        }).catch(() => { });
      }
    }
  };

  // ============================================================
  // 视频帧窗口预抽：一次请求连续抽几十帧缓存，播放时直接读缓存跟上节奏
  // ============================================================
  const videoBusyRef = useRef(false);
  const videoPendingRef = useRef<number | null>(null);
  const VIDEO_WINDOW = 60; // 每次向前预抽 60 帧（缩到 480p 解码更快，够播 6s，低频补窗口）
  const VIDEO_SCALE = 480; // burst 直接输出 480p 小图，减少传输/解码/显示开销

  const ensureVideoWindow = useCallback((frameIdx: number) => {
    const vs = srcsRef.current.filter(s => s.type === 'video' && s.frame_count > 0);
    if (vs.length === 0) return;
    // 找到第一个尚未缓存的位置作为抽帧起点（一般等于当前播放头）
    let start = frameIdx;
    while (start < frameIdx + VIDEO_WINDOW &&
           vs.every(s => frameCacheRef.current.has(`${s.name}:${start}`))) {
      start++;
    }
    if (start >= frameIdx + VIDEO_WINDOW) return; // 前方缓存足够
    if (videoBusyRef.current) {
      const p = videoPendingRef.current;
      videoPendingRef.current = p === null ? start : Math.min(p, start);
      return;
    }
    videoBusyRef.current = true;
    getVideoBurst(vs, start, Math.min(VIDEO_WINDOW, (frameIdx + VIDEO_WINDOW) - start),
                  dataDirRef.current, VIDEO_SCALE)
      .then(r => {
        if (r.ok && r.frames) {
          const newImgs: Record<string, string> = {};
          for (const name of Object.keys(r.frames)) {
            const list = r.frames[name] || [];
            for (const it of list) {
              if (it && it.image_path) {
                frameCacheRef.current.set(`${name}:${it.frame_idx}`, it.image_path);
                // 如果抽到的帧就是当前帧，立即更新 frameImages 显示
                if (it.frame_idx === currentFrameRef.current) {
                  newImgs[name] = it.image_path;
                }
              }
            }
          }
          if (Object.keys(newImgs).length > 0) {
            setFrameImages(prev => ({ ...prev, ...newImgs }));
          }
        }
      })
      .catch(() => { })
      .finally(() => {
        videoBusyRef.current = false;
        const pend = videoPendingRef.current;
        videoPendingRef.current = null;
        if (pend !== null) ensureVideoWindow(pend);
      });
  }, []);

  // ============================================================
  // 帧导航
  // ============================================================
  const goToFrame = useCallback((idx: number) => {
    const total = totalFrames || (timeInfo?.total_frames || 0);
    const clamped = Math.max(0, Math.min(idx, total - 1));
    setCurrentFrame(clamped);
    loadFrame(clamped);
  }, [totalFrames, timeInfo, loadFrame]);

  // 滑杆拖动：只更新帧号，不加载图片（拖完再加载）
  const onSliderChange = (idx: number) => {
    const total = totalFrames || (timeInfo?.total_frames || 0);
    setCurrentFrame(Math.max(0, Math.min(idx, total - 1)));
  };
  const onSliderAfterChange = (idx: number) => {
    loadFrame(idx);
  };

  const stepFrame = (delta: number) => {
    setIsPlaying(false);
    goToFrame(currentFrame + delta);
  };

  // 播放/暂停（优化：用 ref 存当前帧，避免 currentFrame 变化导致 effect 重启）
  const currentFrameRef = useRef(0);
  useEffect(() => { currentFrameRef.current = currentFrame; }, [currentFrame]);

  // 获取当前可选源（用 ref 避免依赖变化）
  const srcsRef = useRef<VisualSource[]>([]);
  useEffect(() => {
    srcsRef.current = visualSources.filter(s => s.selected);
    dataDirRef.current = currentProject?.data_dir || dataDir;
  }, [currentProject, visualSources, dataDir]);

  useEffect(() => {
    console.log('[播放] effect触发', { isPlaying, totalFrames, fps: timeInfo?.fps, srcsLen: srcsRef.current.length });
    if (!isPlaying) {
      if (playTimerRef.current) {
        cancelAnimationFrame(playTimerRef.current);
        playTimerRef.current = null;
      }
      return;
    }
    playFrameRef.current = currentFrameRef.current;
    const baseFps = Math.min(timeInfo?.fps || 30, 10);
    const interval = 1000 / (baseFps * playSpeed);
    let lastTime = performance.now();
    console.log('[播放] 开始', { baseFps, interval, totalFrames, startFrame: playFrameRef.current });

    const tick = (now: number) => {
      if (now - lastTime >= interval) {
        lastTime = now;
        playFrameRef.current += 1;
        if (playFrameRef.current >= totalFrames) {
          setIsPlaying(false);
          return;
        }
        const fIdx = playFrameRef.current;
        setCurrentFrame(fIdx);

        const srcs = srcsRef.current;
        const imgs: Record<string, string> = {};

        // image_folder: 直接从 file_paths 取（同步）
        for (const src of srcs) {
          if (src.type === 'image_folder' && src.file_paths && fIdx < src.file_paths.length) {
            imgs[src.name] = src.file_paths[fIdx];
          }
        }

        // h5_image / video: 从缓存取（同步）；h5 缓存未命中再异步取，video 交给窗口预抽
        const needApi: VisualSource[] = [];
        for (const src of srcs) {
          if ((src.type === 'h5_image' || src.type === 'video') && src.frame_count > 0) {
            const key = `${src.name}:${fIdx}`;
            const cached = frameCacheRef.current.get(key);
            if (cached) {
              imgs[src.name] = cached;
            } else if (src.type === 'h5_image') {
              needApi.push(src);
            }
          }
        }

        if (Object.keys(imgs).length > 0) {
          setFrameImages(prev => ({ ...prev, ...imgs }));
        }

        // h5 缓存未命中直接异步取（快）
        if (needApi.length > 0) {
          getFrameBatch(needApi, fIdx, dataDirRef.current).then(r => {
            if (r.ok && r.frames) {
              const apiImgs: Record<string, string> = {};
              for (const [name, info] of Object.entries(r.frames)) {
                if ((info as any).ok) {
                  apiImgs[name] = (info as any).image_path;
                  frameCacheRef.current.set(`${name}:${fIdx}`, (info as any).image_path);
                }
              }
              if (Object.keys(apiImgs).length > 0) {
                setFrameImages(prev => ({ ...prev, ...apiImgs }));
              }
            }
          }).catch(() => { });
        }

        // 视频源：前方缓存不足时补窗口（连续解码 ~100fps，播放头 10fps 完全跟得上）
        const videoSrcs = srcsRef.current.filter(s => s.type === 'video' && s.frame_count > 0);
        if (videoSrcs.length > 0) {
          let ahead = 0;
          while (ahead < VIDEO_WINDOW &&
                 videoSrcs.every(s => frameCacheRef.current.has(`${s.name}:${fIdx + ahead}`))) {
            ahead++;
          }
          if (ahead < 20) ensureVideoWindow(fIdx);
        }

        // 预加载后续帧
        preloadFrames(fIdx, srcs, 10);
      }
      playTimerRef.current = requestAnimationFrame(tick);
    };
    playTimerRef.current = requestAnimationFrame(tick);
    return () => {
      if (playTimerRef.current) cancelAnimationFrame(playTimerRef.current);
    };
  }, [isPlaying, totalFrames, timeInfo, playSpeed]);

  // 键盘快捷键
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (step !== 2 && !currentProject) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.code === 'ArrowLeft') { stepFrame(e.shiftKey ? -30 : -1); }
      else if (e.code === 'ArrowRight') { stepFrame(e.shiftKey ? 30 : 1); }
      else if (e.code === 'Space') { e.preventDefault(); setIsPlaying(p => !p); }
      else if (e.code === 'KeyS') { setMarkStart(currentFrame); message.info(`标记起点: 第 ${currentFrame} 帧`); }
      else if (e.code === 'KeyE') { setMarkEnd(currentFrame); message.info(`标记终点: 第 ${currentFrame} 帧`); }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [step, currentProject, currentFrame]);

  // ============================================================
  // 创建项目 & 进入标注
  // ============================================================
  const handleCreateProject = async () => {
    const srcs = visualSources.filter(s => s.selected);
    if (srcs.length === 0) { message.warning('请至少选择一个视觉源'); return; }
    const name = `VLA_${new Date().toLocaleString('zh-CN')}`;
    setLoading(true);
    try {
      const r = await createVLAProject(
        name, dataDir, selectedFormat,
        timeInfo?.total_frames || 0, timeInfo?.fps || 30, timeInfo?.duration || 0,
        timeInfo?.time_source || 'frame_index', timeInfo?.has_timestamp || false,
        srcs, timeInfo?.main_source || ''
      );
      if (r.ok) {
        message.success(`项目已创建: ${r.project_id}`);
        // 若数据目录已存在本系统导出的标注 JSON，自动同步
        try {
          const sr = await syncVLAAnnotations(r.project_id);
          if (sr.ok && sr.imported > 0) {
            message.success(`已从数据集 JSON 同步 ${sr.imported} 条历史标注`);
          }
        } catch { }
        const pr = await fetchVLAProject(r.project_id);
        if (pr.ok) {
          setCurrentProject(pr.project);
          setSubEpisodes(pr.project.sub_episodes || []);
          setTotalFrames(pr.project.total_frames);
          setStep(2);
          goToFrame(0);
        }
      }
    } catch (e: any) { message.error(`创建失败: ${e.message}`); }
    setLoading(false);
  };

  // ============================================================
  // 打开已有项目
  // ============================================================
  const handleOpenProject = async (pid: string) => {
    setLoading(true);
    try {
      // 先尝试从数据目录中的 vla_annotation.json 自动同步（幂等）
      let syncedMsg = '';
      try {
        const sr = await syncVLAAnnotations(pid);
        if (sr.ok && sr.imported > 0) syncedMsg = `已同步 ${sr.imported} 条历史标注`;
      } catch { }
      const r = await fetchVLAProject(pid);
      if (r.ok) {
        let p = r.project;
        // 重新扫描一次：老项目 DB 里视频源可能是 frame_count=0（不显示），
        // 用最新扫描结果刷新视频帧数/fps（同时拿到 demos 列表）
        let freshSrcs: VisualSource[] | null = null;
        let freshDemos: { id: string; frame_count: number }[] | null = null;
        try {
          const sr = await scanVisualSources(p.data_dir, p.data_format);
          if (sr.ok) {
            freshSrcs = sr.sources || null;
            freshDemos = sr.demos || null;
          }
        } catch { }
        if (freshSrcs && freshSrcs.length > 0) {
          // 保留用户已保存的相机选择：用 DB 里的 selected 状态，只更新帧数/fps
          const savedMap = new Map(p.visual_sources.map((s: VisualSource) => [s.name, s.selected]));
          p = { ...p, visual_sources: freshSrcs.map((s: VisualSource) => ({
            ...s,
            selected: savedMap.has(s.name) ? savedMap.get(s.name)! : false,
          })) };
        }
        setCurrentProject(p);
        setDataDir(p.data_dir);
        setSelectedFormat(p.data_format);
        setVisualSources(p.visual_sources);
        setSubEpisodes(p.sub_episodes || []);
        setTotalFrames(p.total_frames);
        // 多 demo 数据集展示 demo 选择器
        if (freshDemos && freshDemos.length > 0) {
          setDemos(freshDemos);
          setCurrentDemo(freshDemos[0].id);
          setTotalFrames(freshDemos[0].frame_count);
        } else {
          setDemos([]);
          setCurrentDemo('');
        }
        setTimeInfo({
          has_timestamp: p.has_timestamp, time_source: p.time_source,
          fps: p.fps, total_frames: p.total_frames, duration: p.duration,
          frame_times: {}, aligned_indices: {}, main_source: p.main_source,
        });
        setStep(2);
        // 等 state 更新后再加载首帧（用最新 visualSources，视频源才能正常抽帧）
        setTimeout(() => goToFrame(p.last_frame || 0), 80);
        message.success(syncedMsg ? `已打开项目: ${p.name}（${syncedMsg}）` : `已打开项目: ${p.name}`);
      }
    } catch (e: any) { message.error(`打开失败: ${e.message}`); }
    setLoading(false);
  };

  // ============================================================
  // 切换 Demo（更新 h5 dataset 路径 & 帧数）
  // ============================================================
  const handleSwitchDemo = useCallback((demoId: string) => {
    setCurrentDemo(demoId);
    // 更新每个 h5_image 源的 dataset 路径
    setVisualSources(prev => prev.map(s => {
      if (s.type === 'h5_image' && s.dataset_template) {
        const newDataset = s.dataset_template.replace('{demo}', demoId);
        return { ...s, dataset: newDataset };
      }
      return s;
    }));
    // 更新总帧数
    const demo = demos.find(d => d.id === demoId);
    if (demo) setTotalFrames(demo.frame_count);
    // 清空帧缓存，重置到第 0 帧
    frameCacheRef.current.clear();
    preloadRef.current.clear();
    setFrameImages({});
    setMarkStart(null);
    setMarkEnd(null);
    setCurrentFrame(0);
    // 延迟加载第 0 帧（等 state 更新）
    setTimeout(() => loadFrame(0), 50);
  }, [demos, loadFrame]);

  // ============================================================
  // 添加动作片段
  // ============================================================
  const handleAddSub = async () => {
    if (!currentProject) return;
    if (markStart === null || markEnd === null) {
      message.warning('请先标记起点和终点');
      return;
    }
    if (markStart > markEnd) { message.warning('起点不能大于终点'); return; }
    try {
      const vals = await subForm.validateFields();
      const st = timeInfo?.has_timestamp ? timeInfo.frame_times?.[timeInfo.main_source]?.[markStart] : null;
      const et = timeInfo?.has_timestamp ? timeInfo.frame_times?.[timeInfo.main_source]?.[markEnd] : null;
      const r = await addSubEpisode(
        currentProject.id, markStart, markEnd, st as any, et as any,
        vals.prompt_en || '', vals.prompt_zh || '',
        vals.involved_hand || 'both', vals.note || '',
        currentDemo || ''
      );
      if (r.ok) {
        message.success(`动作片段 ${r.sub_id} 已添加`);
        const pr = await fetchVLAProject(currentProject.id);
        if (pr.ok) setSubEpisodes(pr.project.sub_episodes || []);
        setMarkStart(null); setMarkEnd(null);
        subForm.resetFields();
      }
    } catch { }
  };

  // ============================================================
  // 删除动作片段
  // ============================================================
  const handleDeleteSub = async (sid: string) => {
    try {
      const r = await deleteSubEpisode(sid);
      if (r.ok) {
        setSubEpisodes(prev => prev.filter(s => s.id !== sid));
        message.success('已删除');
      }
    } catch { }
  };

  // ============================================================
  // 跳转到动作片段的起点/终点（多 demo 时自动切换 demo）
  // ============================================================
  const jumpToSubFrame = (r: SubEpisode, toEnd: boolean) => {
    const target = toEnd ? r.end_frame : r.start_frame;
    if (r.demo_id && demos.length > 0 && r.demo_id !== currentDemo) {
      handleSwitchDemo(r.demo_id);
      setTimeout(() => goToFrame(target), 100);
    } else {
      goToFrame(target);
    }
  };

  // ============================================================
  // 导出 JSON：先预览（不写盘），确认后再写入/下载
  // ============================================================
  const handleExport = async () => {
    if (!currentProject) return;
    setLoading(true);
    try {
      const r = await exportVLAProject(currentProject.id, true); // preview 不写盘
      if (r.ok) {
        setExportInfo(r.data);
        setExportJson(JSON.stringify(r.data, null, 2));
        setExportOpen(true);
      }
    } catch (e: any) { message.error(`生成预览失败: ${e.message}`); }
    setLoading(false);
  };

  // 确认：写入数据集目录 vla_annotation.json
  const doExportWrite = async () => {
    if (!currentProject) return;
    setExporting(true);
    try {
      const r = await exportVLAProject(currentProject.id, false);
      if (r.ok) {
        message.success(`已导出到: ${r.data.export_path}`);
        setExportOpen(false);
      }
    } catch (e: any) { message.error(`导出失败: ${e.message}`); }
    setExporting(false);
  };

  // 下载 JSON 文件到本地
  const doExportDownload = () => {
    if (!exportJson) return;
    const blob = new Blob([exportJson], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'vla_annotation.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    message.success('JSON 已下载');
  };

  // ============================================================
  // 保存进度
  // ============================================================
  const handleSaveProgress = async () => {
    if (!currentProject) return;
    try {
      await saveProgress(currentProject.id, currentFrame);
      message.success('进度已保存');
    } catch { }
  };

  // ============================================================
  // 数据切分
  // ============================================================
  const handleSplit = async () => {
    if (!currentProject || !splitPath.trim()) { message.warning('请输入输出目录'); return; }
    setLoading(true);
    try {
      // 先导出
      const er = await exportVLAProject(currentProject.id);
      if (!er.ok) { message.error('导出失败'); setLoading(false); return; }
      const r = await splitVLAData(er.data.export_path, splitPath);
      if (r.ok) {
        message.success(`切分完成: ${r.total} 个 episode`);
        Modal.info({
          title: '切分结果',
          width: 600,
          content: (
            <div>
              {r.episodes?.map((ep: any) => (
                <p key={ep.sub_id}>{`sub_${ep.sub_id}: ${ep.frame_count} 帧, ${ep.images} 图片 -> ${ep.dir}`}</p>
              ))}
            </div>
          ),
        });
        setShowSplit(false);
      }
    } catch (e: any) { message.error(`切分失败: ${e.message}`); }
    setLoading(false);
  };

  // ============================================================
  // useMemo 性能优化：避免每次 currentFrame 变化都重算
  // ============================================================
  const selectedSrcs = useMemo(
    () => visualSources.filter(s => s.selected),
    [visualSources]
  );

  // 动作片段列表总是显示全部（所有 demos），覆盖率只统计当前 demo
  const allSubEpisodes = useMemo(() => subEpisodes, [subEpisodes]);
  const currentDemoSubEpisodes = useMemo(
    () => demos.length > 0 ? subEpisodes.filter(s => (s.demo_id || '') === currentDemo) : subEpisodes,
    [subEpisodes, demos, currentDemo]
  );

  // 字幕配色（偏暗色调，避免过亮刺眼）
  const subColors = useMemo(
    () => ['#389e0d', '#096dd9', '#531dab', '#d46b08', '#08979c', '#c41d7f', '#1d39c4', '#7cb305'],
    []
  );
  const subColor = useCallback((sid: number) => subColors[(sid - 1) % subColors.length], [subColors]);

  // 当前帧命中的标注（动作字幕）：多 demo 只看当前 demo
  const activeCaptionSubs = useMemo(() => {
    const list = demos.length > 0 ? currentDemoSubEpisodes : allSubEpisodes;
    return list
      .filter(s => currentFrame >= s.start_frame && currentFrame <= s.end_frame)
      .sort((a, b) => a.sub_id - b.sub_id);
  }, [currentFrame, demos, currentDemoSubEpisodes, allSubEpisodes]);

  const coveragePercent = useMemo(() => {
    if (demos.length > 0) {
      // 多 demo：遍历所有 demo，累计已标注帧数
      let totalCovered = 0;
      let totalAll = 0;
      for (const demo of demos) {
        const demoSubs = subEpisodes.filter(s => (s.demo_id || '') === demo.id);
        const covered = new Set<number>();
        demoSubs.forEach(s => { for (let i = s.start_frame; i <= s.end_frame; i++) covered.add(i); });
        totalCovered += covered.size;
        totalAll += demo.frame_count;
      }
      return totalAll > 0 ? `${((totalCovered / totalAll) * 100).toFixed(1)}%` : '0%';
    }
    // 单 demo：按当前 totalFrames 算
    if (totalFrames <= 0) return '0%';
    const covered = new Set<number>();
    subEpisodes.forEach(s => { for (let i = s.start_frame; i <= s.end_frame; i++) covered.add(i); });
    return `${((covered.size / totalFrames) * 100).toFixed(1)}%`;
  }, [subEpisodes, demos, totalFrames]);

  // ============================================================
  // 计算进度条上的标注色块（只显示当前 demo 的标记）
  // ============================================================
  const getAnnotationMarks = useMemo((): Record<string, { style: React.CSSProperties; label?: React.ReactNode }> => {
    const marks: any = {};
    const displaySubs = demos.length > 0
      ? currentDemoSubEpisodes  // 只显示当前 demo
      : allSubEpisodes;        // 无 demo 显示全部
    displaySubs.forEach((s: SubEpisode) => {
      const color = subColor(s.sub_id);
      // 起点标记：显示动作片段号；终点标记：显示 ▮，保证头尾都可见
      marks[s.start_frame] = { style: { color, fontWeight: 'bold' }, label: `S${s.sub_id}` };
      if (s.end_frame !== s.start_frame) {
        const prev = marks[s.end_frame];
        if (!prev) marks[s.end_frame] = { style: { color, fontWeight: 'bold' }, label: `E${s.sub_id}` };
      }
    });
    if (markStart !== null) marks[markStart] = { style: { color: '#ff4d4f' }, label: 'S' };
    if (markEnd !== null) marks[markEnd] = { style: { color: '#ff4d4f' }, label: 'E' };
    return marks;
  }, [demos.length, currentDemoSubEpisodes, allSubEpisodes, markStart, markEnd, subColor]);

  // ============================================================
  // 渲染：项目列表
  // ============================================================
  const renderProjectList = () => (
    <Card title="VLA 数据标注项目" extra={
      <Button type="primary" icon={<PlusOutlined />} onClick={() => { setStep(0); setCurrentProject(null); }}>
        新建标注
      </Button>
    }>
      <Table
        dataSource={projects}
        rowKey="id"
        size="small"
        columns={[
          { title: '项目名', dataIndex: 'name', key: 'name' },
          { title: '格式', dataIndex: 'data_format', key: 'fmt', width: 100,
            render: (v: string) => <Tag color="blue">{v}</Tag> },
          { title: '总帧数', dataIndex: 'total_frames', key: 'frames', width: 100 },
          { title: 'FPS', dataIndex: 'fps', key: 'fps', width: 80,
            render: (v: number) => v?.toFixed(1) },
          { title: '时长', dataIndex: 'duration', key: 'dur', width: 80,
            render: (v: number) => `${v?.toFixed(0)}s` },
          { title: '视觉源', key: 'srcs', width: 80,
            render: (_: any, r: VLAProject) => r.visual_sources?.length || 0 },
          { title: '动作片段', dataIndex: 'sub_episode_count', key: 'subs', width: 80 },
          { title: '时间', dataIndex: 'time_source', key: 'ts', width: 100,
            render: (v: string) => <Tag color={v === 'measured' ? 'green' : 'default'}>{v}</Tag> },
          { title: '操作', key: 'action', width: 150,
            render: (_: any, r: VLAProject) => (
              <Space>
                <Button size="small" type="link" icon={<FolderOpenOutlined />}
                  onClick={() => handleOpenProject(r.id)}>打开</Button>
                <Button size="small" type="link" danger icon={<DeleteOutlined />}
                  onClick={async () => { await deleteVLAProject(r.id); loadProjects(); }}>删除</Button>
              </Space>
            ),
          },
        ]}
      />
    </Card>
  );

  // ============================================================
  // 渲染：打开数据 & 选视觉源
  // ============================================================
  const renderOpenData = () => (
    <Card title="打开数据目录" loading={loading}>
      <Steps current={step} size="small" style={{ marginBottom: 24 }}
        items={[
          { title: '选择目录' },
          { title: '选择视觉源' },
          { title: '开始标注' },
        ]}
      />

      {step === 0 && (
        <div>
          <Space.Compact style={{ width: '100%' }}>
            <Input prefix={<FolderOpenOutlined />} placeholder="输入或选择数据目录路径"
              value={dataDir} onChange={e => setDataDir(e.target.value)}
              onPressEnter={handleDetectFormat} style={{ flex: 1 }} />
            <Button icon={<FolderOpenOutlined />} onClick={() => openDirBrowser()}>浏览</Button>
            <Button type="primary" onClick={handleDetectFormat} loading={loading}>检测格式</Button>
          </Space.Compact>

          {/* 上传数据集 */}
          <div style={{ marginTop: 12 }}>
            <Space>
              <Upload beforeUpload={handleUpload} accept=".zip,.tar.gz,.tgz" showUploadList={false}>
                <Button icon={<UploadOutlined />}>上传数据集 (zip/tar.gz)</Button>
              </Upload>
              <Text type="secondary" style={{ fontSize: 12 }}>
                上传后自动解压到 workspace/vla_datasets/ 并检测格式
              </Text>
            </Space>
            {uploadProgress !== null && (
              <Progress percent={uploadProgress} size="small" style={{ marginTop: 8 }} />
            )}
          </div>

          {detectedFormat && (
            <Alert style={{ marginTop: 16 }}
              type={detectedFormat.format !== 'unknown' ? 'success' : 'warning'}
              message={`检测格式: ${detectedFormat.format}`}
              description={detectedFormat.confidence}
            />
          )}

          {detectedFormat?.format === 'unknown' && (
            <div style={{ marginTop: 16 }}>
              <Text>手动选择格式：</Text>
              <Select value={selectedFormat} onChange={v => setSelectedFormat(v)} style={{ width: 200, marginLeft: 8 }}
                options={[
                  { value: 'agibot', label: 'AgiBot' },
                  { value: 'robomimic', label: 'RoboMimic' },
                  { value: 'lerobot', label: 'LeRobot' },
                ]}
              />
              <Button style={{ marginLeft: 8 }} onClick={() => handleScanSources(dataDir, selectedFormat)}>
                扫描视觉源
              </Button>
            </div>
          )}

          <Divider />
          <Button onClick={() => { setStep(-1); setDataDir(''); setDetectedFormat(null); setVisualSources([]); }}>
            返回项目列表
          </Button>
        </div>
      )}

      {step === 1 && (
        <div>
          <Title level={5}>发现 {visualSources.length} 个视觉源</Title>
          <Text type="secondary">勾选要显示的相机画面</Text>
          <Table
            style={{ marginTop: 12 }}
            dataSource={visualSources}
            rowKey="name"
            size="small"
            pagination={false}
            columns={[
              { title: '', dataIndex: 'selected', key: 'sel', width: 50,
                render: (_: any, _r: VisualSource, idx: number) => (
                  <Checkbox checked={visualSources[idx].selected}
                    onChange={e => {
                      const next = [...visualSources];
                      next[idx].selected = e.target.checked;
                      setVisualSources(next);
                    }} />
                ),
              },
              { title: '名称', dataIndex: 'name', key: 'name' },
              { title: '类型', dataIndex: 'type', key: 'type', width: 120,
                render: (v: string) => <Tag color={v === 'image_folder' ? 'blue' : v === 'video' ? 'orange' : 'purple'}>{v}</Tag> },
              { title: '路径', dataIndex: 'path', key: 'path',
                render: (v: string) => <Text ellipsis style={{ maxWidth: 300 }}>{v}</Text> },
              { title: '帧数', dataIndex: 'frame_count', key: 'frames', width: 100 },
            ]}
          />

          {timeInfo && (
            <Alert style={{ marginTop: 16 }}
              type={timeInfo.has_timestamp ? 'success' : 'info'}
              message={timeInfo.has_timestamp ? `有真实时间戳 (measured), FPS: ${timeInfo.fps}, 总帧数: ${timeInfo.total_frames}, 时长: ${timeInfo.duration}s`
                : `无时间戳 (frame_index), FPS: ${timeInfo.fps}, 总帧数: ${timeInfo.total_frames}`}
            />
          )}

          <Divider />
          <Space>
            <Button type="primary" icon={<CheckCircleOutlined />} onClick={handleCreateProject} loading={loading}>
              创建项目并开始标注
            </Button>
            <Button onClick={() => setStep(-1)}>返回</Button>
          </Space>
        </div>
      )}
    </Card>
  );

  // ============================================================
  // 渲染：标注主界面
  // ============================================================
  const renderAnnotate = () => {
    const currentTime = timeInfo?.has_timestamp
      ? timeInfo.frame_times?.[timeInfo.main_source]?.[currentFrame]
      : null;

    // 字幕所需的列表：多 demo 只用当前 demo
    const capList = demos.length > 0 ? currentDemoSubEpisodes : allSubEpisodes;
    // 最近的上一段/下一段（用于当前帧未命中时提示）
    const prevCands = capList.filter(s => s.end_frame < currentFrame)
      .sort((a, b) => a.end_frame - b.end_frame);
    const nextCands = capList.filter(s => s.start_frame > currentFrame)
      .sort((a, b) => a.start_frame - b.start_frame);
    const nearestPrev = prevCands[prevCands.length - 1];
    const nearestNext = nextCands[0];

    // 单条字幕行渲染
    const renderCapRow = (s: SubEpisode, dim = false) => {
      const c = subColor(s.sub_id);
      const zh = (s.prompt_zh || '').trim();
      const en = (s.prompt_en || '').trim();
      const boxStyle: React.CSSProperties = {
        display: 'flex', alignItems: 'flex-start', gap: 10,
        padding: '8px 12px', borderRadius: 6,
        background: 'rgba(0,0,0,0.82)',
        opacity: dim ? 0.62 : 1,
      };
      const btnStyle: React.CSSProperties = { color: 'rgba(255,255,255,0.75)' };
      return (
        <div key={s.id} style={boxStyle}>
          <span style={{
            width: 6, height: '100%', minHeight: 34, borderRadius: 3,
            background: c, opacity: 0.95, flexShrink: 0, marginTop: 3,
          }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            {zh ? (
              <div style={{ fontSize: 15, color: '#fff', lineHeight: 1.5, letterSpacing: 0.2 }}>
                {zh}
              </div>
            ) : (
              <Text italic style={{ fontSize: 13, color: 'rgba(255,255,255,0.7)' }}>
                （该条标注未填写动作描述）
              </Text>
            )}
            {en && en !== zh && (
              <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', marginTop: 1 }}>
                {en}
              </div>
            )}
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginTop: 2 }}>
              #{s.sub_id}{demos.length > 0 && s.demo_id ? ` · ${s.demo_id}` : ''}
              {' · '}帧 {s.start_frame}-{s.end_frame} ({s.end_frame - s.start_frame + 1}帧)
              {s.involved_hand ? ` · ${s.involved_hand}` : ''}
            </div>
          </div>
          <Space size={0} style={{ flexShrink: 0 }}>
            <Button size="small" type="text" icon={<StepBackwardOutlined />} title="跳转到起点"
              style={btnStyle} onClick={() => jumpToSubFrame(s, false)} />
            <Button size="small" type="text" icon={<StepForwardOutlined />} title="跳转到终点"
              style={btnStyle} onClick={() => jumpToSubFrame(s, true)} />
          </Space>
        </div>
      );
    };

    return (
      <div ref={containerRef} tabIndex={0} style={{ outline: 'none' }}>
        {/* 顶部工具栏 */}
        <Card size="small" style={{ marginBottom: 8 }}>
          <Space wrap>
            <Button icon={<SaveOutlined />} onClick={handleSaveProgress}>保存进度</Button>
            <Button icon={<ExportOutlined />} type="primary" onClick={handleExport} loading={loading}>导出 JSON</Button>
            <Button icon={<ScissorOutlined />} onClick={() => setShowSplit(true)}>数据切分</Button>
            <Button onClick={() => { setStep(-1); setCurrentProject(null); loadProjects(); }}>返回项目列表</Button>
            <Divider type="vertical" />
            <Space size={6}>
              <AudioOutlined />
              <Text strong style={{ fontSize: 13 }}>动作字幕</Text>
              <Switch checked={showCaption} onChange={setShowCaption}
                checkedChildren="开" unCheckedChildren="关" size="small" />
            </Space>
            <Divider type="vertical" />
            {demos.length > 0 && (
              <>
                <Text strong>Demo:</Text>
                <Select
                  value={currentDemo}
                  onChange={handleSwitchDemo}
                  style={{ width: 220 }}
                  showSearch
                  options={demos.map(d => {
                    const count = subEpisodes.filter(s => s.demo_id === d.id).length;
                    return {
                      value: d.id,
                      label: `${d.id} (${d.frame_count}帧${count > 0 ? `, ${count}标` : ''})`,
                    };
                  })}
                />
              </>
            )}
            <Statistic title="动作片段" value={allSubEpisodes.length} />
            <Statistic title="覆盖率" value={coveragePercent} />
          </Space>
        </Card>

        {/* 相机视角增删工具栏 */}
        <Card size="small" style={{ marginBottom: 8 }}>
          <Space size={4} wrap>
            <Text type="secondary" style={{ fontSize: 12 }}>相机视角:</Text>
            {visualSources.map(src => (
              <Checkbox
                key={src.name}
                checked={src.selected}
                onChange={(e) => {
                  setVisualSources(prev => prev.map(s =>
                    s.name === src.name ? { ...s, selected: e.target.checked } : s
                  ));
                }}
                style={{ fontSize: 12 }}
              >
                <Space size={2}>
                  <CameraOutlined style={{ fontSize: 11 }} />
                  {src.name}
                  <Tag color={src.type === 'video' ? 'orange' : 'blue'} style={{ fontSize: 10, margin: 0, padding: '0 4px' }}>{src.type}</Tag>
                </Space>
              </Checkbox>
            ))}
          </Space>
        </Card>

        {/* 多相机画面同步显示 */}
        <Row gutter={[8, 8]}>
          {selectedSrcs.map(src => (
            <Col key={src.name} span={Math.max(6, Math.floor(24 / selectedSrcs.length))}>
              <Card size="small" title={
                <Space>
                  <CameraOutlined />
                  <Text strong>{src.name}</Text>
                  <Tag color="blue">{src.type}</Tag>
                </Space>
              } styles={{ body: { padding: 4, textAlign: 'center', background: '#000' } }}>
                {frameImages[src.name] ? (
                  <img src={`/api/vla/image?path=${encodeURIComponent(frameImages[src.name])}&max_width=${src.type === 'video' ? 0 : 480}`}
                    alt={src.name}
                    style={{ maxWidth: '100%', maxHeight: 300, objectFit: 'contain' }}
                    loading="eager" />
                ) : frameLoading ? <Spin /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="无图片" />}
              </Card>
            </Col>
          ))}
        </Row>

        {/* 动作字幕显示区（显示当前帧覆盖的已标注字幕） */}
        {showCaption && (
          <Card size="small" style={{ marginTop: 8 }}
            styles={{ body: { padding: '8px 12px' } }}
            title={
              <Space size={8} wrap>
                <AudioOutlined style={{ color: 'rgba(0,0,0,0.65)' }} />
                <Text strong style={{ fontSize: 13 }}>动作字幕</Text>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {demos.length > 0 ? currentDemo : ''}{currentDemo ? ' · ' : ''}帧 {currentFrame}
                  {activeCaptionSubs.length > 0 ? ` · ${activeCaptionSubs.length} 条命中` : ' · 无命中'}
                </Text>
              </Space>
            }>
            {activeCaptionSubs.length === 0 ? (
              <Space direction="vertical" style={{ width: '100%' }} size={6}>
                {nearestPrev || nearestNext ? (
                  <>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      当前帧 {currentFrame} 不在任何标注区间内
                    </Text>
                    {nearestPrev && (
                      <div>
                        <Text type="secondary" style={{ fontSize: 12 }}>上一段：</Text>
                        {renderCapRow(nearestPrev, true)}
                      </div>
                    )}
                    {nearestNext && (
                      <div>
                        <Text type="secondary" style={{ fontSize: 12 }}>下一段：</Text>
                        {renderCapRow(nearestNext, true)}
                      </div>
                    )}
                  </>
                ) : (
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    还没有字幕标注。先标记起点/终点并填写动作描述，添加动作片段后即可在此显示字幕
                  </Text>
                )}
              </Space>
            ) : (
              <Space direction="vertical" style={{ width: '100%' }} size={6}>
                {activeCaptionSubs.map(s => renderCapRow(s))}
              </Space>
            )}
          </Card>
        )}

        {/* 帧信息 & 进度条 */}
        <Card size="small" style={{ marginTop: 8 }}>
          <Row gutter={16} align="middle">
            <Col span={4}>
              <Space direction="vertical" size={0}>
                <Text>帧号: <Text strong>{currentFrame + 1}</Text> / {totalFrames}</Text>
                {currentTime !== null && currentTime !== undefined && (
                  <Text type="secondary">时间: {currentTime.toFixed(2)}s / {timeInfo?.duration?.toFixed(1)}s</Text>
                )}
              </Space>
            </Col>
            <Col span={16}>
              <Slider min={0} max={totalFrames - 1} value={currentFrame}
                onChange={onSliderChange}
                onChangeComplete={onSliderAfterChange}
                marks={getAnnotationMarks}
                tooltip={{ formatter: (v) => `帧 ${v}` }}
              />
            </Col>
            <Col span={4} style={{ textAlign: 'right' }}>
              <Space>
                <Button size="small" icon={<LeftOutlined />} onClick={() => stepFrame(-1)} />
                <Button size="small" icon={isPlaying ? <PauseCircleOutlined /> : <PlayCircleOutlined />}
                  onClick={() => setIsPlaying(p => !p)} />
                <Button size="small" icon={<RightOutlined />} onClick={() => stepFrame(1)} />
                <Select size="small" value={playSpeed} onChange={setPlaySpeed}
                  style={{ width: 70 }} options={[
                    { value: 0.25, label: '0.25x' },
                    { value: 0.5, label: '0.5x' },
                    { value: 1, label: '1x' },
                    { value: 2, label: '2x' },
                    { value: 4, label: '4x' },
                  ]} />
              </Space>
            </Col>
          </Row>

          {/* 快捷键提示 */}
          <Alert style={{ marginTop: 8 }} type="info" banner
            message={
              <Text type="secondary" style={{ fontSize: 12 }}>
                快捷键: ←/→ 逐帧 | Shift+←/→ 跳30帧 | 空格 播放/暂停 | S 标记起点 | E 标记终点
              </Text>
            }
          />
        </Card>

        {/* 标注操作区 */}
        <Row gutter={[8, 8]} style={{ marginTop: 8 }}>
          <Col span={10}>
            <Card size="small" title="动作片段标注">
              <Space direction="vertical" style={{ width: '100%' }} size="small">
                <Row gutter={8}>
                  <Col span={12}>
                    <Button block type={markStart !== null ? 'primary' : 'default'}
                      icon={<CheckCircleOutlined />}
                      onClick={() => { setMarkStart(currentFrame); message.info(`起点: 第 ${currentFrame} 帧`); }}>
                      标记起点 {markStart !== null && `(${markStart})`}
                    </Button>
                  </Col>
                  <Col span={12}>
                    <Button block type={markEnd !== null ? 'primary' : 'default'}
                      icon={<CheckCircleOutlined />}
                      onClick={() => { setMarkEnd(currentFrame); message.info(`终点: 第 ${currentFrame} 帧`); }}>
                      标记终点 {markEnd !== null && `(${markEnd})`}
                    </Button>
                  </Col>
                </Row>

                {markStart !== null && markEnd !== null && (
                  <Alert type="success" message={`选中区间: 第 ${markStart} - ${markEnd} 帧 (共 ${markEnd - markStart + 1} 帧)`} />
                )}

                <Form form={subForm} layout="vertical" size="small">
                  <Form.Item name="prompt_en" label="英文 Prompt">
                    <Input placeholder="e.g. Pick up the cup and place it on the table" />
                  </Form.Item>
                  <Form.Item name="prompt_zh" label="中文 Prompt">
                    <Input placeholder="如：拿起杯子放到桌子上" />
                  </Form.Item>
                  <Row gutter={8}>
                    <Col span={12}>
                      <Form.Item name="involved_hand" label="涉及手" initialValue="both">
                        <Select options={[
                          { value: 'left', label: '左手' },
                          { value: 'right', label: '右手' },
                          { value: 'both', label: '双手' },
                        ]} />
                      </Form.Item>
                    </Col>
                    <Col span={12}>
                      <Form.Item name="note" label="备注">
                        <Input placeholder="可选备注" />
                      </Form.Item>
                    </Col>
                  </Row>
                </Form>

                <Button type="primary" block icon={<PlusOutlined />}
                  disabled={markStart === null || markEnd === null}
                  onClick={handleAddSub}>
                  添加为动作片段
                </Button>
              </Space>
            </Card>
          </Col>

          <Col span={14}>
            <Card size="small" title={`动作片段列表 (${allSubEpisodes.length})`}
              extra={<Button size="small" onClick={() => { setMarkStart(null); setMarkEnd(null); }}>清除标记</Button>}>
              <Table
                dataSource={allSubEpisodes}
                rowKey="id"
                size="small"
                pagination={false}
                scroll={{ y: 300 }}
                columns={[
                  { title: '#', dataIndex: 'sub_id', key: 'sid', width: 40 },
                  { title: 'Demo', key: 'demo', width: 80,
                    render: (_: any, r: SubEpisode) => r.demo_id ? <Tag color="blue">{r.demo_id}</Tag> : '-' },
                  { title: '帧范围', key: 'range', width: 100,
                    render: (_: any, r: SubEpisode) => `${r.start_frame}-${r.end_frame}` },
                  { title: '帧数', key: 'cnt', width: 50,
                    render: (_: any, r: SubEpisode) => r.end_frame - r.start_frame + 1 },
                  { title: '英文', dataIndex: 'prompt_en', key: 'en',
                    render: (v: string) => <Text ellipsis style={{ maxWidth: 100 }}>{v}</Text> },
                  { title: '中文', dataIndex: 'prompt_zh', key: 'zh',
                    render: (v: string) => <Text ellipsis style={{ maxWidth: 100 }}>{v}</Text> },
                  { title: '手', dataIndex: 'involved_hand', key: 'hand', width: 50,
                    render: (v: string) => <Tag>{v}</Tag> },
                  { title: '操作', key: 'act', width: 170,
                    render: (_: any, r: SubEpisode) => (
                      <Space size={0}>
                        {r.demo_id && demos.length > 0 && currentDemo !== r.demo_id && (
                          <Button size="small" type="link"
                            onClick={() => { handleSwitchDemo(r.demo_id!); setTimeout(() => goToFrame(r.start_frame), 100); }}>切换</Button>
                        )}
                        <Button size="small" type="link" icon={<StepBackwardOutlined />} title="跳转到起点"
                          onClick={() => jumpToSubFrame(r, false)} />
                        <Button size="small" type="link" icon={<StepForwardOutlined />} title="跳转到终点"
                          onClick={() => jumpToSubFrame(r, true)} />
                        <Button size="small" type="link" danger icon={<DeleteOutlined />} title="删除"
                          onClick={() => handleDeleteSub(r.id)} />
                      </Space>
                    ),
                  },
                ]}
              />
            </Card>
          </Col>
        </Row>

        {/* 数据切分弹窗 */}
        <Modal title="离线数据切分" open={showSplit} onCancel={() => setShowSplit(false)}
          onOk={handleSplit} confirmLoading={loading} okText="开始切分">
          <Alert type="info" message="将按标注的帧范围把 h5 状态动作数据和图片切成多个独立 episode 文件夹，可直接用于 VLA 训练。"
            style={{ marginBottom: 16 }} />
          <Input prefix={<FolderOpenOutlined />} placeholder="输出目录路径"
            value={splitPath} onChange={e => setSplitPath(e.target.value)} />
        </Modal>

        {/* 导出 JSON 预览弹窗（确认后才写入/下载） */}
        <Modal
          title={<Space><ExportOutlined /><Text strong>导出 JSON 预览</Text></Space>}
          open={exportOpen}
          onCancel={() => setExportOpen(false)}
          width={860}
          style={{ top: 20 }}
          footer={[
            <Button key="copy" onClick={() => {
              navigator.clipboard.writeText(exportJson).then(() => message.success('已复制到剪贴板'));
            }}>复制</Button>,
            <Button key="download" icon={<DownloadOutlined />} onClick={doExportDownload}>下载 JSON 文件</Button>,
            <Button key="write" type="primary" icon={<ExportOutlined />} loading={exporting}
              onClick={doExportWrite}>写入数据集目录</Button>,
          ]}
        >
          {exportInfo && (
            <>
              <Row gutter={16} style={{ marginBottom: 8 }}>
                <Col><Text type="secondary">写入位置:</Text> <Text code>{currentProject?.data_dir}/vla_annotation.json</Text></Col>
                <Col><Text type="secondary">动作片段:</Text> <Text strong>{exportInfo.sub_episodes?.length || 0}</Text></Col>
                <Col><Text type="secondary">覆盖率:</Text> <Text strong>{(exportInfo.coverage * 100).toFixed(1)}%</Text></Col>
                <Col><Text type="secondary">已标注帧:</Text> <Text strong>{exportInfo.covered_frames}/{exportInfo.total_frames}</Text></Col>
              </Row>
              {exportInfo.uncovered_ranges?.length > 0 && (
                <Alert type="warning" style={{ marginBottom: 8 }}
                  message={`未标注区间: ${exportInfo.uncovered_ranges.length} 段（导出后仍可继续标注再导出）`} />
              )}
              <Input.TextArea value={exportJson} rows={14} readOnly
                style={{ fontFamily: 'monospace', fontSize: 12 }} />
            </>
          )}
        </Modal>
      </div>
    );
  };

  // ============================================================
  // 主渲染
  // ============================================================
  if (currentProject && step === 2) {
    return renderAnnotate();
  }
  if (step >= 0) {
    return (
      <div>
        {renderOpenData()}
        {/* 目录浏览弹窗 */}
        <Modal title="选择数据目录" open={showDirBrowser} onCancel={() => setShowDirBrowser(false)}
          footer={null} width={600}>
          <Space direction="vertical" style={{ width: '100%' }} size="small">
            <Space>
              <Button size="small" onClick={() => openDirBrowser('/')} disabled={currentDir === '/'}>
                根目录 /
              </Button>
              <Button size="small" onClick={() => {
                const parts = currentDir.split('/').filter(Boolean);
                if (parts.length > 0) {
                  parts.pop();
                  openDirBrowser('/' + parts.join('/'));
                }
              }}>
                上级目录
              </Button>
            </Space>
            <Text strong>当前: {currentDir}</Text>
            <div style={{ maxHeight: 400, overflow: 'auto', border: '1px solid #d9d9d9', borderRadius: 6, padding: 8 }}>
              {dirTreeData.length === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="无子目录" />
              ) : (
                <Tree
                  treeData={dirTreeData}
                  onSelect={(keys) => { if (keys[0]) openDirBrowser(keys[0] as string); }}
                  blockNode
                />
              )}
            </div>
            <Space>
              <Button type="primary" onClick={() => handleDirSelect(currentDir)}>选择当前目录</Button>
              <Button onClick={() => setShowDirBrowser(false)}>取消</Button>
            </Space>
          </Space>
        </Modal>
      </div>
    );
  }
  return renderProjectList();
};

export default VlaAnnotate;
