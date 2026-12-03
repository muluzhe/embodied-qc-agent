import { useState, useEffect, useRef } from 'react';
import { Card, Row, Col, Button, Table, Tag, Space, message, Modal, Form, Input, InputNumber, Select, Statistic, Tabs, Empty, Spin, Alert, Typography } from 'antd';
import { PlusOutlined, DeleteOutlined, ApiOutlined, CodeOutlined, FolderOpenOutlined, CloudUploadOutlined, ReloadOutlined, DesktopOutlined } from '@ant-design/icons';
import { fetchServers, createServer, deleteServer, testServerConnection, listServerFiles, deployToServer, fetchServerStatus, updateServer, batchExecServers, batchUploadToServers, batchDeployServers } from '../api/client';

const { Text } = Typography;

const authLabel = (t: string) => t === 'key' ? '密钥' : t === 'agent' ? 'Agent' : '密码';

/** 去掉常见 ANSI 控制序列，避免终端里出现 [?2004h 之类乱码 */
const stripAnsi = (s: string) =>
  s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/\x1b[()][0-9A-Za-z]/g, '');

export default function ServerManager() {
  const [servers, setServers] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [form] = Form.useForm();
  const [selectedServer, setSelectedServer] = useState<any>(null);
  const [activeTab, setActiveTab] = useState('list');
  const [terminalOutput, setTerminalOutput] = useState('');
  const [terminalInput, setTerminalInput] = useState('');
  const [fileList, setFileList] = useState<any>(null);
  const [currentPath, setCurrentPath] = useState('~');
  const [fileLoading, setFileLoading] = useState(false);
  const [fileError, setFileError] = useState('');
  const [deploying, setDeploying] = useState(false);
  const [serverStatus, setServerStatus] = useState<any>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [testingId, setTestingId] = useState('');
  const [testResult, setTestResult] = useState<{ok: boolean; msg: string} | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const termRef = useRef<HTMLPreElement>(null);
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([]);
  const [tagFilter, setTagFilter] = useState<string | undefined>(undefined);
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchType, setBatchType] = useState<'exec' | 'upload' | 'deploy'>('exec');
  const [batchCmd, setBatchCmd] = useState('');
  const [batchLocal, setBatchLocal] = useState('');
  const [batchRemote, setBatchRemote] = useState('');
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchResult, setBatchResult] = useState<any>(null);
  const [tagEditServer, setTagEditServer] = useState<any>(null);
  const [tagEditValue, setTagEditValue] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const r = await fetchServers();
      if (r.ok) setServers(r.servers || []);
    } catch {} finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (termRef.current) termRef.current.scrollTop = termRef.current.scrollHeight;
  }, [terminalOutput]);
  useEffect(() => () => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
  }, []);

  const handleAdd = async () => {
    try {
      const vals = await form.validateFields();
      const r = await createServer(vals);
      if (r.ok) { message.success('添加成功'); setShowAdd(false); form.resetFields(); load(); }
      else { message.error(r.error || '添加失败'); }
    } catch {}
  };

  const handleDelete = async (id: string) => {
    Modal.confirm({
      title: '确认删除', content: '删除后不可恢复', okText: '删除', okType: 'danger',
      onOk: async () => {
        const r = await deleteServer(id);
        if (r.ok) { message.success('已删除'); load(); } else message.error('删除失败');
      },
    });
  };

  const handleTest = async (id: string) => {
    const srv = servers.find(s => s.id === id);
    setTestingId(id);
    setTestResult(null);
    const r = await testServerConnection(id);
    if (r.ok) {
      setTestResult({ ok: true, msg: `${srv?.name || '服务器'} 连接成功: ${r.output?.split('\n')[0] || ''}` });
      load();
    } else {
      setTestResult({ ok: false, msg: `${srv?.name || '服务器'} 连接失败: ${r.error || '未知错误'}` });
      load();
    }
    setTestingId('');
  };

  const sendToShell = (data: string) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      message.warning('终端未连接，请先点「连接终端」');
      return false;
    }
    ws.send(data);
    return true;
  };

  const handleExec = () => {
    if (!terminalInput.trim()) return;
    const cmd = terminalInput;
    setTerminalInput('');
    // 经 WebSocket 写入真实 SSH shell；远端会回显，本地不再假回显
    sendToShell(cmd.endsWith('\n') ? cmd : `${cmd}\n`);
  };

  const handleInterrupt = () => {
    sendToShell('\x03');
  };

  const connectTerminal = (server: any) => {
    setSelectedServer(server);
    setActiveTab('terminal');
    setTerminalOutput('正在连接远程 SSH shell...\r\n');
    setWsConnected(false);
    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.close();
      wsRef.current = null;
    }
    try {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const wsToken = encodeURIComponent(sessionStorage.getItem('ops_auth_token') || '');
      const wsBase = (window.location.pathname.match(/^\/[^/]+\/proxy\/\d+\//) || ['/'])[0];
      const ws = new WebSocket(`${proto}://${location.host}${wsBase}ws/terminal/${server.id}?token=${wsToken}`);
      ws.onopen = () => setWsConnected(true);
      ws.onmessage = (ev) => setTerminalOutput(prev => prev + stripAnsi(String(ev.data)));
      ws.onerror = () => {
        setWsConnected(false);
        setTerminalOutput(prev => prev + '\r\n*** WebSocket error ***\r\n');
      };
      ws.onclose = () => {
        setWsConnected(false);
        setTerminalOutput(prev => prev + '\r\n*** Disconnected ***\r\n');
      };
      wsRef.current = ws;
    } catch {
      message.error('终端连接失败');
      setWsConnected(false);
    }
  };

  const loadFiles = async (path: string) => {
    if (!selectedServer) return;
    setFileLoading(true);
    setFileError('');
    try {
      const r = await listServerFiles(selectedServer.id, path);
      if (r.ok) {
        setFileList(r);
        setCurrentPath(path);
      } else {
        setFileList({ ok: false, files: [] });
        setFileError(r.error || '加载失败');
        message.error(r.error || '加载失败');
      }
    } catch (e: any) {
      setFileList({ ok: false, files: [] });
      setFileError(String(e?.message || e || '加载失败'));
      message.error('加载失败');
    } finally {
      setFileLoading(false);
    }
  };

  const openFiles = (server: any, path = '~') => {
    setSelectedServer(server);
    setActiveTab('files');
    setCurrentPath(path);
    setFileLoading(true);
    setFileError('');
    listServerFiles(server.id, path).then((r) => {
      if (r.ok) {
        setFileList(r);
        setCurrentPath(path);
      } else {
        setFileList({ ok: false, files: [] });
        setFileError(r.error || '加载失败');
        message.error(r.error || '加载失败');
      }
    }).catch((e: any) => {
      setFileList({ ok: false, files: [] });
      setFileError(String(e?.message || e || '加载失败'));
    }).finally(() => setFileLoading(false));
  };

  const handleDeploy = async () => {
    if (!selectedServer) return;
    setDeploying(true);
    try {
      const r = await deployToServer(selectedServer.id, { sync_backend: true, sync_frontend: true, restart: true });
      if (r.ok) { message.success('部署完成'); setTerminalOutput(prev => prev + `\r\n*** Deploy Results ***\r\n${r.results?.join('\n')}\r\n`); }
      else { message.error(r.error || '部署失败'); }
    } catch {} finally { setDeploying(false); }
  };

  const handleStatus = async () => {
    if (!selectedServer) return;
    try {
      const r = await fetchServerStatus(selectedServer.id);
      if (r.ok) setServerStatus(r.info);
      else { message.error(r.error || '获取失败'); setServerStatus(null); }
    } catch {}
  };


  const allTags = Array.from(new Set(servers.flatMap((s: any) => (s.tags || []) as string[]))).sort();
  const filteredServers = tagFilter ? servers.filter((s: any) => (s.tags || []).includes(tagFilter)) : servers;

  const openBatch = (t: 'exec' | 'upload' | 'deploy') => {
    setBatchType(t);
    setBatchResult(null);
    setBatchOpen(true);
  };

  const runBatch = async () => {
    if (batchType === 'exec' && !batchCmd.trim()) { message.warning('请输入命令'); return; }
    if (batchType === 'upload' && (!batchLocal.trim() || !batchRemote.trim())) { message.warning('请填写本机路径与远端路径'); return; }
    setBatchRunning(true);
    try {
      let r: any;
      if (batchType === 'exec') r = await batchExecServers(selectedRowKeys, batchCmd);
      else if (batchType === 'upload') r = await batchUploadToServers(selectedRowKeys, batchLocal, batchRemote);
      else r = await batchDeployServers(selectedRowKeys, { sync_backend: true, sync_frontend: true, restart: true });
      setBatchResult(r);
      if (r.ok) message.success(`批量完成：${r.succeeded}/${r.total} 成功`);
      else message.warning(`批量完成：${r.succeeded}/${r.total} 成功`);
    } catch {
      message.error('批量操作失败');
    } finally { setBatchRunning(false); }
  };

  const openTagEdit = (s: any) => {
    setTagEditServer(s);
    setTagEditValue((s.tags || []).join(','));
  };

  const saveTags = async () => {
    if (!tagEditServer) return;
    const tags = tagEditValue.split(',').map((t) => t.trim()).filter(Boolean);
    const r = await updateServer(tagEditServer.id, { tags });
    if (r.ok) { message.success('标签已更新'); setTagEditServer(null); load(); }
    else message.error(r.error || '更新失败');
  };

  const openServer = (server: any) => {
    setSelectedServer(server);
    setActiveTab('detail');
    handleStatus();
  };

  return (
    <div>
      <Card title={<Space><DesktopOutlined /> 多服务器管理</Space>}
        extra={<Button type="primary" icon={<PlusOutlined />} onClick={() => setShowAdd(true)}>添加服务器</Button>}>
        {testResult && (
          <Alert type={testResult.ok ? 'success' : 'error'} showIcon closable onClose={() => setTestResult(null)}
            message={testResult.msg} style={{ marginBottom: 12 }} />
        )}
        <Tabs activeKey={activeTab} onChange={(k) => {
          setActiveTab(k);
          if (k === 'files' && selectedServer) loadFiles(currentPath || '~');
        }} items={[
          { key: 'list', label: <Space><DesktopOutlined /> 服务器列表</Space>, children: (
            <Spin spinning={loading}>
              <Space style={{ marginBottom: 12 }} wrap>
                <Select allowClear size="small" style={{ width: 200 }} placeholder="按标签筛选"
                  value={tagFilter} onChange={setTagFilter}
                  options={allTags.map((t) => ({ value: t, label: t }))} />
                <Button size="small" disabled={!selectedRowKeys.length} onClick={() => openBatch('exec')}>批量执行</Button>
                <Button size="small" disabled={!selectedRowKeys.length} onClick={() => openBatch('upload')}>批量分发文件</Button>
                <Button size="small" disabled={!selectedRowKeys.length} onClick={() => openBatch('deploy')}>批量部署</Button>
                <Button size="small" icon={<ReloadOutlined />} onClick={load}>刷新</Button>
                {selectedRowKeys.length > 0 && <Text type="secondary">已选 {selectedRowKeys.length} 台</Text>}
              </Space>
              {filteredServers.length === 0 ? <Empty description="暂无服务器，点击右上角添加" /> : (
                <Table
                  size="small"
                  rowKey="id"
                  dataSource={filteredServers}
                  pagination={false}
                  rowSelection={{ selectedRowKeys, onChange: (keys) => setSelectedRowKeys(keys as string[]) }}
                  columns={[
                    { title: '名称', dataIndex: 'name', key: 'name', render: (n: string, r: any) => <Space><Tag color={r.status === 'online' ? 'success' : 'default'}>{r.status}</Tag>{n}</Space> },
                    { title: '角色', dataIndex: 'role', key: 'role', render: (v: string) => <Tag color={v === 'master' ? 'gold' : 'blue'}>{v}</Tag> },
                    { title: '地址', key: 'host', render: (_: any, r: any) => `${r.host}:${r.port}` },
                    { title: '用户', dataIndex: 'username', key: 'user' },
                    { title: '认证', dataIndex: 'auth_type', key: 'auth', render: (v: string) => authLabel(v) },
                    {
                      title: '标签', key: 'tags', render: (_: any, r: any) => (
                        <Space wrap>
                          {(r.tags || []).map((t: string) => <Tag key={t} color="cyan">{t}</Tag>)}
                          <Button size="small" type="link" onClick={() => openTagEdit(r)}>编辑</Button>
                        </Space>
                      ),
                    },
                    {
                      title: '操作', key: 'op', render: (_: any, r: any) => (
                        <Space>
                          <Button size="small" type="link" icon={<ApiOutlined />} loading={testingId === r.id} onClick={() => handleTest(r.id)}>测试</Button>
                          <Button size="small" type="link" icon={<DesktopOutlined />} onClick={() => openServer(r)}>管理</Button>
                          <Button size="small" type="link" danger icon={<DeleteOutlined />} onClick={() => handleDelete(r.id)}>删除</Button>
                        </Space>
                      ),
                    },
                  ]}
                />
              )}
            </Spin>
          )},
          { key: 'detail', label: <Space><DesktopOutlined /> 服务器详情</Space>, children: selectedServer ? (
            <div>
              <Card title={`服务器：${selectedServer.name}`} extra={<Space>
                <Button icon={<CodeOutlined />} onClick={() => connectTerminal(selectedServer)}>终端</Button>
                <Button icon={<FolderOpenOutlined />} onClick={() => openFiles(selectedServer)}>文件</Button>
                <Button icon={<CloudUploadOutlined />} loading={deploying} onClick={handleDeploy}>部署同步</Button>
                <Button icon={<ReloadOutlined />} onClick={handleStatus}>刷新状态</Button>
              </Space>}>
                <Row gutter={16}>
                  <Col span={6}><Statistic title="状态" value={selectedServer.status} /></Col>
                  <Col span={6}><Statistic title="角色" value={selectedServer.role} /></Col>
                  <Col span={6}><Statistic title="地址" value={`${selectedServer.host}:${selectedServer.port}`} /></Col>
                  <Col span={6}><Statistic title="认证" value={authLabel(selectedServer.auth_type)} /></Col>
                </Row>
                {serverStatus && (
                  <Card size="small" type="inner" title="系统状态" style={{ marginTop: 16 }}>
                    <pre style={{ fontSize: 12, maxHeight: 300, overflow: 'auto', background: '#f5f5f5', padding: 12 }}>{serverStatus}</pre>
                  </Card>
                )}
              </Card>
            </div>
          ) : <Empty description="请从列表选择服务器" /> },
          { key: 'terminal', label: <Space><CodeOutlined /> 远程终端</Space>, children: selectedServer ? (
            <div>
              <Alert
                type={wsConnected ? 'success' : 'warning'}
                style={{ marginBottom: 8 }}
                message={
                  <Space wrap>
                    <span>{wsConnected
                      ? `交互式 SSH 已连接：${selectedServer.name} (${selectedServer.host}:${selectedServer.port})`
                      : `未连接或已断开：${selectedServer.name}`}</span>
                    <Button size="small" type="link" onClick={() => connectTerminal(selectedServer)}>重新连接</Button>
                  </Space>
                }
                description="输入经 WebSocket 写入远端 shell，支持 tail -f 等长命令；中断请点 Ctrl+C。"
              />
              <pre ref={termRef} style={{ background: '#1e1e1e', color: '#fff', padding: 12, height: 400, overflow: 'auto', fontSize: 13, fontFamily: 'Consolas, monospace', borderRadius: 4, whiteSpace: 'pre-wrap' }}>{terminalOutput || '等待连接...'}</pre>
              <Space.Compact style={{ width: '100%', marginTop: 8 }}>
                <Input
                  prefix="$"
                  value={terminalInput}
                  onChange={e => setTerminalInput(e.target.value)}
                  onPressEnter={handleExec}
                  disabled={!wsConnected}
                  placeholder={wsConnected ? '输入命令后回车（真实 SSH shell）' : '请先连接终端'}
                />
                <Button type="primary" onClick={handleExec} disabled={!wsConnected}>发送</Button>
                <Button danger onClick={handleInterrupt} disabled={!wsConnected}>Ctrl+C</Button>
              </Space.Compact>
            </div>
          ) : <Empty description="请从列表选择服务器" /> },
          { key: 'files', label: <Space><FolderOpenOutlined /> 文件管理</Space>, children: selectedServer ? (
            <div>
              <Card size="small" style={{ marginBottom: 12 }}>
                <Row align="middle" justify="space-between">
                  <Col>
                    <Space>
                      <Tag color={selectedServer.status === 'online' ? 'success' : 'default'}>{selectedServer.status}</Tag>
                      <Text strong>{selectedServer.name}</Text>
                      <Text type="secondary">{selectedServer.host}:{selectedServer.port}</Text>
                      <Text type="secondary">用户: {selectedServer.username}</Text>
                      {fileList?.via && <Tag>{fileList.via === 'sftp' ? 'SFTP' : 'SSH列目录'}</Tag>}
                    </Space>
                  </Col>
                  <Col><Text type="secondary">当前路径: {currentPath}</Text></Col>
                </Row>
              </Card>
              {fileError && (
                <Alert type="error" showIcon closable style={{ marginBottom: 12 }}
                  message="目录加载失败" description={fileError} onClose={() => setFileError('')} />
              )}
              <Space style={{ marginBottom: 12 }}>
                <Button size="small" onClick={() => {
                  const p = currentPath.replace(/\/+$/, '').split('/').slice(0, -1).join('/') || '/';
                  loadFiles(p);
                }}>上级目录</Button>
                <Button size="small" icon={<ReloadOutlined />} loading={fileLoading} onClick={() => loadFiles(currentPath)}>刷新</Button>
                <Button size="small" onClick={() => loadFiles('~')}>~</Button>
                <Button size="small" onClick={() => loadFiles('~/work')}>work</Button>
                <Button size="small" onClick={() => loadFiles('/cache')}>/cache</Button>
              </Space>
              <Spin spinning={fileLoading}>
                <Table
                  size="small"
                  locale={{ emptyText: fileError ? '加载失败' : '空目录' }}
                  dataSource={(fileList?.files || []).map((f: any, i: number) => ({ ...f, key: i }))}
                  pagination={{ pageSize: 50, hideOnSinglePage: true }}
                  columns={[
                    {
                      title: '名称', dataIndex: 'name', key: 'n',
                      render: (name: string, r: any) => r.is_dir
                        ? <a onClick={() => loadFiles(`${currentPath.replace(/\/$/, '')}/${name}`)}><FolderOpenOutlined /> {name}/</a>
                        : name,
                    },
                    { title: '大小', key: 's', width: 120, render: (_: any, r: any) => r.is_dir ? '-' : `${(r.size / 1024).toFixed(1)} KB` },
                    { title: '权限', dataIndex: 'permissions', key: 'p', width: 100 },
                  ]}
                />
              </Spin>
            </div>
          ) : <Empty description="请从列表选择服务器后打开文件管理" /> },
        ]} />
      </Card>

      <Modal title="添加服务器" open={showAdd} onOk={handleAdd} onCancel={() => setShowAdd(false)} width={550}>
        <Form form={form} layout="vertical">
          <Form.Item name="name" label="服务器名称" rules={[{ required: true }]}><Input placeholder="accel-server-2" /></Form.Item>
          <Form.Item name="host" label="主机地址" rules={[{ required: true }]}><Input placeholder="10.0.0.10" /></Form.Item>
          <Row gutter={8}>
            <Col span={12}><Form.Item name="port" label="端口" initialValue={22}><InputNumber min={1} max={65535} style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={12}><Form.Item name="username" label="用户名" initialValue="root"><Input /></Form.Item></Col>
          </Row>
          <Form.Item name="auth_type" label="认证方式" initialValue="password">
            <Select>
              <Select.Option value="password">密码</Select.Option>
              <Select.Option value="key">密钥文件</Select.Option>
              <Select.Option value="agent">Agent（HTTP）</Select.Option>
            </Select>
          </Form.Item>
          <Form.Item shouldUpdate noStyle>
            {() => {
              const at = form.getFieldValue('auth_type');
              if (at === 'key') return (
                <Form.Item name="key_content" label="密钥内容（PEM格式）"><Input.TextArea rows={5} placeholder="-----BEGIN RSA PRIVATE KEY-----&#10;..." /></Form.Item>
              );
              if (at === 'agent') return (
                <Form.Item name="password" label="Agent Token"><Input.Password placeholder="Agent认证Token（可为空）" /></Form.Item>
              );
              return (
                <Form.Item name="password" label="密码"><Input.Password /></Form.Item>
              );
            }}
          </Form.Item>
          <Form.Item name="role" label="角色" initialValue="slave">
            <Select><Select.Option value="master">主节点</Select.Option><Select.Option value="slave">从节点</Select.Option></Select>
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={batchType === 'exec' ? '批量执行命令' : batchType === 'upload' ? '批量分发文件' : '批量部署'}
        open={batchOpen}
        onOk={runBatch}
        confirmLoading={batchRunning}
        onCancel={() => setBatchOpen(false)}
        okText="执行"
        width={560}
      >
        <Alert type="info" showIcon style={{ marginBottom: 12 }}
          message={`将对选中的 ${selectedRowKeys.length} 台服务器执行`} />
        {batchType === 'exec' && (
          <Input.TextArea rows={4} value={batchCmd} onChange={(e) => setBatchCmd(e.target.value)} placeholder="如：uptime && df -h" />
        )}
        {batchType === 'upload' && (
          <>
            <Input style={{ marginBottom: 8 }} value={batchLocal} onChange={(e) => setBatchLocal(e.target.value)} placeholder="平台本机文件路径，如 /home/ma-user/work/ops-platform/dist.tar.gz" />
            <Input value={batchRemote} onChange={(e) => setBatchRemote(e.target.value)} placeholder="远端目标路径，如 /home/user/app/dist.tar.gz" />
          </>
        )}
        {batchType === 'deploy' && (
          <Text type="secondary">将同步后端与前端源码到各服务器并重启服务（耗时较长）。</Text>
        )}
        {batchResult && (
          <Card size="small" type="inner" title={`结果：${batchResult.succeeded}/${batchResult.total} 成功`} style={{ marginTop: 12, maxHeight: 240, overflow: 'auto' }}>
            {(batchResult.results || []).map((r: any, i: number) => (
              <div key={i} style={{ marginBottom: 6 }}>
                <Tag color={r.ok ? 'success' : 'error'}>{r.ok ? '成功' : '失败'}</Tag>
                <Text>{r.name}（{r.host || r.server_id}）</Text>
                {!r.ok && <Text type="danger"> {r.error}</Text>}
                {r.output && <pre style={{ fontSize: 11, margin: '4px 0', background: '#f5f5f5', padding: 6, maxHeight: 120, overflow: 'auto' }}>{r.output}</pre>}
              </div>
            ))}
          </Card>
        )}
      </Modal>

      <Modal title="编辑标签" open={!!tagEditServer} onOk={saveTags} onCancel={() => setTagEditServer(null)} okText="保存">
        <Text type="secondary">多个标签用英文逗号分隔，如：训练,910B,机房A</Text>
        <Input style={{ marginTop: 8 }} value={tagEditValue} onChange={(e) => setTagEditValue(e.target.value)} placeholder="标签1,标签2" />
      </Modal>
    </div>
  );
}
