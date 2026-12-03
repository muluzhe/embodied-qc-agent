import React, { useEffect, useState, useMemo } from 'react';
import {
  Card, Table, Tag, Typography, message, Row, Col, Statistic, Space,
  Modal, Input, Button, Descriptions, Tooltip, Divider, Select, Radio,
  Collapse, Badge,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  ToolOutlined, PlayCircleOutlined, LockOutlined, UnlockOutlined,
  ReloadOutlined, CheckCircleOutlined, SearchOutlined, AppstoreOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons';
import { fetchMcpTools, callMcpTool } from '../api/client';
import type { McpTool } from '../api/types';

const { Text, Paragraph } = Typography;

const WRITE_TOOLS = ['op_compile', 'op_profile', 'op_run', 'yolo_infer', 'yolo_train', 'obs_put', 'annotate_auto', 'model_quantize'];
const TOOL_CATEGORIES: Record<string, { label: string; color: string; icon: string }> = {
  npu: { label: '设备监控', color: 'blue', icon: '📊' },
  cann: { label: '自研算子', color: 'cyan', icon: '🔧' },
  op: { label: '算子', color: 'purple', icon: '⚙️' },
  yolo: { label: 'YOLO', color: 'magenta', icon: '🎯' },
  obs: { label: 'OBS', color: 'orange', icon: '☁️' },
  compat: { label: '兼容', color: 'green', icon: '✅' },
  dataset: { label: '数据集', color: 'geekblue', icon: '📁' },
  model: { label: '模型', color: 'volcano', icon: '🧠' },
  train: { label: '训练', color: 'gold', icon: '🔥' },
  annotate: { label: '标注', color: 'lime', icon: '✏️' },
  system: { label: '系统', color: 'gray', icon: '🖥️' },
};

function getCategory(name: string): string {
  if (name.startsWith('npu_')) return 'npu';
  if (name.startsWith('cann') || name.startsWith('chip')) return 'cann';
  if (name.startsWith('op_')) return 'op';
  if (name.startsWith('yolo_')) return 'yolo';
  if (name.startsWith('obs_')) return 'obs';
  if (name.startsWith('compat')) return 'compat';
  if (name.startsWith('dataset_')) return 'dataset';
  if (name.startsWith('model_')) return 'model';
  if (name.startsWith('train_')) return 'train';
  if (name.startsWith('annotate_')) return 'annotate';
  if (name.startsWith('system_') || name.startsWith('env_') || name.startsWith('log_')) return 'system';
  return 'system';
}

const Tools: React.FC = () => {
  const [tools, setTools] = useState<McpTool[]>([]);
  const [loading, setLoading] = useState(false);
  const [callModal, setCallModal] = useState<McpTool | null>(null);
  const [argsText, setArgsText] = useState('{}');
  const [callResult, setCallResult] = useState<string>('');
  const [calling, setCalling] = useState(false);

  const [searchText, setSearchText] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [permFilter, setPermFilter] = useState<string>('');
  const [viewMode, setViewMode] = useState<'table' | 'group'>('table');
  const [pageSize, setPageSize] = useState(10);

  useEffect(() => {
    setLoading(true);
    fetchMcpTools()
      .then(setTools)
      .catch((e) => message.error(`加载失败: ${e}`))
      .finally(() => setLoading(false));
  }, []);

  const handleCall = async () => {
    if (!callModal) return;
    setCalling(true);
    setCallResult('');
    try {
      const args = JSON.parse(argsText);
      const r = await callMcpTool(callModal.name, args);
      setCallResult(JSON.stringify(r, null, 2));
    } catch (e: any) {
      setCallResult(`错误: ${e.message || e}`);
    }
    setCalling(false);
  };

  const openCallModal = (tool: McpTool) => {
    setCallModal(tool);
    const props = tool.inputSchema?.properties || {};
    const defaults: Record<string, any> = {};
    for (const [k, v] of Object.entries(props)) {
      if ((v as any).default !== undefined) defaults[k] = (v as any).default;
    }
    setArgsText(JSON.stringify(defaults, null, 2));
    setCallResult('');
  };

  const isWrite = (name: string) => WRITE_TOOLS.includes(name);

  const filteredTools = useMemo(() => {
    let result = tools;
    if (searchText) {
      const q = searchText.toLowerCase();
      result = result.filter(t =>
        t.name.toLowerCase().includes(q) ||
        (t.description || '').toLowerCase().includes(q)
      );
    }
    if (categoryFilter) {
      result = result.filter(t => getCategory(t.name) === categoryFilter);
    }
    if (permFilter === 'read') {
      result = result.filter(t => !isWrite(t.name));
    } else if (permFilter === 'write') {
      result = result.filter(t => isWrite(t.name));
    }
    return result;
  }, [tools, searchText, categoryFilter, permFilter]);

  const groupedTools = useMemo(() => {
    const groups: Record<string, McpTool[]> = {};
    for (const t of filteredTools) {
      const cat = getCategory(t.name);
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(t);
    }
    return groups;
  }, [filteredTools]);

  const columns: ColumnsType<McpTool> = [
    {
      title: '工具名', dataIndex: 'name', key: 'name', fixed: 'left', width: 180,
      sorter: (a, b) => a.name.localeCompare(b.name),
      render: (t) => <Tag color="blue" style={{ fontFamily: 'monospace' }}>{t}</Tag>,
    },
    {
      title: '类别', key: 'category', width: 110,
      sorter: (a, b) => getCategory(a.name).localeCompare(getCategory(b.name)),
      render: (_, r) => {
        const cat = TOOL_CATEGORIES[getCategory(r.name)];
        return <Tag color={cat.color}>{cat.icon} {cat.label}</Tag>;
      },
    },
    {
      title: '权限', key: 'perm', width: 90, align: 'center',
      filters: [
        { text: '只读', value: 'read' },
        { text: '写操作', value: 'write' },
      ],
      onFilter: (value, r) => value === 'read' ? !isWrite(r.name) : isWrite(r.name),
      render: (_, r) => {
        const write = isWrite(r.name);
        return write
          ? <Tooltip title="写操作（需授权）"><Tag color="warning" icon={<LockOutlined />}>写</Tag></Tooltip>
          : <Tooltip title="只读"><Tag color="success" icon={<UnlockOutlined />}>读</Tag></Tooltip>;
      },
    },
    {
      title: '说明', dataIndex: 'description', key: 'description', ellipsis: true,
      render: (desc: string) => (
        <Tooltip title={desc} placement="topLeft">
          <Text style={{ fontSize: 12 }}>{desc}</Text>
        </Tooltip>
      ),
    },
    {
      title: '参数', key: 'params', width: 80, align: 'center',
      sorter: (a, b) => Object.keys(a.inputSchema?.properties || {}).length - Object.keys(b.inputSchema?.properties || {}).length,
      render: (_, r) => {
        const n = Object.keys(r.inputSchema?.properties || {}).length;
        return <Badge count={n} showZero style={{ backgroundColor: n > 0 ? '#1677ff' : '#d9d9d9' }} />;
      },
    },
    {
      title: '操作', key: 'action', width: 90, align: 'center', fixed: 'right',
      render: (_, r) => (
        <Button size="small" type="link" icon={<PlayCircleOutlined />} onClick={() => openCallModal(r)}>
          试调
        </Button>
      ),
    },
  ];

  const readCount = tools.filter((t) => !isWrite(t.name)).length;
  const writeCount = tools.length - readCount;
  const categories = new Set(tools.map((t) => getCategory(t.name)));
  const categoryOptions = Array.from(categories).map(cat => ({
    label: `${TOOL_CATEGORIES[cat]?.icon || ''} ${TOOL_CATEGORIES[cat]?.label || cat}`,
    value: cat,
  }));

  const renderGroupView = () => (
    <Collapse
      defaultActiveKey={Object.keys(groupedTools).slice(0, 3)}
      items={Object.entries(groupedTools)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([cat, catTools]) => {
          const info = TOOL_CATEGORIES[cat] || { label: cat, color: 'default', icon: '' };
          const catRead = catTools.filter(t => !isWrite(t.name)).length;
          const catWrite = catTools.length - catRead;
          return {
            key: cat,
            label: (
              <Space>
                <Tag color={info.color}>{info.icon} {info.label}</Tag>
                <Badge count={catTools.length} style={{ backgroundColor: '#1677ff' }} />
                <Text type="secondary" style={{ fontSize: 12 }}>{catRead} 只读 · {catWrite} 写</Text>
              </Space>
            ),
            children: (
              <Table
                columns={columns.filter(c => c.key !== 'category')}
                dataSource={catTools}
                rowKey="name"
                size="small"
                pagination={catTools.length > 10 ? { pageSize: 10, size: 'small' } : false}
                scroll={{ x: 600 }}
                expandable={{
                  expandedRowRender: (tool: McpTool) => {
                    const props = tool.inputSchema?.properties || {};
                    const required = tool.inputSchema?.required || [];
                    return (
                      <Descriptions size="small" column={1} bordered>
                        {Object.entries(props).map(([k, v]: [string, any]) => (
                          <Descriptions.Item key={k} label={
                            <Space>
                              <Text strong style={{ fontFamily: 'monospace' }}>{k}</Text>
                              {required.includes(k) && <Tag color="red">必填</Tag>}
                              <Tag>{v.type || 'any'}</Tag>
                            </Space>
                          }>
                            <Space direction="vertical" size={0}>
                              <Text>{v.description || '无描述'}</Text>
                              {v.default !== undefined && <Text type="secondary" style={{ fontSize: 12 }}>默认: {JSON.stringify(v.default)}</Text>}
                            </Space>
                          </Descriptions.Item>
                        ))}
                        {Object.keys(props).length === 0 && (
                          <Descriptions.Item label="无参数">该工具不接受任何参数</Descriptions.Item>
                        )}
                      </Descriptions>
                    );
                  },
                  rowExpandable: () => true,
                }}
              />
            ),
          };
        })}
    />
  );

  return (
    <div style={{ padding: '0 4px' }}>
      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col xs={12} sm={6}>
          <Card size="small">
            <Statistic title="工具总数" value={tools.length} prefix={<ToolOutlined />} valueStyle={{ color: '#1677ff' }} />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card size="small">
            <Statistic title="只读工具" value={readCount} prefix={<UnlockOutlined />} valueStyle={{ color: '#52c41a' }} />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card size="small">
            <Statistic title="写操作工具" value={writeCount} prefix={<LockOutlined />} valueStyle={{ color: '#faad14' }} />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card size="small">
            <Statistic title="类别数" value={categories.size} prefix={<CheckCircleOutlined />} />
          </Card>
        </Col>
      </Row>

      <Card
        title={
          <Space>
            <ToolOutlined /> MCP 工具目录
            <Tag color="blue">{filteredTools.length} / {tools.length}</Tag>
          </Space>
        }
        extra={
          <Radio.Group value={viewMode} onChange={(e) => setViewMode(e.target.value)} size="small" optionType="button" buttonStyle="solid">
            <Radio.Button value="table"><UnorderedListOutlined /> 表格</Radio.Button>
            <Radio.Button value="group"><AppstoreOutlined /> 分组</Radio.Button>
          </Radio.Group>
        }
      >
        <Space style={{ marginBottom: 16, width: '100%', justifyContent: 'space-between' }} wrap>
          <Space wrap>
            <Input
              placeholder="搜索工具名或说明"
              prefix={<SearchOutlined />}
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              allowClear
              style={{ width: 240 }}
            />
            <Select
              placeholder="类别筛选"
              value={categoryFilter || undefined}
              onChange={(v) => setCategoryFilter(v || '')}
              allowClear
              style={{ width: 150 }}
              options={categoryOptions}
            />
            <Select
              placeholder="权限筛选"
              value={permFilter || undefined}
              onChange={(v) => setPermFilter(v || '')}
              allowClear
              style={{ width: 120 }}
              options={[
                { label: '只读', value: 'read' },
                { label: '写操作', value: 'write' },
              ]}
            />
          </Space>
          {viewMode === 'table' && (
            <Space>
              <Text type="secondary">每页</Text>
              <Select
                value={pageSize}
                onChange={(v) => setPageSize(v)}
                size="small"
                style={{ width: 70 }}
                options={[
                  { label: '10', value: 10 },
                  { label: '20', value: 20 },
                  { label: '50', value: 50 },
                ]}
              />
              <Text type="secondary">条</Text>
            </Space>
          )}
        </Space>

        {viewMode === 'table' ? (
          <Table
            columns={columns}
            dataSource={filteredTools}
            rowKey="name"
            loading={loading}
            pagination={{
              pageSize,
              showSizeChanger: false,
              showTotal: (total) => `共 ${total} 个工具`,
              size: 'small',
            }}
            size="small"
            scroll={{ x: 800 }}
            expandable={{
              expandedRowRender: (tool: McpTool) => {
                const props = tool.inputSchema?.properties || {};
                const required = tool.inputSchema?.required || [];
                return (
                  <Descriptions size="small" column={1} bordered>
                    {Object.entries(props).map(([k, v]: [string, any]) => (
                      <Descriptions.Item key={k} label={
                        <Space>
                          <Text strong style={{ fontFamily: 'monospace' }}>{k}</Text>
                          {required.includes(k) && <Tag color="red">必填</Tag>}
                          <Tag>{v.type || 'any'}</Tag>
                        </Space>
                      }>
                        <Space direction="vertical" size={0}>
                          <Text>{v.description || '无描述'}</Text>
                          {v.default !== undefined && <Text type="secondary" style={{ fontSize: 12 }}>默认: {JSON.stringify(v.default)}</Text>}
                        </Space>
                      </Descriptions.Item>
                    ))}
                    {Object.keys(props).length === 0 && (
                      <Descriptions.Item label="无参数">该工具不接受任何参数</Descriptions.Item>
                    )}
                  </Descriptions>
                );
              },
              rowExpandable: () => true,
            }}
          />
        ) : (
          renderGroupView()
        )}
      </Card>

      <Modal
        title={<Space><PlayCircleOutlined /> 在线试调: {callModal?.name}</Space>}
        open={!!callModal} onCancel={() => setCallModal(null)}
        width={700} footer={[
          <Button key="cancel" onClick={() => setCallModal(null)}>关闭</Button>,
          <Button key="call" type="primary" icon={calling ? <ReloadOutlined /> : <PlayCircleOutlined />}
            loading={calling} onClick={handleCall}>执行</Button>,
        ]}
      >
        {callModal && (
          <div>
            <Paragraph type="secondary">{callModal.description}</Paragraph>
            <Divider style={{ margin: '8px 0' }} />
            <Text strong>参数（JSON）：</Text>
            <Input.TextArea
              value={argsText} onChange={(e) => setArgsText(e.target.value)}
              rows={6} style={{ fontFamily: 'monospace', marginTop: 8, marginBottom: 16 }}
            />
            {callResult && (
              <>
                <Text strong>结果：</Text>
                <Input.TextArea
                  value={callResult} readOnly rows={10}
                  style={{ fontFamily: 'monospace', marginTop: 8 }}
                />
              </>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};

export default Tools;
