import React, { useState, useEffect } from 'react';
import { Card, Tabs, Button, Input, Space, message } from 'antd';
import { ReloadOutlined, FileTextOutlined } from '@ant-design/icons';
import { fetchServiceLogs } from '../api/client';

const Logs: React.FC = () => {
  const [service, setService] = useState('api');
  const [logs, setLogs] = useState('');

  const load = () => {
    fetchServiceLogs(service, 500).then((r) => setLogs(r.logs || '')).catch((e) => message.error(`加载失败: ${e}`));
  };

  useEffect(() => { load(); const t = setInterval(load, 3000); return () => clearInterval(t); }, [service]);

  return (
    <div style={{ padding: '0 4px' }}>
      <Card title={<Space><FileTextOutlined /> 服务日志</Space>}
        extra={<Button icon={<ReloadOutlined />} onClick={load}>刷新</Button>}>
        <Tabs activeKey={service} onChange={setService} items={[
          { key: 'api', label: 'API Server' },
          { key: 'mcp', label: 'MCP Server' },
        ]} />
        <Input.TextArea value={logs} readOnly rows={20}
          style={{ fontFamily: 'monospace', fontSize: 12, background: '#0a0a0a', color: '#00ff00', border: '1px solid #333' }} />
      </Card>
    </div>
  );
};

export default Logs;