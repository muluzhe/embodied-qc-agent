import React from 'react';
import { Card, Typography, Space, Tag, Alert } from 'antd';

const { Title, Paragraph, Text } = Typography;

/**
 * 示教数据质检决策助手（Nexent 可进化决策智能体入口）
 *
 * 将华为 ModelEngine Nexent 平台上的"示教数据质检决策助手"（agent_id=3）
 * 嵌入 ops-platform，作为数据采集工厂的统一质检入口。
 * 底层链路：Nexent Agent → ops-platform MCP 网关(:8765) → 示教episode数据/缺陷本体。
 */
const NEXENT_URL = (import.meta as any).env?.VITE_NEXENT_URL || 'http://localhost:3000';
const AGENT_ID = '3';
const AGENT_CHAT_URL = `${NEXENT_URL}/zh/newchat?agent_id=${AGENT_ID}`;

const AgentAssistant: React.FC = () => {
  return (
    <div style={{ padding: 0, height: '100%' }}>
      <Card
        style={{ marginBottom: 12 }}
        size="small"
      >
        <Space direction="vertical" size={4} style={{ width: '100%' }}>
          <Title level={4} style={{ margin: 0 }}>
            示教数据质检决策助手
            <Tag color="blue" style={{ marginLeft: 8 }}>可进化决策智能体</Tag>
            <Tag color="green">基于 ModelEngine Nexent</Tag>
          </Title>
          <Paragraph type="secondary" style={{ marginBottom: 0 }}>
            面向人形机器人遥操作示教数据采集工厂的质检决策助手：对示教 episode 做
            轨迹/视觉多模态指标核验，依据《示教数据采集与质检规范》输出可追溯判定
            （合格 / 需补采 / 不合格）；发现新缺陷模式时走本体提案流程，经质检主管
            人工确认后并入缺陷本体，判定规则随之持续进化。
          </Paragraph>
          <Text type="secondary" style={{ fontSize: 12 }}>
            决策链路：Nexent 智能体 → MCP 网关（本平台 :8765，8 个质检工具）→ episode
            数据与缺陷本体；知识来源：质检规范知识库 embodied-qc-kb。
          </Text>
          <Text type="secondary" style={{ fontSize: 12 }}>
            演示话术：①「请对 EP-011 进行质检判定」 ②「我是质检主管，确认提案
            PROP-2026-001」 ③「按新本体重新判定 EP-011」
          </Text>
        </Space>
      </Card>
      <Card bodyStyle={{ padding: 0 }} style={{ height: 'calc(100vh - 260px)', overflow: 'hidden' }}>
        <iframe
          src={AGENT_CHAT_URL}
          title="示教数据质检决策助手"
          style={{ width: '100%', height: '100%', border: 'none' }}
          allow="clipboard-write"
        />
      </Card>
      <Alert
        style={{ marginTop: 8 }}
        type="info"
        showIcon
        message={
          <Text type="secondary" style={{ fontSize: 12 }}>
            若下方未加载出对话界面，请确认 Nexent 服务（端口 3000）已启动，或
            <a href={AGENT_CHAT_URL} target="_blank" rel="noreferrer"> 在新窗口打开 </a>
            质检助手。
          </Text>
        }
      />
    </div>
  );
};

export default AgentAssistant;
