import React, { useMemo, useState } from 'react';
import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { App as AntdApp, Button, ConfigProvider, Layout, List, Menu, Modal, Space, Tag, Typography, theme } from 'antd';
import type { MenuProps } from 'antd';
import {
  DashboardOutlined,
  DeploymentUnitOutlined,
  EyeOutlined,
  ExperimentOutlined,
  FileTextOutlined,
  LogoutOutlined,
  MoonOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  SunOutlined,
  ThunderboltOutlined,
  ToolOutlined,
  UnorderedListOutlined,
  UserOutlined,
  DatabaseOutlined,
  CompressOutlined,
  RocketOutlined,
  EditOutlined,
  SwapOutlined,
  ShopOutlined,
  TeamOutlined,
  BookOutlined,
  CloudUploadOutlined,
  HddOutlined,
  ReadOutlined,
  PlayCircleOutlined,
  FilePptOutlined,
  FilePdfOutlined,
  ApiOutlined,
  RobotOutlined,
  AuditOutlined,
} from '@ant-design/icons';
import Monitor from './pages/Monitor';
import Operator from './pages/Operator';
import Compat from './pages/Compat';
import Tools from './pages/Tools';
import YoloDemo from './pages/YoloDemo';
import TrainingPage from './pages/TrainingPage';
import Jobs from './pages/Jobs';
import JobDetail from './pages/JobDetail';
import Models from './pages/Models';
import Logs from './pages/Logs';
import Settings from './pages/Settings';
import Login from './pages/Login';
import ModelCompress from './pages/ModelCompress';
import ModelDeploy from './pages/ModelDeploy';
import DataAnnotatePage from './pages/DataAnnotatePage';
import DataConvertPage from './pages/DataConvertPage';
import DataMarket from './pages/DataMarket';
import TaskHall from './pages/TaskHall';
import Help from './pages/Help';
import Landing from './pages/Landing';
import Transfer from './pages/Transfer';
import UserManagement from './pages/UserManagement';
import ApprovalCenter from './pages/ApprovalCenter';
import AuditLogs from './pages/AuditLogs';
import MyQuota from './pages/MyQuota';
import ResourceManager from './pages/ResourceManager';
import ServerManager from './pages/ServerManager';
import ComputeManage from './pages/ComputeManage';
import AnnotatePK from './pages/AnnotatePK';
import AgentAssistant from './pages/AgentAssistant';
import QCVisualizer from './pages/QCVisualizer';
import EvolutionDetail from './pages/EvolutionDetail';
import { isAuthenticated, logout, isAdmin, getLevel, getDisplayName } from './api/auth';
import { DeviceProvider } from './device/DeviceContext';

const { Sider, Header, Content } = Layout;

import SectionPage from './pages/SectionPage';
import type { SectionOption, SectionTab } from './pages/SectionPage';
import BackButton from './components/BackButton';
import ErrorBoundary from './components/ErrorBoundary';

interface SectionConfig {
  key: string;
  label: string;
  icon: React.ReactNode;
  path: string;
  subtitle: string;
  options?: SectionOption[];
  tabs?: SectionTab[];
  adminOnly?: boolean;
}

const sections: SectionConfig[] = [
  {
    key: 'taskhall', label: '任务大厅', icon: <TeamOutlined />, path: '/panel/taskhall',
    subtitle: '课题、项目、赛事与社区',
    options: [
      { key: 'subject', title: '课题', description: '教育/科研课题', icon: <BookOutlined />, path: '/tasks/subject' },
      { key: 'project', title: '项目', description: '工程项目', icon: <RocketOutlined />, path: '/tasks/project' },
      { key: 'contest', title: '赛事', description: '竞赛活动', icon: <ThunderboltOutlined />, path: '/tasks/contest' },
      { key: 'community', title: '社区', description: '社区交流', icon: <TeamOutlined />, path: '/tasks/community' },
    ],
  },
  {
    key: 'data', label: '数据', icon: <DatabaseOutlined />, path: '/panel/data',
    subtitle: '数据集、标注、转换与管理',
    options: [
      { key: 'market', title: '数据集广场', description: '公开/私有数据集', icon: <ShopOutlined />, path: '/market' },
      { key: 'annotate', title: '数据标注', description: '标注数据集', icon: <EditOutlined />, path: '/annotate' },
      { key: 'convert', title: '数据转换', description: '格式转换', icon: <SwapOutlined />, path: '/convert' },
      { key: 'transfer', title: '文件传输', description: '上传下载', icon: <CloudUploadOutlined />, path: '/transfer' },
      { key: 'resources', title: '资源管理', description: '数据集与模型', icon: <HddOutlined />, path: '/resources' },
    ],
  },
  {
    key: 'model', label: '模型', icon: <RocketOutlined />, path: '/panel/model',
    subtitle: '视觉推理、训练与部署',
    options: [
      { key: 'training', title: '训练管理', description: '提交训练作业', icon: <ExperimentOutlined />, path: '/training' },
      { key: 'jobs', title: '作业列表', description: '训练作业记录', icon: <UnorderedListOutlined />, path: '/jobs' },
      { key: 'yolo', title: '视觉推理', description: '推理与验证', icon: <EyeOutlined />, path: '/yolo' },
      { key: 'models', title: '模型库', description: '公开/私有模型', icon: <DatabaseOutlined />, path: '/models' },
      { key: 'compress', title: '模型压缩', description: '剪枝量化', icon: <CompressOutlined />, path: '/compress' },
      { key: 'deploy', title: '模型部署', description: '转换与部署', icon: <RocketOutlined />, path: '/deploy' },
    ],
  },
  {
    key: 'func', label: '功能', icon: <ThunderboltOutlined />, path: '/panel/func',
    subtitle: '监控、算子与工具',
    options: [
      { key: 'dashboard', title: '监控大盘', description: '实时国产算力状态', icon: <DashboardOutlined />, path: '/monitor' },
      { key: 'operator', title: '算子工作台', description: '编译运行算子', icon: <ThunderboltOutlined />, path: '/operator' },
      { key: 'compat', title: '兼容矩阵', description: '兼容性查询', icon: <DeploymentUnitOutlined />, path: '/compat' },
      { key: 'tools', title: '工具目录', description: '常用工具', icon: <ToolOutlined />, path: '/tools' },
      { key: 'annotate-pk', title: '标注PK台', description: '人机标注对比', icon: <ThunderboltOutlined />, path: '/annotate-pk' },
      { key: 'agent', title: '智能运维助手', description: '可进化决策智能体（Nexent）', icon: <RobotOutlined />, path: '/agent-assistant' },
      { key: 'qc-visual', title: '质检可视化大屏', description: '本体图谱·多模态数据·判定对比', icon: <RobotOutlined />, path: '/qc-visualizer' },
      { key: 'evolution', title: '规则演进详情', description: '触发·提案·决议·重判证据链', icon: <AuditOutlined />, path: '/evolution-detail' },
    ],
  },
  {
    key: 'admin', label: '系统', icon: <SettingOutlined />, path: '/panel/admin',
    subtitle: '用户、审批与系统配置', adminOnly: true,
    options: [
      { key: 'users', title: '用户管理', description: '管理用户账号', icon: <TeamOutlined />, path: '/users' },
      { key: 'approval', title: '审批中心', description: '处理审批申请', icon: <SafetyCertificateOutlined />, path: '/approval' },
      { key: 'audit', title: '审计日志', description: '操作日志', icon: <FileTextOutlined />, path: '/audit' },
      { key: 'logs', title: '服务日志', description: '服务运行日志', icon: <FileTextOutlined />, path: '/logs' },
      { key: 'settings', title: '系统设置', description: '系统配置', icon: <SettingOutlined />, path: '/settings' },
      { key: 'servers', title: '服务器管理', description: '多服务器SSH', icon: <ApiOutlined />, path: '/servers' },
      { key: 'compute', title: '算力管理', description: '国产算力算力监控', icon: <ThunderboltOutlined />, path: '/compute' },
    ],
  },
  {
    key: 'personal', label: '个人', icon: <UserOutlined />, path: '/panel/personal',
    subtitle: '配额与帮助',
    options: [
      { key: 'quota', title: '我的配额', description: '配额使用情况', icon: <UserOutlined />, path: '/quota' },
      { key: 'help', title: '帮助文档', description: '使用说明', icon: <BookOutlined />, path: '/help' },
    ],
  },
];

const getMenuItems = (): MenuProps['items'] => {
  return sections
    .filter((s) => !s.adminOnly || isAdmin())
    .map((s) => ({ key: s.path, icon: s.icon, label: <Link to={s.path}>{s.label}</Link> }));
};

const resolveSelectedKey = (pathname: string): string => {
  for (const s of sections) {
    if (pathname === s.path || pathname.startsWith(s.path + '/')) return s.path;
  }
  for (const s of sections) {
    for (const opt of s.options || []) {
      if (opt.path === '/') {
        if (pathname === '/') return s.path;
      } else if (pathname === opt.path || pathname.startsWith(opt.path + '/')) {
        return s.path;
      }
    }
    for (const tab of s.tabs || []) {
      for (const opt of tab.options) {
        if (opt.path === '/') {
          if (pathname === '/') return s.path;
        } else if (pathname === opt.path || pathname.startsWith(opt.path + '/')) {
          return s.path;
        }
      }
    }
  }
  return '/panel/monitor';
};

interface AppShellProps {
  isDark: boolean;
  toggleTheme: () => void;
}

const PageWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div>
    <BackButton />
    {children}
  </div>
);

interface Tutorial {
  key: string;
  title: string;
  type: 'video' | 'ppt' | 'pdf';
  desc: string;
  duration: string;
}

const tutorials: Tutorial[] = [
  { key: 'intro', title: '平台入门指南', type: 'video', desc: '5 分钟快速了解平台核心功能', duration: '05:00' },
  { key: 'operator', title: '算子开发教程', type: 'video', desc: '自定义算子开发全流程', duration: '12:30' },
  { key: 'train', title: 'YOLO 模型训练教程', type: 'video', desc: '在国产算力上训练 YOLOv8 检测模型', duration: '08:15' },
  { key: 'annotate', title: '数据标注教程', type: 'video', desc: '视频帧标注与 AI 辅助审核', duration: '06:40' },
  { key: 'compress', title: '模型压缩课件', type: 'ppt', desc: '剪枝 / 量化 / 蒸馏原理与操作', duration: 'PPT' },
  { key: 'deploy', title: '模型部署课件', type: 'ppt', desc: '模型转换与端侧部署验证', duration: 'PPT' },
  { key: 'manual', title: '平台使用手册', type: 'pdf', desc: '完整功能说明与操作文档', duration: 'PDF' },
];

const tutorialTypeMap = {
  video: { color: 'blue', icon: <PlayCircleOutlined />, label: '视频' },
  ppt: { color: 'green', icon: <FilePptOutlined />, label: '课件' },
  pdf: { color: 'red', icon: <FilePdfOutlined />, label: 'PDF' },
};

const TutorialModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => (
  <Modal title="系统教程" open={open} onCancel={onClose} footer={null} width={720}>
    <List
      dataSource={tutorials}
      renderItem={(t) => {
        const tm = tutorialTypeMap[t.type];
        return (
          <List.Item
            actions={[<Button key="watch" type="link" size="small">{t.type === 'video' ? '播放' : '查看'}</Button>]}
          >
            <List.Item.Meta
              avatar={<div style={{ fontSize: 22, padding: '0 4px', color: tm.color }}>{tm.icon}</div>}
              title={<Typography.Text strong>{t.title}</Typography.Text>}
              description={
                <Space direction="vertical" size={0}>
                  <Typography.Text type="secondary">{t.desc}</Typography.Text>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}><Tag color={tm.color}>{tm.label}</Tag> 时长：{t.duration}</Typography.Text>
                </Space>
              }
            />
          </List.Item>
        );
      }}
    />
  </Modal>
);

const AppShell: React.FC<AppShellProps> = ({ isDark, toggleTheme }) => {
  const [collapsed, setCollapsed] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const selectedKey = useMemo(() => resolveSelectedKey(location.pathname), [location.pathname]);


  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const colors = isDark
    ? {
        headerBg: 'rgba(5, 16, 20, 0.9)',
        headerBorder: 'rgba(0, 200, 200, 0.15)',
        contentBg: 'rgba(10, 25, 30, 0.6)',
        headerText: '#e0f5f0',
        siderBg: 'rgba(5, 16, 20, 0.95)',
        siderTheme: 'dark' as const,
      }
    : {
        headerBg: '#ffffff',
        headerBorder: '#f0f0f0',
        contentBg: '#ffffff',
        headerText: '#1f1f1f',
        siderBg: '#ffffff',
        siderTheme: 'light' as const,
      };

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider
        collapsible
        collapsed={collapsed}
        onCollapse={setCollapsed}
        theme={colors.siderTheme}
        width={240}
        style={{
          background: colors.siderBg,
          borderRight: `1px solid ${colors.headerBorder}`,
          borderRadius: '0 16px 16px 0',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            height: 64,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 700,
            fontSize: collapsed ? 14 : 18,
            letterSpacing: 1,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            background: 'linear-gradient(90deg, #00d4ff, #00ffaa)',
            WebkitBackgroundClip: 'text',
            backgroundClip: 'text',
            color: 'transparent',
          }}
        >
          <ThunderboltOutlined
            style={{ fontSize: 24, color: '#00d4ff', marginRight: collapsed ? 0 : 10 }}
          />
          {!collapsed && '通用智算运维平台'}
        </div>
        <Menu
          theme={colors.siderTheme}
          mode="inline"
          selectedKeys={[selectedKey]}

          items={getMenuItems()}
          style={{ margin: '8px 8px 0', borderRadius: 12, background: 'transparent', border: 'none' }}
        />
      </Sider>
      <Layout>
        <Header
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 24px',
            background: colors.headerBg,
            borderBottom: `1px solid ${colors.headerBorder}`,
            backdropFilter: 'blur(10px)',
          }}
        >
          <Typography.Title level={3} style={{ color: colors.headerText, margin: 0, fontSize: 20, fontWeight: 600 }}>
            通用智算运维平台
          </Typography.Title>
          <Space size={12}>
            <Button
              type="text"
              icon={<ReadOutlined />}
              onClick={() => setTutorialOpen(true)}
              style={{ color: colors.headerText }}
            >
              系统教程
            </Button>
            <Button
              type="text"
              icon={isDark ? <SunOutlined /> : <MoonOutlined />}
              onClick={toggleTheme}
              style={{ color: colors.headerText }}
            >
              {isDark ? '浅色' : '深色'}
            </Button>
            <Typography.Text style={{ color: colors.headerText }}>
              <UserOutlined style={{ marginRight: 6 }} />
              {getDisplayName()}
              <Tag color={isAdmin() ? 'red' : 'blue'} style={{ marginLeft: 8 }}>{isAdmin() ? '管理员' : '用户'} L{getLevel()}</Tag>
            </Typography.Text>
            <Button
              type="text"
              icon={<LogoutOutlined />}
              onClick={handleLogout}
              style={{ color: colors.headerText }}
            >
              退出
            </Button>
          </Space>
        </Header>
        <Content style={{ padding: 24 }}>
          <div
            style={{
              background: colors.contentBg,
              borderRadius: 16,
              padding: 24,
              minHeight: 'calc(100vh - 112px)',
              backdropFilter: 'blur(10px)',
            }}
          >
            <Routes>
              {sections.filter((s) => !s.adminOnly || isAdmin()).map((s) => (
                <Route key={s.path} path={s.path} element={<SectionPage title={s.label} subtitle={s.subtitle} options={s.options || []} tabs={s.tabs} />} />
              ))}
              <Route path="/monitor" element={<PageWrapper><Monitor /></PageWrapper>} />
              <Route path="/agent-assistant" element={<PageWrapper><AgentAssistant /></PageWrapper>} />
              <Route path="/qc-visualizer" element={<PageWrapper><QCVisualizer /></PageWrapper>} />
              <Route path="/evolution-detail" element={<PageWrapper><EvolutionDetail /></PageWrapper>} />
              <Route path="/" element={<Navigate to="/panel/func" replace />} />
              <Route path="/operator" element={<PageWrapper><Operator /></PageWrapper>} />
              <Route path="/yolo" element={<PageWrapper><YoloDemo /></PageWrapper>} />
              <Route path="/training" element={<PageWrapper><TrainingPage /></PageWrapper>} />
              <Route path="/jobs" element={<PageWrapper><Jobs /></PageWrapper>} />
              <Route path="/jobs/:jobId" element={<PageWrapper><JobDetail /></PageWrapper>} />
              <Route path="/models" element={<PageWrapper><Models /></PageWrapper>} />
              <Route path="/compress" element={<PageWrapper><ModelCompress /></PageWrapper>} />
              <Route path="/deploy" element={<PageWrapper><ModelDeploy /></PageWrapper>} />
              <Route path="/annotate" element={<PageWrapper><DataAnnotatePage /></PageWrapper>} />
              <Route path="/annotate-pk" element={<PageWrapper><AnnotatePK /></PageWrapper>} />
              <Route path="/convert" element={<PageWrapper><DataConvertPage /></PageWrapper>} />
              <Route path="/market" element={<PageWrapper><DataMarket /></PageWrapper>} />
              <Route path="/transfer" element={<PageWrapper><Transfer /></PageWrapper>} />
              <Route path="/resources" element={<PageWrapper><ResourceManager /></PageWrapper>} />
              <Route path="/tasks/subject" element={<PageWrapper><TaskHall category="subject" /></PageWrapper>} />
              <Route path="/tasks/project" element={<PageWrapper><TaskHall category="project" /></PageWrapper>} />
              <Route path="/tasks/contest" element={<PageWrapper><TaskHall category="contest" /></PageWrapper>} />
              <Route path="/tasks/community" element={<PageWrapper><TaskHall category="community" /></PageWrapper>} />
              <Route path="/compat" element={<PageWrapper><Compat /></PageWrapper>} />
              <Route path="/tools" element={<PageWrapper><Tools /></PageWrapper>} />
              <Route path="/logs" element={<PageWrapper><Logs /></PageWrapper>} />
              <Route path="/quota" element={<PageWrapper><MyQuota /></PageWrapper>} />
              <Route path="/users" element={<PageWrapper><UserManagement /></PageWrapper>} />
              <Route path="/approval" element={<PageWrapper><ApprovalCenter /></PageWrapper>} />
              <Route path="/audit" element={<PageWrapper><AuditLogs /></PageWrapper>} />
              <Route path="/settings" element={<PageWrapper><Settings /></PageWrapper>} />
              <Route path="/help" element={<PageWrapper><Help /></PageWrapper>} />
              <Route path="/servers" element={<PageWrapper><ServerManager /></PageWrapper>} />
              <Route path="/compute" element={<PageWrapper><ComputeManage /></PageWrapper>} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </div>
        </Content>
      </Layout>
      <TutorialModal open={tutorialOpen} onClose={() => setTutorialOpen(false)} />
    </Layout>
  );
};

const ProtectedAppShell: React.FC<{ isDark: boolean; toggleTheme: () => void }> = ({ isDark, toggleTheme }) => {
  if (!isAuthenticated()) {
    return <Navigate to="/login" replace />;
  }
  return (
    <ErrorBoundary>
      <AppShell isDark={isDark} toggleTheme={toggleTheme} />
    </ErrorBoundary>
  );
};

const App: React.FC = () => {
  const [isDark, setIsDark] = useState(() => localStorage.getItem('ops_theme') !== 'light');

  const toggleTheme = () => {
    const newIsDark = !isDark;
    setIsDark(newIsDark);
    localStorage.setItem('ops_theme', newIsDark ? 'dark' : 'light');
  };

  return (
    <ConfigProvider
      theme={{
        algorithm: isDark ? theme.darkAlgorithm : theme.defaultAlgorithm,
        token: {
          colorPrimary: '#00d4ff',
          colorBgLayout: isDark ? '#051014' : '#f0f2f5',
          colorBgContainer: isDark ? 'rgba(10, 25, 30, 0.85)' : '#ffffff',
          colorBorder: isDark ? 'rgba(0, 200, 200, 0.25)' : '#d9d9d9',
          colorText: isDark ? '#e0f5f0' : '#1f1f1f',
          colorTextSecondary: isDark ? '#7eb8c4' : '#666666',
          borderRadius: 12,
          fontSize: 14,
        },
      }}
    >
      <AntdApp>
        {/* 国产算力设备上下文：启动时自动识别服务器设备，向全站提供中性化文案与能力开关 */}
        <DeviceProvider>
        <BrowserRouter basename={((): string => {
          const m = window.location.pathname.match(/^\/[^/]+\/proxy\/\d+\//);
          return m ? m[0] : '/';
        })()}>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/*" element={
              isAuthenticated()
                ? <ProtectedAppShell isDark={isDark} toggleTheme={toggleTheme} />
                : <Routes>
                    <Route path="/" element={<Landing />} />
                    <Route path="/servers" element={<PageWrapper><ServerManager /></PageWrapper>} />
              <Route path="/compute" element={<PageWrapper><ComputeManage /></PageWrapper>} />
              <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
            } />
          </Routes>
        </BrowserRouter>
        </DeviceProvider>
      </AntdApp>
    </ConfigProvider>
  );
};

export default App;
