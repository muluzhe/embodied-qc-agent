/** 具身智能数据转换页面 — 多模态 Tab 内容组件。
 *  独立模块，不依赖主 DataConvert 组件。
 */
import { useState, useEffect } from 'react';
import {
  Card, Row, Col, Button, Select, Input, Space, message, Typography,
  Tag, Statistic, Spin, Alert, Divider, InputNumber, Table, Collapse,
  Modal, Empty,
} from 'antd';
import {
  RobotOutlined, PlayCircleOutlined, EyeOutlined, FileTextOutlined,
  CheckCircleOutlined, CloseCircleOutlined, SwapOutlined,
  FolderOpenOutlined, FolderOutlined, FileOutlined,
} from '@ant-design/icons';
import {
  fetchEmbodiedFormats, previewEmbodiedSource,
  convertEmbodiedData, generateEmbodiedConfig, browseEmbodiedDir,
  autoDetectHdf5Fields,
  type EmbodiedFormat, type EmbodiedEpisodeInfo, type EmbodiedConvertResult,
  type BrowseDirItem,
} from '../api/embodied';

const { Text, Title, Paragraph } = Typography;

export default function EmbodiedConvert() {
  const [formats, setFormats] = useState<EmbodiedFormat[]>([]);
  const [converting, setConverting] = useState(false);
  const [previewing, setPreviewing] = useState(false);

  // 转换配置
  const [sourceType, setSourceType] = useState('robomimic');
  const [sourcePath, setSourcePath] = useState('');
  const [targetFormat, setTargetFormat] = useState('lerobot_v2');
  const [outputDir, setOutputDir] = useState('');
  const [fps, setFps] = useState(20);
  // 可选：VLA 标注文件（按 sub_episodes 切分 + 语言标注）
  const [annotationPath, setAnnotationPath] = useState('');

  // 字段自动检测
  const [detecting, setDetecting] = useState(false);
  const [detectedFields, setDetectedFields] = useState<Record<string, any> | null>(null);

  // YAML 配置（用户可编辑）
  const [configYaml, setConfigYaml] = useState('');
  const [yamlEditorVisible, setYamlEditorVisible] = useState(false);

  // 预览和结果
  const [previewData, setPreviewData] = useState<{ total: number; episodes: EmbodiedEpisodeInfo[] } | null>(null);
  const [convertResult, setConvertResult] = useState<EmbodiedConvertResult | null>(null);

  // 目录浏览器
  const [browseModalOpen, setBrowseModalOpen] = useState(false);
  const [browseTarget, setBrowseTarget] = useState<'source' | 'output' | 'annotation'>('source');
  const [browsePath, setBrowsePath] = useState('/');
  const [browseDirs, setBrowseDirs] = useState<BrowseDirItem[]>([]);
  const [browseFiles, setBrowseFiles] = useState<BrowseDirItem[]>([]);
  const [browseLoading, setBrowseLoading] = useState(false);
  const [browseParent, setBrowseParent] = useState('');

  const openBrowser = async (target: 'source' | 'output' | 'annotation', startPath?: string) => {
    setBrowseTarget(target);
    const path = startPath || '/';
    setBrowsePath(path);
    setBrowseModalOpen(true);
    setBrowseLoading(true);
    try {
      const r = await browseEmbodiedDir(path);
      if (r.ok) {
        setBrowseDirs(r.dirs || []);
        setBrowseFiles(r.files || []);
        setBrowseParent(r.parent || '');
      } else {
        message.error(r.error || '浏览目录失败');
      }
    } catch (e: any) {
      message.error(e.message || '浏览目录失败');
    }
    setBrowseLoading(false);
  };

  const navigateDir = async (path: string) => {
    setBrowsePath(path);
    setBrowseLoading(true);
    try {
      const r = await browseEmbodiedDir(path);
      if (r.ok) {
        setBrowseDirs(r.dirs || []);
        setBrowseFiles(r.files || []);
        setBrowseParent(r.parent || '');
      } else {
        message.error(r.error || '浏览目录失败');
      }
    } catch (e: any) {
      message.error(e.message || '浏览目录失败');
    }
    setBrowseLoading(false);
  };

  const selectDir = (path: string) => {
    if (browseTarget === 'source') {
      setSourcePath(path);
    } else if (browseTarget === 'annotation') {
      setAnnotationPath(path);
    } else {
      setOutputDir(path);
    }
    setBrowseModalOpen(false);
  };

  useEffect(() => {
    fetchEmbodiedFormats().then(r => setFormats(r.formats || [])).catch(() => {});
  }, []);

  // 判断当前源格式是否为特殊格式
  const currentFormat = formats.find(f => f.key === sourceType);
  const isSpecialFormat = currentFormat?.category === 'special';

  // 构建参数（用于预览和生成 YAML）
  const buildParams = () => {
    const params: Record<string, any> = {
      source_type: sourceType,
      source_path: sourcePath,
      target_format: targetFormat,
      output_dir: outputDir,
      fps,
    };
    if (annotationPath) {
      params.annotation_path = annotationPath;
    }
    return params;
  };

  // 检测字段 + 生成 YAML 配置
  const handleDetect = async () => {
    if (!sourcePath) {
      message.warning('请先输入源数据路径');
      return;
    }
    if (!isSpecialFormat && !sourcePath.endsWith('.hdf5') && !sourcePath.endsWith('.h5') && !sourcePath.endsWith('.hdf')) {
      message.warning('自动检测仅支持 HDF5 文件 (.hdf5/.h5)');
      return;
    }
    setDetecting(true);
    setDetectedFields(null);
    try {
      const r = await autoDetectHdf5Fields(sourcePath, sourceType);
      if (r.ok) {
        setDetectedFields(r);
        // 自动生成 YAML 配置（包含 features）
        const params = buildParams();
        // 添加检测到的字段映射（特殊格式如 AgiBot 的映射不生效，故不填）
        if (r.suggested_mapping && !isSpecialFormat) {
          params.field_mapping = r.suggested_mapping;
        }
        // 添加检测到的 features
        if ((r as any).features) {
          params.features = (r as any).features;
        }
        // 调用生成 YAML 端点
        const yamlR = await generateEmbodiedConfig(params);
        if (yamlR.ok) {
          setConfigYaml(yamlR.yaml);
          setYamlEditorVisible(true);
        }
        message.success(`检测完成！发现 ${r.total_datasets} 个数据集`);
      } else {
        message.error(r.error || '检测失败');
      }
    } catch (e: any) {
      message.error(e.message || '检测失败');
    }
    setDetecting(false);
  };

  // 手动生成 YAML 配置（不依赖检测）
  const handleGenerateConfig = async (useDetected: boolean = false) => {
    try {
      const params = buildParams();
      if (useDetected && detectedFields?.suggested_mapping) {
        params.field_mapping = detectedFields.suggested_mapping;
        if ((detectedFields as any).features) {
          params.features = (detectedFields as any).features;
        }
      }
      const r = await generateEmbodiedConfig(params);
      if (r.ok) {
        setConfigYaml(r.yaml);
        setYamlEditorVisible(true);
      }
    } catch (e: any) {
      message.error(e.message || '生成配置失败');
    }
  };

  const handlePreview = async () => {
    if (!sourcePath) { message.warning('请输入源数据路径'); return; }
    setPreviewing(true);
    setPreviewData(null);
    try {
      // 从 YAML 中提取 field_mapping
      let fieldMapping: Record<string, any> | undefined;
      if (configYaml) {
        try {
          const parsed = yamlParseSimple(configYaml);
          if (parsed.field_mapping) {
            fieldMapping = parsed.field_mapping;
          }
        } catch { /* ignore */ }
      }
      const r = await previewEmbodiedSource(sourceType, sourcePath, fieldMapping);
      if (r.ok) {
        setPreviewData({ total: r.total_episodes || 0, episodes: r.episodes || [] });
        message.success(`检测到 ${r.total_episodes} 个 episode`);
      } else {
        message.error(r.error || '预览失败');
      }
    } catch (e: any) {
      message.error(e.message || '预览失败');
    }
    setPreviewing(false);
  };

  const handleConvert = async () => {
    if (!sourcePath) { message.warning('请输入源数据路径'); return; }
    if (!outputDir) { message.warning('请输入输出目录'); return; }
    setConverting(true);
    setConvertResult(null);
    try {
      // 优先使用 YAML 配置
      if (configYaml) {
        const payload: Record<string, any> = { yaml: configYaml };
        if (annotationPath) {
          payload.annotation_path = annotationPath;
        }
        const r = await convertEmbodiedData(payload);
        setConvertResult(r);
        if (r.ok) {
          message.success(`转换完成：成功 ${r.success} / 失败 ${r.failed}`);
        } else {
          message.error(r.error || '转换失败');
        }
      } else {
        const params = buildParams();
        const r = await convertEmbodiedData(params);
        setConvertResult(r);
        if (r.ok) {
          message.success(`转换完成：成功 ${r.success} / 失败 ${r.failed}`);
        } else {
          message.error(r.error || '转换失败');
        }
      }
    } catch (e: any) {
      message.error(e.message || '转换失败');
    }
    setConverting(false);
  };

  const sourceFormatOptions = formats.map(f => ({
    value: f.key,
    label: f.name,
    category: f.category,
  }));
  const targetFormatOptions = formats
    .filter(f => f.category === 'base')
    .map(f => ({ value: f.key, label: f.name }));

  const renderFormatOption = (opt: any) => {
    const f = formats.find(f => f.key === opt.value);
    if (!f) return opt.label;
    return (
      <Space>
        <span>{f.name}</span>
        {f.category === 'special' && <Tag color="orange" style={{ fontSize: 10 }}>特殊格式(仅源)</Tag>}
      </Space>
    );
  };

  return (
    <div style={{ padding: '0 4px' }}>
      <Card style={{ marginBottom: 16 }}>
        <Title level={4} style={{ marginBottom: 4 }}><RobotOutlined /> 具身智能数据转换</Title>
        <Text type="secondary">Robomimic HDF5 / RLDS / LeRobot v2.1 / LeRobot v3 互相转换 — 配置驱动，流式逐 episode 处理</Text>
      </Card>

      {/* 转换配置 */}
      <Card title={<Space><SwapOutlined /> 转换配置</Space>} size="small" style={{ marginBottom: 16 }}>
        <Row gutter={[16, 12]}>
          <Col xs={24} sm={12} lg={6}>
            <Text>源格式：</Text>
            <Select
              value={sourceType}
              onChange={val => {
                setSourceType(val);
                // 切换格式时清空 YAML
                setConfigYaml('');
                setYamlEditorVisible(false);
              }}
              style={{ width: '100%' }}
              options={sourceFormatOptions}
              optionRender={renderFormatOption}
            />
          </Col>
          <Col xs={24} sm={12} lg={6}>
            <Text>目标格式：</Text>
            <Select value={targetFormat} onChange={setTargetFormat} style={{ width: '100%' }} options={targetFormatOptions} />
          </Col>
          <Col xs={24} sm={24} lg={12}>
            <Text>源数据路径：</Text>
            <Space.Compact style={{ width: '100%' }}>
              <Input value={sourcePath} onChange={e => setSourcePath(e.target.value)} placeholder="/data/demo.hdf5 或 /data/lerobot_dataset/" />
              <Button icon={<FolderOpenOutlined />} onClick={() => openBrowser('source', sourcePath || '/')} />
              <Button onClick={handleDetect} loading={detecting} disabled={isSpecialFormat || !sourcePath} style={{ whiteSpace: 'nowrap' }}>检测字段</Button>
            </Space.Compact>
            {detectedFields && detectedFields.detected && (
              <Card size="small" style={{ marginTop: 8, background: '#f6ffed' }}>
                <Space direction="vertical" size={2} style={{ width: '100%' }}>
                  <Text type="secondary" style={{ fontSize: 12 }}>自动检测结果（已生成 YAML 配置）：</Text>
                  <Text style={{ fontSize: 12 }}>
                    动作: <Tag color="blue">{detectedFields.detected.action || '?'}</Tag>
                    状态: <Tag color="green">{detectedFields.detected.state || '?'}</Tag>
                    相机: {Object.keys(detectedFields.detected.cameras || {}).length > 0
                      ? Object.keys(detectedFields.detected.cameras).map((k: string) => <Tag key={k} color="orange">{k}</Tag>)
                      : <Tag color="default">无</Tag>}
                  </Text>
                </Space>
              </Card>
            )}
          </Col>
          <Col xs={24} sm={24} lg={12}>
            <Text>输出目录：</Text>
            <Space.Compact style={{ width: '100%' }}>
              <Input value={outputDir} onChange={e => setOutputDir(e.target.value)} placeholder="/output/converted_dataset" />
              <Button icon={<FolderOpenOutlined />} onClick={() => openBrowser('output', outputDir || '/')} />
            </Space.Compact>
          </Col>
          <Col xs={24} sm={24} lg={12}>
            <Text>VLA 标注文件 <Text type="secondary" style={{ fontSize: 12 }}>（可选）：选择后按 sub_episodes 切分 episode 并附带语言标注</Text></Text>
            <Space.Compact style={{ width: '100%' }}>
              <Input value={annotationPath} onChange={e => setAnnotationPath(e.target.value)} placeholder="/data/vla_annotation.json  （留空则不切分）" />
              <Button icon={<FolderOpenOutlined />} onClick={() => openBrowser('annotation', annotationPath || '/')} />
            </Space.Compact>
          </Col>
          <Col xs={12} sm={6} lg={4}>
            <Text>FPS：</Text>
            <InputNumber value={fps} onChange={v => setFps(v || 20)} min={1} max={120} style={{ width: '100%' }} />
          </Col>
        </Row>
      </Card>

      {/* YAML 配置编辑器（特殊格式锁定，不显示） */}
      {yamlEditorVisible && !isSpecialFormat && (
        <Card
          title={<Space><FileTextOutlined /> YAML 配置（字段映射 + Features）</Space>}
          size="small"
          style={{ marginBottom: 16, border: '1px solid #1890ff' }}
        >
          <Text type="secondary" style={{ display: 'block', marginBottom: 8 }}>
            此配置由系统自动生成，您可以手动编辑。包含字段映射（field_mapping）和特征描述（features）。
          </Text>
          <Input.TextArea
            value={configYaml}
            onChange={e => setConfigYaml(e.target.value)}
            rows={12}
            style={{
              fontFamily: 'monospace',
              fontSize: 13,
              background: '#1e1e1e',
              color: '#d4d4d4',
              borderRadius: 4,
            }}
          />
          <Divider style={{ margin: '12px 0' }} />
          <Space>
            <Button icon={<EyeOutlined />} loading={previewing} onClick={handlePreview}>预览源数据</Button>
            <Button type="primary" icon={<PlayCircleOutlined />} loading={converting} onClick={handleConvert}>开始转换</Button>
            <Button onClick={() => handleGenerateConfig(true)}>重新生成配置</Button>
          </Space>
        </Card>
      )}

      {/* 未显示 YAML 时的简洁操作栏 */}
      {!yamlEditorVisible && (
        <Card size="small" style={{ marginBottom: 16 }}>
          <Space>
            <Button icon={<EyeOutlined />} loading={previewing} onClick={handlePreview}>预览源数据</Button>
            <Button type="primary" icon={<PlayCircleOutlined />} loading={converting} onClick={handleConvert}>开始转换</Button>
            <Button icon={<FileTextOutlined />} onClick={() => handleGenerateConfig(false)}>生成 YAML 配置</Button>
          </Space>
        </Card>
      )}

      {/* 预览结果 */}
      {previewing && (
        <Card size="small" style={{ marginBottom: 16 }}>
          <div style={{ textAlign: 'center', padding: 40 }}><Spin size="large" tip="正在扫描源数据..." /></div>
        </Card>
      )}

      {previewData && !previewing && (
        <Card title={<Space><EyeOutlined /> 源数据预览</Space>} size="small" style={{ marginBottom: 16 }}>
          <Row gutter={16} style={{ marginBottom: 16 }}>
            <Col span={8}><Statistic title="Episode 总数" value={previewData.total} /></Col>
            <Col span={8}><Statistic title="源格式" value={sourceType} /></Col>
            <Col span={8}><Statistic title="展示条数" value={previewData.episodes.length} /></Col>
          </Row>
          <Table
            size="small"
            pagination={{ pageSize: 10 }}
            dataSource={previewData.episodes.map((e, i) => ({ ...e, key: i }))}
            columns={[
              { title: 'ID', dataIndex: 'id', key: 'id', width: 80 },
              { title: 'Key', dataIndex: 'key', key: 'key', render: (v: string) => <Text code>{v}</Text> },
              { title: 'Steps', dataIndex: 'steps', key: 'steps', render: (v: number) => <Tag color="blue">{v}</Tag> },
            ]}
          />
        </Card>
      )}

      {/* 转换结果 */}
      {converting && (
        <Card size="small" style={{ marginBottom: 16 }}>
          <div style={{ textAlign: 'center', padding: 40 }}><Spin size="large" tip="正在转换数据..." /></div>
        </Card>
      )}

      {convertResult && !converting && (
        <Card
          title={<Space><CheckCircleOutlined /> 转换结果</Space>}
          size="small"
          style={{ marginBottom: 16 }}
        >
          {convertResult.ok ? (
            <>
              <Row gutter={16}>
                <Col xs={12} sm={6}><Statistic title="总 Episode" value={convertResult.total_episodes} /></Col>
                <Col xs={12} sm={6}><Statistic title="成功" value={convertResult.success} valueStyle={{ color: '#52c41a' }} prefix={<CheckCircleOutlined />} /></Col>
                <Col xs={12} sm={6}><Statistic title="失败" value={convertResult.failed} valueStyle={{ color: convertResult.failed ? '#ff4d4f' : undefined }} prefix={<CloseCircleOutlined />} /></Col>
                <Col xs={12} sm={6}><Statistic title="总 Steps" value={convertResult.total_steps} /></Col>
              </Row>
              <Divider />
              <Row gutter={16}>
                <Col xs={12} sm={8}><Statistic title="耗时" value={convertResult.elapsed} suffix="秒" /></Col>
                <Col xs={12} sm={8}>
                  <Text type="secondary">输出路径：</Text>
                  <div><Text code style={{ fontSize: 12, wordBreak: 'break-all' }}>{convertResult.output_path}</Text></div>
                </Col>
                <Col xs={12} sm={8}>
                  <Tag color="blue">{convertResult.source_type}</Tag>
                  <Text> → </Text>
                  <Tag color="green">{convertResult.target_format}</Tag>
                </Col>
              </Row>
              {convertResult.failed_episodes && convertResult.failed_episodes.length > 0 && (
                <>
                  <Divider />
                  <Alert
                    type="error"
                    message={`${convertResult.failed_episodes.length} 个 episode 转换失败`}
                    description={
                      <div style={{ maxHeight: 200, overflow: 'auto' }}>
                        {convertResult.failed_episodes.map((e, i) => (
                          <div key={i} style={{ marginBottom: 4 }}>
                            <Tag color="red">Episode {e.id}</Tag>
                            <Text type="secondary" style={{ fontSize: 12 }}>{e.error}</Text>
                          </div>
                        ))}
                      </div>
                    }
                  />
                </>
              )}
            </>
          ) : (
            <Alert type="error" message="转换失败" description={convertResult.error} />
          )}
        </Card>
      )}

      {/* 格式说明 */}
      <Card title="支持的格式说明" size="small">
        <Collapse
          items={formats.map(f => ({
            key: f.key,
            label: <Space><Tag color="cyan">{f.key}</Tag> {f.name}</Space>,
            children: <Paragraph type="secondary">{f.desc}</Paragraph>,
          }))}
        />
      </Card>

      {/* 目录浏览器 */}
      <Modal
        title={<Space><FolderOpenOutlined /> 选择目录</Space>}
        open={browseModalOpen}
        onCancel={() => setBrowseModalOpen(false)}
        footer={null}
        width={600}
      >
        <Space direction="vertical" style={{ width: '100%' }} size="small">
          <Space>
            <Button size="small" onClick={() => navigateDir('/')} disabled={browsePath === '/'}>根目录 /</Button>
            <Button size="small" onClick={() => navigateDir(browseParent)} disabled={!browseParent}>上级目录</Button>
          </Space>
          <Text strong>当前: {browsePath}</Text>
          <div style={{ maxHeight: 400, overflow: 'auto', border: '1px solid #d9d9d9', borderRadius: 6, padding: 8 }}>
            {browseLoading ? (
              <div style={{ textAlign: 'center', padding: 20 }}><Spin /></div>
            ) : browseDirs.length === 0 && browseFiles.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="空目录" />
            ) : (
              <>
                {browseDirs.map(d => (
                  <div
                    key={d.path}
                    style={{ padding: '4px 8px', cursor: 'pointer', borderRadius: 4, display: 'flex', alignItems: 'center', gap: 8 }}
                    onMouseEnter={e => (e.currentTarget.style.background = '#f0f0f0')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                    onClick={() => navigateDir(d.path)}
                  >
                    <FolderOutlined style={{ color: '#faad14' }} />
                    <Text>{d.name}</Text>
                  </div>
                ))}
                {browseFiles.map(f => (
                  <div
                    key={f.path}
                    style={{ padding: '4px 8px', borderRadius: 4, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
                    onMouseEnter={e => (e.currentTarget.style.background = '#f0f0f0')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                    onClick={() => selectDir(f.path)}
                    title="点击选中文文件"
                  >
                    <FileOutlined style={{ color: '#999' }} />
                    <Text type="secondary">{f.name}</Text>
                    <Text type="secondary" style={{ fontSize: 11 }}>{f.size ? `${(f.size / 1024).toFixed(1)} KB` : ''}</Text>
                  </div>
                ))}
              </>
            )}
          </div>
          <Space>
            <Button type="primary" onClick={() => selectDir(browsePath)}>选择当前目录</Button>
            <Button onClick={() => setBrowseModalOpen(false)}>取消</Button>
          </Space>
        </Space>
      </Modal>
    </div>
  );
}

/** 简易 YAML 解析（仅解析第一层 key-value，不依赖外部库） */
function yamlParseSimple(yaml: string): Record<string, any> {
  const result: Record<string, any> = {};
  const lines = yaml.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (!trimmed.includes(':')) continue;
    const colonIdx = trimmed.indexOf(':');
    const key = trimmed.slice(0, colonIdx).trim();
    const value = trimmed.slice(colonIdx + 1).trim();
    if (value && !value.startsWith('{') && !value.startsWith('[')) {
      result[key] = value;
    }
  }
  return result;
}