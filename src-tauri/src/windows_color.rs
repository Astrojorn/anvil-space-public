use std::ptr::null_mut;
use windows_sys::Win32::Foundation::{HWND, POINT};
use windows_sys::Win32::Graphics::Gdi::{GetDC, GetPixel, ReleaseDC, CLR_INVALID};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    GetAncestor, GetCursorPos, GetForegroundWindow, WindowFromPoint, GA_ROOT,
};

pub fn sample_cursor(window: isize) -> Option<String> {
    let window = window as HWND;
    let mut point = POINT::default();
    unsafe {
        // Check the actual window at the cursor, including its WebView child.
        if window.is_null()
            || GetForegroundWindow() != window
            || GetCursorPos(&mut point) == 0
            || GetAncestor(WindowFromPoint(point), GA_ROOT) != window
        {
            return None;
        }
        let screen = null_mut();
        let dc = GetDC(screen);
        if dc.is_null() {
            return None;
        }
        let pixel = GetPixel(dc, point.x, point.y);
        ReleaseDC(screen, dc);
        if pixel == CLR_INVALID || GetAncestor(WindowFromPoint(point), GA_ROOT) != window {
            return None;
        }
        let red = pixel & 0xff;
        let green = (pixel >> 8) & 0xff;
        let blue = (pixel >> 16) & 0xff;
        Some(format!("#{red:02X}{green:02X}{blue:02X}"))
    }
}
