import React, { useEffect, useState } from 'react';
import { Card, Descriptions, Progress, Spin, Tag, Typography, message } from 'antd';
import { fetchMe, getDisplayName, getRole, getLevel } from '../api/auth';

const { Title } = Typography;

const ROLE_LABEL: Record<string, string> = { admin: '管理员', user: '普通用户' };

const MyQuota: React.FC = () => {
  const [info, setInfo] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const data = await fetchMe();
        setInfo(data);
      } catch (e: any) {
        message.error(e?.response?.data?.detail || '加载失败');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) return <Spin />;
  if (!info) return null;

  const quota = info.quota || {};
  const quotaLabels: Record<string, string> = {
    concurrent_train: '并发训练', concurrent_infer: '并发推理', concurrent_op: '并发算子',
    max_epochs: '最大 Epochs', max_batch: '最大 Batch', max_models: '模型数量',
    max_datasets: '数据集数量', storage_gb: '存储空间(GB)', api_rate: 'API频率', history_keep: '历史保留',
  };

  return (
    <div>
      <Title level={3}>我的配额</Title>
      <Card style={{ marginBottom: 16 }}>
        <Descriptions title="用户信息" column={3}>
          <Descriptions.Item label="用户名">{getDisplayName()}</Descriptions.Item>
          <Descriptions.Item label="角色"><Tag color={getRole() === 'admin' ? 'red' : 'blue'}>{ROLE_LABEL[getRole()] || getRole()}</Tag></Descriptions.Item>
          <Descriptions.Item label="等级"><Tag color="cyan">L{getLevel()}</Tag></Descriptions.Item>
        </Descriptions>
      </Card>
      <Card title="配额使用情况">
        {Object.entries(quota).map(([key, val]: [string, any]) => {
          const limit = val.limit || 0;
          const used = val.used || 0;
          const pct = limit > 0 ? Math.round((used / limit) * 100) : 0;
          return (
            <div key={key} style={{ marginBottom: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <span>{quotaLabels[key] || key}</span>
                <span>{used} / {limit > 0 ? limit : '不限'}</span>
              </div>
              {limit > 0 && <Progress percent={pct} status={pct >= 100 ? 'exception' : pct >= 80 ? 'active' : 'normal'} />}
            </div>
          );
        })}
      </Card>
    </div>
  );
};

export default MyQuota;