import React, { useState } from 'react';
import { Button, Form, Input, Typography, message } from 'antd';
import { ThunderboltOutlined, SafetyCertificateOutlined, CloudOutlined, UserOutlined, LockOutlined } from '@ant-design/icons';
import { login, logout } from '../api/auth';

const { Title, Text } = Typography;

const Login: React.FC = () => {
  const [loading, setLoading] = useState(false);

  const onFinish = async (values: { username: string; password: string }) => {
    setLoading(true);
    try {
      logout();
      await login(values.username, values.password);
      message.success('登录成功');
      const m = window.location.pathname.match(/^\/[^/]+\/proxy\/\d+\//);
      const base = m ? m[0] : '/';
      window.location.href = base;
    } catch (e: any) {
      logout();
      const errMsg = e?.response?.data?.detail || e?.response?.data?.error || e?.message || '登录失败';
      message.error(errMsg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'linear-gradient(135deg, #051014 0%, #0a1f28 50%, #061a1e 100%)',
      position: 'relative',
      overflow: 'hidden',
    }}>
      <div style={{
        position: 'absolute',
        top: 0, left: 0, width: '100%', height: '100%',
        backgroundImage: `
          linear-gradient(rgba(0, 255, 200, 0.03) 1px, transparent 1px),
          linear-gradient(90deg, rgba(0, 255, 200, 0.03) 1px, transparent 1px)
        `,
        backgroundSize: '50px 50px',
        pointerEvents: 'none',
      }} />

      <div style={{
        position: 'relative',
        zIndex: 1,
        width: 440,
        maxWidth: '90vw',
        background: '#0a1f28',
        border: '1px solid #1a4a52',
        borderRadius: 32,
        padding: '40px 36px',
        boxShadow: '0 40px 70px -15px #020a0c, 0 0 0 1px rgba(0, 200, 200, 0.2) inset',
        backgroundImage: 'radial-gradient(circle at top right, rgba(0, 212, 255, 0.08) 0%, transparent 50%)',
        animation: 'fadeInUp 0.5s ease-out',
      }}>
        <div style={{ textAlign: 'center', marginBottom: 32 }}>
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 80,
            height: 80,
            borderRadius: 25,
            background: 'rgba(0, 212, 255, 0.12)',
            marginBottom: 16,
            boxShadow: '0 8px 20px rgba(0, 212, 255, 0.15)',
          }}>
            <ThunderboltOutlined style={{ fontSize: 36, color: '#00d4ff' }} />
          </div>
          <Title level={2} style={{
            marginTop: 0,
            marginBottom: 8,
            background: 'linear-gradient(145deg, #ffffff, #a0f0e0)',
            WebkitBackgroundClip: 'text',
            backgroundClip: 'text',
            color: 'transparent',
            fontWeight: 600,
          }}>
            通用智算运维平台
          </Title>
          <Text style={{ color: '#7eb8c4', fontSize: 15 }}>
            国产算力自适应 · 模型优化全流程
          </Text>
        </div>

        <Form onFinish={onFinish} layout="vertical" size="large">
          <Form.Item name="username" rules={[{ required: true, message: '请输入用户名' }]}>
            <Input
              prefix={<UserOutlined style={{ color: '#4a8a90' }} />}
              placeholder="用户名"
              style={{
                background: '#0a2530',
                border: '1.5px solid #1a4a52',
                borderRadius: 25,
                color: '#e0f5f0',
                padding: '12px 20px 12px 48px',
                height: 48,
              }}
            />
          </Form.Item>
          <Form.Item name="password" rules={[{ required: true, message: '请输入密码' }]}>
            <Input.Password
              prefix={<LockOutlined style={{ color: '#4a8a90' }} />}
              placeholder="密码"
              style={{
                background: '#0a2530',
                border: '1.5px solid #1a4a52',
                borderRadius: 25,
                color: '#e0f5f0',
                padding: '12px 20px 12px 48px',
                height: 48,
              }}
            />
          </Form.Item>
          <Form.Item>
            <Button
              type="primary"
              htmlType="submit"
              loading={loading}
              block
              size="large"
              style={{
                height: 48,
                borderRadius: 25,
                fontSize: 17,
                fontWeight: 600,
                background: 'linear-gradient(145deg, #00d4ff, #0891b2)',
                border: 'none',
                boxShadow: '0 10px 25px rgba(0, 180, 200, 0.4)',
              }}
            >
              登 录
            </Button>
          </Form.Item>
        </Form>

        <div style={{
          textAlign: 'center',
          marginTop: 24,
          paddingTop: 20,
          borderTop: '1px solid rgba(0, 212, 255, 0.12)',
        }}>
          <Text style={{ color: '#6ba8b0', fontSize: 12 }}>
            <SafetyCertificateOutlined style={{ marginRight: 6 }} />
            六等权限模型 · 支持审批流与配额管理
          </Text>
          <div style={{ marginTop: 8 }}>
            <Text style={{ color: '#5a98a0', fontSize: 11 }}>
              <CloudOutlined style={{ marginRight: 4 }} />
              国产算力自动识别 · 底层工具链自动适配
            </Text>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Login;
