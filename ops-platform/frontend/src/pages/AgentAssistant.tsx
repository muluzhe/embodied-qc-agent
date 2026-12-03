import React from 'react';
import { Card, Typography, Space, Tag } from 'antd';

const { Title, Text } = Typography;

/**
 * 示教数据质检决策助手（Nexent 可进化决策智能体入口）
 *
 * 将华为 ModelEngine Nexent 平台上的"示教数据质检决策助手"（agent_id=3）
 * 嵌入 ops-platform，作为数据采集工厂的统一质检入口。
 * 底层链路：Nexent Agent → ops-platform MCP 网关(:8765) → 示教episode数据/缺陷本体。
 *
 * 布局：flex 自适应——外层撑满剩余视口（100vh - 顶部菜单64 - 内容边距48 - 返回按钮40），
 * 介绍卡固定高度，iframe 卡 flex:1 吃满剩余空间，聊天输入框始终完整可见。
 */
const NEXENT_URL = (import.meta as any).env?.VITE_NEXENT_URL || 'http://localhost:3000';
const AGENT_ID = '3';
const AGENT_CHAT_URL = `${NEXENT_URL}/zh/newchat?agent_id=${AGENT_ID}`;

const AgentAssistant: React.FC = () => {
  return (
    <div style={{ height: 'calc(100vh - 152px)', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <Card size="small" style={{ flexShrink: 0 }}>
        <Space direction="vertical" size={2} style={{ width: '100%' }}>
          <Title level={5} style={{ margin: 0 }}>
            示教数据质检决策助手
            <Tag color="blue" style={{ marginLeft: 8 }}>可进化决策智能体</Tag>
            <Tag color="green">基于 ModelEngine Nexent</Tag>
          </Title>
          <Text type="secondary" style={{ fontSize: 12 }}>
            轨迹/视觉多模态核验 → 可追溯判定（合格 / 需补采 / 不合格）；新缺陷模式经评审会议 + 主管人工确认后并入缺陷本体，判定规则持续进化。
          </Text>
          <Text type="secondary" style={{ fontSize: 12 }}>
            演示话术：①「请对 EP-011 进行质检判定」 ②「我是质检主管，确认提案 PROP-2026-001」 ③「按新本体重新判定 EP-011」
            <span style={{ marginLeft: 8 }}>
              若对话未加载（Nexent 未启动），可
              <a href={AGENT_CHAT_URL} target="_blank" rel="noreferrer">在新窗口打开</a>。
            </span>
          </Text>
        </Space>
      </Card>
      <Card
        bodyStyle={{ padding: 0, height: '100%', boxSizing: 'border-box' }}
        style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}
      >
        <iframe
          src={AGENT_CHAT_URL}
          title="示教数据质检决策助手"
          style={{ width: '100%', height: '100%', border: 'none', display: 'block' }}
          allow="clipboard-write"
        />
      </Card>
    </div>
  );
};

export default AgentAssistant;
