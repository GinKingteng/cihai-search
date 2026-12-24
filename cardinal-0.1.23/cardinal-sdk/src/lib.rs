mod event;
mod event_flag;
#[cfg(target_os = "macos")]
mod event_stream;
#[cfg(not(target_os = "macos"))]
#[path = "event_stream_windows.rs"]
mod event_stream;
mod utils;

pub use event::FsEvent;
pub use event_flag::{EventFlag, EventType, ScanType};
#[cfg(target_os = "macos")]
pub use event_stream::EventStream;
pub use event_stream::EventWatcher;
#[cfg(target_os = "macos")]
pub use objc2_core_services::FSEventStreamEventId;
#[cfg(not(target_os = "macos"))]
pub type FSEventStreamEventId = u64;
pub use utils::{current_event_id, event_id_to_timestamp};
