//! Non-macOS placeholder icons (Windows Shell image support lands in the platform layer).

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

pub fn icon_of_path(_path: &str) -> Option<Vec<u8>> {
    None
}

pub fn icon_of_path_ns(_path: &str) -> Option<Vec<u8>> {
    None
}

pub fn icon_of_path_ql(_path: &str) -> Option<Vec<u8>> {
    None
}

pub fn image_dimension(_image_path: &str) -> Option<(f64, f64)> {
    None
}
