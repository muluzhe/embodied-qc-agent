import React, { useState, useEffect, useCallback } from 'react';
import {
  Card, Descriptions, Row, Col, Progress, Tag, Typography, Space, Button,
  Skeleton,
} from 'antd';
import {
  CloudOutlined, SafetyCertificateOutlined, DesktopOutlined,
  ReloadOutlined, LoadingOutlined, CheckCircleOutlined, WarningOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { fetchSystemMetrics, fetchNpuHealth, fetchSystemEnv } from '../api/client';
import type { SystemMetrics } from '../api/types';
import { useDevice } from '../device/DeviceContext';
import { DeviceSwitchPanel } from '../device/DeviceSwitch';
import { L } from '../device/labels';

const { Text } = Typography;

const Settings: React.FC = () => {
  const [sys, setSys] = useState<SystemMetrics | null>(null);
  const [sysLoading, setSysLoading] = useState(true);
  const [health, setHealth] = useState<any>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [env, setEnv] = useState<any>(null);
  const [envLoading, setEnvLoading] = useState(true);

  const device = useDevice();

  const loadHealth = useCallback(async () => {
    setHealthLoading(true);
    setHealth(null);
    try {
      const h = await fetchNpuHealth();
      setHealth(h);
    } catch {
      setHealth({ ok: false, error: 'fetch failed' });
    } finally {
      setHealthLoading(false);
    }
  }, []);

  const loadSys = useCallback(async () => {
    setSysLoading(true);
    try {
      const s = await fetchSystemMetrics();
      setSys(s);
    } catch {
      setSys(null);
    } finally {
      setSysLoading(false);
    }
  }, []);

  const loadEnv = useCallback(async () => {
    setEnvLoading(true);
    try {
      const e = await fetchSystemEnv();
      setEnv(e);
    } catch {
      setEnv(null);
    } finally {
      setEnvLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSys();
    loadHealth();
    loadEnv();
    const t = setInterval(() => { loadSys(); }, 5000);
    return () => clearInterval(t);
  }, [loadSys, loadHealth, loadEnv]);

  const handleRefresh = () => {
    loadHealth();
    loadEnv();
    loadSys();
    void device.refresh();
  };

  const healthTag = () => {
    if (healthLoading) {
      return <Tag icon={<LoadingOutlined spin />} color="processing">检测中</Tag>;
    }
    if (health?.ok) {
      return <Tag icon={<CheckCircleOutlined />} color="success">{L.healthOk}</Tag>;
    }
    return <Tag icon={<WarningOutlined />} color="error">{L.healthAlert}</Tag>;
  };

  const capList = () => {
    const c = device.caps;
    const items: { label: string; ok: boolean }[] = [
      { label: '设备监控', ok: c.monitor },
      { label: '模型训练', ok: c.train },
      { label: '模型推理', ok: c.infer },
      { label: '通用算子流程', ok: true },
      { label: '自研算子编译链路', ok: c.vendor_kernel_dev },
      { label: '离线模型部署', ok: c.vendor_offline_model },
      { label: '专有量化工具', ok: c.vendor_quant },
    ];
    return (
      <Space wrap size={[6, 6]}>
        {items.map((it) => (
          <Tag key={it.label} color={it.ok ? 'success' : 'default'}>
            {it.label}{it.ok ? '' : '：不支持'}
          </Tag>
        ))}
      </Space>
    );
  };

  return (
    <div style={{ padding: '0 4px' }}>
      <Space style={{ marginBottom: 16 }}>
        <Button icon={<ReloadOutlined />} onClick={handleRefresh} loading={healthLoading}>
          重新检测
        </Button>
      </Space>

      {/* ============ 运行设备（自动识别 + 手动切换） ============ */}
      <Card
        title={<Space><ThunderboltOutlined /> {L.device}运行模式</Space>}
        style={{ marginBottom: 16 }}
        extra={<Tag color={device.manual ? 'orange' : 'blue'}>
          {device.manual ? L.backendManual : L.backendAuto}
        </Tag>}
      >
        <Row gutter={[16, 16]}>
          <Col xs={24} lg={12}>
            <DeviceSwitchPanel onDone={() => { loadEnv(); loadHealth(); }} />
          </Col>
          <Col xs={24} lg={12}>
            <Text type="secondary" style={{ display: 'block', marginBottom: 6 }}>
              当前设备支持的功能（其余入口会自动隐藏或提示不支持）
            </Text>
            {capList()}
          </Col>
        </Row>
      </Card>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card title={<Space><DesktopOutlined /> 系统指标</Space>}>
            {sysLoading && !sys ? (
              <Skeleton active paragraph={{ rows: 4 }} />
            ) : sys ? (
              <Space direction="vertical" style={{ width: '100%' }} size="middle">
                <div>
                  <Text type="secondary">CPU 使用率</Text>
                  <Progress percent={Math.round(sys.cpu_percent)} strokeColor={{ from: '#1677ff', to: '#722ed1' }} />
                  <Text type="secondary" style={{ fontSize: 12 }}>{sys.cpu_count} 核</Text>
                </div>
                <div>
                  <Text type="secondary">内存使用率</Text>
                  <Progress percent={Math.round(sys.mem_percent)} strokeColor={{ from: '#52c41a', to: '#faad14' }} />
                  <Text type="secondary" style={{ fontSize: 12 }}>{sys.mem_used_gb} / {sys.mem_total_gb} GB</Text>
                </div>
                <div>
                  <Text type="secondary">磁盘使用率</Text>
                  <Progress percent={Math.round(sys.disk_percent)} strokeColor={{ from: '#faad14', to: '#f5222d' }} />
                  <Text type="secondary" style={{ fontSize: 12 }}>{sys.disk_used_gb} / {sys.disk_total_gb} GB</Text>
                </div>
              </Space>
            ) : (
              <Text type="secondary">系统指标获取失败</Text>
            )}
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card title={<Space><CloudOutlined /> 环境信息</Space>}>
            {envLoading ? (
              <Skeleton active paragraph={{ rows: 6 }} />
            ) : (
              <Descriptions column={1} bordered size="small">
                <Descriptions.Item label="设备类型">
                  <Space>
                    <Tag color="blue">{L.device}</Tag>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {device.info?.active?.transport === 'ssh' ? '远程采集' : '本机自动识别'}
                    </Text>
                  </Space>
                </Descriptions.Item>
                <Descriptions.Item label={L.toolkitVersion}>
                  {env?.toolkit_version || env?.cann_version || '—'}
                  {env?.cann_exists && <Tag color="green" style={{ marginLeft: 8 }}>已安装</Tag>}
                </Descriptions.Item>
                <Descriptions.Item label={L.driver}>
                  {env?.driver_version || '—'}
                </Descriptions.Item>
                <Descriptions.Item label="Python">{env?.python_version || '—'}</Descriptions.Item>
                <Descriptions.Item label="PyTorch">{env?.packages?.torch || '—'}</Descriptions.Item>
                <Descriptions.Item label="Ultralytics">{env?.packages?.ultralytics || '—'}</Descriptions.Item>
                <Descriptions.Item label="OpenCV">{env?.packages?.cv2 || '—'}</Descriptions.Item>
                <Descriptions.Item label="OS">{env?.os || '—'}</Descriptions.Item>
                <Descriptions.Item label={`${L.device}健康`}>
                  <Space>
                    {healthTag()}
                    {health?.alerts?.length > 0 && <Tag color="orange">{health.alerts.length} 告警</Tag>}
                    {health?.ok && health?.alerts?.length === 0 &&
                      <Text type="secondary" style={{ fontSize: 12 }}>所有设备状态正常</Text>}
                  </Space>
                </Descriptions.Item>
              </Descriptions>
            )}
          </Card>
        </Col>
      </Row>
      <Card title={<Space><SafetyCertificateOutlined /> 安全配置</Space>} style={{ marginTop: 16 }}>
        <Descriptions column={1} bordered size="small">
          <Descriptions.Item label="API 鉴权">默认免鉴权，设置 ASCEND_API_KEY 环境变量启用</Descriptions.Item>
          <Descriptions.Item label="工具策略">默认只读，写操作需 ASCEND_ALLOW_MUTATING=1 + ASCEND_MUTATING_CONFIRMATION</Descriptions.Item>
          <Descriptions.Item label="对象存储桶">ops-platform-evidence（证据留痕）</Descriptions.Item>
          <Descriptions.Item label="MCP Server">端口 8765，27 个工具（17 只读 + 10 写操作）</Descriptions.Item>
        </Descriptions>
      </Card>
    </div>
  );
};

export default Settings;
