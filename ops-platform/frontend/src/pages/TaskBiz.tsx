import React, { useEffect, useMemo, useState } from 'react';
import {
  Button, Card, Col, Descriptions, Empty, Form, Input, InputNumber, Modal, Progress, Radio,
  Row, Select, Space, Spin, Statistic, Tag, Typography, message,
} from 'antd';
import {
  PlusOutlined, SearchOutlined, DollarOutlined, UserOutlined,
  ReloadOutlined, UnorderedListOutlined, TeamOutlined,
} from '@ant-design/icons';
import {
  fetchTasks, fetchTaskTypes, fetchTaskStats, createTask, assignTask,
  submitTask, reviewTask, seedSampleTasks,
} from '../api/client';

const { Text } = Typography;

const statusMap: Record<string, { text: string; color: string }> = {
  open: { text: '开放认领', color: 'green' },
  assigned: { text: '进行中', color: 'blue' },
  submitted: { text: '待验收', color: 'orange' },
  completed: { text: '已完成', color: 'purple' },
  rejected: { text: '已驳回', color: 'red' },
};

const difficultyMap: Record<string, { text: string; color: string }> = {
  easy: { text: '简单', color: 'green' },
  normal: { text: '普通', color: 'blue' },
  hard: { text: '困难', color: 'orange' },
  expert: { text: '专家', color: 'red' },
};

interface BountyTask {
  id: string;
  title: string;
  desc: string;
  task_type: string;
  category: string;
  budget: number;
  deadline: number;
  total_items: number;
  completed_items: number;
  status: string;
  publisher: string;
  assignee: string;
  reward_per_item: number;
  difficulty: string;
  tags: string;
  tags_list?: string[];
  participants?: number;
  max_participants?: number;
}

const TaskBiz: React.FC = () => {
  const [tasks, setTasks] = useState<BountyTask[]>([]);
  const [types, setTypes] = useState<any[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [stats, setStats] = useState<any>({});
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState({ status: '', task_type: '', category: '', keyword: '', sort: 'newest' });
  const [publishOpen, setPublishOpen] = useState(false);
  const [submitTarget, setSubmitTarget] = useState<BountyTask | null>(null);
  const [reviewTarget, setReviewTarget] = useState<BountyTask | null>(null);
  const [detailTarget, setDetailTarget] = useState<BountyTask | null>(null);
  const [publishForm] = Form.useForm();
  const [submitForm] = Form.useForm();
  const [reviewForm] = Form.useForm();

  const load = async () => {
    setLoading(true);
    try {
      const [tRes, tyRes, stRes] = await Promise.all([
        fetchTasks(filter),
        fetchTaskTypes(),
        fetchTaskStats(),
      ]);
      if (tRes?.ok) setTasks(tRes.tasks || []);
      if (tyRes?.ok) {
        setTypes(tyRes.types || []);
        setCategories(tyRes.categories || []);
      }
      if (stRes?.ok) setStats(stRes.stats || {});
    } catch (e: any) {
      message.error('加载任务失败：' + (e?.message || e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [filter]);

  const handleSeed = async () => {
    try {
      const res = await seedSampleTasks();
      if (res?.ok) { message.success(res.message || '示例任务已创建'); load(); }
    } catch (e: any) { message.error('创建示例失败：' + (e?.message || e)); }
  };

  const doPublish = async (values: any) => {
    try {
      const res = await createTask({
        title: values.title,
        desc: values.desc || '',
        task_type: values.task_type || 'annotate_detection',
        category: values.category,
        budget: values.budget || 0,
        total_items: values.total_items || 0,
        reward_per_item: values.reward_per_item || 0,
        difficulty: values.difficulty || 'normal',
        tags: values.tags ? values.tags.split(/[,，]/).map((s: string) => s.trim()).filter(Boolean) : [],
      });
      if (res?.ok) { message.success(res.message || '任务已发布'); setPublishOpen(false); publishForm.resetFields(); load(); }
      else { message.error(res?.error || '发布失败'); }
    } catch (e: any) { message.error('发布失败：' + (e?.message || e)); }
  };

  const doAssign = async (task: BountyTask) => {
    try {
      const res = await assignTask(task.id);
      if (res?.ok) { message.success(res.message || '已认领任务'); load(); }
      else { message.error(res?.error || '认领失败'); }
    } catch (e: any) { message.error('认领失败：' + (e?.message || e)); }
  };

  const doSubmit = async (values: any) => {
    if (!submitTarget) return;
    try {
      const res = await submitTask(submitTarget.id, values.result_data || '', values.item_count || 0);
      if (res?.ok) { message.success(res.message || '任务已提交'); setSubmitTarget(null); submitForm.resetFields(); load(); }
      else { message.error(res?.error || '提交失败'); }
    } catch (e: any) { message.error('提交失败：' + (e?.message || e)); }
  };

  const doReview = async (values: any) => {
    if (!reviewTarget) return;
    try {
      const res = await reviewTask(reviewTarget.id, values.passed, values.comment || '', values.rating || 5);
      if (res?.ok) { message.success(res.message || '验收完成'); setReviewTarget(null); reviewForm.resetFields(); load(); }
      else { message.error(res?.error || '验收失败'); }
    } catch (e: any) { message.error('验收失败：' + (e?.message || e)); }
  };

  const progress = (t: BountyTask) => {
    if (!t.total_items) return 0;
    return Math.round((t.completed_items / t.total_items) * 100);
  };

  const statusFilterOptions = useMemo(() => Object.entries(statusMap).map(([k, v]) => ({ value: k, label: v.text })), []);
  const typeOptions = useMemo(() => types.map((t) => ({ value: t.key, label: t.name })), [types]);

  return (
    <div>
      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={12} md={6}><Card size="small"><Statistic title="任务总数" value={stats?.total || 0} /></Card></Col>
        <Col xs={12} md={6}><Card size="small"><Statistic title="进行中" value={(stats?.assigned || 0) + (stats?.submitted || 0)} valueStyle={{ color: '#1677ff' }} /></Card></Col>
        <Col xs={12} md={6}><Card size="small"><Statistic title="已完成" value={stats?.completed || 0} valueStyle={{ color: '#52c41a' }} /></Card></Col>
        <Col xs={12} md={6}><Card size="small"><Statistic title="总奖金(¥)" value={stats?.total_budget || 0} valueStyle={{ color: '#ff4d4f' }} /></Card></Col>
      </Row>

      <Space wrap style={{ marginBottom: 16, width: '100%', justifyContent: 'space-between' }}>
        <Space wrap>
          <Select
            placeholder="状态" allowClear style={{ width: 120 }}
            value={filter.status || undefined}
            options={statusFilterOptions}
            onChange={(v) => setFilter({ ...filter, status: v || '' })}
          />
          <Select
            placeholder="任务类型" allowClear style={{ width: 150 }}
            value={filter.task_type || undefined}
            options={typeOptions}
            onChange={(v) => setFilter({ ...filter, task_type: v || '' })}
          />
          <Select
            placeholder="分类" allowClear style={{ width: 130 }}
            value={filter.category || undefined}
            options={categories.map((c) => ({ value: c, label: c }))}
            onChange={(v) => setFilter({ ...filter, category: v || '' })}
          />
          <Input
            placeholder="搜索标题/描述" allowClear style={{ width: 200 }}
            prefix={<SearchOutlined />}
            onChange={(e) => setFilter({ ...filter, keyword: e.target.value })}
          />
          <Select
            value={filter.sort} style={{ width: 130 }}
            options={[
              { value: 'newest', label: '最新发布' },
              { value: 'budget', label: '奖金最高' },
              { value: 'popular', label: '最热门' },
            ]}
            onChange={(v) => setFilter({ ...filter, sort: v })}
          />
          <Button icon={<ReloadOutlined />} onClick={load}>刷新</Button>
          <Button onClick={handleSeed}>生成示例任务</Button>
        </Space>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setPublishOpen(true)}>发布任务</Button>
      </Space>

      <Spin spinning={loading}>
        {tasks.length === 0 ? (
          <Empty description="暂无任务，点击右上角「发布任务」或「生成示例任务」" />
        ) : (
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            {tasks.map((t) => (
              <Card key={t.id} size="small" hoverable>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
                  <div style={{ flex: 1, minWidth: 260 }}>
                    <Space size={8} wrap>
                      <Text strong style={{ fontSize: 15 }}>【{t.title}（{t.participants || 0}）】</Text>
                      <Tag style={{ marginRight: 0 }} color="geekblue"><TeamOutlined /> {t.participants || 0}/{t.max_participants || 1} 可报名</Tag>
                      <Tag color={statusMap[t.status]?.color || 'default'}>{statusMap[t.status]?.text || t.status}</Tag>
                      <Tag color={difficultyMap[t.difficulty]?.color || 'default'}>{difficultyMap[t.difficulty]?.text || t.difficulty}</Tag>
                    </Space>
                    <div style={{ marginTop: 6 }}>
                      <Text type="secondary">{t.desc}</Text>
                    </div>
                    <Space size={14} wrap style={{ marginTop: 8 }}>
                      <Tag>{t.category}</Tag>
                      {t.tags_list?.map((tag) => <Tag key={tag} color="geekblue">{tag}</Tag>)}
                      <Text type="secondary"><UserOutlined /> {t.publisher}</Text>
                      {t.total_items > 0 && (
                        <Text type="secondary"><UnorderedListOutlined /> {t.completed_items}/{t.total_items} 项</Text>
                      )}
                    </Space>
                    {t.total_items > 0 && (
                      <Progress percent={progress(t)} size="small" style={{ maxWidth: 300, marginTop: 8 }} />
                    )}
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <Text style={{ color: '#ff4d4f', fontSize: 20, fontWeight: 700, display: 'block' }}>
                      <DollarOutlined /> {t.budget}
                    </Text>
                    <Space size={6} style={{ marginTop: 8 }}>
                      <Button size="small" onClick={() => setDetailTarget(t)}>详情</Button>
                      {t.status === 'open' && <Button size="small" type="primary" onClick={() => doAssign(t)}>认领</Button>}
                      {t.status === 'assigned' && <Button size="small" type="primary" onClick={() => setSubmitTarget(t)}>提交</Button>}
                      {t.status === 'submitted' && <Button size="small" type="primary" onClick={() => setReviewTarget(t)}>验收</Button>}
                    </Space>
                  </div>
                </div>
              </Card>
            ))}
          </Space>
        )}
      </Spin>

      <Modal title="发布任务" open={publishOpen} onCancel={() => setPublishOpen(false)} onOk={() => publishForm.submit()} okText="发布" destroyOnClose>
        <Form form={publishForm} layout="vertical" onFinish={doPublish}>
          <Form.Item name="title" label="任务标题" rules={[{ required: true, message: '请输入标题' }]}>
            <Input placeholder="例如：无人机航拍目标检测标注" />
          </Form.Item>
          <Form.Item name="desc" label="任务描述">
            <Input.TextArea rows={3} placeholder="描述任务内容与要求" />
          </Form.Item>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="task_type" label="任务类型">
                <Select placeholder="选择类型" options={typeOptions} allowClear />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="category" label="分类">
                <Select placeholder="选择分类" options={categories.map((c) => ({ value: c, label: c }))} allowClear />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={8}>
              <Form.Item name="budget" label="奖金(¥)">
                <InputNumber min={0} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="total_items" label="总数据量">
                <InputNumber min={0} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="reward_per_item" label="单件单价(¥)">
                <InputNumber min={0} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="difficulty" label="难度" initialValue="normal">
                <Select options={Object.entries(difficultyMap).map(([k, v]) => ({ value: k, label: v.text }))} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="tags" label="标签">
                <Input placeholder="逗号分隔，如：无人机,检测" />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </Modal>

      <Modal title={`提交任务：${submitTarget?.title || ''}`} open={!!submitTarget} onCancel={() => setSubmitTarget(null)} onOk={() => submitForm.submit()} okText="提交" destroyOnClose>
        <Form form={submitForm} layout="vertical" onFinish={doSubmit}>
          <Form.Item name="item_count" label="完成数量">
            <InputNumber min={0} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="result_data" label="成果说明">
            <Input.TextArea rows={3} placeholder="描述提交的成果" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal title={`验收任务：${reviewTarget?.title || ''}`} open={!!reviewTarget} onCancel={() => setReviewTarget(null)} onOk={() => reviewForm.submit()} okText="提交验收" destroyOnClose>
        <Form form={reviewForm} layout="vertical" onFinish={doReview}>
          <Form.Item name="passed" label="验收结果" initialValue={true}>
            <Radio.Group>
              <Radio value={true}>通过</Radio>
              <Radio value={false}>驳回</Radio>
            </Radio.Group>
          </Form.Item>
          <Form.Item name="rating" label="评分" initialValue={5}>
            <Select options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: `${n} 星` }))} />
          </Form.Item>
          <Form.Item name="comment" label="验收意见">
            <Input.TextArea rows={3} placeholder="填写验收意见" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal title="任务详情" open={!!detailTarget} onCancel={() => setDetailTarget(null)} footer={null} width={560}>
        {detailTarget && (
          <Descriptions column={1} size="small" bordered>
            <Descriptions.Item label="标题">{detailTarget.title}</Descriptions.Item>
            <Descriptions.Item label="描述">{detailTarget.desc || '-'}</Descriptions.Item>
            <Descriptions.Item label="分类">{detailTarget.category || '-'}</Descriptions.Item>
            <Descriptions.Item label="难度">{difficultyMap[detailTarget.difficulty]?.text || detailTarget.difficulty}</Descriptions.Item>
            <Descriptions.Item label="奖金">¥{detailTarget.budget}</Descriptions.Item>
            <Descriptions.Item label="发布者">{detailTarget.publisher}</Descriptions.Item>
            <Descriptions.Item label="领取者">{detailTarget.assignee || '-'}</Descriptions.Item>
            <Descriptions.Item label="状态">
              <Tag color={statusMap[detailTarget.status]?.color || 'default'}>{statusMap[detailTarget.status]?.text || detailTarget.status}</Tag>
            </Descriptions.Item>
          </Descriptions>
        )}
      </Modal>
    </div>
  );
};

export default TaskBiz;