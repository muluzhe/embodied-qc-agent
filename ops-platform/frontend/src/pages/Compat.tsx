import React, { useState, useEffect, useMemo } from 'react';
import {
  Card, Table, Tag, Typography, Row, Col, Statistic, Space, Tooltip,
  Progress, Descriptions, Alert, Divider, Select, Empty,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  CheckCircleOutlined, CloseCircleOutlined, WarningOutlined,
  ApiOutlined, DeploymentUnitOutlined, SafetyCertificateOutlined,
} from '@ant-design/icons';
import { fetchCompatMatrix } from '../api/client';
import type { ChipInfo, OpCompat } from '../api/types';
import { useDevice } from '../device/DeviceContext';
import { L } from '../device/labels';

const { Text, Paragraph } = Typography;

const STATUS_ICON: Record<string, { icon: React.ReactNode; color: string; label: string }> = {
  full: { icon: <CheckCircleOutlined />, color: '#52c41a', label: '完整支持' },
  partial: { icon: <WarningOutlined />, color: '#faad14', label: '部分支持' },
  none: { icon: <CloseCircleOutlined />, color: '#f5222d', label: '不支持' },
};

const CHIP_STATUS_COLOR: Record<string, string> = {
  current: '#52c41a', target: '#1677ff', legacy: '#8c8c8c', supported: '#faad14',
};
const CHIP_STATUS_LABEL: Record<string, string> = {
  current: '当前环境', target: '目标型号', legacy: '遗留型号', supported: '支持',
};

/** 从数据中提取芯片列名（不再硬编码具体型号键） */
const chipKeysOf = (ops: OpCompat[]): string[] => {
  if (!ops.length) return [];
  return Object.keys(ops[0]).filter((k) => !['op', 'category', 'note'].includes(k));
};

const Compat: React.FC = () => {
  const device = useDevice();
  const [filterChip, setFilterChip] = useState<string>('all');
  const [chips, setChips] = useState<ChipInfo[]>([]);
  const [opCompat, setOpCompat] = useState<OpCompat[]>([]);
  const [applicable, setApplicable] = useState<boolean | null>(null);
  const [note, setNote] = useState<string>('');

  useEffect(() => {
    fetchCompatMatrix().then((r: any) => {
      setApplicable(r?.applicable !== false);
      setNote(r?.note || '');
      if (r.ok && r.chips?.length > 0) setChips(r.chips);
      if (r.ok && r.op_compat?.length > 0) setOpCompat(r.op_compat);
    }).catch(() => setApplicable(null));
  }, []);

  const chipKeys = useMemo(() => chipKeysOf(opCompat), [opCompat]);
  const currentChip = useMemo(
    () => chips.find((c) => c.status === 'current')?.name || chipKeys[0] || '',
    [chips, chipKeys],
  );

  const chipColumns: ColumnsType<ChipInfo> = [
    { title: '型号', dataIndex: 'name', key: 'name', render: (v, r) => (
      <Space>
        <Text strong>{v}</Text>
        <Tag color={CHIP_STATUS_COLOR[r.status]}>{CHIP_STATUS_LABEL[r.status]}</Tag>
      </Space>
    )},
    { title: '系列', dataIndex: 'series', key: 'series', render: (v) => <Tag>{v}</Tag> },
    { title: L.toolkit, dataIndex: 'cann', key: 'cann' },
    { title: '角色', dataIndex: 'role', key: 'role', render: (v) => (
      <Tag color={v === '训练' ? 'blue' : 'green'}>{v}</Tag>
    )},
    { title: '精度', dataIndex: 'precision', key: 'precision', render: (arr: string[]) => (
      <Space size={4} wrap>{arr.map((p) => <Tag key={p} color={p.includes('BF16') || p.includes('FP8') ? 'purple' : 'default'}>{p}</Tag>)}</Space>
    )},
    { title: L.memory, dataIndex: 'hbm', key: 'hbm' },
    { title: '备注', dataIndex: 'note', key: 'note', render: (v) => <Text type="secondary" style={{ fontSize: 12 }}>{v}</Text> },
  ];

  const opColumns: ColumnsType<OpCompat> = [
    { title: '算子', dataIndex: 'op', key: 'op', render: (v) => <Text strong>{v}</Text>, fixed: 'left', width: 130 },
    { title: '类别', dataIndex: 'category', key: 'category', render: (v) => <Tag>{v}</Tag>, width: 90 },
    ...chipKeys.map((chip) => ({
      title: chip, dataIndex: chip, key: chip, width: 100, align: 'center' as const,
      render: (v: string) => {
        const s = STATUS_ICON[v] || STATUS_ICON.none;
        return <Tooltip title={s.label}><span style={{ color: s.color, fontSize: 18 }}>{s.icon}</span></Tooltip>;
      },
    })),
    { title: '说明', dataIndex: 'note', key: 'note', render: (v) => <Text type="secondary" style={{ fontSize: 12 }}>{v}</Text> },
  ];

  const filteredOps = filterChip === 'all' ? opCompat : opCompat.filter((op) => (op as any)[filterChip] !== 'none');
  const fullCount = opCompat.filter((op) => (op as any)[currentChip] === 'full').length;
  const partialCount = opCompat.filter((op) => (op as any)[currentChip] === 'partial').length;
  const noneCount = opCompat.filter((op) => (op as any)[currentChip] === 'none').length;
  const compatRate = opCompat.length > 0 ? Math.round((fullCount / opCompat.length) * 100) : 0;

  // 当前设备不适用该矩阵时：给出中性说明，不套用其它设备族的数据
  if (applicable === false) {
    return (
      <div style={{ padding: '0 4px' }}>
        <Card title={<Space><SafetyCertificateOutlined /> 算子兼容矩阵</Space>}>
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              <Space direction="vertical" size={6}>
                <Text>{note || `${L.unsupported}（该矩阵面向自研算子生态）`}</Text>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  当前设备类型：<Tag color="blue">{device.familyLabel}</Tag>
                  {device.deviceLabel}。通用 PyTorch 算子流程不受影响，可在算子工作台直接使用。
                </Text>
              </Space>
            }
          />
        </Card>
      </div>
    );
  }

  return (
    <div style={{ padding: '0 4px' }}>
      <Card title={<Space><SafetyCertificateOutlined /> 算子兼容矩阵 — 设备型号 × {L.toolkit} × 算子</Space>} style={{ marginBottom: 16 }}>
        <Alert
          message="跨型号兼容性验证"
          description={`基于官方文档 + 实测数据生成的静态差异矩阵。绿色=完整支持，黄色=部分支持（精度/性能受限），红色=不支持。上方标注"当前环境"的型号即本服务器正在使用的设备。`}
          type="info" showIcon style={{ marginBottom: 16 }}
        />
        <Table
          columns={chipColumns} dataSource={chips} rowKey="name" pagination={false}
          size="small" scroll={{ x: 800 }}
        />
      </Card>

      <Row gutter={[16, 16]}>
        <Col xs={24} sm={8}>
          <Card size="small">
            <Statistic title={`${currentChip || '当前型号'} 算子兼容率`} value={compatRate} suffix="%"
              prefix={<DeploymentUnitOutlined />} valueStyle={{ color: '#52c41a' }} />
            <Progress percent={compatRate} strokeColor="#52c41a" showInfo={false} />
          </Card>
        </Col>
        <Col xs={12} sm={8}>
          <Card size="small">
            <Statistic title="完整支持算子" value={fullCount} suffix={`/ ${opCompat.length}`}
              prefix={<CheckCircleOutlined />} valueStyle={{ color: '#52c41a' }} />
          </Card>
        </Col>
        <Col xs={12} sm={8}>
          <Card size="small">
            <Statistic title="部分/不支持" value={partialCount + noneCount}
              prefix={<WarningOutlined />} valueStyle={{ color: '#faad14' }} />
          </Card>
        </Col>
      </Row>

      <Card title={<Space><ApiOutlined /> 算子 × 型号支持矩阵</Space>} style={{ marginTop: 16 }}>
        <Space style={{ marginBottom: 16 }}>
          <Text type="secondary">筛选型号：</Text>
          <Select value={filterChip} onChange={setFilterChip} style={{ width: 220 }}
            options={[
              { value: 'all', label: '全部型号' },
              ...chips.map((c) => ({
                value: c.name,
                label: `${c.name}${c.status === 'current' ? '（当前）' : c.status === 'target' ? '（目标）' : ''}`,
              })),
            ]}
          />
        </Space>
        <Table
          columns={opColumns} dataSource={filteredOps} rowKey="op" pagination={false}
          size="small" scroll={{ x: 900 }}
        />
      </Card>

      <Card title="跨型号迁移风险评估" size="small" style={{ marginTop: 16 }}>
        <Descriptions column={1} bordered size="small">
          <Descriptions.Item label="精度差异">
            <Tag color="green">低风险</Tag> 同系列新型号通常为旧型号的超集（可能新增低精度支持），
            现有 FP16/BF16 代码一般无需修改
          </Descriptions.Item>
          <Descriptions.Item label="算子差异">
            <Tag color="green">低风险</Tag> 矩阵中标记为"部分支持"的算子在新型号上通常提升为完整支持
          </Descriptions.Item>
          <Descriptions.Item label={L.toolkit}>
            <Tag color="yellow">中风险</Tag> 需确认目标型号的{L.toolkit}版本满足算子要求，
            部分新算子可能需要升级
          </Descriptions.Item>
          <Descriptions.Item label={L.memory}>
            <Tag color="green">无差异</Tag> 同系列型号显存布局一致，容量不同时注意 batch 配置
          </Descriptions.Item>
          <Descriptions.Item label="迁移建议">
            直接部署即可，建议在目标型号上重新执行性能剖析获取最优数据，
            并将"部分支持"的算子升级为完整支持路径以获得加速
          </Descriptions.Item>
        </Descriptions>
      </Card>

      <Divider />
      <Paragraph type="secondary" style={{ fontSize: 12 }}>
        数据来源：官方算子支持列表 + 运行环境实测 + 设备管理接口探测。
        本矩阵为静态差异分析，实际部署前建议通过算子对拍端点在目标设备上执行验证。
      </Paragraph>
    </div>
  );
};

export default Compat;
