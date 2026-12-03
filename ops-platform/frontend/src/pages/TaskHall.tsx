import React, { useState } from 'react';
import { Button, Card, Col, Collapse, Empty, Form, Input, InputNumber, Modal, Row, Select, Space, Tabs, Tag, Typography, Tree, message } from 'antd';
import type { TreeDataNode } from 'antd';
import { MenuFoldOutlined, MenuUnfoldOutlined, TeamOutlined, PlusOutlined, ArrowLeftOutlined } from '@ant-design/icons';
import TaskBiz from './TaskBiz';

const { Title, Text } = Typography;

const treeDataMap: Record<string, { title: string; data: TreeDataNode[] }> = {
  subject: {
    title: '课题',
    data: [
      {
        key: 'edu',
        title: '教育课题',
        children: [
          { key: 'edu-skill', title: '技能培训' },
          {
            key: 'edu-major',
            title: '专业建设',
            children: [
              { key: 'edu-major-course', title: '课程开发' },
              { key: 'edu-major-cs', title: '计算机' },
              { key: 'edu-major-measure', title: '测控' },
              { key: 'edu-major-auto', title: '自动化' },
              { key: 'edu-major-ai', title: '人工智能' },
            ],
          },
        ],
      },
      { key: 'research', title: '科研课题' },
    ],
  },
  project: {
    title: '项目',
    data: [
      { key: 'proj-industry', title: '产业合作项目' },
      { key: 'proj-teaching', title: '教学实践项目' },
      { key: 'proj-research', title: '科研创新项目' },
      { key: 'proj-startup', title: '创新创业项目' },
    ],
  },
  contest: {
    title: '赛事',
    data: [
      { key: 'contest-subject', title: '学科竞赛' },
      { key: 'contest-vocational', title: '职业技能大赛' },
      { key: 'contest-startup', title: '创新创业大赛' },
      { key: 'contest-ai', title: 'AI/算法专项赛' },
    ],
  },
  community: {
    title: '社区',
    data: [
      { key: 'comm-task', title: '任务' },
      { key: 'comm-resource', title: '资源广场' },
      { key: 'comm-qa', title: '经验问答' },
      { key: 'comm-show', title: '成果展示' },
      { key: 'comm-coop', title: '校企对接' },
      { key: 'comm-mentor', title: '导师专家' },
    ],
  },
};

const placeholder = (text: string) => (
  <div style={{ textAlign: 'center', padding: 40 }}>
    <Empty description={<span><Tag color="blue">{text}</Tag><br /><br /><Text type="secondary">功能开发中，敬请期待</Text></span>} />
  </div>
);

const SubjectContent: React.FC = () => (
  <Tabs
    centered
    items={[
      {
        key: 'edu',
        label: '教育课题',
        children: (
          <Collapse
            defaultActiveKey={['skill', 'major']}
            style={{ marginTop: 8 }}
            items={[
              {
                key: 'skill',
                label: <Text strong>技能培训</Text>,
                children: placeholder('技能培训'),
              },
              {
                key: 'major',
                label: <Text strong>专业建设</Text>,
                children: (
                  <Row gutter={[12, 12]}>
                    {['课程开发', '计算机', '测控', '自动化', '人工智能'].map((m) => (
                      <Col key={m} xs={12} sm={8} md={6}>
                        <Card size="small" hoverable style={{ textAlign: 'center' }} bodyStyle={{ padding: '16px 8px' }}>
                          <Text>{m}</Text>
                        </Card>
                      </Col>
                    ))}
                  </Row>
                ),
              },
            ]}
          />
        ),
      },
      {
        key: 'research',
        label: '科研课题',
        children: placeholder('科研课题'),
      },
    ]}
  />
);

const SimpleCards: React.FC<{ items: string[]; onItemClick?: (item: string) => void }> = ({ items, onItemClick }) => (
  <Row gutter={[16, 16]} style={{ marginTop: 8 }}>
    {items.map((item) => (
      <Col key={item} xs={24} sm={12} md={8}>
        <Card size="small" hoverable onClick={() => onItemClick?.(item)} style={{ textAlign: 'center' }} bodyStyle={{ padding: '24px 8px' }}>
          <Text strong style={{ fontSize: 16 }}>{item}</Text>
          <br /><br />
          {item !== '任务'
            ? <Text type="secondary">功能开发中，敬请期待</Text>
            : <span style={{ visibility: 'hidden' }}>功能开发中，敬请期待</span>}
        </Card>
      </Col>
    ))}
  </Row>
);

interface TeamModalsProps {
  categoryTitle: string;
  joinOpen: boolean;
  teamOpen: boolean;
  onJoinClose: () => void;
  onTeamClose: () => void;
}

const TeamModals: React.FC<TeamModalsProps> = ({ categoryTitle, joinOpen, teamOpen, onJoinClose, onTeamClose }) => {
  const [joinForm] = Form.useForm();
  const [teamForm] = Form.useForm();

  const doJoin = (values: any) => {
    message.success(`已申请加入组织「${values.org_name}」（邀请码：${values.invite_code || '无'}）`);
    joinForm.resetFields();
    onJoinClose();
  };

  const doTeam = (values: any) => {
    message.success(`已创建队伍「${values.team_name}」`);
    teamForm.resetFields();
    onTeamClose();
  };

  return (
    <>
      <Modal title={`加入组织 - ${categoryTitle}`} open={joinOpen} onCancel={onJoinClose} onOk={() => joinForm.submit()} okText="申请加入" destroyOnClose>
        <Form form={joinForm} layout="vertical" onFinish={doJoin}>
          <Form.Item name="org_name" label="组织名称" rules={[{ required: true, message: '请输入组织名称' }]}>
            <Input placeholder="请输入要加入的组织名称" />
          </Form.Item>
          <Form.Item name="invite_code" label="邀请码">
            <Input placeholder="选填，组织邀请码" />
          </Form.Item>
        </Form>
      </Modal>
      <Modal title={`新建队伍 - ${categoryTitle}`} open={teamOpen} onCancel={onTeamClose} onOk={() => teamForm.submit()} okText="创建队伍" destroyOnClose>
        <Form form={teamForm} layout="vertical" onFinish={doTeam}>
          <Form.Item name="team_name" label="队伍名称" rules={[{ required: true, message: '请输入队伍名称' }]}>
            <Input placeholder="请输入队伍名称" />
          </Form.Item>
          <Form.Item name="team_desc" label="队伍简介">
            <Input.TextArea rows={3} placeholder="描述队伍方向与目标" />
          </Form.Item>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="max_members" label="成员上限" initialValue={5}>
                <InputNumber min={1} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="team_type" label="队伍类型" initialValue="open">
                <Select options={[
                  { value: 'open', label: '公开队伍' },
                  { value: 'invite', label: '邀请制' },
                  { value: 'private', label: '私密队伍' },
                ]} />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </Modal>
    </>
  );
};

interface TaskHallProps {
  category: string;
}

const TaskHall: React.FC<TaskHallProps> = ({ category }) => {
  const [collapsed, setCollapsed] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string>('');
  const [joinOpen, setJoinOpen] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const cat = treeDataMap[category];

  if (!cat) return <Empty description="未知分类" />;

  const renderContent = () => {
    if (category === 'subject') return <SubjectContent />;
    if (category === 'project') return <SimpleCards items={['产业合作项目', '教学实践项目', '科研创新项目', '创新创业项目']} />;
    if (category === 'contest') return <SimpleCards items={['学科竞赛', '职业技能大赛', '创新创业大赛', 'AI/算法专项赛']} />;
    if (category === 'community') {
      if (selectedKey === 'comm-task') return <TaskBiz />;
      if (selectedKey && selectedKey !== 'comm-task') {
        const item = cat.data.find((d) => d.key === selectedKey);
        return placeholder(item ? (item.title as string) : '');
      }
      return <SimpleCards items={['任务', '资源广场', '经验问答', '成果展示', '校企对接', '导师专家']} onItemClick={(item) => {
        const node = cat.data.find((d) => d.title === item);
        if (node) setSelectedKey(String(node.key));
      }} />;
    }
    return null;
  };

  return (
    <div>
      {selectedKey && <style>{`.page-back-btn { display: none !important; }`}</style>}
      {selectedKey && (
        <Button
          type="text"
          icon={<ArrowLeftOutlined />}
          onClick={() => setSelectedKey('')}
          style={{ marginBottom: 16, padding: '4px 8px', color: '#666' }}
        >
          返回上一页
        </Button>
      )}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div>
          <Title level={3} style={{ marginBottom: 0 }}>{cat.title}</Title>
          <Text type="secondary">任务大厅 / {cat.title}</Text>
        </div>
        <Space>
          <Button icon={<TeamOutlined />} onClick={() => setJoinOpen(true)}>加入组织</Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setTeamOpen(true)}>新建队伍</Button>
        </Space>
      </div>
      <div style={{ marginTop: 12, marginBottom: 8 }}>
        <Button
          type="text"
          icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
          onClick={() => setCollapsed(!collapsed)}
        >
          {collapsed ? '显示导航' : '隐藏导航'}
        </Button>
      </div>
      <Row gutter={[16, 16]}>
        {!collapsed && (
          <Col xs={24} sm={6} md={5} lg={4}>
            <Card title="分类导航" size="small" style={{ minHeight: 500 }}>
              <Tree
                treeData={cat.data}
                defaultExpandAll
                selectedKeys={selectedKey ? [selectedKey] : []}
                onSelect={(keys) => { if (keys.length > 0) setSelectedKey(keys[0] as string); }}
                showLine
                blockNode
              />
            </Card>
          </Col>
        )}
        <Col xs={24} sm={collapsed ? 24 : 18} md={collapsed ? 24 : 19} lg={collapsed ? 24 : 20}>
          <Card style={{ minHeight: 500 }}>
            {renderContent()}
          </Card>
        </Col>
      </Row>
      <TeamModals
        categoryTitle={cat.title}
        joinOpen={joinOpen}
        teamOpen={teamOpen}
        onJoinClose={() => setJoinOpen(false)}
        onTeamClose={() => setTeamOpen(false)}
      />
    </div>
  );
};

export default TaskHall;