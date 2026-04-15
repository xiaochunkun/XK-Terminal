import type { SVGProps } from 'react';

export interface IconProps extends SVGProps<SVGSVGElement> {
  size?: number | string;
}

function createIcon(children: React.ReactNode, viewBox = '0 0 24 24', defaultProps?: Partial<SVGProps<SVGSVGElement>>) {
  const Icon = ({ size = 20, className, ...props }: IconProps) => (
    <svg
      viewBox={viewBox}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      width={size}
      height={size}
      className={className}
      {...defaultProps}
      {...props}
    >
      {children}
    </svg>
  );
  return Icon;
}

export const IconAi = createIcon(
  <>
    <path d="M12 2l1.09 3.26L16 6l-2.91.74L12 10l-1.09-3.26L8 6l2.91-.74L12 2z"/>
    <path d="M18 8l.73 2.18L21 11l-2.27.82L18 14l-.73-2.18L15 11l2.27-.82L18 8z"/>
    <path d="M6 14l.55 1.64L8 16.18l-1.45.54L6 18.36l-.55-1.64L4 16.18l1.45-.54L6 14z"/>
  </>,
  '0 0 24 24',
  { strokeWidth: 1.5 }
);

export const IconAlert = createIcon(
  <>
    <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
    <line x1="12" y1="9" x2="12" y2="13"/>
    <line x1="12" y1="17" x2="12.01" y2="17"/>
  </>
);

export const IconAlertCircle = createIcon(
  <>
    <circle cx="12" cy="12" r="10"/>
    <line x1="12" y1="8" x2="12" y2="12"/>
    <line x1="12" y1="16" x2="12.01" y2="16"/>
  </>
);

export const IconBatch = createIcon(
  <>
    <rect x="3" y="3" width="18" height="18" rx="2"/>
    <line x1="3" y1="9" x2="21" y2="9"/>
    <line x1="9" y1="3" x2="9" y2="21"/>
  </>
);

export const IconBrain = createIcon(
  <>
    <path d="M9.5 2A2.5 2.5 0 0 1 12 4.5v15a2.5 2.5 0 0 1-4.96.44 2.5 2.5 0 0 1-2.96-3.08 3 3 0 0 1-.34-5.58 2.5 2.5 0 0 1 1.32-4.24 2.5 2.5 0 0 1 1.98-3A2.5 2.5 0 0 1 9.5 2Z"/>
    <path d="M14.5 2A2.5 2.5 0 0 0 12 4.5v15a2.5 2.5 0 0 0 4.96.44 2.5 2.5 0 0 0 2.96-3.08 3 3 0 0 0 .34-5.58 2.5 2.5 0 0 0-1.32-4.24 2.5 2.5 0 0 0-1.98-3A2.5 2.5 0 0 0 14.5 2Z"/>
  </>,
  '0 0 24 24',
  { strokeWidth: 1.8 }
);

export const IconCamera = createIcon(
  <>
    <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/>
    <circle cx="12" cy="13" r="3"/>
  </>
);

export const IconCheckAll = createIcon(
  <>
    <path d="M18 6 7 17l-5-5"/>
    <path d="m22 10-9.5 9.5L10 17"/>
  </>
);

export const IconCheckCircle = createIcon(
  <>
    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
    <polyline points="22 4 12 14.01 9 11.01"/>
  </>
);

export const IconChevronDown = createIcon(
  <polyline points="6 9 12 15 18 9"/>
);

export const IconChevronLeft = createIcon(
  <polyline points="15 18 9 12 15 6"/>
);

export const IconChevronRight = createIcon(
  <polyline points="9 18 15 12 9 6"/>
);

export const IconChevronUp = createIcon(
  <polyline points="18 15 12 9 6 15"/>
);

export const IconCornerUpLeft = createIcon(
  <>
    <polyline points="9 14 4 9 9 4"/>
    <path d="M20 20v-7a4 4 0 0 0-4-4H4"/>
  </>
);

export const IconClipboard = createIcon(
  <>
    <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>
    <rect x="8" y="2" width="8" height="4" rx="1"/>
  </>
);

export const IconClipboardPaste = createIcon(
  <>
    <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>
    <rect x="8" y="2" width="8" height="4" rx="1"/>
    <path d="M12 11h6"/>
    <path d="M12 16h6"/>
    <path d="M8 11h.01"/>
    <path d="M8 16h.01"/>
  </>
);

export const IconScissors = createIcon(
  <>
    <circle cx="6" cy="6" r="3"/>
    <circle cx="6" cy="18" r="3"/>
    <line x1="20" y1="4" x2="8.12" y2="15.88"/>
    <line x1="14.47" y1="14.48" x2="20" y2="20"/>
    <line x1="8.12" y1="8.12" x2="12" y2="12"/>
  </>
);

export const IconClose = createIcon(
  <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth={1.2} strokeLinecap="round"/>,
  '0 0 12 12',
  { fill: 'none', stroke: 'none', strokeWidth: 0 }
);

export const IconCloud = createIcon(
  <path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/>
);

export const IconCode = createIcon(
  <>
    <polyline points="16 18 22 12 16 6"/>
    <polyline points="8 6 2 12 8 18"/>
  </>,
  '0 0 24 24',
  { strokeWidth: 1.8 }
);

export const IconConnections = createIcon(
  <>
    {/* 顶部主机 */}
    <rect x="9" y="1" width="6" height="4" rx="1"/>
    {/* 中心节点 */}
    <circle cx="12" cy="12" r="1.5"/>
    {/* 左侧连接 */}
    <rect x="1" y="18" width="6" height="4" rx="1"/>
    {/* 右侧连接 */}
    <rect x="17" y="18" width="6" height="4" rx="1"/>
    {/* 连线：主机 → 节点 */}
    <line x1="12" y1="5" x2="12" y2="10.5"/>
    {/* 连线：节点 → 左 */}
    <line x1="10.9" y1="13.3" x2="4" y2="18"/>
    {/* 连线：节点 → 右 */}
    <line x1="13.1" y1="13.3" x2="20" y2="18"/>
  </>
);

export const IconConnFTP = createIcon(
  <>
    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
    <polyline points="16 13 12 9 8 13"/>
    <line x1="12" y1="9" x2="12" y2="17"/>
  </>
);

export const IconConnLocal = createIcon(
  <>
    <rect x="2" y="2" width="20" height="20" rx="3"/>
    <polyline points="7 15 10 12 7 9"/>
    <line x1="13" y1="15" x2="17" y2="15"/>
  </>
);

export const IconConnRDP = createIcon(
  <>
    <rect x="2" y="3" width="20" height="14" rx="2"/>
    <line x1="8" y1="21" x2="16" y2="21"/>
    <line x1="12" y1="17" x2="12" y2="21"/>
    <rect x="7" y="7" width="4" height="3" rx="0.5"/>
    <rect x="13" y="7" width="4" height="3" rx="0.5"/>
    <rect x="7" y="12" width="10" height="2" rx="0.5"/>
  </>
);

export const IconConnSSH = createIcon(
  <>
    <polyline points="4 17 10 11 4 5"/>
    <line x1="12" y1="19" x2="20" y2="19"/>
  </>
);

export const IconConnTelnet = createIcon(
  <>
    <rect x="2" y="3" width="20" height="14" rx="2"/>
    <path d="M6 10l3 3-3 3"/>
    <line x1="11" y1="13" x2="18" y2="13"/>
  </>
);

export const IconConnVNC = createIcon(
  <>
    <rect x="2" y="3" width="20" height="14" rx="2"/>
    <line x1="8" y1="21" x2="16" y2="21"/>
    <line x1="12" y1="17" x2="12" y2="21"/>
    <circle cx="12" cy="10" r="3"/>
  </>
);

export const IconContainer = createIcon(
  <>
    <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
    <polyline points="3.29 7 12 12 20.71 7"/>
    <line x1="12" y1="22" x2="12" y2="12"/>
  </>
);

export const IconCopy = createIcon(
  <>
    <rect x="9" y="9" width="13" height="13" rx="2"/>
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
  </>
);

export const IconDatabase = createIcon(
  <>
    <ellipse cx="12" cy="5" rx="9" ry="3"/>
    <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/>
    <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>
  </>
);

export const IconDocker = createIcon(
  <>
    <rect x="2" y="12" width="4" height="4"/>
    <rect x="7" y="12" width="4" height="4"/>
    <rect x="12" y="12" width="4" height="4"/>
    <rect x="7" y="7" width="4" height="4"/>
    <rect x="12" y="7" width="4" height="4"/>
    <rect x="12" y="2" width="4" height="4"/>
    <path d="M22 13c0 3-2 7-8 7s-12-2-12-5"/>
  </>
);

export const IconDownload = createIcon(
  <>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
    <polyline points="7 10 12 15 17 10"/>
    <line x1="12" y1="15" x2="12" y2="3"/>
  </>
);

export const IconEdit = createIcon(
  <>
    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
  </>
);

export const IconEdit3 = createIcon(
  <>
    <path d="M12 20h9"/>
    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>
  </>
);

export const IconArrowsMove = createIcon(
  <>
    <polyline points="5 9 2 12 5 15"/>
    <polyline points="9 5 12 2 15 5"/>
    <polyline points="15 19 12 22 9 19"/>
    <polyline points="19 9 22 12 19 15"/>
    <line x1="2" y1="12" x2="22" y2="12"/>
    <line x1="12" y1="2" x2="12" y2="22"/>
  </>
);

export const IconFileArchive = createIcon(
  <>
    <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/>
    <polyline points="14 2 14 8 20 8"/>
    <rect x="8" y="12" width="8" height="6" rx="1"/>
    <path d="M10 12v-2h4v2"/>
  </>
);

export const IconFileCode = createIcon(
  <>
    <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/>
    <polyline points="14 2 14 8 20 8"/>
    <path d="m10 13-2 2 2 2"/>
    <path d="m14 17 2-2-2-2"/>
  </>
);

export const IconFileImage = createIcon(
  <>
    <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/>
    <polyline points="14 2 14 8 20 8"/>
    <circle cx="10" cy="13" r="2"/>
    <path d="m20 17-1.09-1.09a2 2 0 0 0-2.82 0L10 22"/>
  </>
);

export const IconFileKey = createIcon(
  <>
    <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/>
    <polyline points="14 2 14 8 20 8"/>
    <circle cx="10" cy="16" r="2"/>
    <path d="m16 10-4.5 4.5"/>
    <path d="m15 11 1 1"/>
  </>
);

export const IconFilePlus = createIcon(
  <>
    <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/>
    <polyline points="14 2 14 8 20 8"/>
    <line x1="12" y1="13" x2="12" y2="19"/>
    <line x1="9" y1="16" x2="15" y2="16"/>
  </>
);

export const IconFileText = createIcon(
  <>
    <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/>
    <polyline points="14 2 14 8 20 8"/>
  </>
);

export const IconFolder = createIcon(
  <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
);

export const IconFolderPlus = createIcon(
  <>
    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
    <line x1="12" y1="11" x2="12" y2="17"/>
    <line x1="9" y1="14" x2="15" y2="14"/>
  </>
);

export const IconGear = createIcon(
  <>
    <circle cx="12" cy="12" r="3"/>
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
  </>,
  '0 0 24 24',
  { strokeWidth: 1.8 }
);

export const IconGlobe = createIcon(
  <>
    <circle cx="12" cy="12" r="10"/>
    <line x1="2" y1="12" x2="22" y2="12"/>
    <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
  </>
);

export const IconHome = createIcon(
  <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9z"/>
);

export const IconInfo = createIcon(
  <>
    <circle cx="12" cy="12" r="10"/>
    <line x1="12" y1="16" x2="12" y2="12"/>
    <line x1="12" y1="8" x2="12.01" y2="8"/>
  </>
);

export const IconLoader = createIcon(
  <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>,
  '0 0 24 24',
  { strokeWidth: 2 }
);

export const IconLock = createIcon(
  <>
    <rect x="3" y="11" width="18" height="11" rx="2"/>
    <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
  </>
);

export const IconLogo = createIcon(
  <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>
);

export const IconMaximize = createIcon(
  <rect x="2" y="2" width="8" height="8" rx="1" fill="none" stroke="currentColor" strokeWidth={1}/>,
  '0 0 12 12',
  { stroke: 'none', strokeWidth: 0 }
);

export const IconMinimize = createIcon(
  <rect x="2" y="5.5" width="8" height="1" rx="0.5" fill="currentColor"/>,
  '0 0 12 12',
  { stroke: 'none', strokeWidth: 0 }
);

export const IconMonitor = createIcon(
  <>
    <rect x="2" y="3" width="20" height="14" rx="2"/>
    <line x1="8" y1="21" x2="16" y2="21"/>
    <line x1="12" y1="17" x2="12" y2="21"/>
  </>
);

export const IconPackage = createIcon(
  <>
    <path d="M16.5 9.4 7.55 4.24"/>
    <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
    <polyline points="3.29 7 12 12 20.71 7"/>
    <line x1="12" y1="22" x2="12" y2="12"/>
  </>
);

export const IconPause = createIcon(
  <>
    <rect x="6" y="4" width="4" height="16"/>
    <rect x="14" y="4" width="4" height="16"/>
  </>
);

export const IconPin = createIcon(
  <>
    <path d="M12 17v5"/>
    <path d="M8 3h8l-1 5 3 3v1H6v-1l3-3-1-5z"/>
  </>,
  '0 0 24 24',
  { strokeWidth: 1.7 }
);

export const IconPlay = createIcon(
  <polygon points="5 3 19 12 5 21 5 3"/>
);

export const IconPlus = createIcon(
  <>
    <line x1="12" y1="5" x2="12" y2="19"/>
    <line x1="5" y1="12" x2="19" y2="12"/>
  </>
);

export const IconRefresh = createIcon(
  <>
    <polyline points="23 4 23 10 17 10"/>
    <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
  </>
);

export const IconRepeat = createIcon(
  <>
    <polyline points="17 1 21 5 17 9"/>
    <path d="M3 11V9a4 4 0 0 1 4-4h14"/>
    <polyline points="7 23 3 19 7 15"/>
    <path d="M21 13v2a4 4 0 0 1-4 4H3"/>
  </>
);

export const IconRocket = createIcon(
  <>
    <path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/>
    <path d="M12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/>
    <path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0"/>
    <path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/>
  </>
);

export const IconRotateCw = createIcon(
  <>
    <polyline points="23 4 23 10 17 10"/>
    <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
  </>
);

export const IconSearch = createIcon(
  <>
    <circle cx="11" cy="11" r="8"/>
    <line x1="21" y1="21" x2="16.65" y2="16.65"/>
  </>
);

export const IconSend = createIcon(
  <>
    <line x1="22" y1="2" x2="11" y2="13"/>
    <polygon points="22 2 15 22 11 13 2 9 22 2"/>
  </>
);

export const IconServer = createIcon(
  <>
    <rect x="2" y="2" width="20" height="8" rx="2"/>
    <rect x="2" y="14" width="20" height="8" rx="2"/>
    <circle cx="6" cy="6" r="1"/>
    <circle cx="6" cy="18" r="1"/>
  </>,
  '0 0 24 24',
  { strokeWidth: 1.8 }
);

export const IconShield = createIcon(
  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
);

export const IconSplit = createIcon(
  <>
    <rect x="2" y="3" width="20" height="18" rx="2"/>
    <line x1="12" y1="3" x2="12" y2="21"/>
  </>
);

export const IconStop = createIcon(
  <rect x="3" y="3" width="18" height="18" rx="2"/>
);

export const IconTerminal = createIcon(
  <>
    <polyline points="4 17 10 11 4 5"/>
    <line x1="12" y1="19" x2="20" y2="19"/>
  </>
);

export const IconTunnel = createIcon(
  <>
    <path d="M2 12h4l3-9 4 18 3-9h4"/>
    <circle cx="20" cy="12" r="2"/>
    <circle cx="4" cy="12" r="2"/>
  </>,
  '0 0 24 24',
  { strokeWidth: 1.8 }
);

export const IconTransfer = createIcon(
  <>
    <path d="M7 18l-4-4 4-4"/>
    <path d="M17 6l4 4-4 4"/>
    <line x1="3" y1="14" x2="21" y2="14"/>
    <line x1="3" y1="10" x2="21" y2="10"/>
  </>
);

export const IconTrash = createIcon(
  <>
    <path d="M3 6h18"/>
    <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
    <path d="M5 6v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6"/>
  </>
);

export const IconUpload = createIcon(
  <>
    <polyline points="16 16 12 12 8 16"/>
    <line x1="12" y1="12" x2="12" y2="21"/>
    <path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/>
  </>
);

export const IconUser = createIcon(
  <>
    <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/>
    <circle cx="12" cy="7" r="4"/>
  </>
);

export const IconWrench = createIcon(
  <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>
);

export const IconX = createIcon(
  <>
    <line x1="18" y1="6" x2="6" y2="18"/>
    <line x1="6" y1="6" x2="18" y2="18"/>
  </>
);

export const IconZap = createIcon(
  <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>
);

export type IconName =
  | 'ai' | 'alert' | 'alertCircle' | 'batch' | 'brain' | 'camera'
  | 'checkAll' | 'checkCircle' | 'chevronDown' | 'chevronLeft' | 'chevronRight'
  | 'chevronUp' | 'clipboard' | 'clipboardPaste' | 'scissors' | 'close' | 'cornerUpLeft'
  | 'cloud' | 'code' | 'connections' | 'connFTP' | 'connLocal' | 'connRDP'
  | 'connSSH' | 'connTelnet' | 'connVNC' | 'container' | 'copy'
  | 'database' | 'docker' | 'download' | 'edit' | 'edit3' | 'arrowsMove' | 'fileArchive'
  | 'fileCode' | 'fileImage' | 'fileKey' | 'filePlus' | 'fileText'
  | 'folder' | 'folderPlus' | 'gear' | 'globe' | 'home'
  | 'info' | 'lock' | 'logo' | 'maximize' | 'minimize'
  | 'monitor' | 'package' | 'pause' | 'pin' | 'play' | 'plus'
  | 'refresh' | 'repeat' | 'rocket' | 'rotateCw' | 'search'
  | 'send' | 'server' | 'shield' | 'split' | 'stop'
  | 'terminal' | 'tunnel' | 'transfer' | 'trash' | 'upload' | 'user'
  | 'wrench' | 'x' | 'zap';

export const iconMap: Record<IconName, React.ComponentType<IconProps>> = {
  ai: IconAi,
  alert: IconAlert,
  alertCircle: IconAlertCircle,
  batch: IconBatch,
  brain: IconBrain,
  camera: IconCamera,
  checkAll: IconCheckAll,
  checkCircle: IconCheckCircle,
  chevronDown: IconChevronDown,
  chevronLeft: IconChevronLeft,
  chevronRight: IconChevronRight,
  chevronUp: IconChevronUp,
  clipboard: IconClipboard,
  clipboardPaste: IconClipboardPaste,
  scissors: IconScissors,
  close: IconClose,
  cornerUpLeft: IconCornerUpLeft,
  cloud: IconCloud,
  code: IconCode,
  connections: IconConnections,
  connFTP: IconConnFTP,
  connLocal: IconConnLocal,
  connRDP: IconConnRDP,
  connSSH: IconConnSSH,
  connTelnet: IconConnTelnet,
  connVNC: IconConnVNC,
  container: IconContainer,
  copy: IconCopy,
  database: IconDatabase,
  docker: IconDocker,
  download: IconDownload,
  edit: IconEdit,
  edit3: IconEdit3,
  arrowsMove: IconArrowsMove,
  fileArchive: IconFileArchive,
  fileCode: IconFileCode,
  fileImage: IconFileImage,
  fileKey: IconFileKey,
  filePlus: IconFilePlus,
  fileText: IconFileText,
  folder: IconFolder,
  folderPlus: IconFolderPlus,
  gear: IconGear,
  globe: IconGlobe,
  home: IconHome,
  info: IconInfo,
  lock: IconLock,
  logo: IconLogo,
  maximize: IconMaximize,
  minimize: IconMinimize,
  monitor: IconMonitor,
  package: IconPackage,
  pause: IconPause,
  pin: IconPin,
  play: IconPlay,
  plus: IconPlus,
  refresh: IconRefresh,
  repeat: IconRepeat,
  rocket: IconRocket,
  rotateCw: IconRotateCw,
  search: IconSearch,
  send: IconSend,
  server: IconServer,
  shield: IconShield,
  split: IconSplit,
  stop: IconStop,
  terminal: IconTerminal,
  tunnel: IconTunnel,
  transfer: IconTransfer,
  trash: IconTrash,
  upload: IconUpload,
  user: IconUser,
  wrench: IconWrench,
  x: IconX,
  zap: IconZap,
};

export function Icon({ name, ...props }: IconProps & { name: IconName }) {
  const IconComponent = iconMap[name];
  return <IconComponent {...props} />;
}
