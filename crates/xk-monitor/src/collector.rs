//! 系统指标采集命令生成与解析

use chrono::Utc;

use crate::metrics::{SystemMetrics, TopProcess};

/// 返回组合采集命令（单条 SSH exec）
///
/// 使用 `__CPU__`/`__MEM__`/`__DISK__`/`__LOAD__`/`__NET__`/`__UPTIME__`/`__TOPCPU__`/`__TOPMEM__` 标记分隔各段输出。
pub fn collect_command() -> &'static str {
    // 各段用 `;` 分隔（而非 `&&`）：任一段失败不中断后续段，
    // 保证所有标记都输出，parse_metrics 对缺值段自行容错
    concat!(
        "echo '__CPU__' ; top -bn1 | grep 'Cpu(s)' | awk '{print $2+$4}' ; ",
        "echo '__MEM__' ; awk '/MemTotal:/{t=$2} /MemAvailable:/{a=$2} END{u=t-a; printf \"%d %d %.1f\\n\",t/1024,u/1024,u/t*100}' /proc/meminfo ; ",
        "echo '__DISK__' ; df -h / | awk 'NR==2{gsub(/%/,\"\",$5); print $5}' ; ",
        "echo '__LOAD__' ; cat /proc/loadavg | awk '{print $1,$2,$3}' ; ",
        "echo '__NET__' ; cat /proc/net/dev | awk '/eth0:|ens|enp|wlan0:/{gsub(/:/,\" \",$1); print $2,$10}' | head -1 ; ",
        "echo '__UPTIME__' ; uptime -p 2>/dev/null || uptime ; ",
        "echo '__TOPCPU__' ; ps -eo pid=,comm=,%cpu= --sort=-%cpu | head -5 ; ",
        "echo '__TOPMEM__' ; ps -eo pid=,comm=,rss=,%mem= --sort=-rss | head -5"
    )
}

/// 解析采集命令的 stdout，提取各段指标
pub fn parse_metrics(stdout: &str) -> Option<SystemMetrics> {
    let cpu = parse_section(stdout, "__CPU__", "__MEM__")?;
    let mem = parse_section(stdout, "__MEM__", "__DISK__")?;
    let disk = parse_section(stdout, "__DISK__", "__LOAD__")?;
    let load = parse_section(stdout, "__LOAD__", "__NET__")?;
    let net = parse_section(stdout, "__NET__", "__UPTIME__")?;
    let uptime = parse_section(stdout, "__UPTIME__", "__TOPCPU__")?;
    let top_cpu = parse_section(stdout, "__TOPCPU__", "__TOPMEM__")?;
    let top_mem = parse_section_tail(stdout, "__TOPMEM__")?;

    let cpu_percent = cpu.trim().parse::<f64>().unwrap_or(0.0);

    let mem_parts: Vec<&str> = mem.trim().split_whitespace().collect();
    let (mem_total_mb, mem_used_mb, mem_percent) = if mem_parts.len() >= 3 {
        (
            mem_parts[0].parse::<f64>().unwrap_or(0.0),
            mem_parts[1].parse::<f64>().unwrap_or(0.0),
            mem_parts[2].parse::<f64>().unwrap_or(0.0),
        )
    } else {
        (0.0, 0.0, 0.0)
    };

    let disk_percent = disk.trim().parse::<f64>().unwrap_or(0.0);
    let load_avg = load.trim().to_string();

    let net_parts: Vec<&str> = net.trim().split_whitespace().collect();
    let (net_rx_bytes, net_tx_bytes) = if net_parts.len() >= 2 {
        (
            net_parts[0].parse::<u64>().unwrap_or(0),
            net_parts[1].parse::<u64>().unwrap_or(0),
        )
    } else {
        (0, 0)
    };

    Some(SystemMetrics {
        timestamp: Utc::now(),
        cpu_percent,
        mem_percent,
        mem_used_mb,
        mem_total_mb,
        disk_percent,
        load_avg,
        uptime: uptime.trim().to_string(),
        net_rx_bytes,
        net_tx_bytes,
        top_cpu_processes: parse_top_cpu_processes(&top_cpu),
        top_mem_processes: parse_top_mem_processes(&top_mem),
    })
}

fn parse_top_cpu_processes(section: &str) -> Vec<TopProcess> {
    section
        .lines()
        .filter_map(|line| {
            let parts: Vec<&str> = line.split_whitespace().collect();
            if parts.len() < 3 {
                return None;
            }
            Some(TopProcess {
                pid: parts[0].parse::<u32>().ok()?,
                name: parts[1].to_string(),
                value: parts[2].parse::<f64>().unwrap_or(0.0),
                memory_mb: 0.0,
            })
        })
        .collect()
}

fn parse_top_mem_processes(section: &str) -> Vec<TopProcess> {
    section
        .lines()
        .filter_map(|line| {
            let parts: Vec<&str> = line.split_whitespace().collect();
            if parts.len() < 4 {
                return None;
            }
            Some(TopProcess {
                pid: parts[0].parse::<u32>().ok()?,
                name: parts[1].to_string(),
                memory_mb: parts[2].parse::<f64>().unwrap_or(0.0) / 1024.0,
                value: parts[3].parse::<f64>().unwrap_or(0.0),
            })
        })
        .collect()
}

/// 提取两个标记之间的文本
fn parse_section(text: &str, start_marker: &str, end_marker: &str) -> Option<String> {
    let start = text.find(start_marker)? + start_marker.len();
    let end = text.find(end_marker)?;
    if start >= end {
        return None;
    }
    Some(text[start..end].trim().to_string())
}

/// 提取标记之后到末尾的文本
fn parse_section_tail(text: &str, marker: &str) -> Option<String> {
    let start = text.find(marker)? + marker.len();
    Some(text[start..].trim().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_metrics() {
        let stdout = r#"__CPU__
25.3
__MEM__
7982 4521 56.6
__DISK__
42
__LOAD__
1.23 0.98 0.76
__NET__
123456789 987654321
__UPTIME__
up 3 days, 4 hours
__TOPCPU__
2345 java 48.2
782 node 18.7
__TOPMEM__
2345 java 1863680 22.4
991 postgres 880640 10.5"#;

        let m = parse_metrics(stdout).expect("should parse");
        assert!((m.cpu_percent - 25.3).abs() < 0.01);
        assert!((m.mem_percent - 56.6).abs() < 0.1);
        assert!((m.disk_percent - 42.0).abs() < 0.01);
        assert_eq!(m.load_avg, "1.23 0.98 0.76");
        assert_eq!(m.uptime, "up 3 days, 4 hours");
        assert_eq!(m.net_rx_bytes, 123456789);
        assert_eq!(m.net_tx_bytes, 987654321);
        assert_eq!(m.top_cpu_processes.len(), 2);
        assert_eq!(m.top_mem_processes.len(), 2);
    }

    #[test]
    fn test_collect_command_not_empty() {
        assert!(!collect_command().is_empty());
    }
}
