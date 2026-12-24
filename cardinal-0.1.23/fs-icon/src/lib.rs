#[cfg(target_os = "macos")]
mod lib_macos;
#[cfg(target_os = "macos")]
pub use lib_macos::*;

#[cfg(target_os = "windows")]
#[path = "lib_windows.rs"]
mod lib_windows;
#[cfg(target_os = "windows")]
pub use lib_windows::*;

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
#[path = "lib_stub.rs"]
mod lib_stub;
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
pub use lib_stub::*;
