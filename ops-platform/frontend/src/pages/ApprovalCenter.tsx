import React, { useEffect, useState } from 'react';
import { Button, Card, Space, Table, Tag, Typography, Modal, Input, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { fetchPendingApprovals, handleApproval } from '../api/auth';

const { Title, Text } = Typography;

const ApprovalCenter: React.FC = () => {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [handleItem, setHandleItem] = useState<any | null>(null);
  const [action, setAction] = useState<'approve' | 'reject'>('approve');
  const [comment, setComment] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const data = await fetchPendingApprovals();
      setItems(data);
    } catch (e: any) {
      message.error(e?.response?.data?.detail || '加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const doHandle = async () => {
    if (!handleItem) return;
    try {
      await handleApproval(handleItem.id, action, comment);
      message.success(action === 'approve' ? '已批准' : '已拒绝');
      setHandleItem(null);
      setComment('');
      load();
    } catch (e: any) {
      message.error(e?.response?.data?.detail || '操作失败');
    }
  };

  const columns: ColumnsType<any> = [
    { title: 'ID', dataIndex: 'id', width: 60 },
    { title: '审批流', dataIndex: 'flow_key' },
    { title: '权限点', dataIndex: 'perm_key', render: (p: string) => <Tag>{p}</Tag> },
    { title: '申请人', dataIndex: 'requester_name' },
    { title: '资源ID', dataIndex: 'resource_id' },
    {
      title: '操作', width: 180,
      render: (_: any, record: any) => (
        <Space>
          <Button type="primary" size="small" onClick={() => { setHandleItem(record); setAction('approve'); }}>批准</Button>
          <Button danger size="small" onClick={() => { setHandleItem(record); setAction('reject'); }}>拒绝</Button>
        </Space>
      ),
    },
  ];

  return (
    <div>
      <Title level={3}>审批中心</Title>
      <Card>
        <Space style={{ marginBottom: 16 }}>
          <Button onClick={load}>刷新</Button>
          <Text type="secondary">待审批 {items.length} 条</Text>
        </Space>
        <Table columns={columns} dataSource={items} rowKey="id" loading={loading} pagination={false} />
      </Card>

      <Modal
        title={`${action === 'approve' ? '批准' : '拒绝'}审批 #${handleItem?.id ?? ''}`}
        open={!!handleItem}
        onOk={doHandle}
        onCancel={() => { setHandleItem(null); setComment(''); }}
        okText="确认" cancelText="取消"
        okButtonProps={{ danger: action === 'reject' }}
      >
        <Input.TextArea value={comment} onChange={(e) => setComment(e.target.value)} placeholder="审批意见（可选）" rows={3} />
      </Modal>
    </div>
  );
};

export default ApprovalCenter;