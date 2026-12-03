import React, { useState, useEffect } from 'react';
import {
  Card, Row, Col, Button, Input, InputNumber, Select, Space, Statistic, message, Typography,
  Tag, Empty, Spin, Modal, Form, Switch, Descriptions, Progress, Alert,
  Table as AntTable, Divider,
} from 'antd';
import {
  ReloadOutlined, PlusOutlined, ThunderboltOutlined, DatabaseOutlined,
  SettingOutlined, CheckCircleOutlined, CloudOutlined,
  HeatMapOutlined, DashboardOutlined, StopOutlined, ApiOutlined,
} from '@ant-design/icons';
import client from '../api/client';
import { L } from '../device/labels';

const { Text, Title } = Typography;

const ComputeManage: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [localInfo, setLocalInfo] = useState<any>(null);
  const [nodes, setNodes] = useState<any[]>([]);
  const [schedule, setSchedule] = useState<any>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addForm] = Form.useForm();
  const [adding, setAdding] = useState(false);
  const [refreshing, setRefreshing] = useState('');

  const [cardStatus, setCardStatus] = useState<any>(null);
  const [cardLimitOpen, setCardLimitOpen] = useState(false);
  const [cardLimitLoading, setCardLimitLoading] = useState(false);
  const [limitEnabled, setLimitEnabled] = useState(false);
  const [maxCards, setMaxCards] = useState(8);
  const [timeLimits, setTimeLimits] = useState<any[]>([]);
  const [agentNodes, setAgentNodes] = useState<any[]>([]);

  const refresh = async () => {
    setLoading(true);
    try {
      const [r1, r2, r3] = await Promise.all([
        client.get('/compute/local'),
        client.get('/compute/nodes'),
        client.get('/compute/schedule').catch(() => ({ data: { schedule: null } })),
      ]);
      setLocalInfo(r1.data.local);
      setNodes(r2.data.nodes || []);
      setSchedule(r3.data.schedule);
    } catch (e: any) {
      message.error(e.message || '加载失败');
    }
    setLoading(false);
  };

  const refreshCards = async () => {
    try {
      const r = await client.get('/compute/cards');
      setCardStatus(r.data);
      if (r.data.limit) {
        setLimitEnabled(r.data.limit.enabled || false);
        setMaxCards(r.data.limit.max_cards || 8);
        setTimeLimits(r.data.limit.time_limits || []);
      }
    } catch {
      setCardStatus(null);
    }
  };

  const refreshAgentNodes = async () => {
    try {
      const r = await client.get('/compute/agent-nodes');
      setAgentNodes(r.data.nodes || []);
    } catch {
      setAgentNodes([]);
    }
  };

  useEffect(() => {
    refresh();
    refreshCards();
    refreshAgentNodes();
    const interval = setInterval(() => {
      refreshCards();
      refreshAgentNodes();
    }, 15000);
    return () => clearInterval(interval);
  }, []);

  const handleAdd = async () => {
    try {
      const v = await addForm.validateFields();
      setAdding(true);
      const r = await client.post('/compute/nodes', v);
      if (r.data.ok) {
        message.success('算力节点添加成功');
        setAddModalOpen(false);
        addForm.resetFields();
        await refresh();
      } else {
        message.error(r.data.error || '添加失败');
      }
    } catch (e: any) {
      if (e.errorFields) return;
      message.error(e.message || '添加失败');
    }
    setAdding(false);
  };

  const handleRefreshNode = async (nodeId: string) => {
    setRefreshing(nodeId);
    try {
      const r = await client.post(`/compute/nodes/${nodeId}/refresh`);
      if (r.data.ok) {
        message.success('刷新成功');
        await refresh();
      } else {
        message.error(r.data.error || '刷新失败');
      }
    } catch (e: any) {
      message.error(e.message || '刷新失败');
    }
    setRefreshing('');
  };

  const handleScheduleUpdate = async (enabled: boolean, strategy?: string) => {
    try {
      const r = await client.put('/compute/schedule', {
        enabled,
        strategy: strategy || schedule?.strategy || 'load_balance',
        description: schedule?.description || '',
      });
      if (r.data.ok) {
        setSchedule(r.data.schedule);
        message.success('调度策略已更新');
      }
    } catch (e: any) {
      message.error(e.message || '更新失败');
    }
  };

  const handleSaveCardLimit = async () => {
    setCardLimitLoading(true);
    try {
      const r = await client.post('/compute/card-limit', {
        enabled: limitEnabled,
        max_cards: maxCards,
        time_limits: timeLimits,
      });
      if (r.data.ok) {
        message.success('卡数限制已保存');
        setCardLimitOpen(false);
        await refreshCards();
      } else {
        message.error(r.data.error || '保存失败');
      }
    } catch (e: any) {
      message.error(e.message || '保存失败');
    }
    setCardLimitLoading(false);
  };

  const handleAgentCommand = async (nodeName: string) => {
    const command = window.prompt(`向 ${nodeName} 发送命令:`, 'device-info');
    if (!command) return;
    try {
      const r = await client.post(`/compute/agent-command/${nodeName}`, { command, timeout: 30 });
      if (r.data.ok) {
        message.success(`命令已发送 (ID: ${r.data.cmd_id})，等待Agent执行...`);
      }
    } catch (e: any) {
      message.error(e.message || '发送失败');
    }
  };

  const localNpus = localInfo?.npus || [];
  const cards = cardStatus?.cards || [];

  return (
    <div style={{ padding: '0 4px' }}>
      <Card style={{ marginBottom: 16 }}>
        <Row align="middle" justify="space-between">
          <Col>
            <Title level={4} style={{ marginBottom: 0 }}><ThunderboltOutlined /> 算力管理</Title>
            <Text type="secondary"> 国产算力算力资源监控与调度配置</Text>
          </Col>
          <Col>
            <Space>
              <Button icon={<SettingOutlined />} onClick={() => setCardLimitOpen(true)}>卡数限制</Button>
              <Button icon={<ReloadOutlined />} onClick={() => { refresh(); refreshCards(); refreshAgentNodes(); }} loading={loading}>刷新</Button>
            </Space>
          </Col>
        </Row>
      </Card>

      {cardStatus && (
        <Card title={<Space><DashboardOutlined /> 算力卡状态总览</Space>} style={{ marginBottom: 16 }}>
          <Row gutter={16}>
            <Col xs={12} sm={6}>
              <Statistic title="总卡数" value={cardStatus.total || 0} suffix="张"
                prefix={<ThunderboltOutlined />} valueStyle={{ color: '#1677ff' }} />
            </Col>
            <Col xs={12} sm={6}>
              <Statistic title="在用" value={cardStatus.in_use || 0} suffix="张"
                prefix={<DashboardOutlined />} valueStyle={{ color: '#faad14' }} />
            </Col>
            <Col xs={12} sm={6}>
              <Statistic title="空闲" value={cardStatus.idle || 0} suffix="张"
                prefix={<CheckCircleOutlined />} valueStyle={{ color: '#52c41a' }} />
            </Col>
            <Col xs={12} sm={6}>
              <Statistic title="受限" value={cardStatus.limited || 0} suffix="张"
                prefix={<StopOutlined />} valueStyle={{ color: '#ff4d4f' }} />
            </Col>
          </Row>
          {cardStatus.limit?.enabled && (
            <Alert type="warning" showIcon style={{ marginTop: 12 }}
              message={`已启用卡数限制：最大可用 ${cardStatus.limit.max_cards} 张`}
              description={cardStatus.limit.time_limits?.length > 0 ?
                `时段限制：${cardStatus.limit.time_limits.map((t: any) => `${t.start}-${t.end} 最多${t.max}张`).join('，')}` :
                '无时段限制'} />
          )}
          {cards.length > 0 && (
            <>
              <Divider style={{ margin: '12px 0' }} />
              <Row gutter={[12, 12]}>
                {cards.map((c: any, i: number) => {
                  const hbmPct = c.hbm_total_mb ? (c.hbm_used_mb / c.hbm_total_mb * 100) : 0;
                  const inUse = (c.ai_core_pct || 0) > 5 || hbmPct > 10;
                  return (
                    <Col xs={24} sm={12} lg={6} key={i}>
                      <Card size="small" style={{
                        borderLeft: `4px solid ${inUse ? '#faad14' : '#52c41a'}`,
                        background: inUse ? '#fffbe6' : '#f6ffed',
                      }}>
                        <Space direction="vertical" style={{ width: '100%' }} size="small">
                          <Row justify="space-between" align="middle">
                            <Col><Tag color={inUse ? 'orange' : 'green'}>{L.device} #{c.npu_id}</Tag></Col>
                            <Col><Tag color={c.health === 'OK' ? 'green' : 'red'}>{c.health || 'OK'}</Tag></Col>
                          </Row>
                          <Text strong style={{ fontSize: 12 }}>{c.name || 'unknown'}</Text>
                          <Progress percent={hbmPct} size="small"
                            format={() => `${L.memory} ${hbmPct.toFixed(0)}%`}
                            strokeColor={hbmPct > 80 ? '#ff4d4f' : hbmPct > 50 ? '#faad14' : '#52c41a'} />
                          <Row gutter={8}>
                            <Col span={8}><Text type="secondary" style={{ fontSize: 11 }}>Core</Text><br /><Text strong>{c.ai_core_pct || 0}%</Text></Col>
                            <Col span={8}><Text type="secondary" style={{ fontSize: 11 }}>功率</Text><br /><Text strong>{c.power_w || 0}W</Text></Col>
                            <Col span={8}><Text type="secondary" style={{ fontSize: 11 }}>温度</Text><br /><Text strong style={{ color: (c.temp_c || 0) > 70 ? '#ff4d4f' : '' }}>{c.temp_c || 0}°C</Text></Col>
                          </Row>
                        </Space>
                      </Card>
                    </Col>
                  );
                })}
              </Row>
            </>
          )}
        </Card>
      )}

      <Card title={<Space><DashboardOutlined /> 本地算力</Space>} style={{ marginBottom: 16 }}
        extra={localInfo && <Tag color="green"><CheckCircleOutlined /> 在线</Tag>}>
        {loading && !localInfo ? <Spin /> : !localInfo ? <Empty description={`无法获取${L.device}信息`} /> : (
          <Space direction="vertical" style={{ width: '100%' }} size="middle">
            <Row gutter={16}>
              <Col xs={12} sm={6}>
                <Statistic title={`${L.device}型号`} value={localNpus[0]?.name || 'unknown'}
                  prefix={<ThunderboltOutlined />} valueStyle={{ color: '#1677ff' }} />
              </Col>
              <Col xs={12} sm={6}>
                <Statistic title={`${L.device}数量`} value={localNpus.length} suffix="个" />
              </Col>
              <Col xs={12} sm={6}>
                <Statistic title={L.toolkitVersion} value={localInfo.cann_version || '-'} />
              </Col>
              <Col xs={12} sm={6}>
                <Statistic title="训练框架" value={localInfo.torch_version || '-'} />
              </Col>
            </Row>

            <Descriptions size="small" column={4} bordered>
              <Descriptions.Item label="PyTorch">{localInfo.torch_version || '-'}</Descriptions.Item>
              <Descriptions.Item label="Python">{localInfo.python_version || '-'}</Descriptions.Item>
              <Descriptions.Item label="总显存">
                {localNpus.reduce((s: number, n: any) => s + (n.hbm_total_mb || 0), 0) / 1024} GB
              </Descriptions.Item>
              <Descriptions.Item label={`${L.device}健康`}>
                {localNpus.every((n: any) => n.health === 'OK') ? '正常' : '异常'}
              </Descriptions.Item>
            </Descriptions>

            {localNpus.map((npu: any, i: number) => {
              const hbmPct = npu.hbm_total_mb ? (npu.hbm_used_mb / npu.hbm_total_mb * 100) : 0;
              return (
                <Card key={i} size="small" type="inner"
                  title={<Space><Tag color="blue">{L.device} #{npu.npu_id}</Tag><Text strong>{npu.name}</Text></Space>}>
                  <Row gutter={16}>
                    <Col xs={12} sm={6}>
                      <Statistic title={L.util} value={npu.ai_core_pct || 0} suffix="%"
                        prefix={<DashboardOutlined />} valueStyle={{ color: '#1677ff' }} />
                    </Col>
                    <Col xs={12} sm={6}>
                      <Statistic title="功耗" value={npu.power_w || 0} suffix="W"
                        prefix={<ThunderboltOutlined />} />
                    </Col>
                    <Col xs={12} sm={6}>
                      <Statistic title="温度" value={npu.temp_c || 0} suffix="°C"
                        prefix={<HeatMapOutlined />}
                        valueStyle={{ color: (npu.temp_c || 0) > 70 ? '#ff4d4f' : '#52c41a' }} />
                    </Col>
                    <Col xs={12} sm={6}>
                      <Statistic title={L.memory} value={`${npu.hbm_used_mb || 0}/${npu.hbm_total_mb || 0}`} suffix="MB" />
                    </Col>
                  </Row>
                  <Progress percent={hbmPct} size="small" style={{ marginTop: 8 }}
                    format={() => `${L.memory} ${hbmPct.toFixed(1)}%`}
                    strokeColor={hbmPct > 80 ? '#ff4d4f' : hbmPct > 50 ? '#faad14' : '#52c41a'} />
                </Card>
              );
            })}
          </Space>
        )}
      </Card>

      {agentNodes.length > 0 && (
        <Card title={<Space><ApiOutlined /> Agent 节点（反向连接）</Space>} style={{ marginBottom: 16 }}>
          <AntTable dataSource={agentNodes} rowKey="name" size="small" pagination={false}
            columns={[
              { title: '节点名称', dataIndex: 'name', key: 'name', render: (v: string) => <Text strong>{v}</Text> },
              { title: '状态', dataIndex: 'online', key: 'online', render: (v: boolean) => <Tag color={v ? 'green' : 'default'}>{v ? '在线' : '离线'}</Tag> },
              { title: `${L.device}信息`, key: 'info', render: (_: any, r: any) => {
                const info = r.info || {};
                return info.npu_count ? `${info.npu_count}x ${info.npu_model || L.device}` : '-';
              }},
              { title: '最后心跳', dataIndex: 'last_seen', key: 'last_seen', render: (v: number) => {
                if (!v) return '-';
                const ago = Math.floor(Date.now() / 1000 - v);
                return `${ago}秒前`;
              }},
              { title: '操作', key: 'action', render: (_: any, r: any) => (
                <Button size="small" type="link" onClick={() => handleAgentCommand(r.name)}>发送命令</Button>
              )},
            ]} />
        </Card>
      )}

      <Card title={<Space><CloudOutlined /> 算力节点</Space>} style={{ marginBottom: 16 }}
        extra={<Button type="primary" icon={<PlusOutlined />} onClick={() => setAddModalOpen(true)}>添加算力节点</Button>}>
        <NodeTable nodes={nodes} refreshing={refreshing} onRefresh={handleRefreshNode} />
      </Card>

      <Card title={<Space><SettingOutlined /> 调度策略</Space>}>
        {schedule && (
          <Space direction="vertical" style={{ width: '100%' }} size="middle">
            <Alert type="info" showIcon
              message={schedule.enabled ? '自动调度已启用' : '自动调度已关闭'}
              description={schedule.description || '根据策略自动分配训练/推理任务到算力节点'} />
            <Row gutter={16} align="middle">
              <Col>
                <Text strong>启用自动调度：</Text>
                <Switch checked={schedule.enabled} onChange={(v) => handleScheduleUpdate(v)}
                  style={{ marginLeft: 8 }} />
              </Col>
            </Row>
            <Row gutter={16}>
              <Col xs={24} sm={12}>
                <Text strong>调度策略：</Text>
                <Select value={schedule.strategy} style={{ width: 200, marginLeft: 8 }}
                  onChange={(v) => handleScheduleUpdate(schedule.enabled, v)}
                  options={[
                    { value: 'load_balance', label: '负载均衡（推荐）' },
                    { value: 'round_robin', label: '轮询分配' },
                    { value: 'priority', label: '优先级分配' },
                    { value: 'manual', label: '手动指定' },
                  ]} />
              </Col>
            </Row>
            <Descriptions size="small" column={2} bordered>
              <Descriptions.Item label="负载均衡">
                自动选择显存占用最低、算力空闲的节点执行任务
              </Descriptions.Item>
              <Descriptions.Item label="轮询分配">
                按节点列表顺序依次分配任务，不考虑负载
              </Descriptions.Item>
              <Descriptions.Item label="优先级分配">
                主节点优先，主节点满载后分配到从节点
              </Descriptions.Item>
              <Descriptions.Item label="手动指定">
                用户在提交任务时手动选择算力节点
              </Descriptions.Item>
            </Descriptions>
          </Space>
        )}
      </Card>

      <Modal title="添加算力节点" open={addModalOpen} onCancel={() => setAddModalOpen(false)}
        onOk={handleAdd} confirmLoading={adding} width={600} okText="添加" cancelText="取消">
        <Form form={addForm} layout="vertical" initialValues={{ port: 22, username: 'root', auth_type: 'key', role: 'slave' }}>
          <Alert type="warning" showIcon style={{ marginBottom: 16 }}
            message="SSH 端口配置说明"
            description="外部 SSH 端口（如 30017）映射到容器内部端口（如 2222）。自连接用 127.0.0.1 + 内部端口，外部连接用公网 IP + 外部端口。" />
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="name" label="节点名称" rules={[{ required: true }]}>
                <Input placeholder="如 国产算力节点-2" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="role" label="节点角色">
                <Select options={[
                  { value: 'master', label: '主节点 (master)' },
                  { value: 'slave', label: '从节点 (slave)' },
                ]} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={16}>
              <Form.Item name="host" label="IP 地址" rules={[{ required: true }]}>
                <Input placeholder="如 127.0.0.1 或 10.0.0.10" />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="port" label="SSH 端口" rules={[{ required: true }]}>
                <InputNumber style={{ width: '100%' }} placeholder="如 2222 或 30017" />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="username" label="用户名" rules={[{ required: true }]}>
            <Input placeholder="如 root" />
          </Form.Item>
          <Form.Item name="auth_type" label="认证方式">
            <Select options={[
              { value: 'key', label: '密钥认证 (PEM)' },
              { value: 'password', label: '密码认证' },
              { value: 'agent', label: 'Agent（HTTP）' },
            ]} />
          </Form.Item>
          <Form.Item noStyle shouldUpdate>
            {(f) => {
              const at = f.getFieldValue('auth_type');
              if (at === 'key') return (
                <Form.Item name="key_content" label="SSH 私钥内容 (PEM)">
                  <Input.TextArea rows={4} placeholder="粘贴 -----BEGIN RSA PRIVATE KEY----- ... 内容" />
                </Form.Item>
              );
              if (at === 'agent') return (
                <Form.Item name="password" label="Agent Token">
                  <Input.Password placeholder="Agent认证Token（可为空）" />
                </Form.Item>
              );
              return (
                <Form.Item name="password" label="密码">
                  <Input.Password placeholder="SSH 密码" />
                </Form.Item>
              );
            }}
          </Form.Item>
        </Form>
      </Modal>

      <Modal title="算力卡数限制" open={cardLimitOpen} onCancel={() => setCardLimitOpen(false)}
        onOk={handleSaveCardLimit} confirmLoading={cardLimitLoading} width={600} okText="保存" cancelText="取消">
        <Space direction="vertical" style={{ width: '100%' }} size="middle">
          <div>
            <Text strong>启用卡数限制：</Text>
            <Switch checked={limitEnabled} onChange={setLimitEnabled} style={{ marginLeft: 8 }} />
          </div>
          <div>
            <Text strong>最大可用卡数：</Text>
            <InputNumber min={1} max={32} value={maxCards} onChange={(v) => setMaxCards(v || 1)} style={{ marginLeft: 8 }} />
          </div>
          <Divider>时段限制</Divider>
          {timeLimits.map((tl: any, i: number) => (
            <Row key={i} gutter={8} align="middle">
              <Col span={6}>
                <Input value={tl.start} placeholder="如 09:00" onChange={(e) => {
                  const nt = [...timeLimits]; nt[i] = { ...tl, start: e.target.value }; setTimeLimits(nt);
                }} />
              </Col>
              <Col span={1}><Text>-</Text></Col>
              <Col span={6}>
                <Input value={tl.end} placeholder="如 18:00" onChange={(e) => {
                  const nt = [...timeLimits]; nt[i] = { ...tl, end: e.target.value }; setTimeLimits(nt);
                }} />
              </Col>
              <Col span={6}>
                <InputNumber min={0} max={32} value={tl.max} placeholder="最多卡数" onChange={(v) => {
                  const nt = [...timeLimits]; nt[i] = { ...tl, max: v || 0 }; setTimeLimits(nt);
                }} style={{ width: '100%' }} />
              </Col>
              <Col span={5}>
                <Button danger size="small" onClick={() => setTimeLimits(timeLimits.filter((_, j) => j !== i))}>删除</Button>
              </Col>
            </Row>
          ))}
          <Button type="dashed" block onClick={() => setTimeLimits([...timeLimits, { start: '', end: '', max: 4 }])}>
            + 添加时段限制
          </Button>
        </Space>
      </Modal>
    </div>
  );
};

const NodeTable: React.FC<{ nodes: any[]; refreshing: string; onRefresh: (id: string) => void }> = ({ nodes, refreshing, onRefresh }) => {
  if (nodes.length === 0) return <Empty description="暂无算力节点" />;
  return (
    <Row gutter={[16, 16]}>
      {nodes.map((n) => (
        <Col xs={24} sm={12} lg={8} key={n.id}>
          <Card size="small" hoverable
            title={<Space>
              {n.type === 'local' ? <DatabaseOutlined /> : <CloudOutlined />}
              <Text strong>{n.name}</Text>
            </Space>}
            extra={<Tag color={n.status === 'online' ? 'green' : 'default'}>{n.status}</Tag>}
            actions={[
              <Button size="small" type="link" icon={<ReloadOutlined />}
                loading={refreshing === n.id} onClick={() => onRefresh(n.id)}>刷新</Button>,
            ]}>
            <Descriptions size="small" column={1}>
              <Descriptions.Item label="类型">
                <Tag color={n.type === 'local' ? 'blue' : 'purple'}>{n.type === 'local' ? `本地${L.device}` : '远程服务器'}</Tag>
                {n.role && <Tag color={n.role === 'master' ? 'gold' : 'default'}>{n.role}</Tag>}
              </Descriptions.Item>
              {n.type === 'remote' && (
                <Descriptions.Item label="SSH 地址">{n.host}:{n.port}</Descriptions.Item>
              )}
              <Descriptions.Item label={`${L.device}型号`}>{n.npu_model || '-'}</Descriptions.Item>
              <Descriptions.Item label={`${L.device}数量`}>{n.npu_count || 0} 个</Descriptions.Item>
              {n.hbm_total_mb > 0 && (
                <Descriptions.Item label={L.memory}>
                  {n.hbm_used_mb}/{n.hbm_total_mb} MB
                  <Progress percent={n.hbm_total_mb ? n.hbm_used_mb / n.hbm_total_mb * 100 : 0} size="small" style={{ marginTop: 4 }} />
                </Descriptions.Item>
              )}
              {n.cann_version && (
                <Descriptions.Item label={L.toolkit}>{n.cann_version}</Descriptions.Item>
              )}
            </Descriptions>
          </Card>
        </Col>
      ))}
    </Row>
  );
};

export default ComputeManage;
