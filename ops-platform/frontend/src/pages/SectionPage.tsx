import React from 'react';
import { Card, Col, Row, Typography, Tabs, Empty, Tag, Space } from 'antd';
import { useNavigate } from 'react-router-dom';

const { Title, Text } = Typography;

export interface SectionOption {
  key: string;
  title: string;
  description: string;
  icon: React.ReactNode;
  path: string;
}

export interface SectionTab {
  key: string;
  label: string;
  options: SectionOption[];
  placeholder?: boolean;
}

const SectionPage: React.FC<{ title: string; subtitle?: string; options?: SectionOption[]; tabs?: SectionTab[] }> = ({ title, subtitle, options, tabs }) => {
  const navigate = useNavigate();

  const renderOptions = (opts: SectionOption[]) => (
    <Row gutter={[20, 20]}>
      {opts.map((opt) => (
        <Col key={opt.key} xs={24} sm={12} md={8} lg={6}>
          <Card
            hoverable
            onClick={() => navigate(opt.path)}
            style={{
              textAlign: 'center',
              height: '100%',
              minHeight: 160,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
              transition: 'all 0.3s',
            }}
            styles={{ body: { padding: '28px 16px' } }}
          >
            <div style={{ fontSize: 40, marginBottom: 16, color: '#00d4ff' }}>
              {opt.icon}
            </div>
            <Title level={5} style={{ marginBottom: 6 }}>{opt.title}</Title>
            <Text type="secondary" style={{ fontSize: 13 }}>{opt.description}</Text>
          </Card>
        </Col>
      ))}
    </Row>
  );

  return (
    <div>
      <div style={{ marginBottom: 24 }}>
        <Title level={3} style={{ marginBottom: 4 }}>{title}</Title>
        {subtitle && <Text type="secondary">{subtitle}</Text>}
      </div>
      {tabs ? (
        <Tabs
          defaultActiveKey={tabs[0]?.key}
          items={tabs.map((t) => ({
            key: t.key,
            label: <Space>{t.label}{t.placeholder && <Tag color="default">敬请期待</Tag>}</Space>,
            children: t.placeholder ? (
              <Card style={{ textAlign: 'center', padding: '60px 0' }}>
                <Empty description={`${t.label}功能敬请期待`} />
              </Card>
            ) : renderOptions(t.options),
          }))}
        />
      ) : (
        renderOptions(options || [])
      )}
    </div>
  );
};

export default SectionPage;
