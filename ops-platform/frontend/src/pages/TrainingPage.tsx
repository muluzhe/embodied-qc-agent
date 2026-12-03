import React from 'react';
import { Empty, Tabs, Typography } from 'antd';

const { Text } = Typography;

const placeholder = (
  <div style={{ textAlign: 'center', padding: 80 }}>
    <Empty description={<Text type="secondary">功能开发中，敬请期待</Text>} />
  </div>
);

const Training = React.lazy(() => import('./Training'));

const TrainingPage: React.FC = () => {
  return (
    <Tabs
      centered
      items={[
        {
          key: 'vision',
          label: '视觉',
          children: (
            <React.Suspense fallback={<div>加载中...</div>}>
              <Training />
            </React.Suspense>
          ),
        },
        { key: 'text', label: '文本', children: placeholder },
        { key: 'multimodal', label: '多模态', children: placeholder },
      ]}
    />
  );
};

export default TrainingPage;