import React, { useEffect, useState } from 'react';
import { Button, Card, Space, Tag, Typography } from 'antd';
import { ArrowRightOutlined, ExportOutlined, PlayCircleOutlined, RobotOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import client from '../api/client';

const { Title, Text, Paragraph } = Typography;

/**
 * 质检决策中心 —— 平台内的简洁介绍页 + 独立功能页入口。
 *
 * 本页（/qc-demo）只做介绍，不承载具体操作；
 * 点击「进入进化质检台」打开独立全屏功能页 /qc-evolution（不嵌在平台框架内）。
 */
const DemoCenter: React.FC = () => {
  const navigate = useNavigate();
  const [runtime, setRuntime] = useState<any>(null);

  useEffect(() => {
    client.get('/qc/runtime').then((r) => setRuntime(r.data)).catch(() => setRuntime(null));
  }, []);

  const nexentOnline = !!runtime?.nexent?.online;

  return (
    <div style={{ maxWidth: 980 }}>
      <Space direction="vertical" size={2}>
        <Title level={4} style={{ marginBottom: 0 }}>质检决策中心</Title>
        <Text type="secondary">
          以华为 ModelEngine Nexent 为智能体运行底座，复用 ops-platform 的工具服务与可视化能力，
          构建面向人形机器人遥操作示教数据的可进化质检决策助手。
        </Text>
      </Space>

      <Card
        style={{ marginTop: 18, borderColor: 'rgba(8,145,178,.35)', background: 'linear-gradient(135deg, rgba(8,145,178,.05), rgba(5,150,105,.04))' }}
        styles={{ body: { padding: 22 } }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'center' }}>
          <div style={{ flex: 1, minWidth: 300 }}>
            <Space size={8} wrap>
              <Tag color="cyan" style={{ marginRight: 0 }}>独立功能页面</Tag>
              <span style={{ fontSize: 17, fontWeight: 700 }}>进化质检台</span>
              <Tag color={nexentOnline ? 'green' : 'default'}>
                {nexentOnline ? 'Nexent Agent 在线' : 'Nexent 状态待检测'}
              </Tag>
            </Space>
            <Paragraph type="secondary" style={{ margin: '10px 0 0', fontSize: 12.5, lineHeight: 1.9 }}>
              左侧目录依次切换：智能体质检 → 发现异常 → 提案评审 → 人工决策 → 规则生效 → 重判验收 →
              Nexent 智能体对话。每一步展示「输入 / 处理 / 产出」，证据与判定来自真实数据接口，
              对话直接调用 Nexent Agent，无需进入 Nexent 控制台。
            </Paragraph>
            <Space size={18} style={{ marginTop: 10, fontSize: 12 }} wrap>
              <Text type="secondary"><RobotOutlined /> Agent #{runtime?.nexent?.agent_id ?? 3} · {runtime?.nexent?.model || 'DeepSeek-V4.1-Flash'}</Text>
              <Text type="secondary">MCP 工具 {runtime?.nexent?.tool_count ?? 9} 个 · 嵌入 {runtime?.nexent?.embedding || 'BGE-M3'}</Text>
            </Space>
          </div>
          <Space direction="vertical" size={8}>
            <Button type="primary" size="large" icon={<PlayCircleOutlined />} onClick={() => navigate('/qc-evolution')}>
              进入进化质检台<ArrowRightOutlined />
            </Button>
            <Button size="small" icon={<ExportOutlined />} onClick={() => window.open('/qc-evolution', '_blank')}>
              新窗口打开独立页
            </Button>
          </Space>
        </div>
      </Card>

      <div style={{ marginTop: 12, fontSize: 12, color: '#8c8c8c', lineHeight: 1.9 }}>
        · 入口页与功能页相互独立：本页仅作介绍；点击按钮后进入全屏操作页面，不嵌套在平台侧边栏中。<br />
        · 功能页使用 ops-platform 账号登录（admin / 123456）；Nexent 控制台不是必须进入。
      </div>
    </div>
  );
};

export default DemoCenter;
