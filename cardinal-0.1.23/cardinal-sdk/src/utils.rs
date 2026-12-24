#[cfg(unix)]
pub use libc::dev_t;
#[cfg(not(unix))]
pub type dev_t = u64;

#[cfg(target_os = "macos")]
use objc2_core_services::{FSEventsGetCurrentEventId, FSEventsGetLastEventIdForDeviceBeforeTime};
use std::time::SystemTime;

pub fn current_timestamp() -> i64 {
    SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or_default()
}

#[cfg(target_os = "macos")]
pub fn current_event_id() -> u64 {
    unsafe { FSEventsGetCurrentEventId() }
}

#[cfg(not(target_os = "macos"))]
pub fn current_event_id() -> u64 {
    use std::sync::atomic::{AtomicU64, Ordering};
    static COUNTER: AtomicU64 = AtomicU64::new(1);
    COUNTER.fetch_add(1, Ordering::Relaxed)
}

#[cfg(target_os = "macos")]
pub fn last_event_id_before_time(dev: dev_t, timestamp: i64) -> u64 {
    unsafe { FSEventsGetLastEventIdForDeviceBeforeTime(dev, timestamp as f64) }
}

#[cfg(not(target_os = "macos"))]
pub fn last_event_id_before_time(_dev: dev_t, _timestamp: i64) -> u64 {
    0
}

#[cfg(target_os = "macos")]
pub fn event_id_to_timestamp(dev: dev_t, event_id: u64, cache: &mut std::collections::HashMap<i64, u64>) -> i64 {
    let mut begin = 0i64;
    let mut end = current_timestamp();
    loop {
        let mid = (begin + end) / 2;
        if mid == begin || mid == end {
            return mid;
        }
        let mid_event_id = *cache
            .entry(mid)
            .or_insert_with(|| last_event_id_before_time(dev, mid));
        if mid_event_id < event_id {
            begin = mid
        } else if mid_event_id > event_id {
            end = mid
        } else {
            return mid;
        }
    }
}

#[cfg(not(target_os = "macos"))]
pub fn event_id_to_timestamp(_dev: dev_t, _event_id: u64, _cache: &mut std::collections::HashMap<i64, u64>) -> i64 {
    current_timestamp()
}
