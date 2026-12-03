import React, { useEffect, useState } from 'react';
import { Anchor, Card, Col, Row, Space, Table, Tag, Typography, Descriptions, Alert } from 'antd';
import { RightOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import client from '../api/client';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip as RTooltip,
  ReferenceLine, ReferenceArea, ReferenceDot, ResponsiveContainer,
} from 'recharts';

const { Title, Text, Paragraph } = Typography;

/**
 * 本体演进详情页（只读案例回放）
 *
 * 按观众的四个问题展开一次规则演进的完整证据链：
 *   Q1 为什么触发？   —— 双 episode 并排时间轴（反光区间/关键段/最低点，点击联动）
 *   Q2 为什么提案？   —— 3 条证据样本汇总 + 条款 3.3 vs 3.5 对照
 *   Q3 谁批准生效？   —— 三角色评审 Memo + 分歧点 + 主管回执 + 修订标识
 *   Q4 是否按新规执行？—— 旧判定/决议预期/实际重判/处置 + 验收 + 变更边界对照
 * 数据源：GET /api/qc/evolution（每个字段可追溯：台账/本体快照/复检记录/实测重算）
 */

interface ReflSeg { t_start: number; t_end: number; min_quality: number; overlapping_task_segments?: string[]; in_critical_segment?: boolean }
interface Evidence {
  episode_id: string; task_type?: string; avg_tracking_quality: number;
  reflection_segments: ReflSeg[]; task_complete: boolean;
  old_verdict: string; old_clause?: string;
  v2_expected: { verdict: string; clauses: string[]; defect?: string; disposition?: string };
  recheck: null | { record_id: string; new_verdict: string; disposition: string; basis: string; checked_at: string; checked_by: string; revision_id: string; matches_acceptance?: boolean };
}
interface Memo { role: string; stance: string; key_points: string[]; evidence_basis: string; risk: string; acceptance_suggestion: string; reversal_condition: string }
interface EvoData {
  proposal_id: string;
  proposal: any;
  evolved: { proposal: any; revisions: any[]; defect_types?: any[]; version?: string };
  memos: Memo[];
  evidence_facts: { affected_episodes?: string[]; critical_segment_hits?: string[]; worst_reflection_quality?: number };
  protocol?: string;
  evidence: Evidence[];
  control: null | { episode_id: string; task_type?: string; v1_verdict: string; v2_verdict: string; note: string };
  clauses: { v1: { id: string; text: string; coverage: string }; v2: { id: string; text: string; coverage: string } };
  acceptance: { assertions: string[]; verification: string };
}
interface EpisodeDetail {
  episode_id: string; task_type?: string; duration_s?: number;
  segments?: { name: string; t_start: number; t_end: number; critical: boolean }[];
  series?: { t: number; q: number }[];
}

const verdictColor = (v?: string) => v === '合格' ? 'green' : v === '需补采' ? 'orange' : v === '不合格' ? 'red' : 'default';

/** 双 episode 并排时间轴（共用时间尺度；黄色=反光区间，灰蓝=关键任务段；点击联动定位） */
const TwinTimeline: React.FC<{
  left: { data: EpisodeDetail | null; refl: ReflSeg[]; title: string };
  right: { data: EpisodeDetail | null; refl: ReflSeg[]; title: string };
  hoverT: number | null;
  onHover: (t: number | null) => void;
}> = ({ left, right, hoverT, onHover }) => {
  const renderChart = (side: typeof left) => {
    const d = side.data;
    if (!d || !d.series) return <Text type="secondary">加载中…</Text>;
    const critical = (d.segments || []).filter(s => s.critical);
    const seriesMin = d.series!.reduce((m, p) => (p.q < m.q ? p : m), d.series![0]);
    return (
      <>
        <Text strong style={{ fontSize: 13 }}>{side.title}</Text>
        <ResponsiveContainer width="100%" height={190}>
          <LineChart data={d.series} margin={{ top: 6, right: 10, bottom: 0, left: -18 }}
            onClick={(st: any) => onHover(st && st.activeLabel != null ? Number(st.activeLabel) : null)}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="t" tick={{ fontSize: 10 }} unit="s" type="number" domain={[0, 24]} />
            <YAxis tick={{ fontSize: 10 }} domain={[0, 1]} />
            <RTooltip contentStyle={{ fontSize: 11 }} />
            {/* 灰蓝：关键任务段背景 */}
            {critical.map((s, i) => (
              <ReferenceArea key={`c${i}`} x1={s.t_start} x2={s.t_end} fill="#1677ff" fillOpacity={0.08} />
            ))}
            {/* 黄色：反光区间 */}
            {side.refl.map((r, i) => (
              <ReferenceArea key={`r${i}`} x1={r.t_start} x2={r.t_end} fill="#faad14" fillOpacity={0.35}
                label={{ value: `反光 ${r.t_start}-${r.t_end}s`, fontSize: 9, fill: '#ad6800', position: 'insideTop' }} />
            ))}
            <ReferenceLine y={0.50} stroke="#faad14" strokeDasharray="4 3" />
            {hoverT != null && <ReferenceLine x={hoverT} stroke="#722ed1" strokeWidth={1.2} />}
            <Line type="monotone" dataKey="q" dot={false} stroke="#eb2f96" strokeWidth={1.6} />
            {/* 最低点标注 */}
            <ReferenceDot x={seriesMin.t} y={seriesMin.q} r={4} fill="#f5222d" stroke="none"
              label={{ value: `最低 ${seriesMin.q}`, fontSize: 9, fill: '#f5222d', position: 'top' }} />
          </LineChart>
        </ResponsiveContainer>
      </>
    );
  };
  return (
    <Row gutter={12}>
      <Col span={12}>{renderChart(left)}</Col>
      <Col span={12}>{renderChart(right)}</Col>
    </Row>
  );
};

const EvolutionDetail: React.FC = () => {
  const navigate = useNavigate();
  const [evo, setEvo] = useState<EvoData | null>(null);
  const [ep11, setEp11] = useState<EpisodeDetail | null>(null);
  const [ep13, setEp13] = useState<EpisodeDetail | null>(null);
  const [hoverT, setHoverT] = useState<number | null>(null);

  useEffect(() => {
    client.get('/qc/evolution?proposal_id=PROP-2026-001').then(r => setEvo(r.data)).catch(() => {});
    client.get('/qc/episode/EP-20261201-011').then(r => setEp11(r.data)).catch(() => {});
    client.get('/qc/episode/EP-20261201-013').then(r => setEp13(r.data)).catch(() => {});
  }, []);

  if (!evo) return <Card size="small" loading style={{ minHeight: 300 }} />;

  const prop = evo.proposal || {};
  const evolvedProp = evo.evolved?.proposal || null;
  const revision = (evo.evolved?.revisions || [])[0] || null;
  const isConfirmed = prop.status === 'confirmed';
  const evidence = evo.evidence || [];
  const byId = (id: string) => evidence.find(e => e.episode_id === id);
  const reflOf = (e?: Evidence) => (e?.reflection_segments || []);

  const anchorItems = [
    { key: 'q1', href: '#q1', title: '① 为什么触发？' },
    { key: 'q2', href: '#q2', title: '② 为什么提案？' },
    { key: 'q3', href: '#q3', title: '③ 谁批准生效？' },
    { key: 'q4', href: '#q4', title: '④ 是否按新规执行？' },
  ];

  return (
    <div style={{ padding: 4, maxWidth: 1280 }}>
      {/* 头部：提案与状态 */}
      <Title level={4} style={{ marginBottom: 4 }}>
        质检决策与规则演进 · {prop.name || '反光跟踪丢失'}
        <Tag color={isConfirmed ? 'green' : 'orange'} style={{ marginLeft: 10 }}>
          {isConfirmed ? '已生效' : '待质检主管确认'}
        </Tag>
        <Tag>{prop.proposal_id}</Tag>
        {revision && <Tag color="purple">{revision.revision_id} · 规范{revision.spec_version}</Tag>}
      </Title>
      <Paragraph type="secondary" style={{ marginBottom: 8 }}>
        一次缺陷本体规则变化的完整证据链：从最终结论可反向查到原始时间窗与批准依据。
        <a onClick={() => navigate('/qc-visualizer')} style={{ marginLeft: 12 }}>返回可视化大屏</a>
      </Paragraph>

      <Row gutter={12}>
        <Col span={19}>
          {/* ============ Q1 为什么触发 ============ */}
          <Card id="q1" size="small" title="① 为什么触发？—— 两条示教的时间轴对比" style={{ marginTop: 8 }}
            extra={<Text type="secondary" style={{ fontSize: 12 }}>黄色=反光区间 · 灰蓝=关键任务段 · 点击曲线联动定位</Text>}>
            <TwinTimeline
              left={{ data: ep11, refl: reflOf(byId('EP-20261201-011')), title: 'EP-011 抽屉取物（反光在接近段·非关键）' }}
              right={{ data: ep13, refl: reflOf(byId('EP-20261201-013')), title: 'EP-013 抓取方块入箱（反光在抓取段·关键）' }}
              hoverT={hoverT} onHover={setHoverT} />
            <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 4 }}>
              两条曲线共用同一时间尺度。差别落在反光发生的位置：EP-011 反光段 3.0–4.7s（最低 0.319）落在非关键的接近段；
              EP-013 反光段 9.0–10.5s（最低 0.282）落在关键的抓取段——全程均值两者都 ≥0.80，旧规则下均判合格。
            </Text>
          </Card>

          {/* ============ Q2 为什么提案 ============ */}
          <Card id="q2" size="small" title="② 为什么提案？—— 3 条证据样本 + 条款覆盖对照" style={{ marginTop: 12 }}>
            <Table size="small" pagination={false} rowKey="episode_id" dataSource={evidence}
              columns={[
                { title: '样本', dataIndex: 'episode_id', width: 150 },
                { title: '全程均值', dataIndex: 'avg_tracking_quality', width: 100,
                  render: (v: number) => <span style={{ color: v >= 0.8 ? '#52c41a' : '#f5222d' }}>{v}（≥0.80 达标）</span> },
                { title: '反光段最低值', width: 130,
                  render: (_: any, r: Evidence) => {
                    const m = Math.min(...reflOf(r).map(s => s.min_quality));
                    return <span style={{ color: '#f5222d' }}>{m}（&lt;0.50 触发候选条款）</span>;
                  } },
                { title: '重叠任务段', width: 160,
                  render: (_: any, r: Evidence) => reflOf(r).map(s => (s.overlapping_task_segments || []).join('、')).join('；') },
                { title: '旧判定', dataIndex: 'old_verdict', width: 90, render: (v: string) => <Tag color={verdictColor(v)}>{v}</Tag> },
              ]} />
            <Row gutter={12} style={{ marginTop: 8 }}>
              <Col span={12}>
                <Card size="small" type="inner" title={<Space><Tag>现行 条款{evo.clauses.v1.id}</Tag><Text type="secondary" style={{ fontSize: 12 }}>无法覆盖该模式</Text></Space>}>
                  <Paragraph style={{ fontSize: 12, marginBottom: 4 }}>{evo.clauses.v1.text}</Paragraph>
                  <Text type="secondary" style={{ fontSize: 12 }}>{evo.clauses.v1.coverage}</Text>
                </Card>
              </Col>
              <Col span={12}>
                <Card size="small" type="inner" title={<Space><Tag color="orange">候选 条款{evo.clauses.v2.id}</Tag><Text type="secondary" style={{ fontSize: 12 }}>提案 {prop.proposal_id}</Text></Space>}>
                  <Paragraph style={{ fontSize: 12, marginBottom: 4 }}>{evo.clauses.v2.text}</Paragraph>
                  <Text type="secondary" style={{ fontSize: 12 }}>{evo.clauses.v2.coverage}</Text>
                </Card>
              </Col>
            </Row>
            <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 6 }}>
              提案依据（{prop.proposed_by}，{prop.proposed_at}）：{prop.pattern_basis}
            </Text>
          </Card>

          {/* ============ Q3 谁批准生效 ============ */}
          <Card id="q3" size="small" title="③ 谁批准生效？—— 三角色评审意见 + 质检主管决议" style={{ marginTop: 12 }}
            extra={<Text type="secondary" style={{ fontSize: 12 }}>{evo.protocol}</Text>}>
            <Row gutter={12}>
              {evo.memos.map(m => (
                <Col span={8} key={m.role}>
                  <Card size="small" type="inner" title={<Space><Text strong style={{ fontSize: 12 }}>{m.role}</Text>
                    <Tag color={m.stance === '支持' ? 'green' : 'blue'}>{m.stance}</Tag></Space>}>
                    <ul style={{ margin: '4px 0', paddingLeft: 18, fontSize: 12 }}>
                      {m.key_points.map((k, i) => <li key={i}>{k}</li>)}
                    </ul>
                    <Descriptions size="small" column={1} style={{ fontSize: 12 }}>
                      <Descriptions.Item label="证据基础">{m.evidence_basis}</Descriptions.Item>
                      <Descriptions.Item label={<span style={{ color: '#cf1322' }}>风险</span>}>{m.risk}</Descriptions.Item>
                      <Descriptions.Item label="验收建议">{m.acceptance_suggestion}</Descriptions.Item>
                      <Descriptions.Item label="反转条件">{m.reversal_condition}</Descriptions.Item>
                    </Descriptions>
                  </Card>
                </Col>
              ))}
            </Row>
            <Alert style={{ marginTop: 8 }} type="warning" showIcon
              message={<Text style={{ fontSize: 12 }}>评审分歧点：阈值 0.50 是否偏严（算法工程师建议试运行一个月校准）· 是否给采集端过渡期（采集组长建议一周）· 历史样本是否全量复检（数据质量工程师建议复检，采集组长建议只标记不复检）——由质检主管综合裁决。</Text>} />
            {/* 主管回执 */}
            <Card size="small" type="inner" style={{ marginTop: 8 }}
              title={<Space><Tag color={isConfirmed ? 'green' : 'orange'}>{isConfirmed ? '主管回执（已生效）' : '主管回执（决议回放）'}</Tag>
                {revision && <Tag color="purple">{revision.revision_id}</Tag>}</Space>}>
              {evolvedProp ? (
                <Descriptions size="small" column={2} style={{ fontSize: 12 }}>
                  <Descriptions.Item label="批准人">{evolvedProp.reviewed_by}（质检主管）</Descriptions.Item>
                  <Descriptions.Item label="批准时间">{evolvedProp.reviewed_at}</Descriptions.Item>
                  <Descriptions.Item label="生效修订">{revision?.revision_id} · 条款{revision?.clause} · 规范{revision?.spec_version} · 生效 {revision?.effective_at}</Descriptions.Item>
                  <Descriptions.Item label="并入缺陷类型">{prop.suggested_id} {prop.name}</Descriptions.Item>
                  <Descriptions.Item label="决议原文" span={2}>{evolvedProp.review_comment}</Descriptions.Item>
                </Descriptions>
              ) : <Text type="secondary">提案尚待人工确认，无回执。</Text>}
              <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 4 }}>
                回执只采录实际批准事项；未被写入决议的角色建议（如全量复检、过渡期）继续保留为评审意见。
              </Text>
            </Card>
          </Card>

          {/* ============ Q4 是否按新规执行 ============ */}
          <Card id="q4" size="small" title="④ 是否按新规执行？—— 旧判定 / 决议预期 / 实际重判 / 验收" style={{ marginTop: 12 }}>
            <Table size="small" pagination={false} rowKey="episode_id" dataSource={evidence}
              columns={[
                { title: '样本', dataIndex: 'episode_id', width: 150,
                  render: (v: string) => <a href="#q1">{v} <RightOutlined style={{ fontSize: 10 }} /></a> },
                { title: '旧判定（V1 台账）', dataIndex: 'old_verdict', width: 110, render: (v: string) => <Tag color={verdictColor(v)}>{v}</Tag> },
                { title: '决议预期（V2 重算）', width: 130,
                  render: (_: any, r: Evidence) => <Tag color={verdictColor(r.v2_expected.verdict)}>{r.v2_expected.verdict}</Tag> },
                { title: '实际重判', width: 110,
                  render: (_: any, r: Evidence) => r.recheck
                    ? <Tag color={verdictColor(r.recheck.new_verdict)}>{r.recheck.new_verdict}</Tag>
                    : <Tag color="default">待复检</Tag> },
                { title: '处置', width: 200,
                  render: (_: any, r: Evidence) => r.recheck?.disposition || r.v2_expected.disposition },
                { title: '验收', width: 110,
                  render: (_: any, r: Evidence) => {
                    if (!r.recheck) return <Tag>待复检</Tag>;
                    const ok = r.recheck.new_verdict === r.v2_expected.verdict;
                    return ok ? <Tag color="green">验收通过</Tag> : <Tag color="red">与预期不符</Tag>;
                  } },
              ]} />
            {evo.control && (
              <Alert style={{ marginTop: 8 }} type="success" showIcon
                message={<Text style={{ fontSize: 12 }}>变更边界对照：{evo.control.episode_id}（{evo.control.task_type}）未命中反光条件，
                  旧规则判定【{evo.control.v1_verdict}】、新规则判定【{evo.control.v2_verdict}】保持一致——规则变更只影响命中的模式。</Text>} />
            )}
            <Card size="small" type="inner" style={{ marginTop: 8 }} title={<Text style={{ fontSize: 12 }}>决议验收断言（机器可校验）</Text>}>
              <ul style={{ margin: '2px 0', paddingLeft: 18, fontSize: 12 }}>
                {evo.acceptance.assertions.map((a, i) => <li key={i}>{a}</li>)}
              </ul>
              <Text type="secondary" style={{ fontSize: 12 }}>核验方式：{evo.acceptance.verification}。EP-011/013 已复检且与断言一致；EP-012 待复检（如实展示）。</Text>
            </Card>
          </Card>
        </Col>

        {/* 侧栏锚点导航 */}
        <Col span={5}>
          <Card size="small" style={{ position: 'sticky', top: 12 }}>
            <Anchor items={anchorItems} offsetTop={80} />
            <Descriptions size="small" column={1} style={{ marginTop: 8, fontSize: 12 }}>
              <Descriptions.Item label="证据样本">{(evo.evidence_facts.affected_episodes || []).length} 条</Descriptions.Item>
              <Descriptions.Item label="关键段命中">{(evo.evidence_facts.critical_segment_hits || []).join('、') || '无'}</Descriptions.Item>
              <Descriptions.Item label="最低反光质量">{evo.evidence_facts.worst_reflection_quality}</Descriptions.Item>
            </Descriptions>
          </Card>
        </Col>
      </Row>
    </div>
  );
};

export default EvolutionDetail;
