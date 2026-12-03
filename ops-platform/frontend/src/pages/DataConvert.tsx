import { useState, useEffect } from 'react';
import { Card, Row, Col, Button, Select, Table, Tag, Space, message, Typography, InputNumber, Empty, Checkbox, Spin, Image, Statistic, Progress, Modal } from 'antd';
import { SwapOutlined, ThunderboltOutlined, SplitCellsOutlined, PictureOutlined, TagOutlined, EyeOutlined, FileTextOutlined, FolderOpenOutlined, DownloadOutlined } from '@ant-design/icons';
import { fetchLabelFormats, fetchImageFormats, fetchAugmentStrategies, convertLabels, convertImages, augmentData, fetchConvertOutput, downloadConvertOutput, splitDataset, fetchAnnotateDatasets, fetchConvertDataTasks, visualizeConvert, fetchConvertSample } from '../api/client';

const { Text, Title } = Typography;

export default function DataConvert() {

  const [labelFormats, setLabelFormats] = useState<string[]>([]);
  const [imageFormats, setImageFormats] = useState<string[]>([]);
  const [augmentStrategies, setAugmentStrategies] = useState<any[]>([]);
  const [tasks, setTasks] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);

  const [labelSrc, setLabelSrc] = useState('coco');
  const [labelDst, setLabelDst] = useState('yolo');
  const [imgSrc, setImgSrc] = useState('jpg');
  const [imgDst, setImgDst] = useState('png');
  const [imgCount, setImgCount] = useState(100);
  const [augmentSelected, setAugmentSelected] = useState<string[]>(['hflip', 'color_jitter']);
  const [augmentImgCount, setAugmentImgCount] = useState(500);
  const [splitTotal, setSplitTotal] = useState(1000);
  const [splitTrain, setSplitTrain] = useState(0.8);
  const [splitVal, setSplitVal] = useState(0.1);

  const [vizLoading, setVizLoading] = useState(false);
  const [vizData, setVizData] = useState<any>(null);
  const [showOutputFiles, setShowOutputFiles] = useState(false);
  const [outputFiles, setOutputFiles] = useState<any[]>([]);
  const [outputDir, setOutputDir] = useState('');
  const [outputLoading, setOutputLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [currentTaskId, setCurrentTaskId] = useState('');
  const [vizType, setVizType] = useState('');
  const [convertDatasets, setConvertDatasets] = useState<any[]>([]);
  const [srcDataset, setSrcDataset] = useState('coco128');

  const load = () => {
    fetchLabelFormats().then(r => setLabelFormats(r.formats || [])).catch(() => {});
    fetchImageFormats().then(r => setImageFormats(r.formats || [])).catch(() => {});
    fetchAugmentStrategies().then(r => setAugmentStrategies(r.strategies || [])).catch(() => {});
    fetchAnnotateDatasets().then(r => setConvertDatasets(r.datasets || [])).catch(() => {});
    fetchConvertDataTasks().then(r => setTasks(r.tasks || [])).catch(() => {});
  };

  useEffect(() => { load(); }, []);

  const handleViewOutput = async (taskId: string) => {
    setShowOutputFiles(true);
    setOutputLoading(true);
    try {
      const r = await fetchConvertOutput(taskId);
      if (r.ok) {
        setOutputFiles(r.files || []);
        setOutputDir(r.output_dir || '');
        setCurrentTaskId(taskId);
      } else {
        message.error(r.error || '获取文件列表失败');
      }
    } catch (e: any) {
      message.error(e.message || '获取文件列表失败');
    }
    setOutputLoading(false);
  };

  const handleDownloadOutput = async (taskId: string) => {
    setDownloading(true);
    try {
      const blob = await downloadConvertOutput(taskId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `convert_${taskId}.zip`;
      a.click();
      URL.revokeObjectURL(url);
      message.success('导出成功');
    } catch (e: any) {
      message.error(e.message || '导出失败');
    }
    setDownloading(false);
  };

  const handleViz = async (type: string, params: any = {}) => {
    setVizLoading(true);
    setVizData(null);
    setVizType(type);
    try {
      const r = await visualizeConvert(type, params);
      if (r.ok) { setVizData(r); }
      else { message.error(r.error || '可视化失败'); }
    } catch (e: any) {
      message.error(`可视化失败: ${e.message}`);
    }
    setVizLoading(false);
  };

  const handleConvertLabels = async () => {
    setLoading(true); setResult(null);
    let sampleData: any = null;
    try {
      const sr = await fetchConvertSample();
      if (sr.ok) sampleData = sr.sample;
    } catch {}
    if (!sampleData) {
      sampleData = { images: [{ id: 1, file_name: 'test.jpg', width: 640, height: 640 }], annotations: [{ id: 1, image_id: 1, category_id: 1, bbox: [100, 100, 200, 200], area: 40000, iscrowd: 0 }], categories: [{ id: 1, name: 'object' }] };
    }
    const r = await convertLabels(labelSrc, labelDst, sampleData, ['object']);
    if (r.ok) { setResult(r.result); message.success(`标注格式转换完成：${labelSrc} → ${labelDst}`); handleViz('label', { src_format: labelSrc, dst_format: labelDst }); }
    else { message.error(r.error || '转换失败'); }
    setLoading(false); load();
  };

  const handleConvertImages = async () => {
    setLoading(true); setResult(null);
    const r = await convertImages(imgSrc, imgDst, imgCount, { dataset_name: srcDataset });
    if (r.ok) { setResult(r.result); message.success(`图片格式转换完成：${imgCount} 张 ${imgSrc} → ${imgDst}`); handleViz('image', { src_format: imgSrc, dst_format: imgDst, count: 4 }); }
    else { message.error(r.error || '转换失败'); }
    setLoading(false); load();
  };

  const handleAugment = async () => {
    if (!augmentSelected.length) { message.warning('请选择增强策略'); return; }
    setLoading(true); setResult(null);
    const r = await augmentData(augmentSelected, augmentImgCount, { dataset_name: srcDataset });
    if (r.ok) { setResult(r.result); message.success(`数据增强完成：${augmentImgCount} → ${r.result.output_count} 张`); handleViz('augment', { strategies: augmentSelected, count: 3 }); }
    else { message.error(r.error || '增强失败'); }
    setLoading(false); load();
  };

  const handleSplit = async () => {
    setLoading(true); setResult(null);
    const r = await splitDataset(splitTotal, splitTrain, splitVal, 1 - splitTrain - splitVal, { dataset_name: srcDataset });
    if (r.ok) { setResult(r.result); message.success(`数据集划分完成：${splitTotal} → ${r.result.train}/${r.result.val}/${r.result.test}`); handleViz('split', { total: splitTotal, train_ratio: splitTrain, val_ratio: splitVal, test_ratio: 1 - splitTrain - splitVal }); }
    else { message.error(r.error || '划分失败'); }
    setLoading(false); load();
  };

  const taskColumns = [
    { title: 'ID', dataIndex: 'id', key: 'id', width: 120, render: (v: string) => <Text code>{v}</Text> },
    { title: '类型', dataIndex: 'task_type', key: 'type', render: (t: string) => <Tag color="blue">{t}</Tag> },
    { title: '转换', key: 'conv', render: (_: any, r: any) => r.src_format ? `${r.src_format} → ${r.dst_format}` : '-' },
    { title: '输入数', dataIndex: 'input_count', key: 'in' },
    { title: '输出数', dataIndex: 'output_count', key: 'out' },
    { title: '状态', dataIndex: 'status', key: 'status', render: (s: string) => <Tag color={s === 'completed' ? 'success' : 'processing'}>{s}</Tag> },
    { title: '文件', key: 'files', width: 120, render: (_: any, r: any) => (
        <Space size={4}>
          <Button size="small" type="link" icon={<FolderOpenOutlined />} onClick={() => handleViewOutput(r.id)}>查看</Button>
          <Button size="small" type="link" icon={<DownloadOutlined />} onClick={() => handleDownloadOutput(r.id)}>导出</Button>
        </Space>
      )},
      { title: '可视化', key: 'viz', width: 80, render: (_: any, r: any) => (
      <Button size="small" type="link" icon={<EyeOutlined />} onClick={() => {
        if (r.task_type === 'label_format') handleViz('label', { src_format: r.src_format, dst_format: r.dst_format });
        else if (r.task_type === 'image_format') handleViz('image', { src_format: r.src_format, dst_format: r.dst_format, count: 4 });
        else if (r.task_type === 'data_augment') {
          try { const cfg = JSON.parse(r.config || '{}'); handleViz('augment', { strategies: cfg.strategies || ['hflip'], count: 3 }); } catch { handleViz('augment', { strategies: ['hflip'], count: 3 }); }
        }
        else if (r.task_type === 'dataset_split') {
          try { const res = JSON.parse(r.result || '{}'); handleViz('split', { total: res.total || 1000, train_ratio: res.ratios?.train || 0.8, val_ratio: res.ratios?.val || 0.1, test_ratio: res.ratios?.test || 0.1 }); } catch { handleViz('split', { total: 1000, train_ratio: 0.8, val_ratio: 0.1, test_ratio: 0.1 }); }
        }
      }}>查看</Button>
    )},
  ];

  const renderLabelViz = () => {
    if (!vizData) return null;
    const { before_images, after_labels, sample_count } = vizData;
    return (
      <div>
        <Row gutter={12}>
          <Col span={14}>
            <Card size="small" title={<Space><PictureOutlined /> 原始图片 + 标注框可视化 ({sample_count} 张)</Space>} styles={{ body: { background: '#0d0d0d' } }}>
              <Row gutter={[8, 8]}>
                {before_images?.map((img: any, i: number) => (
                  <Col span={12} key={i}>
                    <div style={{ position: 'relative' }}>
                      <Image src={img.data_url} width="100%" style={{ borderRadius: 4 }} />
                      <Text style={{ position: 'absolute', top: 4, left: 4, background: 'rgba(0,0,0,0.7)', color: '#fff', fontSize: 10, padding: '2px 6px', borderRadius: 3 }}>{img.name}</Text>
                    </div>
                  </Col>
                ))}
              </Row>
            </Card>
          </Col>
          <Col span={10}>
            <Card size="small" title={<Space><FileTextOutlined /> 转换后标注内容 (YOLO 格式)</Space>} styles={{ body: { background: '#0d0d0d' } }}>
              <div style={{ maxHeight: 400, overflow: 'auto' }}>
                {after_labels?.map((lbl: any, i: number) => (
                  <div key={i} style={{ marginBottom: 12 }}>
                    <Tag color="green" style={{ marginBottom: 4 }}>{lbl.name}</Tag>
                    <pre style={{ background: '#1a1a2e', color: '#d4d4d4', padding: 8, borderRadius: 4, fontSize: 11, lineHeight: 1.5, margin: 0, maxHeight: 120, overflow: 'auto' }}>
                      {lbl.content || '(空标注)'}
                    </pre>
                  </div>
                ))}
              </div>
            </Card>
          </Col>
        </Row>
      </div>
    );
  };

  const renderImageViz = () => {
    if (!vizData) return null;
    const { before_after, sample_count } = vizData;
    return (
      <Card size="small" title={`图片格式转换对比 (${sample_count} 张)`} styles={{ body: { background: '#0d0d0d' } }}>
        <Row gutter={[12, 12]}>
          {before_after?.map((item: any, i: number) => (
            <Col xs={24} sm={12} lg={6} key={i}>
              <div style={{ textAlign: 'center' }}>
                <Image src={item.before_url} width="100%" style={{ borderRadius: 4, marginBottom: 4 }} />
                <Space>
                  <Tag color="blue">{item.src_format.toUpperCase()} {Math.round(item.size_before / 1024)}KB</Tag>
                  <Text type="secondary">→</Text>
                  <Tag color="green">{item.dst_format.toUpperCase()} {Math.round(item.size_after / 1024)}KB</Tag>
                </Space>
                <div><Text type="secondary" style={{ fontSize: 11 }}>{item.name}</Text></div>
              </div>
            </Col>
          ))}
        </Row>
      </Card>
    );
  };

  const renderAugmentViz = () => {
    if (!vizData) return null;
    const { results } = vizData;
    return (
      <div>
        {results?.map((item: any, i: number) => (
          <Card key={i} size="small" title={`样本 ${i + 1}: ${item.name}`} style={{ marginBottom: 12 }} styles={{ body: { background: '#0d0d0d' } }}>
            <Row gutter={12}>
              <Col xs={24} sm={6} lg={4}>
                <div style={{ textAlign: 'center' }}>
                  <Image src={item.original_url} width="100%" style={{ borderRadius: 4 }} />
                  <Tag color="orange" style={{ marginTop: 4 }}>原始</Tag>
                </div>
              </Col>
              {item.augmented?.map((aug: any, j: number) => (
                <Col xs={24} sm={6} lg={4} key={j}>
                  <div style={{ textAlign: 'center' }}>
                    <Image src={aug.data_url} width="100%" style={{ borderRadius: 4 }} />
                    <Tag color="green" style={{ marginTop: 4 }}>{aug.label}</Tag>
                  </div>
                </Col>
              ))}
            </Row>
          </Card>
        ))}
      </div>
    );
  };

  const renderSplitViz = () => {
    if (!vizData) return null;
    const { total, train, val, test, train_ratio, val_ratio, test_ratio, sample_images } = vizData;
    const colors = ['#52c41a', '#1677ff', '#faad14'];
    return (
      <Row gutter={16}>
        <Col xs={24} lg={10}>
          <Card size="small" title="划分统计" styles={{ body: { background: '#0d0d0d' } }}>
            <Row gutter={16}>
              <Col span={8}><Statistic title="训练集" value={train} suffix={`(${(train_ratio * 100).toFixed(0)}%)`} valueStyle={{ color: colors[0] }} /></Col>
              <Col span={8}><Statistic title="验证集" value={val} suffix={`(${(val_ratio * 100).toFixed(0)}%)`} valueStyle={{ color: colors[1] }} /></Col>
              <Col span={8}><Statistic title="测试集" value={test} suffix={`(${(test_ratio * 100).toFixed(0)}%)`} valueStyle={{ color: colors[2] }} /></Col>
            </Row>
            <div style={{ marginTop: 16 }}>
              <div style={{ display: 'flex', height: 30, borderRadius: 4, overflow: 'hidden' }}>
                <div style={{ width: `${train_ratio * 100}%`, background: colors[0], display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontSize: 12 }}>Train {train}</Text></div>
                <div style={{ width: `${val_ratio * 100}%`, background: colors[1], display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontSize: 12 }}>Val {val}</Text></div>
                <div style={{ width: `${test_ratio * 100}%`, background: colors[2], display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontSize: 12 }}>Test {test}</Text></div>
              </div>
            </div>
            <div style={{ marginTop: 16 }}>
              <Progress percent={100} success={{ percent: train_ratio * 100, strokeColor: colors[0] }} strokeColor={colors[1]} format={() => `总计 ${total} 张`} />
            </div>
          </Card>
        </Col>
        <Col xs={24} lg={14}>
          <Card size="small" title="样本图片预览" styles={{ body: { background: '#0d0d0d' } }}>
            <Row gutter={[8, 8]}>
              {sample_images?.map((url: string, i: number) => (
                <Col xs={8} sm={6} lg={4} key={i}>
                  <Image src={url} width="100%" style={{ borderRadius: 4 }} />
                </Col>
              ))}
            </Row>
          </Card>
        </Col>
      </Row>
    );
  };

  return (
    <div style={{ padding: '0 4px' }}>
      <Card style={{ marginBottom: 16 }}>
        <Title level={4} style={{ marginBottom: 4 }}><SwapOutlined /> 数据转换</Title>
        <Text type="secondary">标注格式转换 / 图片格式转换 / 数据增强 / 数据集划分 — COCO↔YOLO↔DOTA 互转</Text>
      </Card>

      <Row gutter={16}>
        <Col xs={24} lg={12} style={{ marginBottom: 16 }}>
          <Card title={<Space><TagOutlined /> 标注格式转换</Space>} size="small">
            <Space direction="vertical" style={{ width: '100%' }} size={12}>
              <Space>
                <Select value={labelSrc} onChange={setLabelSrc} style={{ width: 120 }} options={labelFormats.map(f => ({ value: f, label: f }))} />
                <Text>→</Text>
                <Select value={labelDst} onChange={setLabelDst} style={{ width: 120 }} options={labelFormats.map(f => ({ value: f, label: f }))} />
                <Button type="primary" loading={loading} onClick={handleConvertLabels}>转换</Button>
              </Space>
              <Text type="secondary" style={{ fontSize: 12 }}>支持 COCO/YOLO/YOLO-OBB/DOTA/VOC/CSV 格式互转</Text>
            </Space>
          </Card>
        </Col>
        <Col xs={24} lg={12} style={{ marginBottom: 16 }}>
          <Card title={<Space><PictureOutlined /> 图片格式转换</Space>} size="small">
            <Space direction="vertical" style={{ width: '100%' }} size={12}>
              <Space>
                <Select value={imgSrc} onChange={setImgSrc} style={{ width: 100 }} options={imageFormats.map(f => ({ value: f, label: f.toUpperCase() }))} />
                <Text>→</Text>
                <Select value={imgDst} onChange={setImgDst} style={{ width: 100 }} options={imageFormats.map(f => ({ value: f, label: f.toUpperCase() }))} />
                <InputNumber value={imgCount} onChange={v => setImgCount(v || 0)} min={1} style={{ width: 80 }} />
                <Button type="primary" loading={loading} onClick={handleConvertImages}>转换</Button>
              </Space>
              <Space>
                <Text>源数据集：</Text>
                <Select value={srcDataset} onChange={setSrcDataset} style={{ width: 200 }} options={convertDatasets.map(ds => ({ value: ds.name, label: `${ds.name} (${ds.total_count}图)` }))} />
              </Space>
              <Text type="secondary" style={{ fontSize: 12 }}>支持 JPG/PNG/BMP/TIFF/WEBP 格式互转</Text>
            </Space>
          </Card>
        </Col>
      </Row>

      <Card title={<Space><ThunderboltOutlined /> 数据增强</Space>} size="small" style={{ marginBottom: 16 }}>
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          <Space>
            <Text>源数据集：</Text>
            <Select value={srcDataset} onChange={setSrcDataset} style={{ width: 240 }} options={convertDatasets.map(ds => ({ value: ds.name, label: `${ds.name} (${ds.total_count}图, ${ds.classes?.length || 0}类)` }))} />
          </Space>
          <Checkbox.Group value={augmentSelected} onChange={v => setAugmentSelected(v as string[])}>
            <Row>
              {augmentStrategies.map(s => (
                <Col xs={12} sm={8} lg={6} key={s.key} style={{ marginBottom: 4 }}>
                  <Checkbox value={s.key}><Text style={{ fontSize: 12 }}>{s.name}</Text></Checkbox>
                </Col>
              ))}
            </Row>
          </Checkbox.Group>
          <Space>
            <Text>图片数量：</Text>
            <InputNumber value={augmentImgCount} onChange={v => setAugmentImgCount(v || 0)} min={1} />
            <Button type="primary" loading={loading} onClick={handleAugment}>执行增强</Button>
            {augmentSelected.length > 0 && <Tag color="blue">预计输出 {augmentImgCount * augmentSelected.length} 张</Tag>}
          </Space>
        </Space>
      </Card>

      <Card title={<Space><SplitCellsOutlined /> 数据集划分</Space>} size="small" style={{ marginBottom: 16 }}>
        <Space wrap>
          <Text>源数据集：</Text>
          <Select value={srcDataset} onChange={setSrcDataset} style={{ width: 240 }} options={convertDatasets.map(ds => ({ value: ds.name, label: `${ds.name} (${ds.total_count}图, ${ds.classes?.length || 0}类)` }))} />
          <Text>总数：</Text><InputNumber value={splitTotal} onChange={v => setSplitTotal(v || 0)} min={1} />
          <Text>训练：</Text><InputNumber value={splitTrain} onChange={v => setSplitTrain(v || 0)} min={0} max={1} step={0.05} />
          <Text>验证：</Text><InputNumber value={splitVal} onChange={v => setSplitVal(v || 0)} min={0} max={1} step={0.05} />
          <Text>测试：{(1 - splitTrain - splitVal).toFixed(2)}</Text>
          <Button type="primary" loading={loading} onClick={handleSplit}>执行划分</Button>
        </Space>
      </Card>

      {result && (
        <Card title="转换结果（原始数据）" size="small" style={{ marginBottom: 16 }}>
          <pre style={{ background: '#1e1e1e', color: '#d4d4d4', padding: 12, borderRadius: 4, fontSize: 12, maxHeight: 200, overflow: 'auto' }}>
            {JSON.stringify(result, null, 2)}
          </pre>
          {result?.output_dir && (
            <div style={{ marginTop: 8 }}>
              <Text type="secondary">输出路径：</Text>
              <Text code>{result.output_dir}</Text>
              <Space style={{ marginLeft: 12 }}>
                <Button size="small" icon={<FolderOpenOutlined />} onClick={() => handleViewOutput(result.task_id || currentTaskId)}>查看文件</Button>
                <Button size="small" type="primary" icon={<DownloadOutlined />} loading={downloading} onClick={() => handleDownloadOutput(result.task_id || currentTaskId)}>导出 ZIP</Button>
              </Space>
            </div>
          )}
        </Card>
      )}

      {(vizLoading || vizData) && (
        <Card
          title={<Space><EyeOutlined /> 转换结果可视化 {vizType && <Tag color="cyan">{vizType}</Tag>}</Space>}
          size="small"
          style={{ marginBottom: 16 }}
        >
          {vizLoading ? (
            <div style={{ textAlign: 'center', padding: 40 }}><Spin size="large" tip="正在生成可视化结果..." /></div>
          ) : (
            <>
              {vizType === 'label' && renderLabelViz()}
              {vizType === 'image' && renderImageViz()}
              {vizType === 'augment' && renderAugmentViz()}
              {vizType === 'split' && renderSplitViz()}
            </>
          )}
        </Card>
      )}

      <Card title="转换任务历史">
        <Table columns={taskColumns} dataSource={tasks.map((t, i) => ({ ...t, key: i }))} pagination={{ pageSize: 10 }} size="small" locale={{ emptyText: <Empty description="暂无转换任务" /> }} />
      </Card>

      <Modal title="输出文件列表" open={showOutputFiles} onCancel={() => setShowOutputFiles(false)} width={800}
        footer={[
          <Button key="close" onClick={() => setShowOutputFiles(false)}>关闭</Button>,
          currentTaskId && <Button key="download" type="primary" icon={<DownloadOutlined />} loading={downloading} onClick={() => handleDownloadOutput(currentTaskId)}>导出全部 ZIP</Button>,
        ]}>
        {outputLoading ? <div style={{ textAlign: 'center', padding: 40 }}>加载中...</div> : (
          <>
            <div style={{ marginBottom: 12 }}>
              <Text type="secondary">输出目录：</Text>
              <Text code>{outputDir}</Text>
              <Tag color="blue" style={{ marginLeft: 8 }}>{outputFiles.length} 个文件</Tag>
            </div>
            <Table
              columns={[
                { title: '文件路径', dataIndex: 'path', key: 'path', render: (v: string) => <Text code style={{ fontSize: 12 }}>{v}</Text> },
                { title: '大小', dataIndex: 'size_str', key: 'size', width: 100 },
              ]}
              dataSource={outputFiles.map((f: any, i: number) => ({ ...f, key: i }))}
              pagination={{ pageSize: 10 }}
              size="small"
            />
          </>
        )}
      </Modal>
    </div>
  );
}
