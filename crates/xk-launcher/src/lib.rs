//! XK-Terminal 外部程序启动器（RDP/VNC）

pub mod rdp;
pub mod vnc;

pub use rdp::launch_rdp;
pub use vnc::launch_vnc;
