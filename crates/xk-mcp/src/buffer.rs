use std::collections::VecDeque;

/// 终端输出环形缓冲区，按字节保留最近的纯文本内容。
pub struct RingBuffer {
    buf: VecDeque<u8>,
    capacity: usize,
    total_written: usize,
}

impl RingBuffer {
    pub fn new(capacity: usize) -> Self {
        Self {
            buf: VecDeque::with_capacity(capacity),
            capacity,
            total_written: 0,
        }
    }

    pub fn len(&self) -> usize {
        self.buf.len()
    }

    pub fn cursor(&self) -> usize {
        self.total_written
    }

    pub fn push(&mut self, data: &[u8]) {
        let stripped = strip_ansi_escapes::strip(data);
        if stripped.is_empty() {
            return;
        }

        self.total_written = self.total_written.saturating_add(stripped.len());
        for byte in stripped {
            if self.buf.len() == self.capacity {
                let _ = self.buf.pop_front();
            }
            self.buf.push_back(byte);
        }
    }

    pub fn tail(&self, max_bytes: usize) -> String {
        if self.buf.is_empty() || max_bytes == 0 {
            return String::new();
        }

        let start = self.buf.len().saturating_sub(max_bytes);
        let data: Vec<u8> = self.buf.iter().skip(start).copied().collect();
        String::from_utf8_lossy(&data).into_owned()
    }

    pub fn since(&self, cursor: usize, max_bytes: usize) -> String {
        if self.buf.is_empty() || max_bytes == 0 {
            return String::new();
        }

        let available_start = self.total_written.saturating_sub(self.buf.len());
        let start_cursor = cursor.max(available_start);
        if start_cursor >= self.total_written {
            return String::new();
        }

        let skip = start_cursor.saturating_sub(available_start);
        let mut data: Vec<u8> = self.buf.iter().skip(skip).copied().collect();
        // since 语义是"自 cursor 起的新增输出"，超限时保留开头（含最早的关键报错），
        // 丢弃尾部并提示截断；"最近输出"场景请用 tail
        let truncated = data.len() > max_bytes;
        if truncated {
            data.truncate(max_bytes);
        }
        let mut text = String::from_utf8_lossy(&data).into_owned();
        if truncated {
            text.push_str("\n[输出已截断]");
        }
        text
    }

    pub fn clear(&mut self) {
        self.buf.clear();
    }
}
