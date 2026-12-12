use std::io::{self, Cursor};
use std::mem::size_of;
use std::ptr::{copy_nonoverlapping, null_mut};
use std::slice;
use std::thread;
use std::time::Duration;

use image::{ImageFormat, ImageReader, Limits};
use windows_sys::Win32::Foundation::{GlobalFree, HGLOBAL, HWND};
use windows_sys::Win32::Graphics::Gdi::{BITMAPV5HEADER, BI_BITFIELDS, LCS_GM_IMAGES};
use windows_sys::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, OpenClipboard, RegisterClipboardFormatW, SetClipboardData,
};
use windows_sys::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
use windows_sys::Win32::System::Ole::CF_DIBV5;

struct ClipboardMemory(HGLOBAL);

impl ClipboardMemory {
    fn new(parts: &[&[u8]]) -> io::Result<Self> {
        let handle =
            unsafe { GlobalAlloc(GMEM_MOVEABLE, parts.iter().map(|part| part.len()).sum()) };
        if handle.is_null() {
            return Err(io::Error::last_os_error());
        }
        let memory = Self(handle);
        let mut target = unsafe { GlobalLock(handle) }.cast::<u8>();
        if target.is_null() {
            return Err(io::Error::last_os_error());
        }
        for part in parts {
            unsafe {
                copy_nonoverlapping(part.as_ptr(), target, part.len());
                target = target.add(part.len());
            }
        }
        unsafe { GlobalUnlock(handle) };
        Ok(memory)
    }

    fn publish(mut self, format: u32) -> io::Result<()> {
        if unsafe { SetClipboardData(format, self.0) }.is_null() {
            return Err(io::Error::last_os_error());
        }
        self.0 = null_mut(); // Windows now owns the allocation.
        Ok(())
    }
}

impl Drop for ClipboardMemory {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { GlobalFree(self.0) };
        }
    }
}

struct Clipboard;

impl Clipboard {
    fn open(owner: HWND) -> io::Result<Self> {
        for attempt in 0..5 {
            if unsafe { OpenClipboard(owner) } != 0 {
                return Ok(Self);
            }
            if attempt < 4 {
                thread::sleep(Duration::from_millis(20));
            }
        }
        Err(io::Error::last_os_error())
    }
}

impl Drop for Clipboard {
    fn drop(&mut self) {
        unsafe { CloseClipboard() };
    }
}

fn clipboard_bitmap(bytes: &[u8], format: ImageFormat) -> Result<ClipboardMemory, String> {
    let mut reader = ImageReader::with_format(Cursor::new(bytes), format);
    let mut limits = Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(192 * 1024 * 1024);
    reader.limits(limits);
    let mut image = reader
        .decode()
        .map_err(|error| error.to_string())?
        .into_rgba8();
    let (width, height) = image.dimensions();
    if u64::from(width) * u64::from(height) > 24_000_000 {
        return Err("A imagem excede o limite de 24 megapixels.".into());
    }
    for pixel in image.chunks_exact_mut(4) {
        pixel.swap(0, 2);
    }
    let header = BITMAPV5HEADER {
        bV5Size: size_of::<BITMAPV5HEADER>() as u32,
        bV5Width: width as i32,
        bV5Height: -(height as i32), // The DIB uses top-down rows.
        bV5Planes: 1,
        bV5BitCount: 32,
        bV5Compression: BI_BITFIELDS,
        bV5SizeImage: image.len() as u32,
        bV5RedMask: 0x00ff_0000,
        bV5GreenMask: 0x0000_ff00,
        bV5BlueMask: 0x0000_00ff,
        bV5AlphaMask: 0xff00_0000,
        bV5CSType: 0x7352_4742, // LCS_sRGB
        bV5Intent: LCS_GM_IMAGES as u32,
        ..Default::default()
    };
    let header = unsafe {
        slice::from_raw_parts(
            (&header as *const BITMAPV5HEADER).cast::<u8>(),
            size_of::<BITMAPV5HEADER>(),
        )
    };
    ClipboardMemory::new(&[header, &image]).map_err(|error| error.to_string())
}

pub fn copy_image(owner: isize, bytes: &[u8]) -> Result<(), String> {
    let (format, clipboard_type) = match super::page_image_extension(bytes) {
        Some("png") => (ImageFormat::Png, "PNG"),
        Some("webp") => (ImageFormat::WebP, "image/webp"),
        _ => return Err("A imagem não está em formato PNG ou WebP.".into()),
    };
    let bitmap = clipboard_bitmap(bytes, format)?;
    let format_name: Vec<u16> = clipboard_type.encode_utf16().chain([0]).collect();
    let original_type = unsafe { RegisterClipboardFormatW(format_name.as_ptr()) };
    let original = (original_type != 0)
        .then(|| ClipboardMemory::new(&[bytes]).ok())
        .flatten();
    let _clipboard = Clipboard::open(owner as HWND).map_err(|error| error.to_string())?;
    if unsafe { EmptyClipboard() } == 0 {
        return Err(io::Error::last_os_error().to_string());
    }
    bitmap
        .publish(u32::from(CF_DIBV5))
        .map_err(|error| error.to_string())?;
    if let Some(original) = original {
        let _ = original.publish(original_type);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{codecs::png::PngEncoder, ExtendedColorType, ImageEncoder};

    #[test]
    fn png_produces_a_top_down_bitmap_with_alpha_for_windows_apps() {
        let rgba = [20, 40, 60, 120, 10, 25, 30, 255];
        let mut png = Vec::new();
        PngEncoder::new(&mut png)
            .write_image(&rgba, 1, 2, ExtendedColorType::Rgba8)
            .unwrap();
        let bitmap = clipboard_bitmap(&png, ImageFormat::Png).unwrap();
        let bytes = unsafe {
            let pointer = GlobalLock(bitmap.0).cast::<u8>();
            assert!(!pointer.is_null());
            let bytes = slice::from_raw_parts(pointer, 124 + rgba.len()).to_vec();
            GlobalUnlock(bitmap.0);
            bytes
        };
        assert_eq!(u32::from_le_bytes(bytes[0..4].try_into().unwrap()), 124);
        assert_eq!(i32::from_le_bytes(bytes[4..8].try_into().unwrap()), 1);
        assert_eq!(i32::from_le_bytes(bytes[8..12].try_into().unwrap()), -2);
        assert_eq!(&bytes[52..56], &[0, 0, 0, 255]);
        assert_eq!(&bytes[124..], &[60, 40, 20, 120, 30, 25, 10, 255]);
        assert!(clipboard_bitmap(b"imagem incompleta", ImageFormat::Png).is_err());
    }
}
