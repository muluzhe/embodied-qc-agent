import React from 'react';
import { Button, Card, Space, Tag, Typography } from 'antd';
import { ArrowRightOutlined, LinkOutlined } from '@ant-design/icons';

const { Title, Text } = Typography;

/**
 * 质检演示中心 —— 平台内的「质检决策与规则演进」入口卡。
 *
 * 只呈现最近一次规则变化：缺陷名称、来自记录的状态、一句业务结果，
 * 点击直达独立演进详情页（/demo.html?proposal=PROP-2026-001，深链接可复制、刷新保持同一案例）。
 * 详细演示在独立展示页（单文件 HTML，脱离平台 React 应用）。
 */
const DemoCenter: React.FC = () => {
  const detailUrl = `${window.location.origin}/demo.html?proposal=PROP-2026-001`;
  const openDetail = () => window.open(detailUrl, '_blank');
  const copyLink = () => {
    navigator.clipboard?.writeText(detailUrl);
  };

  return (
    <div style={{ padding: 4, maxWidth: 980 }}>
      <Title level={4} style={{ marginBottom: 4 }}>质检决策与规则演进</Title>
      <Text type="secondary">
        人形机器人遥操作示教数据入库前的质检与补采决策 · 智能体运行底座：华为 ModelEngine Nexent
      </Text>

      <Card size="small" style={{ marginTop: 16 }}
        title={<Space><Tag color="purple">最近一次规则变化</Tag></Space>}
        extra={
          <Space>
            <Button size="small" type="text" icon={<LinkOutlined />} onClick={copyLink}>复制详情地址</Button>
            <Button size="small" type="primary" onClick={openDetail}>查看智能体演进详情<ArrowRightOutlined /></Button>
          </Space>
        }>
        <Space direction="vertical" size={6} style={{ width: '100%' }}>
          <Space size={12} wrap>
            <Text strong>反光跟踪丢失（DT-05 / 条款 3.5）</Text>
            <Tag color="green">已生效</Tag>
            <Tag>PROP-2026-001 · REV-2026-001</Tag>
          </Space>
          <Text style={{ fontSize: 13 }}>
            3 条示教中发现反光片段跟踪质量骤降而全程均值达标；新增条款区分局部补采与整条重采——
            非关键段反光判需补采（EP-011），关键段反光判不合格整条重采（EP-013）。
          </Text>
          <Text type="secondary" style={{ fontSize: 12 }}>
            详情页按六步组织：智能体质检 → 发现异常 → 提案评审 → 人工决策 → 规则生效 → 重判验收，
            每步可下钻至证据时间窗、主管回执与复检记录。
          </Text>
          <Space size={16} style={{ marginTop: 4 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>在线（实时运行）：<a onClick={openDetail}>{detailUrl}</a></Text>
            <Text type="secondary" style={{ fontSize: 12 }}>
              公网（快照回放）：
              <a href="https://muluzhe.github.io/embodied-qc-agent/" target="_blank" rel="noreferrer">
                muluzhe.github.io/embodied-qc-agent
              </a>
            </Text>
          </Space>
        </Space>
      </Card>
    </div>
  );
};

export default DemoCenter;
