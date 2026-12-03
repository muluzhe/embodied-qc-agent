import React, { useState, useEffect } from 'react';
import { Card, Table, Tag, Typography, Space, Button, Input, Select, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ReloadOutlined, EyeOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { fetchJobs, cancelJob } from '../api/client';
import type { JobInfo } from '../api/types';

const { Text } = Typography;

const STATUS_COLOR: Record<string, string> = {
  running: 'blue', completed: 'green', failed: 'red', cancelled: 'orange', pending: 'default',
};

const Jobs: React.FC = () => {
  const navigate = useNavigate();
  const [jobs, setJobs] = useState<JobInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState('');
  const [keyword, setKeyword] = useState('');

  const load = () => {
    setLoading(true);
    fetchJobs(statusFilter, keyword).then(setJobs).catch((e) => message.error(`加载失败: ${e}`)).finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, [statusFilter, keyword]);

  const handleCancel = async (jobId: string) => {
    const r = await cancelJob(jobId);
    if (r.ok) { message.success('已取消'); load(); } else { message.error(r.error || '取消失败'); }
  };

  const columns: ColumnsType<JobInfo> = [
    { title: '名称/作业 ID', dataIndex: 'job_id', key: 'job_id', render: (v, r) => r.model_name ? <div><Text strong style={{ fontSize: 12 }}>{r.model_name}</Text><br /><Text type="secondary" style={{ fontSize: 11 }}>{v}</Text></div> : <Text strong style={{ fontSize: 12 }}>{v}</Text> },
    { title: '状态', dataIndex: 'status', key: 'status', render: (v) => <Tag color={STATUS_COLOR[v] || 'default'}>{v}</Tag> },
    { title: '模型', dataIndex: 'model', key: 'model', ellipsis: true },
    { title: 'Epochs', dataIndex: 'epochs', key: 'epochs', width: 80 },
    { title: 'Batch', dataIndex: 'batch', key: 'batch', width: 70 },
    { title: '创建时间', dataIndex: 'created_at', key: 'created_at', render: (v) => <Text type="secondary" style={{ fontSize: 12 }}>{v?.slice(0, 19)}</Text> },
    { title: '操作', key: 'action', width: 150, render: (_, r) => (
      <Space>
        <Button size="small" type="link" icon={<EyeOutlined />} onClick={() => navigate(`/jobs/${r.job_id}`)}>详情</Button>
        {r.status === 'running' && <Button size="small" type="link" danger onClick={() => handleCancel(r.job_id)}>取消</Button>}
      </Space>
    )},
  ];

  return (
    <div style={{ padding: '0 4px' }}>
      <Card title={<Space><ReloadOutlined /> 训练作业列表（{jobs.length}）</Space>}>
        <Space style={{ marginBottom: 16 }}>
          <Select value={statusFilter} onChange={setStatusFilter} style={{ width: 150 }}
            options={[{ value: '', label: '全部状态' }, { value: 'running', label: '运行中' }, { value: 'completed', label: '已完成' }, { value: 'failed', label: '失败' }]} />
          <Input.Search placeholder="搜索作业 ID/模型" value={keyword} onChange={(e) => setKeyword(e.target.value)} style={{ width: 200 }} allowClear />
          <Button icon={<ReloadOutlined />} onClick={load}>刷新</Button>
        </Space>
        <Table columns={columns} dataSource={jobs} rowKey="job_id" loading={loading} pagination={{ pageSize: 10 }} size="small" />
      </Card>
    </div>
  );
};

export default Jobs;