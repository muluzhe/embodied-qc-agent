import React, { useEffect, useState } from 'react';
import { Button, Card, Space, Tag, Typography } from 'antd';
import { ArrowRightOutlined, ExportOutlined, PlayCircleOutlined, RobotOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import client from '../api/client';

const { Title, Text, Paragraph } = Typography;

/**
 * 质检决策中心 —— 平台内的介绍窗口 + 功能页面入口。
 *
 * 功能页面：/qc-evolution「进化质检台」（左侧目录切换六步，真实数据 + Nexent 运行底座）
 * 独立演示：/demo.html（可脱离平台直接演示）
 */
const DemoCenter: React.FC = () => {
  const navigate = useNavigate();
  const [runtime, setRuntime] = useState<any>(null);

  useEffect(() => {
    client.get('/qc/runtime').then((r) => setRuntime(r.data)).catch(() => setRuntime(null));
  }, []);

  const nexentOnline = !!runtime?.nexent?.online;

  return (
    <div style={{ maxWidth: 1040 }}>
      <Space direction="vertical" size={2}>
        <Title level={4} style={{ marginBottom: 0 }}>质检决策中心</Title>
        <Text type="secondary">
          面向人形机器人遥操作示教数据的可进化质检决策助手 · 智能体运行底座：华为 ModelEngine Nexent
        </Text>
      </Space>

      {/* 主入口：进化质检台 */}
      <Card
        style={{ marginTop: 16, borderColor: 'rgba(8,145,178,.35)', background: 'linear-gradient(135deg, rgba(8,145,178,.05), rgba(5,150,105,.04))' }}
        styles={{ body: { padding: 20 } }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center' }}>
          <div style={{ flex: 1, minWidth: 280 }}>
            <Space size={8} wrap>
              <Tag color="cyan" style={{ marginRight: 0 }}>功能页面</Tag>
              <span style={{ fontSize: 16, fontWeight: 700 }}>进化质检台</span>
              <Tag color={nexentOnline ? 'green' : 'default'}>
                {nexentOnline ? 'Nexent Agent 在线' : 'Nexent 状态待检测'}
              </Tag>
            </Space>
            <Paragraph type="secondary" style={{ margin: '8px 0 0', fontSize: 12.5, lineHeight: 1.8 }}>
              左侧目录切换六步：智能体质检 → 发现异常 → 提案评审 → 人工决策 → 规则生效 → 重判验收。
              每一步展示"输入 / 处理 / 产出"，并直连 ops-platform 真实证据链与 Nexent 智能体（Agent #3）。
            </Paragraph>
            <Space size={16} style={{ marginTop: 10, fontSize: 12 }} wrap>
              <Text type="secondary"><RobotOutlined /> Agent #{runtime?.nexent?.agent_id ?? 3} · {runtime?.nexent?.model || 'DeepSeek-V4.1-Flash'}</Text>
              <Text type="secondary">MCP 工具 {runtime?.nexent?.tool_count ?? 9} 个 · 嵌入 {runtime?.nexent?.embedding || 'BGE-M3'}</Text>
            </Space>
          </div>
          <Button type="primary" size="large" icon={<PlayCircleOutlined />} onClick={() => navigate('/qc-evolution')}>
            进入进化质检台<ArrowRightOutlined />
          </Button>
        </div>
      </Card>

      {/* 辅助入口 */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12, marginTop: 12 }}>
        <Card size="small" title="进化质检台快捷入口" styles={{ body: { padding: 14 } }}>
          <Paragraph type="secondary" style={{ fontSize: 12, lineHeight: 1.8, marginBottom: 10 }}>
            六步进化流程与 Nexent 实时对话在同一页面：左侧目录切换步骤，也可直接打开对话工作区。
          </Paragraph>
          <Space wrap>
            <Button size="small" type="primary" onClick={() => navigate('/qc-evolution')}>
              打开全流程<ArrowRightOutlined />
            </Button>
            <Button size="small" onClick={() => navigate('/qc-evolution?step=7')}>
              Nexent 实时对话<ExportOutlined />
            </Button>
          </Space>
        </Card>

        <Card size="small" title="公网展示站" styles={{ body: { padding: 14 } }}>
          <Paragraph type="secondary" style={{ fontSize: 12, lineHeight: 1.8, marginBottom: 10 }}>
            深色工业科技风项目展示页（GitHub Pages），适合评审远程访问与投屏介绍。
          </Paragraph>
          <Button size="small" onClick={() => window.open('https://muluzhe.github.io/embodied-qc-agent/', '_blank')}>
            打开展示站<ExportOutlined />
          </Button>
        </Card>
      </div>
    </div>
  );
};

export default DemoCenter;
