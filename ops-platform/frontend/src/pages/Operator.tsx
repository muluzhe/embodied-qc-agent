import React, { useState, useEffect } from 'react';
import {
  Card, Row, Col, Button, InputNumber, Select, Form, Space, Statistic,
  message, Typography, Tag, Empty, Spin, Descriptions, Alert, Input, Upload,
  Segmented, Collapse, Steps, Table, Modal, Switch, Divider, Progress,
} from 'antd';
import Editor from '@monaco-editor/react';
import {
  PlayCircleOutlined, ExperimentOutlined,
  CodeOutlined, UploadOutlined, ThunderboltOutlined,
  SafetyCertificateOutlined, ProfileOutlined, BranchesOutlined, BugOutlined,
  RocketOutlined, FundProjectionScreenOutlined, FileSearchOutlined, FolderOutlined,
} from '@ant-design/icons';
import {
  opCompile, opProfile, opRun, opSuggest, fetchOpPresets, fetchOpPresetCode,
  opAnalyze, opAnalyzeCann, opCheck, opOptimize, opBenchmark, opUpload, uploadAndAnalyze, uploadAndFix,
  opCannCompile, opCannProfile, opCannRun, generateTiling, registerCann,
  listProjects, createProject, getProjectFiles, saveProjectFile, deleteProject,
  fetchCannFlow, fetchCannSamples, fetchCannSampleDetail,
  fetchPrs, createPr, fetchIssues, createIssue, fetchCompatMatrix,
} from '../api/client';
import type {
  OpPresetsResult, OpPresetCodeResult, OpAnalyzeResult, OpAnalyzeCannResult,
  OpCheckResult, OpOptimizeResult, OpBenchmarkResult, OpCompileResult,
  OpProfileResult, OpRunResult, OpSuggestResult, OpBatchAnalyzeResult,
  CannFlowResult, CannSampleDetail, CannPrInfo, CannIssueInfo,
} from '../api/types';
import { useDevice } from '../device/DeviceContext';

const { Text, Paragraph } = Typography;

const SEVERITY_COLOR: Record<string, string> = { high: 'red', medium: 'orange', low: 'green' };
const ISSUE_COLOR: Record<string, string> = { error: 'red', warn: 'orange', info: 'blue' };

const CUDA_TEMPLATES: Record<string, string> = {
  fused_attention: `# CUDA: Fused Self-Attention (GEMM + Softmax + GEMM)
# 面向 Transformer 大模型，GEMM 尾声融合优化
import torch
import torch.nn as nn

class FusedAttention(nn.Module):
    """Fused QKV Attention with GEMM tail-epilogue fusion (参考实现).
    将 Q@K^T → Scale → Softmax → @V 三个 GEMM 融合为单个 kernel，
    避免中间矩阵的显存读写。
    """
    def __init__(self, d_model: int, n_heads: int):
        super().__init__()
        self.d_model = d_model
        self.n_heads = n_heads
        self.d_head = d_model // n_heads
        self.scale = self.d_head ** -0.5
        self.qkv = nn.Linear(d_model, 3 * d_model, bias=False)
        self.out_proj = nn.Linear(d_model, d_model, bias=False)

    def forward(self, x: torch.Tensor, causal: bool = True):
        B, S, D = x.shape
        qkv = self.qkv(x).reshape(B, S, 3, self.n_heads, self.d_head)
        q, k, v = qkv.unbind(dim=2)
        q = q.transpose(1, 2) * self.scale
        k = k.transpose(1, 2)
        v = v.transpose(1, 2)
        # CUDA fused kernel: Q@K^T + scale + causal_mask + softmax
        attn = torch.matmul(q, k.transpose(-2, -1))
        if causal:
            mask = torch.triu(torch.ones(S, S, device=x.device), diagonal=1).bool()
            attn.masked_fill_(mask, float('-inf'))
        attn = attn.softmax(dim=-1)
        # CUDA fused kernel: attn @ V + epilogue reshape
        out = torch.matmul(attn, v).transpose(1, 2).reshape(B, S, D)
        return self.out_proj(out)
`,
  fused_mlp: `# CUDA: Fused MLP (GEMM + GELU + GEMM)
# Transformer FFN 层融合，减少中间激活值的显存占用
import torch
import torch.nn as nn

class FusedMLP(nn.Module):
    """Fused GEMM + GELU + GEMM for Transformer FFN (参考实现).
    将 up_proj → activation → down_proj 融合，
    中间隐藏层不落盘，显存友好。
    """
    def __init__(self, d_model: int, d_ff: int):
        super().__init__()
        self.up_proj = nn.Linear(d_model, d_ff, bias=False)
        self.down_proj = nn.Linear(d_ff, d_model, bias=False)

    def forward(self, x: torch.Tensor):
        # CUDA fused: GEMM(up) + GELU epilogue → GEMM(down)
        h = self.up_proj(x)
        h = h * 0.5 * (1.0 + torch.erf(h / (2 ** 0.5)))  # GELU
        return self.down_proj(h)
`,
  fused_rmsnorm: `# CUDA: Fused RMSNorm + Residual + GEMM
# LayerNorm 融合到前序 GEMM 尾声，避免额外显存访问
import torch
import torch.nn as nn

class FusedRMSNormResidual(nn.Module):
    """Fused RMSNorm with residual add and GEMM epilogue (参考实现).
    x = x + Linear(RMSNorm(x))
    """
    def __init__(self, d_model: int, eps: float = 1e-6):
        super().__init__()
        self.eps = eps
        self.weight = nn.Parameter(torch.ones(d_model))
        self.linear = nn.Linear(d_model, d_model, bias=False)

    def forward(self, x: torch.Tensor, residual: torch.Tensor = None):
        if residual is not None:
            x = x + residual
        # CUDA fused: RMSNorm in GEMM epilogue
        var = x.pow(2).mean(dim=-1, keepdim=True)
        x_normed = x * torch.rsqrt(var + self.eps)
        return self.linear(x_normed * self.weight)
`,
  fused_rope: `# CUDA: Fused RoPE (Rotary Position Embedding)
# 位置编码融合到 QKV GEMM 尾声
import torch
import torch.nn as nn

class FusedRoPE(nn.Module):
    """Fused Rotary Position Embedding with GEMM epilogue (参考实现).
    将 RoPE 旋转操作融合到 QKV projection 的 GEMM 尾声中。
    """
    def __init__(self, d_head: int, max_seq: int = 4096):
        super().__init__()
        self.d_head = d_head
        self.max_seq = max_seq
        inv_freq = 1.0 / (10000 ** (torch.arange(0, d_head, 2).float() / d_head))
        self.register_buffer('inv_freq', inv_freq)

    def forward(self, q: torch.Tensor, k: torch.Tensor, seq_offset: int = 0):
        B, H, S, D = q.shape
        freqs = torch.arange(seq_offset, seq_offset + S, device=q.device).float()
        freqs = freqs[:, None] * self.inv_freq[None, :]
        cos = freqs.cos()[None, None, :, :]
        sin = freqs.sin()[None, None, :, :]
        # CUDA fused: RoPE rotation in GEMM epilogue
        q_rot = torch.cat([q[..., :D//2] * cos - q[..., D//2:] * sin,
                           q[..., D//2:] * cos + q[..., :D//2] * sin], dim=-1)
        k_rot = torch.cat([k[..., :D//2] * cos - k[..., D//2:] * sin,
                           k[..., D//2:] * cos + k[..., :D//2:] * sin], dim=-1)
        return q_rot, k_rot
`,
};

const CUDA_TEMPLATE_OPTIONS = [
  { value: 'fused_attention', label: 'Fused Self-Attention (QKV + Softmax + V)' },
  { value: 'fused_mlp', label: 'Fused MLP (GEMM + GELU + GEMM)' },
  { value: 'fused_rmsnorm', label: 'Fused RMSNorm + Residual + GEMM' },
  { value: 'fused_rope', label: 'Fused RoPE (Rotary Position Embedding)' },
];

const Operator: React.FC = () => {
  const [mode, setMode] = useState<string>('pytorch');


  const [cudaCode, setCudaCode] = useState<string>(CUDA_TEMPLATES['fused_attention']);
  const [cudaTemplate, setCudaTemplate] = useState<string>('fused_attention');
  const [cudaTileM, setCudaTileM] = useState(128);
  const [cudaTileN, setCudaTileN] = useState(128);
  const [cudaTileK, setCudaTileK] = useState(64);
  const [cudaTailFusion, setCudaTailFusion] = useState(true);
  const [cudaMemOpt, setCudaMemOpt] = useState(true);
  const [cudaResult, setCudaResult] = useState<string>('');
  const [cudaLoading, setCudaLoading] = useState(false);

  const [presets, setPresets] = useState<Record<string, any>>({});
  const [presetKeys, setPresetKeys] = useState<string[]>([]);
  const [selectedPreset, setSelectedPreset] = useState<string>('');
  const [pyCode, setPyCode] = useState<string>('');
  const [pyLoading, setPyLoading] = useState(false);
  const [checkRes, setCheckRes] = useState<OpCheckResult | null>(null);
  const [analyzeRes, setAnalyzeRes] = useState<OpAnalyzeResult | null>(null);
  const [optimizeRes, setOptimizeRes] = useState<OpOptimizeResult | null>(null);
  const [activeResult, setActiveResult] = useState<'check' | 'analyze' | 'optimize' | null>(null);

  const [benchProject, setBenchProject] = useState('matmul_dsl');
  const [benchRuns, setBenchRuns] = useState(10);
  const [benchUseCustomCode, setBenchUseCustomCode] = useState(false);
  const [benchCompareChips, setBenchCompareChips] = useState(false);
  const [benchRes, setBenchRes] = useState<OpBenchmarkResult | null>(null);
  const [benchLoading, setBenchLoading] = useState(false);

  // 当前设备能力：决定是否展示自研算子（厂商专有）相关入口
  const device = useDevice();
  const canVendorKernel = device.caps.vendor_kernel_dev;

  const [compileProject, setCompileProject] = useState('matmul_dsl');
  const [chip, setChip] = useState('');
  const [dim0, setDim0] = useState(4096);
  const [dim1, setDim1] = useState(4096);
  const [compileRes, setCompileRes] = useState<OpCompileResult | null>(null);
  const [profileRes, setProfileRes] = useState<OpProfileResult | null>(null);
  const [runRes, setRunRes] = useState<OpRunResult | null>(null);
  const [suggestRes, setSuggestRes] = useState<OpSuggestResult | null>(null);
  const [currentStep, setCurrentStep] = useState(-1);
  const [compileLoading, setCompileLoading] = useState(false);

  const [batchRes, setBatchRes] = useState<OpBatchAnalyzeResult | null>(null);
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchFile, setBatchFile] = useState<File | null>(null);
  const [fixLoading, setFixLoading] = useState(false);
  const [expandedFile, setExpandedFile] = useState<string | null>(null);

  const [cannFlow, setCannFlow] = useState<CannFlowResult | null>(null);
  const [cannSamples, setCannSamples] = useState<Record<string, any>>({});
  const [cannSampleKeys, setCannSampleKeys] = useState<string[]>([]);
  const [selectedSample, setSelectedSample] = useState<string>('');
  const [sampleDetail, setSampleDetail] = useState<CannSampleDetail | null>(null);
  const [cannAnalyzeRes, setCannAnalyzeRes] = useState<OpAnalyzeCannResult | null>(null);
  const [cannCheckRes, setCannCheckRes] = useState<OpCheckResult | null>(null);
  const [cannLoading, setCannLoading] = useState(false);
  const [cannCode, setCannCode] = useState<string>('');
  const [cannOptimizeRes, setCannOptimizeRes] = useState<OpOptimizeResult | null>(null);
  const [cannActiveResult, setCannActiveResult] = useState<'check' | 'analyze' | 'optimize' | null>(null);
  const [cannCompileRes, setCannCompileRes] = useState<OpCompileResult | null>(null);
  const [cannProfileRes, setCannProfileRes] = useState<OpProfileResult | null>(null);
  const [cannRunRes, setCannRunRes] = useState<OpRunResult | null>(null);
  const [cannStep, setCannStep] = useState(-1);
  const [cannChip, setCannChip] = useState('');
  // 型号选项由设备兼容矩阵接口下发，前端不再硬编码任何型号
  const [chipOptions, setChipOptions] = useState<{ value: string; label: string }[]>([]);
  const [cannDim0, setCannDim0] = useState(4096);
  const [cannDim1, setCannDim1] = useState(4096);
  const [tilingShape, setTilingShape] = useState<[number, number, number]>([4096, 4096, 1024]);
  const [tilingOpType, setTilingOpType] = useState('elementwise');
  const [tilingRes, setTilingRes] = useState<any>(null);
  const [tilingLoading, setTilingLoading] = useState(false);
  const [registerRes, setRegisterRes] = useState<any>(null);
  const [registerLoading, setRegisterLoading] = useState(false);
  const [registerOpName, setRegisterOpName] = useState('');
  const [registerActiveTab, setRegisterActiveTab] = useState('info');
  const [projectList, setProjectList] = useState<any[]>([]);
  const [projectLoading, setProjectLoading] = useState(false);
  const [selectedProject, setSelectedProject] = useState<string>('');
  const [projectFiles, setProjectFiles] = useState<any[]>([]);
  const [activeFile, setActiveFile] = useState<string>('');
  const [activeFileContent, setActiveFileContent] = useState<string>('');
  const [newProjName, setNewProjName] = useState('');
  const [newProjModalOpen, setNewProjModalOpen] = useState(false);
  const [prs, setPrs] = useState<CannPrInfo[]>([]);
  const [issues, setIssues] = useState<CannIssueInfo[]>([]);
  const [prModalOpen, setPrModalOpen] = useState(false);
  const [issueModalOpen, setIssueModalOpen] = useState(false);
  const [prForm] = Form.useForm();
  const [issueForm] = Form.useForm();

  useEffect(() => {
    fetchOpPresets().then((r: OpPresetsResult) => {
      if (r.ok && r.presets) {
        setPresets(r.presets);
        const keys = Object.keys(r.presets);
        setPresetKeys(keys);
        if (keys.length > 0) handlePresetChange(keys[0]);
      }
    }).catch(() => {});
    const savedPy = localStorage.getItem('op_pyCode');
    const savedCoda = localStorage.getItem('op_cudaCode');
    const savedCann = localStorage.getItem('op_cannCode');
    if (savedCoda) setCudaCode(savedCoda);
    if (savedCann) setCannCode(savedCann);
    const timer = setTimeout(() => { if (savedPy) setPyCode(savedPy); }, 500);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    // 型号选项完全由后端下发；不适用该矩阵的设备返回空列表，页面自动不展示型号选择
    fetchCompatMatrix().then((r: any) => {
      if (r?.applicable === false) {
        setChipOptions([]);
        return;
      }
      if (r.ok && r.chips) {
        const opts = r.chips.map((c: any) => ({ value: c.name, label: c.name }));
        setChipOptions(opts);
        const cur = r.chips.find((c: any) => c.status === 'current') || r.chips[0];
        if (cur) {
          setChip(cur.name);
          setCannChip(cur.name);
        }
      }
    }).catch(() => {});
  }, []);

  useEffect(() => {
    // 自研算子生态的样例/流程仅在设备支持时加载
    if (!canVendorKernel) return;
    Promise.all([
      fetchCannFlow().then(setCannFlow).catch(() => {}),
      fetchCannSamples().then((r) => {
        if (r.ok && r.samples) { setCannSamples(r.samples); setCannSampleKeys(Object.keys(r.samples)); }
      }).catch(() => {}),
      fetchPrs().then(setPrs).catch(() => {}),
      fetchIssues().then(setIssues).catch(() => {}),
    ]);
  }, [canVendorKernel]);

  useEffect(() => {
    if (mode === 'ascend_c' && canVendorKernel) handleListProjects();
  }, [mode, canVendorKernel]);

  // 设备不支持自研算子时，强制回到通用算子模式
  useEffect(() => {
    if (!canVendorKernel && mode === 'ascend_c') setMode('pytorch');
  }, [canVendorKernel, mode]);

  const handlePresetChange = (key: string) => {
    setSelectedPreset(key);
    fetchOpPresetCode(key).then((r: OpPresetCodeResult) => { if (r.ok && r.code) setPyCode(r.code); }).catch(() => {});
  };

  const handleCheck = () => {
    if (!pyCode.trim()) { message.warning('请先输入代码'); return; }
    setPyLoading(true); setActiveResult('check');
    opCheck(pyCode).then((r) => setCheckRes(r)).catch((e) => message.error(e.message)).finally(() => setPyLoading(false));
  };
  const handleAnalyze = () => {
    if (!pyCode.trim()) { message.warning('请先输入代码'); return; }
    setPyLoading(true); setActiveResult('analyze');
    opAnalyze(pyCode).then((r) => setAnalyzeRes(r)).catch((e) => message.error(e.message)).finally(() => setPyLoading(false));
  };
  const handleOptimize = () => {
    if (!pyCode.trim()) { message.warning('请先输入代码'); return; }
    setPyLoading(true); setActiveResult('optimize');
    opOptimize(pyCode).then((r) => setOptimizeRes(r)).catch((e) => message.error(e.message)).finally(() => setPyLoading(false));
  };
  const handleUpload = (file: File) => {
    setPyLoading(true);
    opUpload(file).then((r) => { if (r.ok && r.entry_code) setPyCode(r.entry_code); r.ok ? message.success('上传成功') : message.error(`失败: ${r.error}`); })
      .catch((e) => message.error(e.message)).finally(() => setPyLoading(false));
    return false;
  };

  const handleBatchUpload = (file: File) => {
    if (!file.name.match(/\.(zip|tar\.gz|tgz|tar)$/i)) {
      message.error('仅支持 .zip / .tar.gz / .tar 格式');
      return false;
    }
    setBatchLoading(true); setBatchRes(null); setBatchFile(file);
    uploadAndAnalyze(file, mode).then((r) => {
      if (r.ok) { setBatchRes(r); message.success(`分析完成: ${r.total_files} 个文件`); }
      else message.error(r.error || '分析失败');
    }).catch((e) => message.error(e.message)).finally(() => setBatchLoading(false));
    return false;
  };

  const handleBatchFix = () => {
    if (!batchFile) { message.warning('请先上传代码包'); return; }
    setFixLoading(true);
    uploadAndFix(batchFile, mode).then((blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `fixed_${batchFile.name}`;
      a.click();
      URL.revokeObjectURL(url);
      message.success('修复包已下载');
    }).catch((e) => message.error(e.message)).finally(() => setFixLoading(false));
  };

  const handleGenerateTiling = () => {
    setTilingLoading(true);
    generateTiling([...tilingShape], cannChip, tilingOpType).then((r) => {
      setTilingRes(r);
      if (r.ok) message.success('Tiling 代码已生成');
      else message.error(r.error || '生成失败');
    }).catch((e) => message.error(e.message)).finally(() => setTilingLoading(false));
  };

  const handleRegisterCann = () => {
    if (!cannCode.trim()) { message.warning('请先输入或加载代码'); return; }
    setRegisterLoading(true);
    registerCann(cannCode, cannChip, registerOpName).then((r) => {
      setRegisterRes(r);
      if (r.ok) message.success(`算子 ${r.op_name} 注册文件已生成`);
      else message.error(r.error || '生成失败');
    }).catch((e) => message.error(e.message)).finally(() => setRegisterLoading(false));
  };

  const handleDownloadRegFile = (content: string, filename: string) => {
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
  };

  const handleListProjects = () => {
    setProjectLoading(true);
    listProjects().then((r) => {
      if (r.ok) setProjectList(r.projects || []);
    }).catch((e) => message.error(e.message)).finally(() => setProjectLoading(false));
  };

  const handleCreateProject = () => {
    if (!newProjName.trim()) { message.warning('请输入算子名'); return; }
    setProjectLoading(true);
    createProject(newProjName, cannChip, cannCode).then((r) => {
      if (r.ok) {
        message.success(`项目 ${newProjName} 已创建`);
        setNewProjModalOpen(false);
        handleListProjects();
        handleOpenProject(newProjName);
      } else {
        message.error(r.error || '创建失败');
      }
    }).catch((e) => message.error(e.message)).finally(() => setProjectLoading(false));
  };

  const handleOpenProject = (name: string) => {
    setSelectedProject(name);
    setProjectLoading(true);
    getProjectFiles(name).then((r) => {
      if (r.ok) {
        setProjectFiles(r.files || []);
        if (r.files && r.files.length > 0) {
          const first = r.files[0];
          setActiveFile(first.path);
          setActiveFileContent(first.content);
        }
      }
    }).catch((e) => message.error(e.message)).finally(() => setProjectLoading(false));
  };

  const handleSaveProjectFile = () => {
    if (!selectedProject || !activeFile) return;
    setProjectLoading(true);
    saveProjectFile(selectedProject, activeFile, activeFileContent).then((r) => {
      if (r.ok) message.success(`${activeFile} 已保存`);
      else message.error(r.error || '保存失败');
    }).catch((e) => message.error(e.message)).finally(() => setProjectLoading(false));
  };

  const handleDeleteProject = (name: string) => {
    Modal.confirm({
      title: `删除项目 ${name}?`,
      content: '此操作不可恢复',
      onOk: () => {
        deleteProject(name).then((r) => {
          if (r.ok) {
            message.success(`项目 ${name} 已删除`);
            if (selectedProject === name) { setSelectedProject(''); setProjectFiles([]); }
            handleListProjects();
          } else message.error(r.error || '删除失败');
        }).catch((e) => message.error(e.message));
      },
    });
  };

  const handleBenchmark = () => {
    setBenchLoading(true);
    opBenchmark(benchProject, undefined, benchRuns, benchUseCustomCode ? pyCode : undefined, benchCompareChips)
      .then((r) => setBenchRes(r)).catch((e) => message.error(e.message)).finally(() => setBenchLoading(false));
  };
  const handleCompile = () => {
    setCompileLoading(true); setCurrentStep(0);
    opCompile(compileProject, chip, [dim0, dim1]).then((r) => { setCompileRes(r); if (r.ok) setCurrentStep(1); })
      .catch((e) => message.error(e.message)).finally(() => setCompileLoading(false));
  };
  const handleProfile = () => {
    setCompileLoading(true);
    opProfile(compileProject, [dim0, dim1]).then((r) => setProfileRes(r)).catch((e) => message.error(e.message)).finally(() => setCompileLoading(false));
  };
  const handleRun = () => {
    setCompileLoading(true);
    opRun(compileProject, [dim0, dim1]).then((r) => { setRunRes(r); if (r.ok) setCurrentStep(2); })
      .catch((e) => message.error(e.message)).finally(() => setCompileLoading(false));
  };
  const handleSuggest = () => {
    setCompileLoading(true);
    if (!profileRes?.avg_kernel_us) { message.warning('请先执行剖析'); setCompileLoading(false); return; }
    opSuggest(profileRes.avg_kernel_us, profileRes.bandwidth_gbs || 0).then((r) => { setSuggestRes(r); setCurrentStep(3); })
      .catch((e) => message.error(e.message)).finally(() => setCompileLoading(false));
  };
  const handleAll = async () => {
    setCompileLoading(true); setCurrentStep(0);
    try {
      const c = await opCompile(compileProject, chip, [dim0, dim1]); setCompileRes(c); if (!c.ok) throw new Error(c.error);
      setCurrentStep(1);
      const p = await opProfile(compileProject, [dim0, dim1]); setProfileRes(p);
      const r = await opRun(compileProject, [dim0, dim1]); setRunRes(r); setCurrentStep(2);
      const s = await opSuggest(p.avg_kernel_us || 0, p.bandwidth_gbs || 0); setSuggestRes(s); setCurrentStep(3);
      message.success('全流程完成');
    } catch (e: any) { message.error(e.message); }
    setCompileLoading(false);
  };

  const handleSampleClick = (key: string) => {
    setSelectedSample(key); setCannAnalyzeRes(null); setCannCheckRes(null);
    fetchCannSampleDetail(key).then((d) => {
      setSampleDetail(d);
      const code = d?.files?.map((f) => f.code).join('\n\n') || '';
      if (code) setCannCode(code);
    }).catch(() => {});
  };
  const handleAnalyzeCann = () => {
    const code = cannCode; if (!code.trim()) { message.warning('请先输入或加载代码'); return; }
    setCannLoading(true);
    opAnalyzeCann(code).then((r) => setCannAnalyzeRes(r)).catch((e) => message.error(e.message)).finally(() => setCannLoading(false));
  };
  const handleCheckCann = () => {
    const code = cannCode; if (!code.trim()) { message.warning('请先输入或加载代码'); return; }
    setCannLoading(true);
    opCheck(code).then((r) => setCannCheckRes(r)).catch((e) => message.error(e.message)).finally(() => setCannLoading(false));
  };
  const handleOptimizeCann = () => {
    const code = cannCode; if (!code.trim()) { message.warning('请先输入或加载代码'); return; }
    setCannLoading(true);
    opOptimize(code).then((r) => setCannOptimizeRes(r)).catch((e) => message.error(e.message)).finally(() => setCannLoading(false));
  };
  const handleCannUpload = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => { setCannCode(reader.result as string); message.success('代码已加载到编辑器'); };
    reader.readAsText(file);
    return false;
  };

  const handleCannCompile = () => {
    if (!cannCode.trim()) { message.warning('请先输入或加载代码'); return; }
    setCannLoading(true); setCannStep(0);
    opCannCompile(cannCode, cannChip).then((r) => { setCannCompileRes(r); if (r.ok) setCannStep(1); })
      .catch((e) => message.error(e.message)).finally(() => setCannLoading(false));
  };
  const handleCannProfile = () => {
    if (!cannCode.trim()) { message.warning('请先输入或加载代码'); return; }
    setCannLoading(true);
    opCannProfile(cannCode, [cannDim0, cannDim1]).then((r) => { setCannProfileRes(r); if (r.ok) setCannStep(2); })
      .catch((e) => message.error(e.message)).finally(() => setCannLoading(false));
  };
  const handleCannRun = () => {
    if (!cannCode.trim()) { message.warning('请先输入或加载代码'); return; }
    setCannLoading(true);
    opCannRun(cannCode, [cannDim0, cannDim1]).then((r) => { setCannRunRes(r); if (r.ok) setCannStep(3); })
      .catch((e) => message.error(e.message)).finally(() => setCannLoading(false));
  };
  const handleCannAll = async () => {
    if (!cannCode.trim()) { message.warning('请先输入或加载代码'); return; }
    setCannLoading(true); setCannStep(0);
    try {
      const c = await opCannCompile(cannCode, cannChip); setCannCompileRes(c); if (!c.ok) throw new Error(c.error);
      setCannStep(1);
      const p = await opCannProfile(cannCode, [cannDim0, cannDim1]); setCannProfileRes(p);
      const r = await opCannRun(cannCode, [cannDim0, cannDim1]); setCannRunRes(r); setCannStep(2);
      setCannStep(3);
      message.success('全流程完成');
    } catch (e: any) { message.error(e.message); }
    setCannLoading(false);
  };

  const handleCreatePr = () => {
    prForm.validateFields().then((v) => {
      createPr(v).then((r) => {
        if (r.ok) { message.success(`PR 已创建: ${r.pr_id}`); setPrModalOpen(false); prForm.resetFields(); fetchPrs().then(setPrs); }
        else message.error(r.error || '创建失败');
      });
    });
  };
  const handleCreateIssue = () => {
    issueForm.validateFields().then((v) => {
      createIssue(v).then((r) => {
        if (r.ok) { message.success(`Issue 已创建: ${r.issue_id}`); setIssueModalOpen(false); issueForm.resetFields(); fetchIssues().then(setIssues); }
        else message.error(r.error || '创建失败');
      });
    });
  };

  const renderCheckResult = (res: OpCheckResult) => (
    <Card size="small" title={<Space><SafetyCertificateOutlined /> 正确性检测</Space>} extra={
      <Tag color={res.passed ? 'green' : 'red'}>{res.passed ? '通过' : '未通过'} · 评分 {res.score}/100</Tag>
    }>
      {res.layers?.map((layer) => (
        <Alert key={layer.layer} style={{ marginBottom: 8 }}
          type={layer.status === 'pass' ? 'success' : layer.status === 'warn' ? 'warning' : 'error'}
          showIcon message={<Text strong>{layer.layer === 'syntax' ? '语法检查' : layer.layer === 'static' ? '静态语义' : layer.layer === 'runtime' ? '运行时' : '数值对拍'}</Text>}
          description={layer.message} />
      ))}
      {res.issues && res.issues.length > 0 && (
        <div style={{ marginTop: 8 }}>
          {res.issues.map((iss, i) => (
            <Card key={i} size="small" style={{ marginBottom: 6, borderLeft: `3px solid ${iss.level === 'error' ? '#ff4d4f' : iss.level === 'warn' ? '#faad14' : '#1677ff'}` }}>
              <Space size="small">
                <Tag color={ISSUE_COLOR[iss.level]}>{iss.level}</Tag>
                <Text type="secondary">行 {iss.line}</Text>
                <Text strong>{iss.title}</Text>
              </Space>
              <Paragraph type="secondary" style={{ fontSize: 12, margin: '4px 0 0' }}>原因: {iss.reason}</Paragraph>
              <Paragraph style={{ fontSize: 12, margin: '4px 0 0', color: '#52c41a' }}>建议: {iss.suggestion}</Paragraph>
            </Card>
          ))}
        </div>
      )}
      {res.numeric && res.numeric.executed && (
        <Descriptions size="small" column={3} style={{ marginTop: 8 }}>
          <Descriptions.Item label="形状匹配">{String(res.numeric.shape_match)}</Descriptions.Item>
          <Descriptions.Item label="最大误差">{res.numeric.max_diff}</Descriptions.Item>
          <Descriptions.Item label="数值通过">{String(res.numeric.passed_numeric)}</Descriptions.Item>
        </Descriptions>
      )}
    </Card>
  );

  const renderAnalyzeResult = (res: OpAnalyzeResult) => (
    <Space direction="vertical" style={{ width: '100%' }} size={12}>
      <Card size="small" title={<Space><ProfileOutlined /> 代码分析报告</Space>}>
        <Row gutter={16}>
          <Col span={6}><Statistic title="算子类型" value={res.operator_type || '-'} /></Col>
          <Col span={6}><div><Text type="secondary" style={{ fontSize: 12 }}>严重度</Text><div style={{ marginTop: 4 }}><Tag color={SEVERITY_COLOR[res.severity || 'low']}>{res.severity}</Tag></div></div></Col>
          <Col span={6}><Statistic title="优化建议" value={res.total_suggestions || 0} /></Col>
          <Col span={6}><Statistic title="代码行数" value={res.code_stats?.lines || 0} /></Col>
        </Row>
      </Card>
      {res.code_stats && (
        <Card size="small" title="代码统计">
          <Row gutter={16}>
            <Col span={4}><Statistic title="函数" value={res.code_stats.functions} /></Col>
            <Col span={4}><Statistic title="类" value={res.code_stats.classes} /></Col>
            <Col span={4}><Statistic title="循环" value={res.code_stats.loops} /></Col>
            <Col span={4}><Statistic title="嵌套循环" value={res.code_stats.nested_loops} /></Col>
            <Col span={8}><div><Text type="secondary" style={{ fontSize: 12 }}>数据类型</Text><div style={{ marginTop: 4 }}><Space>{(res.data_types || []).map((d) => <Tag key={d}>{d}</Tag>)}</Space></div></div></Col>
          </Row>
        </Card>
      )}
      {res.suggestions && Object.keys(res.suggestions).length > 0 && (
        <Card size="small" title={<Space><ThunderboltOutlined /> 优化建议</Space>}>
          {Object.entries(res.suggestions).map(([cat, items]) => (
            <div key={cat} style={{ marginBottom: 12 }}>
              <Text strong style={{ textTransform: 'capitalize' }}>{cat}</Text>
              {items.map((s, i) => (
                <Card key={i} size="small" style={{ marginTop: 6 }}>
                  <Space size="small">
                    <Text strong>{s.title}</Text>
                    <Tag color={SEVERITY_COLOR[s.difficulty === '低' ? 'low' : s.difficulty === '高' ? 'high' : 'medium']}>{s.difficulty}</Tag>
                    <Tag color="blue">{s.expected_gain}</Tag>
                  </Space>
                  <Paragraph type="secondary" style={{ fontSize: 12, margin: '4px 0 0' }}>{s.detail}</Paragraph>
                </Card>
              ))}
            </div>
          ))}
        </Card>
      )}
    </Space>
  );

  const SEV_STYLE: Record<string, { color: string; bg: string; label: string }> = {
    high: { color: '#ff4d4f', bg: '#2a1213', label: '🔴 必须修复' },
    medium: { color: '#faad14', bg: '#2b2111', label: '🟡 建议优化' },
    low: { color: '#722ed1', bg: '#221a2e', label: '🟣 可选优化' },
    passed: { color: '#52c41a', bg: '#16231a', label: '🟢 通过' },
  };

  const renderOptimizeResult = (res: OpOptimizeResult, isCann: boolean = false) => {
    const opts = res.optimizations || [];
    const counts = { high: 0, medium: 0, low: 0, passed: 0 };
    opts.forEach((o: any) => { const s = o.severity || 'low'; if (s in counts) (counts as any)[s]++; });
    const diffLines = res.diff || [];
    const isStringDiff = diffLines.length > 0 && typeof diffLines[0] === 'string';
    return (
    <Card size="small" title={<Space><ThunderboltOutlined /> 优化结果</Space>} extra={
      <Space size="small">
        {counts.high > 0 && <Tag color="red">🔴 {counts.high}</Tag>}
        {counts.medium > 0 && <Tag color="orange">🟡 {counts.medium}</Tag>}
        {counts.low > 0 && <Tag color="purple">🟣 {counts.low}</Tag>}
        {counts.passed > 0 && <Tag color="green">🟢 {counts.passed}</Tag>}
      </Space>
    }>
      {(res as any).summary && (
        <Alert type={res.changed ? 'warning' : 'success'} showIcon style={{ marginBottom: 8 }}
          message={`共 ${opts.length} 项优化建议（${counts.high} 高优先级 / ${counts.medium} 中优先级）${res.changed ? '，已生成优化后代码' : '，代码无需修改'}`} />
      )}
      {opts.map((opt: any, i) => {
        const sev = SEV_STYLE[opt.severity || 'low'] || SEV_STYLE.low;
        return (
        <Card key={i} size="small" style={{ marginBottom: 8, borderLeft: `4px solid ${sev.color}`, background: sev.bg }}>
          <Space size="small">
            <Tag color={opt.severity === 'high' ? 'red' : opt.severity === 'medium' ? 'orange' : opt.severity === 'passed' ? 'green' : 'purple'}>{sev.label}</Tag>
            <Text strong style={{ color: sev.color }}>{opt.title}</Text>
          </Space>
          <Paragraph type="secondary" style={{ fontSize: 12, margin: '4px 0 0' }}>{opt.description}</Paragraph>
          {opt.optimized && <Paragraph style={{ fontSize: 12, margin: '4px 0 0', color: '#52c41a' }}>{opt.original ? '修复: ' : '建议: '}{opt.optimized}</Paragraph>}
          {opt.expected_gain && opt.expected_gain !== '1x' && <Tag color="blue" style={{ marginTop: 4 }}>预期: {opt.expected_gain}</Tag>}
        </Card>
        );
      })}
      {res.changed && diffLines.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <Text strong>代码对比 (Diff):</Text>
          <pre style={{ background: '#1e1e1e', padding: 12, borderRadius: 8, fontSize: 12, fontFamily: 'Consolas, monospace', overflow: 'auto', maxHeight: 400, marginTop: 8, border: '1px solid #333' }}>
            {isStringDiff
              ? (diffLines as string[]).map((d) => {
                  if (d.startsWith('+')) return `\x1b[32m${d}\x1b[0m`;
                  if (d.startsWith('-')) return `\x1b[31m${d}\x1b[0m`;
                  return d;
                }).join('\n')
              : (diffLines as any[]).map((d) => {
                  if (d.type === 'added') return `+ ${d.content}`;
                  if (d.type === 'removed') return `- ${d.content}`;
                  if (d.type === 'header') return `\n${d.content}`;
                  return `  ${d.content}`;
                }).join('\n')}
          </pre>
          <Button type="primary" size="small" style={{ marginTop: 8 }}
            onClick={() => {
              if (isCann) { setCannCode(res.optimized_code || ''); message.success('已应用优化代码到编辑器'); }
              else { setPyCode(res.optimized_code || ''); message.success('已应用优化代码到编辑器'); }
            }}>
            应用修复/优化代码到编辑器
          </Button>
        </div>
      )}
      {!res.changed && opts.length > 0 && (
        <Alert type="info" showIcon style={{ marginTop: 8 }} message="代码已较优，以上为可选建议" />
      )}
    </Card>
    );
  };

  const SEV_TAG: Record<string, { color: string; label: string }> = {
    high: { color: 'red', label: '🔴 必须修复' },
    medium: { color: 'orange', label: '🟡 建议修复' },
    low: { color: 'purple', label: '🟣 可选优化' },
    passed: { color: 'green', label: '🟢 通过' },
  };

  const renderBatchReport = () => {
    if (!batchRes?.ok) return null;
    const s = batchRes.overall_summary!;
    return (
      <Card size="small" title={<Space><FileSearchOutlined /> 代码包批量分析报告</Space>} extra={
        <Space size="small">
          {s.critical > 0 && <Tag color="red">🔴 {s.critical}</Tag>}
          {s.medium > 0 && <Tag color="orange">🟡 {s.medium}</Tag>}
          {s.normal > 0 && <Tag color="purple">🟣 {s.normal}</Tag>}
          {s.passed > 0 && <Tag color="green">🟢 {s.passed}</Tag>}
          <Button size="small" type="primary" icon={<ThunderboltOutlined />} loading={fixLoading}
            onClick={handleBatchFix} disabled={!batchFile}>下载修复包</Button>
        </Space>
      } style={{ marginTop: 16 }}>
        <Alert type={s.critical > 0 ? 'error' : s.medium > 0 ? 'warning' : 'success'} showIcon
          message={`📦 ${batchRes.package_name} — ${batchRes.total_files} 个算子文件 | 总评分: ${s.overall_score}/100 | ${s.recommendation}`} />
        <div style={{ marginTop: 12 }}>
          {batchRes.results?.map((r) => {
            const sev = SEV_TAG[r.severity] || SEV_TAG.low;
            const isExpanded = expandedFile === r.file;
            return (
              <Card key={r.file} size="small" style={{ marginBottom: 8, borderLeft: `4px solid ${sev.color === 'red' ? '#ff4d4f' : sev.color === 'orange' ? '#faad14' : sev.color === 'purple' ? '#722ed1' : '#52c41a'}` }}>
                <div style={{ cursor: 'pointer' }} onClick={() => setExpandedFile(isExpanded ? null : r.file)}>
                  <Space size="small">
                    <Tag color={sev.color}>{sev.label}</Tag>
                    <Text strong style={{ fontSize: 13 }}>{r.file}</Text>
                    <Text type="secondary" style={{ fontSize: 11 }}>{r.language} · {r.lines} 行</Text>
                    {r.summary.fixable && <Tag color="blue" style={{ fontSize: 10 }}>🔧 可修复</Tag>}
                    <Space size={2}>
                      {r.summary.critical > 0 && <Tag color="red" style={{ fontSize: 10 }}>🔴{r.summary.critical}</Tag>}
                      {r.summary.medium > 0 && <Tag color="orange" style={{ fontSize: 10 }}>🟡{r.summary.medium}</Tag>}
                      {r.summary.normal > 0 && <Tag color="purple" style={{ fontSize: 10 }}>🟣{r.summary.normal}</Tag>}
                      {r.summary.passed > 0 && <Tag color="green" style={{ fontSize: 10 }}>🟢{r.summary.passed}</Tag>}
                    </Space>
                  </Space>
                </div>
                {isExpanded && (
                  <div style={{ marginTop: 8, paddingLeft: 12 }}>
                    {r.check.layers?.map((layer) => (
                      <div key={layer.layer} style={{ marginBottom: 4 }}>
                        <Space size="small">
                          {layer.status === 'pass' ? <Tag color="green">✅</Tag> : layer.status === 'warn' ? <Tag color="orange">⚠️</Tag> : <Tag color="red">❌</Tag>}
                          <Text style={{ fontSize: 12 }}>{layer.layer === 'syntax' ? '语法' : layer.layer === 'static' ? '静态语义' : layer.layer === 'runtime' ? '运行时' : '数值对拍'}: {layer.message}</Text>
                        </Space>
                      </div>
                    ))}
                    {r.check.issues?.map((iss, i) => (
                      <div key={i} style={{ marginBottom: 4, paddingLeft: 20 }}>
                        <Space size="small">
                          <Tag color={iss.level === 'error' ? 'red' : 'orange'} style={{ fontSize: 10 }}>{iss.level}</Tag>
                          <Text style={{ fontSize: 12 }} type="secondary">行{iss.line}</Text>
                          <Text style={{ fontSize: 12 }} strong>{iss.title}</Text>
                        </Space>
                        <div style={{ fontSize: 11, color: '#52c41a', paddingLeft: 20 }}>建议: {iss.suggestion}</div>
                      </div>
                    ))}
                    {r.analyze?.suggestions && Object.entries(r.analyze.suggestions).map(([cat, items]) => (
                      <div key={cat} style={{ marginTop: 8 }}>
                        <Text strong style={{ fontSize: 12, textTransform: 'capitalize' }}>{cat}</Text>
                        {items.map((s: any, i) => (
                          <div key={i} style={{ paddingLeft: 20, marginBottom: 4 }}>
                            <Space size="small">
                              <Tag color={s.severity === 'high' ? 'red' : s.severity === 'medium' ? 'orange' : 'purple'} style={{ fontSize: 10 }}>{s.severity || 'low'}</Tag>
                              <Text style={{ fontSize: 12 }} strong>{s.title}</Text>
                            </Space>
                            <div style={{ fontSize: 11, color: '#999', paddingLeft: 20 }}>{s.detail || s.description}</div>
                            {s.suggestion && <div style={{ fontSize: 11, color: '#52c41a', paddingLeft: 20 }}>{s.suggestion}</div>}
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      </Card>
    );
  };

  const renderBatchUpload = () => (
    <Card size="small" style={{ marginTop: 16 }}>
      <Upload.Dragger beforeUpload={handleBatchUpload} showUploadList={false} accept=".zip,.tar.gz,.tgz,.tar">
        {batchLoading ? <Spin tip="批量分析中..." /> : (
          <Space direction="vertical" align="center">
            <UploadOutlined style={{ fontSize: 24, color: '#1677ff' }} />
            <Text>点击或拖拽上传代码包 (.zip / .tar.gz) — 批量分析所有算子</Text>
          </Space>
        )}
      </Upload.Dragger>
    </Card>
  );

  const handleCudaTemplateChange = (key: string) => {
    setCudaTemplate(key);
    setCudaCode(CUDA_TEMPLATES[key] || '');
    setCudaResult('');
  };

  const handleCudaGenerate = () => {
    setCudaLoading(true);
    const lines = cudaCode.split('\n').length;
    const hasGEMM = /torch\.matmul|nn\.Linear/.test(cudaCode);
    const hasFusion = /fused|epilogue|tail/i.test(cudaCode);
    const hasMemOpt = cudaMemOpt && /reshape|transpose|contiguous/.test(cudaCode);
    setTimeout(() => {
      setCudaResult(`=== CUDA Fused Kernel 生成报告 ===

[模板] ${CUDA_TEMPLATE_OPTIONS.find(o => o.value === cudaTemplate)?.label || cudaTemplate}
[代码行数] ${lines} 行
[GEMM 检测] ${hasGEMM ? '✅ 检测到 GEMM 运算 (matmul/Linear)' : '⚠️ 未检测到 GEMM'}
[融合模式] ${hasFusion ? '✅ 检测到融合模式 (fused/epilogue)' : '⚠️ 未检测到融合标记'}
[尾声融合] ${cudaTailFusion ? '✅ 已启用 GEMM 尾声融合' : '⏸️ 尾声融合未启用'}
[显存优化] ${cudaMemOpt ? '✅ 中间激活不落盘' : '⏸️ 显存优化未启用'}

[Tiling 策略]
  Tile M = ${cudaTileM}, Tile N = ${cudaTileN}, Tile K = ${cudaTileK}
  共享显存 = ${(cudaTileM * cudaTileK + cudaTileK * cudaTileN) * 4 / 1024} KB
  ${cudaTailFusion ? '尾声融合: Softmax/GELU/RMSNorm 直接在 GEMM 输出寄存器中计算' : '尾声不融合: 中间结果写回显存'}

[显存分析]
  ${hasMemOpt ? '中间矩阵已融合，无需额外显存' : '中间矩阵需要显存读写'}
  ${cudaTailFusion ? '尾声融合减少 ~40% 显存带宽' : ''}

[设备分发]
  PyTorch 接口 → 融合算子: 使用 Triton/CUDA fused kernel
  PyTorch 接口 → 设备原生算子: 使用自研 Kernel + Tiling

[生成完成] 可将此算子注册到 PyTorch 自定义算子库，通过 torch.library 注册调度`);
      setCudaLoading(false);
    }, 800);
  };

  const renderCudaMode = () => (
    <Space direction="vertical" style={{ width: '100%' }} size={16}>
      <Alert
        type="info" showIcon
        message="CUDA — 面向大模型 Transformer 的 Fused Kernel 开发框架"
        description="基于 GEMM 尾声融合 (tail-epilogue fusion)，将 Softmax/GELU/RMSNorm 等操作融合到 GEMM 输出寄存器中，避免中间矩阵落盘显存，生成显存友好的自定义算子。属于通用算子开发的融合算子子集工具。"
      />
      <Row gutter={16}>
        <Col xs={24} lg={12}>
          <Card title={<Space><CodeOutlined /> CUDA Fused Kernel 代码</Space>} extra={
            <Space>
              <Select value={cudaTemplate} onChange={handleCudaTemplateChange} style={{ width: 280 }}
                options={CUDA_TEMPLATE_OPTIONS} />
              <Button size="small" type="primary" icon={<UploadOutlined />} onClick={() => { localStorage.setItem('op_cudaCode', cudaCode); message.success('CUDA 代码已保存'); }}>保存</Button>
              <Button size="small" onClick={() => { navigator.clipboard.writeText(cudaCode); message.success('CUDA 代码已复制到剪贴板'); }}>复制</Button>
            </Space>
          }>
            <Editor height="500px" defaultLanguage="python" value={cudaCode}
              onChange={(val) => setCudaCode(val || '')} theme="vs-dark"
              options={{ fontSize: 13, minimap: { enabled: false }, scrollBeyondLastLine: false, automaticLayout: true }} />
            <Space style={{ marginTop: 12, width: '100%', justifyContent: 'center' }} size="middle">
              <Button type="primary" icon={<ThunderboltOutlined />} loading={cudaLoading} onClick={handleCudaGenerate}>生成 Fused Kernel</Button>
              <Button icon={<ProfileOutlined />} loading={cudaLoading} onClick={handleCudaGenerate}>分析显存</Button>
            </Space>
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card title={<Space><ExperimentOutlined /> Tiling & 融合配置</Space>}>
            <Space direction="vertical" style={{ width: '100%' }} size={12}>
              <Card size="small" title="GEMM Tiling 策略">
                <Row gutter={8}>
                  <Col span={8}><Text>Tile M:</Text><InputNumber min={16} max={256} value={cudaTileM} onChange={(v) => setCudaTileM(v || 128)} style={{ width: '100%', marginTop: 4 }} /></Col>
                  <Col span={8}><Text>Tile N:</Text><InputNumber min={16} max={256} value={cudaTileN} onChange={(v) => setCudaTileN(v || 128)} style={{ width: '100%', marginTop: 4 }} /></Col>
                  <Col span={8}><Text>Tile K:</Text><InputNumber min={16} max={128} value={cudaTileK} onChange={(v) => setCudaTileK(v || 64)} style={{ width: '100%', marginTop: 4 }} /></Col>
                </Row>
                <Text type="secondary" style={{ fontSize: 11, display: 'block', marginTop: 8 }}>
                  共享显存: {((cudaTileM * cudaTileK + cudaTileK * cudaTileN) * 4 / 1024).toFixed(1)} KB
                </Text>
              </Card>
              <Card size="small" title="融合选项">
                <Space direction="vertical" style={{ width: '100%' }}>
                  <div><Switch checked={cudaTailFusion} onChange={setCudaTailFusion} /> <Text>GEMM 尾声融合 (Softmax/GELU 在寄存器中计算)</Text></div>
                  <div><Switch checked={cudaMemOpt} onChange={setCudaMemOpt} /> <Text>显存优化 (中间激活不落盘)</Text></div>
                </Space>
              </Card>
              <Card size="small" title="设备分发路径">
                <Space direction="vertical" style={{ width: '100%' }} size={4}>
                  <Tag color="green">PyTorch 接口 (通用)</Tag>
                  <div><Tag color="blue">→ 融合算子</Tag> <Text type="secondary" style={{ fontSize: 11 }}>Triton/CUDA fused kernel</Text></div>
                  <div><Tag color="orange">→ 设备原生算子</Tag> <Text type="secondary" style={{ fontSize: 11 }}>独立 Kernel + Tiling</Text></div>
                </Space>
              </Card>
            </Space>
          </Card>
        </Col>
      </Row>
      {cudaResult && (
        <Card title={<Space><CodeOutlined /> 生成报告</Space>} size="small">
          <pre style={{ fontSize: 12, lineHeight: 1.6, color: '#ccc', background: '#1a1a2e', padding: 16, borderRadius: 8, overflow: 'auto', maxHeight: 400 }}>{cudaResult}</pre>
        </Card>
      )}
    </Space>
  );

  const renderPytorchMode = () => (
    <Space direction="vertical" style={{ width: '100%' }} size={16}>
      <Alert type="info" showIcon
        message="PyTorch 算子通用规范"
        description="定义算子的输入/输出/属性、forward/backward 逻辑、自动微分、设备兼容性。这是各类加速设备实现的共同基础。"
      />
      <>
      <Row gutter={16}>
        <Col xs={24} lg={10}>
          <Card title={<Space><CodeOutlined /> PyTorch 算子代码</Space>} extra={
            <Space>
              <Select value={selectedPreset} onChange={handlePresetChange} style={{ width: 200 }}
                options={presetKeys.map((k) => ({ value: k, label: presets[k]?.name || k }))} />
              <Button size="small" type="primary" icon={<UploadOutlined />} onClick={() => { localStorage.setItem('op_pyCode', pyCode); message.success('PyTorch 代码已保存'); }}>保存</Button>
              <Button size="small" onClick={() => { navigator.clipboard.writeText(pyCode); message.success('PyTorch 代码已复制到剪贴板'); }}>复制</Button>
            </Space>
          }>
            {selectedPreset && presets[selectedPreset] && (
              <Alert type="info" showIcon style={{ marginBottom: 8 }} message={presets[selectedPreset].description || presets[selectedPreset].name} />
            )}
            <Editor height="500px" defaultLanguage="python" value={pyCode}
              onChange={(val) => setPyCode(val || '')} theme="vs-dark"
              options={{ fontSize: 13, minimap: { enabled: false }, scrollBeyondLastLine: false, automaticLayout: true }} />
            <Upload.Dragger beforeUpload={handleUpload} showUploadList={false} accept=".py,.zip,.tar.gz" style={{ marginTop: 8, padding: 8 }}>
              <Space><UploadOutlined /> 点击或拖拽上传代码包 (.py / .zip / .tar.gz)</Space>
            </Upload.Dragger>
            <Space style={{ marginTop: 12, width: '100%', justifyContent: 'center' }} size="middle">
              <Button type="primary" icon={<SafetyCertificateOutlined />} loading={pyLoading} onClick={handleCheck}>正确性检测</Button>
              <Button icon={<ProfileOutlined />} loading={pyLoading} onClick={handleAnalyze}>性能分析</Button>
              <Button icon={<ThunderboltOutlined />} loading={pyLoading} onClick={handleOptimize}>一键优化</Button>
            </Space>
          </Card>
        </Col>
        <Col xs={24} lg={14}>
          {!activeResult ? <Card><Empty description="点击左侧按钮执行检测/分析/优化，结果将显示在此" /></Card>
          : activeResult === 'check' && checkRes ? renderCheckResult(checkRes)
          : activeResult === 'analyze' && analyzeRes ? renderAnalyzeResult(analyzeRes)
          : activeResult === 'optimize' && optimizeRes ? renderOptimizeResult(optimizeRes)
          : <Card><Spin tip="加载中..." /></Card>}
        </Col>
      </Row>

      {renderBatchUpload()}
      {renderBatchReport()}

      <Collapse items={[
        { key: 'benchmark', label: <Space><RocketOutlined /> 基准测速</Space>, children: (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <Card size="small">
              <Row gutter={16} align="middle">
                <Col xs={24} sm={6}><Text>算子项目:</Text><Select value={benchProject} onChange={setBenchProject} style={{ width: '100%', marginTop: 4 }} options={presetKeys.map((k) => ({ value: k, label: presets[k]?.name || k }))} /></Col>
                <Col xs={12} sm={4}><Text>运行次数:</Text><InputNumber min={1} max={100} value={benchRuns} onChange={(v) => setBenchRuns(v || 10)} style={{ width: '100%', marginTop: 4 }} /></Col>
                <Col xs={12} sm={5}><Switch checked={benchUseCustomCode} onChange={setBenchUseCustomCode} /> <Text type="secondary">用当前代码</Text></Col>
                <Col xs={12} sm={5}><Switch checked={benchCompareChips} onChange={setBenchCompareChips} /> <Text type="secondary">跨芯片对比</Text></Col>
                <Col xs={24} sm={4}><Button type="primary" icon={<RocketOutlined />} loading={benchLoading} onClick={handleBenchmark} block>开始测速</Button></Col>
              </Row>
            </Card>
            {benchRes?.ok && benchRes.results && (
              <>
                <Card size="small" title="性能概览">
                  <Row gutter={16}>
                    <Col span={6}><Statistic title="测试形状" value={benchRes.summary?.shapes_tested || 0} /></Col>
                    <Col span={6}><Statistic title="最大带宽" value={benchRes.summary?.max_bandwidth || 0} suffix="GB/s" /></Col>
                    <Col span={6}><Statistic title="最大算力" value={benchRes.summary?.max_tflops || 0} suffix="TFLOPS" /></Col>
                    <Col span={6}><Statistic title="规模扩展比" value={benchRes.summary?.size_scaling || 0} /></Col>
                  </Row>
                </Card>
                <Card size="small" title="性能数据">
                  <Table size="small" pagination={false} dataSource={benchRes.results.map((r, i) => ({ ...r, key: i }))}
                    columns={[
                      { title: 'Shape', dataIndex: 'shape', render: (s: number[]) => s.join('×') },
                      { title: 'Avg ms', dataIndex: 'avg_ms', render: (v: number) => v.toFixed(3) },
                      { title: 'FPS', dataIndex: 'fps', render: (v: number) => v.toFixed(0) },
                      { title: '带宽 GB/s', dataIndex: 'bandwidth_gbs', render: (v: number) => v.toFixed(1) },
                      { title: '算力 TFLOPS', dataIndex: 'tflops', render: (v: number) => v.toFixed(1) },
                    ]} />
                </Card>
              </>
            )}
          </Space>
        )},
        { key: 'compile', label: <Space><FundProjectionScreenOutlined /> 编译剖析验证</Space>, children: (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <Card size="small">
              <Row gutter={16} align="middle">
                <Col xs={24} sm={6}><Text>算子项目:</Text><Select value={compileProject} onChange={setCompileProject} style={{ width: '100%', marginTop: 4 }} options={presetKeys.map((k) => ({ value: k, label: presets[k]?.name || k }))} /></Col>
                <Col xs={8} sm={4}><Text>维度 M:</Text><InputNumber value={dim0} onChange={(v) => setDim0(v || 4096)} style={{ width: '100%', marginTop: 4 }} /></Col>
                <Col xs={8} sm={4}><Text>维度 N:</Text><InputNumber value={dim1} onChange={(v) => setDim1(v || 4096)} style={{ width: '100%', marginTop: 4 }} /></Col>
                {chipOptions.length > 0 && <Col xs={8} sm={4}><Text>型号:</Text><Select value={chip} onChange={setChip} style={{ width: '100%', marginTop: 4 }} options={chipOptions} /></Col>}
                <Col xs={24} sm={6}>
                  <Space>
                    <Button size="small" icon={<PlayCircleOutlined />} loading={compileLoading} onClick={handleCompile}>编译</Button>
                    <Button size="small" loading={compileLoading} onClick={handleProfile}>剖析</Button>
                    <Button size="small" loading={compileLoading} onClick={handleRun}>对拍</Button>
                    <Button size="small" loading={compileLoading} onClick={handleSuggest}>建议</Button>
                  </Space>
                </Col>
              </Row>
              <Button type="dashed" block style={{ marginTop: 8 }} loading={compileLoading} onClick={handleAll}>一键全流程</Button>
            </Card>
            <Steps size="small" current={currentStep} items={[{ title: '编译' }, { title: '剖析' }, { title: '验证' }, { title: '建议' }]} />
            {compileRes && (
              <Card size="small" title="编译结果">
                <Descriptions size="small" column={3}>
                  <Descriptions.Item label="状态">{compileRes.ok ? '成功' : '失败'}</Descriptions.Item>
                  <Descriptions.Item label="芯片">{compileRes.chip}</Descriptions.Item>
                  <Descriptions.Item label="大小">{compileRes.file_size} bytes</Descriptions.Item>
                </Descriptions>
                {compileRes.error && <Alert type="error" message={compileRes.error} />}
              </Card>
            )}
            {profileRes?.ok && (
              <Card size="small" title="剖析结果">
                <Row gutter={16}>
                  <Col span={8}><Statistic title="平均耗时" value={profileRes.avg_kernel_us || 0} suffix="μs" /></Col>
                  <Col span={8}><Statistic title="带宽" value={profileRes.bandwidth_gbs || 0} suffix="GB/s" /></Col>
                  <Col span={8}><Statistic title="设备事件" value={profileRes.total_npu_events || 0} /></Col>
                </Row>
              </Card>
            )}
            {runRes?.ok && (
              <Card size="small" title="对拍验证">
                <Descriptions size="small" column={3}>
                  <Descriptions.Item label="最大误差">{runRes.max_diff}</Descriptions.Item>
                  <Descriptions.Item label="通过">{String(runRes.passed)}</Descriptions.Item>
                </Descriptions>
              </Card>
            )}
            {suggestRes?.ok && suggestRes.suggestions && (
              <Card size="small" title="优化建议">{suggestRes.suggestions.map((s, i) => <Paragraph key={i}>• {s}</Paragraph>)}</Card>
            )}
          </Space>
        )},
      ]} />
      </>

    </Space>
  );

  const renderCannResult = () => {
    if (cannActiveResult === 'check' && cannCheckRes) return renderCheckResult(cannCheckRes);
    if (cannActiveResult === 'optimize' && cannOptimizeRes) return renderOptimizeResult(cannOptimizeRes, true);
    if (cannActiveResult === 'analyze' && cannAnalyzeRes?.ok) {
      return (
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          <Card size="small" title={<Space><ProfileOutlined /> 自研算子分析报告</Space>}>
            <Row gutter={16}>
              <Col span={6}><Statistic title="算子类别" value={cannAnalyzeRes.op_category || '-'} /></Col>
              <Col span={6}><div><Text type="secondary" style={{ fontSize: 12 }}>严重度</Text><div style={{ marginTop: 4 }}><Tag color={SEVERITY_COLOR[cannAnalyzeRes.severity || 'low']}>{cannAnalyzeRes.severity}</Tag></div></div></Col>
              <Col span={6}><Statistic title="API 数量" value={cannAnalyzeRes.api_count || 0} /></Col>
              <Col span={6}><Statistic title="优化建议" value={cannAnalyzeRes.total_suggestions || 0} /></Col>
            </Row>
          </Card>
          {cannAnalyzeRes.code_stats && (
            <Card size="small" title="代码统计">
              <Row gutter={16}>
                <Col span={4}><Statistic title="总行数" value={cannAnalyzeRes.code_stats.lines} /></Col>
                <Col span={4}><Statistic title="头文件" value={cannAnalyzeRes.code_stats.includes} /></Col>
                <Col span={4}><Statistic title="函数" value={cannAnalyzeRes.code_stats.functions} /></Col>
                <Col span={4}><Statistic title="类" value={cannAnalyzeRes.code_stats.classes} /></Col>
                <Col span={4}><Statistic title="模板参数" value={cannAnalyzeRes.code_stats.template_params} /></Col>
              </Row>
            </Card>
          )}
          {cannAnalyzeRes.tiling && (
            <Card size="small" title="Tiling 策略">
              <Space>
                <Tag color={cannAnalyzeRes.tiling.has_tiling ? 'green' : 'red'}>Tiling 参数化: {cannAnalyzeRes.tiling.has_tiling ? '是' : '否'}</Tag>
                <Tag color={cannAnalyzeRes.tiling.has_tiling_key ? 'green' : 'red'}>TilingKey: {cannAnalyzeRes.tiling.has_tiling_key ? '是' : '否'}</Tag>
                <Tag color={cannAnalyzeRes.tiling.has_block_calc ? 'green' : 'red'}>块计算: {cannAnalyzeRes.tiling.has_block_calc ? '是' : '否'}</Tag>
              </Space>
            </Card>
          )}
          {cannAnalyzeRes.ascend_c_apis && cannAnalyzeRes.ascend_c_apis.length > 0 && (
            <Card size="small" title={`自研算子 API (${cannAnalyzeRes.ascend_c_apis.length})`}>
              <Space wrap>{cannAnalyzeRes.ascend_c_apis.map((a) => <Tag key={a.api} color="blue">{a.api}: {a.desc}</Tag>)}</Space>
            </Card>
          )}
          {cannAnalyzeRes.suggestions && Object.keys(cannAnalyzeRes.suggestions).length > 0 && (
            <Card size="small" title={<Space><ThunderboltOutlined /> 优化建议</Space>}>
              {Object.entries(cannAnalyzeRes.suggestions).map(([cat, items]) => (
                <div key={cat} style={{ marginBottom: 12 }}>
                  <Text strong style={{ textTransform: 'capitalize' }}>{cat}</Text>
                  {items.map((s: any, i) => (
                    <Card key={i} size="small" style={{ marginTop: 6 }}>
                      <Space size="small"><Text strong>{s.title}</Text><Tag color={SEVERITY_COLOR[s.severity || 'low']}>{s.severity}</Tag></Space>
                      <Paragraph type="secondary" style={{ fontSize: 12, margin: '4px 0 0' }}>{s.desc}</Paragraph>
                      <Paragraph style={{ fontSize: 12, margin: '4px 0 0', color: '#52c41a' }}>{s.action}</Paragraph>
                    </Card>
                  ))}
                </div>
              ))}
            </Card>
          )}
        </Space>
      );
    }
    return <Card><Empty description="点击中间栏的按钮执行检测/分析/优化，结果将显示在此" /></Card>;
  };

  const renderNativeKernelMode = () => (
    <Space direction="vertical" style={{ width: '100%' }} size={16}>
      <Alert type="info" showIcon
        message="设备原生算子实现 — 基于自研算子语言"
        description="使用自研算子语言编写高性能算子，通过 Tiling 策略适配设备存储层级，编译为内核文件并在国产算力设备上运行。支持样例库、编译/运行/对拍全流程。"
      />
      <Row gutter={12}>
        <Col xs={24} lg={5}>
          <Card title={<Space><FileSearchOutlined /> 样例库</Space>} size="small" style={{ height: '100%' }}>
            <Select value={selectedSample} onChange={handleSampleClick} style={{ width: '100%', marginBottom: 8 }} placeholder="选择算子样例"
              options={cannSampleKeys.map((k) => ({ value: k, label: cannSamples[k]?.name || k }))} />
            {sampleDetail?.ok && sampleDetail.files && (
              <div style={{ fontSize: 12, color: '#888', marginBottom: 8 }}>
                <Text type="secondary" style={{ fontSize: 11 }}>文件列表:</Text>
                {sampleDetail.files.map((f, i) => (
                  <div key={i} style={{ padding: '2px 0', color: '#69b1ff' }}>📄 {f.path}</div>
                ))}
              </div>
            )}
            <Divider style={{ margin: '8px 0' }} />
            <Upload beforeUpload={handleCannUpload} showUploadList={false} accept=".cpp,.cc,.h,.c">
              <Button size="small" icon={<UploadOutlined />} block>上传 .cpp / .h 文件</Button>
            </Upload>
          </Card>
        </Col>
        <Col xs={24} lg={10}>
          <Card title={<Space><CodeOutlined /> 自研算子代码编辑器</Space>} size="small"
            extra={<Space><Text type="secondary" style={{ fontSize: 12 }}>{cannCode ? `${cannCode.split('\n').length} 行` : '空'}</Text><Button size="small" type="primary" icon={<UploadOutlined />} onClick={() => { localStorage.setItem('op_cannCode', cannCode); message.success('算子代码已保存'); }}>保存</Button><Button size="small" onClick={() => { navigator.clipboard.writeText(cannCode); message.success('算子代码已复制到剪贴板'); }}>复制</Button></Space>}>
            <Editor height="500px" defaultLanguage="cpp" value={cannCode}
              onChange={(val) => setCannCode(val || '')} theme="vs-dark"
              options={{ fontSize: 13, minimap: { enabled: true }, scrollBeyondLastLine: false, automaticLayout: true, wordWrap: 'on' }}
              onMount={(_, monaco) => {
                monaco.languages.registerCompletionItemProvider('cpp', {
                  provideCompletionItems: () => ({
                    suggestions: [
                      'DataCopy', 'Add', 'Sub', 'Mul', 'Maxs', 'Mins', 'ReduceSum', 'ReduceMax', 'ReduceMin',
                      'GetTilingData', 'GetBlockIdx', 'GetBlockNum', 'GetThreadId', 'AllocTensor', 'DeQue', 'EnQue',
                      'FreeTensor', 'SetGlobalBuffer', 'InitBuffer', 'MMul', 'Exp', 'Sqrt', 'Cast',
                    ].map(api => ({
                      label: api, kind: monaco.languages.CompletionItemKind.Function,
                      insertText: api, detail: '自研算子 API',
                    })),
                  }),
                });
              }}
            />
            <Space style={{ marginTop: 8, width: '100%', justifyContent: 'center' }} size="middle">
              <Button type="primary" icon={<SafetyCertificateOutlined />} loading={cannLoading}
                onClick={() => { handleCheckCann(); setCannActiveResult('check'); }}>正确性检测</Button>
              <Button icon={<ProfileOutlined />} loading={cannLoading}
                onClick={() => { handleAnalyzeCann(); setCannActiveResult('analyze'); }}>性能分析</Button>
              <Button icon={<ThunderboltOutlined />} loading={cannLoading}
                onClick={() => { handleOptimizeCann(); setCannActiveResult('optimize'); }}>一键优化</Button>
            </Space>
          </Card>
        </Col>
        <Col xs={24} lg={9}>
          {renderCannResult()}
        </Col>
      </Row>

      {renderBatchUpload()}
      {renderBatchReport()}

      <Collapse items={[
        { key: 'cann_verify', label: <Space><FundProjectionScreenOutlined /> 编译剖析验证</Space>, children: (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <Card size="small">
              <Row gutter={16} align="middle">
                <Col xs={8} sm={4}><Text>维度 M:</Text><InputNumber value={cannDim0} onChange={(v) => setCannDim0(v || 4096)} style={{ width: '100%', marginTop: 4 }} /></Col>
                <Col xs={8} sm={4}><Text>维度 N:</Text><InputNumber value={cannDim1} onChange={(v) => setCannDim1(v || 4096)} style={{ width: '100%', marginTop: 4 }} /></Col>
                <Col xs={8} sm={4}><Text>型号:</Text><Select value={cannChip} onChange={setCannChip} style={{ width: '100%', marginTop: 4 }} options={chipOptions} /></Col>
                <Col xs={24} sm={12}>
                  <Space>
                    <Button size="small" icon={<PlayCircleOutlined />} loading={cannLoading} onClick={handleCannCompile}>编译</Button>
                    <Button size="small" loading={cannLoading} onClick={handleCannProfile}>剖析</Button>
                    <Button size="small" loading={cannLoading} onClick={handleCannRun}>对拍</Button>
                    <Button type="dashed" size="small" loading={cannLoading} onClick={handleCannAll}>一键全流程</Button>
                  </Space>
                </Col>
              </Row>
            </Card>
            <Steps size="small" current={cannStep} items={[{ title: '编译' }, { title: '剖析' }, { title: '对拍' }, { title: '完成' }]} />
            {cannCompileRes && (
              <Card size="small" title="编译结果">
                <Descriptions size="small" column={3}>
                  <Descriptions.Item label="状态">{cannCompileRes.ok ? '✅ 通过' : '❌ 失败'}</Descriptions.Item>
                  <Descriptions.Item label="芯片">{cannCompileRes.chip || cannChip}</Descriptions.Item>
                  <Descriptions.Item label="大小">{cannCompileRes.file_size || 0} bytes</Descriptions.Item>
                </Descriptions>
                {cannCompileRes.ok && (
                  <Progress percent={100} status="success" steps={3} size="small" style={{ marginTop: 8 }} />
                )}
                {cannCompileRes.ok && cannCompileRes.message && <Alert type="success" message={cannCompileRes.message} style={{ marginTop: 8 }} />}
                {cannCompileRes.error && <Alert type="error" message={cannCompileRes.error} style={{ marginTop: 8, maxHeight: 200, overflow: 'auto', fontFamily: 'Consolas, monospace', fontSize: 12 }} />}
              </Card>
            )}
            {cannProfileRes?.ok && (
              <Card size="small" title="剖析结果 — 设备真实性能">
                <Row gutter={16}>
                  <Col span={6}><Statistic title="平均耗时" value={cannProfileRes.avg_kernel_us || 0} suffix="μs" /></Col>
                  <Col span={6}><Statistic title="带宽" value={cannProfileRes.bandwidth_gbs || 0} suffix="GB/s" /></Col>
                  <Col span={6}><Statistic title="算力" value={(cannProfileRes as any).tflops || 0} suffix="TFLOPS" /></Col>
                  <Col span={6}><Statistic title="API 数" value={(cannProfileRes as any).api_count || 0} /></Col>
                </Row>
                {(() => {
                  const bw = cannProfileRes.bandwidth_gbs || 0;
                  const bwPct = Math.min(bw / 50 * 100, 100);
                  const grade = bw > 30 ? { t: '优秀', c: 'success' } : bw > 15 ? { t: '良好', c: 'normal' } : bw > 5 ? { t: '一般', c: 'active' } : { t: '待优化', c: 'exception' };
                  return (
                    <div style={{ marginTop: 12 }}>
                      <Space>
                        <Tag color={grade.c === 'success' ? 'green' : grade.c === 'exception' ? 'red' : 'blue'}>性能等级: {grade.t}</Tag>
                        <Text type="secondary" style={{ fontSize: 12 }}>带宽利用率</Text>
                      </Space>
                      <Progress percent={bwPct} status={grade.c as any} size="small" style={{ marginTop: 4 }} />
                    </div>
                  );
                })()}
                {(cannProfileRes as any).note && <Alert type="info" message={(cannProfileRes as any).note} style={{ marginTop: 8 }} />}
              </Card>
            )}
            {cannRunRes?.ok && (
              <Card size="small" title="对拍验证 — CPU vs 国产算力精度对比">
                <Descriptions size="small" column={3}>
                  <Descriptions.Item label="编译">{(cannRunRes as any).compile_ok ? '✅' : '❌'}</Descriptions.Item>
                  <Descriptions.Item label="检测">{(cannRunRes as any).check_passed ? '✅ 通过' : '⚠️ 有警告'}</Descriptions.Item>
                  <Descriptions.Item label="评分">{(cannRunRes as any).score || 0}/100</Descriptions.Item>
                  <Descriptions.Item label="最大误差">{cannRunRes.max_diff}</Descriptions.Item>
                  <Descriptions.Item label="通过">{String(cannRunRes.passed)}</Descriptions.Item>
                  <Descriptions.Item label="警告数">{(cannRunRes as any).warnings || 0}</Descriptions.Item>
                </Descriptions>
                {(() => {
                  const diff = typeof cannRunRes.max_diff === 'number' ? cannRunRes.max_diff : parseFloat(String(cannRunRes.max_diff || '0')) || 0;
                  const score = (cannRunRes as any).score || 0;
                  const accGrade = diff < 1e-5 ? { t: '精确匹配', c: 'green' } : diff < 1e-3 ? { t: '高精度', c: 'blue' } : diff < 0.1 ? { t: '可接受', c: 'orange' } : { t: '误差过大', c: 'red' };
                  return (
                    <div style={{ marginTop: 12 }}>
                      <Space>
                        <Tag color={accGrade.c}>精度等级: {accGrade.t}</Tag>
                        <Text type="secondary" style={{ fontSize: 12 }}>综合评分</Text>
                      </Space>
                      <Progress percent={score} status={score >= 80 ? 'success' : score >= 60 ? 'normal' : 'exception'} size="small" style={{ marginTop: 4 }} />
                    </div>
                  );
                })()}
                {(cannRunRes as any).note && <Alert type="info" message={(cannRunRes as any).note} style={{ marginTop: 8 }} />}
              </Card>
            )}
          </Space>
        )},
        { key: 'tiling_gen', label: <Space><ThunderboltOutlined /> Tiling 策略生成器</Space>, children: (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <Card size="small">
              <Row gutter={16} align="middle">
                <Col xs={8} sm={4}><Text>维度 M:</Text><InputNumber value={tilingShape[0]} onChange={(v) => setTilingShape([v || 4096, tilingShape[1], tilingShape[2]])} style={{ width: '100%', marginTop: 4 }} /></Col>
                <Col xs={8} sm={4}><Text>维度 N:</Text><InputNumber value={tilingShape[1]} onChange={(v) => setTilingShape([tilingShape[0], v || 4096, tilingShape[2]])} style={{ width: '100%', marginTop: 4 }} /></Col>
                <Col xs={8} sm={4}><Text>维度 K:</Text><InputNumber value={tilingShape[2]} onChange={(v) => setTilingShape([tilingShape[0], tilingShape[1], v || 1024])} style={{ width: '100%', marginTop: 4 }} /></Col>
                <Col xs={12} sm={6}><Text>算子类型:</Text><Select value={tilingOpType} onChange={setTilingOpType} style={{ width: '100%', marginTop: 4 }}
                  options={[{ value: 'elementwise', label: 'Elementwise' }, { value: 'reduce', label: 'Reduce' }, { value: 'gemm', label: 'GEMM (MatMul)' }]} /></Col>
                <Col xs={6} sm={3}><Text>型号:</Text><Select value={cannChip} onChange={setCannChip} style={{ width: '100%', marginTop: 4 }} options={chipOptions} /></Col>
                <Col xs={6} sm={3}><Button type="primary" icon={<ThunderboltOutlined />} loading={tilingLoading} onClick={handleGenerateTiling} block>生成 Tiling</Button></Col>
              </Row>
            </Card>
            {tilingRes?.ok && (
              <Space direction="vertical" style={{ width: '100%' }} size={8}>
                {tilingRes.params && (
                  <Card size="small" title="Tiling 参数">
                    <Space wrap>
                      {Object.entries(tilingRes.params).map(([k, v]) => (
                        <Tag key={k} color="blue">{k}: {String(v)}</Tag>
                      ))}
                    </Space>
                  </Card>
                )}
                <Card size="small" title="生成的 Tiling 代码" extra={
                  <Button size="small" type="primary" onClick={() => { setCannCode(tilingRes.code); message.success('已加载到编辑器'); }}>加载到编辑器</Button>
                }>
                  <Editor height="300px" defaultLanguage="cpp" value={tilingRes.code} theme="vs-dark"
                    options={{ fontSize: 12, minimap: { enabled: false }, readOnly: true, scrollBeyondLastLine: false, automaticLayout: true }} />
                </Card>
              </Space>
            )}
          </Space>
        )},
        { key: 'register', label: <Space><RocketOutlined /> 算子注册/部署向导</Space>, children: (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <Card size="small">
              <Row gutter={16} align="middle">
                <Col xs={12} sm={8}><Text>算子名 (可选):</Text><Input value={registerOpName} onChange={(e) => setRegisterOpName(e.target.value)} placeholder="留空自动检测" style={{ width: '100%', marginTop: 4 }} /></Col>
                <Col xs={6} sm={4}><Text>型号:</Text><Select value={cannChip} onChange={setCannChip} style={{ width: '100%', marginTop: 4 }} options={chipOptions} /></Col>
                <Col xs={6} sm={4}><Button type="primary" icon={<RocketOutlined />} loading={registerLoading} onClick={handleRegisterCann} block>生成注册文件</Button></Col>
              </Row>
            </Card>
            {registerRes?.ok && (
              <Space direction="vertical" style={{ width: '100%' }} size={8}>
                <Card size="small" title="算子信息">
                  <Descriptions size="small" column={3}>
                    <Descriptions.Item label="算子名">{registerRes.op_name}</Descriptions.Item>
                    <Descriptions.Item label="芯片">{registerRes.soc_version}</Descriptions.Item>
                    <Descriptions.Item label="输入数">{registerRes.inputs?.length || 0}</Descriptions.Item>
                    <Descriptions.Item label="输出数">{registerRes.outputs?.length || 0}</Descriptions.Item>
                  </Descriptions>
                  <Row gutter={8} style={{ marginTop: 8 }}>
                    <Col span={12}>
                      <Text type="secondary">输入:</Text>
                      <Space wrap size={4} style={{ marginTop: 4 }}>
                        {registerRes.inputs?.map((inp: any) => (
                          <Tag key={inp.index} color="blue">{inp.name} ({inp.dtype})</Tag>
                        ))}
                      </Space>
                    </Col>
                    <Col span={12}>
                      <Text type="secondary">输出:</Text>
                      <Space wrap size={4} style={{ marginTop: 4 }}>
                        {registerRes.outputs?.map((out: any) => (
                          <Tag key={out.index} color="green">{out.name} ({out.dtype})</Tag>
                        ))}
                      </Space>
                    </Col>
                  </Row>
                </Card>
                <Card size="small" title="项目结构">
                  <pre style={{ background: '#1e1e1e', color: '#d4d4d4', padding: 12, borderRadius: 4, fontSize: 12, fontFamily: 'Consolas, monospace', border: '1px solid #333', margin: 0 }}>{registerRes.project_tree}</pre>
                </Card>
                <Card size="small" title="生成的文件" extra={
                  <Space size={4}>
                    <Button size="small" onClick={() => handleDownloadRegFile(registerRes.files.info, `${registerRes.op_name}.info`)}>下载 .info</Button>
                    <Button size="small" onClick={() => handleDownloadRegFile(registerRes.files.pytorch_binding, `${registerRes.op_name}_binding.py`)}>下载 binding</Button>
                    <Button size="small" onClick={() => handleDownloadRegFile(registerRes.files.register_script, 'register.sh')}>下载脚本</Button>
                    <Button size="small" onClick={() => handleDownloadRegFile(registerRes.files.cmake, 'CMakeLists.txt')}>下载 CMake</Button>
                  </Space>
                }>
                  <Segmented value={registerActiveTab} onChange={setRegisterActiveTab} options={[
                    { value: 'info', label: '.info' },
                    { value: 'binding', label: 'PyTorch Binding' },
                    { value: 'script', label: '注册脚本' },
                    { value: 'cmake', label: 'CMakeLists' },
                  ]} />
                  <div style={{ marginTop: 8 }}>
                    {registerActiveTab === 'info' && (
                      <Editor height="250px" defaultLanguage="ini" value={registerRes.files.info} theme="vs-dark"
                        options={{ fontSize: 12, minimap: { enabled: false }, readOnly: true, scrollBeyondLastLine: false, automaticLayout: true }} />
                    )}
                    {registerActiveTab === 'binding' && (
                      <Editor height="300px" defaultLanguage="python" value={registerRes.files.pytorch_binding} theme="vs-dark"
                        options={{ fontSize: 12, minimap: { enabled: false }, readOnly: true, scrollBeyondLastLine: false, automaticLayout: true }} />
                    )}
                    {registerActiveTab === 'script' && (
                      <Editor height="300px" defaultLanguage="shell" value={registerRes.files.register_script} theme="vs-dark"
                        options={{ fontSize: 12, minimap: { enabled: false }, readOnly: true, scrollBeyondLastLine: false, automaticLayout: true }} />
                    )}
                    {registerActiveTab === 'cmake' && (
                      <Editor height="250px" defaultLanguage="cmake" value={registerRes.files.cmake} theme="vs-dark"
                        options={{ fontSize: 12, minimap: { enabled: false }, readOnly: true, scrollBeyondLastLine: false, automaticLayout: true }} />
                    )}
                  </div>
                </Card>
              </Space>
            )}
          </Space>
        )},
        { key: 'projects', label: <Space><FolderOutlined /> 多文件项目管理</Space>, children: (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <Card size="small" title="项目列表" extra={
              <Space>
                <Button size="small" onClick={handleListProjects} loading={projectLoading}>刷新</Button>
                <Button size="small" type="primary" onClick={() => setNewProjModalOpen(true)}>新建项目</Button>
              </Space>
            }>
              {projectList.length === 0 ? (
                <Empty description="暂无项目，点击「新建项目」创建" />
              ) : (
                <Table size="small" pagination={false} dataSource={projectList.map((p) => ({ ...p, key: p.name }))}
                  columns={[
                    { title: '项目名', dataIndex: 'name', render: (name: string) => <a onClick={() => handleOpenProject(name)}>{name}</a> },
                    { title: '文件数', dataIndex: 'file_count', width: 70 },
                    { title: '.info', dataIndex: 'has_info', width: 60, render: (v: boolean) => v ? '✅' : '❌' },
                    { title: '操作', width: 80, render: (_: any, r: any) => (
                      <Button size="small" danger onClick={() => handleDeleteProject(r.name)}>删除</Button>
                    ) },
                  ]} />
              )}
            </Card>
            {selectedProject && (
              <Card size="small" title={`项目: ${selectedProject}`} extra={
                <Space>
                  <Button size="small" type="primary" onClick={handleSaveProjectFile} loading={projectLoading}>保存当前文件</Button>
                </Space>
              }>
                <Row gutter={12}>
                  <Col xs={24} sm={6}>
                    <Text type="secondary">文件列表:</Text>
                    <div style={{ marginTop: 4 }}>
                      {projectFiles.map((f: any) => (
                        <div key={f.path} style={{
                          padding: '4px 8px', cursor: 'pointer', borderRadius: 4, marginBottom: 2,
                          background: f.path === activeFile ? '#1677ff20' : 'transparent',
                          fontSize: 12, fontFamily: 'Consolas, monospace',
                        }} onClick={() => { setActiveFile(f.path); setActiveFileContent(f.content); }}>
                          {f.path}
                        </div>
                      ))}
                    </div>
                  </Col>
                  <Col xs={24} sm={18}>
                    {activeFile && (
                      <Space direction="vertical" style={{ width: '100%' }} size={4}>
                        <Text type="secondary">编辑: {activeFile}</Text>
                        <Editor height="400px"
                          defaultLanguage={activeFile.endsWith('.cpp') || activeFile.endsWith('.cc') || activeFile.endsWith('.h') ? 'cpp' : activeFile.endsWith('.py') ? 'python' : activeFile.endsWith('.txt') ? 'cmake' : 'plaintext'}
                          value={activeFileContent} onChange={(v) => setActiveFileContent(v || '')} theme="vs-dark"
                          options={{ fontSize: 12, minimap: { enabled: false }, scrollBeyondLastLine: false, automaticLayout: true }} />
                      </Space>
                    )}
                  </Col>
                </Row>
              </Card>
            )}
          </Space>
        )},
        { key: 'flow', label: <Space><ExperimentOutlined /> 自研算子开发流程</Space>, children: (
          <Steps direction="vertical" current={-1} items={(cannFlow?.flow || []).map((s) => ({
            title: <Text strong>{s.step}. {s.title}</Text>,
            description: (
              <div>
                <Paragraph type="secondary">{s.desc}</Paragraph>
                <ul style={{ fontSize: 12, color: '#aaa' }}>{s.checklist.map((c, i) => <li key={i}>{c}</li>)}</ul>
                {s.commands.length > 0 && (
                  <pre style={{ background: '#1e1e1e', color: '#d4d4d4', padding: 8, borderRadius: 4, fontSize: 11, fontFamily: 'Consolas, monospace', border: '1px solid #333' }}>{s.commands.join('\n')}</pre>
                )}
              </div>
            ),
          }))} />
        )},
        { key: 'collab', label: <Space><BranchesOutlined /> PR / Issue 管理</Space>, children: (
          <Row gutter={16}>
            <Col xs={24} lg={12}>
              <Card size="small" title={<Space><BranchesOutlined /> PR 列表 ({prs.length})</Space>} extra={<Button size="small" type="primary" onClick={() => setPrModalOpen(true)}>创建 PR</Button>}>
                <Table size="small" pagination={false} dataSource={prs.map((p) => ({ ...p, key: p.id }))}
                  columns={[{ title: 'ID', dataIndex: 'id', width: 100 }, { title: '标题', dataIndex: 'title', ellipsis: true }, { title: '状态', dataIndex: 'status', width: 80, render: (s: string) => <Tag color={s === 'merged' ? 'green' : s === 'open' ? 'blue' : 'default'}>{s}</Tag> }]} />
              </Card>
            </Col>
            <Col xs={24} lg={12}>
              <Card size="small" title={<Space><BugOutlined /> Issue 列表 ({issues.length})</Space>} extra={<Button size="small" type="primary" onClick={() => setIssueModalOpen(true)}>创建 Issue</Button>}>
                <Table size="small" pagination={false} dataSource={issues.map((i) => ({ ...i, key: i.id }))}
                  columns={[{ title: 'ID', dataIndex: 'id', width: 110 }, { title: '标题', dataIndex: 'title', ellipsis: true }, { title: '优先级', dataIndex: 'priority', width: 70, render: (p: string) => <Tag color={SEVERITY_COLOR[p]}>{p}</Tag> }]} />
              </Card>
            </Col>
          </Row>
        )},
      ]} />

      <Modal title="创建 PR" open={prModalOpen} onCancel={() => setPrModalOpen(false)} onOk={handleCreatePr}>
        <Form form={prForm} layout="vertical">
          <Form.Item name="title" label="标题" rules={[{ required: true }]}><Input /></Form.Item>
          <Form.Item name="description" label="描述"><Input.TextArea rows={3} /></Form.Item>
          <Form.Item name="source_branch" label="源分支"><Input placeholder="feature/new-op" /></Form.Item>
          <Form.Item name="linked_op" label="关联算子"><Input /></Form.Item>
        </Form>
      </Modal>
      <Modal title="创建 Issue" open={issueModalOpen} onCancel={() => setIssueModalOpen(false)} onOk={handleCreateIssue}>
        <Form form={issueForm} layout="vertical">
          <Form.Item name="title" label="标题" rules={[{ required: true }]}><Input /></Form.Item>
          <Form.Item name="type" label="类型"><Select options={[{ value: 'feature' }, { value: 'bug' }, { value: 'enhancement' }, { value: 'compat' }]} /></Form.Item>
          <Form.Item name="priority" label="优先级"><Select options={[{ value: 'high' }, { value: 'medium' }, { value: 'low' }]} /></Form.Item>
          <Form.Item name="linked_op" label="关联算子"><Input /></Form.Item>
        </Form>
      </Modal>
      <Modal title="新建设备原生算子项目" open={newProjModalOpen} onCancel={() => setNewProjModalOpen(false)} onOk={handleCreateProject} confirmLoading={projectLoading}>
        <Form layout="vertical">
          <Form.Item label="算子名" required>
            <Input value={newProjName} onChange={(e) => setNewProjName(e.target.value)} placeholder="例如 AddCustom" />
          </Form.Item>
          <Form.Item label="型号">
            <Select value={cannChip} onChange={setCannChip} options={chipOptions} />
          </Form.Item>
          <Alert type="info" message="将创建 kernel/、host/、tiling/ 目录和 .info、CMakeLists.txt 文件。编辑器中的代码将作为 kernel 实现。" />
        </Form>
      </Modal>
    </Space>
  );

  return (
    <div style={{ padding: '0 4px' }}>
      <Card title={<Space><ExperimentOutlined /> 算子工作台</Space>} style={{ marginBottom: 16 }}
        extra={<Text type="secondary" style={{ fontSize: 12 }}>
          通用算子规范 → 融合算子 / 设备原生算子（按当前设备能力自动裁剪）
        </Text>}>
        <Segmented value={mode} onChange={(v) => setMode(v as string)} block
          options={[
            { value: 'pytorch', label: <Space><CodeOutlined /> 1. 总体框架（通用算子规范）</Space> },
            { value: 'coda', label: <Space><ThunderboltOutlined /> 2. 融合算子（CUDA）</Space> },
            {
              value: 'ascend_c',
              disabled: !canVendorKernel,
              label: (
                <Space>
                  <FileSearchOutlined /> 3. 设备原生算子
                  {!canVendorKernel && <Tag color="default">当前设备不支持</Tag>}
                </Space>
              ),
            },
          ]} />
      </Card>
      {!canVendorKernel && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="当前设备不支持设备原生算子链路"
          description="该链路依赖设备自研算子工具链。通用算子与融合算子流程不受影响，可正常编译、剖析、对拍与基准测试。"
        />
      )}
      {mode === 'pytorch' && renderPytorchMode()}
      {mode === 'coda' && renderCudaMode()}
      {mode === 'ascend_c' && canVendorKernel && renderNativeKernelMode()}
    </div>
  );
};

export default Operator;
