import React, { useEffect, useState } from 'react';
import { Button, Card, Collapse, Form, Input, Modal, Select, Space, Table, Tag, Typography, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { fetchUsers, createUser, updateUser, resetPassword } from '../api/auth';

const { Title, Text } = Typography;

const PERM_DATA: { key: string; name: string; category: string; adminL1: string; adminL2: string; adminL3: string; userL1: string; userL2: string; userL3: string }[] = [
  { key: 'monitor:view', name: '监控大盘', category: '监控运维', adminL1: 'a', adminL2: 'a', adminL3: 'a', userL1: 'a', userL2: 'a', userL3: 'a' },
  { key: 'monitor:config', name: '监控配置', category: '监控运维', adminL1: 'a', adminL2: 'a', adminL3: 'a', userL1: 'd', userL2: 'd', userL3: 'd' },
  { key: 'vision:infer', name: '视觉推理', category: '视觉模型', adminL1: 'a', adminL2: 'a', adminL3: 'a', userL1: 'a', userL2: 'a', userL3: 'a' },
  { key: 'vision:benchmark', name: '性能基准', category: '视觉模型', adminL1: 'a', adminL2: 'a', adminL3: 'a', userL1: 'a', userL2: 'a', userL3: 'd' },
  { key: 'vision:val', name: '模型验证', category: '视觉模型', adminL1: 'a', adminL2: 'a', adminL3: 'a', userL1: 'a', userL2: 'a', userL3: 'd' },
  { key: 'vision:sim_verify', name: '仿真验证', category: '视觉模型', adminL1: 'a', adminL2: 'a', adminL3: 'a', userL1: 'a', userL2: 'd', userL3: 'd' },
  { key: 'train:submit', name: '提交训练', category: '模型训练', adminL1: 'a', adminL2: 'a', adminL3: 'p', userL1: 'a', userL2: 'a', userL3: 'd' },
  { key: 'train:cancel', name: '取消训练', category: '模型训练', adminL1: 'a', adminL2: 'a', adminL3: 'p', userL1: 'a', userL2: 'a', userL3: 'd' },
  { key: 'train:delete', name: '删除训练', category: '模型训练', adminL1: 'a', adminL2: 'a', adminL3: 'p', userL1: 'd', userL2: 'd', userL3: 'd' },
  { key: 'job:view', name: '查看作业', category: '模型训练', adminL1: 'a', adminL2: 'a', adminL3: 'a', userL1: 'a', userL2: 'a', userL3: 'a' },
  { key: 'job:view_all', name: '查看全部作业', category: '模型训练', adminL1: 'a', adminL2: 'a', adminL3: 'a', userL1: 'd', userL2: 'd', userL3: 'd' },
  { key: 'model:upload', name: '上传模型', category: '模型工程', adminL1: 'a', adminL2: 'a', adminL3: 'a', userL1: 'a', userL2: 'a', userL3: 'd' },
  { key: 'model:download', name: '下载模型', category: '模型工程', adminL1: 'a', adminL2: 'a', adminL3: 'a', userL1: 'a', userL2: 'a', userL3: 'a' },
  { key: 'model:delete', name: '删除模型', category: '模型工程', adminL1: 'a', adminL2: 'a', adminL3: 'p', userL1: 'd', userL2: 'd', userL3: 'd' },
  { key: 'compress:run', name: '模型压缩', category: '模型工程', adminL1: 'a', adminL2: 'a', adminL3: 'd', userL1: 'a', userL2: 'a', userL3: 'd' },
  { key: 'deploy:convert', name: '模型转换', category: '模型部署', adminL1: 'a', adminL2: 'a', adminL3: 'd', userL1: 'a', userL2: 'p', userL3: 'd' },
  { key: 'deploy:service', name: '部署服务', category: '模型部署', adminL1: 'a', adminL2: 'a', adminL3: 'p', userL1: 'a', userL2: 'p', userL3: 'd' },
  { key: 'deploy:stop', name: '停止服务', category: '模型部署', adminL1: 'a', adminL2: 'a', adminL3: 'p', userL1: 'a', userL2: 'p', userL3: 'd' },
  { key: 'op:compile', name: '算子编译', category: '算子开发', adminL1: 'a', adminL2: 'a', adminL3: 'a', userL1: 'a', userL2: 'p', userL3: 'd' },
  { key: 'op:profile', name: '算子剖析', category: '算子开发', adminL1: 'a', adminL2: 'a', adminL3: 'a', userL1: 'a', userL2: 'd', userL3: 'd' },
  { key: 'op:run', name: '算子运行', category: '算子开发', adminL1: 'a', adminL2: 'a', adminL3: 'a', userL1: 'a', userL2: 'd', userL3: 'd' },
  { key: 'op:analyze', name: '算子分析', category: '算子开发', adminL1: 'a', adminL2: 'a', adminL3: 'd', userL1: 'a', userL2: 'd', userL3: 'd' },
  { key: 'op:cann_compile', name: '自研算子编译', category: '算子开发', adminL1: 'a', adminL2: 'a', adminL3: 'a', userL1: 'a', userL2: 'd', userL3: 'd' },
  { key: 'cann:pr_create', name: '创建PR', category: '协作中心', adminL1: 'a', adminL2: 'a', adminL3: 'a', userL1: 'a', userL2: 'p', userL3: 'd' },
  { key: 'cann:pr_merge', name: '合并PR', category: '协作中心', adminL1: 'a', adminL2: 'd', adminL3: 'd', userL1: 'd', userL2: 'd', userL3: 'd' },
  { key: 'cann:issue', name: '创建Issue', category: '协作中心', adminL1: 'a', adminL2: 'a', adminL3: 'a', userL1: 'a', userL2: 'p', userL3: 'd' },
  { key: 'data:upload', name: '上传数据集', category: '数据处理', adminL1: 'a', adminL2: 'a', adminL3: 'a', userL1: 'a', userL2: 'a', userL3: 'd' },
  { key: 'data:annotate', name: '数据标注', category: '数据处理', adminL1: 'a', adminL2: 'a', adminL3: 'a', userL1: 'a', userL2: 'a', userL3: 'd' },
  { key: 'data:delete', name: '删除数据集', category: '数据处理', adminL1: 'a', adminL2: 'a', adminL3: 'p', userL1: 'd', userL2: 'd', userL3: 'd' },
  { key: 'data:market', name: '市场发布', category: '数据处理', adminL1: 'a', adminL2: 'a', adminL3: 'd', userL1: 'p', userL2: 'd', userL3: 'd' },
  { key: 'convert:run', name: '数据转换', category: '数据处理', adminL1: 'a', adminL2: 'a', adminL3: 'a', userL1: 'a', userL2: 'a', userL3: 'd' },
  { key: 'hall:submit', name: '提交任务', category: '任务大厅', adminL1: 'a', adminL2: 'a', adminL3: 'a', userL1: 'a', userL2: 'a', userL3: 'a' },
  { key: 'system:settings', name: '系统设置', category: '系统管理', adminL1: 'a', adminL2: 'a', adminL3: 'd', userL1: 'd', userL2: 'd', userL3: 'd' },
  { key: 'user:manage', name: '用户管理', category: '系统管理', adminL1: 'a', adminL2: 'd', adminL3: 'd', userL1: 'd', userL2: 'd', userL3: 'd' },
  { key: 'user:reset_pwd', name: '重置密码', category: '系统管理', adminL1: 'a', adminL2: 'd', adminL3: 'd', userL1: 'd', userL2: 'd', userL3: 'd' },
  { key: 'audit:view', name: '审计日志', category: '系统管理', adminL1: 'a', adminL2: 'd', adminL3: 'd', userL1: 'd', userL2: 'd', userL3: 'd' },
  { key: 'approval:handle', name: '审批处理', category: '系统管理', adminL1: 'a', adminL2: 'a', adminL3: 'd', userL1: 'd', userL2: 'd', userL3: 'd' },
];

const QUOTA_DATA: { key: string; name: string; unit: string; adminL1: number; adminL2: number; adminL3: number; userL1: number; userL2: number; userL3: number }[] = [
  { key: 'concurrent_train', name: '并发训练数', unit: '个', adminL1: 0, adminL2: 10, adminL3: 5, userL1: 5, userL2: 2, userL3: 0 },
  { key: 'concurrent_infer', name: '并发推理数', unit: '个', adminL1: 0, adminL2: 20, adminL3: 10, userL1: 8, userL2: 3, userL3: 1 },
  { key: 'concurrent_op', name: '并发算子数', unit: '个', adminL1: 0, adminL2: 10, adminL3: 5, userL1: 5, userL2: 2, userL3: 0 },
  { key: 'max_epochs', name: '最大训练轮数', unit: 'epochs', adminL1: 0, adminL2: 200, adminL3: 100, userL1: 100, userL2: 50, userL3: 0 },
  { key: 'max_batch', name: '最大批次大小', unit: 'batch', adminL1: 0, adminL2: 128, adminL3: 64, userL1: 64, userL2: 32, userL3: 0 },
  { key: 'max_models', name: '最大模型数', unit: '个', adminL1: 0, adminL2: 100, adminL3: 50, userL1: 30, userL2: 10, userL3: 0 },
  { key: 'max_datasets', name: '最大数据集数', unit: '个', adminL1: 0, adminL2: 50, adminL3: 20, userL1: 20, userL2: 5, userL3: 0 },
  { key: 'storage_gb', name: '存储空间', unit: 'GB', adminL1: 0, adminL2: 500, adminL3: 100, userL1: 200, userL2: 50, userL3: 10 },
  { key: 'api_rate', name: 'API调用速率', unit: '次/分', adminL1: 0, adminL2: 2000, adminL3: 1000, userL1: 600, userL2: 200, userL3: 60 },
  { key: 'history_keep', name: '历史记录保留', unit: '条', adminL1: 0, adminL2: 100, adminL3: 50, userL1: 50, userL2: 20, userL3: 10 },
];

const permRender = (val: string) => {
  if (val === 'a') return <Tag color="success" style={{ margin: 0 }}>允许</Tag>;
  if (val === 'p') return <Tag color="warning" style={{ margin: 0 }}>审批</Tag>;
  return <Tag color="error" style={{ margin: 0 }}>禁止</Tag>;
};

const quotaRender = (val: number, unit: string) => {
  if (val === 0) return <Tag color="purple" style={{ margin: 0 }}>无限制</Tag>;
  return <Text>{val} {unit}</Text>;
};

const UserManagement: React.FC = () => {
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [editUser, setEditUser] = useState<any | null>(null);
  const [resetUser, setResetUser] = useState<any | null>(null);
  const [createForm] = Form.useForm();
  const [editForm] = Form.useForm();
  const [resetForm] = Form.useForm();

  const load = async () => {
    setLoading(true);
    try {
      const data = await fetchUsers();
      setUsers(data);
    } catch (e: any) {
      message.error(e?.response?.data?.detail || '加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const handleCreate = async () => {
    try {
      const vals = await createForm.validateFields();
      await createUser(vals);
      message.success('用户创建成功');
      setCreateOpen(false);
      createForm.resetFields();
      load();
    } catch (e: any) {
      if (e?.response) message.error(e.response.data?.detail || '创建失败');
    }
  };

  const handleEdit = async () => {
    try {
      const vals = await editForm.validateFields();
      await updateUser(editUser.id, vals);
      message.success('用户更新成功');
      setEditUser(null);
      editForm.resetFields();
      load();
    } catch (e: any) {
      if (e?.response) message.error(e.response.data?.detail || '更新失败');
    }
  };

  const handleReset = async () => {
    try {
      const vals = await resetForm.validateFields();
      await resetPassword(resetUser.id, vals.password);
      message.success('密码重置成功');
      setResetUser(null);
      resetForm.resetFields();
    } catch (e: any) {
      if (e?.response) message.error(e.response.data?.detail || '重置失败');
    }
  };

  const columns: ColumnsType<any> = [
    { title: 'ID', dataIndex: 'id', width: 60 },
    { title: '用户名', dataIndex: 'username' },
    {
      title: '角色', dataIndex: 'role', width: 100,
      render: (role: string) => (
        <Tag color={role === 'admin' ? 'red' : 'blue'}>{role === 'admin' ? '管理员' : '普通用户'}</Tag>
      ),
    },
    {
      title: '等级', dataIndex: 'level', width: 80,
      render: (level: number) => <Tag color="cyan">L{level}</Tag>,
    },
    {
      title: '状态', dataIndex: 'status', width: 80,
      render: (s: string) => <Tag color={s === 'active' ? 'green' : 'default'}>{s === 'active' ? '正常' : '禁用'}</Tag>,
    },
    {
      title: '操作', width: 200,
      render: (_: any, record: any) => (
        <Space>
          <Button size="small" onClick={() => { setEditUser(record); editForm.setFieldsValue({ role: record.role, level: record.level, status: record.status }); }}>编辑</Button>
          <Button size="small" onClick={() => setResetUser(record)}>重置密码</Button>
        </Space>
      ),
    },
  ];

  const permColumns: ColumnsType<any> = [
    { title: '功能', dataIndex: 'name', width: 120, fixed: 'left' },
    { title: '模块', dataIndex: 'category', width: 100 },
    { title: '管理员 L1', dataIndex: 'adminL1', width: 90, align: 'center', render: permRender },
    { title: '管理员 L2', dataIndex: 'adminL2', width: 90, align: 'center', render: permRender },
    { title: '管理员 L3', dataIndex: 'adminL3', width: 90, align: 'center', render: permRender },
    { title: '用户 L1', dataIndex: 'userL1', width: 90, align: 'center', render: permRender },
    { title: '用户 L2', dataIndex: 'userL2', width: 90, align: 'center', render: permRender },
    { title: '用户 L3', dataIndex: 'userL3', width: 90, align: 'center', render: permRender },
  ];

  const quotaColumns: ColumnsType<any> = [
    { title: '配额项', dataIndex: 'name', width: 140, fixed: 'left' },
    { title: '管理员 L1', dataIndex: 'adminL1', width: 100, align: 'center', render: (v: number, r: any) => quotaRender(v, r.unit) },
    { title: '管理员 L2', dataIndex: 'adminL2', width: 100, align: 'center', render: (v: number, r: any) => quotaRender(v, r.unit) },
    { title: '管理员 L3', dataIndex: 'adminL3', width: 100, align: 'center', render: (v: number, r: any) => quotaRender(v, r.unit) },
    { title: '用户 L1', dataIndex: 'userL1', width: 100, align: 'center', render: (v: number, r: any) => quotaRender(v, r.unit) },
    { title: '用户 L2', dataIndex: 'userL2', width: 100, align: 'center', render: (v: number, r: any) => quotaRender(v, r.unit) },
    { title: '用户 L3', dataIndex: 'userL3', width: 100, align: 'center', render: (v: number, r: any) => quotaRender(v, r.unit) },
  ];

  return (
    <div>
      <Title level={3}>用户管理</Title>
      <Card>
        <Space style={{ marginBottom: 16 }}>
          <Button type="primary" onClick={() => setCreateOpen(true)}>新建用户</Button>
          <Button onClick={load}>刷新</Button>
        </Space>
        <Table columns={columns} dataSource={users} rowKey="id" loading={loading} pagination={false} />
      </Card>

      <Collapse
        style={{ marginTop: 16 }}
        items={[
          {
            key: 'permissions',
            label: <Space><Text strong>用户权益与功能权限矩阵</Text><Tag color="blue">{PERM_DATA.length} 项功能</Tag></Space>,
            children: (
              <Space direction="vertical" style={{ width: '100%' }} size={12}>
                <Space>
                  <Tag color="success">允许</Tag>
                  <Text type="secondary">直接使用</Text>
                  <Tag color="warning">审批</Tag>
                  <Text type="secondary">需管理员审批后可用</Text>
                  <Tag color="error">禁止</Tag>
                  <Text type="secondary">无权限</Text>
                </Space>
                <Table
                  columns={permColumns}
                  dataSource={PERM_DATA}
                  rowKey="key"
                  size="small"
                  pagination={false}
                  scroll={{ x: 760 }}
                />
              </Space>
            ),
          },
          {
            key: 'quotas',
            label: <Space><Text strong>资源配额矩阵</Text><Tag color="purple">{QUOTA_DATA.length} 项配额</Tag></Space>,
            children: (
              <Space direction="vertical" style={{ width: '100%' }} size={12}>
                <Space>
                  <Tag color="purple">无限制</Tag>
                  <Text type="secondary">0 表示不限制</Text>
                </Space>
                <Table
                  columns={quotaColumns}
                  dataSource={QUOTA_DATA}
                  rowKey="key"
                  size="small"
                  pagination={false}
                  scroll={{ x: 740 }}
                />
              </Space>
            ),
          },
        ]}
      />

      <Modal title="新建用户" open={createOpen} onOk={handleCreate} onCancel={() => { setCreateOpen(false); createForm.resetFields(); }} okText="创建" cancelText="取消">
        <Form form={createForm} layout="vertical">
          <Form.Item name="username" label="用户名" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="password" label="密码" rules={[{ required: true }]}>
            <Input.Password />
          </Form.Item>
          <Form.Item name="role" label="角色" rules={[{ required: true }]} initialValue="user">
            <Select options={[{ value: 'user', label: '普通用户' }, { value: 'admin', label: '管理员' }]} />
          </Form.Item>
          <Form.Item name="level" label="等级" rules={[{ required: true }]} initialValue={3}>
            <Select options={[{ value: 1, label: 'L1' }, { value: 2, label: 'L2' }, { value: 3, label: 'L3' }]} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal title={`编辑用户 - ${editUser?.username ?? ''}`} open={!!editUser} onOk={handleEdit} onCancel={() => { setEditUser(null); editForm.resetFields(); }} okText="保存" cancelText="取消">
        <Form form={editForm} layout="vertical">
          <Form.Item name="role" label="角色" rules={[{ required: true }]}>
            <Select options={[{ value: 'user', label: '普通用户' }, { value: 'admin', label: '管理员' }]} />
          </Form.Item>
          <Form.Item name="level" label="等级" rules={[{ required: true }]}>
            <Select options={[{ value: 1, label: 'L1' }, { value: 2, label: 'L2' }, { value: 3, label: 'L3' }]} />
          </Form.Item>
          <Form.Item name="status" label="状态" rules={[{ required: true }]}>
            <Select options={[{ value: 'active', label: '正常' }, { value: 'disabled', label: '禁用' }]} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal title={`重置密码 - ${resetUser?.username ?? ''}`} open={!!resetUser} onOk={handleReset} onCancel={() => { setResetUser(null); resetForm.resetFields(); }} okText="重置" cancelText="取消">
        <Form form={resetForm} layout="vertical">
          <Form.Item name="password" label="新密码" rules={[{ required: true }]}>
            <Input.Password />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default UserManagement;
