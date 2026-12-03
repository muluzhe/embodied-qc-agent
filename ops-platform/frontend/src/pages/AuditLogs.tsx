import React, { useEffect, useState } from 'react';
import { Button, Card, Space, Table, Tag, Typography, InputNumber, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { fetchAuditLogs } from '../api/auth';
import { downloadReport } from '../api/client';

const { Title } = Typography;

const AuditLogs: React.FC = () => {
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [limit, setLimit] = useState(100);
  const [exporting, setExporting] = useState('');

  const handleExport = async (fmt: 'csv' | 'xlsx') => {
    setExporting(fmt);
    try {
      await downloadReport(`/export/audit?fmt=${fmt}&limit=${limit}`, `audit.${fmt}`);
      message.success('导出成功');
    } catch {
      message.error('导出失败（需管理员权限）');
    } finally {
      setExporting('');
    }
  };

  const load = async () => {
    setLoading(true);
    try {
      const data = await fetchAuditLogs(limit);
      setLogs(data);
    } catch (e: any) {
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [limit]);

  const columns: ColumnsType<any> = [
    { title: 'ID', dataIndex: 'id', width: 70 },
    { title: '用户', dataIndex: 'username', width: 100 },
    { title: '动作', dataIndex: 'action', width: 130, render: (a: string) => <Tag>{a}</Tag> },
    { title: '权限点', dataIndex: 'perm_key', width: 140 },
    { title: '结果', dataIndex: 'result', width: 90, render: (r: string) => <Tag color={r === 'success' ? 'green' : 'red'}>{r}</Tag> },
    { title: '详情', dataIndex: 'detail', ellipsis: true },
    {
      title: '时间', dataIndex: 'created_at', width: 180,
      render: (t: number) => t ? new Date(t * 1000).toLocaleString('zh-CN') : '-',
    },
  ];

  return (
    <div>
      <Title level={3}>审计日志</Title>
      <Card>
        <Space style={{ marginBottom: 16 }}>
          <InputNumber value={limit} onChange={(v: number | null) => setLimit(Number(v) || 100)} min={10} max={1000} style={{ width: 120 }} addonBefore="条数" />
          <Button onClick={load}>刷新</Button>
          <Button loading={exporting === 'csv'} onClick={() => handleExport('csv')}>导出 CSV</Button>
          <Button loading={exporting === 'xlsx'} onClick={() => handleExport('xlsx')}>导出 Excel</Button>
        </Space>
        <Table columns={columns} dataSource={logs} rowKey="id" loading={loading} pagination={{ pageSize: 20 }} />
      </Card>
    </div>
  );
};

export default AuditLogs;