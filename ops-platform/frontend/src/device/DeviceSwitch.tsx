/**
 * 设备切换组件 —— 自动识别 / 手动指定国产算力设备。
 *
 * 提供三种形态，便于在不同页面复用同一套逻辑与口径：
 *   <DeviceIndicator />      仅展示当前设备状态（标签）
 *   <DeviceSwitchButton />   按钮 + 弹窗（推荐放在页面头部，随处可切换）
 *   <DeviceSwitchPanel />    内嵌面板（设置页使用）
 */
import React, { useEffect, useState } from 'react';
import {
  Alert, Button, Descriptions, Modal, Radio, Select, Space, Table, Tag,
  Tooltip, Typography, message, Divider,
} from 'antd';
import { ReloadOutlined, SyncOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { useDevice } from './DeviceContext';
import { L } from './labels';

const { Text } = Typography;

/** 当前设备状态标签（点击不展开，仅展示） */
export const DeviceIndicator: React.FC<{ showMode?: boolean }> = ({ showMode = true }) => {
  const d = useDevice();
  const ready = d.info?.active?.torch_ready;
  return (
    <Space size={6} wrap>
      <Tag color="blue" icon={<ThunderboltOutlined />}>{d.deviceLabel}</Tag>
      {showMode && (
        <Tag color={d.manual ? 'orange' : 'default'}>
          {d.manual ? L.backendManual : L.backendAuto}
        </Tag>
      )}
      {ready === false && <Tag color="warning">计算未就绪</Tag>}
    </Space>
  );
};

/** 设备切换面板（可内嵌到任意页面/卡片） */
export const DeviceSwitchPanel: React.FC<{ onDone?: () => void }> = ({ onDone }) => {
  const device = useDevice();
  const [mode, setMode] = useState<'auto' | 'manual'>('auto');
  const [target, setTarget] = useState<string>('auto');
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    setMode(device.manual ? 'manual' : 'auto');
    setTarget(device.manual ? device.backend : 'auto');
  }, [device.manual, device.backend]);

  /** 可手动指定的设备：本机检测到的可选，未检测到的禁用并说明原因 */
  const options = (device.info?.supported || [])
    .filter((s) => s.key !== 'auto')
    .map((s) => {
      const detected = (device.info?.detected || []).find((x) => x.key === s.key);
      const avail = Boolean(detected?.available);
      const hint = (s as any).hint || (avail ? '本机已检测' : '本机未检测到');
      return {
        value: s.key,
        label: `${s.label || L.device}（${hint}）`,
        disabled: !avail,
      };
    });

  const apply = async () => {
    setApplying(true);
    try {
      const r = await device.select(mode, mode === 'auto' ? 'auto' : target);
      if (r?.ok === false) {
        message.error(r.error || '切换失败');
      } else {
        message.success(mode === 'auto' ? '已恢复自动识别设备' : '设备类型切换成功');
        onDone?.();
      }
    } catch (e: any) {
      message.error(e?.response?.data?.detail || '切换失败');
    } finally {
      setApplying(false);
    }
  };

  return (
    <Space direction="vertical" style={{ width: '100%' }} size={12}>
      {device.envLocked && (
        <Alert type="info" showIcon message="设备类型已由部署环境锁定，页面切换暂不生效" />
      )}
      <Descriptions column={1} bordered size="small">
        <Descriptions.Item label="当前设备">
          <Space>
            <Tag color="blue">{L.device}</Tag>
            {device.info?.active?.torch_ready
              ? <Tag color="success">计算就绪</Tag>
              : <Tag color="warning">计算未就绪</Tag>}
          </Space>
        </Descriptions.Item>
        <Descriptions.Item label="识别方式">
          {device.info?.active?.transport === 'ssh'
            ? '远程采集'
            : device.backend === 'mock' ? '模拟演示数据' : '本机自动识别'}
        </Descriptions.Item>
        <Descriptions.Item label={`${L.device}数量`}>
          {(device.info?.active?.device_count ?? 0) || '—'}
        </Descriptions.Item>
        <Descriptions.Item label={L.toolkitVersion}>
          {device.info?.active?.toolkit_version || '—'}
        </Descriptions.Item>
        <Descriptions.Item label={L.driver}>
          {device.info?.active?.driver_version || '—'}
        </Descriptions.Item>
        <Descriptions.Item label="计算设备编号">
          <Text code>{device.info?.active?.torch_device || '—'}</Text>
        </Descriptions.Item>
      </Descriptions>

      <div>
        <Text type="secondary" style={{ display: 'block', marginBottom: 8 }}>
          切换方式：自动识别（跟随服务器实际设备）/ 手动指定（固定使用某一类设备）
        </Text>
        <Space direction="vertical" style={{ width: '100%' }}>
          <Radio.Group
            value={mode}
            disabled={device.envLocked}
            onChange={(e) => {
              const m = e.target.value as 'auto' | 'manual';
              setMode(m);
              if (m === 'manual' && target === 'auto') {
                const first = options.find((o) => !o.disabled);
                if (first) setTarget(first.value);
              }
            }}
          >
            <Radio.Button value="auto">{L.backendAuto}</Radio.Button>
            <Radio.Button value="manual">{L.backendManual}</Radio.Button>
          </Radio.Group>
          {mode === 'manual' && (
            <Select
              style={{ width: 280 }}
              value={target}
              disabled={device.envLocked}
              onChange={setTarget}
              options={options}
            />
          )}
          <Space>
            <Button
              type="primary"
              icon={<SyncOutlined />}
              loading={applying}
              disabled={device.envLocked}
              onClick={apply}
            >
              应用
            </Button>
            <Button
              icon={<ReloadOutlined />}
              loading={device.loading}
              onClick={() => device.refresh()}
            >
              {L.recognize}
            </Button>
          </Space>
        </Space>
      </div>

      <div>
        <Text type="secondary" style={{ display: 'block', marginBottom: 6 }}>本机检测结果</Text>
        <Table
          size="small"
          rowKey="key"
          pagination={false}
          showHeader={false}
          dataSource={device.info?.detected || []}
          columns={[
            {
              dataIndex: 'label', key: 'l',
              render: (v, r: any) => (
                <Space size={6}>
                  <Text>{v || L.device}</Text>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {r.hint || (r.available ? '本机已检测' : '本机未检测到')}
                  </Text>
                </Space>
              ),
            },
            {
              dataIndex: 'available', key: 'a', width: 110,
              render: (v: boolean, r: any) => (
                <Tooltip title={v ? '本机可用' : '未检测到该类型设备'}>
                  {v
                    ? <Tag color="success">{r.active ? '使用中' : '可用'}</Tag>
                    : <Tag color="default">不可用</Tag>}
                </Tooltip>
              ),
            },
          ]}
        />
      </div>
    </Space>
  );
};

/** 切换弹窗 */
export const DeviceSwitchModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onDone?: () => void;
}> = ({ open, onClose, onDone }) => (
  <Modal
    title={<Space><ThunderboltOutlined /> {L.switchDevice}</Space>}
    open={open}
    onCancel={onClose}
    footer={null}
    width={620}
    destroyOnClose
  >
    <DeviceSwitchPanel onDone={onDone} />
  </Modal>
);

/** 切换按钮（自带弹窗），推荐放在页面头部 */
export const DeviceSwitchButton: React.FC<{
  type?: 'default' | 'primary' | 'link' | 'text';
  size?: 'small' | 'middle' | 'large';
  onDone?: () => void;
}> = ({ type = 'default', size = 'middle', onDone }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type={type} size={size} icon={<ThunderboltOutlined />} onClick={() => setOpen(true)}>
        {L.switchDevice}
      </Button>
      <DeviceSwitchModal
        open={open}
        onClose={() => setOpen(false)}
        onDone={() => { onDone?.(); }}
      />
    </>
  );
};

/** 头部组合：状态标签 + 切换按钮 */
export const DeviceHeaderBar: React.FC<{ onDone?: () => void }> = ({ onDone }) => (
  <Space>
    <DeviceIndicator />
    <DeviceSwitchButton onDone={onDone} />
  </Space>
);

export default DeviceSwitchButton;

/** 分隔线（供内嵌面板可选使用） */
export const DeviceDivider = () => <Divider style={{ margin: '12px 0' }} />;
