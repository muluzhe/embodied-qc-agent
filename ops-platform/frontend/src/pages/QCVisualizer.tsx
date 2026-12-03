import React, { useEffect, useMemo, useState } from 'react';
import { Button, Card, Col, Row, Statistic, Select, Tag, Typography, Space, Table } from 'antd';
import { RightOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import client from '../api/client';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip as RTooltip, Legend,
  ReferenceLine, ReferenceArea, ResponsiveContainer,
} from 'recharts';

const { Title, Text } = Typography;

/** 缺陷类型状态颜色 */
const statusColor = (s?: string) =>
  s === 'confirmed' ? '#52c41a' : s === 'pending' ? '#faad14' : '#d9d9d9';

interface EpisodeSummary {
  episode_id: string; task_type?: string; operator?: string; duration_s?: number;
  avg_jerk?: number; peak_velocity?: number; avg_quality?: number; min_quality?: number;
  task_complete?: boolean;
}
interface DefectType { id: string; name: string; clause?: string; status?: string; definition?: string; }
interface Proposal {
  proposal_id: string; name: string; status: string; suggested_id?: string;
  suggested_clause?: string; definition?: string; evidence_episodes?: string[];
  reviewed_by?: string; reviewed_at?: string;
}
interface Ontology {
  version?: string; updated_at?: string; entity_types?: { id: string; name: string }[];
  relation_types?: { id: string; name: string }[]; defect_types?: DefectType[]; proposals?: Proposal[];
}
interface EpisodeDetail {
  episode_id: string; task_type?: string; segments?: { name: string; t_start: number; t_end: number; critical: boolean }[];
  motion?: any; vision?: any; task_result?: any; series?: any[];
}

const QCVisualizer: React.FC = () => {
  const navigate = useNavigate();
  const [overview, setOverview] = useState<{ ontology?: Ontology; episodes?: EpisodeSummary[]; stats?: any }>({});
  const [eid, setEid] = useState<string>('EP-20261201-011');
  const [detail, setDetail] = useState<EpisodeDetail | null>(null);

  useEffect(() => {
    client.get('/qc/overview').then(r => setOverview(r.data)).catch(() => {});
  }, []);
  useEffect(() => {
    client.get(`/qc/episode/${encodeURIComponent(eid)}`).then(r => !r.data.error && setDetail(r.data)).catch(() => {});
  }, [eid]);

  const onto = overview.ontology;
  const stats = overview.stats || {};
  const episodes = overview.episodes || [];
  const defects = onto?.defect_types || [];
  const proposals = onto?.proposals || [];
  const pending = proposals.filter(p => p.status === 'pending');

  /** 本体图谱：中心 Episode 节点 + 实体环绕 + 缺陷类型状态节点 */
  const graphNodes = useMemo(() => {
    const entities = onto?.entity_types || [];
    const R = 150, cx = 260, cy = 170;
    return entities.map((e, i) => {
      const angle = (2 * Math.PI * i) / Math.max(entities.length, 1) - Math.PI / 2;
      return { ...e, x: cx + R * Math.cos(angle), y: cy + R * Math.sin(angle) };
    });
  }, [onto]);

  const criticalSegs = (detail?.segments || []).filter(s => s.critical);

  return (
    <div style={{ padding: 4 }}>
      <Title level={4} style={{ marginBottom: 4 }}>示教数据质检决策 · 可视化大屏</Title>
      <Text type="secondary">
        可进化缺陷本体 · 多模态episode数据 · 决策链证据（数据源：embodied-qc，智能体：Nexent 示教数据质检决策助手）
      </Text>

      {/* 规则演进入口卡：只呈现最近一次变化，一次点击直达证据链 */}
      {(proposals.length > 0) && (
        <Card size="small" style={{ marginTop: 12 }}
          title={<Space><Tag color="purple">质检决策与规则演进</Tag>
            <Text type="secondary" style={{ fontSize: 12, fontWeight: 'normal' }}>最近一次规则变化</Text></Space>}
          extra={<Button size="small" type="primary" ghost onClick={() => navigate('/evolution-detail')}>
            查看演进详情 <RightOutlined /></Button>}>
          <Space size={16} wrap>
            <Text strong>{proposals[0].name}（{proposals[0].suggested_id} / 条款{proposals[0].suggested_clause}）</Text>
            <Tag color={proposals[0].status === 'confirmed' ? 'green' : 'orange'}>
              {proposals[0].status === 'confirmed' ? '已生效' : '待质检主管确认'}
            </Tag>
            <Text type="secondary" style={{ fontSize: 12 }}>
              3 条示教中发现反光片段跟踪质量骤降；新增条款区分局部补采与整条重采
            </Text>
          </Space>
        </Card>
      )}

      {/* 统计卡片 */}
      <Row gutter={12} style={{ marginTop: 12 }}>
        {[
          { title: '示教 Episode', value: stats.episode_count, suffix: '条' },
          { title: '已确认缺陷类型', value: stats.defect_types, suffix: '种' },
          { title: '待确认提案', value: stats.pending_proposals, suffix: '项' },
          { title: '本体版本', value: stats.version, suffix: '' },
        ].map(s => (
          <Col span={6} key={s.title}>
            <Card size="small"><Statistic title={s.title} value={s.value ?? '-'} suffix={s.suffix} /></Card>
          </Col>
        ))}
      </Row>

      <Row gutter={12} style={{ marginTop: 12 }}>
        {/* 本体图谱 */}
        <Col span={12}>
          <Card size="small" title="缺陷本体图谱（可进化）" extra={<Text type="secondary" style={{ fontSize: 12 }}>绿=已确认 橙=待人工确认</Text>}>
            <svg viewBox="0 0 520 340" style={{ width: '100%', height: 260 }}>
              {/* 实体节点环绕中心 */}
              {graphNodes.map(n => (
                <g key={n.id}>
                  <line x1={260} y1={170} x2={n.x} y2={n.y} stroke="#d9d9d9" strokeWidth={1} />
                  <circle cx={n.x} cy={n.y} r={7} fill="#1677ff" opacity={0.75} />
                  <text x={n.x} y={n.y - 11} textAnchor="middle" fontSize={10} fill="#555">{n.name}</text>
                </g>
              ))}
              <circle cx={260} cy={170} r={26} fill="#1677ff" />
              <text x={260} y={174} textAnchor="middle" fontSize={11} fill="#fff">Episode</text>
              {/* 缺陷类型节点（右侧列） */}
              {defects.map((d, i) => (
                <g key={d.id}>
                  <rect x={400} y={30 + i * 44} width={110} height={32} rx={6}
                    fill={statusColor(d.status)} opacity={0.85} />
                  <text x={455} y={44 + i * 44} textAnchor="middle" fontSize={11} fill="#fff">{d.id} {d.name}</text>
                  <text x={455} y={57 + i * 44} textAnchor="middle" fontSize={9} fill="#fff">{d.clause || ''}</text>
                  <line x1={286} y1={170} x2={400} y2={46 + i * 44} stroke={statusColor(d.status)} strokeWidth={1.2} strokeDasharray={d.status === 'confirmed' ? undefined : '4 3'} />
                </g>
              ))}
              {/* pending 提案（虚线闪烁框） */}
              {pending.map((p, i) => (
                <g key={p.proposal_id}>
                  <rect x={30} y={290 + i * 22} width={330} height={18} rx={4} fill="#fff7e6" stroke="#faad14" strokeDasharray="4 3" />
                  <text x={40} y={303 + i * 22} fontSize={10} fill="#ad6800">
                    提案 {p.proposal_id}：{p.name}（{p.suggested_id} / 条款{p.suggested_clause}）待质检主管确认
                  </text>
                </g>
              ))}
            </svg>
            {proposals.filter(p => p.status === 'confirmed').map(p => (
              <div key={p.proposal_id} style={{ marginTop: 4 }}>
                <Tag color="green">已确认</Tag>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {p.proposal_id} {p.name} — 由 {p.reviewed_by} 于 {p.reviewed_at} 并入本体
                </Text>
              </div>
            ))}
          </Card>
        </Col>

        {/* episode 曲线 */}
        <Col span={12}>
          <Card size="small" title="Episode 多模态数据"
            extra={
              <Select size="small" style={{ width: 200 }} value={eid}
                onChange={setEid}
                options={episodes.map(e => ({ value: e.episode_id, label: `${e.episode_id}（${e.task_type}）` }))} />
            }>
            {detail && (
              <>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  关节轨迹（°，代表关节 J0/J3/J7/J13）· 关键段：{criticalSegs.map(s => `${s.name}(${s.t_start}-${s.t_end}s)`).join('、') || '无'}
                </Text>
                <ResponsiveContainer width="100%" height={140}>
                  <LineChart data={detail.series} margin={{ top: 8, right: 12, bottom: 0, left: -14 }}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="t" tick={{ fontSize: 10 }} unit="s" />
                    <YAxis tick={{ fontSize: 10 }} domain={[-60, 60]} />
                    <RTooltip contentStyle={{ fontSize: 11 }} />
                    <Legend wrapperStyle={{ fontSize: 10 }} />
                    {criticalSegs.map((s, i) => (
                      <ReferenceArea key={i} x1={s.t_start} x2={s.t_end} fill="#1677ff" fillOpacity={0.06} />
                    ))}
                    {['j0', 'j3', 'j7', 'j13'].map((k, i) => (
                      <Line key={k} type="monotone" dataKey={k} dot={false} strokeWidth={1.4}
                        stroke={['#1677ff', '#722ed1', '#13c2c2', '#fa8c16'][i]} />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  手部视觉跟踪质量流（阈值：均值≥0.80，反光段≥0.50 提案）
                </Text>
                <ResponsiveContainer width="100%" height={120}>
                  <LineChart data={detail.series} margin={{ top: 8, right: 12, bottom: 0, left: -14 }}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="t" tick={{ fontSize: 10 }} unit="s" />
                    <YAxis tick={{ fontSize: 10 }} domain={[0, 1]} />
                    <RTooltip contentStyle={{ fontSize: 11 }} />
                    <ReferenceLine y={0.80} stroke="#52c41a" strokeDasharray="4 3" label={{ value: '均值阈值0.80', fontSize: 9, fill: '#52c41a', position: 'insideTopRight' }} />
                    <ReferenceLine y={0.50} stroke="#faad14" strokeDasharray="4 3" label={{ value: '反光段阈值0.50(提案)', fontSize: 9, fill: '#faad14', position: 'insideBottomRight' }} />
                    {criticalSegs.map((s, i) => (
                      <ReferenceArea key={i} x1={s.t_start} x2={s.t_end} fill="#1677ff" fillOpacity={0.06} />
                    ))}
                    <Line type="monotone" dataKey="q" dot={false} stroke="#eb2f96" strokeWidth={1.6} />
                  </LineChart>
                </ResponsiveContainer>
              </>
            )}
          </Card>
        </Col>
      </Row>

      {/* 判定对比 */}
      <Card size="small" title="可进化演示：同一数据，本体演化前后判定对比" style={{ marginTop: 12 }}>
        <Row gutter={12}>
          {[
            { ep: 'EP-20261201-011', desc: '反光段在非关键段（接近段3.0-4.7s，最低质量0.319）', v1: '合格', v2: '需补采（局部补采换哑光工装）', v1c: 'green', v2c: 'orange' },
            { ep: 'EP-20261201-013', desc: '反光段在抓取关键段（9.0-10.5s，最低质量0.282）', v1: '合格', v2: '不合格（依据4.3关键段保护整条重采）', v1c: 'green', v2c: 'red' },
          ].map(c => (
            <Col span={12} key={c.ep}>
              <Card size="small" type="inner">
                <Space direction="vertical" size={2} style={{ width: '100%' }}>
                  <Text strong>{c.ep}</Text>
                  <Text type="secondary" style={{ fontSize: 12 }}>{c.desc}</Text>
                  <Space size={8} style={{ marginTop: 4 }}>
                    <Tag color={c.v1c}>演化前（4种缺陷类型）：{c.v1}</Tag>
                    <Tag color={c.v2c}>演化后（DT-05并入，5种）：{c.v2}</Tag>
                  </Space>
                </Space>
              </Card>
            </Col>
          ))}
        </Row>
        <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 8 }}>
          演进路径：发现新缺陷模式 → 三角色评审会议（独立Memo）→ 分歧地图 → 质检主管人工决策 → DT-05并入本体 → 决议验收（判定与断言预期一致）
        </Text>
      </Card>

      {/* episode 台账 */}
      <Card size="small" title="Episode 质检台账" style={{ marginTop: 12 }}>
        <Table size="small" pagination={{ pageSize: 8 }} dataSource={episodes} rowKey="episode_id"
          columns={[
            { title: 'Episode', dataIndex: 'episode_id', width: 150 },
            { title: '任务', dataIndex: 'task_type' },
            { title: '采集员', dataIndex: 'operator', width: 90 },
            { title: 'jerk', dataIndex: 'avg_jerk', width: 80, render: v => <span style={{ color: v > 0.6 ? '#f5222d' : undefined }}>{v}</span> },
            { title: '峰值°/s', dataIndex: 'peak_velocity', width: 90, render: v => <span style={{ color: v > 120 ? '#f5222d' : undefined }}>{v}</span> },
            { title: '均值质量', dataIndex: 'avg_quality', width: 90, render: v => <span style={{ color: v < 0.8 ? '#f5222d' : undefined }}>{v}</span> },
            { title: '最低质量', dataIndex: 'min_quality', width: 90, render: v => <span style={{ color: v < 0.5 ? '#faad14' : undefined }}>{v}</span> },
            { title: '任务完成', dataIndex: 'task_complete', width: 90, render: v => <Tag color={v ? 'green' : 'red'}>{v ? '成功' : '失败'}</Tag> },
          ]} />
      </Card>
    </div>
  );
};

export default QCVisualizer;
