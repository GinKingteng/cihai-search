//! Windows Shell file icons → PNG (32px large icon).

use std::collections::HashMap;
use std::ffi::c_void;
use std::iter;
use std::ptr::{null, null_mut};
use std::sync::{Mutex, OnceLock};

use windows_sys::Win32::Graphics::Gdi::{
    BI_RGB, BITMAPINFO, BITMAPINFOHEADER, CreateCompatibleDC, CreateDIBSection, DeleteDC,
    DeleteObject, DIB_RGB_COLORS, HGDIOBJ, SelectObject,
};
use windows_sys::Win32::Storage::FileSystem::{
    FILE_ATTRIBUTE_DIRECTORY, FILE_ATTRIBUTE_NORMAL,
};
use windows_sys::Win32::System::Com::{
    CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE,
};
use windows_sys::Win32::UI::Shell::{
    SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON, SHGFI_USEFILEATTRIBUTES, SHGetFileInfoW,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    DI_NORMAL, DestroyIcon, DrawIconEx, GetIconInfo, HICON, ICONINFO,
};

const ICON_SIZE: i32 = 32;
const SIZE: usize = ICON_SIZE as usize;

pub fn scale_with_aspect_ratio(
    width: f64,
    height: f64,
    max_width: f64,
    max_height: f64,
) -> (f64, f64) {
    if width <= 0.0 || height <= 0.0 {
        return (0.0, 0.0);
    }
    let ratio_x = max_width / width;
    let ratio_y = max_height / height;
    let ratio = if ratio_x < ratio_y { ratio_x } else { ratio_y };
    (width * ratio, height * ratio)
}

fn wide(path: &str) -> Vec<u16> {
    use std::os::windows::ffi::OsStrExt;
    std::ffi::OsStr::new(path)
        .encode_wide()
        .chain(iter::once(0))
        .collect()
}

fn hicon_to_png(hicon: HICON) -> Option<Vec<u8>> {
    if hicon.is_null() {
        return None;
    }
    unsafe {
        let mut info: ICONINFO = std::mem::zeroed();
        if GetIconInfo(hicon, &mut info) == 0 {
            return None;
        }

        let mut bmi: BITMAPINFO = std::mem::zeroed();
        bmi.bmiHeader = BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: ICON_SIZE,
            biHeight: -ICON_SIZE,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB,
            biSizeImage: 0,
            biXPelsPerMeter: 0,
            biYPelsPerMeter: 0,
            biClrUsed: 0,
            biClrImportant: 0,
        };
        let mut bits: *mut c_void = null_mut();
        let dc = CreateCompatibleDC(null_mut());
        if dc.is_null() {
            let _ = DeleteObject(info.hbmColor as HGDIOBJ);
            let _ = DeleteObject(info.hbmMask as HGDIOBJ);
            return None;
        }
        let bitmap = CreateDIBSection(dc, &bmi, DIB_RGB_COLORS, &mut bits, null_mut(), 0);
        if bitmap.is_null() || bits.is_null() {
            let _ = DeleteDC(dc);
            let _ = DeleteObject(info.hbmColor as HGDIOBJ);
            let _ = DeleteObject(info.hbmMask as HGDIOBJ);
            return None;
        }
        let old = SelectObject(dc, bitmap as HGDIOBJ);
        let _ = DrawIconEx(dc, 0, 0, hicon, ICON_SIZE, ICON_SIZE, 0, null_mut(), DI_NORMAL);
        SelectObject(dc, old);

        let pixels = std::slice::from_raw_parts(bits as *const u8, SIZE * SIZE * 4);
        let has_alpha = pixels.chunks_exact(4).any(|p| p[3] != 0);
        let mut rgba = Vec::with_capacity(SIZE * SIZE * 4);
        for px in pixels.chunks_exact(4) {
            rgba.extend_from_slice(&[px[2], px[1], px[0], if has_alpha { px[3] } else { 255 }]);
        }

        let _ = DeleteObject(bitmap as HGDIOBJ);
        let _ = DeleteDC(dc);
        let _ = DeleteObject(info.hbmColor as HGDIOBJ);
        let _ = DeleteObject(info.hbmMask as HGDIOBJ);

        let mut out = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut out, ICON_SIZE as u32, ICON_SIZE as u32);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            let mut writer = encoder.write_header().ok()?;
            writer.write_image_data(&rgba).ok()?;
        }
        Some(out)
    }
}

pub fn icon_of_path(path: &str) -> Option<Vec<u8>> {
    icon_of_path_ns(path)
}

fn icon_cache() -> &'static Mutex<HashMap<String, Vec<u8>>> {
    static CACHE: OnceLock<Mutex<HashMap<String, Vec<u8>>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn cache_get(key: &str) -> Option<Vec<u8>> {
    icon_cache()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(key)
        .cloned()
}

fn cache_put(key: String, bytes: Vec<u8>) {
    let mut guard = icon_cache().lock().unwrap_or_else(|e| e.into_inner());
    if guard.len() >= 512 {
        guard.clear();
    }
    guard.insert(key, bytes);
}

/// Query the Windows Shell for an icon. `SHGFI_USEFILEATTRIBUTES` lets us
/// ask by extension/attribute without touching a real file, which is both
/// fast and works for files that live on slow or disconnected volumes.
fn query_shell_icon(path_w: &[u16], attrs: u32, use_file_attributes: bool) -> Option<Vec<u8>> {
    unsafe {
        // SHGetFileInfoW requires COM to be initialized on the calling thread.
        // Every icon request may run on a different worker thread, so initialize
        // it here and balance it with CoUninitialize when we own the init.
        let hr = CoInitializeEx(
            null(),
            (COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) as u32,
        );
        let com_owned = hr >= 0;
        let mut info: SHFILEINFOW = std::mem::zeroed();
        let mut flags = SHGFI_ICON | SHGFI_LARGEICON;
        if use_file_attributes {
            flags |= SHGFI_USEFILEATTRIBUTES;
        }
        let result = SHGetFileInfoW(
            path_w.as_ptr(),
            attrs,
            &mut info,
            std::mem::size_of::<SHFILEINFOW>() as u32,
            flags,
        );
        let png = if result == 0 || info.hIcon.is_null() {
            None
        } else {
            let icon = info.hIcon;
            let out = hicon_to_png(icon);
            let _ = DestroyIcon(icon);
            out
        };
        if com_owned {
            CoUninitialize();
        }
        png
    }
}

pub fn icon_of_path_ns(path: &str) -> Option<Vec<u8>> {
    let is_dir = std::fs::metadata(path).map(|m| m.is_dir()).unwrap_or(false);
    let ext = std::path::Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase());
    // Executables and shortcuts carry their own embedded icon rather than a
    // per-extension association icon, so resolve those from the real file.
    let use_real_path = !is_dir
        && matches!(
            ext.as_deref(),
            Some("exe") | Some("lnk") | Some("ico") | Some("msi")
        );
    let cache_key = if is_dir {
        "dir".to_string()
    } else if use_real_path {
        format!("path:{}", path.to_ascii_lowercase())
    } else {
        match ext.as_deref() {
            Some(e) if !e.is_empty() => format!("ext:{}", e),
            _ => "file".to_string(),
        }
    };
    if let Some(cached) = cache_get(&cache_key) {
        return Some(cached);
    }
    let png = if is_dir {
        let name_w = wide("folder");
        query_shell_icon(&name_w, FILE_ATTRIBUTE_DIRECTORY, true)
    } else if use_real_path {
        let path_w = wide(path);
        query_shell_icon(&path_w, FILE_ATTRIBUTE_NORMAL, false)
    } else {
        let synthetic = match ext.as_deref() {
            Some(e) if !e.is_empty() => format!("file.{}", e),
            _ => "file".to_string(),
        };
        let name_w = wide(&synthetic);
        query_shell_icon(&name_w, FILE_ATTRIBUTE_NORMAL, true)
    };
    if let Some(bytes) = &png {
        cache_put(cache_key, bytes.clone());
    }
    png
}

pub fn icon_of_path_ql(path: &str) -> Option<Vec<u8>> {
    icon_of_path_ns(path)
}

pub fn image_dimension(_image_path: &str) -> Option<(f64, f64)> {
    None
}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shell_icon_for_extension_is_png_and_cached() {
        let pdf = icon_of_path_ns("example.pdf").expect("pdf association icon");
        assert!(pdf.starts_with(b"\x89PNG\r\n\x1a\n"));
        assert!(pdf.len() > 100);
        let again = icon_of_path_ns("other.pdf").expect("cached pdf icon");
        assert_eq!(pdf, again);
    }

    #[test]
    fn shell_icon_for_folder_is_png() {
        let dir = std::env::temp_dir();
        let icon = icon_of_path_ns(dir.to_str().unwrap()).expect("folder icon");
        assert!(icon.starts_with(b"\x89PNG\r\n\x1a\n"));
    }
}
