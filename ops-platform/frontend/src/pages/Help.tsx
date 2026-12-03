import { Card, Row, Col, Typography, Steps, Tag, Space, Divider, Alert } from 'antd';
import { ThunderboltOutlined, ExperimentOutlined, ShopOutlined, EditOutlined, RocketOutlined, DatabaseOutlined, BulbOutlined, BookOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';

const { Text, Title, Paragraph } = Typography;

export default function Help() {
  const navigate = useNavigate();

  const guides = [
    {
      icon: <ThunderboltOutlined />, title: '设备与算力', color: '#00d4ff', path: '/monitor',
      steps: [
        '平台启动时自动识别服务器算力设备，无需手工配置',
        '进入「监控大盘」查看算力利用率、显存、温度、功耗与历史趋势',
        '页面右上角「切换设备」可切换「自动识别 / 手动指定」，热生效无需重启',
        '管理员可在「系统设置 → 国产算力运行模式」查看工具链版本与当前支持的功能',
        '功能入口会按当前设备能力自动裁剪，不支持的入口会在页面上给出提示',
      ],
    },
    {
      icon: <ThunderboltOutlined />, title: '算子开发', color: '#1677ff', path: '/operator',
      steps: [
        '通用算子流程（所有设备可用）：编写算子代码 → 编译 → 剖析 → 对拍 → 基准',
        '预置算子库的代码会按当前设备自动适配，可直接选用',
        '设备原生算子流程（仅自研生态设备可用，页面会标注）：',
        '从样例库选择算子或编写自研算子代码',
        '点击「编译 / 剖析 / 对拍」完成编译、性能采集与精度比对',
        '使用「Tiling 生成器」生成 TilingCalc 函数',
        '使用「注册向导」生成 .info + PyTorch binding',
      ],
    },
    {
      icon: <ExperimentOutlined />, title: '模型训练', color: '#faad14', path: '/training',
      steps: [
        '进入「模型训练」，选择模型（如 YOLOv8n）',
        '选择数据集或上传自定义数据集（zip/tar.gz）',
        '设置训练参数：推荐 epochs≥50，batch=8',
        '点击「快速验证/标准训练/完整训练」预设按钮',
        '提交训练后查看实时日志、指标曲线、产物文件',
        '训练完成后在「模型库」查看训练好的模型',
      ],
    },
    {
      icon: <ShopOutlined />, title: '数据集广场', color: '#722ed1', path: '/market',
      steps: [
        '进入「数据集广场」，浏览 20+ 开源数据集',
        '按类别/关键词筛选，按下载量/评分排序',
        '点击「详情」查看数据集版本、标签、许可证',
        '勾选多个数据集后点击「批量导入」',
        '导入后在训练页面选择该数据集',
      ],
    },
    {
      icon: <EditOutlined />, title: '数据标注', color: '#13c2c2', path: '/annotate',
      steps: [
        '进入「数据标注」，新建标注项目',
        '选择标注类型（检测/OBB/分割/分类）',
        '使用视频片段标注工具进行帧级标注',
        '启动 AI 辅助审核自动检测标注错误',
        '导出为 COCO/YOLO/DOTA 格式',
      ],
    },
    {
      icon: <DatabaseOutlined />, title: '任务大厅', color: '#52c41a', path: '/tasks',
      steps: [
        '进入「任务大厅」，点击「发布任务」',
        '填写任务标题、描述、类型、预算',
        '设置难度、标签、总数据量',
        '发布后等待开发者认领',
        '认领后在线作业，提交成果',
        '验收通过后成果归档',
      ],
    },
    {
      icon: <RocketOutlined />, title: '模型部署', color: '#eb2f96', path: '/deploy',
      steps: [
        '进入「模型部署」，选择部署类型',
        '配置 batch size、精度（FP16/FP32/INT8）',
        '部署推理服务到国产算力设备',
        '使用仿真验证测试模型精度和性能',
        '生成端侧部署配置（边缘/服务器形态）',
        '转换模型格式（PT→OM）',
      ],
    },
  ];

  return (
    <div style={{ padding: '0 4px' }}>
      <Card style={{ marginBottom: 16 }}>
        <Title level={4} style={{ marginBottom: 4 }}><BookOutlined /> 快速入门指南</Title>
        <Text type="secondary">算子开发工作台 — 从数据到部署的全流程操作手册</Text>
      </Card>

      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        message="欢迎使用算子开发工作台"
        description="本平台提供算子开发、YOLO 训练、数据标注、模型部署的全流程能力。所有计算在服务器国产算力设备上真实运行，设备类型自动识别与适配。"
      />

      <Row gutter={[16, 16]}>
        {guides.map((g, i) => (
          <Col xs={24} lg={12} key={i}>
            <Card size="small" title={<Space>{g.icon}<span style={{ color: g.color }}>{g.title}</span></Space>}
              extra={<a onClick={() => navigate(g.path)} style={{ cursor: 'pointer' }}>前往 →</a>}>
              <Steps size="small" direction="vertical" current={-1}
                items={g.steps.map((s) => ({ title: <Text style={{ fontSize: 12 }}>{s}</Text> }))} />
            </Card>
          </Col>
        ))}
      </Row>

      <Card size="small" style={{ marginTop: 16 }} title={<Space><EditOutlined /> 标注编辑器快捷键</Space>}>
        <Alert type="info" showIcon style={{ marginBottom: 12 }}
          message="在手动标注界面中，支持以下键盘快捷键提升标注效率（对标 X-AnyLabeling）。在输入框中输入文字时不会触发快捷键。" />
        <Row gutter={16}>
          <Col xs={24} sm={12} lg={6}>
            <Card size="small" type="inner" title="图片切换" style={{ marginBottom: 12 }}>
              <Text style={{ fontSize: 13 }}>
                <Text keyboard>Q</Text> 上一张图片<br/>
                <Text keyboard>E</Text> 下一张图片<br/>
                <Text keyboard>←</Text> 上一张（同 Q）<br/>
                <Text keyboard>→</Text> 下一张（同 E）
              </Text>
            </Card>
          </Col>
          <Col xs={24} sm={12} lg={6}>
            <Card size="small" type="inner" title="编辑操作" style={{ marginBottom: 12 }}>
              <Text style={{ fontSize: 13 }}>
                <Text keyboard>Ctrl+Z</Text> 撤销<br/>
                <Text keyboard>Ctrl+Y</Text> 重做<br/>
                <Text keyboard>Ctrl+S</Text> 保存标注<br/>
                <Text keyboard>Ctrl+D</Text> 复制选中框<br/>
                <Text keyboard>Delete</Text> 删除选中框
              </Text>
            </Card>
          </Col>
          <Col xs={24} sm={12} lg={6}>
            <Card size="small" type="inner" title="画布缩放" style={{ marginBottom: 12 }}>
              <Text style={{ fontSize: 13 }}>
                <Text keyboard>+</Text> 放大画布<br/>
                <Text keyboard>-</Text> 缩小画布<br/>
                <Text keyboard>0</Text> 重置缩放（1:1）<br/>
                <Text keyboard>滚轮</Text> 缩放（鼠标）<br/>
                <Text keyboard>双击</Text> 2x 快速放大
              </Text>
            </Card>
          </Col>
          <Col xs={24} sm={12} lg={6}>
            <Card size="small" type="inner" title="标注框选择" style={{ marginBottom: 12 }}>
              <Text style={{ fontSize: 13 }}>
                <Text keyboard>A</Text> 选择上一个框<br/>
                <Text keyboard>D</Text> 选择下一个框<br/>
                <Text keyboard>Esc</Text> 取消选择<br/>
                <Text keyboard>拖拽</Text> 画新框<br/>
                <Text keyboard>角点</Text> 缩放框
              </Text>
            </Card>
          </Col>
        </Row>
        <Alert type="warning" showIcon style={{ marginTop: 8 }}
          message="注意：快捷键仅在手动标注弹窗打开时生效。当焦点在输入框（如类别名、描述）中时，快捷键不会触发，可正常输入文字。" />
      </Card>

      <Card size="small" style={{ marginTop: 16 }} title={<Space><BulbOutlined /> 常见问题</Space>}>
        <Row gutter={16}>
          <Col xs={24} lg={12}>
            <Paragraph>
              <Text strong>Q: 训练结果 mAP 全为 0？</Text>
              <br />
              <Text type="secondary">A: 确保训练 epochs ≥ 50（小数据集需要更多轮次）。AMP 已关闭以避免国产算力设备梯度溢出。标签格式需为 detect 格式（class cx cy w h）。</Text>
            </Paragraph>
            <Divider />
            <Paragraph>
              <Text strong>Q: 自研算子编译报错？</Text>
              <br />
              <Text type="secondary">A: 自研算子编译需要正确的工具链头文件路径。如果编译失败，系统会自动 fallback 到正则验证模式。</Text>
            </Paragraph>
          </Col>
          <Col xs={24} lg={12}>
            <Paragraph>
              <Text strong>Q: 国产算力利用率为 0？</Text>
              <br />
              <Text type="secondary">A: 确认设备管理命令可用且计算运行时已正确安装。可在「系统设置 - 国产算力运行模式」查看当前识别结果与计算设备编号；也可在监控大盘右上角点「切换设备」重新识别。</Text>
            </Paragraph>
            <Divider />
            <Paragraph>
              <Text strong>Q: 如何使用 MCP 工具？</Text>
              <br />
              <Text type="secondary">A: MCP Server 运行在端口 8765，提供 27 个工具供 MCP 客户端消费。在「工具目录」页面查看所有工具。</Text>
            </Paragraph>
          </Col>
        </Row>
      </Card>

      <Card size="small" style={{ marginTop: 16 }} title="技术栈">
        <Row gutter={16}>
          <Col xs={12} sm={6}>
            <Space direction="vertical"><Tag color="blue">后端</Tag><Text type="secondary">Python 3.12 + FastAPI</Text></Space>
          </Col>
          <Col xs={12} sm={6}>
            <Space direction="vertical"><Tag color="green">前端</Tag><Text type="secondary">React + TypeScript + Ant Design</Text></Space>
          </Col>
          <Col xs={12} sm={6}>
            <Space direction="vertical"><Tag color="orange">设备</Tag><Text type="secondary">自动识别国产算力设备</Text></Space>
          </Col>
          <Col xs={12} sm={6}>
            <Space direction="vertical"><Tag color="purple">工具链</Tag><Text type="secondary">按设备类型自动适配</Text></Space>
          </Col>
        </Row>
      </Card>
    </div>
  );
}