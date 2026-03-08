/**
 * 预置命令片段库 — 84 条运维命令，11 个分类
 *
 * 迁移自 design/reference/snippets.js
 */

export interface Snippet {
  cat: string;
  icon: string;
  label: string;
  cmd: string;
  desc: string;
}

export const SNIPPETS: Snippet[] = [
  // ── 系统信息 ──
  { cat: '系统信息', icon: 'monitor', label: '系统概览', cmd: 'uname -a && uptime && whoami', desc: '内核版本、运行时间、当前用户' },
  { cat: '系统信息', icon: 'monitor', label: 'CPU 信息', cmd: "lscpu | head -20", desc: 'CPU 架构、核心数、型号' },
  { cat: '系统信息', icon: 'monitor', label: '内存使用', cmd: 'free -h', desc: '内存和交换分区用量' },
  { cat: '系统信息', icon: 'monitor', label: '磁盘空间', cmd: 'df -h', desc: '各分区剩余空间' },
  { cat: '系统信息', icon: 'monitor', label: '磁盘IO', cmd: 'iostat -x 1 3 2>/dev/null || echo "需安装 sysstat: apt install sysstat"', desc: '磁盘读写性能' },
  { cat: '系统信息', icon: 'monitor', label: 'IP 地址', cmd: "ip addr show | grep 'inet ' | awk '{print $2}'", desc: '所有网络接口IP' },
  { cat: '系统信息', icon: 'monitor', label: '公网IP', cmd: 'curl -s ifconfig.me && echo', desc: '获取公网IP地址' },
  { cat: '系统信息', icon: 'monitor', label: '系统负载', cmd: 'cat /proc/loadavg && echo "---" && top -bn1 | head -5', desc: '负载均值和进程概况' },
  { cat: '系统信息', icon: 'monitor', label: '开机启动项', cmd: 'systemctl list-unit-files --type=service --state=enabled', desc: '已启用的系统服务' },
  { cat: '系统信息', icon: 'monitor', label: '最近登录', cmd: 'last -n 20', desc: '最近20条登录记录' },

  // ── 进程管理 ──
  { cat: '进程管理', icon: 'gear', label: 'TOP 10 CPU', cmd: "ps aux --sort=-%cpu | head -11", desc: 'CPU占用最高的10个进程' },
  { cat: '进程管理', icon: 'gear', label: 'TOP 10 内存', cmd: "ps aux --sort=-%mem | head -11", desc: '内存占用最高的10个进程' },
  { cat: '进程管理', icon: 'gear', label: '查找进程', cmd: "ps aux | grep -v grep | grep ''", desc: '按名称搜索进程 (修改引号内容)' },
  { cat: '进程管理', icon: 'gear', label: '端口占用', cmd: 'ss -tlnp', desc: '查看所有监听端口和对应进程' },
  { cat: '进程管理', icon: 'gear', label: '查端口进程', cmd: 'lsof -i :80', desc: '查看占用80端口的进程 (修改端口号)' },
  { cat: '进程管理', icon: 'gear', label: '僵尸进程', cmd: "ps aux | awk '$8 ~ /Z/ {print}'", desc: '查找僵尸进程' },

  // ── 网络诊断 ──
  { cat: '网络诊断', icon: 'globe', label: '网络连接', cmd: 'ss -s', desc: '连接数统计' },
  { cat: '网络诊断', icon: 'globe', label: '路由表', cmd: 'ip route', desc: '查看路由表' },
  { cat: '网络诊断', icon: 'globe', label: 'DNS 解析', cmd: 'cat /etc/resolv.conf', desc: '查看DNS配置' },
  { cat: '网络诊断', icon: 'globe', label: '连通性测试', cmd: 'ping -c 4 8.8.8.8', desc: 'Ping Google DNS' },
  { cat: '网络诊断', icon: 'globe', label: '端口连通', cmd: 'nc -zv localhost 80 2>&1 || echo "nc未安装"', desc: '测试端口是否可达 (修改地址和端口)' },
  { cat: '网络诊断', icon: 'globe', label: '防火墙规则', cmd: 'iptables -L -n --line-numbers 2>/dev/null || ufw status verbose 2>/dev/null || firewall-cmd --list-all 2>/dev/null || echo "未检测到防火墙"', desc: '查看防火墙规则' },
  { cat: '网络诊断', icon: 'globe', label: '流量监控', cmd: 'cat /proc/net/dev', desc: '各网卡收发字节数' },

  // ── Docker ──
  { cat: 'Docker', icon: 'container', label: '容器列表', cmd: 'docker ps -a --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}\t{{.Image}}"', desc: '所有容器状态' },
  { cat: 'Docker', icon: 'container', label: '镜像列表', cmd: 'docker images --format "table {{.Repository}}\t{{.Tag}}\t{{.Size}}"', desc: '所有本地镜像' },
  { cat: 'Docker', icon: 'container', label: '容器资源', cmd: 'docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.NetIO}}"', desc: '容器CPU/内存/网络' },
  { cat: 'Docker', icon: 'container', label: '磁盘占用', cmd: 'docker system df', desc: 'Docker整体磁盘占用' },
  { cat: 'Docker', icon: 'container', label: '清理垃圾', cmd: 'docker system prune -f && docker volume prune -f', desc: '清理未使用的容器/镜像/卷' },
  { cat: 'Docker', icon: 'container', label: '容器日志', cmd: 'docker logs --tail 50 ', desc: '查看容器最后50行日志 (补充容器名)' },
  { cat: 'Docker', icon: 'container', label: 'Compose 状态', cmd: 'docker compose ps 2>/dev/null || docker-compose ps', desc: '查看compose服务状态' },

  // ── Nginx ──
  { cat: 'Nginx', icon: 'wrench', label: '配置测试', cmd: 'nginx -t', desc: '检查Nginx配置语法' },
  { cat: 'Nginx', icon: 'wrench', label: '重载配置', cmd: 'nginx -s reload', desc: '不停机重载配置' },
  { cat: 'Nginx', icon: 'wrench', label: '查看配置', cmd: 'cat /etc/nginx/nginx.conf', desc: '主配置文件' },
  { cat: 'Nginx', icon: 'wrench', label: '站点列表', cmd: 'ls -la /etc/nginx/sites-enabled/ 2>/dev/null || ls -la /etc/nginx/conf.d/', desc: '已启用的站点配置' },
  { cat: 'Nginx', icon: 'wrench', label: '访问日志', cmd: 'tail -50 /var/log/nginx/access.log', desc: '最近50条访问记录' },
  { cat: 'Nginx', icon: 'wrench', label: '错误日志', cmd: 'tail -50 /var/log/nginx/error.log', desc: '最近50条错误日志' },
  { cat: 'Nginx', icon: 'wrench', label: 'SSL 证书到期', cmd: "for f in /etc/nginx/ssl/*.pem /etc/letsencrypt/live/*/cert.pem; do [ -f \"$f\" ] && echo \"$f:\" && openssl x509 -enddate -noout -in \"$f\"; done", desc: '检查SSL证书有效期' },

  // ── 安全 ──
  { cat: '安全', icon: 'shield', label: '登录失败', cmd: 'grep "Failed password" /var/log/auth.log 2>/dev/null | tail -20 || journalctl -u sshd --no-pager | grep "Failed" | tail -20', desc: 'SSH暴力破解检测' },
  { cat: '安全', icon: 'shield', label: '当前连接', cmd: 'who && echo "---" && w', desc: '当前登录的用户和活动' },
  { cat: '安全', icon: 'shield', label: 'SUID 文件', cmd: 'find / -perm -4000 -type f 2>/dev/null | head -20', desc: '查找SUID权限文件 (安全审计)' },
  { cat: '安全', icon: 'shield', label: '开放端口', cmd: 'ss -tlnp | grep -v "127.0.0"', desc: '对外开放的端口' },
  { cat: '安全', icon: 'shield', label: 'SSH 配置', cmd: 'grep -E "^(Port|PermitRootLogin|PasswordAuthentication|PubkeyAuthentication)" /etc/ssh/sshd_config', desc: 'SSH安全配置检查' },

  // ── 文件操作 ──
  { cat: '文件操作', icon: 'folder', label: '大文件搜索', cmd: 'find / -type f -size +100M -exec ls -lh {} + 2>/dev/null | sort -k5 -rh | head -20', desc: '查找超过100MB的文件' },
  { cat: '文件操作', icon: 'folder', label: '目录大小', cmd: 'du -sh /* 2>/dev/null | sort -rh | head -15', desc: '根目录各子目录大小' },
  { cat: '文件操作', icon: 'folder', label: '最近修改', cmd: 'find /etc -type f -mtime -1 2>/dev/null | head -20', desc: '24小时内修改的配置文件' },
  { cat: '文件操作', icon: 'folder', label: '权限修复', cmd: "find /var/www -type d -exec chmod 755 {} + && find /var/www -type f -exec chmod 644 {} + && echo 'done'", desc: '重置web目录标准权限' },

  // ── 服务管理 ──
  { cat: '服务管理', icon: 'repeat', label: '服务状态', cmd: 'systemctl status nginx mysql docker 2>/dev/null | grep -E "(Active|●)"', desc: '常用服务运行状态' },
  { cat: '服务管理', icon: 'repeat', label: '失败服务', cmd: 'systemctl list-units --state=failed', desc: '查找启动失败的服务' },
  { cat: '服务管理', icon: 'repeat', label: '系统日志', cmd: 'journalctl -p err --since "1 hour ago" --no-pager | tail -30', desc: '最近1小时的错误日志' },
  { cat: '服务管理', icon: 'repeat', label: 'Crontab', cmd: 'crontab -l 2>/dev/null && echo "---系统级---" && ls /etc/cron.d/', desc: '查看定时任务' },

  // ── 数据库 ──
  { cat: '数据库', icon: 'database', label: 'MySQL 状态', cmd: 'mysqladmin status 2>/dev/null || systemctl status mysql 2>/dev/null || systemctl status mariadb 2>/dev/null', desc: 'MySQL/MariaDB 运行状态' },
  { cat: '数据库', icon: 'database', label: 'MySQL 进程', cmd: 'mysqladmin processlist 2>/dev/null || echo "需要MySQL客户端"', desc: '当前数据库连接和查询' },
  { cat: '数据库', icon: 'database', label: 'Redis 信息', cmd: 'redis-cli info 2>/dev/null | head -30 || echo "Redis未安装或未运行"', desc: 'Redis 服务器信息' },
  { cat: '数据库', icon: 'database', label: 'Redis 内存', cmd: 'redis-cli info memory 2>/dev/null || echo "Redis未安装"', desc: 'Redis 内存使用情况' },

  // ── 性能调优 ──
  { cat: '性能调优', icon: 'rocket', label: '连接数限制', cmd: 'ulimit -n && sysctl net.core.somaxconn', desc: '文件描述符和连接队列限制' },
  { cat: '性能调优', icon: 'rocket', label: '内核参数', cmd: 'sysctl -a 2>/dev/null | grep -E "(tcp_tw|tcp_fin|somaxconn|file-max|ip_forward)"', desc: '关键内核网络参数' },
  { cat: '性能调优', icon: 'rocket', label: '交换分区', cmd: 'swapon --show && free -h | grep Swap', desc: '交换分区使用情况' },
  { cat: '性能调优', icon: 'rocket', label: 'OOM 记录', cmd: 'dmesg | grep -i "oom\\|out of memory" | tail -10', desc: '检查是否发生过内存溢出' },

  // ── 快捷操作 ──
  { cat: '快捷操作', icon: 'zap', label: '更新系统', cmd: 'apt update && apt list --upgradable 2>/dev/null || yum check-update', desc: '检查可用更新' },
  { cat: '快捷操作', icon: 'zap', label: '清理日志', cmd: "find /var/log -name '*.gz' -delete && find /var/log -name '*.old' -delete && journalctl --vacuum-time=7d && echo '已清理'", desc: '清理7天前的日志' },
  { cat: '快捷操作', icon: 'zap', label: '时间同步', cmd: 'timedatectl status && chronyc tracking 2>/dev/null || ntpq -p 2>/dev/null', desc: '检查时间同步状态' },
  { cat: '快捷操作', icon: 'zap', label: '证书到期', cmd: "echo | openssl s_client -connect localhost:443 2>/dev/null | openssl x509 -noout -dates", desc: '检查443端口SSL证书' },
];

/** 所有分类名称（去重保序） */
export const SNIPPET_CATEGORIES: string[] = [...new Set(SNIPPETS.map((s) => s.cat))];
