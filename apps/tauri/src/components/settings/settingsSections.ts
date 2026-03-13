import type { ComponentType } from 'react';
import {
  IconCloud,
  IconGear,
  IconInfo,
  IconShield,
  IconTerminal,
  type IconProps,
} from '../../lib/icons';
import type { SettingsSectionId } from '../../stores/uiStore';

export interface SettingsSectionMeta {
  id: SettingsSectionId;
  label: string;
  description: string;
  icon: ComponentType<IconProps>;
}

export const SETTINGS_SECTIONS: SettingsSectionMeta[] = [
  {
    id: 'overview',
    label: '设置总览',
    description: '快速查看当前配置状态，并跳转到对应分类。',
    icon: IconGear,
  },
  {
    id: 'terminal',
    label: '终端外观',
    description: '调整终端与编辑器的字体大小，并查看实时预览。',
    icon: IconTerminal,
  },
  {
    id: 'shortcuts',
    label: '快捷键',
    description: '自定义全局快捷键，并统一查看工作区与终端操作绑定。',
    icon: IconGear,
  },
  {
    id: 'ai-provider',
    label: 'AI 接入',
    description: '配置模型、端点、密钥以及回复生成参数。',
    icon: IconCloud,
  },
  {
    id: 'ai-tools',
    label: '工具审批',
    description: '管理工具轮次、执行权限与审批名单规则。',
    icon: IconShield,
  },
  {
    id: 'general',
    label: '通用偏好',
    description: '放置全局交互偏好和后续会扩展的通用选项。',
    icon: IconGear,
  },
  {
    id: 'about',
    label: '关于',
    description: '查看版本、快捷键说明和产品信息。',
    icon: IconInfo,
  },
];

export function getSettingsSection(sectionId: SettingsSectionId): SettingsSectionMeta {
  return SETTINGS_SECTIONS.find((section) => section.id === sectionId) ?? SETTINGS_SECTIONS[0];
}
