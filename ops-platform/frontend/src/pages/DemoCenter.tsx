import React from 'react';
import { Button, Card, Col, Row, Space, Tag, Typography } from 'antd';
import { ExportOutlined, PlayCircleOutlined, RobotOutlined, LineChartOutlined, AuditOutlined, DownloadOutlined } from '@ant-design/icons';

const { Title, Text, Paragraph } = Typography;

/**
 * 质检演示中心 —— 平台内只保留的介绍展现窗口。
 *
 * 详细演示在「独立演示页」（/demo.html，单文件 HTML，脱离平台 React 应用）：
 * 流水线六步互动（智能体质检 → 发现异常 → 评审会议 → 人工决策 → 规则生效 → 重判验收）。
 */
const DemoCenter: React.FC = () => {
  const openDemo = () => window.open('/demo.html', '_blank');
  const openOffline = () => window.open('/demo-offline.html', '_blank');
  const downloadOffline = () => {
    const a = document.createElement('a');
    a.href = '/demo-offline.html';
    a.download = '质检智能体演示-离线版.html';
    document.body.appendChild(a); a.click(); a.remove();
  };

  return (
    <div style={{ padding: 4, maxWidth: 1100 }}>
      <Title level={4} style={{ marginBottom: 4 }}>质检演示中心</Title>
      <Text type="secondary">
        人形机器人示教数据采集质检 · 可进化决策智能体（基于华为 ModelEngine Nexent，第十一届华为ICT大赛创新赛赛题3作品）
      </Text>

      <Card size="small" style={{ marginTop: 16 }}>
        <Space direction="vertical" size={6} style={{ width: '100%' }}>
          <Title level={5} style={{ margin: 0 }}>作品一句话</Title>
          <Paragraph style={{ marginBottom: 0 }}>
            示教 episode 质检判定（轨迹/视觉多模态核验 → 可追溯判定），发现新缺陷模式后经
            <b>三角色评审会议 → 质检主管人工决策 → 缺陷本体进化 → 决议验收</b>闭环，
            <b>同一数据、同一智能体，判定与处置随规则进化而改变</b>。
          </Paragraph>
        </Space>
      </Card>

      <Row gutter={12} style={{ marginTop: 12 }}>
        {[
          { icon: <RobotOutlined />, t: '智能体质检', d: 'Nexent 平台对话完成四步闭环，MCP 工具从原始流重算指标，知识库检索规范原文' },
          { icon: <LineChartOutlined />, t: '数据证据', d: '30 条示教 episode，双样本时间轴对比反光区间与关键任务段' },
          { icon: <AuditOutlined />, t: '演进证据链', d: '三角色评审意见、主管回执、修订标识、复检验收，从结论反查到原始时间窗' },
        ].map(x => (
          <Col span={8} key={x.t}>
            <Card size="small" style={{ height: '100%' }}>
              <Space direction="vertical" size={4}>
                <Space size={8}><span style={{ fontSize: 18, color: '#1677ff' }}>{x.icon}</span><Text strong>{x.t}</Text></Space>
                <Text type="secondary" style={{ fontSize: 12 }}>{x.d}</Text>
              </Space>
            </Card>
          </Col>
        ))}
      </Row>

      <Card size="small" style={{ marginTop: 12 }}>
        <Space direction="vertical" size={4} style={{ width: '100%' }}>
          <Space size={12} wrap>
            <Tag color="blue">流水线六步互动</Tag>
            <Tag color="green">数据实时来自 ops-platform API</Tag>
            <Tag color="purple">单文件独立页面 · 可单独部署</Tag>
          </Space>
          <Paragraph type="secondary" style={{ marginBottom: 8, fontSize: 13 }}>
            独立演示页按流水线组织：智能体质检 → 发现异常 → 评审会议 → 人工决策 → 规则生效 → 重判验收。
            点击节点切换每一步的证据，上一步/下一步顺序演示。
          </Paragraph>
          <Space size={10} wrap>
            <Button type="primary" size="large" icon={<PlayCircleOutlined />} onClick={openDemo}>
              打开独立演示页<ExportOutlined />
            </Button>
            <Button size="large" icon={<DownloadOutlined />} onClick={openOffline}>
              离线快照版（任何环境可看）
            </Button>
            <Button size="large" type="text" icon={<DownloadOutlined />} onClick={downloadOffline}>
              下载离线版
            </Button>
          </Space>
          <Text type="secondary" style={{ fontSize: 12 }}>
            在线版：{window.location.origin}/demo.html（需 Nexent :3000 与 ops-platform :8001 已启动）·
            离线版：{window.location.origin}/demo-offline.html（数据内嵌，双击即用，无需任何服务）
          </Text>
        </Space>
      </Card>
    </div>
  );
};

export default DemoCenter;
