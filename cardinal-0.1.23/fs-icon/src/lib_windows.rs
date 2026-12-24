//! Windows Shell file icons → PNG (32px large icon).

use std::ffi::c_void;
use std::iter;
use std::ptr::{null, null_mut};

use windows_sys::Win32::Graphics::Gdi::{
    BI_RGB, BITMAPINFO, BITMAPINFOHEADER, CreateCompatibleDC, CreateDIBSection, DeleteDC,
    DeleteObject, DIB_RGB_COLORS, HGDIOBJ, SelectObject,
};
use windows_sys::Win32::Storage::FileSystem::{
    FILE_ATTRIBUTE_DIRECTORY, FILE_ATTRIBUTE_NORMAL,
};
use windows_sys::Win32::UI::Shell::{SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON, SHGetFileInfoW};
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

pub fn icon_of_path_ns(path: &str) -> Option<Vec<u8>> {
    unsafe {
        let is_dir = std::fs::metadata(path).map(|m| m.is_dir()).unwrap_or(false);
        let attrs = if is_dir {
            FILE_ATTRIBUTE_DIRECTORY
        } else {
            FILE_ATTRIBUTE_NORMAL
        };
        let mut info: SHFILEINFOW = std::mem::zeroed();
        let path_w = wide(path);
        let result = SHGetFileInfoW(
            path_w.as_ptr(),
            attrs,
            &mut info,
            std::mem::size_of::<SHFILEINFOW>() as u32,
            SHGFI_ICON | SHGFI_LARGEICON,
        );
        if result == 0 || info.hIcon.is_null() {
            return None;
        }
        let icon = info.hIcon;
        let png = hicon_to_png(icon);
        let _ = DestroyIcon(icon);
        png
    }
}

pub fn icon_of_path_ql(path: &str) -> Option<Vec<u8>> {
    icon_of_path_ns(path)
}

pub fn image_dimension(_image_path: &str) -> Option<(f64, f64)> {
    None
}
