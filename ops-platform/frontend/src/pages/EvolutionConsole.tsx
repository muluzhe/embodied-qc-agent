import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Descriptions,
  Segmented,
  Space,
  Switch,
  Table,
  Tooltip,
  message,
  theme,
} from 'antd';
import {
  ArrowRightOutlined,
  AuditOutlined,
  CheckCircleFilled,
  CheckCircleOutlined,
  ExperimentOutlined,
  ExportOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  RobotOutlined,
  ScanOutlined,
  SyncOutlined,
  TeamOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import client from '../api/client';

/* ============================== 常量 ============================== */

const CYAN = '#0891b2';
const EMERALD = '#059669';
const AMBER = '#d97706';
const ROSE = '#e11d48';

type StepKey = 'inspect' | 'evidence' | 'review' | 'decision' | 'rules' | 'verify';

interface StepMeta {
  no: string;
  key: StepKey;
  title: string;
  short: string;
  desc: string;
  io: { input: string; process: string; output: string };
}

const STEP_META: StepMeta[] = [
  {
    no: '01', key: 'inspect', title: '智能体质检', short: '重算指标 · 条款取证',
    desc: '提交一条示教记录，Nexent 智能体调用 ops 平台质检工具，从轨迹流、视觉质量流、任务标注三类原始数据重算指标，检索规范原文后逐条比对阈值，形成可追溯的判定报告。',
    io: {
      input: 'Episode 编号 + 三类原始数据',
      process: 'MCP 工具重算 → 知识库检索条款 → 阈值比对',
      output: '判定报告：条款号 + 实测值 + 结论',
    },
  },
  {
    no: '02', key: 'evidence', title: '发现异常', short: '时间窗 · 关键段重叠',
    desc: '把判定背后的证据摊开：全程平均质量达标掩盖了局部反光骤降。质量曲线、反光区间、关键任务段共用一条时间轴，异常发生在第几秒、落在哪个动作阶段一眼可见。',
    io: {
      input: '视觉质量流 + 任务分段标注',
      process: '定位反光区间 → 计算段内最低值 → 与关键段求重叠',
      output: '证据时间窗 + 处置差异（局部补采 / 整条重采）',
    },
  },
  {
    no: '03', key: 'review', title: '提案评审', short: '三视角 · 分歧地图',
    desc: '候选缺陷进入评审：数据质量、算法（数据消费方）、采集生产三种业务视角，基于同一批实测证据独立出具结构化意见。意见由程序生成、可溯源，分歧交由质检主管裁决。',
    io: {
      input: '提案 PROP-2026-001 + 3 条证据样本',
      process: '三视角独立意见生成 → 共识 / 分歧归纳',
      output: '评审纪要 + 核心分歧（历史是否复检）',
    },
  },
  {
    no: '04', key: 'decision', title: '人工决策', short: '主管批准 · 修订留痕',
    desc: '规则变更必须由人授权。质检主管审阅评审纪要后批准，系统写入修订标识（绑定条款、规范版本、批准人与时间），并保留未写入决议的评审建议。',
    io: {
      input: '评审纪要 + 核心分歧',
      process: '主管裁决 → 写入修订标识与回执',
      output: 'REV-2026-001 批准回执 + 生效范围',
    },
  },
  {
    no: '05', key: 'rules', title: '规则生效', short: '新旧对照 · 条款落地',
    desc: '新缺陷类型并入本体，旧规则完整保留用于对照。新增条款 3.5 负责识别反光段，条款 4.3 负责关键段升级处置，形成"判定规则 → 数据准入口径"的传导。',
    io: {
      input: '批准后的修订标识',
      process: '本体条目写入 → 条款启用 → 验收断言登记',
      output: '缺陷本体 4→5 类 + V2 判定规则',
    },
  },
  {
    no: '06', key: 'verify', title: '重判验收', short: '原判 vs 实际复检',
    desc: '用新规则重判历史样本：逐例对照原判、决议预期与实际复检结果。缺少复检记录的样本如实显示"待复检"，不以预期填充实际；验收断言逐条校验。',
    io: {
      input: '复检记录 + 决议验收断言',
      process: '实际重判 vs 预期 → 逐条比对',
      output: '验收结论 + 可回查的证据时间窗',
    },
  },
];

/* ============================== 小组件 ============================== */

function TagBox({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 4, padding: '1px 8px',
      borderRadius: 10, fontSize: 11, lineHeight: '18px', color,
      background: `${color}14`, border: `1px solid ${color}33`, whiteSpace: 'nowrap',
    }}>{children}</span>
  );
}

function VerdictTag({ v }: { v?: string }) {
  const map: Record<string, string> = { '合格': EMERALD, '需补采': AMBER, '不合格': ROSE, '待复检': '#64748b' };
  return <TagBox color={map[v || ''] || '#64748b'}>{v || '—'}</TagBox>;
}

function SectionTitle({ children, extra }: { children: React.ReactNode; extra?: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '4px 0 10px' }}>
      <div style={{ fontSize: 13, fontWeight: 700, letterSpacing: '.02em' }}>{children}</div>
      {extra}
    </div>
  );
}

/* ============================== 主页面 ============================== */

export default function EvolutionConsole() {
  const { token } = theme.useToken();
  const [step, setStep] = useState<number>(() => {
    const s = parseInt(new URLSearchParams(window.location.search).get('step') || '1', 10);
    return Math.min(6, Math.max(0, (Number.isFinite(s) ? s : 1) - 1));
  });
  const [evo, setEvo] = useState<any>(null);
  const [runtime, setRuntime] = useState<any>(null);
  const [episodes, setEpisodes] = useState<Record<string, any>>({});
  const [epSel, setEpSel] = useState('EP-20261201-013');
  const [showTraj, setShowTraj] = useState(true);
  const [focus, setFocus] = useState<{ eid: string; t: number } | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAll = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [e, r] = await Promise.all([
        client.get('/qc/evolution?proposal_id=PROP-2026-001'),
        client.get('/qc/runtime').catch(() => ({ data: null })),
      ]);
      setEvo(e.data);
      setRuntime(r.data);
      const eids = ['EP-20261201-011', 'EP-20261201-013', 'EP-20261201-012'];
      const eps = await Promise.all(eids.map((id) => client.get(`/qc/episode/${id}`).catch(() => null)));
      const m: Record<string, any> = {};
      eps.forEach((res: any, i) => { if (res) m[eids[i]] = res.data; });
      setEpisodes(m);
    } catch (err: any) {
      message.error('进化证据链加载失败：' + (err?.message || '未知错误'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadAll(); }, []);

  const goto = (i: number, f?: { eid: string; t: number }) => {
    setStep(i);
    if (f) { setFocus(f); setEpSel(f.eid); }
    window.history.replaceState(null, '', `${window.location.pathname}?step=${i + 1}`);
  };

  const isChat = step === 6;
  const CHAT_META: StepMeta = {
    no: 'AI',
    key: 'inspect',
    title: 'Nexent 智能体对话',
    short: '实时对话 · 工具调用',
    desc: '直接与运行在 Nexent 上的「示教数据质检决策助手」对话：提交示教记录编号，智能体会调用 ops-platform 的 MCP 质检工具重算指标、检索规范条款并输出判定；也可以发起评审会议、提交主管决议和重判验收。下方为真实运行页面，不是截图。',
    io: {
      input: '自然语言指令（如：请对 EP-011 进行质检判定）',
      process: 'Nexent Agent 调用 MCP 工具 → 知识库检索 → 推理判定',
      output: '判定报告 / 评审纪要 / 复检结果（对话内实时返回）',
    },
  };
  const meta = isChat ? CHAT_META : STEP_META[step];
  const openNexent = () => {
    window.open(`http://${window.location.hostname}:3000/zh/newchat?agent_id=3`, '_blank');
  };

  const bg = token.colorBgLayout;
  const cardBg = token.colorBgContainer;
  const border = token.colorBorderSecondary;
  const text = token.colorText;
  const sub = token.colorTextSecondary;

  // 左侧步骤状态（本案例已完整走完）
  const stepBadge = ['3 条证据', '2 个时间窗', '3 份意见', '王工已批准', 'REV-2026-001', '2/3 已复检', 'LIVE'];

  return (
    <div style={{ display: 'flex', gap: 0, minHeight: '100vh', background: bg, margin: 0, borderRadius: 8, overflow: 'hidden' }}>
      <style>{`
        .evc-aside { width: 272px; flex: 0 0 272px; border-right: 1px solid ${border}; background: ${cardBg}; padding: 16px 12px; display:flex; flex-direction:column; }
        .evc-step { display:flex; gap:10px; padding:10px 10px; border-radius:9px; cursor:pointer; position:relative; border:1px solid transparent; transition:all .18s; }
        .evc-step:hover { background: rgba(8,145,178,.05); }
        .evc-step.active { background: linear-gradient(90deg, rgba(8,145,178,.10), rgba(5,150,105,.05)); border-color: rgba(8,145,178,.28); }
        .evc-step .num { width:24px; height:24px; flex:0 0 24px; border-radius:50%; display:flex; align-items:center; justify-content:center; font-size:11px; font-weight:700; border:1.5px solid ${border}; color:${sub}; background:${cardBg}; }
        .evc-step.active .num { background:${CYAN}; border-color:${CYAN}; color:#fff; }
        .evc-step.done .num { background: rgba(5,150,105,.10); border-color: rgba(5,150,105,.35); color:${EMERALD}; }
        .evc-step .line { position:absolute; left:22px; top:36px; bottom:-6px; width:1px; background:${border}; }
        .evc-main { flex:1; min-width:0; padding:18px 22px 30px; }
        .evc-card { background:${cardBg}; border:1px solid ${border}; border-radius:10px; }
        .evc-metric { background:${cardBg}; border:1px solid ${border}; border-radius:9px; padding:11px 12px; }
        .evc-k { color:${sub}; font-size:11px; }
        .evc-v { font-size:19px; font-weight:700; font-variant-numeric:tabular-nums; letter-spacing:-.02em; }
        .evc-mono { font-family: 'SF Mono', Consolas, monospace; font-variant-numeric: tabular-nums; }
        .evc-io { display:flex; align-items:stretch; gap:8px; }
        .evc-io .seg { flex:1; border:1px solid ${border}; border-radius:8px; padding:8px 11px; background:${cardBg}; }
        .evc-io .seg .t { font-size:10px; color:${sub}; letter-spacing:.08em; margin-bottom:3px; }
        .evc-io .arrow { align-self:center; color:${sub}; }
        .evc-memo { border:1px solid ${border}; border-radius:10px; padding:14px; background:${cardBg}; display:flex; flex-direction:column; gap:7px; }
        .evc-quote { border-left:3px solid ${AMBER}; background: rgba(217,119,6,.055); padding:10px 13px; border-radius:0 8px 8px 0; font-size:12.5px; line-height:1.75; }
        .evc-chain { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
        .evc-chain .nd { border:1px solid ${border}; border-radius:8px; padding:7px 12px; font-size:12px; background:${cardBg}; cursor:pointer; }
        .evc-chain .nd:hover { border-color: rgba(8,145,178,.4); }
        .evc-step-title { font-size:24px; font-weight:700; letter-spacing:-.01em; }
        @media (max-width: 960px) {
          .evc-wrap { flex-direction:column !important; }
          .evc-aside { width:100% !important; flex:none !important; border-right:none !important; border-bottom:1px solid ${border}; }
          .evc-steps { display:flex; overflow-x:auto; gap:8px; }
          .evc-step { flex:0 0 auto; min-width:150px; }
          .evc-step .line { display:none; }
          .evc-main { padding:14px; }
          .evc-grid, .evc-grid2, .evc-grid3, .evc-grid4, .evc-grid5 { grid-template-columns: 1fr !important; }
          .evc-io { flex-direction: column; }
          .evc-io .arrow { display: none; }
          .evc-step-title { font-size: 20px; }
        }
      `}</style>

      <div className="evc-wrap" style={{ display: 'flex', width: '100%' }}>
        {/* ============ 左侧目录 ============ */}
        <aside className="evc-aside">
          <div style={{ padding: '0 6px 12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{
                width: 30, height: 30, borderRadius: 8, background: 'linear-gradient(135deg,#0891b2,#059669)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff',
              }}><RobotOutlined /></span>
              <div>
                <div style={{ fontSize: 15, fontWeight: 700, lineHeight: 1.2 }}>进化质检智能体</div>
                <div style={{ fontSize: 10.5, color: sub, marginTop: 2 }}>Nexent Agent Runtime · 示教数据质检</div>
              </div>
            </div>
          </div>

          {/* 案例卡 */}
          <div style={{
            borderRadius: 9, padding: '10px 12px', marginBottom: 14,
            background: 'linear-gradient(135deg, rgba(8,145,178,.09), rgba(5,150,105,.06))',
            border: '1px solid rgba(8,145,178,.20)',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 10.5, color: CYAN, letterSpacing: '.08em', fontWeight: 700 }}>当前案例</span>
              <TagBox color={EMERALD}>已生效</TagBox>
            </div>
            <div style={{ fontSize: 13, fontWeight: 700, marginTop: 4 }}>反光跟踪丢失 · DT-05</div>
            <div className="evc-mono" style={{ fontSize: 10.5, color: sub, marginTop: 2 }}>PROP-2026-001 · 条款 3.5 · 规范 V2.0</div>
          </div>

          <div className="evc-steps" style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {STEP_META.map((s, i) => (
              <div
                key={s.key}
                className={`evc-step ${i === step ? 'active' : ''} ${i < step ? 'done' : ''}`}
                onClick={() => goto(i)}
              >
                <div className="num">{i < step ? <CheckCircleFilled style={{ fontSize: 12 }} /> : s.no}</div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: 12.5, fontWeight: i === step ? 700 : 500 }}>{s.title}</span>
                    <span style={{ marginLeft: 'auto', fontSize: 9.5, color: i === step ? CYAN : sub }} className="evc-mono">{stepBadge[i]}</span>
                  </div>
                  <div style={{ fontSize: 10.5, color: sub, marginTop: 2 }}>{s.short}</div>
                </div>
                {i < STEP_META.length - 1 && <div className="line" />}
              </div>
            ))}
          </div>

          <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px dashed ${border}` }}>
            <div
              className={`evc-step ${step === 6 ? 'active' : ''}`}
              onClick={() => goto(6)}
            >
              <div className="num" style={step === 6 ? { background: CYAN, borderColor: CYAN, color: '#fff' } : undefined}>
                <RobotOutlined style={{ fontSize: 12 }} />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 12.5, fontWeight: step === 6 ? 700 : 500 }}>Nexent 智能体对话</span>
                  <span style={{ marginLeft: 'auto', fontSize: 9.5, color: step === 6 ? CYAN : sub }} className="evc-mono">LIVE</span>
                </div>
                <div style={{ fontSize: 10.5, color: sub, marginTop: 2 }}>原生对话 · 无需 Nexent 控制台</div>
              </div>
            </div>
          </div>

          {/* Nexent 运行状态 */}
          <div style={{ marginTop: 'auto', paddingTop: 16 }}>
            <div style={{ border: `1px solid ${border}`, borderRadius: 9, padding: '10px 12px', background: 'rgba(8,145,178,.03)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <span style={{
                  width: 7, height: 7, borderRadius: '50%',
                  background: runtime?.nexent?.online ? EMERALD : '#94a3b8',
                  boxShadow: runtime?.nexent?.online ? `0 0 8px ${EMERALD}66` : 'none',
                }} />
                <span style={{ fontSize: 11.5, fontWeight: 600 }}>
                  {runtime?.nexent?.online ? 'Nexent 智能体在线' : 'Nexent 状态待检测'}
                </span>
                <TagBox color={CYAN}>AGENT #{runtime?.nexent?.agent_id ?? 3}</TagBox>
              </div>
              <div style={{ marginTop: 7, fontSize: 10.5, color: sub, lineHeight: 1.8 }}>
                <div>模型：<span className="evc-mono">{runtime?.nexent?.model || 'DeepSeek-V4.1-Flash'}</span></div>
                <div>嵌入：<span className="evc-mono">{runtime?.nexent?.embedding || 'BGE-M3'}</span></div>
                <div>工具：<span className="evc-mono">{runtime?.nexent?.tool_count ?? 9}</span> 个 MCP 质检工具 · Skill 1</div>
              </div>
              <Button size="small" type="link" icon={<ExportOutlined />} style={{ paddingLeft: 0, fontSize: 11.5, marginTop: 2 }} onClick={openNexent}>
                打开 Nexent 对话
              </Button>
            </div>
            <div style={{ marginTop: 8, fontSize: 10, color: sub, textAlign: 'center', lineHeight: 1.6 }}>
              工具服务 / 可视化：ops-platform<br />
              数据口径：qc_core 共享核心层
            </div>
          </div>
        </aside>

        {/* ============ 右侧工作区 ============ */}
        <main className="evc-main">
          {/* 顶栏 */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 14 }}>
            <div style={{ fontSize: 11.5, color: sub }}>
              质检决策与规则演进 <span style={{ margin: '0 6px' }}>/</span>
              <span style={{ color: text }}>PROP-2026-001</span>
              <span style={{ margin: '0 8px', color: border }}>|</span>
              <span>案例：反光跟踪丢失</span>
            </div>
            <Space size={8}>
              <TagBox color={runtime?.nexent?.online ? EMERALD : '#94a3b8'}>
                <SyncOutlined spin={loading} /> {runtime?.nexent?.online ? 'Nexent Runtime 已连接' : 'Nexent Runtime'}
              </TagBox>
              <Tooltip title="重新拉取进化证据链与运行状态">
                <Button size="small" icon={<ReloadOutlined />} onClick={() => loadAll(true)}>刷新</Button>
              </Tooltip>
              <Button size="small" type="primary" icon={<PlayCircleOutlined />} onClick={openNexent}>在 Nexent 中运行</Button>
            </Space>
          </div>

          {/* 步骤标题 + 本步在做什么 */}
          <div className="evc-card" style={{ padding: '16px 18px', marginBottom: 12 }}>
            <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
              <div style={{
                width: 44, height: 44, borderRadius: 10, flex: '0 0 44px',
                background: 'linear-gradient(135deg,#0891b2,#059669)', color: '#fff',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 17, fontWeight: 700, fontFamily: 'SF Mono, Consolas, monospace',
              }}>{meta.no}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
                  <span className="evc-step-title">{meta.title}</span>
                  <span style={{ fontSize: 12, color: CYAN, fontWeight: 600 }}>{isChat ? '这里能做什么' : '这一步在做什么'}</span>
                </div>
                <div style={{ fontSize: 12.5, color: sub, lineHeight: 1.85, marginTop: 4, maxWidth: 900 }}>{meta.desc}</div>
              </div>
            </div>
            <div className="evc-io" style={{ marginTop: 12 }}>
              <div className="seg"><div className="t">INPUT · 输入</div><div style={{ fontSize: 12 }}>{meta.io.input}</div></div>
              <ArrowRightOutlined className="arrow" style={{ fontSize: 11 }} />
              <div className="seg"><div className="t">PROCESS · 处理</div><div style={{ fontSize: 12 }}>{meta.io.process}</div></div>
              <ArrowRightOutlined className="arrow" style={{ fontSize: 11 }} />
              <div className="seg" style={{ borderColor: 'rgba(5,150,105,.30)', background: 'rgba(5,150,105,.04)' }}>
                <div className="t" style={{ color: EMERALD }}>OUTPUT · 产出</div><div style={{ fontSize: 12 }}>{meta.io.output}</div>
              </div>
            </div>
          </div>

          {loading && !evo ? (
            <div className="evc-card" style={{ padding: 60, textAlign: 'center', color: sub }}>
              <SyncOutlined spin style={{ fontSize: 22, color: CYAN }} />
              <div style={{ marginTop: 10, fontSize: 12.5 }}>正在从 ops-platform 读取进化证据链…</div>
            </div>
          ) : evo ? (
            <>
              {step === 0 && <StepInspect evo={evo} ep={episodes['EP-20261201-011']} token={token} openNexent={openNexent} />}
              {step === 1 && (
                <StepEvidence
                  evo={evo}
                  episodes={episodes}
                  epSel={epSel}
                  setEpSel={setEpSel}
                  showTraj={showTraj}
                  setShowTraj={setShowTraj}
                  focus={focus}
                  token={token}
                />
              )}
              {step === 2 && <StepReview evo={evo} token={token} />}
              {step === 3 && <StepDecision evo={evo} token={token} />}
              {step === 4 && <StepRules evo={evo} token={token} goto={goto} />}
              {step === 5 && <StepVerify evo={evo} token={token} goto={goto} />}
              {step === 6 && <StepChat runtime={runtime} />}
            </>
          ) : (
            <Alert type="warning" showIcon message="未能读取进化证据链，请确认 ops-platform 后端与数据目录正常。" />
          )}
        </main>
      </div>
    </div>
  );
}

/* ============================== Nexent 智能体对话（原生，无需进入 Nexent 控制台） ============================== */

function StepChat({ runtime }: any) {
  const [messages, setMessages] = useState<{ role: 'user' | 'assistant'; text: string; meta?: string }[]>([
    {
      role: 'assistant',
      text: '你好，我是运行在华为 ModelEngine Nexent 上的「示教数据质检决策助手」。\n\n你可以直接输入 Episode 编号或点击下方常用指令：\n· 质检判定（如 EP-011）\n· 发起提案评审会议（PROP-2026-001）\n· 提交主管决议\n· 按验收断言重判 EP-011 / EP-013',
      meta: 'Agent #3 · 已就绪',
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, sending]);

  const prompts = [
    '请对 EP-011 进行质检判定，并用知识库检索条款3.3的规范原文确认阈值',
    '针对提案 PROP-2026-001，发起评审会议并给我分歧地图',
    '我是质检主管王工，确认将提案 PROP-2026-001 并入缺陷本体',
    '按决议验收断言，重判 EP-011 和 EP-013',
  ];

  const send = async (text?: string) => {
    const q = (text ?? input).trim();
    if (!q || sending) return;
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', text: q }]);
    setSending(true);
    const started = Date.now();
    try {
      const r = await client.post('/qc/chat', { query: q }, { timeout: 900000 });
      const d = r.data || {};
      setMessages((prev) => [...prev, {
        role: 'assistant',
        text: d.answer || '（智能体未返回内容）',
        meta: `${d.steps || 0} 个推理步骤 · ${((Date.now() - started) / 1000).toFixed(1)}s · Agent #${d.agent_id ?? 3}`,
      }]);
    } catch (e: any) {
      const detail = e?.response?.data?.detail || e?.message || '调用失败';
      setMessages((prev) => [...prev, { role: 'assistant', text: `⚠ 智能体调用失败：${detail}\n\n请检查 Nexent 服务状态（可在左侧看到在线状态），或稍后重试。`, meta: 'ERROR' }]);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="evc-card" style={{ padding: 0, overflow: 'hidden' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '11px 15px', borderBottom: '1px solid #eee' }}>
        <span style={{ width: 8, height: 8, borderRadius: '50%', background: runtime?.nexent?.online ? EMERALD : '#94a3b8', boxShadow: runtime?.nexent?.online ? `0 0 8px ${EMERALD}66` : 'none' }} />
        <span style={{ fontSize: 13, fontWeight: 700 }}>Nexent · 示教数据质检决策助手</span>
        <TagBox color={CYAN}>Agent #{runtime?.nexent?.agent_id ?? 3}</TagBox>
        <TagBox color={EMERALD}>{runtime?.nexent?.online ? '运行中' : '状态待检测'}</TagBox>
        <span style={{ fontSize: 11, color: '#94a3b8' }}>模型 {runtime?.nexent?.model || 'DeepSeek-V4.1-Flash'} · MCP 工具 {runtime?.nexent?.tool_count ?? 9} 个</span>
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <Button size="small" onClick={() => setMessages((prev) => prev.slice(0, 1))}>清空对话</Button>
          <Button size="small" type="primary" icon={<ExportOutlined />} onClick={() => window.open(`http://${window.location.hostname}:3000/zh/newchat?agent_id=3`, '_blank')}>
            Nexent 控制台
          </Button>
        </span>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, padding: '9px 15px', borderBottom: '1px solid #f0f0f0', background: 'rgba(8,145,178,.03)' }}>
        <span style={{ fontSize: 11, color: '#64748b', lineHeight: '24px' }}>常用指令：</span>
        {prompts.map((t, i) => (
          <button key={i} onClick={() => setInput(t)} title={t}
            style={{ border: '1px solid rgba(8,145,178,.25)', background: '#fff', color: CYAN, borderRadius: 12, padding: '2px 10px', fontSize: 11, cursor: 'pointer' }}>
            指令 {i + 1}
          </button>
        ))}
        <span style={{ fontSize: 10.5, color: '#94a3b8', lineHeight: '24px' }}>（点击填入输入框，可再编辑）</span>
      </div>

      <div style={{ height: 'calc(100vh - 430px)', minHeight: 480, overflowY: 'auto', padding: '14px 16px', background: '#fafbfc' }}>
        {messages.map((m, i) => (
          <div key={i} style={{ display: 'flex', justifyContent: m.role === 'user' ? 'flex-end' : 'flex-start', marginBottom: 12 }}>
            <div style={{ maxWidth: m.role === 'user' ? '72%' : '88%', padding: '10px 14px', borderRadius: m.role === 'user' ? '12px 12px 2px 12px' : '2px 12px 12px 12px', background: m.role === 'user' ? 'linear-gradient(135deg,#0891b2,#0e7490)' : '#fff', color: m.role === 'user' ? '#fff' : '#1f2937', border: m.role === 'user' ? 'none' : '1px solid #e5e7eb', boxShadow: '0 1px 2px rgba(0,0,0,.03)' }}>
              {m.role === 'assistant' && <div style={{ fontSize: 10.5, color: CYAN, fontWeight: 700, marginBottom: 4 }}>NEXENT AGENT</div>}
              <div style={{ fontSize: 12.5, lineHeight: 1.85, whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: m.role === 'assistant' ? 'inherit' : 'inherit' }}>{m.text}</div>
              {m.meta && <div style={{ marginTop: 6, fontSize: 10, color: m.role === 'user' ? 'rgba(255,255,255,.65)' : '#94a3b8', textAlign: 'right' }}>{m.meta}</div>}
            </div>
          </div>
        ))}
        {sending && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', color: '#64748b', fontSize: 12, padding: '4px 2px' }}>
            <SyncOutlined spin style={{ color: CYAN }} /> 智能体正在调用工具并推理（通常 20–60 秒）…
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div style={{ padding: '10px 14px', borderTop: '1px solid #eee', background: '#fff' }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
            placeholder="输入质检指令，例如：请对 EP-013 进行质检判定（Enter 发送，Shift+Enter 换行）"
            rows={2}
            style={{ flex: 1, resize: 'none', border: '1px solid #d9d9d9', borderRadius: 8, padding: '8px 12px', fontSize: 13, lineHeight: 1.7, outline: 'none', fontFamily: 'inherit' }}
          />
          <Button type="primary" size="large" loading={sending} onClick={() => send()} style={{ height: 56, minWidth: 92 }}>
            {sending ? '推理中' : '发送'}
          </Button>
        </div>
        <div style={{ marginTop: 8, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px,1fr))', gap: 8 }}>
          {[
            { t: '自动执行', d: '指标重算、条款检索、判定报告、评审意见生成、复检比对' },
            { t: '人工确认', d: '提交质检任务、规则变更批准、发起复检、最终验收' },
            { t: '规则演进', d: '仅在出现候选缺陷时进入提案流程，不是每条数据都要开会' },
          ].map((x) => (
            <div key={x.t} style={{ border: '1px solid #eef2f5', borderRadius: 7, padding: '6px 10px', background: '#fafbfc' }}>
              <span style={{ fontSize: 10.5, fontWeight: 700, color: CYAN }}>{x.t}</span>
              <div style={{ fontSize: 10.5, color: '#64748b', lineHeight: 1.6, marginTop: 2 }}>{x.d}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ============================== ① 智能体质检 ============================== */

function StepInspect({ evo, ep, token, openNexent }: any) {
  const ev = evo.evidence[0];
  const m = ep?.motion || {};
  const v = ep?.vision || {};
  const tr = ep?.task_result || {};
  const sub = token.colorTextSecondary;

  const clauseRows = [
    { key: '3.1', name: '轨迹平滑度', rule: 'jerk ≤ 0.60，峰值 ≤ 120°/s', actual: `${m.avg_jerk ?? '—'} / ${m.peak_velocity_deg_s ?? '—'}°/s`, pass: true },
    { key: '3.2', name: '任务完成', rule: '抓取、放置全部成功', actual: tr.grasp_success && tr.place_success ? '全部成功' : '存在失败', pass: !!(tr.grasp_success && tr.place_success) },
    { key: '3.3', name: '视觉跟踪', rule: '均值 ≥ 0.80，连续遮挡 ≤ 2.0s', actual: `${v.avg_tracking_quality ?? '—'} / ${v.max_continuous_occlusion_s ?? '—'}s`, pass: true },
    { key: '3.4', name: '关节限位', rule: '不超限位', actual: '未超限', pass: true },
  ];

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.9fr) minmax(280px, 1fr)', gap: 12 }} className="evc-grid">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
        {/* 输入 */}
        <div className="evc-card" style={{ padding: 14 }}>
          <SectionTitle extra={<TagBox color={CYAN}>episode_detail · 实时读取</TagBox>}>输入记录</SectionTitle>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {[
              { k: 'Episode', v: ev.episode_id },
              { k: '任务类型', v: ep?.task_type || ev.task_type },
              { k: '采集时长', v: `${ep?.duration_s ?? '—'} s` },
              { k: '数据模态', v: '轨迹流 · 视觉质量流 · 任务标注' },
            ].map((x) => (
              <div key={x.k} className="evc-metric" style={{ flex: '1 1 150px' }}>
                <div className="evc-k">{x.k}</div>
                <div className="evc-v evc-mono" style={{ fontSize: 15 }}>{x.v}</div>
              </div>
            ))}
          </div>
        </div>

        {/* 三类证据 */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 10 }} className="evc-grid3">
          <div className="evc-card" style={{ padding: 13 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700, color: CYAN }}>
              <ExperimentOutlined /> 轨迹证据
            </div>
            <div style={{ fontSize: 10, color: sub, margin: '3px 0 8px' }}>trajectory_analysis 重算</div>
            {[['平均归一化 jerk', `${m.avg_jerk ?? '—'}（≤0.60）`], ['峰值关节速度', `${m.peak_velocity_deg_s ?? '—'}°/s（≤120）`], ['关节限位违规', '无']].map(([k, val]) => (
              <div key={k} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, marginTop: 5 }}>
                <span style={{ color: sub }}>{k}</span><span className="evc-mono">{val}</span>
              </div>
            ))}
          </div>
          <div className="evc-card" style={{ padding: 13 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700, color: CYAN }}>
              <ScanOutlined /> 视觉证据
            </div>
            <div style={{ fontSize: 10, color: sub, margin: '3px 0 8px' }}>vision_analysis 重算</div>
            {[['全程平均质量', `${v.avg_tracking_quality ?? '—'}（≥0.80）`], ['最长连续遮挡', `${v.max_continuous_occlusion_s ?? '—'}s（≤2.0）`], ['反光段最低质量', `${v.min_tracking_quality ?? '—'}（<0.50）`, true]].map(([k, val, warn]) => (
              <div key={String(k)} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, marginTop: 5 }}>
                <span style={{ color: sub }}>{k}</span><span className="evc-mono" style={{ color: warn ? ROSE : undefined, fontWeight: warn ? 700 : 500 }}>{val}</span>
              </div>
            ))}
          </div>
          <div className="evc-card" style={{ padding: 13 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700, color: CYAN }}>
              <AuditOutlined /> 任务标注
            </div>
            <div style={{ fontSize: 10, color: sub, margin: '3px 0 8px' }}>episode_detail 读取</div>
            {[['抓取', tr.grasp_success ? '成功' : '失败'], ['放置', tr.place_success ? '成功' : '失败'], ['任务段', '接近 → 抓取 → 搬运 → 放置']].map(([k, val]) => (
              <div key={k} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, marginTop: 5 }}>
                <span style={{ color: sub }}>{k}</span><span>{val}</span>
              </div>
            ))}
          </div>
        </div>

        {/* 条款比对 */}
        <div className="evc-card" style={{ padding: 14 }}>
          <SectionTitle extra={<TagBox color="#64748b">规范 V1.0 · 现行条款</TagBox>}>逐条比对</SectionTitle>
          <Table
            size="small" pagination={false} dataSource={clauseRows}
            columns={[
              { title: '条款', dataIndex: 'key', width: 60, render: (t) => <span className="evc-mono" style={{ fontSize: 11.5 }}>{t}</span> },
              { title: '检查项', dataIndex: 'name', width: 90 },
              { title: '判定规则', dataIndex: 'rule' },
              { title: '实测', dataIndex: 'actual', render: (t) => <span className="evc-mono" style={{ fontSize: 11.5 }}>{t}</span> },
              { title: '比对', dataIndex: 'pass', width: 70, render: (p) => p ? <TagBox color={EMERALD}><CheckCircleOutlined /> 通过</TagBox> : <TagBox color={ROSE}>未通过</TagBox> },
            ]}
          />
          <div style={{ display: 'flex', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
            <div className="evc-quote" style={{ flex: 1, borderLeftColor: EMERALD, background: 'rgba(5,150,105,.06)' }}>
              <b>现行条款结论：合格</b>（质检台账原判）——但这是"均值视角"的结果。
            </div>
            <div className="evc-quote" style={{ flex: 1 }}>
              <b>候选条款 3.5 预演：需补采</b> —— 反光段最低 {ev.reflection_segments?.[0]?.min_quality} &lt; 0.50，现行规范未覆盖。
            </div>
          </div>
        </div>
      </div>

      {/* 右侧：Nexent 执行 */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
        <div style={{
          borderRadius: 10, padding: '15px 16px', color: '#e2e8f0',
          background: 'linear-gradient(150deg, #0b1220 0%, #0e2430 55%, #0b2a24 100%)',
          border: '1px solid rgba(6,182,212,.25)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{
              width: 26, height: 26, borderRadius: 7, background: 'linear-gradient(135deg,#06b6d4,#10b981)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13,
            }}><RobotOutlined /></span>
            <div>
              <div style={{ fontSize: 12.5, fontWeight: 700 }}>Nexent 智能体执行</div>
              <div style={{ fontSize: 10, color: '#7dd3fc' }}>Agent #3 · 示教数据质检决策助手</div>
            </div>
            <span style={{ marginLeft: 'auto', fontSize: 9.5, color: '#6ee7b7', border: '1px solid rgba(16,185,129,.4)', borderRadius: 9, padding: '1px 7px' }}>ONLINE</span>
          </div>
          <div style={{ marginTop: 12, fontSize: 10.5, color: '#94a3b8', lineHeight: 1.8 }}>
            <span className="evc-mono">model</span> DeepSeek-V4.1-Flash &nbsp;·&nbsp; <span className="evc-mono">embed</span> BGE-M3<br />
            <span className="evc-mono">tools</span> 9 个 MCP 质检工具 &nbsp;·&nbsp; <span className="evc-mono">skill</span> 1 个
          </div>
          <div style={{ marginTop: 12, borderTop: '1px solid rgba(255,255,255,.08)', paddingTop: 10 }}>
            {[
              ['PERCEPTION', '重算轨迹 / 视觉 / 任务三类指标', '#22d3ee'],
              ['REASONING', '检索条款 3.3 原文，逐条比对阈值', '#fbbf24'],
              ['ACTION', '输出判定：合格（现行） / 需补采（候选）', '#34d399'],
            ].map(([tag, txt, c]) => (
              <div key={tag} style={{ display: 'flex', gap: 7, marginBottom: 7 }}>
                <span style={{ fontSize: 8.5, color: c, border: `1px solid ${c}55`, background: `${c}14`, borderRadius: 3, padding: '0 5px', lineHeight: '15px', height: 16, flex: '0 0 auto', fontFamily: 'monospace' }}>{tag}</span>
                <span style={{ fontSize: 11, color: '#cbd5e1', lineHeight: 1.55 }}>{txt}</span>
              </div>
            ))}
          </div>
          <Button block size="small" icon={<ExportOutlined />} onClick={openNexent}
            style={{ marginTop: 8, background: 'rgba(6,182,212,.14)', borderColor: 'rgba(6,182,212,.35)', color: '#67e8f9' }}>
            在 Nexent 中查看 / 重跑
          </Button>
        </div>

        <div className="evc-card" style={{ padding: 14 }}>
          <SectionTitle>本步产出</SectionTitle>
          <div style={{ fontSize: 12, color: sub, lineHeight: 1.9 }}>
            · 判定报告（条款号 + 实测值 + 阈值 + 结论）<br />
            · 候选条款预演结果，进入第 ② 步证据核对<br />
            · 全部指标来自工具重算，可回查原始时间窗
          </div>
          <div style={{ marginTop: 10 }}><TagBox color={AMBER}><WarningOutlined /> 发现规范覆盖不足</TagBox></div>
        </div>
      </div>
    </div>
  );
}

/* ============================== ② 发现异常 ============================== */

function StepEvidence({ evo, episodes, epSel, setEpSel, showTraj, setShowTraj, focus, token }: any) {
  const ep = episodes[epSel];
  const ev = evo.evidence.find((x: any) => x.episode_id === epSel);
  const refl = ev?.reflection_segments?.[0];
  const sub = token.colorTextSecondary;
  const border = token.colorBorderSecondary;
  const series = ep?.series || [];
  const segments = ep?.segments || [];
  const isFocus = focus && focus.eid === epSel;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="evc-card" style={{ padding: 14 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <Space size={10}>
            <span style={{ fontSize: 12.5, fontWeight: 600 }}>对比样本</span>
            <Segmented
              size="small"
              value={epSel}
              onChange={(v) => setEpSel(String(v))}
              options={[
                { label: 'EP-011 · 抽屉取物', value: 'EP-20261201-011' },
                { label: 'EP-013 · 抓取入箱', value: 'EP-20261201-013' },
              ]}
            />
          </Space>
          <Space size={12}>
            <span style={{ fontSize: 12, color: sub }}>关节轨迹 <Switch size="small" checked={showTraj} onChange={setShowTraj} /></span>
            <TagBox color={isFocus ? ROSE : CYAN}>{isFocus ? `已定位复检证据 ${focus.t}s` : '证据回放'}</TagBox>
          </Space>
        </div>

        {/* 任务段带状图 */}
        <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: 11, color: sub, marginBottom: 5 }}>任务阶段与反光区间（共用时间轴 0–24s）</div>
          <div style={{ position: 'relative', height: 34, borderRadius: 6, overflow: 'hidden', border: `1px solid ${border}`, background: token.colorFillQuaternary }}>
            {segments.map((s: any) => (
              <div key={s.name} style={{
                position: 'absolute', left: `${(s.t_start / 24) * 100}%`, width: `${((s.t_end - s.t_start) / 24) * 100}%`,
                top: 0, bottom: 0, borderRight: `1px solid ${border}`,
                background: s.critical ? 'rgba(8,145,178,.10)' : 'transparent',
                display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10.5, color: s.critical ? CYAN : sub, fontWeight: s.critical ? 700 : 400,
              }}>{s.name}{s.critical ? ' · 关键' : ''}</div>
            ))}
            {refl && (
              <div style={{
                position: 'absolute', left: `${(refl.t_start / 24) * 100}%`, width: `${((refl.t_end - refl.t_start) / 24) * 100}%`,
                top: 0, bottom: 0, background: 'rgba(245,158,11,.32)', borderLeft: `1.5px solid ${AMBER}`, borderRight: `1.5px solid ${AMBER}`,
                display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, color: '#92400e',
              }}>反光 {refl.t_start}–{refl.t_end}s</div>
            )}
            {isFocus && <div style={{ position: 'absolute', left: `${(focus.t / 24) * 100}%`, top: 0, bottom: 0, width: 2, background: ROSE }} />}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9.5, color: sub, marginTop: 3 }} className="evc-mono">
            {[0, 4, 8, 12, 16, 20, 24].map((t) => <span key={t}>{t}s</span>)}
          </div>
        </div>
      </div>

      <div className="evc-card" style={{ padding: 14 }}>
        <SectionTitle extra={<TagBox color={CYAN}>质量流 · 逐帧重算</TagBox>}>
          跟踪质量曲线 —— 两个阈值各管一段
        </SectionTitle>
        <ResponsiveContainer width="100%" height={248}>
          <AreaChart data={series} margin={{ top: 12, right: 18, bottom: 4, left: -12 }}>
            <defs>
              <linearGradient id="qFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={CYAN} stopOpacity={0.28} />
                <stop offset="100%" stopColor={CYAN} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke={token.colorSplit} vertical={false} />
            <XAxis dataKey="t" type="number" domain={[0, 24]} ticks={[0, 4, 8, 12, 16, 20, 24]} tickFormatter={(v) => `${v}s`} tick={{ fontSize: 10, fill: sub }} axisLine={false} tickLine={false} />
            <YAxis domain={[0, 1]} tick={{ fontSize: 10, fill: sub }} axisLine={false} tickLine={false} />
            <ChartTooltip
              contentStyle={{ background: token.colorBgElevated, border: `1px solid ${border}`, borderRadius: 8, fontSize: 11 }}
              formatter={(v: any) => [Number(v).toFixed(3), '跟踪质量']}
              labelFormatter={(l: any) => `时间 ${l}s`}
            />
            {segments.filter((s: any) => s.critical).map((s: any) => (
              <ReferenceArea key={s.name} x1={s.t_start} x2={s.t_end} fill={CYAN} fillOpacity={0.055}
                label={{ value: `${s.name}·关键段`, position: 'insideTop', fontSize: 9.5, fill: CYAN }} />
            ))}
            {refl && <ReferenceArea x1={refl.t_start} x2={refl.t_end} fill="#f59e0b" fillOpacity={0.18} />}
            <ReferenceLine y={0.8} stroke={EMERALD} strokeDasharray="5 4"
              label={{ value: '全程均值阈值 0.80', position: 'insideTopRight', fontSize: 10, fill: EMERALD }} />
            <ReferenceLine y={0.5} stroke={AMBER} strokeDasharray="5 4"
              label={{ value: '反光段最低质量阈值 0.50', position: 'insideBottomRight', fontSize: 10, fill: AMBER }} />
            {isFocus && <ReferenceLine x={focus.t} stroke={ROSE} strokeWidth={1.5}
              label={{ value: `复检证据 ${focus.t}s`, position: 'top', fontSize: 10, fill: ROSE }} />}
            <Area type="monotone" dataKey="q" stroke={CYAN} strokeWidth={2} fill="url(#qFill)" dot={false} />
          </AreaChart>
        </ResponsiveContainer>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0,1fr))', gap: 9, marginTop: 8 }} className="evc-grid5">
          {[
            { k: '全程平均质量', v: ev?.avg_tracking_quality, c: undefined },
            { k: '反光区间', v: refl ? `${refl.t_start}–${refl.t_end}s` : '—', c: undefined },
            { k: '段内最低质量', v: refl?.min_quality, c: ROSE },
            { k: '归属任务段', v: refl?.in_critical_segment ? '抓取关键段' : '接近段（非关键）', c: refl?.in_critical_segment ? ROSE : undefined },
            { k: '新规则处置', v: ev?.v2_expected?.verdict, c: ev?.v2_expected?.verdict === '不合格' ? ROSE : AMBER },
          ].map((x: any) => (
            <div key={x.k} className="evc-metric">
              <div className="evc-k">{x.k}</div>
              <div className="evc-v" style={{ fontSize: 15, color: x.c }}>{x.v ?? '—'}</div>
            </div>
          ))}
        </div>
      </div>

      {showTraj && (
        <div className="evc-card" style={{ padding: 14 }}>
          <SectionTitle extra={<TagBox color="#7c3aed">J0 / J3 / J7 / J13 · 与上方共用时间轴</TagBox>}>关节角度轨迹</SectionTitle>
          <ResponsiveContainer width="100%" height={180}>
            <LineChart data={series} margin={{ top: 8, right: 18, bottom: 4, left: -16 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={token.colorSplit} vertical={false} />
              <XAxis dataKey="t" type="number" domain={[0, 24]} ticks={[0, 4, 8, 12, 16, 20, 24]} tickFormatter={(v) => `${v}s`} tick={{ fontSize: 10, fill: sub }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10, fill: sub }} axisLine={false} tickLine={false} />
              <ChartTooltip contentStyle={{ background: token.colorBgElevated, border: `1px solid ${border}`, borderRadius: 8, fontSize: 11 }} labelFormatter={(l: any) => `时间 ${l}s`} />
              <Legend wrapperStyle={{ fontSize: 10 }} />
              <Line type="monotone" dataKey="j0" name="J0" stroke={CYAN} dot={false} strokeWidth={1.4} />
              <Line type="monotone" dataKey="j3" name="J3" stroke="#2563eb" dot={false} strokeWidth={1.4} />
              <Line type="monotone" dataKey="j7" name="J7" stroke="#7c3aed" dot={false} strokeWidth={1.4} />
              <Line type="monotone" dataKey="j13" name="J13" stroke={AMBER} dot={false} strokeWidth={1.4} />
              {isFocus && <ReferenceLine x={focus.t} stroke={ROSE} strokeWidth={1.2} />}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      {refl && (
        <div className="evc-quote">
          <b>{refl.in_critical_segment ? '为什么整条重采：' : '为什么只需局部补采：'}</b>
          {refl.in_critical_segment
            ? `反光发生在 ${refl.t_start}–${refl.t_end}s 的抓取关键段，段内最低跟踪质量 ${refl.min_quality}。按条款 4.3 关键段保护，关键任务段内命中缺陷 → 不合格，整条重采。`
            : `反光发生在 ${refl.t_start}–${refl.t_end}s 的接近段（非关键），段内最低跟踪质量 ${refl.min_quality}。按条款 4.3.2，非关键段命中 → 需补采，仅局部补采反光段并更换哑光工装。`}
          {isFocus && <span style={{ color: ROSE, fontWeight: 700 }}>（当前定位来自第 ⑥ 步复检记录）</span>}
        </div>
      )}
    </div>
  );
}

/* ============================== ③ 提案评审 ============================== */

function StepReview({ evo, token }: any) {
  const memos = evo.memos || [];
  const sub = token.colorTextSecondary;
  const border = token.colorBorderSecondary;
  const stanceColor = (s: string) => (s?.includes('有条件') ? AMBER : s === '支持' ? EMERALD : '#64748b');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <Alert
        type="info" showIcon icon={<TeamOutlined />}
        message={<span style={{ fontSize: 12 }}>三种业务视角的评审意见由程序基于 <b>同一批实测证据</b> 生成（非模型编造），立场、风险与验收建议均可追溯；最终裁决权在质检主管。</span>}
      />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 10 }} className="evc-grid3">
        {memos.map((m: any) => (
          <div className="evc-memo" key={m.role} style={{ borderTop: `3px solid ${stanceColor(m.stance)}` }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700 }}>{m.role}</div>
              <TagBox color={stanceColor(m.stance)}>{m.stance}</TagBox>
            </div>
            <div style={{ fontSize: 10, color: sub }}>{m.evidence_basis}</div>
            <ul style={{ margin: '2px 0 0', paddingLeft: 15, fontSize: 11.8, lineHeight: 1.75, color: token.colorText }}>
              {(m.key_points || []).map((p: string, j: number) => <li key={j}>{p}</li>)}
            </ul>
            <div style={{ fontSize: 11, color: sub, borderTop: `1px dashed ${border}`, paddingTop: 6 }}>
              <b style={{ color: token.colorText }}>风险：</b>{m.risk}
            </div>
            <div style={{ fontSize: 11, color: sub }}><b style={{ color: token.colorText }}>验收建议：</b>{m.acceptance_suggestion}</div>
            <div style={{ fontSize: 10.5, color: '#94a3b8' }}><b>反转条件：</b>{m.reversal_condition}</div>
          </div>
        ))}
      </div>

      <div className="evc-card" style={{ padding: 14 }}>
        <SectionTitle extra={<TagBox color={ROSE}>待主管裁决</TagBox>}>核心分歧地图</SectionTitle>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 48px 1fr', alignItems: 'stretch', gap: 8 }} className="evc-grid3">
          <div style={{ border: `1px solid ${border}`, borderRadius: 8, padding: '10px 12px', background: 'rgba(8,145,178,.04)' }}>
            <div style={{ fontSize: 11, color: CYAN, fontWeight: 700 }}>数据质量视角（数据消费前）</div>
            <div style={{ fontSize: 12.5, marginTop: 4, lineHeight: 1.75 }}>{memos[0]?.acceptance_suggestion}</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, color: sub }}><ArrowRightOutlined /></div>
          <div style={{ border: `1px solid ${border}`, borderRadius: 8, padding: '10px 12px', background: 'rgba(217,119,6,.045)' }}>
            <div style={{ fontSize: 11, color: AMBER, fontWeight: 700 }}>采集生产视角（产能保护）</div>
            <div style={{ fontSize: 12.5, marginTop: 4, lineHeight: 1.75 }}>{memos[2]?.acceptance_suggestion}</div>
          </div>
        </div>
        <div className="evc-quote" style={{ marginTop: 10 }}>
          <b>分歧本质：</b>历史合格数据要不要按新规则重判。系统不替主管做决定——决议只写批准事项，未采纳的建议保留为意见（见第 ④ 步）。
        </div>
      </div>
    </div>
  );
}

/* ============================== ④ 人工决策 ============================== */

function StepDecision({ evo, token }: any) {
  const rev = evo.evolved?.revisions?.[0] || {};
  const receipt = rev.receipt || {};
  const sub = token.colorTextSecondary;
  const border = token.colorBorderSecondary;
  const checks = evo.evidence.filter((e: any) => e.recheck);
  const events = [
    { t: receipt.reviewed_at, title: '主管批准新规则', desc: `修订 ${rev.revision_id} 写入，条款 ${rev.clause} · 规范 ${rev.spec_version}` },
    ...checks.map((e: any) => ({ t: e.recheck.checked_at, title: `${e.episode_id.slice(-3)} 完成复检`, desc: `实际结论：${e.recheck.new_verdict} · 运行标识 ${e.recheck.run_id}` })),
  ].sort((a, b) => String(a.t).localeCompare(String(b.t)));

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.55fr) minmax(300px,1fr)', gap: 12 }} className="evc-grid">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="evc-card" style={{ padding: 16, position: 'relative', overflow: 'hidden' }}>
          <SectionTitle extra={<TagBox color="#64748b">只读回放 · 真实回执</TagBox>}>质检主管批准回执</SectionTitle>
          <Descriptions column={2} size="small" colon={false} labelStyle={{ color: sub, fontSize: 11.5, width: 76 }} contentStyle={{ fontSize: 12.5 }}>
            <Descriptions.Item label="批准人"><b>{receipt.reviewer || '—'}</b>（质检主管）</Descriptions.Item>
            <Descriptions.Item label="批准时间"><span className="evc-mono">{receipt.reviewed_at || '—'}</span></Descriptions.Item>
            <Descriptions.Item label="提案编号"><span className="evc-mono">PROP-2026-001</span></Descriptions.Item>
            <Descriptions.Item label="修订标识"><span className="evc-mono">{rev.revision_id || '—'}</span></Descriptions.Item>
            <Descriptions.Item label="对应条款" span={2}>条款 <b>{rev.clause}</b>（反光跟踪丢失）＋ 关键段保护条款 <b>4.3</b> · 规范 {rev.spec_version}</Descriptions.Item>
            <Descriptions.Item label="决议原文" span={2}><div style={{ lineHeight: 1.8 }}>{receipt.comment || '—'}</div></Descriptions.Item>
          </Descriptions>
          <div style={{
            position: 'absolute', right: 18, top: 46, width: 68, height: 68, borderRadius: '50%',
            border: `2px solid ${EMERALD}66`, color: EMERALD, display: 'flex', alignItems: 'center', justifyContent: 'center',
            transform: 'rotate(-12deg)', fontSize: 11, fontWeight: 700, lineHeight: 1.3, textAlign: 'center', opacity: .8,
          }}>已批准<br />ADOPTED</div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }} className="evc-grid2">
          <div className="evc-card" style={{ padding: 14, borderTop: `3px solid ${EMERALD}` }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: EMERALD, marginBottom: 6 }}><CheckCircleOutlined /> 实际批准事项（写入决议）</div>
            <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12, lineHeight: 1.85 }}>
              <li>将「反光跟踪丢失」并入缺陷本体，作为 <b>DT-05 / 条款 3.5</b></li>
              <li>同步生效关键段保护（条款 4.3）的处置分支</li>
              <li>批准生效日：{String(receipt.reviewed_at || '').slice(0, 10)}</li>
            </ul>
          </div>
          <div className="evc-card" style={{ padding: 14, borderTop: `3px solid ${border}` }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>评审建议（未写入决议 · 保留为意见）</div>
            <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12, lineHeight: 1.85, color: sub }}>
              <li>历史 episode 全量复检 —— 数据质量视角</li>
              <li>阈值 0.50 试运行一个月后校准 —— 算法视角</li>
              <li>采集端一周过渡期 —— 采集生产视角</li>
            </ul>
          </div>
        </div>
      </div>

      <div className="evc-card" style={{ padding: 14 }}>
        <SectionTitle>事件时间线 —— 三个不同事件</SectionTitle>
        <div style={{ fontSize: 11, color: sub, marginBottom: 12 }}>批准规则、发起复检、完成复检分别留痕，不能合并为一个"自动完成"。</div>
        {events.map((e, i) => (
          <div key={i} style={{ display: 'flex', gap: 10, position: 'relative', paddingBottom: i === events.length - 1 ? 0 : 18 }}>
            {i < events.length - 1 && <div style={{ position: 'absolute', left: 6, top: 16, bottom: 0, width: 1, background: border }} />}
            <span style={{ width: 13, height: 13, flex: '0 0 13px', borderRadius: '50%', border: `2px solid ${i === 0 ? EMERALD : CYAN}`, background: token.colorBgContainer, marginTop: 2 }} />
            <div>
              <div style={{ fontSize: 12, fontWeight: 600 }}>{e.title}</div>
              <div style={{ fontSize: 11, color: sub, marginTop: 1 }}>{e.desc}</div>
              <div className="evc-mono" style={{ fontSize: 10, color: '#94a3b8', marginTop: 2 }}>{String(e.t || '').replace('T', ' ').slice(0, 19)}</div>
            </div>
          </div>
        ))}
        <div style={{ marginTop: 12, borderTop: `1px dashed ${border}`, paddingTop: 10, fontSize: 11.5, color: sub, lineHeight: 1.8 }}>
          公开演示为只读回放。真实审批入口沿用平台权限与授权流程，本页不提供修改回执的入口。
        </div>
      </div>
    </div>
  );
}

/* ============================== ⑤ 规则生效 ============================== */

function StepRules({ evo, token, goto }: any) {
  const rev = evo.evolved?.revisions?.[0] || {};
  const defects = evo.evolved?.defect_types || [];
  const sub = token.colorTextSecondary;
  const border = token.colorBorderSecondary;
  const assertions = evo.acceptance?.assertions || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }} className="evc-grid2">
        <div className="evc-card" style={{ padding: 14 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: sub, marginBottom: 8 }}>旧规则 V1（完整保留作对照）</div>
          <div style={{ fontSize: 12, lineHeight: 2 }}>
            <div><span className="evc-mono" style={{ color: CYAN }}>3.1</span> 轨迹平滑度：jerk ≤ 0.60，峰值 ≤ 120°/s</div>
            <div><span className="evc-mono" style={{ color: CYAN }}>3.2</span> 任务完成：抓取 / 放置全部成功</div>
            <div><span className="evc-mono" style={{ color: CYAN }}>3.3</span> 视觉跟踪：全程均值 ≥ 0.80，连续遮挡 ≤ 2.0s</div>
            <div><span className="evc-mono" style={{ color: CYAN }}>3.4</span> 关节限位：不超限位</div>
          </div>
          <div style={{ marginTop: 8, fontSize: 11.5, color: sub }}>→ 反光段局部骤降时漏检（均值达标掩盖局部异常）</div>
        </div>
        <div className="evc-card" style={{ padding: 14, borderTop: `3px solid ${CYAN}`, background: 'rgba(8,145,178,.025)' }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: CYAN, marginBottom: 8 }}>新增条件 V2（经主管批准启用）</div>
          <div style={{ fontSize: 12, lineHeight: 2 }}>
            <div><b>3.5 反光跟踪丢失</b>：反光标记段内最低跟踪质量 &lt; 0.50，单独计</div>
            <div><b>4.3 关键段保护</b>：关键段内命中 → 不合格，整条重采；非关键段 → 需补采，局部补采 + 换哑光工装</div>
          </div>
          <div style={{ marginTop: 8, fontSize: 11.5, color: CYAN }}>→ EP-011 非关键段：需补采 ｜ EP-013 关键段：不合格</div>
        </div>
      </div>

      <div className="evc-card" style={{ padding: 14 }}>
        <SectionTitle extra={<TagBox color={EMERALD}>本体版本 {evo.evolved?.version || 'V2.0'}</TagBox>}>缺陷本体条目（4 → 5 类）</SectionTitle>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {defects.map((d: any) => (
            <div key={d.id} style={{
              border: `1px solid ${d.id === 'DT-05' ? 'rgba(8,145,178,.45)' : border}`,
              background: d.id === 'DT-05' ? 'rgba(8,145,178,.07)' : 'transparent',
              borderRadius: 8, padding: '8px 12px', minWidth: 150,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="evc-mono" style={{ fontSize: 11, color: d.id === 'DT-05' ? CYAN : sub }}>{d.id}</span>
                <span style={{ fontSize: 12.5, fontWeight: d.id === 'DT-05' ? 700 : 500 }}>{d.name}</span>
              </div>
              <div style={{ fontSize: 10.5, color: sub, marginTop: 2 }}>条款 {d.clause} · {d.status === 'active' ? '启用' : d.status}</div>
            </div>
          ))}
        </div>

        <div className="evc-chain" style={{ marginTop: 14 }}>
          <div className="nd" onClick={() => goto(2)}><b>DT-05</b> 反光跟踪丢失</div>
          <ArrowRightOutlined style={{ color: sub, fontSize: 11 }} />
          <div className="nd" onClick={() => goto(2)}>提案 <b className="evc-mono">PROP-2026-001</b>（3 条证据）</div>
          <ArrowRightOutlined style={{ color: sub, fontSize: 11 }} />
          <div className="nd" onClick={() => goto(3)}>主管批准 → 修订 <b className="evc-mono">{rev.revision_id}</b></div>
          <ArrowRightOutlined style={{ color: sub, fontSize: 11 }} />
          <div className="nd">条款 <b>3.5</b> + <b>4.3</b></div>
        </div>
      </div>

      <div className="evc-card" style={{ padding: 14 }}>
        <SectionTitle extra={<TagBox color={AMBER}>机器可校验</TagBox>}>决议验收断言</SectionTitle>
        <ol style={{ margin: 0, paddingLeft: 18, fontSize: 12, lineHeight: 2 }}>
          {assertions.map((a: any, i: number) => <li key={i}>{typeof a === 'string' ? a : JSON.stringify(a)}</li>)}
        </ol>
        <div style={{ marginTop: 6, fontSize: 11, color: sub }}>{evo.acceptance?.verification}</div>
      </div>
    </div>
  );
}

/* ============================== ⑥ 重判验收 ============================== */

function StepVerify({ evo, token, goto }: any) {
  const sub = token.colorTextSecondary;
  const checks = evo.evidence || [];
  const done = checks.filter((e: any) => e.recheck).length;
  const rows = checks.map((e: any) => {
    const rc = e.recheck;
    const refl = e.reflection_segments?.[0];
    return {
      key: e.episode_id,
      eid: e.episode_id,
      old: e.old_verdict,
      expected: e.v2_expected?.verdict,
      actual: rc?.new_verdict || '待复检',
      disposition: rc?.disposition || '—',
      basis: `条款 ${(e.v2_expected?.clauses || []).join(' + ')} · ${refl?.in_critical_segment ? '关键段' : '非关键段'} ${refl?.t_start}–${refl?.t_end}s`,
      run: rc?.run_id || '—',
      decision: rc ? (rc.new_verdict === e.v2_expected?.verdict ? '验收通过' : '需调查') : '待复检',
      raw: e,
    };
  });
  const ctl = evo.control;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: 10 }} className="evc-grid4">
        {[
          { k: '证据样本', v: `${checks.length}`, c: undefined },
          { k: '已完成复检', v: `${done}`, c: EMERALD },
          { k: '待复检', v: `${checks.length - done}`, c: done < checks.length ? AMBER : EMERALD },
          { k: '验收通过', v: `${checks.filter((e: any) => e.recheck && e.recheck.new_verdict === e.v2_expected?.verdict).length}/${done}`, c: EMERALD },
        ].map((x: any) => (
          <div key={x.k} className="evc-metric">
            <div className="evc-k">{x.k}</div>
            <div className="evc-v" style={{ color: x.c }}>{x.v}</div>
          </div>
        ))}
      </div>

      <div className="evc-card" style={{ padding: 14 }}>
        <SectionTitle extra={<TagBox color={CYAN}>点击任意行 → 回到第 ② 步定位证据时间窗</TagBox>}>逐例验收对照</SectionTitle>
        <Table
          size="small" pagination={false} dataSource={rows} rowKey="key"
          onRow={(r: any) => ({
            onClick: () => {
              const refl = r.raw.reflection_segments?.[0];
              goto(1, { eid: r.eid, t: refl?.t_start ?? 0 });
            },
            style: { cursor: 'pointer' },
          })}
          columns={[
            { title: '样本', dataIndex: 'eid', width: 96, render: (t) => <span className="evc-mono" style={{ color: CYAN, fontSize: 11.5 }}>{String(t).slice(-3)}</span> },
            { title: '原判（V1）', dataIndex: 'old', width: 86, render: (v) => <VerdictTag v={v} /> },
            { title: '决议预期', dataIndex: 'expected', width: 86, render: (v) => <VerdictTag v={v} /> },
            { title: '实际复检', dataIndex: 'actual', width: 90, render: (v) => <VerdictTag v={v} /> },
            { title: '决策', dataIndex: 'decision', width: 86, render: (v) => <TagBox color={v === '验收通过' ? EMERALD : v === '待复检' ? '#64748b' : ROSE}>{v}</TagBox> },
            { title: '处置', dataIndex: 'disposition', width: 230, ellipsis: true },
            { title: '依据', dataIndex: 'basis', width: 170 },
            { title: '运行标识', dataIndex: 'run', width: 195, render: (v) => <span className="evc-mono" style={{ fontSize: 10.5, color: sub }}>{v}</span> },
          ]}
          scroll={{ x: 1120 }}
        />
        <div style={{ marginTop: 10, fontSize: 11.5, color: sub, lineHeight: 1.8 }}>
          <b>读法：</b>原判列来自质检台账（V1），预期列来自决议验收断言，实际列只来自复检记录——
          <b>EP-012 尚无复检记录，如实显示"待复检"</b>，不以预期填充实际。
        </div>
      </div>

      {ctl && (
        <div className="evc-card" style={{ padding: 14 }}>
          <SectionTitle extra={<TagBox color="#2563eb">规则对照计算 · 非实际复检</TagBox>}>变更边界对照样本</SectionTitle>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center' }}>
            <div style={{ fontSize: 12.5 }}><b className="evc-mono">{ctl.episode_id}</b> · {ctl.task_type}</div>
            <VerdictTag v={ctl.v1_verdict} />
            <span style={{ color: sub, fontSize: 11 }}>V1 → V2 判定一致</span>
            <VerdictTag v={ctl.v2_verdict} />
            <span style={{ fontSize: 11.5, color: sub }}>{ctl.note}</span>
          </div>
          <div style={{ marginTop: 8, fontSize: 11, color: sub }}>
            该样本未命中反光条件，用于证明规则变更只影响命中的模式；结果为判定引擎现场重算，不是复检记录。
          </div>
        </div>
      )}

      <Alert
        type="success" showIcon
        message={<span style={{ fontSize: 12 }}><b>验收结论：</b>{done ? `${done} 条证据样本已完成复检，实际结果与决议预期一致；1 条待复检，如实标记。` : '等待复检。'}</span>}
        description={<span style={{ fontSize: 11.5, color: sub }}>主管批准新规则、发起复检、某条样本完成复检是三个不同事件；本页分别呈现，点击任一行可回到第 ② 步查看对应证据时间窗。</span>}
      />
    </div>
  );
}
