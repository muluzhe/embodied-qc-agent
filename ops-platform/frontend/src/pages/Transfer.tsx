import React, { useState, useEffect, useCallback } from 'react';
import { Card, Table, Button, Space, message, Upload, Input, Radio, Form, Select,
         Progress, Statistic, Row, Col, Tag, Tooltip, Modal, Typography, Divider,
         Breadcrumb, Spin, Alert } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  ReloadOutlined, FolderOutlined, FileOutlined, UploadOutlined, DownloadOutlined,
  CloudDownloadOutlined, DeleteOutlined, FolderOpenOutlined, ArrowLeftOutlined,
  EyeOutlined, CheckCircleOutlined, CloseCircleOutlined, ThunderboltOutlined,
  HomeOutlined, FolderAddOutlined, InboxOutlined, LinkOutlined,
} from '@ant-design/icons';
import {
  transferBrowse, transferCheck, transferUploadMultiple,
  transferRemoteDownload, transferTestSource, transferMkdir, transferDelete,
  transferPreview, fetchTransferSources, getTransferDownloadUrl, getTransferPreviewUrl,
} from '../api/client';
import type { TransferItem, TransferSource, TransferTestSourceResult } from '../api/types';

const { Text } = Typography;
const { Dragger } = Upload;

const formatSize = (bytes: number): string => {
  if (bytes === 0) return '-';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
};

const formatDate = (ts: number): string => {
  return new Date(ts * 1000).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
};

const Transfer: React.FC = () => {
  const [currentPath, setCurrentPath] = useState('');
  const [parentPath, setParentPath] = useState('');
  const [items, setItems] = useState<TransferItem[]>([]);
  const [loading, setLoading] = useState(false);


  const [mode, setMode] = useState<'local' | 'remote'>('local');
  const [uploadTarget, setUploadTarget] = useState('');
  const [uploading, setUploading] = useState(false);
  const [dragFiles, setDragFiles] = useState<File[]>([]);

  const [remoteUrl, setRemoteUrl] = useState('');
  const [remoteFilename, setRemoteFilename] = useState('');
  const [remoteTarget, setRemoteTarget] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TransferTestSourceResult | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [sources, setSources] = useState<TransferSource[]>([]);

  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewContent, setPreviewContent] = useState<{ type: string; content: string; name: string } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [checkResult, setCheckResult] = useState<{ exists: any[]; missing: string[] } | null>(null);
  const [checking, setChecking] = useState(false);

  const [mkdirOpen, setMkdirOpen] = useState(false);
  const [newDirName, setNewDirName] = useState('');

  const load = useCallback(async (path?: string) => {
    const p = path ?? currentPath;
    setLoading(true);
    try {
      const r = await transferBrowse(p);
      if (r.ok && r.items) {
        setItems(r.items);
        setCurrentPath(r.path || p);
        setParentPath(r.parent || '');
      } else {
        message.error(r.error || '浏览失败');
      }
    } catch (e: any) {
      message.error(`加载失败: ${e.message || e}`);
    }
    setLoading(false);
  }, [currentPath]);

  useEffect(() => { load(''); }, []);
  useEffect(() => {
    fetchTransferSources().then(r => { if (r.ok) setSources(r.sources || []); }).catch(() => {});
  }, []);

  const handleBrowse = (path: string) => { load(path); };

  const handleCheck = async () => {
    if (dragFiles.length === 0) { message.warning('请先选择要上传的文件'); return; }
    setChecking(true);
    try {
      const names = dragFiles.map(f => f.name);
      const r = await transferCheck(uploadTarget, names);
      if (r.ok) {
        setCheckResult({ exists: r.exists || [], missing: r.missing || [] });
        if ((r.exists || []).length > 0) {
          message.warning(`目标路径已有 ${(r.exists || []).length} 个同名文件`);
        } else {
          message.success('无重复文件，可以安全上传');
        }
      }
    } catch (e: any) { message.error(`检查失败: ${e.message || e}`); }
    setChecking(false);
  };

  const handleUpload = async () => {
    if (dragFiles.length === 0) { message.warning('请先选择文件'); return; }
    setUploading(true);
    try {
      const skipExisting = checkResult?.exists?.map(e => e.name) || [];
      const filesToUpload = dragFiles.filter(f => !skipExisting.includes(f.name));
      if (filesToUpload.length === 0) { message.info('所有文件已存在，已跳过'); setUploading(false); return; }
      const r = await transferUploadMultiple(filesToUpload, uploadTarget);
      if (r.ok) {
        message.success(`上传成功 ${r.count} 个文件`);
        setDragFiles([]);
        setCheckResult(null);
        load(uploadTarget);
      } else { message.error(r.error || '上传失败'); }
    } catch (e: any) { message.error(`上传异常: ${e.message || e}`); }
    setUploading(false);
  };

  const handleTestSource = async () => {
    if (!remoteUrl) { message.warning('请输入下载源 URL'); return; }
    setTesting(true);
    setTestResult(null);
    try {
      const r = await transferTestSource(remoteUrl);
      setTestResult(r);
      if (r.available) { message.success(`下载源可用，速度 ${r.speed_mbps} MB/s`); }
      else { message.warning(`下载源不可用: ${r.error || ''}`); }
    } catch (e: any) { message.error(`测试失败: ${e.message || e}`); }
    setTesting(false);
  };

  const handleRemoteDownload = async () => {
    if (!remoteUrl) { message.warning('请输入下载 URL'); return; }
    setDownloading(true);
    try {
      const r = await transferRemoteDownload(remoteUrl, remoteTarget, remoteFilename);
      if (r.ok) {
        message.success(`下载成功: ${r.filename} (${formatSize(r.size || 0)})`);
        load(remoteTarget);
      } else { message.error(r.error || '下载失败'); }
    } catch (e: any) { message.error(`下载异常: ${e.message || e}`); }
    setDownloading(false);
  };

  const handlePreview = async (item: TransferItem) => {
    setPreviewLoading(true);
    setPreviewOpen(true);
    try {
      const r = await transferPreview(item.path);
      if (r.ok && r.type === 'text') {
        setPreviewContent({ type: 'text', content: r.content, name: item.name });
      } else if (r.ok) {
        setPreviewContent({ type: 'file', content: '', name: item.name });
      } else {
        setPreviewContent({ type: 'error', content: r.error || '预览失败', name: item.name });
      }
    } catch (e: any) { setPreviewContent({ type: 'error', content: String(e), name: item.name }); }
    setPreviewLoading(false);
  };

  const handleDelete = async (item: TransferItem) => {
    Modal.confirm({
      title: `确认删除 ${item.name}?`,
      content: item.is_dir ? '该文件夹下所有内容将被删除' : `文件大小: ${formatSize(item.size)}`,
      okText: '删除', okType: 'danger', cancelText: '取消',
      onOk: async () => {
        try {
          const r = await transferDelete(item.path);
          if (r.ok) { message.success('已删除'); load(); }
          else { message.error(r.error || '删除失败'); }
        } catch (e: any) { message.error(`删除失败: ${e.message || e}`); }
      },
    });
  };

  const handleMkdir = async () => {
    if (!newDirName) { message.warning('请输入目录名'); return; }
    const fullPath = `${currentPath}/${newDirName}`;
    try {
      const r = await transferMkdir(fullPath);
      if (r.ok) { message.success('目录已创建'); setMkdirOpen(false); setNewDirName(''); load(); }
      else { message.error(r.error || '创建失败'); }
    } catch (e: any) { message.error(`创建失败: ${e.message || e}`); }
  };

  const columns: ColumnsType<TransferItem> = [
    {
      title: '名称', dataIndex: 'name', key: 'name',
      render: (name, r) => (
        <Space>
          {r.is_dir ? <FolderOutlined style={{ color: '#00d4ff' }} /> : <FileOutlined />}
          {r.is_dir ? (
            <a onClick={() => handleBrowse(r.path)} style={{ cursor: 'pointer' }}>{name}</a>
          ) : (
            <Text>{name}</Text>
          )}
        </Space>
      ),
    },
    { title: '大小', dataIndex: 'size', key: 'size', width: 100, render: (v, r) => r.is_dir ? '-' : formatSize(v) },
    { title: '修改时间', dataIndex: 'modified', key: 'modified', width: 140, render: (v) => formatDate(v) },
    {
      title: '操作', key: 'action', width: 150,
      render: (_, r) => (
        <Space size="small">
          {!r.is_dir && (
            <Tooltip title="预览">
              <Button size="small" icon={<EyeOutlined />} onClick={() => handlePreview(r)} />
            </Tooltip>
          )}
          {!r.is_dir && (
            <Tooltip title="下载">
              <Button size="small" icon={<DownloadOutlined />} href={getTransferDownloadUrl(r.path)} />
            </Tooltip>
          )}
          <Tooltip title="删除">
            <Button size="small" danger icon={<DeleteOutlined />} onClick={() => handleDelete(r)} />
          </Tooltip>
        </Space>
      ),
    },
  ];

  const pathSegments = currentPath.split('/').filter(Boolean);

  return (
    <div style={{ padding: '0 4px' }}>
      <Row gutter={[16, 16]}>
        {/* 左侧：服务器文件浏览器 */}
        <Col xs={24} lg={14}>
          <Card
            title={<Space><FolderOpenOutlined /> 服务器文件浏览</Space>}
            extra={
              <Space>
                <Button size="small" icon={<FolderAddOutlined />} onClick={() => setMkdirOpen(true)}>新建目录</Button>
                <Button size="small" icon={<ReloadOutlined />} onClick={() => load()} loading={loading}>刷新</Button>
              </Space>
            }
            styles={{ body: { padding: '12px' } }}
          >
            <Breadcrumb
              items={[
                { title: <a onClick={() => handleBrowse('')}><HomeOutlined /> 主目录</a> },
                ...pathSegments.slice(1).map((seg, i) => ({
                  title: <a onClick={() => handleBrowse('/' + pathSegments.slice(0, i + 2).join('/'))}>{seg}</a>,
                })),
              ]}
              style={{ marginBottom: 12 }}
            />
            {parentPath && (
              <Button size="small" icon={<ArrowLeftOutlined />} onClick={() => handleBrowse(parentPath)} style={{ marginBottom: 8 }}>
                返回上级
              </Button>
            )}
            <Table
              columns={columns}
              dataSource={items}
              rowKey="path"
              loading={loading}
              size="small"
              pagination={false}
              scroll={{ y: 500 }}
            />
          </Card>
        </Col>

        {/* 右侧：传输功能 */}
        <Col xs={24} lg={10}>
          <Card title={<Space><CloudDownloadOutlined /> 文件传输</Space>} styles={{ body: { padding: '16px' } }}>
            <Radio.Group value={mode} onChange={(e) => setMode(e.target.value)} style={{ marginBottom: 16 }} buttonStyle="solid">
              <Radio.Button value="local"><UploadOutlined /> 本地传输</Radio.Button>
              <Radio.Button value="remote"><CloudDownloadOutlined /> 远程下载</Radio.Button>
            </Radio.Group>

            {/* 本地传输 */}
            {mode === 'local' && (
              <div>
                <Form layout="vertical">
                  <Form.Item label="目标路径（服务器上的目录）">
                    <Input
                      value={uploadTarget}
                      onChange={(e) => setUploadTarget(e.target.value)}
                      placeholder="远端目标目录，如 /data/workspace"
                      addonAfter={
                        <Tooltip title="使用当前浏览目录">
                          <Button size="small" type="text" icon={<FolderOpenOutlined />} onClick={() => setUploadTarget(currentPath)} />
                        </Tooltip>
                      }
                    />
                  </Form.Item>
                </Form>

                <Dragger
                  multiple
                  showUploadList
                  fileList={dragFiles.map((f, i) => ({ uid: String(i), name: f.name, status: 'done', size: f.size } as any))}
                  beforeUpload={(file) => { setDragFiles(prev => [...prev, file]); return false; }}
                  onRemove={(file) => { setDragFiles(prev => prev.filter((_, i) => String(i) !== file.uid)); return true; }}
                  style={{ marginBottom: 12 }}
                >
                  <p className="ant-upload-drag-icon"><InboxOutlined /></p>
                  <p className="ant-upload-text">点击或拖拽文件到此区域上传</p>
                  <p className="ant-upload-hint">支持单个或批量文件上传</p>
                </Dragger>

                {checkResult && (
                  <Alert
                    type={checkResult.exists.length > 0 ? 'warning' : 'success'}
                    showIcon
                    style={{ marginBottom: 12 }}
                    message={
                      <div>
                        <div>已存在 {checkResult.exists.length} 个文件，缺失 {checkResult.missing.length} 个文件</div>
                        {checkResult.exists.length > 0 && (
                          <div style={{ marginTop: 4 }}>
                            {checkResult.exists.map(e => (
                              <Tag key={e.name} color="orange" style={{ marginBottom: 2 }}>{e.name} ({formatSize(e.size)})</Tag>
                            ))}
                          </div>
                        )}
                      </div>
                    }
                  />
                )}

                <Space style={{ width: '100%', justifyContent: 'space-between' }}>
                  <Button
                    icon={<CheckCircleOutlined />}
                    onClick={handleCheck}
                    loading={checking}
                    disabled={dragFiles.length === 0}
                  >
                    传输前检查
                  </Button>
                  <Button
                    type="primary"
                    icon={<UploadOutlined />}
                    onClick={handleUpload}
                    loading={uploading}
                    disabled={dragFiles.length === 0}
                  >
                    开始上传 ({dragFiles.length} 个文件)
                  </Button>
                </Space>
              </div>
            )}

            {/* 远程下载 */}
            {mode === 'remote' && (
              <div>
                <Form layout="vertical">
                  <Form.Item label="下载源 URL">
                    <Input
                      value={remoteUrl}
                      onChange={(e) => setRemoteUrl(e.target.value)}
                      placeholder="https://modelscope.cn/..."
                      addonBefore={<LinkOutlined />}
                    />
                  </Form.Item>

                  {sources.length > 0 && (
                    <Form.Item label="预设下载源">
                      <Select
                        placeholder="选择预设下载源"
                        onChange={(v) => setRemoteUrl(v)}
                        options={sources.map(s => ({ value: s.url, label: `${s.name} (${s.desc})` }))}
                      />
                    </Form.Item>
                  )}

                  <Button
                    icon={<ThunderboltOutlined />}
                    onClick={handleTestSource}
                    loading={testing}
                    disabled={!remoteUrl}
                    style={{ marginBottom: 12, width: '100%' }}
                  >
                    测试下载源（可用性 + 速度）
                  </Button>

                  {/* 速度测试结果可视化 */}
                  {testResult && (
                    <Card size="small" style={{ marginBottom: 12, background: '#f5f5f5' }}>
                      <Row gutter={8}>
                        <Col span={8}>
                          <Statistic
                            title="状态"
                            valueRender={() => testResult.available ?
                              <Tag color="success" icon={<CheckCircleOutlined />}>可用</Tag> :
                              <Tag color="error" icon={<CloseCircleOutlined />}>不可用</Tag>
                            }
                          />
                        </Col>
                        <Col span={8}>
                          <Statistic
                            title="下载速度"
                            value={testResult.available ? testResult.speed_mbps : 0}
                            suffix="MB/s"
                            valueStyle={{ color: testResult.available && (testResult.speed_mbps || 0) > 5 ? '#3f8600' : '#cf1322' }}
                          />
                        </Col>
                        <Col span={8}>
                          <Statistic
                            title="延迟"
                            value={testResult.available ? testResult.latency_ms : 0}
                            suffix="ms"
                          />
                        </Col>
                      </Row>
                      {testResult.available && (
                        <div style={{ marginTop: 8 }}>
                          <Progress
                            percent={Math.min(100, Math.round(((testResult.speed_mbps || 0) / 30) * 100))}
                            format={() => `${testResult.speed_mbps} MB/s`}
                            strokeColor={{ '0%': '#00d4ff', '100%': '#00ffaa' }}
                          />
                          <Text type="secondary" style={{ fontSize: 12 }}>
                            测试下载 {formatSize(testResult.size_bytes || 0)}，耗时 {testResult.time_total_s}s
                            {!testResult.available && `，错误: ${testResult.error}`}
                          </Text>
                        </div>
                      )}
                      {!testResult.available && (
                        <Alert type="error" message={testResult.error || '不可用'} style={{ marginTop: 8 }} />
                      )}
                    </Card>
                  )}

                  <Divider style={{ margin: '8px 0' }} />

                  <Form.Item label="保存文件名（可选）">
                    <Input
                      value={remoteFilename}
                      onChange={(e) => setRemoteFilename(e.target.value)}
                      placeholder="留空则从URL自动提取"
                    />
                  </Form.Item>
                  <Form.Item label="保存到（服务器目录）">
                    <Input
                      value={remoteTarget}
                      onChange={(e) => setRemoteTarget(e.target.value)}
                      placeholder="远端目标目录，如 /data/workspace"
                      addonAfter={
                        <Tooltip title="使用当前浏览目录">
                          <Button size="small" type="text" icon={<FolderOpenOutlined />} onClick={() => setRemoteTarget(currentPath)} />
                        </Tooltip>
                      }
                    />
                  </Form.Item>

                  <Button
                    type="primary"
                    icon={<CloudDownloadOutlined />}
                    onClick={handleRemoteDownload}
                    loading={downloading}
                    disabled={!remoteUrl}
                    style={{ width: '100%' }}
                  >
                    开始远程下载
                  </Button>
                </Form>
              </div>
            )}
          </Card>
        </Col>
      </Row>

      {/* 预览弹窗 */}
      <Modal
        open={previewOpen}
        onCancel={() => { setPreviewOpen(false); setPreviewContent(null); }}
        title={previewContent?.name}
        footer={null}
        width={800}
      >
        {previewLoading ? (
          <div style={{ textAlign: 'center', padding: 40 }}><Spin /></div>
        ) : previewContent?.type === 'text' ? (
          <Input.TextArea value={previewContent.content} readOnly style={{ height: 500, fontFamily: 'monospace' }} />
        ) : previewContent?.type === 'file' ? (
          <div style={{ textAlign: 'center' }}>
            <img src={getTransferPreviewUrl(previewContent.name)} style={{ maxWidth: '100%' }} alt={previewContent.name} />
          </div>
        ) : (
          <Alert type="error" message={previewContent?.content || '预览失败'} />
        )}
      </Modal>

      {/* 新建目录弹窗 */}
      <Modal
        open={mkdirOpen}
        onCancel={() => setMkdirOpen(false)}
        title="新建目录"
        onOk={handleMkdir}
        okText="创建"
        cancelText="取消"
      >
        <Text type="secondary">在 {currentPath} 下创建：</Text>
        <Input value={newDirName} onChange={(e) => setNewDirName(e.target.value)} placeholder="目录名" style={{ marginTop: 8 }} />
      </Modal>
    </div>
  );
};

export default Transfer;