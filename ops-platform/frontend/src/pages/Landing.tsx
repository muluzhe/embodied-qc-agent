import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Collapse, Modal, Segmented } from 'antd';
import { fetchNpuCompute } from '../api/client';
import {
  ThunderboltOutlined,
  EyeOutlined,
  CompressOutlined,
  EditOutlined,
  ExperimentOutlined,
  UserOutlined,
  ArrowRightOutlined,
  DeploymentUnitOutlined,
  SwapOutlined,
  MonitorOutlined,
  CodeOutlined,
  CheckCircleOutlined,
  SafetyCertificateOutlined,
  GlobalOutlined,
  FundProjectionScreenOutlined,
  ApiOutlined,
  ControlOutlined,
} from '@ant-design/icons';

const Landing: React.FC = () => {
  const navigate = useNavigate();
  const [demoModalOpen, setDemoModalOpen] = useState(false);
  const [computeData, setComputeData] = useState<any>(null);
  const [precision, setPrecision] = useState<string>('fp16');

  useEffect(() => {
    fetchNpuCompute().then(r => { if (r.ok) setComputeData(r); }).catch(() => {});
  }, []);


  const uniqueAdvantages = [
    {
      icon: <ThunderboltOutlined />,
      title: '国产算力自适应加速',
      tag: '国产算力 · 自主可控',
      desc: '平台自动识别服务器上的国产算力设备并切换采集与计算链路，开箱即用，业务代码无需改动。',
      highlight: '原生加速 · 真实设备',
    },
    {
      icon: <CodeOutlined />,
      title: '算子开发工坊',
      tag: '通用 + 自研双栈',
      desc: '通用算子与自研算子双栈开发环境，支持 Tiling 生成、算子注册、PR/Issue 工单闭环，从编写到上线全流程贯通。',
      highlight: '双栈 · 全闭环',
    },
    {
      icon: <MonitorOutlined />,
      title: '国产算力实时监控',
      tag: '显存 · 算力利用率',
      desc: '实时监控显存占用、算力利用率、温度、功耗，动态曲线掌握算力消耗。',
      highlight: '显存 · 利用率 · 温度',
    },
    {
      icon: <SafetyCertificateOutlined />,
      title: '国产算力真实仿真验证',
      tag: '非模拟 · 真跑真测',
      desc: '在真实国产算力上运行验证 mAP50、FPS、显存占用，非模拟估算，自动降低置信度重试确保低置信度场景也能检出。',
      highlight: '真跑 · 真测 · 真验证',
    },
    {
      icon: <GlobalOutlined />,
      title: '芯片兼容矩阵',
      tag: '多设备适配',
      desc: '覆盖多类国产算力，查询 FP8/BF16/INT8 精度支持情况，一键适配目标设备。',
      highlight: '多款芯片 · 多种精度',
    },
    {
      icon: <DeploymentUnitOutlined />,
      title: '端侧部署配置生成',
      tag: '端侧设备形态',
      desc: '面向端侧设备形态，自动生成部署配置和模型转换命令，从云端到端侧一步到位。',
      highlight: '端侧 · 部署配置',
    },
    {
      icon: <DeploymentUnitOutlined />,
      title: '边侧部署配置生成',
      tag: '边侧设备 · 轻量化',
      desc: '面向边侧设备及 miniCPM 等轻量化方案，自动生成部署配置和模型转换命令。',
      highlight: '边侧 · 部署配置',
    },
  ];

  const workflow = [
    { icon: <EditOutlined />, title: '数据标注', desc: 'ByteTrack 多目标跟踪 + AI 预标注 + YOLO 格式导出，内置类别管理，大幅降低标注工作量。', step: '01' },
    { icon: <ExperimentOutlined />, title: '模型训练', desc: 'YOLOv8/v11 在国产算力上训练，可视化配置参数，实时 Loss 曲线，支持断点续训。', step: '02' },
    { icon: <CompressOutlined />, title: '模型压缩', desc: 'INT8/INT4 量化 + 结构化/通道剪枝 + 知识蒸馏，三合一压缩策略，自动跳过关键层保护精度。', step: '03' },
    { icon: <SafetyCertificateOutlined />, title: '仿真验证', desc: '设备真实运行验证 mAP50/FPS/显存，自动 conf 重试，低置信度场景也能检出。', step: '04' },
    { icon: <DeploymentUnitOutlined />, title: '端侧/边侧部署', desc: '端侧设备 + 边侧设备（miniCPM）+ 设备仿真验证 + 可视化对比，生成部署配置和转换命令。', step: '05' },
  ];

  const techStack = [
    { name: '国产算力', desc: '自动识别设备类型' },
    { name: '底层工具链', desc: '驱动与运行时' },
    { name: 'PyTorch', desc: '训练与推理框架' },
    { name: 'Ultralytics', desc: '计算机视觉/具身智能' },
    { name: 'CUDA', desc: '算子开发语言' },
    { name: 'FastAPI', desc: '后端服务框架' },
  ];

  const computeVal = computeData?.compute?.[precision];
  const stats = [
    { value: computeVal ? String(computeVal.value) : '--', unit: computeVal?.unit || 'TFLOPS', label: `峰值算力 (${precision.toUpperCase()})` },
    { value: '5', unit: '款', label: '支持芯片型号' },
    { value: '3', unit: '种', label: '压缩策略' },
    { value: '8', unit: '个', label: '功能模块' },
  ];

  const roadmap = [
    { icon: <ApiOutlined />, title: '在线推理服务', desc: '一键部署推理 API 服务，支持批量推理、流式推理，提供 RESTful 接口。', status: '已上线' },
    { icon: <SwapOutlined />, title: '分布式训练', desc: '多卡国产算力并行训练，自动梯度同步，大幅缩短大规模数据集训练时间。', status: '预计 2026 年 11 月上线' },
    { icon: <FundProjectionScreenOutlined />, title: '可视化调优', desc: '训练过程 3D 可视化，超参数自动搜索，模型结构图形化展示。', status: '预计 2026 年 12 月上线' },
  ];

  const faqs = [
    { q: '平台和普通视觉工具有什么区别？', a: '本平台直接调度服务器国产算力算力，独有算子开发工坊（通用 + 自研双栈）、国产算力实时监控（显存/算力利用率）、设备兼容矩阵、端侧部署配置生成等能力，是从训练到端侧部署的全流程一站式平台，覆盖计算机视觉与具身智能场景。' },
    { q: '平台支持哪些类型的国产算力设备？', a: '平台启动时自动识别服务器上的国产算力设备并切换采集与计算链路，无需手工配置。监控、训练、推理与算子工作台的使用方式完全一致，功能入口会根据设备能力自动裁剪。' },
    { q: '算子开发工坊能做什么？', a: '算子开发工坊提供通用算子与自研算子双栈开发环境，支持编写自定义算子、性能剖析、对拍验证、生成 Tiling 参数，并通过 PR/Issue 工单机制管理算子开发全流程。这是通用视觉工具不具备的底层算子开发能力。' },
    { q: '仿真验证是在真实设备上跑吗？', a: '是的。仿真验证在真实国产算力上运行，测量真实的 mAP50、FPS 和显存占用，绝非模拟估算。当模型置信度不足时，系统会自动降低 conf 阈值重试（0.25→0.1→0.01），确保低置信度场景也能检出目标。' },
    { q: '支持哪些国产算力？', a: '平台启动时自动识别服务器上的国产算力类型，并据此切换监控、训练、推理与算子流程。设备兼容矩阵可查询各型号对 FP8/BF16/INT8 精度的支持情况，并生成对应部署配置。' },
    { q: '模型压缩会破坏检测精度吗？', a: '平台已优化压缩策略：通道剪枝自动跳过第一层、检测头、DFL 等关键层，并限制最大剪枝比例 20%（默认 15%）；压缩模型使用 Ultralytics 完整 checkpoint 格式保存，确保可加载。仿真验证可对比压缩前后 mAP，帮助选择最优策略。' },
  ];

  return (
    <div style={{ minHeight: '100vh', background: 'linear-gradient(135deg, #051014 0%, #0a1f28 50%, #061a1e 100%)', color: '#eef4ff', position: 'relative', overflow: 'hidden' }}>
      <style>{`
        @keyframes glowPulse1 {
          0%, 100% { transform: translate(0, 0) scale(1); opacity: 0.4; }
          33% { transform: translate(120px, -60px) scale(1.3); opacity: 0.6; }
          66% { transform: translate(-80px, 40px) scale(0.9); opacity: 0.3; }
        }
        @keyframes glowPulse2 {
          0%, 100% { transform: translate(0, 0) scale(1); opacity: 0.3; }
          33% { transform: translate(-100px, 80px) scale(1.2); opacity: 0.5; }
          66% { transform: translate(60px, -50px) scale(1.4); opacity: 0.35; }
        }
        @keyframes glowPulse3 {
          0%, 100% { transform: translate(0, 0) scale(1); opacity: 0.25; }
          50% { transform: translate(80px, 100px) scale(1.15); opacity: 0.45; }
        }
        @keyframes flowWave {
          0% { background-position: 0% 50%; }
          50% { background-position: 100% 50%; }
          100% { background-position: 0% 50%; }
        }
        @keyframes shimmerSweep {
          0% { transform: translateX(-100%) rotate(15deg); }
          100% { transform: translateX(200%) rotate(15deg); }
        }
        @keyframes floatParticle {
          0%, 100% { transform: translateY(0) translateX(0); }
          25% { transform: translateY(-30px) translateX(15px); }
          50% { transform: translateY(-15px) translateX(-20px); }
          75% { transform: translateY(20px) translateX(10px); }
        }
      `}</style>

      {/* 动态光晕 1 — 青色 */}
      <div style={{
        position: 'fixed', top: '8%', left: '12%', width: 550, height: 550,
        background: 'radial-gradient(circle, rgba(0, 212, 255, 0.18) 0%, transparent 65%)',
        borderRadius: '50%', animation: 'glowPulse1 9s ease-in-out infinite',
        pointerEvents: 'none', zIndex: 0, filter: 'blur(20px)',
      }} />

      {/* 动态光晕 2 — 绿色 */}
      <div style={{
        position: 'fixed', top: '45%', right: '8%', width: 650, height: 650,
        background: 'radial-gradient(circle, rgba(0, 255, 170, 0.15) 0%, transparent 65%)',
        borderRadius: '50%', animation: 'glowPulse2 11s ease-in-out infinite',
        pointerEvents: 'none', zIndex: 0, filter: 'blur(25px)',
      }} />

      {/* 动态光晕 3 — 蓝紫 */}
      <div style={{
        position: 'fixed', bottom: '5%', left: '35%', width: 450, height: 450,
        background: 'radial-gradient(circle, rgba(80, 180, 255, 0.12) 0%, transparent 65%)',
        borderRadius: '50%', animation: 'glowPulse3 13s ease-in-out infinite',
        pointerEvents: 'none', zIndex: 0, filter: 'blur(15px)',
      }} />

      {/* 流动渐变波纹 */}
      <div style={{
        position: 'fixed', top: 0, left: 0, width: '100%', height: '100%',
        background: 'linear-gradient(45deg, transparent 30%, rgba(0, 255, 200, 0.04) 50%, transparent 70%)',
        backgroundSize: '200% 200%', animation: 'flowWave 18s ease infinite',
        pointerEvents: 'none', zIndex: 0,
      }} />

      {/* 扫光效果 */}
      <div style={{
        position: 'fixed', top: '-10%', left: 0, width: '60%', height: '200%',
        background: 'linear-gradient(90deg, transparent, rgba(0, 255, 200, 0.06), transparent)',
        animation: 'shimmerSweep 8s linear infinite', pointerEvents: 'none', zIndex: 0,
      }} />

      {/* 浮动粒子 */}
      {[
        { top: '15%', left: '20%', size: 4, color: 'rgba(0, 212, 255, 0.6)', delay: '0s' },
        { top: '25%', left: '80%', size: 3, color: 'rgba(0, 255, 170, 0.5)', delay: '1.5s' },
        { top: '60%', left: '15%', size: 5, color: 'rgba(100, 200, 255, 0.4)', delay: '3s' },
        { top: '70%', left: '85%', size: 3, color: 'rgba(0, 255, 200, 0.5)', delay: '2s' },
        { top: '40%', left: '50%', size: 4, color: 'rgba(0, 212, 255, 0.4)', delay: '4s' },
        { top: '85%', left: '40%', size: 3, color: 'rgba(0, 255, 170, 0.5)', delay: '0.8s' },
        { top: '35%', left: '65%', size: 2, color: 'rgba(160, 240, 255, 0.6)', delay: '5s' },
        { top: '55%', left: '30%', size: 4, color: 'rgba(0, 255, 200, 0.4)', delay: '2.5s' },
      ].map((p, i) => (
        <div key={i} style={{
          position: 'fixed', top: p.top, left: p.left, width: p.size, height: p.size,
          background: p.color, borderRadius: '50%',
          animation: `floatParticle 6s ease-in-out infinite`, animationDelay: p.delay,
          pointerEvents: 'none', zIndex: 0, boxShadow: `0 0 ${p.size * 3}px ${p.color}`,
        }} />
      ))}

      <div style={{ position: 'relative', zIndex: 1, maxWidth: 1200, margin: '0 auto', padding: '0 2rem' }}>
        {/* 导航栏 */}
        <nav style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '1.2rem 0', borderBottom: '1px solid rgba(0, 200, 200, 0.15)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 22, fontWeight: 700, background: 'linear-gradient(145deg, #a0f0e0, #d0f5f0)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>
            <div style={{ width: 40, height: 40, borderRadius: 10, background: 'linear-gradient(145deg, #00d4ff, #00ffaa)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <ThunderboltOutlined style={{ color: '#fff', fontSize: 20 }} />
            </div>
            通用智算运维平台
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 32 }}>
            <a href="#unique" style={{ color: '#a0d4d0', textDecoration: 'none', fontSize: 15 }}>独有优势</a>
            <a href="#workflow" style={{ color: '#a0d4d0', textDecoration: 'none', fontSize: 15 }}>功能流程</a>
            <a href="#roadmap" style={{ color: '#a0d4d0', textDecoration: 'none', fontSize: 15 }}>开发规划</a>
            <a href="#faq" style={{ color: '#a0d4d0', textDecoration: 'none', fontSize: 15 }}>常见问题</a>
            <a href="https://atomgit.com/muluzhe" target="_blank" rel="noreferrer"
              style={{ color: '#a0d4d0', textDecoration: 'none', fontSize: 15, fontWeight: 600 }}>
              开源仓库
            </a>
            <Button
              shape="round"
              size="large"
              icon={<UserOutlined />}
              onClick={() => navigate('/login')}
              style={{ background: 'rgba(0, 212, 255, 0.15)', border: '1px solid rgba(0, 212, 255, 0.5)', color: '#a0e8f0', fontWeight: 600 }}
            >
              登录
            </Button>
          </div>
        </nav>

        {/* Hero 区域 */}
        <section style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', padding: '4rem 1rem 2rem' }}>
          <div style={{
            background: 'rgba(0, 212, 255, 0.2)', border: '1px solid rgba(0, 212, 255, 0.4)',
            padding: '0.5rem 1.5rem', borderRadius: 50, fontSize: 14, color: '#7ee8d0', marginBottom: 24,
            display: 'inline-flex', alignItems: 'center', gap: 10,
          }}>
            <ThunderboltOutlined /> 国产算力自适应 · 模型优化一站式平台
          </div>
          <h1 style={{
            fontSize: 'clamp(2.5rem, 6vw, 4.5rem)', fontWeight: 800, lineHeight: 1.15, margin: '0 0 1.2rem',
            background: 'linear-gradient(90deg, #00d4ff, #00ffaa, #00d4ff, #10b981)',
            backgroundSize: '300% 300%', animation: 'gradientText 6s ease infinite',
            WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent', maxWidth: 900,
          }}>
            国产算力自适应<br />模型优化全流程平台
          </h1>
          <p style={{ fontSize: 18, color: '#7eb8c4', maxWidth: 650, marginBottom: 32 }}>
            自动识别服务器国产算力类型，独有算子开发工坊、实时设备监控、设备兼容矩阵。<br />从数据标注到端侧/边侧部署，一站式完成模型优化全流程。
          </p>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', justifyContent: 'center' }}>
            <Button type="primary" size="large" shape="round" icon={<ArrowRightOutlined />} onClick={() => navigate('/login')} style={{ height: 50, padding: '0 2rem', fontSize: 16, fontWeight: 600 }}>
              立即体验
            </Button>
            <Button size="large" shape="round" icon={<EyeOutlined />} onClick={() => setDemoModalOpen(true)} style={{ height: 50, padding: '0 2rem', fontSize: 16, background: 'transparent', border: '2px solid rgba(0, 212, 255, 0.7)', color: '#d0f0f0' }}>
              查看演示
            </Button>
          </div>

          {/* 数据统计 */}
          <div style={{ display: 'flex', gap: 48, marginTop: 56, flexWrap: 'wrap', justifyContent: 'center' }}>
            {stats.map((s, i) => (
              <div key={i} style={{ textAlign: 'center' }}>
                <div style={{ fontSize: 42, fontWeight: 800, background: 'linear-gradient(145deg, #00d4ff, #5ee8b0)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>
                  {s.value}<span style={{ fontSize: 20, marginLeft: 4 }}>{s.unit}</span>
                </div>
                <div style={{ color: '#6ba8b0', fontSize: 14, marginTop: 4 }}>{s.label}</div>
              </div>
            ))}
          </div>

          {/* 精度切换 + 芯片信息 */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16, marginTop: 20, flexWrap: 'wrap' }}>
            <Segmented
              value={precision}
              onChange={(v) => setPrecision(v as string)}
              options={[
                { label: 'FP32', value: 'fp32' },
                { label: 'FP16', value: 'fp16' },
                { label: 'INT8', value: 'int8' },
              ]}
              style={{ background: 'rgba(10, 25, 30, 0.85)' }}
            />
            {computeData && (
              <span style={{ color: '#6ba8b0', fontSize: 13 }}>
                设备: {computeData.chip_name} · 显存: {computeData.hbm_total_gb}GB
                {computeData.ratio && ` · FP16=FP32×${computeData.ratio.fp32_to_fp16} · INT8=FP16×${computeData.ratio.fp16_to_int8}`}
              </span>
            )}
          </div>
        </section>

        {/* 独有优势区 */}
        <section id="unique" style={{ margin: '5rem 0' }}>
          <div style={{ textAlign: 'center', marginBottom: 48 }}>
            <div style={{
              display: 'inline-block', background: 'rgba(0, 255, 170, 0.15)', border: '1px solid rgba(0, 255, 170, 0.4)',
              padding: '0.4rem 1.2rem', borderRadius: 50, fontSize: 13, color: '#7ee8d0', marginBottom: 16,
            }}>
              <CheckCircleOutlined /> 别人没有 · 我们独有
            </div>
            <h2 style={{ fontSize: 36, fontWeight: 700, marginBottom: 12, background: 'linear-gradient(to right, #fff, #a0f0e0, #a0f5d0)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>
              平台独有优势
            </h2>
            <p style={{ color: '#7eb8c4', fontSize: 16 }}>基于多种国产算力生态，打造通用工具不具备的底层能力</p>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 24 }}>
            {uniqueAdvantages.map((f, i) => (
              <div key={i} style={{
                background: 'rgba(10, 25, 30, 0.85)', border: '1px solid rgba(0, 200, 200, 0.25)',
                borderRadius: 24, padding: 32, transition: 'all 0.3s ease', position: 'relative', overflow: 'hidden',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.borderColor = '#00d4ff'; e.currentTarget.style.transform = 'translateY(-8px)'; e.currentTarget.style.boxShadow = '0 25px 45px -10px rgba(5, 15, 20, 0.6)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'rgba(0, 200, 200, 0.25)'; e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = 'none'; }}
              >
                <div style={{
                  position: 'absolute', top: 0, right: 0, width: 120, height: 120,
                  background: 'radial-gradient(circle, rgba(0, 212, 255, 0.08), transparent 70%)',
                  pointerEvents: 'none',
                }} />
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
                  <div style={{
                    fontSize: 28, color: '#00d4ff',
                    background: 'rgba(0, 212, 255, 0.2)', width: 60, height: 60,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 18,
                  }}>
                    {f.icon}
                  </div>
                  <span style={{ background: 'rgba(0, 255, 170, 0.15)', color: '#7ee8d0', padding: '4px 12px', borderRadius: 8, fontSize: 12, fontWeight: 600 }}>
                    {f.tag}
                  </span>
                </div>
                <h3 style={{ fontSize: 22, fontWeight: 600, marginBottom: 12, color: '#e0f5f0' }}>{f.title}</h3>
                <p style={{ color: '#7eb8c4', fontSize: 14, lineHeight: 1.7, marginBottom: 16 }}>{f.desc}</p>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: '#00d4ff', fontSize: 13, fontWeight: 600 }}>
                  <ThunderboltOutlined style={{ fontSize: 12 }} /> {f.highlight}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 全流程工作流 */}
        <section id="workflow" style={{ margin: '5rem 0' }}>
          <div style={{ textAlign: 'center', marginBottom: 48 }}>
            <div style={{
              display: 'inline-block', background: 'rgba(0, 212, 255, 0.15)', border: '1px solid rgba(0, 212, 255, 0.4)',
              padding: '0.4rem 1.2rem', borderRadius: 50, fontSize: 13, color: '#7ee8d0', marginBottom: 16,
            }}>
              <ControlOutlined /> 端到端 · 一站式
            </div>
            <h2 style={{ fontSize: 36, fontWeight: 700, marginBottom: 12, background: 'linear-gradient(to right, #fff, #a0f0e0, #a0f5d0)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>
              全流程功能
            </h2>
            <p style={{ color: '#7eb8c4', fontSize: 16 }}>从数据标注到端侧部署，五步完成模型优化全流程</p>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 24 }}>
            {workflow.map((f, i) => (
              <div key={i} style={{
                background: 'rgba(10, 25, 30, 0.7)', border: '1px solid rgba(0, 200, 200, 0.2)',
                borderRadius: 24, padding: 32, transition: 'all 0.3s ease', position: 'relative',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.borderColor = '#00d4ff'; e.currentTarget.style.transform = 'translateY(-6px)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'rgba(0, 200, 200, 0.2)'; e.currentTarget.style.transform = 'translateY(0)'; }}
              >
                <div style={{
                  position: 'absolute', top: 20, right: 24, fontSize: 48, fontWeight: 800,
                  color: 'rgba(0, 212, 255, 0.12)', fontFamily: 'monospace',
                }}>
                  {f.step}
                </div>
                <div style={{
                  fontSize: 26, color: '#00ffaa', marginBottom: 20,
                  background: 'rgba(0, 255, 170, 0.15)', width: 56, height: 56,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 16,
                }}>
                  {f.icon}
                </div>
                <h3 style={{ fontSize: 20, fontWeight: 600, marginBottom: 10, color: '#e0f5f0' }}>{f.title}</h3>
                <p style={{ color: '#7eb8c4', fontSize: 14, lineHeight: 1.7 }}>{f.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 技术栈展示 */}
        <section style={{ margin: '4rem 0', textAlign: 'center' }}>
          <h2 style={{ fontSize: 28, fontWeight: 700, marginBottom: 32, color: '#d0f5f0' }}>
            <ApiOutlined style={{ marginRight: 12, color: '#00d4ff' }} />
            技术栈
          </h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 16 }}>
            {techStack.map((t, i) => (
              <div key={i} style={{
                background: 'rgba(10, 25, 30, 0.7)', border: '1px solid rgba(0, 200, 200, 0.25)',
                borderRadius: 12, padding: '12px 24px', display: 'flex', alignItems: 'center', gap: 12,
              }}>
                <div style={{ fontSize: 16, fontWeight: 700, color: '#a0f0e0' }}>{t.name}</div>
                <div style={{ color: '#6ba8b0', fontSize: 13 }}>{t.desc}</div>
              </div>
            ))}
          </div>
        </section>

        {/* 开发规划 */}
        <section id="roadmap" style={{ margin: '5rem 0' }}>
          <div style={{ textAlign: 'center', marginBottom: 48 }}>
            <h2 style={{ fontSize: 36, fontWeight: 700, marginBottom: 12, background: 'linear-gradient(to right, #fff, #a0f0e0, #a0f5d0)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>
              开发规划
            </h2>
            <p style={{ color: '#7eb8c4', fontSize: 16 }}>持续迭代优化，即将上线更多强大功能</p>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 24 }}>
            {roadmap.map((r, i) => (
              <div key={i} style={{
                background: 'rgba(10, 25, 30, 0.6)', border: '1px dashed rgba(0, 200, 200, 0.25)',
                borderRadius: 24, padding: 32, position: 'relative',
              }}>
                <div style={{ position: 'absolute', top: 16, right: 16, background: r.status === '已上线' ? 'rgba(0, 255, 170, 0.3)' : 'rgba(0, 212, 255, 0.2)', color: r.status === '已上线' ? '#5ee8b0' : '#a0e8f0', padding: '4px 12px', borderRadius: 8, fontSize: 12, fontWeight: 'bold' }}>
                  {r.status}
                </div>
                <div style={{
                  fontSize: 28, color: '#00d4ff', marginBottom: 20,
                  background: 'rgba(0, 212, 255, 0.2)', width: 60, height: 60,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 18,
                }}>
                  {r.icon}
                </div>
                <h3 style={{ fontSize: 22, fontWeight: 600, marginBottom: 12, color: '#e0f5f0' }}>{r.title}</h3>
                <p style={{ color: '#7eb8c4', fontSize: 14, lineHeight: 1.7 }}>{r.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" style={{ margin: '4rem 0 6rem' }}>
          <div style={{ textAlign: 'center', marginBottom: 48 }}>
            <h2 style={{ fontSize: 36, fontWeight: 700, marginBottom: 12, background: 'linear-gradient(to right, #fff, #a0f0e0, #a0f5d0)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>
              常见问题
            </h2>
            <p style={{ color: '#7eb8c4', fontSize: 16 }}>快速解答您的疑问，让使用更顺畅</p>
          </div>
          <div style={{ maxWidth: 800, margin: '0 auto' }}>
            <Collapse
              ghost
              items={faqs.map((f, i) => ({
                key: String(i),
                label: <span style={{ color: '#d0f5f0', fontSize: 16, fontWeight: 600 }}>{f.q}</span>,
                children: <p style={{ color: '#b0c8f0', lineHeight: 1.7 }}>{f.a}</p>,
              }))}
              style={{ background: 'rgba(10, 25, 30, 0.7)', borderRadius: 16, padding: '8px 16px' }}
            />
          </div>
        </section>

        {/* CTA */}
        <section style={{
          background: 'linear-gradient(145deg, #0a2528, #061a1e)', borderRadius: 32, padding: '4rem 2rem',
          textAlign: 'center', border: '1px solid rgba(0, 212, 255, 0.3)', marginBottom: 32,
        }}>
          <h2 style={{ fontSize: 36, fontWeight: 700, marginBottom: 16, background: 'linear-gradient(to right, #fff, #a0f0e0, #a0f5d0)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>
            开始使用
          </h2>
          <p style={{ color: '#7eb8c4', fontSize: 18, marginBottom: 32 }}>登录平台，立即体验模型优化全流程</p>
          <Button type="primary" size="large" shape="round" icon={<ArrowRightOutlined />} onClick={() => navigate('/login')} style={{ height: 50, padding: '0 2.5rem', fontSize: 17, fontWeight: 600 }}>
            立即登录
          </Button>
        </section>

        {/* 页脚 */}
        <footer style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '2.5rem 0', borderTop: '1px solid rgba(0, 212, 255, 0.2)', color: '#6ba8b0', flexWrap: 'wrap', gap: 16 }}>
          <div>© 2026 通用智算运维平台 · 模型优化平台</div>
          <div style={{ display: 'flex', gap: 24 }}>
            <span>自动识别设备</span>
            <span>国产算力设备</span>
            <span>底层工具链</span>
          </div>
        </footer>
      </div>


      {/* 演示视频弹窗 —— 支持播放/音量/倍速/全屏，禁止下载 */}
      <Modal
        title={<span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><EyeOutlined /> 平台演示视频</span>}
        open={demoModalOpen}
        onCancel={() => setDemoModalOpen(false)}
        footer={null}
        width={920}
        centered
        destroyOnClose
        styles={{ body: { padding: 0, background: '#000' } }}
      >
        <video
          src="/api/demo/video"
          controls
          controlsList="nodownload"
          disablePictureInPicture
          onContextMenu={(e) => e.preventDefault()}
          onLoadedMetadata={(e) => { try { (e.target as HTMLVideoElement).volume = 0.8; } catch {} }}
          style={{ width: '100%', maxHeight: '78vh', display: 'block', background: '#000', outline: 'none' }}
          autoPlay
        />
      </Modal>
    </div>
  );
};

export default Landing;
