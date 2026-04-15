use xk_monitor::parse_metrics;

#[test]
fn parse_metrics_includes_uptime_and_top_processes() {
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

    let metrics = parse_metrics(stdout).expect("should parse monitor payload");

    assert_eq!(metrics.uptime, "up 3 days, 4 hours");
    assert_eq!(metrics.top_cpu_processes.len(), 2);
    assert_eq!(metrics.top_cpu_processes[0].pid, 2345);
    assert_eq!(metrics.top_cpu_processes[0].name, "java");
    assert!((metrics.top_cpu_processes[0].value - 48.2).abs() < 0.01);

    assert_eq!(metrics.top_mem_processes.len(), 2);
    assert_eq!(metrics.top_mem_processes[0].pid, 2345);
    assert_eq!(metrics.top_mem_processes[0].name, "java");
    assert!((metrics.top_mem_processes[0].memory_mb - 1820.0).abs() < 0.01);
    assert!((metrics.top_mem_processes[0].value - 22.4).abs() < 0.01);
}
