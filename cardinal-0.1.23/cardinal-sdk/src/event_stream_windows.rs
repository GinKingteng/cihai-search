use crate::{EventFlag, FsEvent, FSEventStreamEventId};
use crossbeam_channel::{Receiver, Sender, bounded, unbounded};
use std::{
    iter,
    ops::{Deref, DerefMut},
    path::{Path, PathBuf},
    ptr,
    sync::{
        Arc, LazyLock,
        atomic::{AtomicBool, AtomicIsize, Ordering},
    },
    thread,
    time::Duration,
};
use windows_sys::Win32::{
    Foundation::{CloseHandle, INVALID_HANDLE_VALUE},
    Storage::FileSystem::{
        CreateFileW, FILE_FLAG_BACKUP_SEMANTICS, FILE_LIST_DIRECTORY, FILE_NOTIFY_CHANGE_ATTRIBUTES,
        FILE_NOTIFY_CHANGE_CREATION, FILE_NOTIFY_CHANGE_DIR_NAME, FILE_NOTIFY_CHANGE_FILE_NAME,
        FILE_NOTIFY_CHANGE_LAST_WRITE, FILE_NOTIFY_CHANGE_SIZE,
        FILE_NOTIFY_INFORMATION, FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE,
        OPEN_EXISTING, ReadDirectoryChangesW,
    },
    System::IO::CancelIoEx,
};

type EventsCallback = Box<dyn FnMut(Vec<FsEvent>) + Send>;

pub struct EventWatcher {
    receiver: Receiver<Vec<FsEvent>>,
    _cancellation_token: Sender<()>,
    cancel_flag: Arc<AtomicBool>,
    handle: Arc<AtomicIsize>,
}

impl Drop for EventWatcher {
    fn drop(&mut self) {
        self.cancel_flag.store(true, Ordering::SeqCst);
        let handle = self.handle.load(Ordering::SeqCst);
        if handle != 0 {
            unsafe {
                CancelIoEx(handle as _, ptr::null());
            }
        }
    }
}

impl Deref for EventWatcher {
    type Target = Receiver<Vec<FsEvent>>;
    fn deref(&self) -> &Self::Target { &self.receiver }
}
impl DerefMut for EventWatcher {
    fn deref_mut(&mut self) -> &mut Self::Target { &mut self.receiver }
}

impl EventWatcher {
    pub fn noop() -> Self {
        static BLACK_HOLE1: LazyLock<(Sender<Vec<FsEvent>>, Receiver<Vec<FsEvent>>)> = LazyLock::new(unbounded);
        static BLACK_HOLE2: LazyLock<(Sender<()>, Receiver<()>)> = LazyLock::new(|| bounded(1));
        Self {
            receiver: BLACK_HOLE1.1.clone(),
            _cancellation_token: BLACK_HOLE2.0.clone(),
            cancel_flag: Arc::new(AtomicBool::new(false)),
            handle: Arc::new(AtomicIsize::new(0)),
        }
    }

    /// Windows fallback watcher backed by ReadDirectoryChangesW.
    /// The `since_event_id`/`latency` parameters keep the API compatible with macOS FSEvents.
    pub fn spawn(
        path: String,
        _since_event_id: FSEventStreamEventId,
        _latency: f64,
        ignore_paths: Box<[PathBuf]>,
    ) -> (crate::utils::dev_t, EventWatcher) {
        let (cancellation_token, cancellation_rx) = bounded::<()>(1);
        let (sender, receiver) = unbounded();
        let ignore = ignore_paths;
        let cancel_flag = Arc::new(AtomicBool::new(false));
        let handle = Arc::new(AtomicIsize::new(0));
        let thread_cancel_flag = Arc::clone(&cancel_flag);
        let thread_handle = Arc::clone(&handle);
        thread::Builder::new()
            .name("cardinal-sdk-win-watcher".into())
            .spawn(move || {
                watch_loop(path, ignore, sender, cancellation_rx, thread_cancel_flag, thread_handle)
            })
            .expect("failed to spawn event watcher thread");
        (0, EventWatcher { receiver, _cancellation_token: cancellation_token, cancel_flag, handle })
    }
}

fn wide(path: &Path) -> Vec<u16> {
    use std::os::windows::ffi::OsStrExt;
    path.as_os_str().encode_wide().chain(iter::once(0)).collect()
}

fn watch_loop(
    root: String,
    ignore_paths: Box<[PathBuf]>,
    sender: Sender<Vec<FsEvent>>,
    cancel: Receiver<()>,
    cancel_flag: Arc<AtomicBool>,
    handle_slot: Arc<AtomicIsize>,
) {
    let root_path = PathBuf::from(&root);
    let win_root = PathBuf::from(root.replace('/', "\\"));
    let root_wide = wide(&win_root);
    let send_history_done = || -> bool {
        sender
            .send(vec![FsEvent {
                path: root_path.clone(),
                flag: EventFlag::HistoryDone,
                id: crate::current_event_id(),
            }])
            .is_ok()
    };
    let handle = unsafe {
        CreateFileW(
            root_wide.as_ptr(),
            FILE_LIST_DIRECTORY,
            FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
            ptr::null(),
            OPEN_EXISTING,
            FILE_FLAG_BACKUP_SEMANTICS,
            ptr::null_mut(),
        )
    };
    if handle == INVALID_HANDLE_VALUE || handle.is_null() {
        // Without HistoryDone the UI would stay in "indexing" forever even
        // though the initial scan has already completed. Mark initial history
        // ready (search works; live updates are simply unavailable) and log.
        eprintln!("[cardinal] failed to open watch root for live updates: {root}");
        let _ = send_history_done();
        return;
    }
    handle_slot.store(handle as isize, Ordering::SeqCst);
    if cancel_flag.load(Ordering::SeqCst) {
        handle_slot.store(0, Ordering::SeqCst);
        unsafe { CloseHandle(handle) };
        return;
    }
    // The app waits for HistoryDone before it treats the initial scan as ready.
    // ReadDirectoryChangesW has no history replay, so emit it once the directory
    // handle is open and live events are about to be read.
    if !send_history_done() {
        unsafe { CloseHandle(handle) };
        return;
    }
    let mut buf = vec![0u8; 64 * 1024];
    let filter = FILE_NOTIFY_CHANGE_FILE_NAME
        | FILE_NOTIFY_CHANGE_DIR_NAME
        | FILE_NOTIFY_CHANGE_ATTRIBUTES
        | FILE_NOTIFY_CHANGE_SIZE
        | FILE_NOTIFY_CHANGE_LAST_WRITE
        | FILE_NOTIFY_CHANGE_CREATION;
    loop {
        if cancel_flag.load(Ordering::SeqCst) || cancel.try_recv().is_ok() {
            break;
        }
        let mut bytes: u32 = 0;
        let ok = unsafe {
            ReadDirectoryChangesW(
                handle,
                buf.as_mut_ptr() as *mut _,
                buf.len() as u32,
                1,
                filter,
                &mut bytes,
                ptr::null_mut(),
                None,
            )
        };
        if ok == 0 {
            // Cancellation or a transient directory error: stop this watcher.
            break;
        }
        if bytes == 0 {
            thread::sleep(Duration::from_millis(50));
            continue;
        }
        let mut events = Vec::new();
        let mut offset = 0usize;
        while offset + std::mem::size_of::<FILE_NOTIFY_INFORMATION>() <= bytes as usize {
            let info = unsafe { &*(buf.as_ptr().add(offset) as *const FILE_NOTIFY_INFORMATION) };
            let name_len = info.FileNameLength as usize / 2;
            let name_slice = unsafe { std::slice::from_raw_parts(info.FileName.as_ptr(), name_len) };
            if let Ok(name) = String::from_utf16(name_slice) {
                let full = if name.is_empty() { root_path.clone() } else { root_path.join(&name) };
                let full_cmp = full.to_string_lossy().replace('/', "\\").to_lowercase();
                let ignored = ignore_paths.iter().any(|p| {
                    let pp = p.to_string_lossy().replace('/', "\\").to_lowercase();
                    !pp.is_empty() && full_cmp.starts_with(&pp)
                });
                if !ignored {
                    let mut flag = EventFlag::empty();
                    let mut file_type_flag = EventFlag::ItemIsFile;
                    if full.is_dir() { file_type_flag = EventFlag::ItemIsDir; }
                    match info.Action {
                        1 => { flag |= EventFlag::ItemCreated | file_type_flag; } // FILE_ACTION_ADDED
                        2 => { flag |= EventFlag::ItemRemoved | file_type_flag; } // FILE_ACTION_REMOVED
                        3 => { flag |= EventFlag::ItemModified | file_type_flag; } // FILE_ACTION_MODIFIED
                        4 => { flag |= EventFlag::ItemRemoved | EventFlag::ItemRenamed | file_type_flag; } // OLD
                        5 => { flag |= EventFlag::ItemCreated | EventFlag::ItemRenamed | file_type_flag; } // NEW
                        _ => { flag |= EventFlag::ItemModified | file_type_flag; }
                    }
                    events.push(FsEvent { path: full, flag, id: crate::current_event_id() });
                }
            }
            if info.NextEntryOffset == 0 { break; }
            offset += info.NextEntryOffset as usize;
        }
        if !events.is_empty() && sender.send(events).is_err() {
            break;
        }
    }
    handle_slot.store(0, Ordering::SeqCst);
    unsafe { CloseHandle(handle); }
}

#[cfg(all(test, target_os = "windows"))]
mod tests {
    use super::*;

    #[test]
    fn invalid_root_still_signals_history_done() {
        let (_dev, watcher) = EventWatcher::spawn(
            "Q:\\__cardinal_missing_root__".to_string(),
            0,
            0.0,
            Vec::new().into_boxed_slice(),
        );
        let events = watcher
            .recv_timeout(Duration::from_secs(3))
            .expect("HistoryDone must be sent even if the watch root cannot be opened");
        assert!(
            events.iter().any(|event| matches!(event.flag, EventFlag::HistoryDone)),
            "expected HistoryDone, got {events:?}"
        );
    }
}
